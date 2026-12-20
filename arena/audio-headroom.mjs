// Web Audio clips the input of a WaveShaper at unity. Reserve room for a
// dry confirmation on top of a compressed ten-pilot volley. The central
// 1025 samples remain unchanged and the new shoulders have matching slope.
const unit = Math.tanh(1)
export const peakLimit = 10 ** (-1 / 20)
const headroom = peakLimit - unit
const rate = (1 - unit * unit) / headroom
export function shoulder(x) {
  if (Math.abs(x) <= 1) return Math.tanh(x)
  return Math.sign(x) * (unit + headroom * Math.tanh(rate * (Math.abs(x) - 1)))
}

export function softStop(context, destination) {
  const input = context.createGain()
  input.gain.value = .4
  const clip = context.createWaveShaper()
  clip.oversample = '4x'
  clip.curve = Float32Array.from({length:2561}, (_, i) => shoulder((i - 1280) / 512))
  input.connect(clip).connect(destination)
  return input
}
