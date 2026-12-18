import { chunkById as staticChunkById, gridForId, gridOf, columns } from './chunk-layout.mjs'
import { dynamicChunkById, isDynamicId } from './dynamic-destructibles.mjs'
import { isStaticPropId, staticPropById } from './static-props.mjs'
import { isRoadCraterId, roadCraterById } from './road-craters.mjs'
import { dropPanels } from './wan-chai-support.mjs'
import { contactMargin as seam, nearBuildings } from './skyline-collision.mjs'
import { boxes, DECK_X, DECK_Z } from './cover-layout.mjs'
export { chunkNeighbor, chunkBuilding } from './chunk-layout.mjs'
export const MAX_DAMAGE_CHUNKS=4096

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
      if(chunkDamage(rows,base+i)>=g.hp) continue
      standing++
      if(base===g.base || chunkDamage(rows,base+i-size)<g.hp) supported[count++]=i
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
      for(let i=base+size;i<g.end;i++) {
        if(g.columns?.[(i-g.base)%size]!==0) write(i,g.hp)
      }
      return
    }
    if(base!==first && count===standing) return
  }
}

export function applyDamage(state,id,amount) {
  if(isDynamicId(id) || isStaticPropId(id) || isRoadCraterId(id)) {
    const meta=isDynamicId(id) ? dynamicChunkById(id) : isStaticPropId(id) ? staticPropById(id) : roadCraterById(id)
    if(!meta || !Number.isFinite(amount) || amount<=0) return []
    const previous=state.damageChunks??[]
    const before=chunkDamage(previous,id)
    const damage=Math.min(meta.hp,before+Math.floor(amount))
    if(damage<=before || (!before&&previous.length>=MAX_DAMAGE_CHUNKS)) return []
    const rows=previous.slice()
    const i=lowerBound(rows,id)
    if(rows[i]?.[0]===id) rows[i]=[id,damage]
    else rows.splice(i,0,[id,damage])
    state.damageChunks=rows
    return damage>=meta.hp ? [id] : []
  }
  const g=gridForId(id)
  if(!g || !Number.isFinite(amount) || amount<=0) return []
  const previous=state.damageChunks??[]
  const before=chunkDamage(previous,id)
  const damage=Math.min(g.hp,before+Math.floor(amount))
  if(damage<=before || (!before&&previous.length>=MAX_DAMAGE_CHUNKS)) return []
  const rows=previous.slice(), changed=[]
  let full=false
  function write(index,value,owner=g) {
    const i=lowerBound(rows,index)
    if(rows[i]?.[0]===index) {
      if(rows[i][1]>=value) return
      rows[i]=[index,value]
    } else {
      if(rows.length===MAX_DAMAGE_CHUNKS) {
        full=true
        return
      }
      rows.splice(i,0,[index,value])
    }
    if(value===owner.hp) changed.push(index)
  }
  write(id,damage)
  if(changed.length) cascade(g,id,rows,write)
  if(changed.length) dropPanels(g,id,k=>chunkDamage(rows,k)>=g.hp,write)
  // Never publish half a collapse if a very long session exhausts the
  // ledger. The support holds at one HP until the room resets.
  if(full) {
    if(before<g.hp-1) return applyDamage(state,id,g.hp-1-before)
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

function testStructureBox(box,base,a,dx,dy,dz,low,high,rows,pad,best,hit,airspace) {
  if (airspace?.peak && box.peakProxy) return best
  if (airspace?.peakHomes && box.peakHomesProxy) return best
  if(box.h<low) return best
  const broad=entry(a,dx,dy,dz,box,base,pad)
  if(broad>=best) return best
  if(!hit&&!rows?.length) return broad
  const g=gridOf(box)
  if(!g) return hit ? best : broad
  const damaged=brokenGrid(rows,g)
  if(!hit&&!damaged) return broad
  const minLayer=Math.max(0,Math.ceil((low-g.ground)/g.ch)-1)
  const maxLayer=Math.min(g.ny-1,Math.max(0,Math.floor((high-g.ground)/g.ch)))
  const cols=columns(box)
  for(let c=0;c<cols.length;++c) {
    const cell=cols[c]
    for(let y=minLayer;y<=maxLayer;y++) {
      const id=g.base+cell.offset+y*g.stride
      if(damaged&&chunkDamage(rows,id)>=g.hp) continue
      const bottom=y===0 ? g.plinth : g.ground+y*g.ch
      const t=entry(a,dx,dy,dz,cell,bottom,pad,g.ground+(y+1)*g.ch)
      if(t<best) {
        best=t
        if(hit) hit.id=id
      }
    }
  }
  return best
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

export function surfaceAt(box,x,z,pad,rows,feetY,bodyHeight,ceiling=false) {
  const g=gridOf(box)
  if(!brokenGrid(rows,g)) {
    // A podium and its elevated tower can be damaged independently. Even an
    // intact tower exposes its underside when the supporting floor opens.
    if(ceiling) return box.ground!=null && box.ground>=feetY-1e-6 ? box.ground : Infinity
    if(box.ground!=null && feetY+bodyHeight<=box.ground+1e-6) return -Infinity
    return bodyHeight===0 && box.h>feetY+1e-6 ? -Infinity : box.h
  }
  let best=ceiling ? Infinity : -Infinity
  const height=feetY+bodyHeight
  for(const cell of columns(box)) {
    if(Math.abs(cell.x-x)>pad+cell.w*.5+seam || Math.abs(cell.z-z)>pad+cell.d*.5+seam) continue
    const first=g.base+cell.offset
    if(ceiling) {
      for(let i=Math.max(0,Math.ceil((feetY-g.ground-1e-6)/g.ch));i<g.ny;i++) {
        if(chunkDamage(rows,first+i*g.stride)>=g.hp) continue
        if(i>0 && chunkDamage(rows,first+(i-1)*g.stride)<g.hp) continue
        const bottom=i===0 ? g.plinth : g.ground+i*g.ch
        if(bottom<feetY-1e-6) continue
        best=Math.min(best,bottom)
        break
      }
    } else {
      // A zero-height query is a falling fragment. It should land on an
      // exposed roof below its origin, never on a floor inside a solid wall.
      let roof=-Infinity
      for(let i=g.ny-1;i>=0;i--) {
        const top=g.ground+(i+1)*g.ch
        if(top<=best && roof<=best) break
        if(chunkDamage(rows,first+i*g.stride)>=g.hp) {
          roof=-Infinity
          continue
        }
        if(roof===-Infinity) roof=top
        const bottom=i===0 ? g.plinth : top-g.ch
        if(bodyHeight===0 ? roof<=feetY+1e-6 : bottom<height-1e-6) {
          best=Math.max(best,roof)
          break
        }
      }
    }
  }
  return best
}

// Spatial consumers can request surviving solids. Coalesce adjacent storeys
// so a single hole in a tower yields two walls, not one box per floor.
export function appendSolids(out,box,x,z,pad,rows) {
  const g=gridOf(box)
  if(!brokenGrid(rows,g)) {
    out.push(box)
    return
  }
  for(const cell of columns(box)) {
    if(Math.abs(cell.x-x)>pad+cell.w*.5+seam || Math.abs(cell.z-z)>pad+cell.d*.5+seam) continue
    let from=-1
    for(let i=0;i<=g.ny;i++) {
      if(i<g.ny && chunkDamage(rows,g.base+i*g.stride+cell.offset)<g.hp) {
        if(from===-1) from=i
      } else if(from!==-1) {
        out.push({...box,x:cell.x,z:cell.z,w:cell.w,d:cell.d,
          base:from===0 ? g.plinth : g.ground+from*g.ch,h:g.ground+i*g.ch})
        from=-1
      }
    }
  }
}
