export function autoMaxQuality({
  width = globalThis.innerWidth || 0,
  height = globalThis.innerHeight || 0,
  matchMedia = globalThis.matchMedia,
  deviceMemory = globalThis.navigator?.deviceMemory,
  degraded = false
} = {}) {
  const veryLowMemory = Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 2
  if (degraded || veryLowMemory) return 0
  const shortEdge = Math.min(Math.max(1, width), Math.max(1, height))
  const coarse = !!matchMedia?.('(pointer: coarse)')?.matches
  const lowMemory = Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 4
  return (width < 850 || shortEdge < 768 || coarse || lowMemory) ? 1 : 2
}

export function resolveQuality(mode, env) {
  return mode === 'auto' ? autoMaxQuality(env) : Number(mode)
}

export function stepQualityBudget(state, dt, hidden = false) {
  if (state.mode !== 'auto' || hidden || !(dt > 0) || dt > 0.18) return state.q
  state.slow = dt > 0.026 ? state.slow + dt : Math.max(0, state.slow - dt * 0.65)
  // A faster frame after a drop is no reason to reallocate MSAA and atlases.
  if (state.slow > 1.35 && state.q > 0) {
    state.slow = 0
    state.q -= 1
  }
  return state.q
}
