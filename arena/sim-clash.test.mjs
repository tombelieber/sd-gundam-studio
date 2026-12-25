import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clashBounds, clashSite } from './clash-site.mjs'
import { respawnDelay } from './sim-constants.mjs'
import { resolveHits } from './sim-wasm-host.mjs'
import { createMatch, join, leave, step } from './sim.mjs'

const dt = 1 / 30
const commands = (input = {}) => Array.from({ length: 10 }, (_, id) => input[id] ?? {})
const hit = (p, q, power = q.maxHp) => ({ p, q, power, weapon: 2, origin: { x: q.x, y: q.y + 1.6, z: q.z + 5 } })

test('clash has ten seats, no control point and no percentage limit', () => {
  const s = createMatch('clash', 0)
  assert.equal(s.clash, true)
  assert.ok(!s.relay && !s.flight)
  assert.equal(s.airspace, clashBounds)
  assert.deepEqual(s.players.map(p => p.team), [0, 0, 0, 0, 0, 1, 1, 1, 1, 1])
  s.score[0] = 99
  s.players[5].invuln = 0
  s.players[5].passiveShield = false
  resolveHits(s, [hit(s.players[0], s.players[5])])
  step(s, commands())
  assert.deepEqual(s.score, [100, 0])
  assert.deepEqual([s.owner, s.capture, s.contested, s.winner], [-1, 0, false, null])
  s.time = 180 - dt
  step(s, commands())
  assert.deepEqual([s.winner, s.remaining, s.overtime], [0, 0, false])
})

test('only the final enemy blow scores, even through assists, repeated hits and seat changes', () => {
  const s = createMatch('clash', 0)
  const [a, b, , , , q] = s.players
  b.invuln = q.invuln = 0
  b.passiveShield = q.passiveShield = false
  resolveHits(s, [hit(a, b), hit(a, q, 1), hit(b, q), hit(a, q)])
  assert.equal(b.hp, b.maxHp)
  assert.deepEqual([a.assists, a.kills, b.kills, q.deaths], [1, 0, 1, 1])
  assert.equal(s.events.filter(e => e.type === 'kill').length, 1)
  assert.deepEqual(s.score, [1, 0])
  s.time = 30
  const replacement = join(s, b.id, 0, 'Pilot')
  assert.equal(replacement.kills, 0)
  assert.equal(leave(s, b.id).kills, 0)
  assert.deepEqual(s.score, [1, 0])
})

function exchange(s, seat, trade) {
  const input = commands()
  for (const id of [seat, seat + 5]) {
    const p = s.players[id]
    const side = p.team ? -1 : 1
    const yaw = side * Math.PI / 2
    Object.assign(p, {
      x: clashSite.x - 4 * side, y: clashSite.top - 3, z: clashSite.z,
      yaw, pitch: 0, vx: 0, vy: 0, vz: 0, hp: 10, invuln: 0, passiveShield: false
    })
    input[id] = { yaw, pitch: 0, weapon: 2, fire: !p.team || trade, passiveShield: false }
  }
  step(s, input, 5 * dt)
}

test('a trade on the buzzer reaches overtime and only a lead after all shots wins', () => {
  const s = createMatch('clash', 0)
  s.time = 180 - 5 * dt
  exchange(s, 0, true)
  assert.deepEqual(s.score, [1, 1])
  assert.deepEqual([s.overtime, s.winner], [true, null])
  exchange(s, 1, false)
  assert.deepEqual(s.score, [2, 1])
  assert.deepEqual([s.overtime, s.winner], [false, 0])
  const ended = s.time
  step(s, commands())
  assert.equal(s.time, ended)
})

test('a final tied exchange at the overtime limit draws', () => {
  const s = createMatch('clash', 0)
  s.time = 205 - 6 * dt
  step(s, commands())
  assert.deepEqual([s.overtime, s.winner], [true, null])
  exchange(s, 0, true)
  assert.deepEqual(s.score, [1, 1])
  assert.deepEqual([s.overtime, s.winner], [false, -1])
})

test('an untargeted ping calls teammates to the district centre', () => {
  const s = createMatch('clash', 0)
  const input = commands({ 0: { ping: true, pitch: 1.45 } })
  step(s, input)
  step(s, input)
  const { x, y, z } = clashSite
  assert.deepEqual(s.events.filter(e => e.type === 'ping'), [{ type: 'ping', id: 0, target: -1, x, y, z }])
})

function inDistrict(p) {
  assert.ok(p.x >= clashBounds.west && p.x <= clashBounds.x)
  assert.ok(p.z >= clashBounds.north && p.z <= clashBounds.z)
  assert.ok(p.y <= clashBounds.y)
}

test('joining, leaving and respawning stay in the district and clear stale input for one tick', () => {
  const s = createMatch('clash', .25)
  s.players.forEach(inDistrict)
  s.time = 20
  inDistrict(join(s, 1, 0, 'Pilot'))
  inDistrict(leave(s, 1))
  const q = s.players[0], p = s.players[6]
  q.invuln = 0
  q.passiveShield = false
  resolveHits(s, [hit(p, q)])
  const stale = commands({ 0: { fire: true, pitch: -1.25, weapon: 1, boost: true } })
  step(s, stale, respawnDelay - dt)
  assert.equal(q.hp, 0)
  step(s, stale)
  assert.equal(s.events.filter(e => e.type === 'spawn' && e.id === q.id).length, 1)
  assert.ok(q.invuln > 0 && !q.dashing && q.pitch !== -1.25)
  assert.deepEqual([q.hp, q.ammo, q.weapon], [q.maxHp, 6, 5])
  inDistrict(q)
  resolveHits(s, [hit(p, q)])
  assert.equal(q.hp, q.maxHp)
  step(s, commands({ 0: { fire: true, weapon: 2 } }))
  assert.equal(q.ammo, 11)
})
