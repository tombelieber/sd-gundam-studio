import test from 'node:test'
import assert from 'node:assert/strict'
import { createTrafficBubble, MTR_LINES } from './traffic-ai-v2.mjs'
import { createReactiveCrowd, EXTENDED_NEON_DISTRICTS, HK_STREET_PROP_SPECS } from './hk-street-props.mjs'

test('traffic AI v2 brakes and swerves on nearby combat hazards and steps elevated MTR trains', () => {
  const traffic = createTrafficBubble(48)
  const hx = traffic.posX[0], hz = traffic.posZ[0]
  const alerted = traffic.triggerHazard(hx, hz, 35)
  assert.ok(alerted >= 1)
  assert.equal(traffic.brakeFlag[0], 1)

  const s0 = traffic.speed[0]
  const trains = []
  traffic.step(0.1, hx, hz, trains, 2.5)
  assert.ok(traffic.speed[0] < s0, 'panicked vehicle must decelerate under emergency braking')
  assert.equal(trains.length, MTR_LINES.length)
  assert.equal(trains[0].id, 'tuen-ma-kaitak')
  assert.equal(trains[0].cars, 8)
})

test('reactive crowd deploys umbrellas in rain and flees radially away from hazards', () => {
  const crowd = createReactiveCrowd(32)
  const hx = crowd.posX[0], hz = crowd.posZ[0]
  const fleeing = crowd.triggerPanic(hx, hz, 25)
  assert.ok(fleeing >= 1)
  const rDry = crowd.step(0.1, 0.0)
  assert.equal(rDry.activeUmbrellas, 0)
  assert.ok(rDry.activeFlee >= 1)
  const rRain = crowd.step(0.1, 0.8)
  assert.equal(rRain.activeUmbrellas, 32)

  assert.ok(EXTENDED_NEON_DISTRICTS.length >= 6)
  assert.ok(HK_STREET_PROP_SPECS.length >= 5)
})
