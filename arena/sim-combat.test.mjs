import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoHealDelay, autoHealRate, createMatch, join, pickTarget, setPilotLag, step } from './sim.mjs'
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
  Object.assign(p, { x: 0, y: 0, z: 10, invuln: 0, passiveShield: false })
  Object.assign(q, { x: 0, y: 0, z: -10, invuln: 0, passiveShield: false })
  return { s, p, q, inputs }
}

test('hold-lock prioritizes a visible enemy in the forward cone without snapping camera yaw, breaks behind pilot and behind cover', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(s.players[1], { x: 0, y: 0, z: 2 })
  assert.equal(pickTarget(s, p, aim), q.id)
  inputs[0] = { ...aim, lock: true }
  step(s, inputs, 6 / 30)
  assert.equal(p.target, q.id)
  assert.equal(s.players[1].hp, s.players[1].maxHp)
  // Lateral strafe inside the forward hold cone preserves lock without snapping server yaw.
  q.x = 5
  step(s, inputs)
  assert.equal(p.target, q.id)
  assert.equal(p.yaw, 0, 'server p.yaw never snaps during soft auto-lock')
  // Flying behind the pilot breaks forward-cone lock cleanly (no 360° aimbot).
  q.z = 16
  step(s, inputs)
  assert.equal(p.target, -1)
  // Re-acquiring in front then moving behind solid cover also drops lock.
  Object.assign(p, { x: -18, z: 26 })
  Object.assign(q, { x: -18, z: 3 })
  step(s, inputs, .5)
  assert.equal(p.target, -1)
})

test('manual hits, ammunition, cooldown and charging obey the simulation clock', () => {
  const { s, p, q, inputs } = duel()
  inputs[0] = aim
  step(s, inputs, 6 / 30)
  assert.equal(q.hp, q.maxHp - 34)
  assert.equal(p.damage, 34)
  assert.equal(p.ammo, 11)
  assert.ok(p.sp > 0 && q.sp > 0)
  inputs[0] = { ...aim, pitch: .9 }
  step(s, inputs, 9)
  assert.equal(q.hp, q.maxHp - 34)
  assert.ok(p.ammo <= 3 || p.weaponOverheated)
  inputs[0] = {}
  step(s, inputs, 9)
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
  assert.equal(q.hp, q.maxHp - 260)
  assert.ok(q.vy > 0 && q.z < 0 && p.z < 6)
})

test('duelist role skill casts SEED Overdrive (10s CD, 5s buff, no fake tracking missiles)', () => {
  const { s, p, q, inputs } = duel()
  inputs[0] = special
  step(s, inputs)
  assert.equal(p.skill, 10)
  assert.ok(p.overdrive >= 4.9)
  assert.equal(q.hp, q.maxHp)
  assert.equal(s.events.filter(e => e.type === 'overdrive').length, 1)
  assert.equal(s.events.filter(e => e.type === 'missile').length, 0)
})

test('vanguard protects nearby allies and medic heals only nearby allies, capped by max HP', () => {
  const { s, p, q, inputs } = duel(1)
  const ally = s.players[1]
  Object.assign(ally, { x: 0, y: 0, z: 6, invuln: 0, passiveShield: false })
  inputs[5] = { ...aim, yaw: Math.PI }
  inputs[0] = special
  step(s, inputs, 5 / 30)
  assert.equal(ally.hp, ally.maxHp - 10)
  assert.equal(s.events.find(e => e.type === 'hit').blocked, 1)
  assert.ok(Math.abs(p.shield - (4 - 4 / 30)) < 1e-6)
  assert.ok(Math.abs(p.skill - (10 - 4 / 30)) < 1e-6)
  const medic = s.players[2]
  Object.assign(medic, { x: 2, y: 0, z: 8, hp: 20 })
  Object.assign(q, { z: 2, hp: 180 })
  inputs[2] = special
  step(s, inputs)
  assert.equal(medic.skill, 8)
  assert.equal(medic.hp, 135)
  assert.equal(ally.hp, ally.maxHp)
  assert.equal(medic.healing, 125)
  assert.equal(q.hp, 180)
})

test('full burst needs 100 SP, starts 0.40s super-armor windup, and fires 3 waves (3x120 = 360 dmg/target)', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(s.players[6], { x: 4, y: 0, z: -11, invuln: 0, passiveShield: false })
  Object.assign(s.players[7], { x: 0, y: 0, z: 15, invuln: 0, passiveShield: false })
  inputs[0] = { ...aim, weapon: 4 }
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  p.sp = 100
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  assert.equal(s.events.at(-1).type, 'ultCharge')
  assert.ok(p.ultWindup > 0)
  step(s, inputs, 0.85)
  assert.ok(p.sp < 1)
  assert.equal(s.events.filter(e => e.type === 'burst').length, 6) // 3 waves x 2 targets
  assert.equal(p.damage, 720) // 360 x 2 targets
})

test('simultaneous lethal hits trade fairly and both pilots respawn with protection', () => {
  const { s, p, q, inputs } = duel()
  p.hp = q.hp = 18
  inputs[0] = aim
  inputs[5] = { ...aim, yaw: Math.PI }
  step(s, inputs, 5 / 30)
  for (const pilot of [p, q]) {
    assert.equal(pilot.kills, 1)
    assert.equal(pilot.deaths, 1)
    assert.equal(pilot.damage, 18)
    assert.ok(pilot.respawn > 3.3 && pilot.respawn <= 3.5)
  }
  inputs[0] = {}
  inputs[5] = {}
  step(s, inputs, 3.6)
  for (const pilot of [p, q]) {
    assert.equal(pilot.hp, pilot.maxHp)
    assert.equal(pilot.ammo, pilot.maxAmmo)
    assert.equal(pilot.weaponAmmo[2], 12)
    assert.equal(Math.abs(pilot.z), 53)
    assert.ok(pilot.invuln > 1.7)
  }
})

test('firing simultaneously drops both spawn shields before either ray is tested', () => {
  const { s, p, q, inputs } = duel()
  p.invuln = q.invuln = 1
  inputs[0] = aim
  inputs[5] = { ...aim, yaw: Math.PI }
  step(s, inputs, 5 / 30)
  assert.equal(p.hp, q.hp)
  assert.equal(p.hp, p.maxHp - 34)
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
    step(s, inputs, 5 / 30)
    inputs[0] = {}
    if (replace) join(s, 0, 0, 'Newcomer')
    Object.assign(s.players[1], { x: 0, y: 0, z: 5, passiveShield: false })
    inputs[1] = aim
    step(s, inputs, 5 / 30)
    assert.equal(s.players[0].assists, replace ? 0 : 1)
    assert.equal(s.players[1].kills, 1)
  }
})

test('in aerial combat a saber can close vertically, not just along the ground plane', () => {
  const { s, p, q, inputs } = duel()
  Object.assign(p, { x: 4, y: 60, z: 10 })
  Object.assign(q, { x: 4, y: 67, z: 10 })
  inputs[0] = { weapon: 1, lock: false, fire: true, yaw: 0, pitch: Math.PI / 2 }
  step(s, inputs)
  assert.equal(q.hp, q.maxHp)
  assert.equal(s.events.at(-1).type, 'prime')
  step(s, inputs, .1)
  assert.equal(q.hp, q.maxHp - 65)
  assert.ok(p.y > 64 && p.y < q.y)
  assert.equal(p.boost, 95)
})

test('out-of-combat auto-heal waits 10s, heals smoothly up to maxHp, resets on combat, and skips dead pilots', () => {
  const { s, p, q, inputs } = duel()
  assert.equal(autoHealDelay, 10)
  assert.equal(autoHealRate, 0.06)

  // Deal damage to q via projectile across ~5 ticks
  inputs[0] = aim
  step(s, inputs, 5 / 30)
  const damagedHp = q.maxHp - 34
  assert.equal(q.hp, damagedHp)
  assert.equal(q.autoHealing, false)
  assert.ok(q.outOfCombatSec < 0.2)
  assert.ok(q.healDelayRemaining > 9.8)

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
  assert.ok(Math.abs(q.hp - expectedAfter1s) < 3.5, `smooth rate expected ~${expectedAfter1s}, got ${q.hp}`)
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
  step(s, inputs, 5 / 30)
  const afterSecondHit = q.hp
  assert.ok(afterSecondHit < hpBeforeShot)
  assert.equal(q.autoHealing, false)
  assert.ok(q.outOfCombatSec < 0.2)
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
  step(s, inputs, 5 / 30)
  assert.equal(q.hp, 0)
  assert.ok(q.respawn > 3)
  inputs[0] = {}
  step(s, inputs, 2)
  assert.equal(q.hp, 0)
  assert.equal(q.autoHealing, false)
})

test('server lag compensation rewinds moving targets cleanly at 80-120ms RTT on 30Hz and 60Hz', async () => {
  const { createLagComp, evictPilot, recordWorld, setPilotRtt } = await import('./lag-comp.mjs')
  for (const [mode, dt, rttMs] of [['relay', 1 / 30, 120], ['pvp', 1 / 60, 100]]) {
    const s = createMatch(mode, 0.2)
    const interpMs = mode === 'pvp' ? 25 : 33
    const lc = createLagComp({ interpDelayMs: interpMs })
    s.lagComp = lc
    const p = join(s, 0, 0, 'Shooter')
    const q = join(s, mode === 'pvp' ? 1 : 5, 0, 'Runner')
    p.bot = false
    for (const a of s.players) {
      if (a !== p && a !== q) Object.assign(a, { x: 400, y: 120, z: 400, invuln: 0 })
    }
    Object.assign(p, { x: 0, y: 30, z: 0, yaw: 0, pitch: 0, invuln: 0, weapon: 5, ammo: 12 })
    Object.assign(q, { x: -12, y: 30, z: -40, yaw: Math.PI / 2, pitch: 0, invuln: 0, vx: 60, vy: 0, vz: 0, passiveShield: false })
    const moveInputs = s.players.map(() => ({}))
    moveInputs[q.id] = { mx: 0, mz: 1, yaw: Math.PI / 2, pitch: 0, boost: true }
    const lagSec = Math.min(0.18, (rttMs / 2 + interpMs) / 1000)
    const totalTicks = Math.round(0.3 / dt)
    const sampleTick = totalTicks - Math.round(lagSec / dt)
    let pastX = q.x
    for (let i = 0; i < totalTicks; i++) {
      step(s, moveInputs, dt)
      recordWorld(lc, s, s.time * 1000)
      if (i === sampleTick) pastX = q.x
    }
    assert.ok(Math.abs(q.x - pastX) > 3.5, `runner moved far enough (${Math.abs(q.x - pastX).toFixed(2)}u)`)
    const aimYaw = Math.atan2(pastX - p.x, -(q.z - p.z))
    const aimPitch = Math.atan2(q.y - p.y, Math.hypot(pastX - p.x, q.z - p.z))
    const beforeHp = q.hp
    // Without lag comp, aiming at where the runner was `lagSec` ago misses (using 0ms hitscan Weapon 5 scoped).
    const missInputs = s.players.map(() => ({}))
    missInputs[p.id] = { weapon: 5, lock: true, fire: true, yaw: aimYaw, pitch: aimPitch }
    missInputs[q.id] = moveInputs[q.id]
    setPilotRtt(lc, p.id, 0)
    step(s, missInputs, dt)
    assert.equal(q.hp, beforeHp, `${mode} without lag comp misses moving target`)

    // Wait cooldown & re-run crossing with server RTT lag compensation enabled.
    setPilotRtt(lc, p.id, rttMs)
    step(s, s.players.map(() => ({})), 0.95)
    p.ammo = 12
    Object.assign(q, { x: -12, y: 30, z: -40, vx: 60, vy: 0, vz: 0 })
    evictPilot(lc, q.id)
    let aimPastX = q.x
    for (let i = 0; i < totalTicks; i++) {
      step(s, moveInputs, dt)
      recordWorld(lc, s, s.time * 1000)
      if (i === sampleTick) aimPastX = q.x
    }
    const hitYaw = Math.atan2(aimPastX - p.x, -(q.z - p.z))
    const hitPitch = Math.atan2(q.y - p.y, Math.hypot(aimPastX - p.x, q.z - p.z))
    const shotInputs = s.players.map(() => ({}))
    shotInputs[p.id] = { weapon: 5, lock: true, fire: true, yaw: hitYaw, pitch: hitPitch }
    shotInputs[q.id] = moveInputs[q.id]
    step(s, shotInputs, dt)
    assert.ok(q.hp < beforeHp, `${mode} @ ${rttMs}ms RTT lag comp hits moving target`)
  }
})

test('100ms fire input buffer fires on the tick cooldown clears after early tap release', () => {
  const s = createMatch('pvp', 0.2)
  const p = join(s, 0, 0, 'Tapper')
  Object.assign(p, { x: 0, y: 30, z: 0, invuln: 0, weapon: 2, ammo: 12 })
  step(s, [{ weapon: 2, fire: true }], 1 / 60)
  assert.equal(p.ammo, 11)
  // Step until ~0.06s remains on weapon 2 cooldown (recovery 0.28s -> wait 0.22s)
  step(s, [{}], 0.22)
  assert.equal(p.ammo, 11)
  // Tap and immediately release during the last 100ms of cooldown.
  step(s, [{ weapon: 2, fire: true }], 1 / 60)
  step(s, [{ weapon: 2, fire: false }], 0.08)
  assert.equal(p.ammo, 10, 'buffered tap discharged once cooldown cleared')
})
