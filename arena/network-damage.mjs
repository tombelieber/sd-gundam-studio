import {MAX_DAMAGE_CHUNKS} from './destruction.mjs'

// Every match starts with intact buildings. The simulation replaces sorted
// rows on damage and never repairs them. Encode only changed rows, using
// gaps between IDs within this packet and absolute cumulative damage.
// A fresh socket has no previous rows and receives the entire ledger.
export function damageChanges(rows, previous = []) {
  if (!rows?.length || rows === previous) return null
  if (rows.length > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  const patch = []
  let cursor = 0, last = 0
  for (const [id, damage] of rows) {
    if (previous[cursor]?.[0] === id) {
      const prior = previous[cursor++]
      if (prior[1] === damage) continue
    }
    patch.push(id - last, damage)
    last = id
  }
  return patch.length ? patch : null
}

// WebSocket delivers updates in order. Repeated updates are harmless and
// older snapshots keep their own rows while a new frame is being rendered.
export function mergeDamage(rows = [], patch) {
  if (patch == null) return rows
  if (!Array.isArray(patch) || !patch.length || patch.length % 2 || patch.length > 2 * MAX_DAMAGE_CHUNKS) {
    throw RangeError('Invalid damage update')
  }
  const next = []
  let cursor = 0, id = 0
  for (let i = 0; i < patch.length; i += 2) {
    const gap = patch[i], damage = patch[i + 1]
    id += gap
    if (!Number.isInteger(gap) || gap < 1 || id > 0x7fffffff ||
        !Number.isInteger(damage) || damage < 0 || damage > 65535) {
      throw RangeError('Invalid damage row')
    }
    while (cursor < rows.length && rows[cursor][0] < id) next.push(rows[cursor++])
    if (rows[cursor]?.[0] === id) {
      const prior = rows[cursor++]
      if (prior[1] > damage) throw RangeError('Damage regressed')
    }
    next.push([id, damage])
  }
  if (next.length + rows.length - cursor > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  while (cursor < rows.length) next.push(rows[cursor++])
  return next
}
