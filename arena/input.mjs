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

const RAW_SUPPRESS_MS = 120
const monotonicNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? performance.now()
  : Date.now()

export function requestLowLatencyPointerLock(canvas) {
  try {
    const pending = canvas.requestPointerLock({ unadjustedMovement: true })
    if (pending && typeof pending.catch === 'function') {
      return pending.catch(err => {
        if (err?.name === 'NotSupportedError' || err instanceof TypeError) {
          try {
            const retry = canvas.requestPointerLock?.()
            return retry && typeof retry.catch === 'function' ? retry.catch(() => {}) : retry
          } catch {}
        }
      })
    }
    return pending
  } catch (err) {
    if (err?.name === 'NotSupportedError' || err instanceof TypeError) {
      try {
        const retry = canvas.requestPointerLock?.()
        return retry && typeof retry.catch === 'function' ? retry.catch(() => {}) : retry
      } catch {}
    }
    throw err
  }
}

export function readPointerDelta(e) {
  let dx = 0, dy = 0
  if (typeof e?.getCoalescedEvents === 'function') {
    const list = e.getCoalescedEvents()
    if (list && list.length > 0) {
      for (let i = 0; i < list.length; i++) {
        dx += list[i].movementX || 0
        dy += list[i].movementY || 0
      }
      if (dx !== 0 || dy !== 0) return [dx, dy]
    }
  }
  return [e?.movementX || 0, e?.movementY || 0]
}

function isTextTarget(node) {
  if (!node || typeof node !== 'object') return false
  if (node.isContentEditable) return true
  const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (typeof node.matches === 'function' && node.matches('input, textarea, select')) return true
  return false
}

export function input(initialCanvas, callbacks = {}) {
  let canvas = initialCanvas
  const events = new AbortController()
  const {signal} = events
  let active = false, locked = false, requesting = false, dragging = false
  let commOpen = false, overlayOpen = false, scoreInteractive = false, suppressMenuUnlock = false
  const pollPad = () => active && !state.chatOpen && !overlayOpen && !scoreInteractive && document.hasFocus() ? gamepad() : null
  const state = pilotState({...callbacks, pollPad})
  const touch = touchControls(canvas, state, signal, {
    onScoreToggle: callbacks.onScoreToggle,
    onScopeZoom: callbacks.onScopeZoom,
    onScopeZoomSet: callbacks.onScopeZoomSet,
    getTouchSlowdown: () => touchSlowdown,
    ios120Setting: callbacks.ios120,
    onIosLookDelta: (dx, dy) => {
      if (!active || locked || state.chatOpen || overlayOpen || scoreInteractive) return
      if (typeof document !== 'undefined' && document.hidden) return
      const slowdown = Number.isFinite(touchSlowdown) ? Math.max(.45, Math.min(1, touchSlowdown)) : 1
      state.aimAssist = slowdown < 0.99
      const w = typeof innerWidth === 'number' && innerWidth > 0 ? innerWidth : 844
      const speed = (3.4 / Math.min(920, Math.max(340, w * .82))) * slowdown
      state.turn(dx * speed, dy * speed)
    }
  })
  let touchSlowdown = 1
  function syncIosActive() {
    touch.setIosActive?.({
      combat: active,
      paused: state.chatOpen || overlayOpen || scoreInteractive,
      hidden: typeof document !== 'undefined' && Boolean(document.hidden)
    })
  }
  const old = {
    cursor: canvas.style.cursor,
    touchAction: canvas.style.touchAction,
    userSelect: canvas.style.userSelect,
    webkitUserSelect: canvas.style.webkitUserSelect,
    webkitTouchCallout: canvas.style.webkitTouchCallout,
    overscrollBehavior: canvas.style.overscrollBehavior
  }
  let lastWheel = -Infinity
  let lastRawAt = -Infinity, lastPointerAt = -Infinity
  let lastUserLookAt = -Infinity, lastUserLookDx = 0, lastUserLookDy = 0
  function release() {
    state.reset()
    touch.clear()
    dragging = false
    commOpen = false
    overlayOpen = false
    scoreInteractive = false
    suppressMenuUnlock = false
    lastWheel = -Infinity
    lastRawAt = -Infinity
    lastPointerAt = -Infinity
    lastUserLookAt = -Infinity
    lastUserLookDx = 0
    lastUserLookDy = 0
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
    syncIosActive()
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
    syncIosActive()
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
    syncIosActive()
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
    syncIosActive()
  }, {signal})

  installGameModeGuards({canvas, isActive: () => active && !state.chatOpen && !overlayOpen && !scoreInteractive, signal})
  // Never spawn a native browser context menu during Hold Tab + RMB or while interactive scoreboard is open.
  document.addEventListener('contextmenu', e => {
    if (active && (scoreInteractive || state.scoreHeld)) e.preventDefault()
  }, {signal})

  // Mouse events report secondary button changes while primary is still
  // held. A pointerdown-only handler would lose lock + fire combinations.
  function onCanvasMouseDown(e) {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || e.sourceCapabilities?.firesTouchEvents || e.button > 2) return
    e.preventDefault()
    if (commOpen) {
      if (e.button === 0) callbacks.onCommConfirm?.()
      return
    }
    if (e.button === 2 && state.scoreHeld) {
      state.action('mouse2', 'lock', true, true, e.timeStamp)
      return
    }
    if (e.button === 1) {
      state.action('mouse1', 'ping', true, true, e.timeStamp)
      state.action('mouse1', 'ping', false, true, e.timeStamp)
      return
    }
    dragging = true
    state.action('mouse' + e.button, e.button === 0 ? 'fire' : 'lock', true, true, e.timeStamp)
    request()
  }
  function onCanvasWheel(e) {
    // A trackpad pinch also carries ctrlKey, without a physical dive key.
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || commOpen || e.metaKey || !e.deltaY) return
    e.preventDefault()
    if (e.ctrlKey && !state.controlDown) return
    if (e.timeStamp - lastWheel < 35) return
    if (state.weapon === 5 && state.lockHeld && callbacks.onScopeZoom) {
      // Scroll up zooms IN (2x -> 4x -> 8x -> 16x); scroll down zooms OUT.
      callbacks.onScopeZoom(e.deltaY < 0 ? 1 : -1)
    } else {
      state.cycleWeapon(Math.sign(e.deltaY), true, e.timeStamp)
    }
    lastWheel = e.timeStamp
  }
  function onCanvasTouchStart(e) {
    if (active && !state.chatOpen && !overlayOpen && !scoreInteractive) e.preventDefault()
  }
  canvas.addEventListener('mousedown', onCanvasMouseDown, {signal})
  window.addEventListener('mousedown', e => {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || e.button !== 2 || !state.scoreHeld) return
    if (e.target === canvas) return
    e.preventDefault()
    state.action('mouse2', 'lock', true, true, e.timeStamp)
  }, {signal})
  window.addEventListener('mouseup', e => {
    if (!active || e.button === 1 || e.button > 2) return
    state.action('mouse' + e.button, e.button === 0 ? 'fire' : 'lock', false, true, e.timeStamp)
    dragging = !!(e.buttons & 3)
  }, {signal})
  function handleLookMove(e, source) {
    if (!active || state.chatOpen || overlayOpen || scoreInteractive || !document.hasFocus() ||
        e.sourceCapabilities?.firesTouchEvents || e.pointerType === 'touch') return
    const now = monotonicNow()
    if (source === 'raw') {
      lastRawAt = now
    } else if (source === 'pointer') {
      if (now - lastRawAt < RAW_SUPPRESS_MS) return
      lastPointerAt = now
    } else {
      if (now - lastRawAt < RAW_SUPPRESS_MS || now - lastPointerAt < RAW_SUPPRESS_MS) return
    }
    const [dx, dy] = source === 'mouse' ? [e.movementX || 0, e.movementY || 0] : readPointerDelta(e)
    if (commOpen) {
      if (locked || dragging || dx || dy) callbacks.onCommMove?.(dx, dy, e)
      return
    }
    if (!locked && !dragging) return
    // A fallback drag can leave the browser and release outside the window.
    if (!locked) {
      if (!(e.buttons & 1)) state.action('mouse0', 'fire', false, true, e.timeStamp)
      if (!(e.buttons & 2)) state.action('mouse2', 'lock', false, true, e.timeStamp)
      if (!(e.buttons & 3)) { dragging = false; return }
    }
    if (dx || dy) {
      lastUserLookAt = now
      lastUserLookDx = dx
      lastUserLookDy = dy
      state.aimAssist = false
      state.turn(dx * .00245, -dy * .00245)
    }
  }
  const hasRawPointer = typeof document !== 'undefined' &&
    ('onpointerrawupdate' in document || (typeof window !== 'undefined' && 'onpointerrawupdate' in window))
  if (hasRawPointer) {
    document.addEventListener('pointerrawupdate', e => handleLookMove(e, 'raw'), {signal, passive: true})
  }
  document.addEventListener('pointermove', e => handleLookMove(e, 'pointer'), {signal, passive: true})
  document.addEventListener('mousemove', e => handleLookMove(e, 'mouse'), {signal})
  canvas.addEventListener('wheel', onCanvasWheel, {signal, passive: false})

  function rebindCanvas(nextCanvas) {
    if (!nextCanvas || nextCanvas === canvas) return
    try {
      canvas.removeEventListener('mousedown', onCanvasMouseDown)
      canvas.removeEventListener('wheel', onCanvasWheel)
      canvas.removeEventListener('touchstart', onCanvasTouchStart)
    } catch {}
    canvas = nextCanvas
    canvas.addEventListener('mousedown', onCanvasMouseDown, {signal})
    canvas.addEventListener('wheel', onCanvasWheel, {signal, passive: false})
    canvas.addEventListener('touchstart', onCanvasTouchStart, {signal, passive: false})
    if (active) {
      canvas.style.touchAction = 'none'
      canvas.style.cursor = 'crosshair'
      canvas.style.userSelect = 'none'
      canvas.style.webkitUserSelect = 'none'
      canvas.style.webkitTouchCallout = 'none'
      canvas.style.overscrollBehavior = 'none'
    }
    touch.rebindCanvas?.(nextCanvas)
  }

  function activate(yaw, pitch, weapon = 5, flight = false, stow = false, pvp = false, online = false) {
    release()
    active = true
    setGameModeActive(true)
    state.align(yaw, pitch)
    state.weapon = weapon
    state.stow = stow
    touchSlowdown = 1
    canvas.style.touchAction = 'none'
    canvas.style.cursor = 'crosshair'
    canvas.style.userSelect = 'none'
    canvas.style.webkitUserSelect = 'none'
    canvas.style.webkitTouchCallout = 'none'
    canvas.style.overscrollBehavior = 'none'
    touch.show(flight, pvp, online)
    syncIosActive()
    if (matchMedia('(pointer: fine)').matches && navigator.userActivation?.isActive !== false) request()
  }
  function deactivate() {
    active = locked = false
    setGameModeActive(false)
    release()
    touch.hide()
    syncIosActive()
    Object.assign(canvas.style, old)
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function sample(dt) {
    const command = state.sample(dt, pollPad())
    touch.sync()
    return command
  }
  return {
    sample, activate, deactivate, rebindCanvas, redeploy: touch.redeploy, align: state.align, nudge: state.nudge, cancelGuard: state.cancelGuard, rearm: release,
    setChatOpen, setCommOpen, setOverlayOpen, setScoreInteractive, setViewState: touch.setViewState,
    setCombatState: touch.setCombatState,
    setTouchSlowdown(v) {
      touchSlowdown = Number.isFinite(v) ? Math.max(.45, Math.min(1, v)) : 1
      if (touchSlowdown >= 0.99) state.aimAssist = false
    },
    iosPromotion: touch.iosPromotion,
    getIos120State: () => touch.getIos120State(),
    attachIosLookPort: port => touch.attachIosLookPort(port),
    getIosLookPort: () => touch.getIosLookPort(),
    setIos120Setting: setting => touch.setIosActive?.({ setting }),
    relock,
    get bank() { return state.bank },
    get mobilityMode() { return state.mobilityMode },
    get cover() { return state.cover },
    get passiveShield() { return state.passiveShield },
    get passiveShieldEnabled() { return state.passiveShieldEnabled },
    get dragoonMode() { return state.dragoonMode },
    get twinSalvoMode() { return state.twinSalvoMode },
    get guardActive() { return state.guardActive },
    get aimAssist() { return state.aimAssist },
    get autoLock() { return state.autoLock },
    set autoLock(v) { state.autoLock = !!v },
    get lastUserLook() { return { at: lastUserLookAt, dx: lastUserLookDx, dy: lastUserLookDy } },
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
