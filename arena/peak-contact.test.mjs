import test from 'node:test'
import assert from 'node:assert/strict'
import { freeAirspace } from './free-airspace.mjs'
import { peakGrade } from './peak-grade.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { obstruction, nearby, groundAt, floorAt } from './map.mjs'
import { firstStructure } from './destruction.mjs'
import { move } from './sim-flight.mjs'
import { buildings } from './skyline-collision.mjs'

const inactive = freeAirspace()
const active = { ...freeAirspace(), peak: true }
const battle = undefined
const chunks = []
const sites = [{ x: -341, z: 438, min: 83.64, max: 84.16, proxy: 85.875 }, { x: -340, z: 459, min: 80.9, max: 82.65, proxy: 84.575 }]
const pt = (x, y, z) => Object.assign([x, y, z], { x, y, z })
const nearEq = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps
const range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s)

test('peak shells geometry and bounds', () => {
  const shells = active.shells.filter((b) => b.peak === true)
  assert.equal(shells.length, 45)
  for (const b of shells) {
    const r = b.outline
    assert.ok(Array.isArray(r) && r.length >= 3 && Number.isFinite(b.h) && Number.isFinite(b.base) && b.h > b.base)
    let area = 0
    r.forEach(([x1, z1], i) => {
      const [x0, z0] = r[(i + r.length - 1) % r.length]
      const [x2, z2] = r[(i + 1) % r.length]
      assert.ok(Number.isFinite(x1) && Number.isFinite(z1) && x1 >= -356 && x1 <= -329 && z1 >= 422 && z1 <= 472.5)
      assert.ok((x1 !== x2 || z1 !== z2) && (x0 !== x2 || z0 !== z2))
      area += x1 * z2 - x2 * z1
    })
    assert.ok(area < 0)
  }
})

test('inactive and undefined airspace exclude peak contacts and agree', () => {
  for (const x of range(-360, -324, 2)) for (const z of range(424, 476, 2)) {
    const nI = nearby(x, z, 2, chunks, inactive)
    const nB = nearby(x, z, 2, chunks, battle)
    assert.ok(!nI.some((b) => b.peak === true) && !nB.some((b) => b.peak === true))
    assert.deepEqual(nI, nB)
    assert.equal(groundAt(x, z, 0, inactive), groundAt(x, z, 0, battle))
    assert.equal(floorAt(x, z, 0, chunks, Infinity, 3.2, inactive), floorAt(x, z, 0, chunks, Infinity, 3.2, battle))
  }
  const rays = [
    [pt(-341, 91, 438), pt(-341, 65, 438)], [pt(-340, 91, 459), pt(-340, 65, 459)],
    [pt(-337, 91, 448), pt(-337, 65, 448)], [pt(-360, 82, 438), pt(-320, 82, 438)],
  ]
  for (const [a, b] of rays) {
    assert.equal(obstruction(a, b, 0, chunks, inactive), obstruction(a, b, 0, chunks, battle))
    assert.deepEqual(firstStructure(a, b, chunks, 0, inactive), firstStructure(a, b, chunks, 0, battle))
  }
})

test('active peak contacts match roofs, rays, nearby and proxy suppression', () => {
  for (const { x, z, min, max, proxy } of sites) {
    const roof = floorAt(x, z, 0, chunks, Infinity, 3.2, active)
    const oldI = floorAt(x, z, 0, chunks, Infinity, 3.2, inactive)
    assert.ok(roof >= min && roof <= max && nearEq(oldI, proxy, 1e-4))
    assert.equal(oldI, floorAt(x, z, 0, chunks, Infinity, 3.2, battle))
    const [a, b] = [pt(x, 91, z), pt(x, 65, z)]
    const frac = obstruction(a, b, 0, chunks, active)
    assert.ok(frac > 0 && frac < 1 && nearEq(91 + (65 - 91) * frac, roof, 1e-4))
    const near = nearby(x, z, 0, chunks, active)
    assert.ok(near.some((s) => s.peak === true) && !near.some((s) => s.peakProxy))
    assert.deepEqual(firstStructure(a, b, chunks, 0, battle), firstStructure(a, b, chunks, 0, inactive))
    assert.equal(firstStructure(a, b, chunks, 0, active), null)
  }
  const proxies = buildings.filter((s) => s.peakProxy)
  assert.equal(proxies.length, 53)
  for (const s of proxies) {
    const { x: cx, z: cz } = s
    const [a, b] = [pt(cx, Math.max((s.h ?? 90) + 5, 96), cz), pt(cx, Math.min(s.base ?? 0, (s.h ?? 90) - 5) - 1, cz)]
    const orig = firstStructure(a, b, chunks, 0, inactive)
    assert.ok(orig?.id > 0)
    assert.equal(firstStructure(a, b, chunks, 0, active), null)
    assert.deepEqual(firstStructure(a, b, chunks, 0, battle), orig)
  }
})

test('dive descent lands cleanly at 30, 60 and 120 Hz', () => {
  for (const { x, z } of sites) for (const hz of [30, 60, 120]) {
    const p = { x, z, y: 96, yaw: 0, vx: 0, vy: 0, vz: 0, boost: 100 }
    let steps = hz * 8
    while (steps-- > 0) {
      move(p, { pitch: 0, yaw: 0, dive: true }, 1 / hz, true, chunks, active)
      assert.ok(p.y >= floorAt(p.x, p.z, 0.92, chunks, Infinity, 3.2, active))
    }
    assert.equal(p.y, floorAt(p.x, p.z, 0.92, chunks, Infinity, 3.2, active))
    assert.equal(p.vy, 0)
  }
})

test('peakGrade continuity on edges and outside, interior drop only when active', () => {
  for (const z of range(424, 476, 0.25)) for (const x of [-360, -320]) assert.ok(nearEq(peakGrade(x, z), terrainHeight(x, z)))
  for (const x of range(-360, -320, 0.25)) for (const z of [424, 476]) assert.ok(nearEq(peakGrade(x, z), terrainHeight(x, z)))
  for (const [x, z] of [[-370, 450], [-310, 450], [-340, 415], [-340, 485], [0, 0]]) assert.ok(nearEq(peakGrade(x, z), terrainHeight(x, z)) && nearEq(groundAt(x, z, 0, active), groundAt(x, z, 0, inactive)))
  const [baseH, gradeH, gI, gA] = [terrainHeight(-337, 448), peakGrade(-337, 448), groundAt(-337, 448, 0, inactive), groundAt(-337, 448, 0, active)]
  assert.equal(gI, groundAt(-337, 448, 0, battle))
  assert.ok(baseH - gradeH >= 2.3 && nearEq(gI, baseH) && nearEq(gA, gradeH) && gI - gA >= 2.3)
})
