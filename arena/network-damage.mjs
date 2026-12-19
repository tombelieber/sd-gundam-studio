import { MAX_DAMAGE_CHUNKS } from './destruction.mjs'
import { validChannels } from './impact-channel.mjs'

// Preserve the original [id gap, cumulative damage] pairs. Only changed
// perforations need the optional, ordinal-indexed extension. An unmodified
// chunk reuses its immutable channel list between snapshots.
export function damageChanges(rows, previous = [], allowRepair = false) {
  if (rows === previous) return null
  const cur = rows ?? [], prev = previous ?? []
  if (!cur.length && !allowRepair) return null
  if (cur.length > MAX_DAMAGE_CHUNKS || prev.length > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  const pairs = []
  let cuts, i = 0, j = 0, last = 0
  while (i < cur.length || (allowRepair && j < prev.length)) {
    const row = cur[i], prior = prev[j]
    if (prior && (!row || prior[0] < row[0])) {
      j++
      if (allowRepair) {
        pairs.push(prior[0] - last, 0)
        last = prior[0]
      }
      continue
    }
    i++
    if (prior?.[0] === row[0]) {
      j++
      if (prior[1] === row[1] && prior[2] === row[2] && prior[3] === row[3]) continue
    }
    if (row[2]) {
      const entry=[pairs.length >> 1,row[2]]
      if (row[3]!=null) entry.push(row[3])
      ;(cuts ??= []).push(entry)
    }
    pairs.push(row[0] - last, row[1])
    last = row[0]
  }
  return cuts ? {pairs,cuts} : pairs.length ? pairs : null
}

// Repeated updates are harmless. Older snapshots keep their own rows during
// prediction, interpolation and server-time repair.
export function mergeDamage(rows = [], update, allowRepair = false) {
  if (update == null) return rows
  const patch = update.pairs ?? update, cuts = update.cuts
  if (!Array.isArray(patch) || !patch.length || patch.length % 2 ||
      patch.length > (allowRepair ? 4 : 2) * MAX_DAMAGE_CHUNKS ||
      (cuts !== undefined && (!Array.isArray(cuts) || cuts.length > MAX_DAMAGE_CHUNKS))) {
    throw RangeError('Invalid damage update')
  }
  const next = []
  let cursor = 0, id = 0, ordinal = 0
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
    const entry = cuts?.[ordinal]
    if (entry?.[0] === i/2) {
      if (!damage || !Array.isArray(entry) || !validChannels(entry[1])) throw RangeError('Invalid channel data')
      const row=[id,damage,entry[1]]
      if (entry.length>2) {
        if (entry.length!==3 || (entry[2]|0)!==entry[2]) throw RangeError('Invalid impact time')
        row.push(entry[2])
      }
      next.push(row)
      ordinal++
    } else if (!allowRepair || damage > 0) next.push([id,damage])
  }
  if (cuts && ordinal !== cuts.length) throw RangeError('Invalid channel order')
  if (next.length + rows.length - cursor > MAX_DAMAGE_CHUNKS) throw RangeError('Damage ledger too large')
  while (cursor < rows.length) next.push(rows[cursor++])
  return next
}

// Old clients stop after the pairs. A tail record holds its pair index and
// channel count in one u16, then one or more little-endian u48 cuts.
export function damagePairs(update) {
  return (update?.pairs ?? update)?.length >> 1
}

export function damageBytes(update) {
  let bytes = damagePairs(update) * 6
  if (update?.cuts) for (const [,list,tick] of update.cuts) bytes += 2 + list.length*6 + (tick==null ? 0 : 4)
  return bytes
}

export function writeDamage(v, off, update) {
  const pairs = update.pairs ?? update
  for (let i = 0; i < pairs.length; i += 2) {
    v.setUint32(off, pairs[i], true)
    v.setUint16(off+4, pairs[i+1], true)
    off += 6
  }
  if (update.cuts) for (const [index,list,tick] of update.cuts) {
    v.setUint16(off, (index << 3) | (tick==null ? 0 : 4) | (list.length-1), true)
    off += 2
    if (tick!=null) {
      v.setInt32(off,tick,true)
      off += 4
    }
    for (const n of list) {
      v.setUint32(off, n, true)
      v.setUint16(off+4, Math.floor(n / 2 ** 32), true)
      off += 6
    }
  }
  return off
}

export function readDamage(v, off, count) {
  if (!count && off === v.byteLength) return null
  if (!count || count > 2*MAX_DAMAGE_CHUNKS || off+count*6 > v.byteLength) throw RangeError('Invalid pair count')
  const pairs = new Array(2*count)
  for (let i = 0; i < pairs.length; i += 2) {
    pairs[i] = v.getUint32(off, true)
    pairs[i+1] = v.getUint16(off+4, true)
    off += 6
  }
  if (off === v.byteLength) return pairs
  const cuts = []
  while (off < v.byteLength) {
    const header = v.getUint16(off,true), n = (header & 3)+1
    off += 2
    const list = []
    const entry = [header >> 3,list]
    if (header&4) {
      entry.push(v.getInt32(off,true))
      off+=4
    }
    if (cuts.length >= count || off+6*n > v.byteLength) throw RangeError('Invalid channel count')
    for (let i = 0; i < n; i++) {
      list.push(v.getUint32(off, true) + v.getUint16(off+4, true) * 2 ** 32)
      off += 6
    }
    cuts.push(entry)
  }
  return {pairs,cuts}
}
