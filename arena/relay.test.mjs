import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blocked, floorAt } from './map.mjs'
import { isLand } from './shore.mjs'
import { relayAt, zones } from './relay.mjs'
import { createMatch, join, leave, step } from './sim.mjs'
import { center, range } from './sim-aim.mjs'
import { move } from './sim-flight.mjs'

const tick = 1 / 30
const idle = Array.from({ length: 10 }, () => ({}))
const position = (p, zone) => Object.assign(p, { x: zone.x, y: zone.y - 1.6, z: zone.z })

test('Sky Relay rotates twice on the 30Hz clock and stays in Wan Chai through overtime', () => {
  let t = 0
  for (let i = 0; i <= 205 * 30; i++, t += tick) {
    const { index, zone, next, opens, switchIn } = relayAt(t)
    assert.equal(index, Math.min(2, Math.floor(i / 1800)))
    assert.equal(zone, zones[index])
    assert.equal(next, zones[index+1] ?? null)
    const remaining = index ? Math.max(0, index * 60 + 6 - i / 30) : 0
    assert.ok(Math.abs(opens - remaining) < 1e-7)
    if (!next) assert.equal(switchIn, Infinity)
    else assert.ok(Math.abs(switchIn - ((index+1) * 60 - i / 30)) < 1e-7)
  }
  assert.equal(relayAt(61).opens, 5)
  assert.equal(relayAt(126).opens, 0)
})

test('spawn lanes and crossings are open over the harbour, within one transfer window', () => {
  const s = createMatch('relay')
  assert.equal(s.relay, true)
  assert.equal(s.flight, false)
  assert.equal(s.players.length, 10)
  for (const [index, zone] of zones.entries()) {
    s.time = index * 60
    assert.equal(zone.r, 14)
    assert.equal(isLand(zone.x, zone.z), false)
    assert.ok(floorAt(zone.x, zone.z, zone.r) < zone.y - zone.r)
    for (let i = 0; i < 10; i++) {
      const p = join(s, i, i % 3, 'Pilot')
      assert.equal(blocked(center(p), zone, 1), false)
      assert.ok(range(center(p), zone) > 50)
      for (let n = 0; n < 30; n++) move(p, { yaw: p.yaw, mz: 1, boost: true }, tick)
      assert.ok(range(center(p), zone) < zone.r)
    }
    if (!index) continue
    const p = position(join(s, 0, 0, 'Pilot'), zones[index - 1])
    const yaw = Math.atan2(zone.x - p.x, p.z - zone.z)
    let n = 0
    while (range(center(p), zone) > zone.r && n < 180) {
      move(p, { yaw, mz: 1, boost: true }, tick)
      n++
    }
    assert.ok(n < 180)
  }
})

test('rotation preserves live positions and score but clears ownership until the next opening', () => {
  for (const start of [60, 120]) {
    const s = createMatch('relay')
    Object.assign(s, { owner: 1, capture: 1, contested: true, score: [17, 29], time: start - tick })
    const current = zones[start / 60]
    const p = position(s.players[0], current)
    const before = s.players.map(center)
    step(s, idle)
    assert.deepEqual(s.players.map(center), before)
    step(s, idle, 6)
    assert.equal(s.owner, -1)
    assert.equal(s.capture, 0)
    assert.equal(s.contested, false)
    assert.deepEqual(s.score, [17, 29])
    assert.equal(s.events.length, 0)
    step(s, idle, 1)
    assert.equal(s.owner, 0)
    assert.ok(s.score[0] > 17)
    assert.deepEqual(s.events[0], { type: 'capture', id: p.id, target: -1, ...center(p) })
  }
})

test('entry and contest use the suit centre in a sphere, including a late overtime comeback', () => {
  const s = createMatch('relay')
  s.time = 178
  const zone = zones[2]
  const p = position(s.players[5], zone)
  p.y += zone.r + .01
  step(s, idle, 1)
  assert.equal(s.capture, 0)
  p.y -= .02
  step(s, idle)
  assert.ok(s.capture > 0)
  const q = position(s.players[0], zone)
  s.score = [40, 39]
  step(s, idle, 1)
  assert.ok(s.contested && s.overtime)
  q.x += zone.r + 1
  step(s, idle, 3)
  assert.equal(s.winner, 1)
})

test('late joins, bot handoffs and respawns use this relay, preserving the new heading for one tick', () => {
  const s = createMatch('relay')
  s.time = 119.99
  const p = join(s, 0, 1, 'Pilot')
  assert.ok(range(center(p), zones[1]) < 54)
  Object.assign(p, { hp: 0, respawn: .01 })
  const stale = [{ yaw: 0, fire: true, boost: true }, ...idle.slice(1)]
  step(s, stale)
  assert.ok(range(center(p), zones[2]) < 54)
  assert.equal(p.yaw, Math.PI / 2)
  assert.equal(p.ammo, 12)
  step(s, stale)
  assert.equal(p.yaw, 0)
  assert.equal(p.ammo, 10)
  const bot = leave(s, 0)
  assert.ok(bot.bot && range(center(bot), zones[2]) < 54)
})

test('the existing deck and free flight keep their original starts and mode fields', () => {
  for (const mode of [undefined, 'flight']) {
    const s = createMatch(mode)
    assert.equal('relay' in s, false)
    assert.equal(s.players.length, mode === 'flight' ? 1 : 10)
    const p = join(s, 0, 0, 'Pilot')
    assert.deepEqual([p.x, p.y, p.z, p.yaw], [0, 0, 53, 0])
  }
})

test('a team ping with no visible enemy points to the live relay during a transfer', () => {
  for (const [index, { x, y, z }] of zones.entries()) {
    const s = createMatch('relay')
    s.time = index * 60
    const p = join(s, 0, 0, 'Spotter')
    step(s, [{ ping: true, pitch: Math.PI / 2 }, ...idle.slice(1)])
    assert.deepEqual(s.events.find(e => e.type === 'ping'), {
      type: 'ping', id: p.id, target: -1, x, y, z
    })
  }
})
