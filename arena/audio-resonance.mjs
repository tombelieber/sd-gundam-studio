// Excite a moving band of air with turbulent noise. Q controls the width:
// a broad cavity gives the pressure front, a narrow one the hot inner jet.
// Each point is [seconds from the start, centre frequency, amplitude].
export function resonance(samples, rate, noise) {
  const seconds = t => Math.round(t * rate)
  function flow(at, q, amount, points, flutter = .18) {
    const start = seconds(at)
    let first = 0, low = 0, band = 0, wind = 0, rumble = 0
    const k = 1 / q
    for (let i = 1; i < points.length; i++) {
      const [, from, level] = points[i - 1]
      const [t, to, target] = points[i]
      const end = seconds(t)
      const count = end - first
      if (count < 1) continue
      const change = (to - from) / count
      const slope = (target - level) / count
      let hz = from, amp = level
      // Refresh coefficients once per 1/2000 s. Preserve both integrators
      // between strokes so the resonator keeps ringing as the aperture moves.
      for (let j = first; j < end; j += 12) {
        const stop = Math.min(j + 12, end)
        wind += (noise() - wind) * .172
        rumble += (noise() - rumble) * .028
        const frequency = hz * (1 + wind * flutter)
        const g = Math.tan(Math.PI * frequency / rate)
        const a = 1 / (1 + g * (g + k))
        const b = g * a
        const c = g * b
        const gain = amount * k * Math.sqrt(q * 1120 / frequency) * (1 + 2.2 * rumble)
        for (let m = j; m < stop; m++) {
          const pressure = noise() - low
          const v = a * band + b * pressure
          low += 2 * (b * band + c * pressure)
          band = 2 * v - band
          samples[start + m] += gain * amp * v
          hz += change
          amp += slope
        }
      }
      first = end
    }
  }

  // Mixture of short hard cracks and longer grains of grit. Timing is
  // deterministic inside one patch and varies between weapon families.
  function grit(at, span, count, gain, brightness = .5) {
    for (let j = 0; j < count; j++) {
      const t = (j + .5 + .39 * noise()) / count
      const start = seconds(at + span * t * t)
      const size = seconds(.008 + .035 * (noise() + 1))
      const fall = Math.exp(-6.8 / size)
      const a = Math.min(.98, brightness * (1 + .46 * noise()))
      let env = gain * (1 - .71 * t) * (1 + .41 * noise())
      let high = 0, low = 0
      for (let i = 0; i < size; i++) {
        high += (noise() - high) * a
        low += (high - low) * a * .32
        samples[start + i] += (high - low) * env * Math.min(1, i / 7)
        env *= fall
      }
    }
  }
  // Three imperfectly synchronised, asymmetric cycles thicken the bottom
  // two octaves. A fluttering load keeps a long discharge from sitting on
  // one stable pitch, and the overtones survive on a small speaker.
  function motor(at, gain, points) {
    const offset = seconds(at)
    for (const [speed, duty] of [[.935,.31], [1,.21], [1.079,.41]]) {
      let phase = .5 + noise() * .42, drift = 0, first = 0
      for (let i = 1; i < points.length; i++) {
        const [, from, start] = points[i - 1], [t, to, level] = points[i]
        const end = seconds(t), count = end - first
        let hz = from, amp = start
        for (let j = first; j < end; j++) {
          drift += (noise() - drift) * .054
          phase += (hz * speed / rate) * (1 + drift * .39)
          if (phase >= 1) phase--
          const value = phase < duty ? phase / duty : (1 - phase) / (1 - duty)
          samples[offset + j] += gain * amp * (value - .5)
          hz += (to - from) / count
          amp += (level - start) / count
        }
        first = end
      }
    }
  }
  return { flow, grit, motor }
}
