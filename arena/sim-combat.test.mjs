import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoHealDelay, autoHealRate, createMatch, join, pickTarget, step } from './sim.mjs'
import { decodeBinaryFrame, decodeFrame, decodeOpenWorldFrame, encodeBinaryFrame, encodeFrame, encodeOpenWorldFrame } from './network-wire.mjs'
import { encodePilotName, encodePilotSlice } from './network-binary-ow.mjs'

const aim = { weapon: 2, fire: true, yaw: 0, pitch: 0 }
const special = { ...aim, weapon: 3 }
function duel(role = 0) {
  const s = createMatch(undefined, .25)
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, role, 'Kite')
  const q = join(s, 5, 0, 'Wave')
  // Keep extra pilots out of both the cone and the active arena.
  for (const a of s.players) Object.assign(a, { x: 130, y: 130, z: 0 })
  Object.assign(p, { x: 0, y: 0, z: 10, invuln: 0 })
  Object.assign(q, { x: 0, y: 0, z: -10, invuln: 0 })
  return { s, p, q, inputs }
}

test('hold-lock prioritizes a visible enemy, persists through a pass, and drops behind cover', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(s.players[1], { x: 0, y: 0, z: 2 })
  assert.equal(pickTarget(s, p, aim), q.id)
  inputs[0] = { ...aim, lock: true }
  step(s, inputs)
  assert.equal(p.target, q.id)
  assert.equal(q.hp, q.maxHp - 33)
  assert.equal(s.players[1].hp, s.players[1].maxHp)
  q.z = 16
  step(s, inputs)
  assert.equal(p.target, q.id)
  assert.equal(Math.abs(p.yaw), Math.PI)
  Object.assign(p, { x: -18, z: 26 })
  Object.assign(q, { x: -18, z: 3 })
  step(s, inputs, .5)
  assert.equal(p.target, -1)
  assert.equal(q.hp, q.maxHp - 33)
  const miss = s.events.filter(e => e.type === 'shot').at(-1)
  assert.equal(miss.target, -1)
  assert.equal(miss.z, 24)
})

test('manual hits, ammunition, cooldown and charging obey the simulation clock', () => {
  const { s, p, q, inputs } = duel()
  inputs[0] = aim
  step(s, inputs)
  assert.equal(q.hp, q.maxHp - 40)
  assert.equal(p.damage, 40)
  assert.equal(p.ammo, 11)
  assert.ok(p.sp > 0 && q.sp > 0)
  step(s, inputs, .1)
  assert.equal(p.ammo, 11)
  inputs[0] = { ...aim, pitch: .9 }
  step(s, inputs, 6)
  assert.equal(q.hp, q.maxHp - 40)
  assert.ok(p.ammo <= 1)
  inputs[0] = {}
  step(s, inputs, 6)
  assert.equal(p.ammo, 12)
})

test('saber closes distance and lands a three-hit combo with a knockback finisher', () => {
  const { s, p, q, inputs } = duel()
  q.z = 3
  inputs[0] = { ...aim, weapon: 1 }
  step(s, inputs, .7)
  for (const type of ['prime', 'slash', 'hit']) {
    const sequence = s.events.filter(e => e.type === type).map(e => [e.weapon, e.combo])
    assert.deepEqual(sequence, [[1, 1], [1, 2], [1, 3]])
  }
  assert.equal(q.hp, q.maxHp - 262)
  assert.ok(q.vy > 0 && q.z < 0 && p.z < 6)
})

test('a missile salvo tracks briefly, and dipping behind cover breaks it', () => {
  for (const dodge of [false, true]) {
    const { s, p, q, inputs } = duel()
    inputs[0] = special
    step(s, inputs)
    assert.equal(p.skill, 7)
    assert.equal(q.hp, q.maxHp)
    if (dodge) Object.assign(q, { x: -18, z: 27 })
    step(s, inputs, .5)
    assert.equal(q.hp, q.maxHp - (dodge ? 0 : 112))
    assert.equal(s.events.filter(e => e.type === 'missile').length, 1)
  }
})

test('vanguard protects nearby allies and medic heals only nearby allies, capped by max HP', () => {
  const { s, p, q, inputs } = duel(1)
  const ally = s.players[1]
  Object.assign(ally, { x: 0, y: 0, z: 6, invuln: 0 })
  inputs[5] = { ...aim, yaw: Math.PI }
  inputs[0] = special
  step(s, inputs)
  assert.equal(ally.hp, ally.maxHp - 12)
  assert.equal(s.events.find(e => e.type === 'hit').blocked, 1)
  assert.equal(p.shield, 4)
  assert.equal(p.skill, 10)
  const medic = s.players[2]
  Object.assign(medic, { x: 2, y: 0, z: 8, hp: 20 })
  Object.assign(q, { z: 2, hp: 180 })
  inputs[2] = special
  step(s, inputs)
  assert.equal(medic.skill, 8)
  assert.equal(medic.hp, 135)
  assert.equal(ally.hp, ally.maxHp)
  assert.equal(medic.healing, 127)
  assert.equal(q.hp, 180)
})

test('full burst needs 100 SP and strikes only exposed enemies in the forward sector', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(s.players[6], { x: 4, y: 0, z: -11, invuln: 0 })
  Object.assign(s.players[7], { x: 0, y: 0, z: 15, invuln: 0 })
  inputs[0] = { ...aim, weapon: 4 }
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  p.sp = 100
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  assert.equal(s.events.at(-1).type, 'prime')
  step(s, inputs, 7 / 30)
  assert.equal(p.sp, 0)
  assert.deepEqual(s.events.filter(e => e.type === 'burst').map(e => [e.target, e.weapon]), [[5, 4], [6, 4]])
  assert.equal(p.damage, 360)
})

test('simultaneous lethal hits trade fairly and both pilots respawn with protection', () => {
  const { s, p, q, inputs } = duel()
  p.hp = q.hp = 18
  inputs[0] = aim
  inputs[5] = { ...aim, yaw: Math.PI }
  step(s, inputs)
  for (const pilot of [p, q]) {
    assert.equal(pilot.kills, 1)
    assert.equal(pilot.deaths, 1)
    assert.equal(pilot.damage, 18)
    assert.equal(pilot.respawn, 3.5)
  }
  inputs[0] = {}
  inputs[5] = {}
  step(s, inputs, 3.5)
  for (const pilot of [p, q]) {
    assert.equal(pilot.hp, pilot.maxHp)
    assert.equal(pilot.ammo, 12)
    assert.equal(Math.abs(pilot.z), 53)
    assert.ok(pilot.invuln > 1.9)
  }
})

test('firing simultaneously drops both spawn shields before either ray is tested', () => {
  const { s, p, q, inputs } = duel()
  p.invuln = q.invuln = 1
  inputs[0] = aim
  inputs[5] = { ...aim, yaw: Math.PI }
  step(s, inputs)
  assert.equal(p.hp, q.hp)
  assert.equal(p.hp, p.maxHp - 40)
})

test('team ping identifies an exposed threat or the point, on cooldown and only at the rising edge', () => {
  const { s, p, q, inputs } = duel()
  const pings = () => s.events.filter(e => e.type === 'ping')
  inputs[0] = { lock: true, ping: true }
  step(s, inputs)
  assert.deepEqual(pings(), [{ type: 'ping', id: p.id, target: q.id, x: q.x, y: q.y + 1.6, z: q.z }])
  step(s, inputs, .2)
  inputs[0] = {}
  step(s, inputs)
  inputs[0] = { ping: true }
  step(s, inputs, 3)
  assert.equal(pings().length, 1)
  inputs[0] = {}
  step(s, inputs)
  inputs[0] = { yaw: Math.PI, ping: true }
  step(s, inputs)
  assert.deepEqual(pings().at(-1), { type: 'ping', id: p.id, target: -1, x: 0, y: 0, z: 0 })
})

test('assist credit follows a pilot, not a seat replaced mid-fight', () => {
  for (const replace of [true, false]) {
    const { s, q, inputs } = duel()
    inputs[0] = aim
    q.hp = 50
    step(s, inputs)
    inputs[0] = {}
    if (replace) join(s, 0, 0, 'Newcomer')
    Object.assign(s.players[1], { x: 0, y: 0, z: 5 })
    inputs[1] = aim
    step(s, inputs)
    assert.equal(s.players[0].assists, replace ? 0 : 1)
    assert.equal(s.players[1].kills, 1)
  }
})

test('in aerial combat a locked saber can close vertically, not just along the ground plane', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(p, { x: 4, y: 60, z: 10 })
  Object.assign(q, { x: 4, y: 67, z: 10 })
  inputs[0] = { weapon: 1, lock: true, fire: true, yaw: 0, pitch: Math.PI / 2 }
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  assert.equal(s.events.at(-1).type, 'prime')
  step(s, inputs, .1)
  assert.equal(q.hp, q.maxHp - 68)
  assert.ok(p.y > 64 && p.y < q.y)
  assert.equal(p.boost, 95)
})

test('out-of-combat auto-heal waits 10s, heals smoothly up to maxHp, resets on combat, and skips dead pilots', () => {
  const { s, p, q, inputs } = duel()
  assert.equal(autoHealDelay, 10)
  assert.equal(autoHealRate, 0.06)

  // Deal damage to q at t ≈ 0.033s
  inputs[0] = aim
  step(s, inputs)
  const damagedHp = q.maxHp - 40
  assert.equal(q.hp, damagedHp)
  assert.equal(q.autoHealing, false)
  assert.equal(q.outOfCombatSec, 0)
  assert.equal(q.healDelayRemaining, 10)

  // Stop fighting and wait 9.5 seconds -> NO auto-heal yet
  inputs[0] = {}
  step(s, inputs, 9.5)
  assert.equal(q.hp, damagedHp)
  assert.equal(q.autoHealing, false)
  assert.ok(q.outOfCombatSec >= 9.4 && q.outOfCombatSec < 10)
  assert.ok(q.healDelayRemaining > 0 && q.healDelayRemaining <= 0.6)

  // Advance 1.5 seconds more (total 11.0s out of combat -> 1.0s of healing)
  step(s, inputs, 1.5)
  const expectedAfter1s = damagedHp + q.maxHp * autoHealRate * 1.0
  assert.ok(q.hp > damagedHp, 'should start healing after 10s out of combat')
  assert.ok(Math.abs(q.hp - expectedAfter1s) < 2.0, `smooth rate expected ~${expectedAfter1s}, got ${q.hp}`)
  assert.equal(q.autoHealing, true)
  assert.equal(q.healDelayRemaining, 0)
  assert.ok(q.outOfCombatSec >= 10.9)

  // Verify autoHealing bit round-trips across JSON, SGF3 binary, and SGF4 open-world binary frames
  const jsonDecoded = decodeFrame(JSON.parse(encodeFrame(s)))
  assert.equal(jsonDecoded.players[q.id].autoHealing, true)
  assert.equal(jsonDecoded.players[p.id].autoHealing, false)
  const binDecoded = decodeBinaryFrame(encodeBinaryFrame(s))
  assert.equal(binDecoded.players[q.id].autoHealing, true)
  assert.equal(binDecoded.players[p.id].autoHealing, false)
  const owSlice = encodePilotSlice(q, encodePilotName(q.name), true)
  const owFrame = decodeOpenWorldFrame(encodeOpenWorldFrame({
    state: { ...s, shared: true, pvp: true },
    seq: 1, baseSeq: 0, activeCount: 1, slices: [owSlice], vacated: [], distant: [], events: [], damagePatch: null
  }), [], null)
  assert.equal(owFrame.players[q.id].autoHealing, true)

  // Firing a combat weapon resets the 10s timer and pauses auto-heal immediately
  const hpBeforeShot = q.hp
  inputs[5] = { weapon: 2, fire: true, yaw: 0, pitch: 0.9 }
  step(s, inputs)
  assert.equal(q.autoHealing, false)
  assert.equal(q.outOfCombatSec, 0)
  assert.equal(q.healDelayRemaining, 10)
  inputs[5] = {}
  step(s, inputs, 5)
  assert.equal(q.hp, hpBeforeShot)
  assert.equal(q.autoHealing, false)

  // Taking damage also resets the 10s timer
  inputs[0] = aim
  step(s, inputs)
  const afterSecondHit = q.hp
  assert.ok(afterSecondHit < hpBeforeShot)
  assert.equal(q.autoHealing, false)
  assert.equal(q.outOfCombatSec, 0)
  inputs[0] = {}
  step(s, inputs, 9.5)
  assert.equal(q.hp, afterSecondHit)

  // Wait long enough to heal fully -> caps strictly at maxHp and clears autoHealing
  step(s, inputs, 20)
  assert.equal(q.hp, q.maxHp)
  assert.equal(q.autoHealing, false)

  // Dead pilots do NOT auto-heal while awaiting respawn
  q.hp = 10
  inputs[0] = aim
  step(s, inputs)
  assert.equal(q.hp, 0)
  assert.ok(q.respawn > 3)
  inputs[0] = {}
  step(s, inputs, 2)
  assert.equal(q.hp, 0)
  assert.equal(q.autoHealing, false)
})
