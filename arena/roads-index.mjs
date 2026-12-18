// The bridge collision query and the search for safe pillar locations
// use the same lane clearances. A temporary index of streets below the
// flyovers also catches lower ramps in multilevel interchanges.
const cell = v => Math.floor(v / 8)

function lowerBound(rows, id) {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid][0] < id) lo = mid + 1
    else hi = mid
  }
  return lo
}

function spanBroken(rows, id, hp) {
  const row = rows[lowerBound(rows, id)]
  return row?.[0] === id && row[1] >= hp
}

function hasRangeDamage(rows, lo, hi) {
  if (!rows?.length || rows[0][0] >= hi || rows[rows.length - 1][0] < lo) return false
  for (let i = lowerBound(rows, lo); i < rows.length && rows[i][0] < hi; i++) {
    if (rows[i][1] > 0) return true
  }
  return false
}

export function roadIndex(network, raisedOnly = false, tagSpan = null) {
  const buckets = new Map()
  let minId = Infinity, maxId = -Infinity
  for (let ri = 0; ri < network.length; ri++) {
    const { path, width } = network[ri]
    const r = width * .5
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1], b = path[n]
      if (raisedOnly && a.y - a.ground < .07 && b.y - b.ground < .07) continue
      const dx = b.x - a.x, dz = b.z - a.z
      const tag = tagSpan ? tagSpan(ri, n, a, b, width) : null
      const span = {
        x: a.x, z: a.z, dx, dz, r, inv: 1 / (dx * dx + dz * dz), y: a.y, dy: b.y - a.y,
        chunkId: tag?.id ?? 0, hp: tag?.hp ?? 0
      }
      if (span.chunkId > 0) {
        if (span.chunkId < minId) minId = span.chunkId
        if (span.chunkId >= maxId) maxId = span.chunkId + 1
      }
      const x1 = cell(Math.max(a.x, b.x) + r), z1 = cell(Math.max(a.z, b.z) + r)
      for (let x = cell(Math.min(a.x, b.x) - r); x <= x1; x++) {
        for (let z = cell(Math.min(a.z, b.z) - r); z <= z1; z++) {
          const id = x + z * 256
          let bin = buckets.get(id)
          if (!bin) buckets.set(id, bin = [])
          bin.push(span)
        }
      }
    }
  }

  // Same sampled grades and widths as the rendering. Rounded ends connect
  // neighbouring spans on the inside of turns.
  return function elevation(x, z, pad = 0, below = Infinity, damageChunks = null) {
    const checkDamage = minId < maxId && hasRangeDamage(damageChunks, minId, maxId)
    let result = -Infinity
    const x1 = cell(x + pad), z1 = cell(z + pad)
    for (let i = cell(x - pad); i <= x1; i++) {
      for (let j = cell(z - pad); j <= z1; j++) {
        const bin = buckets.get(i + j * 256)
        if (!bin) continue
        for (const span of bin) {
          if (checkDamage && span.chunkId && spanBroken(damageChunks, span.chunkId, span.hp)) continue
          const u = x - span.x, v = z - span.z, r = span.r + pad
          const t = Math.min(1, Math.max(0, (u * span.dx + v * span.dz) * span.inv))
          const ex = u - t * span.dx, ez = v - t * span.dz
          const y = span.y + t * span.dy
          if (y < below && ex * ex + ez * ez <= r * r) result = Math.max(result, y)
        }
      }
    }
    return result
  }
}
