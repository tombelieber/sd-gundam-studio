// A compact generated stereo impulse. Sparse early wall returns scatter
// into a denser tail. The channels have independent diffusion and damping.
export function room(context, sources, destination) {
  const rate = context.sampleRate
  const response = context.createBuffer(2, Math.ceil(rate * 1.32), rate)
  for (let channel = 0; channel < 2; channel++) {
    let seed = 978631 + channel, mass = 0, air = 0, bass = 0, scatter = 0
    const noise = () => {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0
      return seed / 2147483648
    }
    const data = response.getChannelData(channel)
    for (let i = Math.round((.019 + .009 * channel) * rate); i < data.length; i++) {
      const t = i / rate
      const dense = Math.min(1, t * 3.3)
      const x = Math.abs(noise()) < dense ? noise() : 0
      air += (x - air) * (.43 * Math.exp(-2.1 * t) + .051)
      bass += (air - bass) * .048
      // Sparse returns arrive first. Most of the diffuse energy arrives
      // behind them as the field fills in between opposite walls.
      if (i % 401 === 0) scatter = .21 * noise()
      const rise = Math.min(1, t * 3.4)
      data[i] = (air - bass) * (.064 + rise*rise) * (1 + scatter) * Math.exp(-4.05 * t)
      mass += data[i] * data[i]
    }
    const scale = .61 / Math.sqrt(mass)
    for (let i = 0; i < data.length; i++) data[i] *= scale
  }
  const wet = context.createGain()
  wet.gain.value = .13
  wet.connect(destination)
  const diffusion = context.createConvolver()
  diffusion.normalize = false
  diffusion.buffer = response
  diffusion.connect(wet)
  for (const source of sources) source.connect(diffusion)
  return (at, walls) => wet.gain.setTargetAtTime(.065 + .64 * walls * walls, at, .113)
}
