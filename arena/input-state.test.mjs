import assert from 'node:assert/strict'
import test from 'node:test'
import {pilotState, stick} from './input-state.mjs'
import {createMatch, step, join} from './sim.mjs'

test('a lateral double tap survives a release between physics ticks without rotating forward', () => {
  const c = pilotState()
  c.key('KeyA', true, 100)
  c.key('KeyA', false, 160)
  c.key('KeyA', true, 243)
  c.key('KeyA', false, 258)
  const match = createMatch(undefined, .42)
  const me = join(match, 0, 0, 'Red')
  for (let n = 0; n < 18; n++) {
    const command = c.sample(1 / 120)
    if (n % 4 === 3) step(match, [command])
  }
  assert.ok(me.x < -3)
  assert.equal(me.z, 53)
  assert.equal(match.events.filter(e => e.type === 'dash' && e.id === 0).length, 1)
  assert.equal(c.sample(.05).boost, false)
})

test('keyboard autorepeat and delayed taps do not boost; lock + fire combine and release independently', () => {
  const c = pilotState()
  c.key('KeyW', true, 0)
  c.key('KeyW', true, 85)
  c.key('KeyW', false, 100)
  c.key('KeyW', true, 320)
  c.action('right', 'lock', true)
  c.action('left', 'fire', true)
  const a = c.sample(.016)
  assert.ok(a.lock && a.fire && !a.boost)
  assert.equal(a.mz, 1)
  c.action('left', 'fire', false)
  const b = c.sample(.05)
  assert.ok(!b.fire && b.lock)
  c.reset()
  const idle = c.sample(.016)
  assert.ok(!idle.lock && !idle.fire && idle.mz === 0)
})

test('short fire and double jump inputs reach a 30 Hz game at common render rates', () => {
  for (const rate of [30, 60, 90, 120, 144, 240]) {
    const c = pilotState()
    const match = createMatch('flight')
    c.key('Space', true, 0)
    c.key('Space', false, 1)
    c.action('trigger', 'fire', true)
    c.action('trigger', 'fire', false)
    c.key('Space', true, 2)
    c.key('Space', false, 3)
    let last = false, jumps = 0, accumulator = 0
    for (let i = 0; i < rate / 2; i++) {
      const command = c.sample(1 / rate)
      accumulator += 30 / rate
      if (accumulator < 1) continue
      accumulator -= 1
      if (!last && command.jump) jumps++
      last = command.jump
      step(match, [command])
    }
    assert.equal(jumps, 2, String(rate))
    assert.equal(match.events.filter(e => e.type === 'shot').length, 1)
  }
})

test('gamepad sticks use radial deadzone, shoulder actions are edges and release on disconnect', () => {
  const c = pilotState()
  assert.deepEqual(stick(.04, -.09), [0, 0])
  assert.ok(Math.abs(Math.hypot(...stick(1, 1)) - 1) < 1e-6)
  const pad = {axes: [.7, -.8, .7, -.25], buttons: Array.from({length: 16}, (_, i) => ({pressed: i >= 4 && i <= 7}))}
  let a = c.sample(.016, pad)
  assert.ok(a.mx > 0 && a.mz > 0 && a.yaw > 0 && a.pitch > 0)
  assert.ok(a.boost && a.fire && a.lock)
  a = c.sample(.04, pad)
  assert.equal(a.weapon, 3)
  const b = c.sample(.04, null)
  assert.ok(!b.boost && !b.fire && !b.lock)
  assert.equal(b.mx, 0)
})

test('slot swap, wheel wrap and ping only emit once per press', () => {
  const scores = []
  let pings = 0
  const c = pilotState({onScore: show => scores.push(show), onPing: () => pings++})
  c.key('Digit0', true)
  c.key('Digit0', false)
  c.cycleWeapon(1)
  assert.equal(c.weapon, 1)
  c.key('KeyR', true)
  assert.equal(c.weapon, 10)
  c.key('KeyT', true)
  assert.equal(c.sample(.01).ping, true)
  c.key('KeyT', true)
  assert.equal(c.sample(.01).ping, true)
  assert.equal(c.sample(.04).ping, false)
  c.key('KeyT', false)
  assert.equal(pings, 1)
  c.key('Tab', true)
  c.action('touch', 'score', true)
  c.key('Tab', false)
  c.reset()
  assert.deepEqual(scores, [true, false])
})

test('camera clamping, yaw wrap and configurable mouse sensitivity', () => {
  const c = pilotState()
  c.align(4 * Math.PI, 0)
  c.sensitivity = .5
  c.turn(.2, 73)
  const a = c.sample(.01)
  assert.equal(a.yaw, .1)
  assert.ok(a.pitch > 1.5 && a.pitch < Math.PI / 2)
})

test('a held touch lock survives gamepad and mouse release but never carries across reset', () => {
  const c = pilotState()
  c.action('touch', 'lock', true)
  c.action('mouse2', 'lock', true)
  c.action('mouse2', 'lock', false)
  c.action('touch-shot', 'fire', true)
  c.key('ShiftLeft', true)
  c.key('KeyD', true, 29)
  c.key('KeyD', false, 37)
  assert.ok(c.sample(.01).lock)
  c.reset()
  c.key('KeyD', true, 86)
  const idle = c.sample(.05)
  assert.ok(!idle.fire && !idle.lock && !idle.boost)
  assert.equal(idle.mx, 1)
})

test('touch movement and boost reach the free-flight simulation in camera space', () => {
  const c = pilotState()
  c.align(Math.PI / 2, .3)
  c.move(0, 1)
  c.action('overdrive', 'boost', true)
  const match = createMatch('flight')
  for (let i = 0; i < 30; i++) step(match, [c.sample(1 / 30)])
  const p = match.players[0]
  assert.ok(p.x > 35 && p.y > 12)
  assert.ok(Math.abs(p.z - 53) < .001)
  assert.equal(p.boost, 100)
})
