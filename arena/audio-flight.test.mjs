import assert from 'node:assert/strict'
import test from 'node:test'
import { cues } from './audio-cues.mjs'
import { shoulder } from './audio-headroom.mjs'
import { synth, sampleRate } from './audio-patches.mjs'

test('combined volleys can cross the former ceiling smoothly, with one dB of headroom', () => {
  let previous = -Infinity
  for (let i = -1280; i <= 1280; i++) {
    const x = i / 512
    const y = Math.fround(shoulder(x))
    assert.ok(y >= previous && Math.abs(y) <= 10 ** (-1 / 20))
    if (Math.abs(x) <= 1) assert.equal(y, Math.fround(Math.tanh(x)))
    previous = y
  }
  const h = 1e-5
  for (const c of [-1, 1]) {
    const rising = (shoulder(c) - shoulder(c - h)) / h
    const leaving = (shoulder(c + h) - shoulder(c)) / h
    assert.ok(Math.abs(rising - leaving) < 1e-3)
  }
  assert.ok(shoulder(1.3) > shoulder(1))
})

test('the shock is brief and steering vents release before a full dash', () => {
  const attack = synth('airfoil'), redirect = synth('inertial')
  assert.ok(attack.length <= sampleRate * .16)
  assert.ok(redirect.length < synth('dash').length / 2)
  for (const [patch, voice] of [['airfoil',attack],['inertial',redirect]]) {
    assert.deepEqual(voice, synth(patch))
    const ms = Math.round(sampleRate / 1000)
    const energy = signal => signal.reduce((sum, x) => sum + x*x, 0) / signal.length
    assert.ok(energy(voice.subarray(4 * ms, 80 * ms)) > .006)
    assert.ok(energy(voice.subarray(-2 * ms)) < .00001)
  }
})

test('repeated steering follows the pilot, then resets on recovery, rewind and restart', () => {
  const calls = []
  const update = cues({
    play(name, gain, pan) {
      if (name === 'dash' || name === 'inertial') calls.push({name, gain, pan})
      return true
    },
    ambience() {}
  })
  const me = {id:0, hp:1, maxHp:1, team:0, weapon:2, x:0, y:0, z:0,
    vx:10, vy:0, vz:0, target:-1, yaw:0}
  function tick(t, camera) {
    const state = {time:t, winner:null, players:[me]}
    update(state, [{type:'dash', id:0}], me, 1/60, t, camera)
    assert.equal(calls.length, 1)
    return calls.pop()
  }
  const first = tick(.5)
  assert.equal(first.name, 'dash')
  me.vx = -10
  const turn = tick(.91)
  assert.equal(turn.name, 'inertial')
  assert.ok(turn.gain > 0 && turn.gain < first.gain && turn.pan < 0)
  assert.ok(tick(1.3, {matrixWorld:{elements:[-1,0,0]}}).pan > 0)
  assert.equal(tick(2.5).name, 'dash')
  assert.equal(tick(2.2).name, 'dash')
  update(null, [], null, 1/60, 2.3)
  assert.equal(tick(2.45).name, 'dash')
})
