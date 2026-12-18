import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatch, join, step } from './sim.mjs'
import { assignment } from './sim-intercept.mjs'
import { floorAt } from './map.mjs'

test('one flier can draw an interceptor away, but cannot pull the opposing team off the point', () => {
  const s = createMatch()
  const p = join(s, 0, 0, 'Wing')
  assert.equal(s.players.filter(q => assignment(s, q)).length, 0)
  p.y = 60
  const tasks = () => s.players.map(q => assignment(s, q)).filter(task => task?.id === 0)
  assert.equal(tasks().length, 1)
  s.remaining = 12
  assert.equal(tasks().length, 0)
})

test('an interceptor can pursue over Hong Kong rooftops, engage and return without teleporting', () => {
  const s = createMatch(undefined, .2)
  Object.assign(join(s, 0, 0, 'Wing'), { x: -110, y: 98, z: -274 })
  const q = s.players[5]
  const inputs = s.players.map(() => ({}))
  inputs[q.id] = null
  let sortie = false
  for (let i = 0; i < 14 * 30 && !q.damage; i++) {
    const { x, y, z } = q
    step(s, inputs)
    assert.ok(Math.hypot(q.x - x, q.y - y, q.z - z) < 3)
    assert.ok(q.y >= floorAt(q.x, q.z, .92) - .001)
    if (q.z < -180 && q.y > 65) sortie = true
  }
  assert.ok(sortie && q.damage > 0)
  Object.assign(s.players[0], { x: 0, z: 53, y: 0 })
  step(s, inputs, 12)
  assert.ok(Math.hypot(q.x, q.z) < 25 && q.y < 18)
})
