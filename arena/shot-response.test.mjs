import assert from 'node:assert/strict'
import test from 'node:test'
import {arsenal} from './arsenal.mjs'
import {cues} from './audio-cues.mjs'
import {gestures} from './gesture.mjs'
import {decodeFrame, encodeFrame, tick} from './network-wire.mjs'
import {shotResponse} from './shot-response.mjs'
import {createMatch, step} from './sim.mjs'

const shot = (weapon = 2, seq = 1, extra = {}) => ({
  id: 0, type:'shot', hand: 1, weapon, fireSeq: seq, target: -1, x: 2, y: 5, z: -40, ...extra
})

function seat(overrides = {}) {
  const state = createMatch('flight')
  Object.assign(state.players[0], {sp:100, invuln:0}, overrides)
  const response = shotResponse(0)
  function packet(now, ack, events = [], patch = {}) {
    const frame = decodeFrame(JSON.parse(encodeFrame(state)))
    frame.events = events
    Object.assign(frame.players[0], patch)
    Object.freeze(frame.players[0])
    Object.freeze(frame.players)
    for (const e of events) Object.freeze(e)
    Object.freeze(frame.events)
    response.receive(Object.freeze(frame), ack, now)
    return frame
  }
  const first = packet(0, 0)
  function view(now, frame = first) {
    return response.sample(frame, frame.events, now) ??
      {state: frame, me: frame.players[0], events: frame.events, fx: frame.events}
  }
  return {state, first, response, packet, view, sent: response.sent}
}

test('all ten slots use their real simulation event once, with and without a round trip', () => {
  for (const lag of [0, 80, 320]) for (let weapon = 1; weapon <= 10; weapon++) {
    const {sent, view, state, packet, first} = seat()
    sent(1, {weapon, fire:true}, 0)
    const cues = [], effects = [], truth = []
    if (lag) {
      const start = view(1)
      const preview = start.events[0]
      assert.equal(preview.weapon, weapon)
      assert.equal(preview.preview, true)
      assert.equal(preview.type, weapon === 4 ? 'ultCharge' : arsenal[weapon].windup ? 'prime' : weapon === 3 ? 'overdrive' : 'shot')
      for (const k of ['target', 'x', 'y', 'z', 'amount', 'blocked']) assert.equal(k in preview, false)
      for (const k of ['hp', 'ammo', 'skill', 'sp', 'boost', 'target']) assert.equal(start.me[k], first.players[0][k])
      cues.push(...start.events)
      effects.push(...start.fx)
      assert.equal(view(2).events.length, 0)
    }
    sent(2, {weapon,fire:false}, 3)
    for (let i = 0; i < 12; i++) {
      state.events.length = 0
      step(state, [{weapon, fire:i === 0}], tick)
      const now = i * 1000 * tick + lag
      const events = state.events.map(e => ({...e, fireSeq:1}))
      truth.push(...events)
      const res = view(now, packet(now, i ? 2 : 1, events))
      cues.push(...res.events)
      effects.push(...res.fx)
    }
    const keys = items => items.map(e => [e.type, e.weapon, e.hand ?? 0, e.combo ?? 0])
    assert.deepEqual(keys(cues), keys(truth), 'gesture/audio slot ' + weapon + ', RTT ' + lag)
    const rays = rows => rows.filter(e => e.type !== 'prime' && !e.preview)
      .map(e => [e.type, e.weapon, e.target, e.x, e.y, e.z])
    assert.deepEqual(rays(effects), rays(truth))
    assert.equal(effects.filter(e => e.confirmation).length, Number(!!lag && (!arsenal[weapon].windup || weapon === 4)))
  }
})

test('only an accepted edge can warm a funded and available weapon', () => {
  for (const [config, input] of [
    [{hp:0}, {}], [{ammo:0}, {}], [{ammo:0}, {weapon:5}], [{ammo:1}, {weapon:6}], [{sp:99}, {weapon:4}],
    [{skill:.03}, {weapon:3}],
    [{shieldHp:0, shieldBroken:true}, {guard:1}], [{}, {guard:3}], [{}, {weapon:11}], [{}, {stow:true}],
    [{}, {intent:{weapon:2, fire:false}}]
  ]) {
    const {sent, view} = seat(config)
    sent(1, {weapon:2, fire:true, ...input}, 0)
    assert.equal(view(0).events.length, 0)
  }
  for (const [role, expectedType] of [[1, 'shield'], [2, 'heal']]) {
    const {sent, view} = seat({role, skill: 0})
    sent(1, {weapon:3, fire:true}, 0)
    const ev = view(0).events[0]
    assert.equal(ev?.type, expectedType)
    assert.equal(ev?.preview, true)
  }
  const {sent, view} = seat()
  sent(undefined, {fire:true,weapon:2}, 0)
  assert.equal(view(0).events.length, 0)
  sent(1, {weapon:2,fire:true,boost:true}, 1)
  assert.equal(view(1).events[0].hand, 1)
  sent(2, {weapon:2,fire:true}, 101)
  sent(3, {weapon:2,fire:false}, 103)
  sent(4, {weapon:2,fire:true}, 122)
  assert.equal(view(124).events.length, 0)
})

test('same-frame release, swapped slot and guard counter keep the original hand and the confirmed hit', () => {
  for (const guard of [1,2]) {
    const {sent, first, view, packet} = seat()
    sent(4, {fire:true, guard, weapon:5}, 0)
    sent(5, {fire:false, guard:0, weapon:1}, 1)
    const press = view(2)
    assert.equal(press.me.weapon, 8 + guard)
    assert.equal(press.me.guard, guard)
    assert.equal(press.events[0].hand, guard)
    const first2 = seat({weapon: 5})
    void first2
    assert.equal(first.players[0].weapon, 5)
    const hit = {type:'hit', id:0, target:5, amount:34, weapon:guard + 8}
    const other = shot(2, 4, {id:5})
    const received = packet(321, 5, [shot(guard + 8, 4, {hand:guard}), hit, other], {weapon:1})
    const end = view(321, received)
    assert.equal(end.me.weapon, 1)
    assert.deepEqual(end.events, [hit, other])
    assert.deepEqual(end.fx, [{...received.events[0],confirmation:true}, hit, other])
  }
})

test('two in-flight taps alternate and held fire remains authoritative', () => {
  const {sent, view, packet} = seat({ammo:2})
  sent(1, {fire:true,weapon:2}, 0)
  assert.equal(view(1).events[0].hand, 1)
  sent(2, {fire:false,weapon:2}, 4)
  // Keep frame fresh (<300ms stale timeout) while testing 300ms 30Hz recovery for 0.28s Weapon 2.
  packet(150, 0, [])
  sent(3, {fire:true,weapon:2}, 300)
  assert.equal(view(301).events[0].hand, 2)
  assert.equal(view(380, packet(380, 2, [shot()], {ammo:1})).events.length, 0)
  sent(4, {fire:true,weapon:2}, 404)
  assert.equal(view(620, packet(620, 4, [shot(2, 3, {hand:2})])).events.length, 0)
  const held = shot(2, undefined, {fireSeq:undefined})
  assert.deepEqual(view(860, packet(860, 5, [held])).events, [held])
})

test('a canceled or rejected windup relaxes its own pose and never releases', () => {
  for (const cause of ['guard', 'stow', 'reject', 'stale', 'pause']) {
    const {sent, view, response, packet, first} = seat({weapon:8})
    const clock = gestures()
    function apply(frame) {
      for (const e of frame.events) clock.event(e, frame.me, first.players, false)
      return clock.sample(frame.me).act
    }
    sent(1, {fire:true,weapon:8}, 0)
    assert.equal(apply(view(0)).key, 'beam')
    if (cause === 'pause') response.suspend()
    if (cause === 'guard' || cause === 'stow') sent(2, {weapon:8, [cause]:1}, 10)
    const now = cause === 'stale' ? 310 : 60
    const frame = cause === 'reject' ? packet(60, 1) : first
    const end = view(now, frame)
    assert.equal(apply(end), null)
    assert.deepEqual(end.events.map(e => e.type), ['lower'])
    assert.equal(view(now + 1).events.length, 0)
  }
})

test('one shot voice, one server impact, one muzzle and all real branches of a salvo', () => {
  const {sent, view, packet} = seat()
  const voices = []
  const update = cues({play(name) {voices.push(name); return true}, ambience() {}, stopCharge() {}})
  function audio(frame, t) { update(frame.state, frame.events, frame.me, tick, t, null) }
  sent(1, {weapon:2, fire:true}, 0)
  audio(view(1), .001)
  const hit = {type:'hit', id:0, target:5, amount:40, weapon:2}
  audio(view(320, packet(320, 1, [shot(),hit])), .32)
  assert.equal(voices.filter(x => x === 'shot').length, 1)
  assert.equal(voices.filter(x => x === 'confirm').length, 1)
  const s = seat()
  s.sent(1, {weapon:3, fire:true}, 0)
  assert.equal(s.view(2).events[0].type, 'overdrive')
  const od = shot(3, 1, {type:'overdrive', target:-1})
  const granted = s.view(320, s.packet(320, 1, [od]))
  assert.equal(granted.events.length, 0)
  assert.equal(granted.fx.length, 1)
})

test('a lethal trade, new life, stale transport and disconnect cannot replay a local shot', () => {
  const {sent, view, packet, response, first} = seat()
  sent(1, {weapon:2,fire:true}, 0)
  view(1)
  const trade = packet(310, 1, [shot()], {hp:0, deaths:1})
  assert.equal(view(310, trade).events.length, 0)
  sent(2, {weapon:2,fire:false}, 315)
  const start = packet(3810, 2, [{type:'spawn',id:0}], {deaths:1})
  view(3810, start)
  sent(3, {weapon:2,fire:true}, 3820)
  assert.equal(view(3820).events[0].hand, 1)
  assert.deepEqual(view(4200).events.map(e => e.type), ['lower'])
  sent(4, {weapon:2,fire:false}, 4201)
  sent(5, {weapon:2,fire:true}, 4202)
  assert.equal(view(4202).events.length, 0)
  response.close()
  sent(6, {weapon:2,fire:true}, 4700)
  assert.equal(response.sample(first, [], 4800), undefined)
})

test('nothing is predicted before the first live frame, dry, stale or held across a respawn', () => {
  const response = shotResponse(0)
  const state = createMatch('flight')
  const trigger = {weapon:2, fire:true}
  response.sent(1, trigger, 0)
  assert.equal(response.sample(state, [], 2), undefined)
  response.receive(state, 1, 20)
  response.sent(2, trigger, 100)
  assert.equal(response.sample(state, [], 102), undefined)
  const p = state.players[0]
  const snapshot = hp => ({...state, players:[{...p,hp,ammo:hp ? 1 : 0,deaths:1}]})
  response.receive(snapshot(0), 2, 240)
  response.receive(snapshot(400), 2, 3750)
  response.sent(3, trigger, 3751)
  assert.equal(response.sample(state, [], 3752), undefined)
  response.sent(4, {...trigger,fire:false}, 3754)
  response.sent(5, trigger, 3755)
  assert.equal(response.sample(state, [], 3756).events[0].hand, 1)
  response.sent(6, {...trigger,fire:false}, 3760)
  response.sent(7, trigger, 4020)
  assert.equal(response.sample(state, [], 4021).events.length, 0)
})

test('only a real charged release can enter the exact release frame, even after 320 ms', () => {
  for (const weapon of [1,6,7,8]) {
    const {first, sent, view, packet} = seat({weapon})
    const p = first.players[0]
    const clock = gestures()
    const deliver = frame => {
      for (const e of frame.events) clock.event(e,p,[p],false)
    }
    sent(1, {fire:true,weapon}, 0)
    deliver(view(1))
    for (let i=0;i<45;i++) {
      clock.tick(p, 1/60)
      assert.ok(clock.sample(p).act.elapsed < 0)
    }
    const start = shot(weapon, 1, {type:'prime'})
    deliver(view(320, packet(320, 1, [start])))
    const type = weapon === 1 ? 'slash' : weapon === 6 ? 'missile' : weapon === 4 ? 'burst' : 'shot'
    deliver(view(640, packet(640, 2, [shot(weapon, 1, {type})])))
    assert.equal(clock.sample(p).act.elapsed, 0)
  }
})

test('a held charge and a dry trigger wait for the real release or reload', () => {
  const {sent, view, packet} = seat({weapon:8})
  const charging = packet(10, 1, [shot(8, 0, {type:'prime'})])
  assert.equal(view(10, charging).events[0].type, 'prime')
  sent(2, {weapon:2, fire:true}, 32)
  assert.equal(view(32).events.length, 0)
  const dry = seat({ammo:0})
  dry.sent(1, {weapon:2, fire:true}, 4)
  assert.equal(dry.view(5).events.length, 0)
  const release = shot()
  const full = dry.packet(320, 1, [release], {ammo:0})
  assert.deepEqual(dry.view(320, full).events, [release])
  dry.sent(2, {weapon:2, fire:false}, 334)
  dry.packet(700, 2, [], {ammo:1})
  dry.sent(3, {weapon:2, fire:true}, 705)
  assert.equal(dry.view(710).events[0].hand, 2)
})

test('quick-scope 120ms grace and dash-quickscope predict instant scoped shot without prime5', () => {
  const {sent, view} = seat({weapon: 5, dashing: true})
  // Scoping on frame 0 while dashing.
  sent(1, {weapon: 5, lock: true, fire: false}, 10)
  // Fast release RMB -> click LMB within 120ms grace window.
  sent(2, {weapon: 5, lock: false, fire: true}, 90)
  const ev = view(91).events[0]
  assert.equal(ev?.type, 'shot')
  assert.equal(ev?.scoped, true)
  assert.equal(ev?.hand, 3)

  // After 120ms grace expires, hip-fire fires instant w5 projectile shot (no prime windup).
  const late = seat({weapon: 5})
  late.sent(1, {weapon: 5, lock: true, fire: false}, 10)
  late.sent(2, {weapon: 5, lock: false, fire: true}, 160)
  const lateEv = late.view(161).events[0]
  assert.equal(lateEv?.type, 'shot')
  assert.ok(!lateEv?.scoped)
})
