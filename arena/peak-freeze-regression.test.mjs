import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import { terrain } from './terrain.mjs'
import { applyMobileSceneLod, releaseStaticSceneCpuMemory, sealDisposedMesh } from './texture-memory.mjs'
import { limitDistrictDraw } from './survey-range.mjs'
import { pageSize } from './survey-pages.mjs'
import { canopyMesh } from './terrain-canopy.mjs'

// armament-optics pulls Studio .js shaders that only resolve once bundled (same as prepare-programs.test).
async function loadBundled(spec) {
  const entry = new URL(spec, import.meta.url).href
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({ entryPoints: [fileURLToPath(entry)], bundle: true, format: 'esm', write: false, external: ['three', 'three/webgpu', 'three/tsl', 'three/addons/*'], target: 'es2022' })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    },
  })
  return import(entry).finally(() => hook.deregister())
}
await loadBundled('./armament-optics.mjs')
const { prepareHiddenSceneForCompile } = await import('./airspace.mjs')

// v1.32 prod freeze (iPhone Safari, online PvP, flying to Victoria Peak): coarse-mobile boot hid
// 'Jointed volcanic outcrops' and released its CPU arrays before any GPU upload. A later
// terrain.setQuality() set cliffs.visible = true, applyMobileSceneLod() skipped disposed meshes,
// and District 17's surveyPeak() widened the drawRange to 120,231 indices over a 0-byte index
// buffer -> drawIndexed GPUValidationError every frame -> frozen / pitch-black 3D canvas.

const emptyArrays = obj => {
  const geo = obj.geometry
  if (!geo) return false
  for (const key in geo.attributes) {
    const a = geo.attributes[key]
    const target = a?.isInterleavedBufferAttribute ? a.data : a
    if (target?.array && target.array.length === 0) return true
  }
  return Boolean(geo.index?.array && geo.index.array.length === 0)
}

function renderablesWithReleasedArrays(scene) {
  const out = []
  scene.traverseVisible(obj => {
    if (!(obj.isMesh || obj.isPoints || obj.isLine)) return
    if (emptyArrays(obj)) out.push(obj.name || obj.type)
  })
  return out
}

test('coarse-mobile released meshes stay sealed through quality swaps, Peak entry and prewarm walks', () => {
  const scene = new T.Scene()
  const relief = terrain(scene, null, { coarseMobile: true })
  relief.setQuality(1)
  applyMobileSceneLod(scene, true, 1)
  const { hiddenReleased } = releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic: true })
  assert.ok(hiddenReleased > 0, 'boot must release hidden mobile buffers for this regression to be meaningful')

  const cliffs = scene.getObjectByName('Jointed volcanic outcrops')
  assert.ok(cliffs?.userData.mobileDisposed, 'outcrops are released on coarse mobile q<=1')

  // Exact prod sequence: auto-quality set(q) -> terrain.setQuality -> applyMobileSceneLod, then Peak.
  for (const q of [1, 2, 1, 0, 1]) {
    relief.setQuality(q)
    applyMobileSceneLod(scene, true, q)
  }
  relief.surveyPeak(true, 17)
  cliffs.visible = true
  assert.equal(cliffs.visible, false, 'a released mesh can never be re-shown')
  assert.deepEqual(renderablesWithReleasedArrays(scene), [])

  // Hangar / flight prewarm must not expose released meshes to compileAsync either.
  const restore = prepareHiddenSceneForCompile(scene)
  try {
    assert.deepEqual(renderablesWithReleasedArrays(scene), [])
  } finally {
    restore()
  }
  relief.surveyPeak(false, 17)
  assert.deepEqual(renderablesWithReleasedArrays(scene), [])
  relief.dispose()
})

test('sealDisposedMesh is idempotent and pins an empty draw range', () => {
  const mesh = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial())
  mesh.geometry.setIndex(new T.BufferAttribute(new Uint16Array(0), 1))
  sealDisposedMesh(mesh)
  sealDisposedMesh(mesh)
  mesh.visible = true
  assert.equal(mesh.visible, false)
  assert.equal(mesh.geometry.drawRange.count, 0)
  assert.equal(mesh.userData.mobileDisposed, true)
})

test('limitDistrictDraw keeps an off-screen district range inside its index buffer', () => {
  const pages = new Uint16Array([
    0, 0, 0, 20000, 20000, 20000,
    20000, 0, 0, 40000, 20000, 20000,
    40000, 0, 0, 65535, 20000, 20000,
  ])
  const g = new T.BufferGeometry()
  const indexCount = pageSize * 2 + 300 // last page is partial
  g.setIndex(new T.BufferAttribute(new Uint32Array(indexCount), 1))
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(9), 3))
  g.userData.surveyPages = pages
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial())
  mesh.updateMatrixWorld(true)
  limitDistrictDraw(mesh)
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0.5, 0.15, 5)
  camera.lookAt(0.5, 0.15, 50) // facing away: zero pages visible
  camera.updateMatrixWorld()
  mesh.onBeforeRender(null, null, camera)
  const { start, count } = g.drawRange
  assert.equal(count, 0)
  assert.ok(start + count <= indexCount, `firstIndex ${start} must not exceed ${indexCount}`)
  mesh.onAfterRender()
  camera.lookAt(0.5, 0.15, 0)
  camera.updateMatrixWorld()
  mesh.onBeforeRender(null, null, camera)
  assert.ok(g.drawRange.count > 0)
  assert.ok(g.drawRange.start + g.drawRange.count <= indexCount)
})

test('Upland branches refresh their WebGPU storage mirror on every Peak rebuild', () => {
  const crowns = [], colors = []
  for (let i = 0; i < 160; ++i) {
    crowns.push(-470 + (i % 16) * 6, 45, 300 + Math.floor(i / 16) * 6, 1.2)
    colors.push(0.05, 0.09, 0.03)
  }
  const canopy = canopyMesh(crowns, colors, { horizon: () => 0.1 }, new T.Texture(), { value: new T.Vector4(0.6, 0.7, -0.3, 1) })
  canopy.surveyPeak(true, 17)
  const camera = new T.PerspectiveCamera(54, 0.46, 0.14, 3500)
  camera.position.set(-440, 56, 320)
  camera.lookAt(-430, 45, 340)
  camera.updateMatrixWorld()
  canopy.update(0, camera, {})
  const leaves = canopy.mesh.getObjectByName('Upland branches')
  assert.ok(leaves, 'ridge boughs are created inside the Peak ridge')
  let version = 0
  leaves.userData._wgInstStorage = {
    array: leaves.instanceMatrix.array,
    clearUpdateRanges() {},
    addUpdateRange() {},
    set needsUpdate(v) { if (v) version++ },
  }
  camera.position.set(-430, 56, 330)
  camera.updateMatrixWorld()
  canopy.update(1, camera, {})
  assert.ok(leaves.count > 0)
  assert.ok(version > 0, '_wgInstStorage must be re-uploaded when bough matrices change')
})

test('createArenaRenderer blocks 0-byte GPUBuffer creation and forwards uncapturederror + unexpected device loss', async () => {
  const { createArenaRenderer } = await import('./renderer-backend.mjs')
  const listeners = new Map()
  let resolveLost
  const lostPromise = new Promise(r => { resolveLost = r })
  const seenByteLengths = []
  const backend = {
    isWebGPUBackend: true,
    device: {
      addEventListener(type, fn) { listeners.set(type, fn) },
      lost: lostPromise,
    },
    get() { return {} },
    attributeUtils: {
      createAttribute(attr) {
        const target = attr?.isInterleavedBufferAttribute ? attr.data : attr
        seenByteLengths.push(target.array?.byteLength ?? -1)
      },
    },
  }
  class FakeWebGPURenderer {
    constructor() {
      this.backend = backend
      this.userData = {}
      this.shadowMap = {}
    }
    async init() {}
    dispose() { resolveLost({ reason: 'destroyed', message: 'clean dispose' }) }
  }
  const reported = []
  const res = await createArenaRenderer({}, {
    preference: 'webgpu',
    skipAdapterProbe: true,
    tslRuntime: { WebGPU: { WebGPURenderer: FakeWebGPURenderer, ACESFilmicToneMapping: 4, DataTexture: T.DataTexture }, TSL: {}, bloom: null },
    onGpuError: ev => reported.push(ev),
  })
  const emptyAttr = new T.BufferAttribute(new Uint32Array(0), 1)
  emptyAttr.name = 'emptyIdx'
  backend.attributeUtils.createAttribute(emptyAttr, 28)
  assert.ok(seenByteLengths[0] > 0, '0-byte attribute must be replaced with a non-zero buffer for createAttribute')
  assert.equal(emptyAttr.array.length, 0, 'caller attribute CPU array stays empty')
  assert.equal(res.gpuDiagnostics.zeroSizeBufferAttempts, 1)
  assert.equal(reported[0].kind, 'zero-byte-buffer')

  listeners.get('uncapturederror')({ error: { message: 'drawIndexed invalid' } })
  assert.equal(res.gpuDiagnostics.uncapturedErrors, 1)
  assert.equal(reported[1].kind, 'uncapturederror')

  // Unexpected loss (before dispose) reports device-lost; clean dispose suppresses 'destroyed'.
  const prevLost = resolveLost
  const unexpectedLost = createArenaRenderer({}, {
    preference: 'webgpu',
    skipAdapterProbe: true,
    tslRuntime: { WebGPU: { WebGPURenderer: class { constructor() { this.backend = { isWebGPUBackend: true, device: { addEventListener() {}, lost: Promise.resolve({ reason: 'unknown', message: 'gpu reset' }) }, get: () => ({}), attributeUtils: { createAttribute() {} } }; this.userData = {}; this.shadowMap = {} } async init() {} dispose() {} }, ACESFilmicToneMapping: 4, DataTexture: T.DataTexture }, TSL: {}, bloom: null },
    onGpuError: ev => reported.push(ev),
  })
  await unexpectedLost
  await new Promise(r => setImmediate(r))
  assert.ok(reported.some(e => e.kind === 'device-lost' && e.message.includes('gpu reset')))

  res.dispose()
  prevLost({ reason: 'destroyed', message: 'ignored' })
  await new Promise(r => setImmediate(r))
  assert.equal(res.gpuDiagnostics.deviceLost, '')
})

test('canopyMesh delta-restore (!dirty) updates match a full rebuild byte-for-byte with zero subarray allocations', () => {
  const crowns = [], colors = []
  for (let i = 0; i < 200; ++i) {
    crowns.push(-470 + (i % 20) * 6, 45, 300 + Math.floor(i / 20) * 6, 1.2)
    colors.push(0.05, 0.09, 0.03)
  }
  const make = () => {
    const c = canopyMesh(crowns.slice(), colors.slice(), { horizon: () => 0.1 }, new T.Texture(), { value: new T.Vector4(0.6, 0.7, -0.3, 1) })
    c.surveyPeak(true, 17)
    return c
  }
  const inc = make()
  const full = make()
  const camera = new T.PerspectiveCamera(54, 1.6, 0.14, 3500)
  camera.position.set(-430, 56, 320)
  camera.lookAt(-420, 45, 340)
  camera.updateMatrixWorld()
  inc.update(0, camera, {})
  full.update(0, camera, {})

  const origSubarray = Float32Array.prototype.subarray
  let subarrays = 0
  Float32Array.prototype.subarray = function (...args) { subarrays++; return origSubarray.apply(this, args) }
  try {
    for (let k = 1; k <= 8; k++) {
      camera.position.set(-430 + k * 6.5, 56, 320 + k * 2)
      camera.lookAt(-420, 45, 340)
      camera.updateMatrixWorld()
      inc.update(k, camera, {})
      full.surveyPeak(true, 17) // forces dirty = true full rebuild
      full.update(k, camera, {})
      const n = inc.mesh.geometry.instanceCount
      assert.equal(n, full.mesh.geometry.instanceCount, `step ${k} instanceCount`)
      assert.deepEqual(
        Array.from(inc.mesh.geometry.getAttribute('crown').array.slice(0, n * 4)),
        Array.from(full.mesh.geometry.getAttribute('crown').array.slice(0, n * 4)),
        `step ${k} crown parity`
      )
      assert.deepEqual(
        Array.from(inc.mesh.geometry.getAttribute('color').array.slice(0, n * 3)),
        Array.from(full.mesh.geometry.getAttribute('color').array.slice(0, n * 3)),
        `step ${k} color parity`
      )
      assert.deepEqual(
        Array.from(inc.mesh.geometry.getAttribute('occlusion').array.slice(0, n * 2)),
        Array.from(full.mesh.geometry.getAttribute('occlusion').array.slice(0, n * 2)),
        `step ${k} occlusion parity`
      )
    }
    assert.equal(subarrays, 0)
  } finally {
    Float32Array.prototype.subarray = origSubarray
  }
})
