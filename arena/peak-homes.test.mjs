import test from 'node:test'
import assert from 'node:assert/strict'
import { freeAirspace } from './free-airspace.mjs'
import { austinGrade } from './austin-grade.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { obstruction, nearby, groundAt, floorAt } from './map.mjs'
import { firstStructure } from './destruction.mjs'
import { move } from './sim-flight.mjs'
import { buildings } from './skyline-collision.mjs'

const inactive = freeAirspace()
const active = { ...freeAirspace(), peakHomes: true }
const both = { ...active, peak: true }
const battle = undefined
const chunks = []
const sites = [
  { x: -421, z: 409, min: 86.48, max: 86.49, proxy: 86.0125 },
  { x: -410, z: 419, min: 86.08, max: 86.09, proxy: 84.8 },
  { x: -327, z: 452, min: 84.94, max: 84.95, proxy: 84.0 },
  { x: -305, z: 467, min: 86.75, max: 86.76, proxy: 85.4 },
  { x: -316, z: 436, min: 72.21, max: 72.22, proxy: 72.1125 },
]
const pt = (x, y, z) => Object.assign([x, y, z], { x, y, z })
const nearEq = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps
const range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s)

test('Mount Austin and Cloudridge shells geometry and bounds', () => {
  const shells = active.shells.filter((b) => b.peakHomes === true)
  assert.equal(shells.length, 72)
  for (const b of shells) {
    const r = b.outline
    assert.ok(Array.isArray(r) && r.length >= 3 && Number.isFinite(b.h) && Number.isFinite(b.base) && b.h > b.base)
    let area = 0
    r.forEach(([x1, z1], i) => {
      const [x0, z0] = r[(i + r.length - 1) % r.length]
      const [x2, z2] = r[(i + 1) % r.length]
      assert.ok(Number.isFinite(x1) && Number.isFinite(z1) && x1 >= -430 && x1 <= -302 && z1 >= 394 && z1 <= 471)
      assert.ok((x1 !== x2 || z1 !== z2) && (x0 !== x2 || z0 !== z2))
      area += x1 * z2 - x2 * z1
    })
    assert.ok(area < 0)
  }
})

test('inactive and undefined airspace exclude hillside housing contacts and agree', () => {
  for (const x of range(-426, -395, 2)) for (const z of range(394, 426, 2)) {
    const nI = nearby(x, z, 2, chunks, inactive)
    const nB = nearby(x, z, 2, chunks, battle)
    assert.ok(!nI.some((b) => b.peakHomes === true) && !nB.some((b) => b.peakHomes === true))
    assert.deepEqual(nI, nB)
    assert.equal(groundAt(x, z, 0, inactive), groundAt(x, z, 0, battle))
    assert.equal(floorAt(x, z, 0, chunks, Infinity, 3.2, inactive), floorAt(x, z, 0, chunks, Infinity, 3.2, battle))
  }
  const rays = [
    [pt(-421, 91, 409), pt(-421, 65, 409)], [pt(-327, 91, 452), pt(-327, 65, 452)],
    [pt(-305, 91, 467), pt(-305, 65, 467)], [pt(-425, 82, 416), pt(-399, 82, 416)],
  ]
  for (const [a, b] of rays) {
    assert.equal(obstruction(a, b, 0, chunks, inactive), obstruction(a, b, 0, chunks, battle))
    assert.deepEqual(firstStructure(a, b, chunks, 0, inactive), firstStructure(a, b, chunks, 0, battle))
  }
})

test('active hillside housing contacts match roofs, rays, nearby and proxy suppression', () => {
  for (const { x, z, min, max, proxy } of sites) {
    const roof = floorAt(x, z, 0, chunks, Infinity, 3.2, active)
    const oldI = floorAt(x, z, 0, chunks, Infinity, 3.2, inactive)
    assert.ok(roof >= min && roof <= max && nearEq(oldI, proxy, 1e-4))
    assert.equal(oldI, floorAt(x, z, 0, chunks, Infinity, 3.2, battle))
    const [a, b] = [pt(x, 91, z), pt(x, 65, z)]
    const frac = obstruction(a, b, 0, chunks, active)
    assert.ok(frac > 0 && frac < 1 && nearEq(91 + (65 - 91) * frac, roof, 1e-4))
    const near = nearby(x, z, 0, chunks, active)
    assert.ok(near.some((s) => s.peakHomes === true) && !near.some((s) => s.peakHomesProxy))
    assert.deepEqual(firstStructure(a, b, chunks, 0, battle), firstStructure(a, b, chunks, 0, inactive))
    assert.equal(firstStructure(a, b, chunks, 0, active), null)
  }
  const proxies = buildings.filter((s) => s.peakHomesProxy)
  assert.equal(proxies.length, 83)
  for (const s of proxies) {
    const { x: cx, z: cz } = s
    const [a, b] = [pt(cx, Math.max((s.h ?? 90) + 5, 96), cz), pt(cx, Math.min(s.base ?? 0, (s.h ?? 90) - 5) - 1, cz)]
    const orig = firstStructure(a, b, chunks, 0, inactive)
    assert.ok(orig?.id > 0)
    assert.equal(firstStructure(a, b, chunks, 0, both), null)
    // One Galleria proxy overlaps a site at the shared district boundary.
    assert.deepEqual(firstStructure(a, b, chunks, 0, active), orig?.id === 23330 ? orig : null)
    assert.deepEqual(firstStructure(a, b, chunks, 0, battle), orig)
  }
})

test('Mount Austin and Cloudridge dives land cleanly at 30, 60 and 120 Hz', () => {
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

test('Mount Austin overlays only lift the terrain inside measured contours', () => {
  for (const z of range(400, 428, 0.25)) for (const x of [-430, -400]) assert.ok(nearEq(groundAt(x, z, 0, active), terrainHeight(x, z)))
  for (const x of range(-430, -400, 0.25)) for (const z of [400, 428]) assert.ok(nearEq(groundAt(x, z, 0, active), terrainHeight(x, z)))
  for (const [x, z] of [[-370, 450], [-310, 450], [-340, 415], [-340, 485], [0, 0]]) assert.ok(nearEq(austinGrade(x, z), terrainHeight(x, z)) && nearEq(groundAt(x, z, 0, active), groundAt(x, z, 0, inactive)))
  const [baseH, gradeH, gI, gA] = [terrainHeight(-410, 419), austinGrade(-410, 419), groundAt(-410, 419, 0, inactive), groundAt(-410, 419, 0, active)]
  assert.equal(gI, groundAt(-410, 419, 0, battle))
  assert.ok(gradeH - baseH >= 2.3 && nearEq(gI, baseH) && nearEq(gA, gradeH) && gA - gI >= 2.3)
})
