// Main-Thread proxy client for the OffscreenCanvas WebGPU Render Worker.
// Mirrors the full airspace() surface with zero COOP/COEP and zero SharedArrayBuffer.
import * as T from 'three'
import { getCachedCitySlab } from './city-data-stub.mjs'
import {
  FRAME_HEADER_FLOATS,
  MSG,
  PLAYER_STRIDE,
  packFrameSnapshot,
  unpackTelemetry,
} from './render-worker-protocol.mjs'

const WASM_CALLS_KEY = Symbol.for('sdg.arena.wasmCalls')

function parseQuery(search) {
  if (typeof search === 'string') return search
  if (typeof globalThis.location?.search === 'string') return globalThis.location.search
  return ''
}

/**
 * Determine whether the OffscreenCanvas WebGPU Render Worker path is eligible.
 * Probes `navigator.gpu.requestAdapter()` BEFORE `transferControlToOffscreen()`
 * so WebGL2/Safari/Firefox/low-GPU sessions never irreversibly detach `<canvas>`.
 */
function withProbeTimeout(promise, timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise
  let timer = null
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('probe-timeout')), timeoutMs)
      timer?.unref?.()
    })
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

export async function canUseRenderWorker(canvas, opts = {}) {
  const search = parseQuery(opts.search)
  if (opts.useWorker === false) return false
  if (search.includes('engine=webgl')) return false
  if (search.includes('worker=0')) return false
  if (opts.lowGpu) return false
  if (!opts.paths?.renderWorker) return false

  const WorkerCtor = opts.Worker ?? globalThis.Worker
  if (typeof WorkerCtor !== 'function') return false
  if (!canvas || typeof canvas.transferControlToOffscreen !== 'function') return false

  const gpu = opts.gpu ?? globalThis.navigator?.gpu
  if (!gpu || typeof gpu.requestAdapter !== 'function') return false
  if (opts.skipAdapterProbe) return true

  try {
    const adapter = await withProbeTimeout(
      gpu.requestAdapter({
        powerPreference: opts.coarseMobile ? 'low-power' : 'high-performance',
      }),
      Number.isFinite(opts.probeTimeoutMs) ? opts.probeTimeoutMs : 1200
    )
    return Boolean(adapter)
  } catch {
    return false
  }
}

/**
 * Replace a canvas whose control was already transferred to an OffscreenCanvas
 * so a seamless Main-Thread `airspace(...)` fallback can attach a fresh WebGL2/WebGPU context.
 */
export function replaceTransferredCanvas(canvas) {
  if (!canvas) return null
  const parent = canvas.parentNode
  const clone = canvas.cloneNode(false)
  if (parent && typeof parent.replaceChild === 'function') {
    parent.replaceChild(clone, canvas)
  }
  return clone
}

function makeSparseEmotes(players) {
  if (!players) return null
  let emotes = null
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (p?.emote) {
      if (!emotes) emotes = {}
      emotes[i] = {
        e: p.emote,
        el: p.emoteElapsed || 0,
        u: p.emoteUntil || 0,
        x: p.emoteExtra || null,
      }
    }
  }
  return emotes
}

/**
 * Boot the Render Worker on `canvas` and return an object mirroring the complete
 * `airspace()` contract (plus `connectLookPort(port)` and `setHidden(hidden)`).
 *
 * If booting fails AFTER `transferControlToOffscreen()`, automatically replaces
 * `<canvas>` with a fresh cloned node and throws `{ code: 'WORKER_BOOT_FAILED', fallbackCanvas }`
 * so `main.mjs` can fall back seamlessly to Main-Thread `airspace(...)`.
 */
export async function createRenderWorkerGame(canvas, paths, progress, profiler = null, onStage = null, options = {}) {
  const WorkerCtor = options.Worker ?? globalThis.Worker
  const hasExplicitBootTimeout = Number.isFinite(options.bootTimeoutMs)
  const bootTimeoutMs = hasExplicitBootTimeout ? options.bootTimeoutMs : (options.coarseMobile ? 14000 : 6000)
  const assetTimeoutMs = Number.isFinite(options.assetTimeoutMs) ? options.assetTimeoutMs : 22000
  let offscreen
  try {
    offscreen = canvas.transferControlToOffscreen()
  } catch (err) {
    throw Object.assign(new Error('transferControlToOffscreen failed: ' + (err?.message || err), { cause: err }), {
      code: 'WORKER_BOOT_FAILED',
      fallbackCanvas: canvas,
    })
  }

  let worker
  try {
    worker = new WorkerCtor(paths.renderWorker, { type: 'module', name: 'arena-render-worker' })
  } catch (err) {
    const fallbackCanvas = replaceTransferredCanvas(canvas)
    throw Object.assign(new Error('Failed to spawn render worker: ' + (err?.message || err), { cause: err }), {
      code: 'WORKER_BOOT_FAILED',
      fallbackCanvas,
    })
  }

  const camera = new T.PerspectiveCamera(
    54,
    Math.max(1, globalThis.innerWidth || 1) / Math.max(1, globalThis.innerHeight || 1),
    0.14,
    3500
  )
  const weatherMirror = {
    sun: new T.Vector3(0, 1, 0),
    night: 0,
    cloud: 0,
    rain: 0,
    lightning: 0,
    windX: 0,
    windZ: 0,
  }
  const telState = {
    matrixWorldInverse: camera.matrixWorldInverse.elements,
    projectionMatrix: camera.projectionMatrix.elements,
    camX: 0, camY: 0, camZ: 0, camNear: 0.14, camFar: 3500, camFov: 54,
    clock: 0, q: 2, pendingUploads: 0,
    cockpit: false, console: false, showcasing: false,
    scopeOpen: 0, scopeZoomIndex: 0, scopeSensScale: 1,
    scopeActive: false, scopeZoom: 2, scopeZoomDisplay: 0, scopeFov: 54,
    scopeCharge: 0, scopePhase: 0, scopeStealth: false, scopeRevealLeft: 0,
    scopeRangeDist: -1, scopeRangeTarget: false, scopeRangeCrit: false,
    scopeReadyPulse: 0, scopeCritPulse: 0, scopeBlockedPulse: 0, scopeKillPulse: 0,
    scopeShotFlash: 0, scopeHitFlash: 0,
    workerFps: 0, workerFrameMs: 0, workerP95Ms: 0, workerMaxMs: 0,
    gpuDriverStalls50: 0, workerFrames: 0, workerRenderP95Ms: 0,
    drsScale: 1, drsTargetHz: 60, drsMaxTargetHz: options.maxTargetHz || 240,
    trackActive: false, trackIndex: 0, trackFinish: false,
    renderMs: 0, calls: 0, triangles: 0, programs: 0, textures: 0, geometries: 0,
    wasmCalls: 0, ktx2Count: 0, vramMb: 0,
    sunX: 0, sunY: 1, sunZ: 0, night: 0, cloud: 0, rain: 0, lightning: 0, windX: 0, windZ: 0,
    seq: 0,
    view: 0, side: 1, aimYaw: 0, aimPitch: 0,
  }
  const scopeRangeScratch = { distance: 0, target: null, crit: false }
  const SCOPE_ZOOMS_FALLBACK = [2, 4, 8, 16]
  const scopeMirror = {
    get active() { return telState.scopeActive || telState.scopeOpen > 0.05 },
    get open() { return telState.scopeOpen },
    get zoomIndex() { return telState.scopeZoomIndex },
    get zoomDisplay() { return telState.scopeZoomDisplay },
    get zoom() { return telState.scopeZoom > 0 ? telState.scopeZoom : (SCOPE_ZOOMS_FALLBACK[telState.scopeZoomIndex] ?? 2) },
    get fov() { return telState.scopeFov || 54 },
    get sensitivityScale() { return telState.scopeSensScale },
    get charge() { return telState.scopeCharge },
    get phase() { return telState.scopePhase },
    get stealth() { return telState.scopeStealth },
    get revealLeft() { return telState.scopeRevealLeft },
    get readyPulse() { return telState.scopeReadyPulse },
    get critPulse() { return telState.scopeCritPulse },
    get blockedPulse() { return telState.scopeBlockedPulse },
    get killPulse() { return telState.scopeKillPulse },
    get shotFlash() { return telState.scopeShotFlash },
    get hitFlash() { return telState.scopeHitFlash },
    get rangeInfo() {
      if (!(telState.scopeRangeDist >= 0)) return null
      scopeRangeScratch.distance = telState.scopeRangeDist
      scopeRangeScratch.target = telState.scopeRangeTarget ? true : null
      scopeRangeScratch.crit = telState.scopeRangeCrit
      return scopeRangeScratch
    },
    cues: null,
  }
  const rendererMirror = {
    domElement: canvas,
    get isWebGPURenderer() { return workerMeta.isWebGPU },
    userData: { get backend() { return workerMeta.backend } },
    info: {
      autoReset: false,
      render: { calls: 0, triangles: 0, lines: 0, points: 0, frame: 0 },
      memory: { geometries: 0, textures: 0 },
      programs: [],
      reset() {},
    },
    getContext() { return null },
  }
  let workerMeta = {
    backend: 'webgpu',
    isWebGPU: true,
    offscreenWorker: true,
    gpuHud: false,
    wasmSimd: false,
    wasmCalls: 0,
    ktx2Supported: false,
    ktx2Count: 0,
    vramMb: 0,
    vram: null,
    geometryMb: 0,
    unifiedGpuMb: 0,
    computeActive: false,
    computeCapacity: 0,
    combatReady: false,
    ios120Active: false,
    gpuErrors: 0,
    zeroSizeBuffers: 0,
    gpuDeviceLost: '',
    lastGpuError: '',
    fallbackReason: '',
    fallbackError: '',
  }
  let autoFitMeta = options.autoFit || null
  let gpuHudOverride = null
  const onError = typeof options.onError === 'function' ? options.onError : null
  const onGpuError = typeof options.onGpuError === 'function' ? options.onGpuError : null
  let workerFrameListener = typeof options.onWorkerFrame === 'function' ? options.onWorkerFrame : null
  const nowMs = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())
  const ackTimeoutMs = Number.isFinite(options.ackTimeoutMs) ? Math.max(20, options.ackTimeoutMs) : 120
  let ready = false
  let disposed = false
  let seq = 0
  let sentSeq = 0
  let ackedSeq = 0
  let inFlight = false
  let inFlightSince = 0
  let coalescedPending = false
  let coalescedDt = 0
  let coalescedRawMs = 0
  let coalescedArgs = null
  const coalescedEvents = []
  const coalescedFxEvents = []
  let hasCoalescedDistinctFx = false
  let coalescedCount = 0
  let lookPortConnected = false
  let pendingLookPort = null
  let flightWaiters = new Map()
  let nextFlightId = 1
  let unitWaiters = new Map()
  let nextUnitReqId = 1
  let lastHidden = Boolean(globalThis.document?.hidden)
  let anglesYaw = 0
  let anglesZoom = 1
  let hadDragoonPods = false
  const collapseImpulses = []

  const sendAction = (action, extra) => {
    if (disposed) return
    worker.postMessage({ type: MSG.ACTION, action, ...extra })
  }

  const angles = {
    get yaw() { return anglesYaw },
    set yaw(v) {
      const next = Number(v) || 0
      if (next !== anglesYaw) {
        anglesYaw = next
        sendAction('angles', { yaw: anglesYaw, zoom: anglesZoom })
      }
    },
    get zoom() { return anglesZoom },
    set zoom(v) {
      const next = Number(v) || 1
      if (next !== anglesZoom) {
        anglesZoom = next
        sendAction('angles', { yaw: anglesYaw, zoom: anglesZoom })
      }
    },
  }

  const track = {
    start(pilot) { sendAction('trackStart', { pilot: pilot ? { x: pilot.x, y: pilot.y, z: pilot.z, yaw: pilot.yaw } : null }) },
    stop() { sendAction('trackStop') },
    update() {},
    draw() {},
    dispose() {},
    get active() { return telState.trackActive },
    get index() { return telState.trackIndex },
    get finish() { return telState.trackFinish },
  }

  const engineInfo = {
    get backend() { return workerMeta.backend },
    get isWebGPU() { return workerMeta.isWebGPU },
    get offscreenWorker() { return true },
    get quality() { return telState.q },
    get gpuHud() { return gpuHudOverride !== null ? gpuHudOverride : workerMeta.gpuHud },
    get wasmSimd() { return workerMeta.wasmSimd },
    get wasmCalls() { return (telState.wasmCalls || 0) + (globalThis[WASM_CALLS_KEY] || 0) },
    get ktx2Supported() { return workerMeta.ktx2Supported },
    get ktx2Count() { return telState.ktx2Count || workerMeta.ktx2Count },
    get vramMb() { return telState.vramMb || workerMeta.vramMb },
    get vram() { return workerMeta.vram },
    get geometryMb() { return workerMeta.geometryMb || 0 },
    get unifiedGpuMb() { return workerMeta.unifiedGpuMb || workerMeta.vramMb || 0 },
    get computeActive() { return workerMeta.computeActive },
    get computeCapacity() { return workerMeta.computeCapacity },
    get combatReady() { return Boolean(workerMeta.combatReady) },
    get ios120Active() { return ios120ActiveFn ? Boolean(ios120ActiveFn()) : workerMeta.ios120Active },
    get autoFit() { return autoFitMeta },
    get lookPortConnected() { return lookPortConnected },
    get workerReady() { return ready },
    get lastRenderMs() { return telState.renderMs },
    get lastHudMs() { return workerMeta.hudMs || 0 },
    get workerFps() { return telState.workerFps },
    get workerFrameMs() { return telState.workerFrameMs },
    get workerP95Ms() { return telState.workerP95Ms },
    get workerMaxMs() { return telState.workerMaxMs },
    get gpuDriverStalls50() { return telState.gpuDriverStalls50 },
    get gpuErrors() { return workerMeta.gpuErrors || 0 },
    get zeroSizeBuffers() { return workerMeta.zeroSizeBuffers || 0 },
    get gpuDeviceLost() { return workerMeta.gpuDeviceLost || '' },
    get lastGpuError() { return workerMeta.lastGpuError || '' },
    get fallbackReason() { return workerMeta.fallbackReason || '' },
    get fallbackError() { return workerMeta.fallbackError || '' },
  }
  let ios120ActiveFn = null
  let pendingHudMeta = null
  function setHudMeta(meta) { pendingHudMeta = meta || null }
  function setIos120ActiveGetter(fn) { ios120ActiveFn = typeof fn === 'function' ? fn : null }
  function setWorkerFrameListener(fn) { workerFrameListener = typeof fn === 'function' ? fn : null }
  function setGpuHudEnabled(enabled) {
    const next = Boolean(enabled)
    gpuHudOverride = next
    workerMeta = { ...workerMeta, gpuHud: next }
    sendAction('setGpuHudEnabled', { enabled: next })
    return next
  }
  function setAutoFit(meta) { autoFitMeta = meta || null }
  function resetGap() {
    clearCoalesced()
    sendAction('resetGap')
  }
  function resetMetrics() {
    telState.workerFps = 0
    telState.workerFrameMs = 0
    telState.workerP95Ms = 0
    telState.workerMaxMs = 0
    telState.gpuDriverStalls50 = 0
    telState.workerFrames = 0
    telState.workerRenderP95Ms = 0
    coalescedCount = 0
    sendAction('resetMetrics')
  }
  function clearCoalesced() {
    inFlight = false
    coalescedPending = false
    coalescedDt = 0
    coalescedRawMs = 0
    coalescedArgs = null
    coalescedEvents.length = 0
    coalescedFxEvents.length = 0
    hasCoalescedDistinctFx = false
  }

  function applyTelemetry(buf, meta, workerFrame = null) {
    unpackTelemetry(buf, telState)
    camera.position.set(telState.camX, telState.camY, telState.camZ)
    camera.near = telState.camNear
    camera.far = telState.camFar
    camera.fov = telState.camFov
    camera.matrixWorld.copy(camera.matrixWorldInverse).invert()
    weatherMirror.sun.set(telState.sunX, telState.sunY, telState.sunZ)
    weatherMirror.night = telState.night
    weatherMirror.cloud = telState.cloud
    weatherMirror.rain = telState.rain
    weatherMirror.lightning = telState.lightning
    weatherMirror.windX = telState.windX
    weatherMirror.windZ = telState.windZ
    rendererMirror.info.render.calls = telState.calls
    rendererMirror.info.render.triangles = telState.triangles
    rendererMirror.info.memory.textures = telState.textures
    rendererMirror.info.memory.geometries = telState.geometries
    if (rendererMirror.info.programs.length !== telState.programs) {
      rendererMirror.info.programs.length = telState.programs
    }
    if (meta) {
      const prevErrs = workerMeta.gpuErrors || 0
      const prevZero = workerMeta.zeroSizeBuffers || 0
      const prevLost = workerMeta.gpuDeviceLost || ''
      workerMeta = { ...workerMeta, ...meta, offscreenWorker: true }
      const nextErrs = workerMeta.gpuErrors || 0
      const nextZero = workerMeta.zeroSizeBuffers || 0
      const nextLost = workerMeta.gpuDeviceLost || ''
      if (nextErrs > prevErrs || nextZero > prevZero || (!prevLost && nextLost)) {
        const msg = workerMeta.lastGpuError || nextLost || 'WebGPU worker error'
        onError?.(new Error(msg))
      }
    }
    if (workerFrame && typeof workerFrame === 'object') {
      if (Number.isFinite(workerFrame.fps)) telState.workerFps = workerFrame.fps
      if (Number.isFinite(workerFrame.p95Ms)) telState.workerP95Ms = workerFrame.p95Ms
      if (Number.isFinite(workerFrame.maxMs)) telState.workerMaxMs = workerFrame.maxMs
      if (Number.isFinite(workerFrame.gpuDriverStalls50)) telState.gpuDriverStalls50 = workerFrame.gpuDriverStalls50
      if (Number.isFinite(workerFrame.frames)) telState.workerFrames = workerFrame.frames
      if (Number.isFinite(workerFrame.renderP95Ms)) telState.workerRenderP95Ms = workerFrame.renderP95Ms
      if (Number.isFinite(workerFrame.intervalMs) && workerFrame.intervalMs > 0) {
        telState.workerFrameMs = workerFrame.intervalMs
      }
      if (workerFrameListener) {
        workerFrameListener({
          ...workerFrame,
          gpu: rendererMirror.info,
          pendingUploads: telState.pendingUploads,
        })
      }
    }
    if (telState.seq > ackedSeq) ackedSeq = telState.seq
    if (inFlight && ackedSeq >= sentSeq) {
      inFlight = false
      if (coalescedPending && coalescedArgs && !disposed) {
        flushCoalescedFrame()
      }
    }
  }

  function connectLookPort(port) {
    if (!port || disposed) return false
    if (!ready) {
      pendingLookPort = port
      return true
    }
    try {
      worker.postMessage({ type: MSG.LOOK_PORT, port }, [port])
      lookPortConnected = true
      pendingLookPort = null
      return true
    } catch {
      return false
    }
  }

  let readyResolve, readyReject
  const readyPromise = new Promise((resolve, reject) => {
    readyResolve = resolve
    readyReject = reject
  })

  let bootTimer = null
  let assetPhaseExtended = false
  function armBootTimer(ms) {
    if (bootTimer !== null) clearTimeout(bootTimer)
    bootTimer = setTimeout(() => {
      if (!ready) {
        readyReject(Object.assign(new Error('Render worker boot timed out'), { code: 'WORKER_TIMEOUT' }))
      }
    }, ms)
    bootTimer?.unref?.()
  }
  armBootTimer(bootTimeoutMs)

  worker.onmessage = ev => {
    const msg = ev.data
    if (!msg || typeof msg !== 'object') return
    switch (msg.type) {
      case MSG.PROGRESS:
        if (!hasExplicitBootTimeout && !ready && !assetPhaseExtended) {
          assetPhaseExtended = true
          armBootTimer(assetTimeoutMs)
        }
        progress?.(msg.p)
        break
      case MSG.STAGE:
        if (!hasExplicitBootTimeout && !ready && !assetPhaseExtended && (msg.stage === 'worker-alive' || msg.stage === 'assets' || msg.stage === 'scene' || msg.stage === 'shaders')) {
          assetPhaseExtended = true
          armBootTimer(assetTimeoutMs)
        }
        onStage?.(msg.stage)
        break
      case MSG.READY:
        clearTimeout(bootTimer)
        bootTimer = null
        ready = true
        if (msg.meta) workerMeta = { ...workerMeta, ...msg.meta, offscreenWorker: true }
        if (Number.isFinite(msg.q)) telState.q = msg.q
        if (pendingLookPort) connectLookPort(pendingLookPort)
        if (typeof globalThis.window === 'object' && globalThis.window) {
          globalThis.window.__arenaEngine = engineInfo
        }
        readyResolve(true)
        break
      case MSG.TELEMETRY:
        if (msg.buf) applyTelemetry(msg.buf, msg.meta, msg.workerFrame || null)
        break
      case MSG.PREPARE_FLIGHT_DONE: {
        const resolver = flightWaiters.get(msg.id)
        if (resolver) {
          flightWaiters.delete(msg.id)
          resolver()
        }
        break
      }
      case MSG.UNIT_READY: {
        const resolver = unitWaiters.get(msg.id)
        if (resolver) {
          unitWaiters.delete(msg.id)
          resolver(Boolean(msg.ok))
        }
        break
      }
      case MSG.ERROR:
        if (msg.code === 'WEBGPU_ERROR' && msg.gpuError) {
          const ge = msg.gpuError
          workerMeta = {
            ...workerMeta,
            gpuErrors: Math.max(workerMeta.gpuErrors || 0, ge.uncapturedErrors || 0),
            zeroSizeBuffers: Math.max(workerMeta.zeroSizeBuffers || 0, ge.zeroSizeBufferAttempts || 0),
            gpuDeviceLost: ge.deviceLost || workerMeta.gpuDeviceLost || '',
            lastGpuError: ge.message || workerMeta.lastGpuError || '',
          }
          onGpuError?.(ge)
          if (!onGpuError) onError?.(msg.message || 'WebGPU worker error')
          break
        }
        clearTimeout(bootTimer)
        bootTimer = null
        if (!ready) {
          readyReject(Object.assign(new Error(msg.message || 'Render worker error'), {
            code: msg.code || 'WORKER_BOOT_FAILED',
            stage: msg.stage || '',
          }))
        } else {
          onError?.(msg.message || 'Render worker error')
          console.error('[render-worker]', msg.message)
        }
        break
      default:
        break
    }
  }

  worker.onerror = ev => {
    clearTimeout(bootTimer)
    bootTimer = null
    const err = Object.assign(new Error(ev?.message || 'Render worker crashed'), { code: 'WORKER_BOOT_FAILED' })
    if (!ready) readyReject(err)
    else {
      onError?.(err.message)
      console.error('[render-worker]', err)
    }
  }

  worker.postMessage({
    type: MSG.INIT,
    canvas: offscreen,
    paths,
    unit: Number.isInteger(options.unit) ? options.unit : 0,
    width: Math.max(1, globalThis.innerWidth || 1280),
    height: Math.max(1, globalThis.innerHeight || 720),
    dpr: globalThis.devicePixelRatio || 1,
    coarseMobile: Boolean(options.coarseMobile),
    pilotTouch: Boolean(options.pilotTouch),
    lowGpu: Boolean(options.lowGpu),
    useGpuHud: Boolean(options.useGpuHud),
    gpuHudMaxHz: Number.isFinite(options.gpuHudMaxHz) ? options.gpuHudMaxHz : 30,
    maxDpr: Number.isFinite(options.maxDpr) ? options.maxDpr : (options.coarseMobile ? 1.5 : 2.0),
    qualityCap: Number.isFinite(options.qualityCap) ? options.qualityCap : 2,
    enginePreference: options.enginePreference,
    skipAdapterProbe: Boolean(options.skipAdapterProbe),
    adapterInfo: options.adapterInfo || null,
    maxTargetHz: options.maxTargetHz || 240,
    search: parseQuery(options.search),
    lang: options.lang || globalThis.document?.documentElement?.lang || 'en',
    hidden: lastHidden,
    cityData: getCachedCitySlab(),
  }, [offscreen])

  try {
    await readyPromise
  } catch (err) {
    clearTimeout(bootTimer)
    try { worker.terminate() } catch {}
    const fallbackCanvas = replaceTransferredCanvas(canvas)
    throw Object.assign(err, { code: 'WORKER_BOOT_FAILED', fallbackCanvas })
  }

  function queueCoalescedEvents(cues, fxCues) {
    if (Array.isArray(cues) && cues.length) {
      for (let i = 0; i < cues.length; i++) coalescedEvents.push(cues[i])
      if (coalescedEvents.length > 240) coalescedEvents.splice(0, coalescedEvents.length - 240)
    }
    if (fxCues && fxCues !== cues && Array.isArray(fxCues)) {
      if (!hasCoalescedDistinctFx && coalescedEvents.length && !coalescedFxEvents.length) {
        const back = coalescedEvents.length - (Array.isArray(cues) ? cues.length : 0)
        for (let i = 0; i < back; i++) coalescedFxEvents.push(coalescedEvents[i])
      }
      hasCoalescedDistinctFx = true
      for (let i = 0; i < fxCues.length; i++) coalescedFxEvents.push(fxCues[i])
      if (coalescedFxEvents.length > 240) coalescedFxEvents.splice(0, coalescedFxEvents.length - 240)
    } else if (hasCoalescedDistinctFx && Array.isArray(cues) && cues.length) {
      for (let i = 0; i < cues.length; i++) coalescedFxEvents.push(cues[i])
      if (coalescedFxEvents.length > 240) coalescedFxEvents.splice(0, coalescedFxEvents.length - 240)
    }
  }

  function dispatchFrame(pose, actor, cues, fxCues, input, dt, menu, settings, passiveShield, rawFrameMs, cameraOverride) {
    const hidden = Boolean(globalThis.document?.hidden)
    const touch = Boolean(globalThis.document?.documentElement?.classList?.contains?.('pilot-touch'))
    const playerCount = pose?.players?.length || 0
    const needed = FRAME_HEADER_FLOATS + playerCount * PLAYER_STRIDE
    const nextSeq = ++seq
    const buf = packFrameSnapshot({
      seq: nextSeq,
      dt,
      rawFrameMs: rawFrameMs === undefined ? dt * 1000 : rawFrameMs,
      state: pose,
      me: actor,
      input,
      menu: Boolean(menu),
      settings,
      passiveShield: passiveShield ?? actor?.passiveShield ?? 0,
      cameraOverride,
      angles,
      hidden,
      touch,
      out: new Float32Array(needed),
    })
    const emotes = makeSparseEmotes(pose?.players)
    const pods = pose?.dragoonPods
    let dragoonField = null
    if (pods?.length > 0) {
      hadDragoonPods = true
      const cloned = new Array(pods.length)
      for (let i = 0; i < pods.length; i++) {
        const pd = pods[i]
        const podIdx = pd.index ?? pd.slot ?? i
        cloned[i] = {
          id: pd.id ?? 0,
          owner: pd.owner ?? 0,
          team: pd.team ?? 0,
          index: podIdx,
          slot: pd.slot ?? podIdx,
          mode: pd.mode ?? 0,
          phase: pd.phase ?? 1,
          hp: pd.hp ?? 28,
          maxHp: pd.maxHp ?? 28,
          x: pd.x ?? 0,
          y: pd.y ?? 0,
          z: pd.z ?? 0,
          vx: pd.vx ?? 0,
          vy: pd.vy ?? 0,
          vz: pd.vz ?? 0,
          yaw: pd.yaw ?? 0,
          pitch: pd.pitch ?? 0,
          fireCd: pd.fireCd ?? 0,
          target: pd.target ?? -1,
          age: pd.age ?? 0,
          life: pd.life ?? 0,
        }
      }
      dragoonField = { dragoonPods: cloned }
    } else if (hadDragoonPods) {
      hadDragoonPods = false
      dragoonField = { dragoonPods: null }
    }
    const msg = {
      type: MSG.FRAME_CMD,
      buf,
      ...(emotes ? { emotes } : {}),
      ...(cues?.length ? { events: cues } : {}),
      ...(fxCues && fxCues !== cues && fxCues.length ? { fxEvents: fxCues } : {}),
      ...(pose?.damageChunks?.length ? { damageChunks: pose.damageChunks } : {}),
      ...(dragoonField || {}),
      ...(pendingHudMeta ? { hudMeta: pendingHudMeta } : {}),
    }
    pendingHudMeta = null
    sentSeq = nextSeq
    inFlight = true
    inFlightSince = nowMs()
    worker.postMessage(msg, [buf.buffer])
  }

  function flushCoalescedFrame() {
    if (!coalescedPending || !coalescedArgs || disposed) return
    const args = coalescedArgs
    const accDt = Math.max(0.001, Math.min(0.1, coalescedDt))
    const accRawMs = coalescedRawMs
    const evs = coalescedEvents.length ? coalescedEvents.splice(0) : []
    const fxEvs = hasCoalescedDistinctFx
      ? (coalescedFxEvents.length ? coalescedFxEvents.splice(0) : [])
      : (coalescedFxEvents.length = 0, evs)
    coalescedPending = false
    coalescedDt = 0
    coalescedRawMs = 0
    coalescedArgs = null
    hasCoalescedDistinctFx = false
    dispatchFrame(
      args.pose,
      args.actor,
      evs,
      fxEvs,
      args.input,
      accDt,
      args.menu,
      args.settings,
      args.passiveShield,
      accRawMs,
      args.cameraOverride
    )
  }

  function draw(state, me, events, input, dt, menu, settings, view, passiveShield, rawFrameMs, cameraOverride) {
    if (disposed) return weatherMirror
    const pose = view?.state ?? state
    const actor = view?.me ?? me
    const cues = view?.events ?? events
    const fxCues = view?.fx ?? cues
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : (1 / 60)
    const stepRawMs = rawFrameMs === undefined ? stepDt * 1000 : rawFrameMs
    const now = nowMs()

    // Frame-Ack coalescing: never flood 120Hz FRAME_CMD buffers/postMessages faster
    // than the Render Worker draws. Accumulate true elapsed dt & combat events across
    // coalesced frames with zero Float32Array allocation until the Worker acks.
    if (inFlight && (now - inFlightSince) < ackTimeoutMs) {
      coalescedCount++
      coalescedPending = true
      coalescedDt = Math.min(0.1, coalescedDt + stepDt)
      coalescedRawMs += Math.max(0, Number.isFinite(stepRawMs) ? stepRawMs : 0)
      queueCoalescedEvents(cues, fxCues)
      const camSnap = cameraOverride?.freeCam
        ? {
            freeCam: true,
            position: {
              x: cameraOverride.position?.x ?? 0,
              y: cameraOverride.position?.y ?? 0,
              z: cameraOverride.position?.z ?? 0,
            },
            yaw: cameraOverride.yaw ?? 0,
            pitch: cameraOverride.pitch ?? 0,
            fov: cameraOverride.fov ?? 54,
          }
        : undefined
      coalescedArgs = {
        pose,
        actor,
        input,
        menu: Boolean(menu),
        settings,
        passiveShield,
        cameraOverride: camSnap,
      }
      return weatherMirror
    }

    let sendDt = stepDt
    let sendRawMs = stepRawMs
    let sendEvents = cues
    let sendFxEvents = fxCues
    if (coalescedPending) {
      sendDt = Math.max(0.001, Math.min(0.1, coalescedDt + stepDt))
      sendRawMs = coalescedRawMs + Math.max(0, Number.isFinite(stepRawMs) ? stepRawMs : 0)
      queueCoalescedEvents(cues, fxCues)
      sendEvents = coalescedEvents.length ? coalescedEvents.splice(0) : []
      sendFxEvents = hasCoalescedDistinctFx
        ? (coalescedFxEvents.length ? coalescedFxEvents.splice(0) : [])
        : (coalescedFxEvents.length = 0, sendEvents)
      coalescedPending = false
      coalescedDt = 0
      coalescedRawMs = 0
      coalescedArgs = null
      hasCoalescedDistinctFx = false
    }

    dispatchFrame(pose, actor, sendEvents, sendFxEvents, input, sendDt, menu, settings, passiveShield, sendRawMs, cameraOverride)
    return weatherMirror
  }

  function resize() {
    if (disposed) return
    const width = Math.max(1, globalThis.innerWidth || 1280)
    const height = Math.max(1, globalThis.innerHeight || 720)
    const dpr = globalThis.devicePixelRatio || 1
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    worker.postMessage({ type: MSG.RESIZE, width, height, dpr })
  }

  function quality(mode) {
    if (disposed) return
    worker.postMessage({ type: MSG.QUALITY, mode })
  }

  function reset() {
    if (disposed) return
    clearCoalesced()
    worker.postMessage({ type: MSG.RESET })
  }

  function prepareFlight() {
    if (disposed) return
    worker.postMessage({ type: MSG.PREPARE_FLIGHT, async: false, id: nextFlightId++ })
  }

  function prepareFlightAsync() {
    if (disposed) return Promise.resolve()
    const id = nextFlightId++
    return new Promise(resolve => {
      flightWaiters.set(id, resolve)
      worker.postMessage({ type: MSG.PREPARE_FLIGHT, async: true, id })
    })
  }

  function setHidden(hidden) {
    const h = Boolean(hidden)
    if (h === lastHidden) return
    lastHidden = h
    clearCoalesced()
    sendAction('visibility', { hidden: h })
  }

  function ensureUnit(unitId) {
    if (disposed) return Promise.resolve(false)
    const id = nextUnitReqId++
    return new Promise(resolve => {
      unitWaiters.set(id, resolve)
      sendAction('ensureUnit', { reqId: id, unitId: Number.isInteger(unitId) ? unitId : 0 })
    })
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearCoalesced()
    clearTimeout(bootTimer)
    for (const resolve of flightWaiters.values()) resolve()
    flightWaiters.clear()
    for (const resolve of unitWaiters.values()) resolve(false)
    unitWaiters.clear()
    try { worker.postMessage({ type: MSG.DISPOSE }) } catch {}
    try { worker.terminate() } catch {}
  }

  return {
    draw,
    reset,
    recoverContext() { return true },
    dispose,
    prepareFlight,
    prepareFlightAsync,
    ensureWorldV2() { sendAction('ensureWorldV2') },
    setFullPhotoMode(enabled) { sendAction('setFullPhotoMode', { enabled: Boolean(enabled) }); return Boolean(enabled) },
    getHk3dStats() { return null },
    getLivingCityStats() { return null },
    ensureUnit,
    track,
    angles,
    resize,
    quality,
    scene: null,
    camera,
    photo: null,
    cycle() {
      if (!telState.cockpit) telState.view = (telState.view + 1) % 3
      telState.cockpit = false
      sendAction('cycle')
      return telState.view
    },
    get view() { return telState.view },
    get side() { return telState.side },
    get aimYaw() { return telState.aimYaw },
    get aimPitch() { return telState.aimPitch },
    renderer: rendererMirror,
    degraded: false,
    get backend() { return workerMeta.backend },
    get isWebGPU() { return workerMeta.isWebGPU },
    optics: null,
    computeFx: null,
    engineInfo,
    pendingUploads: () => telState.pendingUploads,
    noteEvent(code, arg) { sendAction('noteEvent', { code, arg }) },
    get drsScale() { return telState.drsScale },
    get drsTargetHz() { return telState.drsTargetHz },
    get drsMaxTargetHz() { return telState.drsMaxTargetHz },
    setMaxTargetHz(hz) { telState.drsMaxTargetHz = hz; sendAction('setMaxTargetHz', { hz }); return hz },
    get cockpit() { return telState.cockpit },
    toggle() {
      const next = !telState.cockpit
      telState.cockpit = next
      sendAction('toggle')
      return next
    },
    get showcasing() { return telState.showcasing },
    scope: scopeMirror,
    stepScopeZoom(delta) { sendAction('stepScopeZoom', { delta }) },
    setScopeZoom(index) { sendAction('setScopeZoom', { index }) },
    cycleScopeZoom() { sendAction('cycleScopeZoom') },
    get console() { return telState.console },
    toggleConsole() {
      const next = !telState.console
      telState.console = next
      sendAction('toggleConsole')
      return next
    },
    collapseImpulses,
    get q() { return telState.q },
    get clock() { return telState.clock },
    get workerFps() { return telState.workerFps },
    get workerFrameMs() { return telState.workerFrameMs },
    get workerP95Ms() { return telState.workerP95Ms },
    get workerMaxMs() { return telState.workerMaxMs },
    get gpuDriverStalls50() { return telState.gpuDriverStalls50 },
    get coalescedFrames() { return coalescedCount },
    getDistrictDebug() { return workerMeta.districts ?? null },
    resetGap,
    resetMetrics,
    setWorkerFrameListener,
    connectLookPort,
    setHidden,
    setHudMeta,
    setGpuHudEnabled,
    setAutoFit,
    setIos120ActiveGetter,
    offscreenWorker: true,
    canvas,
  }
}
