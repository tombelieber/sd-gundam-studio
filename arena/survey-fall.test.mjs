import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute, Mesh, PerspectiveCamera, Scene, Texture, ShaderLib } from 'three'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { surveyPages } from './survey-pages.mjs'
import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { limits } from './demolition-effects-body.mjs'
import { demolitionEffects } from './demolition-effects.mjs'
import { buildings } from './skyline-collision.mjs'
import { gridOf, chunkById } from './chunk-layout.mjs'
import { createMatch } from './sim.mjs'
import { resolveStructures } from './sim-structures.mjs'

test('surveyed releases use the original UVs, replace one draw and leave district buffers intact',()=>{
  const scene=new Scene(),light=districtWeather()
  const district=new Map()
  for(const [id,kind] of [[2,6],[8,10],[10,9]]) {
    const geom=new BufferGeometry().setIndex([0,1,2,3,4,5])
    geom.setAttribute('uv',new BufferAttribute(new Float32Array(12),2))
    geom.setAttribute('surfaceClass',new BufferAttribute(Uint8Array.of(0,0,0,kind,kind,kind),1))
    district.set(id,new Mesh(geom,light.material(new Texture())))
  }
  const released=fallingSurvey(scene,light,id=>district.get(id))
  const mesh=new Mesh(),data=new Float32Array(32)
  mesh.geometry.instanceCount=2
  data.set([0,10,0,5,0,0,0,1,12,10,12,0,1,.1,.2,0])
  data.set([0,20,0,5,0,0,0,1,12,10,12,0,1,.2,.3,0],16)
  const group={mesh,data}
  released.update(group)
  assert.equal(mesh.visible,true)
  const sample=new Mesh()
  released.prepare(sample)
  const shader={...ShaderLib.lambert,uniforms:{}}
  sample.children[0].material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/turnTier\(rotation,arm/)
  assert.match(shader.fragmentShader,/vPoint.y<dropLimit.y/)
  for(const [profile,id] of [[1,2],[2,8],[3,10]]) {
    const source=district.get(id)
    data[12]=data[28]=profile
    mesh.visible=true
    released.update(group)
    const skin=scene.children[0]
    assert.equal(scene.children.length,1)
    assert.equal(mesh.visible,false)
    assert.equal(skin.visible,true)
    assert.deepEqual([...skin.geometry.index.array],[3,4,5])
    assert.equal(skin.geometry.attributes.uv,source.geometry.attributes.uv)
    assert.equal(skin.material.map,source.material.map)
    assert.ok(shader.uniforms.dropPose.value.every(Number.isFinite))
    assert.equal(shader.uniforms.dropCount.value,2)
    assert.ok(shader.uniforms.dropLimit.value.w>shader.uniforms.dropLimit.value.y)
  }
  // Ring-buffer wrap puts upper tiers ahead of lower tiers; sorting preserves the survey skin.
  const wrapped=new Float32Array(64)
  wrapped.set([0,30,0,5,0,0,0,1,12,10,12,0,1,.4,.6,0],0)
  wrapped.set([0,40,0,5,0,0,0,1,12,10,12,0,1,.6,.8,0],16)
  wrapped.set([0,10,0,5,0,0,0,1,12,10,12,0,1,.1,.2,0],32)
  wrapped.set([0,20,0,5,0,0,0,1,12,10,12,0,1,.2,.4,0],48)
  mesh.geometry.instanceCount=4
  mesh.visible=true
  released.update({mesh,data:wrapped})
  assert.equal(mesh.visible,false)
  assert.equal(scene.children[0].visible,true)
  assert.equal(shader.uniforms.dropCount.value,4)
  for(let j=1;j<4;j++) {
    assert.ok(shader.uniforms.dropPose.value[j*16+3]>shader.uniforms.dropPose.value[(j-1)*16+3])
  }
  mesh.geometry.instanceCount=2
  // Mixed collapses cannot be drawn with a single atlas. Keep the shared
  // debris batch, with no overlapping duplicate of the last tower.
  data[28]=1
  mesh.visible=true
  released.update(group)
  assert.equal(mesh.visible,true)
  assert.equal(scene.children[0].visible,false)
  released.dispose()
  assert.equal(scene.children.length,0)
  for(const source of district.values()) {
    assert.ok(source.geometry.attributes.uv)
    assert.equal(source.geometry.index.count,6)
    source.geometry.dispose()
    source.material.map.dispose()
    source.material.dispose()
  }
  for(const item of [sample,mesh]) {
    item.geometry.dispose()
    item.material.dispose()
  }
})

function makeFloatDistrict(light, tris, offset = [0, 0, 0], scale = 1) {
  const positions = new Float32Array(tris.length * 9)
  const uvs = new Float32Array(tris.length * 6)
  const classes = new Uint8Array(tris.length * 3)
  const indices = new Uint16Array(tris.length * 3)
  for (let t = 0; t < tris.length; t++) {
    const [a, b, c, cls] = tris[t]
    const v0 = t * 3
    positions.set(a, v0 * 3)
    positions.set(b, (v0 + 1) * 3)
    positions.set(c, (v0 + 2) * 3)
    classes[v0] = classes[v0 + 1] = classes[v0 + 2] = cls
    indices[v0] = v0
    indices[v0 + 1] = v0 + 1
    indices[v0 + 2] = v0 + 2
  }
  const geom = new BufferGeometry()
  geom.setAttribute('position', new BufferAttribute(positions, 3))
  geom.setAttribute('uv', new BufferAttribute(uvs, 2))
  geom.setAttribute('surfaceClass', new BufferAttribute(classes, 1))
  geom.setIndex(new BufferAttribute(indices, 1))
  const mesh = new Mesh(geom, light.material(new Texture()))
  mesh.position.fromArray(offset)
  mesh.scale.setScalar(scale)
  mesh.updateMatrix()
  mesh.matrixAutoUpdate = false
  return mesh
}

function makeQuantizedDistrict(light, min, scale, tris) {
  const verts = tris.length * 3
  const posArray = new Uint16Array(verts * 6)
  const faceArray = new Int8Array(verts * 4)
  const indexArray = new Uint16Array(verts)
  const q = (v, o) => Math.max(0, Math.min(65535, Math.round(((v - o) / scale) * 65535)))
  for (let t = 0; t < tris.length; t++) {
    const [a, b, c, cls] = tris[t]
    const pts = [a, b, c]
    for (let k = 0; k < 3; k++) {
      const vi = t * 3 + k
      posArray[vi * 6] = q(pts[k][0], min[0])
      posArray[vi * 6 + 1] = q(pts[k][1], min[1])
      posArray[vi * 6 + 2] = q(pts[k][2], min[2])
      faceArray[vi * 4 + 3] = cls
      indexArray[vi] = vi
    }
  }
  const posBuf = new InterleavedBuffer(posArray, 6)
  const faceBuf = new InterleavedBuffer(faceArray, 4)
  const geom = new BufferGeometry()
  geom.setAttribute('position', new InterleavedBufferAttribute(posBuf, 3, 0, true))
  geom.setAttribute('uv', new InterleavedBufferAttribute(posBuf, 2, 3, true))
  geom.setAttribute('exposureSeed', new InterleavedBufferAttribute(posBuf, 1, 5))
  geom.setAttribute('normal', new InterleavedBufferAttribute(faceBuf, 3, 0, true))
  geom.setAttribute('surfaceClass', new InterleavedBufferAttribute(faceBuf, 1, 3))
  geom.setIndex(new BufferAttribute(indexArray, 1))
  const pages = surveyPages(posArray, indexArray)
  if (pages) geom.userData.surveyPages = pages
  const mesh = new Mesh(geom, light.material(new Texture()))
  mesh.position.fromArray(min)
  mesh.scale.setScalar(scale)
  mesh.updateMatrix()
  mesh.matrixAutoUpdate = false
  return mesh
}

function disposeDistrict(mesh) {
  mesh.geometry.dispose()
  mesh.material.map.dispose()
  mesh.material.dispose()
}

test('normal buildings extract zero-copy photogrammetry skins excluding roads, hero landmarks and outside neighbors', () => {
  const scene = new Scene(), light = districtWeather()
  const grid = {
    id: 901, districtId: 2, left: 10, back: 20, nx: 1, ny: 4, nz: 1,
    cw: 8, ch: 5, cd: 8, ground: 0, site: { h: 20 }
  }
  // Footprint is [10..18] x [20..28], Y in [0..20] (+ roof pad 3.2)
  const source = makeFloatDistrict(light, [
    // tri 0: road surface (surfaceClass=0) inside footprint -> EXCLUDE
    [[12, 0.2, 22], [14, 0.2, 22], [13, 0.2, 24], 0],
    // tri 1: hero landmark class 6 inside footprint -> EXCLUDE for normal building
    [[12, 8, 22], [14, 8, 22], [13, 12, 24], 6],
    // tri 2: real building facade (surfaceClass=5) -> INCLUDE
    [[11, 2, 21], [17, 2, 21], [14, 15, 21], 5],
    // tri 3: rooftop mechanical unit above nominal roof (Y=21.5 <= 20+3.2) -> INCLUDE
    [[13, 21, 23], [15, 21, 23], [14, 22, 25], 4],
    // tri 4: below ground (Y=-2 < ground-0.5) -> EXCLUDE
    [[12, -2, 22], [14, -2, 22], [13, -1.8, 24], 4],
    // tri 5: neighboring building outside footprint -> EXCLUDE
    [[30, 5, 22], [32, 5, 22], [31, 15, 24], 5],
  ])
  const released = fallingSurvey(scene, light, id => id === 2 ? source : null)
  const sample = new Mesh(new BufferGeometry(), light.material(new Texture()))
  released.prepare(sample)
  const shader = { ...ShaderLib.lambert, uniforms: {} }
  sample.children[0].material.onBeforeCompile(shader)

  const rubble = rubbleMesh(scene, limits)
  const towerGroup = rubble.groups[3]
  const data = towerGroup.data
  const meta = Array.from({ length: limits.tower }, () => ({ buildingId: 0, grid: null, full: false }))
  towerGroup.meta = meta
  // Two ascending tiers covering 0.25..0.5 and 0.5..1.0
  data.set([14, 7.5, 24, 4, 0, 0, 0, 1, 8, 5, 8, -0.2, 0, 0.25, 0.5, 0], 0)
  data.set([14, 15, 24, 4, 0, 0, 0, 1, 8, 10, 8, -0.2, 0, 0.5, 1.0, 0], 16)
  meta[0] = { buildingId: 901, grid, full: true }
  meta[1] = { buildingId: 901, grid, full: true }
  towerGroup.upload(2)

  released.update(towerGroup)
  const skins = scene.children.filter(o => o.name === 'Released survey facade')
  assert.equal(skins.length, 1)
  assert.equal(skins[0].visible, true)
  assert.equal(towerGroup.mesh.visible, false)
  // Exact triangles 2 and 3 (indices 6..11) extracted with ZERO vertex/texture duplication
  assert.deepEqual([...skins[0].geometry.index.array], [6, 7, 8, 9, 10, 11])
  assert.equal(skins[0].geometry.attributes.position, source.geometry.attributes.position)
  assert.equal(skins[0].geometry.attributes.uv, source.geometry.attributes.uv)
  assert.equal(skins[0].material.map, source.material.map)
  assert.equal(shader.uniforms.dropCount.value, 2)
  assert.equal(shader.uniforms.dropLimit.value.x, 14)
  assert.equal(shader.uniforms.dropLimit.value.y, 5)
  assert.equal(shader.uniforms.dropLimit.value.z, 24)
  assert.ok(shader.uniforms.dropLimit.value.w > 22)
  assert.ok(shader.uniforms.dropPose.value.every(Number.isFinite))

  released.dispose()
  rubble.dispose()
  sample.geometry.dispose()
  sample.material.map.dispose()
  sample.material.dispose()
  // Source buffers stay 100% intact after skin disposal
  assert.ok(source.geometry.attributes.position)
  assert.equal(source.geometry.index.count, 18)
  disposeDistrict(source)
})

test('up to 4 concurrent landmarks and normal buildings render simultaneously while 5th/un-surveyed stays in Falling tower with zero double-draw', () => {
  const scene = new Scene(), light = districtWeather()
  const makeGrid = (id, districtId, left, back) => ({
    id, districtId, left, back, nx: 1, ny: 4, nz: 1, cw: 8, ch: 5, cd: 8, ground: 0, site: { h: 20 }
  })
  const gA = makeGrid(101, 2, 0, 0)
  const gB = makeGrid(102, 2, 20, 0)
  const gC = makeGrid(103, 5, 40, 0)
  const gD = makeGrid(104, 5, 60, 0)
  const gUnsurveyed = makeGrid(105, 0, 80, 0)

  const dist2 = makeFloatDistrict(light, [
    // IFC (surfaceClass=6)
    [[-149, 10, 126], [-148, 10, 126], [-148.5, 40, 127], 6],
    // Building 101 in [0..8] x [0..8]
    [[2, 2, 2], [6, 2, 2], [4, 14, 4], 5],
    // Building 102 in [20..28] x [0..8]
    [[22, 2, 2], [26, 2, 2], [24, 14, 4], 4],
  ], [1, 0, 0], 1)
  const dist5 = makeFloatDistrict(light, [
    // Building 103 in [40..48] x [0..8] (shifted by dist5 offset [-2, 0, 3])
    [[44, 2, -1], [48, 2, -1], [46, 14, 1], 5],
    // Building 104 in [60..68] x [0..8]
    [[64, 2, -1], [68, 2, -1], [66, 14, 1], 5],
  ], [-2, 0, 3], 1)

  const districts = new Map([[2, dist2], [5, dist5]])
  const released = fallingSurvey(scene, light, id => districts.get(id) ?? null)
  const sample = new Mesh(new BufferGeometry(), light.material(new Texture()))
  released.prepare(sample)

  const rubble = rubbleMesh(scene, limits)
  const towerGroup = rubble.groups[3]
  const data = towerGroup.data
  const meta = Array.from({ length: limits.tower }, () => ({ buildingId: 0, grid: null, full: false }))
  towerGroup.meta = meta

  // 5 concurrent buildings: IFC (profile 1) + 3 normal surveyed (101, 102, 103) + 1 normal overflow (104) + 1 un-surveyed (105)
  const rows = [
    { bId: 27, profile: 1, grid: null, full: true, low: 0.1, high: 0.5, x: -149, y: 24, z: 126, h: 32 },
    { bId: 27, profile: 1, grid: null, full: true, low: 0.5, high: 1.0, x: -149, y: 60, z: 126, h: 40 },
    { bId: 101, profile: 0, grid: gA, full: true, low: 0.0, high: 1.0, x: 4, y: 10, z: 4, h: 20 },
    { bId: 102, profile: 0, grid: gB, full: true, low: 0.0, high: 1.0, x: 24, y: 10, z: 4, h: 20 },
    { bId: 103, profile: 0, grid: gC, full: true, low: 0.0, high: 1.0, x: 44, y: 10, z: 4, h: 20 },
    { bId: 104, profile: 0, grid: gD, full: true, low: 0.0, high: 1.0, x: 64, y: 10, z: 4, h: 20 },
    { bId: 105, profile: 0, grid: gUnsurveyed, full: true, low: 0.0, high: 1.0, x: 84, y: 10, z: 4, h: 20 },
  ]
  rows.forEach((r, i) => {
    data.set([r.x, r.y, r.z, 4, 0, 0, 0, 1, 8, r.h, 8, -0.1, r.profile, r.low, r.high, 0], i * 16)
    meta[i] = { buildingId: r.bId, grid: r.grid, full: r.full }
  })
  towerGroup.upload(rows.length)
  released.update(towerGroup)

  const skins = scene.children.filter(o => o.name === 'Released survey facade')
  const visibleSkins = skins.filter(o => o.visible)
  assert.equal(visibleSkins.length, 4, 'bounded 4-slot pool must render 4 concurrent photogrammetry skins')
  // All 4 slot materials share the exact same shader program cache key (single WebGLProgram!)
  const cacheKeys = new Set(visibleSkins.map(s => s.material.customProgramCacheKey()))
  assert.equal(cacheKeys.size, 1)
  // Both district 2 and district 5 atlases are bound concurrently across different slots
  const maps = new Set(visibleSkins.map(s => s.material.map))
  assert.ok(maps.has(dist2.material.map) && maps.has(dist5.material.map))
  // Generic Falling tower stays visible ONLY for overflow building 104 and un-surveyed building 105
  assert.equal(towerGroup.mesh.visible, true)
  const hide = towerGroup.mesh.geometry.attributes.hide
  assert.deepEqual(Array.from(hide.array.slice(0, 7)), [1, 1, 1, 1, 1, 0, 0])
  // Data buffer is never mutated by per-instance hiding
  assert.equal(data[8], 8)
  assert.equal(data[2 * 16 + 8], 8)

  // Once overflow & un-surveyed finish (only the 4 covered buildings remain), generic batch hides completely
  towerGroup.upload(5)
  released.update(towerGroup)
  assert.equal(towerGroup.mesh.visible, false)
  assert.equal(skins.filter(o => o.visible).length, 4)

  // Reusing a slot for a different district must mark matrixWorldNeedsUpdate so matrixWorld updates
  scene.updateMatrixWorld()
  data.set([64, 10, 4, 4, 0, 0, 0, 1, 8, 20, 8, -0.1, 0, 0.0, 1.0, 0], 0)
  meta[0] = { buildingId: 104, grid: gD, full: true }
  towerGroup.upload(1)
  released.update(towerGroup)
  scene.updateMatrixWorld()
  const active = skins.find(s => s.visible)
  assert.equal(active.material.map, dist5.material.map)
  assert.equal(active.matrixWorld.elements[12], -2)
  assert.equal(active.matrixWorld.elements[14], 3)

  released.dispose()
  rubble.dispose()
  sample.geometry.dispose()
  sample.material.map.dispose()
  sample.material.dispose()
  disposeDistrict(dist2)
  disposeDistrict(dist5)
})

test('district detail reload, invalidation, unavailable fallback and LRU eviction release stale geometries with zero leaks', () => {
  const scene = new Scene(), light = districtWeather()
  const grid = {
    id: 201, districtId: 2, left: 0, back: 0, nx: 1, ny: 3, nz: 1,
    cw: 8, ch: 5, cd: 8, ground: 0, site: { h: 15 }
  }
  const baseDist = makeFloatDistrict(light, [
    [[2, 2, 2], [6, 2, 2], [4, 12, 4], 5],
  ])
  const detailDist = makeFloatDistrict(light, [
    [[2, 2, 2], [6, 2, 2], [4, 12, 4], 5],
    [[2, 5, 6], [6, 5, 6], [4, 14, 6], 5],
  ])
  let current = baseDist
  const released = fallingSurvey(scene, light, id => id === 2 ? current : null)
  const sample = new Mesh(new BufferGeometry(), light.material(new Texture()))
  released.prepare(sample)

  const rubble = rubbleMesh(scene, limits)
  const towerGroup = rubble.groups[3]
  const meta = Array.from({ length: limits.tower }, () => ({ buildingId: 0, grid: null, full: false }))
  towerGroup.meta = meta
  towerGroup.data.set([4, 7.5, 4, 4, 0, 0, 0, 1, 8, 15, 8, -0.1, 0, 0, 1, 0], 0)
  meta[0] = { buildingId: 201, grid, full: true }
  towerGroup.upload(1)

  released.update(towerGroup)
  const skin = scene.children.find(o => o.name === 'Released survey facade')
  assert.equal(skin.visible, true)
  assert.equal(skin.material.map, baseDist.material.map)
  assert.equal(skin.geometry.index.count, 3)

  let baseSkinDisposed = 0
  const baseSkinGeom = skin.geometry
  baseSkinGeom.addEventListener('dispose', () => baseSkinDisposed++)
  let sourceGeomDisposed = 0
  baseDist.geometry.addEventListener('dispose', () => sourceGeomDisposed++)

  // Mid-collapse upgrade: district switches from base -> detail
  current = detailDist
  released.update(towerGroup)
  assert.equal(baseSkinDisposed, 1, 'stale base index geometry must be disposed on detail upgrade')
  assert.equal(sourceGeomDisposed, 0, 'source district geometry must never be disposed')
  assert.equal(skin.visible, true)
  assert.equal(skin.material.map, detailDist.material.map)
  assert.equal(skin.geometry.index.count, 6)
  assert.equal(skin.geometry.attributes.position, detailDist.geometry.attributes.position)

  // Explicit invalidation (as called by surveyDistricts on detail eviction)
  let detailSkinDisposed = 0
  skin.geometry.addEventListener('dispose', () => detailSkinDisposed++)
  released.invalidate(detailDist)
  assert.equal(detailSkinDisposed, 1)
  assert.equal(skin.visible, false)

  // Fallback when district is unavailable (sources returns null)
  current = null
  towerGroup.upload(1)
  released.update(towerGroup)
  assert.equal(towerGroup.mesh.visible, true)
  assert.equal(skin.visible, false)

  // Bounded LRU cache (12 entries): cycling 15 distinct buildings must evict & dispose >= 3 old skins
  const lruTris = []
  const lruGrids = []
  for (let n = 0; n < 15; n++) {
    const left = n * 20
    lruGrids.push({ id: 500 + n, districtId: 2, left, back: 0, nx: 1, ny: 3, nz: 1, cw: 8, ch: 5, cd: 8, ground: 0, site: { h: 15 } })
    lruTris.push([[left + 2, 2, 2], [left + 6, 2, 2], [left + 4, 12, 4], 5])
  }
  const lruDist = makeFloatDistrict(light, lruTris)
  current = lruDist
  let evicted = 0
  for (let n = 0; n < 15; n++) {
    const g = lruGrids[n]
    towerGroup.data.set([g.left + 4, 7.5, 4, 4, 0, 0, 0, 1, 8, 15, 8, -0.1, 0, 0, 1, 0], 0)
    meta[0] = { buildingId: g.id, grid: g, full: true }
    towerGroup.upload(1)
    released.update(towerGroup)
    skin.geometry.addEventListener('dispose', () => evicted++)
  }
  assert.ok(evicted >= 3, `expected >= 3 LRU evictions across 15 buildings, got ${evicted}`)

  released.dispose()
  rubble.dispose()
  sample.geometry.dispose()
  sample.material.map.dispose()
  sample.material.dispose()
  assert.ok(baseDist.geometry.attributes.position && detailDist.geometry.attributes.position && lruDist.geometry.attributes.position)
  disposeDistrict(baseDist)
  disposeDistrict(detailDist)
  disposeDistrict(lruDist)
})

test('real Central normal tower (Building 293) collapses end-to-end with quantized surveyPages photogrammetry facade', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), light = districtWeather()
  const g293 = buildings.map(b => gridOf(b)).find(x => x && x.id === 293)
  assert.ok(g293)

  // Construct a quantized Uint16 survey mesh for District 2 containing triangles inside Building 293 + road + neighbor
  const min = [-292, -3, 45], scale = 150
  const tris = []
  // Pad > 4096 triangles so surveyPages broadphase activates too!
  for (let k = 0; k < 4200; k++) {
    const ox = -280 + (k % 30) * 2
    tris.push([[ox, 5, 50], [ox + 1, 5, 50], [ox + 0.5, 10, 51], 5])
  }
  // Real facade triangles inside Building 293's slabs (around x=-193, z=103, y=2..39)
  const cx = g293.slabs[4].x, cz = g293.slabs[4].z
  tris.push([[cx - 1, 8, cz], [cx + 1, 8, cz], [cx, 25, cz + 0.5], 5])
  tris.push([[cx - 1, 26, cz], [cx + 1, 26, cz], [cx, 40.2, cz + 0.5], 4])
  // Road triangle inside Building 293 footprint (surfaceClass=0 -> excluded)
  tris.push([[cx - 1, 0, cz], [cx + 1, 0, cz], [cx, 0, cz + 1], 0])

  const dist2 = makeQuantizedDistrict(light, min, scale, tris)
  assert.ok(dist2.geometry.userData.surveyPages, 'quantized mesh should exercise surveyPages broadphase')

  const released = fallingSurvey(scene, light, id => id === 2 ? dist2 : null)
  const sample = new Mesh(new BufferGeometry(), light.material(new Texture()))
  released.prepare(sample)
  const fx = demolitionEffects(scene, released)

  const state = createMatch('flight', 0.34), me = state.players[0]
  camera.position.set(g293.left - 30, g293.ground + 30, g293.back - 50)
  let t = 0
  const stepFx = (events = [], frames = 1) => {
    for (let i = 0; i < frames; i++) {
      t += 1 / 60
      fx.update(state, i ? [] : events, me, 1 / 60, t, camera, false)
    }
  }
  stepFx([], 1)

  const activeCols = []
  for (let i = 0; i < g293.stride; i++) if (!g293.columns || g293.columns[i] !== 0) activeCols.push(i)
  for (const col of activeCols.slice(0, 3)) {
    const id = g293.base + col, c = chunkById(id)
    state.events = []
    resolveStructures(state, [{ p: me, weapon: 5, hit: { id, x: c.x, y: c.y, z: c.z - c.d / 2 }, from: { x: c.x, y: c.y, z: c.z - 20 }, power: 400, pressure: true }])
    stepFx(state.events, 1)
  }

  const towerMesh = scene.getObjectByName('Falling tower')
  const skins = scene.children.filter(o => o.name === 'Released survey facade')
  assert.equal(skins.length, 1)
  assert.equal(skins[0].visible, true, 'Building 293 must render with real photogrammetry skin')
  assert.equal(towerMesh.visible, false, 'generic procedural Falling tower must be hidden when Building 293 is covered')
  assert.equal(skins[0].geometry.index.count, 6, '2 building triangles extracted, 1 road triangle excluded')
  assert.equal(skins[0].geometry.attributes.position, dist2.geometry.attributes.position)
  assert.equal(skins[0].material.map, dist2.material.map)

  // Verify profile.getX(i) stays 0 for normal buildings and lower/upper are normalized to [0..1]
  const profile = towerMesh.geometry.attributes.profile
  for (let i = 0; i < towerMesh.geometry.instanceCount; i++) {
    assert.equal(profile.getX(i), 0)
    assert.ok(profile.getY(i) >= 0 && profile.getZ(i) <= 1 && profile.getZ(i) > profile.getY(i))
  }

  // Advance through collapse until complete
  stepFx([], 260)
  assert.equal(towerMesh.geometry.instanceCount, 0)
  assert.equal(skins[0].visible, false)

  fx.dispose()
  released.dispose()
  sample.geometry.dispose()
  sample.material.map.dispose()
  sample.material.dispose()
  disposeDistrict(dist2)
})

test('WebGPU fallingSurvey keeps dropBase/dropLimit/dropCount non-enumerable and matches receiveShadow=true so collapse PSO cache key never misses', async () => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { clearTslRuntime, setTslRuntime } = await import('./renderer-backend.mjs')
  const { surveyDistricts } = await import('./survey-districts.mjs')

  setTslRuntime({ WebGPU, TSL })
  try {
    const scene = new Scene()
    const camera = new PerspectiveCamera()
    const compiledSamples = []
    const passSamples = []
    const mockRenderer = {
      isWebGPURenderer: true,
      backend: { isWebGPUBackend: true },
      _cacheShadowNodes: new WeakMap(),
      async compileAsync(obj, _cam, targetScene) {
        compiledSamples.push({ obj, targetScene })
      }
    }
    const districts = surveyDistricts(
      scene,
      { survey: [{ id: 2, base: '/mock-d2-base.bin' }] },
      undefined,
      undefined,
      async () => { throw new Error('offline') },
      null,
      { isWebGPU: true }
    )
    await districts.ready
    await districts.prepare(mockRenderer, camera)
    assert.ok(compiledSamples.length >= 1, 'districts.prepare must compile prepared sample')
    const sample = compiledSamples[0].obj
    assert.equal(sample.receiveShadow, true, 'district prewarm sample must have receiveShadow=true matching install()')
    const sampleCollapse = sample.children.find(c => c.name === 'Released survey facade')
    assert.ok(sampleCollapse, 'district prewarm sample must attach Released survey facade child')
    assert.equal(sampleCollapse.receiveShadow, true, 'collapse prewarm child must have receiveShadow=true matching mountSlot()')

    await districts.preparePass({
      async compileAsync(obj, _cam, targetScene) {
        passSamples.push({ obj, targetScene })
      }
    }, camera)
    assert.equal(passSamples.length, 1, 'districts.preparePass must compile sample into mirror pass renderer')
    assert.equal(passSamples[0].obj, sample)

    // Verify enumerable key invariance on WebGPU collapse NodeMaterials across slots 0..3 and dropCount 0 -> >0
    const light = districtWeather()
    const dist2 = makeFloatDistrict(light, [
      [[-149, 10, 126], [-148, 10, 126], [-148.5, 40, 127], 6],
      [[2, 2, 2], [6, 2, 2], [4, 14, 4], 5],
    ])
    dist2.receiveShadow = true
    const fallScene = new Scene()
    const released = fallingSurvey(fallScene, light, id => (id === 2 ? dist2 : null))
    const prewarmSample = new Mesh(dist2.geometry, dist2.material)
    prewarmSample.receiveShadow = true
    released.prepare(prewarmSample)
    const prewarmMesh = prewarmSample.children[0]
    assert.equal(prewarmMesh.receiveShadow, true)

    const enumKeys = mat => {
      const keys = []
      for (const k in mat) {
        if (/^(is[A-Z]|_)|^(visible|version|uuid|name|opacity|userData)$/.test(k)) continue
        const v = mat[k]
        const vk = v === null ? 'null' : typeof v === 'number' ? (k === 'side' ? String(v) : (v !== 0 ? '1' : '0')) : typeof v === 'object' ? '{}' : String(v)
        keys.push(`${k}:${vk}`)
      }
      return `${mat.customProgramCacheKey()}|${keys.join(',')}`
    }

    const prewarmKey = enumKeys(prewarmMesh.material)
    for (const forbidden of ['dropBase', 'dropLimit', 'dropCount']) {
      assert.equal(Object.keys(prewarmMesh.material).includes(forbidden), false, `${forbidden} must not be enumerable on paint`)
    }

    // Trigger collapse across 2 concurrent buildings (slots 0 and 1, dropCount > 0, dropBase = 0 and 64)
    const rubble = rubbleMesh(fallScene, limits)
    const towerGroup = rubble.groups[3]
    const meta = Array.from({ length: limits.tower }, () => ({ buildingId: 0, grid: null, full: false }))
    towerGroup.meta = meta
    const gridA = { id: 101, districtId: 2, left: 0, back: 0, nx: 1, ny: 4, nz: 1, cw: 8, ch: 5, cd: 8, ground: 0, site: { h: 20 } }
    towerGroup.data.set([-149, 24, 126, 4, 0, 0, 0, 1, 8, 32, 8, -0.1, 1, 0.1, 0.6, 0], 0)
    meta[0] = { buildingId: 27, grid: null, full: true }
    towerGroup.data.set([4, 10, 4, 4, 0, 0, 0, 1, 8, 20, 8, -0.1, 0, 0.0, 1.0, 0], 16)
    meta[1] = { buildingId: 101, grid: gridA, full: true }
    towerGroup.upload(2)
    released.update(towerGroup)

    const liveSkins = fallScene.children.filter(o => o.name === 'Released survey facade' && o.visible)
    assert.equal(liveSkins.length, 2)
    assert.equal(liveSkins[0].material.dropCount, 1)
    assert.equal(liveSkins[1].material.dropCount, 1)
    assert.equal(liveSkins[0].material.dropBase, 0)
    assert.equal(liveSkins[1].material.dropBase, 64)
    for (const skin of liveSkins) {
      assert.equal(skin.receiveShadow, true)
      assert.equal(enumKeys(skin.material), prewarmKey, 'live collapse slot material cache key must match prewarm sample 100%')
    }

    rubble.dispose()
    released.dispose()
    districts.dispose()
    disposeDistrict(dist2)
  } finally {
    clearTslRuntime()
  }
})
