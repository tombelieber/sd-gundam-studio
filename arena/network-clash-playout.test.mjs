import test from 'node:test'
import assert from 'node:assert/strict'
import { smoother } from './network-smoothing.mjs'
import { createMatch, join } from './sim.mjs'
import { clashBounds } from './clash-site.mjs'

const DT = 1 / 60
const pilotOf = (s, id = 0) => s.players[id]

test('consumes spawn heading from queued snapshots once before stale input', () => {
  const state = createMatch('clash', 0.55)
  const p = Object.assign(join(state, 0, 0, 'Pilot'), { yaw: 0.85, pitch: -0.22 })
  const h = smoother()
  state.events = [{ type: 'spawn', id: 0, x: p.x, y: p.y, z: p.z }]
  h.push(structuredClone(state), 0)
  state.events = []
  p.x += 0.1
  state.time += 1 / 30
  h.push(structuredClone(state), 1000 / 30)
  state.time += 1 / 30
  h.push(structuredClone(state), 2000 / 30)
  const stale = { yaw: -1.4, pitch: 0.45, mz: 1, boost: true }
  const first = pilotOf(h.sample(DT, stale, 0))
  assert.ok(Math.abs(first.yaw - 0.85) < 1e-3)
  assert.ok(Math.abs(first.pitch + 0.22) < 1e-3)
  const next = { yaw: -0.9, pitch: 0.3, mz: 1, boost: true }
  const second = pilotOf(h.sample(DT, next, 0))
  assert.ok(Math.abs(second.yaw - next.yaw) < Math.abs(0.85 - next.yaw))
  assert.ok(Math.abs(second.pitch - next.pitch) < Math.abs(-0.22 - next.pitch))
})

test('resets smoother state across mode switches from clash to deck', () => {
  const h = smoother()
  const clash = createMatch('clash', 0.55)
  Object.assign(join(clash, 0, 0, 'Pilot'), { x: clashBounds.west + 4, y: 65, z: -110, vx: -20, yaw: 1.1, pitch: 0.1 })
  h.push(structuredClone(clash), 0)
  h.sample(DT, { yaw: 1.1, pitch: 0.1, mz: 1, boost: true }, 0)
  const deck = createMatch(undefined, 0.5)
  const p2 = join(deck, 0, 0, 'Pilot')
  deck.time = 1 / 30
  h.push(structuredClone(deck), 1000 / 30)
  const shown = h.sample(DT, { yaw: p2.yaw, pitch: p2.pitch, mz: 0, boost: false }, 0)
  const dp = pilotOf(shown)
  assert.equal(shown.clash, undefined)
  assert.equal(shown.airspace, undefined)
  assert.equal(shown.players[8].z, deck.players[8].z)
  assert.ok(Math.hypot(dp.x - p2.x, dp.y - p2.y, dp.z - p2.z) < 2)
})

test('never crosses clashBounds edges across 14 predicted frames', () => {
  const midX = (clashBounds.west + clashBounds.x) / 2
  const cases = [
    { name: 'west', x: clashBounds.west + 0.25, z: -110, vx: -45, vz: 0, yaw: -Math.PI / 2 },
    { name: 'east', x: clashBounds.x - 0.25, z: -110, vx: 45, vz: 0, yaw: Math.PI / 2 },
    { name: 'north', x: midX, z: clashBounds.north + 0.25, vx: 0, vz: -45, yaw: 0 },
    { name: 'south', x: midX, z: clashBounds.z - 0.25, vx: 0, vz: 45, yaw: Math.PI },
  ]
  for (const c of cases) {
    const state = createMatch('clash', 0.55)
    Object.assign(join(state, 0, 0, 'Pilot'), { x: c.x, y: 65, z: c.z, vx: c.vx, vy: 0, vz: c.vz, yaw: c.yaw, pitch: 0 })
    const h = smoother()
    h.push(structuredClone(state), 0)
    const cmd = { yaw: c.yaw, pitch: 0, mz: 1, boost: true }
    for (let i = 0; i < 14; i++) {
      const dp = pilotOf(h.sample(DT, cmd, 0))
      assert.ok(dp.x >= clashBounds.west && dp.x <= clashBounds.x, `${c.name}#${i + 1} x`)
      assert.ok(dp.z >= clashBounds.north && dp.z <= clashBounds.z, `${c.name}#${i + 1} z`)
    }
  }
})
