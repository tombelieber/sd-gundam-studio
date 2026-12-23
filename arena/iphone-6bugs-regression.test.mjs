import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'

import { setTslRuntime } from './renderer-backend.mjs'
import { createBreachField } from './breach-field.mjs'
import { skyline } from './skyline.mjs'
import { districtWeather } from './survey-light.mjs'
import { facadeMaterial } from './lm-materials.mjs'
import { masonry } from './shore-masonry.mjs'
import { asphalt } from './roads-markings.mjs'
import { ruinMaterial } from './ruins-light.mjs'
import { finishFindlay } from './findlay-finish.mjs'
import { railwayStone } from './tram-stone.mjs'
import { brush } from './fx-brush.mjs'
import { dustClouds } from './demolition-effects-dust.mjs'
import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { createComputeFx } from './compute-fx.mjs'
import { dockFinish } from './shore-finish.mjs'
import { waterlinePaint } from './shore-wear.mjs'
import { lensTSL } from './lens-tsl.mjs'
import {
  THERMAL_INTERVAL_MS,
  THERMAL_DURATION_MS,
  createIosProMotionController,
} from './ios-promotion.mjs'

// Apple WebKit WebGPU enforces a hard 8,192B var<private> limit per shader stage.
// Keep every compiled fragment shader strictly under 2,048B (4x headroom).
const WEBKIT_PRIVATE_MEM_BUDGET_BYTES = 2048

const WGSL_TYPE_BYTES = {
  f32: 4, i32: 4, u32: 4, bool: 4,
  vec2f: 8, vec3f: 12, vec4f: 16,
  mat2x2f: 16, mat3x3f: 48, mat4x4f: 64,
}

// Shared across ALL pipeline builds (just like real WebGPURenderer) so Three.js r185's
// `_functionNodeCache.get(backend)` is actively exercised across multi-pass builds!
const SHARED_BACKEND = {
  isWebGPUBackend: true,
  coordinateSystem: WebGPU.WebGPUCoordinateSystem,
  device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
  utils: {
    hasReversedDepthBuffer: () => false,
    getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }),
  },
  capabilities: {
    getUniformBufferLimit: () => 65536,
    getMaxAnisotropy: () => 4,
  },
  getUniformBufferLimit: () => 65536,
  getMaxAnisotropy: () => 4,
  hasFeature: () => true,
}

function makeMockWebGPURenderer() {
  let rt = null
  return {
    autoClear: true,
    xr: { enabled: false },
    shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false, type: T.PCFSoftShadowMap },
    backend: SHARED_BACKEND,
    library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
    lighting: { enabled: false },
    contextNode: TSL.context({}),
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.NoToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getDrawingBufferSize: v => v.set(1280, 720),
    getPixelRatio: () => 1,
    hasFeature: () => true,
    getContext: () => ({}),
    nodes: { hasFog: () => false },
    getRenderTarget: () => rt,
    getOutputRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => null,
    setRenderTarget(t) { rt = t },
    render() {},
    initRenderTarget() {},
  }
}

function verifySingleBuild(label, obj) {
  const b = new WebGPU.WGSLNodeBuilder(obj, makeMockWebGPURenderer())
  b.scene = new T.Scene()
  b.camera = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  b.build()
  const fs = b.fragmentShader || ''
  assert.ok(fs.length > 0, `${label}: empty fragment WGSL`)
  let bytes = 0
  for (const m of fs.matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
    const t = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
    bytes += WGSL_TYPE_BYTES[t] || 16
  }
  assert.ok(
    bytes <= WEBKIT_PRIVATE_MEM_BUDGET_BYTES,
    `${label}: FS var<private> = ${bytes}B exceeds ${WEBKIT_PRIVATE_MEM_BUDGET_BYTES}B WebKit budget`,
  )
  assert.equal(
    /\bif\s*\([^\n]*\)\s*\{[^}]*\btextureSample\s*\(/.test(fs),
    false,
    `${label}: found non-uniform textureSample() without Level inside if block`,
  )
  // Verify EVERY referenced nodeUniformN & object.nodeUniformN is actually declared in this pass's WGSL
  // (catches Three.js r185 _functionNodeCache cross-pipeline uniform leaks!).
  const declaredGlobals = new Set()
  for (const m of fs.matchAll(/var\s+(nodeUniform\d+)\s*:/g)) declaredGlobals.add(m[1])
  const objStructMatch = fs.match(/struct objectStruct\s*\{([\s\S]*?)\};/)
  const declaredObjFields = new Set()
  if (objStructMatch) {
    for (const m of objStructMatch[1].matchAll(/\b(nodeUniform\d+)\s*:/g)) declaredObjFields.add(m[1])
  }
  const declaredAll = new Set([...declaredGlobals, ...declaredObjFields])
  for (const m of fs.matchAll(/\bobject\.(nodeUniform\d+)\b/g)) {
    assert.ok(declaredObjFields.has(m[1]), `${label}: missing object.${m[1]} in objectStruct (stale _functionNodeCache?)`)
  }
  for (const m of fs.matchAll(/\b(nodeUniform\d+)\b/g)) {
    assert.ok(declaredAll.has(m[1]), `${label}: unresolved ${m[1]} in fragment WGSL (stale _functionNodeCache?)`)
  }
  // Verify no duplicate WGSL fn declarations in one stage
  const fnNames = new Set()
  for (const m of fs.matchAll(/^fn\s+(\w+)\s*\(/gm)) {
    assert.equal(fnNames.has(m[1]), false, `${label}: duplicate WGSL function fn ${m[1]}()`)
    fnNames.add(m[1])
  }
  return { bytes, fs }
}

function measureFragmentPrivateBytes(label, meshOrMat) {
  const obj = meshOrMat.isObject3D ? meshOrMat : new T.Mesh(new T.BoxGeometry(1, 1, 1), meshOrMat)
  // Build TWICE on the shared backend (simulating main pass + mirror/shadow pass)
  verifySingleBuild(`${label} [pass 1]`, obj)
  return verifySingleBuild(`${label} [pass 2]`, obj)
}

test('Bug #1 & #5: breached city, roadside, demolition, and compute shaders stay <= 2048B var<private> with uniform WGSL', async t => {
  const restore = setTslRuntime({ WebGPU, TSL })
  t.after(restore)

  const dummyTex = new WebGPU.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  const shared = {
    sun: { value: new WebGPU.Vector3(0, 1, 0) },
    climate: { value: new WebGPU.Vector4(1, 1, 0, 0) },
    sky: { value: new WebGPU.Color(0.5, 0.7, 1) },
    air: { value: new WebGPU.Color(0.6, 0.7, 0.8) },
    reflection: { value: 1 },
    panorama: { value: dummyTex },
    grain: { value: dummyTex },
    time: { value: 0 },
    wind: { value: new WebGPU.Vector2(1, 0) },
    fade: { value: new WebGPU.Vector2(100, 1000) },
  }

  const skyScene = new T.Scene()
  const breaches = createBreachField(skyScene)

  // 1. survey-light (breached)
  const svWeather = districtWeather(shared)
  const svGeo = new T.BoxGeometry(1, 1, 1)
  svGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  svGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  svGeo.setAttribute('site', new T.BufferAttribute(new Float32Array(96), 4))
  svGeo.setAttribute('exposureSeed', new T.BufferAttribute(new Float32Array(24), 1))
  svGeo.setAttribute('surfaceClass', new T.BufferAttribute(new Float32Array(24), 1))
  const svMat = svWeather.material(dummyTex, { id: 0, west: 0, east: 100, north: 0, south: 100 })
  const svMesh = new T.Mesh(svGeo, svMat)
  breaches.mesh(svMesh)
  measureFragmentPrivateBytes('survey-light (breached)', svMesh)

  // 2. skyline (breached)
  skyline(skyScene)
  const buildingsGroup = skyScene.children.find(c => c.name === 'Victoria Harbour buildings')
  assert.ok(buildingsGroup, 'Expected Victoria Harbour buildings group')
  const realSkylineMesh = buildingsGroup.children.find(c => c.isMesh && c.userData?.surveyDistrict !== undefined)
  assert.ok(realSkylineMesh, 'Expected real skyline mesh')
  breaches.mesh(realSkylineMesh)
  measureFragmentPrivateBytes('skyline (breached)', realSkylineMesh)

  // 3. lm-materials (breached)
  const lmRes = facadeMaterial(skyScene)
  const lmGeo = new T.BoxGeometry(1, 1, 1)
  lmGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  lmGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  lmGeo.setAttribute('panel', new T.BufferAttribute(new Float32Array(96), 4))
  lmGeo.setAttribute('landmark', new T.BufferAttribute(new Float32Array(24), 1))
  const lmMesh = new T.Mesh(lmGeo, lmRes.material)
  breaches.mesh(lmMesh)
  measureFragmentPrivateBytes('lm-materials (breached)', lmMesh)

  // 4. shore-masonry (breached)
  const smMat = masonry(dummyTex, null)
  const smGeo = new T.BoxGeometry(1, 1, 1)
  smGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  smGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  const smMesh = new T.Mesh(smGeo, smMat)
  breaches.mesh(smMesh)
  measureFragmentPrivateBytes('shore-masonry (breached)', smMesh)

  // 5. roads-markings (breached)
  const rmLighting = {
    uniforms: {
      uRoadNight: { value: 0 },
      uRoadWet: { value: 0 },
      uRoadSun: { value: new T.Vector3(0, 1, 0) },
      uRoadGlow: { value: dummyTex },
      uRoadGlowRect: { value: new T.Vector4(0, 0, 100, 100) },
      uRoadShops: { value: 0 },
      uRoadQual: { value: 2 },
    }
  }
  const rmMat = asphalt(rmLighting, null)
  const rmGeo = new T.BoxGeometry(1, 1, 1)
  rmGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  rmGeo.setAttribute('marking', new T.BufferAttribute(new Float32Array(96), 4))
  const rmMesh = new T.Mesh(rmGeo, rmMat)
  breaches.mesh(rmMesh)
  measureFragmentPrivateBytes('roads-markings (breached)', rmMesh)

  // 6. ruins-light (breached)
  const ruinMat = ruinMaterial({ grain: { value: dummyTex }, rooms: { value: dummyTex }, ...shared })
  const ruinGeo = new T.BoxGeometry(1, 1, 1)
  ruinGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  ruinGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  const ruinMesh = new T.Mesh(ruinGeo, ruinMat)
  breaches.mesh(ruinMesh)
  measureFragmentPrivateBytes('ruins-light (breached)', ruinMesh)

  // 7. findlay-finish (breached)
  const flMat = new WebGPU.MeshStandardNodeMaterial()
  finishFindlay(flMat)
  const flGeo = new T.BoxGeometry(1, 1, 1)
  flGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  flGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  const flMesh = new T.Mesh(flGeo, flMat)
  breaches.mesh(flMesh)
  measureFragmentPrivateBytes('findlay-finish (breached)', flMesh)

  // 8. tram-stone (breached)
  const tsMat = new WebGPU.MeshStandardNodeMaterial()
  railwayStone(tsMat)
  const tsGeo = new T.BoxGeometry(1, 1, 1)
  tsGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  tsGeo.setAttribute('finish', new T.BufferAttribute(new Float32Array(96), 4))
  const tsMesh = new T.Mesh(tsGeo, tsMat)
  breaches.mesh(tsMesh)
  measureFragmentPrivateBytes('tram-stone (breached)', tsMesh)

  // 9. fx-brush sprite
  const fxScene = new T.Scene()
  brush(fxScene)
  const fxMesh = fxScene.children.find(c => c.isMesh)
  assert.ok(fxMesh, 'Expected fx-brush mesh')
  measureFragmentPrivateBytes('fx-brush', fxMesh)

  // 10-11. Demolition dust & mesh
  const dustScene = new T.Scene()
  dustClouds(dustScene, shared)
  measureFragmentPrivateBytes('demolition-effects-dust', dustScene.children[0])

  const dmScene = new T.Scene()
  rubbleMesh(dmScene, shared)
  const dmMesh = dmScene.children.find(c => c.isMesh)
  assert.ok(dmMesh, 'Expected demolition mesh')
  measureFragmentPrivateBytes('demolition-effects-mesh', dmMesh)

  // 12. Compute FX
  const cfxScene = new T.Scene()
  const cfx = createComputeFx(cfxScene, { renderer: { isWebGPURenderer: true } })
  measureFragmentPrivateBytes('compute-fx', cfx.mesh)

  // 13-14. Roadside shore-finish & shore-wear
  const dockMat = dockFinish(dummyTex)
  const dockGeo = new T.BoxGeometry(1, 1, 1)
  dockGeo.setAttribute('glazing', new T.BufferAttribute(new Float32Array(24), 1))
  dockGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  measureFragmentPrivateBytes('shore-finish', new T.Mesh(dockGeo, dockMat))

  const wear = waterlinePaint(dummyTex)
  const wearGeo = new T.BoxGeometry(1, 1, 1)
  wearGeo.setAttribute('alloy', new T.BufferAttribute(new Float32Array(24), 1))
  wearGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(72), 3))
  measureFragmentPrivateBytes('shore-wear', new T.Mesh(wearGeo, wear.material))

  breaches.dispose?.()
})

test('Bug #5: lensTSL DRS uses zero-reallocation viewport scaling without RT disposal or crosshair/vignette shift', t => {
  const restore = setTslRuntime({ WebGPU, TSL })
  t.after(restore)

  const fakeRenderer = {
    isWebGPURenderer: true,
    domElement: { width: 1280, height: 720 },
    samples: 0,
    toneMappingExposure: 1.05,
    getOutputBufferType: () => WebGPU.HalfFloatType,
    setRenderTarget() {},
  }
  const lens = lensTSL(fakeRenderer)
  const scene = new WebGPU.Scene()
  const cam = new WebGPU.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  lens.prepare(scene, cam)
  const fbBefore = lens.frameBuffer
  let disposeCount = 0
  const origDispose = fbBefore.dispose.bind(fbBefore)
  fbBefore.dispose = () => { disposeCount++; origDispose() }

  lens.setRenderScale(0.75)

  assert.equal(lens.renderScale, 0.75)
  assert.equal(lens.frameBuffer, fbBefore, 'DRS step must preserve the exact RenderTarget instance')
  assert.equal(disposeCount, 0, 'DRS step must NEVER dispose/reallocate scenePass.renderTarget (preserves RenderContext.id)')
  assert.equal(lens.frameBuffer.width, 1280, 'scenePass.renderTarget must stay at full drawing-buffer width (1280)')
  assert.equal(lens.frameBuffer.height, 720, 'scenePass.renderTarget must stay at full drawing-buffer height (720)')
  assert.deepEqual(
    [lens.frameBuffer.viewport.x, lens.frameBuffer.viewport.y, lens.frameBuffer.viewport.z, lens.frameBuffer.viewport.w],
    [0, 0, 960, 540],
    'DRS 0.75 must render into (0, 0, 960, 540) viewport',
  )
  assert.deepEqual(
    [lens.frameBuffer.scissor.x, lens.frameBuffer.scissor.y, lens.frameBuffer.scissor.z, lens.frameBuffer.scissor.w],
    [0, 0, 960, 540],
    'DRS 0.75 must scissor to (0, 0, 960, 540)',
  )
  assert.equal(lens.frameBuffer.scissorTest, true, 'DRS < 1 must enable scissorTest on scenePass.renderTarget')

  lens.setRenderScale(1)
  assert.equal(disposeCount, 0, 'returning to renderScale = 1 must NOT dispose scenePass.renderTarget')
  assert.deepEqual(
    [lens.frameBuffer.viewport.x, lens.frameBuffer.viewport.y, lens.frameBuffer.viewport.z, lens.frameBuffer.viewport.w],
    [0, 0, 1280, 720],
    'renderScale = 1 must restore full viewport (0, 0, 1280, 720)',
  )
  assert.equal(lens.frameBuffer.scissorTest, false, 'renderScale = 1 must disable scissorTest')

  const lensSrc = fs.readFileSync(new URL('./lens-tsl.mjs', import.meta.url), 'utf8')
  assert.match(lensSrc, /scenePass\.setResolutionScale\?\.\(1\)/, 'lens-tsl must pin PassNode resolutionScale to 1')
  assert.equal(/setResolutionScale\?\.\(renderScale\)/.test(lensSrc), false, 'lens-tsl must never pass renderScale to setResolutionScale (triggers RT reallocation + RenderContext.id churn)')
  assert.match(lensSrc, /scenePass\.setViewport\?\.\(0,\s*0,\s*sw,\s*sh\)/, 'lens-tsl must apply DRS via PassNode.setViewport')
  assert.match(lensSrc, /uUvScale\.value\.set\(sw \/ w,\s*sh \/ h\)/, 'lens-tsl must sample active viewport sub-rect via uUvScale')
  assert.match(lensSrc, /const radius = uvScreen\.sub\(0\.5\)/, 'vignette must stay centered on full-screen uvScreen (0.5, 0.5) under DRS')
  assert.match(lensSrc, /const rel = uvScreen\.sub\(0\.5\)\.mul\(safeAspect\)/, 'velocityPass must stay centered on full-screen uvScreen (0.5, 0.5) under DRS')

  // Verify shore-crown uses 4-byte aligned Float32Array (not Uint8Array) for WebGPU vertex buffer stride
  const crownSrc = fs.readFileSync(new URL('./shore-crown.mjs', import.meta.url), 'utf8')
  assert.match(crownSrc, /new Float32Array\(sites\.length\)/, 'shore-crown flags attribute must use 4-byte aligned Float32Array')
  assert.equal(/new Uint8Array\(sites\.length\)/.test(crownSrc), false)
})

test('Bug #2: iOS 120Hz ProMotion tolerates 60Hz Worker frames without false thermalBackoff and auto-recovers', () => {
  assert.ok(THERMAL_INTERVAL_MS >= 24, `THERMAL_INTERVAL_MS (${THERMAL_INTERVAL_MS}) must be >= 24ms so 60Hz (16.67ms) never falsely trips`)
  const ctrl = createIosProMotionController({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true,
    scheduleFrame: () => 1,
    cancelFrame() {},
  })
  ctrl.setActive({ combat: true, paused: false, hidden: false })

  // 5 seconds of 60Hz (16.67ms) must NEVER trip thermalBackoff
  for (let i = 0; i < 300; i++) {
    assert.equal(ctrl.recordFrameInterval(16.67), false)
  }
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)

  // Sustained thermal throttle (28ms > 24ms for > 3000ms after 32-sample window shifts) DOES trip
  let tripped = false
  for (let i = 0; i < Math.ceil(THERMAL_DURATION_MS / 28) + 40; i++) {
    if (ctrl.recordFrameInterval(28)) { tripped = true; break }
  }
  assert.equal(tripped, true)
  assert.equal(ctrl.getState().thermalBackoff, true)

  // Sustained smooth frames (16ms <= 18.5ms for > 4000ms) auto-recover
  for (let i = 0; i < 260; i++) ctrl.recordFrameInterval(16)
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)

  // suspend() + resume() round-trip works cleanly
  ctrl.suspend('p95-exceeded')
  assert.equal(ctrl.isSuspended(), true)
  assert.equal(ctrl.getState().wakeActive, false)
  ctrl.resume()
  assert.equal(ctrl.isSuspended(), false)
  assert.equal(ctrl.getState().wakeActive, true)
  ctrl.dispose()

  const workerSrc = fs.readFileSync(new URL('./render-worker-entry.mjs', import.meta.url), 'utf8')
  assert.match(workerSrc, /const canSubFrame = !pendingFrame &&/, 'render-worker-entry must extrapolate 120Hz sub-frames inside native Worker rAF')
  assert.equal(/midFrameTimer/.test(workerSrc), false, 'render-worker-entry must NEVER call renderer.render() via setTimeout off-rAF (races WebKit OffscreenCanvas swapchain)')

  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')
  assert.match(mainSrc, /ios120GraceSec>=3\.0/, 'main.mjs must apply grace window before suspending adaptive ios120 on p95')
  assert.match(mainSrc, /suspend\?\.\('os-60hz-cap'\)/, 'main.mjs must permanently suspend adaptive wake if OS clamps rAF at 60Hz')
  assert.match(mainSrc, /controls\.iosPromotion\?\.resume\?\.\(\)/, 'main.mjs must auto-resume iosPromotion after p95 recovery')
})

test('Bug #3 & #6: Join Free Flight never blocks synchronously, rchat-log avoids pilot-tools, debris never renders white squares', () => {
  const airspaceSrc = fs.readFileSync(new URL('./airspace.mjs', import.meta.url), 'utf8')
  const prepareFlightBody = airspaceSrc.slice(
    airspaceSrc.indexOf('function prepareFlight()'),
    airspaceSrc.indexOf('async function prepareFlightAsync()'),
  )
  assert.equal(/warmWebGpuCombatPass\s*\(/.test(prepareFlightBody), false, 'prepareFlight() must NOT run synchronous warmWebGpuCombatPass()')
  assert.equal(/renderer\.render\s*\(/.test(prepareFlightBody), false, 'prepareFlight() must NOT call synchronous renderer.render()')
  assert.match(airspaceSrc, /warmWebGpuCombatPassAsync/, 'airspace.mjs must use non-blocking compileAsync warmup')

  const chatCss = fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8')
  assert.match(
    chatCss,
    /@media \(max-height: 499px\) and \(orientation: landscape\)[\s\S]*?\.rchat-root:not\(\.is-open\) \.rchat-log\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?\+\s*106px/,
    'landscape .rchat-log must sit right of Emote/Chat so it never overlaps top-left .pilot-tools',
  )

  const computeSrc = fs.readFileSync(new URL('./compute-fx.mjs', import.meta.url), 'utf8')
  assert.equal(
    /max\(TSL\.abs\(q\.x\),\s*TSL\.abs\(q\.y\)\)/.test(computeSrc),
    false,
    'compute-fx debris must never render a sharp square box under additive blending',
  )
})
