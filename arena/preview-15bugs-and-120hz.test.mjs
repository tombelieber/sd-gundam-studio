import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { closeVehicle } from './roads-coat.mjs'
import { vehicleMesh } from './roads-fleet.mjs'
import { createBreachField } from './breach-field.mjs'
import { releaseDataTextureOnUpload, releaseImageOnUpload } from './texture-memory.mjs'
import { chase } from './chase.mjs'
import { spawnDragoonFollow, getDragoonPods } from './sim-wasm-host.mjs'
import { arsenal } from './arsenal.mjs'
import { TELEMETRY_FLOATS, packTelemetry, unpackTelemetry } from './render-worker-protocol.mjs'
import { createIosProMotionController } from './ios-promotion.mjs'
import { drawSniperScope } from './sniper-scope.mjs'

const spectrumEntry = import.meta.resolve('../stage/spectrum.js')
const spectrumHook = registerHooks({
  load(url, context, next) {
    if (url !== spectrumEntry) return next(url, context)
    const res = buildSync({
      entryPoints: [fileURLToPath(spectrumEntry)],
      bundle: true,
      format: 'esm',
      write: false,
      external: ['three'],
      target: 'es2022',
    })
    return { shortCircuit: true, format: 'module', source: res.outputFiles[0].text }
  },
})
const { spectrum } = await import('../stage/spectrum.js')
spectrumHook.deregister()

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

function makeFakeRenderer() {
  return {
    isWebGPURenderer: true,
    backend: {
      isWebGPUBackend: true,
      capabilities: { getUniformBufferLimit: () => 65536 },
      getMaxAnisotropy: () => 16,
      hasFeature: () => false,
      utils: {
        getTextureSampleData: () => ({ primarySamples: 1, isUnfilterable: false }),
        getTextureFormatGPU: () => 'rgba8unorm',
      },
    },
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    outputColorSpace: WebGPU.SRGBColorSpace,
    toneMapping: WebGPU.ACESFilmicToneMapping,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getRenderTarget: () => null,
    getMRT: () => null,
    getDrawingBufferSize: v => v.set(800, 600),
    getPixelRatio: () => 1,
    hasFeature: () => false,
    contextNode: { isContextNode: false },
    library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
    debug: { checkShaderErrors: false, diagnostics: { keywords: false } }, shadowMap: { enabled: false },
    nodes: { getForRenderCacheKey: () => null, modelViewMatrix: TSL.modelViewMatrix },
    toneMappingExposure: 1,
    lighting: { enabled: false },
    getOutputStructNode: () => null,
  }
}

function compileWGSL(mesh) {
  const builder = new WebGPU.WGSLNodeBuilder(mesh, makeFakeRenderer())
  builder.camera = new WebGPU.PerspectiveCamera()
  builder.build()
  return { vert: builder.vertexShader, frag: builder.fragmentShader }
}

test('roads-coat and all manual-vertexColor NodeMaterials avoid double vertexColor/instanceColor multiplication in WGSL', () => {
  withWebGPU(() => {
    const lighting = {
      uniforms: {
        uRoadWet: { value: 0 },
        uRoadNight: { value: 0 },
        uRoadNeon: { value: null },
        uRoadShops: { value: 0 },
        uRoadRect: { value: new T.Vector4(0, 0, 1, 1) },
      },
    }
    const coat = closeVehicle(0, lighting, null)
    const coatMat = coat.material || coat
    assert.equal(coatMat.vertexColors, false, 'roads-coat NodeMaterial must not enable vertexColors auto-multiply')

    const geo = new T.BoxGeometry(1, 1, 1)
    const n = geo.attributes.position.count
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).fill(0.8), 3))
    geo.setAttribute('finish', new T.BufferAttribute(new Float32Array(n * 2).fill(1), 2))
    geo.setAttribute('drive', new T.InstancedBufferAttribute(new Float32Array(8), 4))
    const im = new T.InstancedMesh(geo, coatMat, 2)
    im.setColorAt(0, new T.Color(0.8, 0.1, 0.1))
    im.setColorAt(1, new T.Color(0.1, 0.3, 0.8))

    const { vert, frag } = compileWGSL(im)
    assert.doesNotMatch(frag, /DiffuseColor\s*=\s*\(\s*vec4<f32>\(\s*vInstanceColor/, 'roads-coat must not auto-multiply vInstanceColor in setupDiffuseColor')
    assert.match(vert, /instanceIndex \* 3/, 'roads-coat must read instanceColor via StorageBufferAttribute indexed by instanceIndex*3 (bypassing r185 instancedBufferAttribute bug)')
    assert.ok(im.userData._wgInstColorStorage, 'roads-coat must attach _wgInstColorStorage mirror synced per frame')
    const diffuseLine = frag.split('\n').find(l => l.includes('DiffuseColor ='))
    assert.ok(diffuseLine, 'Expected DiffuseColor assignment in compiled WGSL')
    assert.doesNotMatch(diffuseLine, /vInstanceColor/, 'DiffuseColor must not double-multiply instanceColor')
    assert.doesNotMatch(diffuseLine, /nodeVarying\d+/, 'DiffuseColor must not double-multiply vertexColor')
    // Ensure instanceColor was restored on the mesh after setupDiffuseColor
    assert.ok(im.instanceColor, 'disableAutoInstanceColor must restore object.instanceColor after setupDiffuseColor')
  })

  for (const file of ['roads-fleet.mjs', 'roads-coat.mjs', 'formation.mjs', 'fx-flight.mjs', 'contact.mjs']) {
    const src = fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /instancedBufferAttribute\([^)]*instanceColor/, `${file} must not call buggy r185 instancedBufferAttribute(instanceColor)`)
    assert.match(src, /_wgInstColorStorage/, `${file} must use _wgInstColorStorage for live per-instance colors`)
  }

  // Verify TSL never hoists `normalView = ...` inside an `if (...)` branch on roads-fleet
  // (which previously left all non-window car/bus/taxi bodies with normalView = vec3(0) -> pitch black!).
  withWebGPU(() => {
    const batch = vehicleMesh(0, { value: 0 }, null)
    const { frag } = compileWGSL(batch)
    const nInitLine = frag.split('\n').find(l => l.includes('normalView = NORMAL_normalView'))
    assert.ok(nInitLine, 'Expected normalView initialization in roads-fleet fragment WGSL')
    const indentTabs = (nInitLine.match(/^\t+/)?.[0] || '').length
    assert.equal(indentTabs, 1, `normalView initialization must be at top-level function scope (1 tab), got ${indentTabs} tabs: ${nInitLine}`)
  })

  const mustBeVertexColorsFalse = [
    'roads-fleet.mjs',
    'roads-coat.mjs',
    'formation.mjs',
    'shore-crown.mjs',
    'terrain-surface.mjs',
    'terrain-canopy.mjs',
    'terrain-boughs.mjs',
    'terrain-outcrop.mjs',
    'roads-furniture.mjs',
    'tram-cars.mjs',
    'lm-materials.mjs',
    'shore-wear.mjs',
    'crowds.mjs',
    'shore-masonry.mjs',
  ]
  for (const file of mustBeVertexColorsFalse) {
    const src = fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8')
    assert.doesNotMatch(
      src,
      /new\s+(?:rt\.)?WebGPU\.Mesh(?:Standard|Lambert|Basic|Physical)NodeMaterial\(\{[^}]*vertexColors\s*:\s*true/,
      `${file} must set vertexColors: false on WebGPU NodeMaterial because colorNode already multiplies vertexColor()`
    )
  }
})

test('breach-field BREACH_INTERIOR preserves concrete baseColorNode instead of returning solid white vec3(1.0)', () => {
  withWebGPU(() => {
    const scene = new T.Scene()
    const field = createBreachField(scene)
    const interiorMat = new WebGPU.MeshStandardNodeMaterial({ color: 0x666058 })
    interiorMat.defines = { BREACH_INTERIOR: 1 }
    const geo = new T.BoxGeometry(1, 1, 1)
    const mesh = new T.Mesh(geo, interiorMat)
    field.patch(interiorMat)
    const { frag } = compileWGSL(mesh)
    // A depth pass returns vec3(1.0) constant white; BREACH_INTERIOR must sample material color!
    assert.doesNotMatch(
      frag,
      /DiffuseColor\s*=\s*vec4<f32>\(\s*vec3<f32>\(\s*1\.0,\s*1\.0,\s*1\.0\s*\)/,
      'BREACH_INTERIOR material must not collapse to solid white vec3(1.0)'
    )
  })
})

test('texture-memory WebGPU runtime protects shared DataTextures and resets disposed image texture versions', () => {
  withWebGPU(() => {
    const dt = new T.DataTexture(new Uint8Array([255, 128, 64, 255]), 1, 1)
    dt.needsUpdate = true
    assert.equal(releaseDataTextureOnUpload(dt), false, 'WebGPU must not strip static DataTexture backing store')
    assert.ok(dt.source.data instanceof Object && dt.source.data.width === 1)

    const img = { width: 64, height: 64, close() {} }
    const tex = new T.Texture(img)
    tex.version = 3
    tex.source.version = 3
    tex.userData._uploaded = true
    releaseImageOnUpload(tex)
    tex.dispose()
    assert.equal(tex.version, 0, 'Disposed WebGPU image texture must reset version to 0 to prevent mipLevelCount crash')
    assert.equal(tex.source.version, 0, 'Disposed WebGPU image texture source must reset version to 0')
  })
})

test('spectrum.emit skipGestures suppresses close muzzle Corona and Light filaments while preserving veil beam', () => {
  const group = new T.Group()
  const u = {
    lightCount: { value: 0 },
    opticalCover: { value: 0 },
    strength: { value: 1 },
    scale: { value: 1 },
    lightPoint: { value: [new T.Vector4(), new T.Vector4()] },
    lightColor: { value: [new T.Vector4(), new T.Vector4()] },
  }
  const sp = spectrum(group, u)
  sp.emit('veil', new T.Vector3(0, 0, 0), new T.Vector3(0, 0, -1), 0.14, 0.52, 3.72, 0.8, 40, true)
  sp.flush()
  const star = group.children.find(o => o.name === 'Corona')
  const band = group.children.find(o => o.name === 'Colour ribbon')
  const ink = group.children.find(o => o.name === 'Light filaments')
  assert.equal(star.visible, false, 'Scoped skipGestures must suppress close muzzle Corona star')
  assert.equal(band.visible, true, 'Scoped skipGestures must preserve volumetric Colour ribbon beam')
  assert.equal(ink.visible, false, 'Scoped skipGestures must keep Light filaments hidden (zero polygons)')
  // Confirm normal (unscoped) emit DOES populate Light filaments
  sp.clear()
  sp.emit('veil', new T.Vector3(0, 0, 0), new T.Vector3(0, 0, -1), 0.14, 0.52, 3.72, 0.8, 40, false)
  sp.flush()
  assert.equal(ink.visible, true, 'Unscoped veil emit must keep Light filaments active')

  const matSrc = fs.readFileSync(new URL('./armament-optics-material.mjs', import.meta.url), 'utf8')
  assert.match(matSrc, /exp\(q\.mul\(q\)\.mul\(-0\.94\)\)/, 'haze Gaussian must use q*q matching Studio spectrum-shaders.js')
})

test('3P chase free-aim converges onto close wall obstructions and DRAGOON follow truncates at walls', () => {
  const camera = new T.PerspectiveCamera(54, 1.6, 0.14, 3500)
  const follow = chase(camera)
  const me = { id: 0, team: 0, hp: 100, x: 12, y: 0, z: 30, vx: 0, vy: 0, vz: 0, target: -1, yaw: Math.PI, pitch: 0, weapon: 6 }
  const state = { players: [me], damageChunks: [], time: 1, events: [] }
  const input = { yaw: Math.PI, pitch: 0, weapon: 6 }
  follow.update(me, input, 1 / 60, [], 0, state, true)
  // Cargo wall sits at z=35 along +z from (12, 1.6, 30); center crosshair must project onto (12, 1.6, 35)
  const hitNdc = new T.Vector3(12, 1.6, 35).project(camera)
  assert.ok(Math.hypot(hitNdc.x, hitNdc.y) < 1e-4, `Expected 3P wall crosshair convergence < 1e-4, got (${hitNdc.x}, ${hitNdc.y})`)

  spawnDragoonFollow(state, me, [], arsenal[6])
  const pods = getDragoonPods(state)
  assert.equal(pods.length, 8)
  assert.ok(pods[0].aimAt.z <= 35.1, `Expected DRAGOON follow fallbackAim truncated at wall z=35, got z=${pods[0].aimAt.z}`)
})

test('moving-sky flips WebGPU polar Y and atmosphere uses distinct fallback textures for bank0 and bank1', () => {
  const skySrc = fs.readFileSync(new URL('./moving-sky.mjs', import.meta.url), 'utf8')
  assert.match(skySrc, /vPolar\.assign\(vec2\(uv\(\)\.x,\s*float\(1\.0\)\.sub\(uv\(\)\.y\)\)\)/, 'moving-sky WebGPU pass must flip uv.y so zenith samples zenith')

  const atmoSrc = fs.readFileSync(new URL('./atmosphere.mjs', import.meta.url), 'utf8')
  assert.match(atmoSrc, /fbBank0=makeFb2\(\),fbBank1=makeFb2\(\)/, 'atmosphere must pass distinct fallback textures for bank0 and bank1 so TSL does not deduplicate uniforms')
})

test('worker telemetry protocol carries full sniper scope state and true Worker FPS/p95, and scope never renders undefinedx', () => {
  assert.ok(TELEMETRY_FLOATS >= 92)
  const buf = packTelemetry({
    camera: new T.PerspectiveCamera(),
    clock: 12.5,
    scope: {
      active: true,
      open: 1,
      zoomIndex: 3,
      zoomDisplay: 3,
      zoom: 16,
      fov: 3.5,
      sensitivityScale: 0.14,
      charge: 0.85,
      phase: 1,
      stealth: true,
      revealLeft: 1.25,
      rangeInfo: { distance: 120, target: { id: 1 }, crit: true },
      readyPulse: 0.5,
      critPulse: 0.4,
      blockedPulse: 0.3,
      killPulse: 0.2,
      shotFlash: 0.7,
      hitFlash: 0.6,
    },
    workerFps: 118.4,
    workerFrameMs: 8.4,
    workerP95Ms: 9.1,
  })
  const out = {}
  unpackTelemetry(buf, out)
  assert.equal(out.scopeActive, true)
  assert.equal(out.scopeZoom, 16)
  assert.equal(out.scopeZoomIndex, 3)
  assert.ok(Math.abs(out.scopeCharge - 0.85) < 1e-4)
  assert.equal(out.scopePhase, 1)
  assert.equal(out.scopeStealth, true)
  assert.ok(Math.abs(out.scopeRevealLeft - 1.25) < 1e-4)
  assert.equal(out.scopeRangeDist, 120)
  assert.equal(out.scopeRangeTarget, true)
  assert.equal(out.scopeRangeCrit, true)
  assert.ok(Math.abs(out.workerFps - 118.4) < 0.05)
  assert.ok(Math.abs(out.workerFrameMs - 8.4) < 0.05)
  assert.ok(Math.abs(out.workerP95Ms - 9.1) < 0.05)

  // Verify drawSniperScope fallback never draws "undefined×" even if zoom is omitted
  const drawnText = []
  const fakeCtx = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'fillText') return (txt) => drawnText.push(String(txt))
      if (prop === 'measureText') return (txt) => ({ width: String(txt).length * 7 })
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} })
      return () => {}
    },
  })
  drawSniperScope(fakeCtx, 874, 402, { open: 1, zoomIndex: 3, charge: 0.5, phase: 1 }, { hp: 450, maxHp: 450, ammo: 12 }, 'en', { touch: true, layout: { fire: { left: 562 }, keys: { top: 318 } } })
  assert.ok(drawnText.some(t => t.includes('16×')), 'Expected zoom fallback 16× in rendered scope text')
  assert.equal(drawnText.some(t => t.includes('undefined')), false, 'Scope HUD must never render undefined×')
})

test('iOS ProMotion wake element uses overflow:scroll, Worker supports 120Hz sub-frames, and main.mjs guards HUD + feeds workerFrameMs', () => {
  const prevDoc = globalThis.document
  const created = []
  const body = { append() {} }
  const head = { append() {} }
  globalThis.document = {
    body,
    head,
    hidden: false,
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        className: '',
        hidden: false,
        textContent: '',
        dataset: {},
        style: {},
        scrollLeft: 0,
        scrollTop: 0,
        setAttribute() {},
        append() {},
        remove() {},
        addEventListener() {},
        removeEventListener() {},
        scrollTo() {},
      }
      created.push(el)
      return el
    },
  }
  try {
    const ctrl = createIosProMotionController({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      allowAdaptiveIos120: true,
      scheduleFrame: () => 1,
      cancelFrame() {},
    })
    ctrl.setActive({ combat: true, paused: false, hidden: false })
    const wake = created.find(e => e.className === 'ios-promotion-wake')
    const style = created.find(e => e.tagName === 'STYLE')
    assert.ok(wake, 'Expected ios-promotion-wake element')
    assert.equal(wake.style.overflow, 'scroll', 'ProMotion wake element must use overflow:scroll so WebKit activates 120Hz scroll boost')
    assert.match(style.textContent, /\.ios-promotion-wake::-webkit-scrollbar/, 'Wake scrollbar must be hidden')
    ctrl.dispose()
  } finally {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
  }

  const workerSrc = fs.readFileSync(new URL('./render-worker-entry.mjs', import.meta.url), 'utf8')
  assert.match(workerSrc, /canSubFrame/, 'render-worker-entry must render 120Hz extrapolated sub-frames between 60Hz Main-Thread FRAME_CMDs')
  assert.match(workerSrc, /recordWorkerFrameInterval/, 'render-worker-entry must measure real Worker rendered FPS/p95')

  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')
  assert.match(mainSrc, /game\.workerFrameMs>0\)\?game\.workerFrameMs:rawMs/, 'main.mjs must feed true Worker frame interval to iosPromotion')
  assert.match(mainSrc, /el\('hud'\)\.hidden=true/, 'main.mjs must hide #hud when disconnecting or rendering Hangar preview')

  const hudSrc = fs.readFileSync(new URL('./hud.mjs', import.meta.url), 'utf8')
  assert.match(hudSrc, /const clockX=flight\?\(compassBox\?compassBox\.left-8:right\):cx-164\*gauge/, 'hud.mjs must reserve compassBox width before placing top metrics')
})
