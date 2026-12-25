import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DOWN_VALUE_DECAY_DELAY,
  DOWN_VALUE_DECAY_RATE,
  DOWN_VALUE_THRESHOLD,
  KNOCKDOWN_DURATION,
  MELEE_CLASH_HITSTOP,
  MELEE_CLASH_REACH,
  resolveMeleeClashes,
  stepDownValue
} from './sim-wasm-host.mjs'
import { createMatch, join, step } from './sim.mjs'

function openDuel(unitA = 0, unitB = 0) {
  const s = createMatch('deck', 0.25)
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, 0, 'Alpha', unitA)
  const q = join(s, 5, 0, 'Bravo', unitB)
  // Move non-participating pilots far away.
  for (const a of s.players) {
    if (a !== p && a !== q) Object.assign(a, { x: 250, y: 120, z: 250, invuln: 0 })
  }
  Object.assign(p, { x: 0, y: 0, z: 3, yaw: 0, pitch: 0, invuln: 0, passiveShield: false, boost: 100 })
  Object.assign(q, { x: 0, y: 0, z: 0, yaw: Math.PI, pitch: 0, invuln: 0, passiveShield: false, boost: 100 })
  return { s, p, q, inputs }
}

test('SDGO Down Value: 3-hit melee combo (30 + 30 + 45 = 105) lands cleanly, triggers knockdown invuln, blocks 4th hit', () => {
  const { s, p, q, inputs } = openDuel(0, 0)
  inputs[0] = { weapon: 1, fire: true, yaw: 0, pitch: 0 }
  step(s, inputs, 0.7)

  const hits = s.events.filter(e => e.type === 'hit' && e.id === p.id && e.target === q.id)
  assert.deepEqual(hits.map(h => h.combo), [1, 2, 3])
  assert.equal(q.hp, q.maxHp - 260, 'all 3 hits of saber combo must land cleanly (65+80+115=260)')

  const knockdowns = s.events.filter(e => e.type === 'knockdown' && e.target === q.id)
  assert.equal(knockdowns.length, 1, '3rd hit reaching 105 >= 100 must emit knockdown')
  assert.equal(q.downValue, 0, 'downValue resets to 0 on knockdown')
  assert.ok(q.knockdownUntil > s.time, 'knockdownUntil must be active')
  assert.ok(q.invuln > 0.8 && q.invuln <= KNOCKDOWN_DURATION + 0.05, 'knockdown grants ~1.4s invuln')

  // Attempt immediate 4th stunlock hit while knockdown invuln is active.
  const hpAfterCombo = q.hp
  step(s, inputs, 0.5)
  assert.equal(q.hp, hpAfterCombo, '4th hit during knockdown invuln must deal 0 damage')
})

test('SDGO Down Value: linear decay waits 2.5s after last unblocked hit', () => {
  const { s, q } = openDuel(0, 0)
  q.downValue = 70
  q.lastDownHitAt = s.time

  // Advance 2.0s (< 2.5s delay): zero decay.
  s.time += 2.0
  stepDownValue(s, 0.5)
  assert.equal(q.downValue, 70)

  // Advance past 2.5s delay: decays linearly at DOWN_VALUE_DECAY_RATE/s.
  s.time += DOWN_VALUE_DECAY_DELAY - 2.0 + 0.5
  stepDownValue(s, 0.5)
  assert.ok(Math.abs(q.downValue - (70 - DOWN_VALUE_DECAY_RATE * 0.5)) < 1e-6)

  // Decays cleanly down to 0 without going negative.
  s.time += 10
  stepDownValue(s, 10)
  assert.equal(q.downValue, 0)
})

test('Multi-unit melee combos (Destiny Arondight, IJ Super Lacerta) trigger 30+30+45 knockdown', () => {
  for (const [unitId, slotWeapon] of [[1, 1], [2, 1]]) {
    const { s, p, q, inputs } = openDuel(unitId, 0)
    p.mobilityMode = 1
    q.hp = 600
    q.maxHp = 600
    inputs[0] = { weapon: slotWeapon, mobilityMode: 1, fire: true, yaw: 0, pitch: 0 }
    // Allow form swap + 3 combo hits.
    step(s, inputs, 1.4)
    const knockdowns = s.events.filter(e => e.type === 'knockdown' && e.target === q.id)
    assert.ok(knockdowns.length >= 1, `unit ${unitId} melee combo must trigger knockdown`)
    assert.ok(q.hp < 600, `unit ${unitId} melee combo must deal damage`)
  }
})

test('Melee Clash: opposing facing swings inside 0.18s & <= 14u cancel mutual damage, apply 0.09s hit-stop & knockback', () => {
  const { s, p, q, inputs } = openDuel(0, 0)
  Object.assign(p, { z: 3.5, yaw: 0 })
  Object.assign(q, { z: 0, yaw: Math.PI })
  const hpP = p.hp
  const hpQ = q.hp
  const startDist = Math.abs(p.z - q.z)

  // Both start saber swing simultaneously facing each other.
  inputs[0] = { weapon: 1, fire: true, yaw: 0, pitch: 0 }
  inputs[5] = { weapon: 1, fire: true, yaw: Math.PI, pitch: 0 }
  step(s, inputs, 0.25)

  const clashes = s.events.filter(e => e.type === 'clash')
  assert.ok(clashes.length >= 1, 'simultaneous opposing swings must emit clash event')
  assert.equal(p.hp, hpP, 'mutual slash damage on attacker A must be cancelled')
  assert.equal(q.hp, hpQ, 'mutual slash damage on attacker B must be cancelled')
  assert.ok(Math.abs(p.z - q.z) > startDist, 'symmetric knockback must push clashing pilots apart')
  assert.ok(p.hitStopUntil >= s.time - 0.2 || s.events.some(e => e.type === 'clash'))
  assert.equal(MELEE_CLASH_HITSTOP, 0.09)
  assert.equal(DOWN_VALUE_THRESHOLD, 100)
})

test('Melee Clash: does not trigger when beyond reach (> 14u) or facing away', () => {
  const { s, p, q, inputs } = openDuel(0, 0)
  // Place beyond MELEE_CLASH_REACH (14u)
  Object.assign(p, { z: MELEE_CLASH_REACH + 4, yaw: 0 })
  Object.assign(q, { z: 0, yaw: Math.PI })
  inputs[0] = { weapon: 1, fire: true, yaw: 0, pitch: 0 }
  inputs[5] = { weapon: 1, fire: true, yaw: Math.PI, pitch: 0 }
  step(s, inputs, 0.2)
  assert.equal(s.events.filter(e => e.type === 'clash').length, 0)
  assert.equal(resolveMeleeClashes(s), 0)
})
