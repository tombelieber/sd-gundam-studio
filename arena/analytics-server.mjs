import {checkSite, HttpError, readBody, readToken} from './auth-scope.mjs'

const ALLOWED_EVENTS = new Set([
  'session_started',
  'hangar_viewed',
  'solo_started',
  'online_cta_clicked',
  'auth_shown',
  'auth_started',
  'auth_completed',
  'auth_failed',
  'room_joined',
  'room_join_failed',
  'play_milestone',
  'session_summary',
  'invite_copied',
  'invite_landed',
  'lobby_opened',
  'boot_error'
])

const ALLOWED_PROPS = new Set([
  'locale',
  'device',
  'in_app',
  'referrer_host',
  'invite',
  'mode',
  'source',
  'action',
  'provider',
  'reason',
  'region',
  'private_room',
  'multiplayer',
  'room_players',
  'room_peak_players',
  'play_sec',
  'smooth',
  'had_freeze',
  'leave_reason',
  'actions',
  'invite_kind',
  'milestone',
  'boot_stage',
  'error_detail',
  'guest',
  'utm_source'
])

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const SAFE_STR_RE = /^[A-Za-z0-9._:-]{0,80}$/
const MAX_BATCH = 10
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60_000
const encoder = new TextEncoder()

let cachedKey = null
async function hmacSign(secret, scope, value) {
  if (!cachedKey || cachedKey.secret !== secret) {
    cachedKey = {
      secret,
      key: crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign'])
    }
  }
  const key = await cachedKey.key
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(scope + '\0' + value))
  return new Uint8Array(sig)
}

function toHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

function uuidFromBytes(bytes) {
  const copy = bytes.slice(0, 16)
  copy[6] = (copy[6] & 0x0f) | 0x80
  copy[8] = (copy[8] & 0x3f) | 0x80
  const hex = toHex(copy)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function posthogReady(env) {
  return Boolean(
    typeof env?.POSTHOG_PROJECT_TOKEN === 'string' && env.POSTHOG_PROJECT_TOKEN.startsWith('phc_') &&
    typeof env?.ANALYTICS_ID_KEY === 'string' && env.ANALYTICS_ID_KEY.length >= 32 &&
    env.POSTHOG_EXPORT_ENABLED !== 'false' && env.POSTHOG_EXPORT_ENABLED !== false
  )
}

export function trackingAllowed(request) {
  return request.headers.get('Sec-GPC') !== '1' && request.headers.get('DNT') !== '1'
}

function sanitizeProps(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!ALLOWED_PROPS.has(k)) continue
    if (typeof v === 'boolean') out[k] = v
    else if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 86400) out[k] = v
    else if (typeof v === 'string' && SAFE_STR_RE.test(v)) out[k] = v
  }
  return out
}

export function validateAnalyticsBatch(body, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (typeof body.visitId !== 'string' || !UUID_RE.test(body.visitId)) return null
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_BATCH) return null
  const qa = body.qa === true
  const events = []
  for (const item of body.events) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    if (typeof item.event !== 'string' || !ALLOWED_EVENTS.has(item.event)) return null
    if (typeof item.id !== 'string' || !UUID_RE.test(item.id)) return null
    if (typeof item.ts !== 'number' || !Number.isSafeInteger(item.ts) ||
        item.ts < now - SEVEN_DAYS_MS || item.ts > now + 120_000) return null
    const properties = sanitizeProps(item.properties)
    if (item.event === 'auth_failed' && !properties.reason) {
      properties.reason = 'unknown'
    }
    if (item.event === 'boot_error' && !properties.reason) {
      properties.reason = 'init_failed'
    }
    events.push({
      id: item.id.toLowerCase(),
      event: item.event,
      ts: item.ts,
      properties
    })
  }
  return {visitId: body.visitId.toLowerCase(), qa, events}
}

export async function handleAnalyticsRequest(request, env, ctx, fetchFn = globalThis.fetch) {
  let site
  try {
    site = checkSite(request, 'POST')
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 403
    return new Response(null, {status, headers: {'Cache-Control': 'no-store'}})
  }
  if (!trackingAllowed(request)) {
    return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}})
  }
  let body
  try {
    body = await readBody(request)
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 400
    return new Response(null, {status, headers: {'Cache-Control': 'no-store'}})
  }
  const parsed = validateAnalyticsBatch(body)
  if (!parsed) {
    return new Response(null, {status: 400, headers: {'Cache-Control': 'no-store'}})
  }
  if (!posthogReady(env)) {
    return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}})
  }
  const sessionToken = readToken(request, site)
  const identity = sessionToken ? 'player' : 'visit'
  const actor = sessionToken || parsed.visitId
  const scope = identity + (parsed.qa ? ':qa' : '')
  const secret = env.ANALYTICS_ID_KEY
  const host = (typeof env.POSTHOG_HOST === 'string' && env.POSTHOG_HOST.trim())
    ? env.POSTHOG_HOST.trim().replace(/\/+$/, '')
    : 'https://us.i.posthog.com'

  const send = (async () => {
    try {
      const actorHash = toHex(await hmacSign(secret, scope, actor))
      const distinctId = `sd_gundam:${identity}:${actorHash}`
      const batch = await Promise.all(parsed.events.map(async entry => {
        const uuid = uuidFromBytes(await hmacSign(secret, 'event', `${scope}:${distinctId}:${entry.event}:${entry.id}`))
        return {
          event: 'sd_gundam_' + entry.event,
          uuid,
          distinct_id: distinctId,
          timestamp: new Date(entry.ts).toISOString(),
          properties: {
            ...entry.properties,
            product: 'sd_gundam_studio',
            environment: env.ANALYTICS_ENVIRONMENT || 'production',
            schema_version: 1,
            audience: parsed.qa ? 'internal' : 'unknown',
            is_qa: parsed.qa,
            identity_type: identity,
            capture_source: 'web',
            $process_person_profile: identity === 'player'
          }
        }
      }))
      const res = await fetchFn(host + '/batch/', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({api_key: env.POSTHOG_PROJECT_TOKEN, batch}),
        redirect: 'manual',
        signal: AbortSignal.timeout(2500)
      })
      if (!res?.ok) console.warn({event: 'studio_posthog_delivery_failed', status: res?.status ?? 0, count: batch.length})
    } catch {
      console.warn({event: 'studio_posthog_delivery_failed', count: parsed.events.length})
    }
  })()

  if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(send)
  else await send
  return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}})
}
