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
  'play_milestone',
  'session_summary',
  'invite_copied',
  'invite_landed',
  'boot_error'
])

const QA_KEY = 'pilotAnalyticsQa'
const VISIT_KEY = 'pilotVisitId'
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

function readQa() {
  try {
    const q = new URLSearchParams(location.search).get('analytics_qa')
    if (q === '1') sessionStorage.setItem(QA_KEY, '1')
    if (q === '0') sessionStorage.removeItem(QA_KEY)
    return sessionStorage.getItem(QA_KEY) === '1'
  } catch {
    return false
  }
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

function detectDevice() {
  try {
    const coarse = !!matchMedia('(pointer: coarse)').matches
    const shortEdge = Math.min(Math.max(1, innerWidth || 0), Math.max(1, innerHeight || 0))
    if (coarse) return shortEdge < 600 ? 'mobile' : 'tablet'
    if ((innerWidth || 0) > 0) return 'desktop'
  } catch {}
  return 'unknown'
}

export function createAnalyticsClient({
  endpoint = '/api/analytics',
  fetchFn = globalThis.fetch?.bind(globalThis),
  enabled = () => {
    try {
      return location.hostname === 'sd-gundam-studio.tomtang3.ai' || readQa()
    } catch {
      return false
    }
  }
} = {}) {
  const queue = []
  let timer = null
  const qa = readQa()
  const visitId = getVisitId()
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
    const body = JSON.stringify({ visitId, qa, events: batch })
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
      locale: globalThis.document?.documentElement?.lang || 'en',
      device: detectDevice(),
      in_app: isInAppBrowser(),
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
    let refHost = ''
    let utmSource = ''
    try {
      if (document.referrer) refHost = new URL(document.referrer).hostname.slice(0, 80)
      const rawUtm = new URLSearchParams(location.search).get('utm_source') || ''
      if (rawUtm) utmSource = sanitizeAnalyticsReason(rawUtm, '').slice(0, 40)
    } catch {}
    track('session_started', { referrer_host: refHost, ...(utmSource && { utm_source: utmSource }) })
  }

  try {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush()
    })
  } catch {}

  return { track, flush, startSession, isInApp: () => isInAppBrowser() }
}
