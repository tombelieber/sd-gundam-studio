// Deduplicated lazy on-demand rig streaming for multi-unit play.
// Keeps cold boot strictly focused on the player's selected initial unit while
// Hangar previews and formation rivals stream secondary .bin rigs on demand.

export function createUnitLoader({
  rigUrls = [],
  models = [],
  loadRig,
  onUpgrade = null,
  onLoaded = null,
  onError = null
} = {}) {
  const inflight = new Map()
  const failedAt = new Map()
  const listeners = new Set()
  let disposed = false

  function notify(unitId, asset) {
    if (typeof onLoaded === 'function') onLoaded(unitId, asset)
    for (const fn of listeners) {
      try { fn(unitId, asset) } catch {}
    }
  }

  function getUnitAsset(unitId) {
    const id = Number.isInteger(unitId) && unitId >= 0 ? unitId : 0
    return models[id] || null
  }

  function isUnitLoaded(unitId) {
    return Boolean(getUnitAsset(unitId))
  }

  function isUnitLoading(unitId) {
    return inflight.has(unitId)
  }

  function ensureUnit(unitId, { retry = false } = {}) {
    if (disposed) return Promise.resolve(null)
    const id = Number.isInteger(unitId) && unitId >= 0 ? unitId : 0
    if (models[id]) return Promise.resolve(models[id])
    const url = rigUrls[id]
    if (!url || typeof loadRig !== 'function') return Promise.resolve(null)
    const pending = inflight.get(id)
    if (pending) return pending
    // Brief cooldown after transient fetch failure avoids per-frame network storms
    // when formation.update() sees a missing rival unit.
    if (!retry && failedAt.has(id) && Date.now() - failedAt.get(id) < 5000) {
      return Promise.resolve(null)
    }
    const promise = Promise.resolve()
      .then(() => loadRig(url, id))
      .then(asset => {
        if (disposed || !asset) return null
        failedAt.delete(id)
        if (typeof onUpgrade === 'function') onUpgrade(asset, id)
        models[id] = asset
        notify(id, asset)
        return asset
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

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {}
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  function dispose() {
    disposed = true
    inflight.clear()
    failedAt.clear()
    listeners.clear()
  }

  return {
    ensureUnit,
    getUnitAsset,
    isUnitLoaded,
    isUnitLoading,
    subscribe,
    dispose
  }
}
