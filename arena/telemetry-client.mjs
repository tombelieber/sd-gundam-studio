const REV_RE = /^[a-zA-Z0-9._-]{1,24}$/
const TAG_RE = /^[a-z0-9#-]{0,28}$/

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
  const raw = arg ? event + '#' + arg : event
  return TAG_RE.test(raw) ? raw : event.slice(0, 28)
}

export function createTelemetryClient(profiler, {
  fetchFn = globalThis.fetch?.bind(globalThis),
  host = globalThis,
  doc = globalThis.document,
  endpoint = '/telemetry/report',
  firstHeartbeatSec = 15,
  heartbeatSec = 60,
  freezeAlertCooldownSec = 15,
  minFlushFrames = 120
} = {}) {
  const revision = readRevision(doc)
  const device = detectDeviceKind(host)
  let sentCount = 0
  let lastSentAt = null
  let lastKind = null
  let crashSent = false
  let crashTimer = null
  let activeSec = 0
  let hasHeartbeated = false
  let lastHeartbeatAt = 0
  let lastAlertAt = -Infinity
  let lastAlertFreezes = 0
  let lastSentFrames = 0
  let lastSentHitches50 = 0
  let lastSentFreezes120 = 0

  function post(payload) {
    if (typeof fetchFn !== 'function') return Promise.resolve(false)
    const body = JSON.stringify(payload)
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

  function scheduleCrashUpload(delayMs = 4500) {
    const crash = profiler.previousCrash
    if (!crash || crashSent || crashTimer) return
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
      post(payload)
    }, delayMs)
    crashTimer?.unref?.()
  }

  function buildLivePayload(kind, rep) {
    const worst = rep.worst?.[0]
    return {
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
      cause: kind === 'contextlost' ? 'contextlost' : (worst?.cause || rep.verdict || 'smooth'),
      tag: cleanTag(worst?.event, worst?.eventArg),
      programs: rep.gpu.programs || 0,
      textures: rep.gpu.textures || 0,
      heapMb: Number.isFinite(rep.heapMb) ? rep.heapMb : -1
    }
  }

  function flush(kind = 'session-end') {
    const rep = profiler.report()
    const deltaFrames = rep.frames - lastSentFrames
    const deltaHitches = rep.hitches50 - lastSentHitches50
    const deltaFreezes = rep.freezes120 - lastSentFreezes120

    if (kind === 'heartbeat' && deltaFrames < minFlushFrames) return Promise.resolve(false)
    if (kind === 'session-end' && deltaFrames < minFlushFrames && deltaHitches <= 0 && deltaFreezes <= 0) {
      return Promise.resolve(false)
    }
    if (kind === 'freeze-alert' && deltaFrames < 10) return Promise.resolve(false)

    lastSentFrames = rep.frames
    lastSentHitches50 = rep.hitches50
    lastSentFreezes120 = rep.freezes120
    return post(buildLivePayload(kind, rep))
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
    const due = hasHeartbeated ? heartbeatSec : firstHeartbeatSec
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

  return { scheduleCrashUpload, tick, flush, status, dispose }
}
