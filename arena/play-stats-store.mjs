import { createRateWindow } from './rate-window.mjs'

export const PLAY_WINDOWS = { '1h': 3_600_000, '24h': 86_400_000, '7d': 604_800_000 }
const BUCKET_MS = 300_000
const ACTOR_BUCKET_MS = 3_600_000
const RETENTION_MS = 14 * 86_400_000
const RATE_WINDOW_MS = 600_000
const RATE_LIMIT = 120
export const DEFAULT_MAX_ACTOR_ROWS = 25_000

const TIERS = new Set(['signed_in', 'guest', 'anonymous'])
const TIER_RANK = { anonymous: 1, guest: 2, signed_in: 3 }
const MODES = new Set(['hangar', 'practice', 'flight', 'pvp', 'circuit', 'relay', 'clash', 'deck', 'online', 'unknown'])
const DEVICES = new Set(['desktop', 'mobile', 'tablet', 'unknown'])

function cleanTier(raw) {
  return TIERS.has(raw) ? raw : 'anonymous'
}

function cleanMode(raw) {
  if (typeof raw !== 'string') return 'unknown'
  const m = raw.trim().toLowerCase()
  return MODES.has(m) ? m : 'unknown'
}

function cleanDevice(raw) {
  if (typeof raw !== 'string') return 'unknown'
  const d = raw.trim().toLowerCase()
  return DEVICES.has(d) ? d : 'unknown'
}

function clampInt(raw, max) {
  return Number.isFinite(raw) ? Math.max(0, Math.min(max, Math.floor(raw))) : 0
}

function eventMode(ev) {
  const p = ev?.properties || {}
  if (p.mode) return cleanMode(p.mode)
  if (ev.event === 'hangar_viewed') return 'hangar'
  if (ev.event === 'solo_started') {
    if (p.source === 'hangar_circuit') return 'circuit'
    if (p.source === 'hangar_solo' || p.source === 'auth_modal' || p.source === 'inapp_banner') return 'flight'
    return 'practice'
  }
  return 'unknown'
}

export function createPlayStatsStore(storage, { maxActorRows = DEFAULT_MAX_ACTOR_ROWS } = {}) {
  const actorCap = Number.isInteger(maxActorRows) && maxActorRows > 0 ? maxActorRows : DEFAULT_MAX_ACTOR_ROWS
  const capCheckEvery = Math.min(32, Math.max(1, Math.floor(actorCap / 4)))
  const query = (sql, ...args) => storage.sql.exec(sql, ...args).toArray()
  const tx = fn => storage.transactionSync(fn)
  const rates = createRateWindow({ windowMs: RATE_WINDOW_MS, limit: RATE_LIMIT, maxKeys: 4096 })
  let lastPrunedBucket = -1
  let writesSinceCapCheck = 0

  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS play_buckets (' +
      'bucket INTEGER NOT NULL, tier TEXT NOT NULL, mode TEXT NOT NULL, device TEXT NOT NULL,' +
      'sessions_started INTEGER NOT NULL, solo_starts INTEGER NOT NULL, room_joins INTEGER NOT NULL,' +
      'summaries INTEGER NOT NULL, play_sec INTEGER NOT NULL, actions INTEGER NOT NULL,' +
      'PRIMARY KEY (bucket, tier, mode, device)) STRICT;' +
    'CREATE TABLE IF NOT EXISTS play_actors (' +
      'bucket INTEGER NOT NULL, actor_hash TEXT NOT NULL, tier TEXT NOT NULL,' +
      'device TEXT NOT NULL, modes TEXT NOT NULL, last_seen INTEGER NOT NULL,' +
      'PRIMARY KEY (bucket, actor_hash)) STRICT;' +
    'CREATE TABLE IF NOT EXISTS play_totals (' +
      'tier TEXT PRIMARY KEY, sessions_started INTEGER NOT NULL, solo_starts INTEGER NOT NULL,' +
      'room_joins INTEGER NOT NULL, summaries INTEGER NOT NULL, play_sec INTEGER NOT NULL) STRICT'
  )

  function recordBatch(actorHash, rawTier, events, now = Date.now()) {
    if (typeof actorHash !== 'string' || actorHash.length < 8 || actorHash.length > 64) {
      return { accepted: false, error: 'invalid_actor' }
    }
    if (!Array.isArray(events) || events.length === 0) {
      return { accepted: false, error: 'empty' }
    }
    if (!rates.take(actorHash, now)) {
      return { accepted: false, error: 'rate' }
    }

    const baseTier = cleanTier(rawTier)
    let resolvedTier = baseTier
    let primaryDevice = 'unknown'
    const modeSet = new Set()
    const bucketAgg = new Map()
    let totalSessionsStarted = 0
    let totalSoloStarts = 0
    let totalRoomJoins = 0
    let totalSummaries = 0
    let totalPlaySec = 0

    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue
      const p = ev.properties && typeof ev.properties === 'object' ? ev.properties : {}
      if (resolvedTier === 'anonymous' && p.guest === true) {
        resolvedTier = 'guest'
      }
      const dev = cleanDevice(p.device)
      if (dev !== 'unknown') primaryDevice = dev
      const mode = eventMode(ev)
      if (mode !== 'unknown') modeSet.add(mode)

      let sessionsStarted = 0
      let soloStarts = 0
      let roomJoins = 0
      let summaries = 0
      let playSec = 0
      let actions = 0

      if (ev.event === 'session_started') sessionsStarted = 1
      else if (ev.event === 'solo_started') soloStarts = 1
      else if (ev.event === 'room_joined') roomJoins = 1
      else if (ev.event === 'session_summary') {
        if (String(p.mode || '').trim().toLowerCase() === 'replay') continue
        summaries = 1
        playSec = clampInt(p.play_sec, 86_400)
        actions = clampInt(p.actions, 10_000)
      }

      totalSessionsStarted += sessionsStarted
      totalSoloStarts += soloStarts
      totalRoomJoins += roomJoins
      totalSummaries += summaries
      totalPlaySec += playSec

      if (sessionsStarted || soloStarts || roomJoins || summaries || playSec || actions) {
        const key = `${mode}|${dev}`
        let agg = bucketAgg.get(key)
        if (!agg) {
          agg = { mode, device: dev, sessionsStarted: 0, soloStarts: 0, roomJoins: 0, summaries: 0, playSec: 0, actions: 0 }
          bucketAgg.set(key, agg)
        }
        agg.sessionsStarted += sessionsStarted
        agg.soloStarts += soloStarts
        agg.roomJoins += roomJoins
        agg.summaries += summaries
        agg.playSec += playSec
        agg.actions += actions
      }
    }

    const bucket = Math.floor(now / BUCKET_MS) * BUCKET_MS
    const actorBucket = Math.floor(now / ACTOR_BUCKET_MS) * ACTOR_BUCKET_MS
    const modesCsv = [...modeSet].slice(0, 10).join(',')

    return tx(() => {
      query(
        'INSERT INTO play_actors(bucket, actor_hash, tier, device, modes, last_seen) VALUES(?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(bucket, actor_hash) DO UPDATE SET ' +
          "tier = CASE WHEN (CASE excluded.tier WHEN 'signed_in' THEN 3 WHEN 'guest' THEN 2 ELSE 1 END) > " +
          "(CASE play_actors.tier WHEN 'signed_in' THEN 3 WHEN 'guest' THEN 2 ELSE 1 END) THEN excluded.tier ELSE play_actors.tier END," +
          "device = CASE WHEN excluded.device != 'unknown' THEN excluded.device ELSE play_actors.device END," +
          "modes = CASE WHEN excluded.modes = '' THEN play_actors.modes " +
          "WHEN play_actors.modes = '' THEN excluded.modes " +
          "WHEN INSTR(',' || play_actors.modes || ',', ',' || excluded.modes || ',') > 0 THEN play_actors.modes " +
          "WHEN LENGTH(play_actors.modes) + 1 + LENGTH(excluded.modes) <= 80 THEN play_actors.modes || ',' || excluded.modes " +
          'ELSE play_actors.modes END,' +
          'last_seen = MAX(play_actors.last_seen, excluded.last_seen)',
        actorBucket, actorHash, resolvedTier, primaryDevice, modesCsv, now
      )

      for (const agg of bucketAgg.values()) {
        query(
          'INSERT INTO play_buckets(' +
            'bucket, tier, mode, device, sessions_started, solo_starts, room_joins, summaries, play_sec, actions' +
          ') VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(bucket, tier, mode, device) DO UPDATE SET ' +
            'sessions_started = sessions_started + excluded.sessions_started,' +
            'solo_starts = solo_starts + excluded.solo_starts,' +
            'room_joins = room_joins + excluded.room_joins,' +
            'summaries = summaries + excluded.summaries,' +
            'play_sec = play_sec + excluded.play_sec,' +
            'actions = actions + excluded.actions',
          bucket, resolvedTier, agg.mode, agg.device,
          agg.sessionsStarted, agg.soloStarts, agg.roomJoins, agg.summaries, agg.playSec, agg.actions
        )
      }

      if (totalSessionsStarted || totalSoloStarts || totalRoomJoins || totalSummaries || totalPlaySec) {
        query(
          'INSERT INTO play_totals(tier, sessions_started, solo_starts, room_joins, summaries, play_sec) ' +
          'VALUES(?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(tier) DO UPDATE SET ' +
            'sessions_started = sessions_started + excluded.sessions_started,' +
            'solo_starts = solo_starts + excluded.solo_starts,' +
            'room_joins = room_joins + excluded.room_joins,' +
            'summaries = summaries + excluded.summaries,' +
            'play_sec = play_sec + excluded.play_sec',
          resolvedTier, totalSessionsStarted, totalSoloStarts, totalRoomJoins, totalSummaries, totalPlaySec
        )
      }

      if (bucket !== lastPrunedBucket) {
        const cutoff = bucket - RETENTION_MS
        const actorCutoff = actorBucket - RETENTION_MS
        query('DELETE FROM play_buckets WHERE bucket < ?', cutoff)
        query('DELETE FROM play_actors WHERE bucket < ?', actorCutoff)
        lastPrunedBucket = bucket
      }

      writesSinceCapCheck++
      if (writesSinceCapCheck >= capCheckEvery) {
        writesSinceCapCheck = 0
        const countRow = query('SELECT COUNT(*) AS n FROM play_actors')[0]
        const totalRows = Number(countRow?.n) || 0
        if (totalRows > actorCap) {
          const excess = totalRows - actorCap
          query(
            'DELETE FROM play_actors WHERE rowid IN (' +
              'SELECT rowid FROM play_actors ORDER BY last_seen ASC, bucket ASC LIMIT ?' +
            ')',
            excess
          )
        }
      }

      return { accepted: true, tier: resolvedTier }
    })
  }

  function summary(windowKey = '24h', now = Date.now()) {
    const key = Object.hasOwn(PLAY_WINDOWS, windowKey) ? windowKey : '24h'
    const span = PLAY_WINDOWS[key]
    const since = now - span
    const bucketFloor = Math.floor(since / BUCKET_MS) * BUCKET_MS
    const actorFloor = Math.floor(since / ACTOR_BUCKET_MS) * ACTOR_BUCKET_MS

    const bucketRows = query(
      'SELECT bucket, tier, mode, device, sessions_started, solo_starts, room_joins, summaries, play_sec, actions ' +
      'FROM play_buckets WHERE bucket >= ? ORDER BY bucket ASC',
      bucketFloor
    )
    const actorRows = query(
      'SELECT bucket, actor_hash, tier, device, modes FROM play_actors WHERE bucket >= ?',
      actorFloor
    )
    const totalRows = query(
      'SELECT tier, sessions_started, solo_starts, room_joins, summaries, play_sec FROM play_totals WHERE tier IN (?, ?, ?)',
      'signed_in', 'guest', 'anonymous'
    )

    // Deduplicate actors across the window (highest tier wins: signed_in > guest > anonymous)
    const actors = new Map()
    const seriesActors = new Map()
    for (const row of actorRows) {
      let a = actors.get(row.actor_hash)
      if (!a) {
        a = { tier: row.tier, device: row.device, modes: new Set() }
        actors.set(row.actor_hash, a)
      } else {
        if ((TIER_RANK[row.tier] || 1) > (TIER_RANK[a.tier] || 1)) a.tier = row.tier
        if (a.device === 'unknown' && row.device !== 'unknown') a.device = row.device
      }
      if (row.modes) {
        for (const m of row.modes.split(',')) {
          if (m && MODES.has(m)) a.modes.add(m)
        }
      }
      let sa = seriesActors.get(row.bucket)
      if (!sa) {
        sa = new Map()
        seriesActors.set(row.bucket, sa)
      }
      const prevTier = sa.get(row.actor_hash)
      if (!prevTier || (TIER_RANK[row.tier] || 1) > (TIER_RANK[prevTier] || 1)) {
        sa.set(row.actor_hash, row.tier)
      }
    }

    let signedInPlayers = 0
    let guestPlayers = 0
    let anonymousPlayers = 0
    const modePlayers = new Map()
    const devicePlayers = new Map()

    for (const a of actors.values()) {
      const isNonSignedUp = a.tier !== 'signed_in'
      if (a.tier === 'signed_in') signedInPlayers++
      else if (a.tier === 'guest') guestPlayers++
      else anonymousPlayers++

      let dp = devicePlayers.get(a.device)
      if (!dp) { dp = { players: 0, nonSignedUpPlayers: 0 }; devicePlayers.set(a.device, dp) }
      dp.players++
      if (isNonSignedUp) dp.nonSignedUpPlayers++

      for (const m of a.modes) {
        let mp = modePlayers.get(m)
        if (!mp) { mp = { players: 0, nonSignedUpPlayers: 0 }; modePlayers.set(m, mp) }
        mp.players++
        if (isNonSignedUp) mp.nonSignedUpPlayers++
      }
    }

    const totalPlayers = actors.size
    const nonSignedUpPlayers = guestPlayers + anonymousPlayers
    const nonSignedUpPct = totalPlayers > 0 ? Math.round((nonSignedUpPlayers / totalPlayers) * 1000) / 10 : 0

    let sessionsStarted = 0
    let soloStarts = 0
    let roomJoins = 0
    let completedSessions = 0
    let totalPlaySec = 0
    let totalActions = 0
    const modeAgg = new Map()
    const deviceAgg = new Map()
    const seriesAgg = new Map()

    for (const row of bucketRows) {
      const sorties = row.solo_starts + row.room_joins
      sessionsStarted += row.sessions_started
      soloStarts += row.solo_starts
      roomJoins += row.room_joins
      completedSessions += row.summaries
      totalPlaySec += row.play_sec
      totalActions += row.actions

      if (row.mode !== 'unknown') {
        let ma = modeAgg.get(row.mode)
        if (!ma) { ma = { sessions: 0, playSec: 0 }; modeAgg.set(row.mode, ma) }
        ma.sessions += Math.max(sorties, row.summaries)
        ma.playSec += row.play_sec
      }

      let da = deviceAgg.get(row.device)
      if (!da) { da = { sessions: 0, playSec: 0 }; deviceAgg.set(row.device, da) }
      da.sessions += row.sessions_started
      da.playSec += row.play_sec

      const hourBucket = Math.floor(row.bucket / ACTOR_BUCKET_MS) * ACTOR_BUCKET_MS
      let sb = seriesAgg.get(hourBucket)
      if (!sb) { sb = { sessions: 0, playSec: 0 }; seriesAgg.set(hourBucket, sb) }
      sb.sessions += row.sessions_started
      sb.playSec += row.play_sec
    }

    const allModes = new Set([...modePlayers.keys(), ...modeAgg.keys()])
    const byMode = [...allModes]
      .filter(m => m !== 'unknown')
      .map(mode => {
        const mp = modePlayers.get(mode) || { players: 0, nonSignedUpPlayers: 0 }
        const ma = modeAgg.get(mode) || { sessions: 0, playSec: 0 }
        return {
          mode,
          players: mp.players,
          nonSignedUpPlayers: mp.nonSignedUpPlayers,
          sessions: ma.sessions,
          playSec: ma.playSec
        }
      })
      .sort((a, b) => b.players - a.players || b.sessions - a.sessions || b.playSec - a.playSec)

    const allDevices = new Set([...devicePlayers.keys(), ...deviceAgg.keys()])
    const byDevice = [...allDevices]
      .map(device => {
        const dp = devicePlayers.get(device) || { players: 0, nonSignedUpPlayers: 0 }
        const da = deviceAgg.get(device) || { sessions: 0, playSec: 0 }
        return {
          device,
          players: dp.players,
          nonSignedUpPlayers: dp.nonSignedUpPlayers,
          sessions: da.sessions,
          playSec: da.playSec
        }
      })
      .sort((a, b) => b.players - a.players || b.sessions - a.sessions)

    const allSeriesBuckets = new Set([...seriesActors.keys(), ...seriesAgg.keys()])
    const series = [...allSeriesBuckets]
      .sort((a, b) => a - b)
      .map(bucket => {
        const sa = seriesActors.get(bucket)
        let sSignedIn = 0
        let sNonSignedUp = 0
        if (sa) {
          for (const tier of sa.values()) {
            if (tier === 'signed_in') sSignedIn++
            else sNonSignedUp++
          }
        }
        const sb = seriesAgg.get(bucket) || { sessions: 0, playSec: 0 }
        return {
          bucket,
          totalPlayers: sSignedIn + sNonSignedUp,
          signedInPlayers: sSignedIn,
          nonSignedUpPlayers: sNonSignedUp,
          sessions: sb.sessions,
          playSec: sb.playSec
        }
      })

    const allTime = {
      sessionsStarted: 0,
      soloStarts: 0,
      roomJoins: 0,
      completedSessions: 0,
      totalPlaySec: 0,
      signedInSessions: 0,
      nonSignedUpSessions: 0
    }
    for (const r of totalRows) {
      allTime.sessionsStarted += r.sessions_started
      allTime.soloStarts += r.solo_starts
      allTime.roomJoins += r.room_joins
      allTime.completedSessions += r.summaries
      allTime.totalPlaySec += r.play_sec
      if (r.tier === 'signed_in') allTime.signedInSessions += r.sessions_started
      else allTime.nonSignedUpSessions += r.sessions_started
    }

    return {
      version: 1,
      timeframe: key,
      generatedAt: now,
      totalPlayers,
      signedInPlayers,
      guestPlayers,
      anonymousPlayers,
      nonSignedUpPlayers,
      nonSignedUpPct,
      sessionsStarted,
      soloStarts,
      roomJoins,
      completedSessions,
      totalPlaySec,
      avgSessionSec: completedSessions > 0 ? Math.round(totalPlaySec / completedSessions) : 0,
      totalActions,
      series,
      byMode,
      byDevice,
      allTime
    }
  }

  return { recordBatch, summary }
}
