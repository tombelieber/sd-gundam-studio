import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'

import { setTslRuntime } from './renderer-backend.mjs'
import { landmarks } from './landmarks.mjs'
import { sections } from './impact-profiles.mjs'
import { gridOf } from './chunk-layout.mjs'
import { buildings } from './skyline-collision.mjs'
import { applyDamage, chunkById, chunkDamage, firstStructure } from './destruction.mjs'
import { floorAt } from './map.mjs'
import { ruins } from './ruins.mjs'
import { ruinMaterial } from './ruins-light.mjs'
import { createBreachField } from './breach-field.mjs'
import { districtWeather } from './survey-light.mjs'
import { skyline } from './skyline.mjs'
import { topple } from './demolition-effects-tower.mjs'
import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { fragments } from './demolition-effects-body.mjs'

const WEBKIT_PRIVATE_MEM_BUDGET_BYTES = 2048
const WGSL_TYPE_BYTES = {
  f32: 4, i32: 4, u32: 4, bool: 4,
  vec2f: 8, vec3f: 12, vec4f: 16,
  mat2x2f: 16, mat3x3f: 48, mat4x4f: 64,
}

const SHARED_BACKEND = {
  isWebGPUBackend: true,
  coordinateSystem: WebGPU.WebGPUCoordinateSystem,
  device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
  utils: {
    hasReversedDepthBuffer: () => false,
    getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }),
  },
  capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
  getUniformBufferLimit: () => 65536,
  getMaxAnisotropy: () => 4,
  hasFeature: () => true,
}

function makeMockRenderer() {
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

function buildWGSL(obj, doubleBuild = false) {
  const runOnce = () => {
    const b = new WebGPU.WGSLNodeBuilder(obj, makeMockRenderer())
    b.scene = new T.Scene()
    b.camera = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
    b.build()
    const frag = b.fragmentShader || ''
    const vert = b.vertexShader || ''
    assert.ok(frag.length > 0 && vert.length > 0)
    let privBytes = 0
    for (const m of frag.matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
      const t = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
      privBytes += WGSL_TYPE_BYTES[t] || 16
    }
    assert.ok(privBytes <= WEBKIT_PRIVATE_MEM_BUDGET_BYTES, `var<private> ${privBytes}B > ${WEBKIT_PRIVATE_MEM_BUDGET_BYTES}B`)
    return { vert, frag, privBytes }
  }
  const first = runOnce()
  if (doubleBuild) runOnce()
  return first
}

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  setTslRuntime({ WebGPU, TSL })
  try { return fn() } finally { setTslRuntime(prev) }
}

test('Fix #1: k11 exact height (53.76) preserves chunk IDs and all tapered landmarks have convex stepped profiles with real setback air', () => {
  const k11 = landmarks.find(l => l.key === 'k11')
  assert.equal(k11.h, 53.76)
  assert.equal(k11.slots, 8)
  const k11Box = buildings.find(b => b.landmark?.key === 'k11')
  const k11Grid = gridOf(k11Box)
  assert.equal(k11Grid.base, 488)
  assert.equal(k11Grid.end, 520)
  assert.equal(k11Grid.ny, 8)

  // Zero invisible 10.2m air box above K11 roof (53.761 survey roof).
  assert.equal(firstStructure({ x: 190.49, y: 55.6, z: -86.20 }, { x: 190.49, y: 53.9, z: -86.20 }), null)
  assert.ok(Math.abs(floorAt(190.49, -86.20) - 53.76) < 1e-6)

  // SW setback terrace of K11 above y=44.8 is real open air, not full podium box.
  assert.equal(firstStructure({ x: 186.2, y: 50, z: -81.0 }, { x: 186.2, y: 46, z: -81.0 }), null)
  assert.ok(floorAt(186.2, -81.0) <= 44.8 + 1e-6)

  // All 8 tapered landmarks have strictly convex, positive-area stepped bands.
  for (const key of ['ifc', 'icc', 'bank', 'k11', 'plaza', 'centre', 'hsbc', 'hopewell']) {
    const bands = sections[key]
    assert.ok(Array.isArray(bands) && bands.length >= 4, `sections.${key} missing`)
    const lm = landmarks.find(l => l.key === key)
    assert.ok(Math.abs(Math.max(...bands.map(b => b.high)) - lm.h) < 1e-6, `${key} top band must match h=${lm.h}`)
    for (const band of bands) {
      if (!band.outline.length) continue
      const pts = band.outline
      assert.ok(pts.length >= 3, `${key} band has < 3 vertices`)
      let area2 = 0
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length]
        area2 += a[0] * b[1] - b[0] * a[1]
        const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
        assert.ok(cross >= -1e-6, `${key} band at ${band.high} is concave at vertex ${i} (cross=${cross})`)
      }
      assert.ok(area2 > 0, `${key} band at ${band.high} must have positive signed area`)
    }
  }

  // Verify real setback air on plaza, centre, hsbc, hopewell (no protruding podium air boxes).
  assert.ok(floorAt(140.0, 234.0) <= 7.6 + 1e-6, 'Central Plaza outside triangular shaft must be open air above podium')
  assert.ok(floorAt(-246.0, 141.48) < 58.0, 'The Center outer rim must step in above 54.2')
  assert.ok(floorAt(-141.5, 241.5) < 28.0, 'HSBC south bay must step down below 34.8')
  assert.ok(floorAt(108.9, 365.9) <= 5.2, 'Hopewell corner outside circular shaft must be open air above podium')
})

test('Fix #2: ruins.mjs clips erased upper k11 chunks via crossSection() so slabs never protrude at full podium width', () => {
  const scene = new T.Scene()
  const r = ruins(scene)
  const k11Grid = gridOf(buildings.find(b => b.landmark?.key === 'k11'))
  // Erase the entire upper crown layer (Layer 7: y = 46.92..53.76) -> exposes floor slab at y=46.92.
  const rows = []
  const topLayerBase = k11Grid.base + (k11Grid.ny - 1) * k11Grid.stride
  for (let i = 0; i < k11Grid.stride; i++) rows.push([topLayerBase + i, k11Grid.hp])
  const camera = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  camera.position.set(190.49, 50, -70)
  r.update(1, 1 / 60, camera, { sun: new T.Vector3(0.5, 0.8, 0.2) }, { damageChunks: rows })

  const shell = scene.children.find(m => m.name === 'Exposed structure')
  assert.ok(shell && shell.visible, 'Erased K11 upper layer must render exposed floor slab')
  const pos = shell.geometry.getAttribute('position')
  const count = shell.geometry.drawRange.count
  assert.ok(count > 0)
  // Crown band of K11 (44.8..53.76) sits in x in [188.36, 194.54], z in [-92.10, -84.25].
  // Full podium extends south to z=-79.5 and west to x=185.1; erased slab vertices must stay strictly inside crown!
  const idx = shell.geometry.index.array
  let checked = 0
  for (let i = 0; i < count; i++) {
    const v = idx[i]
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v)
    if (x === 0 && y === 0 && z === 0) continue // unused page tail padding
    checked++
    assert.ok(x >= 188.0 && x <= 195.0, `Erased K11 crown vertex x=${x} protruded outside stepped crown`)
    assert.ok(z >= -92.5 && z <= -83.8, `Erased K11 crown vertex z=${z} protruded into full podium air`)
  }
  assert.ok(checked > 0)
  r.dispose()
})

test('Fix #3 & #4: WebGPU ruins-light passes real vBreachPointWorld, open bore liners enforce front_facing + endH/slope, skyline evaluates vFinish.x>5.5, and survey-light attenuates emissiveNode', () => {
  withWebGPU(() => {
    // 3A. ruins-light.mjs + breachField (BREACH_INTERIOR): no vertexNode, real vBreachPointWorld, 1.02 radius, double-pipeline build safe.
    {
      const scene = new T.Scene()
      const bf = createBreachField(scene)
      const mat = ruinMaterial()
      assert.equal(mat.vertexNode, null, 'ruinMaterial must not set material.vertexNode')
      mat.defines = { BREACH_INTERIOR: 1 }
      bf.patch(mat, 'point')
      const geo = new T.BoxGeometry()
      geo.setAttribute('surface', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4))
      const res = buildWGSL(new T.Mesh(geo, mat), true)
      assert.ok(res.vert.includes('vBreachPointWorld'), 'ruins vertex WGSL must write vBreachPointWorld')
      assert.ok(res.frag.includes('vBreachPointWorld'), 'ruins fragment WGSL must read vBreachPointWorld')
      assert.match(res.frag, /brEval\([^;]*vBreachPointWorld/, 'ruins brEval must consume vBreachPointWorld (not vec3(0))')
      assert.ok(res.frag.includes('1.02'), 'BREACH_INTERIOR must use 1.02 radius parity with WebGL2')
      assert.ok(!res.frag.includes('vBreachMoltenGlow'), 'BREACH_INTERIOR should skip unused molten glow')
      mat.dispose()
      bf.dispose()
    }

    // 3B. Defensive vertexNode safeguard in breach-field.mjs.
    {
      const scene = new T.Scene()
      const bf = createBreachField(scene)
      const mat = new WebGPU.MeshBasicNodeMaterial()
      mat.vertexNode = TSL.Fn(() => TSL.cameraProjectionMatrix.mul(TSL.cameraViewMatrix).mul(TSL.vec4(TSL.positionLocal, 1.0)))()
      bf.patch(mat, 'point')
      const res = buildWGSL(new T.Mesh(new T.BoxGeometry(), mat), false)
      assert.ok(res.vert.includes('vBreachPointWorld'), 'custom vertexNode material must still emit vBreachPointWorld')
      assert.ok(res.frag.includes('vBreachPointWorld'), 'custom vertexNode fragment WGSL must read vBreachPointWorld')
      mat.dispose()
      bf.dispose()
    }

    // 4A + 4C. survey-light.mjs + breachField: front_facing, endH/slope bounds, slabBand, and emissiveNode attenuation.
    {
      const scene = new T.Scene()
      const bf = createBreachField(scene)
      const weather = districtWeather(scene)
      const tex = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
      const mat = weather.material(tex, true, true)
      const geo = new T.BoxGeometry()
      const n = geo.attributes.position.count
      geo.setAttribute('exposureSeed', new T.Float32BufferAttribute(new Float32Array(n), 1))
      geo.setAttribute('surfaceClass', new T.Float32BufferAttribute(new Float32Array(n), 1))
      const mesh = new T.Mesh(geo, mat)
      bf.mesh(mesh, 'vPoint', true, 'survey')
      const res = buildWGSL(mesh, true)
      assert.ok(res.frag.includes('front_facing'), 'open bore liner must guard with front_facing')
      assert.ok(res.frag.includes('0.55') && res.frag.includes('0.08') && res.frag.includes('-0.15'), 'open bore liner must bound hHit via endH/slope')
      assert.ok(res.frag.includes('0.88') && res.frag.includes('0.74') && res.frag.includes('0.26'), 'open bore liner must include concrete slabBand striping')
      assert.ok(res.frag.includes('vBreachEmissiveScale'), 'breachField must emit vBreachEmissiveScale when material has emissiveNode')
      assert.match(res.frag, /EmissiveColor\s*=.*vBreachEmissiveScale.*\+\s*vBreachMoltenGlow/, 'emissiveNode must be attenuated by vBreachEmissiveScale before adding molten glow')
      mat.dispose()
      mesh.customDepthMaterial?.dispose()
      tex.dispose()
      bf.dispose()
    }

    // 4B. skyline.mjs + breachField ('vFinish.x>5.5'): vBreachTrim evaluates finish.x > 5.5 for rooftop trim.
    {
      const scene = new T.Scene()
      const bf = createBreachField(scene)
      const city = skyline(scene)
      const group = scene.children[0]
      const mesh = group.children.find(m => m.isMesh && m.geometry?.getAttribute('finish'))
      assert.ok(mesh)
      const res = buildWGSL(mesh, true)
      assert.ok(res.vert.includes('vBreachTrim'), 'skyline vertex WGSL must output vBreachTrim')
      assert.ok(res.frag.includes('vBreachTrim'), 'skyline fragment WGSL must receive vBreachTrim')
      assert.match(res.frag, /trimIn\s*>\s*5\.5/, 'skyline brEval must evaluate trimIn > 5.5 instead of dead false')
      assert.ok(res.frag.includes('2.8'), 'skyline rooftop trim must apply +2.8 top face expansion')
      city.dispose()
      bf.dispose()
    }
  })
})

test('Fix #5A: falling tower chunks support k11 taper (site=4, GLSL + WebGPU) and clamp partial upper collapses to stepped cross-section bounds', () => {
  const scene = new T.Scene()
  const k11Grid = gridOf(buildings.find(b => b.landmark?.key === 'k11'))
  const group = { meta: null }
  const pool = fragments('tower', group)

  // Full upper K11 collapse (layers 5..7) -> site=4, normalized 0..1 lower/upper compatible with survey-fall bindGrid.
  const damageFull = []
  for (let y = 5; y < k11Grid.ny; y++) {
    for (let i = 0; i < k11Grid.stride; i++) damageFull.push([k11Grid.base + y * k11Grid.stride + i, k11Grid.hp])
  }
  const cStart = chunkById(k11Grid.base + 5 * k11Grid.stride)
  const lastId = k11Grid.end - 1
  const out = topple(pool, cStart, lastId, damageFull, 2)
  assert.ok(out)
  const active = []
  for (let i = 0; i < 48; i++) {
    // Take emits consecutive slots starting at 0; verify emitted bodies via second pool run? Instead check group meta/pool via rubbleMesh + topple!
  }
  // Verify site=4 and normalized 0..1 lower/upper directly via a lightweight collector matching towers.take().
  const taken = []
  const spy = {
    take(key, age, life, skin) {
      const b = {
        key, age, life, skin,
        p: new T.Vector3(), v: new T.Vector3(), size: new T.Vector3(),
        face: new T.Vector3(), axis: new T.Vector3(), rotation: new T.Quaternion(),
      }
      taken.push(b)
      return b
    },
  }
  topple(spy, cStart, lastId, damageFull, 2)
  assert.ok(taken.length >= 2)
  for (const b of taken) {
    assert.equal(b.site, 4, 'K11 collapse must tag site=4')
    assert.ok(b.lower >= 0 && b.lower < b.upper && b.upper <= 1.0001, `K11 lower/upper must be 0..1 normalized for survey-fall bindGrid, got [${b.lower},${b.upper}]`)
  }
  assert.ok(Math.abs(taken.at(-1).upper - 1.0) < 1e-6)

  // Partial collapse on K11 crown (Layer 7 single SW column 518 vs NE column 517): clamped strictly to stepped crown bounds (< full podium 9.88x12.67).
  const takenPartial = []
  const spyPartial = {
    take(key, age, life, skin) {
      const b = {
        key, age, life, skin,
        p: new T.Vector3(), v: new T.Vector3(), size: new T.Vector3(),
        face: new T.Vector3(), axis: new T.Vector3(), rotation: new T.Quaternion(),
      }
      takenPartial.push(b)
      return b
    },
  }
  const topNE = k11Grid.base + 7 * k11Grid.stride + 1
  const partOut = topple(spyPartial, chunkById(topNE), topNE, [[topNE, k11Grid.hp]], 2, [topNE])
  assert.ok(partOut && takenPartial.length === 1)
  assert.ok(partOut.width < k11Grid.cw * 0.9 && partOut.depth < k11Grid.cd * 0.95,
    `Partial K11 crown width/depth (${partOut.width.toFixed(2)}x${partOut.depth.toFixed(2)}) must clamp to stepped crown`)

  // Pure empty-air upper cell on Central Plaza (Layer 7 col 0, outside triangle): must return null (no phantom cylinder!).
  const plazaGrid = gridOf(buildings.find(b => b.landmark?.key === 'plaza'))
  const plazaAirId = plazaGrid.base + 7 * plazaGrid.stride
  const airOut = topple(spyPartial, chunkById(plazaAirId), plazaAirId, [[plazaAirId, plazaGrid.hp]], 2, [plazaAirId])
  assert.equal(airOut, null, 'Empty-air cell outside Central Plaza triangle must not spawn a falling tower block')

  // Verify demolition-effects-mesh GLSL & WebGPU WGSL both include K11 taper (profile.x == 4.0) and fit <= 2048B.
  const glMesh = rubbleMesh(scene, { tower: 4 })
  const glMat = glMesh.groups[0].mesh.material
  assert.ok(glMat.vertexShader.includes('profile.x==4.'), 'GLSL tower vertex shader must taper K11 (profile.x == 4)')
  assert.ok(glMat.fragmentShader.includes('course.x>3.5'), 'GLSL tower fragment shader must shade K11 bronze curtain wall')
  glMesh.dispose()

  withWebGPU(() => {
    const wgScene = new T.Scene()
    const wgMesh = rubbleMesh(wgScene, { tower: 4 })
    const towerObj = wgMesh.groups[0].mesh
    const res = buildWGSL(towerObj, true)
    assert.ok(res.vert.includes('4.0') && res.vert.includes('0.28') && res.vert.includes('0.11'), 'WebGPU tower vertex WGSL must include K11 taper')
    assert.ok(res.frag.includes('65.0') && res.frag.includes('0.145'), 'WebGPU tower fragment WGSL must include K11 65-floor bronze curtain wall')
    wgMesh.dispose()
  })
})

test('Fix #5B: cascade() collapses stepped crowns when real solid columns fail AND sheds unsupported overhanging facade bays on wide buildings', () => {
  // 1. Stepped landmark (Bank of China Layer 6: cols 0,1 are empty air outside the setback, only cols 2,3 are solid!).
  // Destroying the 2 solid columns [2, 3] on Layer 6 must collapse Layers 7..9 above instead of letting air cols hold them up.
  const bankGrid = gridOf(buildings.find(b => b.landmark?.key === 'bank'))
  const bankState = { damageChunks: [] }
  const bankL6 = bankGrid.base + 6 * bankGrid.stride
  applyDamage(bankState, bankL6 + 2, bankGrid.hp)
  const collapsedBank = applyDamage(bankState, bankL6 + 3, bankGrid.hp)
  assert.ok(collapsedBank.includes(bankL6 + bankGrid.stride + 2), 'Destroying all real solid columns on Bank Layer 6 must collapse Layer 7+')
  assert.equal(chunkDamage(bankState.damageChunks, bankGrid.end - 1), bankGrid.hp)

  // 2. Thin slab building (nx >= 3 && nz === 1 or nx === 1 && nz >= 3, ny >= 2):
  // Destroying 2 end bays on Layer 0 leaves the farthest upper bay cantilevered 2 bays over empty air -> must collapse to roof!
  const thin = buildings.map(b => gridOf(b)).find(g => g && !g.site.kind && (!g.columns || g.columns.every(Boolean)) && g.ny >= 2 &&
    ((g.nx >= 4 && g.nz === 1) || (g.nz >= 4 && g.nx === 1)))
  assert.ok(thin, 'Expected a >=4-bay single-row multi-storey building in HK skyline')
  const thinState = { damageChunks: [] }
  applyDamage(thinState, thin.base + 0, thin.hp)
  applyDamage(thinState, thin.base + 1, thin.hp)
  // Bay 0 on Layer 1..top is 2 bays out from surviving vertical pier 2 -> must collapse cleanly!
  for (let y = 1; y < thin.ny; y++) {
    assert.equal(chunkDamage(thinState.damageChunks, thin.base + y * thin.stride + 0), thin.hp,
      `Unsupported 2-bay overhanging column 0 on Layer ${y} must collapse cleanly`)
    // Bay 1 on Layer 1 is 1 bay adjacent to vertical pier 2 -> stays standing!
    assert.equal(chunkDamage(thinState.damageChunks, thin.base + y * thin.stride + 1), 0)
  }

  // 3. Wide 3x2 / 3x3 building with chewed-open upper storey: destroying cols 0 & 3 on L0 + col 1 on L1
  // leaves L1 col 0 as a 1-sided isolated overhang (only connected via cantilevered L1 col 3) -> must collapse to roof!
  const wide = buildings.map(b => gridOf(b)).find(g => g && !g.site.kind && !g.columns && g.nx === 3 && g.nz === 2 && g.ny >= 3)
  assert.ok(wide, 'Expected a 3x2 multi-storey building in HK skyline')
  const wideState = { damageChunks: [] }
  applyDamage(wideState, wide.base + 0, wide.hp)
  applyDamage(wideState, wide.base + 3, wide.hp)
  applyDamage(wideState, wide.base + wide.stride + 1, wide.hp)
  for (let y = 1; y < wide.ny; y++) {
    assert.equal(chunkDamage(wideState.damageChunks, wide.base + y * wide.stride + 0), wide.hp,
      `Isolated overhanging corner column 0 on Layer ${y} of 3x2 building must collapse instead of hovering`)
  }
  // Surviving east piers (cols 2, 5) remain intact!
  assert.equal(chunkDamage(wideState.damageChunks, wide.base + wide.stride + 2), 0)
  assert.equal(chunkDamage(wideState.damageChunks, wide.base + wide.stride + 5), 0)
})
