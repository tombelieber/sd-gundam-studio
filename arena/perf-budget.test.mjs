import assert from 'node:assert/strict'
import test from 'node:test'
import { LinearFilter, LinearMipmapLinearFilter, PerspectiveCamera, Scene, Vector3 } from 'three'
import {
  createDeferredTask,
  createMirrorThrottle,
  createPerfBudget,
  createPool,
  createShaderWarmupScheduler,
  createUploadBudgetQueue,
} from './perf-budget.mjs'
import { planarMirror } from './water-mirror.mjs'

function makeIdleHost(hidden = false) {
  const queue = []
  const cancelled = []
  let nextId = 1
  let now = 0
  return {
    queue,
    cancelled,
    setNow: v => { now = v },
    host: {
      document: { hidden },
      performance: { now: () => now },
      requestIdleCallback: cb => {
        const id = nextId++
        queue.push({ id, cb })
        return id
      },
      cancelIdleCallback: id => cancelled.push(id),
    },
    async flushIdle() {
      let steps = 0
      while (queue.length && steps++ < 50) {
        const item = queue.shift()
        item.cb({ timeRemaining: () => 16 })
        for (let m = 0; m < 10; m++) await Promise.resolve()
      }
    },
  }
}

test('createDeferredTask coalesces calls, flushes synchronously, and cancels cleanly', () => {
  const mock = makeIdleHost()
  const calls = []
  const task = createDeferredTask((a, b) => calls.push([a, b]), { host: mock.host })
  task.schedule('first', 1)
  task.schedule('second', 2)
  assert.equal(mock.queue.length, 1)
  assert.equal(calls.length, 0)
  assert.equal(task.pending, true)
  assert.equal(task.flush(), true)
  assert.deepEqual(calls, [['second', 2]])
  assert.equal(task.pending, false)
  assert.equal(mock.cancelled.length, 1)

  task.schedule('third', 3)
  task.cancel()
  assert.equal(task.flush(), false)
  assert.deepEqual(calls, [['second', 2]])
})

test('createShaderWarmupScheduler prefers compileAsync and falls back to staggered 1-per-idle-tick compile', async () => {
  const asyncMock = makeIdleHost()
  const asyncCompiled = []
  const asyncRenderer = {
    compileAsync: async target => { asyncCompiled.push(target.name) },
    compile: () => assert.fail('sync compile must not be called when compileAsync exists'),
  }
  const s1 = createShaderWarmupScheduler({ renderer: asyncRenderer, host: asyncMock.host })
  const a = { name: 'matA' }, b = { name: 'matB' }
  assert.equal(s1.enqueue(a), true)
  assert.equal(s1.enqueue(a), false, 'duplicate target must be ignored')
  assert.equal(s1.enqueue(b), true)
  const p1 = s1.start()
  await asyncMock.flushIdle()
  const r1 = await p1
  assert.deepEqual(asyncCompiled, ['matA', 'matB'])
  assert.equal(r1.compiled, 2)
  assert.equal(r1.asyncUsed, 2)

  // Fallback without compileAsync: strictly 1 target per idle tick
  const syncMock = makeIdleHost()
  const syncCompiled = []
  const syncRenderer = { compile: target => syncCompiled.push(target.name) }
  const s2 = createShaderWarmupScheduler({ renderer: syncRenderer, host: syncMock.host, maxPerTick: 1 })
  s2.enqueue({ name: 'x1' })
  s2.enqueue({ name: 'x2' })
  s2.enqueue({ name: 'x3' })
  const p2 = s2.start()
  assert.equal(syncCompiled.length, 0)
  syncMock.queue.shift().cb({ timeRemaining: () => 16 })
  assert.deepEqual(syncCompiled, ['x1'])
  syncMock.queue.shift().cb({ timeRemaining: () => 16 })
  assert.deepEqual(syncCompiled, ['x1', 'x2'])
  syncMock.queue.shift().cb({ timeRemaining: () => 16 })
  assert.deepEqual(syncCompiled, ['x1', 'x2', 'x3'])
  const r2 = await p2
  assert.equal(r2.compiled, 3)
  assert.equal(r2.asyncUsed, 0)
})

test('createShaderWarmupScheduler stops on hidden, busy, or lost context', async () => {
  const mock = makeIdleHost(true)
  const renderer = { compile: () => assert.fail('must not compile while hidden') }
  const sched = createShaderWarmupScheduler({ renderer, host: mock.host })
  sched.enqueue({ name: 'hidden' })
  const p = sched.start()
  await mock.flushIdle()
  const res = await p
  assert.equal(res.compiled, 0)
  assert.equal(res.remaining, 1)

  const lostMock = makeIdleHost(false)
  let lost = true
  const lostSched = createShaderWarmupScheduler({
    renderer: { compileAsync: async () => assert.fail('must not compile when lost') },
    host: lostMock.host,
    isLost: () => lost,
  })
  lostSched.enqueue({ name: 'lost' })
  const rLost = await lostSched.start()
  assert.equal(rLost.compiled, 0)
})

test('createUploadBudgetQueue enforces mobile 1-texture / desktop 2-texture cap, priority, and 1-frame activation', () => {
  const uploaded = []
  const activated = []
  let now = 0
  const renderer = { initTexture: tex => { uploaded.push(tex.id); now += 0.8 } }
  const mobileQ = createUploadBudgetQueue({
    renderer,
    coarseMobile: true,
    nowFn: () => now,
  })

  mobileQ.enqueueTexture({ id: 'low', image: { closed: false } }, { priority: 1, onUploaded: () => activated.push('low') })
  mobileQ.enqueueTexture({ id: 'high', image: { closed: false } }, { priority: 5, onUploaded: () => activated.push('high') })
  mobileQ.enqueueTexture({ id: 'closed', image: { closed: true } }, { priority: 9, onUploaded: () => activated.push('closed') })

  // Frame 1: closed bitmap bypassed without initTexture; only 1 real texture uploaded on mobile
  mobileQ.flushFrame(now, 16.6)
  assert.deepEqual(uploaded, ['high'])
  assert.deepEqual(activated, [])

  // Frame 2: activation callback fires for skipped closed + uploaded high, next texture uploaded
  mobileQ.flushFrame(now, 16.6)
  assert.deepEqual(activated, ['closed', 'high'])
  assert.deepEqual(uploaded, ['high', 'low'])

  // Frame 3: severe spike skips non-urgent work
  mobileQ.enqueue({ key: 'chunk', run: () => activated.push('chunk'), priority: 2 })
  assert.equal(mobileQ.flushFrame(now, 55), 0)
  assert.deepEqual(activated, ['closed', 'high', 'low'])

  // Frame 4: recovers after spike
  assert.equal(mobileQ.flushFrame(now, 16.6), 1)
  assert.deepEqual(activated, ['closed', 'high', 'low', 'chunk'])

  // Desktop allows up to 2 texture uploads within 3.5ms budget
  const deskUploaded = []
  now = 0
  const deskQ = createUploadBudgetQueue({
    renderer: { initTexture: tex => { deskUploaded.push(tex.id); now += 0.5 } },
    coarseMobile: false,
    nowFn: () => now,
  })
  deskQ.enqueueTexture({ id: 't1', image: {} }, { estimatedMs: 0.6 })
  deskQ.enqueueTexture({ id: 't2', image: {} }, { estimatedMs: 0.6 })
  deskQ.enqueueTexture({ id: 't3', image: {} }, { estimatedMs: 0.6 })
  deskQ.flushFrame(now, 16.6)
  assert.deepEqual(deskUploaded, ['t1', 't2'])
})

test('createMirrorThrottle and planarMirror throttle spikes/mobile without breaking desktop mipmaps or reprojection', () => {
  const mt = createMirrorThrottle({ coarseMobile: false })
  mt.sampleFrame(16.6, 100)
  const d0 = mt.decide(2, 100)
  assert.equal(d0.allow, true)
  assert.equal(d0.maxAge, 0.031)
  assert.equal(d0.maxEdge, 640)

  mt.sampleFrame(50, 200)
  const d1 = mt.decide(2, 220)
  assert.equal(d1.allow, false)
  assert.equal(d1.reason, 'spike-cooldown')

  const makeRenderer = () => ({
    extensions: { has: () => true },
    shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false },
    xr: { enabled: false },
    autoClear: true,
    state: { buffers: { depth: { setMask() {} } } },
    target: null,
    getRenderTarget() { return this.target },
    setRenderTarget(t) { this.target = t },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getDrawingBufferSize: v => v.set(1280, 720),
    passes: 0,
    render() { this.passes++ },
  })
  const scene = new Scene()
  const cam = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  cam.position.set(160, 4, 2)
  cam.lookAt(new Vector3(160, 0, -100))

  // Mobile disables expensive HalfFloat mipmaps and caps edge at <= 352
  const mRenderer = makeRenderer()
  const mobileMirror = planarMirror(scene, mRenderer, 0, true, null, { coarseMobile: true })
  assert.equal(mobileMirror.texture.generateMipmaps, false)
  assert.equal(mobileMirror.texture.minFilter, LinearFilter)
  mobileMirror.update(0, cam, 2, 16.6)
  assert.equal(mobileMirror.active, true)
  assert.ok(mobileMirror.target.width <= 352)
  // Spike triggers cooldown while reprojection delta stays active (zero visual pop)
  cam.position.x += 1
  mobileMirror.update(0.05, cam, 2, 60)
  assert.equal(mRenderer.passes, 1)
  assert.ok(mobileMirror.delta.lengthSq() > 0)
  mobileMirror.dispose()

  // Desktop preserves LinearMipmapLinearFilter + generateMipmaps = true + 640px edge
  const dRenderer = makeRenderer()
  const desktopMirror = planarMirror(scene, dRenderer, 0, true, null, { coarseMobile: false })
  assert.equal(desktopMirror.texture.generateMipmaps, true)
  assert.equal(desktopMirror.texture.minFilter, LinearMipmapLinearFilter)
  desktopMirror.update(0, cam, 2, 16.6)
  assert.equal(desktopMirror.target.width, 640)
  desktopMirror.dispose()
})

test('createPool reuses objects and caps size, createPerfBudget integrates all subsystems', async () => {
  let made = 0, resets = 0, disposed = 0
  const pool = createPool(() => ({ id: ++made }), {
    preallocate: 2,
    maxSize: 2,
    reset: () => { resets++ },
    dispose: () => { disposed++ },
  })
  assert.equal(pool.size, 2)
  assert.equal(pool.created, 2)
  const a = pool.acquire(), b = pool.acquire(), c = pool.acquire()
  assert.equal(pool.created, 3)
  pool.release(a)
  pool.release(b)
  pool.release(c)
  assert.equal(resets, 3)
  assert.equal(disposed, 1)
  assert.equal(pool.size, 2)
  pool.clear()
  assert.equal(disposed, 3)

  const mock = makeIdleHost()
  const events = []
  const compiled = []
  const budget = createPerfBudget({
    renderer: {
      compileAsync: async t => { compiled.push(t.name) },
      initTexture: () => {},
    },
    coarseMobile: true,
    host: mock.host,
    profiler: { noteEvent: (c, a) => events.push([c, a]) },
  })
  budget.beginFrame(18, 100)
  budget.uploads.enqueueTexture({ id: 'u1', image: {} }, { eventCode: 3, eventArg: 5 })
  assert.equal(budget.pumpFrame(100), 1)
  assert.deepEqual(events, [[3, 5]])
  const p = budget.prewarmScene({ name: 'mainScene' }, null, [{ name: 'fxMat' }])
  await mock.flushIdle()
  await p
  assert.deepEqual(compiled, ['mainScene', 'fxMat'])
  assert.equal(budget.stats.coarseMobile, true)
  budget.dispose()

  // Clean 60Hz VSync intervals (16.67ms) and isolated spikes must not shrink mirrorScale.
  const stableMirror = createMirrorThrottle({ coarseMobile: false })
  for (let i = 0; i < 60; i++) stableMirror.sampleFrame(16.67, i * 16.67)
  assert.equal(stableMirror.scale, 1.0)
  stableMirror.sampleFrame(48, 1200)
  stableMirror.sampleFrame(48, 1400)
  assert.equal(stableMirror.scale, 1.0)
  stableMirror.sampleMirrorPass(1.2, 2000)
  assert.equal(stableMirror.scale, 1.0)

  // pumpFrame must never run synchronous renderer.compile() inside active rAF.
  let syncCompiled = 0
  const noAsyncBudget = createPerfBudget({
    renderer: { compile: () => { syncCompiled++ }, initTexture: () => {} },
    coarseMobile: false,
    host: mock.host,
  })
  noAsyncBudget.warmup.enqueue({ name: 'noSyncInRaf' })
  noAsyncBudget.beginFrame(16.67, 100)
  noAsyncBudget.pumpFrame(100)
  assert.equal(syncCompiled, 0)
  noAsyncBudget.dispose()
})
