import { boxes } from './cover-layout.mjs'
import { buildings, structures } from './skyline-collision.mjs'
import { originalRoof } from './skyline-sites.mjs'
import { surveySlotsOf } from './survey-registry.mjs'

// Stable integer layout. A building's cell IDs are contiguous, layer by layer.
// The horizontal extent is shared by all of its rotated collision slabs.
const layouts=[null]
const owners=new WeakMap()
const outlying=new Map()
const districtStart=400_000, districtSlots=256
let next=1

// Shared prototype for multi-slab grids so `grid.slabs` allocates lazily
// without putting a closure + accessor descriptor on 11,600+ individual objects.
const MultiSlabProto = {
  get slabs() {
    const cached = buildings.slice(this._slabStart, this._slabEnd)
    Object.defineProperty(this, 'slabs', { value: cached, configurable: true })
    return cached
  }
}

// Reuse a scratch mask during startup registration and only retain packed
// slices for grids that actually have empty cells (all-1s behave identically
// when `grid.columns` is undefined because readers check `=== 0`).
let colScratch=new Uint8Array(64)
const colChunks=[]
let colBuf=new Uint8Array(8192)
let colOff=0
function allocColumns(stride) {
  if(colOff+stride>colBuf.length) {
    colChunks.push(colBuf)
    colBuf=new Uint8Array(Math.max(8192,stride))
    colOff=0
  }
  const slice=colBuf.subarray(colOff,colOff+stride)
  colOff+=stride
  return slice
}

function register(site,landmark,slabSource,slabStart,slabEnd,ground,base=next) {
  let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity
  for(let i=slabStart;i<slabEnd;i++) {
    const b=slabSource[i]
    left=Math.min(left,b.x-b.w*.5)
    right=Math.max(right,b.x+b.w*.5)
    back=Math.min(back,b.z-b.d*.5)
    front=Math.max(front,b.z+b.d*.5)
  }
  const width=right-left,depth=front-back,height=site.h-ground
  const nx=Math.max(1,Math.ceil(width/8)),nz=Math.max(1,Math.ceil(depth/8))
  // A shortened survey roof keeps its original layer IDs and damage thresholds.
  // Only the cell positions and heights follow the new physical envelope.
  const slots=surveySlotsOf(site.lot)
  const ny=Math.max(slots??landmark?.slots??1,Math.ceil(height/8)),stride=nx*nz
  const strengthHeight=slots ? originalRoof(site.lot,ground)-ground : height
  const id=layouts.length
  const hp=site.kind==='cargo'?75:site.kind==='barrier'?95:site.kind==='bunker'?150:
    landmark ? 195 : strengthHeight>18 ? 145 : strengthHeight>7 ? 110 : 84
  const count=slabEnd-slabStart
  const useLazySlabs=count>1 && slabSource===buildings
  const grid=useLazySlabs ? Object.create(MultiSlabProto) : {}
  grid.id=id; grid.base=base; grid.end=base+ny*stride
  grid.left=left; grid.back=back; grid.ground=ground; grid.plinth=slabSource[slabStart].base??ground
  grid.nx=nx; grid.ny=ny; grid.nz=nz; grid.stride=stride
  grid.cw=width/nx; grid.ch=height/ny; grid.cd=depth/nz
  grid.hp=hp; grid.site=site; grid.landmark=landmark
  grid.glass=!site.kind&&strengthHeight>5&&landmark?.key!=='clock'&&landmark?.key!=='wheel'
  for(let i=slabStart;i<slabEnd;i++) owners.set(slabSource[i],grid)
  if(useLazySlabs) {
    grid._slabStart=slabStart
    grid._slabEnd=slabEnd
  } else if(count>1) {
    grid.slabs=slabSource.slice(slabStart,slabEnd)
  }
  if(count>1 && stride>1) {
    if(colScratch.length<stride) colScratch=new Uint8Array(stride)
    colScratch.fill(0,0,stride)
    for(let i=slabStart;i<slabEnd;i++) subdivideMask(slabSource[i],grid,colScratch)
    let hasEmpty=false
    for(let i=0;i<stride;i++) {
      if(colScratch[i]===0) { hasEmpty=true; break }
    }
    if(hasEmpty) {
      const packed=allocColumns(stride)
      packed.set(colScratch.subarray(0,stride))
      grid.columns=packed
    }
  }
  layouts.push(grid)
  if(base<districtStart) next=grid.end
  return grid
}

const subdivisions=new WeakMap()
export function gridOf(box) { return owners.get(box) }
export function columns(box) {
  let parts=subdivisions.get(box)
  if(parts) return parts
  parts=[]
  const grid=gridOf(box)
  subdivide(grid.envelope??box,grid,parts)
  subdivisions.set(box,parts)
  return parts
}

function subdivideMask(box,g,mask) {
  for(let z=0;z<g.nz;z++) {
    const back=Math.max(box.z-box.d*.5,g.back+z*g.cd)
    const front=Math.min(box.z+box.d*.5,g.back+(z+1)*g.cd)
    if(front-back<1e-6) continue
    for(let x=0;x<g.nx;x++) {
      const left=Math.max(box.x-box.w*.5,g.left+x*g.cw)
      const right=Math.min(box.x+box.w*.5,g.left+(x+1)*g.cw)
      if(right-left<1e-6) continue
      mask[x+z*g.nx]=1
    }
  }
}

// Store only a one-byte occupancy mask at startup. Clipped rectangles are
// materialised lazily when this particular slab is shot or damaged.
function subdivide(box,g,parts) {
  for(let z=0;z<g.nz;z++) {
    const back=Math.max(box.z-box.d*.5,g.back+z*g.cd)
    const front=Math.min(box.z+box.d*.5,g.back+(z+1)*g.cd)
    if(front-back<1e-6) continue
    for(let x=0;x<g.nx;x++) {
      const left=Math.max(box.x-box.w*.5,g.left+x*g.cw)
      const right=Math.min(box.x+box.w*.5,g.left+(x+1)*g.cw)
      if(right-left<1e-6) continue
      const offset=x+z*g.nx
      if (parts) parts.push({offset,x:(left+right)*.5,z:(front+back)*.5,w:right-left,d:front-back})
      else g.columns[offset]=1
    }
  }
}
const singleBoxBuf=[null]
for(const box of boxes) {
  singleBoxBuf[0]=box
  register(box,null,singleBoxBuf,0,1,0)
}
for(const {site,landmark,start,end} of structures) {
  register(site,landmark,buildings,start,end,site.ground??-1)
}
colScratch=null

// The streaming city has its own namespace, separate from the permanent lot
// numbers, traffic and craters. Reordering a survey must not move a saved
// wound to a different building. Coincident copies of a post share one ID.
export function bindDistricts(shells) {
  for(const b of shells) {
    if(b.deck) continue
    let hash=2166136261
    for(const v of [b.x,b.z,b.base,b.h,b.w,b.d,b.u??0,b.v??0]) {
      hash=Math.imul(hash^Math.round(v*1000),16777619)
    }
    const key=hash&0x3fffff
    let grid=outlying.get(key)
    if(grid && grid.hash!==hash) throw new Error('District chunk collision at '+key)
    if(!grid) {
      const {x,z,h,base,w,d,u,v}=b
      const lot=[x*10,z*10,(h-base)*10,0,0]
      if(b.outline) {
        for(const [a,c] of b.outline) lot.push((a-x)*10,(c-z)*10)
      } else {
        for(const [a,c] of [[-w,-d],[w,-d],[w,d],[-w,d]]) lot.push((a*u-c*v)*5,(a*v+c*u)*5)
      }
      const envelope={x,z,h,base,ground:base,w:b.hw*2,d:b.hd*2,lot}
      singleBoxBuf[0]=envelope
      grid=register(envelope,null,singleBoxBuf,0,1,base,districtStart+key*districtSlots)
      grid.envelope=envelope
      grid.shell=b
      grid.hash=hash
      outlying.set(key,grid)
    }
    owners.set(b,grid)
  }
}

export function gridForId(id) {
  if(!Number.isSafeInteger(id)||id<=0) return null
  if(id>=districtStart) {
    const grid=outlying.get(Math.floor((id-districtStart)/districtSlots))
    return grid && id<grid.end ? grid : null
  }
  if(id>=next) return null
  let lo=1, hi=layouts.length
  while(lo<hi) {
    const mid=(lo+hi)>>>1
    if(layouts[mid].end<=id) lo=mid+1
    else hi=mid
  }
  const grid=layouts[lo]
  return grid.columns?.[(id-grid.base)%grid.stride]===0 ? null : grid
}

export function chunkBuilding(building) {
  if(!Number.isSafeInteger(building) || building<=0) return null
  const g=layouts[building]
  if(!g) return null
  const {site,ground,landmark}=g
  const w=site.w*5,d=site.d*5
  const lot=site.lot??[site.x*10,site.z*10,(site.h-ground)*10,0,0,-w,-d,w,-d,w,d,-w,d]
  return {x:site.x,z:site.z,h:site.h,ground,lot,landmark,kind:site.kind}
}

function neighbor(g,id,face) {
  const k=id-g.base, x=k%g.nx, z=Math.floor(k/g.nx)%g.nz
  let delta=0
  if(face===1&&x<g.nx-1) delta=1
  if(face===2&&x>0) delta=-1
  if(face===4&&id+g.stride<g.end) delta=g.stride
  if(face===8&&k>=g.stride) delta=-g.stride
  if(face===16&&z<g.nz-1) delta=g.nx
  if(face===32&&z>0) delta=-g.nx
  return delta&&g.columns?.[(k+delta)%g.stride]!==0?id+delta:0
}
export function chunkNeighbor(id,face) {
  const g=gridForId(id)
  return g ? neighbor(g,id,face) : 0
}
export function chunkById(id) {
  const g=gridForId(id)
  if(!g) return null
  const index=id-g.base
  let faces=0
  for(let bit=1;bit<=32;bit*=2) if(!neighbor(g,id,bit)) faces|=bit
  return {id,building:g.id,hp:g.hp,glass:g.glass,faces,
    ...(g.site.kind && {cover:true}),
    plinth:(faces&8) && g.plinth<g.ground ? g.plinth : undefined,
    x:g.left+(index%g.nx+.5)*g.cw,
    y:g.ground+(Math.floor(index/g.stride)+.5)*g.ch,
    z:g.back+(Math.floor(index/g.nx)%g.nz+.5)*g.cd,
    w:g.cw,h:g.ch,d:g.cd}
}
