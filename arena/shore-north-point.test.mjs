import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { shores } from './shore-art.mjs'
import { northPointPiers, northPointRooms } from './shore-north-point-data.mjs'

const MESH_NAME = 'North Point Ferry Piers • 東西碼頭'
const NEAR = [697, 4, -82]
const FAR = [-618, 30, 20]
const AIRSPACE = { flight: true, airspace: {} }
const ATTRS = ['position', 'normal', 'color', 'alloy', 'uv']

const isVisible = obj => {
  for (let cur = obj; cur; cur = cur.parent) if (!cur.visible) return false
  return true
}

const setup = (t, ready = false) => {
  const s = new T.Scene()
  const coast = shores(s)
  const mesh = s.getObjectByName(MESH_NAME)
  let done = false
  const dispose = () => { if (!done) done = true, coast.dispose() }
  t.after(dispose)
  assert.ok(mesh && mesh.isMesh, `missing mesh ${MESH_NAME}`)
  if (ready) {
    coast.setQuality(2)
    coast.update(0, 1 / 60, { position: new T.Vector3(...NEAR) }, {}, AIRSPACE)
    s.updateMatrixWorld(true)
  }
  return { s, coast, mesh, dispose }
}

test('visibility lifecycle and disposal', t => {
  const { s, coast, mesh, dispose } = setup(t)
  const cam = { position: new T.Vector3(...NEAR) }
  const step = (state, pos) => {
    if (pos) cam.position.set(...pos)
    coast.update(0, 1 / 60, cam, {}, state)
    return isVisible(mesh)
  }
  assert.equal(isVisible(mesh), false)
  assert.equal(step({}), false)
  assert.equal(step({ flight: true }), false)
  assert.equal(step(AIRSPACE), true)
  assert.equal(step(AIRSPACE, FAR), false)
  assert.equal(step(AIRSPACE, NEAR), true)
  const [p] = northPointPiers
  assert.equal(step(AIRSPACE, [p.x, p.h + 1, p.z]), true)
  assert.equal(step({}), false)
  let disposed = 0
  mesh.geometry.addEventListener('dispose', () => { disposed++ })
  dispose()
  assert.equal(disposed, 1)
  assert.equal(s.getObjectByName(MESH_NAME), undefined)
  assert.equal(s.children.length, 0)
})

test('main indexed BufferGeometry integrity', t => {
  const { mesh } = setup(t, true)
  const geo = mesh.geometry
  assert.ok(geo instanceof T.BufferGeometry)
  const pos = geo.getAttribute('position')
  const index = geo.getIndex()
  assert.ok(pos && pos.count > 0 && index && index.count % 3 === 0)
  for (const name of ATTRS) {
    const a = geo.getAttribute(name)
    if (!a) continue
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) {
      const val = k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i)
      assert.ok(Number.isFinite(val), `non-finite ${name}[${i}].${k}`)
    }
  }
  const tris = index.count / 3
  assert.ok(tris >= 900 && tris <= 6800, `triangle budget ${tris}`)
  const [a, b, c, ab, ac, cr] = Array.from({ length: 6 }, () => new T.Vector3())
  for (let i = 0; i < tris; i++) {
    const ids = [index.getX(i * 3), index.getX(i * 3 + 1), index.getX(i * 3 + 2)]
    for (const idx of ids) assert.ok(Number.isInteger(idx) && idx >= 0 && idx < pos.count)
    a.fromBufferAttribute(pos, ids[0]).applyMatrix4(mesh.matrixWorld)
    b.fromBufferAttribute(pos, ids[1]).applyMatrix4(mesh.matrixWorld)
    c.fromBufferAttribute(pos, ids[2]).applyMatrix4(mesh.matrixWorld)
    assert.ok(cr.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).lengthSq() >= 1e-15, `collapsed tri ${i}`)
  }
})

test('retained survey rings, roof support and open channel', t => {
  const { mesh } = setup(t, true)
  assert.equal(northPointPiers.length, 2)
  const expected = new Map([[17761, 0.42], [17989, 0.34]])
  const pos = mesh.geometry.getAttribute('position')
  const v = new T.Vector3()
  const verts = Array.from({ length: pos.count }, (_, i) => {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
    return [v.x, v.y, v.z]
  })
  const hasVert = (rx, rz, h) => verts.some(([x, y, z]) => Math.hypot(x - rx, z - rz) <= 1e-4 && Math.abs(y - h) <= 1e-4)
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0), 0, 6.2)
  for (const p of northPointPiers) {
    assert.equal(p.h, expected.get(p.id))
    expected.delete(p.id)
    assert.equal(p.base, -1)
    assert.equal(new Set(p.outline.map(([x, z]) => `${x},${z}`)).size, p.outline.length)
    for (const [rx, rz] of p.outline) assert.ok(hasVert(rx, rz, p.h), `missing ring (${rx},${rz}) pier ${p.id}`)
    ray.ray.origin.set(p.x, 5, p.z)
    assert.ok(ray.intersectObject(mesh, false).some(h => Math.abs(h.point.y - p.h) <= 1e-4), `missing roof hit ${p.id}`)
  }
  assert.equal(expected.size, 0)
  ray.ray.origin.set(697, 5, -75)
  assert.equal(ray.intersectObject(mesh, false).length, 0)
})

test('three surveyed roof rooms share the flight contacts', (t) => {
  const { mesh } = setup(t, true)
  assert.equal(northPointRooms.length, 3)
  const down = new T.Vector3(0, -1, 0)
  for (const room of northPointRooms) {
    const ray = new T.Raycaster(new T.Vector3(room.x, 5, room.z), down, 0, 6)
    const hits = ray.intersectObject(mesh, false)
    assert.ok(
      hits.some((hit) => Math.abs(hit.point.y - room.h) <= 0.0001),
      `expected roof hit at y=${room.h} for (${room.x}, ${room.z})`,
    )
    assert.ok(
      hits.every((hit) => hit.point.y <= room.h + 0.1),
      `unexpected decoration over room roof y=${room.h} for (${room.x}, ${room.z})`,
    )
  }
})
