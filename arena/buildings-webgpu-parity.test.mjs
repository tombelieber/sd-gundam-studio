import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import * as TSL from 'three/tsl'
import * as WebGPU from 'three/webgpu'

import { loadOrthophoto, orthophotoTexture, surveyAtlas } from './survey-format.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { createGpuPacer } from './gpu-pacer.mjs'
import { skyline } from './skyline.mjs'
import { architecture } from './architecture.mjs'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { finishFindlay } from './findlay-finish.mjs'
import { shadeAtGrade } from './roads-shadow.mjs'
import { pierFinish, pierInstances } from './shore-breach.mjs'
import { railwayStone } from './tram-stone.mjs'
import { deckSurface } from './deck-surface.mjs'
import { facadeMaterial } from './lm-materials.mjs'
import { crowds } from './crowds.mjs'
import { streetGlow } from './roads-glow.mjs'
import { roadLight } from './roads-lighting.mjs'

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

function withWebGL2(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = null
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

function dummyTex() {
  const t = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  t.needsUpdate = true
  return t
}

function makeFakeRenderer() {
  return {
    backend: {
      isWebGPUBackend: true,
      hasFeature: () => false,
      capabilities: { getUniformBufferLimit: () => 65536 },
      getCapabilities: () => ({ maxUniformBufferBindingSize: 65536 }),
      get: () => ({}),
      utils: { getTextureSampleData: () => ({ samples: 1, primarySamples: 1, isMSAA: false }) },
      compatibilityMode: false,
      getMaxAnisotropy: () => 4,
    },
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.ACESFilmicToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    contextNode: TSL.context({}),
    library: { fromMaterial: (m) => m },
    lighting: { enabled: true },
    clippingContext: null,
    _nodes: { nodeFrame: { frameId: 1, renderId: 1, updateNode() {} }, getCacheKey: () => '' },
    getDrawingBufferSize: (v) => v.set(800, 600),
    getPixelRatio: () => 1,
    currentColorSpace: WebGPU.SRGBColorSpace,
    currentToneMapping: WebGPU.NoToneMapping,
    isOutputTarget: true,
    shadowMap: { enabled: false, type: WebGPU.PCFSoftShadowMap },
    getRenderTarget: () => null,
    getMRT: () => null,
    hasCompatibility: () => false,
    getUniformBufferLimit: () => 65536,
    hasFeature: () => false,
    getOutputBufferType: () => WebGPU.HalfFloatType,
    debug: { checkShaderErrors: false, diagnostics: { keywords: false } },
    samples: 0,
    colorBufferType: WebGPU.HalfFloatType,
    getColorBufferType: () => WebGPU.HalfFloatType,
    getCurrentColorSpace: () => WebGPU.SRGBColorSpace,
    getCurrentToneMapping: () => WebGPU.NoToneMapping,
    getClearColor: () => new WebGPU.Color(),
    isOpaquePass: () => true,
  }
}

function compileWGSL(label, mesh, mat) {
  const renderer = makeFakeRenderer()
  const prevMat = mesh.material
  mesh.material = mat
  const b = new WebGPU.WGSLNodeBuilder(mesh, renderer)
  b.scene = new T.Scene()
  b.camera = new T.PerspectiveCamera()
  b.lightsNode = TSL.lights([])
  b.fogNode = null
  b.build()
  mesh.material = prevMat
  assert.ok(b.vertexShader.includes('@vertex') && b.vertexShader.length > 50, `${label}: invalid VS`)
  assert.ok(b.fragmentShader.includes('@fragment') && b.fragmentShader.length > 50, `${label}: invalid FS`)
  assert.equal(/undefined|\[object Object\]/.test(b.vertexShader + b.fragmentShader), false, `${label}: corrupted WGSL`)
  return { vs: b.vertexShader, fs: b.fragmentShader }
}

test('(a) surveyAtlas emits sRGB Texture without SRGB8_ALPHA8/VideoFrameTexture under WebGPU and keeps WebGL2 intact', async () => {
  let releases = 0
  const bmp = { width: 2048, height: 2048, close() { releases++ } }

  withWebGPU(() => {
    const tex = surveyAtlas(bmp)
    assert.equal(tex.isTexture, true)
    assert.equal(tex.isVideoFrameTexture, undefined)
    assert.equal(tex.internalFormat, null)
    assert.equal(tex.colorSpace, T.SRGBColorSpace)
    assert.equal(tex.generateMipmaps, true)
    assert.equal(tex.minFilter, T.LinearMipmapLinearFilter)
    assert.equal(tex.anisotropy, 4)
    assert.equal(tex.flipY, false)
    assert.ok(tex.version > 0)
    tex.dispose()
    assert.equal(releases, 1)
  })

  // WebGPU decodedOrthophoto uses imageOrientation:'none' + flipY:true (no double-flip)
  let wgOpts = null
  const wgOrtho = await (async () => {
    const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
    globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
    try {
      return await orthophotoTexture(new T.Texture({ width: 16, height: 16 }), async (_img, opts) => {
        wgOpts = opts
        return { width: 16, height: 16, close() {} }
      })
    } finally {
      globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
    }
  })()
  assert.deepEqual(wgOpts, { imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  assert.equal(wgOrtho.flipY, true)
  assert.equal(wgOrtho.isVideoFrameTexture, undefined)
  assert.equal(wgOrtho.internalFormat, null)
  wgOrtho.dispose()

  // WebGL2 path keeps VideoFrameTexture + SRGB8_ALPHA8 + imageOrientation:'flipY'
  withWebGL2(() => {
    const tex = surveyAtlas({ width: 2048, height: 2048, close() {} })
    assert.equal(tex.isVideoFrameTexture, true)
    assert.equal(tex.internalFormat, 'SRGB8_ALPHA8')
    assert.equal(tex.colorSpace, T.NoColorSpace)
    tex.dispose()
  })
  let glOpts = null
  const glOrtho = await loadOrthophoto('/test.webp', null, async (_src, opts) => {
    glOpts = opts
    return { width: 8, height: 8, close() {} }
  }, async () => ({ ok: true, blob: async () => new Blob(['x']) }))
  assert.deepEqual(glOpts, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  assert.equal(glOrtho.internalFormat, 'SRGB8_ALPHA8')
  glOrtho.dispose()
})

test('(b) surveyDistricts.prepare() dummy geometry defines exposureSeed and surfaceClass', async () => {
  await new Promise((resolve, reject) => {
    withWebGPU(() => {
      const scene = new T.Scene()
      const compiled = []
      const renderer = {
        compileAsync(mesh) {
          compiled.push(mesh)
          return Promise.resolve()
        },
      }
      const camera = new T.PerspectiveCamera()
      const group = surveyDistricts(scene, { survey: [{ id: 1, base: 'b' }] }, null, null, async () => { throw Error('offline') })
      group.prepare(renderer, camera).then(() => {
        try {
          assert.ok(compiled.length >= 1)
          const geo = compiled[0].geometry
          assert.ok(geo.attributes.exposureSeed, 'exposureSeed attribute required')
          assert.ok(geo.attributes.surfaceClass, 'surfaceClass attribute required')
          assert.equal(geo.attributes.exposureSeed.itemSize, 1)
          assert.equal(geo.attributes.surfaceClass.itemSize, 1)
          assert.equal(geo.attributes.exposureSeed.count, geo.attributes.position.count)
          assert.equal(geo.attributes.surfaceClass.count, geo.attributes.position.count)
          group.dispose()
          resolve()
        } catch (err) {
          reject(err)
        }
      }, reject)
    })
  })
})

test('(c) skyline TSL binds full atlas suite, nearStructure/equipment, and compiles without flat grey box fallback', () => {
  const src = readFileSync('arena/skyline.mjs', 'utf8')
  assert.equal(src.includes("out.assign(light.mul(TSL.mix(TSL.vec3(0.14, 0.16, 0.18)"), false, 'flat grey box fallback must be replaced')
  for (const token of ['uTenants', 'uRooms', 'uPatina', 'uAerial', 'nearStructure', 'equipmentFn', 'roofSurface', 'nearbyReflection', 'reflectedCity', 'daylightProbe', 'surfaceBounce', 'sunGlass', 'sunFins', 'camera.coordinateSystem']) {
    assert.ok(src.includes(token), `skyline.mjs TSL missing ${token}`)
  }
  const archSrc = readFileSync('arena/architecture.mjs', 'utf8')
  assert.ok(archSrc.includes('camera.coordinateSystem'), 'architecture.mjs must pass camera.coordinateSystem to Frustum.setFromProjectionMatrix')

  withWebGPU(() => {
    const scene = new T.Scene()
    const city = skyline(scene)
    const mesh = scene.children[0].children.find((c) => c.geometry?.attributes?.wall)
    assert.ok(mesh)
    for (const key of ['tenants', 'rooms', 'patina', 'aerial', 'lots', 'district']) {
      assert.ok(key in mesh.material.uniforms, `uniform ${key} must be exposed`)
    }
    const { fs } = compileWGSL('skyline-parity', mesh, mesh.material)
    assert.ok(fs.length > 4000, 'skyline TSL WGSL should emit full facade + nearStructure code')
    city.dispose()
  })
})

test('(d) gpu-pacer skips onUploaded when initTexture throws so fallback landmarks are never retired', () => {
  const origWarn = console.warn
  const warnings = []
  console.warn = (...args) => warnings.push(args)
  try {
    let uploadedCallbacks = 0
    const pacer = createGpuPacer({
      initTexture() { throw new Error('WebGPU sRGB upload rejected') },
    })
    pacer.enqueueTexture({ image: {} }, 2, 1, () => { uploadedCallbacks++ })
    pacer.beginFrame(16.6)
    assert.equal(pacer.pumpUploads(true), false)
    pacer.beginFrame(16.6)
    pacer.beginFrame(16.6)
    assert.equal(uploadedCallbacks, 0, 'onUploaded must NOT fire after failed initTexture')
    assert.equal(pacer.pendingCount(), 0)
    assert.ok(warnings.length >= 1)
  } finally {
    console.warn = origWarn
  }
})

test('(e) positionNode InstancedMesh safety + remaining 5 TSL ports + full survey-light compile under WebGPU', () => {
  withWebGPU(() => {
    const tex = dummyTex()
    // 1. deck-surface preserves instanceMatrix in InstancedMesh
    const surf = deckSurface(tex, { texture: tex, matrix: new T.Matrix4() }, tex)
    const deckInst = new T.InstancedMesh(new T.PlaneGeometry(4, 4), surf.material, 2)
    const deckWgsl = compileWGSL('deck-surface-instanced', deckInst, surf.material)
    assert.ok(deckWgsl.vs.includes('instanceIndex'), 'deck-surface must preserve InstancedMesh transform')
    surf.dispose()

    // 2. lm-materials preserves instanceMatrix in InstancedMesh
    const lmScene = new T.Scene()
    const lm = facadeMaterial(lmScene)
    const lmGeo = new T.BoxGeometry()
    lmGeo.setAttribute('panel', new T.BufferAttribute(new Float32Array(lmGeo.attributes.position.count * 4), 4))
    lmGeo.setAttribute('landmark', new T.BufferAttribute(new Float32Array(lmGeo.attributes.position.count), 1))
    lmGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(lmGeo.attributes.position.count * 3), 3))
    const lmInst = new T.InstancedMesh(lmGeo, lm.material, 2)
    const lmWgsl = compileWGSL('lm-materials-instanced', lmInst, lm.material)
    assert.ok(lmWgsl.vs.includes('instanceIndex'), 'lm-materials must preserve InstancedMesh transform')
    lm.dispose()

    // 3. shore-breach with terminal attr preserves instanceMatrix in InstancedMesh
    const pierMat = new WebGPU.MeshStandardNodeMaterial()
    const pierGeo = new T.BoxGeometry()
    const pierInst = new T.InstancedMesh(pierGeo, pierMat, 2)
    pierInstances(pierInst, new Float32Array([2, 3]), { patch() {}, uniforms: { breachHigh: { value: new T.Vector3(100, 100, 100) } } })
    assert.ok(pierMat.userData.ferrySurfaceNode, 'pierInstances must expose ferrySurfaceNode under WebGPU')
    const pierWgsl = compileWGSL('shore-breach-instanced', pierInst, pierMat)
    assert.ok(pierWgsl.vs.includes('instanceIndex'), 'shore-breach must preserve InstancedMesh transform')
    pierMat.dispose()
    pierGeo.dispose()
    pierInst.dispose()

    // 4. findlay-finish full parity compiles cleanly
    const fMat = new WebGPU.MeshStandardNodeMaterial()
    finishFindlay(fMat)
    const fGeo = new T.BoxGeometry()
    fGeo.setAttribute('findlay', new T.BufferAttribute(new Float32Array(fGeo.attributes.position.count * 3), 3))
    fGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(fGeo.attributes.position.count * 3), 3))
    compileWGSL('findlay-finish-parity', new T.Mesh(fGeo, fMat), fMat)
    fMat.dispose()
    fGeo.dispose()

    // 5. roads-shadow compiles cleanly
    const rsScene = new T.Scene()
    const rsMat = new WebGPU.MeshStandardNodeMaterial()
    shadeAtGrade(rsScene, rsMat, 'vPos', [])
    compileWGSL('roads-shadow-parity', new T.Mesh(new T.BoxGeometry(), rsMat), rsMat)
    rsMat.dispose()

    // 6. tram-stone full parity compiles cleanly
    const tsMat = new WebGPU.MeshStandardNodeMaterial()
    railwayStone(tsMat)
    const tsGeo = new T.BoxGeometry()
    tsGeo.setAttribute('masonry', new T.BufferAttribute(new Float32Array(tsGeo.attributes.position.count * 3), 3))
    tsGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(tsGeo.attributes.position.count * 3), 3))
    compileWGSL('tram-stone-parity', new T.Mesh(tsGeo, tsMat), tsMat)
    tsMat.dispose()
    tsGeo.dispose()

    // 7. survey-light full landmark parity + survey-fall normal rotation & emissive dim
    const light = districtWeather({
      rooms: { value: tex },
      district: { value: tex },
      lots: { value: tex },
      aerial: { value: tex },
      aerialArea: { value: new T.Vector4() },
      neon: { value: tex },
      neonArea: { value: new T.Vector4() },
      detailLevel: { value: 2 },
      drift: { value: 0 },
    })
    const slGeo = new T.BoxGeometry()
    slGeo.setAttribute('exposureSeed', new T.BufferAttribute(new Float32Array(slGeo.attributes.position.count), 1))
    slGeo.setAttribute('surfaceClass', new T.BufferAttribute(new Float32Array(slGeo.attributes.position.count), 1))
    const slMat = light.material(tex)
    const slWgsl = compileWGSL('survey-light-parity', new T.Mesh(slGeo, slMat), slMat)
    assert.ok(slWgsl.fs.length > 5000, 'survey-light TSL WGSL should emit full weathered landmark shaders')
    const sfScene = new T.Scene()
    const sf = fallingSurvey(sfScene, light, () => null)
    const sample = new T.Mesh(slGeo, slMat)
    sf.prepare(sample)
    compileWGSL('survey-fall-parity', sample.children[0], sample.children[0].material)
    sf.dispose()
    slMat.dispose()
    slGeo.dispose()

    // 8. crowds + roads-glow compile cleanly
    const cwScene = new T.Scene()
    const cw = crowds(cwScene)
    const walkers = cwScene.children[0].children.find((o) => o.name === 'Walkers · street')
    compileWGSL('crowds-parity', walkers, walkers.material)
    cw.dispose()

    const rgGroup = new T.Group()
    const lighting = roadLight({ value: 0.5 }, { value: 1 }, { value: 2 }, tex)
    streetGlow(rgGroup, lighting, [], [], 0)
    compileWGSL('roads-glow-parity', rgGroup.children[0], rgGroup.children[0].material)

    tex.dispose()
  })
})

test('architecture.mjs and skyline.mjs pass camera.coordinateSystem when culling under WebGPU', () => {
  const archScene = new T.Scene()
  const arch = architecture(archScene, {})
  const cam = new T.PerspectiveCamera(60, 16 / 9, 0.1, 1000)
  cam.coordinateSystem = WebGPU.WebGPUCoordinateSystem
  cam.updateMatrixWorld()
  assert.doesNotThrow(() => arch.update(0, 0.016, cam, {}, {}))
  arch.dispose()
})
