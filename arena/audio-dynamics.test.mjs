import assert from 'node:assert/strict'
import test from 'node:test'
import { cues } from './audio-cues.mjs'
import { sampleRate, synth } from './audio-patches.mjs'

// A single quiet sample late in the buffer must not pass a sustain check.
function level(samples, startMs, endMs) {
  const first = Math.round(startMs * sampleRate / 1000)
  const last = Math.round(endMs * sampleRate / 1000)
  let energy = 0
  for (let i = first; i < Math.min(samples.length, last); i++) energy += samples[i] ** 2
  return 10 * Math.log10(energy / (last - first))
}

test('beam pressure persists after the muzzle transient without swallowing the next round', () => {
  for (const name of ['shot', 'linked', 'burst', 'core', 'remoteGun']) {
    const data = synth(name)
    assert.ok(level(data, 350, 550) > level(data, 0, 180) - 6, name)
  }
  for (const name of ['repeater', 'repeatLeft']) {
    const data = synth(name)
    assert.ok(level(data, 18, 80) > level(data, 168, 216) + 4, name)
  }
})

function listener() {
  const pending = []
  const me = {
    id: 0, team: 0, x: 0, y: 0, z: 0, yaw: 0, hp: 400, maxHp: 400, sp: 50,
    vx: 0, vy: 0, vz: 0, target: -1, weapon: 2
  }
  const enemy = {...me, id: 1, team: 1, x: 3}
  const state = {players: [me, enemy], time: 0, winner: null}
  const update = cues({
    play(name, gain, pan, pitch, lane, delay) {
      pending.push({name, gain, pan, pitch, lane, delay})
      return true
    },
    stopCharge() {},
    ambience() {}
  })
  function emit(t, ...events) {
    state.time = t
    update(state, events.map(e => ({id: 0, target: 1, ...e})), me, 1 / 60, t)
    return pending.splice(0)
  }
  emit(0)
  return {emit, enemy}
}

test('independent hands repeat faster than a sustained bolt, then recover after a pause', () => {
  const {emit} = listener()
  const round = {type: 'shot', weapon: 2, target: -1}
  assert.equal(emit(.1, {...round, hand: 1})[0].name, 'shot')
  assert.equal(emit(.34, {...round, hand: 2})[0].name, 'repeatLeft')
  assert.equal(emit(.57, {...round, hand: 1})[0].name, 'repeater')
  assert.equal(emit(1.4, {...round, hand: 2})[0].name, 'shot')
})

test('three different saber arcs work on a miss and add three different contacts on a hit', () => {
  const {emit} = listener()
  const voices = [['slash', 'cleave'], ['backhand', 'glance'], ['scythe', 'rupture']]
  for (const [index, [arc, strike]] of voices.entries()) {
    const swing = {type: 'slash', weapon: 1, combo: index + 1}
    assert.deepEqual(emit(1 + index, {...swing, target: -1}).map(e => e.name), [arc])
    const hit = emit(1.5 + index, swing, {...swing, type: 'hit', amount: 80})
    assert.deepEqual(hit.map(e => e.name), [arc, strike, 'shear'])
    assert.ok(hit[1].delay < hit[2].delay)
  }
  assert.ok(synth('backhand').length < synth('slash').length)
  assert.ok(synth('rupture').length > synth('cleave').length)
})

test('contact is immediate, then the damaged target answers from its position unless guarded', () => {
  const {emit, enemy} = listener()
  const strike = {type: 'hit', weapon: 2, amount: 50}
  const [close, metal] = emit(.3, strike)
  assert.equal(close.delay, 0)
  assert.ok(metal.pan > 0 && metal.delay >= .054)
  enemy.x = -70
  const [far, echo] = emit(.7, strike)
  assert.equal(far.delay, 0)
  assert.ok(echo.pan < 0 && echo.delay > metal.delay && echo.delay <= .166)
  assert.ok(echo.gain < metal.gain)
  const block = {...strike, blocked: 1}
  assert.deepEqual(emit(1.3, block, block).map(e => e.name), ['deflect'])
})
