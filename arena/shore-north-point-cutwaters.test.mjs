import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { northPointCutwaters } from './shore-north-point-cutwaters.mjs'
import { northPointPiers } from './shore-north-point-data.mjs'
import { covers } from './pier-contact.mjs'
import { isLand } from './shore.mjs'
import { crossheads } from './shore-north-point-crossheads.mjs'
import { fabrication } from './shore-builder.mjs'

test('northPointCutwaters rings are deterministic, convex, clear and cover pillars', () => {
  const cutwaters = northPointCutwaters()
  assert.deepEqual(northPointCutwaters(), cutwaters)
  assert.ok(cutwaters.length > 0 && cutwaters.length <= 18)
  const centres = new Set()
  for (const c of cutwaters) {
    assert.equal(c.base, -3.6)
    assert.equal(c.h, -2.57)
    centres.add(c.x + ',' + c.z)
    const pts = c.outline
    assert.equal(pts.length, 8)
    assert.equal(new Set(pts.map(([x, z]) => x + ',' + z)).size, 8)
    let area2 = 0
    for (const [i, a] of pts.entries()) {
      const b = pts[(i + 1) % pts.length]
      const d = pts[(i + 2) % pts.length]
      area2 += a[0] * b[1] - b[0] * a[1]
      assert.ok((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) < 0)
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        const x = a[0] + (b[0] - a[0]) * f
        const z = a[1] + (b[1] - a[1]) * f
        assert.equal(isLand(x, z), false)
        assert.ok(Math.abs(x - 694) > 1.12)
        for (const pier of northPointPiers) assert.equal(covers(pier.outline, x, z, 0.02), false)
      }
    }
    assert.ok(area2 < 0)
    for (const ox of [-0.155, 0.155]) {
      for (const oz of [-0.155, 0.155]) assert.equal(covers(pts, c.x + ox, c.z + oz), true)
    }
  }
  assert.equal(centres.size, cutwaters.length)
})

test('northPointCutwaters 3D sides and top near nose raycast front faces', (t) => {
  const b = fabrication()
  crossheads(b)
  const geometry = b.finish()
  const material = new T.MeshBasicMaterial()
  const mesh = new T.Mesh(geometry, material)
  mesh.updateMatrixWorld(true)
  t.after(() => {
    geometry.dispose()
    material.dispose()
  })
  const ray = new T.Raycaster()
  const origin = new T.Vector3()
  const dir = new T.Vector3()
  const down = new T.Vector3(0, -1, 0)
  for (const c of northPointCutwaters()) {
    const pts = c.outline
    for (const [i, [ax, az]] of pts.entries()) {
      const [bx, bz] = pts[(i + 1) % pts.length]
      const dx = bx - ax
      const dz = bz - az
      const len = Math.hypot(dx, dz)
      assert.ok(len > 0)
      const nx = -dz / len
      const nz = dx / len
      origin.set((ax + bx) / 2 + nx * 0.07, -2.8, (az + bz) / 2 + nz * 0.07)
      dir.set(-nx, 0, -nz).normalize()
      ray.set(origin, dir)
      const [hit] = ray.intersectObject(mesh, false)
      assert.ok(hit && hit.face)
      assert.ok(Math.abs(hit.distance - 0.07) <= 0.005)
      assert.ok(hit.face.normal.x * nx + hit.face.normal.z * nz > 0.95)
    }
    const topX = c.x + ((pts[3][0] + pts[4][0]) / 2 - c.x) * 0.85
    const topZ = c.z + ((pts[3][1] + pts[4][1]) / 2 - c.z) * 0.85
    assert.ok(Math.max(Math.abs(topX - c.x), Math.abs(topZ - c.z)) > 0.155)
    origin.set(topX, -2.47, topZ)
    ray.set(origin, down)
    const [topHit] = ray.intersectObject(mesh, false)
    assert.ok(topHit && topHit.face)
    assert.ok(Math.abs(topHit.point.y - (-2.57)) <= 0.005)
    assert.ok(topHit.face.normal.y > 0.99)
  }
})
