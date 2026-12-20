import { cues } from './audio-cues.mjs'
import { mixer } from './audio-mix.mjs'

// No AudioContext or playback before a gesture. Web Audio may be disabled,
// including on a browser with a perfectly usable renderer.
export function audio() {
  const doc = globalThis.document
  const idle = globalThis.requestIdleCallback && globalThis.cancelIdleCallback
  let context, mix, conduct, timer, warm, disposed = false, volume = .75

  function cancelShots() {
    mix?.stopPreview()
    mix?.stopCharge()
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
  // sooner is produced on demand. Never block unlock on the full sound bank.
  function prepare(deadline) {
    if (disposed) return
    if (!deadline || deadline.didTimeout || deadline.timeRemaining() > 5) {
      if (!mix.warmup()) return
    }
    queue()
  }

  function queue() {
    warm = idle ? globalThis.requestIdleCallback(prepare, {timeout: 320}) : setTimeout(prepare, 65)
  }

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
    if (!state || !me?.hp || state.winner != null) {
      mix?.stopPreview()
      mix?.scopeHum?.(false, 0)
    }
    if (!conduct || !volume || doc?.hidden || context.state !== 'running') return
    conduct(state, events, me, dt, t, camera, weather, inside, scopeCues, collapseImpulses)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearTimeout(timer)
    if (idle && warm != null) globalThis.cancelIdleCallback(warm)
    else clearTimeout(warm)
    doc?.removeEventListener('visibilitychange', adjust)
    context?.close().catch(() => {})
    mix = conduct = context = null
  }

  return { unlock, setVolume, update, dispose, cancelShots }
}
