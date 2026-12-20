import {guestCookie,readGuestToken,sessionCookie} from './auth-scope.mjs'
import {hash} from './auth-digest.mjs'

const FLOW_TTL_SEC = 10 * 60
const JWKS_TTL_MS = 5 * 60_000
const JWKS_ROTATE_COOLDOWN_MS = 5_000
const CLOCK_SKEW_SEC = 60
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ALLOWED_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])
const B64URL_RE = /^[A-Za-z0-9_-]+$/
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', {fatal: true})

const jwksCache = new Map()
export function clearGoogleJwksCache() {
  jwksCache.clear()
}

export function googleConfigured(env) {
  return Boolean(
    typeof env?.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID.trim() &&
    typeof env?.GOOGLE_CLIENT_SECRET === 'string' && env.GOOGLE_CLIENT_SECRET.trim()
  )
}

function siteOf(request) {
  const url = new URL(request.url)
  const local = url.protocol === 'http:' && url.hostname === 'localhost'
  if (!local && url.origin !== 'https://sd-gundam-studio.tomtang3.ai') return null
  return {
    url,
    local,
    cookie: local ? 'Pilot-local' : '__Host-Pilot',
    oauthCookie: local ? 'Pilot-oauth-local' : '__Host-Pilot-OAuth'
  }
}

function b64urlEncode(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64urlDecode(segment) {
  if (typeof segment !== 'string' || !segment || !B64URL_RE.test(segment) || segment.length % 4 === 1) return null
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4)
    const bin = atob(padded)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

function randomB64url(byteLen = 32) {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(byteLen)))
}

function constantEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function oauthCookieHeader(site, value, maxAge = FLOW_TTL_SEC) {
  return `${site.oauthCookie}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${site.local ? '' : '; Secure'}`
}

function readCookieValue(request, name) {
  const raw = request.headers.get('Cookie')
  if (!raw || raw.length > 16384) return null
  let found = null
  for (const part of raw.split(';')) {
    const item = part.trim()
    const split = item.indexOf('=')
    if (split <= 0) continue
    if (item.slice(0, split).trim() !== name) continue
    const val = item.slice(split + 1)
    if (!val || found !== null) return null
    found = val
  }
  return found
}

async function hmacKey(env) {
  const secret = (typeof env?.OAUTH_FLOW_SECRET === 'string' && env.OAUTH_FLOW_SECRET.trim())
    ? env.OAUTH_FLOW_SECRET.trim()
    : 'oauth-flow:' + (env?.GOOGLE_CLIENT_SECRET || '')
  return crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify'])
}

async function signFlow(env, payload) {
  const body = b64urlEncode(encoder.encode(JSON.stringify(payload)))
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), encoder.encode(body))
  return body + '.' + b64urlEncode(new Uint8Array(sig))
}

async function readFlow(env, token, nowMs) {
  if (typeof token !== 'string' || token.length > 2048) return null
  const dot = token.indexOf('.')
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return null
  const body = token.slice(0, dot)
  const sigBytes = b64urlDecode(token.slice(dot + 1))
  if (!sigBytes) return null
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(env), sigBytes, encoder.encode(body))
  if (!valid) return null
  try {
    const bytes = b64urlDecode(body)
    if (!bytes) return null
    const data = JSON.parse(decoder.decode(bytes))
    if (!data || typeof data.state !== 'string' || typeof data.nonce !== 'string' ||
        typeof data.verifier !== 'string' || typeof data.exp !== 'number' || data.exp <= nowMs) return null
    return data
  } catch {
    return null
  }
}

function redirectResponse(location, cookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer'
  })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, {status: 303, headers})
}

async function fetchGoogleKey(jwksUrl, kid, nowMs, fetchFn) {
  const cached = jwksCache.get(jwksUrl)
  if (cached && nowMs < cached.expiresAt) {
    const key = cached.keys.get(kid)
    if (key) return key
    if (nowMs - cached.fetchedAt < JWKS_ROTATE_COOLDOWN_MS) return null
  }
  const res = await fetchFn(jwksUrl, {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(8000)})
  if (!res?.ok) return null
  const body = await res.json()
  if (!Array.isArray(body?.keys)) return null
  const keys = new Map()
  for (const jwk of body.keys) {
    if (!jwk || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || !jwk.kid) continue
    if (jwk.alg && jwk.alg !== 'RS256') continue
    if (jwk.use && jwk.use !== 'sig') continue
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']
      )
      keys.set(jwk.kid, cryptoKey)
    } catch {}
  }
  jwksCache.set(jwksUrl, {keys, expiresAt: nowMs + JWKS_TTL_MS, fetchedAt: nowMs})
  return keys.get(kid) ?? null
}

export async function verifyGoogleIdToken(idToken, {clientId, nonce, nowMs = Date.now(), jwksUrl = GOOGLE_JWKS_URL, fetchFn = globalThis.fetch}) {
  if (typeof idToken !== 'string' || idToken.length > 16384) return null
  const parts = idToken.split('.')
  if (parts.length !== 3) return null
  const [rawHeader, rawPayload, rawSig] = parts
  const headerBytes = b64urlDecode(rawHeader)
  const payloadBytes = b64urlDecode(rawPayload)
  const sigBytes = b64urlDecode(rawSig)
  if (!headerBytes || !payloadBytes || !sigBytes) return null
  let header, payload
  try {
    header = JSON.parse(decoder.decode(headerBytes))
    payload = JSON.parse(decoder.decode(payloadBytes))
  } catch {
    return null
  }
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) return null
  if (!ALLOWED_ISSUERS.has(payload?.iss)) return null
  const audMatch = Array.isArray(payload.aud) ? payload.aud.includes(clientId) : payload.aud === clientId
  if (!audMatch) return null
  const nowSec = Math.floor(nowMs / 1000)
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp + CLOCK_SKEW_SEC <= nowSec) return null
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf - CLOCK_SKEW_SEC > nowSec)) return null
  if (!constantEqual(payload.nonce, nonce)) return null
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) return null
  const key = await fetchGoogleKey(jwksUrl, header.kid, nowMs, fetchFn)
  if (!key) return null
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, sigBytes, encoder.encode(rawHeader + '.' + rawPayload)
  )
  if (!ok) return null
  return {
    sub: payload.sub,
    name: typeof payload.given_name === 'string' && payload.given_name.trim()
      ? payload.given_name
      : (typeof payload.name === 'string' ? payload.name : '')
  }
}

export async function startGoogleAuth(request, env, accountsStub, deps = {}) {
  const site = siteOf(request)
  if (!site) return new Response('Forbidden', {status: 403})
  if (request.method !== 'GET') return new Response('Method not allowed', {status: 405})
  if (!googleConfigured(env)) return redirectResponse('/play#auth_error=google_unavailable')
  const nowMs = deps.nowMs ?? Date.now()
  if (typeof accountsStub?.checkRate === 'function') {
    let allowed
    try {
      allowed = await accountsStub.checkRate('login', request.headers.get('CF-Connecting-IP') ?? 'local')
    } catch {
      console.warn({event: 'google_login_failure', stage: 'rate_limit', reason: 'unavailable'})
      return redirectResponse('/play#auth_error=unavailable')
    }
    if (!allowed) return redirectResponse('/play#auth_error=rate')
  }
  const state = randomB64url(32)
  const nonce = randomB64url(32)
  const verifier = randomB64url(32)
  const challengeBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)))
  const challenge = b64urlEncode(challengeBytes)
  const flowCookieValue = await signFlow(env, {state, nonce, verifier, exp: nowMs + FLOW_TTL_SEC * 1000})
  const authUrl = new URL(deps.authUrl || GOOGLE_AUTH_URL)
  authUrl.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID.trim(),
    redirect_uri: site.url.origin + '/auth/google/callback',
    response_type: 'code',
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  }).toString()
  return redirectResponse(authUrl.href, [oauthCookieHeader(site, flowCookieValue)])
}

export async function finishGoogleAuth(request, env, accountsStub, deps = {}) {
  const site = siteOf(request)
  if (!site) return new Response('Forbidden', {status: 403})
  if (request.method !== 'GET') return new Response('Method not allowed', {status: 405})
  const clearFlow = oauthCookieHeader(site, '', 0)
  const fail = (reason, stage) => {
    console.warn({event: 'google_login_failure', stage, reason})
    return redirectResponse('/play#auth_error=' + reason, [clearFlow])
  }
  if (!googleConfigured(env)) return fail('google_unavailable', 'config')
  const nowMs = deps.nowMs ?? Date.now()
  const flow = await readFlow(env, readCookieValue(request, site.oauthCookie), nowMs)
  if (!flow) return fail('unverified', 'flow_cookie')
  const stateParam = site.url.searchParams.get('state')
  if (!constantEqual(flow.state, stateParam)) return fail('unverified', 'state')
  if (site.url.searchParams.get('error') === 'access_denied') return fail('google_cancelled', 'consent')
  const code = site.url.searchParams.get('code')
  if (!code || code.length > 2048) return fail('unverified', 'missing_code')
  const fetchFn = deps.fetchFn ?? globalThis.fetch
  const clientId = env.GOOGLE_CLIENT_ID.trim()
  let idToken
  try {
    const tokenRes = await fetchFn(deps.tokenUrl || GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        code,
        code_verifier: flow.verifier,
        client_id: clientId,
        client_secret: env.GOOGLE_CLIENT_SECRET.trim(),
        redirect_uri: site.url.origin + '/auth/google/callback',
        grant_type: 'authorization_code'
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    })
    if (!tokenRes?.ok) return fail('unverified', 'token_exchange')
    const tokenJson = await tokenRes.json()
    idToken = tokenJson?.id_token
  } catch {
    return fail('unavailable', 'token_exchange')
  }
  let verified
  try {
    verified = await verifyGoogleIdToken(idToken, {
      clientId,
      nonce: flow.nonce,
      nowMs,
      jwksUrl: deps.jwksUrl || GOOGLE_JWKS_URL,
      fetchFn
    })
  } catch {
    return fail('unavailable', 'identity_verify')
  }
  if (!verified) return fail('unverified', 'identity_verify')
  let result
  try {
    result = await accountsStub.loginGoogle(verified.sub, verified.name)
  } catch {
    return fail('unavailable', 'session_issue')
  }
  if (!result || result.error || !result.token) return fail('unavailable', 'session_issue')
  const gToken = readGuestToken(request, site)
  if (gToken && typeof accountsStub?.logout === 'function') {
    try { await accountsStub.logout(await hash(gToken)) } catch {}
  }
  return redirectResponse('/play#auth_ok=google', [clearFlow, sessionCookie(site, result.token), guestCookie(site, '')])
}
