import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import * as TSL from 'three/tsl'
import * as WebGPU from 'three/webgpu'
import { readFileSync } from 'node:fs'

import { skyline } from './skyline.mjs'
import { streetShadows } from './skyline-shade.mjs'
import { facadeMaterial } from './lm-materials.mjs'
import { shopGlass } from './neon-glass.mjs'
import { spillSurface } from './neon-spill.mjs'
import { steam } from './neon-stalls.mjs'
import { marketSurface } from './neon-surface.mjs'
import { boughs } from './terrain-boughs.mjs'
import { canopyMesh } from './terrain-canopy.mjs'
import { districts } from './terrain-districts.mjs'
import { outcrops } from './terrain-outcrop.mjs'
import { port } from './terrain-port.mjs'
import { approaches } from './terrain-routes.mjs'
import { mountainMaterial } from './terrain-surface.mjs'
import { closeVehicle } from './roads-coat.mjs'
import { vehicleMesh } from './roads-fleet.mjs'
import { streetscape } from './roads-furniture.mjs'
import { streetGlow } from './roads-glow.mjs'
import { asphalt } from './roads-markings.mjs'
import { shadeAtGrade } from './roads-shadow.mjs'
import { pierFinish } from './shore-breach.mjs'
import { closeTrees } from './shore-crown.mjs'
import { dockFinish } from './shore-finish.mjs'
import { aggregate, masonry } from './shore-masonry.mjs'
import { quayLights } from './shore-signs.mjs'
import { plantings } from './shore-trees.mjs'
import { waterlinePaint } from './shore-wear.mjs'
import { tramCars } from './tram-cars.mjs'
import { railwayStone } from './tram-stone.mjs'
import { tramStops } from './tram-stops.mjs'
import { crowds } from './crowds.mjs'
import { shadows } from './crowd-shade.mjs'
import { finishFindlay } from './findlay-finish.mjs'
import { pavedStone } from './peak-plaza.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { districtWeather } from './survey-light.mjs'
import { roadLight } from './roads-lighting.mjs'

const OWNED_FILES = [
  'arena/skyline.mjs',
  'arena/skyline-shade.mjs',
  'arena/lm-materials.mjs',
  'arena/neon-glass.mjs',
  'arena/neon-spill.mjs',
  'arena/neon-stalls.mjs',
  'arena/neon-surface.mjs',
  'arena/terrain-boughs.mjs',
  'arena/terrain-canopy.mjs',
  'arena/terrain-districts.mjs',
  'arena/terrain-outcrop.mjs',
  'arena/terrain-port.mjs',
  'arena/terrain-routes.mjs',
  'arena/terrain-surface.mjs',
  'arena/roads-coat.mjs',
  'arena/roads-fleet.mjs',
  'arena/roads-furniture.mjs',
  'arena/roads-glow.mjs',
  'arena/roads-markings.mjs',
  'arena/roads-shadow.mjs',
  'arena/shore-breach.mjs',
  'arena/shore-crown.mjs',
  'arena/shore-finish.mjs',
  'arena/shore-masonry.mjs',
  'arena/shore-signs.mjs',
  'arena/shore-trees.mjs',
  'arena/shore-wear.mjs',
  'arena/tram-cars.mjs',
  'arena/tram-stone.mjs',
  'arena/tram-stops.mjs',
  'arena/crowds.mjs',
  'arena/crowd-shade.mjs',
  'arena/findlay-finish.mjs',
  'arena/peak-plaza.mjs',
  'arena/survey-fall.mjs',
  'arena/survey-light.mjs',
]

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
    debug: { checkShaderErrors: false },
    samples: 0,
    colorBufferType: WebGPU.HalfFloatType,
    getColorBufferType: () => WebGPU.HalfFloatType,
    getCurrentColorSpace: () => WebGPU.SRGBColorSpace,
    getCurrentToneMapping: () => WebGPU.NoToneMapping,
    getClearColor: () => new WebGPU.Color(),
    isOpaquePass: () => true,
  }
}

function checkWGSLUniformity(label, wgsl) {
  let depth = 0
  const issues = new Set()
  for (const line of wgsl.split('\n')) {
    const t = line.trim()
    if (/^(if\s*\(|else\b)/.test(t)) depth++
    if (depth > 0) {
      if (/\bfwidth\s*\(/.test(t)) issues.add('fwidth')
      if (/\bdpdx\s*\(/.test(t)) issues.add('dpdx')
      if (/\bdpdy\s*\(/.test(t)) issues.add('dpdy')
      if (/\btextureSample\s*\(/.test(t)) issues.add('textureSample')
    }
    const opens = (t.match(/\{/g) || []).length
    const closes = (t.match(/\}/g) || []).length
    if (closes > opens && depth > 0) depth = Math.max(0, depth - (closes - opens))
  }
  assert.equal(issues.size, 0, `${label}: WGSL non-uniform derivative/sample (${[...issues].join(', ')})`)
}

function compileWGSL(label, mesh, mat) {
  const renderer = makeFakeRenderer()
  const targetMesh = mesh || new T.Mesh(new T.BoxGeometry(), mat)
  const prevMat = targetMesh.material
  targetMesh.material = mat
  const b = new WebGPU.WGSLNodeBuilder(targetMesh, renderer)
  b.scene = new T.Scene()
  b.camera = new T.PerspectiveCamera()
  b.lightsNode = TSL.lights([])
  b.fogNode = null
  b.material = mat
  b.object = targetMesh
  b.getUniformBufferLimit = () => 65536
  b.build()
  targetMesh.material = prevMat
  assert.ok(b.vertexShader && b.vertexShader.length > 50, `${label}: empty vertexShader`)
  assert.ok(b.fragmentShader && b.fragmentShader.length > 50, `${label}: empty fragmentShader`)
  assert.equal(/undefined|\[object Object\]/.test(b.vertexShader), false, `${label}: corrupted WGSL vertex shader`)
  assert.equal(/undefined|\[object Object\]/.test(b.fragmentShader), false, `${label}: corrupted WGSL fragment shader`)
  checkWGSLUniformity(label, b.fragmentShader)
}

function withAttrs(geo, defs) {
  for (const [name, size] of defs) {
    if (!geo.attributes[name]) {
      geo.setAttribute(name, new T.BufferAttribute(new Float32Array(geo.attributes.position.count * size), size))
    }
  }
  return geo
}

function assertNodeMaterialOnly(label, entry) {
  const { mat } = entry
  assert.ok(mat, `${label}: material missing`)
  assert.equal(mat.isShaderMaterial, undefined, `${label}: must NOT be ShaderMaterial in WebGPU mode`)
  assert.equal(mat.isRawShaderMaterial, undefined, `${label}: must NOT be RawShaderMaterial in WebGPU mode`)
  assert.equal(
    Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile'),
    false,
    `${label}: must NOT attach own onBeforeCompile in WebGPU mode`
  )
  assert.equal(mat.isNodeMaterial, true, `${label}: expected NodeMaterial (isNodeMaterial === true)`)
}

function assertLegacyGLSL(label, entry) {
  const { mat, allowPlain } = entry
  assert.ok(mat, `${label}: material missing in WebGL2 mode`)
  if (!allowPlain) {
    const isLegacy =
      mat.isShaderMaterial === true ||
      Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')
    assert.equal(isLegacy, true, `${label}: WebGL2 path must remain GLSL ShaderMaterial/onBeforeCompile`)
  }
  assert.equal(mat.isNodeMaterial, undefined, `${label}: WebGL2 path must NOT emit NodeMaterial`)
}

function mockShade() {
  return {
    horizon: () => 0.1,
    road: () => {},
    roof: () => {},
  }
}

function makeNeonUniforms(tex) {
  return {
    climate: { value: new T.Vector4(0, 1, 0.5, 0) },
    streetRect: { value: new T.Vector4(0, 0, 100, 100) },
    streetLight: { value: tex },
    lettering: { value: tex },
    time: { value: 1 },
    draft: { value: new T.Vector2(1, 0) },
  }
}

function runAllBuilders(isWebGPU) {
  const results = new Map()
  const tex = dummyTex()
  const lighting = roadLight({ value: 0.5 }, { value: 1 }, { value: 2 }, tex)
  const neonU = makeNeonUniforms(tex)
  const shade = mockShade()
  const fakeOrtho = { texture: tex, west: -500, east: 500, north: -500, south: 500 }

  // 1. skyline.mjs
  {
    const scene = new T.Scene()
    const s = skyline(scene)
    const mesh = scene.children[0].children.find((c) => c.name !== 'Building shadows' && c.geometry?.attributes?.wall)
    assert.ok(mesh)
    results.set('skyline.mjs', { mesh, mat: mesh.material })
    // defer dispose until after WGSL compile if WebGPU
    if (!isWebGPU) s.dispose()
  }

  // 2. skyline-shade.mjs
  {
    const g = new T.Group()
    const ss = streetShadows(g)
    results.set('skyline-shade.mjs', { mesh: g.children[0], mat: g.children[0].material })
    if (!isWebGPU) ss.dispose()
  }

  // 3. lm-materials.mjs
  {
    const scene = new T.Scene()
    const lm = facadeMaterial(scene)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['panel', 4], ['landmark', 1], ['color', 3]]), lm.material)
    results.set('lm-materials.mjs', { mesh, mat: lm.material })
    if (!isWebGPU) lm.dispose()
  }

  // 4-7. neon-*.mjs
  {
    const g4 = withAttrs(new T.BoxGeometry(), [['locationScale', 4], ['streetEdge', 4], ['tenancy', 4], ['pigment', 4], ['stock', 4]])
    const m4 = shopGlass(neonU)
    results.set('neon-glass.mjs', { mesh: new T.Mesh(g4, m4), mat: m4 })
    const m5 = spillSurface(neonU)
    results.set('neon-spill.mjs', { mesh: new T.Mesh(g4, m5), mat: m5 })
    const m6 = steam(neonU)
    results.set('neon-stalls.mjs', { mesh: new T.Mesh(g4, m6), mat: m6 })
    const m7 = marketSurface(tex, { texture: tex, rect: [0, 0, 100, 100] })
    results.set('neon-surface.mjs', { mesh: new T.Mesh(g4, m7), mat: m7 })
  }

  // 8. terrain-boughs.mjs
  {
    const m = boughs(8, { value: new T.Vector4() }, { value: new T.Vector4(0, 1, 0, 1) })
    results.set('terrain-boughs.mjs', { mesh: m, mat: m.material })
  }

  // 9. terrain-canopy.mjs
  {
    const cm = canopyMesh(new Float32Array([0, 20, 0, 2]), new Float32Array([0.3, 0.5, 0.2]), shade, tex, { value: new T.Vector4(0, 1, 0, 1) })
    results.set('terrain-canopy.mjs', { mesh: cm.mesh, mat: cm.mesh.material })
  }

  // 10. terrain-districts.mjs
  {
    const g = new T.Group()
    districts(g, fakeOrtho, { value: 0.8 }, shade, null)
    results.set('terrain-districts.mjs#lowlands', { mesh: g.children[0], mat: g.children[0].material })
    results.set('terrain-districts.mjs#tenements', { mesh: g.children[1], mat: g.children[1].material })
  }

  // 11. terrain-outcrop.mjs
  {
    const m = outcrops(shade, tex, { value: new T.Vector4(0, 1, 0, 1) }, { value: 0.2 })
    results.set('terrain-outcrop.mjs', { mesh: m, mat: m.material })
  }

  // 12. terrain-port.mjs
  {
    const m = port({ value: 0.8 })
    results.set('terrain-port.mjs', { mesh: m, mat: m.material })
  }

  // 13. terrain-routes.mjs
  {
    const r = approaches({ value: 0.8 }, shade)
    results.set('terrain-routes.mjs', { mesh: r.mesh, mat: r.mesh.material })
  }

  // 14. terrain-surface.mjs
  {
    const mm = mountainMaterial(fakeOrtho, tex)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['skylineHorizon', 2], ['color', 3]]), mm.material)
    results.set('terrain-surface.mjs', { mesh, mat: mm.material })
  }

  // 15. roads-coat.mjs
  {
    const m = closeVehicle(0, lighting, tex)
    withAttrs(m.geometry, [['finish', 2], ['drive', 4], ['color', 3]])
    results.set('roads-coat.mjs', { mesh: m, mat: m.material })
  }

  // 16. roads-fleet.mjs
  {
    const m = vehicleMesh(0, { value: 0.9 }, tex)
    results.set('roads-fleet.mjs', { mesh: m, mat: m.material })
  }

  // 17. roads-furniture.mjs
  {
    const g = new T.Group()
    const mesh = streetscape(g, [], { value: 0.8 }, [], [], { rails: [], stops: [], signals: [] }, { value: 2 })
    results.set('roads-furniture.mjs', { mesh, mat: mesh.material })
  }

  // 18. roads-glow.mjs
  {
    const g = new T.Group()
    streetGlow(g, lighting, [], [], 0)
    results.set('roads-glow.mjs', { mesh: g.children[0], mat: g.children[0].material })
  }

  // 19. roads-markings.mjs
  {
    const mat = asphalt(lighting, tex)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['lane', 4], ['lightPool', 4], ['crossing', 4], ['centre', 1]]), mat)
    results.set('roads-markings.mjs', { mesh, mat })
  }

  // 20. roads-shadow.mjs
  {
    const scene = new T.Scene()
    const mat = isWebGPU ? new WebGPU.MeshStandardNodeMaterial() : new T.MeshStandardMaterial()
    shadeAtGrade(scene, mat, 'vPos', [])
    results.set('roads-shadow.mjs', { mesh: new T.Mesh(new T.BoxGeometry(), mat), mat })
  }

  // 21. shore-breach.mjs
  {
    const mat = isWebGPU ? new WebGPU.MeshStandardNodeMaterial() : new T.MeshStandardMaterial()
    const fakeField = {
      patchNodeCalled: false,
      patchCalled: false,
      patchNode() { this.patchNodeCalled = true },
      patch() { this.patchCalled = true },
    }
    pierFinish(mat, fakeField)
    if (isWebGPU) assert.equal(fakeField.patchNodeCalled, true)
    else assert.equal(fakeField.patchCalled, true)
    results.set('shore-breach.mjs', { mesh: new T.Mesh(new T.BoxGeometry(), mat), mat })
  }

  // 22. shore-crown.mjs
  {
    const g = new T.Group()
    const trees = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 2)
    closeTrees(g, trees, [{ x: 0, y: 0, z: 0, size: 1 }, { x: 2, y: 0, z: 0, size: 1 }], { value: new T.Vector3() }, () => 0.5)
    results.set('shore-crown.mjs', { mesh: g.children[0], mat: g.children[0].material })
  }

  // 23. shore-finish.mjs
  {
    const mat = dockFinish(tex)
    const mesh = new T.InstancedMesh(withAttrs(new T.BoxGeometry(), [['glazing', 1], ['color', 3]]), mat, 2)
    results.set('shore-finish.mjs', { mesh, mat })
  }

  // 24. shore-masonry.mjs
  {
    const mat = masonry(aggregate(), fakeOrtho)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['surface', 1], ['color', 3]]), mat)
    results.set('shore-masonry.mjs', { mesh, mat })
  }

  // 25. shore-signs.mjs (in Node without DOM canvas, signSheet() returns null so WebGL2 returns plain MeshBasicMaterial)
  {
    const mat = quayLights()
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['gate', 1]]), mat)
    results.set('shore-signs.mjs', { mesh, mat, allowPlain: true })
  }

  // 26. shore-trees.mjs
  {
    const g = new T.Group()
    plantings(g, [])
    results.set('shore-trees.mjs', { mesh: g.children[0], mat: g.children[0].material })
  }

  // 27. shore-wear.mjs
  {
    const mat = waterlinePaint(tex).material
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['alloy', 1], ['color', 3]]), mat)
    results.set('shore-wear.mjs', { mesh, mat })
  }

  // 28. tram-cars.mjs
  {
    const m = tramCars(null)
    results.set('tram-cars.mjs', { mesh: m, mat: m.material })
  }

  // 29. tram-stone.mjs
  {
    const mat = isWebGPU ? new WebGPU.MeshStandardNodeMaterial() : new T.MeshStandardMaterial()
    const u = railwayStone(mat)
    assert.ok(u && typeof u.value === 'number')
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['masonry', 3], ['color', 3]]), mat)
    results.set('tram-stone.mjs', { mesh, mat })
  }

  // 30. tram-stops.mjs
  {
    const m = tramStops()
    results.set('tram-stops.mjs', { mesh: m, mat: m.material })
  }

  // 31. crowds.mjs
  {
    const scene = new T.Scene()
    crowds(scene)
    const walkers = scene.children[0].children.find((o) => o.name === 'Walkers · street')
    results.set('crowds.mjs', { mesh: walkers, mat: walkers.material })
  }

  // 32. crowd-shade.mjs
  {
    const g = new T.Group()
    shadows(g, 8)
    results.set('crowd-shade.mjs', { mesh: g.children[0], mat: g.children[0].material })
  }

  // 33. findlay-finish.mjs
  {
    const mat = isWebGPU ? new WebGPU.MeshStandardNodeMaterial() : new T.MeshStandardMaterial()
    const u = finishFindlay(mat)
    assert.ok(u && typeof u.value === 'number')
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['findlay', 3], ['color', 3]]), mat)
    results.set('findlay-finish.mjs', { mesh, mat })
  }

  // 34. peak-plaza.mjs
  {
    const mat = isWebGPU ? new WebGPU.MeshStandardNodeMaterial() : new T.MeshStandardMaterial()
    pavedStone(mat)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['color', 3]]), mat)
    results.set('peak-plaza.mjs', { mesh, mat })
  }

  // 35. survey-fall.mjs
  {
    const scene = new T.Scene()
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
    const sampleGeo = withAttrs(new T.BoxGeometry(), [['exposureSeed', 1], ['surfaceClass', 1]])
    const sample = new T.Mesh(sampleGeo, light.material(tex))
    const sf = fallingSurvey(scene, light, () => null)
    sf.prepare(sample)
    results.set('survey-fall.mjs', { mesh: sample.children[0], mat: sample.children[0].material })
  }

  // 36. survey-light.mjs
  {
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
    const mat = light.material(tex)
    const mesh = new T.Mesh(withAttrs(new T.BoxGeometry(), [['exposureSeed', 1], ['surfaceClass', 1]]), mat)
    results.set('survey-light.mjs', { mesh, mat })
  }

  return results
}

test('all 36 World Pack B modules use lazy __ARENA_WEBGPU_RUNTIME__ guard', () => {
  assert.equal(OWNED_FILES.length, 36)
  for (const file of OWNED_FILES) {
    const src = readFileSync(file, 'utf8')
    assert.ok(
      src.includes('__ARENA_WEBGPU_RUNTIME__'),
      `${file} missing lazy __ARENA_WEBGPU_RUNTIME__ check`
    )
    assert.equal(
      src.includes('renderer-backend.mjs') || src.includes('tsl-helpers.mjs'),
      false,
      `${file} must NOT import webgpu-core owned files`
    )
  }
})

test('WebGPU mode: all 36 modules emit NodeMaterials with zero ShaderMaterial/RawShaderMaterial/onBeforeCompile AND compile to WGSL', () => {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
  try {
    const results = runAllBuilders(true)
    assert.ok(results.size >= 36)
    const failures = []
    for (const [label, entry] of results) {
      assertNodeMaterialOnly(label, entry)
      try {
        compileWGSL(label, entry.mesh, entry.mat)
      } catch (err) {
        failures.push(`${label}: ${err.message}`)
      }
    }
    assert.equal(failures.length, 0, `WGSL compile failures:\n${failures.join('\n')}`)
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
})

test('WebGL2 fallback mode (runtime = null): all 36 modules keep legacy GLSL untouched', () => {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = null
  try {
    const results = runAllBuilders(false)
    assert.ok(results.size >= 36)
    for (const [label, entry] of results) {
      assertLegacyGLSL(label, entry)
    }
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
})
