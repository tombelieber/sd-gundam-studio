import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botInput } from './bots.mjs'
import { floorAt } from './map.mjs'
import { createMatch, join, step } from './sim.mjs'

const dt = 1 / 30

// Keep both suits still to inspect the decisions a pilot makes at the
// controls, independently of projectile timing and authoritative movement.
function duel(id = 0) {
  const s = createMatch(undefined, .23)
  const p = s.players[id], q = s.players[5]
  for (const other of s.players) {
    if (other !== p && other !== q) other.hp = 0
    Object.assign(other, { invuln: 0, skill: 9, x: 0, z: other.team ? -16 : 16 })
  }
  function sample(n) {
    return Array.from({ length: n }, () => {
      s.time += dt
      return botInput(s, p, dt)
    })
  }
  return { s, p, q, sample }
}

test('each seat shows its second bank before firing a single manual attack', () => {
  for (const [slot, weapon] of [[0, 5], [1, 8], [2, 7], [3, 6], [4, 7]]) {
    const { sample } = duel(slot)
    const inputs = sample(8 * 30)
    const selected = inputs.findIndex(i => i.weapon === weapon)
    const fired = inputs.findIndex(i => i.weapon === weapon && i.fire)
    assert.ok(selected > 2 * 30 && fired - selected >= 6)
    const attempts = inputs.filter(i => i.weapon === weapon && i.fire)
    assert.ok(attempts.length > 0 && attempts.length <= 8)
    assert.ok(attempts.every(i => !i.lock))
    assert.ok(inputs.slice(fired + 8).every(i => i.weapon === 2))
  }
})

test('bank selection respects ammo and stops when cover breaks the firing solution', () => {
  const low = duel()
  low.p.ammo = 2
  assert.ok(low.sample(8 * 30).every(i => i.weapon === 2))
  const { p, q, sample } = duel()
  let changed = false
  for (let i = 0; i < 7 * 30; i++) {
    if (sample(1)[0].weapon !== 5) continue
    changed = true
    Object.assign(p, { x: -17, z: 28 })
    Object.assign(q, { x: -17, z: -4 })
    break
  }
  assert.ok(changed)
  assert.ok(sample(24).every(i => !i.fire))
})

test('manual defense follows damage with a delay, a short counter window, then a cooldown', () => {
  for (const hp of [360, 80]) {
    const { p, sample } = duel()
    assert.ok(sample(45).every(i => !i.guard))
    p.hp = hp
    const answer = sample(50)
    assert.ok(answer.findIndex(i => i.guard) >= 4)
    const held = answer.filter(i => i.guard)
    assert.ok(held.length && held.length <= 22)
    if (hp === 80) assert.ok(held.every(i => i.guard === 3 && !i.fire))
    else assert.ok(held.every(i => i.guard < 3 && i.fire && i.weapon === i.guard + 8 && !i.lock))
    p.hp -= 10
    assert.ok(sample(36).every(i => !i.guard))
  }
})

test('given two similar threats a pilot covers a nearby medic', () => {
  const { s, q, sample } = duel()
  const medic = s.players[2]
  const attacker = s.players[6]
  q.x = -5
  Object.assign(medic, { hp: medic.maxHp, x: 6 })
  Object.assign(attacker, { hp: attacker.maxHp, x: 5, target: medic.id })
  assert.ok(sample(25).at(-1).yaw > 0)
})

test('a pursuing striker banks over city roofs and can miss a stationary pilot', () => {
  const s = createMatch(undefined, .23)
  const q = join(s, 0, 0, 'Wing')
  Object.assign(q, { x: -110, y: 98, z: -274 })
  const p = s.players[5]
  const inputs = s.players.map(() => ({}))
  inputs[p.id] = null
  let arc = 0, previous = null
  for (let tick = 0; tick < 14 * 30 && q.hp; tick++) {
    step(s, inputs)
    assert.ok(p.y >= floorAt(p.x, p.z, .92) - .001)
    if (Math.hypot(q.x - p.x, q.z - p.z, q.y - p.y) > 34) continue
    const angle = Math.atan2(p.x - q.x, p.z - q.z)
    if (previous !== null) {
      const turn = angle - previous
      arc += Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
    }
    previous = angle
  }
  const shots = s.events.filter(e => e.type === 'shot' && e.id === p.id)
  const hits = s.events.filter(e => e.type === 'hit' && e.id === p.id)
  assert.ok(arc > .5)
  assert.ok(hits.some(e => e.target === q.id))
  assert.ok(shots.some(e => e.target === -1))
})
