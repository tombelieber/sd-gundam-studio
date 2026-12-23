import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { setTslRuntime } from './renderer-backend.mjs'
import { lensTSL } from './lens-tsl.mjs'

function makeMockRenderer(w = 1280, h = 720, { samples = 0, sceneSamples = 4 } = {}) {
  let curRt = null
  const passes = []
  return {
    passes,
    isWebGPURenderer: true,
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    autoClearStencil: true,
    xr: { enabled: false },
    shadowMap: { enabled: false },
    domElement: { width: w, height: h },
    samples,
    userData: sceneSamples === undefined ? {} : { sceneSamples },
    toneMappingExposure: 1.05,
    toneMapping: WebGPU.NoToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    contextNode: TSL.context({}),
    library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
    lighting: { enabled: false },
    nodes: { hasFog: () => false },
    backend: {
      isWebGPUBackend: true,
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
      utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
      getUniformBufferLimit: () => 65536,
      getMaxAnisotropy: () => 4,
      hasFeature: () => true,
    },
    getDrawingBufferSize(v) { return v.set(this.domElement.width, this.domElement.height) },
    getPixelRatio: () => 1,
    setPixelRatio() {},
    getOutputBufferType: () => WebGPU.HalfFloatType,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getRenderTarget: () => curRt,
    getOutputRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => null,
    setRenderTarget(t) { curRt = t },
    setMRT() {},
    setViewport() {},
    setScissor() {},
    setScissorTest() {},
    getViewport(v) { return v.set(0, 0, this.domElement.width, this.domElement.height) },
    getScissor(v) { return v.set(0, 0, this.domElement.width, this.domElement.height) },
    getScissorTest: () => false,
    getClearColor: c => c.setRGB(0, 0, 0),
    getClearAlpha: () => 1,
    setClearColor() {},
    setClearAlpha() {},
    getToneMapping: () => WebGPU.NoToneMapping,
    setToneMapping() {},
    getRenderObjectFunction: () => null,
    setRenderObjectFunction() {},
    getRenderBundle: () => null,
    setRenderBundle() {},
    getOutputNode: () => null,
    hasFeature: () => true,
    initRenderTarget() {},
    getContext: () => ({}),
    render(obj) { passes.push({ name: obj.name, mat: obj.material?.name, rt: curRt?.texture?.name }) },
  }
}

function measurePrivateBytes(wgsl) {
  const sizes = {
    f32: 4, i32: 4, u32: 4, bool: 4,
    vec2f: 8, vec3f: 16, vec4f: 16,
    'vec2<f32>': 8, 'vec3<f32>': 16, 'vec4<f32>': 16,
    'vec2<i32>': 8, 'vec3<i32>': 16, 'vec4<i32>': 16,
    'vec2<u32>': 8, 'vec3<u32>': 16, 'vec4<u32>': 16,
    mat3x3f: 48, mat4x4f: 64,
  }
  let bytes = 0
  for (const m of wgsl.matchAll(/var<private>\s+\w+\s*:\s*([^;=]+);/g)) {
    bytes += sizes[m[1].trim()] ?? 16
  }
  return bytes
}

test('lensTSL matches Prod MSAA policy (4x on q=2, 0x on q<=1) while keeping DRS zero-reallocation', t => {
  const restore = setTslRuntime({ WebGPU, TSL }, true)
  t.after(restore)

  const renderer = makeMockRenderer(2130, 1267, { samples: 0, sceneSamples: 4 })
  const optics = lensTSL(renderer, { keepHdrOnDrop: true })
  const scene = new WebGPU.Scene()
  const cam = new WebGPU.PerspectiveCamera(54, 2130 / 1267, 0.14, 3500)

  // Start at q=2 ("高") -> 4x MSAA
  optics.resize(2)
  optics.prepare(scene, cam)
  const fb = optics.frameBuffer
  assert.equal(fb.samples, 4, 'q=2 must enable 4x MSAA from renderer.userData.sceneSamples')
  assert.equal(fb.width, 2130)
  assert.equal(fb.height, 1267)

  // Track RT disposals across DRS steps & quality transitions
  let fbDisposals = 0
  const origFbDispose = fb.dispose.bind(fb)
  fb.dispose = () => { fbDisposals++; origFbDispose() }

  // DRS steps at q=2 must NEVER dispose RT or change MSAA
  optics.setRenderScale(0.85)
  optics.setRenderScale(0.75)
  optics.setRenderScale(1)
  assert.equal(fbDisposals, 0, 'DRS steps must trigger 0 RT disposals')
  assert.equal(fb.samples, 4)

  // Dropping to q=1 ("中") drops MSAA to 0x (1 disposal on same dimensions)
  optics.resize(1)
  assert.equal(fb.samples, 0, 'q=1 must drop MSAA to 0x (matching Prod lens.mjs)')
  assert.equal(fbDisposals, 1)

  // Dropping to q=0 ("低") keeps 0x MSAA with 0 extra disposals
  optics.resize(0)
  assert.equal(fb.samples, 0, 'q=0 must keep 0x MSAA')
  assert.equal(fbDisposals, 1)

  // Switching back to q=2 ("高") alongside a drawing-buffer resize disposes only ONCE
  renderer.domElement.width = 1600
  renderer.domElement.height = 900
  optics.resize(2)
  assert.equal(fb.samples, 4, 'q=2 must restore 4x MSAA')
  assert.equal(fb.width, 1600)
  assert.equal(fb.height, 900)
  assert.equal(fbDisposals, 2, 'simultaneous quality + resize must dispose RT only once')

  optics.dispose()
})

test('HalfResShadeNode evaluates SSAO + horizon sun at half resolution on q=2, skips on q<=1, scales viewport without RT reallocation, and stays <= 2048B var<private>', t => {
  const restore = setTslRuntime({ WebGPU, TSL }, true)
  t.after(restore)

  const renderer = makeMockRenderer(2130, 1267, { samples: 0, sceneSamples: 4 })
  const optics = lensTSL(renderer)
  const scene = new WebGPU.Scene()
  const cam = new WebGPU.PerspectiveCamera(54, 2130 / 1267, 0.14, 3500)

  optics.resize(2)
  optics.prepare(scene, cam)
  const sn = optics.shadeNode
  assert.ok(sn, 'optics.shadeNode must expose HalfResShadeNode')
  assert.equal(sn._target.width, 1065, 'shadeTarget width must be ceil(2130 / 2) = 1065')
  assert.equal(sn._target.height, 634, 'shadeTarget height must be ceil(1267 / 2) = 634')
  assert.equal(sn._target.texture.generateMipmaps, false)
  assert.equal(sn._target.texture.minFilter, WebGPU.LinearFilter)

  // Setup shadeNode & verify both HalfResShade FS and Composite FS compile <= 2048B var<private>
  sn.setup({ getSharedContext: () => ({}) })
  const shadeBuilder = new WebGPU.WGSLNodeBuilder(sn._shadeQuad, renderer)
  shadeBuilder.scene = scene
  shadeBuilder.camera = cam
  shadeBuilder.build()
  const shadePrivateBytes = measurePrivateBytes(shadeBuilder.fragmentShader)
  assert.ok(shadePrivateBytes <= 2048, `HalfResShade FS var<private> (${shadePrivateBytes}B) must be <= 2048B`)

  const compMat = new WebGPU.NodeMaterial()
  compMat.fragmentNode = optics.outputNode
  const compBuilder = new WebGPU.WGSLNodeBuilder(new WebGPU.QuadMesh(compMat), renderer)
  compBuilder.scene = scene
  compBuilder.camera = cam
  compBuilder.build()
  const compPrivateBytes = measurePrivateBytes(compBuilder.fragmentShader)
  assert.ok(compPrivateBytes <= 2048, `Composite FS var<private> (${compPrivateBytes}B) must be <= 2048B`)

  // Zero-reallocation DRS on half-res shadeTarget
  let shadeDisposals = 0
  const origShadeDispose = sn._target.dispose.bind(sn._target)
  sn._target.dispose = () => { shadeDisposals++; origShadeDispose() }

  optics.setRenderScale(0.8)
  assert.equal(shadeDisposals, 0, 'DRS step must NEVER dispose HalfResShade RenderTarget')
  assert.equal(sn._target.width, 1065)
  assert.equal(sn._target.height, 634)
  assert.deepEqual(
    [sn._target.viewport.x, sn._target.viewport.y, sn._target.viewport.z, sn._target.viewport.w],
    [0, 0, Math.ceil(Math.round(2130 * 0.8) / 2), Math.ceil(Math.round(1267 * 0.8) / 2)],
    'DRS 0.8 must scale HalfResShade viewport to ceil(sw/2) x ceil(sh/2)',
  )
  assert.equal(sn._target.scissorTest, true)

  optics.setRenderScale(1)
  assert.equal(shadeDisposals, 0)
  assert.deepEqual(
    [sn._target.viewport.x, sn._target.viewport.y, sn._target.viewport.z, sn._target.viewport.w],
    [0, 0, 1065, 634],
  )
  assert.equal(sn._target.scissorTest, false)

  // Verify HalfResShade skips completely (0 render passes) on q<=1 and runs 1 pass on q===2
  const origPipeRender = WebGPU.RenderPipeline.prototype.render
  WebGPU.RenderPipeline.prototype.render = () => {}
  try {
    optics.resize(1)
    optics.render(scene, cam, 0, { sun: new WebGPU.Vector3(0.4, 0.7, -0.5), night: 0, cloud: 0 })
    const passesBeforeQ1 = renderer.passes.length
    sn.updateBefore({ renderer })
    assert.equal(renderer.passes.length, passesBeforeQ1, 'HalfResShadeNode must dispatch 0 passes on q<=1')

    optics.resize(2)
    optics.render(scene, cam, 0, { sun: new WebGPU.Vector3(0.4, 0.7, -0.5), night: 0, cloud: 0 })
    sn.updateBefore({ renderer })
    assert.equal(renderer.passes.length, passesBeforeQ1 + 1, 'HalfResShadeNode must dispatch 1 half-res pass on q===2')
    assert.equal(renderer.passes[renderer.passes.length - 1].rt, 'HalfResShade.indirect')
  } finally {
    WebGPU.RenderPipeline.prototype.render = origPipeRender
  }

  optics.dispose()
})
