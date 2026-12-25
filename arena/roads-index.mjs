import { piercedAt } from './impact-support.mjs'
import { clipDeck } from './impact-deck.mjs'
import { channels, strikeTime } from './impact-channel.mjs'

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

function spanBroken(rows, id, hp, tag, x, y, z, pad) {
  const row = rows[lowerBound(rows, id)]
  return row?.[0] === id && (row[1] >= hp ||
    (tag.box && piercedAt(tag.box, row[2], x, y, z, pad)))
}

function hasRangeDamage(rows, lo, hi) {
  if (!rows?.length || rows[0][0] >= hi || rows[rows.length - 1][0] < lo) return false
  for (let i = lowerBound(rows, lo); i < rows.length && rows[i][0] < hi; i++) {
    if (rows[i][1] > 0) return true
  }
  return false
}

// On tight bends the centre of the envelope can be entirely off the road.
// Keep the anchor on the deck while still covering the original bounds.
export function deckBounds(box, minHeight) {
  const midX=(box.minX+box.maxX)*.5, midZ=(box.minZ+box.maxZ)*.5
  let x=midX, z=midZ, nearest=Infinity
  for (const s of box.segments) {
    const k=Math.max(.001,Math.min(.999,((midX-s.x)*s.dx+(midZ-s.z)*s.dz)*s.inv))
    const px=s.x+k*s.dx, pz=s.z+k*s.dz
    const dist=(px-midX)**2+(pz-midZ)**2
    if (dist<s.r*s.r) { x=midX; z=midZ; break }
    if (dist<nearest) { nearest=dist; x=px; z=pz }
  }
  return {x,z,y:(box.loY+box.hiY)*.5,
    w:Math.max(1.2,box.maxX-box.minX+2*Math.abs(x-midX)),
    d:Math.max(1.2,box.maxZ-box.minZ+2*Math.abs(z-midZ)),
    h:Math.max(minHeight,box.hiY-box.loY)}
}

export function roadIndex(network, raisedOnly = false, tagSpan = null) {
  const hasTags = tagSpan !== null
  const buckets = new Map()
  const tempFloats = []
  const tempChunkIds = hasTags ? [] : null
  const tempHps = hasTags ? [] : null
  const tempThicknesses = hasTags ? [] : null
  const tags = hasTags ? [] : null
  let spanCount = 0
  let minId = Infinity, maxId = -Infinity

  for (let ri = 0; ri < network.length; ri++) {
    const { path, width } = network[ri]
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1], b = path[n]
      const r = width == null ? .5 * (Math.hypot(a.dx, a.dz) + Math.hypot(b.dx, b.dz)) : width * .5
      if (raisedOnly && a.y - a.ground < .07 && b.y - b.ground < .07) continue
      const dx = b.x - a.x, dz = b.z - a.z
      const inv = 1 / (dx * dx + dz * dz)
      const dy = b.y - a.y
      const idx = spanCount++
      tempFloats.push(a.x, a.z, dx, dz, r, inv, a.y, dy)
      if (hasTags) {
        const tag = tagSpan(ri, n, a, b, 2 * r)
        const chunkId = tag?.id ?? 0
        const hp = tag?.hp ?? 0
        const thickness = a.slab ?? .2
        tempChunkIds.push(chunkId)
        tempHps.push(hp)
        tempThicknesses.push(thickness)
        tags.push(tag)
        if (chunkId > 0) {
          ;(tag.segments ??= []).push({ x: a.x, z: a.z, y: a.y, dx, dz, dy, inv, r, thickness })
          if (chunkId < minId) minId = chunkId
          if (chunkId >= maxId) maxId = chunkId + 1
        }
      }
      const x1 = cell(Math.max(a.x, b.x) + r), z1 = cell(Math.max(a.z, b.z) + r)
      for (let x = cell(Math.min(a.x, b.x) - r); x <= x1; x++) {
        for (let z = cell(Math.min(a.z, b.z) - r); z <= z1; z++) {
          const id = x + z * 256
          let bin = buckets.get(id)
          if (!bin) buckets.set(id, bin = [])
          bin.push(idx)
        }
      }
    }
  }

  const spans = Float64Array.from(tempFloats)
  tempFloats.length = 0
  const chunkIds = hasTags ? Int32Array.from(tempChunkIds) : null
  const hps = hasTags ? Float32Array.from(tempHps) : null
  const thicknesses = hasTags ? Float32Array.from(tempThicknesses) : null

  // Freeze spatial buckets into sorted CSR TypedArrays and drop the temporary Map + arrays.
  const cellKeys = new Int32Array(buckets.size)
  let keyWrite = 0
  let totalRefs = 0
  for (const [k, bin] of buckets) {
    cellKeys[keyWrite++] = k
    totalRefs += bin.length
  }
  cellKeys.sort()
  const cellOffsets = new Uint32Array(cellKeys.length + 1)
  const cellItems = new Uint32Array(totalRefs)
  let refWrite = 0
  for (let i = 0; i < cellKeys.length; i++) {
    cellOffsets[i] = refWrite
    const bin = buckets.get(cellKeys[i])
    for (let j = 0; j < bin.length; j++) cellItems[refWrite++] = bin[j]
  }
  cellOffsets[cellKeys.length] = refWrite
  buckets.clear()

  function findCell(id) {
    let lo = 0, hi = cellKeys.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const k = cellKeys[mid]
      if (k < id) lo = mid + 1
      else if (k > id) hi = mid - 1
      else return mid
    }
    return -1
  }

  // Same sampled grades and widths as the rendering. Rounded ends connect
  // neighbouring spans on the inside of turns.
  function elevation(x, z, pad = 0, below = Infinity, damageChunks = null) {
    const checkDamage = hasTags && minId < maxId && hasRangeDamage(damageChunks, minId, maxId)
    let result = -Infinity
    const x1 = cell(x + pad), z1 = cell(z + pad)
    for (let i = cell(x - pad); i <= x1; i++) {
      for (let j = cell(z - pad); j <= z1; j++) {
        const slot = findCell(i + j * 256)
        if (slot < 0) continue
        const start = cellOffsets[slot], end = cellOffsets[slot + 1]
        for (let k = start; k < end; k++) {
          const idx = cellItems[k]
          const o = idx * 8
          const u = x - spans[o], v = z - spans[o + 1]
          const sdx = spans[o + 2], sdz = spans[o + 3]
          const r = spans[o + 4] + pad
          const t = Math.min(1, Math.max(0, (u * sdx + v * sdz) * spans[o + 5]))
          const ex = u - t * sdx, ez = v - t * sdz
          const y = spans[o + 6] + t * spans[o + 7]
          if (y >= below || ex * ex + ez * ez > r * r) continue
          if (checkDamage) {
            const cid = chunkIds[idx]
            if (cid && spanBroken(damageChunks, cid, hps[idx], tags[idx], x, y, z, pad)) continue
          }
          result = Math.max(result, y)
        }
      }
    }
    return result
  }
  // Ray traversal visits only the crossed buckets. The height query is
  // unsuitable for bullets: it treats all air underneath the slab as solid
  // and can hide the recessed end of a partially drilled deck.
  const raySpan = { x: 0, z: 0, dx: 0, dz: 0, r: 0, inv: 0, y: 0, dy: 0, thickness: 0.2 }
  elevation.ray = function(a, dx, dy, dz, best, rows, underpass) {
    let x = cell(a.x), z = cell(a.z), at = 0
    const sx = Math.sign(dx), sz = Math.sign(dz), range = {}
    let tx = dx ? ((x + (sx > 0 ? 1 : 0)) * 8 - a.x) / dx : Infinity
    let tz = dz ? ((z + (sz > 0 ? 1 : 0)) * 8 - a.z) / dz : Infinity
    const check = hasTags && hasRangeDamage(rows, minId, maxId)
    while (at <= 1 && at < best) {
      const slot = findCell(x + z * 256)
      if (slot >= 0) {
        const start = cellOffsets[slot], end = cellOffsets[slot + 1]
        for (let k = start; k < end; k++) {
          const idx = cellItems[k]
          const o = idx * 8
          raySpan.x = spans[o]
          raySpan.z = spans[o + 1]
          raySpan.dx = spans[o + 2]
          raySpan.dz = spans[o + 3]
          raySpan.r = spans[o + 4]
          raySpan.inv = spans[o + 5]
          raySpan.y = spans[o + 6]
          raySpan.dy = spans[o + 7]
          raySpan.thickness = hasTags ? thicknesses[idx] : 0.2
          if (!clipDeck(range, raySpan, a.x, a.y, a.z, dx, dy, dz, 0, 1) || range.enter >= best) continue
          let t = range.enter
          if (underpass && a.y + t * dy >= underpass.deck &&
              a.x + t * dx >= underpass.west && a.x + t * dx <= underpass.east &&
              a.z + t * dz >= underpass.north && a.z + t * dz <= underpass.south) continue
          if (check) {
            const cid = chunkIds[idx]
            const row = rows[lowerBound(rows, cid)]
            if (row?.[0] === cid) {
              if (row[1] >= hps[idx]) continue
              if (row[2]) t = strikeTime(channels(tags[idx].box, row[2]), a, dx, dy, dz, t, range.exit, 0)
            }
          }
          if (t < best) best = t
        }
      }
      if (tx < tz) { at = tx; tx += 8 / Math.abs(dx); x += sx }
      else { at = tz; tz += 8 / Math.abs(dz); z += sz }
    }
    return best
  }
  return elevation
}
