import { roadIndex } from './roads-index.mjs'
import { forkRoad } from './roads-fork.mjs'
import { eastCorridor } from './roads-east.mjs'
import { seaFront } from './roads-span.mjs'
import { isLand } from './shore.mjs'

export const PIER_BASE=203_000
export const PIER_HP=90

// Street data uses the quay datum over the harbour. An offshore column
// continues through the water rather than ending in midair at that datum.
export function pierFoot(p) {
  if(p.foot!=null) return p.foot
  const offshore=p.y===2.798 && p.x>=598 && p.x<=733 && p.z>=-73 && p.z<=-38
  return offshore || !isLand(p.x,p.z) ? Math.min(-3.6,p.ground) : p.ground
}

// Both the renderer and the headless world use this station spacing and
// reject footings which would obstruct another lane underneath the span.
export function pierPlan(network) {
  const height=roadIndex(network)
  return path=>{
    const selected=new Set()
    let next=5
    for(const p of path) {
      if(p.y<=p.ground+.58 || p.s<next || height(p.x,p.z,.24,p.y-.48)!==-Infinity) continue
      selected.add(p)
      next=p.s+7
    }
    return selected
  }
}

const mm=n=>Math.round(1000*n)
const joint=(x,y,z)=>mm(x)+','+mm(y)+','+mm(z)
export const pierKey=(x,z)=>mm(x)*2_000_000+mm(z)

// Link each distinct shaft to the actual segment endpoints, including
// junctions where a shared cap carries multiple ramps. Do not renumber a
// single legacy deck or tram. Keep the new IDs stable across road reorder.
export function roadPiers(streets,paths,spans) {
  const network=streets.map(forkRoad).concat(eastCorridor())
  const select=pierPlan(network), stations=new Map(), bearings=new Map()
  function link(c,x,y,z) {
    const key=joint(x,y,z)
    let decks=stations.get(key)
    if(!decks) stations.set(key,decks=new Set())
    decks.add(c.id)
  }
  for(const c of spans) for(const s of c.segments) {
    link(c,s.x,s.y,s.z)
    link(c,s.x+s.dx,s.y+s.dy,s.z+s.dz)
  }
  const posts=new Map(), assigned=new Set()
  for(const road of paths.concat(network)) {
    if(!road.elevated) continue
    for(const p of select(road.path)) posts.set(joint(p.x,p.y,p.z),p)
  }
  const list=[]
  if(posts.size>6000) throw new RangeError('Viaduct pier range exhausted')
  for(const key of [...posts.keys()].sort()) {
    const p=posts.get(key)
    let hash=2166136261
    for(let i=0;i<key.length;i++) hash=Math.imul(hash^key.charCodeAt(i),16777619)
    let index=(hash>>>0)%6000
    while(assigned.has(index)) index=(index+1)%6000
    assigned.add(index)
    const id=PIER_BASE+index
    const joints=[]
    for(const deck of stations.get(key)??[]) {
      let posts=bearings.get(deck)
      if(!posts) bearings.set(deck,posts=[])
      posts.push(id)
      joints.push({deck,posts})
    }
    const base=pierFoot(p)
    const top=p.y-.17
    const width=seaFront(p) && p.y-p.ground>.68 ? .43 : .31
    list.push(Object.freeze({id,building:0,hp:PIER_HP,faces:63,glass:false,staticProp:true,
      kind:'support',subkind:'pier',x:p.x,y:(top+base)*.5,z:p.z,w:width,h:top-base,d:width,
      crown:p.y,joints}))
  }
  return list
}
