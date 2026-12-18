const TOKEN_MAX_LEN = 16384
const COOKIE_HEADER_MAX_LEN = 16384
const JWKS_TTL_MS = 5 * 60_000
const JWKS_ROTATE_COOLDOWN_MS = 5_000
const CLOCK_SKEW_SEC = 60
const B64URL_RE = /^[A-Za-z0-9_-]+$/
const ACCESS_COOKIE = 'CF_Authorization'

const utf8Decoder = new TextDecoder('utf-8', { fatal: true })
const utf8Encoder = new TextEncoder()
const jwksCache = new Map()

/** Clear cached Cloudflare Access public keys (used in unit tests). */
export function clearJwksCache() {
  jwksCache.clear()
}

function readAccessCookie(request) {
  const raw = request.headers.get('Cookie')
  if (!raw || raw.length > COOKIE_HEADER_MAX_LEN) return null
  let found = null
  for (const part of raw.split(';')) {
    const item = part.trim()
    const split = item.indexOf('=')
    if (split <= 0) continue
    const name = item.slice(0, split).trim()
    if (name !== ACCESS_COOKIE) continue
    const value = item.slice(split + 1).trim()
    if (!value || found !== null) return null
    found = value
  }
  return found
}

function readAccessToken(request) {
  const headerToken = request.headers.get('cf-access-jwt-assertion')?.trim()
  if (headerToken) return headerToken
  return readAccessCookie(request)
}

function normalizeIssuer(raw) {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/\/+$/, '')
  if (!cleaned) return null
  try {
    const url = new URL(cleaned)
    if (url.protocol !== 'https:' || !url.hostname || url.origin !== cleaned) return null
    return cleaned
  } catch {
    return null
  }
}

function decodeBase64UrlBytes(segment) {
  if (!segment || !B64URL_RE.test(segment) || segment.length % 4 === 1) return null
  const padLen = (4 - (segment.length % 4)) % 4
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen)
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function decodeJwtObject(segment) {
  try {
    const bytes = decodeBase64UrlBytes(segment)
    if (!bytes) return null
    const parsed = JSON.parse(utf8Decoder.decode(bytes))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed
  } catch {
    return null
  }
}

function parseJwtParts(token) {
  if (typeof token !== 'string' || !token || token.length > TOKEN_MAX_LEN) return null
  const dot1 = token.indexOf('.')
  if (dot1 <= 0) return null
  const dot2 = token.indexOf('.', dot1 + 1)
  if (dot2 <= dot1 + 1 || token.indexOf('.', dot2 + 1) !== -1) return null

  const rawHeader = token.slice(0, dot1)
  const rawPayload = token.slice(dot1 + 1, dot2)
  const rawSig = token.slice(dot2 + 1)
  const header = decodeJwtObject(rawHeader)
  const payload = decodeJwtObject(rawPayload)
  const sigBytes = decodeBase64UrlBytes(rawSig)
  if (!header || !payload || !sigBytes) return null

  return {
    header,
    payload,
    sigBytes,
    signingInput: token.slice(0, dot2)
  }
}

function validateClaims(header, payload, expectedIssuer, expectedAud, nowMs) {
  if (header.alg !== 'RS256') return false
  if (typeof header.kid !== 'string' || !header.kid || header.kid.length > 128) return false

  const claimIssuer = normalizeIssuer(payload.iss)
  if (!claimIssuer || claimIssuer !== expectedIssuer) return false

  const audMatches = Array.isArray(payload.aud)
    ? payload.aud.includes(expectedAud)
    : payload.aud === expectedAud
  if (!audMatches) return false

  const nowSec = Math.floor(nowMs / 1000)
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp + CLOCK_SKEW_SEC <= nowSec) {
    return false
  }
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf - CLOCK_SKEW_SEC > nowSec) {
      return false
    }
  }
  return true
}

async function importAccessKeys(keys) {
  const imported = new Map()
  for (const jwk of keys) {
    if (!jwk || typeof jwk !== 'object' || jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || !jwk.kid) continue
    if (jwk.alg && jwk.alg !== 'RS256') continue
    if (jwk.use && jwk.use !== 'sig') continue
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      )
      imported.set(jwk.kid, cryptoKey)
    } catch {
      // Ignore malformed/unsupported keys in the JWKS array while validating remaining keys.
    }
  }
  return imported
}

async function fetchVerifyKey(issuer, kid, nowMs, fetchFn) {
  const cached = jwksCache.get(issuer)
  if (cached && nowMs < cached.expiresAt) {
    const key = cached.keys.get(kid)
    if (key) return { key, status: 200 }
    if (nowMs - cached.fetchedAt < JWKS_ROTATE_COOLDOWN_MS) {
      return { key: null, status: 403 }
    }
  }

  let res
  try {
    res = await (fetchFn ?? globalThis.fetch)(issuer + '/cdn-cgi/access/certs', {
      headers: { Accept: 'application/json' }
    })
  } catch {
    return { key: null, status: 503 }
  }
  if (!res?.ok) return { key: null, status: 503 }

  let body
  try {
    body = await res.json()
  } catch {
    return { key: null, status: 503 }
  }
  if (!Array.isArray(body?.keys)) return { key: null, status: 503 }

  const imported = await importAccessKeys(body.keys)
  jwksCache.set(issuer, {
    keys: imported,
    expiresAt: nowMs + JWKS_TTL_MS,
    fetchedAt: nowMs
  })

  const key = imported.get(kid) ?? null
  return { key, status: key ? 200 : 403 }
}

/**
 * Verify Cloudflare Access RS256 JWT on admin telemetry endpoints.
 * Localhost without Access secrets allows local dev; non-local hosts always fail closed.
 */
export async function verifyMonitorAccess(request, env, isLocal, options = {}) {
  const rawAud = typeof env?.MONITOR_ACCESS_AUD === 'string' ? env.MONITOR_ACCESS_AUD.trim() : ''
  const rawIssuer = typeof env?.MONITOR_ACCESS_ISSUER === 'string' ? env.MONITOR_ACCESS_ISSUER.trim() : ''
  if (isLocal && !rawAud && !rawIssuer) return { ok: true, local: true, sub: '' }

  const expectedIssuer = normalizeIssuer(rawIssuer)
  if (!rawAud || !expectedIssuer) return { ok: false, status: 403 }

  const token = readAccessToken(request)
  if (!token) return { ok: false, status: 401 }

  const parsed = parseJwtParts(token)
  if (!parsed) return { ok: false, status: 403 }

  const nowMs = options.nowMs ?? Date.now()
  if (!validateClaims(parsed.header, parsed.payload, expectedIssuer, rawAud, nowMs)) {
    return { ok: false, status: 403 }
  }

  const { key, status } = await fetchVerifyKey(expectedIssuer, parsed.header.kid, nowMs, options.fetchFn)
  if (!key) return { ok: false, status }

  let verified = false
  try {
    verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      parsed.sigBytes,
      utf8Encoder.encode(parsed.signingInput)
    )
  } catch {
    verified = false
  }
  if (!verified) return { ok: false, status: 403 }

  return {
    ok: true,
    local: Boolean(isLocal),
    sub: typeof parsed.payload.sub === 'string' ? parsed.payload.sub : ''
  }
}
