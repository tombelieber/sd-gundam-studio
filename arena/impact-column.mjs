import { chunkById } from './chunk-layout.mjs'
import { channels } from './impact-channel.mjs'
import { damageRow } from './impact-body.mjs'
import { sectionLost } from './impact-support.mjs'

// Intersect the vertical through the pilot with a finite cylinder. Leave
// room for its horizontal footprint at each side. A ray-sized opening
// need not admit a pilot, and it still has a sill and a lintel.
function opening(a,x,z,pad) {
  if (!a.through || a.radius<=pad) return
  const u=x-a.x, v=z-a.z, slope=Math.hypot(a.dx,a.dz)
  if (slope<1e-6) {
    if (u*u+v*v>=(a.radius-pad)**2) return
    const end=a.y+a.dy*a.depth
    return [Math.min(a.y,end)-.12,Math.max(a.y,end)+.12]
  }
  const lateral=Math.abs(u*a.dz-v*a.dx)/slope+pad
  if (lateral>=a.radius) return
  const along=(u*a.dx+v*a.dz)/slope
  const rise=(Math.sqrt(a.radius*a.radius-lateral*lateral)-Math.abs(a.dy)*pad)/slope
  if (rise<=0) return
  const mid=a.y+along*a.dy/slope
  // An opening through a setback continues to the outside of its own
  // envelope. Solid material beyond the cell belongs to the next column.
  let low=mid-rise, high=mid+rise
  if (Math.abs(a.dy)>1e-6) {
    const end=a.y+(a.depth+pad-along*slope)/a.dy
    if (a.dy>0) high=Math.min(end,high)
    else low=Math.max(end,low)
  }
  return [low,high]
}

function add(bands,lo,hi) {
  if (hi-lo<1e-6) return
  if (bands.length && bands.at(-1)>=lo-1e-6) bands[bands.length-1]=hi
  else bands.push(lo,hi)
}

// Emit ordered, merged pairs of solid elevations. Use only for a column
// in a breached grid. Intact districts retain their constant-time fast path.
export function solidColumn(g,offset,rows,x,z,pad,bands) {
  bands.length=0
  for (let i=0;i<g.ny;i++) {
    const id=g.base+offset+i*g.stride, row=damageRow(rows,id)
    const bottom=i ? g.ground+i*g.ch : g.plinth
    const top=g.ground+(i+1)*g.ch
    if (!row || row[1]<g.hp) {
      add(bands,bottom,top)
      continue
    }
    // A released floor, collapsed floor under an erased storey, or detached cover panel has no material.
    const chunk=!row[2] || g.site.kind ? null : chunkById(id)
    if (!chunk) continue
    if (sectionLost(chunk,row[2]) && i+1<g.ny) {
      let collapsed=false
      for (let cy=i+1;cy<g.ny;cy++) {
        const aboveId=g.base+offset+cy*g.stride
        const aboveRow=damageRow(rows,aboveId)
        if (!aboveRow || aboveRow[1]<g.hp) break
        if (!aboveRow[2]) { collapsed=true; break }
        if (!sectionLost(chunkById(aboveId),aboveRow[2])) break
      }
      if (collapsed) continue
    }
    const holes=[]
    for (const a of channels(chunk,row[2])) {
      const hole=opening(a,x,z,pad)
      if (hole && hole[1]>bottom && hole[0]<top && hole[0]<hole[1]) holes.push(hole)
    }
    holes.sort((a,b)=>a[0]-b[0])
    let lo=bottom
    for (const [start,end] of holes) {
      add(bands,lo,start)
      lo=Math.max(lo,end)
    }
    add(bands,lo,top)
  }
  return bands
}
