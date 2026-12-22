import { central } from './shore-central.mjs'
import { plantSites } from './shore-planting.mjs'
import { bodyRay, bodyContact } from './impact-body.mjs'

// Street greenery is soft. Keep the same stem positions for simulation,
// close branches, cards and shadows, but never block a shot or a pilot on
// a plant that a lower quality setting may have thinned out.
export const STEM_BASE=230_000, STEM_END=250_000
export function seeded(initial=4131) {
  let value=initial
  const next=()=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0
    return value/4294967296
  }
  next.snapshot=()=>value
  return next
}

const ignore=()=>{}
let layout
export function plantingLayout(foliage) {
  if(layout)return layout
  // The server runs the waterfront planting plan with no mesh output.
  foliage??=central({surface:ignore,strip:ignore,gable:ignore},ignore)
  const random=seeded(),sites=plantSites(random,foliage)
  if(sites.length>STEM_END-STEM_BASE)throw RangeError('Street planting ID range exhausted')
  for(let i=0;i<sites.length;i++)sites[i].id=STEM_BASE+i
  const ordered=sites.slice()
  for(let i=sites.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1))
    const other=sites[j]
    sites[j]=sites[i]
    sites[i]=other
  }
  let top=-Infinity
  for(let i=0;i<sites.length;i++){
    const site=sites[i]
    site.slot=i
    site.yaw=random()*Math.PI
    site.height=site.size*(site.bush?.42+.21*random():.8+.49*random())
    site.depth=site.size*(.8+.35*random())
    site.r=.5+random()*.36
    site.g=.43+random()*.34
    site.b=.56+random()*.31
    top=Math.max(top,site.y+site.height)
  }
  layout={sites,ordered,seed:random.snapshot(),top}
  return layout
}

export function stemById(id) {
  const plant=plantingLayout().ordered[id-STEM_BASE]
  if(!plant)return null
  if(!plant.stem) {
    const {x,y,z,size,bush,height,slot}=plant
    const w=size*(bush?.23:.073),h=height*(bush?.76:.68)
    plant.stem={id,x,y:y+h*.5,z,w,h,d:w,slot,building:0,staticProp:true,
      kind:'tree',subkind:bush?'shrub':'trunk',hp:bush?12:22,glass:false,faces:63}
  }
  return plant.stem
}

const bin=v=>Math.floor(v/8)
let cells
function build() {
  cells=new Map()
  for(const {id} of layout.sites) {
    const c=stemById(id)
    for(let x=bin(c.x-c.w/2);x<=bin(c.x+c.w/2);x++) {
      for(let z=bin(c.z-c.d/2);z<=bin(c.z+c.d/2);z++) {
        const k=x*1024+z
        let items=cells.get(k)
        if(!items)cells.set(k,items=[])
        items.push(c)
      }
    }
  }
}

export function prewarmShoreStems() {
  plantingLayout()
  if(!cells)build()
}

// Traverse only cells along the segment before the first hard stop.
export function piercedStem(from,end,rows) {
  const low=Math.min(from.y,end.y),high=Math.max(from.y,end.y)
  if(low>24 || high< -1 || (Math.max(Math.abs(from.x),Math.abs(end.x))<48 &&
    Math.max(Math.abs(from.z),Math.abs(end.z))<64))return
  if(low>plantingLayout().top)return
  if(!cells)build()
  const dx=end.x-from.x,dy=end.y-from.y,dz=end.z-from.z
  let x=bin(from.x),z=bin(from.z),at=0
  const sx=Math.sign(dx),sz=Math.sign(dz)
  let tx=dx ? ((x+(sx>0?1:0))*8-from.x)/dx : Infinity
  let tz=dz ? ((z+(sz>0?1:0))*8-from.z)/dz : Infinity
  const out={t:Infinity}
  while(at<=1 && at<out.t) {
    const items=cells.get(x*1024+z)
    if(items)for(const c of items) {
      if(c.y+c.h*.5<low || c.y-c.h*.5>high)continue
      bodyRay(out,rows,c,from,dx,dy,dz,c.x,c.y,c.z,0,1,c.w*.5,c.h*.5,c.d*.5)
    }
    if(tx<tz){at=tx;tx+=8/Math.abs(dx);x+=sx}
    else{at=tz;tz+=8/Math.abs(dz);z+=sz}
  }
  return bodyContact(out,from,dx,dy,dz)
}
