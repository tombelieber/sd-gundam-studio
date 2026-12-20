// Bounded in-memory sliding-window rate limiter for single-threaded Durable Objects.
// Uses the caller-supplied `now` timestamp so tests stay deterministic and zero SQLite
// rows are read or written for ephemeral flood protection.
export function createRateWindow({ windowMs, limit, maxKeys = 4096 }) {
  const buckets = new Map()
  let lastSweepAt = 0

  function pruneEntry(key, arr, cutoff) {
    let keep = 0
    while (keep < arr.length && arr[keep] <= cutoff) keep++
    if (keep === arr.length) {
      buckets.delete(key)
      return null
    }
    if (keep > 0) arr.splice(0, keep)
    return arr
  }

  function sweep(now) {
    const cutoff = now - windowMs
    for (const [k, arr] of buckets) pruneEntry(k, arr, cutoff)
    lastSweepAt = now
    while (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value
      if (oldest === undefined) break
      buckets.delete(oldest)
    }
  }

  function take(key, now, cap = limit) {
    if (buckets.size >= maxKeys || (buckets.size > 0 && (now - lastSweepAt >= windowMs || now < lastSweepAt))) {
      sweep(now)
    }
    const cutoff = now - windowMs
    const existing = buckets.get(key)
    const arr = existing ? pruneEntry(key, existing, cutoff) : null
    if (arr && arr.length >= cap) return false
    if (arr) {
      arr.push(now)
      // Refresh LRU insertion order so active keys survive capacity eviction.
      buckets.delete(key)
      buckets.set(key, arr)
    } else {
      buckets.set(key, [now])
    }
    return true
  }

  return { take, size: () => buckets.size }
}
