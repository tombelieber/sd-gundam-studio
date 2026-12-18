import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, step } from './sim.mjs'
import { botInput } from './bots.mjs'
import { clashSite as site } from './clash-site.mjs'
import { range } from './sim-aim.mjs'

const DT = 1 / 30
const killAll = (s) => s.players.forEach((p) => Object.assign(p, { hp: 0, shield: 0, invuln: 0 }))
const place = (p, x, y, z, hp = p.maxHp) => Object.assign(p, { x, y, z, hp, shield: 0, invuln: 0, yaw: 0, pitch: 0 })

test('both sides cast pulse for injured close teammate at high altitude', () => {
  for (const [medicId, allyId] of [[2, 1], [7, 6]]) {
    const state = createMatch('clash', 0.37)
    killAll(state)
    const medic = state.players.find((p) => p.id === medicId)
    const ally = state.players.find((p) => p.id === allyId)
    place(medic, site.x, 65, site.z)
    medic.skill = 0
    place(ally, site.x + 5, 65, site.z, 165)
    const input = botInput(state, medic, DT)
    assert.equal(input.weapon, 3)
    assert.equal(input.fire, true)
  }
})

test('unseen enemies beyond 65m do not influence isolated pilot inputs', () => {
  const sample = (enemyX) => {
    const state = createMatch('clash', 0.13)
    killAll(state)
    const pilot = state.players.find((p) => p.id === 0)
    const enemy = state.players.find((p) => p.team !== pilot.team)
    place(pilot, site.x, 60, site.z + 20)
    place(enemy, enemyX, 60, site.z - 64)
    const before = JSON.stringify(state.players)
    const seq = []
    for (let i = 0; i < 30; i++) {
      state.time += DT
      const input = botInput(state, pilot, DT)
      assert.ok(!input.lock && !input.fire)
      seq.push(input)
    }
    assert.equal(JSON.stringify(state.players), before)
    return seq
  }
  assert.deepEqual(sample(site.x - 40), sample(site.x + 40))
})

test('pilot reacts with delay then engages visible enemy 20m ahead', () => {
  const state = createMatch('clash', 0.37)
  killAll(state)
  const pilot = state.players.find((p) => p.id === 0)
  const enemy = state.players.find((p) => p.team !== pilot.team)
  place(pilot, site.x, 65, site.z)
  place(enemy, site.x, 65, site.z - 20)
  let firstFire = -1
  for (let i = 0; i < 60; i++) {
    const input = botInput(state, pilot, DT)
    if (input.fire && firstFire === -1) firstFire = i
    state.time += DT
  }
  assert.ok(firstFire >= 3, `expected reaction delay, got frame ${firstFire}`)
})

test('ten-pilot clash sim stays bounded, lands hits per team, and avoids crowding', () => {
  const state = createMatch('clash', 0.42)
  const hits = [0, 0]
  let liveSamples = 0
  let crowdedSamples = 0
  for (let tick = 1; tick <= 270; tick++) {
    step(state, [], DT)
    const live = state.players.filter((p) => p.hp > 0)
    for (const p of live) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
      assert.ok(Math.abs(p.x - site.x) <= site.halfX + 1e-3)
      assert.ok(Math.abs(p.z - site.z) <= site.halfZ + 1e-3)
    }
    for (const ev of state.events.splice(0)) {
      if (ev.type === 'hit') {
        const actor = state.players.find((p) => p.id === ev.id)
        if (actor) hits[actor.team]++
      }
    }
    if (tick % 6 === 0) {
      for (const p of live) {
        liveSamples++
        if (live.filter((q) => q.team === p.team && q !== p && range(p, q) <= 4).length >= 2) crowdedSamples++
      }
    }
  }
  assert.ok(hits[0] > 0 && hits[1] > 0)
  assert.ok(liveSamples > 0 && crowdedSamples / liveSamples <= 0.25)
})

test('solo bots navigate toward city center along z', () => {
  const state = createMatch('clash', 0.42)
  const moveZ = (input) => input.mx * Math.sin(input.yaw) - input.mz * Math.cos(input.yaw)

  killAll(state)
  const pilot0 = state.players[0]
  place(pilot0, site.x, 60, site.z + 45)
  assert.equal(Math.sign(moveZ(botInput(state, pilot0, DT))), -1)

  killAll(state)
  const pilot5 = state.players[5]
  place(pilot5, site.x, 60, site.z - 45)
  assert.equal(Math.sign(moveZ(botInput(state, pilot5, DT))), 1)
})

test('medic withholds healing pulse while skill is on cooldown', () => {
  const state = createMatch('clash', 0.42)
  killAll(state)

  const medic = state.players[2]
  const ally = state.players[0]
  const enemy = state.players[5]

  place(medic, site.x, 34, site.z + 10)
  place(ally, site.x + 4, 34, site.z + 10)
  ally.hp = 90
  place(enemy, site.x, 34, site.z - 25)

  medic.skill = 5
  const cooling = botInput(state, medic, DT)
  assert.equal(Boolean(cooling.fire && cooling.weapon === 3), false)

  medic.skill = 0
  state.time += 0.4
  const ready = botInput(state, medic, DT)
  assert.equal(Boolean(ready.fire && ready.weapon === 3), true)
})
