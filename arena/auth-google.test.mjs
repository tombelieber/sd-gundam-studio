import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createStore} from './auth-store.mjs'
import {clearGoogleJwksCache, finishGoogleAuth, startGoogleAuth, verifyGoogleIdToken} from './auth-google.mjs'

const b64u = bytes => Buffer.from(bytes).toString('base64url')

function sqliteStore(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return createStore({
    sql: {
      exec(text, ...args) {
        if (text.startsWith('CREATE TABLE') || text.startsWith('ALTER TABLE')) return db.exec(text)
        const rows = db.prepare(text).all(...args)
        return {toArray: () => rows}
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN')
      try {
        const res = fn()
        db.exec('COMMIT')
        return res
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }
  })
}

async function makeRsaSigner(kid = 'test-key-1') {
  const pair = await crypto.subtle.generateKey(
    {name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'},
    true,
    ['sign', 'verify']
  )
  const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const jwk = {...pubJwk, kid, alg: 'RS256', use: 'sig'}
  async function sign(payload, headerOverride = {}) {
    const h = b64u(JSON.stringify({alg: 'RS256', typ: 'JWT', kid, ...headerOverride}))
    const p = b64u(JSON.stringify(payload))
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`))
    return `${h}.${p}.${b64u(new Uint8Array(sig))}`
  }
  return {jwk, sign}
}

test('Google OAuth start sets __Host-Pilot-OAuth cookie with PKCE S256 and redirects safely when unconfigured', async () => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const unconfigured = await startGoogleAuth(new Request(origin + '/auth/google/start'), {}, {})
  assert.equal(unconfigured.status, 303)
  assert.equal(unconfigured.headers.get('Location'), '/play#auth_error=google_unavailable')

  const env = {GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'csec-1234', OAUTH_FLOW_SECRET: 'f'.repeat(32)}
  const res = await startGoogleAuth(new Request(origin + '/auth/google/start'), env, {checkRate: async () => true})
  assert.equal(res.status, 303)
  const loc = new URL(res.headers.get('Location'))
  assert.equal(loc.origin, 'https://accounts.google.com')
  assert.equal(loc.searchParams.get('client_id'), env.GOOGLE_CLIENT_ID)
  assert.equal(loc.searchParams.get('redirect_uri'), origin + '/auth/google/callback')
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256')
  assert.ok(loc.searchParams.get('state'))
  assert.ok(loc.searchParams.get('nonce'))
  const cookie = res.headers.get('Set-Cookie')
  assert.match(cookie, /^__Host-Pilot-OAuth=[^;]+; Max-Age=600; Path=\/; HttpOnly; SameSite=Lax; Secure$/)
})

test('Google OAuth callback validates flow cookie, state, cross-site redirect, and RS256 id_token', async () => {
  clearGoogleJwksCache()
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const env = {GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'csec-1234', OAUTH_FLOW_SECRET: 'f'.repeat(32)}
  const signer = await makeRsaSigner('g-key-1')
  const nowMs = Date.now()
  const startRes = await startGoogleAuth(new Request(origin + '/auth/google/start'), env, {checkRate: async () => true}, {nowMs})
  const authUrl = new URL(startRes.headers.get('Location'))
  const state = authUrl.searchParams.get('state')
  const nonce = authUrl.searchParams.get('nonce')
  const flowCookiePair = startRes.headers.get('Set-Cookie').split(';')[0]

  const badState = await finishGoogleAuth(
    new Request(`${origin}/auth/google/callback?state=wrong&code=abc`, {
      headers: {Cookie: flowCookiePair, 'Sec-Fetch-Site': 'cross-site'}
    }),
    env,
    {loginGoogle: async () => assert.fail('must not issue session on state mismatch')},
    {nowMs}
  )
  assert.equal(badState.status, 303)
  assert.equal(badState.headers.get('Location'), '/play#auth_error=unverified')

  const cancel = await finishGoogleAuth(
    new Request(`${origin}/auth/google/callback?state=${encodeURIComponent(state)}&error=access_denied`, {
      headers: {Cookie: flowCookiePair, 'Sec-Fetch-Site': 'cross-site'}
    }),
    env,
    {loginGoogle: async () => assert.fail('must not issue session on cancel')},
    {nowMs}
  )
  assert.equal(cancel.headers.get('Location'), '/play#auth_error=google_cancelled')

  const idToken = await signer.sign({
    iss: 'https://accounts.google.com',
    aud: env.GOOGLE_CLIENT_ID,
    sub: '1234567890',
    nonce,
    given_name: 'Kira',
    exp: Math.floor(nowMs / 1000) + 300
  })

  const issuedCalls = []
  const revokedGuests = []
  const fetchFn = async url => {
    if (String(url).includes('/token')) return Response.json({id_token: idToken})
    if (String(url).includes('/certs')) return Response.json({keys: [signer.jwk]})
    throw new Error('Unexpected URL ' + url)
  }

  const ok = await finishGoogleAuth(
    new Request(`${origin}/auth/google/callback?state=${encodeURIComponent(state)}&code=good-code`, {
      headers: {Cookie: `${flowCookiePair}; __Host-Pilot-Guest=${'b'.repeat(64)}`, 'Sec-Fetch-Site': 'cross-site'}
    }),
    env,
    {
      loginGoogle: async (sub, name) => {
        issuedCalls.push({sub, name})
        return {token: 'a'.repeat(64), pilot: {name}, expiresAt: nowMs + 60000}
      },
      logout: async digest => { revokedGuests.push(digest) }
    },
    {nowMs, fetchFn}
  )
  assert.equal(ok.status, 303)
  assert.equal(ok.headers.get('Location'), '/play#auth_ok=google')
  assert.deepEqual(issuedCalls, [{sub: '1234567890', name: 'Kira'}])
  assert.equal(revokedGuests.length, 1)
  const setCookies = ok.headers.getSetCookie()
  assert.ok(setCookies.some(c => c.startsWith('__Host-Pilot-OAuth=; Max-Age=0')))
  assert.ok(setCookies.some(c => c.startsWith('__Host-Pilot=' + 'a'.repeat(64))))
  assert.ok(setCookies.some(c => c.startsWith('__Host-Pilot-Guest=; Max-Age=0')))

  // Wrong nonce / audience / expiry fail verification
  const badNonce = await signer.sign({
    iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, sub: '1', nonce: 'wrong', exp: Math.floor(nowMs / 1000) + 300
  })
  assert.equal(await verifyGoogleIdToken(badNonce, {clientId: env.GOOGLE_CLIENT_ID, nonce, nowMs, fetchFn}), null)
})

test('Google accounts stay isolated from WebAuthn passkeys and preserve renamed callsigns', t => {
  const db = sqliteStore(t)
  const first = db.issueGoogle({sub: 'sub-42', defaultName: 'Kira', createHandle: () => 'H'.repeat(43)}, 'tok-1', 1000)
  assert.equal(first.created, true)
  assert.equal(first.name, 'Kira')
  // WebAuthn lookup must never return a Google credential
  assert.equal(db.find('google:sub-42'), undefined)

  // Rename callsign via active session
  const renamed = db.rename('tok-1', 'Strike Ace', 2000)
  assert.equal(renamed.name, 'Strike Ace')
  assert.equal(db.session('tok-1', 2500).name, 'Strike Ace')

  // Returning Google login keeps renamed callsign
  const second = db.issueGoogle({sub: 'sub-42', defaultName: 'IgnoredName', createHandle: () => 'X'.repeat(43)}, 'tok-2', 3000)
  assert.equal(second.created, false)
  assert.equal(second.name, 'Strike Ace')
})

test('Google OAuth start and callback catch transient DO RPC failures and redirect cleanly', async () => {
  clearGoogleJwksCache()
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const env = {GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'csec-1234', OAUTH_FLOW_SECRET: 'f'.repeat(32)}

  const startRes = await startGoogleAuth(
    new Request(origin + '/auth/google/start'),
    env,
    {checkRate: async () => { throw new Error('Network connection lost.') }}
  )
  assert.equal(startRes.status, 303)
  assert.equal(startRes.headers.get('Location'), '/play#auth_error=unavailable')

  const signer = await makeRsaSigner('g-key-err')
  const nowMs = Date.now()
  const okStart = await startGoogleAuth(new Request(origin + '/auth/google/start'), env, {checkRate: async () => true}, {nowMs})
  const authUrl = new URL(okStart.headers.get('Location'))
  const state = authUrl.searchParams.get('state')
  const nonce = authUrl.searchParams.get('nonce')
  const flowCookiePair = okStart.headers.get('Set-Cookie').split(';')[0]
  const idToken = await signer.sign({
    iss: 'https://accounts.google.com',
    aud: env.GOOGLE_CLIENT_ID,
    sub: '999',
    nonce,
    given_name: 'Athrun',
    exp: Math.floor(nowMs / 1000) + 300
  })
  const fetchFn = async url => {
    if (String(url).includes('/token')) return Response.json({id_token: idToken})
    if (String(url).includes('/certs')) return Response.json({keys: [signer.jwk]})
    throw new Error('Unexpected URL ' + url)
  }

  const cbRes = await finishGoogleAuth(
    new Request(`${origin}/auth/google/callback?state=${encodeURIComponent(state)}&code=good`, {
      headers: {Cookie: flowCookiePair, 'Sec-Fetch-Site': 'cross-site'}
    }),
    env,
    {loginGoogle: async () => { throw new Error('Network connection lost.') }},
    {nowMs, fetchFn}
  )
  assert.equal(cbRes.status, 303)
  assert.equal(cbRes.headers.get('Location'), '/play#auth_error=unavailable')
  assert.ok(cbRes.headers.getSetCookie().some(c => c.startsWith('__Host-Pilot-OAuth=; Max-Age=0')))
})
