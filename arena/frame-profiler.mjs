const STORAGE_KEY = 'pilotFlightRecorder'
const RING_SIZE = 240
const HITCH_CAP = 32
const WORST_CAP = 8
const EVENT_CAP = 12
const CHECKPOINT_GAP_MS = 2000
const CRITICAL_FREEZE_MS = 120

export const MODE_NAMES = ['hangar', 'practice', 'flight', 'circuit', 'relay', 'clash', 'online']
export const EVENT_NAMES = [
  'none', 'boot', 'district-base', 'district-detail', 'wing',
  'quality', 'mode', 'longtask', 'contextlost', 'resume', 'upload-backlog',
  'loaf', 'district-evict', 'pipeline-compile', 'resize'
]

function emptyHitch() {
  return {
    atMs: 0, mode: 0, quality: 0, totalMs: 0, jsMs: 0, gapMs: 0,
    simMs: 0, worldMs: 0, mirrorMs: 0, renderMs: 0, hudMs: 0,
    programsDelta: 0, texturesDelta: 0, geometriesDelta: 0,
    calls: 0, pendingUploads: 0, eventCode: 0, eventArg: 0,
    px: 0, py: 0, pz: 0, cause: 'driver-frame-drop'
  }
}

function copyHitch(dst, src) {
  dst.atMs = src.atMs
  dst.mode = src.mode
  dst.quality = src.quality
  dst.totalMs = src.totalMs
  dst.jsMs = src.jsMs
  dst.gapMs = src.gapMs
  dst.simMs = src.simMs
  dst.worldMs = src.worldMs
  dst.mirrorMs = src.mirrorMs
  dst.renderMs = src.renderMs
  dst.hudMs = src.hudMs
  dst.programsDelta = src.programsDelta
  dst.texturesDelta = src.texturesDelta
  dst.geometriesDelta = src.geometriesDelta
  dst.calls = src.calls
  dst.pendingUploads = src.pendingUploads
  dst.eventCode = src.eventCode
  dst.eventArg = src.eventArg
  dst.px = src.px
  dst.py = src.py
  dst.pz = src.pz
  dst.cause = src.cause
}

function exportHitch(src) {
  return {
    atMs: Math.round(src.atMs),
    mode: MODE_NAMES[src.mode] || 'hangar',
    quality: src.quality,
    totalMs: round1(src.totalMs),
    jsMs: round1(src.jsMs),
    gapMs: round1(src.gapMs),
    simMs: round1(src.simMs),
    worldMs: round1(src.worldMs),
    mirrorMs: round1(src.mirrorMs),
    renderMs: round1(src.renderMs),
    hudMs: round1(src.hudMs),
    programsDelta: src.programsDelta,
    texturesDelta: src.texturesDelta,
    geometriesDelta: src.geometriesDelta,
    calls: src.calls,
    pendingUploads: src.pendingUploads,
    event: EVENT_NAMES[src.eventCode] || 'none',
    eventArg: src.eventArg,
    pos: [src.px, src.py, src.pz],
    cause: src.cause
  }
}

function round1(v) {
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : 0
}

function safeInt(v, fallback = 0) {
  return Number.isFinite(v) ? Math.round(v) : fallback
}

function pctFromSorted(sorted, count, p) {
  if (!count) return 0
  return round1(sorted[Math.min(count - 1, Math.max(0, Math.ceil(p * count) - 1))])
}

function ringStats(ring, scratch, cursor, count) {
  if (!count) return { p50: 0, p95: 0, p99: 0, max: 0, mean: 0 }
  const start = (cursor - count + RING_SIZE) % RING_SIZE
  let max = 0
  let sum = 0
  for (let i = 0; i < count; i++) {
    const v = ring[(start + i) % RING_SIZE]
    scratch[i] = v
    sum += v
    if (v > max) max = v
  }
  const view = scratch.subarray(0, count).sort()
  return {
    p50: pctFromSorted(view, count, 0.5),
    p95: pctFromSorted(view, count, 0.95),
    p99: pctFromSorted(view, count, 0.99),
    max: round1(max),
    mean: round1(sum / count)
  }
}

export function classifyCause(h) {
  if (h.programsDelta > 0 || h.eventCode === 13) return 'shader-compile'
  if (h.texturesDelta > 0 || (h.eventCode >= 2 && h.eventCode <= 4)) return 'texture-upload'
  if (h.eventCode === 12) return 'resource-evict'
  if (h.mirrorMs >= 10 && h.mirrorMs >= h.worldMs && h.mirrorMs >= h.renderMs) return 'planar-mirror'
  const cpuMs = h.simMs + h.worldMs
  if (cpuMs >= 18 && cpuMs >= h.renderMs && cpuMs >= h.mirrorMs) return 'world-cpu'
  if (h.renderMs >= 18 && h.renderMs >= h.worldMs && h.renderMs >= h.mirrorMs) return 'render-draw'
  if (h.hudMs >= 12 && h.hudMs > h.renderMs && h.hudMs > h.worldMs) return 'hud-audio'
  if (h.eventCode === 11) return 'browser-loaf'
  if (h.gapMs >= 25 && h.gapMs > h.jsMs * 1.4) return 'gpu-driver-stall'
  if (h.eventCode === 7 || h.jsMs >= 22) return 'browser-longtask'
  return 'driver-frame-drop'
}

function readMemory(host) {
  const heap = host?.performance?.memory?.usedJSHeapSize
  const heapMb = Number.isFinite(heap) && heap > 0 ? Math.round(heap / (1024 * 1024)) : null
  const devMem = host?.navigator?.deviceMemory
  const deviceMemoryGb = Number.isFinite(devMem) && devMem > 0 ? devMem : null
  return { heapMb, deviceMemoryGb }
}

function sanitizeStoredCrash(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || !raw.active || raw.cleanExit) return null
  const mode = typeof raw.mode === 'string' && MODE_NAMES.includes(raw.mode) ? raw.mode : 'hangar'
  const worst = Array.isArray(raw.worst) ? raw.worst.slice(0, 5).map(item => ({
    atMs: safeInt(item?.atMs),
    totalMs: round1(Number(item?.totalMs) || 0),
    jsMs: round1(Number(item?.jsMs) || 0),
    gapMs: round1(Number(item?.gapMs) || 0),
    cause: typeof item?.cause === 'string' && /^[a-z0-9-]{3,32}$/.test(item.cause) ? item.cause : 'unknown',
    event: typeof item?.event === 'string' && EVENT_NAMES.includes(item.event) ? item.event : 'none',
    eventArg: safeInt(item?.eventArg)
  })) : []
  return {
    savedAt: safeInt(raw.savedAt),
    mode,
    quality: safeInt(raw.quality),
    reason: typeof raw.reason === 'string' && /^[a-z0-9-]{2,24}$/.test(raw.reason) ? raw.reason : 'reload',
    frames: safeInt(raw.frames),
    maxMs: round1(Number(raw.maxMs) || 0),
    hitches33: safeInt(raw.hitches33),
    hitches50: safeInt(raw.hitches50),
    freezes120: safeInt(raw.freezes120),
    freezes250: safeInt(raw.freezes250),
    gpu: {
      programs: safeInt(raw.gpu?.programs),
      textures: safeInt(raw.gpu?.textures),
      geometries: safeInt(raw.gpu?.geometries),
      calls: safeInt(raw.gpu?.calls),
      triangles: safeInt(raw.gpu?.triangles)
    },
    heapMb: Number.isFinite(raw.heapMb) ? Math.round(raw.heapMb) : null,
    deviceMemoryGb: Number.isFinite(raw.deviceMemoryGb) ? raw.deviceMemoryGb : null,
    lastEvent: Array.isArray(raw.lastEvent)
      ? [EVENT_NAMES.includes(raw.lastEvent[0]) ? raw.lastEvent[0] : 'none', safeInt(raw.lastEvent[1])]
      : ['none', 0],
    worst
  }
}

export function createFrameProfiler({ storage = null, host = globalThis, wallClock = () => Date.now() } = {}) {
  const store = storage ?? (() => { try { return host?.localStorage ?? null } catch { return null } })()
  const perfNow = () => (host?.performance?.now ? host.performance.now() : Date.now())

  const totalRing = new Float32Array(RING_SIZE)
  const mainTotalRing = new Float32Array(RING_SIZE)
  const jsRing = new Float32Array(RING_SIZE)
  const gapRing = new Float32Array(RING_SIZE)
  const simRing = new Float32Array(RING_SIZE)
  const worldRing = new Float32Array(RING_SIZE)
  const mirrorRing = new Float32Array(RING_SIZE)
  const renderRing = new Float32Array(RING_SIZE)
  const hudRing = new Float32Array(RING_SIZE)
  const scratch = new Float32Array(RING_SIZE)

  const recentPool = Array.from({ length: HITCH_CAP }, emptyHitch)
  const worstPool = Array.from({ length: WORST_CAP }, emptyHitch)
  const eventAt = new Float64Array(EVENT_CAP)
  const eventCode = new Uint8Array(EVENT_CAP)
  const eventArg = new Int32Array(EVENT_CAP)
  let eventCursor = 0, eventCount = 0

  const currentGpu = { programs: 0, textures: 0, geometries: 0, calls: 0, triangles: 0 }
  const prevGpu = { ready: false, programs: 0, textures: 0, geometries: 0 }
  const scratchHitch = emptyHitch()
  const sortScratch = emptyHitch()

  let ringCursor = 0, ringCount = 0
  let mainRingCursor = 0, mainRingCount = 0, mainFrames = 0
  let recentCursor = 0, recentCount = 0, worstCount = 0
  let totalFrames = 0, over12Frames = 0, hitches33 = 0, hitches50 = 0, freezes120 = 0, freezes250 = 0, gpuDriverStalls50 = 0, maxMs = 0
  let ivFrames = 0, ivOver12Frames = 0, ivHitches33 = 0, ivHitches50 = 0, ivFreezes120 = 0, ivFreezes250 = 0, ivGpuDriverStalls50 = 0, ivMaxMs = 0
  let ivHasWorst = false
  const ivWorst = emptyHitch()
  let prevStart = 0, prevEnd = 0, frameStart = 0, phaseStart = 0, eventWindowFloor = 0
  let frameMode = 0, frameQuality = 0
  let phaseSim = 0, phaseWorld = 0, phaseMirror = 0, phaseRender = 0, phaseHud = 0
  let latestMainSimMs = 0, latestMainHudMs = 0
  let curTotalMs = 0, curGapMs = 0, inFrame = false
  let sessionActive = false, sessionMode = 0, sessionQuality = 2
  let offscreenWorkerMode = false
  let desynchronized = false
  let lastFreezeCheckpointAt = -Infinity
  let observer = null
  let previousUncleanSession = null
  let wasHidden = !!host?.document?.hidden
  let pendingCp = false, pendingCpActive = false, pendingCpClean = false, pendingCpReason = 'freeze', pendingCpNow = 0
  let cpHandle = null, cpHandleType = ''

  if (store) {
    try {
      const prior = sanitizeStoredCrash(JSON.parse(store.getItem(STORAGE_KEY) || 'null'))
      if (prior) {
        previousUncleanSession = prior
        store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, active: false, cleanExit: true, savedAt: wallClock() }))
      }
    } catch {}
  }

  function noteEvent(code, arg = 0) {
    eventAt[eventCursor] = perfNow()
    eventCode[eventCursor] = code
    eventArg[eventCursor] = safeInt(arg)
    eventCursor = (eventCursor + 1) % EVENT_CAP
    if (eventCount < EVENT_CAP) eventCount++
  }

  function latestEventSince(floorMs) {
    let bestCode = 0, bestArg = 0, bestAt = -Infinity
    for (let i = 0; i < eventCount; i++) {
      const idx = (eventCursor - 1 - i + EVENT_CAP) % EVENT_CAP
      const at = eventAt[idx]
      if (at >= floorMs && at > bestAt) {
        bestAt = at
        bestCode = eventCode[idx]
        bestArg = eventArg[idx]
      }
    }
    return { bestCode, bestArg }
  }

  function writeCheckpointNow(active, cleanExit, reason, nowMs = perfNow()) {
    if (!store) return
    const { heapMb, deviceMemoryGb } = readMemory(host)
    const { bestCode, bestArg } = latestEventSince(nowMs - 60000)
    const worst = []
    for (let i = 0; i < Math.min(4, worstCount); i++) {
      const w = worstPool[i]
      worst.push({
        atMs: Math.round(w.atMs),
        totalMs: round1(w.totalMs),
        jsMs: round1(w.jsMs),
        gapMs: round1(w.gapMs),
        cause: w.cause,
        event: EVENT_NAMES[w.eventCode] || 'none',
        eventArg: w.eventArg
      })
    }
    const payload = {
      v: 1,
      active: !!active,
      cleanExit: !!cleanExit,
      reason,
      savedAt: wallClock(),
      mode: MODE_NAMES[sessionMode] || 'hangar',
      quality: sessionQuality,
      frames: totalFrames,
      maxMs: round1(maxMs),
      hitches33,
      hitches50,
      freezes120,
      freezes250,
      gpu: { ...currentGpu },
      heapMb,
      deviceMemoryGb,
      lastEvent: [EVENT_NAMES[bestCode] || 'none', bestArg],
      worst
    }
    try { store.setItem(STORAGE_KEY, JSON.stringify(payload)) } catch {}
  }

  function cancelPendingCheckpoint() {
    if (cpHandle !== null) {
      if (cpHandleType === 'idle' && typeof host?.cancelIdleCallback === 'function') {
        host.cancelIdleCallback(cpHandle)
      } else if (cpHandleType === 'timeout' && typeof host?.clearTimeout === 'function') {
        host.clearTimeout(cpHandle)
      }
      cpHandle = null
      cpHandleType = ''
    }
    pendingCp = false
  }

  function flushCheckpoint() {
    if (cpHandle !== null) {
      if (cpHandleType === 'idle' && typeof host?.cancelIdleCallback === 'function') {
        host.cancelIdleCallback(cpHandle)
      } else if (cpHandleType === 'timeout' && typeof host?.clearTimeout === 'function') {
        host.clearTimeout(cpHandle)
      }
      cpHandle = null
      cpHandleType = ''
    }
    if (!pendingCp) return false
    pendingCp = false
    writeCheckpointNow(pendingCpActive, pendingCpClean, pendingCpReason, pendingCpNow)
    return true
  }

  function scheduleCheckpoint(active, cleanExit, reason, nowMs = perfNow()) {
    if (!store) return
    pendingCp = true
    pendingCpActive = !!active
    pendingCpClean = !!cleanExit
    pendingCpReason = reason
    pendingCpNow = nowMs
    if (cpHandle !== null) return
    if (typeof host?.requestIdleCallback === 'function') {
      cpHandleType = 'idle'
      cpHandle = host.requestIdleCallback(() => { cpHandle = null; cpHandleType = ''; flushCheckpoint() }, { timeout: 1500 })
    } else if (typeof host?.setTimeout === 'function') {
      cpHandleType = 'timeout'
      const id = host.setTimeout(() => { cpHandle = null; cpHandleType = ''; flushCheckpoint() }, 0)
      id?.unref?.()
      cpHandle = id
    }
  }

  // Defer hot-path freeze writes off endFrame() so synchronous localStorage I/O
  // never chains into another stall on mobile storage. Sync fallback runs on
  // flushCheckpoint() (pagehide), clean endSession, and noteContextLost.
  function checkpoint(active, cleanExit, reason, nowMs = perfNow(), immediate = false) {
    if (!store) return
    if (reason === 'freeze' && nowMs - lastFreezeCheckpointAt < CHECKPOINT_GAP_MS) return
    if (reason === 'freeze') lastFreezeCheckpointAt = nowMs
    if (immediate) {
      cancelPendingCheckpoint()
      writeCheckpointNow(active, cleanExit, reason, nowMs)
      return
    }
    scheduleCheckpoint(active, cleanExit, reason, nowMs)
  }

  function resetGap() {
    prevStart = 0
    prevEnd = 0
  }

  function startSession(modeCode = 0, quality = 2) {
    sessionActive = true
    sessionMode = Number.isInteger(modeCode) ? modeCode : 0
    sessionQuality = safeInt(quality)
    lastFreezeCheckpointAt = -Infinity
    resetGap()
    noteEvent(6, sessionMode)
    checkpoint(true, false, 'active')
  }

  function endSession(clean = true, reason = 'leave') {
    if (!sessionActive && clean) return
    sessionActive = false
    resetGap()
    checkpoint(false, !!clean, reason, perfNow(), true)
  }

  function noteContextLost() {
    noteEvent(8, 0)
    if (sessionActive) {
      sessionActive = false
      checkpoint(true, false, 'contextlost', perfNow(), true)
    }
  }

  function resetInterval() {
    ivFrames = ivOver12Frames = ivHitches33 = ivHitches50 = ivFreezes120 = ivFreezes250 = ivGpuDriverStalls50 = ivMaxMs = 0
    ivHasWorst = false
  }

  function reset() {
    cancelPendingCheckpoint()
    ringCursor = ringCount = mainRingCursor = mainRingCount = mainFrames = recentCursor = recentCount = worstCount = 0
    totalFrames = over12Frames = hitches33 = hitches50 = freezes120 = freezes250 = gpuDriverStalls50 = maxMs = 0
    latestMainSimMs = latestMainHudMs = 0
    resetInterval()
    eventCursor = eventCount = 0
    prevGpu.ready = false
    previousUncleanSession = null
    resetGap()
    if (store) {
      try {
        store.setItem(STORAGE_KEY, JSON.stringify({
          v: 1, active: sessionActive, cleanExit: !sessionActive, reason: 'reset', savedAt: wallClock()
        }))
      } catch {}
    }
  }

  function beginFrame(now, modeCode = 0, quality = 2) {
    const t = Number.isFinite(now) ? now : perfNow()
    const hidden = !!host?.document?.hidden
    if (hidden) {
      wasHidden = true
      inFrame = false
      resetGap()
      return
    }
    if (wasHidden) {
      wasHidden = false
      resetGap()
    }
    frameStart = t
    phaseStart = t
    frameMode = Number.isInteger(modeCode) ? modeCode : 0
    frameQuality = safeInt(quality)
    sessionMode = frameMode
    sessionQuality = frameQuality
    phaseSim = phaseWorld = phaseMirror = phaseRender = phaseHud = 0
    curTotalMs = prevStart > 0 && t > prevStart ? t - prevStart : 0
    curGapMs = prevEnd > 0 && t >= prevEnd ? t - prevEnd : 0
    eventWindowFloor = Math.min(t - 280, (prevEnd > 0 ? prevEnd : t) - 200)
    prevStart = t
    inFrame = true
  }

  function markPhase(slot, now) {
    if (!inFrame) return
    const t = Number.isFinite(now) ? now : perfNow()
    const elapsed = Math.max(0, t - phaseStart)
    phaseStart = t
    if (slot === 0) phaseSim += elapsed
    else if (slot === 1) phaseWorld += elapsed
    else if (slot === 2) phaseMirror += elapsed
    else if (slot === 3) phaseRender += elapsed
    else if (slot === 4) phaseHud += elapsed
  }

  function insertWorst(item) {
    let idx = -1
    if (worstCount < WORST_CAP) idx = worstCount++
    else if (item.totalMs > worstPool[WORST_CAP - 1].totalMs) idx = WORST_CAP - 1
    else return
    copyHitch(worstPool[idx], item)
    while (idx > 0 && worstPool[idx].totalMs > worstPool[idx - 1].totalMs) {
      copyHitch(sortScratch, worstPool[idx - 1])
      copyHitch(worstPool[idx - 1], worstPool[idx])
      copyHitch(worstPool[idx], sortScratch)
      idx--
    }
  }

  function updateGpuSnapshot(rendererInfo) {
    let programsDelta = 0, texturesDelta = 0, geometriesDelta = 0
    if (rendererInfo) {
      const programs = Array.isArray(rendererInfo.programs)
        ? rendererInfo.programs.length
        : (Number.isFinite(rendererInfo.programs) ? rendererInfo.programs : 0)
      const textures = rendererInfo.memory?.textures ?? rendererInfo.textures ?? 0
      const geometries = rendererInfo.memory?.geometries ?? rendererInfo.geometries ?? 0
      const calls = Number.isFinite(rendererInfo.render?.drawCalls)
        ? rendererInfo.render.drawCalls
        : (rendererInfo.render?.calls ?? rendererInfo.calls ?? 0)
      const triangles = rendererInfo.render?.triangles ?? rendererInfo.triangles ?? 0
      if (prevGpu.ready) {
        programsDelta = Math.max(0, programs - prevGpu.programs)
        texturesDelta = Math.max(0, textures - prevGpu.textures)
        geometriesDelta = Math.max(0, geometries - prevGpu.geometries)
      }
      prevGpu.ready = true
      prevGpu.programs = programs
      prevGpu.textures = textures
      prevGpu.geometries = geometries
      currentGpu.programs = programs
      currentGpu.textures = textures
      currentGpu.geometries = geometries
      currentGpu.calls = calls
      currentGpu.triangles = triangles
    }
    return { programsDelta, texturesDelta, geometriesDelta }
  }

  function recordPresentedSample({
    totalMs,
    jsMs,
    gapMs,
    simMs,
    worldMs,
    mirrorMs,
    renderMs,
    hudMs,
    atMs,
    rendererInfo = null,
    pilot = null,
    pendingUploads = 0,
    isWorkerSample = false
  }) {
    const { programsDelta, texturesDelta, geometriesDelta } = updateGpuSnapshot(rendererInfo)
    totalFrames++
    ivFrames++
    totalRing[ringCursor] = totalMs
    gapRing[ringCursor] = gapMs
    worldRing[ringCursor] = worldMs
    mirrorRing[ringCursor] = mirrorMs
    renderRing[ringCursor] = renderMs
    if (!isWorkerSample) {
      jsRing[ringCursor] = jsMs
      simRing[ringCursor] = simMs
      hudRing[ringCursor] = hudMs
    }
    ringCursor = (ringCursor + 1) % RING_SIZE
    if (ringCount < RING_SIZE) ringCount++

    if (totalMs > maxMs) maxMs = totalMs
    if (totalMs > ivMaxMs) ivMaxMs = totalMs
    if (totalMs > 12) { over12Frames++; ivOver12Frames++ }
    if (totalMs >= 33.4) { hitches33++; ivHitches33++ }
    if (totalMs >= 50) { hitches50++; ivHitches50++ }
    if (totalMs >= CRITICAL_FREEZE_MS) { freezes120++; ivFreezes120++ }
    if (totalMs >= 250) { freezes250++; ivFreezes250++ }

    if (totalMs >= 33.4 || jsMs >= 22) {
      const floor = isWorkerSample ? (atMs - Math.max(280, totalMs + 100)) : eventWindowFloor
      const { bestCode, bestArg } = latestEventSince(floor)
      scratchHitch.atMs = atMs
      scratchHitch.mode = isWorkerSample ? sessionMode : frameMode
      scratchHitch.quality = isWorkerSample ? sessionQuality : frameQuality
      scratchHitch.totalMs = totalMs
      scratchHitch.jsMs = jsMs
      scratchHitch.gapMs = gapMs
      scratchHitch.simMs = simMs
      scratchHitch.worldMs = worldMs
      scratchHitch.mirrorMs = mirrorMs
      scratchHitch.renderMs = renderMs
      scratchHitch.hudMs = hudMs
      scratchHitch.programsDelta = programsDelta
      scratchHitch.texturesDelta = texturesDelta
      scratchHitch.geometriesDelta = geometriesDelta
      scratchHitch.calls = currentGpu.calls
      scratchHitch.pendingUploads = safeInt(pendingUploads)
      scratchHitch.eventCode = bestCode
      scratchHitch.eventArg = bestArg
      scratchHitch.px = safeInt(pilot?.x)
      scratchHitch.py = safeInt(pilot?.y)
      scratchHitch.pz = safeInt(pilot?.z)
      scratchHitch.cause = classifyCause(scratchHitch)

      if (totalMs >= 50 && scratchHitch.cause === 'gpu-driver-stall') {
        gpuDriverStalls50++
        ivGpuDriverStalls50++
      }

      copyHitch(recentPool[recentCursor], scratchHitch)
      recentCursor = (recentCursor + 1) % HITCH_CAP
      if (recentCount < HITCH_CAP) recentCount++
      insertWorst(scratchHitch)
      if (!ivHasWorst || totalMs > ivWorst.totalMs) {
        copyHitch(ivWorst, scratchHitch)
        ivHasWorst = true
      }

      if (sessionActive && totalMs >= CRITICAL_FREEZE_MS) {
        checkpoint(true, false, 'freeze', atMs)
      }
    }
  }

  function recordWorkerFrame({
    intervalMs,
    renderMs = 0,
    hudMs = 0,
    rendererInfo = null,
    gpu = null,
    pilot = null,
    pendingUploads = 0,
    atMs
  } = {}) {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs > 15_000) return false
    const t = Number.isFinite(atMs) ? atMs : perfNow()
    const rMs = Number.isFinite(renderMs) && renderMs >= 0 ? renderMs : 0
    const wHudMs = Number.isFinite(hudMs) && hudMs >= 0 ? hudMs : latestMainHudMs
    const gapMs = Math.max(0, intervalMs - rMs)
    recordPresentedSample({
      totalMs: intervalMs,
      jsMs: rMs,
      gapMs,
      simMs: latestMainSimMs,
      worldMs: 0,
      mirrorMs: 0,
      renderMs: rMs,
      hudMs: wHudMs,
      atMs: t,
      rendererInfo: rendererInfo || gpu,
      pilot,
      pendingUploads,
      isWorkerSample: true
    })
    return true
  }

  function endFrame(endNow, rendererInfo = null, pilot = null, pendingUploads = 0) {
    if (!inFrame) return
    inFrame = false
    const t = Number.isFinite(endNow) ? endNow : perfNow()
    const jsMs = Math.max(0, t - frameStart)
    prevEnd = t
    let totalMs = curTotalMs > 0 ? curTotalMs : jsMs
    if (!offscreenWorkerMode && curTotalMs > 0 && jsMs > curTotalMs) {
      const effectiveTotal = curGapMs + jsMs
      const credit = effectiveTotal - curTotalMs
      totalMs = effectiveTotal
      prevStart += credit
    }

    if (offscreenWorkerMode) {
      // Offscreen Worker owns presented render frame intervals; keep Main-Thread rAF
      // strictly in Main-Thread diagnostic rings so idle Main-Thread rAF never masks Worker FPS/stalls.
      mainFrames++
      mainTotalRing[mainRingCursor] = totalMs
      jsRing[mainRingCursor] = jsMs
      simRing[mainRingCursor] = phaseSim
      hudRing[mainRingCursor] = phaseHud
      mainRingCursor = (mainRingCursor + 1) % RING_SIZE
      if (mainRingCount < RING_SIZE) mainRingCount++
      latestMainSimMs = phaseSim
      latestMainHudMs = phaseHud
      return
    }

    recordPresentedSample({
      totalMs,
      jsMs,
      gapMs: curGapMs,
      simMs: phaseSim,
      worldMs: phaseWorld,
      mirrorMs: phaseMirror,
      renderMs: phaseRender,
      hudMs: phaseHud,
      atMs: t,
      rendererInfo,
      pilot,
      pendingUploads,
      isWorkerSample: false
    })
  }

  function installObservers() {
    if (observer || typeof host?.PerformanceObserver !== 'function') return
    try {
      const supported = Array.isArray(host.PerformanceObserver.supportedEntryTypes)
        ? host.PerformanceObserver.supportedEntryTypes
        : null
      const observeTypes = []
      if (!supported || supported.includes('longtask')) observeTypes.push('longtask')
      if (supported?.includes('long-animation-frame')) observeTypes.push('long-animation-frame')
      if (!observeTypes.length) return
      observer = new host.PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entry.entryType === 'long-animation-frame') {
            if (entry.duration >= 50) {
              const blockMs = Number.isFinite(entry.blockingDuration) && entry.blockingDuration > 0
                ? entry.blockingDuration
                : entry.duration
              noteEvent(11, Math.round(blockMs))
            }
          } else if (entry.duration >= 50) {
            noteEvent(7, Math.round(entry.duration))
          }
        }
      })
      observer.observe({ entryTypes: observeTypes })
    } catch {
      observer = null
    }
  }

  function dominantVerdict(totalStats, worstList, recentList) {
    if (freezes120 === 0 && hitches50 === 0 && totalStats.p95 <= 25) return 'smooth'
    const counts = new Map()
    for (const row of worstList) counts.set(row.cause, (counts.get(row.cause) || 0) + row.totalMs)
    for (const row of recentList) counts.set(row.cause, (counts.get(row.cause) || 0) + row.totalMs * 0.5)
    let best = 'driver-frame-drop', bestScore = -1
    for (const [cause, score] of counts) {
      if (score > bestScore) { best = cause; bestScore = score }
    }
    return best
  }

  function report() {
    const total = ringStats(totalRing, scratch, ringCursor, ringCount)
    const jsCursor = offscreenWorkerMode ? mainRingCursor : ringCursor
    const jsCount = offscreenWorkerMode ? mainRingCount : ringCount
    const js = ringStats(jsRing, scratch, jsCursor, jsCount)
    const gap = ringStats(gapRing, scratch, ringCursor, ringCount)
    const mainTotal = offscreenWorkerMode ? ringStats(mainTotalRing, scratch, mainRingCursor, mainRingCount) : total
    const phases = {
      sim: ringStats(simRing, scratch, jsCursor, jsCount),
      world: ringStats(worldRing, scratch, ringCursor, ringCount),
      mirror: ringStats(mirrorRing, scratch, ringCursor, ringCount),
      render: ringStats(renderRing, scratch, ringCursor, ringCount),
      hud: ringStats(hudRing, scratch, jsCursor, jsCount)
    }
    const worst = []
    for (let i = 0; i < worstCount; i++) worst.push(exportHitch(worstPool[i]))
    const recent = []
    for (let i = 0; i < recentCount; i++) {
      const idx = (recentCursor - 1 - i + HITCH_CAP) % HITCH_CAP
      recent.push(exportHitch(recentPool[idx]))
    }
    const { heapMb, deviceMemoryGb } = readMemory(host)
    const workerFps = offscreenWorkerMode && total.mean > 0 ? round1(Math.min(240, 1000 / total.mean)) : 0
    const fpsAvg = offscreenWorkerMode
      ? (workerFps > 0 ? Math.min(240, Math.round(workerFps)) : 0)
      : (total.p50 > 0 ? Math.min(240, Math.round(1000 / total.p50)) : 0)
    const mainFpsAvg = mainTotal.p50 > 0 ? Math.min(240, Math.round(1000 / mainTotal.p50)) : 0
    let windowOver12 = 0
    const winStart = ringCount === RING_SIZE ? ringCursor : 0
    for (let i = 0; i < ringCount; i++) {
      if (totalRing[(winStart + i) % RING_SIZE] > 12) windowOver12++
    }
    const paced120Pct = totalFrames > 0 ? round1(((totalFrames - over12Frames) / totalFrames) * 100) : 0
    const windowPaced120Pct = ringCount > 0 ? round1(((ringCount - windowOver12) / ringCount) * 100) : 0
    const verdict = dominantVerdict(total, worst, recent)
    const verdict120 = (freezes120 === 0 && hitches50 === 0 && hitches33 === 0 && totalFrames > 0 && paced120Pct >= 98)
      ? 'locked-120'
      : (verdict !== 'smooth' ? verdict : 'vsync-drop-120')
    return {
      version: 1,
      mode: MODE_NAMES[sessionMode] || 'hangar',
      quality: sessionQuality,
      offscreenWorker: offscreenWorkerMode,
      frames: totalFrames,
      windowFrames: ringCount,
      fpsAvg,
      paced120Pct,
      windowPaced120Pct,
      over12Frames,
      workerFps,
      workerP95Ms: offscreenWorkerMode ? total.p95 : 0,
      workerMaxMs: offscreenWorkerMode ? round1(maxMs) : 0,
      mainFrames: offscreenWorkerMode ? mainFrames : totalFrames,
      mainFpsAvg,
      maxMs: round1(maxMs),
      hitches33,
      hitches50,
      freezes120,
      freezes250,
      gpuDriverStalls50,
      verdict,
      verdict120,
      total,
      js,
      gap,
      phases,
      gpu: { ...currentGpu },
      heapMb,
      deviceMemoryGb,
      previousUncleanSession,
      desynchronized,
      worst,
      recent
    }
  }

  function intervalStats() {
    const ivCount = Math.min(ivFrames, ringCount)
    const total = ringStats(totalRing, scratch, ringCursor, ivCount)
    const { heapMb } = readMemory(host)
    const verdict = (ivFreezes120 === 0 && ivHitches50 === 0 && total.p95 <= 25)
      ? 'smooth'
      : ivHasWorst ? ivWorst.cause : 'driver-frame-drop'
    const workerFps = offscreenWorkerMode && total.mean > 0 ? round1(Math.min(240, 1000 / total.mean)) : 0
    const fpsAvg = offscreenWorkerMode
      ? (workerFps > 0 ? Math.min(240, Math.round(workerFps)) : 0)
      : (total.p50 > 0 ? Math.min(240, Math.round(1000 / total.p50)) : 0)
    const paced120Pct = ivFrames > 0 ? round1(((ivFrames - ivOver12Frames) / ivFrames) * 100) : 0
    return {
      mode: MODE_NAMES[sessionMode] || 'hangar',
      quality: sessionQuality,
      offscreenWorker: offscreenWorkerMode,
      frames: ivFrames,
      fpsAvg,
      fpsMean: total.mean > 0 ? Math.min(240, Math.round(1000 / total.mean)) : 0,
      paced120Pct,
      over12Frames: ivOver12Frames,
      workerFps,
      workerP95Ms: offscreenWorkerMode ? total.p95 : 0,
      workerMaxMs: offscreenWorkerMode ? round1(ivMaxMs) : 0,
      maxMs: round1(ivMaxMs),
      hitches33: ivHitches33,
      hitches50: ivHitches50,
      freezes120: ivFreezes120,
      freezes250: ivFreezes250,
      gpuDriverStalls50: ivGpuDriverStalls50,
      verdict,
      total,
      gpu: { ...currentGpu },
      heapMb,
      worst: verdict === 'smooth' ? [] : (ivHasWorst ? [exportHitch(ivWorst)] : [])
    }
  }

  return {
    beginFrame,
    markPhase,
    endFrame,
    recordWorkerFrame,
    noteEvent,
    startSession,
    endSession,
    noteContextLost,
    setOffscreenWorker(enabled) { offscreenWorkerMode = enabled === true },
    setDesynchronized(enabled) { desynchronized = enabled === true },
    flushCheckpoint,
    resetGap,
    reset,
    installObservers,
    report,
    intervalStats,
    commitInterval: resetInterval,
    dispose() {
      cancelPendingCheckpoint()
      observer?.disconnect?.()
      observer = null
    },
    get offscreenWorker() { return offscreenWorkerMode },
    get hitches50() { return hitches50 },
    get freezes120() { return freezes120 },
    get freezes250() { return freezes250 },
    get gpuDriverStalls50() { return gpuDriverStalls50 },
    get maxMs() { return maxMs },
    get previousCrash() { return previousUncleanSession }
  }
}
