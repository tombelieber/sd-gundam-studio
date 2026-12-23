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
      utils: {
        hasReversedDepthBuffer: () => false,
        getTextureSampleData: (tex) => {
          const s = tex?.renderTarget?.samples || 1
          const isMSAA = s > 1 && !tex?.isDepthTexture && !tex?.isFramebufferTexture
          return { samples: s, primarySamples: isMSAA ? 1 : s, isMSAA }
        },
      },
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

test('lensTSL matches Prod MSAA policy (4x on q=2, 0x on q<=1), rebuilds pipeline cleanly on MSAA sampleCount changes, and keeps DRS zero-reallocation', t => {
  const restore = setTslRuntime({ WebGPU, TSL }, true)
  t.after(restore)

  const renderer = makeMockRenderer(2130, 1267, { samples: 0, sceneSamples: 4 })
  const optics = lensTSL(renderer, { keepHdrOnDrop: true })
  const scene = new WebGPU.Scene()
  const cam = new WebGPU.PerspectiveCamera(54, 2130 / 1267, 0.14, 3500)

  // Start at q=2 ("高") -> 4x MSAA
  optics.resize(2)
  optics.prepare(scene, cam)
  const fbQ2 = optics.frameBuffer
  const pipeQ2 = optics.postProcessing
  const shadeQ2 = optics.shadeNode
  const bloomQ2 = optics.bloomNode
  assert.equal(fbQ2.samples, 4, 'q=2 must enable 4x MSAA from renderer.userData.sceneSamples')
  assert.equal(fbQ2.width, 2130)
  assert.equal(fbQ2.height, 1267)

  // Track RT disposals across DRS steps & quality transitions
  let fbQ2Disposals = 0
  const origFbQ2Dispose = fbQ2.dispose.bind(fbQ2)
  fbQ2.dispose = () => { fbQ2Disposals++; origFbQ2Dispose() }

  // DRS steps at q=2 must NEVER dispose RT, rebuild pipeline, or change MSAA
  optics.setRenderScale(0.85)
  optics.setRenderScale(0.75)
  optics.setRenderScale(1)
  assert.equal(fbQ2Disposals, 0, 'DRS steps must trigger 0 RT disposals')
  assert.equal(optics.frameBuffer, fbQ2)
  assert.equal(optics.postProcessing, pipeQ2)
  assert.equal(optics.frameBuffer.samples, 4)

  // Verify real WGSL depth texture type switches cleanly across q=2 -> q=1 -> q=0 -> q=2
  const compileCompositeWgsl = () => {
    const m = new WebGPU.NodeMaterial()
    m.fragmentNode = optics.outputNode
    const b = new WebGPU.WGSLNodeBuilder(new WebGPU.QuadMesh(m), renderer)
    b.scene = scene
    b.camera = cam
    b.build()
    m.dispose()
    return b.fragmentShader
  }
  const wgslQ2 = compileCompositeWgsl()
  assert.match(wgslQ2, /\btexture_depth_multisampled_2d\b/, 'q=2 4x MSAA must bind multisampled depth texture')
  assert.ok(measurePrivateBytes(wgslQ2) <= 1200, `q=2 Composite FS var<private> (${measurePrivateBytes(wgslQ2)}B) must be <= 1200B`)

  // Dropping to q=1 ("中") switches MSAA 4x -> 0x: must cleanly rebuild scenePass, HalfResShadeNode,
  // DualBandBloomNode, and RenderPipeline so WebGPU BindGroupLayouts never mismatch depth sampleCount.
  optics.resize(1)
  const fbQ1 = optics.frameBuffer
  const pipeQ1 = optics.postProcessing
  const shadeQ1 = optics.shadeNode
  const bloomQ1 = optics.bloomNode
  assert.equal(fbQ2Disposals, 1, 'old 4x MSAA scenePass.renderTarget must be disposed on q=2 -> q=1 rebuild')
  assert.notEqual(fbQ1, fbQ2, 'q=2 -> q=1 must allocate fresh 0x MSAA RenderTarget')
  assert.notEqual(pipeQ1, pipeQ2, 'q=2 -> q=1 must rebuild RenderPipeline to flush old multisampled BindGroupLayout')
  assert.notEqual(shadeQ1, shadeQ2, 'q=2 -> q=1 must rebuild HalfResShadeNode bound to new depthTexture')
  assert.notEqual(bloomQ1, bloomQ2, 'q=2 -> q=1 must rebuild DualBandBloomNode bound to new colorTexture')
  assert.equal(fbQ1.samples, 0, 'q=1 must drop MSAA to 0x (matching Prod lens.mjs)')
  const wgslQ1 = compileCompositeWgsl()
  assert.match(wgslQ1, /\btexture_depth_2d\b/, 'q=1 0x MSAA must bind single-sample texture_depth_2d')
  assert.doesNotMatch(wgslQ1, /\btexture_depth_multisampled_2d\b/, 'q=1 must NOT retain stale multisampled depth binding')
  assert.ok(measurePrivateBytes(wgslQ1) <= 2048, 'q=1 Composite FS var<private> must be <= 2048B')

  // Track disposals on q=1 RT across DRS & q=0 drop (same 0x MSAA -> no rebuild!)
  let fbQ1Disposals = 0
  const origFbQ1Dispose = fbQ1.dispose.bind(fbQ1)
  fbQ1.dispose = () => { fbQ1Disposals++; origFbQ1Dispose() }

  optics.setRenderScale(0.8)
  optics.setRenderScale(1)
  assert.equal(fbQ1Disposals, 0, 'DRS steps at q=1 must trigger 0 RT disposals')

  // Dropping to q=0 ("低") keeps 0x MSAA with 0 rebuilds and 0 disposals
  optics.resize(0)
  assert.equal(optics.frameBuffer, fbQ1)
  assert.equal(optics.postProcessing, pipeQ1)
  assert.equal(optics.frameBuffer.samples, 0, 'q=0 must keep 0x MSAA')
  assert.equal(fbQ1Disposals, 0)

  // Switching back to q=2 ("高") alongside a drawing-buffer resize cleanly rebuilds pipeline once at 4x MSAA
  renderer.domElement.width = 1600
  renderer.domElement.height = 900
  optics.resize(2)
  assert.equal(fbQ1Disposals, 1, 'old 0x MSAA RenderTarget must be disposed cleanly once on q=0 -> q=2 rebuild')
  assert.notEqual(optics.frameBuffer, fbQ1)
  assert.notEqual(optics.postProcessing, pipeQ1)
  assert.equal(optics.frameBuffer.samples, 4, 'q=2 must restore 4x MSAA')
  assert.equal(optics.frameBuffer.width, 1600)
  assert.equal(optics.frameBuffer.height, 900)
  const wgslQ2Restored = compileCompositeWgsl()
  assert.match(wgslQ2Restored, /\btexture_depth_multisampled_2d\b/, 'q=0 -> q=2 must cleanly rebind multisampled depth texture')

  optics.dispose()
})

test('lensTSL default WebGPU constant-1x (sceneSamples: 0) keeps q=2 -> q=1 -> q=0 -> q=2 at 0 RT disposals, 0 pipeline rebuilds, and <= 1200B var<private>', t => {
  const restore = setTslRuntime({ WebGPU, TSL }, true)
  t.after(restore)

  const renderer = makeMockRenderer(1440, 900, { samples: 0, sceneSamples: 0 })
  const optics = lensTSL(renderer, { keepHdrOnDrop: true })
  const scene = new WebGPU.Scene()
  const cam = new WebGPU.PerspectiveCamera(54, 1440 / 900, 0.14, 3500)

  optics.resize(2)
  optics.prepare(scene, cam)
  const fb = optics.frameBuffer
  const pipe = optics.postProcessing
  const shade = optics.shadeNode
  const bloom = optics.bloomNode
  assert.equal(fb.samples, 0, 'constant-1x WebGPU default must stay 0x MSAA at q=2')

  let disposals = 0
  const origDispose = fb.dispose.bind(fb)
  fb.dispose = () => { disposals++; origDispose() }

  // Full Oracle 2 quality sweep: q=2 -> q=1 -> q=0 -> q=2 must incur ZERO RT disposals & ZERO pipeline rebuilds
  for (const q of [1, 0, 2, 1, 2]) {
    optics.resize(q)
    assert.equal(optics.frameBuffer, fb, `q=${q} must reuse scenePass.renderTarget`)
    assert.equal(optics.postProcessing, pipe, `q=${q} must reuse RenderPipeline (0 PSO invalidations)`)
    assert.equal(optics.shadeNode, shade, `q=${q} must reuse HalfResShadeNode`)
    assert.equal(optics.bloomNode, bloom, `q=${q} must reuse DualBandBloomNode`)
    assert.equal(optics.frameBuffer.samples, 0)
  }
  assert.equal(disposals, 0, 'constant-1x quality sweep must trigger 0 RT disposals')

  // Verify Composite FS (with 1-pass contrast-gated edgeFilterAA) compiles cleanly <= 1200B var<private>
  const m = new WebGPU.NodeMaterial()
  m.fragmentNode = optics.outputNode
  const b = new WebGPU.WGSLNodeBuilder(new WebGPU.QuadMesh(m), renderer)
  b.scene = scene
  b.camera = cam
  b.build()
  m.dispose()
  const compBytes = measurePrivateBytes(b.fragmentShader)
  assert.match(b.fragmentShader, /\btexture_depth_2d\b/)
  assert.doesNotMatch(b.fragmentShader, /\btexture_depth_multisampled_2d\b/)
  assert.ok(compBytes <= 1200, `1x Composite FS var<private> (${compBytes}B) must be <= 1200B`)
  assert.equal(/\btextureSample\s*\(/.test(b.fragmentShader), false, 'Composite FS must use level(0) / explicit LOD with 0 non-level textureSample inside branches')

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
    optics.shadeNode.setup({ getSharedContext: () => ({}) })
    optics.shadeNode.updateBefore({ renderer })
    assert.equal(renderer.passes.length, passesBeforeQ1, 'HalfResShadeNode must dispatch 0 passes on q<=1')

    optics.resize(2)
    optics.render(scene, cam, 0, { sun: new WebGPU.Vector3(0.4, 0.7, -0.5), night: 0, cloud: 0 })
    optics.shadeNode.setup({ getSharedContext: () => ({}) })
    optics.shadeNode.updateBefore({ renderer })
    assert.equal(renderer.passes.length, passesBeforeQ1 + 1, 'HalfResShadeNode must dispatch 1 half-res pass on q===2')
    assert.equal(renderer.passes[renderer.passes.length - 1].rt, 'HalfResShade.indirect')
  } finally {
    WebGPU.RenderPipeline.prototype.render = origPipeRender
  }

  optics.dispose()
})
