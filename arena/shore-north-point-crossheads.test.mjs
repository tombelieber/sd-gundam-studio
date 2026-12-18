import * as T from 'three'
import test from 'node:test'
import assert from 'node:assert/strict'
import { northPointShafts, northPointBearings } from './shore-north-point-bearings.mjs'
import { northPointSpan } from './north-point-span.mjs'
import { fabrication } from './shore-builder.mjs'
import { crossheads } from './shore-north-point-crossheads.mjs'

const EPS = 1e-6
const CORNERS = [[-0.155, -0.155], [-0.155, 0.155], [0.155, -0.155], [0.155, 0.155]]
const near = (a, b, eps = EPS) => Math.abs(a - b) <= eps
const fin3 = (a, i) => Number.isFinite(a.getX(i)) && Number.isFinite(a.getY(i)) && Number.isFinite(a.getZ(i))

const inBearing = (br, px, pz) => {
  const dx = px - br.x
  const dz = pz - br.z
  const c = Math.cos(br.angle)
  const s = Math.sin(br.angle)
  return Math.abs(dx * c + dz * s) <= br.w / 2 + EPS && Math.abs(-dx * s + dz * c) <= br.d / 2 + EPS
}

test('north point shafts and bearings match span supports and clearances', () => {
  let rawCount = 0
  const unique = []
  northPointSpan(() => {}, (x, z, w, d, base, h) => {
    rawCount += 1
    assert.ok(near(base, -1) && near(h, 2.628))
    if (!unique.some(u => near(u.x, x) && near(u.z, z))) unique.push({ x, z })
  })
  assert.equal(rawCount, 26)
  assert.equal(unique.length, 25)
  const shafts = northPointShafts()
  assert.equal(shafts.length, 25)
  const used = new Set()
  for (const s of shafts) {
    assert.ok(near(s.w, 0.31) && near(s.d, 0.31) && near(s.base, -3.6) && near(s.h, 2.628) && near(s.angle, 0))
    assert.ok(Number.isFinite(s.nx) && Number.isFinite(s.nz) && s.span !== undefined)
    const idx = unique.findIndex(u => near(s.x, u.x, 1e-9) && near(s.z, u.z, 1e-9))
    assert.ok(idx >= 0 && !used.has(idx))
    used.add(idx)
  }
  const bearings = northPointBearings()
  assert.ok(Array.isArray(bearings) && bearings.length > 0)
  for (const br of bearings) {
    assert.ok(Number.isFinite(br.x) && Number.isFinite(br.z) && Number.isFinite(br.angle))
    assert.ok(Number.isFinite(br.w) && br.w > 0 && near(br.d, 0.46) && near(br.base, 2.4) && near(br.h, 2.592))
    assert.ok(br.base >= -1 + 3.2)
  }
  const counts = new Array(bearings.length).fill(0)
  for (const s of shafts) {
    const owners = []
    for (let i = 0; i < bearings.length; i++) {
      if (CORNERS.every(([ox, oz]) => inBearing(bearings[i], s.x + ox, s.z + oz))) owners.push(i)
    }
    assert.equal(owners.length, 1)
    counts[owners[0]] += 1
  }
  assert.ok(counts.every(c => c === 1 || c === 2))
  assert.ok(counts.some(c => c === 1))
  assert.ok(bearings.some((br, i) => counts[i] === 2 && br.w > 2))
})

test('crossheads mesh raycasts, clearances, triangle budget, and integrity', () => {
  const b = fabrication()
  crossheads(b)
  const geo = b.finish()
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const mesh = new T.Mesh(geo, mat)
  mesh.updateMatrixWorld(true)
  try {
    const shafts = northPointShafts()
    assert.ok(shafts.some(s => near(s.x, 697.22, 0.01) && near(s.z, -59.86, 0.01)))
    const ray = new T.Raycaster()
    const [orig, negZ, down] = [new T.Vector3(), new T.Vector3(0, 0, -1), new T.Vector3(0, -1, 0)]
    const probeX = (x, y, z, dir, nearD, farD, ok) => {
      ray.near = nearD
      ray.far = farD
      for (const ox of [0, 0.01, -0.01]) {
        ray.set(orig.set(x + ox, y, z), dir)
        if (ok(ray.intersectObject(mesh, false))) return true
      }
      return false
    }
    for (const s of shafts) {
      for (const y of [-1.5, -2.55]) {
        assert.ok(probeX(s.x, y, s.z + 1.2, negZ, 0, 2, h => h.length > 0 && near(h[0].point.z, s.z + 0.155, 0.009)))
      }
    }
    for (const br of northPointBearings()) {
      const c = Math.cos(br.angle)
      const s = Math.sin(br.angle)
      for (const f of [0, -0.4, 0.4]) {
        assert.ok(probeX(br.x + f * br.w * c, 3, br.z + f * br.w * s, down, 0, 0.9, h => h.some(p => near(p.point.y, 2.4, 1e-4))))
      }
    }
    ray.near = 0
    ray.far = 23
    for (const y of [2.2, -1]) {
      ray.set(orig.set(694, y, -52), negZ)
      assert.equal(ray.intersectObject(mesh, false).length, 0)
    }
    const index = geo.getIndex()
    const pos = geo.getAttribute('position')
    const norm = geo.getAttribute('normal')
    assert.ok(index && index.count > 0 && index.count % 3 === 0 && index.count / 3 <= 2700)
    assert.ok(pos && norm && pos.count > 0 && pos.count === norm.count)
    for (let i = 0; i < pos.count; i++) assert.ok(fin3(pos, i) && fin3(norm, i))
    const [v0, e1, e2, cr] = [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()]
    for (let i = 0; i < index.count; i += 3) {
      v0.fromBufferAttribute(pos, index.getX(i))
      e1.fromBufferAttribute(pos, index.getX(i + 1)).sub(v0)
      e2.fromBufferAttribute(pos, index.getX(i + 2)).sub(v0)
      assert.ok(cr.crossVectors(e1, e2).lengthSq() >= 1e-15)
    }
  } finally {
    geo.dispose()
    mat.dispose()
  }
})
