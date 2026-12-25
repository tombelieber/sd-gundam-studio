// Off-main-thread AudioWorkletProcessor & pure DSP core for Urban Canyon Early Reflections
// plus physical radial-velocity Fly-By Doppler helpers.
//
// Loaded via same-origin content-addressed ES module URL under strict /play CSP
// (zero 'unsafe-eval', zero data:/blob: scripts). Falls back gracefully to Web Audio
// DelayNode/BiquadFilter multi-tap processing when AudioWorklet is unavailable.

export const CANYON_MIN_DELAY_MS = 12
export const CANYON_MAX_DELAY_MS = 85
export const CANYON_SPEED_OF_SOUND = 343 / 5 // 5m per survey unit = 68.6 u/s
export const CANYON_DEFAULT_PROBE_SPAN = 14
export const CANYON_TAP_COUNT = 4
export const DOPPLER_MIN_RATIO = 0.82
export const DOPPLER_MAX_RATIO = 1.22

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v)
}

/**
 * Physical radial-velocity Doppler pitch shift:
 *   f' / f = c / (c + v_rel)
 * where v_rel > 0 = receding (lower pitch), v_rel < 0 = approaching (higher pitch).
 * Strictly clamped to [0.82, 1.22] and NaN/Infinity-safe (returns 1.0).
 */
export function computeDopplerRatio(radialVelocity, speedOfSound = CANYON_SPEED_OF_SOUND) {
  if (!Number.isFinite(radialVelocity) || !Number.isFinite(speedOfSound) || speedOfSound <= 1e-3) {
    return 1.0
  }
  const denom = speedOfSound + radialVelocity
  if (denom <= 1e-3) return DOPPLER_MAX_RATIO
  const ratio = speedOfSound / denom
  if (!Number.isFinite(ratio)) return 1.0
  return clamp(ratio, DOPPLER_MIN_RATIO, DOPPLER_MAX_RATIO)
}

/**
 * Maps 4 horizontal canyon-wall probe distances (+X, -X, +Z, -Z) into bounded
 * 4-tap early-reflection parameters: delay times strictly in [12, 85] ms,
 * wall-absorption high-shelf cutoff, and openness-scaled wet gain.
 * Writes into optional pre-allocated `out` object (0 heap allocations on hot path).
 */
export function computeCanyonParams(dPosX, dNegX, dPosZ, dNegZ, maxProbe = CANYON_DEFAULT_PROBE_SPAN, out = null) {
  const span = Math.max(1, Number.isFinite(maxProbe) ? maxProbe : CANYON_DEFAULT_PROBE_SPAN)
  const a = clamp(Number.isFinite(dPosX) ? dPosX : span, 0.25, span)
  const b = clamp(Number.isFinite(dNegX) ? dNegX : span, 0.25, span)
  const c = clamp(Number.isFinite(dPosZ) ? dPosZ : span, 0.25, span)
  const d = clamp(Number.isFinite(dNegZ) ? dNegZ : span, 0.25, span)

  const avgDist = (a + b + c + d) * 0.25
  const openness = clamp(avgDist / span, 0, 1)
  const enclosure = 1 - openness
  const widthX = a + b
  const widthZ = c + d
  const canyonWidth = Math.min(widthX, widthZ)

  // Convert round-trip acoustic travel (2 * d / c) into ms, clamped strictly to [12, 85] ms.
  const toMs = dist => clamp((2 * dist / CANYON_SPEED_OF_SOUND) * 1000, CANYON_MIN_DELAY_MS, CANYON_MAX_DELAY_MS)
  const d0 = toMs(a)
  const d1 = toMs(b)
  const d2 = toMs(c)
  const d3 = toMs(d)

  // Narrow urban canyons keep bright hard-wall slaps; wide open harbour lowers wet gain & treble.
  const g0 = (a < span * 0.99 ? 0.34 / (1 + a * 0.11) : 0)
  const g1 = (b < span * 0.99 ? 0.34 / (1 + b * 0.11) : 0)
  const g2 = (c < span * 0.99 ? 0.32 / (1 + c * 0.11) : 0)
  const g3 = (d < span * 0.99 ? 0.32 / (1 + d * 0.11) : 0)

  const cutoffHz = clamp(1800 + enclosure * 3400, 1400, 5600)
  const highShelfDb = clamp(-(2.5 + openness * 6.5), -10, -1.5)
  const wet = clamp(enclosure * 0.52, 0, 0.55)

  const target = out || {
    delaysMs: new Float32Array(CANYON_TAP_COUNT),
    gains: new Float32Array(CANYON_TAP_COUNT),
    cutoffHz: 3200,
    highShelfDb: -4,
    wet: 0,
    openness: 1,
    canyonWidth: span * 2,
  }
  target.delaysMs[0] = d0
  target.delaysMs[1] = d1
  target.delaysMs[2] = d2
  target.delaysMs[3] = d3
  target.gains[0] = g0
  target.gains[1] = g1
  target.gains[2] = g2
  target.gains[3] = g3
  target.cutoffHz = cutoffHz
  target.highShelfDb = highShelfDb
  target.wet = wet
  target.openness = openness
  target.canyonWidth = canyonWidth
  return target
}

/**
 * Pure zero-alloc multi-tap early-reflection DSP core shared by AudioWorkletProcessor
 * and Node unit tests. Guarantees finite bounded output (zero NaN, zero clipping).
 */
export class CanyonEarlyReflectionDSP {
  constructor(sampleRate = 48000) {
    this.sampleRate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 48000
    this.maxDelaySamples = Math.ceil((CANYON_MAX_DELAY_MS / 1000) * this.sampleRate) + 64
    this.bufs = Array.from({ length: CANYON_TAP_COUNT }, () => new Float32Array(this.maxDelaySamples))
    this.writeIdx = 0
    this.lpState = new Float32Array(CANYON_TAP_COUNT)
    this.curDelays = new Float32Array(CANYON_TAP_COUNT)
    this.tgtDelays = new Float32Array(CANYON_TAP_COUNT)
    this.curGains = new Float32Array(CANYON_TAP_COUNT)
    this.tgtGains = new Float32Array(CANYON_TAP_COUNT)
    this.curWet = 0
    this.tgtWet = 0
    this.alpha = 0.35

    const defDelays = [18, 26, 39, 54]
    for (let i = 0; i < CANYON_TAP_COUNT; i++) {
      this.curDelays[i] = defDelays[i] * 0.001 * this.sampleRate
      this.tgtDelays[i] = this.curDelays[i]
      this.curGains[i] = 0
      this.tgtGains[i] = 0
    }
  }

  setParams(params) {
    if (!params) return
    const sr = this.sampleRate
    const maxS = this.maxDelaySamples - 2
    const minS = (CANYON_MIN_DELAY_MS / 1000) * sr
    if (params.delaysMs) {
      for (let i = 0; i < CANYON_TAP_COUNT; i++) {
        const ms = Number(params.delaysMs[i])
        const clampedMs = Number.isFinite(ms) ? clamp(ms, CANYON_MIN_DELAY_MS, CANYON_MAX_DELAY_MS) : 24
        this.tgtDelays[i] = clamp((clampedMs / 1000) * sr, minS, maxS)
      }
    }
    if (params.gains) {
      for (let i = 0; i < CANYON_TAP_COUNT; i++) {
        const g = Number(params.gains[i])
        this.tgtGains[i] = Number.isFinite(g) ? clamp(g, 0, 0.45) : 0
      }
    }
    if (Number.isFinite(params.wet)) {
      this.tgtWet = clamp(params.wet, 0, 0.6)
    }
    if (Number.isFinite(params.cutoffHz)) {
      const fc = clamp(params.cutoffHz, 600, Math.min(8000, sr * 0.42))
      this.alpha = clamp(1 - Math.exp((-2 * Math.PI * fc) / sr), 0.02, 0.96)
    }
  }

  reset() {
    for (let i = 0; i < CANYON_TAP_COUNT; i++) {
      this.bufs[i].fill(0)
      this.lpState[i] = 0
    }
    this.writeIdx = 0
  }

  processBlock(inL, inR, outL, outR) {
    const len = Math.min(inL.length, outL.length)
    const maxS = this.maxDelaySamples
    const bufs = this.bufs
    const lp = this.lpState
    const curD = this.curDelays
    const tgtD = this.tgtDelays
    const curG = this.curGains
    const tgtG = this.tgtGains
    const alpha = this.alpha
    const invAlpha = 1 - alpha
    const smooth = 0.0025
    let wet = this.curWet
    const tgtWet = this.tgtWet
    let wIdx = this.writeIdx

    for (let n = 0; n < len; n++) {
      const xL = Number.isFinite(inL[n]) ? inL[n] : 0
      const xR = (inR && Number.isFinite(inR[n])) ? inR[n] : xL
      const mono = 0.5 * (xL + xR)

      // Smooth delay/gain updates to avoid zipper noise when canyon width changes.
      wet += (tgtWet - wet) * smooth
      let sumL = 0
      let sumR = 0
      for (let t = 0; t < CANYON_TAP_COUNT; t++) {
        curD[t] += (tgtD[t] - curD[t]) * smooth
        curG[t] += (tgtG[t] - curG[t]) * smooth
        const buf = bufs[t]
        buf[wIdx] = mono
        let rPos = wIdx - curD[t]
        if (rPos < 0) rPos += maxS
        const r0 = rPos | 0
        const r1 = r0 + 1 < maxS ? r0 + 1 : 0
        const frac = rPos - r0
        const raw = buf[r0] + (buf[r1] - buf[r0]) * frac
        // 1-pole wall-absorption lowpass damping
        const filt = lp[t] * invAlpha + raw * alpha
        lp[t] = Number.isFinite(filt) ? filt : 0
        const tapOut = lp[t] * curG[t]
        // Alternate stereo spread (+X left-ish, -X right-ish, +Z/-Z balanced)
        if (t === 0) { sumL += tapOut * 0.9; sumR += tapOut * 0.35 }
        else if (t === 1) { sumL += tapOut * 0.35; sumR += tapOut * 0.9 }
        else if (t === 2) { sumL += tapOut * 0.7; sumR += tapOut * 0.55 }
        else { sumL += tapOut * 0.55; sumR += tapOut * 0.7 }
      }

      wIdx = wIdx + 1 < maxS ? wIdx + 1 : 0
      // Soft limiter protects output strictly within [-1, 1] with zero clipping.
      const yL = xL + sumL * wet
      const yR = xR + sumR * wet
      outL[n] = Math.tanh(Number.isFinite(yL) ? yL : 0)
      if (outR) outR[n] = Math.tanh(Number.isFinite(yR) ? yR : 0)
    }

    this.curWet = wet
    this.writeIdx = wIdx
  }
}

// Register processor ONLY inside an AudioWorkletGlobalScope.
if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
  class CanyonEarlyReflectionsProcessor extends AudioWorkletProcessor {
    constructor() {
      super()
      const sr = typeof sampleRate === 'number' ? sampleRate : 48000
      this.dsp = new CanyonEarlyReflectionDSP(sr)
      this.port.onmessage = ev => {
        if (ev?.data?.type === 'params') {
          this.dsp.setParams(ev.data)
        } else if (ev?.data?.type === 'reset') {
          this.dsp.reset()
        }
      }
    }

    process(inputs, outputs) {
      const input = inputs[0]
      const output = outputs[0]
      if (!output || !output.length) return true
      const outL = output[0]
      const outR = output[1] || null
      if (!input || !input.length) {
        outL.fill(0)
        if (outR) outR.fill(0)
        return true
      }
      this.dsp.processBlock(input[0], input[1] || input[0], outL, outR)
      return true
    }
  }
  registerProcessor('canyon-early-reflections', CanyonEarlyReflectionsProcessor)
}
