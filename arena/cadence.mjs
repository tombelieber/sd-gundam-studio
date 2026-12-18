// Driver values are uncapped display deltas, independent of the simulation step.
const CAP = 300
const WINDOW_MS = 1000
const PUBLISH_MS = 250

export function cadence() {
  const ring = new Float64Array(CAP)
  const scratch = new Float64Array(CAP)
  let head = 0, count = 0, windowMs = 0, sincePublish = 0
  const dropOldest = () => {
    windowMs -= ring[head]
    head = (head + 1) % CAP
    count--
  }
  const reset = () => { head = count = windowMs = sincePublish = 0; }

  function frame(ms, stats) {
    // Ignore invalid durations and >1s stalls (e.g. hidden tabs).
    if (!Number.isFinite(ms) || ms <= 0 || ms > WINDOW_MS) return
    if (count === CAP) dropOldest()
    ring[(head + count) % CAP] = ms
    count++
    windowMs += ms
    while (count > 1 && windowMs - ring[head] >= WINDOW_MS) dropOldest()

    sincePublish += ms
    if (!stats || sincePublish < PUBLISH_MS) return
    sincePublish = 0

    // Re-sum from the ring on publish so floating-point drift never accumulates.
    let sum = 0
    for (let i = 0; i < count; i++) {
      const sample=ring[(head+i)%CAP]
      scratch[i]=sample
      sum+=sample
    }
    windowMs = sum
    const sorted = scratch.subarray(0, count).sort()
    stats.fps = Math.round((count * WINDOW_MS) / sum)
    stats.p95 = Math.round(sorted[Math.ceil((count * 95) / 100) - 1])
  }

  return { frame, reset }
}
