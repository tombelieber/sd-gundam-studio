import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuPacer } from './gpu-pacer.mjs'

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
