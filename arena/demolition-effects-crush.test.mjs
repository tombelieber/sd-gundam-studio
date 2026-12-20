import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { reach, collapseDust, impactVelocity, simulateCrushing } from './demolition-effects-crush.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Quaternion, Vector3, Euler, PerspectiveCamera } from 'three'
import { fragments, limits } from './demolition-effects-body.mjs'

const noop = () => {}
const make = () => {
  const group = { data: new Float32Array(limits.tower * 16), upload(n) { this.count = n } }
  return { group, fx: fragments('tower', group) }
}
const run = (hz, { fx, group } = make()) => {
  const cam = new PerspectiveCamera()
  cam.position.set(0, 15, 22)
  const g = group.data
  const b = fx.take(9, 0, 5)
  b.p.set(0, 7, 0)
  b.v.set(2, -7, -1)
  b.size.set(1.7, 2.4, 1.1)
  b.axis.set(0, 0, 1)
  b.spin = 0.9
  const strikes = []
  let step = 0, t = 0, snap = null, origin = null, airQ = null
  let prev = -1, maxGap = 0, maxPose = 0, maxDrift = 0, rotated = false, clean = false
  while (step < hz * 10) {
    t = ++step / hz
    fx.update(1 / hz, [], false, cam, false, (_, s) => strikes.push({ t, s }), noop, noop)
    if (group.count === 0) break
    if (step === 1) clean = b.bounces === 0 && g[11] >= -1
    if (g[11] >= -1) {
      const q = g.slice(4, 8)
      if (airQ && q.some((v, i) => Math.abs(v - airQ[i]) > 1e-4)) rotated = true
      airQ = q
    } else {
      maxGap = Math.max(maxGap, Math.abs(g[1] + g[11] + 1))
      assert.ok(g[15] >= 0 && g[15] <= 1 && g[15] >= prev - 1e-7)
      prev = g[15]
      if (!snap) {
        snap = g.slice(4, 12)
        origin = [g[0], g[2]]
      } else {
        snap.forEach((v, i) => { maxPose = Math.max(maxPose, Math.abs(g[4 + i] - v)) })
        maxDrift = Math.max(maxDrift, Math.hypot(g[0] - origin[0], g[2] - origin[1]))
      }
    }
  }
  return { b, strikes, endT: t, count: group.count, clean, rotated, maxGap, maxPose, maxDrift, prev }
}
test('tower crush locks pose on ground, slides slightly, and recycles cleanly', () => {
  const s = make()
  const r = run(60, s)
  assert.equal(r.count, 0)
  assert.equal(r.strikes.length, 1)
  assert.ok(r.strikes[0].s > 5 && r.b.bounces === 1 && r.prev > 0.5)
  assert.ok(r.rotated && r.maxGap < 1e-5 && r.maxPose < 1e-5)
  assert.ok(r.maxDrift > 1e-3 && r.maxDrift < .25)
  s.fx.clear()
  const next = run(60, s)
  assert.ok(next.clean && next.rotated && next.count === 0 && next.maxGap < 1e-5 && next.maxPose < 1e-5)
  assert.deepEqual([next.strikes.length, next.strikes[0].t, next.endT], [1, r.strikes[0].t, r.endT])
})
test('tower strike and expiry timestamps converge across 30/60/120Hz', () => {
  const [r30, r60, r120] = [30, 60, 120].map((hz) => run(hz))
  assert.ok(r30.count === 0 && r60.count === 0 && r120.count === 0)
  assert.ok(Math.abs(r30.strikes[0].t - r120.strikes[0].t) <= 1.5 / 30 && Math.abs(r60.strikes[0].t - r120.strikes[0].t) <= 1.5 / 60)
  assert.ok(Math.abs(r30.endT - r120.endT) <= 1.5 / 30 && Math.abs(r60.endT - r120.endT) <= 1.5 / 60)
})


const makeBody = (rotation = new Quaternion(), extra = {}) => ({
  p: new Vector3(1, 2, 3), size: new Vector3(9, 15, 5), rotation, v: new Vector3(2, -3, 0),
  lower: 0, upper: 1, age: 0, site: 0, ...extra
})
const allFinite = (vals) => vals.every(Number.isFinite)

test('reach tracks outer rim, identity pose, crown sites and nonmutation', () => {
  const scene = new Scene(), mesh = rubbleMesh(scene, limits)
  try {
    const attrs = scene.getObjectByName('Falling tower').geometry.attributes
    const rim = [], codes = new Set(), seen = new Set()
    for (let i=0;i<attrs.position.count;i++) {
      const s = attrs.surface.getX(i)
      codes.add(s)
      if (s === 4) {
        const v = new Vector3().fromBufferAttribute(attrs.position, i), k = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`
        if (!seen.has(k)) rim.push(v)
        seen.add(k)
      }
    }
    assert.ok(codes.has(5) && codes.has(6))
    assert.equal(rim.length, 56)
    const out = { vertex: new Vector3() }
    for (let k=0;k<48;k++) {
      const euler = new Euler(-1.1 + (k%6)*.43, (Math.floor(k/6)%4)*.85+.2,
        (k<24 ? -.55 : .45) + (k%3)*.11)
      const rot = new Quaternion().setFromEuler(euler)
      const b = makeBody(rot), p0 = b.p.clone(), s0 = b.size.clone(), r0 = b.rotation.clone(), v0 = b.v.clone()
      reach(b, out)
      assert.ok(b.p.equals(p0) && b.size.equals(s0) && b.rotation.equals(r0) && b.v.equals(v0))
      assert.deepEqual([b.lower,b.upper,b.age,b.site],[0,1,0,0])
      assert.ok(allFinite([out.x, out.z, out.dx, out.dz, out.extent]) && Math.abs(Math.hypot(out.dx, out.dz) - 1) < 1e-5)
      const pts = rim.map((u) => u.clone().multiply(b.size).applyQuaternion(rot))
      const minY = pts.reduce((m, u) => Math.min(m, u.y), Infinity)
      const low = pts.filter((u) => u.y <= minY + 1e-6)
      const ex = b.p.x + low.reduce((a, u) => a + u.x, 0) / low.length, ez = b.p.z + low.reduce((a, u) => a + u.z, 0) / low.length
      assert.ok(Math.abs(out.extent + minY) < 2e-5 && Math.abs(out.x - ex) < 2e-5 && Math.abs(out.z - ez) < 2e-5)
    }
    const id = makeBody()
    reach(id, out)
    assert.ok(Math.abs(out.x - id.p.x) < 2e-5 && Math.abs(out.z - id.p.z) < 2e-5 && allFinite([out.dx, out.dz, out.extent]))
    const rot90 = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2))
    const box = id.size.x * 0.5
    // Isolate the terminal cross-section. The wider footprint immediately
    // below the crown must not be included in this measurement.
    for (const [site,ratio] of [1, .513*.955, .736].entries()) {
      reach(makeBody(rot90, { lower: 1, upper: 1, site }), out)
      assert.ok(Math.abs(out.extent / box - ratio)<2e-5)
    }
  } finally { mesh.dispose() }
})

test('collapseDust emits 7 directional puffs within delay and life bounds', () => {
  const puffs = [], impact = { x: 1, z: 4, dx: 0, dz: 1 }
  const dust = { puff(key, x, y, z, dx, dy, dz, radius, life, alpha, delay, heat, flat) {
    puffs.push({key, x, y, z, dx, dy, dz, radius, life, alpha, delay, heat, flat})
  }}
  collapseDust(dust, makeBody(new Quaternion(), { key: 91, floor: 12 }), impact, 6)
  assert.equal(puffs.length, 7)
  const first = puffs[0], last = puffs[6]
  assert.ok(Math.abs(first.x - impact.x) < 1e-5 && Math.abs(first.z - impact.z) < 1e-5 && first.dx * impact.dx + first.dz * impact.dz > 0)
  assert.ok(last.dx * impact.dx + last.dz * impact.dz < 0 && last.delay > 0 && last.delay < 0.25)
  assert.ok(puffs.every(p => allFinite(Object.values(p)) && p.life>0 && p.delay>=0 && p.delay+p.life<=3.1))
})

test('impactVelocity angular XZ orientation and opposite spin inversion', () => {
  const out = new Vector3()
  const base = { p: new Vector3(0, 1, 0), floor: 0, v: new Vector3(0, 0, 0), axis: new Vector3(0, 1, 0), spin: 2 }
  const right = impactVelocity(base, { x: 1, z: 0 }, out).clone()
  const left = impactVelocity(base, { x: -1, z: 0 }, out).clone()
  assert.ok(right.z < 0 && left.z > 0 && right.z === -left.z)
  const revZ = impactVelocity({ ...base, spin: -2 }, { x: 1, z: 0 }, out).clone()
  assert.equal(revZ.z, -right.z)
  const front = impactVelocity({ ...base, spin: 3 }, { x: 0, z: 1 }, out).clone()
  const back = impactVelocity({ ...base, spin: 3 }, { x: 0, z: -1 }, out).clone()
  const revX = impactVelocity({ ...base, spin: -3 }, { x: 0, z: 1 }, out).clone()
  assert.ok(front.x > 0 && back.x < 0 && front.x === -back.x)
  assert.equal(revX.x, -front.x)
})

test('impactVelocity pure sliding, saturation cap, and input immutability', () => {
  const out = new Vector3()
  const p = new Vector3(0, 1, 0)
  const v = new Vector3(4, -5, -3)
  const axis = new Vector3(1, 0, 0)
  const impact = Object.freeze({ x: 0, z: 2 })
  const slide = Object.freeze({ p, floor: 0, v, axis, spin: 0 })
  const ret = impactVelocity(slide, impact, out)
  assert.equal(ret, out)
  assert.ok(out.x > 0 && out.z < 0 && out.y === 0)
  assert.deepEqual([p.x, p.y, p.z, v.x, v.y, v.z, axis.x, axis.y, axis.z], [0, 1, 0, 4, -5, -3, 1, 0, 0])
  const fast = { p, floor: 0, v: new Vector3(1e4, -20, 1e4), axis, spin: 500 }
  impactVelocity(fast, impact, out)
  assert.ok(Math.hypot(out.x, out.z) < 6 && Math.hypot(out.x, out.z) > 5.9)
  assert.equal(out.y, 0.5)
})

test('simulateCrushing follows sloped streets and resumes free-fall when support drops away', () => {
  const b = {
    p: new Vector3(0, 5, 0), v: new Vector3(2, 0, 0),
    floor: 10, lastX: 0, lastZ: 0, duration: 1, crush: 0, life: 5, bounces: 1
  }
  // Gentle 15% slope (~0.15m over 1m) must keep crushing alive.
  for (let i = 0; i < 20; i++) {
    simulateCrushing(b, 1 / 60, false, [], (x) => 10 + 0.15 * x)
  }
  assert.ok(b.life > 0 && b.crush > 0 && b.floor > 10)
  // Genuine collapse of the floor beneath (>0.6m drop) resumes falling instead of vanishing mid-air.
  simulateCrushing(b, 1 / 60, true, [], () => 2)
  assert.ok(b.life > 0)
  assert.equal(b.duration, 0)
  assert.equal(b.crush, 0)
  assert.equal(b.bounces, 0)
  assert.equal(b.floor, 2)
  assert.ok(b.v.y <= -1.5)
})

test('hinged gravity-torque tower collapse accelerates spin and converges across 30/60/120Hz', () => {
  const sim = (hz) => {
    const group = { data: new Float32Array(limits.tower * 16), upload(n) { this.count = n } }
    const fx = fragments('tower', group)
    const cam = new PerspectiveCamera()
    cam.position.set(0, 20, 60)
    const b = fx.take(41, 0, 9.5)
    b.p.set(0, 24, 0)
    b.v.set(0, -0.4, 0)
    b.size.set(10, 12, 10)
    b.radius = 20
    b.face.set(1, 0, 0)
    b.axis.set(0, 0, -1)
    b.hinge = 0.85
    b.tip = 0.16
    b.spin = 0.3
    b.torque = 0.45
    b.ground = 0
    b.floorCap = 4
    let spinAfterHinge = 0, spinLate = 0, landedAt = 0
    for (let i = 1; i <= hz * 6; i++) {
      const t = i / hz
      fx.update(1 / hz, [], false, cam, false, () => { if (!landedAt) landedAt = t }, noop, noop)
      if (!spinAfterHinge && t >= 1.0) spinAfterHinge = b.spin
      if (!spinLate && t >= 1.8) spinLate = b.spin
      if (group.count === 0) return { landedAt, endAt: t, spinAfterHinge, spinLate }
    }
    return { landedAt, endAt: 6, spinAfterHinge, spinLate }
  }
  const [r30, r60, r120] = [30, 60, 120].map(sim)
  assert.ok(r60.spinLate > r60.spinAfterHinge + 0.05, 'gravitational tipping torque must accelerate spin in Phase 2')
  assert.ok(r60.landedAt > 1.8 && r60.endAt > 2.4, '1G hinged collapse must progress across multiple seconds')
  assert.ok(Math.abs(r30.landedAt - r120.landedAt) <= 2 / 30 && Math.abs(r60.landedAt - r120.landedAt) <= 2 / 60)
  assert.ok(Math.abs(r30.endAt - r120.endAt) <= 2 / 30 && Math.abs(r60.endAt - r120.endAt) <= 2 / 60)
})

test('basePivot 1G topple reaches >=0.55 rad, stays visible >1.8s, and converges across 30/60/120Hz', () => {
  const sim = (hz) => {
    const group = { data: new Float32Array(limits.tower * 16), upload(n) { this.count = n } }
    const fx = fragments('tower', group)
    const cam = new PerspectiveCamera()
    cam.position.set(0, 12, 45)
    const b = fx.take(73, 0, 9.5)
    b.p.set(0, 3, 0)
    b.v.set(0, -0.35, 0)
    b.size.set(8, 6, 8)
    b.radius = 3
    b.face.set(1, 0, 0)
    b.axis.set(0, 0, -1)
    b.hinge = 0.72
    b.tip = 0.16
    b.spin = 0.35
    b.torque = 1.0
    b.ground = 0
    b.floorCap = 0.35
    b.basePivot = true
    b.toppleAngle = 0.65
    let maxAngle = 0, landedAt = 0
    for (let i = 1; i <= hz * 6; i++) {
      const t = i / hz
      fx.update(1 / hz, [], false, cam, false, () => { if (!landedAt) landedAt = t }, noop, noop)
      if (b.angle > maxAngle) maxAngle = b.angle
      if (group.count === 0) return { landedAt, endAt: t, maxAngle }
    }
    return { landedAt, endAt: 6, maxAngle }
  }
  const [r30, r60, r120] = [30, 60, 120].map(sim)
  assert.ok(r60.maxAngle >= 0.55, `expected basePivot tilt >= 0.55 rad, got ${r60.maxAngle}`)
  assert.ok(r60.endAt > 1.8, `expected basePivot collapse visible > 1.8s, got ${r60.endAt}`)
  assert.ok(Math.abs(r30.landedAt - r120.landedAt) <= 2 / 30 && Math.abs(r60.landedAt - r120.landedAt) <= 2 / 60)
  assert.ok(Math.abs(r30.endAt - r120.endAt) <= 2 / 30 && Math.abs(r60.endAt - r120.endAt) <= 2 / 60)
})
