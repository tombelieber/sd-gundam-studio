// Zero-tuning client environment detection, refresh-rate measurement,
// auto-fit engine profile selection, fallback persistence, and freeze watchdog.

export const FALLBACK_STORAGE_KEY = 'sdgClientAutoFitFallback'
export const FALLBACK_TTL_MS = 60 * 60_000
export const STANDARD_HZ = Object.freeze([60, 90, 120, 144, 165, 240])

const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|lavapipe|angle.*d3d11.*warp|apple software|software renderer|microsoft basic render/i
const INAPP_UA_RE = /\b(?:FBAN|FBAV|FBIOS|Instagram|Threads|Barcelona|Line\/|MicroMessenger|WeChat|BytedanceWebview|TikTok|Musical_ly|Twitter|LinkedInApp|Snapchat|GSA\/)\b|\bwv\b/i
const IOS_PHONE_RE = /\b(?:iPhone|iPod)\b/i
const IPAD_RE = /\biPad\b/i
const ANDROID_RE = /Android/i
const EDGE_RE = /\b(?:Edg|EdgA|EdgiOS)\//i
const FIREFOX_RE = /\b(?:Firefox|FxiOS)\//i
const CHROME_RE = /\b(?:HeadlessChrome|Chrome|CriOS|Chromium)\//i
const SAFARI_RE = /Safari\//i
const NON_SAFARI_IOS_RE = /\b(?:CriOS|EdgiOS|FxiOS|OPiOS)\b/i

const defaultNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? performance.now()
  : Date.now()

function fnv1aHex(str) {
  const s = String(str || '')
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

function sanitizeToken(raw, maxLen = 40) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
}

export function sanitizeErrToken(raw, maxLen = 120) {
  const cap = Math.max(1, Math.min(120, Math.round(Number(maxLen) || 120)))
  return String(raw || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}/g, '')
    .replace(/\b\d{6,}\b/g, '')
    // Keep printable ASCII only, strip control chars.
    .replace(/[^\x20-\x7E]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap)
}

function formatAdapterInfo(adapterInfo) {
  if (!adapterInfo) return ''
  if (typeof adapterInfo === 'string') return adapterInfo
  if (typeof adapterInfo !== 'object') return ''
  return [
    adapterInfo.vendor,
    adapterInfo.architecture,
    adapterInfo.device,
    adapterInfo.description,
    adapterInfo.renderer
  ].filter(v => typeof v === 'string' && v.trim()).join(' ')
}

/**
 * Classifies OS, browser, WebView/in-app status, and software/low-end GPU strings.
 * Safe in Node/Worker/browser with zero DOM assumptions.
 */
export function detectClientEnvironment({
  userAgent,
  platform,
  maxTouchPoints,
  devicePixelRatio,
  hardwareConcurrency,
  deviceMemory,
  innerWidth,
  innerHeight,
  coarseMobile,
  hasWebGPU,
  hasOffscreenCanvas,
  adapterInfo = null,
  inApp
} = {}) {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  const ua = String(userAgent ?? nav?.userAgent ?? '')
  const plat = String(platform ?? nav?.platform ?? '')
  const mtp = Number(maxTouchPoints ?? nav?.maxTouchPoints ?? 0) || 0
  const dprRaw = Number(devicePixelRatio ?? globalThis.devicePixelRatio ?? 1)
  const dpr = Number.isFinite(dprRaw) && dprRaw > 0 ? dprRaw : 1
  const coresRaw = Number(hardwareConcurrency ?? nav?.hardwareConcurrency ?? 0)
  const cores = Number.isFinite(coresRaw) && coresRaw > 0 ? Math.round(coresRaw) : 0
  const memRaw = Number(deviceMemory ?? nav?.deviceMemory ?? 0)
  const memory = Number.isFinite(memRaw) && memRaw > 0 ? memRaw : 0
  const width = Math.max(0, Math.round(Number(innerWidth ?? globalThis.innerWidth ?? 0) || 0))
  const height = Math.max(0, Math.round(Number(innerHeight ?? globalThis.innerHeight ?? 0) || 0))

  let coarse = coarseMobile
  if (typeof coarse !== 'boolean') {
    try { coarse = Boolean(globalThis.matchMedia?.('(pointer: coarse)')?.matches) }
    catch { coarse = false }
  }

  let os = 'unknown'
  if (IPAD_RE.test(ua) || (plat === 'MacIntel' && mtp > 1 && !/\b(?:Chrome|HeadlessChrome|Chromium)\//.test(ua))) os = 'ipados'
  else if (IOS_PHONE_RE.test(ua)) os = 'ios'
  else if (ANDROID_RE.test(ua)) os = 'android'
  else if (/Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(plat)) os = 'macos'
  else if (/Windows/i.test(ua) || /^Win/i.test(plat)) os = 'windows'
  else if (/Linux|X11/i.test(ua) || /Linux/i.test(plat)) os = 'linux'

  const isIosWebView = (os === 'ios' || os === 'ipados') &&
    /AppleWebKit/i.test(ua) &&
    !SAFARI_RE.test(ua) &&
    !NON_SAFARI_IOS_RE.test(ua)
  const isInApp = typeof inApp === 'boolean'
    ? inApp
    : (INAPP_UA_RE.test(ua) || isIosWebView)

  let browser = 'unknown'
  if (isInApp) browser = 'inapp'
  else if (EDGE_RE.test(ua)) browser = 'edge'
  else if (FIREFOX_RE.test(ua)) browser = 'firefox'
  else if (CHROME_RE.test(ua)) browser = 'chrome'
  else if (SAFARI_RE.test(ua)) browser = 'safari'

  const adapterText = formatAdapterInfo(adapterInfo)
  const lowGpu = Boolean(adapterText && SOFTWARE_GPU_RE.test(adapterText))

  const webgpu = typeof hasWebGPU === 'boolean'
    ? hasWebGPU
    : Boolean(nav?.gpu && typeof nav.gpu.requestAdapter === 'function')
  const offscreen = typeof hasOffscreenCanvas === 'boolean'
    ? hasOffscreenCanvas
    : (typeof globalThis.OffscreenCanvas === 'function' && typeof globalThis.Worker === 'function')

  return {
    os,
    browser,
    inApp: isInApp,
    lowGpu,
    coarseMobile: coarse,
    hasWebGPU: webgpu,
    hasOffscreenCanvas: offscreen,
    dpr,
    cores,
    memory,
    width,
    height,
    adapterText
  }
}

export function snapRefreshHz(medianMs) {
  if (!Number.isFinite(medianMs) || medianMs <= 0) return 60
  const rawHz = 1000 / medianMs
  if (rawHz <= 75) return 60
  if (rawHz <= 105) return 90
  if (rawHz <= 132) return 120
  if (rawHz <= 155) return 144
  if (rawHz <= 200) return 165
  return 240
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5
}

/**
 * Measures display refresh rate via rAF median frame interval (60/90/120/144/165/240 Hz).
 * Designed to run in parallel with asset fetch so it adds 0ms to boot time.
 */
export function measureDisplayHz({
  raf,
  now = defaultNow,
  sampleFrames = 14,
  maxWaitMs = 450
} = {}) {
  const schedule = raf ?? (typeof globalThis.requestAnimationFrame === 'function'
    ? fn => globalThis.requestAnimationFrame(fn)
    : null)
  if (typeof schedule !== 'function') return Promise.resolve(60)

  const targetSamples = Math.max(3, Math.min(30, Math.round(Number(sampleFrames) || 14)))
  const deadlineMs = Math.max(60, Math.min(2000, Math.round(Number(maxWaitMs) || 450)))

  return new Promise(resolve => {
    const startAt = now()
    let prev = null
    let done = false
    const deltas = []

    const finish = () => {
      if (done) return
      done = true
      if (timer !== null) clearTimeout(timer)
      if (deltas.length < 3) {
        resolve(60)
        return
      }
      resolve(snapRefreshHz(median(deltas)))
    }

    const timer = setTimeout(finish, deadlineMs)
    timer?.unref?.()

    const step = ts => {
      if (done) return
      const cur = Number.isFinite(ts) ? ts : now()
      if (prev !== null) {
        const dt = cur - prev
        if (dt > 1 && dt < 100) deltas.push(dt)
      }
      prev = cur
      if (deltas.length >= targetSamples || (now() - startAt) >= deadlineMs) {
        finish()
        return
      }
      try {
        schedule(step)
      } catch {
        finish()
      }
    }

    try {
      schedule(step)
    } catch {
      finish()
    }
  })
}

export function readSavedFallback(storage = null, rev = 'dev', ua = '', nowMs = Date.now(), ttlMs = FALLBACK_TTL_MS) {
  const store = storage ?? (() => { try { return globalThis.sessionStorage ?? null } catch { return null } })()
  if (!store || typeof store.getItem !== 'function') return null
  try {
    const raw = store.getItem(FALLBACK_STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') return null
    const expectedRev = String(rev || 'dev')
    const expectedUa = fnv1aHex(ua)
    if (data.rev !== expectedRev || data.uaKey !== expectedUa) return null
    if (data.engine !== 'webgl2' && data.engine !== 'webgpu') return null
    const ts = Number(data.ts)
    if (!Number.isFinite(ts) || nowMs - ts < 0 || nowMs - ts > ttlMs) {
      try { store.removeItem?.(FALLBACK_STORAGE_KEY) } catch {}
      return null
    }
    return {
      engine: data.engine,
      reason: sanitizeToken(data.reason || 'webgpu-freeze-watchdog'),
      rev: data.rev,
      uaKey: data.uaKey,
      ts,
      reloads: Math.max(0, Math.min(10, Math.round(Number(data.reloads) || 0)))
    }
  } catch {
    return null
  }
}

export function writeSavedFallback(storage = null, data = {}, nowMs = Date.now()) {
  const store = storage ?? (() => { try { return globalThis.sessionStorage ?? null } catch { return null } })()
  if (!store || typeof store.setItem !== 'function') return false
  try {
    const engine = data?.engine === 'webgpu' ? 'webgpu' : 'webgl2'
    const rev = String(data?.rev || 'dev')
    const uaKey = typeof data?.uaKey === 'string' && data.uaKey.length > 0
      ? data.uaKey
      : fnv1aHex(data?.ua || '')
    const prev = readSavedFallback(store, rev, data?.ua || '', nowMs)
    const reloads = Number.isFinite(data?.reloads)
      ? Math.max(0, Math.min(10, Math.round(data.reloads)))
      : (prev?.reloads || 0)
    const payload = {
      engine,
      reason: sanitizeToken(data?.reason || 'webgpu-freeze-watchdog'),
      rev,
      uaKey,
      ts: Number.isFinite(data?.ts) ? data.ts : nowMs,
      reloads
    }
    store.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

export function canFallbackReload(storage = null, rev = 'dev', ua = '', maxReloads = 1, nowMs = Date.now()) {
  const prev = readSavedFallback(storage, rev, ua, nowMs)
  if (!prev) return true
  return prev.reloads < maxReloads
}

function parseOverrides(search) {
  const out = { engine: null, worker: null, hud: null, ios120: null, fps: null }
  if (!search) return out
  try {
    const raw = String(search)
    const q = raw.startsWith('?') ? raw.slice(1) : (raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw)
    const params = new URLSearchParams(q)
    const eng = (params.get('engine') || '').trim().toLowerCase()
    if (eng === 'webgpu') out.engine = 'webgpu'
    else if (eng === 'webgl2' || eng === 'webgl') out.engine = 'webgl2'

    const worker = (params.get('worker') || '').trim()
    if (worker === '0') out.worker = false
    else if (worker === '1') out.worker = true

    const hud = (params.get('hud') || '').trim().toLowerCase()
    if (hud === 'gpu') out.hud = true
    else if (hud === '2d') out.hud = false

    const ios120 = (params.get('ios120') || '').trim()
    if (ios120 === '0') out.ios120 = false
    else if (ios120 === '1') out.ios120 = true

    const fps = Number(params.get('fps'))
    if (fps === 60 || fps === 120) out.fps = fps
  } catch {}
  return out
}

/**
 * Selects the optimal zero-tuning runtime profile for the detected device/browser,
 * respecting saved freeze-watchdog fallback and explicit URL debug overrides.
 */
export function selectClientProfile(env = {}, { search = '', savedFallback = null, measuredHz = 0 } = {}) {
  const os = env.os || 'unknown'
  const browser = env.browser || 'unknown'
  const isDesktop = os === 'macos' || os === 'windows' || os === 'linux'
  const isIos = os === 'ios' || os === 'ipados'
  const isAndroid = os === 'android'
  const hasWebGPU = Boolean(env.hasWebGPU)
  const hasOffscreen = Boolean(env.hasOffscreenCanvas)
  const inApp = Boolean(env.inApp)
  const lowGpu = Boolean(env.lowGpu)
  const cores = Number(env.cores) || 0
  const hz = Number.isFinite(measuredHz) && measuredHz >= 30 ? Math.round(measuredHz) : 0
  const overrides = parseOverrides(search)

  let selected
  if (savedFallback?.engine === 'webgl2' && overrides.engine !== 'webgpu') {
    selected = {
      profile: 'saved-webgl2-fallback',
      engine: 'webgl2',
      useWorker: false,
      useGpuHud: false,
      gpuHudMaxHz: 30,
      ios120: false,
      maxDpr: 1.5,
      targetHz: hz || 60,
      qualityCap: (lowGpu || isIos) ? 1 : 2,
      maxResidentRigs: isIos ? 3 : 8,
      rigSoftGpuMb: isIos ? 320 : 620,
      rigHardGpuMb: isIos ? 350 : 680,
      fallbackReason: sanitizeToken(savedFallback.reason || 'webgpu-freeze-watchdog')
    }
  } else if (
    isDesktop &&
    hasWebGPU &&
    !lowGpu &&
    !inApp &&
    (browser === 'chrome' || browser === 'edge' || browser === 'safari')
  ) {
    const desktopCoarse = Boolean(env.coarseMobile)
    const useWorker = desktopCoarse ? hasOffscreen : false
    selected = {
      profile: useWorker ? 'desktop-webgpu-worker' : 'desktop-webgpu-main',
      engine: 'webgpu',
      useWorker,
      // Main-Thread Desktop WebGPU draws directly to native <canvas id="hud"> in
      // 0-latency lockstep (avoiding +2.5ms CPU/frame & +16MB VRAM GPU-HUD uploads).
      // Desktop GPU HUD is enabled only when running Offscreen Worker (e.g. ?worker=1).
      useGpuHud: false,
      gpuHudMaxHz: 30,
      ios120: false,
      maxDpr: 1.5,
      targetHz: hz || 120,
      qualityCap: desktopCoarse ? 1 : 2,
      maxResidentRigs: desktopCoarse ? 4 : 8,
      rigSoftGpuMb: desktopCoarse ? 335 : 620,
      rigHardGpuMb: desktopCoarse ? 365 : 680,
      fallbackReason: ''
    }
  } else if (
    isAndroid &&
    hasWebGPU &&
    !inApp &&
    !lowGpu &&
    cores >= 6 &&
    (browser === 'chrome' || browser === 'edge')
  ) {
    selected = {
      profile: 'android-webgpu-120',
      engine: 'webgpu',
      useWorker: hasOffscreen,
      useGpuHud: false,
      gpuHudMaxHz: 30,
      ios120: false,
      maxDpr: 1.5,
      targetHz: Math.max(60, hz || 120),
      qualityCap: 2,
      maxResidentRigs: 4,
      rigSoftGpuMb: 490,
      rigHardGpuMb: 540,
      fallbackReason: ''
    }
  } else if (isIos) {
    if (inApp || lowGpu || !hasWebGPU) {
      selected = {
        profile: 'ios-webgl2-safe',
        engine: 'webgl2',
        useWorker: false,
        useGpuHud: false,
        gpuHudMaxHz: 30,
        ios120: false,
        maxDpr: 1.5,
        targetHz: 60,
        qualityCap: 1,
        maxResidentRigs: 3,
        rigSoftGpuMb: 320,
        rigHardGpuMb: 350,
        fallbackReason: inApp ? 'ios-inapp' : (lowGpu ? 'software-gpu' : 'no-webgpu')
      }
    } else {
      selected = {
        profile: 'ios-safari-webgpu-adaptive',
        engine: 'webgpu',
        useWorker: false,
        useGpuHud: false,
        gpuHudMaxHz: 30,
        ios120: 'adaptive',
        maxDpr: 1.5,
        targetHz: 120,
        qualityCap: 1,
        maxResidentRigs: 3,
        rigSoftGpuMb: 320,
        rigHardGpuMb: 350,
        fallbackReason: ''
      }
    }
  } else {
    const mobileSafe = lowGpu || inApp || isAndroid || Boolean(env.coarseMobile)
    selected = {
      profile: 'compat-webgl2',
      engine: 'webgl2',
      useWorker: false,
      useGpuHud: false,
      gpuHudMaxHz: 30,
      ios120: false,
      maxDpr: lowGpu ? 1.25 : 1.5,
      targetHz: hz || 60,
      qualityCap: mobileSafe ? 1 : 2,
      maxResidentRigs: mobileSafe ? 3 : 8,
      rigSoftGpuMb: mobileSafe ? 320 : 620,
      rigHardGpuMb: mobileSafe ? 350 : 680,
      fallbackReason: lowGpu ? 'software-gpu' : (inApp ? 'inapp-safe' : (!hasWebGPU ? 'no-webgpu' : 'compat-browser'))
    }
  }

  // Explicit URL debug / A-B overrides always win cleanly.
  if (overrides.engine !== null) {
    selected.engine = overrides.engine
    if (overrides.engine === 'webgl2') {
      if (overrides.worker === null) selected.useWorker = false
      if (overrides.hud === null) selected.useGpuHud = false
      selected.fallbackReason = 'url-override-webgl2'
    } else if (selected.profile === 'saved-webgl2-fallback') {
      selected.fallbackReason = ''
    }
  }
  if (overrides.worker !== null) {
    selected.useWorker = overrides.worker
    if (overrides.worker === true && overrides.hud === null && selected.engine === 'webgpu' && isDesktop && !env.coarseMobile) {
      selected.useGpuHud = true
    } else if (overrides.worker === false && overrides.hud === null && selected.profile === 'desktop-webgpu-worker') {
      selected.useGpuHud = false
    }
  }
  if (overrides.hud !== null) selected.useGpuHud = overrides.hud
  if (overrides.ios120 !== null) selected.ios120 = overrides.ios120
  if (overrides.fps !== null) selected.targetHz = overrides.fps

  return {
    ...selected,
    allowAdaptiveIos120: selected.ios120 === 'adaptive' || selected.ios120 === true
  }
}

/**
 * Decides whether a Tier-1 watchdog alert represents genuine sustained overload
 * (warranting destructive GPU HUD teardown + quality cap) vs. a single transient
 * asset/driver spike on an otherwise smooth machine (rolling p95 <= 14ms and < 2 freezes).
 */
export function shouldApplyTier1Downgrade({ freezes120 = 0, p95Ms = 0 } = {}) {
  const f = Number.isFinite(freezes120) ? freezes120 : 0
  const p = Number.isFinite(p95Ms) ? p95Ms : 0
  return f >= 2 || p > 14
}

/**
 * Two-tier runtime freeze watchdog:
 * - Tier 1 (instant zero-reload mitigation): >= 2 freezes (>= 120ms) OR >= 1 severe (>= 300ms) in 6s
 * - Tier 2 (persistent WebGPU -> WebGL2 fallback): AFTER Tier 1, >= 3 freezes (>= 120ms) OR >= 2 severe (>= 350ms) in 8s
 */
export function createFreezeWatchdog({
  onFirstFreeze = null,
  onTier1Mitigate = null,
  onTier2Fallback = null,
  onTelemetryEvent = null,
  graceMs = 2000,
  now = defaultNow
} = {}) {
  const safeGraceMs = Math.max(0, Number.isFinite(graceMs) ? graceMs : 2000)
  let active = false
  let graceUntil = 0
  let firstFreezeFired = false
  let tier1Applied = false
  let tier1SmoothSince = null
  let tier2Applied = false
  let fallbackReason = ''

  // Rolling timestamp queues (seconds-long windows, tiny bounded size).
  const t1Freezes = []
  const t1Severe = []
  const t2Freezes = []
  const t2Severe = []

  const prune = (arr, cutoff) => {
    while (arr.length > 0 && arr[0] < cutoff) arr.shift()
  }

  function enterCombat(t = now()) {
    active = true
    graceUntil = t + safeGraceMs
    tier1SmoothSince = null
    t1Freezes.length = 0
    t1Severe.length = 0
    t2Freezes.length = 0
    t2Severe.length = 0
  }

  function notifyResume(t = now()) {
    graceUntil = Math.max(graceUntil, t + safeGraceMs)
  }

  function reset() {
    active = false
    graceUntil = 0
    firstFreezeFired = false
    tier1Applied = false
    tier1SmoothSince = null
    tier2Applied = false
    fallbackReason = ''
    t1Freezes.length = 0
    t1Severe.length = 0
    t2Freezes.length = 0
    t2Severe.length = 0
  }

  function recordFrame(frameMs, { hidden = false, paused = false, isWebGPU = false, p95Ms = 0, now: frameNow } = {}) {
    if (hidden || paused || !active) return 'ignored'
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 15_000) return 'ignored'
    const t = Number.isFinite(frameNow) ? frameNow : now()
    if (t < graceUntil) return 'grace'

    if (!firstFreezeFired && (frameMs >= 120 || p95Ms > 22)) {
      firstFreezeFired = true
      try { onFirstFreeze?.({ frameMs, p95Ms, now: t }) } catch {}
    }

    if (!tier1Applied) {
      prune(t1Freezes, t - 6000)
      prune(t1Severe, t - 6000)
      if (frameMs >= 120) t1Freezes.push(t)
      if (frameMs >= 300) t1Severe.push(t)
      if (t1Freezes.length >= 2 || t1Severe.length >= 1) {
        tier1Applied = true
        fallbackReason = 'freeze-tier1-mitigate'
        const freezes120 = t1Freezes.length
        const severe = t1Severe.length
        t2Freezes.length = 0
        t2Severe.length = 0
        try {
          onTier1Mitigate?.({ reason: fallbackReason, freezes120, severe, frameMs, p95Ms })
        } catch {}
        try {
          onTelemetryEvent?.('freeze-alert', { tier: 1, reason: fallbackReason, freezes120, severe })
        } catch {}
        return 'tier1'
      }
      return 'ok'
    }

    if (!tier2Applied && isWebGPU) {
      if (frameMs < 80 && (p95Ms === 0 || p95Ms <= 18)) {
        if (tier1SmoothSince === null) tier1SmoothSince = t
        if (t - tier1SmoothSince >= 30_000) {
          tier1Applied = false
          tier1SmoothSince = null
          t1Freezes.length = 0
          t1Severe.length = 0
          t2Freezes.length = 0
          t2Severe.length = 0
          return 'ok'
        }
      } else {
        tier1SmoothSince = null
      }
      prune(t2Freezes, t - 8000)
      prune(t2Severe, t - 8000)
      if (frameMs >= 120) t2Freezes.push(t)
      if (frameMs >= 350) t2Severe.push(t)
      if (t2Freezes.length >= 3 || t2Severe.length >= 2) {
        tier2Applied = true
        fallbackReason = 'webgpu-freeze-watchdog'
        const freezes120 = t2Freezes.length
        const severe = t2Severe.length
        try {
          onTelemetryEvent?.('freeze-alert', { tier: 2, reason: fallbackReason, freezes120, severe })
        } catch {}
        try {
          onTier2Fallback?.({ reason: fallbackReason, freezes120, severe, frameMs, p95Ms })
        } catch {}
        return 'tier2'
      }
    }

    return 'ok'
  }

  function getState() {
    return {
      active,
      firstFreezeFired,
      tier1Applied,
      tier2Applied,
      fallbackReason,
      t1Freezes: t1Freezes.length,
      t2Freezes: t2Freezes.length
    }
  }

  return { enterCombat, notifyResume, recordFrame, reset, getState }
}
