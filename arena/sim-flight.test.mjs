import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, join, step } from './sim.mjs'
import { move } from './sim-flight.mjs'
import { floorAt } from './map.mjs'

const dt = 1 / 30
function travel(p, input, frames, flight = false) {
  for (let i = 0; i < frames; i++) move(p, input, dt, flight)
}

test('movement is camera relative with no diagonal speed advantage', () => {
  const [forward, diagonal, east] = createMatch().players
  travel(forward, { mz: 1 }, 12)
  travel(diagonal, { mx: 1, mz: 1 }, 12)
  travel(east, { mz: 1, yaw: Math.PI/2 }, 12)
  assert.ok(forward.vz === -10.5 && forward.vx === 0)
  assert.ok(Math.abs(Math.hypot(diagonal.vx, diagonal.vz) - 10.5) < 1e-8)
  assert.ok(east.x > 10 && Math.abs(east.z - 53) < 1e-8)
})

test('lateral tap maintains the step through release; boost has an actual budget', () => {
  const p = createMatch().players[0]
  const start = move(p, { mx: 1, boost: true }, dt)
  assert.equal(start, 1)
  travel(p, {}, 5)
  assert.ok(p.x > 4.9 && p.z === 53)
  assert.equal(p.boost, 80)
  travel(p, {}, 40)
  assert.equal(p.boost, 100)
  travel(p, { mx: 1, boost: true }, 5)
  assert.equal(p.boost, 80)
  Object.assign(p, { x: 0, z: 0 })
  travel(p, {}, 12)
  p.boost = 0
  travel(p, { mz: 1, boost: true }, 4)
  assert.equal(p.dashing, false)
  assert.ok(p.boost >= 0)
})

test('jump tap, one airborne jump, sustained climb and dive landing', () => {
  const p = createMatch().players[0]
  move(p, { jump: true }, dt)
  travel(p, {}, 13)
  assert.ok(p.y > 3 && p.vy < 5)
  move(p, { jump: true }, dt)
  assert.ok(p.vy > 14)
  travel(p, {}, 13)
  move(p, { jump: true }, dt)
  assert.ok(p.vy < 6)
  travel(p, { jump: true }, 65)
  assert.ok(p.y > 20)
  travel(p, {}, 25)
  assert.equal(p.vy, 0)
  let landings = 0
  for (let i = 0; i < 95; i++) if (move(p, { dive: true }, dt) & 2) landings++
  assert.equal(p.y, 0)
  assert.equal(landings, 1)
})

test('cover blocks a fast dash but the roof is landable and the pilot can slide along it', () => {
  const p = createMatch().players[0]
  Object.assign(p, { x: -18, z: 49 })
  travel(p, { mz: 1, boost: true }, 18, true)
  assert.ok(p.z >= 44.9)
  const before = p.x
  travel(p, { mx: 1, mz: 1 }, 5)
  assert.ok(p.x > before && p.z >= 44.9)
  travel(p, { jump: true }, 24)
  travel(p, { mz: 1 }, 18)
  travel(p, { dive: true }, 26)
  assert.equal(p.y, 8)
  assert.equal(p.y, floorAt(p.x, p.z))
})

test('cruise is accessible in a match. Solo flight never spawns bots, loses fuel or times out', () => {
  const s = createMatch('flight')
  const p = join(s, 0, 2, 'Kite')
  step(s, [{ jump: true }], 8)
  assert.equal(p.y, 155)
  step(s, [{ yaw: Math.PI/2, boost: true, fire: true, weapon: 2 }], 12)
  assert.equal(p.x, 560)
  assert.ok(s.events.some(e => e.type === 'shot'))
  s.time = 208
  step(s)
  assert.equal(s.winner, null)
  assert.equal(p.boost, 100)
  assert.equal(s.players.length, 1)
  const q = createMatch().players[0]
  q.y = 45
  travel(q, { mz: 1, boost: true }, 45)
  assert.ok(q.vz <= -69 && q.z < 0)
})

test('a landed pilot can follow a gentle Hong Kong grade and stops on contact with the world edge', () => {
  const p = createMatch('flight').players[0]
  Object.assign(p, { x: -191, z: 255, y: floorAt(-191, 255, .92) })
  const y = p.y
  travel(p, { mx: 1 }, 5, true)
  assert.ok(p.x > -189.5 && p.y > y)
  assert.equal(p.y, floorAt(p.x, p.z, .92))
  Object.assign(p, { x: 559, y: 130, vx: 70 })
  travel(p, { mx: 1, boost: true }, 2, true)
  assert.equal(p.x, 560)
  assert.equal(p.vx, 0)
})

test('grounded suits make contact instead of walking through each other, with vertical clearance for a fly-by', () => {
  const s = createMatch()
  const a = s.players[0], b = s.players[5]
  const inputs = s.players.map(() => ({}))
  inputs[a.id] = inputs[b.id] = { mz: 1 }
  a.z = 4
  b.z = -4
  step(s, inputs, 1)
  assert.ok(a.z - b.z > 1.7)
  assert.ok(Math.abs(a.z + b.z) < .001)
  b.y = 25
  step(s, inputs, 1)
  assert.ok(a.z < b.z)
})
