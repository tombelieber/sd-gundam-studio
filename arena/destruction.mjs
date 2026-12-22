import { solidColumn } from './impact-column.mjs'
import { chunkById as staticChunkById, gridForId, gridOf, columns } from './chunk-layout.mjs'
import { dynamicChunkById, isDynamicId } from './dynamic-destructibles.mjs'
import { isStaticPropId, staticPropById } from './static-props.mjs'
import { isRoadCraterId, roadCraterById } from './road-craters.mjs'
import { dropPanels, hasMeasuredPanels } from './wan-chai-support.mjs'
import { channels, cutChannel, strikeTime } from './impact-channel.mjs'
import { sectionLost, severed, survivingFraction } from './impact-support.mjs'
import { sections,profileTime,roofAtProfile } from './impact-profiles.mjs'
import { contactMargin as seam, nearBuildings } from './skyline-collision.mjs'
import { boxes, DECK_X, DECK_Z } from './cover-layout.mjs'
export { chunkNeighbor, chunkBuilding } from './chunk-layout.mjs'
export const MAX_DAMAGE_CHUNKS=4096
export const SINGLE_LAYER_MIN_H=1.0

export function chunkById(id) {
  if (isDynamicId(id)) return dynamicChunkById(id)
  if (isStaticPropId(id)) return staticPropById(id)
  if (isRoadCraterId(id)) return roadCraterById(id)
  return staticChunkById(id)
}

// Coordinates are reconstructed from lot centres and fractional cell spans.
// Tolerate rounding at a shared plane without inflating actual impact ranges.
const timeSeam=1e-11

function lowerBound(rows,id) {
  let low=0, high=rows.length
  while(low<high) {
    const mid=(low+high)>>>1
    if(rows[mid][0]<id) low=mid+1
    else high=mid
  }
  return low
}
export function chunkDamage(rows,id) {
  if(!rows?.length) return 0
  const row=rows[lowerBound(rows,id)]
  return row?.[0]===id ? row[1] : 0
}
export function damagedGrid(rows,g) {
  if(!g || !rows?.length || rows[0][0]>=g.end || rows[rows.length-1][0]<g.base) return false
  return rows[lowerBound(rows,g.base)]?.[0]<g.end
}
// A dent has no effect on collision. Find the first actual hole without
// iterating over damage in other buildings or creating per-frame lookup maps.
function brokenGrid(rows,g) {
  if(!g || !rows?.length || rows[0][0]>=g.end || rows[rows.length-1][0]<g.base) return false
  for(let i=lowerBound(rows,g.base);i<rows.length && rows[i][0]<g.end;i++) {
    if(rows[i][1]>=g.hp) return true
  }
  return false
}

function supportedCell(g,id,rows) {
  const row=rows[lowerBound(rows,id)]
  if(row?.[0]!==id || row[1]<g.hp) return true
  return !!row[2] && !g.site.kind && !sectionLost(chunkById(id),row[2])
}

// Flood a storey from the piers supported by the floor below. A connected
// floor plate can cantilever across a hole, but cannot float if staggered
// cuts on two adjacent storeys leave no common bearing points.
function cascade(g,id,rows,write) {
  const size=g.stride, first=id-(id-g.base)%size
  const loose=new Uint8Array(size), supported=new Uint16Array(size)
  let count=0
  function connect(i) {
    if(!loose[i]) return
    loose[i]=0
    supported[count++]=i
  }
  for(let base=first;base<g.end;base+=size) {
    count=0
    let total=0, standing=0
    loose.fill(0)
    for(let i=0;i<size;i++) {
      if(g.columns?.[i]===0) continue
      total++
      if(!supportedCell(g,base+i,rows)) continue
      standing++
      if(base===g.base || supportedCell(g,base+i-size,rows)) supported[count++]=i
      else loose[i]=1
    }
    for(let j=0;j<count && count<standing;j++) {
      const i=supported[j]
      if(i%g.nx>0) connect(i-1)
      if(i%g.nx<g.nx-1) connect(i+1)
      if(i>=g.nx) connect(i-g.nx)
      if(i+g.nx<size) connect(i+g.nx)
    }
    if(count<standing) {
      for(let i=0;i<size;i++) if(loose[i]) write(base+i,g.hp)
    }
    // Losing two thirds of a storey fails the remaining load paths above.
    if(count*3<=total) {
      if(!g.site.kind && g.ch>=SINGLE_LAYER_MIN_H && g.landmark?.key!=='wheel' && !hasMeasuredPanels(g.site.lot)) {
        let hasStandingAbove=false
        for(let i=base+size;i<g.end;i++) {
          if(g.columns?.[(i-g.base)%size]!==0 && supportedCell(g,i,rows)) {
            hasStandingAbove=true
            break
          }
        }
        if(!hasStandingAbove) {
          for(let i=0;i<size;i++) {
            if(g.columns?.[i]!==0) write(base+i,g.hp,g,true)
          }
          return
        }
      }
      for(let i=base+size;i<g.end;i++) {
        if(g.columns?.[(i-g.base)%size]!==0) write(i,g.hp)
      }
      return
    }
    if(base!==first && count===standing) return
  }
}

function drill(c,prior,impact,amount,breaking) {
  if (!impact || impact.pressure) return breaking ? undefined : prior
  const rays=impact.rays ?? [impact]
  let cuts=prior
  for(let i=0;i<rays.length;i++) {
    const ray=rays[i]
    const power=impact.rays ? amount*ray.power/impact.total : amount
    cuts=cutChannel(c,cuts,ray.from,ray.hit,impact.weapon,power,breaking && i===rays.length-1)
    if(!cuts) break
  }
  return cuts
}

// A deck may cantilever from a surviving neighbour. Only release its
// weight when the last mounting fails. Record the torn joint at the
// underside, with one common room time for the falling traffic and slab.
function releaseDecks(post,rows,weapon,tick) {
  const broken=[post.id]
  for(const {deck,posts} of post.joints) {
    const c=staticPropById(deck)
    if(chunkDamage(rows,deck)>=c.hp ||
       posts.some(id=>chunkDamage(rows,id)<post.hp)) continue
    const i=lowerBound(rows,deck), existing=rows[i]?.[0]===deck
    if(!existing && rows.length===MAX_DAMAGE_CHUNKS) return null
    const joint={x:post.x,y:post.crown-.2,z:post.z}
    const cuts=cutChannel(c,null,post,joint,weapon,c.hp,true)
    const row=[deck,c.hp,cuts,tick]
    if(existing) rows[i]=row
    else rows.splice(i,0,row)
    broken.push(deck)
  }
  return broken
}

export function applyDamage(state,id,amount,impact) {
  if(isDynamicId(id) || isStaticPropId(id) || isRoadCraterId(id)) {
    const meta=isDynamicId(id) ? dynamicChunkById(id) : isStaticPropId(id) ? staticPropById(id) : roadCraterById(id)
    if(!meta || !Number.isFinite(amount) || amount<=0) return []
    const previous=state.damageChunks??[]
    const before=chunkDamage(previous,id)
    let damage=Math.min(meta.hp,before+Math.floor(amount))
    if(damage<=before || (!before&&previous.length>=MAX_DAMAGE_CHUNKS)) return []
    const rows=previous.slice()
    const i=lowerBound(rows,id)
    const cuts=drill(meta,before ? rows[i][2] : undefined,impact,amount,damage>=meta.hp)
    if(damage<meta.hp && severed(meta,cuts)) damage=meta.hp
    const row=cuts ? [id,damage,cuts] : [id,damage]
    const tick=Math.round((state.time??0)*100)
    if(cuts && (meta.dynamic || meta.kind==='bridge' || meta.kind==='tree')) row.push(tick)
    if(rows[i]?.[0]===id) rows[i]=row
    else rows.splice(i,0,row)
    if(meta.joints && damage>=meta.hp) {
      const released=releaseDecks(meta,rows,impact?.weapon??1,tick)
      if(!released) return []
      state.damageChunks=rows
      return released
    }
    state.damageChunks=rows
    return damage>=meta.hp ? [id] : []
  }
  const g=gridForId(id)
  if(!g || !Number.isFinite(amount) || amount<=0) return []
  const previous=state.damageChunks??[]
  const before=chunkDamage(previous,id)
  const damage=Math.min(g.hp,before+Math.floor(amount))
  // Pressure and loss of support must not create a second piercing projectile.
  const direct=impact && !impact.pressure
  const prior=before ? previous[lowerBound(previous,id)][2] : undefined
  if((damage<=before && !(direct && prior && before===g.hp && !g.site.kind)) ||
     (!before&&previous.length>=MAX_DAMAGE_CHUNKS)) return []
  const cuts=drill(direct && chunkById(id),prior,impact,amount,before<g.hp && damage===g.hp)
  const rows=previous.slice(), changed=[]
  const repeated=before===g.hp
  const wasSupport=repeated && supportedCell(g,id,previous)
  let full=false
  function write(index,value,owner=g,clearCuts=false) {
    const i=lowerBound(rows,index)
    const row=(index===id && cuts && !clearCuts) ? [index,value,cuts] : [index,value]
    if(rows[i]?.[0]===index) {
      if(rows[i][1]>=value) {
        if (index===id && (repeated || clearCuts)) rows[i]=row
        else if (index!==id && rows[i][2]) {
          // A pierced but still load-bearing cell has just lost its base.
          if (supportedCell(owner,index,rows)) changed.push(index)
          rows[i]=row
        }
        return
      }
      rows[i]=row
    } else {
      if(rows.length===MAX_DAMAGE_CHUNKS) {
        full=true
        return
      }
      rows.splice(i,0,row)
    }
    if(value===owner.hp) changed.push(index)
  }
  write(id,damage)
  const failed=damage===g.hp && (!repeated || wasSupport) && !supportedCell(g,id,rows)
  if(failed) {
    if(repeated) changed.push(id)
    cascade(g,id,rows,write)
  }
  if(damage===g.hp && (failed || cuts)) {
    // A narrow roof can lose its entire seat even when the rest of the
    // supporting bay still stands. Only count the material beneath it.
    dropPanels(g,id,(bay,roof)=>{
      const row=rows[lowerBound(rows,bay.id)]
      if(row?.[0]!==bay.id || row[1]<g.hp) return 1
      return sectionLost(bay,row[2]) ? 0 : survivingFraction(bay,row[2],roof)
    },write)
  }
  // Never publish half a collapse if a very long session exhausts the
  // ledger. The support holds at one HP until the room resets.
  if(full) {
    if(before<g.hp-1) return applyDamage(state,id,g.hp-1-before,impact)
    return []
  }
  state.damageChunks=rows
  return changed
}

// Ray against closed slabs. Handle parallel rays explicitly, including
// grazing a wall and a zero-length test that starts exactly on a roof.
export function entry(a, dx, dy, dz, box, base, pad, roof = box.h) {
  const x = a.x - box.x, z = a.z - box.z
  const w = box.w/2 + pad, d = box.d/2 + pad
  const lo = base - pad, hi = roof + pad
  let enter = 0, exit = 1
  if (dx === 0) {
    if (Math.abs(x) > w + seam) return Infinity
  } else {
    const side = dx > 0 ? w : -w
    enter = Math.max(enter, (-side - x)/dx)
    exit = Math.min(exit, (side - x)/dx)
    if (enter > exit + timeSeam) return Infinity
  }
  if (dz === 0) {
    if (Math.abs(z) > d + seam) return Infinity
  } else {
    const side = dz > 0 ? d : -d
    enter = Math.max(enter, (-side - z)/dz)
    exit = Math.min(exit, (side - z)/dz)
    if (enter > exit + timeSeam) return Infinity
  }
  if (dy === 0) {
    if (a.y < lo - seam || a.y > hi + seam) return Infinity
  } else {
    enter = Math.max(enter, ((dy > 0 ? lo : hi) - a.y)/dy)
    exit = Math.min(exit, ((dy > 0 ? hi : lo) - a.y)/dy)
  }
  return enter <= exit + timeSeam ? Math.min(1,enter) : Infinity
}

const traceScratch=[]

function testStructureBox(box,base,a,dx,dy,dz,low,high,rows,pad,best,hit,airspace,start,stop=1) {
  if (airspace?.peak && box.peakProxy) return best
  if (airspace?.peakHomes && box.peakHomesProxy) return best
  if(box.h<low) return best
  let broad=start??entry(a,dx,dy,dz,box,base,pad)
  if(broad>=best) return best
  const profile=box.landmark && sections[box.landmark.key]
  if(profile) {
    const end={x:a.x+dx,y:a.y+dy,z:a.z+dz}
    const far=1-entry(end,-dx,-dy,-dz,box,base,pad)
    broad=profileTime(profile,a.x,a.y,a.z,dx,dy,dz,broad,far,pad)
    if(broad>=best) return best
    stop=1-profileTime(profile,end.x,end.y,end.z,-dx,-dy,-dz,1-far,1-broad,pad)
  }
  if(!hit&&!rows?.length) return broad
  const g=gridOf(box)
  if(!g) return hit ? best : broad
  const damaged=damagedGrid(rows,g)
  if(!hit&&!damaged) return broad
  const minLayer=Math.max(0,Math.ceil((low-g.ground)/g.ch)-1)
  const maxLayer=Math.min(g.ny-1,Math.max(0,Math.floor((high-g.ground)/g.ch)))
  const cols=columns(box)
  for(let c=0;c<cols.length;++c) {
    const cell=cols[c]
    for(let y=minLayer;y<=maxLayer;y++) {
      const id=g.base+cell.offset+y*g.stride
      const bottom=y===0 ? g.plinth : g.ground+y*g.ch
      const top=g.ground+(y+1)*g.ch
      let t=Math.max(broad,entry(a,dx,dy,dz,cell,bottom,pad,top))
      if(t>=best || t>stop+timeSeam) continue
      if(damaged) {
        const row=rows[lowerBound(rows,id)]
        if(row?.[0]===id) {
          if(row[2] && (!pad || row[1]>=g.hp) && !g.site.kind) {
            const chunk=chunkById(id)
            if(row[1]>=g.hp && sectionLost(chunk,row[2]) && y+1<g.ny) {
              const aboveId=id+g.stride
              const aboveRow=rows[lowerBound(rows,aboveId)]
              if(aboveRow?.[0]===aboveId && aboveRow[1]>=g.hp && !aboveRow[2]) continue
            }
            const end={x:a.x+dx,y:a.y+dy,z:a.z+dz}
            const exit=Math.min(stop,1-entry(end,-dx,-dy,-dz,cell,bottom,pad,top))
            t=strikeTime(channels(chunk,row[2]),a,dx,dy,dz,t,exit,pad)
          } else if(row[1]>=g.hp) continue
        }
      }
      if(t<best) {
        best=t
        if(hit) hit.id=id
      }
    }
  }
  return best
}

// Keep the exact rotated or polygonal boundary while walking the surviving
// cells inside it. A survey envelope alone would seal the pier recesses.
export function traceDistrict(box,a,b,rows,pad,best,hit,start,stop) {
  return testStructureBox(box,box.base,a,b.x-a.x,b.y-a.y,b.z-a.z,
    Math.min(a.y,b.y)-pad-seam,Math.max(a.y,b.y)+pad+seam,rows,pad,best,hit,null,start,stop)
}

// Find the first surviving clipped cell. Intact buildings use the original
// one-box test for ordinary visibility queries, even in a damaged world.
export function traceStructures(a,b,rows,pad=0,best=Infinity,hit=null, airspace) {
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z
  const low=Math.min(a.y,b.y)-pad-seam, high=Math.max(a.y,b.y)+pad+seam
  if(low<=8) {
    for(let i=0;i<boxes.length;++i) {
      best=testStructureBox(boxes[i],0,a,dx,dy,dz,low,high,rows,pad,best,hit,airspace)
    }
  }
  if(Math.max(Math.abs(a.x),Math.abs(b.x))<=DECK_X-pad &&
     Math.max(Math.abs(a.z),Math.abs(b.z))<=DECK_Z-pad) return best
  const span=Math.max(Math.abs(dx),Math.abs(dz))
  const slices=Math.max(1,Math.ceil(span/17))
  const radius=span/(2*slices)+pad+1e-8
  for(let i=0;i<slices&&i/slices<best;i++) {
    const t=(i+.5)/slices
    const list=nearBuildings(a.x+t*dx,a.z+t*dz,radius,traceScratch)
    for(let k=0;k<list.length;++k) {
      const box=list[k]
      best=testStructureBox(box,box.base??-1,a,dx,dy,dz,low,high,rows,pad,best,hit,airspace)
    }
  }
  return best
}

export function firstStructure(a,b,damageChunks,pad=0, airspace) {
  const hit={id:0}
  const t=traceStructures(a,b,damageChunks,pad,Infinity,hit, airspace)
  if(!hit.id) return null
  return {id:hit.id,t,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t}
}

export function envelopeRoof(box,x,z,pad) {
  const profile=box.landmark && sections[box.landmark.key]
  return profile ? Math.min(box.h,roofAtProfile(profile,x,z,pad)) : box.h
}

export function surfaceAt(box,x,z,pad,rows,feetY,bodyHeight,ceiling=false) {
  const g=gridOf(box)
  const roof=envelopeRoof(box,x,z,pad)
  if(!brokenGrid(rows,g)) {
    // A podium and its elevated tower can be damaged independently. Even an
    // intact tower exposes its underside when the supporting floor opens.
    if(ceiling) return box.ground!=null && box.ground>=feetY-1e-6 ? box.ground : Infinity
    if(box.ground!=null && feetY+bodyHeight<=box.ground+1e-6) return -Infinity
    return bodyHeight===0 && roof>feetY+1e-6 ? -Infinity : roof
  }
  let best=ceiling ? Infinity : -Infinity
  const bands=[]
  for (const cell of columns(box)) {
    if (Math.abs(cell.x-x)>pad+cell.w*.5+seam || Math.abs(cell.z-z)>pad+cell.d*.5+seam) continue
    solidColumn(g,cell.offset,rows,x,z,pad,bands)
    for (let i=0;i<bands.length;i+=2) {
      const lo=bands[i], hi=Math.min(roof,bands[i+1])
      if(lo>=hi) break
      if (ceiling) {
        if (lo>=feetY-1e-6) { best=Math.min(best,lo); break }
      } else if (bodyHeight===0 ? hi<=feetY+1e-6 : lo<feetY+bodyHeight-1e-6) {
        best=Math.max(best,hi)
      }
    }
  }
  return best
}

// Spatial consumers can request surviving solids. Coalesce adjacent storeys
// so a single hole in a tower yields two walls, not one box per floor.
export function appendSolids(out,box,x,z,pad,rows) {
  const g=gridOf(box)
  const roof=envelopeRoof(box,x,z,pad)
  if(!brokenGrid(rows,g)) {
    out.push(roof===box.h ? box : {...box,h:roof})
    return
  }
  const bands=[]
  for (const cell of columns(box)) {
    if (Math.abs(cell.x-x)>pad+cell.w*.5+seam || Math.abs(cell.z-z)>pad+cell.d*.5+seam) continue
    solidColumn(g,cell.offset,rows,x,z,pad,bands)
    for (let i=0;i<bands.length;i+=2) {
      if (bands[i]>=roof) break
      out.push({...(g.envelope??box),x:cell.x,z:cell.z,w:cell.w,d:cell.d,base:bands[i],h:Math.min(roof,bands[i+1])})
    }
  }
}
