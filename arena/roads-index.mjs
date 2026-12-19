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

function spanBroken(rows, span, x,y,z,pad) {
  const {chunkId:id,hp,tag}=span
  const row = rows[lowerBound(rows, id)]
  return row?.[0] === id && (row[1] >= hp ||
    (tag.box && piercedAt(tag.box,row[2],x,y,z,pad)))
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
  const buckets = new Map()
  let minId = Infinity, maxId = -Infinity
  for (let ri = 0; ri < network.length; ri++) {
    const { path, width } = network[ri]
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1], b = path[n]
      const r = width==null ? .5*(Math.hypot(a.dx,a.dz)+Math.hypot(b.dx,b.dz)) : width*.5
      if (raisedOnly && a.y - a.ground < .07 && b.y - b.ground < .07) continue
      const dx = b.x - a.x, dz = b.z - a.z
      const tag = tagSpan ? tagSpan(ri, n, a, b, 2*r) : null
      const span = {
        x: a.x, z: a.z, dx, dz, r, inv: 1 / (dx * dx + dz * dz), y: a.y, dy: b.y - a.y,
        chunkId: tag?.id ?? 0, hp: tag?.hp ?? 0, tag,
        thickness: a.slab ?? .2
      }
      if (span.chunkId > 0) {
        ;(tag.segments??=[]).push({x:a.x,z:a.z,y:a.y,dx,dz,dy:span.dy,inv:span.inv,r,thickness:span.thickness})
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
  function elevation(x, z, pad = 0, below = Infinity, damageChunks = null) {
    const checkDamage = minId < maxId && hasRangeDamage(damageChunks, minId, maxId)
    let result = -Infinity
    const x1 = cell(x + pad), z1 = cell(z + pad)
    for (let i = cell(x - pad); i <= x1; i++) {
      for (let j = cell(z - pad); j <= z1; j++) {
        const bin = buckets.get(i + j * 256)
        if (!bin) continue
        for (const span of bin) {
          const u = x - span.x, v = z - span.z, r = span.r + pad
          const t = Math.min(1, Math.max(0, (u * span.dx + v * span.dz) * span.inv))
          const ex = u - t * span.dx, ez = v - t * span.dz
          const y = span.y + t * span.dy
          if (y>=below || ex*ex+ez*ez>r*r) continue
          if (checkDamage && span.chunkId && spanBroken(damageChunks,span,x,y,z,pad)) continue
          result = Math.max(result, y)
        }
      }
    }
    return result
  }
  // Ray traversal visits only the crossed buckets. The height query is
  // unsuitable for bullets: it treats all air underneath the slab as solid
  // and can hide the recessed end of a partially drilled deck.
  elevation.ray = function(a,dx,dy,dz,best,rows,underpass) {
    let x=cell(a.x), z=cell(a.z), at=0
    const sx=Math.sign(dx), sz=Math.sign(dz), range={}
    let tx=dx ? ((x+(sx>0?1:0))*8-a.x)/dx : Infinity
    let tz=dz ? ((z+(sz>0?1:0))*8-a.z)/dz : Infinity
    const check=hasRangeDamage(rows,minId,maxId)
    while (at<=1 && at<best) {
      const bin=buckets.get(x+z*256)
      if (bin) for (const s of bin) {
        if (!clipDeck(range,s,a.x,a.y,a.z,dx,dy,dz,0,1) || range.enter>=best) continue
        let t=range.enter
        if (underpass && a.y+t*dy>=underpass.deck &&
            a.x+t*dx>=underpass.west && a.x+t*dx<=underpass.east &&
            a.z+t*dz>=underpass.north && a.z+t*dz<=underpass.south) continue
        if (check) {
          const row=rows[lowerBound(rows,s.chunkId)]
          if (row?.[0]===s.chunkId) {
            if (row[1]>=s.hp) continue
            if (row[2]) t=strikeTime(channels(s.tag.box,row[2]),a,dx,dy,dz,t,range.exit,0)
          }
        }
        if (t<best) best=t
      }
      if (tx<tz) { at=tx; tx+=8/Math.abs(dx); x+=sx }
      else { at=tz; tz+=8/Math.abs(dz); z+=sz }
    }
    return best
  }
  return elevation
}
