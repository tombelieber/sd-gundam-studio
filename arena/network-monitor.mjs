// Measurements live only as long as one opted-in, visible connection.
// No probes. Only the already accepted ACK and verified shot receipt count.
const windowMs = 30000, gapMs = 100
const valid = n => Number.isFinite(n) && n >= 0
const round = n => Math.round(n * 10) / 10
const age = (now, start) => valid(start) && now >= start ? round(now - start) : null

// Bounded at 30 or 60 snapshots per second, including room for a short burst.
// No sorting or percentile work on the gameplay path.
function samples(capacity = 1024) {
  const times = new Float64Array(capacity), values = new Float64Array(capacity)
  let cursor = 0, size = 0
  return {
    add(at, value) {
      if (!valid(value)) return
      times[cursor] = at
      values[cursor] = value
      cursor = (cursor + 1) % capacity
      size = Math.min(size + 1, capacity)
    },
    recent(now) {
      const result = []
      for (let i = 0; i < size; i++) {
        if (times[i] <= now && now - times[i] < windowMs) result.push(values[i])
      }
      return result
    }
  }
}

function summary(values) {
  values.sort((a, b) => a - b)
  const n = values.length
  const pct = p => n ? round(values[Math.ceil(p * n) - 1]) : null
  return {n, p50: pct(.5), p95: pct(.95)}
}

export function networkMonitor(openedAt, startedAt, flight = false) {
  const capacity = flight ? 2048 : 1024
  const input = samples(capacity), shot = samples(), cue = samples()
  const jitter = samples(capacity), intervals = samples(capacity)
  const triggers = new Map()
  let previous, sim, peak = null

  function buffer(bytes) {
    if (valid(bytes)) peak = Math.max(peak ?? 0, bytes)
  }

  return {
    buffer,
    sent(seq, now) {
      triggers.set(seq, {at: now})
      if (triggers.size > 96) triggers.delete(triggers.keys().next().value)
    },
    feedback(seq, now) {
      const press = triggers.get(seq)
      if (press && now >= press.at) press.cue ??= now
    },
    // An unconfirmed preview cannot create a sample. An actual shot can
    // have no preview, e.g. the server answered before the next draw.
    shot(seq, now) {
      const press = triggers.get(seq)
      if (!press || now < press.at || now - press.at > 1500) return
      triggers.delete(seq)
      shot.add(now, now - press.at)
      if (press.cue <= now) cue.add(now, press.cue - press.at)
    },
    packet(now, time, sentAt, bytes) {
      if (!valid(now) || !valid(time) || now < previous) return
      if (previous != null && time > sim) {
        const interval = now - previous
        intervals.add(now, interval)
        jitter.add(now, Math.abs(interval - (time - sim) * 1000))
      }
      previous = now
      sim = time
      buffer(bytes)
      if (valid(sentAt) && sentAt >= startedAt) input.add(now, now - sentAt)
    },
    snapshot(now, bytes) {
      buffer(bytes)
      const gaps = intervals.recent(now)
      // Numeric allowlist. Never serialize a socket, connection, or game frame.
      return {
        version: 1, windowMs, socketAgeMs: age(now, openedAt), monitoringMs: age(now, startedAt),
        lastFrameAgeMs: age(now, previous), bufferedBytes: valid(bytes) ? bytes : null, peakBytes: peak,
        gapThresholdMs: gapMs, gaps: gaps.length ? gaps.filter(ms => ms > gapMs).length : null,
        longestIntervalMs: gaps.length ? round(Math.max(...gaps)) : null,
        inputAckMs: summary(input.recent(now)), shotMs: summary(shot.recent(now)),
        cueMs: summary(cue.recent(now)), jitterMs: summary(jitter.recent(now))
      }
    }
  }
}
