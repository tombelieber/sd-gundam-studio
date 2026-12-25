import {checkSite, HttpError, isPreviewSiteOrigin, readBody, readGuestToken, readToken} from './auth-scope.mjs'
import {hash} from './auth-digest.mjs'
import {callDoWithRetry, DO_RETRY_DELAYS_MS} from './do-retry.mjs'
import {isServerQaRequest, qaCookieHeader} from './qa-guard.mjs'
import {createRateWindow} from './rate-window.mjs'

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
  'room_reconnected',
  'play_milestone',
  'session_summary',
  'invite_copied',
  'invite_landed',
  'lobby_opened',
  'locale_changed',
  'boot_error'
])

const ALLOWED_PROPS = new Set([
  'locale',
  'from_locale',
  'locale_source',
  'browser_language',
  'browser_language_prefix',
  'browser_languages',
  'device',
  'in_app',
  'in_app_host',
  'timezone',
  'viewport_w',
  'viewport_h',
  'screen_w',
  'screen_h',
  'dpr',
  'orientation',
  'color_scheme',
  'pwa_standalone',
  'touch_points',
  'cpu_cores',
  'device_memory',
  'net_type',
  'pathname',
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
  'freeze_count',
  'entry_freeze',
  'backend',
  'leave_reason',
  'disconnect_reason',
  'reconnect_count',
  'attempt',
  'actions',
  'shots_fired',
  'hits',
  'kills',
  'invite_kind',
  'milestone',
  'boot_stage',
  'error_detail',
  'app_version',
  'guest',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term'
])

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const SAFE_STR_RE = /^[A-Za-z0-9._:,/+-]{0,120}$/
const SAFE_IP_RE = /^[0-9a-fA-F:.]{3,45}$/
const MAX_BATCH = 10
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60_000
const ANALYTICS_IP_WINDOW_MS = 60_000
const ANALYTICS_IP_LIMIT = 60
const analyticsIpLimiter = createRateWindow({windowMs: ANALYTICS_IP_WINDOW_MS, limit: ANALYTICS_IP_LIMIT, maxKeys: 4096})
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
  const qaPersist = body.qaPersist === true
  const qaClear = body.qaClear === true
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
  return {visitId: body.visitId.toLowerCase(), qa, qaPersist, qaClear, events}
}

function cleanHeaderToken(raw, maxLen = 64) {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/[^\w .-]+/g, '').slice(0, maxLen)
}

function parseAcceptLanguage(header) {
  if (typeof header !== 'string' || !header.trim()) return { primary: '', list: '' }
  const tags = []
  for (const part of header.split(',')) {
    const tag = part.split(';')[0].trim().replace(/_/g, '-')
    if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(tag) && !tags.includes(tag)) {
      tags.push(tag)
      if (tags.length >= 4) break
    }
  }
  return { primary: tags[0] || '', list: tags.join(',') }
}

export function parseUserAgent(ua = '') {
  const s = String(ua || '')
  if (!s) return {}
  let os = 'Unknown'
  let osVersion = ''
  const iosMatch = s.match(/(?:iPhone|iPad|iPod).*?OS (\d+[_\d]*)/i)
  const androidMatch = s.match(/Android\s+([\d.]+)/i)
  const macMatch = s.match(/Mac OS X (\d+[_\d]*)/i)
  const winMatch = s.match(/Windows NT ([\d.]+)/i)
  if (iosMatch) {
    os = /iPad/i.test(s) ? 'iPadOS' : 'iOS'
    osVersion = iosMatch[1].replace(/_/g, '.')
  } else if (androidMatch) {
    os = 'Android'
    osVersion = androidMatch[1]
  } else if (/CrOS/i.test(s)) {
    os = 'ChromeOS'
  } else if (macMatch) {
    os = 'Mac OS X'
    osVersion = macMatch[1].replace(/_/g, '.')
  } else if (winMatch) {
    os = 'Windows'
    osVersion = winMatch[1]
  } else if (/Linux/i.test(s)) {
    os = 'Linux'
  }

  let browser = 'Unknown'
  let browserVersion = ''
  const rules = [
    ['Threads In-App', /Barcelona\/([\d.]+)|Threads\/([\d.]+)/i],
    ['Instagram In-App', /Instagram\s*([\d.]*)/i],
    ['Facebook In-App', /(?:FBAV|FBAN)\/([\d.]+)/i],
    ['Line In-App', /Line\/([\d.]+)/i],
    ['WeChat', /MicroMessenger\/([\d.]+)/i],
    ['TikTok In-App', /(?:TikTok|BytedanceWebview|musical_ly)[/ ]?([\d.]*)/i],
    ['Edge', /Edg(?:A|iOS)?\/([\d.]+)/i],
    ['Samsung Internet', /SamsungBrowser\/([\d.]+)/i],
    ['Opera', /(?:OPR|OPT|OPiOS)\/([\d.]+)/i],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/i],
    ['Chrome iOS', /CriOS\/([\d.]+)/i],
    ['Chrome', /Chrome\/([\d.]+)/i],
    ['Mobile Safari', /Version\/([\d.]+).*Mobile.*Safari/i],
    ['Safari', /Version\/([\d.]+).*Safari/i],
    ['iOS WebView', /(?:iPhone|iPad|iPod).*AppleWebKit\/([\d.]+).*Mobile/i]
  ]
  for (const [name, re] of rules) {
    const m = s.match(re)
    if (m) {
      browser = name
      browserVersion = m[1] || m[2] || ''
      break
    }
  }
  const deviceType = /iPad|Tablet/i.test(s)
    ? 'Tablet'
    : /iPhone|iPod|Mobile|Android/i.test(s)
      ? 'Mobile'
      : 'Desktop'
  const out = { $device_type: deviceType }
  if (browser !== 'Unknown') out.$browser = browser
  if (browserVersion) out.$browser_version = browserVersion.slice(0, 24)
  if (os !== 'Unknown') out.$os = os
  if (osVersion) out.$os_version = osVersion.slice(0, 24)
  return out
}

const IN_APP_BROWSER_LABELS = {
  threads: 'Threads In-App',
  instagram: 'Instagram In-App',
  facebook: 'Facebook In-App',
  line: 'Line In-App',
  wechat: 'WeChat',
  tiktok: 'TikTok In-App'
}

export function normalizeClientIdentity(serverCtx, entryProps = {}) {
  const out = {}
  const os = serverCtx?.$os || ''
  const browser = serverCtx?.$browser || ''
  const inAppHost = typeof entryProps.in_app_host === 'string' ? entryProps.in_app_host.toLowerCase() : ''
  const touchPoints = typeof entryProps.touch_points === 'number' ? entryProps.touch_points : 0
  // iPadOS 13+ sends desktop Macintosh UA; promote using client-measured touch/tablet signals.
  if (os === 'Mac OS X' && (entryProps.device === 'tablet' || touchPoints > 1)) {
    out.$os = 'iPadOS'
    out.$device_type = 'Tablet'
  }
  if (inAppHost && Object.hasOwn(IN_APP_BROWSER_LABELS, inAppHost) && (!browser || browser === 'iOS WebView')) {
    out.$browser = IN_APP_BROWSER_LABELS[inAppHost]
  }
  return out
}

export function extractServerContext(request, site) {
  const ctx = {}
  const cf = request?.cf && typeof request.cf === 'object' ? request.cf : null
  const rawIp = (request.headers.get('CF-Connecting-IP') || '').trim()
  if (rawIp && SAFE_IP_RE.test(rawIp)) {
    ctx.$ip = rawIp
  } else {
    ctx.$geoip_disable = true
  }
  if (cf) {
    const country = typeof cf.country === 'string' && /^[A-Z]{2}$/.test(cf.country.toUpperCase()) ? cf.country.toUpperCase() : ''
    const continent = typeof cf.continent === 'string' && /^[A-Z]{2}$/.test(cf.continent.toUpperCase()) ? cf.continent.toUpperCase() : ''
    const region = cleanHeaderToken(cf.region, 64)
    const regionCode = cleanHeaderToken(cf.regionCode, 16)
    const city = cleanHeaderToken(cf.city, 64)
    const timezone = typeof cf.timezone === 'string' && /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+){0,3}$/.test(cf.timezone) ? cf.timezone : ''
    const colo = typeof cf.colo === 'string' && /^[A-Z]{3}$/.test(cf.colo.toUpperCase()) ? cf.colo.toUpperCase() : ''
    const httpProtocol = cleanHeaderToken(cf.httpProtocol, 16)
    const tlsVersion = cleanHeaderToken(cf.tlsVersion, 16)
    if (country) {
      ctx.cf_country = country
      if (!ctx.$ip) ctx.$geoip_country_code = country
    }
    if (continent) {
      ctx.cf_continent = continent
      if (!ctx.$ip) ctx.$geoip_continent_code = continent
    }
    if (region) {
      ctx.cf_region = region
      if (!ctx.$ip) ctx.$geoip_subdivision_1_name = region
    }
    if (regionCode) ctx.cf_region_code = regionCode
    if (city) {
      ctx.cf_city = city
      if (!ctx.$ip) ctx.$geoip_city_name = city
    }
    if (timezone) {
      ctx.cf_timezone = timezone
      if (!ctx.$ip) ctx.$geoip_time_zone = timezone
    }
    if (colo) ctx.cf_colo = colo
    if (httpProtocol) ctx.cf_http_protocol = httpProtocol
    if (tlsVersion) ctx.cf_tls_version = tlsVersion
  }
  const acceptLang = parseAcceptLanguage(request.headers.get('Accept-Language') || '')
  if (acceptLang.primary) ctx.accept_language_primary = acceptLang.primary
  if (acceptLang.list) ctx.accept_language = acceptLang.list
  Object.assign(ctx, parseUserAgent(request.headers.get('User-Agent') || ''))
  try {
    const reqUrl = site?.url || new URL(request.url)
    ctx.$host = reqUrl.hostname
  } catch {}
  ctx.$lib = 'sd-gundam-edge'
  ctx.$lib_version = '2.0.0'
  return ctx
}

function buildPosthogStandardProps(entryProps, serverCtx, site) {
  const out = {}
  const browserLang = entryProps.browser_language || serverCtx.accept_language_primary || ''
  if (browserLang) {
    out.$browser_language = browserLang
    out.$browser_language_prefix = entryProps.browser_language_prefix || browserLang.split('-')[0].toLowerCase()
  }
  if (typeof entryProps.viewport_w === 'number') out.$viewport_width = entryProps.viewport_w
  if (typeof entryProps.viewport_h === 'number') out.$viewport_height = entryProps.viewport_h
  if (typeof entryProps.screen_w === 'number') out.$screen_width = entryProps.screen_w
  if (typeof entryProps.screen_h === 'number') out.$screen_height = entryProps.screen_h
  const tz = entryProps.timezone || serverCtx.cf_timezone || ''
  if (tz) out.$timezone = tz
  const pathname = typeof entryProps.pathname === 'string' && entryProps.pathname.startsWith('/') ? entryProps.pathname : '/play'
  out.$pathname = pathname
  const origin = site?.url?.origin || ''
  if (origin) out.$current_url = origin + pathname
  if (entryProps.referrer_host) out.$referring_domain = entryProps.referrer_host
  for (const utm of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    if (entryProps[utm]) out['$' + utm] = entryProps[utm]
  }
  return out
}

function recordPlayStatsWithRetry(env, origin, actorHash, tier, events, sleep = ms => new Promise(r => setTimeout(r, ms)), delays = DO_RETRY_DELAYS_MS) {
  return callDoWithRetry(
    () => env.PILOTS.get(env.PILOTS.idFromName('telemetry/' + origin), {locationHint: 'apac'}),
    stub => stub.recordPlayStats(actorHash, tier, events),
    {delays, sleep}
  )
}

function handleQaToggleGet(request) {
  let url
  try {
    url = new URL(request.url)
  } catch {
    return new Response(null, {status: 400, headers: {'Cache-Control': 'no-store'}})
  }
  const local = url.protocol === 'http:' && url.hostname === 'localhost'
  if (!local && url.origin !== 'https://sd-gundam-studio.tomtang3.ai') {
    return new Response(null, {status: 403, headers: {'Cache-Control': 'no-store'}})
  }
  const qaMode = url.searchParams.get('qa')
  if (qaMode !== 'device' && qaMode !== '0') {
    return new Response(null, {status: 405, headers: {'Cache-Control': 'no-store'}})
  }
  const fetchMode = request.headers.get('Sec-Fetch-Mode')
  const fetchDest = request.headers.get('Sec-Fetch-Dest')
  if (fetchMode !== null && fetchMode !== 'navigate') {
    return new Response(null, {status: 403, headers: {'Cache-Control': 'no-store'}})
  }
  if (fetchDest !== null && fetchDest !== 'document') {
    return new Response(null, {status: 403, headers: {'Cache-Control': 'no-store'}})
  }
  const enable = qaMode === 'device'
  const site = {url, local}
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/play?analytics_qa=${enable ? 'device' : '0'}`,
      'Set-Cookie': qaCookieHeader(site, enable),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex'
    }
  })
}

export async function handleAnalyticsRequest(request, env, ctx, fetchFn = globalThis.fetch, options = null) {
  if (request.method === 'GET') {
    return handleQaToggleGet(request)
  }
  let site
  try {
    site = checkSite(request, 'POST', env)
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 403
    return new Response(null, {status, headers: {'Cache-Control': 'no-store'}})
  }
  if (!trackingAllowed(request)) {
    return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}})
  }
  const clientIp = (request.headers.get('CF-Connecting-IP') || '').trim() || (site.local ? 'local' : 'unknown')
  if (!analyticsIpLimiter.take(clientIp, Date.now())) {
    return new Response(null, {status: 429, headers: {'Cache-Control': 'no-store', 'Retry-After': '60'}})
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
  const serverQa = await isServerQaRequest(request, site, env, clientIp, {ignoreCookie: parsed.qaClear})
  const effectiveQa = parsed.qa || serverQa
  const sessionToken = readToken(request, site)
  let verifiedSession = false
  let stableActorId = null
  if (sessionToken && env?.PILOTS) {
    try {
      const accounts = env.PILOTS.get(env.PILOTS.idFromName('accounts/' + site.url.origin), {locationHint: 'apac'})
      const tokenDigest = await hash(sessionToken)
      if (typeof accounts.analyticsSession === 'function') {
        const res = await accounts.analyticsSession(tokenDigest)
        verifiedSession = Boolean(res?.hasPilot && res?.actorId)
        if (verifiedSession) stableActorId = String(res.actorId)
      } else {
        const session = await accounts.session(tokenDigest)
        verifiedSession = Boolean(session?.pilot?.name)
      }
    } catch {
      verifiedSession = false
      stableActorId = null
    }
  }
  const guestToken = verifiedSession ? null : readGuestToken(request, site)
  const hasGuestEvent = parsed.events.some(e => e.properties?.guest === true)
  const tier = verifiedSession ? 'signed_in' : (guestToken || hasGuestEvent) ? 'guest' : 'anonymous'

  const tasks = []

  // First-party aggregate play stats for ALL users (signed-in, online guest, and solo/anonymous)
  if (!effectiveQa && env?.PILOTS) {
    const sleepFn = options?.sleep ?? (ms => new Promise(r => setTimeout(r, ms)))
    const delays = options?.retryDelays ?? DO_RETRY_DELAYS_MS
    tasks.push((async () => {
      try {
        const rawActor = verifiedSession ? ('pilot:' + (stableActorId || sessionToken)) : parsed.visitId
        const actorHash = (await hash(`play:${site.url.origin}:${rawActor}`)).slice(0, 32)
        await recordPlayStatsWithRetry(env, site.url.origin, actorHash, tier, parsed.events, sleepFn, delays)
      } catch {
        console.warn({event: 'play_stats_record_failed', count: parsed.events.length})
      }
    })())
  }

  if (posthogReady(env)) {
    const identity = verifiedSession ? 'player' : 'visit'
    const actor = verifiedSession ? (stableActorId || sessionToken) : parsed.visitId
    const scope = identity + (effectiveQa ? ':qa' : '')
    const secret = env.ANALYTICS_ID_KEY
    const host = (typeof env.POSTHOG_HOST === 'string' && env.POSTHOG_HOST.trim())
      ? env.POSTHOG_HOST.trim().replace(/\/+$/, '')
      : 'https://us.i.posthog.com'
    const serverCtx = extractServerContext(request, site)

    tasks.push((async () => {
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
              ...serverCtx,
              ...entry.properties,
              ...normalizeClientIdentity(serverCtx, entry.properties),
              ...buildPosthogStandardProps(entry.properties, serverCtx, site),
              product: 'sd_gundam_studio',
              environment: isPreviewSiteOrigin(site.url, env)
                ? (env.ANALYTICS_ENVIRONMENT || 'preview')
                : (env.ANALYTICS_ENVIRONMENT || 'production'),
              schema_version: 2,
              audience: effectiveQa ? 'internal' : 'unknown',
              is_qa: effectiveQa,
              identity_type: identity,
              user_tier: tier,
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
    })())
  }

  if (tasks.length) {
    const done = Promise.allSettled(tasks)
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(done)
    else await done
  }
  const headers = {'Cache-Control': 'no-store'}
  if (parsed.qaPersist) headers['Set-Cookie'] = qaCookieHeader(site, true)
  else if (parsed.qaClear) headers['Set-Cookie'] = qaCookieHeader(site, false)
  return new Response(null, {status: 204, headers})
}
