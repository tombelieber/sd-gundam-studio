import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botInput } from './bots.mjs'
import { chunkById, chunkDamage } from './destruction.mjs'
import { blocked, ceilingAt, floorAt } from './map.mjs'
import { center } from './sim-aim.mjs'
import { createMatch, join, pickTarget, step } from './sim.mjs'

const fire = weapon => ({ weapon, fire: true, yaw: Math.PI })
const fractures = s => s.events.filter(e => e.type === 'fracture')

function cargo(mode) {
  const s = createMatch(mode, .26)
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, 0, 'Ibis')
  const q = join(s, 5, 0, 'Rook')
  for (const a of s.players) Object.assign(a, { x: 140 + 5 * a.id, y: 130, z: 0 })
  Object.assign(p, { x: 15.5, y: 0, z: 30, yaw: Math.PI, invuln: 0 })
  Object.assign(q, { x: 15.5, y: 0, z: 46, yaw: 0, invuln: 0 })
  return { s, p, q, inputs }
}

test('both 5v5 modes open a real firing and traversal lane only after the last damaging shot', () => {
  for (const mode of ['deck', 'relay']) {
    const { s, p, q, inputs } = cargo(mode)
    q.passiveShield = false
    inputs[0] = { ...fire(2), lock: true }
    step(s, inputs, 17 / 30)
    assert.equal(p.target, -1)
    assert.equal(pickTarget(s, p), -1)
    assert.equal(floorAt(p.x, 38, .92, s.damageChunks, 0), 8)
    assert.deepEqual(fractures(s).map(e => e.blocked), [1, 1])
    step(s, inputs, 2 / 30)
    const e = fractures(s).at(-1)
    assert.equal(e.blocked, 0)
    assert.equal(e.z, 35)
    assert.equal(chunkDamage(s.damageChunks, e.target), chunkById(e.target).hp)
    assert.equal(p.damage, 0)
    assert.ok(p.sp < 1)
    assert.equal(q.hp, q.maxHp)
    assert.equal(pickTarget(s, p), q.id)
    step(s, inputs, 12 / 30)
    assert.ok(q.hp < q.maxHp, 'post-breach projectile hits target behind opened wall')
    q.x = 29
    inputs[0] = { mz: 1, yaw: Math.PI }
    step(s, inputs, 1.5)
    assert.ok(p.z > 43 && p.y === 0)
    assert.equal(floorAt(20, 38, 0, s.damageChunks), 8)
    assert.deepEqual(createMatch(mode).damageChunks, [])
  }
})

test('every attack contacts the first intact surface on its actual impact tick', () => {
  for (const [slot, maxTicks, power] of [
    [1, 6, 55], [2, 6, 25], [3, 12, 100], [4, 10, 250], [5, 10, 145],
    [6, 20, 110], [7, 8, 160], [8, 14, 200], [9, 6, 18], [10, 6, 18]
  ]) {
    const { s, p, q, inputs } = cargo()
    if (slot === 1) p.z = 32
    p.sp = 100
    inputs[0] = fire(slot)
    step(s, inputs, maxTicks / 30)
    const hit = fractures(s)[0]
    assert.equal(hit?.weapon, slot, `weapon ${slot} should fracture facade`)
    assert.equal(hit.id, p.id)
    assert.ok(hit.amount > 0 && hit.amount <= Math.min(power, chunkById(hit.target).hp))
    assert.ok(Math.abs(hit.z - 35) < .001)
    assert.equal(q.hp, q.maxHp)
  }
})

test('pillars absorb tracked missiles after evasive movement, without stale weapon metadata', () => {
  const { s, q, inputs } = cargo()
  q.z = 33
  inputs[0] = fire(3)
  step(s, inputs)
  assert.equal(s.events.find(e => e.type === 'missile').target, q.id)
  q.z = 46
  inputs[0] = { weapon: 2 }
  step(s, inputs, 8 / 30)
  assert.equal(fractures(s)[0].weapon, 3)
  assert.equal(q.hp, q.maxHp)
})

test('a guard intercepts the shot, and an enemy barrier only protects exposed surfaces within reach', () => {
  for (const scenario of ['guard', 'front', 'back', 'far']) {
    const { s, inputs } = cargo()
    const q = join(s, 5, 1, 'Guardian')
    Object.assign(q, {
      x: scenario === 'guard' ? 15.5 : 19, y: 0, yaw: 0, invuln: 0,
      z: scenario === 'far' ? 47 : scenario === 'back' ? 42 : 33
    })
    inputs[0] = fire(2)
    inputs[5] = scenario === 'guard' ? { guard: 3 } : { weapon: 3, fire: true }
    step(s, inputs, 4 / 30)
    if (scenario === 'guard') {
      assert.ok([1, 2].includes(s.events.find(e => e.type === 'hit')?.blocked))
      assert.deepEqual(s.damageChunks, [])
    } else {
      assert.equal(fractures(s)[0]?.amount, scenario === 'front' ? 8 : 25)
    }
  }
})

test('a pilot sees and reacts to a newly opened lane on its next ordinary scan', () => {
  const { s, p, inputs } = cargo()
  p.bot = true
  function scan(ticks) {
    let fired = false
    for (let i = 0; i < ticks; i++) {
      if (botInput(s, p, 1 / 30).fire) fired = true
      s.time += 1 / 30
    }
    return fired
  }
  assert.equal(scan(30), false)
  inputs[0] = fire(2)
  step(s, inputs, 1.0)
  assert.equal(scan(60), true)
})

test('free flight breaches both IFC facades and respects the remaining floor and ceiling', () => {
  const s = createMatch('flight')
  const p = s.players[0]
  Object.assign(p, { x: -151, y: 17.4, z: 90, yaw: Math.PI })
  const to = { x: -151, y: 19, z: 143 }
  assert.equal(blocked(center(p), to, 0, s.damageChunks), true)
  step(s, [fire(2)], 6)
  assert.equal(blocked(center(p), to, 0, s.damageChunks), false)
  assert.equal(fractures(s).filter(e => !e.blocked).length, 2)
  step(s, [{ mz: 1, yaw: Math.PI }], 1.74)
  assert.ok(p.z > 123 && p.z < 126)
  step(s, [{ jump: true }], .4)
  const ceiling = ceilingAt(p.x, p.z, .92, s.damageChunks, p.y)
  assert.ok(Number.isFinite(ceiling) && Math.abs(p.y + 3.2 - ceiling) < .001)
  step(s, [{ dive: true }], .5)
  assert.equal(p.y, floorAt(p.x, p.z, .92, s.damageChunks, p.y))
  // The beam is centred at y=19. Stop on the lip of the 2.34-radius
  // channel, including the pilot's .92 clearance, not the old cell floor.
  const rise=Math.sqrt(2.34**2-.92**2)
  assert.ok(Math.abs(p.y-(19-rise))<.03)
  assert.ok(Math.abs(ceiling-(19+rise))<.03)
  assert.ok(floorAt(-153, p.z, .92, s.damageChunks, p.y)>ceiling)
})

test('losing a load-bearing IFC floor collapses the unsupported tower with bounded debris cues', () => {
  const s = createMatch('flight')
  const p = s.players[0]
  Object.assign(p, { x: -151, y: 9.2, z: 113, yaw: Math.PI })
  step(s, [fire(8)], 1.8)
  assert.ok(fractures(s).some(e => e.blocked && e.amount > 0))
  s.events.length = 0
  p.x = -146
  step(s, [fire(8)], 1.1)
  const failed = s.damageChunks.filter(([id, amount]) => amount === chunkById(id).hp)
  const cues = fractures(s)
  assert.ok(failed.length > 32 && cues.length <= 32)
  assert.ok(cues.some(e => !e.amount && !e.blocked && e.y > 73))
  assert.ok(cues.some(e => !e.amount && !e.blocked && e.y < 22))
  assert.ok(floorAt(-151, 125, .92, s.damageChunks) < 15)
})

test('reinforced bunkers withstand stray fire while concentrated heavy attacks still cut a lane', () => {
  for (const [weapon, ticks, opened] of [
    [2, 50, false], [7, 30, true], [8, 50, true], [1, 25, true], [4, 12, true]
  ]) {
    const s = createMatch('flight')
    Object.assign(s.players[0], { x: -18.5, y: 0, z: 27, yaw: 0, sp: 100 })
    step(s, [{ weapon, fire: true, yaw: 0 }], ticks / 30)
    const front = fractures(s).filter(e => e.target === fractures(s)[0].target)
    assert.ok(front.length >= 1)
    assert.equal(front.at(-1).blocked, opened ? 0 : 1)
    assert.equal(floorAt(-18.5, 22, .92, s.damageChunks), opened ? 0 : 8)
  }
})

test('a simultaneous follow-up cannot leak damage through cover opened on the same tick', () => {
  const { s, q, inputs } = cargo()
  inputs[0] = fire(2)
  step(s, inputs, 14 / 30)
  const wing = s.players[1]
  Object.assign(wing, { x: 13, y: 0, z: 30, yaw: Math.PI, invuln: 0 })
  inputs[1] = { ...fire(2), lock: true }
  step(s, inputs)
  assert.equal(fractures(s).at(-1).blocked, 0)
  assert.equal(q.hp, q.maxHp)
  assert.equal(wing.target, -1)
  step(s, inputs)
  assert.equal(wing.target, q.id)
})
