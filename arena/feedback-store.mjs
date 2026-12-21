import { createRateWindow } from './rate-window.mjs'

export const FEEDBACK_STATUSES = Object.freeze(['new', 'read', 'planned', 'done', 'spam'])
const RATE_WINDOW_MS = 600_000
const RATE_LIMIT = 3
const MAX_ROWS = 2000
const PRUNE_EVERY = 25
export const GLOBAL_NOTIFY_HOURLY_CAP = 20
const GLOBAL_NOTIFY_WINDOW_MS = 3_600_000

export function createFeedbackStore(storage) {
  const query = (sql, ...args) => storage.sql.exec(sql, ...args).toArray()
  const first = (...args) => query(...args)[0]
  const tx = fn => storage.transactionSync(fn)
  const rates = createRateWindow({ windowMs: RATE_WINDOW_MS, limit: RATE_LIMIT, maxKeys: 4096 })
  let lastPrunedId = 0

  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS player_feedback (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
      'ts INTEGER NOT NULL, ' +
      'category TEXT NOT NULL, ' +
      'message TEXT NOT NULL, ' +
      'contact TEXT NOT NULL, ' +
      'pilot TEXT NOT NULL, ' +
      'surface TEXT NOT NULL, ' +
      'locale TEXT NOT NULL, ' +
      'revision TEXT NOT NULL, ' +
      'viewport TEXT NOT NULL, ' +
      'country TEXT NOT NULL, ' +
      'colo TEXT NOT NULL, ' +
      'user_agent TEXT NOT NULL, ' +
      "status TEXT NOT NULL DEFAULT 'new', " +
      "delivery TEXT NOT NULL DEFAULT ''" +
    ') STRICT;' +
    'CREATE INDEX IF NOT EXISTS player_feedback_ts_id ON player_feedback(ts DESC, id DESC);' +
    'CREATE INDEX IF NOT EXISTS player_feedback_status_ts ON player_feedback(status, ts DESC);'
  )

  function submit(entry, clientHash, now = Date.now()) {
    if (!rates.take(clientHash, now)) return { accepted: false, error: 'rate' }
    return tx(() => {
      const inserted = first(
        'INSERT INTO player_feedback(' +
          'ts, category, message, contact, pilot, surface, locale, revision, viewport, country, colo, user_agent' +
        ') VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, ts',
        now,
        entry.category,
        entry.message,
        entry.contact || '',
        entry.pilot || '',
        entry.surface || 'hangar',
        entry.locale || 'en',
        entry.revision || '',
        entry.viewport || '',
        entry.country || '',
        entry.colo || 'LOC',
        entry.userAgent || ''
      )
      if (inserted && inserted.id > MAX_ROWS &&
          (lastPrunedId === 0 || inserted.id - lastPrunedId >= PRUNE_EVERY || inserted.id < lastPrunedId)) {
        query('DELETE FROM player_feedback WHERE id <= ?', inserted.id - MAX_ROWS)
        lastPrunedId = inserted.id
      }
      return { accepted: true, id: inserted?.id ?? null, ts: inserted?.ts ?? now }
    })
  }

  function list({ limit = 50, beforeId = 0, category = '', status = '' } = {}) {
    const cap = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)))
    const where = []
    const args = []
    if (Number.isInteger(beforeId) && beforeId > 0) {
      where.push('id < ?')
      args.push(beforeId)
    }
    if (typeof category === 'string' && category.length > 0) {
      where.push('category = ?')
      args.push(category)
    }
    if (typeof status === 'string' && status.length > 0 && FEEDBACK_STATUSES.includes(status)) {
      where.push('status = ?')
      args.push(status)
    }
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : ''
    const items = query(
      'SELECT * FROM player_feedback' + clause + ' ORDER BY ts DESC, id DESC LIMIT ?',
      ...args,
      cap
    )
    const countRows = query('SELECT status, COUNT(*) AS n FROM player_feedback GROUP BY status')
    const counts = { new: 0, read: 0, planned: 0, done: 0, spam: 0 }
    for (const row of countRows) {
      if (Object.hasOwn(counts, row.status)) counts[row.status] = Number(row.n) || 0
    }
    return { items, counts }
  }

  function updateStatus(id, status) {
    if (!Number.isInteger(id) || id <= 0 || !FEEDBACK_STATUSES.includes(status)) {
      return { ok: false }
    }
    const row = first(
      'UPDATE player_feedback SET status = ? WHERE id = ? RETURNING id',
      status,
      id
    )
    return { ok: !!row }
  }

  function recordDelivery(id, delivery) {
    if (!Number.isInteger(id) || id <= 0) return { ok: false }
    const clean = String(delivery ?? '').slice(0, 160)
    const row = first(
      'UPDATE player_feedback SET delivery = ? WHERE id = ? RETURNING id',
      clean,
      id
    )
    return { ok: !!row }
  }

  function reserveNotification(id, { limit = GLOBAL_NOTIFY_HOURLY_CAP, windowMs = GLOBAL_NOTIFY_WINDOW_MS, now = Date.now() } = {}) {
    if (!Number.isInteger(id) || id <= 0) return false
    return tx(() => {
      const row = first(
        "SELECT COUNT(*) AS n FROM player_feedback WHERE ts >= ? AND delivery != '' AND delivery != 'none' AND delivery != 'capped'",
        now - windowMs
      )
      const count = Number(row?.n) || 0
      if (count >= limit) {
        query("UPDATE player_feedback SET delivery = 'capped' WHERE id = ?", id)
        return false
      }
      const updated = first(
        "UPDATE player_feedback SET delivery = 'pending' WHERE id = ? AND delivery = '' RETURNING id",
        id
      )
      return Boolean(updated)
    })
  }

  return { submit, list, updateStatus, recordDelivery, reserveNotification }
}
