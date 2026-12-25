import assert from 'node:assert/strict'
import fs from 'node:fs'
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
import { tramCars } from './tram-cars.mjs'
import { closeTrees } from './shore-crown.mjs'
import { formation } from './formation.mjs'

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
  assert.equal(gpuRes.renderer.opts.antialias, false)
  assert.equal(gpuRes.renderer.userData.sceneSamples, 0)
  assert.equal(isWebGPURenderer(gpuRes.renderer), true)
  assert.equal(isActiveWebGPU(), true)
  assert.equal(globalThis.__ARENA_WEBGPU_RUNTIME__, REAL_RUNTIME)
  gpuRes.dispose()
  assert.equal(isActiveWebGPU(), false)
  assert.equal(globalThis.__ARENA_WEBGPU_RUNTIME__, null)

  // 1b. Mobile WebGPU keeps swapchain antialias:false and sceneSamples:0
  const mobGpuRes = await createArenaRenderer(canvas, {
    preference: 'webgpu',
    coarseMobile: true,
    skipAdapterProbe: true,
    tslRuntime: REAL_RUNTIME,
    webgpuRenderer: FakeWebGPU
  })
  assert.equal(mobGpuRes.renderer.opts.antialias, false)
  assert.equal(mobGpuRes.renderer.userData.sceneSamples, 0)
  mobGpuRes.dispose()

  // 1c. Three.js r185 renderer._attributes version-gating stops DynamicDrawUsage & InterleavedBuffer redundant writeBuffers
  let createCalls = 0
  let updateCalls = 0
  class FakeVersionedWebGPU {
    constructor(opts) {
      this.opts = opts
      this.isWebGPURenderer = true
      const backendMap = new WeakMap()
      this.backend = {
        isWebGPUBackend: true,
        get(obj) {
          if (!backendMap.has(obj)) backendMap.set(obj, {})
          return backendMap.get(obj)
        },
        createAttribute(attr) {
          const ba = attr.isInterleavedBufferAttribute ? attr.data : attr
          const bd = this.get(ba)
          if (!bd.buffer) { bd.buffer = {}; createCalls++ }
        },
        updateAttribute() { updateCalls++ },
      }
      this.debug = { checkShaderErrors: true }
      this.shadowMap = { autoUpdate: true }
      this.userData = {}
      this._attributes = null
    }
    async init() {
      const attrMap = new WeakMap()
      const backend = this.backend
      this._attributes = {
        backend,
        get(obj) {
          if (!attrMap.has(obj)) attrMap.set(obj, {})
          return attrMap.get(obj)
        },
        _getBufferAttribute(attr) {
          return attr.isInterleavedBufferAttribute ? attr.data : attr
        },
        update(attribute) {
          const data = this.get(attribute)
          const ba = this._getBufferAttribute(attribute)
          if (data.version === undefined) {
            this.backend.createAttribute(attribute)
            data.version = ba.version
          } else if (data.version < ba.version || ba.usage === T.DynamicDrawUsage) {
            this.backend.updateAttribute(attribute)
            data.version = ba.version
          }
        },
      }
    }
    dispose() {}
  }
  const gatedRes = await createArenaRenderer(canvas, {
    preference: 'webgpu',
    skipAdapterProbe: true,
    tslRuntime: REAL_RUNTIME,
    webgpuRenderer: FakeVersionedWebGPU,
  })
  assert.equal(Boolean(gatedRes.renderer._attributes.__sdgVersionGated), true)
  const sharedBuf = { version: 0, usage: T.DynamicDrawUsage }
  const posAttr = { isInterleavedBufferAttribute: true, data: sharedBuf }
  const colAttr = { isInterleavedBufferAttribute: true, data: sharedBuf }
  // Initial upload across two interleaved attributes creates buffer once, 0 updateAttribute calls
  gatedRes.renderer._attributes.update(posAttr, 1)
  gatedRes.renderer._attributes.update(colAttr, 1)
  assert.equal(createCalls, 1)
  assert.equal(updateCalls, 0)
  // Shadow + Mirror + Main passes with unchanged DynamicDrawUsage buffer: 0 updateAttribute calls
  gatedRes.renderer._attributes.update(posAttr, 1)
  gatedRes.renderer._attributes.update(colAttr, 1)
  gatedRes.renderer._attributes.update(posAttr, 1)
  assert.equal(updateCalls, 0)
  // Single version bump (.needsUpdate = true): uploaded ONCE across both sibling attributes & multiple passes
  sharedBuf.version = 1
  gatedRes.renderer._attributes.update(posAttr, 1)
  gatedRes.renderer._attributes.update(colAttr, 1)
  gatedRes.renderer._attributes.update(posAttr, 1)
  assert.equal(updateCalls, 1)
  gatedRes.dispose()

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
    assert.equal(desktopFx.mesh.visible, true)
    desktopFx.update(gpuRenderer, 0.016)
    assert.equal(desktopFx.pendingSpawns, 0)
    assert.equal(gpuRenderer.computeCalls.length, 1)
    assert.equal(gpuRenderer.computeCalls[0], desktopFx.computeNode)

    desktopFx.setQuality(0, true)
    assert.equal(desktopFx.activeLimit, 512)
    desktopFx.clear()
    assert.equal(desktopFx.mesh.visible, false)
    assert.equal(desktopFx.isAlive, false)
    desktopFx.dispose()

    // Zero-particle TBDR short-circuit: fresh/idle compute-fx starts hidden with 0 compute dispatches,
    // wakes on spawnBurst, hibernates once all particles expire, and stays hidden across setQuality().
    const mobileFx = createComputeFx(scene, { renderer: gpuRenderer, coarseMobile: true })
    assert.equal(mobileFx.capacity, 2048)
    assert.equal(mobileFx.mesh.visible, false)
    assert.equal(mobileFx.isAlive, false)
    const beforeIdleCalls = gpuRenderer.computeCalls.length
    mobileFx.update(gpuRenderer, 0.016)
    mobileFx.update(gpuRenderer, 0.016)
    assert.equal(gpuRenderer.computeCalls.length, beforeIdleCalls, 'idle compute-fx must dispatch 0 compute passes')
    assert.equal(mobileFx.mesh.visible, false)
    mobileFx.setQuality(1, true)
    assert.equal(mobileFx.mesh.visible, false, 'setQuality while idle must keep mesh.visible = false')

    // Spawn a short spark burst, advance until expiration, verify automatic hibernation.
    mobileFx.spawnBurst(0, 2, 0, 0, 1, 0, 12, PARTICLE_KIND.SPARK)
    assert.equal(mobileFx.mesh.visible, true)
    assert.equal(mobileFx.isAlive, true)
    for (let i = 0; i < 40; i++) mobileFx.update(gpuRenderer, 0.05)
    assert.equal(mobileFx.mesh.visible, false, 'expired compute-fx must set mesh.visible = false')
    assert.equal(mobileFx.isAlive, false)
    const afterExpireCalls = gpuRenderer.computeCalls.length
    assert.ok(afterExpireCalls > beforeIdleCalls, 'live particles must dispatch compute passes')
    for (let i = 0; i < 10; i++) mobileFx.update(gpuRenderer, 0.016)
    assert.equal(gpuRenderer.computeCalls.length, afterExpireCalls, 'post-expiration idle ticks must dispatch 0 compute passes')

    // New burst immediately wakes compute-fx back up.
    mobileFx.spawnBurst(1, 1, 1, 0, 2, 0, 8, PARTICLE_KIND.PLASMA)
    assert.equal(mobileFx.mesh.visible, true)
    mobileFx.update(gpuRenderer, 0.016)
    assert.equal(gpuRenderer.computeCalls.length, afterExpireCalls + 1)
    mobileFx.dispose()
  } finally {
    restore()
  }
})

test('DualBandBloomNode uses 4 fixed-texture blur materials/quads, bypasses applyLiquidGlass when gpuHud is inactive, and eliminates TSL onUpdate polling', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    let curRt = null
    const passes = []
    const renderer = {
      isWebGPURenderer: true, autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
      xr: { enabled: false }, shadowMap: { enabled: false },
      domElement: { width: 1280, height: 720 }, samples: 0, toneMappingExposure: 1.05,
      toneMapping: WebGPU.NoToneMapping, outputColorSpace: WebGPU.SRGBColorSpace,
      coordinateSystem: WebGPU.WebGPUCoordinateSystem, contextNode: TSL.context({}),
      library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: false }, nodes: { hasFog: () => false },
      backend: {
        isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
        device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
        utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
        capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
        getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true,
      },
      getDrawingBufferSize: v => v.set(1280, 720), getPixelRatio: () => 1, setPixelRatio() {},
      getOutputBufferType: () => WebGPU.HalfFloatType, getOutputColorSpace: () => WebGPU.SRGBColorSpace,
      getRenderTarget: () => curRt, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0, getMRT: () => null, setRenderTarget(t) { curRt = t }, setMRT() {},
      setViewport() {}, setScissor() {}, setScissorTest() {}, getViewport: v => v.set(0, 0, 1280, 720),
      getScissor: v => v.set(0, 0, 1280, 720), getScissorTest: () => false, getClearColor: c => c.setRGB(0, 0, 0),
      getClearAlpha: () => 1, setClearColor() {}, setClearAlpha() {}, getToneMapping: () => WebGPU.NoToneMapping,
      setToneMapping() {}, getRenderObjectFunction: () => null, setRenderObjectFunction() {},
      getRenderBundle: () => null, setRenderBundle() {}, getOutputNode: () => null,
      hasFeature: () => true, initRenderTarget() {}, getContext: () => ({}),
      render(obj) { passes.push({ name: obj.name, mat: obj.material?.name, rt: curRt?.texture?.name }) },
    }
    const optics = lensTSL(renderer)
    const scene = new WebGPU.Scene()
    const cam = new WebGPU.PerspectiveCamera(54, 16 / 9, 0.14, 3500)
    optics.prepare(scene, cam)
    const bn = optics.bloomNode
    assert.ok(bn)
    bn.setup({ getSharedContext: () => ({}) })

    const blurMats = [bn._blurNearHMat, bn._blurNearVMat, bn._blurFarHMat, bn._blurFarVMat]
    assert.equal(new Set(blurMats).size, 4, 'DualBandBloomNode must use 4 distinct fixed-texture blur materials')
    const texSnap = [bn._texNearH.value, bn._texNearV.value, bn._texFarH.value, bn._texFarV.value]
    bn.updateBefore({ renderer })
    bn.updateBefore({ renderer })
    assert.equal(passes.length, 10)
    assert.deepEqual(
      [bn._texNearH.value, bn._texNearV.value, bn._texFarH.value, bn._texFarV.value],
      texSnap,
      'DualBandBloomNode must never mutate blur TextureNode.value per frame'
    )

    // Verify applyLiquidGlass is bypassed when gpuHud is inactive (activeGlassCount === 0).
    optics.setGlassRegions([[0.1, 0.1, 0.2, 0.1, 0.02, 0.1, 0.2, 0.3, 0.5]])
    assert.equal(optics.glassCount, 1)
    assert.equal(optics.activeGlassCount, 0, 'uGlassCount must stay 0 when no gpuHud overlay is active')
    const mockHud = { active: false, surfaceTexture: new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) }
    optics.setHudOverlay(mockHud)
    assert.equal(optics.activeGlassCount, 0, 'uGlassCount must stay 0 when gpuHud.active === false')
    mockHud.active = true
    optics.setHudOverlay(mockHud)
    assert.equal(optics.activeGlassCount, 1, 'uGlassCount activates once gpuHud is active with regions')

    // Compile composite WGSL and confirm applyLiquidGlass loop is guarded by uGlassCount > 0.
    const compMat = new WebGPU.NodeMaterial()
    compMat.fragmentNode = optics.outputNode
    const cb = new WebGPU.WGSLNodeBuilder(new WebGPU.QuadMesh(compMat), renderer)
    cb.scene = scene; cb.camera = cam; cb.build()
    assert.match(cb.fragmentShader, /if\s*\(\s*\(\s*(?:f32\(\s*)?object\.nodeUniform\d+\s*\)?\s*>\s*0(?:\.\d+)?\s*\)\s*\)/)

    // Verify zero-reallocation viewport DRS + optics.mrt getter + true resize reallocation.
    assert.equal(optics.mrt, null, 'optics.mrt must expose scenePass._mrt (null when unset)')
    const fb = optics.frameBuffer
    let rtDisposals = 0
    const origFbDispose = fb.dispose.bind(fb)
    fb.dispose = () => { rtDisposals++; origFbDispose() }
    optics.setRenderScale(0.85)
    assert.equal(rtDisposals, 0, 'DRS 1.0 -> 0.85 must NOT dispose scenePass.renderTarget')
    assert.equal(fb.width, 1280)
    assert.equal(fb.height, 720)
    assert.deepEqual([fb.viewport.x, fb.viewport.y, fb.viewport.z, fb.viewport.w], [0, 0, 1088, 612])
    assert.deepEqual([fb.scissor.x, fb.scissor.y, fb.scissor.z, fb.scissor.w], [0, 0, 1088, 612])
    assert.equal(fb.scissorTest, true)
    optics.setRenderScale(0.75)
    assert.equal(rtDisposals, 0, 'DRS 0.85 -> 0.75 must NOT dispose scenePass.renderTarget')
    assert.deepEqual([fb.viewport.x, fb.viewport.y, fb.viewport.z, fb.viewport.w], [0, 0, 960, 540])
    optics.setRenderScale(1)
    assert.equal(rtDisposals, 0, 'DRS 0.75 -> 1.0 must NOT dispose scenePass.renderTarget')
    assert.deepEqual([fb.viewport.x, fb.viewport.y, fb.viewport.z, fb.viewport.w], [0, 0, 1280, 720])
    assert.equal(fb.scissorTest, false)
    // True drawing-buffer resize DOES reallocate RT to new (w, h).
    renderer.domElement.width = 1920
    renderer.domElement.height = 1080
    optics.resize(2)
    assert.equal(rtDisposals, 1, 'true drawing-buffer resize must reallocate scenePass.renderTarget once')
    assert.equal(fb.width, 1920)
    assert.equal(fb.height, 1080)
    renderer.domElement.width = 1280
    renderer.domElement.height = 720
    optics.dispose()

    // Verify lensTSL matches Prod lens.mjs MSAA policy: 0x MSAA on q<=1, sceneSamples on q===2.
    const msaaRenderer = { ...renderer, samples: 0, userData: { sceneSamples: 4 } }
    const msaaOptics = lensTSL(msaaRenderer)
    msaaOptics.prepare(scene, cam)
    assert.equal(msaaOptics.frameBuffer.samples, 0, 'q<=1 must disable MSAA (0x) matching Prod lens.mjs')
    msaaOptics.resize(2)
    assert.equal(msaaOptics.frameBuffer.samples, 4, 'q===2 must adopt renderer.userData.sceneSamples (4x MSAA)')
    msaaOptics.dispose()

    const fallbackRenderer = { ...renderer, samples: 2, userData: {} }
    const fallbackOptics = lensTSL(fallbackRenderer)
    fallbackOptics.resize(2)
    fallbackOptics.prepare(scene, cam)
    assert.equal(fallbackOptics.frameBuffer.samples, 2, 'q===2 must fall back to renderer.samples when sceneSamples is unset')
    fallbackOptics.dispose()

    // Static check: 0 onUpdate/onRenderUpdate polling closures across all Track B world/lens TSL modules
    // and 0 un-ranged _wgInstStorage/_wgInstColorStorage .needsUpdate = true assignments.
    for (const rel of ['./lens-tsl.mjs', './skyline.mjs', './atmosphere.mjs', './moving-sky.mjs', './water.mjs', './tram-cars.mjs', './shore-crown.mjs']) {
      const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
      assert.equal(/\.\s*on(?:Render)?Update\s*\(/.test(src), false, `${rel} must have 0 TSL onUpdate/onRenderUpdate closures`)
    }
    for (const rel of ['./formation.mjs', './fx-flight.mjs', './fx-afterburn.mjs', './tram-cars.mjs', './roads-vehicles.mjs', './shore-crown.mjs', './contact.mjs', '../photons.js']) {
      const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
      assert.equal(/_wgInst(?:Color)?Storage\s*\.\s*needsUpdate\s*=\s*true/.test(src), false, `${rel} must use uploadRange() instead of un-ranged _wgInstStorage.needsUpdate = true`)
    }
  } finally {
    restore()
  }
})

test('WebGPU InstancedMesh upload dedup skips instanceMatrix/instanceColor uploads when _wgInstStorage mirrors are active', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const mkStorage = () => ({
      needsUpdate: false,
      updateRanges: [],
      clearUpdateRanges() { this.updateRanges.length = 0 },
      addUpdateRange(start, count) { this.updateRanges.push({ start, count }) },
    })

    // 1. fx-afterburn plume
    {
      const scene = new T.Scene()
      const fx = plume(T, scene)
      const mesh = scene.children[0]
      const st = mkStorage()
      mesh.userData._wgInstStorage = st
      const prevVer = mesh.instanceMatrix.version
      fx.reset(1)
      fx.emit(new T.Vector3(0, 1, 0), new T.Vector3(0, 0, -1), 1, 2, 0.15, 0, 1, { vx: 0, vy: 0, vz: 0 }, new T.Vector3(0, 2, 10))
      fx.commit()
      assert.equal(st.needsUpdate, true)
      assert.deepEqual(st.updateRanges, [{ start: 0, count: 16 }])
      assert.equal(mesh.instanceMatrix.version, prevVer, 'fx-afterburn must skip duplicate instanceMatrix upload on WebGPU')
      fx.dispose()
    }

    // 2. contact decals
    {
      const scene = new T.Scene()
      const { update } = contact(scene)
      const mesh = scene.children[0]
      const st = mkStorage(), cst = mkStorage()
      mesh.userData._wgInstStorage = st
      mesh.userData._wgInstColorStorage = cst
      const prevMatVer = mesh.instanceMatrix.version
      const prevColVer = mesh.instanceColor.version
      const cam = new T.PerspectiveCamera(60, 1, 0.1, 100)
      cam.position.set(0, 10, 14); cam.updateMatrixWorld()
      const me = { x: 0, y: 0, z: 0, yaw: 0, dashing: true, team: 0, hp: 100 }
      update(1, 0.016, cam, { night: 0 }, { players: [me] }, me)
      assert.equal(st.needsUpdate, true)
      assert.deepEqual(st.updateRanges, [{ start: 0, count: 16 }])
      assert.equal(cst.needsUpdate, true)
      assert.deepEqual(cst.updateRanges, [{ start: 0, count: 3 }])
      assert.equal(mesh.instanceMatrix.version, prevMatVer, 'contact must skip duplicate instanceMatrix upload on WebGPU')
      assert.equal(mesh.instanceColor.version, prevColVer, 'contact must skip duplicate instanceColor upload on WebGPU')
    }

    // 3. fx-flight barriers
    {
      const scene = new T.Scene()
      const fl = flight(scene, { line() {}, sprite() {} }, () => null)
      const barriers = scene.children.find(c => c.name === 'Vanguard fields')
      const st = mkStorage(), cst = mkStorage()
      barriers.userData._wgInstStorage = st
      barriers.userData._wgInstColorStorage = cst
      const prevMatVer = barriers.instanceMatrix.version
      const prevColVer = barriers.instanceColor.version
      const cam = new T.PerspectiveCamera(60, 1, 0.1, 100)
      cam.position.set(0, 10, 14); cam.updateMatrixWorld()
      const me = { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, team: 0, hp: 100, shield: 0.8 }
      fl.update({ players: [me], damageChunks: [] }, me, 1, cam)
      assert.deepEqual(st.updateRanges, [{ start: 0, count: 16 }])
      assert.deepEqual(cst.updateRanges, [{ start: 0, count: 3 }])
      assert.equal(barriers.instanceMatrix.version, prevMatVer, 'fx-flight barriers must skip duplicate instanceMatrix upload')
      assert.equal(barriers.instanceColor.version, prevColVer, 'fx-flight barriers must skip duplicate instanceColor upload')
      fl.dispose()
    }

    // 4. tram-cars
    {
      const mesh = tramCars(null)
      const st = mkStorage()
      mesh.userData._wgInstStorage = st
      const prevVer = mesh.instanceMatrix.version
      mesh.userData.update(15, { night: 0.5, rain: 0 })
      assert.equal(st.needsUpdate, true)
      assert.deepEqual(st.updateRanges, [{ start: 0, count: 4 * 16 }])
      assert.equal(mesh.instanceMatrix.version, prevVer, 'tram-cars must skip duplicate instanceMatrix upload on WebGPU')
      mesh.geometry.dispose(); mesh.material.dispose()
    }

    // 5. shore-crown
    {
      const g = new T.Group()
      const trees = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 2)
      trees.setMatrixAt(0, new T.Matrix4())
      trees.setColorAt(0, new T.Color(1, 1, 1))
      trees.count = 1
      const crown = closeTrees(g, trees, [{ x: 0, y: 0, z: 0, size: 2 }], { value: new T.Vector3() }, () => 0.5)
      const near = g.children[0]
      const st = mkStorage()
      near.userData._wgInstStorage = st
      const prevVer = near.instanceMatrix.version
      const cam = new T.PerspectiveCamera(); cam.position.set(0, 1, 3)
      crown.update(cam)
      assert.equal(st.needsUpdate, true)
      assert.deepEqual(st.updateRanges, [{ start: 0, count: 16 }])
      assert.equal(near.instanceMatrix.version, prevVer, 'shore-crown must skip duplicate instanceMatrix upload on WebGPU')
    }

    // 6. formation distantProxies
    {
      const scene = new T.Scene()
      const base = makeMinimalSuitAsset()
      const asset = {
        ...base,
        links: [['root', -1], ['Set.R', 0], ['Set.L', 0]],
        poses: {
          bind: base.poses.bind.slice(0, 3),
          rest: base.poses.rest.slice(0, 3),
          aim: base.poses.rest.slice(0, 3),
          fly: base.poses.rest.slice(0, 3),
        },
        hasFinish: false,
      }
      const fleet = formation(scene, [asset], { coarseMobile: true })
      fleet.setQuality(0)
      const proxies = scene.children.find(c => c.name === 'Distant pilots')
      const cst = mkStorage()
      proxies.userData._wgInstColorStorage = cst
      const prevColVer = proxies.instanceColor.version
      const cam = new T.PerspectiveCamera(54, 16 / 9, 0.14, 3500)
      cam.position.set(0, 5, 25); cam.lookAt(0, 5, -50); cam.updateMatrixWorld()
      const players = Array.from({ length: 14 }, (_, i) => ({
        id: i, team: i % 2, role: 0, hp: 400, x: (i - 7) * 2, y: 5, z: -20 - i * 3, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0
      }))
      fleet.update({ players, damageChunks: [] }, [], players[0], 1 / 60, 1, cam)
      assert.ok(proxies.count > 0)
      assert.equal(cst.needsUpdate, true)
      assert.deepEqual(cst.updateRanges, [{ start: 0, count: proxies.count * 3 }])
      assert.equal(proxies.instanceColor.version, prevColVer, 'formation proxies must skip duplicate instanceColor upload on WebGPU')
      fleet.clear()
    }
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
    const rivalRig = suit(asset, true)
    assert.equal(heroRig.mat.isNodeMaterial, true)
    const haloL = heroRig.byName['Halo.L'].getObjectByName('Optical layer')
    const haloR = heroRig.byName['Halo.R'].getObjectByName('Optical layer')
    const rivalHaloL = rivalRig.byName['Halo.L'].getObjectByName('Optical layer')
    assert.ok(haloL && haloR && rivalHaloL)
    assert.equal(haloL.material.isNodeMaterial, true)
    assert.equal(haloL.material.userData.isIrisTSL, true)
    assert.equal(haloL.geometry.parameters.width, 2.84)
    assert.equal(haloL.geometry.parameters.height, 4.79)
    assert.equal(haloL.material.side, T.DoubleSide)
    // Shared TSL fragmentNode + identical customProgramCacheKey across all MX2200 shields
    // even as per-shield irisStrength/irisClock/irisSeed transition 0 <-> non-zero.
    assert.equal(haloL.material.fragmentNode, haloR.material.fragmentNode, 'L/R shields must share 1 cached fragmentNode')
    assert.equal(haloL.material.fragmentNode, rivalHaloL.material.fragmentNode, 'hero & rival shields must share 1 cached fragmentNode')
    assert.equal(haloL.material.customProgramCacheKey(), rivalHaloL.material.customProgramCacheKey())
    haloL.material.uniforms.strength.value = 0.85
    haloL.material.uniforms.clock.value = 12.5
    haloL.material.uniforms.seed.value = 0.7
    assert.equal(haloL.material.irisStrength, 0.85)
    assert.equal(haloL.material.irisClock, 12.5)
    assert.equal(haloL.material.irisSeed, 0.7)
    assert.equal(rivalHaloL.material.irisStrength, 0, 'per-shield irisStrength must remain isolated per material')
    assert.equal(haloL.material.customProgramCacheKey(), rivalHaloL.material.customProgramCacheKey())
    assert.deepEqual(
      Object.keys(haloL.material).filter(k => /^(iris|uniforms)/.test(k)),
      [],
      'iris scalar/proxy fields must stay non-enumerable or _-prefixed so RenderObject.getMaterialCacheKey never churns',
    )
    rivalRig.dispose()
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

  // Verify WebGPU runs releaseStaticSceneCpuMemory (no !isWebGPU skip) + macrotask-yielded compileAsync + shadow pacer mark
  assert.doesNotMatch(airSrc, /if\s*\(\s*!isWebGPU\s*\)\s*\{\s*releaseStaticSceneCpuMemory/)
  assert.match(airSrc, /releaseStaticSceneCpuMemory\(scene,\{releaseHiddenStatic:coarseMobile&&q<=1,renderer\}\)/)
  assert.match(airSrc, /renderer\.compileAsync\(scene,camera\)/)
  assert.match(airSrc, /restoreWarmVfx\.restoreVisibility\(\)/)
  assert.match(airSrc, /await macroYield\(\)/)
  assert.match(airSrc, /pacer\.markShadowUpdate\?\.\(\)/)
  assert.match(airSrc, /if\(isWebGPU\)renderer\.shadowMap\.needsUpdate=false/)
  assert.match(airSrc, /webgpuCombatWarmed&&\(!isWebGPU\|\|linked\)/)
  assert.match(airSrc, /if\(!inMenu\|\|inActiveClash\)return/)
  assert.match(airSrc, /for\(const mdl of optionalModels\)upgradeRigModel\(mdl\)/)
  assert.match(airSrc, /traffic\.prewarmSceneMeshes\?\.\(\)/)
  assert.match(airSrc, /streets\.prewarmSceneMeshes\?\.\(\)/)
  assert.match(airSrc, /relief\.prewarmSceneMeshes\?\.\(\)/)
  const mirrorCheck = airSrc.slice(airSrc.indexOf('async function warmWebGpuMirrorPassAsync'), airSrc.indexOf('async function warmWebGpuMirrorPassAsync') + 5600)
  assert.match(mirrorCheck, /tIdx<warmTargets\.length/)
  assert.match(mirrorCheck, /districts\.(?:getPreparedSample|preparePass)\?\.\(/)
  assert.doesNotMatch(airSrc, /precompileMesh/)
  assert.match(airSrc, /for\(const lvl of \[0,1,2,3\]\)/)
  assert.match(airSrc, /m\.bind\(seated\.mesh\.skeleton,seated\.mesh\.bindMatrix\)/)
  assert.match(airSrc, /options\?\.onWarmExtra\?\.\(\)/)
  const mirrorWarmIdx = airSrc.indexOf('async function warmWebGpuMirrorPassAsync')
  assert.ok(mirrorWarmIdx > 0, 'warmWebGpuMirrorPassAsync must exist')
  const mirrorWarmBlock = airSrc.slice(mirrorWarmIdx, mirrorWarmIdx + 5200)
  assert.match(mirrorWarmBlock, /pushWarmVfx\(\)/)
  assert.match(mirrorWarmBlock, /for\(const lvl of \[0,1,2,3\]\)/)
  assert.match(mirrorWarmBlock, /restoreWarmVfx\.restoreVisibility\(\)/)

  // Verify main.mjs unlocks AudioContext on first Hangar interaction (including #rules/#type2 click)
  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')
  assert.match(mainSrc, /function unlockHangarAudio\(\)/)
  assert.match(mainSrc, /document\.addEventListener\('click',unlockHangarAudio,\{capture:true,passive:true\}\)/)

  // Verify renderer-backend overlaps ensureTslRuntime() with probeWebGPUAdapter()
  const backendSrc = fs.readFileSync(new URL('./renderer-backend.mjs', import.meta.url), 'utf8')
  assert.ok(
    backendSrc.indexOf('ensureTslRuntime()') < backendSrc.indexOf('await probeWebGPUAdapter('),
    'renderer-backend must start ensureTslRuntime() before awaiting probeWebGPUAdapter()'
  )
})

test('compileIntoPassAsync forwards callDepth=1 for optics.frameBuffer compileAsync and restores synchronously before await', async () => {
  const { compileIntoPassAsync, createPassCompileRenderer } = await import('./airspace.mjs')
  const prevRt = { name: 'prev' }
  const sceneRt = { name: 'optics.frameBuffer' }
  const mirrorRt = { name: 'ocean.reflection.target' }
  const sceneMrt = { id: 7 }
  const calls = []
  let activeRt = prevRt
  let activeMrt = null
  let resolveCompile = null

  const rcMgr = {
    get(rt, mrt, depth = 0) {
      calls.push({ rt, mrt, depth })
      return { id: depth === 1 ? 3 : 0, rt, mrt, depth }
    }
  }
  const origGet = rcMgr.get
  const mockRenderer = {
    isWebGPURenderer: true,
    _renderContexts: rcMgr,
    getRenderTarget: () => activeRt,
    setRenderTarget(rt) { activeRt = rt },
    getMRT: () => activeMrt,
    setMRT(m) { activeMrt = m },
    compileAsync() {
      // Simulate Three.js r185 compileAsync() synchronous kickoff calling _renderContexts.get(..., 0)
      rcMgr.get(activeRt, activeMrt)
      // Also verify non-matching RT stays at callDepth=0
      rcMgr.get(mirrorRt, null)
      return new Promise(resolve => { resolveCompile = resolve })
    }
  }

  // 1. Optics frameBuffer pass forwards callDepth=0 -> callDepth=1 and applies optics.mrt,
  // restoring _renderContexts.get, MRT, and renderTarget synchronously BEFORE awaiting.
  const p = compileIntoPassAsync(mockRenderer, {}, {}, null, sceneRt, { callDepth: 1, mrt: sceneMrt })
  assert.equal(rcMgr.get, origGet, '_renderContexts.get must be restored synchronously before await')
  assert.equal(activeRt, prevRt, 'renderTarget must be restored synchronously before await')
  assert.equal(activeMrt, null, 'MRT must be restored synchronously before await')
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], { rt: sceneRt, mrt: sceneMrt, depth: 1 })
  assert.deepEqual(calls[1], { rt: mirrorRt, mrt: null, depth: 0 })
  resolveCompile()
  await p

  // 2. Mirror target pass (callDepth=0) keeps callDepth=0 and leaves _renderContexts.get untouched.
  calls.length = 0
  const pMirror = compileIntoPassAsync(mockRenderer, {}, {}, null, mirrorRt, { callDepth: 0 })
  assert.equal(rcMgr.get, origGet)
  assert.equal(activeRt, prevRt)
  assert.equal(calls[0].rt, mirrorRt)
  assert.equal(calls[0].depth, 0)
  resolveCompile()
  await pMirror

  // 3. createPassCompileRenderer forwards nested module prepare() compileAsync calls into callDepth=1.
  calls.length = 0
  const proxy = createPassCompileRenderer(mockRenderer, sceneRt, { callDepth: 1, mrt: sceneMrt })
  assert.equal(proxy.isWebGPURenderer, true)
  const pProxy = proxy.compileAsync({}, {}, {})
  assert.equal(rcMgr.get, origGet)
  assert.equal(activeRt, prevRt)
  assert.deepEqual(calls[0], { rt: sceneRt, mrt: sceneMrt, depth: 1 })
  resolveCompile()
  await pProxy
})

test('WebGPU prewarmSceneMeshes & 4-suit formation pool prevent mid-flight InstancedMesh and rival Gundam spawn allocations', async () => {
  const { boats } = await import('./boats.mjs')
  setTslRuntime(REAL_RUNTIME)
  try {
    // 1. Causeway Bay Typhoon Shelter moorings pre-allocates all cohorts + breakwater meshes up front
    const boatScene = new T.Scene()
    const traffic = boats(boatScene, { coarseMobile: false })
    traffic.prewarmSceneMeshes()
    const shelter = boatScene.getObjectByName('Causeway Bay Typhoon Shelter')
    assert.ok(shelter, 'Typhoon Shelter group must exist')
    const initialChildUuids = shelter.children.map(c => c.uuid)
    assert.equal(initialChildUuids.length, 19, 'Expected wall + stones + 17 moored boat InstancedMesh cohorts pre-allocated')

    const cam = new T.PerspectiveCamera(54, 16 / 9, 0.1, 2000)
    // Approach Typhoon Shelter from Tom's exact flight-recorder positions [245,10,-134] and [334,-1,166]
    for (const pos of [[245, 10, -134], [334, -1, 166], [395, 4, 125]]) {
      cam.position.set(pos[0], pos[1], pos[2])
      cam.lookAt(397, -1, 123)
      cam.updateMatrixWorld()
      cam.updateProjectionMatrix()
      traffic.update(10, 1 / 120, cam, { night: 0, cloud: 0, windX: 3, windZ: 2 }, { time: 10, flight: true })
    }
    assert.deepEqual(
      shelter.children.map(c => c.uuid),
      initialChildUuids,
      'zero new InstancedMeshes or breakwater meshes may be allocated mid-flight'
    )
    traffic.dispose()

    // 2. Desktop 4-suit formation pool pre-allocates ally + enemy rigs for all 4 Gundams (zero mid-match pilot() spawn)
    const suitAssets = [0, 1, 2, 3].map(() => {
      const base = makeMinimalSuitAsset()
      const three = base.poses.rest.slice(0, 3)
      return {
        ...base,
        hasFinish: false,
        links: [['root', -1], ['Set.R', 0], ['Set.L', 0]],
        poses: { bind: three, rest: three, aim: three, fly: three },
      }
    })
    const formScene = new T.Scene()
    const fleet = formation(formScene, suitAssets, { coarseMobile: false })
    fleet.prepare()
    assert.equal(fleet.rigs.length, 10, 'initial desktop rig pool stays bounded at 10 rigs')
    for (let role = 0; role < 4; role++) {
      assert.ok(fleet.rigs.some(r => r.asset === suitAssets[role] && r.enemy === false), `missing prewarmed ally rig for role ${role}`)
      assert.ok(fleet.rigs.some(r => r.asset === suitAssets[role] && r.enemy === true), `missing prewarmed enemy rig for role ${role}`)
    }
    const beforeChildCount = formScene.children.length
    const players = [
      { id: 0, role: 0, team: 0, hp: 100, x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 },
      { id: 1, role: 1, team: 1, hp: 100, x: 4, y: 2, z: -12, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 },
      { id: 2, role: 2, team: 1, hp: 100, x: -4, y: 2, z: -14, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 },
      { id: 3, role: 3, team: 0, hp: 100, x: 6, y: 2, z: -16, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 },
    ]
    cam.position.set(0, 4, 8)
    cam.lookAt(0, 2, -12)
    cam.updateMatrixWorld()
    cam.updateProjectionMatrix()
    fleet.update({ players, damageChunks: [] }, [], players[0], 1 / 120, 1.0, cam, false, false, { night: 0, cloud: 0 }, false)
    assert.equal(fleet.rigs.length, 10, 'spawning Destiny/Infinite Justice/Legend rivals must reuse prewarmed rigs')
    assert.equal(formScene.children.length, beforeChildCount, 'zero new scene roots allocated when multi-suit rivals enter view')

    // Online Free Flight (all players on team 0 -> enemy=false): prewarmFlightRigs(10) prevents 6th+ pilot mid-flight spawn
    const singleAssetFleet = formation(formScene, [suitAssets[0], null, null], { coarseMobile: false })
    singleAssetFleet.prepare()
    const addedRoots = singleAssetFleet.prewarmFlightRigs(10)
    assert.equal(addedRoots.length, 5, 'prewarmFlightRigs(10) tops ally pool from 5 to 10 for Online Free Flight')
    const afterPrewarmCount = formScene.children.length
    const eightOnlinePilots = Array.from({ length: 8 }, (_, idx) => ({
      id: idx, role: 0, team: 0, hp: 100, x: (idx - 4) * 3, y: 2, z: -12 - idx, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    }))
    singleAssetFleet.update({ players: eightOnlinePilots, damageChunks: [] }, [], eightOnlinePilots[0], 1 / 120, 2.0, cam, false, false, { night: 0, cloud: 0 }, false)
    assert.equal(formScene.children.length, afterPrewarmCount, '6th-8th same-team Online Flight pilots reuse prewarmed rigs (geometriesDelta=0)')
    singleAssetFleet.clear()
    fleet.clear()
    for (const a of suitAssets) a.lod[0].dispose()
  } finally {
    clearTslRuntime()
  }
})

test('ensureFastSchedulerYield installs frame-budgeted MessageChannel scheduler.yield for Safari/WebKit without clobbering native Chrome scheduler.yield', async () => {
  const { ensureFastSchedulerYield } = await import('./renderer-backend.mjs')

  // 1. Native scheduler.yield (Chromium) is left completely untouched
  let nativeCalls = 0
  const nativeFn = () => { nativeCalls++; return Promise.resolve('native') }
  const chromeScope = { scheduler: { yield: nativeFn } }
  assert.equal(ensureFastSchedulerYield(chromeScope), false)
  assert.equal(chromeScope.scheduler.yield, nativeFn)
  await chromeScope.scheduler.yield()
  assert.equal(nativeCalls, 1)

  // 2. Missing scheduler.yield (iOS/macOS Safari WebKit) gets fast MessageChannel + 4ms paint-slice yield
  let fakeNow = 100
  let timeoutYields = 0
  const safariScope = {
    document: {},
    MessageChannel,
    performance: { now: () => fakeNow },
    setTimeout(fn) {
      timeoutYields++
      return setTimeout(fn, 0)
    },
  }
  assert.equal(ensureFastSchedulerYield(safariScope, { sliceBudgetMs: 4.0 }), true)
  assert.equal(typeof safariScope.scheduler?.yield, 'function')

  // Sub-4ms shader stages resolve via ~0.03ms MessageChannel macrotasks (zero setTimeout / 16.7ms rAF sleeps)
  const t0 = performance.now()
  for (let i = 0; i < 40; i++) {
    fakeNow += 0.05 // total 2.0ms < 4.0ms sliceBudgetMs
    await safariScope.scheduler.yield()
  }
  const elapsedFastMs = performance.now() - t0
  assert.equal(timeoutYields, 0, 'sub-4ms compile slice must use fast MessageChannel without timer clamp')
  assert.ok(elapsedFastMs < 120, `40 fast yields took ${elapsedFastMs.toFixed(1)}ms (expected << 667ms rAF sleep)`)

  // Once >= 4.0ms accumulates on browser UI thread, yields once via setTimeout(0) so Safari paints Hangar smoothly
  fakeNow += 5.0
  await safariScope.scheduler.yield()
  assert.equal(timeoutYields, 1, 'accumulated >=4ms UI-thread work must yield to browser paint timer')
})

test('suit.setEnemy swaps cached faction materials in O(1) without dispose, and translateOnly freezes skeleton.update at 120Hz', () => {
  setTslRuntime(REAL_RUNTIME)
  try {
    const base = makeMinimalSuitAsset()
    const three = base.poses.rest.slice(0, 3)
    const asset = {
      ...base,
      hasFinish: false,
      links: [['root', -1], ['Set.R', 0], ['Set.L', 0]],
      poses: { bind: three, rest: three, aim: three, fly: three },
    }
    const rig = suit(asset, false)
    assert.equal(rig.enemy, false)
    const allyMat = rig.mat

    // Faction flip to enemy allocates once, then round-trips in O(1) with identical material identities
    const enemyMat = rig.setEnemy(true)
    assert.equal(rig.enemy, true)
    assert.equal(rig.mesh.material, enemyMat)
    assert.notEqual(enemyMat, allyMat)
    assert.equal(rig.setEnemy(false), allyMat)
    assert.equal(rig.mesh.material, allyMat)
    assert.equal(rig.setEnemy(true), enemyMat)

    // translateOnly updates root.matrixWorld & mesh.matrixWorld while freezing skeleton.update()
    const prevBone0 = rig.mesh.skeleton.boneMatrices[12]
    rig.bones[0].position.x = 99
    rig.bones[0].updateMatrixWorld(true)
    rig.translateOnly(14, 6, -22)
    assert.equal(rig.poseFrozen, true)
    assert.equal(rig.root.matrixWorld.elements[12], 14)
    assert.equal(rig.root.matrixWorld.elements[13], 6)
    assert.equal(rig.root.matrixWorld.elements[14], -22)
    assert.equal(rig.mesh.matrixWorld.elements[12], 14)

    rig.mesh.skeleton.update()
    assert.equal(rig.mesh.skeleton.boneMatrices[12], prevBone0 + 14, 'translateOnly must shift boneMatrices directly instead of full 160-bone skeleton.update()')
    assert.notEqual(rig.mesh.skeleton.boneMatrices[12], 99, 'poseFrozen must skip full skeleton.update() to dirty bone position')

    rig.unfreezePose()
    assert.equal(rig.poseFrozen, false)
    rig.mesh.skeleton.update()
    assert.notEqual(rig.mesh.skeleton.boneMatrices[12], prevBone0, 'unfreezePose restores skeleton.update() on 60Hz pose ticks')

    rig.dispose()
    asset.lod[0].dispose()
  } finally {
    clearTslRuntime()
  }
})

test('createArenaRenderer eliminates duplicate requestAdapter probes, preserves low-power, and reports structured fallbackReason', async () => {
  clearTslRuntime()
  const canvas = { getContext: () => ({ getContextAttributes: () => ({ desynchronized: false }) }) }
  class FakeGL {
    constructor(opts) { this.opts = opts; this.debug = { checkShaderErrors: true }; this.shadowMap = {}; this.userData = {} }
    dispose() {}
  }
  class FakeWebGPU {
    constructor(opts) {
      this.opts = opts
      this.isWebGPURenderer = true
      this.backend = { isWebGPUBackend: true }
      this.debug = { checkShaderErrors: true }
      this.shadowMap = { autoUpdate: true }
      this.userData = {}
    }
    async init() {}
    dispose() {}
  }

  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const origWarn = console.warn
  const warnings = []
  console.warn = (...args) => warnings.push(args.join(' '))
  const setMockGpu = (gpu) => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: gpu === undefined ? {} : { gpu }
    })
  }

  try {
    // 1. skipAdapterProbe:true skips navigator.gpu.requestAdapter completely and preserves adapterInfo/tbdrFriendly
    let probeCalls = 0
    setMockGpu({
      requestAdapter: async () => { probeCalls++; return { info: { vendor: 'other' } } }
    })
    const skipped = await createArenaRenderer(canvas, {
      preference: 'auto',
      skipAdapterProbe: true,
      adapterInfo: { vendor: 'Apple', architecture: 'metal-3', device: 'M4', description: 'Apple M4' },
      tslRuntime: REAL_RUNTIME,
      webgpuRenderer: FakeWebGPU
    })
    assert.equal(probeCalls, 0, 'skipAdapterProbe:true must not re-call requestAdapter')
    assert.equal(skipped.isWebGPU, true)
    assert.equal(skipped.fallbackReason, '')
    assert.equal(skipped.fallbackError, '')
    assert.equal(skipped.adapterInfo?.vendor, 'Apple')
    assert.equal(skipped.renderer.userData.tbdrFriendly, true)
    skipped.dispose()

    // 2. Preserves low-power preference when probing
    const seenPrefs = []
    setMockGpu({
      requestAdapter: async (req) => { seenPrefs.push(req?.powerPreference); return null }
    })
    const lowRes = await createArenaRenderer(canvas, {
      preference: 'auto',
      powerPreference: 'low-power',
      webglRenderer: FakeGL
    })
    assert.equal(seenPrefs[0], 'low-power')
    assert.equal(lowRes.backend, 'webgl2')
    assert.equal(lowRes.fallbackReason, 'adapter_null')
    lowRes.dispose()

    // 3. no_webgpu_api
    setMockGpu(undefined)
    const noGpu = await createArenaRenderer(canvas, { preference: 'auto', webglRenderer: FakeGL })
    assert.equal(noGpu.fallbackReason, 'no_webgpu_api')
    noGpu.dispose()

    // 4. adapter_timeout
    setMockGpu({ requestAdapter: () => new Promise(() => {}) })
    const timeoutRes = await createArenaRenderer(canvas, {
      preference: 'auto',
      adapterTimeoutMs: 15,
      webglRenderer: FakeGL
    })
    assert.equal(timeoutRes.fallbackReason, 'adapter_timeout')
    assert.match(timeoutRes.fallbackError, /timeout/i)
    timeoutRes.dispose()

    // 5. adapter_error
    setMockGpu({ requestAdapter: async () => { throw new Error('GPU blocklisted') } })
    const errRes = await createArenaRenderer(canvas, { preference: 'auto', webglRenderer: FakeGL })
    assert.equal(errRes.fallbackReason, 'adapter_error')
    assert.match(errRes.fallbackError, /GPU blocklisted/)
    errRes.dispose()

    // 6. init_timeout
    class SlowInitWebGPU extends FakeWebGPU {
      async init() { return new Promise(() => {}) }
    }
    const initTimeout = await createArenaRenderer(canvas, {
      preference: 'webgpu',
      skipAdapterProbe: true,
      initTimeoutMs: 15,
      tslRuntime: REAL_RUNTIME,
      webgpuRenderer: SlowInitWebGPU,
      webglRenderer: FakeGL
    })
    assert.equal(initTimeout.backend, 'webgl2')
    assert.equal(initTimeout.degraded, true)
    assert.equal(initTimeout.fallbackReason, 'init_timeout')
    assert.match(initTimeout.fallbackError, /init timeout/i)
    initTimeout.dispose()

    // 7. init_error
    class ThrowInitWebGPU extends FakeWebGPU {
      async init() { throw new Error('Device creation failed') }
    }
    const initErr = await createArenaRenderer(canvas, {
      preference: 'webgpu',
      skipAdapterProbe: true,
      tslRuntime: REAL_RUNTIME,
      webgpuRenderer: ThrowInitWebGPU,
      webglRenderer: FakeGL
    })
    assert.equal(initErr.fallbackReason, 'init_error')
    assert.match(initErr.fallbackError, /Device creation failed/)
    initErr.dispose()

    // 8. non_webgpu_backend
    class WrongBackendWebGPU {
      constructor() { this.backend = { isWebGPUBackend: false }; this.userData = {} }
      async init() {}
      dispose() {}
    }
    setMockGpu({ requestAdapter: async () => ({ info: {} }) })
    // Explicit webgpu check without webgpuRenderer override uses realWebGPU branch
    const prevErr = warnings.length
    assert.ok(prevErr > 0, 'fallback reasons must be logged via console.warn, never silently swallowed')
    // Trigger non_webgpu_backend by providing a tslRuntime whose WebGPURenderer has non-WebGPU backend
    const wrongRt = { ...REAL_RUNTIME, WebGPU: { ...REAL_RUNTIME.WebGPU, WebGPURenderer: WrongBackendWebGPU } }
    const wrongBackend = await createArenaRenderer(canvas, {
      preference: 'webgpu',
      skipAdapterProbe: true,
      tslRuntime: wrongRt,
      webglRenderer: FakeGL
    })
    assert.equal(wrongBackend.fallbackReason, 'non_webgpu_backend')
    wrongBackend.dispose()

    // 9. Explicit webgl2 has empty fallbackReason and degraded:false
    const explicitGl = await createArenaRenderer(canvas, { preference: 'webgl2', webglRenderer: FakeGL })
    assert.equal(explicitGl.degraded, false)
    assert.equal(explicitGl.fallbackReason, '')
    explicitGl.dispose()

    // 10. Single adapter -> requestDevice passed via parameters.device (0 extra requestAdapter calls)
    let adapterCalls = 0
    let deviceReq = null
    const fakeDevice = { addEventListener() {}, destroy() {} }
    const preprobedAdapter = {
      info: { vendor: 'Apple', architecture: 'metal-3' },
      features: new Set(['texture-compression-astc', 'shader-f16', 'unknown-experimental-feature']),
      async requestDevice(desc) {
        deviceReq = desc
        return fakeDevice
      }
    }
    setMockGpu({ requestAdapter: async () => { adapterCalls++; return preprobedAdapter } })
    const devRes = await createArenaRenderer(canvas, {
      preference: 'auto',
      adapter: preprobedAdapter,
      tslRuntime: REAL_RUNTIME,
      webgpuRenderer: FakeWebGPU
    })
    assert.equal(adapterCalls, 0, 'preprobed adapter must skip navigator.gpu.requestAdapter completely')
    assert.equal(devRes.renderer.opts.device, fakeDevice, 'single GPUDevice must be forwarded via parameters.device')
    assert.deepEqual(deviceReq.requiredFeatures, ['texture-compression-astc', 'shader-f16'])
    devRes.dispose()
  } finally {
    console.warn = origWarn
    if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc)
    else delete globalThis.navigator
    clearTslRuntime()
  }
})
