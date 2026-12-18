import { regions, validRegion } from './network-regions.mjs'

const CACHE_TTL_MS = 10 * 60 * 1000
const PROBE_TIMEOUT_MS = 1800

let cached = null
let inflight = null

async function pingOnce(region, signal) {
  const start = performance.now()
  const res = await fetch('/battle/probe?r=' + region, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'omit',
    signal
  })
  if (!res.ok) return null
  return Math.round(performance.now() - start)
}

async function measureRegion(region) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    // One warm probe establishes the connection/DO before timed samples.
    const warm = await pingOnce(region, controller.signal)
    if (warm == null) return null
    const samples = []
    for (let i = 0; i < 2; i++) {
      const ms = await pingOnce(region, controller.signal)
      if (ms != null) samples.push(ms)
    }
    if (!samples.length) return warm
    samples.sort((a, b) => a - b)
    return samples[samples.length >> 1]
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Measure actual candidate latency across regional DO hints without inferring
// exact geography from IP or a single edge code. Treated strictly as a hint.
export async function probeRegions(force = false) {
  const now = Date.now()
  if (!force && cached && now - cached.at < CACHE_TTL_MS) return cached
  if (inflight) return inflight
  inflight = (async () => {
    const entries = await Promise.all(regions.map(async r => [r, await measureRegion(r)]))
    const measured = {}
    let best = '', bestMs = Infinity
    for (const [r, ms] of entries) {
      if (ms == null) continue
      measured[r] = ms
      if (ms < bestMs) { bestMs = ms; best = r }
    }
    const result = {
      at: Date.now(),
      best: validRegion(best) ? best : '',
      rttMs: Number.isFinite(bestMs) ? bestMs : null,
      measured
    }
    if (result.best) cached = result
    return result
  })()
  try {
    return await inflight
  } finally {
    inflight = null
  }
}

export function cachedRegionProbe() {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached
  return null
}

export function resetRegionProbe() {
  cached = null
  inflight = null
}
