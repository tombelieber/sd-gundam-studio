import { createRateWindow } from './rate-window.mjs'

export const WINDOWS = { '1h': 3_600_000, '24h': 86_400_000, '7d': 604_800_000 }
const BUCKET_MS = 300_000
const RETENTION_MS = 14 * 86_400_000
const RATE_WINDOW_MS = 600_000
const RATE_LIMIT = 40
const MAX_EVENTS = 400
const EVENT_PRUNE_EVERY = 32

const r1 = n => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0)

export function createTelemetryStore(storage) {
  const query = (sql, ...args) => storage.sql.exec(sql, ...args).toArray()
  const first = (...args) => query(...args)[0]
  const tx = fn => storage.transactionSync(fn)
  const rates = createRateWindow({ windowMs: RATE_WINDOW_MS, limit: RATE_LIMIT, maxKeys: 4096 })
  let lastPrunedBucket = -1
  let lastPrunedEventId = 0

  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS telemetry_buckets (' +
      'bucket INTEGER NOT NULL, revision TEXT NOT NULL, mode TEXT NOT NULL,' +
      'samples INTEGER NOT NULL, frames INTEGER NOT NULL, smooth INTEGER NOT NULL,' +
      'hitches33 INTEGER NOT NULL, hitches50 INTEGER NOT NULL, freezes120 INTEGER NOT NULL,' +
      'freezes250 INTEGER NOT NULL, crashes INTEGER NOT NULL, fps_sum REAL NOT NULL,' +
      'p50_sum REAL NOT NULL, p95_sum REAL NOT NULL, p99_sum REAL NOT NULL, max_ms REAL NOT NULL,' +
      'PRIMARY KEY (bucket, revision, mode)) STRICT;' +
    'CREATE TABLE IF NOT EXISTS telemetry_causes (' +
      'bucket INTEGER NOT NULL, cause TEXT NOT NULL, count INTEGER NOT NULL, max_ms REAL NOT NULL,' +
      'PRIMARY KEY (bucket, cause)) STRICT;' +
    'CREATE TABLE IF NOT EXISTS telemetry_events (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL,' +
      'revision TEXT NOT NULL, mode TEXT NOT NULL, quality INTEGER NOT NULL, device TEXT NOT NULL,' +
      'colo TEXT NOT NULL, frames INTEGER NOT NULL, fps INTEGER NOT NULL, p50 REAL NOT NULL,' +
      'p95 REAL NOT NULL, p99 REAL NOT NULL, max_ms REAL NOT NULL, hitches50 INTEGER NOT NULL,' +
      'freezes120 INTEGER NOT NULL, freezes250 INTEGER NOT NULL, verdict TEXT NOT NULL,' +
      'cause TEXT NOT NULL, tag TEXT NOT NULL, programs INTEGER NOT NULL, textures INTEGER NOT NULL,' +
      'heap_mb INTEGER NOT NULL) STRICT;' +
    'CREATE INDEX IF NOT EXISTS telemetry_events_ts_id ON telemetry_events(ts DESC, id DESC);' +
    'CREATE INDEX IF NOT EXISTS telemetry_events_incidents ON telemetry_events(ts DESC, id DESC) ' +
      "WHERE kind IN ('crash-recovery', 'contextlost', 'freeze-alert') OR freezes120 > 0 OR p95 > 28"
  )
  for (const colDef of [
    'weight_frames INTEGER NOT NULL DEFAULT 0',
    'fps_wsum REAL NOT NULL DEFAULT 0',
    'p50_wsum REAL NOT NULL DEFAULT 0',
    'p95_wsum REAL NOT NULL DEFAULT 0',
    'p99_wsum REAL NOT NULL DEFAULT 0'
  ]) {
    try { storage.sql.exec('ALTER TABLE telemetry_buckets ADD COLUMN ' + colDef) } catch {}
  }

  function ingest(sample, clientHash, now = Date.now()) {
    if (!rates.take(clientHash, now)) return { accepted: false, error: 'rate' }
    return tx(() => {
      const bucket = Math.floor(now / BUCKET_MS) * BUCKET_MS
      const isCrash = sample.kind === 'crash-recovery' || sample.kind === 'contextlost' ? 1 : 0
      const isSmooth = !isCrash && sample.freezes120 === 0 && sample.p95 <= 25 && sample.hitches50 <= 1 ? 1 : 0
      const wf = !isCrash && sample.frames > 0 ? sample.frames : 0

      query(
        'INSERT INTO telemetry_buckets(' +
          'bucket, revision, mode, samples, frames, smooth, hitches33, hitches50, freezes120,' +
          'freezes250, crashes, fps_sum, p50_sum, p95_sum, p99_sum, max_ms,' +
          'weight_frames, fps_wsum, p50_wsum, p95_wsum, p99_wsum' +
        ') VALUES(?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(bucket, revision, mode) DO UPDATE SET ' +
          'samples = samples + 1, frames = frames + excluded.frames, smooth = smooth + excluded.smooth,' +
          'hitches33 = hitches33 + excluded.hitches33, hitches50 = hitches50 + excluded.hitches50,' +
          'freezes120 = freezes120 + excluded.freezes120, freezes250 = freezes250 + excluded.freezes250,' +
          'crashes = crashes + excluded.crashes, fps_sum = fps_sum + excluded.fps_sum,' +
          'p50_sum = p50_sum + excluded.p50_sum, p95_sum = p95_sum + excluded.p95_sum,' +
          'p99_sum = p99_sum + excluded.p99_sum, max_ms = MAX(max_ms, excluded.max_ms),' +
          'weight_frames = weight_frames + excluded.weight_frames,' +
          'fps_wsum = fps_wsum + excluded.fps_wsum, p50_wsum = p50_wsum + excluded.p50_wsum,' +
          'p95_wsum = p95_wsum + excluded.p95_wsum, p99_wsum = p99_wsum + excluded.p99_wsum',
        bucket, sample.revision, sample.mode, sample.frames, isSmooth,
        sample.hitches33, sample.hitches50, sample.freezes120, sample.freezes250, isCrash,
        sample.fps, sample.p50, sample.p95, sample.p99, sample.maxMs,
        wf, sample.fps * wf, sample.p50 * wf, sample.p95 * wf, sample.p99 * wf
      )

      const cause = isCrash
        ? (sample.kind === 'contextlost' ? 'contextlost' : 'crash-reload')
        : (!isSmooth || (sample.cause && sample.cause !== 'smooth' && sample.cause !== 'none'))
          ? sample.cause
          : ''
      if (cause && cause !== 'smooth' && cause !== 'none') {
        query(
          'INSERT INTO telemetry_causes(bucket, cause, count, max_ms) VALUES(?, ?, 1, ?) ' +
            'ON CONFLICT(bucket, cause) DO UPDATE SET count = count + 1, max_ms = MAX(max_ms, excluded.max_ms)',
          bucket, cause, sample.maxMs
        )
      }

      const inserted = first(
        'INSERT INTO telemetry_events(' +
          'ts, kind, revision, mode, quality, device, colo, frames, fps, p50, p95, p99, max_ms,' +
          'hitches50, freezes120, freezes250, verdict, cause, tag, programs, textures, heap_mb' +
        ') VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
        now, sample.kind, sample.revision, sample.mode, sample.quality, sample.device, sample.colo,
        sample.frames, sample.fps, sample.p50, sample.p95, sample.p99, sample.maxMs,
        sample.hitches50, sample.freezes120, sample.freezes250, sample.verdict,
        sample.cause, sample.tag, sample.programs, sample.textures, sample.heapMb
      )

      if (bucket !== lastPrunedBucket) {
        const cutoff = bucket - RETENTION_MS
        query('DELETE FROM telemetry_buckets WHERE bucket < ?', cutoff)
        query('DELETE FROM telemetry_causes WHERE bucket < ?', cutoff)
        lastPrunedBucket = bucket
      }
      if (inserted && inserted.id > MAX_EVENTS &&
          (lastPrunedEventId === 0 || inserted.id - lastPrunedEventId >= EVENT_PRUNE_EVERY || inserted.id < lastPrunedEventId)) {
        query('DELETE FROM telemetry_events WHERE id <= ?', inserted.id - MAX_EVENTS)
        lastPrunedEventId = inserted.id
      }

      return { accepted: true, event: inserted }
    })
  }

  function summary(windowKey = '24h', now = Date.now()) {
    const span = WINDOWS[windowKey] || WINDOWS['24h']
    const key = WINDOWS[windowKey] ? windowKey : '24h'
    const since = now - span
    const bucketFloor = Math.floor(since / BUCKET_MS) * BUCKET_MS

    const rows = query(
      'SELECT * FROM telemetry_buckets WHERE bucket >= ? ORDER BY bucket ASC',
      bucketFloor
    )

    let samples = 0, frames = 0, smooth = 0, hitches33 = 0, hitches50 = 0
    let freezes120 = 0, freezes250 = 0, crashes = 0
    let fpsSum = 0, p50Sum = 0, p95Sum = 0, p99Sum = 0, worstSpikeMs = 0
    let weightFrames = 0, fpsWSum = 0, p50WSum = 0, p95WSum = 0, p99WSum = 0
    const bucketMap = new Map(), modeMap = new Map(), revMap = new Map()

    for (const row of rows) {
      const rw = Number(row.weight_frames) || 0
      samples += row.samples
      frames += row.frames
      smooth += row.smooth
      hitches33 += row.hitches33
      hitches50 += row.hitches50
      freezes120 += row.freezes120
      freezes250 += row.freezes250
      crashes += row.crashes
      fpsSum += row.fps_sum
      p50Sum += row.p50_sum
      p95Sum += row.p95_sum
      p99Sum += row.p99_sum
      weightFrames += rw
      fpsWSum += Number(row.fps_wsum) || 0
      p50WSum += Number(row.p50_wsum) || 0
      p95WSum += Number(row.p95_wsum) || 0
      p99WSum += Number(row.p99_wsum) || 0
      if (row.max_ms > worstSpikeMs) worstSpikeMs = row.max_ms

      const addAgg = (map, k) => {
        let a = map.get(k)
        if (!a) {
          a = { key: k, samples: 0, frames: 0, smooth: 0, hitches50: 0, freezes120: 0, crashes: 0, p95Sum: 0, weightFrames: 0, p95WSum: 0, maxMs: 0 }
          map.set(k, a)
        }
        a.samples += row.samples
        a.frames += row.frames
        a.smooth += row.smooth
        a.hitches50 += row.hitches50
        a.freezes120 += row.freezes120
        a.crashes += row.crashes
        a.p95Sum += row.p95_sum
        a.weightFrames += rw
        a.p95WSum += Number(row.p95_wsum) || 0
        if (row.max_ms > a.maxMs) a.maxMs = row.max_ms
      }
      addAgg(bucketMap, row.bucket)
      addAgg(modeMap, row.mode)
      addAgg(revMap, row.revision)
    }

    const causeRows = query(
      'SELECT cause, SUM(count) AS count, MAX(max_ms) AS max_ms ' +
        'FROM telemetry_causes WHERE bucket >= ? GROUP BY cause ORDER BY count DESC LIMIT 10',
      bucketFloor
    )

    const recentRows = query(
      'SELECT * FROM telemetry_events WHERE ts >= ? ORDER BY ts DESC, id DESC LIMIT 30',
      since
    )
    const incidentRows = query(
      'SELECT * FROM telemetry_events WHERE ts >= ? AND ' +
        "(kind IN ('crash-recovery', 'contextlost', 'freeze-alert') OR freezes120 > 0 OR p95 > 28) " +
        'ORDER BY ts DESC, id DESC LIMIT 20',
      since
    )

    const smoothRatePct = samples ? r1((smooth / samples) * 100) : null
    const crashRate = samples ? crashes / samples : 0
    const crashFreePct = samples ? r1(((samples - crashes) / samples) * 100) : null
    const avgFps = weightFrames > 0 ? Math.round(fpsWSum / weightFrames) : (samples ? Math.round(fpsSum / samples) : null)
    const avgP50Ms = weightFrames > 0 ? r1(p50WSum / weightFrames) : (samples ? r1(p50Sum / samples) : null)
    const avgP95Ms = weightFrames > 0 ? r1(p95WSum / weightFrames) : (samples ? r1(p95Sum / samples) : null)
    const avgP99Ms = weightFrames > 0 ? r1(p99WSum / weightFrames) : (samples ? r1(p99Sum / samples) : null)

    let health = 'no-data'
    if (samples > 0) {
      if (smoothRatePct >= 90 && crashRate < 0.02 && avgP95Ms <= 24) health = 'healthy'
      else if (smoothRatePct >= 70 && crashRate < 0.05 && avgP95Ms <= 35) health = 'degraded'
      else health = 'critical'
    }

    const avgP95Of = a => (a.weightFrames > 0 ? r1(a.p95WSum / a.weightFrames) : r1(a.p95Sum / a.samples))
    const finishGroup = a => ({
      key: a.key,
      samples: a.samples,
      frames: a.frames,
      smoothRatePct: r1((a.smooth / a.samples) * 100),
      hitches50: a.hitches50,
      freezes120: a.freezes120,
      crashes: a.crashes,
      avgP95Ms: avgP95Of(a),
      maxMs: r1(a.maxMs)
    })

    return {
      version: 1,
      window: key,
      generatedAt: now,
      health,
      samples,
      frames,
      smoothRatePct,
      crashFreePct,
      crashes,
      hitches33,
      hitches50,
      freezes120,
      freezes250,
      avgFps,
      avgP50Ms,
      avgP95Ms,
      avgP99Ms,
      worstSpikeMs: r1(worstSpikeMs),
      series: [...bucketMap.values()].map(b => ({
        bucket: b.key,
        samples: b.samples,
        smoothRatePct: r1((b.smooth / b.samples) * 100),
        avgP95Ms: avgP95Of(b),
        freezes120: b.freezes120,
        crashes: b.crashes,
        maxMs: r1(b.maxMs)
      })),
      causes: causeRows.map(c => ({ cause: c.cause, count: c.count, maxMs: r1(c.max_ms) })),
      byMode: [...modeMap.values()].map(finishGroup).sort((a, b) => b.samples - a.samples),
      byRevision: [...revMap.values()].map(finishGroup).sort((a, b) => b.samples - a.samples),
      recentIncidents: incidentRows.map(formatEvent),
      recentReports: recentRows.map(formatEvent)
    }
  }

  return { ingest, summary }
}

function formatEvent(r) {
  return {
    id: r.id,
    ts: r.ts,
    kind: r.kind,
    revision: r.revision,
    mode: r.mode,
    quality: r.quality,
    device: r.device,
    colo: r.colo,
    frames: r.frames,
    fps: r.fps,
    p50: r.p50,
    p95: r.p95,
    p99: r.p99,
    maxMs: r.max_ms,
    hitches50: r.hitches50,
    freezes120: r.freezes120,
    freezes250: r.freezes250,
    verdict: r.verdict,
    cause: r.cause,
    tag: r.tag,
    programs: r.programs,
    textures: r.textures,
    heapMb: r.heap_mb >= 0 ? r.heap_mb : null
  }
}
