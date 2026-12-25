import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { fallingSurvey } from './survey-fall.mjs'
import { limits } from './demolition-effects-body.mjs'

function makeDistrictSource(districtId, boxes) {
  const posArr = []
  const normArr = []
  const clsArr = []
  const idxArr = []
  let base = 0
  for (const [minX, maxX, minY, maxY, minZ, maxZ] of boxes) {
    posArr.push(
      minX, minY, minZ,
      maxX, minY, minZ,
      maxX, maxY, maxZ,
      minX, maxY, maxZ
    )
    normArr.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    clsArr.push(1, 1, 1, 1)
    idxArr.push(base, base + 1, base + 2, base, base + 2, base + 3)
    base += 4
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(posArr), 3))
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(normArr), 3))
  geo.setAttribute('surfaceClass', new T.BufferAttribute(new Uint8Array(clsArr), 1))
  geo.setIndex(idxArr)
  const mat = new T.MeshBasicMaterial()
  mat.map = new T.Texture()
  const mesh = new T.Mesh(geo, mat)
  mesh.userData = { districtId }
  mesh.updateMatrix()
  return mesh
}

function makeFallbackTowerMesh(count) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
  const hideArr = new Float32Array(count)
  const hideAttr = new T.InstancedBufferAttribute(hideArr, 1)
  geo.setAttribute('hide', hideAttr)
  geo.instanceCount = count
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial())
  return { mesh, data: new Float32Array(count * 16), hideArr }
}

function writeBay(data, meta, i, buildingId, grid, full, low, high, rx, rz, rw, rd, clipMinX = 0, clipMaxX = 0, clipMinZ = 0, clipMaxZ = 0) {
  const o = i * 16
  data[o] = rx
  data[o + 1] = grid.ground + (low + high) * 0.5 * grid.ny * grid.ch
  data[o + 2] = rz
  data[o + 3] = 4
  data[o + 7] = 1
  data[o + 8] = rw
  data[o + 9] = (high - low) * grid.ny * grid.ch
  data[o + 10] = rd
  data[o + 11] = -0.1
  data[o + 12] = 0
  data[o + 13] = low
  data[o + 14] = high
  data[o + 15] = 0
  meta[i] = { buildingId, grid, full, restX: rx, restZ: rz, restW: rw, restD: rd, clipMinX, clipMaxX, clipMinZ, clipMaxZ }
}

test('tower pool supports 12 concurrent multi-bay collapses (96 slots)', () => {
  assert.ok(limits.tower >= 96, `expected limits.tower >= 96, got ${limits.tower}`)
})

test('multi-bay wide building with identical lower elevation binds real survey skin (never swaps to generic box)', () => {
  const scene = new T.Scene()
  const district = makeDistrictSource(2, [[-24, 24, 0, 32, -12, 12]])
  const light = {
    material: map => {
      const m = new T.MeshBasicMaterial({ map })
      m.customProgramCacheKey = () => 'test-survey'
      m.onBeforeCompile = () => {}
      return m
    }
  }
  const sf = fallingSurvey(scene, light, id => (id === 2 ? district : null))
  sf.prepare(district)

  const grid = { id: 101, districtId: 2, left: -24, back: -12, nx: 3, nz: 2, ny: 4, cw: 16, cd: 12, ch: 8, ground: 0 }
  const { mesh, data } = makeFallbackTowerMesh(6)
  const meta = []
  let idx = 0
  for (let bz = 0; bz < 2; bz++) {
    for (let bx = 0; bx < 3; bx++) {
      writeBay(data, meta, idx++, 101, grid, true, 0, 0.5, -16 + bx * 16, -6 + bz * 12, 16, 12)
    }
  }
  sf.update({ mesh, data, meta })
  assert.equal(mesh.visible, false, 'multi-bay real survey building must hide generic fallback box mesh completely')
  sf.dispose()
})

test('partial-wing collapse (!full) binds real survey skin with clip bounds', () => {
  const scene = new T.Scene()
  const district = makeDistrictSource(2, [[-20, 0, 0, 32, -20, 0]])
  const light = {
    material: map => {
      const m = new T.MeshBasicMaterial({ map })
      m.customProgramCacheKey = () => 'test-survey'
      m.onBeforeCompile = () => {}
      return m
    }
  }
  const sf = fallingSurvey(scene, light, id => (id === 2 ? district : null))
  sf.prepare(district)

  const grid = { id: 202, districtId: 2, left: -20, back: -20, nx: 2, nz: 2, ny: 4, cw: 20, cd: 20, ch: 8, ground: 0 }
  const { mesh, data } = makeFallbackTowerMesh(1)
  const meta = []
  writeBay(data, meta, 0, 202, grid, false, 0.25, 0.75, -10, -10, 20, 20, -20, 0, -20, 0)
  sf.update({ mesh, data, meta })
  assert.equal(mesh.visible, false, 'partial wing must bind real survey facade instead of fake box')
  const released = scene.children.find(c => c.name === 'Released survey facade')
  assert.ok(released, 'released survey mesh must be mounted')
  assert.equal(released.material.userData?.uniforms?.dropClipMin?.value?.w ?? 1, 1)
  sf.dispose()
})

test('12 simultaneous buildings bind real survey facades without overflowing to fallback boxes', () => {
  const scene = new T.Scene()
  const boxes = Array.from({ length: 12 }, (_, i) => [-120 + i * 20, -110 + i * 20, 0, 32, -5, 5])
  const district = makeDistrictSource(2, boxes)
  const light = {
    material: map => {
      const m = new T.MeshBasicMaterial({ map })
      m.customProgramCacheKey = () => 'test-survey'
      m.onBeforeCompile = () => {}
      return m
    }
  }
  const sf = fallingSurvey(scene, light, id => (id === 2 ? district : null))
  sf.prepare(district)

  const { mesh, data } = makeFallbackTowerMesh(12)
  const meta = []
  for (let i = 0; i < 12; i++) {
    const lx = -120 + i * 20
    const grid = { id: 300 + i, districtId: 2, left: lx, back: -5, nx: 1, nz: 1, ny: 4, cw: 10, cd: 10, ch: 8, ground: 0 }
    writeBay(data, meta, i, 300 + i, grid, true, 0, 1, lx + 5, 0, 10, 10)
  }
  sf.update({ mesh, data, meta })
  assert.equal(mesh.visible, false, 'all 12 concurrent collapses must keep real survey facades')
  sf.dispose()
})
