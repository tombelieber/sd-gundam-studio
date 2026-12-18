import assert from 'node:assert/strict'
import test from 'node:test'
import { cues } from './audio-cues.mjs'
import { sampleRate, synth } from './audio-patches.mjs'
import { airLoad, surfaceWash } from './audio-wind.mjs'

function listener() {
  const sounds = []
  const me = {id:0, team:0, hp:420, maxHp:420, target:-1, weapon:2,
    x:134, y:0, z:0, yaw:0, vx:0, vy:0, vz:0}
  const other = {...me, id:1, team:1, x:139}
  const update = cues({play(name) { sounds.push(name); return true }, ambience() {}})
  function tick(time, events = []) {
    update({time, players:[me,other]}, events, me, 1/30, time)
    return sounds.splice(0)
  }
  tick(0)
  return {me, tick}
}

test('only a fresh takeoff spins up, with a softer onset than sustained thrust', () => {
  const {me, tick} = listener()
  me.vy = 18
  assert.deepEqual(tick(.03), ['lift'])
  assert.deepEqual(tick(.06), [])
  me.vy = 0
  tick(.5)
  me.vy = 18
  assert.deepEqual(tick(.95), [])
  const voice = synth('lift')
  const energy = (a, b) => voice.subarray(a * sampleRate, b * sampleRate)
    .reduce((sum, v) => sum + v*v, 0) / (b - a)
  assert.ok(energy(.12, .28) > 2 * energy(0, .04))
})

test('landing surfaces apply to both teams and flight over water has no footsteps', () => {
  const {me, tick} = listener()
  me.vx = 10
  assert.deepEqual(tick(.3), [])
  const land = {type:'land', id:0, x:134, y:-2.6, z:0}
  assert.deepEqual(tick(.6, [land]), ['splash'])
  assert.deepEqual(tick(.9, [{...land, id:1, x:139}]), ['splash'])
  me.x = 0
  assert.deepEqual(tick(1.2), ['step'])
  me.vx = 0
  assert.deepEqual(tick(1.5, [{...land, x:0, y:0}]), ['land'])
})

test('constant-speed turns load opposite sides independent of camera pan and cadence', () => {
  function turn(hz, direction) {
    const read = airLoad(), p = {id:0, hp:1, vy:0}
    let bank
    for (let i = 0; i <= hz; i++) {
      const yaw = i / hz
      p.vx = direction * 70 * Math.sin(yaw)
      p.vz = -70 * Math.cos(yaw * direction)
      bank = read(p, yaw, Math.cos(yaw), Math.sin(yaw * direction)).bank
    }
    assert.equal(read(p, .1, 1, 0).bank, 0)
    return bank
  }
  assert.ok(turn(30, 1) > .5)
  assert.ok(Math.abs(turn(30, 1) + turn(120, -1)) < .01)
  assert.equal(turn(60, 0), 0)
})

test('a wake builds gradually with decreasing clearance only over water', () => {
  const wash = (x, y, speed = 1) => surfaceWash({x, y, z:0, hp:1}, 0, null, speed)
  assert.equal(wash(0, 0), 0)
  assert.equal(wash(134, 7), 0)
  assert.equal(wash(134, 0, 0), 0)
  assert.ok(wash(134, -2.6) > wash(134, 0) && wash(134, 0) > wash(134, 4))
})
