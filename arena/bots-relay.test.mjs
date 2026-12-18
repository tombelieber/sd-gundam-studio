import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botInput } from './bots.mjs'
import { flyRelay, relayDistance, relayAnchor } from './bots-relay.mjs'
import { relayAt, zones } from './relay.mjs'
import { createMatch, step } from './sim.mjs'
import { move } from './sim-flight.mjs'

const dt = 1 / 30

function position(p, zone, dx = 0, dz = 0) {
  Object.assign(p, { x: zone.x + dx, y: zone.y - 1.6, z: zone.z + dz, invuln: 0 })
}

test('relay pilots break off a deck-style chase and reach both new spheres before closure lifts', () => {
  for (const id of [0, 6, 2]) {
    const state = createMatch('relay', .25)
    const p = state.players[id]
    const rival = state.players[p.team ? 0 : 5]
    rival.bot = false
    state.players = [p, rival]
    for (const t of [60, 120]) {
      state.time = t - dt
      const { zone } = relayAt(state.time)
      position(p, zone)
      position(rival, zone, 8)
      botInput(state, p, dt)
      state.time = t
      const active = relayAt(t)
      let arrived = false
      for (let i = 0; i < active.opens / dt; i++) {
        const input = botInput(state, p, dt)
        if (!i) assert.ok(input.boost && !input.lock && !input.fire)
        const before = { x: p.x, y: p.y, z: p.z }
        move(p, input, dt)
        assert.ok(Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z) < 3)
        if (relayDistance(p, active.zone) <= active.zone.r) {
          arrived = true
          break
        }
        state.time += dt
      }
      assert.ok(arrived, 'Relay transfer at ' + t + ' for seat ' + id)
    }
  }
})

test('one pilot screens the approach while another defends and replacements take over', () => {
  const s = createMatch('relay', .7)
  const zone = zones[0]
  const [striker, defender, medic, , relief] = s.players
  position(defender, zone)
  position(relief, zone, 9)
  position(medic, zone, -12)
  position(striker, zone, 4)
  position(s.players[5], zone, 10)
  const leads = () => s.players.filter(p => !p.team && relayAnchor(s, p, zone)).map(p => p.id)
  assert.deepEqual(leads(), [defender.id])
  const guard = botInput(s, defender, dt)
  assert.ok(guard.fire && guard.weapon === 3)
  defender.hp = 0
  assert.deepEqual(leads(), [relief.id])
  relief.bot = false
  position(relief, zone, 16)
  position(striker, zone, 9)
  assert.deepEqual(leads(), [striker.id])
})

test('ten airborne pilots converge and exchange fire around the relay point', () => {
  const s = createMatch('relay', .13)
  step(s, [], 4)
  for (const team of [0, 1]) {
    const squad = s.players.filter(p => p.team === team)
    assert.ok(squad.some(p => p.hp && relayDistance(p, zones[0]) < zones[0].r))
    assert.ok(squad.some(p => p.damage > 0))
    assert.ok(squad.some(p => relayDistance(p, zones[0]) > zones[0].r))
  }
})

test('medics approach a claimed point for a pulse and fall back during cooldown or retreat', () => {
  const relay = relayAt(0)
  for (const team of [0, 1]) {
    const state = createMatch('relay', .25)
    const p = state.players[team * 5 + 2]
    const home = team ? -1 : 1
    position(p, relay.zone, -13 * home)
    const brain = { phase: 0, anchor: false, retreat: 0, rallyOffset: 0 }
    const closing = () => flyRelay(state, p, brain, relay).move.x * home > 0
    assert.equal(closing(), false)
    for (const owner of [team, 1 - team]) {
      state.owner = owner
      assert.equal(closing(), true)
      p.skill = 3
      assert.equal(closing(), false)
      p.skill = 1
      assert.equal(closing(), true)
      brain.retreat = 1
      assert.equal(closing(), false)
      brain.retreat = 0
    }
  }
})
