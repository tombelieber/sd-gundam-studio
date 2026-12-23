import test from 'node:test'
import assert from 'node:assert/strict'
import { createDrsController, createGpuPacer } from './gpu-pacer.mjs'

function makeRenderer() {
  const uploaded = []
  const targets = []
  let renders = 0
  let infoResets = 0
  let scissorEnabled = true
  let scissor = { x: 1, y: 2, z: 3, w: 4 }
  let currentTarget = 'prev-target'
  const renderer = {
    autoClear: true,
    shadowMap: { needsUpdate: false },
    info: { reset() { infoResets++ } },
    getRenderTarget: () => currentTarget,
    setRenderTarget(t) { currentTarget = t },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getScissorTest: () => scissorEnabled,
    setScissorTest(v) { scissorEnabled = v },
    getScissor(out) { out.set(scissor.x, scissor.y, scissor.z, scissor.w); return out },
    setScissor(a, b, c, d) {
      if (typeof a === 'object') scissor = { x: a.x, y: a.y, z: a.z, w: a.w }
      else scissor = { x: a, y: b, z: c, w: d }
    },
    initRenderTarget(t) { targets.push(t) },
    initTexture(t) { uploaded.push(t.id) },
    render() { renders++ },
  }
  return {
    renderer,
    uploaded,
    targets,
    get renders() { return renders },
    get infoResets() { return infoResets },
    get currentTarget() { return currentTarget },
    get scissorEnabled() { return scissorEnabled },
    get scissor() { return scissor },
  }
}

function makeScene(count) {
  const meshes = []
  for (let i = 0; i < count; i++) {
    meshes.push({
      visible: true,
      isMesh: true,
      frustumCulled: true,
      material: { isMaterial: true, map: { isTexture: true, image: {}, isRenderTargetTexture: false, id: `tex-${i}` } },
    })
  }
  return {
    meshes,
    environment: { isTexture: true, image: {}, isRenderTargetTexture: false, id: 'env' },
    traverse(fn) {
      for (const m of meshes) fn(m)
    },
  }
}

test('warmBootAsync batches texture uploads across yields and restores renderer state', async () => {
  const ctx = makeRenderer()
  const pacer = createGpuPacer(ctx.renderer)
  const scene = makeScene(5)
  let yields = 0
  await pacer.warmBootAsync(scene, {}, 'hdr-fb', ['mirror-a'], {
    batchSize: 2,
    yieldFn: async () => { yields++ },
  })
  assert.deepEqual(ctx.targets, ['mirror-a'])
  assert.deepEqual(ctx.uploaded, ['tex-0', 'tex-1', 'tex-2', 'tex-3', 'tex-4', 'env'])
  // 1 yield after mirrorTargets + 3 yields for 6 textures in batches of 2
  assert.equal(yields, 4)
  assert.equal(ctx.renders, 1)
  assert.equal(ctx.infoResets, 1)
  assert.equal(ctx.currentTarget, 'prev-target')
  assert.equal(ctx.scissorEnabled, true)
  assert.deepEqual(ctx.scissor, { x: 1, y: 2, z: 3, w: 4 })
  assert.equal(ctx.renderer.autoClear, true)
  assert.equal(ctx.renderer.shadowMap.needsUpdate, false)
  assert.ok(scene.meshes.every(m => m.frustumCulled === true))
})

test('warmBootAsync aborts mid-batch when context is lost and restores frustumCulled', async () => {
  const ctx = makeRenderer()
  const pacer = createGpuPacer(ctx.renderer)
  const scene = makeScene(4)
  let lost = false
  let yields = 0
  await pacer.warmBootAsync(scene, {}, 'hdr-fb', [], {
    batchSize: 2,
    isLost: () => lost,
    yieldFn: async () => {
      yields++
      lost = true
    },
  })
  assert.deepEqual(ctx.uploaded, ['tex-0', 'tex-1'])
  assert.equal(yields, 1)
  assert.equal(ctx.renders, 0)
  assert.ok(scene.meshes.every(m => m.frustumCulled === true))
})

test('gpu pacer enforces single-slot mutual exclusion between mirror and texture upload', () => {
  const ctx = makeRenderer()
  const pacer = createGpuPacer(ctx.renderer)
  let readyCalls = 0
  pacer.enqueueTexture({ id: 'late-tex', image: {} }, 0, 0, () => { readyCalls++ })

  pacer.beginFrame(16.6)
  assert.equal(pacer.claimMirrorSlot(), true)
  assert.equal(pacer.claimMirrorSlot(), false)
  // Same frame already claimed by mirror — upload must wait.
  assert.equal(pacer.pumpUploads(false), false)
  assert.equal(ctx.uploaded.length, 0)

  pacer.beginFrame(16.6)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['late-tex'])
  // Same frame already claimed by upload — mirror must wait.
  assert.equal(pacer.claimMirrorSlot(), false)
  assert.equal(readyCalls, 0)

  // Deferred onUploaded fires on the next frame (1-frame decoupling).
  pacer.beginFrame(16.6)
  assert.equal(readyCalls, 1)
  assert.equal(pacer.pendingCount(), 0)
})

test('DRS controller uses hysteresis deadband, cooldowns, bounds, and ignores spikes/hidden tabs', () => {
  const drs = createDrsController({ coarseMobile: false, minScale: 0.72, maxScale: 1.0 })
  assert.equal(drs.scale, 1.0)
  assert.equal(drs.targetHz, 60)

  // Hidden tabs and >180ms spikes are ignored completely.
  for (let i = 0; i < 40; i++) assert.equal(drs.sample(30, true), false)
  assert.equal(drs.sample(450, false), false)
  assert.equal(drs.scale, 1.0)

  // Deadband: frames slightly above 16.67ms (19ms = 1.14x) must NOT oscillate down.
  for (let i = 0; i < 60; i++) assert.equal(drs.sample(19, false), false)
  assert.equal(drs.scale, 1.0)

  // Sustained slow frames (~24ms) step down once, then cooldown blocks immediate repeat drops.
  let dropped = false
  for (let i = 0; i < 25; i++) {
    if (drs.sample(24, false)) { dropped = true; break }
  }
  assert.equal(dropped, true)
  assert.equal(drs.scale, 0.92)
  // Immediate next slow frames stay blocked by cooldown (1000ms + 20 samples).
  for (let i = 0; i < 15; i++) assert.equal(drs.sample(24, false), false)
  assert.equal(drs.scale, 0.92)

  // Sustained pressure drops down to minScale and never goes below floor.
  for (let i = 0; i < 400; i++) drs.sample(28, false)
  assert.equal(drs.scale, 0.72)
  assert.ok(drs.applyBudget(1.0) >= 0.75)
  assert.ok(drs.applyBudget(2.0) >= 1.44)

  // Calm headroom recovers slowly upward only after upCooldownMs (3000ms) + 60 samples.
  let steppedUp = false
  for (let i = 0; i < 250; i++) {
    if (drs.sample(10.8, false)) { steppedUp = true; break }
  }
  assert.equal(steppedUp, true)
  assert.ok(drs.scale > 0.72 && drs.scale <= 1.0)

  // Manual quality mode resets scale to 1.0 and locks DRS off.
  drs.setEnabled(false)
  assert.equal(drs.scale, 1.0)
  for (let i = 0; i < 60; i++) assert.equal(drs.sample(40, false), false)
  assert.equal(drs.applyBudget(2.0), 2.0)
})

test('DRS controller detects 120Hz and 240Hz desktop frame pacing and guards mobile floor', () => {
  const drs120 = createDrsController({ coarseMobile: false })
  for (let i = 0; i < 30; i++) drs120.sample(8.2, false)
  assert.equal(drs120.targetHz, 120)
  let dropped120 = false
  for (let i = 0; i < 40; i++) {
    if (drs120.sample(12.2, false)) { dropped120 = true; break }
  }
  assert.equal(dropped120, true)
  assert.ok(drs120.scale < 1.0)

  const drs240 = createDrsController({ coarseMobile: false })
  for (let i = 0; i < 30; i++) drs240.sample(4.1, false)
  assert.equal(drs240.targetHz, 240)

  const drsMob = createDrsController({ coarseMobile: true })
  for (let i = 0; i < 400; i++) drsMob.sample(28, false)
  assert.equal(drsMob.scale, 0.78)
  assert.equal(drsMob.applyBudget(1.1), 1.0)
  assert.ok(drsMob.applyBudget(1.65) >= 1.28)
})

test('DRS detects steady 30Hz OS Low Power Mode cap (including ProMotion 41.7ms ticks), preserves full Retina scale, and promotes back to 60/120Hz when lifted', () => {
  const drs = createDrsController({ coarseMobile: true, maxTargetHz: 120 })
  for (let i = 0; i < 180; i++) {
    const ms = i % 5 === 0 ? 41.7 : 33.4
    drs.sample(ms, false)
    assert.equal(drs.scale, 1.0, `frame ${i} scaled down under 30Hz ProMotion Low Power Mode`)
  }
  assert.equal(drs.targetHz, 30)
  assert.equal(drs.applyBudget(1.65), 1.65)

  // Turning off Low Power Mode (60Hz -> 120Hz) restores high refresh cleanly.
  for (let i = 0; i < 120; i++) drs.sample(16.6, false)
  assert.equal(drs.targetHz, 60)
  assert.equal(drs.scale, 1.0)
  for (let i = 0; i < 500; i++) drs.sample(8.3, false)
  assert.equal(drs.targetHz, 120)
  assert.equal(drs.scale, 1.0)
})

test('DRS unlocks 60/90/120/144/165/240Hz on both desktop and mobile, scales down before dropping Hz, and supports live setMaxTargetHz', () => {
  const cases = [
    [16.6, 60],
    [11.1, 90],
    [8.3, 120],
    [6.9, 144],
    [6.0, 165],
    [4.1, 240],
  ]
  for (const coarseMobile of [false, true]) {
    for (const [ms, expectedHz] of cases) {
      const drs = createDrsController({ coarseMobile, maxTargetHz: 240 })
      for (let i = 0; i < 30; i++) drs.sample(ms, false)
      assert.equal(drs.targetHz, expectedHz, `coarseMobile=${coarseMobile} ms=${ms}`)
    }
  }

  // Thermal-aware step-down: at 165Hz (6.06ms), overload at 8.5ms must FIRST
  // step renderScale down to minScale BEFORE stepping down refresh tier.
  const thermal = createDrsController({ coarseMobile: true, maxTargetHz: 240 })
  for (let i = 0; i < 30; i++) thermal.sample(6.0, false)
  assert.equal(thermal.targetHz, 165)

  let sawScaleDownWhile165 = false
  let firstDropHz = null
  for (let i = 0; i < 1200; i++) {
    thermal.sample(8.5, false)
    if (thermal.targetHz === 165 && thermal.scale < 1.0 && thermal.scale > 0.78) {
      sawScaleDownWhile165 = true
    }
    if (firstDropHz === null && thermal.targetHz < 165) {
      assert.ok(thermal.scale <= 0.80, `dropped Hz prematurely at scale=${thermal.scale}`)
      firstDropHz = thermal.targetHz
    }
  }
  assert.equal(sawScaleDownWhile165, true)
  assert.equal(firstDropHz, 144)
  // After stepping 165 -> 144 -> 120, 8.5ms fits comfortably inside 120Hz budget.
  assert.equal(thermal.targetHz, 120)

  // Live setMaxTargetHz caps immediately and re-unlocks when raised.
  assert.equal(thermal.setMaxTargetHz(60), true)
  assert.equal(thermal.targetHz, 60)
  assert.equal(thermal.maxTargetHz, 60)
  for (let i = 0; i < 30; i++) thermal.sample(6.9, false)
  assert.equal(thermal.targetHz, 60)
  assert.equal(thermal.setMaxTargetHz(144), true)
  thermal.reset(1.0)
  for (let i = 0; i < 30; i++) thermal.sample(4.1, false)
  assert.equal(thermal.targetHz, 144)
})

test('gpu pacer strictly gates mid-flight uploads: 1 per 4 frames, prevFrame < 20ms, zero shadow/mirror collision', () => {
  const ctx = makeRenderer()
  const pacer = createGpuPacer(ctx.renderer)
  pacer.enqueueTexture({ id: 'a', image: {} }, 2, 1)
  pacer.enqueueTexture({ id: 'b', image: {} }, 2, 2)
  pacer.enqueueTexture({ id: 'c', image: {} }, 2, 3)

  // 1. prevFrameMs >= 20ms blocks mid-flight upload completely
  for (let i = 0; i < 8; i++) {
    pacer.beginFrame(20.0)
    assert.equal(pacer.pumpUploads(false), false)
  }
  assert.deepEqual(ctx.uploaded, [])

  // 2. Shadow map update on current frame (either shadowMap.needsUpdate OR markShadowUpdate()) blocks mid-flight upload
  ctx.renderer.shadowMap.needsUpdate = true
  pacer.beginFrame(14.0)
  assert.equal(pacer.pumpUploads(false), false)
  ctx.renderer.shadowMap.needsUpdate = false

  pacer.beginFrame(14.0)
  pacer.markShadowUpdate()
  assert.equal(pacer.pumpUploads(false), false)
  assert.deepEqual(ctx.uploaded, [])

  // 3. Clean frame (< 20ms, no shadow, no mirror) uploads 'a', then enforces 4-frame cooldown
  pacer.beginFrame(19.5)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['a'])

  // Next 3 frames must stay blocked even at 8.3ms
  for (let i = 0; i < 3; i++) {
    pacer.beginFrame(8.3)
    assert.equal(pacer.pumpUploads(false), false)
  }
  // 4th frame after 'a' uploads 'b'
  pacer.beginFrame(8.3)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['a', 'b'])

  // Menu (Hangar) still allows 2-frame cadence even on >20ms Hangar 30fps throttle
  pacer.beginFrame(33.3)
  assert.equal(pacer.pumpUploads(true), false)
  pacer.beginFrame(33.3)
  assert.equal(pacer.pumpUploads(true), true)
  assert.deepEqual(ctx.uploaded, ['a', 'b', 'c'])
})

test('gpu pacer starvation escape prevents District 16 deadlock at 44-50 FPS (20-31ms) while still blocking >=32ms hitches & shadow/mirror', () => {
  const ctx = makeRenderer()
  const pacer = createGpuPacer(ctx.renderer)
  pacer.enqueueTexture({ id: 'd16-base', image: {} }, 2, 16)
  pacer.enqueueTexture({ id: 'd16-detail', image: {} }, 3, 16)

  // First 11 frames at 22ms (45 FPS) stay gated by normal <20ms rule
  for (let i = 0; i < 11; i++) {
    pacer.beginFrame(22.0)
    assert.equal(pacer.pumpUploads(false), false)
  }
  assert.deepEqual(ctx.uploaded, [])

  // Frame 12: shadow or mirror collision STILL blocks even during starvation escape
  ctx.renderer.shadowMap.needsUpdate = true
  pacer.beginFrame(22.0)
  assert.equal(pacer.pumpUploads(false), false)
  ctx.renderer.shadowMap.needsUpdate = false

  // >=32ms hitch STILL blocks even after >=12 queued frames
  pacer.beginFrame(32.0)
  assert.equal(pacer.pumpUploads(false), false)
  assert.deepEqual(ctx.uploaded, [])

  // Clean 22ms frame (>=12 queued frames, <32ms, no shadow/mirror) allows 1 upload
  pacer.beginFrame(22.0)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['d16-base'])

  // Next 11 frames at 22ms stay paced (no back-to-back burst), 12th frame uploads detail
  for (let i = 0; i < 11; i++) {
    pacer.beginFrame(22.0)
    assert.equal(pacer.pumpUploads(false), false)
  }
  pacer.beginFrame(22.0)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['d16-base', 'd16-detail'])
})

test('gpu pacer ignores sticky WebGPURenderer shadowMap.needsUpdate while still blocking explicit markShadowUpdate frames', () => {
  const ctx = makeRenderer()
  ctx.renderer.isWebGPURenderer = true
  ctx.renderer.shadowMap.needsUpdate = true // Three.js WebGPURenderer never clears this flag
  const pacer = createGpuPacer(ctx.renderer)
  pacer.enqueueTexture({ id: 'wg-d16', image: {} }, 2, 16)

  // On an actual shadow frame (marked via markShadowUpdate), upload is blocked
  pacer.beginFrame(14.0)
  pacer.markShadowUpdate()
  assert.equal(pacer.pumpUploads(false), false)
  assert.deepEqual(ctx.uploaded, [])

  // Next non-shadow frame MUST upload even if shadowMap.needsUpdate stayed true on WebGPURenderer
  pacer.beginFrame(14.0)
  assert.equal(pacer.pumpUploads(false), true)
  assert.deepEqual(ctx.uploaded, ['wg-d16'])
})

test('gpu pacer drains queued district uploads under continuous q=2 moving shadows + mirror slot claims at 16.6ms', () => {
  const ctx = makeRenderer()
  ctx.renderer.isWebGPURenderer = true
  ctx.renderer.shadowMap.needsUpdate = true
  const pacer = createGpuPacer(ctx.renderer)
  pacer.enqueueTexture({ id: 'd17-base', image: {} }, 10, 17)
  pacer.enqueueTexture({ id: 'd19-base', image: {} }, 10, 19)
  pacer.enqueueTexture({ id: 'd17-detail', image: {} }, 11, 17)

  let mirrorGranted = 0
  let mirrorYielded = 0
  for (let f = 0; f < 36; f++) {
    pacer.beginFrame(16.6)
    pacer.markShadowUpdate()
    if (pacer.claimMirrorSlot()) mirrorGranted++
    else mirrorYielded++
    pacer.pumpUploads(false)
  }

  assert.deepEqual(ctx.uploaded, ['d17-base', 'd19-base', 'd17-detail'], 'all queued district uploads must drain despite continuous shadows & mirrors')
  assert.equal(pacer.pendingCount(), 0)
  assert.ok(mirrorGranted >= 15, `mirror must continue running most frames (got ${mirrorGranted})`)
  assert.ok(mirrorYielded >= 3, `mirror must yield for queued uploads (got ${mirrorYielded})`)
})
