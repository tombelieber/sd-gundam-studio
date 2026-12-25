export const ENTRY_SETTLE_SEC = 2

export function resolveBackendTag(game, autoFitProfile) {
  const raw = game?.engineInfo?.backend || game?.backend || autoFitProfile?.engine || ''
  return raw === 'webgpu' || raw === 'webgl2' ? raw : ''
}

function clampCount(value) {
  return Math.max(0, Math.round(Number(value) || 0))
}

export function createSessionPerfTracker(profiler, { settleSec = ENTRY_SETTLE_SEC } = {}) {
  let baseFreezes120 = clampCount(profiler?.freezes120)
  let baseHitches50 = clampCount(profiler?.hitches50)
  let steadyBaseFreezes120 = baseFreezes120
  let steadyBaseHitches50 = baseHitches50
  let entryFreezes120 = 0
  let settled = false

  function syncExternalReset(curF, curH) {
    if (curF < baseFreezes120) baseFreezes120 = curF
    if (curH < baseHitches50) baseHitches50 = curH
    if (curF < steadyBaseFreezes120) steadyBaseFreezes120 = curF
    if (curH < steadyBaseHitches50) steadyBaseHitches50 = curH
  }

  function tick(activeSec) {
    const curF = clampCount(profiler?.freezes120)
    const curH = clampCount(profiler?.hitches50)
    syncExternalReset(curF, curH)
    if (!settled && Number(activeSec) >= settleSec) {
      entryFreezes120 = Math.max(0, curF - baseFreezes120)
      steadyBaseFreezes120 = curF
      steadyBaseHitches50 = curH
      settled = true
    }
  }

  function snapshot(rep) {
    const curF = clampCount(rep?.freezes120 ?? profiler?.freezes120)
    const curH = clampCount(rep?.hitches50 ?? profiler?.hitches50)
    syncExternalReset(curF, curH)
    const p95Ms = rep?.offscreenWorker && Number(rep?.workerP95Ms) > 0
      ? Number(rep.workerP95Ms)
      : Number(rep?.total?.p95 ?? 0)
    if (!settled) {
      const entryF = Math.max(0, curF - baseFreezes120)
      return {
        had_freeze: false,
        freeze_count: 0,
        entry_freeze: entryF > 0,
        smooth: entryF === 0 && p95Ms <= 25
      }
    }
    const steadyF = Math.max(0, curF - steadyBaseFreezes120)
    const steadyH = Math.max(0, curH - steadyBaseHitches50)
    return {
      had_freeze: steadyF > 0,
      freeze_count: Math.min(10000, steadyF),
      entry_freeze: entryFreezes120 > 0,
      smooth: steadyF === 0 && steadyH === 0 && p95Ms <= 25
    }
  }

  return { tick, snapshot }
}
