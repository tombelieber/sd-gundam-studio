import assert from 'node:assert/strict'
import {test} from 'node:test'
import {inputStream} from './network-input.mjs'
import {shotClock, shotReceipts} from './network-receipts.mjs'
import {buttons, controls, parseCommand, tick} from './network-wire.mjs'
import {createMatch, step} from './sim.mjs'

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

const wireCommand = (seq, value = {}) =>
  parseCommand([seq, value.mx ?? 0, value.mz ?? 0, value.yaw ?? 0, value.pitch ?? 0, buttons(value), value.weapon ?? 2])

test('same-tick release-to-press and press-to-release on distinct controls coalesce without extra tick delay', () => {
  for (const held of [{guard: 3}, {guard: 1}, {boost: true}, {lock: true}, {jump: true}, {dive: true}]) {
    const server = controls({yaw: 0, pitch: 0})
    assert.equal(server.receive(wireCommand(1, held), 100), true)
    assert.equal(server.sample(105).seq, 1)
    assert.equal(server.receive(wireCommand(2, {}), 110), true)
    assert.equal(server.receive(wireCommand(3, {fire: true, yaw: .4}), 118), true)
    const next = server.sample(138)
    assert.equal(next.seq, 3)
    assert.equal(next.fire, true)
    assert.equal(next.yaw, .4)
    assert.equal(buttons(next), buttons({fire: true}))
  }

  // Overlapping press-then-release: hold boost, press jump, release boost in one tick.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {boost: true}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {boost: true, jump: true}), 110)
    server.receive(wireCommand(3, {jump: true}), 118)
    const next = server.sample(138)
    assert.equal(next.seq, 3)
    assert.equal(next.boost, false)
    assert.equal(next.jump, true)
  }

  // Peek-shot-guard inside one tick: drop shield + fire on tick 1, release fire + raise shield on tick 2.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {guard: 3}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {}), 110)
    server.receive(wireCommand(3, {fire: true}), 114)
    server.receive(wireCommand(4, {}), 118)
    server.receive(wireCommand(5, {guard: 3}), 122)
    const shot = server.sample(138)
    assert.equal(shot.seq, 3)
    assert.equal(shot.fire, true)
    assert.equal(shot.guard, 0)
    const defend = server.sample(171)
    assert.equal(defend.seq, 5)
    assert.equal(defend.fire, false)
    assert.equal(defend.guard, 3)
  }

  // Quick dash tap into shot in one tick: dash on tick 1, release + fire on tick 2.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {boost: true, mx: -1}), 110)
    server.receive(wireCommand(2, {}), 115)
    server.receive(wireCommand(3, {fire: true}), 120)
    const dash = server.sample(138)
    assert.equal(dash.seq, 1)
    assert.equal(dash.boost, true)
    assert.equal(dash.mx, -1)
    const shot = server.sample(171)
    assert.equal(shot.seq, 3)
    assert.equal(shot.boost, false)
    assert.equal(shot.fire, true)
  }
})

test('control coalescing preserves pending shots, stows, pings, guard stances and all button bounces', () => {
  // Never rewrite a pending fire edge with a later guard, lock, weapon swap or release.
  for (const follow of [{fire: true, guard: 1}, {fire: true, lock: true}, {fire: true, weapon: 5}, {}]) {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {fire: true, weapon: 2}), 100)
    server.receive(wireCommand(2, follow), 105)
    const first = server.sample(110)
    assert.equal(first.seq, 1)
    assert.equal(first.fire, true)
    assert.equal(first.weapon, 2)
    assert.equal(first.guard, 0)
    assert.equal(first.lock, false)
    assert.equal(server.sample(143).seq, 2)
  }

  // Every boolean control preserves both 0->1->0 and 1->0->1 sub-tick bounces.
  for (const key of ['fire', 'lock', 'jump', 'boost', 'dive', 'ping', 'stow']) {
    let server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {[key]: true}), 100)
    server.receive(wireCommand(2, {}), 105)
    assert.equal(server.sample(110)[key], true, key + ' 0->1->0 press')
    assert.equal(server.sample(143)[key], false, key + ' 0->1->0 release')

    server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {[key]: true}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {}), 110)
    server.receive(wireCommand(3, {[key]: true}), 115)
    assert.equal(server.sample(120)[key], false, key + ' 1->0->1 release')
    assert.equal(server.sample(153)[key], true, key + ' 1->0->1 re-press')
  }

  // Multi-step guard stance changes never skip an intermediate guard mode.
  for (const [start, mid, end] of [[0, 1, 0], [1, 0, 1], [1, 0, 2], [0, 1, 3], [3, 1, 0], [1, 2, 3]]) {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {guard: start}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {guard: mid}), 110)
    server.receive(wireCommand(3, {guard: end}), 115)
    assert.equal(server.sample(120).guard, mid, `${start}->${mid}->${end} mid`)
    assert.equal(server.sample(153).guard, end, `${start}->${mid}->${end} end`)
  }

  // A re-press after a prior coalesced release still preserves its own release edge.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {boost: true}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {}), 110)
    server.receive(wireCommand(3, {jump: true}), 114)
    server.receive(wireCommand(4, {boost: true, jump: true}), 118)
    const first = server.sample(138)
    assert.equal(first.seq, 3)
    assert.equal(first.boost, false)
    assert.equal(first.jump, true)
    const second = server.sample(171)
    assert.equal(second.seq, 4)
    assert.equal(second.boost, true)
    assert.equal(second.jump, true)
  }

  // A pending ping keeps its lock target if lock releases in the same tick.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {lock: true}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {lock: true, ping: true}), 110)
    server.receive(wireCommand(3, {ping: true}), 115)
    const first = server.sample(138)
    assert.equal(first.seq, 2)
    assert.equal(first.lock, true)
    assert.equal(first.ping, true)
    const second = server.sample(171)
    assert.equal(second.seq, 3)
    assert.equal(second.lock, false)
  }

  // Existing chords (stow -> guard -> guard+fire, and guard+fire -> guard -> release) still coalesce.
  {
    const server = controls({yaw: 0, pitch: 0})
    server.receive(wireCommand(1, {stow: true}), 100)
    server.sample(105)
    server.receive(wireCommand(2, {guard: 1}), 110)
    server.receive(wireCommand(3, {guard: 1, fire: true}), 115)
    const shot = server.sample(138)
    assert.equal(shot.seq, 3)
    assert.equal(shot.stow, false)
    assert.equal(shot.guard, 1)
    assert.equal(shot.fire, true)
    server.receive(wireCommand(4, {guard: 1}), 142)
    server.receive(wireCommand(5, {}), 146)
    const release = server.sample(171)
    assert.equal(release.seq, 5)
    assert.equal(release.guard, 0)
    assert.equal(release.fire, false)
  }
})

test('releasing shield, boost or lock then firing inside one tick shoots on the first server tick with verified receipt', () => {
  for (const held of [{guard: 3, weapon: 2}, {boost: true, weapon: 2}, {lock: true, weapon: 7}]) {
    const state = createMatch('flight')
    const sender = inputStream()
    const queue = controls(state.players[0])
    const receipts = shotReceipts()
    const clock = shotClock()
    let packets = 0

    function send(input, now) {
      const msg = sender(input, now)
      assert.ok(msg)
      packets++
      clock.send(msg, now)
      const cmd = parseCommand(msg)
      receipts.note(cmd)
      assert.equal(queue.receive(cmd, now), true)
      return cmd.seq
    }

    send(held, 0)
    const tick0 = queue.sample(33)
    step(state, [tick0], tick)
    receipts.sample(tick0, state, 0, 0)
    assert.equal(receipts.tail(), '')

    send({weapon: 2}, 40)
    const fireSeq = send({fire: true, weapon: 2}, 46)
    assert.equal(packets, 3)

    state.events.length = 0
    const tick1 = queue.sample(66)
    const start = state.events.length
    step(state, [tick1], tick)
    receipts.sample(tick1, state, 0, start)
    const marks = JSON.parse('[0' + receipts.tail() + ']')[1]
    const shotMs = clock.frame(state, 0, tick1.seq, marks, 106)

    assert.equal(tick1.seq, fireSeq)
    assert.equal(state.players[0].guard, 0)
    assert.deepEqual(marks, [fireSeq])
    assert.equal(shotMs, 60)
    const shot = state.events.find(e => e.type === 'shot')
    assert.ok(shot)
    assert.equal(shot.weapon, 2)
    assert.equal(shot.fireSeq, fireSeq)
  }
})
