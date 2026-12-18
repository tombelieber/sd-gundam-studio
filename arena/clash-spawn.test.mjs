import assert from 'node:assert/strict'
import {test} from 'node:test'
import {clashSite, clashBounds} from './clash-site.mjs'
import {clashSpawn} from './clash-spawn.mjs'
import {obstruction, floorAt} from './map.mjs'
import {center, range} from './sim-aim.mjs'
import {move} from './sim-flight.mjs'

function opening() {
  const players = Array.from({length: 10}, (_, id) => ({
    id, team: id < 5 ? 0 : 1, hp: 420, vx: 0, vy: 0, vz: 0, boost: 100
  }))
  const state = {time: 0, players, damageChunks: []}
  for (const p of players) clashSpawn(p, state)
  return state
}

function checkLane(p) {
  const {x, y, z, yaw, pitch} = p
  assert.ok((z - clashSite.z) * (p.team ? -1 : 1) > 0)
  assert.ok(x > clashBounds.west && x < clashBounds.x)
  assert.ok(z > clashBounds.north && z < clashBounds.z)
  assert.ok(y > floorAt(x, z, 3) + 2 && y + 3.2 <= clashBounds.y)
  const eye = {x: x - 17 * Math.sin(yaw), y: y + 6, z: z + 17 * Math.cos(yaw)}
  assert.equal(obstruction(center(p), eye, 2.9), 1)
  const fly = {...p}
  const input = {boost: true, mz: 1, yaw, pitch}
  for (let i = 0; i < 30; i++) move(fly, input, 1 / 30, false, [], clashBounds)
  assert.ok(range(p, fly) > 48)
  assert.ok(Math.hypot(fly.vx, fly.vy, fly.vz) > 65)
  assert.ok(Math.hypot(fly.x - clashSite.x, fly.z - clashSite.z) < Math.hypot(x - clashSite.x, z - clashSite.z))
}

test('both formations face the centre with clear camera and one-second boost lanes', () => {
  const state = opening()
  for (const p of state.players) {
    checkLane(p)
    for (const q of state.players) {
      if (p.id !== q.id) assert.ok(range(p, q) > (p.team === q.team ? 10 : 76))
    }
  }
})

test('a camper forces a safe lane, even with a stale player at the joining seat', () => {
  for (let id = 0; id < 10; id++) {
    const state = opening()
    state.time = 12
    const p = state.players[id]
    const camper = state.players[(id + 5) % 10]
    Object.assign(camper, {x: p.x, y: p.y, z: p.z})
    const fresh = {...p}
    clashSpawn(fresh, state)
    assert.ok(range(fresh, camper) > 27)
    checkLane(fresh)
    state.players[id] = {...fresh, team: camper.team}
    const before = structuredClone(state)
    const next = {...p}
    clashSpawn(next, state)
    assert.deepEqual(next, fresh)
    assert.deepEqual(state, before)
  }
})

test('successive replacements avoid living pilots while ignoring empty seats', () => {
  const state = opening()
  state.time = 65
  const [pilot] = state.players
  const expected = {...pilot}
  for (const q of state.players) q.hp = 0
  clashSpawn(pilot, state)
  assert.equal(range(pilot, expected), 0)
  for (const q of state.players.slice(1)) {
    Object.assign(q, {x: pilot.x, y: pilot.y, z: pilot.z, hp: 100})
    clashSpawn(pilot, state)
    for (const other of state.players) if (other.hp) assert.ok(range(pilot, other) > 5)
  }
})
