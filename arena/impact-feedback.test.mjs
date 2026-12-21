import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feedback, reticleBloom } from './impact-feedback.mjs'
import { selection } from './weapon-readout.mjs'
import { readings } from './instruments.mjs'
import { banks } from './input-state.mjs'
import { arsenal } from './arsenal.mjs'

function pilots() {
  const me = { id: 0, x: 0, z: 0, hp: 420, ammo: 3, weapon: 2, guard: 0, sp: 12, role: 0, skill: 0 }
  const team = [me, { id: 1, x: 0, z: -9, name: 'North' }, { id: 2, x: 18, z: 0, name: 'East' }]
  const report = feedback()
  const send = (t, ...events) => report.update(team, me, events, t)
  return { me, report, send }
}
const hit = { id: 0, target: 1, type: 'hit', amount: 33, weapon: 2, x: 0, y: 1.6, z: -9 }

test('weapon banks keep 3+3 slot order and display all loadouts in both languages', () => {
  const { me } = pilots()
  assert.deepEqual(banks, [[8, 5, 6], [1, 2, 7]])
  const en = new Set(), zh = new Set()
  for (const [bank, slots] of banks.entries()) {
    for (const weapon of slots) {
      const item = selection(me, { weapon, bank }, false)
      assert.equal(item.bank, bank)
      assert.equal(item.id, weapon)
      assert.equal(item.cost, arsenal[weapon].cost)
      assert.equal(item.available, item.cost <= me.ammo)
      en.add(item.name)
      zh.add(selection(me, { weapon, bank }, true).name)
    }
  }
  assert.equal(en.size, 6)
  assert.equal(zh.size, 6)
  for (const name of zh) assert.match(name, /\p{Script=Han}/u)
})

test('guard shows the available counter-arm while preserving the next selection', () => {
  const { me } = pilots()
  const controls = { bank: 1, weapon: 7 }
  me.guard = 1
  assert.equal(selection(me, controls, false).id, 9)
  me.guard = 2
  assert.equal(selection(me, controls, false).id, 10)
  me.guard = 3
  assert.equal(selection(me, controls, false).name, 'FULL GUARD')
  me.guard = 0
  assert.equal(selection(me, controls, true).name, '腰部雙炮')
  me.stow = true
  assert.equal(selection(me, controls, true).name, '武裝收起')
})

test('wind-up, discharge, confirmed damage and expiry are separate beats', () => {
  const { me, report, send } = pilots()
  me.weapon = 8
  send(1, { ...hit, type: 'prime', weapon: 8 })
  assert.equal(report.prime.duration, arsenal[8].windup)
  assert.ok(!report.impact)
  send(1.2, { ...hit, type: 'shot', weapon: 8 })
  assert.ok(report.attack && !report.prime && !report.impact)
  send(1.21, { ...hit, amount: 0 }, { ...hit, id: 2 })
  assert.ok(!report.impact)
  send(1.22, hit, { ...hit, target: 2, amount: 12 })
  assert.equal(report.impact.amount, 33)
  send(1.43, { ...hit, x: 7 })
  assert.equal(report.numbers.get(1).amount, 66)
  assert.equal(report.numbers.get(1).x, 7)
  assert.equal(report.numbers.get(2).amount, 12)
  send(1.54, { ...hit, amount: 10, blocked: 1 })
  assert.equal(report.numbers.get(1).amount, 10)
  assert.equal(report.impact.blocked, true)
  send(1.8)
  assert.equal(report.impact, null)
  send(2.5)
  assert.equal(report.numbers.size, 0)
})

test('incoming damage is directional, kills outrank other hits, respawn clears stale feedback', () => {
  const { report, send } = pilots()
  send(1, { ...hit, id: 1, target: 0 }, { ...hit, id: 2, target: 0, blocked: 1 })
  assert.equal(report.incoming.get(1).angle, 0)
  assert.equal(report.incoming.get(2).angle, Math.PI / 2)
  assert.equal(report.incoming.get(2).blocked, true)
  send(1.3, { ...hit, type: 'kill' }, { ...hit, target: 2, amount: 120 })
  assert.ok(report.impact.kill)
  assert.equal(report.kills[0].name, 'North')
  send(1.34, { ...hit, target: 2, amount: 30 })
  assert.ok(report.impact.kill)
  assert.equal(report.numbers.get(2).amount, 150)
  send(1.8)
  assert.equal(report.incoming.size, 0)
  assert.equal(report.impact, null)
  assert.equal(report.kills.length, 1)
  send(1.9, { id: 0, type: 'spawn' })
  assert.equal(report.kills.length, 0)
  assert.equal(report.numbers.size, 0)
})

test('cancelled heavy attacks do not show a false discharge or damage confirmation', () => {
  for (const action of [{ stow: true }, { guard: 2 }]) {
    const { me, report, send } = pilots()
    me.weapon = 8
    send(1, { ...hit, type: 'prime', weapon: 8 })
    assert.ok(report.prime)
    Object.assign(me, action)
    send(1.1)
    assert.ok(!report.prime && !report.attack && !report.impact)
  }
})

test('frame and latency measurements distinguish local play, missing data and a real sample', () => {
  const local = readings({}, { fps: 0 }, false)
  assert.equal(local.fps, '—')
  assert.equal(local.online, false)
  const connecting = readings({ rtt: 0 }, { online: true }, true)
  assert.equal(connecting.online, true)
  assert.equal(connecting.ping, '—')
  const live = readings({ rtt: 28.3 }, { fps: 59.8, p95: 16.666, quality: 2 }, true)
  assert.deepEqual(live, { fps: 60, ping: '28 ms', online: true, tail: '16.7 ms', tier: '高' })
})

test('rapid shooting reticle bloom stays continuous, bounded, class-accurate and respects reduced motion', () => {
  const { report, send } = pilots()
  for (const [i, weapon] of [2, 9, 10].entries()) {
    const t0 = 1 + i
    send(t0, { ...hit, type: 'shot', weapon })
    assert.ok(Math.abs(reticleBloom(report.attack, t0, false) - 2.4) < 1e-9)
    assert.ok(Math.abs(reticleBloom(report.attack, t0 + 0.018, false) - 4) < 1e-9)
    assert.equal(reticleBloom(report.attack, t0 + 0.018, true), 0)
    send(t0 + 0.16)
    assert.equal(report.attack, null)
    assert.equal(reticleBloom(report.attack, t0 + 0.16, false), 0)
  }

  // Heavy-to-light rapid overlap never drops bloom backwards and recovers cleanly on the 160 ms beat.
  send(5, { ...hit, type: 'shot', weapon: 5 })
  assert.ok(Math.abs(reticleBloom(report.attack, 5.018, false) - 8) < 1e-9)
  const before = reticleBloom(report.attack, 5.05, false)
  assert.ok(before > 5)
  send(5.05, { ...hit, type: 'shot', weapon: 2 })
  assert.ok(Math.abs(reticleBloom(report.attack, 5.05, false) - before) < 1e-9)
  const overlapPeak = reticleBloom(report.attack, 5.068, false)
  assert.ok(overlapPeak > before && overlapPeak <= 10)
  const mid = reticleBloom(report.attack, 5.13, false)
  assert.ok(mid > 0 && mid < overlapPeak)
  send(5.21)
  assert.equal(report.attack, null)

  // Multi-target bursts on one tick deduplicate instead of over-expanding the reticle.
  send(6,
    { ...hit, type: 'burst', weapon: 4, target: 1 },
    { ...hit, type: 'burst', weapon: 4, target: 2 },
    { ...hit, type: 'burst', weapon: 4, target: 3 },
  )
  assert.ok(Math.abs(reticleBloom(report.attack, 6.018, false) - 8) < 1e-9)

  // Unblocked hit outranks a simultaneous blocked hit on the same tick.
  send(7, { ...hit, amount: 40, blocked: 1 }, { ...hit, target: 2, amount: 25, blocked: 0 })
  assert.equal(report.impact.blocked, false)
  assert.equal(report.impact.amount, 25)
})
