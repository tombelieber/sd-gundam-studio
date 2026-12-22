import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arsenal } from './arsenal.mjs'
import { createMatch, join, step } from './sim.mjs'

function duel(weapon = 2) {
  const s = createMatch(undefined, .42)
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, 0, 'Ibis')
  const q = join(s, 5, 0, 'Rook')
  for (const a of s.players) Object.assign(a, { x: 130 + 5 * a.id, y: 130, z: 0 })
  Object.assign(p, { x: 0, y: 0, z: 10, invuln: 0 })
  Object.assign(q, { x: 0, y: 0, z: -10, invuln: 0, passiveShield: false })
  inputs[0] = { fire: true, weapon }
  return {
    s, p, q, inputs, events: type => s.events.filter(e => e.type === type),
    tick: (n = 1) => step(s, inputs, n / 30)
  }
}

test('committed taps discharge on the advertised tick, then enforce per-weapon recovery while allowing fast swap cadence', () => {
  for (const [slot, windup] of [[7, 3], [8, 9]]) {
    const { p, q, inputs, tick, events } = duel(slot)
    const startMag = arsenal[slot].maxAmmo
    tick()
    assert.equal(events('prime')[0].weapon, slot)
    inputs[0] = { weapon: 9 }
    tick(windup - 1)
    assert.equal(q.hp, q.maxHp)
    assert.equal(p.ammo, startMag)
    assert.equal(p.weapon, slot)
    tick()
    assert.equal(p.ammo, startMag - arsenal[slot].cost)
    assert.equal(events('shot')[0].weapon, slot)
    assert.ok(p.weaponCd[slot] > 0.3, `w${slot} maintains its own independent recovery cooldown`)
    tick(6)
    assert.equal(events('hit')[0].weapon, slot)
    assert.equal(q.hp, q.maxHp - arsenal[slot].power)
    // Swapping to w9 only respects the 0.12s global cadence guard (already elapsed during 6 ticks = 0.20s),
    // and w9 uses its own independent 12-round magazine.
    inputs[0].fire = true
    tick(1)
    assert.equal(p.weapon, 9)
    assert.equal(events('shot').at(-1).weapon, 9)
    assert.equal(p.weaponAmmo[2], 11)
  }
})

test('the linked rifle preserves hip-fire projectile range and enters whole-map 0ms hitscan sniper scope on RMB', () => {
  // Unscoped hip-fire (RMB off) spawns fast 250u/s projectile: cost 2, recovery 0.48s, power 96, range 120u.
  for (const [d, expected] of [[65, 96], [110, 96], [123, 0]]) {
    const { p, q, inputs, tick, events } = duel(5)
    Object.assign(p, { y: 70, z: d / 2 })
    Object.assign(q, { y: 70, z: -d / 2 })
    inputs[0].lock = false
    inputs[0].ping = true
    tick(20)
    assert.equal(q.maxHp - q.hp, expected)
    assert.equal(p.target, -1)
    assert.equal(events('ping')[0].target, d <= 120 ? q.id : -1)
  }
  // Scoped mode (RMB held) disables auto-lock and reaches far beyond 120u with 0ms hitscan.
  const { p, q, inputs, tick } = duel(5)
  Object.assign(p, { y: 70, z: 200 })
  Object.assign(q, { y: 70, z: -200 })
  inputs[0].lock = true
  tick(2)
  assert.equal(p.target, -1)
  assert.ok(q.hp < q.maxHp, 'scoped linked rifle hits at 400u')
})

test('stow and guard cancel a charge, empty magazines cannot prime, and a shot draws from stow', () => {
  for (const stance of [{ stow: true }, { guard: 3 }]) {
    const { p, q, inputs, tick, events } = duel(8)
    tick()
    inputs[0] = stance
    tick(12)
    assert.equal(q.hp, q.maxHp)
    assert.equal(p.ammo, arsenal[8].maxAmmo)
    assert.equal(p.stow, !!stance.stow)
    p.ammo = 0
    inputs[0] = { fire: true, weapon: 8 }
    tick()
    assert.equal(events('prime').length, 1)
    inputs[0] = { stow: true, fire: true, weapon: 2 }
    tick(5)
    assert.equal(p.stow, false)
    assert.equal(q.hp, q.maxHp - 34)
  }
})

test('eight remote beams split by target order, preserve launch weapon, and update impact coordinates', () => {
  const { s, p, q, inputs, tick, events } = duel(6)
  Object.assign(s.players[6], { x: 5, y: 0, z: -10, invuln: 0, passiveShield: false })
  Object.assign(s.players[7], { x: -5, y: 0, z: -14, invuln: 0, passiveShield: false })
  tick(4)
  assert.equal(events('podFire').length, 8)
  assert.equal(events('dragoon')[0].combo, 0)
  assert.equal(p.ammo, arsenal[6].maxAmmo - arsenal[6].cost)
  inputs[0] = { weapon: 2 }
  q.z = -8
  tick(11)
  assert.equal(events('hit').length, 0)
  tick(2)
  assert.equal(p.weapon, 2)
  assert.equal(events('hit').filter(e => e.weapon === 6).length, 8)
  assert.equal(p.damage, 144)
})

test('a diving target can break remote tracking, and replacement pilots inherit no missiles', () => {
  for (const replace of [false, true]) {
    const { s, q, tick, events } = duel(6)
    tick(4)
    if (replace) {
      const next = join(s, 5, 0, 'Echo')
      Object.assign(next, { invuln: 0, x: q.x, y: q.y, z: q.z })
    } else Object.assign(q, { x: -18, z: 27 })
    tick(12)
    assert.equal(events('hit').length, 0)
  }
})

test('paired rails push targets, reduce displacement against guard, and kick the shooter backward', () => {
  for (const guard of [0, 3]) {
    const { p, q, inputs, tick, events } = duel(7)
    inputs[5] = { guard }
    // Wait past 0.22s Just Guard window so Active Front Guard (75% DR) is exercised.
    if (guard) {
      inputs[0] = { weapon: 7 }
      tick(10)
      inputs[0] = { weapon: 7, fire: true }
    }
    tick(10)
    assert.ok(p.z > 10.6)
    assert.equal(events('shot').length, 1)
    assert.equal(events('hit')[0].blocked, guard ? 1 : 0)
    assert.ok(guard ? q.z > -12 : q.z < -13)
  }
})

test('cannon splash reaches nearby enemies with falloff, excludes teammates and stops at walls', () => {
  const { s, q, tick, events } = duel(8)
  Object.assign(s.players[6], { x: 3, y: 0, z: -10, invuln: 0, passiveShield: false })
  Object.assign(s.players[1], { x: -3, y: 0, z: -10, invuln: 0, passiveShield: false })
  tick(18)
  assert.equal(q.hp, q.maxHp - 165)
  assert.deepEqual(events('hit').map(e => [e.target, e.amount]), [[5, 165], [6, 66]])
  const wall = duel(8)
  Object.assign(wall.p, { x: -18, z: 26 })
  Object.assign(wall.q, { x: -18, z: 4 })
  wall.tick(18)
  assert.equal(wall.events('shot')[0].z, 24)
  assert.equal(wall.events('hit').length, 0)
})

test('alternating and dedicated rifle hands identify the correct muzzle and killing weapon', () => {
  const { tick, events } = duel()
  tick(20)
  assert.deepEqual(events('shot').map(e => e.hand), [1, 2, 1])
  for (const slot of [9, 10]) {
    const d = duel(slot)
    d.q.hp = 30
    d.tick(6)
    assert.equal(d.events('shot')[0].hand, slot - 8)
    for (const type of ['shot', 'hit', 'kill']) assert.equal(d.events(type)[0].weapon, slot)
  }
})

test('one shield counters with the free arm, dual guard suppresses attacks, and held guard emits once', () => {
  for (const guard of [1, 2, 3]) {
    const { p, q, inputs, tick, events } = duel()
    p.passiveShield = false
    inputs[5] = { guard, weapon: 5, fire: true }
    // Wait past 0.22s Just Guard window so active guard 75% DR is tested cleanly.
    inputs[0] = { weapon: 2 }
    tick(10)
    inputs[0] = { weapon: 2, fire: true }
    tick(10)
    assert.equal(q.hp, q.maxHp - Math.round(34 * 0.25))
    assert.equal(events('hit').find(e => e.target === q.id).blocked, 1)
    assert.deepEqual(events('guard'), [{ type: 'guard', id: q.id, target: -1, x: 0, y: 1.6, z: -10, guard }])
    assert.equal(p.hp, p.maxHp - (guard === 3 ? 0 : 68))
    if (guard !== 3) {
      const counter = events('shot').find(e => e.id === q.id)
      assert.equal(counter.hand, guard)
      assert.equal(counter.weapon, guard + 8)
    }
    inputs[5] = {}
    tick()
    assert.equal(q.weapon, 5)
    assert.equal(q.guard, 0)
  }
})

test('manual defense respects pilot-relative left, right, rear and vertical aim', () => {
  for (const [guard, x, z, pitch, expectedBlocked] of [
    [1, 9, 6, 0, 1], [2, 9, 6, 0, 1], [2, -9, 6, 0, 1], [1, -9, 6, 0, 1],
    [3, 0, -8, 0, 0], [3, 0, 1, 0, 0], [3, 0, 1, Math.PI / 2, 1]
  ]) {
    const d = duel()
    Object.assign(d.q, { y: 55, z: 0 })
    Object.assign(d.p, { x, z, y: z === 1 ? 68 : 55 })
    d.inputs[0].yaw = Math.atan2(-x, z)
    d.inputs[0].pitch = Math.atan2(d.q.y - d.p.y, Math.hypot(x, z))
    d.inputs[0].fire = false
    d.inputs[5] = { guard, pitch }
    d.tick(10)
    d.inputs[0].fire = true
    d.tick(10)
    assert.equal(d.events('hit')[0].blocked, expectedBlocked)
  }
})

test('zero boost keeps active guard up; only shield HP depletion breaks guard into 20s cooldown', () => {
  const { q, inputs, tick, events } = duel()
  inputs[5] = { guard: 3, fire: true }
  q.boost = 0
  tick(20)
  assert.equal(q.guard, 3)
  assert.equal(q.shieldBroken, false)
  assert.ok(events('guard').length >= 1)
  q.shieldHp = 10
  tick(10)
  assert.equal(q.guard, 0)
  assert.equal(q.shieldBroken, true)
  assert.ok(q.shieldCooldown > 18)
})

test('opposing rails meet at the same contact point before their impulses cancel', () => {
  const { s, q, inputs, tick, events } = duel(7)
  q.z = 0
  Object.assign(s.players[1], { x: 0, y: 0, z: -10, invuln: 0 })
  inputs[1] = { fire: true, weapon: 7, yaw: Math.PI }
  tick(10)
  assert.equal(events('hit').length, 2)
  assert.equal(Math.round(q.z), 0)
  // Front hit (65) + rear Back-Attack Crit (round(65 * 1.35) = 88) = 153
  assert.equal(q.maxHp - q.hp, 153)
})

test('delayed hits use the origin at launch, even if the striker is now behind the target', () => {
  const { p, q, inputs, tick, events } = duel(2)
  inputs[5] = { guard: 3 }
  tick(10)
  p.z = -20
  inputs[0] = { weapon: 9 }
  tick(8)
  const hit = events('hit')[0]
  assert.equal(hit.weapon, 2)
  assert.ok([1, 2].includes(hit.blocked))
})
