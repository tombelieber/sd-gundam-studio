import assert from 'node:assert/strict'
import test from 'node:test'
import {banks, pilotState} from './input-state.mjs'
import {createMatch, join, step} from './sim.mjs'
import {buttons, controls, parseCommand, tick} from './network-wire.mjs'

function press(c, code) {
  assert.ok(c.key(code, true))
  assert.ok(c.key(code, false))
}

test('R cycles banks remembering last weapon, Q selects Full Burst ult, and direct 5 – 0 work', () => {
  const c = pilotState()
  assert.deepEqual(banks, [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 2, 4]])
  assert.equal(c.weapon, 2)
  press(c, 'KeyR')
  assert.equal(c.weapon, 5)
  press(c, 'Digit3')
  assert.equal(c.weapon, 7)
  press(c, 'KeyR')
  assert.equal(c.weapon, 9)
  press(c, 'Numpad2')
  assert.equal(c.weapon, 10)
  press(c, 'KeyR')
  assert.equal(c.weapon, 2)
  press(c, 'KeyR')
  assert.equal(c.weapon, 7)
  press(c, 'KeyQ')
  assert.equal(c.weapon, 4)
  for (const n of [5, 7, 0, 9, 6, 8]) {
    press(c, 'Digit' + n)
    assert.equal(c.weapon, n || 10)
    assert.equal(c.bank, n === 0 || n === 9 ? 2 : 1)
  }
  press(c, 'Numpad0')
  assert.equal(c.sample(.04).weapon, 10)
})

test('weapon wheel wraps in both directions and R advances to the next bank', () => {
  const c = pilotState()
  c.weapon = 10
  for (let i = 1; i <= 10; i++) {
    c.cycleWeapon(1)
    assert.equal(c.weapon, i)
  }
  press(c, 'Digit3')
  assert.deepEqual([c.bank, c.weapon], [2, 2])
  c.cycleWeapon(-1)
  assert.deepEqual([c.bank, c.weapon], [0, 1])
  press(c, 'KeyR')
  assert.deepEqual([c.bank, c.weapon], [1, 8])
  press(c, 'KeyR')
  assert.deepEqual([c.bank, c.weapon], [2, 2])
  press(c, 'KeyR')
  c.cycleWeapon(-1)
  assert.deepEqual([c.bank, c.weapon], [2, 10])
})

test('F toggles dual passive beam shields ON/OFF without blocking weapons, E holds instant dual front-block', () => {
  const shields = []
  let consoles = 0
  const c = pilotState({onShield: m => shields.push(m), onConsole: () => consoles++})
  press(c, 'Digit6')
  press(c, 'KeyX')
  assert.equal(c.sample(.04).stow, true)
  // F toggles dual passive outer beam shields OFF/ON (default ON in Combat 2.0) without triggering active front block or blocking weapons
  assert.equal(c.passiveShield, 3)
  press(c, 'KeyF')
  assert.equal(c.passiveShield, 0)
  assert.equal(c.sample(.04).guard, 0)
  press(c, 'KeyF')
  assert.equal(c.passiveShield, 3)
  assert.deepEqual(shields, [0, 3])
  // E holds instant full-front block (guard = 3, Overwatch V-style quick block interrupting weapons)
  c.key('KeyE', true)
  let a = c.sample(.04)
  assert.equal(a.guard, 3)
  assert.equal(a.stow, false)
  c.action('mouse0', 'fire', true)
  a = c.sample(.04)
  assert.deepEqual([a.guard, a.weapon, a.fire], [3, 6, true])
  // KeyG cycles PC cover stance cleanly without interfering with guard/weapons
  assert.equal(c.key('KeyG', true), true)
  c.action('mouse0', 'fire', false)
  c.key('KeyE', false)
  a = c.sample(.04)
  assert.deepEqual([a.guard, a.weapon, a.fire], [0, 6, false])
  press(c, 'KeyZ')
  assert.equal(consoles, 1)
  press(c, 'KeyX')
  c.action('mouse0', 'fire', true)
  assert.equal(c.sample(.04).stow, false)
  c.reset()
  c.stow = true
  assert.equal(c.sample(.04).stow, true)
  c.reset()
  a = c.sample(.04)
  assert.deepEqual([a.guard, a.stow, a.fire], [0, false, false])
})

test('dive keys release independently of movement and do not persist after a reset', () => {
  const c = pilotState()
  c.key('ControlLeft', true)
  c.key('KeyW', true, 50)
  c.key('KeyA', true, 65)
  const a = c.sample(.04)
  assert.deepEqual([a.mx, a.mz, a.dive], [-1, 1, true])
  c.key('ControlRight', true)
  c.key('ControlLeft', false)
  assert.ok(c.sample(.04).dive)
  c.key('ControlRight', false)
  assert.equal(c.sample(.04).dive, false)
  c.key('ControlRight', true)
  c.reset()
  assert.equal(c.sample(.04).dive, false)
})

test('gamepad bank, stow, cover and lens chords never also swap or select a slot', () => {
  const notices = []
  const c = pilotState({
    onCycle: () => notices.push('cockpit'), onLens: () => notices.push('lens'),
    onCover: kind => notices.push(kind)
  })
  const pad = (...held) => c.sample(.05, {
    axes: [0, 0, 0, 0],
    buttons: Array.from({length: 16}, (_, i) => ({pressed: held.includes(i)}))
  })
  pad(2)
  pad(2, 12)
  pad(2, 12)
  pad(12)
  pad()
  assert.deepEqual([c.bank, c.weapon], [1, 5])
  pad(15)
  assert.equal(c.weapon, 7)
  pad()
  pad(2)
  assert.equal(pad().weapon, 5)
  pad(2, 13)
  assert.equal(pad().stow, true)
  pad(2, 14)
  pad()
  pad(2, 15)
  pad()
  pad(3)
  assert.deepEqual(notices, [1, 'lens', 'cockpit'])
  const defended = pad(10, 7)
  assert.deepEqual([defended.guard, defended.stow, defended.fire], [1, false, true])
  pad(2)
  const unplugged = c.sample(.05, null)
  assert.deepEqual([unplugged.weapon, unplugged.guard, unplugged.fire], [5, 0, false])
})

test('camera and external lens have distinct callbacks and do not leak after key repeat', () => {
  const notices = []
  const c = pilotState({onCycle: () => notices.push('cockpit'), onLens: () => notices.push('external')})
  c.key('KeyV', true)
  c.key('KeyV', true)
  c.key('KeyV', false)
  press(c, 'KeyB')
  press(c, 'KeyB')
  press(c, 'KeyV')
  assert.deepEqual(notices, ['cockpit', 'external', 'external', 'cockpit'])
})

test('a quick holster after releasing a defense survives the final buffered frame', () => {
  for (const trigger of ['guard', 'fire']) {
    const c = pilotState()
    c.action('button', trigger, true)
    c.action('button', trigger, false)
    press(c, 'KeyX')
    const held = c.sample(1 / 120)
    assert.ok(held[trigger])
    assert.equal(held.stow, false)
    const after = c.sample(.04)
    assert.equal(after.stow, true)
    assert.ok(!after[trigger])
  }
})

test('keyboard front-block suppresses weapons and restores the selected bank when released', () => {
  for (const side of [3, 1, 2]) {
    const match = createMatch(undefined, .42)
    const p = join(match, 0, 0, 'Pilot')
    p.invuln = 0
    const c = pilotState(), receiver = controls(p)
    let seq = 0
    function frame() {
      const a = c.sample(tick)
      const packet = [++seq, a.mx, a.mz, a.yaw, a.pitch, buttons(a), a.weapon]
      const now = 1000 * seq * tick
      assert.ok(receiver.receive(parseCommand(packet), now))
      step(match, [receiver.sample(now)], tick)
    }
    press(c, 'KeyR')
    press(c, 'Digit3')
    press(c, 'KeyX')
    frame()
    assert.deepEqual([p.weapon, p.stow], [7, true])
    while (c.cover !== side) {
      c.action('pad14', 'cover', true)
      c.action('pad14', 'cover', false)
    }
    c.key('KeyE', true)
    c.action('mouse0', 'fire', true)
    frame()
    assert.deepEqual([p.guard, p.stow], [side, false])
    const shots = match.events.filter(event => event.id === p.id && event.type === 'shot')
    assert.deepEqual(shots.map(shot => shot.weapon), side === 3 ? [] : [8 + side])
    c.action('mouse0', 'fire', false)
    c.key('KeyE', false)
    frame()
    frame()
    assert.deepEqual([p.guard, p.weapon, c.bank], [0, 7, 1])
  }
})

test('system modifiers release keyboard-only controls and OS autorepeat cannot reactivate them', () => {
  const c = pilotState()
  c.key('KeyW', true, 10)
  c.key('ControlLeft', true, 14)
  c.key('KeyE', true, 15)
  c.action('mouse0', 'fire', true)
  c.action('touch-lock', 'lock', true)
  assert.ok(c.controlDown)
  assert.equal(c.sample(.04).guard, 3)
  c.releaseKeys()
  assert.equal(c.controlDown, false)
  c.key('KeyW', true, 50, true)
  c.key('KeyE', true, 51, true)
  c.key('KeyX', true, 52, true)
  const after = c.sample(.04)
  assert.deepEqual([after.mz, after.guard, after.dive, after.stow, after.lock, after.fire], [0, 0, false, false, true, true])
  c.key('KeyW', true, 100)
  assert.equal(c.sample(.04).boost, false)
  c.reset()
  c.key('KeyX', true, 110, true)
  assert.equal(c.sample(.04).stow, false)
})
