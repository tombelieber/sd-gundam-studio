import { paths, returnPan } from './audio-paths.mjs'
import { fadePreview } from './shot-sound.mjs'
import { traceStructures } from './destruction.mjs'
import { CANYON_DEFAULT_PROBE_SPAN, computeCanyonParams } from './audio-canyon-worklet.mjs'

const CANYON_PROBE_NORMALS = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const _probeOrigin = { x: 0, y: 0, z: 0 }
const _probeEnd = { x: 0, y: 0, z: 0 }

/**
 * Casts 4 cheap horizontal canyon-wall distance probes (+X, -X, +Z, -Z) against
 * the district/map geometry into a pre-allocated Float32Array(4) (0 heap allocs).
 */
export function probeCanyonDistances(me, rows, out, span = CANYON_DEFAULT_PROBE_SPAN) {
  if (!me || !out || out.length < 4) return out
  _probeOrigin.x = me.x
  _probeOrigin.y = (me.y || 0) + 1.6
  _probeOrigin.z = me.z
  for (let i = 0; i < 4; i++) {
    const dir = CANYON_PROBE_NORMALS[i]
    _probeEnd.x = me.x + dir[0] * span
    _probeEnd.y = _probeOrigin.y
    _probeEnd.z = me.z + dir[1] * span
    const t = traceStructures(_probeOrigin, _probeEnd, rows)
    out[i] = span * (Number.isFinite(t) ? t : 1)
  }
  return out
}

function isSameOriginUrl(url) {
  if (typeof url !== 'string' || !url) return false
  if (url.startsWith('/') && !url.startsWith('//')) return true
  try {
    const origin = globalThis.location?.origin
    return Boolean(origin && new URL(url, origin).origin === origin)
  } catch {
    return false
  }
}

/**
 * Off-main-thread AudioWorklet urban canyon early-reflection bus with graceful
 * Biquad/DelayNode multi-tap fallback when AudioWorklet is unavailable or blocked.
 */
export function createCanyonReflectionBus(context, sink, moduleUrl = null) {
  const canTryWorklet = Boolean(
    context?.audioWorklet &&
    typeof context.audioWorklet.addModule === 'function' &&
    typeof globalThis.AudioWorkletNode === 'function' &&
    isSameOriginUrl(moduleUrl)
  )
  let workletNode = null
  let workletReady = false
  let fallbackTaps = null
  let fallbackWet = null
  let fallbackShelf = null
  const inputNode = typeof context.createGain === 'function' ? context.createGain() : sink

  function ensureFallback() {
    if (fallbackTaps || typeof context.createDelay !== 'function' || typeof context.createBiquadFilter !== 'function' || typeof context.createGain !== 'function') {
      return Boolean(fallbackTaps)
    }
    try {
      const shelf = context.createBiquadFilter()
      shelf.type = 'highshelf'
      shelf.frequency.value = 3200
      shelf.gain.value = -4
      const wet = context.createGain()
      wet.gain.value = 0
      const taps = []
      for (let i = 0; i < 4; i++) {
        const delay = context.createDelay(0.1)
        delay.delayTime.value = 0.02 + i * 0.012
        const g = context.createGain()
        g.gain.value = 0
        inputNode.connect(delay).connect(g).connect(shelf)
        taps.push({ delay, gain: g })
      }
      shelf.connect(wet).connect(sink)
      fallbackTaps = taps
      fallbackWet = wet
      fallbackShelf = shelf
      return true
    } catch {
      return false
    }
  }

  ensureFallback()

  if (canTryWorklet) {
    context.audioWorklet.addModule(moduleUrl).then(() => {
      try {
        const node = new globalThis.AudioWorkletNode(context, 'canyon-early-reflections', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        })
        if (inputNode !== sink) inputNode.connect(node)
        node.connect(sink)
        workletNode = node
        workletReady = true
        if (fallbackWet?.gain) fallbackWet.gain.setTargetAtTime(0, context.currentTime, 0.02)
      } catch {
        workletReady = false
      }
    }).catch(() => {
      workletReady = false
    })
  }

  function applyParams(params) {
    if (!params) return
    if (workletReady && workletNode?.port) {
      try {
        workletNode.port.postMessage({
          type: 'params',
          delaysMs: [params.delaysMs[0], params.delaysMs[1], params.delaysMs[2], params.delaysMs[3]],
          gains: [params.gains[0], params.gains[1], params.gains[2], params.gains[3]],
          cutoffHz: params.cutoffHz,
          wet: params.wet,
        })
      } catch {}
      return
    }
    if (!fallbackTaps) return
    const now = context.currentTime || 0
    if (fallbackShelf?.gain?.setTargetAtTime) {
      fallbackShelf.frequency.setTargetAtTime(params.cutoffHz, now, 0.04)
      fallbackShelf.gain.setTargetAtTime(params.highShelfDb, now, 0.04)
    }
    if (fallbackWet?.gain?.setTargetAtTime) {
      fallbackWet.gain.setTargetAtTime(params.wet, now, 0.04)
    }
    for (let i = 0; i < 4; i++) {
      const tap = fallbackTaps[i]
      tap.delay.delayTime.setTargetAtTime(params.delaysMs[i] * 0.001, now, 0.04)
      tap.gain.gain.setTargetAtTime(params.gains[i], now, 0.04)
    }
  }

  return {
    get mode() { return workletReady ? 'worklet' : (fallbackTaps ? 'fallback' : 'noop') },
    input: inputNode,
    applyParams,
  }
}

// Shape the first reflected pressure front instead of re-triggering a
// complete gun and reward through a moving delay line. Sources reference
// the same cached sample. A later shot cannot bend an earlier echo's pitch.
function tap(context, sink) {
  const high = context.createBiquadFilter()
  high.type = 'highpass'
  high.frequency.value = 115
  high.Q.value = .54
  const low = context.createBiquadFilter()
  low.Q.value = .63
  const beam = context.createStereoPanner()
  const trim = context.createGain()
  high.connect(low).connect(beam).connect(trim).connect(sink)
  return {high, low, beam, trim, end: -1}
}

export const weapons = new Set(['shot','rails','core','burst','linked','sniperShot','missile','remoteGun','sidearm','repeatLeft','repeater'])

export function reflections(context, sink, options = null) {
  const pool = []
  let pilot, view, damage
  const canyonDists = new Float32Array(4)
  const canyonParams = computeCanyonParams(14, 14, 14, 14, CANYON_DEFAULT_PROBE_SPAN)
  const canyonUrl = options?.canyonWorkletUrl ?? globalThis.__ARENA_ASSET_PATHS__?.canyonWorklet ?? null
  const canyonBus = createCanyonReflectionBus(context, sink, canyonUrl)
  let listenTick = 0
  return {
    listen(me, camera, rows) {
      pilot = me
      view = camera
      damage = rows
      if (!pilot) return
      // Probe 4 horizontal canyon walls once every 4 ticks (0 allocs).
      if ((listenTick++ & 3) === 0 && canyonBus.mode !== 'noop') {
        probeCanyonDistances(me, rows, canyonDists, CANYON_DEFAULT_PROBE_SPAN)
        computeCanyonParams(canyonDists[0], canyonDists[1], canyonDists[2], canyonDists[3], CANYON_DEFAULT_PROBE_SPAN, canyonParams)
        canyonBus.applyParams(canyonParams)
      }
      const now = context.currentTime
      for (const channel of pool) {
        if (channel.end <= now) continue
        const {ray, beam} = channel
        const pan = returnPan(ray, camera, me.yaw)
        if (Math.abs(pan - ray.pan) < .02) continue
        // A pending bounce can move immediately. Ease a sounding one
        // across the listener without retiming or bending the report.
        if (now < channel.start) beam.pan.setValueAtTime(pan, now)
        else beam.pan.setTargetAtTime(pan, now, .012)
        ray.pan = pan
      }
    },
    stopPreview(now, seq) {
      for (const voice of pool) fadePreview(voice, voice.trim.gain, now, seq)
    },
    fire(name, buffer, onset, pitch, level, preview) {
      if (!pilot) return
      const volley = name === 'repeater' || name === 'repeatLeft'
      for (const ray of paths(pilot, view, damage)) {
        if (volley && ray.material !== 'wall') continue
        let channel = pool.find(tap => tap.end <= onset)
        if (!channel && pool.length < 12) {
          channel = tap(context, sink)
          pool.push(channel)
        }
        if (!channel) return
        const start = onset + ray.seconds
        const tail = volley ? .17 : ray.material === 'wall' ? .47 : .371
        const power = level * ray.gain * (volley ? .63 : 1)
        const echo = context.createBufferSource()
        echo.onended = () => echo.disconnect()
        channel.preview = preview
        channel.source = preview ? echo : null
        echo.buffer = buffer
        echo.playbackRate.value = pitch
        echo.connect(channel.high)
        channel.low.frequency.cancelScheduledValues?.(onset)
        channel.low.frequency.setValueAtTime(ray.hz, start)
        channel.ray = ray
        channel.start = start
        channel.beam.pan.cancelScheduledValues?.(onset)
        channel.beam.pan.setValueAtTime(ray.pan, onset)
        channel.trim.gain.cancelScheduledValues?.(onset)
        channel.trim.gain.setValueAtTime(power, start)
        channel.trim.gain.setTargetAtTime(0, start + tail*.34, tail*.105)
        echo.start(start, 0, tail*pitch)
        channel.end = start + tail + .008
      }
    },
    get canyon() { return canyonParams },
    get canyonMode() { return canyonBus.mode }
  }
}

// In the canopy, boost the hull's transfer band and soften airborne highs.
// Dry confirmation, finishing and navigation signals bypass the shield.
export function canopy(context, world, pilot, surface, sink) {
  const eq = (type, hz, width = 1) => {
    const f = context.createBiquadFilter()
    f.type = type
    f.frequency.value = hz
    f.Q.value = width
    return f
  }
  const air = eq('highshelf', 1800)
  const visor = eq('highshelf', 2300)
  const body = eq('peaking', 167, 1.12)
  const hull = eq('peaking', 653, 2.1)
  const reflected = context.createGain()
  reflected.gain.value = 0
  const delay = context.createDelay(.02)
  delay.delayTime.value = .009
  world.connect(air)
  surface.connect(air)
  air.connect(sink)
  pilot.connect(visor).connect(body).connect(hull).connect(sink)
  hull.connect(delay).connect(eq('bandpass', 820, .79)).connect(reflected).connect(sink)
  const curves = [[air.gain, -8], [visor.gain, -4.8], [body.gain, 2.65], [hull.gain, 1.4], [reflected.gain, .14]]
  let inside = false
  return active => {
    if (inside === active) return
    inside = active
    const now = context.currentTime
    for (const [p, value] of curves) {
      p.setTargetAtTime(inside ? value : 0, now, .035)
    }
  }
}
