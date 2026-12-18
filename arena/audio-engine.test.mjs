import assert from 'node:assert/strict'
import test from 'node:test'
import { audio } from './audio.mjs'
import { cues, flyby, hearing, passing } from './audio-cues.mjs'
import { spaceAt } from './audio-mix.mjs'
import { airflow, patchNames, sampleRate, synth } from './audio-patches.mjs'
import { arsenal } from './arsenal.mjs'
import { applyDamage, firstStructure } from './destruction.mjs'

function fixture() {
  const calls = []
  const me = {
    x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0,
    id: 0, team: 0, target: -1, hp: 400, maxHp: 400, weapon: 1, sp: 80
  }
  const attacker = {...me, id: 1, team: 1, x: -12}
  const state = { players: [me, attacker], time: 0, winner: null }
  const conduct = cues({
    play(name, gain, pan, pitch, lane, delay) {
      calls.push({ name, gain, pan, pitch, lane, delay })
      return true
    },
    stopCharge() { calls.push({name: 'stopCharge'}) },
    ambience() {}
  })
  function tick(t, events = [], weather) {
    state.time = t
    conduct(state, events, me, 1/60, t, null, weather)
    return calls.splice(0)
  }
  return {me, state, attacker, tick}
}

test('all voices have finite samples, headroom and tapered tails', () => {
  let total = 0
  for (const name of patchNames) {
    const data = synth(name)
    let peak = 0
    for (const value of data) peak = Math.max(peak, Math.abs(value))
    total += data.byteLength
    assert.ok(peak > .1 && peak <= 1, name)
    assert.ok(data.length < sampleRate * 3, name)
    assert.ok(Math.abs(data[0]) < 1e-6 && Math.abs(data.at(-1)) < 1e-6, name)
  }
  // Includes the full pressure tails of consecutive and single rounds.
  assert.ok(total < 5 * 1024 * 1024)
  assert.notEqual(airflow(0)[0], airflow(1)[0])
})

test('distance attenuation and camera right axis control spatial sound', () => {
  const {me, attacker} = fixture()
  const left = hearing(attacker, me)
  const far = hearing({...attacker, x: -40}, me)
  const right = hearing(attacker, me, {matrixWorld: {elements: [-1, 0, 0]}})
  assert.ok(left.pan < 0 && right.pan > 0)
  assert.ok(left.gain > far.gain)
  assert.equal(hearing(me, me).pan, 0)
})

test('a passing shot must actually cross the listening zone', () => {
  const {me, attacker} = fixture()
  const end = {x: 15, y: 1.6, z: 3}
  assert.ok(flyby(attacker, end, me))
  assert.equal(flyby(attacker, {...end, x:-2}, me), null)
  assert.equal(flyby(attacker, end, {...me, y:12}), null)
})

test('hits come from the attacker; own hits confirm without double counting or duplicate burst sounds', () => {
  const {tick, attacker, me} = fixture()
  tick(0)
  const hurled = {type: 'hit', id: attacker.id, target: me.id, x:0, y:0, z:0, amount: 32}
  const damage = tick(.2, [hurled, hurled])
  assert.equal(damage.length, 1)
  assert.ok(damage[0].pan < 0 && damage[0].lane === 'pilot')
  const beam = {type:'burst', id:me.id, target:attacker.id}
  const hit = {...beam, type:'hit'}
  const fire = tick(.4, [beam, beam, hit, hit])
  assert.deepEqual(fire.map(x => x.name), ['burst', 'confirm', 'spall'])
})

test('status cues follow transitions even if state objects are updated in place', () => {
  const {tick, me, state} = fixture()
  assert.equal(tick(0)[0].name, 'spawn')
  me.sp = 100
  me.target = 1
  me.weapon = 2
  assert.deepEqual(tick(.5).map(x => x.name), ['charged','equip','lock'])
  assert.deepEqual(tick(1), [])
  state.overtime = true
  assert.equal(tick(1.1)[0].name, 'overtime')
  state.winner = 0
  assert.equal(tick(2)[0].lane, 'result')
  assert.deepEqual(tick(7), [])
})

test('multiple lightning frames schedule one delayed roll', () => {
  const {tick} = fixture()
  tick(0)
  assert.deepEqual(tick(.1, [], {lightning:1}), [])
  assert.deepEqual(tick(.2, [], {lightning:.7}), [])
  assert.equal(tick(1.2)[0].name, 'thunder')
  assert.deepEqual(tick(2), [])
})

test('a muted launch skips the device and unmuting retries on the same gesture', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'AudioContext', previous)
    else delete globalThis.AudioContext
  })
  let opens = 0
  globalThis.AudioContext = class {
    constructor() { opens++; throw Error('Device unavailable') }
  }
  const sound = audio()
  sound.setVolume(0)
  assert.equal(await sound.unlock(), false)
  assert.equal(opens, 0)
  sound.setVolume(.5)
  const result = sound.unlock()
  assert.equal(opens, 1)
  assert.equal(await result, false)
  sound.dispose()
})

test('audio can be muted and disposed without an audio device or permission', async () => {
  const sound = audio()
  sound.update(null, [], null, .01, 0, null, null)
  sound.setVolume(0)
  assert.equal(await sound.unlock(), false)
  sound.dispose()
  sound.dispose()
  assert.equal(await sound.unlock(), false)
})

test('gate notes rise with the lap and finish on the reserved result channel', () => {
  const {tick} = fixture()
  tick(0)
  const gate = {type: 'gate', index: 1}
  const first = tick(.5, [gate])[0]
  const last = tick(1, [{...gate, index:11}])[0]
  assert.equal(first.name, 'gate')
  assert.ok(last.pitch > first.pitch)
  assert.equal(tick(2, [{...gate, index:12, finish:true}])[0].lane, 'result')
})

test('only allied tactical pings can signal a direction', () => {
  const {tick, me, attacker} = fixture()
  tick(0)
  const event = {type:'ping', id:attacker.id, target:-1, x:12, y:0, z:0}
  assert.deepEqual(tick(.5, [event]), [])
  const signal = tick(1, [{...event, id:me.id}])[0]
  assert.equal(signal.name, 'ping')
  assert.ok(signal.pan > 0)
})

test('each weapon separates discharge from a confirmed impact, including delayed remote hits', () => {
  const expected = [
    ['slash','slash','cleave'], ['shot','shot','confirm'], ['missile','missile','concuss'],
    ['burst','burst','collapse'], ['shot','linked','punchThrough'], ['missile','remoteGun','arcHit'],
    ['shot','rails','railHit'], ['shot','core','coreHit'], ['shot','sidearm','sideHit'], ['shot','sidearm','sideHit']
  ]
  for (const [i, [type, discharge, impact]] of expected.entries()) {
    const {me, tick} = fixture()
    me.weapon = i + 1
    tick(0)
    const shot = {id:0, target:1, weapon:me.weapon, type}
    const hit = {...shot, type:'hit', amount:50}
    const miss = tick(.2, [{...shot, target:-1}])
    assert.deepEqual(miss.map(x => x.name), [discharge])
    assert.deepEqual(tick(.45, [{...hit, amount:0}]), [])
    const volley = tick(1, [shot, hit])
    assert.deepEqual(volley.map(x => x.name), [discharge, impact, i ? 'spall' : 'shear'])
    assert.ok(volley[1].delay > 0)
    assert.equal(volley[1].lane, 'contact')
    assert.equal(volley[2].lane, 'surface')
    assert.ok(volley[2].delay > volley[1].delay && volley[2].pan < 0)
    if (arsenal[me.weapon].flight) {
      me.weapon = 2
      const delayed = tick(1.4, [hit]).find(x => x.lane === 'contact')
      assert.equal(delayed.name, impact)
      assert.equal(delayed.delay, 0)
    }
  }
})

test('multi-target bursts confirm one armour strike and one distinct delayed finisher', () => {
  const {tick} = fixture()
  tick(0)
  const hit = {id:0, target:1, weapon:4, amount:111, type:'hit'}
  const kill = {...hit, type:'kill'}
  const volley = tick(.5, [{...hit, type:'burst'}, {...hit, blocked:1}, hit, kill, kill])
  assert.deepEqual(volley.map(x => x.name), ['burst','collapse','down','wreck'])
  assert.equal(volley[2].lane, 'finish')
  assert.ok(volley[2].delay > volley[1].delay)
  assert.equal(tick(1, [{...hit, blocked:1}])[0].name, 'deflect')
  assert.equal(tick(2, [{...hit, weapon:1, combo:3}])[0].name, 'rupture')
})

test('guard masks and firing hand use their own left/right conventions', () => {
  const {me, tick} = fixture()
  tick(0)
  const guard = {id:0, type:'guard', guard:1}
  assert.ok(tick(.1, [guard])[0].pan < 0)
  assert.ok(tick(.2, [{...guard, guard:2}])[0].pan > 0)
  assert.equal(tick(.3, [{...guard, guard:3}])[0].pan, 0)
  assert.deepEqual(tick(.4, [{...guard, guard:0}]), [])
  const shot = {id:0, type:'shot', target:1, weapon:2}
  assert.ok(tick(.5, [{...shot, hand:2}])[0].pan < 0)
  assert.ok(tick(.6, [{...shot, hand:1}])[0].pan > 0)
  me.guard = 2
  const block = tick(1, [{id:1, target:0, type:'hit', blocked:1}])[0]
  assert.equal(block.name, 'deflect')
  assert.ok(block.pan > 0)
})

test('charge lengths follow the simulation and guard/stow cancel without hit feedback', () => {
  for (const [slot, weapon] of arsenal.entries()) {
    if (!weapon?.windup) continue
    assert.equal(synth('prime' + slot).length, Math.round(weapon.windup * sampleRate))
  }
  for (const interruption of [{guard:1}, {stow:true}, {hp:0}, {weapon:2}]) {
    const {me, tick} = fixture()
    me.weapon = 8
    tick(0)
    const prime = {id:0, type:'prime', weapon:8}
    assert.equal(tick(.1, [prime])[0].name, 'prime8')
    Object.assign(me, interruption)
    const canceled = tick(.15, [prime]).map(x => x.name)
    assert.ok(canceled.includes('stopCharge'))
    assert.ok(canceled.every(name => name === 'stopCharge' || name === 'equip'))
    assert.deepEqual(tick(.6), [])
  }
})

test('incoming threat preempts an allied gun regardless of event order', () => {
  const {state, me, tick} = fixture()
  state.players.push({...me, id:2, x:1})
  const ally = {id:2, type:'shot', target:1, weapon:2}
  const threat = {...ally, id:1, target:0, weapon:7}
  tick(0)
  for (const [i, events] of [[ally,threat],[threat,ally]].entries()) {
    const field = tick(.5 + i, events)
    assert.equal(field.length, 1)
    assert.equal(field[0].name, 'rails')
    assert.equal(field[0].lane, 'incoming')
    assert.ok(field[0].pan < 0 && field[0].delay === 0)
  }
})

test('fast hostile flybys change pitch and pan across the listener and stop behind cover', () => {
  const {state, attacker, me} = fixture()
  assert.equal(passing(state, me), null)
  attacker.vx = 38
  const far = passing(state, me)
  attacker.x = -6
  const approaching = passing(state, me)
  attacker.x = 6
  const receding = passing(state, me)
  assert.ok(approaching.gain > far.gain)
  assert.ok(approaching.pan < 0 && receding.pan > 0)
  assert.ok(approaching.pitch > 1 && receding.pitch < 1)
  attacker.x = 22
  assert.equal(passing(state, me), null)
  attacker.x = 4
  attacker.team = me.team
  assert.equal(passing(state, me), null)
})

test('the harbour bed rises over open water and wall returns fall away at altitude', () => {
  const cover = {x:-22, z:38, y:0}
  assert.ok(spaceAt(cover).walls > spaceAt({...cover, y:46}).walls)
  assert.ok(spaceAt({x:100, y:0, z:0}).water > spaceAt(cover).water)
})

test('a breached wall restores a moving enemy and an unobstructed report and weakens reflections', () => {
  const {state, attacker, me, tick} = fixture()
  state.damageChunks = []
  attacker.x = 22
  attacker.vx = -40
  const ray = firstStructure({...me,y:1.6}, {...attacker,y:1.6}, state.damageChunks)
  const event = {id:1, type:'shot', target:-1, weapon:2, x:36, y:1.6, z:2}
  tick(0)
  applyDamage(state, ray.id, 2)
  assert.equal(passing(state, me), null)
  const closed = tick(.3, [event])[0].gain
  const walls = spaceAt(me, state.damageChunks).walls
  applyDamage(state, ray.id, 500)
  assert.ok(passing(state, me))
  assert.ok(tick(.6, [event])[0].gain > closed * 2)
  assert.ok(spaceAt(me, state.damageChunks).walls < walls)
})

test('structural impacts use the chunk position and never confirm a pilot hit', () => {
  const {me, tick} = fixture()
  tick(0)
  const wall = {type:'fracture', weapon:5, id:me.id, target:1, amount:46, x:8, y:0, z:0}
  const chip = tick(.2, [{...wall, blocked:1}])
  assert.deepEqual(chip.map(x => x.name), ['chip'])
  assert.ok(chip[0].pan > 0)
  const breach = tick(.5, [{...wall, id:1, target:me.id, blocked:0}])
  assert.deepEqual(breach.map(x => x.name), ['breach'])
  assert.equal(breach[0].lane, 'field')
})

test('pressure outlives recovery, with distinct weapon tails and a longer finish', () => {
  function envelope(name) {
    const samples = synth(name)
    const total = samples.reduce((sum, x) => sum + x*x, 0)
    let energy = 0
    return samples.findIndex(x => (energy += x*x) > total * .95) / sampleRate
  }
  const shot = envelope('shot'), linked = envelope('linked'), core = envelope('core')
  assert.ok(shot > arsenal[2].recovery * 2)
  assert.ok(linked > shot && core > linked && envelope('burst') > core)
  assert.ok(envelope('remoteGun') > arsenal[6].flight)
  assert.ok(envelope('down') > 2 * envelope('confirm'))
})
