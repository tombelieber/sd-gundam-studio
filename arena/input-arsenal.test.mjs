import assert from 'node:assert/strict'
import test from 'node:test'
import {banks, pilotState} from './input-state.mjs'
import {createMatch, join, step} from './sim.mjs'
import {buttons, controls, parseCommand, tick} from './network-wire.mjs'

function press(c, code) {
  assert.ok(c.key(code, true))
  assert.ok(c.key(code, false))
}

test('R toggles 3+3 banks (Heavy <-> Wings of Light), Q instant-casts Ult, F instant-casts Skill, re-tapping 2/3 toggles weapon modes', () => {
  const bankChanges = []
  const dragoons = []
  const twins = []
  const c = pilotState({
    onBank: m => bankChanges.push(m),
    onDragoon: m => dragoons.push(m),
    onTwinMode: m => twins.push(m)
  })
  assert.deepEqual(banks, [[8, 5, 6], [1, 2, 7]])
  assert.equal(c.weapon, 5)
  assert.equal(c.bank, 0)
  assert.equal(c.mobilityMode, 0)
  // Select DRAGOON (3), then re-tap 3 to toggle Follow Fire <-> Swarm 8x
  press(c, 'Digit3')
  assert.equal(c.weapon, 6)
  assert.equal(c.dragoonMode, 0)
  press(c, 'Digit3')
  assert.equal(c.dragoonMode, 1)
  press(c, 'Digit3')
  assert.equal(c.dragoonMode, 0)
  assert.deepEqual(dragoons, [1, 0])
  // Return to w5 before toggling banks
  press(c, 'Digit2')
  // R toggles Bank 0 -> Bank 1 (default slot w2 Twin Rifles)
  press(c, 'KeyR')
  assert.equal(c.bank, 1)
  assert.equal(c.mobilityMode, 1)
  assert.equal(c.weapon, 2)
  // Re-tap 2 on Bank 1 toggles Rapid Fire <-> Twin Salvo
  assert.equal(c.twinSalvoMode, 0)
  press(c, 'Digit2')
  assert.equal(c.twinSalvoMode, 1)
  assert.equal(c.sample(.04).twinSalvoMode, true)
  press(c, 'Digit2')
  assert.equal(c.twinSalvoMode, 0)
  assert.deepEqual(twins, [1, 0])
  // 1-3 select active bank slots
  press(c, 'Digit3')
  assert.equal(c.weapon, 7)
  // R toggles back to Bank 0 remembering w5
  press(c, 'KeyR')
  assert.equal(c.bank, 0)
  assert.equal(c.weapon, 5)
  // 4-6 select opposite bank slots directly (from Bank 0 -> Bank 1 [1, 2, 7])
  press(c, 'Digit4')
  assert.deepEqual([c.bank, c.weapon], [1, 1])
  press(c, 'Numpad5')
  assert.deepEqual([c.bank, c.weapon], [0, 5])
  press(c, 'Digit6')
  assert.deepEqual([c.bank, c.weapon], [1, 7])
  // Q instant-casts Ult WITHOUT overwriting equipped weapon
  c.key('KeyQ', true)
  let snap = c.sample(.04)
  assert.equal(snap.castUlt, true)
  assert.equal(snap.weapon, 7)
  c.key('KeyQ', false)
  // F instant-casts Role Skill WITHOUT overwriting equipped weapon
  c.key('KeyF', true)
  snap = c.sample(.04)
  assert.equal(snap.castSkill, true)
  assert.equal(snap.weapon, 7)
  c.key('KeyF', false)
  assert.ok(bankChanges.length >= 4)
})

test('weapon wheel toggles Bank 0 <-> Bank 1 and R advances to the opposite bank', () => {
  const c = pilotState()
  assert.deepEqual([c.bank, c.weapon], [0, 5])
  c.cycleWeapon(1)
  assert.deepEqual([c.bank, c.weapon], [1, 2])
  c.cycleWeapon(-1)
  assert.deepEqual([c.bank, c.weapon], [0, 5])
  press(c, 'Digit1')
  assert.deepEqual([c.bank, c.weapon], [0, 8])
  press(c, 'KeyR')
  assert.deepEqual([c.bank, c.weapon], [1, 2])
  press(c, 'Digit1')
  assert.deepEqual([c.bank, c.weapon], [1, 1])
  press(c, 'KeyR')
  assert.deepEqual([c.bank, c.weapon], [0, 8])
})

test('G toggles passive beam shields ON/OFF, E tap-toggles active front guard while freeing D strafe and auto-cancels on LMB/Shift/double-tap', () => {
  const shields = []
  let consoles = 0
  const c = pilotState({onShield: m => shields.push(m), onConsole: () => consoles++})
  press(c, 'Digit3')
  assert.equal(c.weapon, 6)
  press(c, 'KeyX')
  assert.equal(c.sample(.04).stow, true)
  // G toggles dual passive outer beam shields OFF/ON (default ON) without triggering active front block
  assert.equal(c.passiveShield, 3)
  press(c, 'KeyG')
  assert.equal(c.passiveShield, 0)
  assert.equal(c.sample(.04).guard, 0)
  press(c, 'KeyG')
  assert.equal(c.passiveShield, 3)
  assert.deepEqual(shields, [0, 3])
  // Tap E toggles full-front guard ON and stays ON after KeyE keyup so index finger can strafe D freely!
  press(c, 'KeyE')
  c.key('KeyD', true, 10)
  let a = c.sample(.04)
  assert.equal(a.guard, 3)
  assert.equal(a.mx, 1)
  assert.equal(a.stow, false)
  c.key('KeyD', false, 20)
  // Second tap E toggles guard OFF cleanly
  press(c, 'KeyE')
  assert.equal(c.sample(.04).guard, 0)
  // Clicking LMB fire while full-front guard is toggled ON immediately drops guard and fires!
  press(c, 'KeyE')
  assert.equal(c.sample(.04).guard, 3)
  c.action('mouse0', 'fire', true)
  a = c.sample(.04)
  assert.deepEqual([a.guard, a.weapon, a.fire], [0, 6, true])
  c.action('mouse0', 'fire', false)
  // Pressing Shift boost or double-tap dash also auto-cancels toggled guard
  press(c, 'KeyE')
  assert.equal(c.sample(.04).guard, 3)
  c.key('ShiftLeft', true, 50)
  assert.equal(c.sample(.04).guard, 0)
  c.key('ShiftLeft', false, 60)
  press(c, 'KeyE')
  assert.equal(c.sample(.04).guard, 3)
  c.key('KeyD', true, 100)
  c.key('KeyD', false, 120)
  c.key('KeyD', true, 180)
  assert.equal(c.sample(.04).guard, 0)
  c.key('KeyD', false, 200)
  // KeyU cycles PC cover stance cleanly without interfering with guard/weapons
  assert.equal(c.key('KeyU', true), true)
  c.key('KeyU', false)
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
  assert.deepEqual([c.bank, c.weapon], [0, 5])
  pad(15)
  assert.equal(c.weapon, 6)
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

test('keyboard E toggle front-block persists until re-tapped or cancelled on LMB (side 3), while single-arm cover (1/2) allows counter rifles', () => {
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
    press(c, 'KeyE')
    frame()
    assert.deepEqual([p.guard, p.stow], [side, false])
    c.action('mouse0', 'fire', true)
    frame()
    if (side === 3) {
      // Full-front toggle auto-cancels on LMB so pilot immediately fires equipped weapon.
      assert.equal(p.guard, 0)
      assert.equal(p.weapon, 7)
    } else {
      assert.deepEqual([p.guard, p.stow], [side, false])
      const shots = match.events.filter(event => event.id === p.id && event.type === 'shot')
      assert.deepEqual(shots.map(shot => shot.weapon), [8 + side])
      c.action('mouse0', 'fire', false)
      press(c, 'KeyE')
    }
    c.action('mouse0', 'fire', false)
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
  c.action('touch-lock', 'lock', true)
  assert.ok(c.controlDown)
  assert.equal(c.sample(.04).guard, 3)
  c.action('mouse0', 'fire', true)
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
