import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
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
  assert.equal(a.mobilityMode, 1)
  assert.equal(a.weapon, 2)
  const b = c.sample(.04, null)
  assert.ok(!b.boost && !b.fire && !b.lock)
  assert.equal(b.mx, 0)
})

test('slot swap, wheel bank toggle and ping only emit once per press', () => {
  const scores = []
  let pings = 0
  const c = pilotState({onScore: show => scores.push(show), onPing: () => pings++})
  c.key('Digit4', true)
  c.key('Digit4', false)
  assert.equal(c.weapon, 1)
  assert.equal(c.bank, 1)
  c.cycleWeapon(1)
  assert.equal(c.bank, 0)
  assert.equal(c.weapon, 5)
  c.key('KeyR', true)
  assert.equal(c.bank, 1)
  assert.equal(c.weapon, 1)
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

test('KeyC drives OW comm wheel while Control keeps dive; Enter opens chat and setChatOpen suppresses all game keys', () => {
  const comms = []
  let chats = 0, menus = 0, scores = 0
  const c = pilotState({
    onComm: open => comms.push(open),
    onChat: () => chats++,
    onMenu: () => menus++,
    onScore: () => scores++
  })

  // KeyC opens/closes comm wheel without triggering dive
  assert.equal(c.key('KeyC', true, 10), true)
  assert.equal(c.commOpen, true)
  assert.equal(c.sample(.04).dive, false)
  // Autorepeat does not double-fire onComm
  assert.equal(c.key('KeyC', true, 20, true), true)
  assert.deepEqual(comms, [true])
  assert.equal(c.key('KeyC', false, 30), true)
  assert.equal(c.commOpen, false)
  assert.deepEqual(comms, [true, false])

  // ControlLeft/ControlRight still drive dive
  c.key('ControlLeft', true, 40)
  assert.equal(c.sample(.04).dive, true)
  c.key('ControlLeft', false, 50)
  assert.equal(c.sample(.04).dive, false)

  // Enter & NumpadEnter trigger onChat when chat is closed
  assert.equal(c.key('Enter', true, 60), true)
  assert.equal(c.key('Enter', true, 70, true), true)
  assert.equal(c.key('Enter', false, 80), true)
  assert.equal(c.key('NumpadEnter', true, 90), true)
  assert.equal(c.key('NumpadEnter', false, 100), true)
  assert.equal(chats, 2)

  // Opening chat releases held flight/combat inputs and blocks ALL gameplay keys
  c.key('KeyW', true, 110)
  c.key('KeyE', true, 115)
  c.key('Space', true, 120)
  c.key('KeyC', true, 122)
  c.action('mouse0', 'fire', true)
  c.setChatOpen(true)
  assert.equal(c.chatOpen, true)
  assert.equal(c.commOpen, false)
  const paused = c.sample(.05)
  assert.deepEqual([paused.mz, paused.guard, paused.jump, paused.fire], [0, 0, false, false])

  // Typing every combat/movement/UI key while chat is open returns false and does nothing
  for (const code of ['KeyW', 'KeyE', 'KeyQ', 'KeyF', 'KeyR', 'KeyC', 'Space', 'Tab', 'Escape', 'Enter', 'Digit1']) {
    assert.equal(c.key(code, true, 130), false, code)
    assert.equal(c.key(code, false, 140), false, code)
  }
  assert.equal(chats, 2)
  assert.equal(menus, 0)
  assert.equal(scores, 0)
  assert.equal(c.weapon, 5)
  assert.equal(c.passiveShield, 3)

  // Closing chat restores gameplay input cleanly
  c.setChatOpen(false)
  assert.equal(c.chatOpen, false)
  assert.equal(c.key('KeyE', true, 150), true)
  assert.equal(c.sample(.04).guard, 3)
  c.key('KeyE', false, 160)
})

test('input() suppresses gameplay keys when activeElement is a text input, exits pointer lock quietly for chat/overlay, and routes comm wheel mouse input', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default ''", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())

  const listeners = {window: new Map(), document: new Map(), canvas: new Map()}
  const add = (bucket, type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, new Set())
    listeners[bucket].get(type).add(fn)
  }
  const emit = (bucket, type, event) => {
    for (const fn of [...(listeners[bucket].get(type) ?? [])]) fn(event)
  }
  const canvas = {
    style: {},
    parentElement: {appendChild() {}},
    addEventListener(type, fn, opts) { add('canvas', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.canvas.get(type)?.delete(fn)) },
    requestPointerLock() {
      globalThis.document.pointerLockElement = canvas
      emit('document', 'pointerlockchange', {})
      return Promise.resolve()
    }
  }
  const touchActions = ['menu','score','cycle','lens','ping','bank','1','2','3','4','swap','guard','cover','stow','lock','boost','jump','dive','fire']
  const mkBtn = action => ({
    style: {}, hidden: false, textContent: '',
    classList: {toggle() {}, add() {}, remove() {}},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => ({textContent: '', setAttribute() {}}),
    addEventListener() {}, dataset: {action}
  })
  const mkEl = () => {
    const el = {
      style: {}, hidden: false, innerHTML: '', className: '',
      classList: {toggle() {}, add() {}, remove() {}},
      setAttribute() {}, getAttribute: () => null,
      addEventListener() {}, append() {}, appendChild() {}, remove() {},
      querySelectorAll: () => touchActions.map(mkBtn),
      dataset: {}
    }
    el.firstElementChild = {style: {}}
    el.querySelector = () => el
    return el
  }
  const prev = {window: globalThis.window, document: globalThis.document, matchMedia: globalThis.matchMedia}
  globalThis.matchMedia = () => ({matches: true})
  globalThis.window = {
    addEventListener(type, fn, opts) { add('window', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.window.get(type)?.delete(fn)) },
    getSelection: () => ({removeAllRanges() {}})
  }
  globalThis.document = {
    activeElement: null,
    pointerLockElement: null,
    hidden: false,
    body: {append() {}},
    head: {append() {}},
    documentElement: {lang: 'en', classList: {toggle() {}, add() {}, remove() {}}},
    createElement: mkEl,
    hasFocus: () => true,
    addEventListener(type, fn, opts) { add('document', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.document.get(type)?.delete(fn)) },
    exitPointerLock() {
      globalThis.document.pointerLockElement = null
      emit('document', 'pointerlockchange', {})
    }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const {input} = await import('./input.mjs')
  let menus = 0, chats = 0, commMoves = [], commConfirms = 0
  const ctrl = input(canvas, {
    onMenu: () => menus++,
    onChat: () => chats++,
    onCommMove: (dx, dy) => commMoves.push([dx, dy]),
    onCommConfirm: () => commConfirms++
  })
  ctrl.activate(0, 0)
  assert.equal(ctrl.locked, true)

  // Focus inside an INPUT element suppresses gameplay keys and never calls preventDefault
  const textInput = {tagName: 'INPUT', isContentEditable: false, matches: s => s.includes('input')}
  globalThis.document.activeElement = textInput
  let prevented = false
  emit('window', 'keydown', {
    type: 'keydown', code: 'KeyE', timeStamp: 10, target: {tagName: 'BODY'},
    preventDefault() { prevented = true }
  })
  assert.equal(prevented, false)
  assert.equal(ctrl.sample(.04).guard, 0)
  globalThis.document.activeElement = null

  // Pressing Enter triggers onChat and prevents default
  emit('window', 'keydown', {
    type: 'keydown', code: 'Enter', timeStamp: 20, target: {tagName: 'BODY'},
    preventDefault() { prevented = true }
  })
  assert.equal(chats, 1)
  assert.equal(prevented, true)

  // Opening chat exits pointer lock quietly WITHOUT firing onMenu
  ctrl.setChatOpen(true)
  assert.equal(ctrl.locked, false)
  assert.equal(menus, 0)
  ctrl.setChatOpen(false)
  ctrl.relock()
  assert.equal(ctrl.locked, true)

  // Comm wheel routes pointer-lock mousemove/LMB to onCommMove/onCommConfirm without turning/firing
  ctrl.setCommOpen(true)
  const yawBefore = ctrl.sample(.04).yaw
  emit('document', 'mousemove', {movementX: 25, movementY: -15})
  emit('canvas', 'mousedown', {button: 0, preventDefault() {}})
  assert.deepEqual(commMoves, [[25, -15]])
  assert.equal(commConfirms, 1)
  const afterComm = ctrl.sample(.04)
  assert.equal(afterComm.yaw, yawBefore)
  assert.equal(afterComm.fire, false)
  ctrl.setCommOpen(false)

  // Opening map overlay exits pointer lock quietly WITHOUT firing onMenu
  ctrl.setOverlayOpen(true)
  assert.equal(ctrl.locked, false)
  assert.equal(menus, 0)
  ctrl.setOverlayOpen(false)
  ctrl.dispose()
})

test('pilotState Hold Tab peek vs Hold Tab + RMB interactive mode suppresses lock/combat and closes on Tab or Esc without onMenu', () => {
  const scores = []
  let interacts = 0, closes = 0, menus = 0, chats = 0, comms = 0
  const c = pilotState({
    onScore: show => scores.push(show),
    onScoreInteract: () => interacts++,
    onScoreClose: () => closes++,
    onMenu: () => menus++,
    onChat: () => chats++,
    onComm: () => comms++
  })

  // 1. Instant Hold Tab peek -> releases cleanly on keyup
  assert.equal(c.key('Tab', true, 10), true)
  assert.equal(c.scoreHeld, true)
  assert.equal(c.scoreInteractive, false)
  assert.deepEqual(scores, [true])
  assert.equal(c.key('Tab', false, 50), true)
  assert.equal(c.scoreHeld, false)
  assert.deepEqual(scores, [true, false])

  // 2. Hold Tab + RMB triggers onScoreInteract WITHOUT engaging lock-on / sniper scope
  c.key('KeyW', true, 80)
  c.key('Tab', true, 100)
  assert.equal(c.scoreHeld, true)
  c.action('mouse2', 'lock', true)
  assert.equal(interacts, 1)
  assert.equal(c.lockHeld, false)
  assert.equal(c.sample(.04).lock, false)

  // 3. Entering interactive mode clears movement/fire/lock WITHOUT closing via onScore(false)
  c.setScoreInteractive(true)
  assert.equal(c.scoreInteractive, true)
  assert.equal(c.scoreHeld, false)
  assert.deepEqual(scores, [true, false, true])
  const frozen = c.sample(.04)
  assert.equal(frozen.mz, 0)
  assert.equal(frozen.lock, false)

  // 4. Releasing Tab while interactive keeps scoreboard open hands-free (no close fired!)
  assert.equal(c.key('Tab', false, 140), true)
  assert.equal(closes, 0)
  assert.equal(c.scoreInteractive, true)

  // 5. Gameplay keys are suppressed while interactive
  for (const code of ['KeyW', 'KeyE', 'KeyQ', 'KeyF', 'KeyC', 'Enter', 'Space', 'Digit5']) {
    assert.equal(c.key(code, true, 160), false, code)
    assert.equal(c.key(code, false, 170), false, code)
  }
  assert.equal(chats, 0)
  assert.equal(comms, 0)
  assert.equal(menus, 0)
  assert.equal(c.sample(.04).mz, 0)

  // 6. Autorepeat Tab / Esc ignored; fresh Escape closes interactive mode WITHOUT firing onMenu
  assert.equal(c.key('Escape', true, 180, true), true)
  assert.equal(closes, 0)
  assert.equal(c.key('Escape', true, 190, false), true)
  assert.equal(closes, 1)
  assert.equal(menus, 0)

  // 7. Fresh Tab keydown also closes interactive mode cleanly
  assert.equal(c.key('Tab', true, 200, false), true)
  assert.equal(closes, 2)
  c.setScoreInteractive(false)
  // Trailing Tab keyup after closing is a clean no-op
  c.key('Tab', false, 220)
  assert.deepEqual(scores, [true, false, true])
})

test('input() Hold Tab keeps pointer lock, Hold Tab + RMB unlocks cursor quietly without pause menu, and Esc/Tab/touch toggle cleanly', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default ''", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())

  const listeners = {window: new Map(), document: new Map(), canvas: new Map()}
  const add = (bucket, type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, new Set())
    listeners[bucket].get(type).add(fn)
  }
  const emit = (bucket, type, event) => {
    for (const fn of [...(listeners[bucket].get(type) ?? [])]) fn(event)
  }
  let lockRequests = 0
  const canvas = {
    style: {},
    parentElement: {appendChild() {}},
    addEventListener(type, fn, opts) { add('canvas', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.canvas.get(type)?.delete(fn)) },
    requestPointerLock() {
      lockRequests++
      globalThis.document.pointerLockElement = canvas
      emit('document', 'pointerlockchange', {})
      return Promise.resolve()
    }
  }
  const touchActions = ['menu','score','cycle','lens','ping','bank','1','2','3','4','swap','guard','cover','stow','lock','boost','jump','dive','fire']
  const touchButtons = new Map()
  const mkBtn = action => {
    const attrs = new Map()
    const btn = {
      style: {}, hidden: false, textContent: '',
      classList: {toggle() {}, add() {}, remove() {}},
      setAttribute(k, v) { attrs.set(k, String(v)) },
      getAttribute: k => attrs.get(k) ?? null,
      querySelector: () => ({textContent: '', setAttribute() {}}),
      addEventListener() {},
      setPointerCapture() {},
      closest: () => btn,
      dataset: {action}
    }
    touchButtons.set(action, btn)
    return btn
  }
  const hudListeners = new Map()
  const mkEl = () => {
    const el = {
      style: {}, hidden: false, innerHTML: '', className: '',
      classList: {toggle() {}, add() {}, remove() {}},
      setAttribute() {}, getAttribute: () => null,
      addEventListener(type, fn) {
        if (!hudListeners.has(type)) hudListeners.set(type, new Set())
        hudListeners.get(type).add(fn)
      },
      append() {}, appendChild() {}, remove() {},
      querySelectorAll: () => touchActions.map(mkBtn),
      dataset: {}
    }
    el.firstElementChild = {style: {}}
    el.querySelector = () => el
    return el
  }
  const prev = {window: globalThis.window, document: globalThis.document, matchMedia: globalThis.matchMedia}
  globalThis.matchMedia = () => ({matches: true})
  globalThis.window = {
    addEventListener(type, fn, opts) { add('window', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.window.get(type)?.delete(fn)) },
    getSelection: () => ({removeAllRanges() {}})
  }
  globalThis.document = {
    activeElement: null,
    pointerLockElement: null,
    hidden: false,
    body: {append() {}},
    head: {append() {}},
    documentElement: {lang: 'en', classList: {toggle() {}, add() {}, remove() {}}},
    createElement: mkEl,
    hasFocus: () => true,
    addEventListener(type, fn, opts) { add('document', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.document.get(type)?.delete(fn)) },
    exitPointerLock() {
      globalThis.document.pointerLockElement = null
      emit('document', 'pointerlockchange', {})
    }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const {input} = await import('./input.mjs')
  const scores = []
  let menus = 0, interacts = 0, closes = 0, toggles = 0, scopeZooms = 0
  const ctrl = input(canvas, {
    onMenu: () => menus++,
    onScore: show => scores.push(show),
    onScoreInteract: () => {
      interacts++
      ctrl.setScoreInteractive(true)
    },
    onScoreClose: () => {
      closes++
      ctrl.setScoreInteractive(false)
      ctrl.relock()
    },
    onScoreToggle: () => toggles++,
    onScopeZoom: d => { scopeZooms += d }
  })
  ctrl.activate(0, 0, 5) // Equip sniper weapon 5 to verify zero scope misfire
  assert.equal(ctrl.locked, true)
  const initialLockRequests = lockRequests

  // 1. Hold Tab peek keeps pointer lock intact (never drops lock or triggers relock cooldown)
  let tabPrevented = false
  emit('window', 'keydown', {type: 'keydown', code: 'Tab', timeStamp: 10, target: canvas, preventDefault() { tabPrevented = true }})
  assert.equal(tabPrevented, true)
  assert.equal(ctrl.locked, true)
  assert.equal(ctrl.scoreHeld, true)
  assert.deepEqual(scores, [true])
  emit('window', 'keyup', {type: 'keyup', code: 'Tab', timeStamp: 50, target: canvas, preventDefault() {}})
  assert.equal(ctrl.locked, true)
  assert.equal(lockRequests, initialLockRequests)
  assert.deepEqual(scores, [true, false])

  // 2. Hold Tab + RMB unlocks pointer quietly without onMenu, without lock/sniper, and blocks contextmenu
  emit('window', 'keydown', {type: 'keydown', code: 'Tab', timeStamp: 100, target: canvas, preventDefault() {}})
  emit('canvas', 'mousedown', {button: 2, target: canvas, preventDefault() {}})
  assert.equal(interacts, 1)
  assert.equal(ctrl.scoreInteractive, true)
  assert.equal(ctrl.locked, false)
  assert.equal(menus, 0)
  assert.equal(ctrl.sample(.04).lock, false)
  assert.equal(lockRequests, initialLockRequests)

  // Contextmenu fired right after RMB is suppressed cleanly
  let ctxPrevented = false
  emit('document', 'contextmenu', {preventDefault() { ctxPrevented = true }})
  assert.equal(ctxPrevented, true)

  // Releasing Tab & RMB keeps interactive mode open
  emit('window', 'mouseup', {button: 2, buttons: 0})
  emit('window', 'keyup', {type: 'keyup', code: 'Tab', timeStamp: 150, target: canvas, preventDefault() {}})
  assert.equal(ctrl.scoreInteractive, true)
  assert.equal(ctrl.locked, false)

  // Combat mouse clicks, wheel, and mousemove do not turn/fire/zoom while interactive
  const yawBefore = ctrl.sample(.04).yaw
  emit('canvas', 'mousedown', {button: 0, preventDefault() {}})
  emit('document', 'mousemove', {movementX: 60, movementY: -30})
  emit('canvas', 'wheel', {deltaY: -100, timeStamp: 250, preventDefault() {}})
  assert.equal(ctrl.sample(.04).fire, false)
  assert.equal(ctrl.sample(.04).yaw, yawBefore)
  assert.equal(scopeZooms, 0)

  // 3. Pressing Escape closes interactive mode and relocks without firing onMenu
  emit('window', 'keydown', {type: 'keydown', code: 'Escape', timeStamp: 300, target: canvas, preventDefault() {}})
  assert.equal(closes, 1)
  assert.equal(menus, 0)
  assert.equal(ctrl.scoreInteractive, false)
  assert.equal(ctrl.locked, true)

  // 4. Touch Room/Scoreboard button triggers onScoreToggle on pointerdown and stays open on pointerup
  const scoreBtn = touchButtons.get('score')
  for (const fn of hudListeners.get('pointerdown') ?? []) {
    fn({currentTarget: scoreBtn, target: scoreBtn, pointerType: 'touch', pointerId: 7, clientX: 20, clientY: 20, preventDefault() {}})
  }
  for (const fn of hudListeners.get('pointerup') ?? []) {
    fn({pointerId: 7})
  }
  assert.equal(toggles, 1)
  ctrl.dispose()
})

test('requestLowLatencyPointerLock falls back on async TypeError/NotSupportedError and sync TypeError', async () => {
  const {requestLowLatencyPointerLock} = await import('./input.mjs')
  for (const err of [Object.assign(new Error('nope'), {name: 'NotSupportedError'}), new TypeError('bad opts')]) {
    const calls = []
    await requestLowLatencyPointerLock({
      requestPointerLock(opts) {
        calls.push(opts)
        if (opts) return Promise.reject(err)
        return Promise.resolve()
      }
    })
    assert.deepEqual(calls, [{unadjustedMovement: true}, undefined])
  }
  const syncCalls = []
  requestLowLatencyPointerLock({
    requestPointerLock(opts) {
      syncCalls.push(opts)
      if (opts) throw new TypeError('legacy')
      return undefined
    }
  })
  assert.deepEqual(syncCalls, [{unadjustedMovement: true}, undefined])
})

test('input() uses pointerrawupdate coalesced deltas without double-counting, falls back cleanly, forwards edgeAt, and scopes canvas guards', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default ''", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())

  let now = 100
  t.mock.method(performance, 'now', () => now)
  const listeners = {window: new Map(), document: new Map(), canvas: new Map()}
  const add = (bucket, type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, new Set())
    listeners[bucket].get(type).add(fn)
  }
  const emit = (bucket, type, event) => {
    for (const fn of [...(listeners[bucket].get(type) ?? [])]) fn(event)
  }
  const canvas = {
    style: {userSelect: 'text', touchAction: 'auto'},
    parentElement: {appendChild() {}},
    addEventListener(type, fn, opts) { add('canvas', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.canvas.get(type)?.delete(fn)) },
    requestPointerLock() {
      globalThis.document.pointerLockElement = canvas
      emit('document', 'pointerlockchange', {})
      return Promise.resolve()
    }
  }
  const touchActions = ['menu','score','cycle','lens','ping','bank','1','2','3','4','swap','guard','cover','stow','lock','boost','jump','dive','fire']
  const mkBtn = action => ({
    style: {}, hidden: false, textContent: '',
    classList: {toggle() {}, add() {}, remove() {}},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => ({textContent: '', setAttribute() {}}),
    addEventListener() {}, setPointerCapture() {}, closest() { return this },
    dataset: {action}
  })
  const mkEl = () => {
    const el = {
      style: {}, hidden: false, innerHTML: '', className: '',
      classList: {toggle() {}, add() {}, remove() {}},
      setAttribute() {}, getAttribute: () => null, addEventListener() {},
      append() {}, appendChild() {}, remove() {}, querySelectorAll: () => touchActions.map(mkBtn), dataset: {}
    }
    el.firstElementChild = {style: {}}
    el.querySelector = () => el
    return el
  }
  const prev = {window: globalThis.window, document: globalThis.document, matchMedia: globalThis.matchMedia}
  globalThis.matchMedia = () => ({matches: true})
  globalThis.window = {
    onpointerrawupdate: null,
    addEventListener(type, fn, opts) { add('window', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.window.get(type)?.delete(fn)) },
    getSelection: () => ({removeAllRanges() {}})
  }
  globalThis.document = {
    onpointerrawupdate: null,
    activeElement: null, pointerLockElement: null, hidden: false,
    body: {append() {}}, head: {append() {}},
    documentElement: {lang: 'en', classList: {toggle() {}, add() {}, remove() {}}},
    createElement: mkEl, hasFocus: () => true,
    addEventListener(type, fn, opts) { add('document', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.document.get(type)?.delete(fn)) },
    exitPointerLock() { globalThis.document.pointerLockElement = null; emit('document', 'pointerlockchange', {}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const {input} = await import('./input.mjs')
  const intents = []
  const ctrl = input(canvas, {onIntent: (snap, edgeAt) => intents.push({snap, edgeAt})})
  ctrl.activate(0, 0)
  // Gameplay-scoped canvas guards active
  assert.equal(canvas.style.touchAction, 'none')
  assert.equal(canvas.style.userSelect, 'none')
  assert.equal(canvas.style.webkitTouchCallout, 'none')
  assert.equal(canvas.style.overscrollBehavior, 'none')

  // 1000 Hz pointerrawupdate with 3 coalesced deltas; trailing pointermove + mousemove suppressed (no double count!)
  emit('document', 'pointerrawupdate', {
    pointerType: 'mouse', movementX: 99, movementY: 0,
    getCoalescedEvents: () => [{movementX: 10, movementY: 0}, {movementX: 15, movementY: -5}, {movementX: 5, movementY: -5}]
  })
  now += 2
  emit('document', 'pointermove', {pointerType: 'mouse', movementX: 30, movementY: -10})
  emit('document', 'mousemove', {movementX: 30, movementY: -10})
  const afterRaw = ctrl.sample(1 / 60)
  assert.ok(Math.abs(afterRaw.yaw - 30 * .00245) < 1e-6)
  assert.ok(Math.abs(afterRaw.pitch - 10 * .00245) < 1e-6)

  // Chromium quirk: coalesced entries all zero -> falls back to outer movementX/movementY
  emit('document', 'pointerrawupdate', {
    pointerType: 'mouse', movementX: 10, movementY: 0,
    getCoalescedEvents: () => [{movementX: 0, movementY: 0}]
  })
  assert.ok(Math.abs(ctrl.sample(1 / 60).yaw - 40 * .00245) < 1e-6)

  // After suppression window, pointermove works and suppresses trailing mousemove
  now += 200
  emit('document', 'pointermove', {pointerType: 'mouse', movementX: 10, movementY: 0})
  emit('document', 'mousemove', {movementX: 10, movementY: 0})
  assert.ok(Math.abs(ctrl.sample(1 / 60).yaw - 50 * .00245) < 1e-6)

  // Immediate edge dispatch forwards hardware e.timeStamp as edgeAt
  emit('canvas', 'mousedown', {button: 0, timeStamp: 301.25, preventDefault() {}})
  assert.equal(intents.length, 1)
  assert.equal(intents[0].snap.fire, true)
  assert.equal(intents[0].edgeAt, 301.25)
  emit('window', 'mouseup', {button: 0, buttons: 0, timeStamp: 304.5})
  assert.equal(intents.length, 2)
  assert.equal(intents[1].snap.fire, false)
  assert.equal(intents[1].edgeAt, 304.5)

  // Deactivate restores original canvas styles (never leaks onto menus/scoreboard)
  ctrl.deactivate()
  assert.equal(canvas.style.userSelect, 'text')
  assert.equal(canvas.style.touchAction, 'auto')
  ctrl.dispose()
})

test('KeyU cycles cover stance (1->2->3->1) for PC counter rifles while preserving V/R/E/F/Q/G', () => {
  const covers = []
  const c = pilotState({ onCover: v => covers.push(v) })
  assert.equal(c.cover, 3)
  c.key('KeyU', true, 10)
  c.key('KeyU', false, 20)
  c.key('KeyU', true, 30)
  c.key('KeyU', false, 40)
  c.key('KeyU', true, 50)
  assert.deepEqual(covers, [1, 2, 3])
  assert.equal(c.cover, 3)
})

test('mobile aimAssist is non-sticky and resets when slowdown clears or PC mouse moves', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default ''", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())
  const listeners = {window: new Map(), document: new Map(), canvas: new Map()}
  const add = (bucket, type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, new Set())
    listeners[bucket].get(type).add(fn)
  }
  const emit = (bucket, type, event) => {
    for (const fn of [...(listeners[bucket].get(type) ?? [])]) fn(event)
  }
  const canvas = {
    style: {}, dataset: {}, parentElement: {appendChild() {}},
    addEventListener(type, fn, opts) { add('canvas', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.canvas.get(type)?.delete(fn)) },
    requestPointerLock() { globalThis.document.pointerLockElement = canvas; emit('document', 'pointerlockchange', {}); return Promise.resolve() }
  }
  const mkBtn = action => ({
    style: {}, hidden: false, textContent: '',
    classList: {toggle() {}, add() {}, remove() {}},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => ({textContent: '', setAttribute() {}}),
    addEventListener() {}, setPointerCapture() {}, closest() { return this }, dataset: {action}
  })
  const mkEl = () => {
    const el = {
      style: {}, hidden: false, innerHTML: '', className: '',
      classList: {toggle() {}, add() {}, remove() {}},
      setAttribute() {}, getAttribute: () => null,
      addEventListener(type, fn) { add('canvas', 'hud:' + type, fn) },
      append() {}, appendChild() {}, remove() {},
      querySelectorAll: () => ['menu','score','cycle','lens','ping','bank','1','2','3','guard','shield','cover','stow','ult','skill','lock','boost','jump','dive','fire'].map(mkBtn),
      dataset: {}
    }
    el.firstElementChild = {style: {}}
    el.querySelector = () => el
    return el
  }
  const prev = {window: globalThis.window, document: globalThis.document, matchMedia: globalThis.matchMedia, innerWidth: globalThis.innerWidth}
  globalThis.innerWidth = 390
  globalThis.matchMedia = () => ({matches: true})
  globalThis.window = {
    addEventListener(type, fn, opts) { add('window', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.window.get(type)?.delete(fn)) },
    getSelection: () => ({removeAllRanges() {}})
  }
  globalThis.document = {
    activeElement: null, pointerLockElement: null, hidden: false,
    body: {append() {}}, head: {append() {}},
    documentElement: {lang: 'en', classList: {toggle() {}, add() {}, remove() {}}},
    createElement: mkEl, hasFocus: () => true,
    addEventListener(type, fn, opts) { add('document', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.document.get(type)?.delete(fn)) },
    exitPointerLock() { globalThis.document.pointerLockElement = null; emit('document', 'pointerlockchange', {}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })
  const {input} = await import('./input.mjs')
  const ctrl = input(canvas)
  ctrl.activate(0, 0)
  // 1. Touch drag near enemy sets aimAssist=true
  ctrl.setTouchSlowdown(0.65)
  emit('canvas', 'pointerdown', {currentTarget: canvas, target: {closest: () => null}, pointerType: 'touch', pointerId: 1, clientX: 100, clientY: 100, preventDefault() {}})
  emit('canvas', 'pointermove', {pointerId: 1, clientX: 110, clientY: 100})
  assert.equal(ctrl.aimAssist, true)
  // 2. Touch drag away from enemy clears aimAssist back to false
  ctrl.setTouchSlowdown(1.0)
  assert.equal(ctrl.aimAssist, false)
  emit('canvas', 'pointermove', {pointerId: 1, clientX: 120, clientY: 100})
  assert.equal(ctrl.aimAssist, false)
  // 3. Releasing touch drag while slowdown active also clears aimAssist
  ctrl.setTouchSlowdown(0.65)
  emit('canvas', 'pointermove', {pointerId: 1, clientX: 130, clientY: 100})
  assert.equal(ctrl.aimAssist, true)
  emit('canvas', 'pointerup', {pointerId: 1})
  assert.equal(ctrl.aimAssist, false)
  // 4. PC mouse move always clears aimAssist=false
  ctrl.setTouchSlowdown(0.65)
  emit('canvas', 'pointerdown', {currentTarget: canvas, target: {closest: () => null}, pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 100, preventDefault() {}})
  emit('canvas', 'pointermove', {pointerId: 2, clientX: 110, clientY: 100})
  assert.equal(ctrl.aimAssist, true)
  emit('document', 'mousemove', {movementX: 5, movementY: 0})
  assert.equal(ctrl.aimAssist, false)
  ctrl.dispose()
})

test('KeyL toggles autoLock (default ON, preserved across reset) and nudge ignores sensitivity', () => {
  const toggles = []
  const c = pilotState({onAutoLock: v => toggles.push(v)})
  assert.equal(c.autoLock, true)
  assert.equal(c.sample(.01).autoLock, true)
  c.key('KeyL', true, 10)
  c.key('KeyL', false, 20)
  assert.equal(c.autoLock, false)
  assert.equal(c.sample(.01).autoLock, false)
  c.reset()
  assert.equal(c.autoLock, false)
  c.key('KeyL', true, 30)
  assert.equal(c.autoLock, true)
  assert.deepEqual(toggles, [false, true])
  c.align(0, 0)
  c.sensitivity = 3.5
  c.nudge(0.05, -0.02)
  const s = c.sample(.01)
  assert.ok(Math.abs(s.yaw - 0.05) < 1e-9)
  assert.ok(Math.abs(s.pitch + 0.02) < 1e-9)
})
