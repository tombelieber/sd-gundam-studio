const ALLOWED = new Set([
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

const QA_KEY = 'pilotAnalyticsQa'
const QA_DEVICE_KEY = 'pilotAnalyticsQaDevice'
const VISIT_KEY = 'pilotVisitId'
const ATTRIBUTION_KEY = 'pilotAnalyticsAttribution'
const VISIT_ID_RE = /^[a-f0-9-]{36}$/i
const MAX_BATCH = 10
const FLUSH_MS = 350

function trackingAllowed() {
  try {
    return navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1' && window.doNotTrack !== '1'
  } catch {
    return true
  }
}

function isWebDriver() {
  try {
    return typeof navigator !== 'undefined' && navigator.webdriver === true
  } catch {
    return false
  }
}

function readQaFlag() {
  try {
    const q = new URLSearchParams(location.search).get('analytics_qa')
    if (q === 'device') {
      sessionStorage.setItem(QA_KEY, '1')
      try { localStorage.setItem(QA_DEVICE_KEY, '1') } catch {}
      return true
    }
    if (q === '1') {
      sessionStorage.setItem(QA_KEY, '1')
      return true
    }
    if (q === '0') {
      sessionStorage.removeItem(QA_KEY)
      try { localStorage.removeItem(QA_DEVICE_KEY) } catch {}
      return false
    }
    if (sessionStorage.getItem(QA_KEY) === '1') return true
    try {
      if (localStorage.getItem(QA_DEVICE_KEY) === '1') return true
    } catch {}
    return false
  } catch {
    return false
  }
}

export function isAnalyticsQa() {
  return readQaFlag() || isWebDriver()
}

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return '00000000-0000-4000-8000-' + Array.from({ length: 12 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}

export function getVisitId() {
  if (!trackingAllowed()) return randomId()
  let id = null
  try {
    const stored = localStorage.getItem(VISIT_KEY)
    if (stored && VISIT_ID_RE.test(stored)) return stored
  } catch {}
  try {
    const legacy = sessionStorage.getItem(VISIT_KEY)
    if (legacy && VISIT_ID_RE.test(legacy)) id = legacy
  } catch {}
  if (!id) id = randomId()
  try {
    localStorage.setItem(VISIT_KEY, id)
  } catch {
    try {
      sessionStorage.setItem(VISIT_KEY, id)
    } catch {}
  }
  return id
}

const IN_APP_RE = /FBAN|FBAV|FB_IAB|FBIOS|FB4A|Instagram|Threads|Barcelona|LinkedInApp|MicroMessenger|WeChat|Line\/|Twitter|TikTok|BytedanceWebview|musical_ly|KAKAOTALK|Snapchat|Weibo|;\s*wv\)/i
const ANDROID_WEBVIEW_RE = /Android.*Version\/\d+\.\d+.*Chrome\/\d+/i
const IOS_WEBVIEW_RE = /(?:iPhone|iPad|iPod).*AppleWebKit\/[\d.]+/i
const IOS_STANDARD_BROWSER_RE = /(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS)\//i
const IN_APP_REFERRER_RE = /^(?:l\.threads\.(?:com|net)|l\.instagram\.com|lm?\.facebook\.com)$/i
const DESKTOP_UA_RE = /(?:Macintosh|Windows NT|X11|CrOS)/i
const MOBILE_UA_RE = /(?:iPhone|iPad|iPod|Android|Mobile)/i
const IN_APP_REF_KEY = 'pilotInAppRef'
const SAFE_REASON_RE = /^[A-Za-z0-9._:-]{1,80}$/

function referrerHost(ref) {
  if (typeof ref !== 'string' || !ref.trim()) return ''
  try {
    return new URL(ref).hostname.toLowerCase()
  } catch {
    return ref.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0]
  }
}

export function isGoogleWebViewBlocked(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const value = String(ua || '')
  if (IN_APP_RE.test(value) || ANDROID_WEBVIEW_RE.test(value)) return true
  return IOS_WEBVIEW_RE.test(value) && !IOS_STANDARD_BROWSER_RE.test(value)
}

export function isInAppBrowser(ua, ref) {
  const live = ua === undefined && ref === undefined
  const value = String(ua !== undefined ? ua : (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '')
  if (isGoogleWebViewBlocked(value)) return true
  const rawRef = ref !== undefined ? ref : (typeof document !== 'undefined' ? document.referrer : '')
  const host = referrerHost(rawRef)
  const isDesktopOnly = DESKTOP_UA_RE.test(value) && !MOBILE_UA_RE.test(value)
  if (host && IN_APP_REFERRER_RE.test(host) && !isDesktopOnly) {
    if (live) {
      try { sessionStorage.setItem(IN_APP_REF_KEY, '1') } catch {}
    }
    return true
  }
  if (live) {
    try {
      if (sessionStorage.getItem(IN_APP_REF_KEY) === '1') return true
    } catch {}
  }
  return false
}

export function inAppPlatform(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const value = String(ua || '')
  if (/iPhone|iPad|iPod/i.test(value)) return 'ios'
  if (/Android/i.test(value)) return 'android'
  return 'other'
}

export function sanitizeAnalyticsReason(raw, fallback = 'unknown') {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._:-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80)
  return SAFE_REASON_RE.test(cleaned) ? cleaned : fallback
}

export function detectInAppHost(ua, ref) {
  const value = String(ua !== undefined ? ua : (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '')
  const rawRef = ref !== undefined ? ref : (typeof document !== 'undefined' ? document.referrer : '')
  const host = referrerHost(rawRef)
  if (/Barcelona|Threads/i.test(value) || /^l\.threads\.(?:com|net)$/i.test(host)) return 'threads'
  if (/Instagram/i.test(value) || host === 'l.instagram.com') return 'instagram'
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(value) || /^lm?\.facebook\.com$/i.test(host)) return 'facebook'
  if (/Line\//i.test(value)) return 'line'
  if (/MicroMessenger|WeChat/i.test(value)) return 'wechat'
  if (/TikTok|BytedanceWebview|musical_ly/i.test(value)) return 'tiktok'
  if (/Twitter/i.test(value)) return 'x'
  if (/KAKAOTALK/i.test(value)) return 'kakaotalk'
  if (/LinkedInApp/i.test(value)) return 'linkedin'
  if (/Snapchat/i.test(value)) return 'snapchat'
  if (/Weibo/i.test(value)) return 'weibo'
  if (isInAppBrowser(value, rawRef)) return 'webview'
  return 'none'
}

function detectDevice() {
  try {
    const coarse = !!matchMedia('(pointer: coarse)').matches
    const shortEdge = Math.min(Math.max(1, innerWidth || 0), Math.max(1, innerHeight || 0))
    if (coarse) return shortEdge < 600 ? 'mobile' : 'tablet'
    if ((innerWidth || 0) > 0) return 'desktop'
  } catch {}
  return 'unknown'
}

function cleanLangTag(raw) {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().replace(/_/g, '-').slice(0, 32)
  return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(trimmed) ? trimmed : ''
}

function cleanPath(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return ''
  const path = raw.split(/[?#]/)[0].slice(0, 80)
  return /^\/[A-Za-z0-9._/-]{0,79}$/.test(path) ? path : ''
}

function cleanTimezone(raw) {
  if (typeof raw !== 'string') return ''
  const tz = raw.trim().slice(0, 64)
  return /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+){0,3}$/.test(tz) ? tz : ''
}

function readAttribution() {
  const out = {}
  try {
    const saved = sessionStorage.getItem(ATTRIBUTION_KEY)
    if (saved) {
      const parsed = JSON.parse(saved)
      if (parsed && typeof parsed === 'object') Object.assign(out, parsed)
    }
  } catch {}
  try {
    if (typeof document !== 'undefined' && document.referrer && !out.referrer_host) {
      const host = referrerHost(document.referrer).slice(0, 80)
      if (host && host !== globalThis.location?.hostname) out.referrer_host = host
    }
    if (typeof location !== 'undefined' && location.search) {
      const params = new URLSearchParams(location.search)
      for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const val = sanitizeAnalyticsReason(params.get(key) || '', '').slice(0, 48)
        if (val) out[key] = val
      }
    }
    if (Object.keys(out).length) {
      try { sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(out)) } catch {}
    }
  } catch {}
  return out
}

const APP_VER_RE = /^[a-zA-Z0-9._-]{1,24}$/

function readAppVersion(doc = globalThis.document) {
  try {
    const raw = doc?.querySelector?.('meta[name=game-revision]')?.content?.trim() || ''
    if (APP_VER_RE.test(raw) && raw !== '__PLAY_REV__') return raw
  } catch {}
  return 'dev'
}

export function collectClientContext() {
  const ctx = {
    locale: cleanLangTag(globalThis.document?.documentElement?.lang || '') || 'en',
    device: detectDevice(),
    in_app: isInAppBrowser(),
    app_version: readAppVersion()
  }
  const inAppHost = detectInAppHost()
  if (inAppHost !== 'none') ctx.in_app_host = inAppHost
  try {
    const localeSource = sanitizeAnalyticsReason(globalThis.document?.documentElement?.dataset?.localeSource || '', '')
    if (localeSource) ctx.locale_source = localeSource
  } catch {}
  try {
    const nav = globalThis.navigator
    if (nav) {
      const rawLangs = Array.isArray(nav.languages) && nav.languages.length
        ? nav.languages.map(cleanLangTag).filter(Boolean).slice(0, 4)
        : []
      const primary = cleanLangTag(nav.language || '') || rawLangs[0] || ''
      if (primary) {
        ctx.browser_language = primary
        ctx.browser_language_prefix = primary.split('-')[0].toLowerCase()
      }
      if (rawLangs.length) ctx.browser_languages = rawLangs.join(',').slice(0, 80)
      if (typeof nav.maxTouchPoints === 'number' && Number.isFinite(nav.maxTouchPoints) && nav.maxTouchPoints >= 0) {
        ctx.touch_points = Math.min(32, Math.round(nav.maxTouchPoints))
      }
      if (typeof nav.hardwareConcurrency === 'number' && Number.isFinite(nav.hardwareConcurrency) && nav.hardwareConcurrency > 0) {
        ctx.cpu_cores = Math.min(256, Math.round(nav.hardwareConcurrency))
      }
      if (typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory) && nav.deviceMemory > 0) {
        ctx.device_memory = Math.min(256, Math.round(nav.deviceMemory))
      }
      const net = sanitizeAnalyticsReason(nav.connection?.effectiveType || '', '')
      if (net) ctx.net_type = net
      if (nav.standalone === true) ctx.pwa_standalone = true
    }
  } catch {}
  try {
    const tz = cleanTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || '')
    if (tz) ctx.timezone = tz
  } catch {}
  try {
    if (typeof innerWidth === 'number' && innerWidth > 0 && typeof innerHeight === 'number' && innerHeight > 0) {
      ctx.viewport_w = Math.min(16384, Math.round(innerWidth))
      ctx.viewport_h = Math.min(16384, Math.round(innerHeight))
      ctx.orientation = innerWidth >= innerHeight ? 'landscape' : 'portrait'
    }
    const scr = globalThis.screen
    if (scr && typeof scr.width === 'number' && scr.width > 0 && typeof scr.height === 'number' && scr.height > 0) {
      ctx.screen_w = Math.min(16384, Math.round(scr.width))
      ctx.screen_h = Math.min(16384, Math.round(scr.height))
    }
    if (typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0) {
      ctx.dpr = Math.min(100, Math.round(devicePixelRatio * 10))
    }
  } catch {}
  try {
    if (typeof matchMedia === 'function') {
      ctx.color_scheme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
      if (matchMedia('(display-mode: standalone)').matches) ctx.pwa_standalone = true
    }
  } catch {}
  try {
    const pathname = cleanPath(globalThis.location?.pathname || '')
    if (pathname) ctx.pathname = pathname
  } catch {}
  return ctx
}

function readQaQueryMode() {
  try {
    const q = new URLSearchParams(location.search).get('analytics_qa')
    return q === 'device' || q === '0' ? q : null
  } catch {
    return null
  }
}

export function createAnalyticsClient({
  endpoint = '/api/analytics',
  fetchFn = globalThis.fetch?.bind(globalThis),
  enabled = () => {
    try {
      return location.hostname === 'sd-gundam-studio.tomtang3.ai' || location.hostname.endsWith('.workers.dev') || readQaFlag()
    } catch {
      return false
    }
  }
} = {}) {
  const queue = []
  let timer = null
  const qaQuery = readQaQueryMode()
  const qaInit = isAnalyticsQa()
  let pendingCookieSync = qaQuery
  const visitId = getVisitId()
  const attribution = readAttribution()
  let sessionSent = false

  function flush() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (!queue.length || typeof fetchFn !== 'function' || !trackingAllowed()) {
      queue.length = 0
      return
    }
    const batch = queue.splice(0, MAX_BATCH)
    const payload = { visitId, qa: qaInit || isAnalyticsQa(), events: batch }
    if (pendingCookieSync === 'device') {
      payload.qaPersist = true
      pendingCookieSync = null
    } else if (pendingCookieSync === '0') {
      payload.qaClear = true
      pendingCookieSync = null
    }
    const body = JSON.stringify(payload)
    try {
      Promise.resolve(fetchFn(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body
      })).catch(() => {})
    } catch {}
    if (queue.length) timer = setTimeout(flush, 50)
  }

  function track(event, properties = {}) {
    if (!ALLOWED.has(event) || !trackingAllowed() || !enabled()) return
    const clean = {
      ...attribution,
      ...collectClientContext(),
      ...properties
    }
    if (event === 'auth_failed') {
      clean.reason = sanitizeAnalyticsReason(clean.reason)
    } else if (event === 'boot_error') {
      clean.reason = sanitizeAnalyticsReason(clean.reason, 'init_failed')
      if (clean.boot_stage !== undefined) clean.boot_stage = sanitizeAnalyticsReason(clean.boot_stage, 'unknown')
      if (clean.error_detail !== undefined) {
        const detail = sanitizeAnalyticsReason(clean.error_detail, '')
        if (detail) clean.error_detail = detail
        else delete clean.error_detail
      }
    } else if (event === 'room_join_failed') {
      clean.reason = sanitizeAnalyticsReason(clean.reason)
    }
    queue.push({ id: randomId(), event, ts: Date.now(), properties: clean })
    if (queue.length >= MAX_BATCH) flush()
    else if (!timer) timer = setTimeout(flush, FLUSH_MS)
  }

  function startSession() {
    if (sessionSent) return
    sessionSent = true
    let refHost = attribution.referrer_host || ''
    try {
      if (!refHost && document.referrer) refHost = referrerHost(document.referrer).slice(0, 80)
    } catch {}
    track('session_started', { referrer_host: refHost })
  }

  try {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush()
    })
  } catch {}

  return { track, flush, startSession, isInApp: () => isInAppBrowser() }
}
