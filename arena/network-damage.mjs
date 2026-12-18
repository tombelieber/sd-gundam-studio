import {MAX_DAMAGE_CHUNKS} from './destruction.mjs'

// Every legacy match starts with intact buildings and only accumulates damage.
// Shared open worlds additionally permit server-driven gradual repair (including
// full restoration to 0, which removes the chunk from the sparse ledger).
// Encode only changed rows, using gaps between IDs within this packet and
// absolute cumulative damage. A fresh socket has no previous rows and receives
// the entire ledger.
export function damageChanges(rows, previous = [], allowRepair = false) {
  if (rows === previous) return null
  if (!allowRepair && !rows?.length) return null
  const cur = rows ?? []
  const prev = previous ?? []
  if (cur.length > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  if (!allowRepair) {
    const patch = []
    let cursor = 0, last = 0
    for (const [id, damage] of cur) {
      if (prev[cursor]?.[0] === id) {
        const prior = prev[cursor++]
        if (prior[1] === damage) continue
      }
      patch.push(id - last, damage)
      last = id
    }
    return patch.length ? patch : null
  }
  const patch = []
  let i = 0, j = 0, last = 0
  while (i < cur.length || j < prev.length) {
    const curId = i < cur.length ? cur[i][0] : Infinity
    const prevId = j < prev.length ? prev[j][0] : Infinity
    if (curId === prevId) {
      if (cur[i][1] !== prev[j][1]) {
        patch.push(curId - last, cur[i][1])
        last = curId
      }
      i++; j++
    } else if (curId < prevId) {
      patch.push(curId - last, cur[i][1])
      last = curId
      i++
    } else {
      // Chunk fully repaired and removed from the active ledger.
      patch.push(prevId - last, 0)
      last = prevId
      j++
    }
  }
  return patch.length ? patch : null
}

// WebSocket delivers updates in order. Repeated updates are harmless and
// older snapshots keep their own rows while a new frame is being rendered.
export function mergeDamage(rows = [], patch, allowRepair = false) {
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
      if (!allowRepair && prior[1] > damage) throw RangeError('Damage regressed')
    }
    if (!allowRepair || damage > 0) next.push([id, damage])
  }
  if (next.length + rows.length - cursor > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  while (cursor < rows.length) next.push(rows[cursor++])
  return next
}
