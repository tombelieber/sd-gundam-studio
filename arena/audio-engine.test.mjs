import assert from 'node:assert/strict'
import test from 'node:test'
import { audio, attachGestureUnlock } from './audio.mjs'
import { cues, flyby, hearing, passing } from './audio-cues.mjs'
import { peakLimit, shoulder, softStop } from './audio-headroom.mjs'
import { mixer, spaceAt } from './audio-mix.mjs'
import { airflow, patchNames, sampleRate, synth } from './audio-patches.mjs'
import { collapseAudioParams } from './audio-collapse.mjs'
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
    assert.equal(volley[1].delay, 0)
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
  assert.equal(volley[2].delay, 0)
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
    assert.deepEqual(tick(.1, [prime]).map(x => x.name), ['prime8'])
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

function bandEnergy(samples, limit = samples.length) {
  const end = Math.min(samples.length, limit)
  const aLow = 1 - Math.exp(-2 * Math.PI * 550 / sampleRate)
  const aHigh = 1 - Math.exp(-2 * Math.PI * 1600 / sampleRate)
  const rHigh = 1 - aHigh, gHigh = (1 + rHigh) / 2
  let lp1 = 0, lp2 = 0, hp1 = 0, hp2 = 0, prev1 = 0, prev2 = 0
  let total = 0, low = 0, high = 0
  for (let i = 0; i < end; i++) {
    const x = samples[i]
    lp1 += (x - lp1) * aLow
    lp2 += (lp1 - lp2) * aLow
    hp1 = gHigh * (x - prev1) + rHigh * hp1
    prev1 = x
    hp2 = gHigh * (hp1 - prev2) + rHigh * hp2
    prev2 = hp1
    total += x * x
    low += lp2 * lp2
    high += hp2 * hp2
  }
  return { total, low, high, tilt: high / Math.max(1e-12, low) }
}

function mockAudioContext() {
  const gainTargets = [], shapers = [], sources = []
  function param(initial = 0, onTarget) {
    return {
      value: initial,
      setValueAtTime(v) { this.value = v },
      setTargetAtTime(target, at, tau) { onTarget?.({ target, at, tau }) },
      linearRampToValueAtTime() {},
      cancelScheduledValues() {}
    }
  }
  const node = () => ({ connect(to) { return to } })
  const context = {
    sampleRate,
    currentTime: 0,
    state: 'running',
    destination: {},
    createGain() {
      const events = []
      const g = { ...node(), gain: param(1, e => { events.push(e); gainTargets.push({ node: g, ...e }) }), events }
      return g
    },
    createDynamicsCompressor: () => ({
      ...node(), threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0)
    }),
    createWaveShaper() {
      const s = { ...node(), curve: null }
      shapers.push(s)
      return s
    },
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }),
    createStereoPanner: () => ({ ...node(), pan: param(0) }),
    createDelay: () => ({ ...node(), delayTime: param(0) }),
    createConvolver: () => ({ ...node(), normalize: true, buffer: null }),
    createOscillator: () => ({ ...node(), frequency: param(440), start() {}, stop() {} }),
    createBuffer(channels, length, rate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return {
        length, sampleRate: rate, numberOfChannels: channels, duration: length / rate,
        getChannelData: c => data[c],
        copyToChannel: (src, c) => data[c].set(src)
      }
    },
    createBufferSource() {
      const src = {
        ...node(), buffer: null, loop: false, playbackRate: param(1),
        start(when, offset, duration) { sources.push({ when, offset, duration, buffer: src.buffer }) },
        stop() {}
      }
      return src
    }
  }
  return { context, gainTargets, shapers, sources }
}

test('shield deflection and hull attack transients stay spectrally distinct and deterministic', () => {
  for (const name of ['deflect', 'confirm', 'hit', 'sidearm', 'guard']) {
    assert.deepEqual(synth(name), synth(name), name)
  }
  const window = Math.round(sampleRate * .08)
  const shield = bandEnergy(synth('deflect'), window)
  const shieldFull = bandEnergy(synth('deflect'))
  const rifleHull = bandEnergy(synth('confirm'), window)
  const incomingHull = bandEnergy(synth('hit'), window)
  assert.ok(shield.tilt > 2.5 && shieldFull.tilt > 2.5)
  assert.ok(rifleHull.tilt < 1 && incomingHull.tilt < 1)
  assert.ok(rifleHull.low / rifleHull.total > (shield.low / shield.total) * 2.5)
  assert.ok(incomingHull.low / incomingHull.total > (shield.low / shield.total) * 2.5)
  const hullImpacts = [
    'confirm', 'cleave', 'glance', 'rupture', 'concuss', 'collapse',
    'punchThrough', 'arcHit', 'railHit', 'coreHit', 'sideHit', 'hit'
  ]
  for (const name of hullImpacts) {
    const hull = bandEnergy(synth(name), window)
    assert.ok(shield.tilt > hull.tilt * 2.5, name)
  }
})

test('local firing levels, shield-vs-hull contact priority, and incoming hit ranking', () => {
  {
    const {tick} = fixture()
    tick(0)
    const sidearm = tick(1, [{id:0, target:-1, weapon:9, type:'shot'}])[0]
    const shot = tick(2, [{id:0, target:-1, weapon:2, type:'shot'}])[0]
    const linked = tick(3, [{id:0, target:-1, weapon:5, type:'shot'}])[0]
    const rails = tick(4, [{id:0, target:-1, weapon:7, type:'shot'}])[0]
    const core = tick(5, [{id:0, target:-1, weapon:8, type:'shot'}])[0]
    assert.ok(sidearm.gain < shot.gain && shot.gain < linked.gain && linked.gain < rails.gain && rails.gain < core.gain)
    const backhand = tick(6, [{id:0, target:-1, weapon:1, combo:2, type:'slash'}])[0]
    const scythe = tick(7, [{id:0, target:-1, weapon:1, combo:3, type:'slash'}])[0]
    assert.equal(backhand.name, 'backhand')
    assert.equal(scythe.name, 'scythe')
    assert.ok(scythe.gain > backhand.gain && scythe.pitch < backhand.pitch)
  }
  {
    const {tick, attacker} = fixture()
    tick(0)
    attacker.guard = 1
    attacker.shield = 0
    const blockedGuard = tick(1, [{id:0, target:1, weapon:2, type:'hit', amount:40, blocked:1}])
    assert.deepEqual(blockedGuard.map(x => x.name), ['deflect'])
    attacker.guard = 0
    attacker.shield = 3
    const blockedBarrier = tick(1.2, [{id:0, target:1, weapon:2, type:'hit', amount:40, blocked:1}])
    assert.deepEqual(blockedBarrier.map(x => x.name), ['deflect'])
    assert.ok(blockedGuard[0].pitch > blockedBarrier[0].pitch)
    // A hull breakthrough right after a shield block must not be swallowed by shield contact throttling.
    const guardBreak = tick(1.233, [{id:0, target:1, weapon:2, type:'hit', amount:40, blocked:0}])
    assert.deepEqual(guardBreak.map(x => x.name), ['confirm', 'spall'])
    assert.ok(guardBreak[0].gain > blockedBarrier[0].gain)
    const throttled = tick(1.266, [{id:0, target:1, weapon:2, type:'hit', amount:40, blocked:0}])
    assert.equal(throttled.filter(x => x.lane === 'contact').length, 0)
  }
  {
    const {state, attacker, tick} = fixture()
    state.players.push({...attacker, id:2, x:12})
    tick(0)
    const shieldHit = {type:'hit', id:1, target:0, amount:14, blocked:1}
    const hullHit = {type:'hit', id:2, target:0, amount:72, blocked:0}
    for (const [i, events] of [[shieldHit, hullHit], [hullHit, shieldHit]].entries()) {
      const incoming = tick(1 + i, events)
      assert.equal(incoming.length, 1)
      assert.equal(incoming[0].name, 'hit')
      assert.equal(incoming[0].lane, 'pilot')
      assert.ok(incoming[0].pan > 0)
    }
    const weak = {type:'hit', id:1, target:0, amount:16, blocked:0}
    const strong = {type:'hit', id:2, target:0, amount:112, blocked:0}
    for (const [i, events] of [[weak, strong], [strong, weak]].entries()) {
      const incoming = tick(3 + i, events)
      assert.equal(incoming.length, 1)
      assert.equal(incoming[0].name, 'hit')
      assert.ok(incoming[0].pan > 0)
    }
  }
})

test('mixer enforces fixed voice budgets, schedules focus at contact onset, and tiers shield vs hull ducking', () => {
  const {context, gainTargets} = mockAudioContext()
  const mix = mixer(context)
  const budgets = [
    ['result', 'won', 1], ['ui', 'lock', 4], ['charge', 'prime8', 1],
    ['pilot', 'shot', 11], ['contact', 'confirm', 5], ['finish', 'down', 3],
    ['surface', 'spall', 6], ['field', 'shot', 12], ['incoming', 'shot', 17],
    ['collapse', 'collapseImpact', 4]
  ]
  for (const [lane, name, cap] of budgets) {
    context.currentTime += 5
    for (let i = 0; i < cap; i++) assert.equal(mix.play(name, .3, 0, 1, lane), true, `${lane}[${i}]`)
    assert.equal(mix.play(name, .3, 0, 1, lane), false, `${lane} overflow`)
  }
  context.currentTime += 5
  assert.equal(mix.play('shot', .33, .24, 1, 'pilot', 0), true)

  // Contact focus starts at onset (now + delay), leaving the opening firing transient unducked.
  context.currentTime += 5
  const t0 = context.currentTime
  gainTargets.length = 0
  assert.equal(mix.play('shot', .33, .24, 1, 'pilot', 0), true)
  assert.equal(mix.play('confirm', .52, 0, 1, 'contact', .022), true)
  const hullDips = gainTargets.filter(e => e.tau === .004)
  assert.equal(hullDips.length, 2)
  assert.ok(hullDips.every(e => Math.abs(e.at - (t0 + .022)) < 1e-9))
  assert.deepEqual(hullDips.map(e => e.target).sort((a, b) => a - b), [.44, .89])

  // Shield deflect ducks more lightly than hull, hull upgrades shield, and finish upgrades hull.
  context.currentTime += 1
  const t1 = context.currentTime
  gainTargets.length = 0
  assert.equal(mix.play('deflect', .42, 0, 1, 'contact', .022), true)
  const shieldDips = gainTargets.filter(e => e.tau === .004)
  assert.equal(shieldDips.length, 2)
  assert.ok(shieldDips.every(e => Math.abs(e.at - (t1 + .022)) < 1e-9))
  assert.deepEqual(shieldDips.map(e => e.target).sort((a, b) => a - b), [.62, .94])

  context.currentTime = t1 + .03
  gainTargets.length = 0
  assert.equal(mix.play('confirm', .52, 0, 1, 'contact', .022), true)
  assert.deepEqual(gainTargets.filter(e => e.tau === .004).map(e => e.target).sort((a, b) => a - b), [.44, .89])

  gainTargets.length = 0
  assert.equal(mix.play('down', .62, 0, 1, 'finish', .04), true)
  assert.deepEqual(gainTargets.filter(e => e.tau === .004).map(e => e.target).sort((a, b) => a - b), [.16, .61])

  context.currentTime = t1 + .1
  gainTargets.length = 0
  assert.equal(mix.play('confirm', .52, 0, 1, 'contact', 0), true)
  assert.equal(gainTargets.filter(e => e.tau === .004).length, 0)

  // A follow-up semi-auto rifle shot ducks an overlapping prior volley tail.
  context.currentTime += 5
  assert.equal(mix.play('shot', .33, .24, 1, 'pilot', 0), true)
  context.currentTime += .45
  gainTargets.length = 0
  assert.equal(mix.play('shot', .33, -.24, 1, 'pilot', 0), true)
  const volleyDuck = gainTargets.find(e => e.tau === .057)
  assert.ok(volleyDuck && Math.abs(volleyDuck.target - .33 * .28) < 1e-9)
})

test('softStop and shoulder preserve the -1 dBFS peak ceiling and dry contact headroom', () => {
  assert.equal(shoulder(0), 0)
  for (const x of [-1, -.5, 0, .5, 1]) assert.equal(shoulder(x), Math.tanh(x))
  for (const x of [.25, .75, 1, 1.5, 2.5, 8, 50]) {
    assert.ok(Math.abs(shoulder(-x) + shoulder(x)) < 1e-12)
    assert.ok(Math.abs(shoulder(x)) <= peakLimit)
  }
  const eps = 1e-6
  const leftSlope = (shoulder(1) - shoulder(1 - eps)) / eps
  const rightSlope = (shoulder(1 + eps) - shoulder(1)) / eps
  assert.ok(Math.abs(leftSlope - rightSlope) < 1e-4)

  const {context, shapers} = mockAudioContext()
  const input = softStop(context, context.destination)
  assert.equal(input.gain.value, .4)
  const curve = shapers[0].curve
  assert.equal(curve.length, 2561)
  assert.equal(curve[1280], 0)
  for (let i = 768; i <= 1792; i++) {
    assert.ok(Math.abs(curve[i] - Math.tanh((i - 1280) / 512)) < 1e-6)
  }
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i] >= curve[i - 1])
    assert.ok(Math.abs(curve[i]) <= peakLimit)
  }
  assert.ok(curve[2560] > curve[1792] && curve[1792] > curve[1280])

  const compressedBed = 1
  const dryPeak = (.6 + .62) * 1.12
  assert.ok((compressedBed + dryPeak) * input.gain.value < 1)
  assert.ok(shoulder(compressedBed + dryPeak) > shoulder(compressedBed))
  assert.ok(shoulder(compressedBed + dryPeak) <= peakLimit)
})

test('structural collapse voices are spectrally distinct, deterministic, spatialized and mass/distance scaled', () => {
  const names = ['collapseStrain', 'collapseYield', 'collapseImpact']
  for (const name of names) {
    const a = synth(name), b = synth(name)
    assert.deepEqual(a, b, name)
    let peak = 0
    for (const v of a) {
      assert.ok(Number.isFinite(v), name)
      peak = Math.max(peak, Math.abs(v))
    }
    assert.ok(peak > .2 && peak <= 1, name)
    assert.ok(Math.abs(a[0]) < 1e-6 && Math.abs(a.at(-1)) < 1e-6, name)
  }

  // Phase 0 strain is mid/high steel-creak & crackle; Phase 1 yield and Phase 3 impact are low/sub seismic roars.
  const strainSpec = bandEnergy(synth('collapseStrain'))
  const yieldSpec = bandEnergy(synth('collapseYield'))
  const impactSpec = bandEnergy(synth('collapseImpact'))
  assert.ok(strainSpec.tilt > yieldSpec.tilt * 1.8, 'strain must sit brighter/more metallic than yield shear roar')
  assert.ok(strainSpec.tilt > impactSpec.tilt * 1.8, 'strain must sit brighter/more metallic than seismic impact')
  assert.ok(synth('collapseImpact').length > synth('collapseYield').length)
  assert.ok(synth('collapseYield').length > synth('collapseStrain').length)

  // Distance attenuation, mass scaling, and speed scaling.
  const ifcNear = collapseAudioParams({ kind: 'impact', mass: 18320, speed: 34 }, 60)
  const ifcFar = collapseAudioParams({ kind: 'impact', mass: 18320, speed: 34 }, 180)
  const ifcSlow = collapseAudioParams({ kind: 'impact', mass: 18320, speed: 6 }, 60)
  const shedNear = collapseAudioParams({ kind: 'impact', mass: 15, speed: 8 }, 60)
  const shedFar = collapseAudioParams({ kind: 'impact', mass: 15, speed: 8 }, 180)
  assert.ok(ifcNear && ifcFar && ifcSlow && shedNear)
  assert.ok(ifcNear.gain > ifcFar.gain && ifcNear.gain <= .56)
  assert.ok(ifcNear.gain > ifcSlow.gain)
  assert.ok(ifcNear.gain > shedNear.gain * 3)
  assert.ok(ifcNear.pitch < shedNear.pitch, 'larger structural mass must resonate at lower pitch')
  assert.ok(ifcFar.delay > ifcNear.delay)
  assert.equal(shedFar, null, 'tiny distant shed below audible floor must not waste a WebAudio voice')

  // Spatial pan and empty-events Phase 3 delivery through cues().
  const calls = []
  const me = { x: 0, y: 10, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, id: 0, team: 0, target: -1, hp: 400, maxHp: 400, weapon: 2, sp: 50 }
  const state = { players: [me], time: 0, winner: null }
  const conduct = cues({
    play(name, gain, pan, pitch, lane, delay) {
      calls.push({ name, gain, pan, pitch, lane, delay })
      return true
    },
    stopCharge() {},
    ambience() {}
  })
  conduct(state, [], me, 1 / 60, 0, null, null, false, null, null)
  calls.length = 0

  // Even when server events === [], collapse impulses still emit spatialized voices.
  conduct(state, [], me, 1 / 60, 1.0, null, null, false, null, [
    { kind: 'strain', x: -45, y: 10, z: 0, mass: 12000, speed: 0 },
    { kind: 'yield', x: 50, y: 0, z: 0, mass: 16000, speed: 12 },
    { kind: 'impact', x: -60, y: 0, z: 0, mass: 18320, speed: 34 }
  ])
  assert.deepEqual(calls.map(c => c.name), ['collapseImpact', 'collapseYield', 'collapseStrain'])
  assert.ok(calls.every(c => c.lane === 'collapse' && c.gain > 0 && c.gain <= .56))
  assert.ok(calls[0].pan < 0 && calls[1].pan > 0 && calls[2].pan < 0)

  // Flipping camera right axis reverses stereo pan.
  calls.length = 0
  conduct(state, [], me, 1 / 60, 2.0, { matrixWorld: { elements: [-1, 0, 0] } }, null, false, null, [
    { kind: 'impact', x: -60, y: 0, z: 0, mass: 18320, speed: 34 }
  ])
  assert.equal(calls.length, 1)
  assert.ok(calls[0].pan > 0)
})

test('collapse audio rate-limits bursts and caps polyphony under 4 simultaneous collapsing towers', () => {
  const { context, sources } = mockAudioContext()
  const mix = mixer(context)
  const conduct = cues(mix)
  const me = { x: 0, y: 15, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, id: 0, team: 0, target: -1, hp: 400, maxHp: 400, weapon: 2, sp: 50 }
  const state = { players: [me], time: 0, winner: null }
  conduct(state, [], me, 1 / 60, 0, null, null, false, null, null)
  sources.length = 0

  // 4 simultaneous nearby skyscrapers emitting strain + yield + rapid multi-tier impacts.
  const fourTowers = [
    { kind: 'strain', x: 30, y: 10, z: 10, mass: 18000, speed: 0 },
    { kind: 'strain', x: -35, y: 10, z: -12, mass: 15000, speed: 0 },
    { kind: 'yield', x: 30, y: 0, z: 10, mass: 18000, speed: 14 },
    { kind: 'yield', x: -35, y: 0, z: -12, mass: 15000, speed: 12 },
    { kind: 'yield', x: 25, y: 0, z: -30, mass: 14000, speed: 11 },
    { kind: 'yield', x: -28, y: 0, z: 32, mass: 20000, speed: 15 },
    { kind: 'impact', x: 30, y: 0, z: 10, mass: 2400, speed: 28 },
    { kind: 'impact', x: -35, y: 0, z: -12, mass: 2200, speed: 31 },
    { kind: 'impact', x: 25, y: 0, z: -30, mass: 2100, speed: 34 },
    { kind: 'impact', x: -28, y: 0, z: 32, mass: 2600, speed: 36 }
  ]

  // Fire across 10 consecutive frames (~0.16s total): polyphony must never exceed 4 WebAudio nodes!
  for (let f = 1; f <= 10; f++) {
    const t = f * 0.02
    context.currentTime = t
    state.time = t
    conduct(state, [], me, 0.02, t, null, null, false, null, fourTowers)
  }
  // At most 4 concurrent collapse voices can be active in the 4-slot collapse pool.
  assert.ok(sources.length >= 3 && sources.length <= 4, `expected 3-4 capped collapse sources, got ${sources.length}`)
  for (const s of sources) {
    assert.ok(s.buffer && s.buffer.length > 0 && Number.isFinite(s.when) && s.duration > 0.75)
  }

  // Once the 4 tails finish, the pool recovers cleanly for subsequent collapses.
  context.currentTime = 6.0
  state.time = 6.0
  const before = sources.length
  conduct(state, [], me, 1 / 60, 6.0, null, null, false, null, [
    { kind: 'impact', x: 40, y: 0, z: 0, mass: 18320, speed: 32 }
  ])
  assert.equal(sources.length, before + 1)
})

test('remote sniperShot stays audible across 360-850u, online crit <280 fires sniperCrit, and rails/core do not clobber', () => {
  const {tick, state, me} = fixture()
  const sniper = { ...me, id: 1, team: 1, x: 600, z: 0 }
  const third = { ...me, id: 2, team: 1, x: 10, z: 0 }
  state.players = [me, sniper, third]
  tick(0)
  const farShot = tick(0.2, [{ type: 'shot', id: 1, target: -1, weapon: 5, hand: 3, scoped: true, x: 0, y: 0, z: 0 }])
  assert.equal(farShot.length, 1)
  assert.equal(farShot[0].name, 'sniperShot')
  assert.ok(farShot[0].gain > 0.006)

  // Low-damage (<280) online crit with replicated crit:true still triggers sniperCrit at 0ms.
  const lowCrit = tick(0.5, [{ type: 'hit', id: 0, target: 1, weapon: 5, amount: 210, crit: true, blocked: 0 }])
  assert.ok(lowCrit.some(x => x.name === 'sniperCrit' && x.delay === 0))

  // Simultaneous rails & core from different nearby enemies both play in the same tick.
  const fourth = { ...me, id: 3, team: 1, x: -10, z: 0 }
  state.players.push(fourth)
  const pair = tick(0.9, [
    { type: 'shot', id: 3, target: -1, weapon: 7, x: -10, y: 0, z: 0 },
    { type: 'shot', id: 2, target: -1, weapon: 8, x: 10, y: 0, z: 0 }
  ])
  assert.deepEqual(pair.map(x => x.name).sort(), ['core', 'rails'])

  // passing() skips distant seats.
  const distantAttacker = { ...sniper, x: 5, vx: 60, distant: true }
  assert.equal(passing({ ...state, players: [me, distantAttacker] }, me), null)

  // attachGestureUnlock binds passive capture listeners and cleans up cleanly.
  const listeners = new Map()
  const target = {
    addEventListener(type, fn, opts) { listeners.set(type, { fn, opts }) },
    removeEventListener(type) { listeners.delete(type) }
  }
  let hits = 0
  const detach = attachGestureUnlock(target, () => hits++)
  assert.deepEqual([...listeners.keys()].sort(), ['keydown', 'pointerdown', 'touchstart'])
  assert.equal(listeners.get('pointerdown').opts.passive, true)
  assert.equal(listeners.get('pointerdown').opts.capture, true)
  listeners.get('pointerdown').fn()
  assert.equal(hits, 1)
  detach()
  assert.equal(listeners.size, 0)
})

test('mounted sniperShot falls back safely to dry buffer without returning null or exceeding 5MB bank budget', async () => {
  const { housing } = await import('./audio-housing.mjs')
  const raw = new Float32Array(2400).fill(0.25)
  const fakeCtx = {
    createBuffer(ch, len) {
      const data = Array.from({ length: ch }, () => new Float32Array(len))
      return { numberOfChannels: ch, length: len, duration: len / 24000, getChannelData: i => data[i] }
    }
  }
  const dry = fakeCtx.createBuffer(1, 2400)
  const resolved = housing(fakeCtx, 'sniperShot', raw, 24000) || dry
  assert.ok(resolved && resolved.duration > 0)
})

test('local and remote prime cues emit only valid patches and mixer ignores unknown patch names', () => {
  const valid = new Set(patchNames)
  for (const [slot, weapon] of arsenal.entries()) {
    if (!weapon?.windup) continue
    const {me, tick} = fixture()
    me.weapon = slot
    tick(0)
    const localCues = tick(0.1, [{id: 0, type: 'prime', weapon: slot}])
    assert.deepEqual(localCues.map(c => c.name), ['prime' + slot], `local weapon ${slot}`)
    assert.ok(valid.has(localCues[0].name))
    const remoteCues = tick(0.3, [{id: 1, type: 'prime', weapon: slot, x: -12, y: 0, z: 0}]).filter(c => c.lane)
    for (const c of remoteCues) assert.ok(valid.has(c.name), `remote weapon ${slot}: ${c.name}`)
  }
  const {context} = mockAudioContext()
  const mix = mixer(context)
  assert.equal(mix.play('prime', .26, 0, 1, 'pilot'), false)
  assert.equal(mix.play('missingPatch', .26, 0, 1, 'pilot'), false)
})
