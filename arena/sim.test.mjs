import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatch, join, leave, step } from './sim.mjs'

test('ten real seats can replace the original lineup and return to bot control', () => {
  const s = createMatch()
  assert.equal(s.players.length, 10)
  assert.ok(s.players.every(p => p.bot))
  for (let id = 0; id < 10; id++) join(s, id, 2, 'Pilot ' + id)
  assert.ok(s.players.every(p => !p.bot && p.role === 2 && p.name === 'Pilot ' + p.id))
  assert.equal(s.players.filter(p => p.team === 1).length, 5)
  assert.throws(() => join(s, 10, 0, 'Overflow'))
  assert.throws(() => join(s, 1, 5, 'Invalid'))
  const prior = s.players[0]
  leave(s, 0)
  assert.notEqual(s.players[0], prior)
  step(s, [], .5)
  assert.ok(s.players[0].bot && s.players[0].z < prior.z)
  assert.equal(s.players[1].z, 53)
})

test('control rewards capture, defense, neutralization and an uncontested finish', () => {
  const s = createMatch()
  const inputs = s.players.map(() => ({}))
  const a = s.players[0], b = s.players[5]
  a.z = 0
  a.y = 25
  step(s, inputs, 2)
  assert.equal(s.owner, -1)
  a.y = 0
  step(s, inputs, 2)
  assert.equal(s.owner, 0)
  assert.equal(s.capture, -1)
  assert.ok(s.score[0] > 0)
  const score = s.score[0]
  b.z = -3
  step(s, inputs, 1)
  assert.ok(s.contested)
  assert.ok(s.score[0] > score && s.score[0] < score + 1)
  s.score[0] = 99
  step(s, inputs, 3)
  assert.equal(s.score[0], 99)
  a.z = 17
  step(s, inputs, 1.5)
  assert.equal(s.owner, -1)
  assert.equal(s.contested, false)
  step(s, inputs, 1)
  assert.equal(s.owner, 1)
  assert.equal(s.capture, 1)
  assert.deepEqual(s.events.filter(e => e.type === 'capture').map(e => e.id), [0, 5])
  s.score[1] = 99.8
  step(s, inputs, 1)
  assert.equal(s.winner, 1)
  assert.equal(s.score[1], 100)
  const end = JSON.stringify(s)
  step(s, inputs, 5)
  assert.equal(JSON.stringify(s), end)
})

test('a last-second contest can turn into an overtime comeback, with a bounded draw', () => {
  const s = createMatch()
  const inputs = s.players.map(() => ({}))
  s.time = 179.95
  s.score = [37, 36]
  s.players[5].z = -3
  step(s, inputs, .1)
  assert.ok(s.overtime)
  assert.equal(s.remaining, 0)
  assert.equal(s.winner, null)
  step(s, inputs, 4)
  assert.equal(s.winner, 1)
  assert.equal(s.overtime, false)

  const drawn = createMatch()
  drawn.time = 179.9
  step(drawn, inputs, 30)
  assert.equal(drawn.winner, -1)
  assert.ok(drawn.time <= 205.04)
})

test('a seeded autonomous round runs to a result without leaking internal state', () => {
  const s = createMatch(undefined, .38)
  const events = new Set()
  for (let i = 0; i < 6200 && s.winner === null; i++) {
    step(s, [])
    for (const e of s.events) events.add(e.type)
    s.events.length = 0
  }
  assert.ok([-1, 0, 1].includes(s.winner))
  assert.ok(s.time > 80 && s.time <= 205.04)
  for (const action of ['shot', 'slash', 'dash', 'overdrive', 'shield', 'heal', 'ultCharge', 'burst', 'hit', 'kill', 'spawn', 'capture']) {
    assert.ok(events.has(action), 'Missing ' + action)
  }
  const wire = JSON.parse(JSON.stringify(s))
  assert.equal(wire.players.length, 10)
  assert.equal(wire.players.reduce((n, p) => n + p.kills - p.deaths, 0), 0)
  for (const p of wire.players) {
    assert.ok(!('contributors' in p))
    assert.ok(Object.values(p).every(v => v !== null))
    assert.ok(p.hp >= 0 && p.hp <= p.maxHp && p.boost >= 0 && p.boost <= 100)
  }
})
