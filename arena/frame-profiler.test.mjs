import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector4 } from 'three'
import { createFrameProfiler, classifyCause } from './frame-profiler.mjs'
import { createGpuPacer } from './gpu-pacer.mjs'
import { hitchPanel, hitchVerdict, renderCrashBanner } from './hitch-panel.mjs'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  }
}

test('frameProfiler captures >1s freezes, sub-phases, GPU deltas, and resetGap boundaries', () => {
  const storage = memoryStorage()
  let now = 100
  const host = {
    performance: { now: () => now, memory: { usedJSHeapSize: 128 * 1024 * 1024 } },
    navigator: { deviceMemory: 8 }
  }
  const profiler = createFrameProfiler({ storage, host, wallClock: () => 1700000000000 })
  profiler.startSession(5, 2) // clash, q=2

  // Frame 1: smooth 16.6ms baseline
  profiler.beginFrame(100, 5, 2)
  now = 101; profiler.markPhase(0, now)
  now = 104; profiler.markPhase(1, now)
  now = 106; profiler.markPhase(2, now)
  now = 110; profiler.markPhase(3, now)
  now = 111; profiler.markPhase(4, now)
  profiler.endFrame(now, { programs: [1, 2], memory: { textures: 10, geometries: 5 }, render: { calls: 40, triangles: 50000 } }, { x: 10, y: 20, z: -30 }, 0)

  // Frame 2: multi-second freeze (1450 ms gap + shader compile delta + texture delta)
  profiler.noteEvent(3, 12) // district-detail #12
  now = 1550
  profiler.beginFrame(now, 5, 2)
  now = 1552; profiler.markPhase(0, now)
  now = 1560; profiler.markPhase(1, now)
  now = 1575; profiler.markPhase(2, now)
  now = 1595; profiler.markPhase(3, now)
  now = 1596; profiler.markPhase(4, now)
  profiler.endFrame(now, { programs: [1, 2, 3], memory: { textures: 11, geometries: 6 }, render: { calls: 85, triangles: 90000 } }, { x: 12.6, y: 24.1, z: -31.8 }, 1)

  // Pause & resume resets gap so paused wall-time isn't recorded as a freeze
  profiler.resetGap()
  now = 9000
  profiler.beginFrame(now, 5, 2)
  now = 9012
  profiler.markPhase(3, now)
  profiler.endFrame(now, { programs: [1, 2, 3], memory: { textures: 11, geometries: 6 }, render: { calls: 42, triangles: 51000 } })

  const rep = profiler.report()
  assert.equal(rep.frames, 3)
  assert.equal(rep.mode, 'clash')
  assert.equal(rep.freezes250, 1)
  assert.equal(rep.hitches50, 1)
  assert.equal(rep.maxMs, 1450)
  assert.equal(rep.heapMb, 128)
  assert.equal(rep.worst.length, 1)
  assert.equal(rep.worst[0].cause, 'shader-compile')
  assert.equal(rep.worst[0].event, 'district-detail')
  assert.equal(rep.worst[0].eventArg, 12)
  assert.deepEqual(rep.worst[0].pos, [13, 24, -32])

  // Interval stats isolate per-interval spikes while keeping session report cumulative
  const iv1 = profiler.intervalStats()
  assert.equal(iv1.frames, 3)
  assert.equal(iv1.freezes120, 1)
  assert.equal(iv1.hitches50, 1)
  assert.equal(iv1.maxMs, 1450)
  profiler.commitInterval()
  const iv2 = profiler.intervalStats()
  assert.equal(iv2.frames, 0)
  assert.equal(iv2.freezes120, 0)
  assert.equal(iv2.maxMs, 0)
  now = 9017
  profiler.beginFrame(now, 5, 2)
  now = 9024
  profiler.endFrame(now, { programs: [1, 2, 3], memory: { textures: 11, geometries: 6 }, render: { calls: 42, triangles: 51000 } })
  const iv3 = profiler.intervalStats()
  assert.equal(iv3.frames, 1)
  assert.equal(iv3.freezes120, 0)
  assert.equal(iv3.hitches50, 0)
  assert.equal(profiler.report().frames, 4)
  assert.equal(profiler.report().freezes120, 1)
})

test('frameProfiler persists unclean freeze black-box across reload and guards against PII', () => {
  const storage = memoryStorage()
  let now = 500
  const host = { performance: { now: () => now } }
  const first = createFrameProfiler({ storage, host, wallClock: () => 1700000001000 })
  first.startSession(1, 2)
  first.beginFrame(500, 1, 2)
  first.endFrame(510, { programs: [1], memory: { textures: 4, geometries: 2 }, render: { calls: 10, triangles: 1000 } })
  first.noteEvent(2, 4) // district-base #4
  now = 720
  first.beginFrame(720, 1, 2)
  now = 750
  first.endFrame(750, { programs: [1], memory: { textures: 5, geometries: 2 }, render: { calls: 15, triangles: 2000 } }, { name: 'SecretPilot', x: 1, y: 2, z: 3 })

  // Simulate abrupt tab kill/reload: endFrame defers localStorage writes, pagehide calls flushCheckpoint()
  first.flushCheckpoint()
  const rawStored = storage.getItem('pilotFlightRecorder')
  assert.ok(!rawStored.includes('SecretPilot'))
  const second = createFrameProfiler({ storage, host, wallClock: () => 1700000005000 })
  const rep = second.report()
  assert.ok(rep.previousUncleanSession)
  assert.equal(rep.previousUncleanSession.mode, 'practice')
  assert.equal(rep.previousUncleanSession.freezes120, 1)
  assert.deepEqual(rep.previousUncleanSession.lastEvent, ['district-base', 4])

  // Clear resets both live metrics and recovered crash alert
  second.reset()
  assert.equal(second.report().previousUncleanSession, null)
})

test('classifyCause accurately distinguishes texture, mirror, GPU stall, CPU, and render causes', () => {
  assert.equal(classifyCause({ programsDelta: 1, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 0, simMs: 0, renderMs: 0, hudMs: 0, gapMs: 0, jsMs: 25 }), 'shader-compile')
  assert.equal(classifyCause({ programsDelta: 0, texturesDelta: 1, eventCode: 3, mirrorMs: 2, worldMs: 1, simMs: 1, renderMs: 5, hudMs: 0, gapMs: 0, jsMs: 12 }), 'texture-upload')
  assert.equal(classifyCause({ programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 18, worldMs: 4, simMs: 1, renderMs: 8, hudMs: 0, gapMs: 5, jsMs: 32 }), 'planar-mirror')
  assert.equal(classifyCause({ programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 2, worldMs: 2, simMs: 1, renderMs: 5, hudMs: 0, gapMs: 140, jsMs: 11 }), 'gpu-driver-stall')
  assert.equal(classifyCause({ programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 1, worldMs: 26, simMs: 4, renderMs: 6, hudMs: 0, gapMs: 4, jsMs: 37 }), 'world-cpu')
  assert.equal(classifyCause({ programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 1, worldMs: 2, simMs: 1, renderMs: 28, hudMs: 0, gapMs: 4, jsMs: 32 }), 'render-draw')
})

test('createGpuPacer enforces 1 auxiliary slot per frame and staggers upload vs mesh activation', () => {
  const uploaded = []
  const events = []
  const renderer = {
    autoClear: true,
    shadowMap: { needsUpdate: false },
    initTexture: tex => uploaded.push(tex.id),
    initRenderTarget: () => {},
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getScissorTest: () => false,
    getScissor: () => new Vector4(),
    setRenderTarget: () => {},
    setScissor: () => {},
    setScissorTest: () => {},
    render: () => {},
    info: { reset: () => {} }
  }
  const pacer = createGpuPacer(renderer, { noteEvent: (c, a) => events.push([c, a]) })

  // Two planar mirrors cannot execute on the same frame
  pacer.beginFrame(16)
  assert.equal(pacer.claimMirrorSlot(), true)
  assert.equal(pacer.claimMirrorSlot(), false)

  // Queue two district textures; mirror claim blocks upload in the same frame
  let shownA = 0, shownB = 0
  pacer.enqueueTexture({ id: 'texA', image: {} }, 3, 7, () => shownA++)
  pacer.enqueueTexture({ id: 'texB', image: {} }, 3, 9, () => shownB++)
  assert.equal(pacer.pumpUploads(false), false)
  assert.deepEqual(uploaded, [])

  // Advance enough frames without mirror contention: texA uploads on frame 5, activates on frame 6
  for (let i = 0; i < 4; i++) pacer.beginFrame(16)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(uploaded, ['texA'])
  assert.equal(shownA, 0)
  assert.deepEqual(events, [[3, 7]])

  pacer.beginFrame(16)
  assert.equal(shownA, 1)
  assert.equal(pacer.pumpUploads(false), false)

  // Cooldown prevents immediate second upload until 4 frames after texA upload
  for (let i = 0; i < 3; i++) pacer.beginFrame(16)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(uploaded, ['texA', 'texB'])
  pacer.beginFrame(16)
  assert.equal(shownB, 1)
})

test('hitchPanel renders metrics, empty state, crash banner, Copy JSON and Back stack cleanly', async () => {
  const elements = new Map()
  const timers = []
  let shownHtml = '', aborted = false, backCalled = 0, resetCalled = 0
  const fakeReport = {
    version: 1, mode: 'clash', quality: 2, frames: 120, fpsAvg: 60, maxMs: 18,
    hitches33: 0, hitches50: 0, freezes120: 0, freezes250: 0, verdict: 'smooth',
    total: { p50: 16.6, p95: 18, p99: 18, max: 18 },
    phases: { sim: { p95: 1, max: 2 }, world: { p95: 3, max: 4 }, mirror: { p95: 2, max: 3 }, render: { p95: 7, max: 9 }, hud: { p95: 1, max: 2 } },
    gap: { p95: 3, max: 4 },
    gpu: { programs: 24, textures: 32, geometries: 40, calls: 60, triangles: 120000 },
    heapMb: 96, previousUncleanSession: { savedAt: 1700000000000, mode: 'practice', quality: 2, maxMs: 190, gpu: { textures: 20 }, heapMb: 110, lastEvent: ['district-detail', 2] },
    worst: [], recent: []
  }

  const makeEl = (tag = 'div') => ({
    tag, textContent: '', innerHTML: '', disabled: false,
    _attrs: new Map(),
    setAttribute(k, v) { this._attrs.set(k, String(v)) },
    removeAttribute(k) { this._attrs.delete(k) },
    isConnected: true,
    querySelectorAll: () => Array.from({ length: 14 }, () => makeEl('td'))
  })

  const show = (_kind, _title, html) => {
    shownHtml = html
    elements.clear()
    for (const id of ['hitchReport', 'hitchCrash', 'hitchGuide', 'hitchPhases', 'hitchSpikes', 'hitchBack', 'hitchReset', 'hitchExport', 'hitchCopy', 'hitchSaved']) {
      elements.set(id, makeEl(id))
    }
    return { addEventListener: (_e, fn) => timers.push(fn) }
  }
  const origClipboard = globalThis.navigator?.clipboard
  const toasts = []
  let copiedText = ''
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async text => { copiedText = text } } }
  })
  const t = (en, zh) => zh

  try {
    hitchPanel({
      show, t,
      button: (id, label) => `<button id="${id}">${label}</button>`,
      el: id => elements.get(id),
      read: () => fakeReport,
      reset: () => { resetCalled++ },
      back: () => { backCalled++ },
      toast: msg => toasts.push(msg)
    })

    assert.ok(shownHtml.includes('id="hitchReport"'))
    assert.ok(!shownHtml.includes('/monitor'), 'Admin monitor URL must stay hidden from player UI')
    assert.ok(!shownHtml.includes('開啟即時健康監控台'))
    assert.ok(renderCrashBanner(t, fakeReport.previousUncleanSession).includes('district-detail#2'))
    assert.ok(hitchVerdict(t, fakeReport).includes('流暢'))
    assert.ok(elements.get('hitchSpikes').innerHTML.includes('未錄得'))

    await elements.get('hitchCopy').onclick()
    assert.equal(JSON.parse(copiedText).verdict, 'smooth')
    assert.deepEqual(toasts, ['已複製診斷報告'])

    elements.get('hitchReset').onclick()
    assert.equal(resetCalled, 1)

    elements.get('hitchBack').onclick()
    assert.equal(backCalled, 1)
  } finally {
    for (const fn of timers) fn()
    if (origClipboard) Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: origClipboard } })
    aborted = true
    assert.ok(aborted)
  }
})

test('frameProfiler treats p95 <= 25 with zero 50ms hitches and a 39ms frame as smooth with empty worst', () => {
  let now = 100
  const host = { performance: { now: () => now } }
  const profiler = createFrameProfiler({ storage: memoryStorage(), host, wallClock: () => 1700000000000 })
  profiler.startSession(2, 2)

  // 19 baseline frames (first frame 1ms jsMs, 18 frames at 25ms total) + 1 sub-50ms 39ms GPU gap frame
  const gpuInfo = { programs: [1], memory: { textures: 1, geometries: 1 }, render: { calls: 10, triangles: 1000 } }
  profiler.beginFrame(now, 2, 2)
  now += 1
  profiler.endFrame(now, gpuInfo)
  let prevStart = 100
  for (let i = 0; i < 18; i++) {
    prevStart += 25
    now = prevStart
    profiler.beginFrame(now, 2, 2)
    now += 1
    profiler.endFrame(now, gpuInfo)
  }
  prevStart += 39
  now = prevStart
  profiler.beginFrame(now, 2, 2)
  now += 2
  profiler.endFrame(now, gpuInfo)

  const iv = profiler.intervalStats()
  assert.equal(iv.frames, 20)
  assert.equal(iv.total.p95, 25)
  assert.equal(iv.maxMs, 39)
  assert.equal(iv.hitches33, 1)
  assert.equal(iv.hitches50, 0)
  assert.equal(iv.freezes120, 0)
  assert.equal(iv.verdict, 'smooth')
  assert.deepEqual(iv.worst, [])
  assert.equal(profiler.report().verdict, 'smooth')
})

test('frameProfiler defers localStorage writes off endFrame() and flushes cleanly via idle callback or pagehide', () => {
  const writes = []
  const storage = {
    getItem: () => null,
    setItem: (k, v) => writes.push([k, JSON.parse(v)])
  }
  const idleQueue = []
  const cancelled = []
  let now = 100
  let nextId = 1
  const host = {
    document: { hidden: false },
    performance: { now: () => now },
    requestIdleCallback: cb => { const id = nextId++; idleQueue.push({ id, cb }); return id },
    cancelIdleCallback: id => cancelled.push(id)
  }
  const profiler = createFrameProfiler({ storage, host, wallClock: () => 1700000009000 })
  profiler.startSession(5, 2)
  assert.equal(writes.length, 0, 'startSession must defer storage write')
  assert.equal(idleQueue.length, 1)

  // Baseline frame + 180ms active freeze: MUST be counted honestly, MUST NOT block endFrame with localStorage I/O
  profiler.beginFrame(100, 5, 2)
  now = 112
  profiler.endFrame(now)
  now = 292
  profiler.beginFrame(now, 5, 2)
  now = 310
  profiler.endFrame(now)
  assert.equal(profiler.freezes120, 1)
  assert.equal(writes.length, 0, 'endFrame must never call localStorage.setItem synchronously')
  assert.equal(idleQueue.length, 1, 'multiple checkpoints coalesce into one idle task')

  // Idle callback runs off hot path and persists honest freezes120 count
  idleQueue.shift().cb()
  assert.equal(writes.length, 1)
  assert.equal(writes[0][1].freezes120, 1)
  assert.equal(writes[0][1].active, true)

  // Hidden -> visible transition resets gap so OS backgrounding is not reported as a frame freeze
  now = 5000
  host.document.hidden = true
  profiler.beginFrame(now, 5, 2)
  now = 25000
  host.document.hidden = false
  profiler.beginFrame(now, 5, 2)
  now = 25012
  profiler.endFrame(now)
  assert.equal(profiler.freezes120, 1, 'hidden suspension must not inflate active freezes120')

  // Next active freeze DOES count honestly and flushes synchronously on pagehide via flushCheckpoint()
  now = 25200
  profiler.beginFrame(now, 5, 2)
  now = 25215
  profiler.endFrame(now)
  assert.equal(profiler.freezes120, 2)
  assert.equal(writes.length, 1)
  assert.equal(profiler.flushCheckpoint(), true)
  assert.equal(writes.length, 2)
  assert.equal(writes[1][1].freezes120, 2)
  assert.equal(cancelled.length, 1)

  profiler.dispose()
})

test('frameProfiler reports truthful Worker presented intervals (never idle Main-Thread rAF) and counts >50ms gpu-driver-stalls', () => {
  let now = 100
  const host = { performance: { now: () => now } }
  const profiler = createFrameProfiler({ storage: memoryStorage(), host, wallClock: () => 1700000010000 })
  profiler.setOffscreenWorker(true)
  profiler.startSession(5, 2)

  // Main Thread runs smoothly at 120Hz (8.33ms, 1.2ms JS) for 20 ticks
  for (let i = 0; i < 20; i++) {
    profiler.beginFrame(now, 5, 2)
    now += 0.8; profiler.markPhase(0, now)
    now += 0.4; profiler.markPhase(4, now)
    profiler.endFrame(now)
    now += 7.13
  }
  // Without Worker presented frames yet, render frames/fps MUST NOT falsely report 120Hz Main-Thread rAF!
  assert.equal(profiler.report().frames, 0)
  assert.equal(profiler.report().fpsAvg, 0)
  assert.equal(profiler.report().mainFrames, 20)

  // Worker presents 9 frames at 22ms + 1 periodic 76ms gpu-driver-stall (renderMs=5ms, gapMs=71ms)
  const gpu = { programs: [1, 2], memory: { textures: 14, geometries: 8 }, render: { calls: 92, triangles: 410000 } }
  for (let i = 0; i < 9; i++) {
    profiler.recordWorkerFrame({ intervalMs: 22, renderMs: 5, hudMs: 0.4, rendererInfo: gpu, atMs: now + i * 22 })
  }
  profiler.recordWorkerFrame({ intervalMs: 76, renderMs: 5, hudMs: 0.4, rendererInfo: gpu, atMs: now + 260 })

  const rep = profiler.report()
  assert.equal(rep.offscreenWorker, true)
  assert.equal(rep.frames, 10)
  assert.equal(rep.mainFrames, 20)
  assert.ok(rep.workerFps < 45 && rep.workerFps > 30, `expected truthful Worker FPS ~36.5, got ${rep.workerFps}`)
  assert.equal(rep.fpsAvg, Math.round(rep.workerFps))
  assert.equal(rep.workerP95Ms, 76)
  assert.equal(rep.total.p95, 76)
  assert.equal(rep.workerMaxMs, 76)
  assert.equal(rep.maxMs, 76)
  assert.equal(rep.hitches50, 1)
  assert.equal(rep.gpuDriverStalls50, 1)
  assert.equal(rep.verdict, 'gpu-driver-stall')
  assert.equal(rep.gpu.calls, 92)
  assert.equal(rep.gpu.triangles, 410000)
  assert.ok(rep.js.p95 <= 2.0, 'Main-Thread JS p95 stays separate from Worker render p95')
  assert.equal(rep.phases.render.p95, 5)

  const iv = profiler.intervalStats()
  assert.equal(iv.offscreenWorker, true)
  assert.equal(iv.workerFps, rep.workerFps)
  assert.equal(iv.workerP95Ms, 76)
  assert.equal(iv.workerMaxMs, 76)
  assert.equal(iv.gpuDriverStalls50, 1)

  // Main-Thread mode also counts >=50ms gpu-driver-stall accurately
  const mt = createFrameProfiler({ storage: memoryStorage(), host, wallClock: () => 1700000010000 })
  mt.startSession(5, 2)
  mt.beginFrame(1000, 5, 2)
  mt.endFrame(1006, gpu)
  mt.beginFrame(1078, 5, 2) // 78ms total, 72ms gap
  mt.endFrame(1084, gpu)    // 6ms js -> gpu-driver-stall
  const mtRep = mt.report()
  assert.equal(mtRep.offscreenWorker, false)
  assert.equal(mtRep.workerFps, 0)
  assert.equal(mtRep.gpuDriverStalls50, 1)
  assert.equal(mt.gpuDriverStalls50, 1)

  profiler.dispose()
  mt.dispose()
})

test('frameProfiler preserves exact ivWorst event/cause on ascending spikes (158.8 -> 238.5 -> 577.5) and tracks paced120Pct + LoAF', () => {
  let t = 100
  let loafCb = null
  class FakePerformanceObserver {
    static supportedEntryTypes = ['longtask', 'long-animation-frame']
    constructor(cb) { loafCb = cb }
    observe() {}
    disconnect() {}
  }
  const p = createFrameProfiler({
    storage: memoryStorage(),
    host: { performance: { now: () => t }, PerformanceObserver: FakePerformanceObserver }
  })
  p.installObservers()
  p.startSession(6, 2) // emits mode#6
  const stepFrame = (ms, cost = 3) => {
    t += ms
    p.beginFrame(t, 6, 2)
    p.endFrame(t + cost)
  }

  stepFrame(8.3)
  stepFrame(158.8, 4.0) // mode#6
  const iv0 = p.intervalStats()
  assert.equal(iv0.maxMs, 158.8)
  assert.equal(iv0.worst[0].totalMs, 158.8)
  assert.equal(iv0.worst[0].event, 'mode')
  assert.equal(iv0.worst[0].eventArg, 6)
  p.commitInterval()

  for (let i = 0; i < 60; i++) stepFrame(8.333)
  p.noteEvent(7, 57) // longtask#57
  stepFrame(238.5, 3.2)
  const rep1 = p.report()
  const iv1 = p.intervalStats()
  assert.equal(rep1.worst[0].totalMs, 238.5)
  assert.equal(iv1.maxMs, 238.5)
  assert.equal(iv1.worst[0].totalMs, 238.5)
  assert.equal(iv1.worst[0].event, 'longtask')
  assert.equal(iv1.worst[0].eventArg, 57)
  p.commitInterval()

  for (let i = 0; i < 60; i++) stepFrame(8.333)
  stepFrame(577.5, 4.5) // no new event -> must NOT inherit longtask#57 or mode#6!
  const rep2 = p.report()
  const iv2 = p.intervalStats()
  assert.equal(rep2.worst[0].totalMs, 577.5)
  assert.equal(iv2.maxMs, 577.5)
  assert.equal(iv2.worst[0].totalMs, 577.5)
  assert.equal(iv2.worst[0].event, 'none')
  assert.equal(iv2.worst[0].eventArg, 0)

  // LoAF pre-rAF block attributes cause to browser-loaf instead of blind gpu-driver-stall
  p.commitInterval()
  t += 180
  loafCb?.({ getEntries: () => [{ entryType: 'long-animation-frame', duration: 172, blockingDuration: 124 }] })
  p.beginFrame(t, 6, 1)
  p.endFrame(t + 3.5)
  const iv3 = p.intervalStats()
  assert.equal(iv3.worst[0].event, 'loaf')
  assert.equal(iv3.worst[0].eventArg, 124)
  assert.equal(iv3.worst[0].cause, 'browser-loaf')

  // 120Hz pacing truth: 10% 16.67ms drops must lower paced120Pct to ~90% and mark vsync-drop-120
  p.reset()
  t = 5000
  for (let i = 0; i < 100; i++) {
    stepFrame(i % 10 === 0 ? 16.67 : 8.33, 2.5)
  }
  const rep120 = p.report()
  assert.equal(rep120.verdict, 'smooth')
  assert.equal(rep120.verdict120, 'vsync-drop-120')
  assert.ok(rep120.paced120Pct >= 89 && rep120.paced120Pct <= 91, `expected ~90% paced120Pct, got ${rep120.paced120Pct}`)
  p.dispose()
})

test('frameProfiler attributes an in-frame JS spike to the stalling frame instead of phantom driver-frame-drop next frame', () => {
  let now = 100
  const host = { performance: { now: () => now } }
  const p = createFrameProfiler({ storage: memoryStorage(), host, wallClock: () => 1700000020000 })
  p.startSession(6, 1)

  // Frame 1: 10ms baseline (start 100, end 102)
  p.beginFrame(100, 6, 1)
  now = 102
  p.endFrame(now)

  // Frame 2: starts 8ms later (108, gap 6ms), stalls 32ms inside world phase (end 140)
  now = 108
  p.beginFrame(now, 6, 1)
  now = 138; p.markPhase(1, now)
  now = 140; p.markPhase(3, now)
  p.endFrame(now)

  // Frame 3: starts 3ms after Frame 2 ended (143), smooth 3ms JS (end 146)
  now = 143
  p.beginFrame(now, 6, 1)
  now = 146
  p.endFrame(now)

  const rep = p.report()
  assert.equal(rep.hitches33, 1, 'exactly one hitch for the stalled frame, zero phantom next-frame drop')
  assert.equal(rep.worst.length, 1)
  assert.equal(rep.worst[0].cause, 'world-cpu')
  assert.equal(rep.worst[0].totalMs, 38)
  p.dispose()
})
