const clamp = x => Math.min(1, Math.max(-1, x))
const directions = {
  KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]
}
export const banks = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 2, 4]]
const keys = {
  ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'jump', KeyC: 'comm',
  Tab: 'score', Escape: 'menu', KeyV: 'cycle', KeyT: 'ping', KeyR: 'bank',
  ControlLeft: 'dive', ControlRight: 'dive', KeyQ: 'ult', KeyB: 'lens',
  KeyE: 'guard', KeyF: 'shield', KeyG: 'cover', KeyX: 'stow', KeyZ: 'console',
  KeyU: 'dragoon', Enter: 'chat', NumpadEnter: 'chat'
}
for (let n = 0; n <= 9; n++) keys['Digit' + n] = keys['Numpad' + n] = n || 10
const padActions = ['jump', 'dive', null, 'cycle', 'boost', 'next', 'lock', 'fire',
  'score', 'menu', 'guard', 'ping', 2, 4, 1, 3]
const padChord = ['bank', 'stow', 'cover', 'lens']
const held = button => !!button?.pressed || button?.value > .35

// Radial dead zone leaves diagonals and slow thumb motions intact.
export function stick(x = 0, y = 0, dead = .13) {
  const length = Math.hypot(x, y)
  if (length <= dead || !Number.isFinite(length)) return [0, 0]
  const scale = Math.min(1, (length - dead) / (1 - dead)) / length
  return [x * scale, y * scale]
}

// Retain brief trigger edges until a fixed 30 Hz simulation can see them.
// A quick second jump needs a release sample even on a 144 Hz display.
function trigger() {
  const held = new Set(), pending = []
  let active = false, age = Infinity
  return {
    get held() { return !!held.size },
    set(source, down) {
      const before = held.size > 0
      if (down) held.add(source)
      else held.delete(source)
      if (before === !!held.size) return
      if (pending.length >= 4) pending.splice(0, 2)
      pending.push(!before)
    },
    read(dt) {
      age += dt
      if (pending.length && age >= .034) {
        active = pending.shift()
        age = 0
      }
      return active
    }
  }
}

export function pilotState({onScore, onScoreInteract, onScoreClose, onCycle, onLens, onCover, onShield, onDragoon, onConsole, onPing, onMenu, onChat, onComm, onIntent, pollPad} = {}) {
  const pressed = new Set(), taps = new Map(), scoring = new Set(), locks = new Set(), comms = new Set()
  const selected = [2, 5, 9]
  let bank = 0, lastBank = 0, last = 1, cover = 3, stow = false, shieldOn = true, dragoonMode = 0, chatOpen = false, scoreInteractive = false
  let padX = false, chord = false
  let yaw = 0, pitch = 0, sensitivity = 1, aimScale = 1
  let touchX = 0, touchZ = 0, dash = null
  let triggers, lastPad, ping
  function clearHeld(notifyScore = true) {
    if (notifyScore && scoring.size) onScore?.(false)
    scoring.clear()
    if (comms.size) onComm?.(false)
    comms.clear()
    pressed.clear()
    taps.clear()
    locks.clear()
    touchX = touchZ = 0
    dash = null
    ping = false
    triggers = {jump: trigger(), boost: trigger(), dive: trigger(), fire: trigger(), ping: trigger(), guard: trigger()}
  }
  function reset() {
    clearHeld()
    lastPad = null
    padX = chord = stow = chatOpen = scoreInteractive = false
    shieldOn = true
    dragoonMode = 0
  }
  reset()

  function align(y, p) {
    yaw = Number.isFinite(y) ? y % (2 * Math.PI) : 0
    pitch = Number.isFinite(p) ? Math.max(-1.53, Math.min(1.53, p)) : 0
  }
  function turn(dx, up) {
    align(yaw + dx * sensitivity * aimScale, pitch + up * sensitivity * aimScale)
  }
  function action(source, name, down, immediate = true, eventAt) {
    // Hold Tab + Right-Click upgrades instant peek into hands-free mouse-interactive roster
    // without triggering lock-on or sniper scope.
    if (name === 'lock' && down && scoring.size && !scoreInteractive) {
      onScoreInteract?.()
      return
    }
    if (pressed.has(source) === down) return
    if (down) pressed.add(source)
    else pressed.delete(source)
    if (name === 'lock' || name === 'score' || name === 'comm') {
      const held = name === 'lock' ? locks : name === 'score' ? scoring : comms
      const before = !!held.size
      if (down) held.add(source)
      else held.delete(source)
      if (name === 'score' && before !== !!held.size) onScore?.(!!held.size)
      if (name === 'comm' && before !== !!held.size) onComm?.(!!held.size)
      if (name !== 'lock' || before === !!held.size) return
    } else if (triggers[name]) {
      if (down && (name === 'guard' || name === 'fire')) stow = false
      const before = triggers[name].held
      triggers[name].set(source, down)
      if (down && name === 'ping') {
        triggers.ping.set(source, false)
        ping = true
        onPing?.()
      } else if (name !== 'ping' && before === triggers[name].held) return
    } else if (down) {
      const oldWeapon = selected[bank], oldStow = stow
      if (Number.isInteger(name)) select(banks[bank][name - 1] ?? name)
      if (name === 'ult') select(4)
      if (name === 'swap') select(last, lastBank)
      if (name === 'next') cycleWeapon(1, false)
      if (name === 'bank') {
        const next = (bank + 1) % banks.length
        select(selected[next], next)
      }
      if (name === 'shield') {
        shieldOn = !shieldOn
        onShield?.(shieldOn ? cover : 0)
        emit(eventAt)
        return
      }
      if (name === 'dragoon') {
        dragoonMode = dragoonMode ? 0 : 1
        onDragoon?.(dragoonMode)
        emit(eventAt)
        return
      }
      if (name === 'cover') {
        cover = cover % 3 + 1
        onCover?.(cover)
      }
      if (name === 'stow' && !triggers.guard.held && !triggers.fire.held) stow = !stow
      if (name === 'lens') return onLens?.()
      if (name === 'cycle') return onCycle?.()
      if (name === 'console') return onConsole?.()
      if (name === 'menu') return onMenu?.()
      if (name === 'chat') return onChat?.()
      if (selected[bank] === oldWeapon && oldStow === stow && !(name === 'cover' && triggers.guard.held)) return
    } else return
    if (immediate) emit(eventAt)
  }
  // Explicit slots stay in their bank, including the two shared weapons.
  // Wheel and direct keys follow a weapon into its native bank when needed.
  function select(next, target = bank) {
    if (!banks[target].includes(next)) target = banks.findIndex(list => list.includes(next))
    if (target < 0) return
    if (selected[bank] !== next) {
      last = selected[bank]
      lastBank = bank
    }
    bank = target
    selected[bank] = next
  }
  function cycleWeapon(delta, immediate = true, eventAt) {
    select((selected[bank] + 9 + delta) % 10 + 1)
    if (immediate) emit(eventAt)
  }
  function releaseKeys() {
    for (const code of pressed) {
      if (directions[code] || keys[code]) updateKey(code, false)
    }
    taps.clear()
    emit()
  }
  function setChatOpen(open) {
    const next = !!open
    if (chatOpen === next) return
    chatOpen = next
    if (chatOpen) {
      clearHeld()
      emit()
    }
  }
  function setScoreInteractive(open) {
    const next = !!open
    if (scoreInteractive === next) return
    scoreInteractive = next
    if (scoreInteractive) {
      clearHeld(false)
      emit()
    }
  }
  function key(code, down, now, repeat = false) {
    if (chatOpen) return false
    if (scoreInteractive) {
      if (code === 'Tab' || code === 'Escape') {
        if (down && !repeat) onScoreClose?.()
        return true
      }
      return false
    }
    if (down && repeat) return !!(directions[code] || keys[code])
    return updateKey(code, down, now, true)
  }
  function updateKey(code, down, now, immediate = false) {
    if (directions[code]) {
      if (down === pressed.has(code)) return true
      if (down) {
        pressed.add(code)
        if (now - (taps.get(code) ?? -Infinity) < 245) {
          dash = {key: code, axis: directions[code]}
          triggers.boost.set(code, true)
          taps.delete(code)
        } else taps.set(code, now)
      } else {
        pressed.delete(code)
        triggers.boost.set(code, false)
      }
      if (immediate) emit(now)
      return true
    }
    if (!keys[code]) return false
    action(code, keys[code], down, immediate, now)
    return true
  }

  // X is a quick swap on release, or a modifier for the D-pad. Disconnect
  // cancels an unfinished chord instead of switching weapons.
  function readButtons(pad) {
    const x = held(pad?.buttons[2])
    if (!x && padX && !chord && pad) select(last, lastBank)
    if (!x) chord = false
    padX = x
    for (let i = 0; i < padActions.length; i++) {
      if (i === 2) continue
      const down = held(pad?.buttons[i])
      const alternate = x && i >= 12
      if (alternate && down) chord = true
      action('pad' + i, alternate ? padChord[i - 12] : padActions[i], down, false)
    }
  }
  function move(x, z, overdrive) {
    const edge = Math.sign(x) !== Math.sign(touchX) || Math.sign(z) !== Math.sign(touchZ)
    const boost = triggers.boost.held
    touchX = x
    touchZ = z
    if (overdrive !== undefined) action('overdrive', 'boost', overdrive, false)
    if (edge || boost !== triggers.boost.held) emit()
  }
  // DOM events can arrive between frames. Send current levels at once
  // without advancing local tap queues, camera rotation or pad chords.
  function emit(eventAt) {
    if (!onIntent) return
    const pad = pollPad ? pollPad() : lastPad
    onIntent(snapshot(pad?.axes), eventAt)
    ping = false
  }
  function snapshot(axes, dt) {
    const live = dt === undefined
    const [moveX, moveY] = stick(axes?.[0], axes?.[1])
    let mx = touchX + moveX, mz = touchZ - moveY
    for (const code of pressed) {
      const dir = directions[code]
      if (dir) { mx += dir[0]; mz += dir[1] }
    }
    const boost = live ? triggers.boost.held : triggers.boost.read(dt)
    if (!live && dash) {
      if (boost && !mx && !mz) [mx, mz] = dash.axis
      if (!boost && !pressed.has(dash.key)) dash = null
    }
    const guard = (live ? triggers.guard.held : triggers.guard.read(dt)) ? cover : 0
    const fire = live ? triggers.fire.held : triggers.fire.read(dt)
    // A short tap may be buffered after physical release. Keep a newer
    // holster request until the last guard or shot has reached the sim.
    return {
      ping: live ? ping : triggers.ping.read(dt), mx: clamp(mx), mz: clamp(mz), yaw, pitch, weapon: selected[bank],
      boost, lock: !!locks.size, fire, guard, stow: stow && !guard && !fire,
      passiveShield: shieldOn, dragoonMode,
      jump: live ? triggers.jump.held : triggers.jump.read(dt),
      dive: live ? triggers.dive.held : triggers.dive.read(dt)
    }
  }
  function sample(dt, pad) {
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, .1)) : 1 / 60
    const axes = pad?.axes
    const [lookX, lookY] = stick(axes?.[2], axes?.[3])
    const rate = dt * (.7 + 3 * Math.hypot(lookX, lookY))
    turn(lookX * rate, -lookY * rate * .8)
    lastPad = pad
    readButtons(pad)
    const command = snapshot(axes, dt)
    // Keep gamepad actions in one atomic frame. Local simulation still
    // consumes buffered taps, but the wire must never replay them.
    if (onIntent && (command.ping !== ping || command.fire !== triggers.fire.held ||
      !!command.guard !== triggers.guard.held || command.jump !== triggers.jump.held ||
      command.dive !== triggers.dive.held || command.boost !== triggers.boost.held ||
      (command.boost && dash))) command.intent = snapshot(axes)
    ping = false
    return command
  }
  return {
    reset, action, key, releaseKeys, setChatOpen, setScoreInteractive, sample, turn, align, cycleWeapon, move,
    get weapon() { return selected[bank] },
    set weapon(v) { select(Number.isInteger(v) && v >= 1 && v <= 10 ? v : 2) },
    get bank() { return bank },
    get cover() { return cover },
    get passiveShield() { return shieldOn ? cover : 0 },
    get passiveShieldEnabled() { return shieldOn },
    get dragoonMode() { return dragoonMode },
    set dragoonMode(v) { dragoonMode = v ? 1 : 0 },
    get controlDown() { return pressed.has('ControlLeft') || pressed.has('ControlRight') },
    get lockHeld() { return !!locks.size },
    get scoreHeld() { return !!scoring.size },
    get scoreInteractive() { return scoreInteractive },
    get chatOpen() { return chatOpen },
    get commOpen() { return !!comms.size },
    get stow() { return stow },
    set stow(v) { stow = !!v },
    get sensitivity() { return sensitivity },
    set sensitivity(v) { if (Number.isFinite(v)) sensitivity = Math.max(.2, Math.min(4, v)) },
    get aimScale() { return aimScale },
    set aimScale(v) { if (Number.isFinite(v)) aimScale = Math.max(.04, Math.min(1, v)) }
  }
}
