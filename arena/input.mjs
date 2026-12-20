import {installGameModeGuards, setGameModeActive} from './game-mode-guards.mjs'
import {pilotState} from './input-state.mjs'
import {touchControls} from './input-touch.mjs'

function gamepad() {
  try {
    return navigator.getGamepads?.().find(pad => pad?.connected && pad.mapping === 'standard')
  } catch {
    // Some embeds disallow gamepads but still allow keyboard and touch.
    return null
  }
}

export function requestLowLatencyPointerLock(canvas) {
  try {
    const pending = canvas.requestPointerLock({ unadjustedMovement: true })
    if (pending && typeof pending.catch === 'function') {
      return pending.catch(err => {
        if (err?.name === 'NotSupportedError') {
          try { return canvas.requestPointerLock?.()?.catch?.(() => {}) } catch {}
        }
      })
    }
    return pending
  } catch (err) {
    if (err?.name === 'NotSupportedError' || err instanceof TypeError) {
      try { return canvas.requestPointerLock?.()?.catch?.(() => {}) } catch {}
    }
    throw err
  }
}

function isTextTarget(node) {
  if (!node || typeof node !== 'object') return false
  if (node.isContentEditable) return true
  const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (typeof node.matches === 'function' && node.matches('input, textarea, select')) return true
  return false
}

export function input(canvas, callbacks = {}) {
  const events = new AbortController()
  const {signal} = events
  let active = false, locked = false, requesting = false, dragging = false
  let commOpen = false, overlayOpen = false, scoreInteractive = false, suppressMenuUnlock = false
  const pollPad = () => active && !state.chatOpen && !overlayOpen && !scoreInteractive && document.hasFocus() ? gamepad() : null
  const state = pilotState({...callbacks, pollPad})
  const touch = touchControls(canvas, state, signal, {onScoreToggle: callbacks.onScoreToggle})
  const old = {cursor: canvas.style.cursor, touchAction: canvas.style.touchAction}
  let lastWheel = -Infinity
  function release() {
    state.reset()
    touch.clear()
    dragging = false
    commOpen = false
    overlayOpen = false
    scoreInteractive = false
    suppressMenuUnlock = false
    lastWheel = -Infinity
  }
  function exitLockQuietly() {
    if (typeof document !== 'undefined' && document.pointerLockElement === canvas) {
      suppressMenuUnlock = true
      document.exitPointerLock()
    }
  }
  function setChatOpen(open) {
    const next = !!open
    state.setChatOpen(next)
    if (next) {
      commOpen = false
      dragging = false
      touch.clear()
      exitLockQuietly()
    }
  }
  function setCommOpen(open) {
    commOpen = !!open
  }
  function setOverlayOpen(open) {
    overlayOpen = !!open
    if (overlayOpen) {
      commOpen = false
      dragging = false
      state.releaseKeys()
      touch.clear()
      exitLockQuietly()
    }
  }
  function setScoreInteractive(open) {
    const next = !!open
    scoreInteractive = next
    state.setScoreInteractive(next)
    touch.setScoreActive?.(next)
    if (next) {
      commOpen = false
      dragging = false
      touch.clear(true)
      exitLockQuietly()
    }
  }
  function relock() {
    if (active && !state.chatOpen && !overlayOpen && !scoreInteractive &&
        typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches) {
      request()
    }
  }
  function request() {
    if (!canvas.requestPointerLock || requesting || document.pointerLockElement) return
    requesting = true
    try {
      const pending = requestLowLatencyPointerLock(canvas)
      if (pending && typeof pending.finally === 'function') pending.finally(() => { requesting = false })
      else requesting = false
    } catch {
      requesting = false
    }
  }
  document.addEventListener('pointerlockerror', () => { requesting = false }, {signal})
  document.addEventListener('pointerlockchange', () => {
    requesting = false
    const hadLock = locked
    locked = document.pointerLockElement === canvas
    if (locked && !active) document.exitPointerLock()
    if (!locked && active && hadLock) {
      const quiet = suppressMenuUnlock || state.chatOpen || overlayOpen || scoreInteractive
      suppressMenuUnlock = false
      if (quiet) {
        dragging = false
        touch.clear()
      } else {
        release()
        callbacks.onMenu?.()
      }
    } else {
      suppressMenuUnlock = false
    }
  }, {signal})
  function keyboard(e) {
    if (!active) return
    const down = e.type === 'keydown'
    // While chat is open or focus is in any text field, never capture or
    // preventDefault keys so typing never triggers weapons, flight, or UI.
    if (state.chatOpen || isTextTarget(e.target) ||
        (typeof document !== 'undefined' && isTextTarget(document.activeElement))) {
      return
    }
    // Control is a flight key. Handle its combinations with movement in
    // play, leave Command and browser text fields alone, never drop keyup.
    // macOS may swallow keyup while Command is down.
    if (down && e.metaKey) return state.releaseKeys()
    if (down && (e.isComposing || e.altKey)) return
    if (state.key(e.code, down, e.timeStamp, e.repeat)) e.preventDefault()
  }
  window.addEventListener('keydown', keyboard, {signal})
  window.addEventListener('keyup', keyboard, {signal})
  function blur() {
    release()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  window.addEventListener('blur', blur, {signal})
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) blur()
  }, {signal})

  installGameModeGuards({canvas, isActive: () => active && !state.chatOpen && !overlayOpen && !scoreInteractive, signal})
  // Never spawn a native browser context menu during Hold Tab + RMB or while interactive scoreboard is open.
  document.addEventListener('contextmenu', e => {
    if (active && (scoreInteractive || state.scoreHeld)) e.preventDefault()
  }, {signal})

  // Mouse events report secondary button changes while primary is still
  // held. A pointerdown-only handler would lose lock + fire combinations.
  canvas.addEventListener('mousedown', e => {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || e.sourceCapabilities?.firesTouchEvents || e.button > 2) return
    e.preventDefault()
    if (commOpen) {
      if (e.button === 0) callbacks.onCommConfirm?.()
      return
    }
    if (e.button === 2 && state.scoreHeld) {
      state.action('mouse2', 'lock', true)
      return
    }
    if (e.button === 1) {
      state.action('mouse1', 'ping', true)
      state.action('mouse1', 'ping', false)
      return
    }
    dragging = true
    state.action('mouse' + e.button, e.button === 0 ? 'fire' : 'lock', true)
    request()
  }, {signal})
  window.addEventListener('mousedown', e => {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || e.button !== 2 || !state.scoreHeld) return
    if (e.target === canvas) return
    e.preventDefault()
    state.action('mouse2', 'lock', true)
  }, {signal})
  window.addEventListener('mouseup', e => {
    if (!active || e.button === 1 || e.button > 2) return
    state.action('mouse' + e.button, e.button === 0 ? 'fire' : 'lock', false)
    dragging = !!(e.buttons & 3)
  }, {signal})
  document.addEventListener('mousemove', e => {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || !document.hasFocus() || e.sourceCapabilities?.firesTouchEvents) return
    if (commOpen) {
      if (locked || dragging || e.movementX || e.movementY) callbacks.onCommMove?.(e.movementX, e.movementY, e)
      return
    }
    if (!locked && !dragging) return
    // A fallback drag can leave the browser and release outside the window.
    if (!locked) {
      if (!(e.buttons & 1)) state.action('mouse0', 'fire', false)
      if (!(e.buttons & 2)) state.action('mouse2', 'lock', false)
      if (!(e.buttons & 3)) { dragging = false; return }
    }
    state.turn(e.movementX * .00245, -e.movementY * .00245)
  }, {signal})
  canvas.addEventListener('wheel', e => {
    // A trackpad pinch also carries ctrlKey, without a physical dive key.
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || commOpen || e.metaKey || !e.deltaY) return
    e.preventDefault()
    if (e.ctrlKey && !state.controlDown) return
    if (e.timeStamp - lastWheel < 35) return
    if (state.weapon === 5 && state.lockHeld && callbacks.onScopeZoom) {
      // Scroll up zooms IN (2x -> 4x -> 8x -> 16x); scroll down zooms OUT.
      callbacks.onScopeZoom(e.deltaY < 0 ? 1 : -1)
    } else {
      state.cycleWeapon(Math.sign(e.deltaY))
    }
    lastWheel = e.timeStamp
  }, {signal, passive: false})

  function activate(yaw, pitch, weapon = 2, flight = false, stow = false, pvp = false, online = false) {
    release()
    active = true
    setGameModeActive(true)
    state.align(yaw, pitch)
    state.weapon = weapon
    state.stow = stow
    canvas.style.touchAction = 'none'
    canvas.style.cursor = 'crosshair'
    touch.show(flight, pvp, online)
    if (matchMedia('(pointer: fine)').matches && navigator.userActivation?.isActive !== false) request()
  }
  function deactivate() {
    active = locked = false
    setGameModeActive(false)
    release()
    touch.hide()
    Object.assign(canvas.style, old)
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function sample(dt) {
    const command = state.sample(dt, pollPad())
    touch.sync()
    return command
  }
  return {
    sample, activate, deactivate, redeploy: touch.redeploy, align: state.align, rearm: release,
    setChatOpen, setCommOpen, setOverlayOpen, setScoreInteractive, relock,
    get bank() { return state.bank },
    get cover() { return state.cover },
    get passiveShield() { return state.passiveShield },
    get weapon() { return state.weapon },
    get locked() { return active && locked },
    get chatOpen() { return state.chatOpen },
    get commOpen() { return commOpen || state.commOpen },
    get scoreHeld() { return state.scoreHeld },
    get scoreInteractive() { return scoreInteractive },
    get sensitivity() { return state.sensitivity },
    set sensitivity(v) { state.sensitivity = v },
    get aimScale() { return state.aimScale },
    set aimScale(v) { state.aimScale = v },
    dispose() {
      deactivate()
      events.abort()
      touch.dispose()
    }
  }
}
