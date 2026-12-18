import assert from 'node:assert/strict'
import {test} from 'node:test'
import {inputStream} from './network-input.mjs'
import {buttons, controls, parseCommand, tick} from './network-wire.mjs'

test('unchanged idle samples sleep, while any aim change after a heartbeat leaves immediately', () => {
  const send = inputStream()
  const idle = {yaw: 1, pitch: .4}
  assert.equal(send(idle, 0)[0], 1)
  for (let t = 1; t < 3999; t++) assert.equal(send(idle, t), null)
  assert.equal(send(idle, 4000)[0], 2)
  assert.equal(send({...idle, pitch: .40001}, 4001)[4], .40001)
  assert.equal(send({...idle, pitch: .41}, 4002), null)
  assert.equal(send({...idle, pitch: .41}, 4035)[4], .41)
})

test('trigger, weapon, steering, reversal and stopping do not queue behind the aim throttle', () => {
  const send = inputStream()
  const cases = [{}, {mx: 1}, {mx: -1}, {}, {mz: .5}, {mz: -.5}, {}, {weapon: 6}, {weapon: 1},
    {guard: 1}, {guard: 2}, {guard: 3}, {stow: true}, {fire: true, yaw: 1.23}, {}, {lock: true},
    {jump: true}, {dive: true}, {boost: true}, {ping: true}, {}]
  for (const [i, input] of cases.entries()) {
    const command = parseCommand(send(input, i))
    assert.equal(command.seq, i + 1)
    assert.equal(buttons(command), buttons(input))
    assert.equal(command.yaw, input.yaw ?? 0)
    assert.equal(command.weapon, input.weapon ?? 2)
  }
})

test('held movement refreshes before expiry and a dropped sender releases active actions', () => {
  const sender = inputStream(), server = controls({yaw: 0, pitch: 0})
  const input = {fire: true, mz: 1, guard: 1, lock: true, weapon: 9}
  let packets = 0
  for (let frame = 0; frame < 240; frame++) {
    const now = frame * 1000 / 60
    const message = sender(input, now)
    if (message && ++packets !== 12) server.receive(parseCommand(message), now)
    const held = server.sample(now)
    assert.equal(held.mz, 1)
    assert.equal(buttons(held), buttons(input))
  }
  assert.equal(packets, 40)
  const expired = server.sample(4500)
  assert.equal(expired.mz, 0)
  assert.equal(buttons(expired), 0)
})

test('an idle holster stays selected between heartbeats until the draw action', () => {
  const send = inputStream(), server = controls({yaw: 0, pitch: 0})
  const input = {stow: true, weapon: 5}
  server.receive(parseCommand(send(input, 0)), 0)
  assert(server.sample(1).stow)
  assert.equal(send(input, 2500), null)
  assert(server.sample(2500).stow)
  server.receive(parseCommand(send({...input, stow: false}, 2501)), 2501)
  assert.equal(server.sample(2502).stow, false)
})

test('a heartbeat and a turn in the same tick never delay a following tap', () => {
  const server = controls({yaw: 0, pitch: 0})
  const send = (seq, yaw, flags) => server.receive(parseCommand([seq, 0, 1, yaw, 0, flags, 2]), 100 + seq)
  send(1, 0, 0)
  server.sample(102)
  send(2, 0, 0)
  send(3, .1, 0)
  send(4, .2, 1)
  send(5, .21, 0)
  const trigger = server.sample(133)
  assert.equal(trigger.seq, 4)
  assert.equal(trigger.fire, true)
  assert.equal(trigger.yaw, .2)
  assert.equal(server.sample(166).fire, false)
})

test('continuous aim samples at the simulation rate across common monitor refresh rates', () => {
  for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
    const send = inputStream()
    const times = []
    for (let frame = 0; frame < hz * 3; frame++) {
      const ms = frame * 1000 / hz
      if (send({yaw: frame / 1000}, ms)) times.push(ms)
    }
    assert.equal(times.length, 90, hz + ' Hz monitor')
    for (let i = 1; i < times.length; i++) {
      assert(times[i] - times[i-1] <= 1000 * (tick + 1 / hz) + .001)
    }
  }
})
