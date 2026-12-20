import { paths, returnPan } from './audio-paths.mjs'
import { fadePreview } from './shot-sound.mjs'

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

export function reflections(context, sink) {
  const pool = []
  let pilot, view, damage
  return {
    listen(me, camera, rows) {
      pilot = me
      view = camera
      damage = rows
      if (!pilot) return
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
    }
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
