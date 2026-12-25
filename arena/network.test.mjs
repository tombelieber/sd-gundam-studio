import {test} from 'node:test'
import assert from 'node:assert/strict'
import {canJoin, chooseSeat, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {createRoom} from './net.mjs'
import {
  BINARY_CMD_BYTES, BINARY_CMD_EX_BYTES, BINARY_CMD_EX_MAGIC, buttons, controls,
  decodeBinaryCommand, decodeBinaryFrame, decodeFrame, encodeBinaryCommand, encodeBinaryCommandEx,
  encodeBinaryFrame, encodeFrame, flightTick, parseCommand, parseHello, protocol, teamFrames, tick
} from './network-wire.mjs'
import {connect} from './net.mjs'
import {inputStream} from './network-input.mjs'
import {smoother} from './network-smoothing.mjs'
import {boxes, floorAt} from './map.mjs'
import {createMatch, join, step} from './sim.mjs'

const empty = {mx: 0, mz: 0, yaw: 0, pitch: 0, weapon: 2}
const frame = state => decodeFrame(JSON.parse(encodeFrame(state)))

test('private codes, guest names and roles have bounded formats', () => {
  const room = createRoom()
  assert.match(room, /^[0-9a-f]{32}$/)
  assert.notEqual(room, createRoom())
  for (const key of [room, 'quick', 'abc123ABC456']) assert.equal(validRoom(key), true)
  for (const key of ['../quick', 'a'.repeat(49), '%2e%2e', 'short', 'quick/', 123456789123]) {
    assert.equal(validRoom(key), false)
  }
  for (const value of [null, {}, [protocol, -1, 'pilot'], [0, 1, 'pilot'], [protocol, 2, {}]]) {
    assert.equal(parseHello(value), null)
  }
  assert.deepEqual(parseHello([protocol, 1, '  飛行員\u202e<>  ']), {role: 1, name: '飛行員'})
  assert.equal(parseHello([protocol, 2, 'A'.repeat(100)]).name.length, 16)
  assert.equal(parseHello([protocol, 0, '<>']).name, 'Pilot')
})

test('Sky Relay uses explicit public and private names without reinterpreting existing invites', () => {
  const invite = createRoom(true)
  assert.match(invite, /^air-[a-f0-9]{32}$/)
  assert.notEqual(invite, createRoom(true))
  for (const name of ['relay', invite]) {
    assert(validRoom(name))
    assert(isRelay(name))
    assert.equal(isPublicRoom(name), name === 'relay')
  }
  for (const name of ['quick', 'air0123456789', createRoom(false)]) {
    assert(validRoom(name))
    assert(!isRelay(name))
    assert.equal(isPublicRoom(name), name === 'quick')
  }
  for (const name of ['air-', invite.slice(0, -1), invite + 'a', 'air-' + 'A'.repeat(32),
    'air-' + 'z'.repeat(32), [invite], 'relay/', 'air-quick']) {
    assert(!validRoom(name))
    assert(!isRelay(name))
    assert(!isPublicRoom(name))
  }
  const late = {remaining: 30, score: [10, 20]}
  assert(canJoin(invite, late, 9))
  assert(!canJoin(invite, late, 10))
  assert(!canJoin('relay', late, 1))
})

test('only Sky Relay snapshots extend the original keyframe', () => {
  const deck = createMatch()
  assert.equal(JSON.parse(encodeFrame(deck)).length, 10)
  assert.equal(encodeFrame(deck), encodeFrame({...deck, relay: false}))
  assert.equal(frame(deck).relay, undefined)
  const sky = createMatch('relay')
  sky.events.push({type: 'ping', id: 0, target: -1, x: 0, y: 1, z: 2})
  for (const packet of teamFrames(sky)) {
    const decoded = decodeFrame(JSON.parse(packet))
    assert.equal(decoded.relay, true)
    assert.equal(decoded.flight, false)
    assert.equal(decoded.players.length, 10)
  }
})

test('the first render after a relay respawn faces the point even after queued snapshots', () => {
  const s = smoother()
  const state = createMatch('relay')
  state.time = 70
  const p = join(state, 7, 0, 'Harbour')
  const yaw = p.yaw
  p.hp = 0
  p.respawn = tick
  s.push(frame(state))
  const commands = []
  commands[p.id] = {...empty, yaw: 0, pitch: -1}
  step(state, commands, tick)
  assert(state.events.some(e => e.id === p.id && e.type === 'spawn'))
  s.push(frame(state))
  state.events.length = 0
  step(state, commands, tick)
  s.push(frame(state))
  const first = s.sample(tick, commands[p.id], p.id).players[p.id]
  assert(Math.abs(first.yaw - yaw) < .001)
  assert.equal(first.pitch, 0)
  const next = s.sample(tick, commands[p.id], p.id).players[p.id]
  assert.equal(next.yaw, 0)
  assert.equal(next.pitch, -1)
})

test('wire input cannot author health, score, identity or non-finite movement', () => {
  const valid = [1, 0, 1, 0, 0, 0, 2]
  for (const bad of [null, {hp: 5000}, [...valid, 1], valid.with(2, NaN), valid.with(3, 1 / 0),
    valid.with(1, ''), valid.with(0, .5), valid.with(5, 131072), valid.with(5, -1), valid.with(5, .5),
    valid.with(6, 0), valid.with(6, 11), valid.with(6, 5.5)]) {
    assert.equal(parseCommand(bad), null)
  }
  const c = parseCommand([42, 100, -20, 10000, -12, 63, 1])
  assert.equal(buttons(c), 63)
  assert.equal(c.mx, 1)
  assert.equal(c.mz, -1)
  assert.equal(c.pitch, -Math.PI / 2)
  assert(Math.abs(c.yaw) < Math.PI * 2)
})

test('sub-tick inputs are latched, newer aim wins, and stale buttons release', () => {
  const ctrl = controls(empty)
  const cmd = (seq, bits, yaw = 0) => parseCommand([seq, 1, 0, yaw, 0, bits, 2])
  assert.equal(ctrl.receive(cmd(1, 4), 100), true)
  assert.equal(ctrl.receive(cmd(2, 4, .5), 101), true)
  assert.equal(ctrl.receive(cmd(1, 0), 102), false)
  assert.equal(ctrl.receive(cmd(3, 0), 103), true)
  const pressed = ctrl.sample(110)
  assert.equal(pressed.jump, true)
  assert.equal(pressed.yaw, .5)
  assert.equal(ctrl.sample(143).jump, false)
  ctrl.receive(cmd(4, 63), 160)
  assert.equal(buttons(ctrl.sample(175)), 63)
  const idle = ctrl.sample(500)
  assert.equal(buttons(idle), 0)
  assert.equal(idle.mx, 0)
  assert.equal(idle.seq, 4)
})

test('complete keyframe restores all public fields, never simulator-only state', () => {
  const state = createMatch()
  join(state, 0, 1, 'Harbour')
  step(state, [{...empty, fire: true, boost: true}], tick)
  state.players[0].privateField = 'not in protocol'
  state.winner = 0
  state.events.push({type: 'hit', id: 0, target: 8, amount: 17, x: 3, y: 5, z: -20})
  const packet = encodeFrame(state)
  const decoded = JSON.parse(JSON.stringify(frame(state)))
  assert.equal(decoded.winner, 0)
  assert.equal(decoded.players.length, 10)
  assert.equal(decoded.players[0].name, 'Harbour')
  assert.equal(decoded.players[0].dashing, true)
  assert.deepEqual(decoded.events.at(-1), state.events.at(-1))
  assert(decoded.events.some(e => e.type === 'shot'))
  assert(!packet.includes('not in protocol'))
  assert(Buffer.byteLength(packet) < 2500)
  for (const [i, p] of decoded.players.entries()) {
    for (const [key, value] of Object.entries(state.players[i])) {
      if (key === 'privateField') continue
      if (typeof value === 'number') assert(Math.abs(value - p[key]) < .00051, key)
      else if (Array.isArray(value)) {
        assert.equal(p[key].length, value.length, key)
        for (let k = 0; k < value.length; k++) assert(Math.abs(value[k] - p[key][k]) < .011, `${key}[${k}]`)
      } else assert.equal(value, p[key])
    }
  }
})

test('smoothing predicts immediately without mutating authority or replaying events', () => {
  const s = smoother()
  const state = createMatch()
  join(state, 0, 0, 'Harbour')
  assert.equal(s.sample(tick, empty, 0), null)
  const first = frame(state)
  first.events.push({type: 'dash'})
  s.push(first)
  const next = s.sample(tick, {...empty, mz: 1, boost: true}, 0)
  assert(next.players[0].z < first.players[0].z)
  assert.equal(first.players[0].z, 53)
  assert.equal(first.events.length, 1)
  assert.equal(next.events.length, 0)
  state.players[0].hp = 0
  state.players[0].deaths++
  state.time += tick
  s.push(frame(state))
  const dead = s.sample(tick, {...empty, mz: 1}, 0)
  assert.equal(dead.players[0].z, 53)
  assert.equal(dead.players[0].hp, 0)
})

test('remote pilots turn across the short arc and respawn without sliding through walls', () => {
  const s = smoother()
  const state = createMatch()
  state.players[5].yaw = Math.PI - .1
  s.push(frame(state))
  s.sample(tick, empty, 0)
  state.time += tick
  state.players[5].yaw = -Math.PI + .1
  state.players[5].x = 1
  s.push(frame(state))
  const halfway = s.sample(tick / 2, empty, 0).players[5]
  assert(Math.abs(halfway.yaw) > 3.02)
  assert(halfway.x > 0 && halfway.x < 1)
  state.time += tick
  state.players[5].x = 33
  state.players[5].deaths++
  s.push(frame(state))
  assert.equal(s.sample(tick / 2, empty, 0).players[5].x, 33)
})

test('a tactical ping is never serialized for the opposing team', () => {
  const state = createMatch()
  const event = {type: 'ping', target: -1, x: 2, y: 3, z: 4}
  state.events.push({...event, id: 0}, {...event, id: 8}, {...event, id: 33}, {...event, id: 5, type: 'shot'})
  const [blue, red] = teamFrames(state).map(body => decodeFrame(JSON.parse(body)))
  assert.deepEqual(blue.events.map(e => e.id), [0, 5])
  assert.deepEqual(red.events.map(e => e.id), [8, 5])
  assert.deepEqual(frame(state).events.map(e => e.type), ['shot'])
})

test('predicted motion converges under a 100 ms command round trip at 60 Hz', () => {
  const s = smoother(), state = createMatch(), pending = []
  for (const p of state.players) join(state, p.id, 0, 'Pilot ' + p.id)
  for (let i = 0; i < 240; i++) {
    const input = {...empty, mz: i > 20 && i < 120 ? 1 : 0, boost: i >= 30 && i < 50, jump: i === 60}
    if (i % 2 === 0) {
      step(state, [input], tick)
      pending.push({...frame(state), rtt: 100})
      if (pending.length > 3) s.push(pending.shift())
    }
    const view = s.sample(tick / 2, input, 0)
    if (!view) continue
    const error = Math.abs(view.players[0].z - state.players[0].z)
    assert(error < 1.2)
    if (i === 239) assert(error < .01)
  }
})

test('quick join balances teams and skips late games while invite codes stay exact', () => {
  const s = createMatch()
  const room = createRoom()
  assert(canJoin('quick', null, 0))
  assert(canJoin('quick', s, 9))
  assert(!canJoin(room, s, 10))
  s.remaining = 30
  assert(!canJoin('quick', s, 4))
  assert(canJoin(room, s, 4))
  s.remaining = 35
  s.score[1] = 90
  assert(!canJoin('quick', s, 4))
  const seats = new Set()
  for (let i = 0; i < 10; i++) {
    const id = chooseSeat(s.players, 2)
    assert.equal(s.players[id].team, i % 2)
    if (i < 2) assert.equal(s.players[id].role, 2)
    seats.add(id)
    join(s, id, 2, 'Pilot ' + i)
  }
  assert.equal(seats.size, 10)
})

test('during a packet gap local prediction respects deck cover and stops extrapolating', () => {
  const s = smoother(), state = createMatch()
  const pilot = join(state, 0, 0, 'Harbour')
  const wall = boxes.find(box => box.kind === 'barrier')
  const edge = wall.z + wall.d / 2
  pilot.x = wall.x
  pilot.z = edge + 3
  assert.equal(floorAt(pilot.x, pilot.z, .92), pilot.y)
  s.push(frame(state))
  const input = {...empty, mz: 1, boost: true}
  let closest = pilot.z
  for (let i = 0; i < 24; i++) {
    const view = s.sample(tick / 2, input, 0).players[0]
    closest = Math.min(closest, view.z)
    assert(view.z > edge + .92)
    assert.equal(view.y, 0)
  }
  assert(closest < pilot.z - 1)
  // Stay smoothly extrapolated across short packet stalls (0.4s); only reset past 2.0s stale cap.
  for (let i = 0; i < 65; i++) s.sample(tick, input, 0)
  assert.equal(s.sample(tick, input, 0).players[0].z, pilot.z)
})

test('extended 20-byte binary command encodes sub-tick offset and RTT hint while keeping 16-byte legacy decode', () => {
  const cmd16 = encodeBinaryCommand([7, -0.5, 0.75, 1.25, -0.4, 129, 5])
  assert.equal(cmd16.byteLength, BINARY_CMD_BYTES)
  const dec16 = decodeBinaryCommand(cmd16)
  assert.equal(dec16.seq, 7)
  assert.equal(dec16.weapon, 5)
  assert.equal(dec16.fire, true)
  assert.equal(dec16.guard, 2)
  assert.equal(dec16.subTickOffsetMs, undefined)
  assert.equal(dec16.rttMs, undefined)

  const reusable = new ArrayBuffer(BINARY_CMD_EX_BYTES)
  const cmd20 = encodeBinaryCommandEx([42, 0.25, -1, -2.1, 0.3, 257, 2], 8.37, 54, reusable)
  assert.equal(cmd20.byteLength, BINARY_CMD_EX_BYTES)
  assert.equal(cmd20[0], BINARY_CMD_EX_MAGIC)
  const dec20 = decodeBinaryCommand(cmd20)
  assert.equal(dec20.seq, 42)
  assert.equal(dec20.fire, true)
  assert.equal(dec20.stow, true)
  assert.equal(dec20.subTickOffsetMs, 8.37)
  assert.equal(dec20.rttMs, 54)
  assert.ok(Math.abs(dec20.mx - 0.25) < 0.0001)
  assert.ok(Math.abs(dec20.yaw + 2.1) < 0.0002)

  // Unset RTT decodes as undefined; clamped max subTickOffsetMs does not overflow u16.
  const unset = decodeBinaryCommand(encodeBinaryCommandEx([43, 0, 0, 0, 0, 0, 2], 9999, null))
  assert.equal(unset.subTickOffsetMs, 655.35)
  assert.equal(unset.rttMs, undefined)

  // Reject mismatched magic/length or out-of-range RTT (> 9999 and != 0xffff).
  const badMagic = cmd20.slice()
  badMagic[0] = 0xb3
  assert.equal(decodeBinaryCommand(badMagic), null)
  const badRtt = cmd20.slice()
  new DataView(badRtt.buffer).setUint16(18, 12000, true)
  assert.equal(decodeBinaryCommand(badRtt), null)
  assert.equal(decodeBinaryCommand(new Uint8Array(18)), null)
})

test('inputStream.setRate(60) upgrades aim cadence and smoother locks onto 60 Hz Arena snapshots', () => {
  const send = inputStream(false)
  send.setRate(60)
  let sentCount = 0
  for (let i = 0; i < 120; i++) {
    if (send({yaw: i / 1000}, i * (1000 / 60))) sentCount++
  }
  assert.ok(sentCount >= 118, `expected ~120 60Hz samples, got ${sentCount}`)

  const s = smoother()
  const base = createMatch()
  for (let i = 0; i < 8; i++) {
    base.time = i * flightTick
    s.push({...structuredClone(base), hz: 60}, i * (1000 / 60))
  }
  const sample = s.sample(flightTick, empty, 0)
  assert.equal(sample.hz, 60)

  // Auto-detects 60 Hz spacing even without explicit hz flag
  const auto = smoother()
  for (let i = 0; i < 8; i++) {
    base.time = i * flightTick
    auto.push(structuredClone(base), i * (1000 / 60))
  }
  assert.ok(Math.abs(auto.sample(flightTick, empty, 0).time - 7 * flightTick) < 1e-6)
})

test('connect() auto-upgrades Arena to binary on readyMeta.bin and still handles JSON deploy-skew frames', async t => {
  let now = 100, socket
  const sent = [], frames = []
  const originals = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://example.org/play/')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) { sent.push(data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)) : JSON.parse(data)) }
    close() { this.readyState = 3 }
    receiveRaw(data) { this.onmessage({data}) }
    receiveJson(val) { this.onmessage({data: JSON.stringify(val)}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = 'f'.repeat(32)
  const pending = connect({room: 'quick', role: 0, binding, onFrame: f => frames.push(f)})
  socket.onopen()
  sent.length = 0
  socket.receiveJson(['ready', 0, 'HKG', binding, {social: true, bin: true, hz: 60, country: 'HK', roster: [[0, 'HK', 20, 0]]}])
  const link = await pending
  t.after(link.close)
  assert.equal(socket.binaryType, 'arraybuffer')

  // First fire edge uses 20-byte extended binary command with sub-tick dispatch offset.
  now = 104
  link.send({fire: true, weapon: 5, yaw: 0.4}, 101.5)
  const firstCmd = sent.at(-1)
  assert.ok(firstCmd instanceof Uint8Array)
  assert.equal(firstCmd.byteLength, BINARY_CMD_EX_BYTES)
  const decodedFirst = decodeBinaryCommand(firstCmd)
  assert.equal(decodedFirst.fire, true)
  assert.equal(decodedFirst.weapon, 5)
  assert.equal(decodedFirst.subTickOffsetMs, 2.5)

  // Steady aim packet (no edge, no fire, within 500ms RTT push window) uses compact 16-byte datagram.
  now = 122
  link.send({fire: false, weapon: 5, yaw: 0.42}) // release edge -> 20B
  now = 140
  link.send({fire: false, weapon: 5, yaw: 0.45}) // steady aim -> 16B
  assert.equal(sent.at(-1).byteLength, BINARY_CMD_BYTES)

  // Incoming binary SGF3 snapshot decodes cleanly with ack + hz = 60.
  const state = createMatch()
  join(state, 0, 0, 'Ace')
  state.time = flightTick
  const body = encodeBinaryFrame(state, 0, null)
  const pkt = new Uint8Array(5 + body.byteLength)
  new DataView(pkt.buffer).setUint32(0, decodedFirst.seq, true)
  pkt[4] = 0
  pkt.set(body, 5)
  socket.receiveRaw(pkt.buffer)
  assert.equal(frames.length, 1)
  assert.equal(frames[0].hz, 60)
  assert.equal(frames[0].players[0].name, 'Ace')

  // Deploy-skew fallback: JSON frame arriving on the same socket still decodes cleanly.
  state.time = 2 * flightTick
  socket.receiveJson([decodedFirst.seq, JSON.parse(encodeFrame(state))])
  assert.equal(frames.length, 2)
  assert.equal(frames[1].hz, 60)
})
