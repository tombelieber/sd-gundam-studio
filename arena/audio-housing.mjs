import { resonance } from './audio-resonance.mjs'

// A second, slower pressure front. The rails slide back to their stops
// before the escaping gas has settled. The beam's sheath vents outwards.
function vent(name, wet, rate) {
  let seed = 81611
  const s = resonance(wet, rate, () => {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    return seed / 2147483648
  })
  if (name === 'rails') {
    s.flow(.062, 1.86, .97, [
      [0, 3100, 0], [.011, 3810, 1], [.041, 3220, .61], [.169, 3110, .35],
      [.226, 3670, .58], [.362, 2910, .41], [.524, 2740, 0]
    ], .42)
    s.flow(.107, 2.08, 1.08, [
      [0, 571, 0], [.042, 402, .79], [.134, 517, .86], [.179, 346, .62],
      [.213, 392, .87], [.331, 367, .73], [.472, 271, .23], [.591, 214, 0]
    ], .24)
    s.flow(.055, 3.17, 1.38, [
      [0, 864, 0], [.005, 614, 1], [.027, 489, .8], [.052, 341, .73], [.117, 228, 0]
    ], .24)
    s.grit(.196, .246, 14, .96, .68)
    s.grit(.274, .201, 5, 1.2, .41)
  } else {
    s.flow(.014, 2.72, 1.34, [
      [0, 587, 0], [.018, 456, .94], [.149, 371, .73], [.218, 235, .83],
      [.294, 211, 1], [.424, 157, .87], [.682, 119, .63], [.91, 95, 0]
    ], .24)
    s.motor(.17, .91, [
      [0, 274, 0], [.036, 236, .48], [.149, 144, .63], [.302, 129, 1],
      [.436, 121, .81], [.628, 97, .42], [.746, 74, 0]
    ])
    s.flow(.038, 5.7, .68, [
      [0, 4760, 0], [.029, 4850, .83], [.183, 3260, .69],
      [.365, 2810, 1], [.434, 3500, .99], [.592, 4150, .35], [.798, 2920, 0]
    ], .25)
  }
}

// The first mount loads, then the return stroke unloads it. Each mode
// starts from the change in force, so the plate can flex through zero.
function railReturn(wet, dry, rate) {
  const a = Math.round(rate * .057), b = Math.round(rate * .129)
  const fall = 1 / (rate * .36)
  for (const [hz, decay, gain] of [
    [131, .084, -.43], [147, .099, .54], [217, .078, -.64], [239, .069, .55],
    [367, .083, -.85], [571, .064, .8], [823, .052, -.69], [1461, .043, 1.23]
  ]) {
    const loss = Math.exp(-1 / (rate * decay))
    const spring = 2 * loss * Math.cos(2 * Math.PI * hz / rate)
    const load = .0071 * gain
    const drag = loss * loss
    let prev = 0, older = 0
    for (let i = 0; i < wet.length - b; i++) {
      const pressure = dry[i] * Math.max(0, 1 - i * fall)
      const flex = spring * prev - drag * older + pressure
      const vibration = (flex - prev) * load
      wet[i + a] += vibration * .41
      wet[i + b] -= vibration
      older = prev
      prev = flex
    }
  }
}

// Only the pilot hears the direct path across the weapon housing. The
// environment and other pilots still receive one point source. Bake it
// on the original clock so a rejected prediction cuts the entire wave.
export function housing(context, name, samples, rate) {
  if (name !== 'rails' && name !== 'linked' && name !== 'sniperShot') return
  const rail = name === 'rails'
  const width = rail ? .63 : .72
  const buffer = context.createBuffer(2, samples.length, rate)
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const [a, b, c, d, e] = [.00171, .00371, .00679, .01129, .01796].map(t => Math.round(t * rate))
  const scatter = Math.round(rate * .00246)
  const delay = new Float32Array(samples.length + e), diffuse = new Float32Array(scatter)
  const pole = Math.tan(Math.PI * 1450 / rate)
  const high = (1 - pole) / (1 + pole), step = 1 / (1 + pole)
  const top = Math.tan(Math.PI * 6400 / rate)
  const low = (1 - top) / (1 + top), roll = top / (1 + top)
  const wet = new Float32Array(samples.length)
  if (rail) railReturn(wet, samples, rate)
  vent(name, wet, rate)
  const release = Math.round(rate * .024)
  const sustain = rail ? .93 : .905
  let j = 0, z = 0, v = 0, w = 0, band = 0
  for (let i = 0; i < samples.length; i++) {
    const tail = Math.min(1, (samples.length - i - 1) / release)
    const dry = samples[i]
    const t = i / rate
    // Leave the onset intact, then expose the gap between the pistons.
    const mix = Math.max(0, Math.min(1, (t - .02) * 100))
    let envelope = 1 - (1 - sustain) * mix
    if (rail && t > .022 && t < .098) {
      const valley = Math.max(0, Math.min(1, (t - .022) / .011, (.057 - t) / .007))
      const rise = Math.max(0, Math.min(1, (t - .052) / .006, (.098 - t) / .024))
      envelope += rise * .2 - valley * .52
    }
    const mid = (dry + .71 * (1 - dry*dry) * Math.tanh(wet[i]) * tail * mix) * envelope
    const h = high * v + step * (mid - z)
    const k = high * w + step * (h - v)
    band = low * band + roll * (k + w)
    z = mid
    v = h
    w = k
    // Opposite signs keep these short, filtered returns out of mono.
    const p = i + e
    delay[p] = band
    const tap = .42*delay[p - a] - .35*delay[p - b] + .28*delay[p - c] - .21*delay[p - d] + .15*delay[p - e]
    const wave = diffuse[j] + .42*tap
    diffuse[j] = tap - .42*wave
    if (++j === scatter) j = 0
    const side = wave * width * tail
    // The stereo panner adds no centre trim to two-channel sources.
    left[i] = (mid + side) * Math.SQRT1_2
    right[i] = (mid - side) * Math.SQRT1_2
  }
  return buffer
}
