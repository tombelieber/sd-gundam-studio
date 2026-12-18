import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botInput } from './bots.mjs'
import { move } from './sim-flight.mjs'

const dt = 1 / 30
function pilot(id, fields = {}) {
  const team = Number(id >= 5)
  return {
    id, team, role: [0, 1, 2, 0, 1][id % 5],
    x: 0, y: 0, z: team ? -8 : 8, yaw: team ? Math.PI : 0,
    vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420, ammo: 12, boost: 100,
    invuln: 0, respawn: 0, skill: 0, sp: 0, shield: 0, deaths: 0, ...fields,
  }
}

function arena(...players) {
  return { time: 0, seed: 0.13, players, owner: -1, remaining: 180, score: [0, 0] }
}

function sample(state, count) {
  const inputs = []
  for (let i = 0; i < count; i++) {
    inputs.push(botInput(state, state.players[0], dt))
    state.time += dt
  }
  return inputs
}

test('pilots react, aim manually between bursts, and keep their memory out of snapshots', () => {
  const state = arena(pilot(0, { skill: 4 }), pilot(5))
  const snapshot = JSON.stringify(state.players)
  const shots = sample(state, 110)
  assert.equal(JSON.stringify(state.players), snapshot)
  assert.deepEqual(shots, sample(arena(pilot(0, { skill: 4 }), pilot(5)), 110))
  assert.ok(shots.slice(0, 5).every(i => !i.fire))
  assert.ok(shots.some(i => i.weapon === 2 && i.fire && !i.lock))
  assert.ok(shots.slice(45).some(i => !i.fire))
  state.players[0].deaths++
  assert.ok(!botInput(state, state.players[0], dt).fire)
})

test('a pilot ignores solid cover, protected spawns and disabled suits as firing solutions', () => {
  const hidden = arena(pilot(0, { x: -17, z: 28 }), pilot(5, { x: -17, z: 4 }))
  for (const state of [hidden, arena(pilot(0), pilot(5, { invuln: 1 })), arena(pilot(0), pilot(5, { hp: 0 }))]) {
    assert.ok(sample(state, 24).every(i => !i.fire && !i.lock))
  }
})

test('pilots support allies without wasting barrier and pulse cooldowns', () => {
  const ward = pilot(1)
  const ally = pilot(0, { x: 3, hp: 180 })
  const medic = pilot(2, { x: 1 })
  const foes = pilot(6)
  for (const state of [arena(ward, ally, foes), arena(medic, ally, foes)]) {
    const input = botInput(state, state.players[0], dt)
    assert.ok(input.fire && input.weapon === 3)
  }
  const covered = arena(pilot(4), pilot(1, { shield: 2 }), foes)
  assert.ok(!botInput(covered, covered.players[0], dt).fire)
  const healthy = arena(pilot(2), pilot(0), foes)
  assert.ok(!botInput(healthy, healthy.players[0], dt).fire)
})

test('pilots choose between saber, missiles and full burst at different ranges', () => {
  for (const [p, weapon] of [[pilot(1, { z: -4, skill: 3 }), 1], [pilot(0), 3], [pilot(0, { sp: 100 }), 4]]) {
    const shots = sample(arena(p, pilot(5)), 20)
    assert.ok(shots.some(i => i.weapon === weapon && i.lock && i.fire))
  }
})

test('isolated pilots on both sides can scale deck cover, return from the water and capture', () => {
  for (let id = 0; id < 10; id++) {
    const home = id < 5 ? 1 : -1
    const p = pilot(id, { x: [-20, -10, 0, 10, 20][id % 5] * home, z: home * 53 })
    if (id === 2) Object.assign(p, { y: -2.6, z: 72, boost: 0 })
    if (id === 7) Object.assign(p, { y: 49, z: -70 })
    const state = arena(p)
    let entered = false
    for (let frame = 0; frame < 300; frame++) {
      const command = botInput(state, p, dt)
      assert.ok(Math.hypot(command.mx, command.mz) <= 1.00001)
      move(p, command, dt)
      state.time += dt
      if (Math.hypot(p.x, p.z) < 11 && p.y <= 6) {
        entered = true
        break
      }
    }
    assert.ok(entered, 'Pilot ' + id + ' failed to reach the zone')
  }
})

test('a wounded pilot falls back only briefly and commits to overtime', () => {
  const p = pilot(1, { x: -4, z: 10 })
  const state = arena(p)
  // Positive z is home for team zero; yaw can change while moving.
  const towardHome = () => {
    const i = botInput(state, p, dt)
    return i.mx * Math.sin(i.yaw) - i.mz * Math.cos(i.yaw)
  }
  assert.ok(towardHome() < 0)
  state.time = 1
  p.hp = 40
  assert.ok(towardHome() > 0)
  state.overtime = true
  assert.ok(towardHome() < 0)
  state.overtime = false
  state.time = 4
  assert.ok(towardHome() < 0)
})
