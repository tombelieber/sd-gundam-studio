// Dedicated OffscreenCanvas WebGPU Render Worker entry.
// Zero COOP/COEP headers, zero SharedArrayBuffer — uses exclusively Transferable ArrayBuffers.
import {
  MSG,
  TELEMETRY_FLOATS,
  packTelemetry,
  unpackFrameSnapshot,
  unpackLookDelta,
} from './render-worker-protocol.mjs'

const noop = () => {}

async function importWithRetry(loadFn, attempts = 3) {
  let lastErr = null
  for (let i = 0; i < attempts; i++) {
    try {
      return await loadFn()
    } catch (err) {
      lastErr = err
      if (i + 1 >= attempts) break
      await new Promise(resolve => setTimeout(resolve, i === 0 ? 150 : 350))
    }
  }
  throw lastErr
}

const WASM_CALLS_KEY = Symbol.for('sdg.arena.wasmCalls')

const WORKER_FRAME_WINDOW_DEFAULT = 240
const MAX_VALID_WORKER_INTERVAL_MS = 15_000

/**
 * Zero-allocation presented-frame interval & GPU-driver-stall tracker for the
 * OffscreenCanvas Render Worker. Captures real stalls/freezes up to 15s (never
 * truncating >=250ms spikes) and supports clean reset via window.__arenaMetrics.reset().
 */
export function createWorkerFrameStats(windowSize = WORKER_FRAME_WINDOW_DEFAULT) {
  const cap = Math.max(8, Math.round(windowSize) || WORKER_FRAME_WINDOW_DEFAULT)
  const intervalRing = new Float32Array(cap)
  const renderRing = new Float32Array(cap)
  const scratch = new Float32Array(cap)
  let count = 0
  let head = 0
  let frames = 0
  let frameMs = 0
  let fps = 0
  let p50Ms = 0
  let p95Ms = 0
  let p99Ms = 0
  let maxMs = 0
  let renderP95Ms = 0
  let hitches33 = 0
  let hitches50 = 0
  let freezes120 = 0
  let freezes250 = 0
  let gpuDriverStalls50 = 0

  function pct(sorted, n, p) {
    if (!n) return 0
    return sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))]
  }

  function record(intervalMs, renderMs = 0) {
    if (!(intervalMs > 0 && intervalMs < MAX_VALID_WORKER_INTERVAL_MS)) return false
    const rMs = Number.isFinite(renderMs) && renderMs >= 0 ? renderMs : 0
    frameMs = intervalMs
    frames++
    if (intervalMs > maxMs) maxMs = intervalMs
    if (intervalMs >= 33.4) hitches33++
    if (intervalMs >= 50) {
      hitches50++
      const gapMs = Math.max(0, intervalMs - rMs)
      if (gapMs >= 25 && gapMs > rMs * 1.4) gpuDriverStalls50++
    }
    if (intervalMs >= 120) freezes120++
    if (intervalMs >= 250) freezes250++

    intervalRing[head] = intervalMs
    renderRing[head] = rMs
    head = (head + 1) % cap
    if (count < cap) count++

    let sum = 0
    for (let i = 0; i < count; i++) {
      const v = intervalRing[i]
      sum += v
      scratch[i] = v
    }
    const mean = sum / count
    fps = mean > 0 ? Math.min(240, 1000 / mean) : 0
    const sorted = scratch.subarray(0, count).sort()
    p50Ms = pct(sorted, count, 0.5)
    p95Ms = pct(sorted, count, 0.95)
    p99Ms = pct(sorted, count, 0.99)

    for (let i = 0; i < count; i++) scratch[i] = renderRing[i]
    const sortedRender = scratch.subarray(0, count).sort()
    renderP95Ms = pct(sortedRender, count, 0.95)
    return true
  }

  function reset() {
    count = 0
    head = 0
    frames = 0
    frameMs = 0
    fps = 0
    p50Ms = 0
    p95Ms = 0
    p99Ms = 0
    maxMs = 0
    renderP95Ms = 0
    hitches33 = 0
    hitches50 = 0
    freezes120 = 0
    freezes250 = 0
    gpuDriverStalls50 = 0
  }

  return {
    record,
    reset,
    get frames() { return frames },
    get frameMs() { return frameMs },
    get fps() { return fps },
    get p50Ms() { return p50Ms },
    get p95Ms() { return p95Ms },
    get p99Ms() { return p99Ms },
    get maxMs() { return maxMs },
    get renderP95Ms() { return renderP95Ms },
    get hitches33() { return hitches33 },
    get hitches50() { return hitches50 },
    get freezes120() { return freezes120 },
    get freezes250() { return freezes250 },
    get gpuDriverStalls50() { return gpuDriverStalls50 },
  }
}

export function accumulateWorkerDt(accumulatedDt, cmdDt) {
  const step = Number.isFinite(cmdDt) && cmdDt > 0 ? cmdDt : 0
  const base = Number.isFinite(accumulatedDt) && accumulatedDt > 0 ? accumulatedDt : 0
  return Math.min(0.1, base + step)
}

export function resolveWorkerRawMs(workerIntervalMs, lastWorkerFrameMs, cmdRawFrameMs) {
  if (Number.isFinite(workerIntervalMs) && workerIntervalMs > 0 && workerIntervalMs < MAX_VALID_WORKER_INTERVAL_MS) {
    return workerIntervalMs
  }
  if (Number.isFinite(lastWorkerFrameMs) && lastWorkerFrameMs > 0) return lastWorkerFrameMs
  return Number.isFinite(cmdRawFrameMs) && cmdRawFrameMs > 0 ? cmdRawFrameMs : 16.67
}

/**
 * Eliminates Main-Thread rAF vs Worker rAF same-VSync beat-frequency hitches (33.4ms on 4ms GPU):
 * when Worker rAF fires right before Main-Thread `sim()` posts `MSG.FRAME_CMD` (1-12ms late),
 * dispatch the frame immediately upon `FRAME_CMD` arrival while keeping strictly <= 1 draw per VSync.
 */
export function shouldDispatchOnMissedRaf({
  missedRafAt = 0,
  now = 0,
  lastDrawAt = 0,
  rafIntervalMs = 16.67,
  hidden = false,
  menu = false,
  hasGame = true,
} = {}) {
  if (!hasGame || hidden || menu || !(missedRafAt > 0)) return false
  const lateMs = now - missedRafAt
  if (!(lateMs >= 0 && lateMs <= Math.max(4, Math.min(13, rafIntervalMs * 0.72)))) return false
  return lastDrawAt <= 0 || (now - lastDrawAt) >= Math.max(3, rafIntervalMs * 0.55)
}

/**
 * Extrapolated intermediate sub-frames are ONLY safe on touch devices streaming
 * direct 120Hz `lookPort` deltas. On Desktop mouse-look, `lookPort` is unused so
 * synthesizing extrapolated subframes between 120Hz Main-Thread `sim()` ticks freezes
 * camera yaw/pitch on alternating frames, causing visible camera judder while still
 * reporting 120 FPS.
 */
export function canSynthesizeWorkerSubFrame({
  pendingFrame = false,
  menu = false,
  hasInput = false,
  pilotTouch = false,
  pendingLookCount = 0,
  hasTouchLookInput = false,
  maxTargetHz = 60,
  lastDrawAt = 0,
  sinceLastDraw = 0,
  sinceLastCmd = 0,
  extrapolatedElapsed = 0,
} = {}) {
  if (pendingFrame || menu || !hasInput) return false
  if (!pilotTouch || !(pendingLookCount > 0 || hasTouchLookInput)) return false
  return maxTargetHz > 65 &&
    lastDrawAt > 0 &&
    sinceLastDraw >= 6.5 &&
    sinceLastCmd >= 6.5 &&
    extrapolatedElapsed < 0.025
}

/**
 * Matches Main-Thread `airspace` attachment: both Online Free Flight (`shared`)
 * AND Offline Solo Explore (`flight && !clash`) require `freeAirspace()` so
 * Victoria Peak / survey districts activate outside Clash/Practice.
 */
export function shouldEnableWorkerFreeAirspace(state) {
  return Boolean(state && (state.shared || state.flight) && !state.clash)
}

/**
 * Lightweight Worker-side profiler proxy passed into `airspace()` / `createGpuPacer()`
 * so `pacer.noteEvent(code, arg)` (e.g. `district-detail#N`, `district-base#N`,
 * `tex-upload`, `shader-compile`) is forwarded over `MSG.TELEMETRY` to Main-Thread
 * `FrameProfiler` with zero per-frame allocation when no events occurred.
 */
export function createWorkerProfilerProxy(maxEvents = 16) {
  const cap = Math.max(2, (maxEvents | 0) * 2)
  const pending = []
  return {
    markPhase: noop,
    setDesynchronized: noop,
    noteEvent(code, arg = 0) {
      const c = code | 0
      if (c <= 0) return
      if (pending.length >= cap) pending.splice(0, 2)
      pending.push(c, arg | 0)
    },
    drain() {
      return pending.length ? pending.splice(0) : null
    },
    clear() {
      pending.length = 0
    },
  }
}

/**
 * Zero-allocation TTL + O(1) memory-counter cache for Worker telemetry VRAM queries.
 * Prevents calling `vramBreakdown()` (`scene.traverse()` + `memoryMap.forEach()`) 60x/sec
 * or periodically during combat when `renderer.info.memory` texture/geometry counts have
 * not changed (and throttles even when counts change to >= 2500ms during active combat).
 */
export function createTelemetryVramCache(ttlMs = 1500, combatChangeTtlMs = 2500) {
  let initialized = false
  let lastAt = -Infinity
  let lastTex = -1
  let lastGeo = -1
  let calls = 0
  const state = {
    vram: null,
    vramMb: 0,
    read(eng, forceMeta = false, nowMs = performance.now(), texCount = -1, geoCount = -1, inCombat = false) {
      if (!eng) return state
      const hasCounts = texCount >= 0 && geoCount >= 0
      const countsUnchanged = hasCounts && texCount === lastTex && geoCount === lastGeo
      let shouldUpdate = false
      if (!initialized || forceMeta) {
        shouldUpdate = true
      } else if (inCombat) {
        if (!countsUnchanged && (nowMs - lastAt) >= combatChangeTtlMs) {
          shouldUpdate = true
        }
      } else if ((nowMs - lastAt) > ttlMs) {
        shouldUpdate = true
      }
      if (shouldUpdate) {
        calls++
        const next = eng.vram ?? null
        state.vram = next
        state.vramMb = Number.isFinite(next?.totalMb) ? next.totalMb : (eng.vramMb ?? 0)
        lastAt = nowMs
        if (hasCounts) {
          lastTex = texCount
          lastGeo = geoCount
        }
        initialized = true
      }
      return state
    },
    reset() {
      initialized = false
      state.vram = null
      state.vramMb = 0
      lastAt = -Infinity
      lastTex = -1
      lastGeo = -1
    },
    get calls() { return calls },
  }
  return state
}

function createClassList(hasTouchGetter) {
  const set = new Set()
  return {
    contains(name) {
      if (name === 'pilot-touch') return !!hasTouchGetter()
      return set.has(name)
    },
    add(...names) { for (const n of names) set.add(n) },
    remove(...names) { for (const n of names) set.delete(n) },
    toggle(name, force) {
      const has = force !== undefined ? !!force : !set.has(name)
      if (has) set.add(name)
      else set.delete(name)
      return has
    },
  }
}

function patchOffscreenStyle(canvas) {
  if (!canvas) return canvas
  if (!canvas.style) {
    try {
      canvas.style = { width: '', height: '', cssText: '', display: '', pointerEvents: '' }
    } catch {
      try {
        Object.defineProperty(canvas, 'style', {
          value: { width: '', height: '', cssText: '', display: '', pointerEvents: '' },
          configurable: true,
          writable: true,
        })
      } catch {}
    }
  }
  if (typeof canvas.setAttribute !== 'function') {
    try { canvas.setAttribute = noop } catch {}
  }
  if (typeof canvas.getAttribute !== 'function') {
    try { canvas.getAttribute = () => null } catch {}
  }
  if (typeof canvas.addEventListener !== 'function') {
    try { canvas.addEventListener = noop } catch {}
  }
  if (typeof canvas.removeEventListener !== 'function') {
    try { canvas.removeEventListener = noop } catch {}
  }
  return canvas
}

/**
 * Attach DOM-like layout properties expected by Three.js WebGPURenderer / lenses
 * onto a transferred OffscreenCanvas without clobbering native EventTarget methods.
 */
export function ensureCanvasShims(canvas, getSize) {
  if (!canvas) return canvas
  patchOffscreenStyle(canvas)
  const size = () => {
    const s = getSize()
    return { w: Math.max(1, s.w | 0), h: Math.max(1, s.h | 0) }
  }
  try {
    Object.defineProperty(canvas, 'clientWidth', { get: () => size().w, configurable: true })
    Object.defineProperty(canvas, 'clientHeight', { get: () => size().h, configurable: true })
  } catch {}
  try {
    canvas.getBoundingClientRect = () => {
      const { w, h } = size()
      return { x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON() { return this } }
    }
  } catch {}
  return canvas
}

/**
 * Install minimal Worker global shims BEFORE dynamically importing `airspace.mjs`.
 * Exported so unit tests can verify shim behavior in Node without a real browser Worker.
 */
export function installWorkerShims(target = globalThis, opts = {}) {
  const state = {
    width: Math.max(1, opts.width | 0 || 1280),
    height: Math.max(1, opts.height | 0 || 720),
    dpr: Number.isFinite(opts.dpr) && opts.dpr > 0 ? opts.dpr : 1,
    coarseMobile: Boolean(opts.coarseMobile),
    pilotTouch: Boolean(opts.pilotTouch ?? opts.coarseMobile),
    reducedMotion: Boolean(opts.reducedMotion),
    hidden: Boolean(opts.hidden),
    search: typeof opts.search === 'string' ? opts.search : '',
  }

  const defineProp = (key, descriptor) => {
    try {
      Object.defineProperty(target, key, { configurable: true, ...descriptor })
    } catch {
      try { target[key] = descriptor.value } catch {}
    }
  }

  defineProp('innerWidth', { get: () => state.width, set: v => { state.width = Math.max(1, Number(v) || 1) } })
  defineProp('innerHeight', { get: () => state.height, set: v => { state.height = Math.max(1, Number(v) || 1) } })
  defineProp('devicePixelRatio', { get: () => state.dpr, set: v => { state.dpr = Math.max(0.5, Number(v) || 1) } })

  defineProp('matchMedia', {
    value: query => {
      const q = String(query || '')
      const matches =
        /pointer\s*:\s*coarse/i.test(q) ? state.coarseMobile :
        /prefers-reduced-motion\s*:\s*reduce/i.test(q) ? state.reducedMotion :
        false
      return {
        matches,
        media: q,
        onchange: null,
        addEventListener: noop,
        removeEventListener: noop,
        addListener: noop,
        removeListener: noop,
        dispatchEvent: () => false,
      }
    },
    writable: true,
  })

  const createCanvas = opts.createCanvas || (() => {
    if (typeof target.OffscreenCanvas === 'function') {
      return patchOffscreenStyle(new target.OffscreenCanvas(300, 150))
    }
    return patchOffscreenStyle({
      width: 300,
      height: 150,
      getContext: () => null,
    })
  })

  const classList = createClassList(() => state.pilotTouch)
  const doc = {
    get hidden() { return state.hidden },
    get visibilityState() { return state.hidden ? 'hidden' : 'visible' },
    documentElement: {
      classList,
      style: {},
      dataset: {},
      lang: 'en',
    },
    body: null,
    fonts: null,
    createElement(tag) {
      if (String(tag).toLowerCase() === 'canvas') return createCanvas()
      return { style: {}, classList: createClassList(() => false), setAttribute: noop, getAttribute: () => null, addEventListener: noop, removeEventListener: noop }
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener: noop,
    removeEventListener: noop,
  }
  defineProp('document', { value: doc, writable: true })

  // Dedicated Worker never blocks the browser UI thread; avoid Three.js compileAsync
  // falling back to 16.7ms rAF sleeps (~13.6s) while yielding real 0ms macrotasks via
  // MessageChannel so Safari WebKit Worker rAF never starves in a microtask loop.
  if (!target.scheduler || typeof target.scheduler.yield !== 'function') {
    const yieldFn = typeof MessageChannel === 'function'
      ? (() => {
          let ch = null
          const queue = []
          return () => new Promise(resolve => {
            if (!ch) {
              ch = new MessageChannel()
              ch.port2.unref?.()
              ch.port1.onmessage = () => {
                const fn = queue.shift()
                if (!queue.length) ch.port1.unref?.()
                if (fn) fn()
              }
            }
            ch.port1.ref?.()
            queue.push(resolve)
            ch.port2.postMessage(0)
          })
        })()
      : () => new Promise(resolve => setTimeout(resolve, 0))
    defineProp('scheduler', { value: { yield: yieldFn }, writable: true })
  }

  // Keep globalThis.location.search readable by renderer-backend.mjs without mutating read-only WorkerLocation.
  if (state.search && !target.location?.search) {
    try {
      defineProp('location', { value: { search: state.search, href: '', origin: '', pathname: '/play' }, writable: true })
    } catch {}
  }

  return {
    state,
    updateSize(width, height, dpr) {
      if (Number.isFinite(width) && width > 0) state.width = Math.max(1, Math.round(width))
      if (Number.isFinite(height) && height > 0) state.height = Math.max(1, Math.round(height))
      if (Number.isFinite(dpr) && dpr > 0) state.dpr = dpr
    },
    setHidden(hidden) { state.hidden = Boolean(hidden) },
    setPilotTouch(touch) { state.pilotTouch = Boolean(touch) },
    setCoarseMobile(coarse) { state.coarseMobile = Boolean(coarse) },
  }
}

function startWorkerRuntime(scope) {
  let shims = null
  let canvas = null
  let game = null
  let rafId = 0
  let disposed = false
  let pendingFrame = false
  let frameSeq = 0
  let lastWeather = null
  let lastRenderMs = 0
  let lastTelemetryAt = 0
  let lookPort = null
  let pendingLookDx = 0
  let pendingLookDy = 0
  let pendingLookCount = 0
  let pendingEvents = []
  let pendingFxEvents = []
  let hasDistinctFx = false
  let damageChunks = []
  let activeDragoonPods = []
  let setCombat2FrameFn = null
  let activeAirspace = null
  let frameTarget = null
  let hasFrame = false
  let freeAirspaceFn = null
  let loadLocaleFn = null
  const loadedLocales = new Set(['en'])
  let gpuHud = null
  let gpuHudAllowed = false
  let gpuHudWarmed = false
  let workerSpatialStep = 0
  let gpuHudMaxDpr = 1.5
  let workerHud = null
  let workerMapZoom = null
  let lastHudMeta = null
  let lastHudMs = 0
  let hudWasMenu = true
  let hudOverlayHandle = null
  let activeFrameCtx = null
  let telemetryScratch = new Float32Array(TELEMETRY_FLOATS)
  const lookScratch = { dx: 0, dy: 0, t: 0 }
  let telemetryTick = 0
  let maxTargetHz = 240
  let lastDrawAt = 0
  let lastCmdAt = 0
  let rafIntervalMs = 16.67
  let prevRafAt = 0
  let missedRafAt = 0
  let extrapolatedElapsed = 0
  let accumulatedDt = 0
  let prevWasMenu = true
  let tslDebug = false
  let hasTouchLookInput = false
  const workerStats = createWorkerFrameStats(WORKER_FRAME_WINDOW_DEFAULT)
  const vramCache = createTelemetryVramCache(1500)
  const workerProfiler = createWorkerProfilerProxy(16)

  function recordWorkerFrameInterval(intervalMs, renderMs = 0) {
    return workerStats.record(intervalMs, renderMs)
  }

  const post = (msg, transfer) => {
    try {
      if (transfer?.length) scope.postMessage(msg, transfer)
      else scope.postMessage(msg)
    } catch {}
  }

  function bindLookPort(port) {
    if (lookPort && lookPort !== port) {
      try { lookPort.onmessage = null; lookPort.close?.() } catch {}
    }
    lookPort = port || null
    hasTouchLookInput = false
    if (!lookPort) return
    lookPort.onmessage = ev => {
      const data = ev.data
      if (!data) return
      if (data instanceof ArrayBuffer || data instanceof Float32Array) {
        unpackLookDelta(data, lookScratch)
        pendingLookDx += lookScratch.dx
        pendingLookDy += lookScratch.dy
        pendingLookCount++
        hasTouchLookInput = true
      } else if (data.type === 'look' || data.type === MSG.LOOK_DELTA) {
        pendingLookDx += Number(data.dx) || 0
        pendingLookDy += Number(data.dy) || 0
        pendingLookCount++
        hasTouchLookInput = true
      }
    }
    try { lookPort.start?.() } catch {}
  }

  function sendTelemetry(forceMeta = false, presentedIntervalMs = 0, isMenuFrame = false, forceVram = forceMeta) {
    if (!game) return
    // Reallocate only if previous buffer was transferred (always true for postMessage transfer).
    const buf = telemetryScratch.byteLength >= TELEMETRY_FLOATS * 4
      ? telemetryScratch
      : new Float32Array(TELEMETRY_FLOATS)
    const nowTel = performance.now()
    const info = game.renderer?.info
    const eng = game.engineInfo
    const wantMeta = forceMeta || ++telemetryTick % 15 === 1 || telemetryTick <= 2
    const texCount = Number.isFinite(info?.memory?.textures) ? info.memory.textures : -1
    const geoCount = Number.isFinite(info?.memory?.geometries) ? info.memory.geometries : -1
    const vramSnap = vramCache.read(eng, forceVram, nowTel, texCount, geoCount, !isMenuFrame)
    packTelemetry({
      camera: game.camera,
      clock: game.clock,
      q: game.q,
      pendingUploads: game.pendingUploads?.() ?? 0,
      cockpit: game.cockpit,
      console: game.console,
      showcasing: game.showcasing,
      scope: game.scope,
      drsScale: game.drsScale,
      drsTargetHz: game.drsTargetHz,
      drsMaxTargetHz: game.drsMaxTargetHz,
      trackActive: game.track?.active,
      trackIndex: game.track?.index,
      trackFinish: game.track?.finish,
      renderMs: lastRenderMs,
      calls: game.isWebGPU ? (info?.render?.drawCalls ?? 0) : (info?.render?.calls ?? 0),
      triangles: info?.render?.triangles ?? 0,
      programs: info?.programs?.length ?? 0,
      textures: info?.memory?.textures ?? 0,
      geometries: info?.memory?.geometries ?? 0,
      wasmCalls: globalThis[WASM_CALLS_KEY] || 0,
      ktx2Count: eng?.ktx2Count ?? 0,
      vramMb: vramSnap.vramMb,
      weather: lastWeather,
      seq: frameSeq,
      workerFps: workerStats.fps,
      workerFrameMs: workerStats.frameMs,
      workerP95Ms: workerStats.p95Ms,
      view: game.view ?? 0,
      side: game.side ?? 1,
      aimYaw: game.aimYaw ?? 0,
      aimPitch: game.aimPitch ?? 0,
    }, buf)
    // Detach ownership via Transferable; allocate a fresh tiny slab next frame if detached.
    const meta = wantMeta
      ? {
          backend: eng?.backend || game.backend || 'webgl2',
          isWebGPU: Boolean(eng?.isWebGPU ?? game.isWebGPU),
          offscreenWorker: true,
          gpuHud: Boolean(gpuHudAllowed && gpuHud?.active || eng?.gpuHud),
          wasmSimd: Boolean(eng?.wasmSimd),
          wasmCalls: globalThis[WASM_CALLS_KEY] || 0,
          ktx2Supported: Boolean(eng?.ktx2Supported),
          ktx2Count: eng?.ktx2Count ?? 0,
          vramMb: vramSnap.vramMb,
          vram: vramSnap.vram,
          computeActive: Boolean(eng?.computeActive),
          computeCapacity: eng?.computeCapacity ?? 0,
          combatReady: Boolean(eng?.combatReady),
          ios120Active: Boolean(eng?.ios120Active),
          gpuErrors: eng?.gpuErrors ?? 0,
          zeroSizeBuffers: eng?.zeroSizeBuffers ?? 0,
          gpuDeviceLost: eng?.gpuDeviceLost || '',
          lastGpuError: eng?.lastGpuError || '',
          hudMs: lastHudMs,
          ...(tslDebug ? { districts: game.getDistrictDebug?.() ?? null } : {}),
        }
      : null
    const pacerEvents = workerProfiler.drain()
    const workerFrame = {
      seq: frameSeq,
      intervalMs: presentedIntervalMs,
      renderMs: lastRenderMs,
      hudMs: lastHudMs,
      menu: Boolean(isMenuFrame),
      fps: workerStats.fps,
      p50Ms: workerStats.p50Ms,
      p95Ms: workerStats.p95Ms,
      p99Ms: workerStats.p99Ms,
      maxMs: workerStats.maxMs,
      renderP95Ms: workerStats.renderP95Ms,
      frames: workerStats.frames,
      hitches33: workerStats.hitches33,
      hitches50: workerStats.hitches50,
      freezes120: workerStats.freezes120,
      freezes250: workerStats.freezes250,
      gpuDriverStalls50: workerStats.gpuDriverStalls50,
      ...(pacerEvents ? { pacerEvents } : {}),
    }
    post({ type: MSG.TELEMETRY, buf, meta, workerFrame }, [buf.buffer])
    telemetryScratch = new Float32Array(TELEMETRY_FLOATS)
    lastTelemetryAt = nowTel
  }

  function drawFrame(now, isSubFrame) {
    const f = frameTarget
    if (!game || !f) return
    pendingFrame = false
    const sinceLastDraw = lastDrawAt > 0 ? (now - lastDrawAt) : 0

    const me = f.state.players[f.actorId] || f.state.players[0]
    if (!me) return
    const inp = f.hasInput ? f.input : null

    if (Boolean(f.menu) !== prevWasMenu) {
      prevWasMenu = Boolean(f.menu)
      lastDrawAt = 0
    }
    const workerIntervalMs = lastDrawAt > 0 ? (now - lastDrawAt) : 0
    // Feed TRUE Worker presented frame interval (NOT Main-Thread f.rawFrameMs!) into
    // game.draw(..., workerRawMs) so DRS and stepQualityBudget react to real GPU frame cost.
    const workerRawMs = resolveWorkerRawMs(workerIntervalMs, workerStats.frameMs, f.rawFrameMs)

    let drawDt = f.dt
    let events
    let fxEvents
    if (isSubFrame) {
      const subDt = Math.max(0.002, Math.min(0.016, sinceLastDraw / 1000))
      extrapolatedElapsed += subDt
      drawDt = subDt
      // Extrapolate active players smoothly along their velocity without double-firing events.
      const players = f.state.players
      for (let i = 0; i < players.length; i++) {
        const p = players[i]
        if (!p || p.vacant || p.hp <= 0) continue
        p.x += (p.vx || 0) * subDt
        p.y += (p.vy || 0) * subDt
        p.z += (p.vz || 0) * subDt
      }
      f.state.time += subDt
      // Drain direct 120Hz lookPort touch deltas into local aim before Main Thread's next 60Hz tick.
      if (pendingLookCount > 0 && (pendingLookDx !== 0 || pendingLookDy !== 0)) {
        const vw = shims?.state.width > 0 ? shims.state.width : 844
        const sens = game.scope?.sensitivityScale ?? 1
        const speed = (3.4 / Math.min(920, Math.max(340, vw * 0.82))) * sens
        const dYaw = pendingLookDx * speed
        const dPitch = pendingLookDy * speed
        const clampPitch = v => Math.max(-1.52, Math.min(1.52, v))
        me.yaw = (me.yaw || 0) + dYaw
        me.pitch = clampPitch((me.pitch || 0) + dPitch)
        if (inp) {
          inp.yaw = (inp.yaw ?? me.yaw) + dYaw
          inp.pitch = clampPitch((inp.pitch ?? me.pitch) + dPitch)
        }
        pendingLookDx = 0
        pendingLookDy = 0
        pendingLookCount = 0
      }
      events = []
      fxEvents = []
    } else {
      extrapolatedElapsed = 0
      // Consume accumulated elapsed dt across any coalesced FRAME_CMD packets so
      // camera/animation/simulation never suffer slow-motion stutter.
      drawDt = Math.max(0.001, Math.min(0.1, accumulatedDt > 0 ? accumulatedDt : f.dt))
      accumulatedDt = 0
      if (pendingLookCount > 0) {
        pendingLookDx = 0
        pendingLookDy = 0
        pendingLookCount = 0
      }
      events = pendingEvents.length ? pendingEvents.splice(0) : []
      fxEvents = hasDistinctFx
        ? (pendingFxEvents.length ? pendingFxEvents.splice(0) : [])
        : (pendingFxEvents.length = 0, events)
      hasDistinctFx = false
    }

    lastDrawAt = now

    f.state.events = events
    f.state.damageChunks = damageChunks
    f.state.dragoonPods = activeDragoonPods
    f.state.airspace = shouldEnableWorkerFreeAirspace(f.state) ? (activeAirspace ??= freeAirspaceFn?.() ?? null) : null
    if (game.angles) {
      game.angles.yaw = f.angles.yaw
      game.angles.zoom = f.angles.zoom
    }
    const camOverride = f.freeCam ? f.cameraOverride : undefined
    const t0 = performance.now()
    const beforeTrack = game.track?.index ?? 0
    let forceMeta = false
    if (gpuHudAllowed && gpuHud && workerHud) {
      if (f.menu) {
        if (!hudWasMenu) {
          workerHud.clear?.()
          gpuHud.setActive(false)
          game.optics?.setGlassRegions?.([])
          hudWasMenu = true
          forceMeta = true
        }
        activeFrameCtx = null
      } else {
        if (hudWasMenu) forceMeta = true
        hudWasMenu = false
        gpuHud.setActive(true)
        activeFrameCtx = { f, me, events, camOverride }
      }
    }
    setCombat2FrameFn?.(f.state, fxEvents)
    const viewArg = fxEvents !== events ? { state: f.state, me, events, fx: fxEvents } : null
    const nextWeather = game.draw(
      f.state, me, events, inp, drawDt, f.menu, f.settings, viewArg,
      f.passiveShield, workerRawMs, camOverride
    )
    if (nextWeather) lastWeather = nextWeather
    activeFrameCtx = null
    lastRenderMs = performance.now() - t0
    if (f.menu) lastHudMs = 0
    if (workerIntervalMs > 0 && !f.menu) recordWorkerFrameInterval(workerIntervalMs, lastRenderMs)
    frameSeq = f.seq
    const afterTrack = game.track?.index ?? 0
    if (game.track?.active && afterTrack > beforeTrack) {
      post({ type: MSG.AUDIO, events: [{ type: 'gate', index: afterTrack, finish: !!game.track.finish }] })
    }
    sendTelemetry(forceMeta, f.menu ? 0 : workerIntervalMs, Boolean(f.menu), false)
  }

  function renderTick() {
    if (disposed) return
    rafId = scope.requestAnimationFrame(renderTick)
    const now = performance.now()
    if (prevRafAt > 0) {
      const dtRaf = now - prevRafAt
      if (dtRaf >= 3 && dtRaf <= 22) rafIntervalMs = rafIntervalMs * 0.8 + dtRaf * 0.2
    }
    prevRafAt = now
    if (!game || !hasFrame) return
    if (shims?.state.hidden) {
      lastDrawAt = 0
      accumulatedDt = 0
      missedRafAt = 0
      prevRafAt = 0
      return
    }
    const f = frameTarget
    const sinceLastDraw = lastDrawAt > 0 ? (now - lastDrawAt) : 0
    const sinceLastCmd = lastCmdAt > 0 ? (now - lastCmdAt) : 0
    // On high-Hz OffscreenCanvas Worker rAF, synthesize an extrapolated intermediate
    // frame inside native rAF (never via off-rAF setTimeout) ONLY on touch devices
    // with active 120Hz lookPort streaming — never on Desktop mouse-look.
    const canSubFrame = !pendingFrame && canSynthesizeWorkerSubFrame({
      pendingFrame,
      menu: Boolean(f.menu),
      hasInput: Boolean(f.hasInput),
      pilotTouch: Boolean(shims?.state.pilotTouch),
      pendingLookCount,
      hasTouchLookInput,
      maxTargetHz,
      lastDrawAt,
      sinceLastDraw,
      sinceLastCmd,
      extrapolatedElapsed,
    })
    if (!pendingFrame && !canSubFrame) {
      if (!f.menu && !shims?.state.hidden) missedRafAt = now
      if (now - lastTelemetryAt > 500) sendTelemetry(false, 0, Boolean(f.menu))
      return
    }
    const isSubFrame = !pendingFrame
    missedRafAt = 0
    drawFrame(now, isSubFrame)
  }

  async function handleInit(msg) {
    let bootStage = 'worker-alive'
    try {
      post({ type: MSG.STAGE, stage: 'worker-alive' })
      post({ type: MSG.PROGRESS, p: 0.24 })
      canvas = msg.canvas
      tslDebug = typeof msg.search === 'string' && msg.search.includes('tsldebug=1')
      shims = installWorkerShims(globalThis, {
        width: msg.width,
        height: msg.height,
        dpr: msg.dpr,
        coarseMobile: msg.coarseMobile,
        pilotTouch: msg.pilotTouch,
        search: msg.search,
        hidden: msg.hidden,
      })
      ensureCanvasShims(canvas, () => ({ w: shims.state.width, h: shims.state.height }))
      if (msg.lookPort) bindLookPort(msg.lookPort)

      const initLang = msg.lang || 'en'
      const wantGpuHud = msg.useGpuHud === true
      gpuHudAllowed = wantGpuHud
      const gpuHudDprCap = msg.coarseMobile ? 1.5 : 2.0
      gpuHudMaxDpr = Number.isFinite(msg.maxDpr) ? Math.max(0.5, Math.min(gpuHudDprCap, msg.maxDpr)) : gpuHudDprCap
      bootStage = 'worker-imports'
      const [{ hydrateCityFromSlab, loadCityData }, { loadLocale }] = await Promise.all([
        importWithRetry(() => import('./city-data-stub.mjs')),
        importWithRetry(() => import('./locale-loader.mjs')),
      ])
      loadLocaleFn = loadLocale
      const cityPromise = msg.cityData?.header && msg.cityData?.slab
        ? Promise.resolve(hydrateCityFromSlab(msg.cityData.header, msg.cityData.slab))
        : (msg.paths?.city ? loadCityData(msg.paths.city) : Promise.resolve(true))
      const localePromise = initLang && initLang !== 'en'
        ? loadLocale(initLang).then(() => loadedLocales.add(initLang)).catch(() => {})
        : Promise.resolve()
      // Hydrate CITY_DATA BEFORE importing airspace because map modules read CITY_DATA at eval time;
      // fetch locale in parallel with airspace/hud imports.
      await cityPromise
      post({ type: MSG.STAGE, stage: 'worker-imports' })
      post({ type: MSG.PROGRESS, p: 0.28 })

      const hudModsP = wantGpuHud
        ? Promise.all([
            importWithRetry(() => import('./gpu-hud.mjs')),
            importWithRetry(() => import('./hud.mjs')),
            importWithRetry(() => import('./map-zoom.mjs')),
          ])
        : null
      const [{ airspace }, { freeAirspace }, { setCombat2Frame }] = await Promise.all([
        importWithRetry(() => import('./airspace.mjs')),
        importWithRetry(() => import('./free-airspace.mjs')),
        importWithRetry(() => import('./armament-optics.mjs')),
      ])
      await localePromise
      bootStage = 'renderer-init'
      freeAirspaceFn = freeAirspace
      setCombat2FrameFn = setCombat2Frame

      const onBeforeOptics = (cam, weather, clk) => {
        if (!gpuHudAllowed || !gpuHud || !workerHud || !activeFrameCtx || !lastHudMeta) return
        const { f, me, events, camOverride } = activeFrameCtx
        const th0 = performance.now()
        const hudOpts = {
          ...lastHudMeta,
          cockpit: Boolean(game.cockpit && !camOverride?.freeCam),
          cockpitConsole: Boolean(game.console),
          scope: game.scope,
          quality: game.q,
          photo: game.photo,
        }
        workerHud.draw(f.state, me, cam, events, f.dt, clk, lastHudMeta.lang || 'en', weather, game.track, hudOpts)
        game.optics?.setGlassRegions?.(workerHud.getGlassRegions?.() || [])
        gpuHud.syncTextures?.()
        lastHudMs = performance.now() - th0
      }

      const yieldWarmSlice = () => new Promise(resolve => setTimeout(resolve, 4))

      const warmGpuHudInHangar = () => {
        if (gpuHudWarmed || !gpuHudAllowed || !gpuHud || !workerHud || !game?.renderer || !prevWasMenu || disposed) return
        gpuHudWarmed = true
        const r = game.renderer
        try {
          // 1. Prime workerHud Canvas2D surface, font metrics, and radar chart OffscreenCanvas/Path2D
          // during Hangar idle so Clash Frame 1 avoids first-draw radar/font synthesis stalls.
          const warmMe = {
            id: 0, team: 0, role: 0, name: 'Pilot',
            x: 6, y: 12, z: 53.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
            hp: 450, maxHp: 450, shield: 180, maxShield: 180, sp: 0, boost: 100,
            shieldHp: 180, maxShieldHp: 180, ammo: 12, weapon: 2, bank: 0, skill: 0,
            target: -1, passiveShield: 0, guard: 0, dragoonMode: 0, mobilityMode: 0,
            overdrive: 0, invuln: 0, stow: false, vacant: false, distant: false,
          }
          const warmState = {
            time: 0, clock: 180, flight: false, clash: true, pvp: false, shared: false,
            relay: false, winner: null, scores: [0, 0],
            players: [warmMe], events: [], damageChunks: [],
          }
          const warmOpts = {
            lang: initLang || 'en', fps: 60, p95: 16, clean: false, safe: 0,
            safeInsets: { top: 0, right: 0, bottom: 0, left: 0 },
            bank: 0, weapon: 2, cover: 0, passiveShield: 0, autoLock: true,
            dragoonMode: 0, twinSalvoMode: 0, mobilityMode: 0,
            reduced: false, online: false, reconnecting: false, room: null,
            scoresOpen: false, worldCap: 10, markers: true, hints: true,
            diagnostics: false, replay: false, freeCam: false,
            cockpit: false, cockpitConsole: false, scope: game.scope, quality: game.q, photo: false,
          }
          try {
            workerHud.draw(
              warmState, warmMe, game.camera, [], 1 / 60, 0, initLang || 'en',
              lastWeather || { night: 0, cloud: 0, rain: 0, lightning: 0 },
              game.track || { active: false, index: 0, finish: false },
              warmOpts
            )
          } catch {}
          workerHud.clear?.()
          if (gpuHud.ctx && gpuHud.canvas2d) {
            gpuHud.ctx.save?.()
            gpuHud.ctx.setTransform?.(1, 0, 0, 1, 0, 0)
            gpuHud.ctx.clearRect?.(0, 0, gpuHud.canvas2d.width || gpuHud.width, gpuHud.canvas2d.height || gpuHud.height)
            gpuHud.ctx.restore?.()
          }
          // 2. Upload the 1st 1280x720 (or DPR-scaled) GPU HUD CanvasTexture during Hangar idle
          // (no swapchain render/flicker; skip unused 2048x2048 glyph atlas upload to save 16 MB VRAM).
          gpuHud.setActive(true)
          gpuHud.markDirty()
          gpuHud.syncTextures?.()
          if (gpuHud.surfaceTexture) {
            try { r.initTexture?.(gpuHud.surfaceTexture) } catch {}
          }
        } finally {
          gpuHud.setActive(false)
          game.optics?.setGlassRegions?.([])
        }
      }

      const warmHangarExtras = async () => {
        if (disposed || !prevWasMenu) return
        warmGpuHudInHangar()
        if (workerSpatialStep >= 5 || disposed || !prevWasMenu) return
        // Prewarm HK road/viaduct/destructible spatial indices inside the Render Worker
        // during Hangar idle (one slice per 4ms macrotask) so Clash Frame 1 floorAt() never stalls.
        try {
          const [
            { prewarmShoreStems },
            { prewarmRoadCraters },
            { prewarmStaticProps },
            { prewarmDynamicDestructibles },
            { floorAt },
          ] = await Promise.all([
            import('./shore-stems.mjs'),
            import('./road-craters.mjs'),
            import('./static-props.mjs'),
            import('./dynamic-destructibles.mjs'),
            import('./map.mjs'),
          ])
          const tasks = [
            prewarmRoadCraters,
            () => floorAt(128, -68),
            prewarmShoreStems,
            prewarmStaticProps,
            prewarmDynamicDestructibles,
          ]
          while (workerSpatialStep < tasks.length) {
            if (disposed || !prevWasMenu) return
            await yieldWarmSlice()
            if (disposed || !prevWasMenu) return
            try { tasks[workerSpatialStep]() } catch {}
            workerSpatialStep++
          }
        } catch {}
      }

      maxTargetHz = Number(msg.maxTargetHz) || 240
      globalThis.__ARENA_ASSET_PATHS__ = msg.paths
      game = await airspace(
        canvas,
        msg.paths,
        p => post({ type: MSG.PROGRESS, p }),
        workerProfiler,
        stage => post({ type: MSG.STAGE, stage }),
        {
          unit: Number.isInteger(msg.unit) ? msg.unit : 0,
          lowGpu: Boolean(msg.lowGpu),
          maxTargetHz: msg.maxTargetHz || 240,
          maxDpr: msg.maxDpr,
          qualityCap: msg.qualityCap,
          enginePreference: msg.enginePreference,
          skipAdapterProbe: Boolean(msg.skipAdapterProbe),
          adapterInfo: msg.adapterInfo || null,
          search: msg.search || '',
          offscreenWorker: true,
          onGpuError: ev => post({ type: MSG.ERROR, code: 'WEBGPU_ERROR', message: ev?.message || 'WebGPU error', gpuError: ev }),
          onBeforeOptics,
          onWarmExtra: warmHangarExtras,
        }
      )

      if (wantGpuHud && game.isWebGPU && game.optics?.setHudOverlay && hudModsP) {
        try {
          const [{ createGpuHud }, { hud }, { createMapZoom }] = await hudModsP
          workerMapZoom = createMapZoom()
          const clampedDpr = Math.min(gpuHudMaxDpr, shims.state.dpr || 1)
          gpuHud = createGpuHud(game.renderer, {
            width: shims.state.width,
            height: shims.state.height,
            dpr: clampedDpr,
            maxDpr: gpuHudMaxDpr,
            gpuHudMaxHz: Number.isFinite(msg.gpuHudMaxHz) ? msg.gpuHudMaxHz : 30,
          })
          workerHud = hud(null, workerMapZoom, {
            gpuHud,
            dpr: clampedDpr,
            touch: shims.state.pilotTouch,
          })
          gpuHud.setActive(false)
          game.optics.setHudOverlay(gpuHud)
        } catch (hudErr) {
          console.warn('Worker GPU HUD unavailable', hudErr)
          gpuHud?.dispose?.()
          gpuHud = null
          gpuHudAllowed = false
          workerHud = null
          workerMapZoom = null
        }
      } else {
        gpuHudAllowed = false
      }

      const eng = game.engineInfo
      const initMem = game.renderer?.info?.memory
      const initVram = vramCache.read(
        eng,
        true,
        performance.now(),
        Number.isFinite(initMem?.textures) ? initMem.textures : -1,
        Number.isFinite(initMem?.geometries) ? initMem.geometries : -1,
        false
      )
      post({
        type: MSG.READY,
        meta: {
          backend: eng?.backend || game.backend || 'webgl2',
          isWebGPU: Boolean(eng?.isWebGPU ?? game.isWebGPU),
          offscreenWorker: true,
          gpuHud: Boolean(gpuHudAllowed && gpuHud?.active || eng?.gpuHud),
          wasmSimd: Boolean(eng?.wasmSimd),
          wasmCalls: globalThis[WASM_CALLS_KEY] || 0,
          ktx2Supported: Boolean(eng?.ktx2Supported),
          ktx2Count: eng?.ktx2Count ?? 0,
          vramMb: initVram.vramMb,
          vram: initVram.vram,
          geometryMb: initVram.vram?.geometryMb ?? eng?.geometryMb ?? 0,
          unifiedGpuMb: initVram.vram?.unifiedGpuMb ?? eng?.unifiedGpuMb ?? initVram.vramMb ?? 0,
          computeActive: Boolean(eng?.computeActive),
          computeCapacity: eng?.computeCapacity ?? 0,
          combatReady: Boolean(eng?.combatReady),
          ios120Active: Boolean(eng?.ios120Active),
          gpuErrors: eng?.gpuErrors ?? 0,
          zeroSizeBuffers: eng?.zeroSizeBuffers ?? 0,
          gpuDeviceLost: eng?.gpuDeviceLost || '',
          lastGpuError: eng?.lastGpuError || '',
          fallbackReason: eng?.fallbackReason || '',
          fallbackError: eng?.fallbackError || '',
        },
        q: game.q,
      })
      sendTelemetry()
      rafId = scope.requestAnimationFrame(renderTick)
    } catch (err) {
      post({
        type: MSG.ERROR,
        code: err?.code || 'WORKER_BOOT_FAILED',
        stage: bootStage,
        message: err?.message || String(err),
        stack: err?.stack || '',
      })
    }
  }

  function handleAction(msg) {
    if (!game) return
    switch (msg.action) {
      case 'visibility':
        shims?.setHidden(msg.hidden)
        lastDrawAt = 0
        accumulatedDt = 0
        missedRafAt = 0
        prevRafAt = 0
        break
      case 'resetGap':
        lastDrawAt = 0
        accumulatedDt = 0
        missedRafAt = 0
        prevRafAt = 0
        break
      case 'resetMetrics':
        workerStats.reset()
        lastDrawAt = 0
        sendTelemetry(true, 0, prevWasMenu, true)
        break
      case 'pilotTouch':
        shims?.setPilotTouch(msg.value)
        break
      case 'toggle':
        game.toggle?.()
        sendTelemetry()
        break
      case 'toggleConsole':
        game.toggleConsole?.()
        sendTelemetry()
        break
      case 'cycle':
        game.cycle?.()
        sendTelemetry()
        break
      case 'stepScopeZoom':
        game.stepScopeZoom?.(msg.delta || 0)
        break
      case 'setScopeZoom':
        game.setScopeZoom?.(msg.index || 0)
        break
      case 'cycleScopeZoom':
        game.cycleScopeZoom?.()
        break
      case 'setMaxTargetHz':
        maxTargetHz = Number(msg.hz) || 240
        game.setMaxTargetHz?.(maxTargetHz)
        break
      case 'setGpuHudEnabled': {
        const next = Boolean(msg.enabled && gpuHud)
        gpuHudAllowed = next
        if (!next) {
          workerHud?.clear?.()
          gpuHud?.setActive?.(false)
          game.optics?.setGlassRegions?.([])
          hudWasMenu = true
          lastHudMs = 0
        } else {
          gpuHud?.setActive?.(true)
        }
        sendTelemetry(true)
        break
      }
      case 'angles':
        if (game.angles) {
          if (Number.isFinite(msg.yaw)) game.angles.yaw = msg.yaw
          if (Number.isFinite(msg.zoom)) game.angles.zoom = msg.zoom
        }
        break
      case 'trackStart':
        if (msg.pilot) game.track?.start?.(msg.pilot)
        break
      case 'trackStop':
        game.track?.stop?.()
        break
      case 'noteEvent':
        game.noteEvent?.(msg.code, msg.arg)
        break
      case 'ensureUnit':
        Promise.resolve(game.ensureUnit?.(msg.unitId))
          .then(asset => post({ type: MSG.UNIT_READY, id: msg.reqId, unitId: msg.unitId, ok: Boolean(asset) }))
          .catch(() => post({ type: MSG.UNIT_READY, id: msg.reqId, unitId: msg.unitId, ok: false }))
        break
      case 'ensureWorldV2':
        game.ensureWorldV2?.()
        break
      case 'setFullPhotoMode':
        game.setFullPhotoMode?.(Boolean(msg.enabled))
        break
      default:
        break
    }
  }

  scope.onmessage = ev => {
    const msg = ev.data
    if (!msg || typeof msg !== 'object') return
    switch (msg.type) {
      case MSG.INIT:
        handleInit(msg)
        break
      case MSG.FRAME_CMD:
        if (!msg.buf) return
        frameTarget = unpackFrameSnapshot(msg.buf, frameTarget, msg.emotes || null)
        if (Array.isArray(msg.events) && msg.events.length) {
          for (let i = 0; i < msg.events.length; i++) pendingEvents.push(msg.events[i])
          if (pendingEvents.length > 240) pendingEvents.splice(0, pendingEvents.length - 240)
        }
        if (Array.isArray(msg.fxEvents)) {
          if (!hasDistinctFx && pendingEvents.length && !pendingFxEvents.length) {
            // Backfill earlier non-distinct events queued in this same tick before the first distinct fxEvents.
            const back = pendingEvents.length - (Array.isArray(msg.events) ? msg.events.length : 0)
            for (let i = 0; i < back; i++) pendingFxEvents.push(pendingEvents[i])
          }
          hasDistinctFx = true
          for (let i = 0; i < msg.fxEvents.length; i++) pendingFxEvents.push(msg.fxEvents[i])
          if (pendingFxEvents.length > 240) pendingFxEvents.splice(0, pendingFxEvents.length - 240)
        } else if (hasDistinctFx && Array.isArray(msg.events) && msg.events.length) {
          for (let i = 0; i < msg.events.length; i++) pendingFxEvents.push(msg.events[i])
          if (pendingFxEvents.length > 240) pendingFxEvents.splice(0, pendingFxEvents.length - 240)
        }
        if (msg.damageChunks) damageChunks = msg.damageChunks
        if ('dragoonPods' in msg) activeDragoonPods = Array.isArray(msg.dragoonPods) ? msg.dragoonPods : []
        if (msg.hudMeta) {
          lastHudMeta = msg.hudMeta
          const nextLang = msg.hudMeta.lang
          if (nextLang && loadLocaleFn && !loadedLocales.has(nextLang)) {
            loadedLocales.add(nextLang)
            loadLocaleFn(nextLang).catch(() => loadedLocales.delete(nextLang))
          }
        }
        shims?.setHidden(frameTarget.hidden)
        shims?.setPilotTouch(frameTarget.touch)
        if (frameTarget.hidden) {
          lastDrawAt = 0
          accumulatedDt = 0
          missedRafAt = 0
          prevRafAt = 0
        } else {
          accumulatedDt = accumulateWorkerDt(accumulatedDt, frameTarget.dt)
        }
        lastCmdAt = performance.now()
        hasFrame = true
        pendingFrame = true
        if (shouldDispatchOnMissedRaf({
          missedRafAt,
          now: lastCmdAt,
          lastDrawAt,
          rafIntervalMs,
          hidden: frameTarget.hidden || Boolean(shims?.state.hidden),
          menu: Boolean(frameTarget.menu),
          hasGame: Boolean(game),
        })) {
          missedRafAt = 0
          drawFrame(lastCmdAt, false)
        }
        break
      case MSG.RESIZE:
        shims?.updateSize(msg.width, msg.height, msg.dpr)
        if (gpuHud) gpuHud.resize(shims.state.width, shims.state.height, Math.min(gpuHudMaxDpr, shims.state.dpr || 1))
        workerHud?.resize?.()
        game?.resize?.()
        break
      case MSG.QUALITY:
        game?.quality?.(msg.mode)
        sendTelemetry()
        break
      case MSG.RESET:
        pendingEvents.length = 0
        pendingFxEvents.length = 0
        hasDistinctFx = false
        damageChunks = []
        activeDragoonPods = []
        extrapolatedElapsed = 0
        accumulatedDt = 0
        lastDrawAt = 0
        missedRafAt = 0
        prevWasMenu = true
        hasTouchLookInput = false
        workerProfiler.clear()
        workerHud?.clear?.()
        gpuHud?.setActive?.(false)
        game?.optics?.setGlassRegions?.([])
        hudWasMenu = true
        game?.reset?.()
        sendTelemetry()
        break
      case MSG.PREPARE_FLIGHT:
        Promise.resolve(msg.async ? game?.prepareFlightAsync?.() : game?.prepareFlight?.())
          .finally(() => post({ type: MSG.PREPARE_FLIGHT_DONE, id: msg.id }))
        break
      case MSG.LOOK_PORT:
        bindLookPort(ev.ports?.[0] || msg.port || null)
        break
      case MSG.ACTION:
        handleAction(msg)
        break
      case MSG.DISPOSE:
        disposed = true
        vramCache.reset()
        workerProfiler.clear()
        hasTouchLookInput = false
        gpuHudWarmed = false
        workerSpatialStep = 0
        missedRafAt = 0
        prevRafAt = 0
        if (rafId) scope.cancelAnimationFrame?.(rafId)
        try { lookPort?.close?.() } catch {}
        lookPort = null
        try { workerHud?.clear?.() } catch {}
        try { gpuHud?.dispose?.() } catch {}
        gpuHud = null
        workerHud = null
        workerMapZoom = null
        hudOverlayHandle = null
        try { game?.dispose?.() } catch {}
        game = null
        break
      default:
        break
    }
  }
}

// Auto-start ONLY inside a dedicated Web Worker global scope (never on import in Node unit tests).
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  startWorkerRuntime(self)
}
