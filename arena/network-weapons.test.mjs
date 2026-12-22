import assert from 'node:assert/strict'
import {test} from 'node:test'
import {arsenal} from './arsenal.mjs'
import {connect} from './net.mjs'
import {buttons, controls, decodeBinaryFrame, decodeFrame, decodeOpenWorldFrame, encodeBinaryFrame, encodeFrame, encodeOpenWorldFrame, parseCommand, protocol, teamFrames, tick} from './network-wire.mjs'
import {encodePilotName, encodePilotSlice} from './network-binary-ow.mjs'
import {createMatch, join, step} from './sim.mjs'

test('all ten weapon slots preserve every legal combination of nine control bits', () => {
  for (let weapon = 1; weapon <= 10; weapon++) for (let bits = 0; bits < 512; bits++) {
    const input = parseCommand([1, 0, 1, .2, .1, bits, weapon])
    assert.equal(input.weapon, weapon)
    assert.equal(input.guard, (bits >> 6) & 3)
    assert.equal(input.stow, !!(bits & 256))
    assert.equal(buttons(input), bits)
  }
  assert.equal(buttons({}), 0)
})

test('wheel selection coalesces without erasing quick counterfire, guard release or stow', () => {
  const ctrl = controls({yaw: 0, pitch: 0})
  let seq = 0
  const send = (weapon, flags) => {
    const input = parseCommand([++seq, 0, 0, 0, 0, buttons(flags), weapon])
    assert(ctrl.receive(input, 10))
  }
  for (let i = 1; i <= 10; i++) send(i, {})
  assert.equal(ctrl.sample(30).weapon, 10)
  send(9, {guard: 1, fire: true})
  send(10, {guard: 2, fire: true})
  send(10, {guard: 3})
  send(5, {stow: true})
  for (const [weapon, guard, fire, stow] of [
    [9,1,true,false], [10,2,true,false], [10,3,false,false], [5,0,false,true]
  ]) {
    const next = ctrl.sample(50)
    assert.deepEqual([next.weapon, next.guard, next.fire, next.stow], [weapon, guard, fire, stow])
  }
  send(9, {guard: 1, fire: true, stow: true})
  const expired = ctrl.sample(311)
  assert.equal(buttons(expired), 0)
  assert.equal(expired.seq, seq)
})

test('replicated impacts retain hand, block, windup, weapon and combo for both teams', () => {
  const state = createMatch('relay')
  for (const p of state.players) {
    p.weapon = p.id + 1
    p.guard = p.id % 4
    p.stow = p.id >= 4
  }
  const events = [
    {type: 'guard', guard: 3},
    {type: 'prime', weapon: 5},
    {type: 'shot', weapon: 9, hand: 1},
    {type: 'shot', weapon: 10, hand: 2},
    {type: 'missile', weapon: 6},
    {type: 'slash', weapon: 1, combo: 3},
    {type: 'hit', weapon: 1, combo: 3, blocked: 1, amount: 31},
    {type: 'hit', weapon: 7, blocked: 0, amount: 0},
    {type: 'burst', weapon: 4},
    {type: 'kill', weapon: 8}
  ].map(e => ({id: 1, target: 5, x: 2, y: 3, z: -1, ...e}))
  state.events.push(...events, {type: 'ping', id: 5, target: 2, x: 3, y: 4, z: 0})
  for (const [team, packet] of teamFrames(state).entries()) {
    const decoded = decodeFrame(JSON.parse(packet))
    assert.deepEqual(decoded.events, team ? state.events : events)
    for (const p of decoded.players) {
      assert.equal(p.weapon, p.id + 1)
      assert.equal(p.guard, p.id % 4)
      assert.equal(p.stow, p.id >= 4)
    }
    assert(Buffer.byteLength(packet) < 2300)
  }
})

test('a tapped linked rifle stays committed through a swap and both teams see the same blocked impact', () => {
  const state = createMatch('relay', .2)
  for (const p of state.players) join(state, p.id, p.id === 5 ? 1 : 0, 'Pilot ' + p.id)
  const shooter = state.players[0], target = state.players[5]
  target.x = shooter.x + 26
  target.invuln = shooter.invuln = 0
  const a = controls(shooter), b = controls(target)
  const impact = 2 + Math.ceil(arsenal[8].windup / tick - 1e-8)
  for (let seq = 1; seq <= impact + 6; seq++) {
    const now = seq * tick * 1000
    const flags = buttons({stow: seq === 1, fire: seq === 2})
    a.receive(parseCommand([seq, 0, 0, Math.PI / 2, 0, flags, seq <= 2 ? 8 : 9]), now)
    b.receive(parseCommand([seq, 0, 0, -Math.PI / 2, 0, buttons({guard: 3}), 10]), now)
    const inputs = []
    inputs[0] = a.sample(now)
    inputs[5] = b.sample(now)
    step(state, inputs, tick)
    for (const packet of teamFrames(state)) {
      const frame = decodeFrame(JSON.parse(packet))
      assert.equal(frame.players[0].stow, seq === 1)
      assert.equal(frame.players[5].guard, 3)
      const attacks = frame.events.filter(e => e.id === 0)
      if (seq === 2) assert.deepEqual(attacks.map(e => [e.type, e.weapon]), [['prime', 8]])
      else if (seq === impact) {
        assert.deepEqual(attacks.map(e => [e.type, e.weapon, e.target]), [['shot', 8, -1]])
      } else if (attacks.some(e => e.type === 'hit')) {
        const hitEv = attacks.find(e => e.type === 'hit')
        assert.equal(hitEv.weapon, 8)
        assert.equal(hitEv.blocked, 1)
        assert.equal(hitEv.amount, target.maxHp - target.hp)
        assert(frame.players[5].shieldHp < frame.players[5].maxShieldHp)
      }
    }
    state.events.length = 0
  }
})

test('browser sends stance edges immediately and caps rapid wheel traffic below worker limits', async t => {
  let now = 0, socket
  const sent = [], frames = []
  const original = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://example.org')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) { sent.push(JSON.parse(data)) }
    close() { this.readyState = 3 }
    receive(value) { this.onmessage({data: JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  })
  const connection = connect({room: 'relay', onFrame: f => frames.push(f)})
  socket.onopen()
  assert.deepEqual(sent.shift(), [protocol, 0, 'Pilot'])
  socket.receive(['ready', 0])
  const link = await connection
  t.after(link.close)
  link.send({weapon: 2})
  link.send({weapon: 2, yaw: 1})
  link.send({weapon: 2, guard: 3})
  link.send({weapon: 2, stow: true})
  link.send({weapon: 10, guard: 2, fire: true})
  assert.deepEqual(sent.map(p => p.slice(-2)), [[0,2], [192,2], [256,2], [129,10]])
  const state = createMatch('relay')
  Object.assign(state.players[0], {weapon: 10, guard: 2, stow: false})
  state.events.push({type: 'shot', id: 0, target: -1, x: 1, y: 2, z: 3, weapon: 10, hand: 2})
  now = 21
  socket.receive([4, JSON.parse(encodeFrame(state))])
  assert.equal(frames[0].rtt, 21)
  assert.equal(frames[0].players[0].guard, 2)
  assert.deepEqual(frames[0].events, state.events)
  for (let i = 0; i < 1200; i++) {
    now += 1000 / 240
    link.send({weapon: 1 + i % 10})
  }
  assert(sent.length <= 24 + Math.floor(now * .045))
  const count = sent.length
  link.send({guard: 1, fire: true, weapon: 9})
  link.send({guard: 0, fire: false, weapon: 9})
  assert.equal(sent.length, count + 2)
  assert(sent.every((packet, i) => parseCommand(packet)?.seq === i + 1))
})

test('crit, scoped, and charge round-trip across JSON, SGF3, and SGF4 wire formats', () => {
  const state = createMatch('pvp')
  Object.assign(state.players[0], { vacant: false, hp: 420, maxHp: 420, name: 'Sniper', weapon: 5 })
  Object.assign(state.players[1], { vacant: false, hp: 180, maxHp: 420, name: 'Target', weapon: 2 })
  const sniperShot = { type: 'shot', id: 0, target: 1, x: 0, y: 20, z: -200, weapon: 5, hand: 3, scoped: true, crit: true, charge: 64 }
  const sniperHit = { type: 'hit', id: 0, target: 1, x: 0, y: 20, z: -200, amount: 210, weapon: 5, blocked: 0, crit: true }
  state.events.push(sniperShot, sniperHit)

  // JSON
  const jsonDecoded = decodeFrame(JSON.parse(encodeFrame(state)))
  assert.deepEqual(jsonDecoded.events[0], sniperShot)
  assert.deepEqual(jsonDecoded.events[1], sniperHit)

  // SGF3
  const sgf3Decoded = decodeBinaryFrame(encodeBinaryFrame(state))
  assert.deepEqual(sgf3Decoded.events[0], sniperShot)
  assert.deepEqual(sgf3Decoded.events[1], sniperHit)

  // SGF4
  const slices = [0, 1].map(id => encodePilotSlice(state.players[id], encodePilotName(state.players[id].name), true))
  const sgf4Decoded = decodeOpenWorldFrame(encodeOpenWorldFrame({
    state, seq: 1, baseSeq: 0, activeCount: 2, slices, vacated: [], distant: [],
    events: state.events, damagePatch: null
  }))
  assert.deepEqual(sgf4Decoded.events[0], sniperShot)
  assert.deepEqual(sgf4Decoded.events[1], sniperHit)
})
