import { isAnalyticsQa } from './analytics-client.mjs'

const REV_RE = /^[a-zA-Z0-9._-]{1,24}$/
const TAG_RE = /^[a-z0-9#-]{0,28}$/
const SLUG_RE = /^[a-z0-9_-]{0,40}$/
const VARIANTS = new Set(['preview', 'prod', 'local'])
const BACKENDS = new Set(['webgpu', 'webgl2', 'unknown'])
const OS_LIST = new Set(['ios', 'ipados', 'android', 'macos', 'windows', 'linux', 'unknown'])
const BROWSER_LIST = new Set(['safari', 'chrome', 'edge', 'firefox', 'inapp', 'unknown'])

function isPreviewHost(host) {
  try {
    return String(host?.location?.hostname || '').endsWith('.workers.dev')
  } catch {
    return false
  }
}

function sanitizeBit(v) {
  if (v === 0 || v === 1) return v
  if (v === false) return 0
  if (v === true) return 1
  return undefined
}

function sanitizeInt(v, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const n = Math.round(v)
  return n >= min && n <= max ? n : undefined
}

function sanitizeNum(v, min, max, scale = 10) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return undefined
  return Math.round(v * scale) / scale
}

function sanitizeErrText(raw) {
  if (typeof raw !== 'string') return undefined
  return raw
    .replace(/[\u0000-\u001F\u007F]|[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted]')
    .replace(/https?:\/\/\S+/gi, m => m.split(/[?#]/)[0].slice(0, 48))
    .slice(0, 120)
}

function sanitizeExtra(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  const pickEnum = (k, set) => {
    const v = raw[k]
    if (typeof v === 'string' && set.has(v)) out[k] = v
  }
  const pickSlug = k => {
    const v = raw[k]
    if (typeof v === 'string' && SLUG_RE.test(v)) out[k] = v
  }
  const pickBit = k => {
    const v = sanitizeBit(raw[k])
    if (v !== undefined) out[k] = v
  }
  const pickInt = (k, min, max) => {
    const v = sanitizeInt(raw[k], min, max)
    if (v !== undefined) out[k] = v
  }
  const pickNum = (k, min, max, scale = 10) => {
    const v = sanitizeNum(raw[k], min, max, scale)
    if (v !== undefined) out[k] = v
  }
  pickEnum('variant', VARIANTS)
  pickEnum('backend', BACKENDS)
  pickBit('worker')
  pickBit('gpuHud')
  pickBit('wasmSimd')
  pickInt('ktx2', 0, 500)
  pickBit('ios120')
  pickInt('screenHz', 0, 360)
  pickInt('targetHz', 0, 360)
  pickInt('bootMs', 0, 120_000)
  pickNum('vramMb', 0, 4096, 10)
  pickNum('jsP95', 0, 10_000, 10)
  pickNum('hudMax', 0, 10_000, 10)
  pickNum('dpr', 0.5, 6, 100)
  pickInt('vw', 0, 16_384)
  pickInt('vh', 0, 16_384)
  pickEnum('os', OS_LIST)
  pickEnum('browser', BROWSER_LIST)
  pickSlug('profile')
  pickSlug('fallback')
  pickInt('errCount', 0, 10_000)
  if (raw.lastErr !== undefined) {
    const clean = sanitizeErrText(raw.lastErr)
    if (clean !== undefined) out.lastErr = clean
  }
  return out
}

function readRevision(doc) {
  try {
    const raw = doc?.querySelector?.('meta[name=game-revision]')?.content?.trim() || ''
    if (REV_RE.test(raw) && raw !== '__PLAY_REV__') return raw
  } catch {}
  return 'dev'
}

export function detectDeviceKind(win = globalThis) {
  try {
    const coarse = !!win.matchMedia?.('(pointer: coarse)')?.matches
    const shortEdge = Math.min(Math.max(1, win.innerWidth || 0), Math.max(1, win.innerHeight || 0))
    if (coarse) return shortEdge < 600 ? 'mobile' : 'tablet'
    if ((win.innerWidth || 0) > 0) return 'desktop'
  } catch {}
  return 'unknown'
}

function cleanTag(event, arg) {
  if (!event || event === 'none') return ''
  const norm = String(event).toLowerCase().replace(/_/g, '-').replace(/[^a-z0-9#-]/g, '').slice(0, 28)
  const raw = arg ? norm + '#' + arg : norm
  return TAG_RE.test(raw) ? raw : norm
}

export function createTelemetryClient(profiler, {
  fetchFn = globalThis.fetch?.bind(globalThis),
  host = globalThis,
  doc = globalThis.document,
  endpoint = '/telemetry/report',
  firstHeartbeatSec,
  heartbeatSec,
  freezeAlertCooldownSec = 15,
  minFlushFrames,
  getExtra = null,
  isQa = isAnalyticsQa
} = {}) {
  const isPreview = isPreviewHost(host)
  const resolvedFirstHeartbeatSec = firstHeartbeatSec ?? (isPreview ? 5 : 15)
  const resolvedHeartbeatSec = heartbeatSec ?? (isPreview ? 20 : 60)
  const resolvedMinFlushFrames = minFlushFrames ?? (isPreview ? 30 : 120)
  const revision = readRevision(doc)
  const device = detectDeviceKind(host)
  let sentCount = 0
  let lastSentAt = null
  let lastKind = null
  let bootStartSent = false
  let bootReadySent = false
  let bootStallSent = false
  let bootErrorSent = false
  let crashSent = false
  let crashTimer = null
  let activeSec = 0
  let hasHeartbeated = false
  let lastHeartbeatAt = 0
  let lastAlertAt = -Infinity
  let lastAlertFreezes = 0
  let lastSentFrames = 0
  let lastSentHitches33 = 0
  let lastSentHitches50 = 0
  let lastSentFreezes120 = 0
  let lastSentFreezes250 = 0

  function withExtra(base) {
    if (typeof getExtra !== 'function') return base
    let extra = null
    try {
      extra = getExtra()
    } catch {
      return base
    }
    return { ...base, ...sanitizeExtra(extra) }
  }

  function post(payload) {
    if (typeof fetchFn !== 'function' || isQa()) return Promise.resolve(false)
    let body = JSON.stringify(payload)
    if (body.length > 3800 && Object.hasOwn(payload, 'lastErr')) {
      const trimmed = { ...payload }
      delete trimmed.lastErr
      body = JSON.stringify(trimmed)
    }
    if (body.length > 3800) return Promise.resolve(false)
    try {
      const p = fetchFn(endpoint, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body
      })
      return Promise.resolve(p).then(res => {
        if (res?.ok) {
          sentCount++
          lastSentAt = Date.now()
          lastKind = payload.kind
          return true
        }
        return false
      }).catch(() => false)
    } catch {
      return Promise.resolve(false)
    }
  }

  let bootStallCount = 0
  function reportBootEvent(kind, { stage = '', cause = null, verdict = null, bootMs = null, force = false } = {}) {
    if (kind === 'boot-start') {
      if (bootStartSent || bootReadySent) return Promise.resolve(false)
      bootStartSent = true
    } else if (kind === 'boot-stall') {
      if (bootReadySent) return Promise.resolve(false)
      if (!force && bootStallSent) return Promise.resolve(false)
      if (bootStallCount >= 2) return Promise.resolve(false)
      bootStallSent = true
      bootStallCount++
    } else if (kind === 'boot-error') {
      if (bootErrorSent) return Promise.resolve(false)
      bootErrorSent = true
    } else {
      return Promise.resolve(false)
    }
    const resolvedCause = cause || kind
    const resolvedVerdict = verdict || (kind === 'boot-start' ? 'smooth' : (kind === 'boot-stall' ? 'degraded' : 'critical'))
    const payload = withExtra({
      kind,
      revision,
      mode: 'hangar',
      quality: 1,
      device,
      frames: 0,
      fps: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      maxMs: 0,
      hitches33: 0,
      hitches50: 0,
      freezes120: 0,
      freezes250: 0,
      verdict: resolvedVerdict,
      cause: resolvedCause,
      tag: cleanTag(stage),
      programs: 0,
      textures: 0,
      heapMb: -1
    })
    if (Number.isFinite(bootMs) && bootMs >= 0) {
      payload.bootMs = Math.max(0, Math.min(120_000, Math.round(bootMs)))
    }
    return post(payload)
  }

  function reportBootReady() {
    if (bootReadySent) return Promise.resolve(false)
    bootReadySent = true
    let rep = null
    try {
      rep = typeof profiler?.report === 'function' ? profiler.report() : null
    } catch {
      rep = null
    }
    const payload = withExtra({
      kind: 'boot-ready',
      revision,
      mode: rep?.mode || 'hangar',
      quality: Number.isInteger(rep?.quality) ? rep.quality : 2,
      device,
      frames: Math.max(0, Math.round(rep?.frames || 0)),
      fps: Math.max(0, Math.min(240, Math.round(rep?.fpsAvg || 0))),
      p50: Number.isFinite(rep?.total?.p50) ? rep.total.p50 : 0,
      p95: Number.isFinite(rep?.total?.p95) ? rep.total.p95 : 0,
      p99: Number.isFinite(rep?.total?.p99) ? rep.total.p99 : 0,
      maxMs: Number.isFinite(rep?.maxMs) ? rep.maxMs : 0,
      hitches33: Math.max(0, Math.round(rep?.hitches33 || 0)),
      hitches50: Math.max(0, Math.round(rep?.hitches50 || 0)),
      freezes120: Math.max(0, Math.round(rep?.freezes120 || 0)),
      freezes250: Math.max(0, Math.round(rep?.freezes250 || 0)),
      verdict: 'smooth',
      cause: 'smooth',
      tag: '',
      programs: Math.max(0, Math.round(rep?.gpu?.programs || 0)),
      textures: Math.max(0, Math.round(rep?.gpu?.textures || 0)),
      heapMb: Number.isFinite(rep?.heapMb) ? Math.round(rep.heapMb) : -1
    })
    return post(payload)
  }

  function scheduleCrashUpload(delayMs = 4500) {
    const crash = profiler.previousCrash
    if (!crash || crashSent || crashTimer || isQa()) return
    crashSent = true
    const worst = crash.worst?.[0]
    const payload = {
      kind: 'crash-recovery',
      revision,
      mode: crash.mode || 'practice',
      quality: Number.isInteger(crash.quality) ? crash.quality : 2,
      device,
      frames: Math.max(0, Math.round(crash.frames || 0)),
      fps: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      maxMs: Math.round((crash.maxMs || 0) * 10) / 10,
      hitches33: Math.max(0, Math.round(crash.hitches33 || 0)),
      hitches50: Math.max(0, Math.round(crash.hitches50 || 0)),
      freezes120: Math.max(0, Math.round(crash.freezes120 || 0)),
      freezes250: Math.max(0, Math.round(crash.freezes250 || 0)),
      verdict: 'critical',
      cause: crash.reason === 'contextlost' ? 'contextlost' : (worst?.cause || 'crash-reload'),
      tag: cleanTag(crash.lastEvent?.[0], crash.lastEvent?.[1]),
      programs: Math.max(0, Math.round(crash.gpu?.programs || 0)),
      textures: Math.max(0, Math.round(crash.gpu?.textures || 0)),
      heapMb: Number.isFinite(crash.heapMb) ? Math.round(crash.heapMb) : -1
    }
    const setT = host?.setTimeout || setTimeout
    crashTimer = setT(() => {
      crashTimer = null
      post(withExtra(payload))
    }, delayMs)
    crashTimer?.unref?.()
  }

  function buildLivePayload(kind, rep) {
    const worst = rep.worst?.[0]
    const isSmooth = kind !== 'contextlost' && rep.verdict === 'smooth'
    return withExtra({
      kind,
      revision,
      mode: rep.mode || 'hangar',
      quality: Number.isInteger(rep.quality) ? rep.quality : 2,
      device,
      frames: rep.frames,
      fps: rep.fpsAvg,
      p50: rep.total.p50,
      p95: rep.total.p95,
      p99: rep.total.p99,
      maxMs: rep.maxMs,
      hitches33: rep.hitches33,
      hitches50: rep.hitches50,
      freezes120: rep.freezes120,
      freezes250: rep.freezes250,
      verdict: rep.verdict || 'smooth',
      cause: kind === 'contextlost' ? 'contextlost' : (isSmooth ? 'smooth' : (worst?.cause || rep.verdict || 'smooth')),
      tag: isSmooth ? '' : cleanTag(worst?.event, worst?.eventArg),
      programs: rep.gpu.programs || 0,
      textures: rep.gpu.textures || 0,
      heapMb: Number.isFinite(rep.heapMb) ? rep.heapMb : -1
    })
  }

  function flush(kind = 'session-end') {
    if (typeof profiler.intervalStats === 'function') {
      const iv = profiler.intervalStats()
      if (kind === 'heartbeat' && iv.frames < resolvedMinFlushFrames) return Promise.resolve(false)
      if (kind === 'session-end' && iv.frames < resolvedMinFlushFrames && iv.hitches50 <= 0 && iv.freezes120 <= 0) {
        return Promise.resolve(false)
      }
      if (kind === 'freeze-alert' && iv.frames < 10) return Promise.resolve(false)
      profiler.commitInterval?.()
      return post(buildLivePayload(kind, iv))
    }

    const rep = profiler.report()
    const deltaFrames = Math.max(0, rep.frames - lastSentFrames)
    const deltaHitches33 = Math.max(0, (rep.hitches33 || 0) - lastSentHitches33)
    const deltaHitches50 = Math.max(0, rep.hitches50 - lastSentHitches50)
    const deltaFreezes120 = Math.max(0, rep.freezes120 - lastSentFreezes120)
    const deltaFreezes250 = Math.max(0, (rep.freezes250 || 0) - lastSentFreezes250)

    if (kind === 'heartbeat' && deltaFrames < resolvedMinFlushFrames) return Promise.resolve(false)
    if (kind === 'session-end' && deltaFrames < resolvedMinFlushFrames && deltaHitches50 <= 0 && deltaFreezes120 <= 0) {
      return Promise.resolve(false)
    }
    if (kind === 'freeze-alert' && deltaFrames < 10) return Promise.resolve(false)

    lastSentFrames = rep.frames
    lastSentHitches33 = rep.hitches33 || 0
    lastSentHitches50 = rep.hitches50
    lastSentFreezes120 = rep.freezes120
    lastSentFreezes250 = rep.freezes250 || 0

    const smoothInterval = deltaFreezes120 === 0 && deltaHitches50 === 0 && rep.total.p95 <= 25
    const deltaRep = {
      ...rep,
      frames: deltaFrames,
      hitches33: deltaHitches33,
      hitches50: deltaHitches50,
      freezes120: deltaFreezes120,
      freezes250: deltaFreezes250,
      maxMs: smoothInterval ? Math.min(rep.maxMs, rep.total.max || rep.total.p99 || rep.maxMs) : rep.maxMs,
      verdict: smoothInterval ? 'smooth' : (rep.verdict || 'driver-frame-drop'),
      worst: smoothInterval ? [] : rep.worst
    }
    return post(buildLivePayload(kind, deltaRep))
  }

  function tick(dt, playing) {
    if (!playing || !(dt > 0)) return
    activeSec += Math.min(0.25, dt)
    const freezes250 = profiler.freezes250 ?? 0
    if (freezes250 > lastAlertFreezes && activeSec >= 8 && activeSec - lastAlertAt >= freezeAlertCooldownSec) {
      lastAlertFreezes = freezes250
      lastAlertAt = activeSec
      flush('freeze-alert')
      return
    }
    const due = hasHeartbeated ? resolvedHeartbeatSec : resolvedFirstHeartbeatSec
    if (activeSec - lastHeartbeatAt >= due) {
      lastHeartbeatAt = activeSec
      hasHeartbeated = true
      flush('heartbeat')
    }
  }

  function status() {
    return {
      enabled: true,
      sentCount,
      bootReadySent,
      crashReported: crashSent,
      lastSentAt,
      lastKind
    }
  }

  function dispose() {
    if (crashTimer) {
      const clearT = host?.clearTimeout || clearTimeout
      clearT(crashTimer)
      crashTimer = null
    }
  }

  return { reportBootEvent, reportBootReady, scheduleCrashUpload, tick, flush, status, dispose }
}
