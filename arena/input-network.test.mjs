import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pilotState} from './input-state.mjs'
import {inputStream} from './network-input.mjs'
import {buttons, controls, parseCommand, tick} from './network-wire.mjs'
import {createMatch, join, step} from './sim.mjs'

function rig(pollPad) {
  const send = inputStream(), server = controls({yaw: 0, pitch: 0}), packets = []
  let now = 0
  function transmit(command) {
    const packet = send(command, now)
    if (!packet) return
    const received = parseCommand(packet)
    assert(server.receive(received, now))
    packets.push(received)
  }
  const state = pilotState({onIntent: transmit, pollPad})
  return {
    state, packets, at(ms) { now = ms },
    frame(dt, pad) {
      const command = state.sample(dt, pad)
      transmit(command)
      return command
    },
    step(ms) { return server.sample(ms) }
  }
}

test('a sub-frame tap is sent at the event and local tap buffering never replays it', () => {
  for (const hz of [20, 24, 30, 60, 75, 90, 120, 144, 165, 240]) {
    for (const name of ['fire', 'jump', 'boost', 'dive', 'guard', 'ping']) {
      const r = rig()
      r.frame(1 / hz)
      r.at(1)
      r.state.action('touch7', name, true)
      assert(r.packets.at(-1)[name])
      r.at(3)
      r.state.action('touch7', name, false)
      assert(!r.packets.at(-1)[name])
      for (let i = 1; i <= hz / 2; i++) {
        r.at(i * 1000 / hz)
        const local = r.frame(1 / hz)
        if (i === 1) assert(local[name])
      }
      assert.deepEqual(r.packets.map(p => !!p[name]), [false, true, false], hz + ' Hz ' + name)
      assert(r.step(33)[name])
      assert(!r.step(66)[name])
    }
  }
})

test('two jumps inside one render arrive in order and a double-tap dash retains its axis', () => {
  const r = rig()
  for (let i = 0; i < 4; i++) r.state.key('Space', i % 2 === 0, i)
  for (let i = 0; i < 4; i++) {
    assert.equal(r.frame(.05).jump, i % 2 === 0)
    assert.equal(r.step(i * 33).jump, i % 2 === 0)
  }
  r.at(140)
  for (let i = 0; i < 4; i++) r.state.key('KeyA', i % 2 === 0, 140 + i)
  const dash = r.step(166)
  assert.deepEqual([dash.mx, dash.mz, dash.boost], [-1, 0, true])
  assert(!r.step(200).boost)
  assert(r.frame(.05).boost)
  assert(!r.step(233).boost)
})

test('guard then fire before a tick performs one counter on single-arm cover (1/2) and auto-cancels full guard (3) on fire', () => {
  for (const side of [3, 1, 2]) {
    const r = rig(), state = createMatch('relay')
    const p = join(state, 0, 0, 'Ace')
    p.invuln = 0
    r.state.align(p.yaw, p.pitch)
    r.state.stow = true
    while (r.state.cover !== side) {
      r.state.action('pad14', 'cover', true)
      r.state.action('pad14', 'cover', false)
    }
    r.frame(.01)
    step(state, [r.step(0)], tick)
    assert(p.stow)
    r.at(5)
    r.state.key('KeyE', true)
    r.state.key('KeyE', false)
    r.state.action('mouse0', 'fire', true)
    r.at(7)
    r.state.action('mouse0', 'fire', false)
    if (side !== 3) {
      r.state.key('KeyE', true)
      r.state.key('KeyE', false)
    }
    const first = r.step(33)
    if (side === 3) {
      assert.deepEqual([first.guard, first.fire, first.stow], [3, false, false])
      const second = r.step(66)
      assert.deepEqual([second.guard, second.fire, second.stow], [0, true, false])
      assert.equal(buttons(r.step(99)), 32768)
    } else {
      assert.deepEqual([first.guard, first.fire, first.stow], [side, true, false])
      step(state, [first], tick)
      const attacks = state.events.filter(e => e.id === 0 && e.type === 'shot')
      assert.deepEqual(attacks.map(e => e.weapon), [8 + side])
      assert.equal(buttons(r.step(66)), 32768)
      const local = r.frame(.01)
      assert(local.guard === side && local.fire)
      assert.equal(buttons(r.step(99)), 32768)
    }
  }
})

test('live movement freshens pad axes without rotating the camera or splitting a gamepad chord', () => {
  const pad = {axes: [0, 0, 1, 0], buttons: Array.from({length: 16}, () => ({pressed: false}))}
  const r = rig(() => pad)
  const yaw = r.frame(.01, pad).yaw
  pad.axes[0] = 1
  pad.axes[1] = -1
  r.state.key('KeyW', true, 0)
  const edge = r.packets.at(-1)
  assert.equal(edge.yaw, yaw)
  assert(edge.mx > .7 && edge.mz === 1)
  r.state.key('KeyW', false, 1)
  pad.buttons[7].pressed = pad.buttons[10].pressed = pad.buttons[11].pressed = true
  const count = r.packets.length
  r.frame(.01, pad)
  assert.equal(r.packets.length, count + 1)
  const held = r.packets.at(-1)
  assert(held.fire && held.guard === 3 && held.ping)
  r.frame(.01, pad)
  assert(!r.packets.at(-1).ping)
  r.frame(.01, null)
  assert.equal(buttons(r.packets.at(-1)), 32768)
})

test('source release, system modifiers, wheel, and touch overdrive keep one coherent held state', () => {
  const r = rig()
  r.state.action('mouse0', 'fire', true)
  r.state.action('touch', 'fire', true)
  r.state.action('mouse0', 'fire', false)
  assert.equal(r.packets.length, 1)
  r.state.key('KeyW', true, 10)
  r.state.key('ControlLeft', true, 20)
  r.state.key('KeyE', true, 25)
  assert.equal(r.packets.at(-1).guard, 3)
  const before = r.packets.length
  r.state.releaseKeys()
  r.state.key('KeyE', true, 45, true)
  assert.equal(r.packets.length, before + 1)
  assert.equal(buttons(r.packets.at(-1)), 32769)
  r.state.cycleWeapon(1)
  assert.equal(r.packets.at(-1).weapon, 2)
  assert.equal(r.packets.at(-1).mobilityMode, 1)
  r.state.action('touch', 'fire', false)
  r.state.key('KeyX', true)
  assert(r.packets.at(-1).stow)
  assert(r.frame(.01).fire)
  assert(r.packets.at(-1).stow)
  const count = r.packets.length
  r.state.move(-1, 0, true)
  r.state.move(0, 0, false)
  assert.deepEqual(r.packets.slice(count).map(p => [p.mx, p.boost]), [[-1, true], [0, false]])
})
