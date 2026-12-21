import { cues } from './audio-cues.mjs'
import { mixer } from './audio-mix.mjs'

const GESTURE_EVENTS = ['pointerdown', 'touchstart', 'keydown']

export function attachGestureUnlock(target = globalThis.window, onGesture) {
  if (!target?.addEventListener || typeof onGesture !== 'function') return () => {}
  const opts = { capture: true, passive: true }
  const handler = () => { onGesture() }
  for (const type of GESTURE_EVENTS) target.addEventListener(type, handler, opts)
  return () => {
    for (const type of GESTURE_EVENTS) target.removeEventListener(type, handler, opts)
  }
}

// No AudioContext or playback before a gesture. Web Audio may be disabled,
// including on a browser with a perfectly usable renderer.
export function audio() {
  const doc = globalThis.document
  const idle = globalThis.requestIdleCallback && globalThis.cancelIdleCallback
  let context, mix, conduct, timer, warm, disposed = false, activePlay = false, volume = .75
  let detachGesture = null

  function cancelShots() {
    mix?.stopPreview()
    mix?.stopCharge()
  }

  function recoverOnGesture() {
    if (disposed || !volume || doc?.hidden) return
    if (!context) {
      unlock()
      return
    }
    // Recover from both iOS Safari 'interrupted' and 'suspended' states.
    if (context.state !== 'running') context.resume().catch(() => {})
  }

  function bindGesture(target = globalThis.window) {
    detachGesture?.()
    detachGesture = attachGestureUnlock(target, recoverOnGesture)
    return detachGesture
  }

  function adjust() {
    if (!context || disposed) return
    clearTimeout(timer)
    const silent = doc?.hidden || !volume
    mix.volume(silent ? 0 : volume)
    if (silent) {
      cancelShots()
      timer = setTimeout(() => context.suspend().catch(() => {}), 140)
    } else if (context.state !== 'running') context.resume().catch(() => {})
  }

  // Prime just one uncommon patch between frames. Any cue the pilot needs
  // sooner is produced on demand. Never block active gameplay on timeout.
  function prepare(deadline) {
    if (disposed) return
    const hasIdleRoom = !deadline
      ? !activePlay
      : activePlay
        ? (!deadline.didTimeout && deadline.timeRemaining() >= 12)
        : (deadline.didTimeout || deadline.timeRemaining() > 5)
    if (hasIdleRoom) {
      if (!mix.warmup()) return
    }
    queue()
  }

  function queue() {
    warm = idle
      ? globalThis.requestIdleCallback(prepare, {timeout: activePlay ? 1500 : 320})
      : setTimeout(prepare, activePlay ? 250 : 65)
  }

  // Automatically wire iOS/browser gesture recovery on init.
  bindGesture()

  async function unlock() {
    if (disposed || !volume) return false
    try {
      if (!context) {
        const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
        if (!Audio) return false
        context = new Audio({ latencyHint: 'interactive' })
        mix = mixer(context)
        conduct = cues(mix)
        doc?.addEventListener('visibilitychange', adjust)
        queue()
      }
      if (context.state !== 'running' && !doc?.hidden && volume) await context.resume()
      adjust()
      return context.state === 'running'
    } catch {
      if (!mix && context) {
        context.close().catch(() => {})
        context = null
      }
      return false
    }
  }

  function setVolume(value) {
    if (!Number.isFinite(value)) return
    volume = Math.max(0, Math.min(1, value))
    adjust()
  }

  function update(state, events, me, dt, t, camera, weather, inside, scopeCues, collapseImpulses) {
    const active = Boolean(state && me?.hp && state.winner == null)
    activePlay = active
    if (!active) {
      mix?.stopPreview()
      mix?.scopeHum?.(false, 0)
      mix?.setIdle?.(true)
    } else {
      mix?.setIdle?.(false)
    }
    if (!conduct || !volume || doc?.hidden || context.state !== 'running') return
    conduct(state, events, me, dt, t, camera, weather, inside, scopeCues, collapseImpulses)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    detachGesture?.()
    detachGesture = null
    clearTimeout(timer)
    if (idle && warm != null) globalThis.cancelIdleCallback(warm)
    else clearTimeout(warm)
    doc?.removeEventListener('visibilitychange', adjust)
    context?.close().catch(() => {})
    mix = conduct = context = null
  }

  return { unlock, setVolume, update, dispose, cancelShots, attachGestureUnlock: bindGesture }
}
