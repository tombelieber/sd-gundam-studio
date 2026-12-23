import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import {
  clearTslRuntime,
  createArenaRenderer,
  detectEnginePreference,
  ensureTslRuntime,
  isActiveWebGPU,
  isWebGPURenderer,
  setTslRuntime
} from './renderer-backend.mjs'
import {
  bindUniformProxy,
  createNodeMaterial,
  makeAdditiveNodeMat,
  makePremulNodeMat,
  safeUniform,
  tslBand,
  tslNoise2,
  tslNoise3,
  tslSdBox2,
  tslSrgbToLin,
  uniformValue
} from './tsl-helpers.mjs'
import { lens } from './lens.mjs'
import { MAX_GLASS_REGIONS, lensTSL } from './lens-tsl.mjs'
import { PARTICLE_KIND, createComputeFx } from './compute-fx.mjs'
import { enamel, suit } from './model.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { plume } from './fx-afterburn.mjs'
import { brush } from './fx-brush.mjs'
import { flight } from './fx-flight.mjs'
import { matter } from './fx-matter.mjs'
import { swipeRibbon } from './saber-sweep.mjs'
import { finishes } from './cockpit-coating.mjs'
import { glazing } from './cockpit-glass.mjs'
import { gripShade } from './grip-shade.mjs'
import { markPanels } from './panel-paint.mjs'
import { contact } from './contact.mjs'

// Bundle extensionless Studio modules (`armament-optics.mjs`, `photons.js`) the same way Vite/esbuild does.
function loadBundled(relPath) {
  const entry = import.meta.resolve(relPath)
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        format: 'esm',
        write: false,
        external: ['three', 'three/webgpu', 'three/tsl', 'three/addons/*'],
        target: 'es2022'
      })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    }
  })
  return import(entry).finally(() => hook.deregister())
}

const { armamentOptics } = await loadBundled('./armament-optics.mjs')
const { radiators, radiatorBatch } = await loadBundled('../photons.js')

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function makeMockWebGPURenderer(w = 1280, h = 720) {
  const computeCalls = []
  return {
    computeCalls,
    isWebGPURenderer: true,
    backend: { isWebGPUBackend: true },
    domElement: { width: w, height: h },
    debug: { checkShaderErrors: true },
    shadowMap: { autoUpdate: true },
    toneMapping: WebGPU.ACESFilmicToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    userData: {},
    render() {},
    compute(node) { computeCalls.push(node) },
    setSize() {},
    dispose() {}
  }
}

function makeMinimalSuitAsset() {
  const links = [
    ['ZGMF-X20A', -1],
    ['Guard.L', 0],
    ['Halo.L', 1],
    ['Guard.R', 0],
    ['Halo.R', 3]
  ]
  const rest = links.map(() => ({ p: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3(1, 1, 1) }))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  geo.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3))
  geo.setAttribute('finish', new T.Float32BufferAttribute([0, 0.5, 0, 0, 0.5, 0, 0, 0.5, 0], 3))
  geo.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  return {
    links,
    top: 3.424,
    bottom: -4.791,
    hasFinish: true,
    lod: [geo, geo, geo, geo],
    poses: { rest, bind: rest },
    motion: {}
  }
}

function assertNoLegacyGLSLMaterials(scene, label) {
  const offenders = []
  scene.traverse(obj => {
    if (!obj.material) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (!m) continue
      if (m.isShaderMaterial || m.isRawShaderMaterial || m instanceof T.ShaderMaterial || m instanceof T.RawShaderMaterial) {
        offenders.push(`${obj.name || obj.type}: ${m.type}`)
      }
      if (!m.isNodeMaterial) {
        offenders.push(`${obj.name || obj.type}: expected NodeMaterial, got ${m.type}`)
      }
    }
  })
  assert.deepEqual(offenders, [], `${label} emitted non-TSL materials: ${offenders.join(', ')}`)
}

test('detectEnginePreference parses ?engine=webgpu, ?engine=webgl2, and defaults to auto', () => {
  assert.equal(detectEnginePreference('?engine=webgpu'), 'webgpu')
  assert.equal(detectEnginePreference('https://example.test/arena?foo=1&engine=WebGPU'), 'webgpu')
  assert.equal(detectEnginePreference('?engine=webgl2'), 'webgl2')
  assert.equal(detectEnginePreference('?engine=webgl'), 'webgl2')
  assert.equal(detectEnginePreference('?foo=bar'), 'auto')
  assert.equal(detectEnginePreference(''), 'auto')
})

test('createArenaRenderer activates WebGPU cleanly and falls back seamlessly to WebGL2', async () => {
  clearTslRuntime()
  const canvas = { getContext: () => ({ getContextAttributes: () => ({ desynchronized: false }) }) }

  // 1. WebGPU path with injected renderer class + real Three.js 0.185.1 TSL runtime
  let inited = false
  class FakeWebGPU {
    constructor(opts) {
      this.opts = opts
      this.isWebGPURenderer = true
      this.backend = { isWebGPUBackend: true }
      this.debug = { checkShaderErrors: true }
      this.shadowMap = { autoUpdate: true }
      this.userData = {}
    }
    async init() { inited = true }
    dispose() {}
  }
  const gpuRes = await createArenaRenderer(canvas, {
    preference: 'webgpu',
    skipAdapterProbe: true,
    tslRuntime: REAL_RUNTIME,
    webgpuRenderer: FakeWebGPU
  })
  assert.equal(inited, true)
  assert.equal(gpuRes.backend, 'webgpu')
  assert.equal(gpuRes.isWebGPU, true)
  assert.equal(gpuRes.degraded, false)
  assert.equal(gpuRes.renderer.debug.checkShaderErrors, false)
  assert.equal(gpuRes.renderer.toneMapping, WebGPU.ACESFilmicToneMapping)
  assert.equal(isWebGPURenderer(gpuRes.renderer), true)
  assert.equal(isActiveWebGPU(), true)
  assert.equal(globalThis.__ARENA_WEBGPU_RUNTIME__, REAL_RUNTIME)
  gpuRes.dispose()
  assert.equal(isActiveWebGPU(), false)
  assert.equal(globalThis.__ARENA_WEBGPU_RUNTIME__, null)

  // 2. Fallback to WebGL2 when WebGPU adapter is unavailable
  class FakeGL {
    constructor(opts) { this.opts = opts; this.debug = { checkShaderErrors: true }; this.shadowMap = {}; this.userData = {} }
    dispose() {}
  }
  const glRes = await createArenaRenderer(canvas, {
    preference: 'webgpu',
    webglRenderer: FakeGL
  })
  assert.equal(glRes.backend, 'webgl2')
  assert.equal(glRes.isWebGPU, false)
  assert.equal(glRes.degraded, true)
  assert.equal(isActiveWebGPU(), false)
  glRes.dispose()

  // 3. Explicit webgl2 skips WebGPU completely
  const explicitGl = await createArenaRenderer(canvas, {
    preference: 'webgl2',
    webglRenderer: FakeGL
  })
  assert.equal(explicitGl.backend, 'webgl2')
  assert.equal(explicitGl.isWebGPU, false)
  assert.equal(explicitGl.degraded, false)
  explicitGl.dispose()
  clearTslRuntime()
})

test('ensureTslRuntime loads real Three.js 0.185.1 WebGPU + TSL + BloomNode lazily', async () => {
  clearTslRuntime()
  const rt = await ensureTslRuntime()
  assert.equal(typeof rt.WebGPU.WebGPURenderer, 'function')
  assert.equal(typeof rt.WebGPU.PostProcessing, 'function')
  assert.equal(typeof rt.TSL.Fn, 'function')
  assert.equal(typeof rt.TSL.instancedArray, 'function')
  assert.equal(typeof rt.bloom, 'function')
  clearTslRuntime()
})

test('tsl-helpers build valid Three.js 0.185.1 nodes and mirror uniform values', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const scalar = { value: 0.25 }
    const uNode = uniformValue(scalar)
    scalar.value = 0.75
    assert.equal(uNode.value, 0.75)
    assert.equal(safeUniform(new WebGPU.Vector3(1, 2, 3)).isUniformNode, true)

    const mat = createNodeMaterial('standard')
    const addMat = makeAdditiveNodeMat()
    const preMat = makePremulNodeMat()
    assert.equal(mat.isNodeMaterial, true)
    assert.equal(addMat.blendDst, WebGPU.OneFactor)
    assert.equal(preMat.blendDst, WebGPU.OneMinusSrcAlphaFactor)
    bindUniformProxy(mat, { gain: uNode })
    assert.equal(mat.uniforms.gain.value, 0.75)

    assert.equal(tslNoise2(TSL.vec2(1, 2)).isNode, true)
    assert.equal(tslNoise3(TSL.vec3(1, 2, 3)).isNode, true)
    assert.equal(tslBand(TSL.float(0.1), TSL.float(0.2), TSL.float(0.01)).isNode, true)
    assert.equal(tslSdBox2(TSL.vec2(0, 0), TSL.vec2(1, 1), 0.1).isNode, true)
    assert.equal(tslSrgbToLin(TSL.vec3(0.5, 0.5, 0.5)).isNode, true)
  } finally {
    restore()
  }
})

test('lens-tsl delegates from lens(), builds single-pass ACES + Liquid Glass region graph without target churn', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const mockRenderer = makeMockWebGPURenderer(1920, 1080)
    const optics = lens(mockRenderer, { keepHdrOnDrop: true })
    assert.equal(optics.isTSL, true)

    // Tuple + object formats, capped cleanly at MAX_GLASS_REGIONS (16)
    const many = Array.from({ length: 20 }, (_, i) => [i * 0.04, 0.05, 0.12, 0.06, 0.02, 0.1, 0.2, 0.35, 0.48])
    const count = optics.setGlassRegions(many)
    assert.equal(count, MAX_GLASS_REGIONS)
    assert.equal(optics.glassCount, 16)
    const ref0 = optics.glassRegions.rects[0]
    assert.equal(ref0.x, 0)
    assert.equal(ref0.z, 0.12)
    assert.equal(ref0.w, 0.06)

    // In-place update reuses Vector4 pool
    optics.setGlassRegions([{ x: 0.1, y: 0.2, w: 0.3, h: 0.08, radius: 0.03, tintR: 0.2, tintG: 0.3, tintB: 0.4, alpha: 0.55 }])
    assert.equal(optics.glassCount, 1)
    assert.equal(optics.glassRegions.rects[0], ref0)
    assert.ok(Math.abs(ref0.x - 0.1) < 1e-6)

    optics.resize(2)
    optics.setRenderScale(0.75)
    assert.equal(optics.renderScale, 0.75)
    optics.setRenderScale(0.2)
    assert.equal(optics.renderScale, 0.65)
    optics.setRenderScale(1.4)
    assert.equal(optics.renderScale, 1)

    // Verify lensTSL can construct full PostProcessing node graph directly
    const direct = lensTSL(mockRenderer)
    direct.resize(2)
    const scene = new WebGPU.Scene()
    const camera = new WebGPU.PerspectiveCamera(50, 16 / 9, 0.14, 3500)
    const origRender = WebGPU.RenderPipeline.prototype.render
    let pipelineRendered = 0
    WebGPU.RenderPipeline.prototype.render = function () { pipelineRendered++ }
    try {
      direct.render(scene, camera, 0, { sun: new WebGPU.Vector3(0.4, 0.7, -0.5), night: 0.2, cloud: 0 }, null, new WebGPU.Vector3(0, 0, 0), true)
    } finally {
      WebGPU.RenderPipeline.prototype.render = origRender
    }
    assert.equal(pipelineRendered, 1)
    assert.equal(direct.postProcessing.outputColorTransform, false)
    assert.equal(direct.outputNode.isNode, true)
    direct.recover()
    optics.dispose()
  } finally {
    restore()
  }
})

test('compute-fx creates genuine WebGPU compute shaders, rings bursts via partial updates, and no-ops on WebGL2', () => {
  // WebGL2 no-op
  clearTslRuntime()
  const scene = new T.Scene()
  const glFx = createComputeFx(scene)
  assert.equal(glFx.active, false)
  assert.equal(glFx.computeNode, null)
  assert.equal(glFx.spawnBurst(0, 1, 0, 0, 2, 0, 32, PARTICLE_KIND.SPARK), 0)
  glFx.update(null, 0.016)
  glFx.dispose()

  // WebGPU active
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const gpuRenderer = makeMockWebGPURenderer()
    const desktopFx = createComputeFx(scene, { renderer: gpuRenderer, coarseMobile: false })
    assert.equal(desktopFx.active, true)
    assert.equal(desktopFx.capacity, 8192)
    assert.equal(desktopFx.activeLimit, 8192)
    assert.equal(desktopFx.computeNode.isComputeNode, true)
    assert.equal(desktopFx.mesh.material.isNodeMaterial, true)
    assert.equal(desktopFx.buffers.posLife.isStorageBufferNode || Boolean(desktopFx.buffers.posLife.value?.isStorageInstancedBufferAttribute), true)

    const spawned = desktopFx.spawnBurst(1, 2, 3, 0, 4, 0, 24, PARTICLE_KIND.EMBER)
    assert.equal(spawned, 24)
    assert.equal(desktopFx.pendingSpawns, 24)
    desktopFx.update(gpuRenderer, 0.016)
    assert.equal(desktopFx.pendingSpawns, 0)
    assert.equal(gpuRenderer.computeCalls.length, 1)
    assert.equal(gpuRenderer.computeCalls[0], desktopFx.computeNode)

    desktopFx.setQuality(0, true)
    assert.equal(desktopFx.activeLimit, 512)
    desktopFx.clear()
    desktopFx.dispose()

    const mobileFx = createComputeFx(scene, { renderer: gpuRenderer, coarseMobile: true })
    assert.equal(mobileFx.capacity, 2048)
    mobileFx.dispose()
  } finally {
    restore()
  }
})

test('ZERO ShaderMaterial, RawShaderMaterial, or onBeforeCompile emitted across ALL owned modules when WebGPU is active', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const scene = new T.Scene()
    const cam = new T.PerspectiveCamera(45, 16 / 9, 0.14, 3500)
    cam.position.set(0, 5, 15)
    cam.updateMatrixWorld(true)

    // 1. model.mjs + stage/iris.js + armament-optics-coat.mjs + grip-shade.mjs + panel-paint.mjs
    const m0 = enamel(false, false)
    const m1 = enamel(true, false)
    const m2 = enamel(false, true)
    for (const m of [m0, m1, m2]) {
      assert.equal(m.isNodeMaterial, true)
      assert.equal(m.isShaderMaterial, undefined)
      assert.equal(typeof m.onBeforeCompile, 'function') // default Three stub, NOT custom
      assert.equal(m.emissiveNode.isNode, true)
    }
    const asset = makeMinimalSuitAsset()
    const heroRig = suit(asset, false)
    assert.equal(heroRig.mat.isNodeMaterial, true)
    const haloL = heroRig.byName['Halo.L'].getObjectByName('Optical layer')
    assert.ok(haloL)
    assert.equal(haloL.material.isNodeMaterial, true)
    assert.equal(haloL.material.userData.isIrisTSL, true)
    assert.equal(haloL.geometry.parameters.width, 2.84)
    assert.equal(haloL.geometry.parameters.height, 4.79)
    assert.equal(haloL.material.side, T.DoubleSide)
    scene.add(heroRig.root)

    // Attach armament coat lights, grip shade, panel paint — verify zero legacy GLSL hooks
    const origCompile = m2.onBeforeCompile
    coatLights(m2, {
      lightCount: { value: 0 },
      strength: { value: 0.5 },
      scale: { value: 0.392 },
      pulseLight: { value: [new WebGPU.Vector4(), new WebGPU.Vector4()] },
      lightPoint: { value: Array.from({ length: 10 }, () => new WebGPU.Vector4()) },
      lightColor: { value: Array.from({ length: 10 }, () => new WebGPU.Vector4()) }
    })
    const grip = gripShade(m2)
    grip.hold('L', new T.Matrix4(), 0.99)
    markPanels(m2)
    assert.equal(m2.onBeforeCompile, origCompile, 'TSL coatLights/gripShade/markPanels must never wrap onBeforeCompile')
    m2.userData.ammo.value = 6
    m2.userData.panelWet.value = 0.5

    // 2. armament-optics.mjs (covers lightRig, spectrum, calligraphy, rigOptics, radiatorBatch, edgeOptics, railOptics, pulseArt, ribbons, swipeRibbon)
    const optics = armamentOptics(scene, () => null)
    optics.setQuality(2, false)

    // 3. fx-afterburn, fx-brush, fx-flight, fx-matter, saber-sweep, contact
    const exhaust = plume(T, scene)
    const strokes = brush(scene)
    const move = flight(scene, strokes, () => null)
    const debris = matter(scene)
    const sweep = swipeRibbon(T, scene)
    const decals = contact(scene)

    // 4. cockpit-coating + cockpit-glass
    const ckU = {
      detail: { value: 2 }, compact: { value: false }, photo: { value: false }, vision: { value: false },
      sun: { value: new T.Vector3(0, 1, 0) }, sunLight: { value: new T.Color(1, 1, 1) },
      ambient: { value: new T.Color(0.3, 0.35, 0.45) }, port: { value: new T.Vector3() },
      starboard: { value: new T.Vector3() }, worldFromView: { value: new T.Matrix3() },
      effects: { value: new T.Vector4() }, climate: { value: new T.Vector4() },
      flash: { value: new T.Vector4() }, activation: { value: new T.Vector4() },
      flightCourse: { value: new T.Vector4(0, 0, -2, 0) }, arms: { value: new T.Vector2() },
      resolution: { value: new T.Vector2(1280, 720) }, flow: { value: new T.Vector4() },
      blips: { value: Array.from({ length: 5 }, () => new T.Vector4()) }
    }
    const ckMat = finishes(ckU)
    assert.equal(ckMat.isNodeMaterial, true)
    const glass = glazing(ckU)
    scene.add(glass.visor, glass.rain)

    // 5. photons.js standalone radiators + radiatorBatch
    const radGroup = new T.Group()
    const singleWings = [{ name: 'Veil0.L', side: 1, i: 0, veil: new T.Object3D() }]
    radGroup.add(singleWings[0].veil)
    radiators(singleWings, cam)
    const batch = radiatorBatch([{ name: 'Veil0.L', side: 1, i: 0 }], cam, { includeParticles: true })
    for (const bm of batch.meshes) radGroup.add(bm)
    scene.add(radGroup)

    // Audit EVERY mesh & material in the entire WebGPU scene!
    assertNoLegacyGLSLMaterials(scene, 'WebGPU full module scene')

    // Smoke-exercise cleanup
    glass.dispose()
    ckMat.dispose()
    sweep.dispose()
    debris.dispose()
    move.dispose()
    strokes.dispose()
    exhaust.dispose()
    optics.dispose()
    heroRig.dispose()
    m0.dispose(); m1.dispose(); m2.dispose()
    void decals
  } finally {
    restore()
  }
})

test('Item 2/3/4: pack.mjs preloads WebGPU/TSL/airspace chunks, airspace starts Wave-1 fetches in parallel & enables WebGPU CPU release + sliced compileAsync', async () => {
  const fs = await import('node:fs')
  const { collectStartupPreloadKeys } = await import('./pack.mjs')

  const mockOutputs = {
    'out/boot.js': { entryPoint: 'arena/boot.mjs', imports: [{ kind: 'dynamic-import', path: 'out/main.js' }] },
    'out/main.js': { entryPoint: 'arena/main.mjs', imports: [{ kind: 'import-statement', path: 'out/shared.js' }, { kind: 'dynamic-import', path: 'out/airspace.js' }, { kind: 'dynamic-import', path: 'out/release-notes.js' }] },
    'out/shared.js': { imports: [] },
    'out/airspace.js': { entryPoint: 'arena/airspace.mjs', imports: [{ kind: 'import-statement', path: 'out/backend.js' }] },
    'out/armament.js': { entryPoint: 'arena/armament-optics.mjs', imports: [{ kind: 'import-statement', path: 'out/optics-core.js' }] },
    'out/optics-core.js': { imports: [] },
    'out/backend.js': { imports: [{ kind: 'dynamic-import', path: 'out/three.webgpu.js' }, { kind: 'dynamic-import', path: 'out/three.tsl.js' }, { kind: 'dynamic-import', path: 'out/bloom.js' }] },
    'out/three.webgpu.js': { entryPoint: 'node_modules/three/build/three.webgpu.js', imports: [{ kind: 'import-statement', path: 'out/webgpu-core.js' }] },
    'out/webgpu-core.js': { imports: [] },
    'out/three.tsl.js': { entryPoint: 'node_modules/three/build/three.tsl.js', imports: [{ kind: 'import-statement', path: 'out/tsl-core.js' }] },
    'out/tsl-core.js': { imports: [] },
    'out/bloom.js': { entryPoint: 'node_modules/three/examples/jsm/tsl/display/BloomNode.js', imports: [] },
    'out/release-notes.js': { entryPoint: 'arena/release-notes.mjs', imports: [] },
    'out/locale-ja.js': { entryPoint: 'arena/locale-dict-ja.mjs', imports: [] },
    'out/gpu-hud.js': { entryPoint: 'arena/gpu-hud.mjs', imports: [] },
  }
  const preloads = collectStartupPreloadKeys(mockOutputs, 'out/boot.js', 'out/main.js')
  for (const key of [
    'out/boot.js', 'out/main.js', 'out/shared.js',
    'out/airspace.js', 'out/armament.js', 'out/optics-core.js', 'out/backend.js',
    'out/three.webgpu.js', 'out/webgpu-core.js', 'out/three.tsl.js', 'out/tsl-core.js', 'out/bloom.js',
  ]) {
    assert.equal(preloads.has(key), true, `expected ${key} in modulepreload`)
  }
  for (const lazyKey of ['out/release-notes.js', 'out/locale-ja.js', 'out/gpu-hud.js']) {
    assert.equal(preloads.has(lazyKey), false, `${lazyKey} must stay lazy`)
  }

  // Verify Wave-1 parallel asset fetches start BEFORE await createArenaRenderer(...)
  const airSrc = fs.readFileSync(new URL('./airspace.mjs', import.meta.url), 'utf8')
  const rendererCallIdx = airSrc.indexOf('await createArenaRenderer(')
  const rig0FetchIdx = airSrc.indexOf('readRig(rig0Url')
  const skyKtx2Idx = airSrc.indexOf('startKtx2Prefetch(paths.ktx2.sky)')
  const paveKtx2Idx = airSrc.indexOf('startKtx2Prefetch(paths.ktx2.pavement)')
  assert.ok(rendererCallIdx > 0 && rig0FetchIdx > 0 && rig0FetchIdx < rendererCallIdx, 'rig0 fetch must start before await createArenaRenderer()')
  assert.ok(skyKtx2Idx > 0 && skyKtx2Idx < rendererCallIdx, 'sky ktx2 prefetch must start before await createArenaRenderer()')
  assert.ok(paveKtx2Idx > 0 && paveKtx2Idx < rendererCallIdx, 'pavement ktx2 prefetch must start before await createArenaRenderer()')

  // Verify WebGPU runs releaseStaticSceneCpuMemory (no !isWebGPU skip) + macrotask-yielded compileAsync slices + shadow pacer mark
  assert.doesNotMatch(airSrc, /if\s*\(\s*!isWebGPU\s*\)\s*\{\s*releaseStaticSceneCpuMemory/)
  assert.match(airSrc, /releaseStaticSceneCpuMemory\(scene,\{releaseHiddenStatic:coarseMobile&&q<=1,renderer\}\)/)
  assert.match(airSrc, /renderer\.compileAsync\(obj,camera,scene\)/)
  assert.match(airSrc, /await macroYield\(\)/)
  assert.match(airSrc, /pacer\.markShadowUpdate\?\.\(\)/)

  // Verify renderer-backend overlaps ensureTslRuntime() with probeWebGPUAdapter()
  const backendSrc = fs.readFileSync(new URL('./renderer-backend.mjs', import.meta.url), 'utf8')
  assert.ok(
    backendSrc.indexOf('ensureTslRuntime()') < backendSrc.indexOf('await probeWebGPUAdapter('),
    'renderer-backend must start ensureTslRuntime() before awaiting probeWebGPUAdapter()'
  )
})
