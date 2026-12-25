// Deduplicated lazy on-demand rig streaming with bounded LRU eviction for multi-unit play.
// Keeps cold boot strictly focused on the player's selected initial unit while protecting
// mobile unified GPU memory budgets (e.g., iPhone Safari 235 MB) during unit swaps.

export function createUnitLoader({
  rigUrls = [],
  models = [],
  loadRig,
  onUpgrade = null,
  onLoaded = null,
  onEvict = null,
  onError = null,
  maxResident = 8,
  softGpuMb = 0,
  hardGpuMb = 0,
  getGpuMb = null,
  pinnedIds = []
} = {}) {
  const inflight = new Map()
  const failedAt = new Map()
  const overHardCooldownAt = new Map()
  const listeners = new Set()
  const lastUsed = new Map()
  const activeRefs = new Map()
  const pinned = new Set()
  let seq = 0
  let evictions = 0
  let upgradeTail = Promise.resolve()
  let queuedUpgrades = 0
  let disposed = false

  for (const rawId of pinnedIds || []) {
    if (Number.isInteger(rawId) && rawId >= 0) pinned.add(rawId)
  }
  for (let i = 0; i < models.length; i++) {
    if (models[i]) lastUsed.set(i, ++seq)
  }

  function normId(unitId) {
    return Number.isInteger(unitId) && unitId >= 0 ? unitId : 0
  }

  function residentCount() {
    let count = 0
    for (let i = 0; i < models.length; i++) {
      if (models[i]) count++
    }
    return count
  }

  function touch(unitId) {
    const id = normId(unitId)
    if (models[id]) lastUsed.set(id, ++seq)
    return models[id] || null
  }

  function pin(unitId, isPinned = true) {
    const id = normId(unitId)
    if (isPinned) pinned.add(id)
    else pinned.delete(id)
  }

  function setActiveUnits(ids) {
    activeRefs.clear()
    if (!ids) return
    for (const rawId of ids) {
      const id = normId(rawId)
      activeRefs.set(id, (activeRefs.get(id) || 0) + 1)
      if (models[id]) lastUsed.set(id, ++seq)
    }
  }

  function acquireRef(unitId) {
    const id = normId(unitId)
    activeRefs.set(id, (activeRefs.get(id) || 0) + 1)
    touch(id)
  }

  function releaseRef(unitId) {
    const id = normId(unitId)
    const next = (activeRefs.get(id) || 0) - 1
    if (next <= 0) activeRefs.delete(id)
    else activeRefs.set(id, next)
  }

  function readGpuMb() {
    if (typeof getGpuMb !== 'function') return 0
    const v = Number(getGpuMb())
    return Number.isFinite(v) && v >= 0 ? v : 0
  }

  function evictIfNeeded({ protectId = -1 } = {}) {
    const cap = Number.isFinite(maxResident) && maxResident > 0 ? Math.round(maxResident) : 8
    const evictedIds = []
    for (;;) {
      const count = residentCount()
      const gpuMb = softGpuMb > 0 ? readGpuMb() : 0
      const overCount = count > cap
      const overSoft = softGpuMb > 0 && gpuMb > softGpuMb
      if (!overCount && !overSoft) break

      let victimId = -1
      let oldestSeq = Infinity
      for (let i = 0; i < models.length; i++) {
        if (!models[i]) continue
        if (i === protectId || pinned.has(i) || inflight.has(i)) continue
        if ((activeRefs.get(i) || 0) > 0) continue
        const used = lastUsed.get(i) ?? 0
        if (used < oldestSeq) {
          oldestSeq = used
          victimId = i
        }
      }
      if (victimId < 0) break
      const victimAsset = models[victimId]
      models[victimId] = null
      lastUsed.delete(victimId)
      evictions++
      evictedIds.push(victimId)
      if (typeof onEvict === 'function') {
        try { onEvict(victimId, victimAsset) } catch {}
      }
    }
    return evictedIds
  }

  function notify(unitId, asset) {
    if (typeof onLoaded === 'function') onLoaded(unitId, asset)
    for (const fn of listeners) {
      try { fn(unitId, asset) } catch {}
    }
  }

  function getUnitAsset(unitId) {
    const id = normId(unitId)
    const asset = models[id] || null
    if (asset) lastUsed.set(id, ++seq)
    return asset
  }

  function isUnitLoaded(unitId) {
    const id = normId(unitId)
    return Boolean(models[id])
  }

  function isUnitLoading(unitId) {
    return inflight.has(unitId)
  }

  function ensureUnit(unitId, { retry = false } = {}) {
    if (disposed) return Promise.resolve(null)
    const id = normId(unitId)
    if (models[id]) {
      lastUsed.set(id, ++seq)
      return Promise.resolve(models[id])
    }
    const url = rigUrls[id]
    if (!url || typeof loadRig !== 'function') return Promise.resolve(null)
    const pending = inflight.get(id)
    if (pending) return pending
    // Brief cooldown after transient fetch failure avoids per-frame network storms
    // when formation.update() sees a missing rival unit.
    if (!retry && failedAt.has(id) && Date.now() - failedAt.get(id) < 5000) {
      return Promise.resolve(null)
    }
    if (overHardCooldownAt.has(id)) {
      if (hardGpuMb > 0 && readGpuMb() > hardGpuMb) {
        if (!retry && Date.now() - overHardCooldownAt.get(id) < 3000) {
          return Promise.resolve(null)
        }
      } else {
        overHardCooldownAt.delete(id)
      }
    }
    // Pre-evict cold unpinned rigs when approaching hard GPU memory ceiling on mobile.
    if (hardGpuMb > 0 && readGpuMb() > hardGpuMb) {
      evictIfNeeded({ protectId: id })
      if (readGpuMb() > hardGpuMb && residentCount() >= Math.max(1, maxResident)) {
        overHardCooldownAt.set(id, Date.now())
        return Promise.resolve(null)
      }
    }
    const promise = Promise.resolve()
      .then(() => loadRig(url, id))
      .then(asset => {
        if (disposed || !asset) return null
        const needYield = queuedUpgrades > 0
        queuedUpgrades++
        const runUpgrade = async () => {
          try {
            if (needYield) await new Promise(r => setTimeout(r, 0))
            if (disposed) return null
            failedAt.delete(id)
            overHardCooldownAt.delete(id)
            if (typeof onUpgrade === 'function') onUpgrade(asset, id)
            models[id] = asset
            lastUsed.set(id, ++seq)
            evictIfNeeded({ protectId: id })
            notify(id, asset)
            return asset
          } finally {
            queuedUpgrades = Math.max(0, queuedUpgrades - 1)
          }
        }
        const next = upgradeTail.then(runUpgrade, runUpgrade)
        upgradeTail = next.then(() => {}, () => {})
        return next
      })
      .catch(error => {
        failedAt.set(id, Date.now())
        if (typeof onError === 'function') onError(id, error)
        return null
      })
      .finally(() => {
        inflight.delete(id)
      })
    inflight.set(id, promise)
    return promise
  }

  function stats() {
    return {
      residentCount: residentCount(),
      maxResident,
      softGpuMb,
      hardGpuMb,
      gpuMb: softGpuMb > 0 || hardGpuMb > 0 ? readGpuMb() : 0,
      evictions,
      pinned: [...pinned]
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {}
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  function dispose() {
    disposed = true
    inflight.clear()
    failedAt.clear()
    overHardCooldownAt.clear()
    listeners.clear()
    lastUsed.clear()
    activeRefs.clear()
    pinned.clear()
  }

  return {
    ensureUnit,
    getUnitAsset,
    isUnitLoaded,
    isUnitLoading,
    touch,
    pin,
    setActiveUnits,
    acquireRef,
    releaseRef,
    evictIfNeeded,
    stats,
    subscribe,
    dispose
  }
}
