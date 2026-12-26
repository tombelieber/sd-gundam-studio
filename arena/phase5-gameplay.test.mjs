import test from 'node:test'
import assert from 'node:assert/strict'
import { FAST_TRAVEL_SPAWNS, applyFastTravel } from './fast-travel.mjs'
import { CLASH_ARENAS, DEFAULT_CLASH_ARENA, resolveClashArena } from './clash-arenas.mjs'
import { createPhotoCruiseController, PHOTO_TIMES, PHOTO_WEATHERS } from './photo-cruise.mjs'
import { groundAt, KAI_TAK_STADIUM } from './map.mjs'

test('all 6 fast-travel landmark spawns teleport cleanly and rebase floating origin', () => {
  assert.equal(FAST_TRAVEL_SPAWNS.length, 6)
  const pilot = { x: 0, y: 10, z: 0, vx: 20, vy: 5, vz: -10, yaw: 0, pitch: 0 }
  const root = { position: { x: 0, z: 0 } }
  const res = applyFastTravel(pilot, 'stonecutters-bridge', null, root)
  assert.equal(res.ok, true)
  assert.equal(res.reset, true)
  assert.equal(pilot.x, -980)
  assert.equal(pilot.z, -840)
  assert.equal(pilot.vx, 0)
  assert.equal(res.rebase.rebased, true)
})

test('5v5 Clash keeps kowloon default and exposes Kai Tak Sports Park & Runway battlefield', () => {
  assert.equal(DEFAULT_CLASH_ARENA, 'kowloon')
  assert.equal(CLASH_ARENAS.length, 2)
  assert.equal(resolveClashArena('unknown').id, 'kowloon')
  const kt = resolveClashArena('kaitak')
  assert.equal(kt.id, 'kaitak')
  assert.ok(kt.bounds.east > 1000 && kt.bounds.north < -900)
})

test('photo/street-cruise controller toggles HUD-off cinematic presets cleanly', () => {
  const ctl = createPhotoCruiseController()
  assert.equal(ctl.getState().active, false)
  ctl.toggle()
  assert.equal(ctl.getState().hudHidden, true)
  ctl.setTimeOfDay('neon-night')
  ctl.setWeather('typhoon')
  ctl.setQuality(3)
  const st = ctl.getState()
  assert.ok(PHOTO_TIMES.includes(st.timeOfDay))
  assert.ok(PHOTO_WEATHERS.includes(st.weather))
  assert.equal(st.quality, 3)
})

test('Kai Tak Stadium roof provides solid landing surface in open-world/Kai Tak Clash without affecting Kowloon Clash', () => {
  const kowloonH = groundAt(KAI_TAK_STADIUM.cx, KAI_TAK_STADIUM.cz, 0, { east: 560 })
  assert.ok(kowloonH < 5, `Kowloon clash bounds should ignore Kai Tak roof, got ${kowloonH}`)
  const roofH = groundAt(KAI_TAK_STADIUM.cx, KAI_TAK_STADIUM.cz, 0, { east: 1200 })
  assert.ok(roofH >= 10.5 && roofH <= 11.0, `Expected Kai Tak Stadium roof peak ~10.8, got ${roofH}`)
})
