// Zero-dependency frame-budgeting helpers for shader warmup, chunk/texture
// upload throttling, adaptive planar-mirror pacing, and VFX object pooling.
// Designed for zero per-frame allocations on the hot render path.

export const PERF_BUDGET_DEFAULTS = Object.freeze({
  desktopFrameBudgetMs: 3.5,
  mobileFrameBudgetMs: 2.5,
  desktopMaxUploadsPerFrame: 2,
  mobileMaxUploadsPerFrame: 1,
  warmupBatchMs: 3.0,
  mirrorSlowMs: 22,
  mirrorSevereMs: 30,
  mirrorSpikeMs: 42,
  mirrorCooldownMs: 140,
  mirrorRecoverMs: 2500,
  maxPendingUploads: 128,
})

function defaultNow(host) {
  return host?.performance?.now ? host.performance.now() : Date.now()
}

function scheduleIdle(host, fn, timeoutMs = 1200) {
  if (typeof host?.requestIdleCallback === 'function') {
    const id = host.requestIdleCallback(fn, { timeout: timeoutMs })
    return { type: 'idle', id }
  }
  if (typeof host?.setTimeout === 'function') {
    const id = host.setTimeout(fn, 0)
    id?.unref?.()
    return { type: 'timeout', id }
  }
  return null
}

function cancelScheduled(host, handle) {
  if (!handle) return
  if (handle.type === 'idle' && typeof host?.cancelIdleCallback === 'function') {
    host.cancelIdleCallback(handle.id)
  } else if (handle.type === 'timeout' && typeof host?.clearTimeout === 'function') {
    host.clearTimeout(handle.id)
  }
}

/**
 * Coalesces side-effectful callbacks (e.g. localStorage checkpoints) off the
 * hot render path via requestIdleCallback / setTimeout(0), with an explicit
 * synchronous flush() for pagehide / context-loss handlers.
 */
export function createDeferredTask(fn, { host = globalThis, timeoutMs = 1500 } = {}) {
  let handle = null
  let pending = false
  let pendingArgs = null

  function run() {
    handle = null
    if (!pending) return
    const args = pendingArgs
    pending = false
    pendingArgs = null
    fn(...(args || []))
  }

  function schedule(...args) {
    pendingArgs = args
    pending = true
    if (handle) return true
    handle = scheduleIdle(host, run, timeoutMs)
    return !!handle
  }

  function flush() {
    if (handle) {
      cancelScheduled(host, handle)
      handle = null
    }
    if (!pending) return false
    const args = pendingArgs
    pending = false
    pendingArgs = null
    fn(...(args || []))
    return true
  }

  function cancel() {
    if (handle) {
      cancelScheduled(host, handle)
      handle = null
    }
    pending = false
    pendingArgs = null
  }

  return {
    schedule,
    flush,
    cancel,
    get pending() { return pending },
  }
}

/**
 * Async/amortized WebGL shader warmup scheduler.
 * Prefers renderer.compileAsync() when supported; otherwise compiles at most
 * `maxPerTick` objects per idle tick so frame 1 never suffers a sync stall.
 */
export function createShaderWarmupScheduler({
  renderer = null,
  host = globalThis,
  isLost = null,
  isIdle = null,
  isHidden = null,
  idleTimeoutMs = 1200,
  maxPerTick = 1,
  budgetMs = PERF_BUDGET_DEFAULTS.warmupBatchMs,
  nowFn = () => defaultNow(host),
} = {}) {
  const queue = []
  const seen = new Set()
  let handle = null
  let disposed = false
  let running = false
  let compiled = 0
  let failed = 0
  let asyncUsed = 0
  let activePromise = null
  let resolveAll = null

  function contextLost() {
    if (isLost?.()) return true
    try { return !!renderer?.getContext?.()?.isContextLost?.() } catch { return false }
  }

  function finish() {
    running = false
    if (handle) {
      cancelScheduled(host, handle)
      handle = null
    }
    const done = resolveAll
    resolveAll = null
    activePromise = null
    done?.({ compiled, failed, asyncUsed, remaining: queue.length })
  }

  function enqueue(target, camera = null, scene = null, label = '') {
    if (disposed || !target || seen.has(target)) return false
    seen.add(target)
    queue.push({ target, camera, scene, label })
    return true
  }

  function prewarmMaterials(materials, { camera = null, scene = null, makeSample = null } = {}) {
    if (disposed || !materials) return 0
    let added = 0
    for (let i = 0; i < materials.length; i++) {
      const mat = materials[i]
      if (!mat) continue
      const target = typeof makeSample === 'function' ? makeSample(mat, i) : mat
      if (target && enqueue(target, camera, scene, mat.name || '')) added++
    }
    return added
  }

  function compileOneSync(job) {
    if (!renderer) return false
    if (typeof renderer.compile === 'function') {
      renderer.compile(job.target, job.camera, job.scene)
      compiled++
      return true
    }
    return false
  }

  function tick(budgetOverrideMs = budgetMs) {
    if (disposed || !renderer || queue.length === 0 || contextLost()) return 0
    if (isHidden?.() || host?.document?.hidden) return 0
    const startMs = nowFn()
    const limit = Math.max(0.5, Number.isFinite(budgetOverrideMs) ? budgetOverrideMs : budgetMs)
    let count = 0
    const cap = Math.max(1, Math.round(maxPerTick))
    while (queue.length > 0 && count < cap) {
      if (count > 0 && nowFn() - startMs >= limit) break
      if (contextLost()) break
      const job = queue.shift()
      try {
        if (typeof renderer.compileAsync === 'function') {
          asyncUsed++
          Promise.resolve(renderer.compileAsync(job.target, job.camera, job.scene))
            .then(() => { compiled++ })
            .catch(() => { failed++ })
        } else {
          compileOneSync(job)
        }
        count++
      } catch {
        failed++
      }
    }
    return count
  }

  function pumpAsync() {
    handle = null
    if (disposed || contextLost() || queue.length === 0) {
      finish()
      return
    }
    if (isHidden?.() || host?.document?.hidden || (isIdle && !isIdle())) {
      finish()
      return
    }
    const job = queue.shift()
    if (typeof renderer?.compileAsync === 'function') {
      asyncUsed++
      Promise.resolve()
        .then(() => renderer.compileAsync(job.target, job.camera, job.scene))
        .then(() => { compiled++ }, () => { failed++ })
        .then(() => {
          if (disposed || contextLost() || queue.length === 0) {
            finish()
          } else {
            handle = scheduleIdle(host, pumpAsync, idleTimeoutMs)
            if (!handle) finish()
          }
        })
      return
    }
    try {
      compileOneSync(job)
    } catch {
      failed++
    }
    if (queue.length === 0) {
      finish()
      return
    }
    handle = scheduleIdle(host, pumpAsync, idleTimeoutMs)
    if (!handle) finish()
  }

  function start() {
    if (disposed || !renderer || queue.length === 0 || contextLost()) {
      return Promise.resolve({ compiled, failed, asyncUsed, remaining: queue.length })
    }
    if (activePromise) return activePromise
    running = true
    activePromise = new Promise(resolve => {
      resolveAll = resolve
      handle = scheduleIdle(host, pumpAsync, idleTimeoutMs)
      if (!handle) pumpAsync()
    })
    return activePromise
  }

  function clear() {
    queue.length = 0
    seen.clear()
  }

  function dispose() {
    disposed = true
    clear()
    finish()
  }

  return {
    enqueue,
    prewarmMaterials,
    start,
    tick,
    clear,
    dispose,
    get queued() { return queue.length },
    get active() { return running },
    get stats() {
      return {
        queued: queue.length,
        compiled,
        failed,
        asyncUsed,
        active: running,
      }
    },
  }
}

/**
 * Frame-budgeted upload and chunk-rebuild queue.
 * Caps CPU spend per frame (default 3.5ms desktop / 2.5ms mobile) and caps
 * texture uploads per frame (2 desktop / 1 mobile) while separating texture
 * upload from visibility activation by one frame to avoid mobile tile stalls.
 */
export function createUploadBudgetQueue({
  renderer = null,
  coarseMobile = false,
  frameBudgetMs = coarseMobile ? PERF_BUDGET_DEFAULTS.mobileFrameBudgetMs : PERF_BUDGET_DEFAULTS.desktopFrameBudgetMs,
  maxUploadsPerFrame = coarseMobile ? PERF_BUDGET_DEFAULTS.mobileMaxUploadsPerFrame : PERF_BUDGET_DEFAULTS.desktopMaxUploadsPerFrame,
  maxPending = PERF_BUDGET_DEFAULTS.maxPendingUploads,
  nowFn = () => defaultNow(globalThis),
  isLost = null,
  onEvent = null,
} = {}) {
  const queue = []
  const deferredCallbacks = []
  const keys = new Map()
  let seq = 0
  let uploadedTextures = 0
  let executedTasks = 0
  let deferredFrames = 0
  let dropped = 0
  let lastSpendMs = 0

  function contextLost() {
    if (isLost?.()) return true
    try { return !!renderer?.getContext?.()?.isContextLost?.() } catch { return false }
  }

  function insertSorted(job) {
    let idx = queue.length
    while (idx > 0) {
      const prev = queue[idx - 1]
      if (prev.priority > job.priority || (prev.priority === job.priority && prev.seq < job.seq)) break
      idx--
    }
    queue.splice(idx, 0, job)
  }

  function enqueue({
    key = null,
    kind = 'task',
    priority = 0,
    estimatedMs = kind === 'texture' ? 1.5 : 0.75,
    urgent = false,
    texture = null,
    run = null,
    onComplete = null,
    eventCode = 0,
    eventArg = 0,
  } = {}) {
    if (key != null && keys.has(key)) {
      const existing = keys.get(key)
      existing.priority = Math.max(existing.priority, priority)
      if (onComplete) existing.onComplete = onComplete
      if (run) existing.run = run
      if (texture) existing.texture = texture
      return false
    }
    if (queue.length >= maxPending) {
      const evicted = queue.pop()
      if (evicted?.key != null) keys.delete(evicted.key)
      dropped++
    }
    const job = {
      key,
      kind,
      priority,
      estimatedMs: Number.isFinite(estimatedMs) && estimatedMs >= 0 ? estimatedMs : 1,
      urgent: !!urgent,
      texture,
      run,
      onComplete,
      eventCode,
      eventArg,
      seq: seq++,
    }
    if (key != null) keys.set(key, job)
    insertSorted(job)
    return true
  }

  function enqueueTexture(texture, {
    key = null,
    priority = 0,
    estimatedMs = 1.6,
    eventCode = 0,
    eventArg = 0,
    onUploaded = null,
    urgent = false,
  } = {}) {
    if (!texture || !renderer?.initTexture) {
      onUploaded?.()
      return false
    }
    return enqueue({
      key,
      kind: 'texture',
      priority,
      estimatedMs,
      urgent,
      texture,
      onComplete: onUploaded,
      eventCode,
      eventArg,
    })
  }

  function drainCallbacks() {
    if (deferredCallbacks.length === 0) return
    const n = deferredCallbacks.length
    for (let i = 0; i < n; i++) {
      const cb = deferredCallbacks[i]
      deferredCallbacks[i] = null
      try { cb?.() } catch { /* isolate callback failures */ }
    }
    deferredCallbacks.length = 0
  }

  function flushFrame(nowMs = nowFn(), prevFrameMs = 16.6) {
    drainCallbacks()
    if (queue.length === 0 || contextLost()) {
      lastSpendMs = 0
      return 0
    }
    const severeSpike = prevFrameMs > 45
    const slowFrame = prevFrameMs > 28
    if (severeSpike && !queue[0].urgent) {
      deferredFrames++
      lastSpendMs = 0
      return 0
    }
    const effectiveBudgetMs = slowFrame ? frameBudgetMs * 0.5 : frameBudgetMs
    const uploadCap = slowFrame ? Math.min(1, maxUploadsPerFrame) : maxUploadsPerFrame
    const startMs = Number.isFinite(nowMs) ? nowMs : nowFn()
    let spentMs = 0
    let ran = 0
    let uploads = 0

    while (queue.length > 0) {
      const next = queue[0]
      if (next.kind === 'texture' && uploads >= uploadCap) break
      if (ran > 0 && spentMs + next.estimatedMs > effectiveBudgetMs && !next.urgent) {
        deferredFrames++
        break
      }
      if (ran > 0 && spentMs >= effectiveBudgetMs && !next.urgent) {
        deferredFrames++
        break
      }

      queue.shift()
      if (next.key != null) keys.delete(next.key)

      const jobStart = nowFn()
      if (next.kind === 'texture') {
        const tex = next.texture
        if (tex?.image && !tex.image.closed) {
          if (next.eventCode) onEvent?.(next.eventCode, next.eventArg)
          try {
            renderer.initTexture(tex)
            uploadedTextures++
            uploads++
            if (next.onComplete) deferredCallbacks.push(next.onComplete)
          } catch {
            dropped++
          }
        } else {
          if (next.onComplete) deferredCallbacks.push(next.onComplete)
          continue
        }
      } else if (typeof next.run === 'function') {
        if (next.eventCode) onEvent?.(next.eventCode, next.eventArg)
        try {
          next.run()
          executedTasks++
          if (next.onComplete) deferredCallbacks.push(next.onComplete)
        } catch {
          dropped++
        }
      }
      ran++
      const measured = Math.max(0, nowFn() - jobStart)
      spentMs += measured > 0 ? measured : next.estimatedMs
    }

    const totalWall = Math.max(0, nowFn() - startMs)
    lastSpendMs = totalWall > spentMs ? totalWall : spentMs
    return ran
  }

  function clear() {
    queue.length = 0
    deferredCallbacks.length = 0
    keys.clear()
    lastSpendMs = 0
  }

  return {
    enqueue,
    enqueueTexture,
    flushFrame,
    clear,
    dispose: clear,
    get pending() { return queue.length + deferredCallbacks.length },
    get stats() {
      return {
        pending: queue.length,
        deferredCallbacks: deferredCallbacks.length,
        uploadedTextures,
        executedTasks,
        deferredFrames,
        dropped,
        lastSpendMs,
        frameBudgetMs,
        maxUploadsPerFrame,
      }
    },
  }
}

/**
 * Adaptive planar-mirror throttling controller.
 * Smoothly stretches refresh intervals and steps resolution down under GPU
 * frame-time pressure with hysteresis and spike cooldowns to prevent popping
 * and framebuffer reallocation thrashing.
 */
export function createMirrorThrottle({
  coarseMobile = false,
  slowMs = coarseMobile ? 20 : PERF_BUDGET_DEFAULTS.mirrorSlowMs,
  severeMs = coarseMobile ? 26 : PERF_BUDGET_DEFAULTS.mirrorSevereMs,
  spikeMs = coarseMobile ? 36 : PERF_BUDGET_DEFAULTS.mirrorSpikeMs,
  cooldownMs = coarseMobile ? 220 : PERF_BUDGET_DEFAULTS.mirrorCooldownMs,
  recoverMs = PERF_BUDGET_DEFAULTS.mirrorRecoverMs,
  minScale = coarseMobile ? 0.5 : 0.65,
  emaAlpha = 0.16,
  desktopMaxEdge = 640,
  mobileMaxEdge = 352,
  minEdge = 192,
} = {}) {
  let emaMs = 16.6
  let cooldownUntilMs = -Infinity
  let scale = coarseMobile ? 0.75 : 1.0
  let lastScaleChangeMs = -Infinity
  let smoothSinceMs = 0
  let pressureStreak = 0
  const decision = { allow: true, maxAge: 0.031, resScale: scale, maxEdge: coarseMobile ? mobileMaxEdge : desktopMaxEdge, reason: 'normal' }

  function reset() {
    emaMs = 16.6
    cooldownUntilMs = -Infinity
    scale = coarseMobile ? 0.75 : 1.0
    lastScaleChangeMs = -Infinity
    smoothSinceMs = 0
    pressureStreak = 0
  }

  function sampleFrame(frameMs, nowMs = 0) {
    if (!(frameMs > 0) || !Number.isFinite(frameMs)) return
    // Cap huge background spikes for EMA while still tripping immediate cooldown.
    const clamped = frameMs > 250 ? 250 : frameMs
    emaMs += (clamped - emaMs) * emaAlpha
    if (frameMs >= spikeMs) {
      cooldownUntilMs = nowMs + cooldownMs
      // Only accumulate downscale pressure on sustained slowdown, never from a single
      // isolated VSync hitch or readback spike when the moving average is healthy.
      if (emaMs >= slowMs) pressureStreak += 2
      smoothSinceMs = nowMs
    } else if (emaMs >= severeMs) {
      pressureStreak++
      smoothSinceMs = nowMs
    } else if (emaMs >= slowMs) {
      smoothSinceMs = nowMs
    } else {
      if (pressureStreak > 0) pressureStreak--
      if (smoothSinceMs === 0) smoothSinceMs = nowMs
    }

    const sinceChange = nowMs - lastScaleChangeMs
    if (pressureStreak >= 6 && emaMs >= severeMs && scale > minScale && sinceChange >= 1200) {
      scale = Math.max(minScale, Math.round((scale - 0.15) * 100) / 100)
      lastScaleChangeMs = nowMs
      pressureStreak = 0
    } else if (emaMs < slowMs * 0.9 && scale < 1.0 && nowMs - smoothSinceMs >= recoverMs && sinceChange >= recoverMs) {
      const ceiling = coarseMobile ? 0.85 : 1.0
      if (scale < ceiling) {
        scale = Math.min(ceiling, Math.round((scale + 0.1) * 100) / 100)
        lastScaleChangeMs = nowMs
        smoothSinceMs = nowMs
      }
    }
  }

  function sampleMirrorPass(passMs, nowMs = 0) {
    if (!(passMs >= 0) || !Number.isFinite(passMs)) return
    // Compare actual mirror pass cost (~0.2–6ms) rather than 60Hz VSync intervals (16.67ms).
    const scaled = passMs <= 4 ? 16.0 : passMs * 4.2
    sampleFrame(scaled, nowMs)
  }

  function decide(quality, nowMs = 0) {
    if (!quality) {
      decision.allow = false
      decision.maxAge = Infinity
      decision.resScale = scale
      decision.maxEdge = minEdge
      decision.reason = 'quality-off'
      return decision
    }
    const baseEdge = quality > 1 ? (coarseMobile ? mobileMaxEdge : desktopMaxEdge) : mobileMaxEdge
    const scaledEdge = Math.max(minEdge, Math.round((baseEdge * scale) / 16) * 16)
    decision.resScale = scale
    decision.maxEdge = scaledEdge

    if (nowMs < cooldownUntilMs) {
      decision.allow = false
      decision.maxAge = 0.18
      decision.reason = 'spike-cooldown'
      return decision
    }
    if (emaMs >= severeMs) {
      decision.allow = true
      decision.maxAge = quality > 1 ? 0.115 : 0.165
      decision.reason = 'quarter-rate'
      return decision
    }
    if (emaMs >= slowMs || coarseMobile) {
      decision.allow = true
      decision.maxAge = quality > 1 ? 0.064 : 0.12
      decision.reason = 'half-rate'
      return decision
    }
    decision.allow = true
    decision.maxAge = quality > 1 ? 0.031 : 0.095
    decision.reason = 'normal'
    return decision
  }

  return {
    sampleFrame,
    sampleMirrorPass,
    decide,
    reset,
    get emaMs() { return emaMs },
    get scale() { return scale },
  }
}

/**
 * Lightweight object/material/mesh pool to prevent per-shot allocations and
 * shader recompilation churn during intense combat.
 */
export function createPool(factory, { preallocate = 0, maxSize = 64, reset = null, dispose = null } = {}) {
  const free = []
  let created = 0

  function warm(count = preallocate) {
    const target = Math.min(maxSize, Math.max(0, Math.round(count)))
    while (free.length < target) {
      free.push(factory())
      created++
    }
  }

  function acquire() {
    if (free.length > 0) return free.pop()
    created++
    return factory()
  }

  function release(item) {
    if (item == null) return
    if (reset) reset(item)
    if (free.length < maxSize) free.push(item)
    else dispose?.(item)
  }

  function clear() {
    if (dispose) {
      for (let i = 0; i < free.length; i++) dispose(free[i])
    }
    free.length = 0
  }

  if (preallocate > 0) warm(preallocate)

  return {
    acquire,
    release,
    warm,
    clear,
    get size() { return free.length },
    get created() { return created },
  }
}

/**
 * Unified performance-budget coordinator wired into arena/main.mjs.
 */
export function createPerfBudget({
  renderer = null,
  coarseMobile = false,
  host = globalThis,
  profiler = null,
  isLost = null,
  isIdle = null,
  isHidden = null,
} = {}) {
  const nowFn = () => defaultNow(host)
  const warmup = createShaderWarmupScheduler({ renderer, host, isLost, isIdle, isHidden, nowFn })
  const uploads = createUploadBudgetQueue({
    renderer,
    coarseMobile,
    nowFn,
    isLost,
    onEvent: (code, arg) => profiler?.noteEvent?.(code, arg),
  })
  const mirror = createMirrorThrottle({ coarseMobile })
  let lastFrameMs = 16.6

  function beginFrame(rawFrameMs = 16.6, nowMs = nowFn(), mirrorPassMs = null) {
    const valid = Number.isFinite(rawFrameMs) && rawFrameMs > 0 ? rawFrameMs : 16.6
    lastFrameMs = valid
    if (Number.isFinite(mirrorPassMs)) {
      mirror.sampleMirrorPass(mirrorPassMs, nowMs)
    } else if (valid > 20 || mirror.emaMs > 17.2) {
      // Never feed clean 60Hz VSync intervals (~16.67ms) into mirror downscale logic.
      mirror.sampleFrame(valid, nowMs)
    }
  }

  function pumpFrame(nowMs = nowFn()) {
    const ran = uploads.flushFrame(nowMs, lastFrameMs)
    // Never run synchronous renderer.compile() inside an active rAF frame;
    // only advance queued warmup items when native compileAsync is available.
    if (ran === 0 && lastFrameMs < 20 && warmup.queued > 0 &&
        typeof renderer?.compileAsync === 'function' &&
        !(isHidden?.() || host?.document?.hidden)) {
      warmup.tick(coarseMobile ? 1.5 : 2.5)
    }
    return ran
  }

  function prewarmScene(scene, camera, extras = []) {
    if (scene) warmup.enqueue(scene, camera, null, 'scene')
    if (Array.isArray(extras)) {
      for (let i = 0; i < extras.length; i++) {
        const entry = extras[i]
        if (!entry) continue
        if (entry.target) warmup.enqueue(entry.target, entry.camera ?? camera, entry.scene ?? scene, entry.label || '')
        else warmup.enqueue(entry, camera, scene, '')
      }
    }
    return warmup.start()
  }

  function dispose() {
    warmup.dispose()
    uploads.dispose()
  }

  return {
    warmup,
    uploads,
    mirror,
    beginFrame,
    pumpFrame,
    prewarmScene,
    createPool,
    createDeferredTask: (fn, opts) => createDeferredTask(fn, { host, ...opts }),
    dispose,
    get lastFrameMs() { return lastFrameMs },
    get coarseMobile() { return coarseMobile },
    get stats() {
      return {
        lastFrameMs,
        coarseMobile,
        warmup: warmup.stats,
        uploads: uploads.stats,
        mirrorScale: mirror.scale,
        mirrorEmaMs: mirror.emaMs,
      }
    },
  }
}
