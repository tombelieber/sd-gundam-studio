import {isValidReplayCode, normalizeReplayCode} from './replay-format.mjs'

export const REPLAY_RETENTION_MS = 14 * 24 * 60 * 60 * 1000
export const MAX_UNPINNED_REPLAYS = 1000

const ALLOWED_MODES = new Set(['pvp', 'flight', 'clash', 'relay', 'deck'])
const PUBLIC_SORTS = {
  featured: 'pinned DESC, (peak_humans * 100 + total_kills * 25 + damage_chunks) DESC, ended_at DESC',
  recent: 'ended_at DESC',
  kills: 'total_kills DESC, peak_humans DESC, ended_at DESC',
  players: 'peak_humans DESC, total_kills DESC, ended_at DESC',
  damage: 'damage_chunks DESC, total_kills DESC, ended_at DESC'
}
const GM_SORTS = {
  ...PUBLIC_SORTS,
  pinned: 'pinned DESC, ended_at DESC'
}

function safeJsonArray(text) {
  try {
    const parsed = JSON.parse(text || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function formatRow(row, includeGm = false) {
  if (!row) return null
  const out = {
    code: row.code,
    mode: row.mode,
    roomLabel: row.room_label,
    isPublic: Boolean(row.is_public),
    region: row.region || '',
    createdAt: Number(row.created_at) || 0,
    endedAt: Number(row.ended_at) || 0,
    durationSec: Number(row.duration_sec) || 0,
    frameCount: Number(row.frame_count) || 0,
    byteSize: Number(row.byte_size) || 0,
    peakHumans: Number(row.peak_humans) || 0,
    totalKills: Number(row.total_kills) || 0,
    damageChunks: Number(row.damage_chunks) || 0,
    winner: row.winner == null ? null : Number(row.winner),
    score: [Number(row.score_a) || 0, Number(row.score_b) || 0],
    pilots: safeJsonArray(row.pilots_json),
    highlights: safeJsonArray(row.highlights_json),
    pinned: Boolean(row.pinned),
    expiresAt: row.pinned ? null : (Number(row.expires_at) || 0)
  }
  if (includeGm) {
    out.r2Key = row.r2_key
    out.roomRaw = row.room_raw || ''
  }
  return out
}

export function createReplayStore(storage) {
  const query = (sql, ...args) => storage.sql.exec(sql, ...args).toArray()
  const first = (...args) => query(...args)[0]
  const tx = fn => storage.transactionSync(fn)

  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS replays (' +
      'code TEXT PRIMARY KEY, ' +
      'r2_key TEXT NOT NULL, ' +
      'mode TEXT NOT NULL, ' +
      'room_label TEXT NOT NULL, ' +
      "room_raw TEXT NOT NULL DEFAULT '', " +
      'is_public INTEGER NOT NULL DEFAULT 1, ' +
      "region TEXT NOT NULL DEFAULT '', " +
      'created_at INTEGER NOT NULL, ' +
      'ended_at INTEGER NOT NULL, ' +
      'duration_sec REAL NOT NULL, ' +
      'frame_count INTEGER NOT NULL, ' +
      'byte_size INTEGER NOT NULL, ' +
      'peak_humans INTEGER NOT NULL DEFAULT 0, ' +
      'total_kills INTEGER NOT NULL DEFAULT 0, ' +
      'damage_chunks INTEGER NOT NULL DEFAULT 0, ' +
      'winner INTEGER, ' +
      'score_a REAL NOT NULL DEFAULT 0, ' +
      'score_b REAL NOT NULL DEFAULT 0, ' +
      "pilots_json TEXT NOT NULL DEFAULT '[]', " +
      "highlights_json TEXT NOT NULL DEFAULT '[]', " +
      'pinned INTEGER NOT NULL DEFAULT 0, ' +
      'expires_at INTEGER NOT NULL' +
    ') STRICT;' +
    'CREATE INDEX IF NOT EXISTS replays_ended_idx ON replays(ended_at DESC);' +
    'CREATE INDEX IF NOT EXISTS replays_rank_idx ON replays(peak_humans DESC, total_kills DESC);' +
    'CREATE INDEX IF NOT EXISTS replays_mode_ended_idx ON replays(mode, ended_at DESC);'
  )

  function put(record, now = Date.now()) {
    const code = normalizeReplayCode(record?.code)
    if (!isValidReplayCode(code)) return {ok: false, error: 'invalid_code'}
    if (typeof record?.r2Key !== 'string' || !record.r2Key) return {ok: false, error: 'invalid_key'}
    const mode = ALLOWED_MODES.has(record.mode) ? record.mode : 'flight'
    const pinned = record.pinned ? 1 : 0
    const createdAt = Number.isFinite(record.createdAt) ? Math.floor(record.createdAt) : now
    const endedAt = Number.isFinite(record.endedAt) ? Math.floor(record.endedAt) : now
    const expiresAt = Number.isFinite(record.expiresAt) ? Math.floor(record.expiresAt) : endedAt + REPLAY_RETENTION_MS
    const pilotsJson = JSON.stringify(Array.isArray(record.pilots) ? record.pilots.slice(0, 24) : [])
    const highlightsJson = JSON.stringify(Array.isArray(record.highlights) ? record.highlights.slice(0, 40) : [])
    const scoreA = Array.isArray(record.score) && Number.isFinite(record.score[0]) ? Number(record.score[0]) : 0
    const scoreB = Array.isArray(record.score) && Number.isFinite(record.score[1]) ? Number(record.score[1]) : 0
    const winner = record.winner == null || !Number.isFinite(record.winner) ? null : Math.floor(record.winner)
    return tx(() => {
      query(
        'INSERT OR REPLACE INTO replays(' +
          'code, r2_key, mode, room_label, room_raw, is_public, region, created_at, ended_at, ' +
          'duration_sec, frame_count, byte_size, peak_humans, total_kills, damage_chunks, ' +
          'winner, score_a, score_b, pilots_json, highlights_json, pinned, expires_at' +
        ') VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        code,
        String(record.r2Key).slice(0, 160),
        mode,
        String(record.roomLabel || 'Victoria Harbour').slice(0, 64),
        String(record.roomRaw || '').slice(0, 96),
        record.isPublic ? 1 : 0,
        String(record.region || '').slice(0, 16),
        createdAt,
        endedAt,
        Math.max(0, Number(record.durationSec) || 0),
        Math.max(0, Math.floor(Number(record.frameCount) || 0)),
        Math.max(0, Math.floor(Number(record.byteSize) || 0)),
        Math.max(0, Math.floor(Number(record.peakHumans) || 0)),
        Math.max(0, Math.floor(Number(record.totalKills) || 0)),
        Math.max(0, Math.floor(Number(record.damageChunks) || 0)),
        winner,
        scoreA,
        scoreB,
        pilotsJson,
        highlightsJson,
        pinned,
        expiresAt
      )
      return {ok: true, code}
    })
  }

  function get(rawCode, {includeGm = false, includeKey = false, now = Date.now()} = {}) {
    const code = normalizeReplayCode(rawCode)
    if (!isValidReplayCode(code)) return null
    const row = first('SELECT * FROM replays WHERE code = ?', code)
    if (!row) return null
    if (!includeGm && !row.is_public) return null
    if (!includeGm && !row.pinned && Number(row.expires_at) <= now) return null
    const out = formatRow(row, includeGm)
    if (!includeGm && includeKey) out.r2Key = row.r2_key
    return out
  }

  function listPublic({mode = 'all', sort = 'featured', limit = 20, now = Date.now()} = {}) {
    const cap = Math.max(1, Math.min(30, Math.floor(Number(limit) || 20)))
    const where = ['is_public = 1', '(pinned = 1 OR expires_at > ?)']
    const args = [now]
    if (mode && mode !== 'all') {
      if (mode === 'match') {
        where.push("mode IN ('clash', 'relay', 'deck')")
      } else if (ALLOWED_MODES.has(mode)) {
        where.push('mode = ?')
        args.push(mode)
      }
    }
    const order = PUBLIC_SORTS[sort] || PUBLIC_SORTS.featured
    const rows = query(
      'SELECT * FROM replays WHERE ' + where.join(' AND ') + ' ORDER BY ' + order + ' LIMIT ?',
      ...args,
      cap
    )
    return rows.map(r => formatRow(r, false))
  }

  function listGm({mode = 'all', sort = 'featured', q = '', limit = 60, now = Date.now()} = {}) {
    const cap = Math.max(1, Math.min(100, Math.floor(Number(limit) || 60)))
    const where = ['(pinned = 1 OR expires_at > ?)']
    const args = [now]
    if (mode && mode !== 'all') {
      if (mode === 'match') {
        where.push("mode IN ('clash', 'relay', 'deck')")
      } else if (ALLOWED_MODES.has(mode)) {
        where.push('mode = ?')
        args.push(mode)
      }
    }
    const cleanQ = String(q || '').trim().toLowerCase()
    if (cleanQ) {
      const like = '%' + cleanQ.replace(/[%_]/g, '') + '%'
      where.push('(LOWER(code) LIKE ? OR LOWER(room_label) LIKE ? OR LOWER(room_raw) LIKE ? OR LOWER(pilots_json) LIKE ?)')
      args.push(like, like, like, like)
    }
    const order = GM_SORTS[sort] || GM_SORTS.featured
    const rows = query(
      'SELECT * FROM replays WHERE ' + where.join(' AND ') + ' ORDER BY ' + order + ' LIMIT ?',
      ...args,
      cap
    )
    return rows.map(r => formatRow(r, true))
  }

  function setPinned(rawCode, pinned, nextR2Key, now = Date.now()) {
    const code = normalizeReplayCode(rawCode)
    if (!isValidReplayCode(code)) return {ok: false, error: 'invalid_code'}
    const flag = pinned ? 1 : 0
    const nextExpiry = flag ? now + 10 * 365 * 24 * 60 * 60 * 1000 : now + REPLAY_RETENTION_MS
    const row = first(
      'UPDATE replays SET pinned = ?, r2_key = ?, expires_at = ? WHERE code = ? RETURNING *',
      flag,
      String(nextR2Key).slice(0, 160),
      nextExpiry,
      code
    )
    return row ? {ok: true, replay: formatRow(row, true)} : {ok: false, error: 'not_found'}
  }

  function remove(rawCode) {
    const code = normalizeReplayCode(rawCode)
    if (!isValidReplayCode(code)) return {ok: false, error: 'invalid_code'}
    const row = first('DELETE FROM replays WHERE code = ? RETURNING r2_key', code)
    return row ? {ok: true, r2Key: row.r2_key} : {ok: false, error: 'not_found'}
  }

  function pruneExpired(now = Date.now()) {
    return tx(() => {
      const expired = query('SELECT code, r2_key FROM replays WHERE pinned = 0 AND expires_at <= ?', now)
      if (expired.length) {
        query('DELETE FROM replays WHERE pinned = 0 AND expires_at <= ?', now)
      }
      const overflow = query(
        'SELECT code, r2_key FROM replays WHERE pinned = 0 ORDER BY ended_at DESC LIMIT -1 OFFSET ?',
        MAX_UNPINNED_REPLAYS
      )
      for (const r of overflow) {
        query('DELETE FROM replays WHERE code = ?', r.code)
      }
      const deletedKeys = [...expired, ...overflow].map(r => r.r2_key)
      return {deletedCount: deletedKeys.length, deletedKeys}
    })
  }

  return {put, get, listPublic, listGm, setPinned, remove, pruneExpired}
}
