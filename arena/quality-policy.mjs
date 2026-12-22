export function isCoarsePointer(matchMedia = globalThis.matchMedia) {
  try { return !!matchMedia?.('(pointer: coarse)')?.matches }
  catch { return false }
}

export function autoMaxQuality({
  width = globalThis.innerWidth || 0,
  height = globalThis.innerHeight || 0,
  matchMedia = globalThis.matchMedia,
  deviceMemory = globalThis.navigator?.deviceMemory,
  hardwareConcurrency = globalThis.navigator?.hardwareConcurrency,
  degraded = false
} = {}) {
  const hasMemory = Number.isFinite(deviceMemory) && deviceMemory > 0
  const veryLowMemory = hasMemory && deviceMemory <= 2
  // Safari/Firefox omit navigator.deviceMemory; fall back to CPU core count when available.
  const veryLowCpu = !hasMemory && deviceMemory === undefined && Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 2
  if (degraded || veryLowMemory || veryLowCpu) return 0
  const shortEdge = Math.min(Math.max(1, width), Math.max(1, height))
  const coarse = isCoarsePointer(matchMedia)
  const lowMemory = hasMemory && deviceMemory <= 4
  const lowCpu = !hasMemory && deviceMemory === undefined && Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 4
  return (width < 850 || shortEdge < 768 || coarse || lowMemory || lowCpu) ? 1 : 2
}

export function pixelBudget(q, coarse = false) {
  const level = Math.max(0, Math.min(2, Math.round(Number(q) || 0)))
  if (level === 2) return { limit: 2.7e6, ratio: 2 }
  if (level === 1) return coarse ? { limit: 1.5e6, ratio: 1.65 } : { limit: 1.5e6, ratio: 1.4 }
  return coarse ? { limit: 0.85e6, ratio: 1.1 } : { limit: 0.85e6, ratio: 1 }
}

export function resolveQuality(mode, env) {
  return mode === 'auto' ? autoMaxQuality(env) : Number(mode)
}

export function stepQualityBudget(state, dt, hidden = false) {
  if (state.mode !== 'auto' || hidden || !(dt > 0)) return state.q
  if (dt > 0.18) {
    state.vsync30 = 0
    state.prevDt = 0
    // Allow opt-in sustained-freeze downgrade while keeping default tab-switch spikes ignored.
    if (state.allowFreezeStep && dt <= 1.5) {
      state.slow += 0.18
      state.fast = 0
      if (state.slow > 1.35 && state.q > 0) {
        state.slow = 0
        state.q -= 1
      }
    }
    return state.q
  }
  const in30HzBand = dt >= 0.029 && dt <= 0.044
  state.emaDt = state.emaDt ? state.emaDt + (dt - state.emaDt) * 0.18 : dt
  state.vsync30 = in30HzBand ? Math.min(30, (state.vsync30 || 0) + 1) : 0
  // Steady 30Hz OS VSync cap (e.g. iOS Low Power Mode on 60Hz or 120Hz ProMotion,
  // where ticks land at 33.3ms with occasional 41.7ms 5x8.33ms jitter) is NOT GPU overload.
  if (in30HzBand && state.vsync30 >= 8 && state.emaDt >= 0.030 && state.emaDt <= 0.0395) {
    state.slow = Math.max(0, state.slow - dt * 0.65)
    return state.q
  }
  const weight = dt > 0.12 ? dt * 1.65 : dt
  state.slow = dt > 0.026 ? state.slow + weight : Math.max(0, state.slow - dt * 0.65)
  // A faster frame after a drop is no reason to reallocate MSAA and atlases by default.
  if (state.slow > 1.35 && state.q > 0) {
    state.slow = 0
    state.fast = 0
    state.q -= 1
  } else if (state.allowRecovery && dt < 0.014 && state.q < (state.maxQ ?? 2)) {
    state.fast = (state.fast || 0) + dt
    if (state.fast > 18) {
      state.fast = 0
      state.q += 1
    }
  } else if (state.allowRecovery) {
    state.fast = 0
  }
  return state.q
}
