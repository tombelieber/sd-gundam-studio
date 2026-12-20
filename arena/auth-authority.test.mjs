import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'cloudflare:workers') return next(name, context)
    return {url:'data:text/javascript,export class DurableObject {}',shortCircuit:true}
  }
})
const {default:worker,BattleRoom}=await import('./worker.mjs')
const {readEntry}=await import('./auth.mjs')
hooks.deregister()

const origin='https://sd-gundam-studio.tomtang3.ai'
const token='9'.repeat(64)
const cookie='__Host-Pilot='+token
const paths=['quick','relay','a'.repeat(32),'air-'+'c'.repeat(32)]
const db={idFromName:name=>name,get:()=>({admit:async()=>null})}
const wrong=()=>assert.fail('Unauthenticated clients must not create a room')
const anonymous={PILOTS:db,ROOMS:{idFromName:wrong,get:wrong}}
function room(name,include={}) {
  return new Request(origin+'/battle/'+name,{headers:{
    Upgrade:'websocket',Origin:origin,...include
  }})
}
test('no online route trusts credentials or headers supplied by the pilot',async()=>{
  for(const name of paths){
    const attempts=[{}, {Cookie:cookie}, {Cookie:cookie+'; '+cookie}, {Cookie:'Pilot-local='+token},
      {Authorization:'Bearer '+token,'X-Pilot':'Admin','X-Pilot-Entry':'{"name":"Guest"}'}]
    for(const headers of attempts){
      assert.equal((await worker.fetch(room(name,headers),anonymous)).status,401)
    }
    assert.equal((await worker.fetch(room(name,{Cookie:cookie,Origin:'https://example.com'}),anonymous)).status,403)
    assert.equal((await new BattleRoom().fetch(room(name,{Cookie:cookie}))).status,401)
  }
})

test('offline practice and the Studio do not depend on the identity service',async()=>{
  const env={ASSETS:{fetch:req=>new Response(new URL(req.url).pathname)}}
  for(const path of ['/','/Freedom','/play','/sortie/1122334455667788.bin']){
    assert.equal(await(await worker.fetch(new Request(origin+path),env)).text(),path)
  }
})

test('authentication routes reject cross-site forms, malformed or oversized bodies and unknown actions',async()=>{
  for (const [path,body,headers,status] of [
    ['register/options','{}',{Origin:'https://elsewhere.example'},403],
    ['login/options','{}',{'Sec-Fetch-Site':'cross-site'},403],
    ['login/options','{}',{'Content-Type':'application/x-www-form-urlencoded'},415],
    ['login/verify','null',{},400],['register/verify','{',{},400],
    ['register/options','['+' '.repeat(13000)+']',{},413],
    ['logout','{}',{Origin:'null'},403],['other','{}',{},404]
  ]){
    const request=new Request(origin+'/auth/'+path,{method:'POST',body,headers:{
      Origin:origin,'Content-Type':'application/json',...headers
    }})
    const res=await worker.fetch(request,anonymous)
    assert.equal(res.status,status,path)
    assert.ok(res.headers.get('Cache-Control')?.includes('no-store'))
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),null)
  }
})

test('a signed-out session is anonymous and never cached',async()=>{
  const res=await worker.fetch(new Request(origin+'/auth/session'),anonymous)
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{pilot:null,google:false})
  assert.match(res.headers.get('cache-control'),/no-store/)
})

test('a renewed session re-issues the 90-day host-only cookie',async()=>{
  const expiresAt=Date.now()+90*24*60*60*1000
  const env={
    PILOTS:{
      idFromName:k=>k,
      get:()=>({
        session:async()=>({pilot:{name:'Ace'},expiresAt,renewed:true})
      })
    },
    ROOMS:{idFromName:wrong,get:wrong}
  }
  const res=await worker.fetch(new Request(origin+'/auth/session',{headers:{Cookie:cookie}}),env)
  assert.equal(res.status,200)
  assert.equal(res.headers.get('Set-Cookie'),cookie+'; Max-Age=7776000; Path=/; HttpOnly; SameSite=Lax; Secure')
  const data=await res.json()
  assert.deepEqual(data.pilot,{name:'Ace'})
  assert.equal(data.expiresAt,expiresAt)
})
const HEX32 = "0123456789abcdef0123456789abcdef"
const ROUTES = [
  "quick",
  "relay",
  `air-${HEX32}`,
  HEX32,
  `r0-${HEX32}`,
  `air-r3-${HEX32}`,
]
const VALID_QUERY = "?v=3&role=0"
const MALFORMED_QUERIES = [
  "?v=4&role=0",
  "?role=0",
  "?v=3&role=3",
  "?v=3&v=3&role=0",
  "?role=0&v=3",
  "?v=3&role=0&name=Spoofed",
  "?v=%33&role=0",
]

const positiveEnv = (ROOMS = { idFromName: wrong, get: wrong }) => ({
  PILOTS: {
    idFromName: (k) => k,
    get: () => ({
      admit: async () => ({
        id: "A".repeat(43),
        name: "Server",
        expiresAt: Date.now() + 60000,
      }),
    }),
  },
  ROOMS,
})

test("anonymous rejects valid routes", async () => {
  for (const route of ROUTES) {
    const res = await worker.fetch(room(`${route}${VALID_QUERY}`), anonymous)
    assert.equal(res.status, 401)
  }
})

test("anonymous rejects malformed queries", async () => {
  for (const route of ROUTES) {
    for (const query of MALFORMED_QUERIES) {
      const res = await worker.fetch(
        room(`${route}${query}`, { Cookie: cookie }),
        anonymous,
      )
      assert.equal(res.status, 401)
    }
  }
})

test("authorized rejects malformed fast queries", async () => {
  const env = positiveEnv()
  for (const route of ROUTES) {
    for (const query of MALFORMED_QUERIES) {
      const res = await worker.fetch(
        room(`${route}${query}`, { Cookie: cookie }),
        env,
      )
      assert.equal(res.status, 400)
    }
  }
})

test("authorized forwards sanitized pilot entry", async () => {
  const spoofedHeader = encodeURIComponent(
    JSON.stringify({ id: "B".repeat(43), name: "Spoofed", colo: "SFO" }),
  )
  for (const route of ROUTES) {
    let forwarded = null
    const env = positiveEnv({
      idFromName: (k) => k,
      get: () => ({
        fetch: (request) => {
          forwarded = request
          return new Response(null, { status: 403 })
        },
      }),
    })
    const req = room(`${route}${VALID_QUERY}`, {
      Cookie: cookie,
      "X-Pilot-Entry": spoofedHeader,
    })
    Object.defineProperty(req, "cf", { value: { colo: "HKG" } })

    const res = await worker.fetch(req, env)
    assert.equal(res.status, 403)
    assert.ok(forwarded)
    assert.notEqual(forwarded, req)
    assert.equal(forwarded.headers.get("Cookie"), null)

    const rawEntry = forwarded.headers.get("X-Pilot-Entry")
    assert.ok(rawEntry)
    assert.notEqual(rawEntry, spoofedHeader)

    const entry = JSON.parse(decodeURIComponent(rawEntry))
    assert.equal(entry.id, "A".repeat(43))
    assert.equal(entry.name, "Server")
    assert.equal(entry.colo, "HKG")
  }
})

test("authorized omits spoofed colo without cf", async () => {
  const spoofedHeader = encodeURIComponent(
    JSON.stringify({ id: "B".repeat(43), name: "Spoofed", colo: "SFO" }),
  )
  let forwarded = null
  const env = positiveEnv({
    idFromName: (k) => k,
    get: () => ({
      fetch: (request) => {
        forwarded = request
        return new Response(null, { status: 403 })
      },
    }),
  })
  const req = room(`quick${VALID_QUERY}`, {
    Cookie: cookie,
    "X-Pilot-Entry": spoofedHeader,
  })

  const res = await worker.fetch(req, env)
  assert.equal(res.status, 403)
  assert.ok(forwarded)
  assert.equal(forwarded.headers.get("Cookie"), null)

  const entry = JSON.parse(
    decodeURIComponent(forwarded.headers.get("X-Pilot-Entry")),
  )
  assert.equal(entry.name, "Server")
  assert.notEqual(entry.colo, "SFO")
  assert.ok(entry.colo === undefined || entry.colo === null)
})

test("revoked account aborts public retry", async () => {
  let admitCalls = 0
  let roomAttempts = 0
  const env = {
    PILOTS: {
      idFromName: (k) => k,
      get: () => ({
        admit: async () => {
          admitCalls += 1
          if (admitCalls === 1) {
            return {
              id: "A".repeat(43),
              name: "Server",
              expiresAt: Date.now() + 60000,
            }
          }
          return null
        },
      }),
    },
    ROOMS: {
      idFromName: (k) => k,
      get: () => ({
        fetch: () => {
          roomAttempts += 1
          return new Response(null, { status: 409 })
        },
      }),
    },
  }

  const res = await worker.fetch(
    room(`quick${VALID_QUERY}`, { Cookie: cookie }),
    env,
  )
  assert.equal(res.status, 401)
  assert.equal(roomAttempts, 1)
  assert.equal(admitCalls, 2)
})

test('POST /auth/guest issues ephemeral guest cookie, reuses without burning rate, never downgrades authed pilots, and clears stale cookies', async () => {
  const guestToken = '7'.repeat(64)
  const guestCookieStr = '__Host-Pilot-Guest=' + guestToken
  const expiresAt = Date.now() + 2 * 60 * 60 * 1000
  let issueCalls = 0
  const env = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        session: async digest => (digest ? {pilot: null} : {pilot: null}),
        guestSession: async () => ({pilot: {name: 'Guest 4242', guest: true}, expiresAt}),
        issueGuest: async () => {
          issueCalls += 1
          return {pilot: {name: 'Guest 1010', guest: true}, expiresAt, token: guestToken}
        }
      })
    },
    ROOMS: {idFromName: wrong, get: wrong}
  }

  // Cross-site POST /auth/guest is rejected
  const cross = await worker.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}', headers: {Origin: 'https://evil.example', 'Content-Type': 'application/json'}
  }), env)
  assert.equal(cross.status, 403)

  // Fresh anonymous POST /auth/guest mints __Host-Pilot-Guest
  const minted = await worker.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json'}
  }), env)
  assert.equal(minted.status, 200)
  assert.equal(issueCalls, 1)
  const mintedData = await minted.json()
  assert.deepEqual(mintedData.pilot, {name: 'Guest 1010', guest: true})
  assert.equal(mintedData.expiresAt, expiresAt)
  assert.match(minted.headers.get('Set-Cookie'), /^__Host-Pilot-Guest=7{64}; Max-Age=7200; Path=\/; HttpOnly; SameSite=Lax; Secure$/)

  // Calling POST /auth/guest again with valid guest cookie reuses without burning rate limit
  const reused = await worker.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: guestCookieStr}
  }), env)
  assert.equal(reused.status, 200)
  assert.equal(issueCalls, 1)
  assert.equal(reused.headers.get('Set-Cookie'), null)
  assert.deepEqual((await reused.json()).pilot, {name: 'Guest 4242', guest: true})

  // Stale __Host-Pilot cookie gets cleared when minting fresh guest
  const staleRes = await worker.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: cookie}
  }), {
    ...env,
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        session: async () => ({pilot: null}),
        guestSession: async () => ({pilot: null}),
        issueGuest: async () => ({pilot: {name: 'Guest 2020', guest: true}, expiresAt, token: guestToken})
      })
    }
  })
  assert.equal(staleRes.status, 200)
  const staleCookies = staleRes.headers.getSetCookie()
  assert.ok(staleCookies.some(c => c.startsWith('__Host-Pilot=; Max-Age=0')))
  assert.ok(staleCookies.some(c => c.startsWith('__Host-Pilot-Guest=' + guestToken)))

  // Valid authed pilot NEVER gets downgraded to guest
  const authedEnv = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        session: async () => ({pilot: {name: 'Real Ace'}, expiresAt}),
        issueGuest: async () => assert.fail('must not issue guest for authed pilot')
      })
    },
    ROOMS: {idFromName: wrong, get: wrong}
  }
  const kept = await worker.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: cookie}
  }), authedEnv)
  assert.equal(kept.status, 200)
  assert.equal(kept.headers.get('Set-Cookie'), null)
  assert.deepEqual((await kept.json()).pilot, {name: 'Real Ace'})

  // Rate limit -> 429, maintenance -> 503, paused -> 503
  for (const [error, status] of [['rate', 429], ['maintenance', 503], ['paused', 503]]) {
    const errRes = await worker.fetch(new Request(origin + '/auth/guest', {
      method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json'}
    }), {
      PILOTS: {idFromName: k => k, get: () => ({issueGuest: async () => ({error, message: 'busy'})})},
      ROOMS: {idFromName: wrong, get: wrong}
    })
    assert.equal(errRes.status, status, error)
  }
})

test('GET /auth/session, POST /auth/logout, and passkey verify handle guest cookies cleanly', async () => {
  const guestToken = '6'.repeat(64)
  const guestCookieStr = '__Host-Pilot-Guest=' + guestToken
  const expiresAt = Date.now() + 3600_000
  const loggedOut = []
  const env = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        session: async () => ({pilot: null}),
        guestSession: async () => ({pilot: {name: 'Guest 7777', guest: true}, expiresAt}),
        logout: async digest => { loggedOut.push(digest); return {pilot: null} },
        verify: async () => ({pilot: {name: 'New Passkey'}, expiresAt, token: '5'.repeat(64)})
      })
    },
    ROOMS: {idFromName: wrong, get: wrong}
  }

  // GET /auth/session returns guest when only guest cookie present (no Set-Cookie renewal)
  const sessRes = await worker.fetch(new Request(origin + '/auth/session', {headers: {Cookie: guestCookieStr}}), env)
  assert.equal(sessRes.status, 200)
  assert.equal(sessRes.headers.get('Set-Cookie'), null)
  const sessData = await sessRes.json()
  assert.deepEqual(sessData.pilot, {name: 'Guest 7777', guest: true})
  assert.ok(sessData.binding)

  // POST /auth/logout revokes both tokens and clears both cookies
  const outRes = await worker.fetch(new Request(origin + '/auth/logout', {
    method: 'POST', body: '{}', headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: `${cookie}; ${guestCookieStr}`}
  }), env)
  assert.equal(outRes.status, 200)
  assert.equal(loggedOut.length, 2)
  const outCookies = outRes.headers.getSetCookie()
  assert.ok(outCookies.some(c => c.startsWith('__Host-Pilot=; Max-Age=0')))
  assert.ok(outCookies.some(c => c.startsWith('__Host-Pilot-Guest=; Max-Age=0')))

  // Passkey verify revokes old guest and clears __Host-Pilot-Guest while setting __Host-Pilot
  loggedOut.length = 0
  const verRes = await worker.fetch(new Request(origin + '/auth/login/verify', {
    method: 'POST', body: JSON.stringify({flow: '1'.repeat(64), credential: {}}),
    headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: guestCookieStr}
  }), env)
  assert.equal(verRes.status, 200)
  assert.equal(loggedOut.length, 1)
  const verCookies = verRes.headers.getSetCookie()
  assert.ok(verCookies.some(c => c.startsWith('__Host-Pilot=' + '5'.repeat(64))))
  assert.ok(verCookies.some(c => c.startsWith('__Host-Pilot-Guest=; Max-Age=0')))
})

test('guest cookie admits ONLY public open-world /battle/flight and /battle/pvp and fails closed (401) on 5v5, private rooms, follow invites, and profile rename', async () => {
  const guestToken = '8'.repeat(64)
  const guestCookieStr = '__Host-Pilot-Guest=' + guestToken
  let forwarded = null
  const guestEnv = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        admit: async () => null,
        admitFollow: async () => null,
        admitGuest: async (_hash, shard, mode) => {
          assert.ok(mode === 'flight' || mode === 'pvp')
          assert.match(shard, new RegExp(`^v[23]\\/${mode}\\/`))
          return {id: 'G'.repeat(43), name: 'Guest 5555', expiresAt: Date.now() + 60_000, guest: true}
        },
        rename: async () => assert.fail('guest must never reach rename')
      })
    },
    ROOMS: {
      idFromName: k => k,
      get: () => ({
        fetch: req => {
          forwarded = req
          return new Response(null, {status: 200})
        }
      })
    }
  }

  // Positive: /battle/flight and /battle/pvp admit guest and pass readEntry() with guest: true
  for (const openPath of ['flight?v=3&role=0&ow=1', 'pvp?v=3&role=0&ow=1']) {
    forwarded = null
    const res = await worker.fetch(room(openPath, {Cookie: guestCookieStr}), guestEnv)
    assert.equal(res.status, 200, openPath)
    assert.ok(forwarded)
    const parsedEntry = readEntry(forwarded)
    assert.ok(parsedEntry)
    assert.equal(parsedEntry.guest, true)
    assert.equal(parsedEntry.name, 'Guest 5555')
  }

  // Positive even when stale __Host-Pilot cookie is also present on /battle/pvp
  forwarded = null
  const mixedRes = await worker.fetch(room('pvp?v=3&role=0&ow=1', {Cookie: `${cookie}; ${guestCookieStr}`}), guestEnv)
  assert.equal(mixedRes.status, 200)
  assert.equal(readEntry(forwarded).guest, true)

  // Negative: every non-public-open-world room MUST return 401 and never touch ROOMS
  const strictEnv = {
    PILOTS: guestEnv.PILOTS,
    ROOMS: {idFromName: wrong, get: wrong}
  }
  const blockedRoutes = [
    'quick?v=3&role=0',
    'relay?v=3&role=0',
    'clash?v=3&role=0',
    `${HEX32}?v=3&role=0`,
    `air-${HEX32}?v=3&role=0`,
    `fly-r0-${HEX32}?v=3&role=0`,
    `ffa-r0-${HEX32}?v=3&role=0`,
    `city-r0-${HEX32}?v=3&role=0`,
    `fw-f-${HEX32}?v=3&role=0&ow=1`,
    `fw-p-${HEX32}?v=3&role=0&ow=1`
  ]
  for (const r of blockedRoutes) {
    const res = await worker.fetch(room(r, {Cookie: guestCookieStr}), strictEnv)
    assert.equal(res.status, 401, 'guest must be rejected on /battle/' + r)
  }

  // Negative: POST /auth/profile MUST return 401 for guest cookie
  const profileRes = await worker.fetch(new Request(origin + '/auth/profile', {
    method: 'POST',
    body: JSON.stringify({name: 'Hacked'}),
    headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: guestCookieStr}
  }), strictEnv)
  assert.equal(profileRes.status, 401)
})
