import test from 'node:test'
import assert from 'node:assert/strict'
import {headingDegrees, compassBearing, compassCardinals, killFeedColors, lowHpAlpha, reticleResourceState} from './hud-tactical.mjs'
import {arsenal} from './arsenal.mjs'

test('headingDegrees and compassBearing normalize yaw and bearings to [0, 360)', () => {
  assert.equal(headingDegrees(0), 0)
  assert.equal(headingDegrees(Math.PI / 2), 90)
  assert.equal(headingDegrees(Math.PI), 180)
  assert.equal(headingDegrees(-Math.PI / 2), 270)
  assert.equal(headingDegrees(NaN), 0)

  assert.equal(compassBearing({x: 0, z: 0}, {x: 0, z: -10}), 0)
  assert.equal(compassBearing({x: 0, z: 0}, {x: 10, z: 0}), 90)
  assert.equal(compassBearing({x: 0, z: 0}, {x: 0, z: 10}), 180)
  assert.equal(compassBearing({x: 0, z: 0}, {x: -10, z: 0}), 270)
  assert.equal(compassBearing({x: 5, z: 5}, {x: 5, z: 5}), null)
  assert.equal(compassCardinals(false).length, 8)
  assert.equal(compassCardinals(true)[0], '北')
})

test('killFeedColors separates FFA PvP self highlights from team matches', () => {
  const me = {id: 0, team: 0}
  const ffaOwn = killFeedColors({killerId: 0, victimId: 1, team: 0}, me, true)
  assert.equal(ffaOwn.accent, '#5de8ff')
  const ffaOther = killFeedColors({killerId: 1, victimId: 2, team: 1}, me, true)
  assert.equal(ffaOther.accent, null)
  assert.notEqual(ffaOther.killerColor, '#ff6255')
  const ffaDeath = killFeedColors({killerId: 2, victimId: 0, team: 1}, me, true)
  assert.equal(ffaDeath.accent, '#ff6255')

  const teamAlly = killFeedColors({killerId: 3, victimId: 1, team: 0}, me, false)
  assert.equal(teamAlly.killerColor, '#5de8ff')
  assert.equal(teamAlly.victimColor, '#ff6255')
  assert.equal(teamAlly.accent, null)
})

test('lowHpAlpha activates only at or below 25% HP and respects reduced motion', () => {
  assert.equal(lowHpAlpha(420, 420, 1, false), 0)
  assert.equal(lowHpAlpha(106, 420, 1, false), 0)
  assert.equal(lowHpAlpha(0, 420, 1, false), 0)
  const low = lowHpAlpha(50, 420, 0.3, false)
  assert.ok(low > 0.05 && low <= 0.26)
  const r1 = lowHpAlpha(50, 420, 0.1, true)
  const r2 = lowHpAlpha(50, 420, 1.4, true)
  assert.equal(r1, r2)
})

test('reticleResourceState reports recharging ammo and critically low boost', () => {
  const dry = reticleResourceState({weapon: 5, ammo: 1, boost: 12}, arsenal)
  assert.equal(dry.recharging, true)
  assert.ok(Math.abs(dry.ammoFrac - 1 / 3) < 1e-6)
  assert.equal(dry.lowBoost, true)

  const ok = reticleResourceState({weapon: 2, ammo: 12, boost: 80}, arsenal)
  assert.equal(ok.recharging, false)
  assert.equal(ok.lowBoost, false)
})
