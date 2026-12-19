/*! Island Eastern Corridor road alignments © OpenStreetMap contributors,
 * ODbL 1.0, https://www.openstreetmap.org/copyright. Geofabrik 2026-12-16.
 * Canopy plan adapted from Lands Department TDOP25 T11-SE-A © The
 * Government of the Hong Kong Special Administrative Region. */
// Covered viaducts were excluded alongside underground ways in the
// original road export. These two sections are elevated over the water.
// Stations are in a 45-degree local frame with +U towards North Point.
// Roof elevation, steelwork and pier spacing are visual estimates.
import {coveredBend} from './roads-cover-bend.mjs'
import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'

const east=[
  [-10.9,-6.70,-2.67],[-8,-6.50,-1.62],[-4,-6.36,-1.84],[0,-5.95,-1.9],
  [4,-5.56,-1.5],[8,-5.11,-.86],[12,-4.73,-.30],[15,-4.42,-.1],
  [19,-3.77,-.65],[22,-3.25,-.42],[25,-2.67,.71],[26.5,-2.31,1.29]
]
const west=[
  [-16,1.55,6.58],[-14,0,5.99],[-10,-.68,5.1],[-6,-.30,4.87],
  [-2,-.53,4.54],[2,-.42,4.3],[6,.16,4],[10,.71,3.82],[14,1,3.95],
  [18,1.24,4.23],[22,1.68,4.71],[25,2.23,5.32]
]
const uncovered=[
  [600.2,-41.6],[599,-41.3],[597.4,-40.8],[594.2,-39.9],[588.7,-37.9],
  [586.1,-36.8],[583.7,-35.6],[582.5,-35],[581.4,-34.3],[578,-32.4],
  [576.2,-31.3],[573.5,-29.7]
]
export const deckY=.528,roofY=2.01
const point=(x,z,dx,dz,y=deckY)=>({x,z,dx,dz,y})
const station=([u,v0,v1])=>{
  const v=(v0+v1)*.5,n=(v0-v1)*.5*Math.SQRT1_2
  return point(551+(u+v)*Math.SQRT1_2,-13+(v-u)*Math.SQRT1_2,n,n)
}
function measure(path) {
  let s=0
  for(let i=0;i<path.length;i++){
    if(i)s+=Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z)
    path[i].s=s
  }
  return path
}
export function section(path,s) {
  const i=path.findIndex(p=>p.s>=s)
  if(i<=0)return path[i===0?0:path.length-1]
  const a=path[i-1],b=path[i],t=(s-a.s)/(b.s-a.s)
  const q={s}
  for(const k of ['x','y','z','dx','dz'])q[k]=a[k]+(b[k]-a[k])*t
  return q
}
function ramp() {
  const spine=measure(uncovered.map(([x,z])=>point(x,z,0,0)))
  const path=[],length=spine.at(-1).s
  for(let i=0;i<=40;i++){
    const t=i/40,s=t*length,p=section(spine,s)
    const a=section(spine,Math.max(0,s-.9)),b=section(spine,Math.min(length,s+.9))
    const w=1.10+.34*Math.min(1,t*4)
    const scale=w/Math.hypot(b.x-a.x,b.z-a.z)
    p.dx=(b.z-a.z)*scale
    p.dz=(a.x-b.x)*scale
    p.y=2.798-2.27*t*t*(3-2*t)
    path.push(p)
  }
  Object.assign(path[0],{dx:.30529,dz:1.05679})
  Object.assign(path.at(-1),{dx:.76320,dz:1.22112})
  return measure(path)
}
function pier(path,start) {
  const out=[]
  for(let s=start;s<path.at(-1).s;s+=7.6) {
    const p=section(path,s)
    const r=.182
    out.push({base:-3.6,h:p.y-.17,outline:[
      [p.x-r,p.z-r],[p.x-r,p.z+r],[p.x+r,p.z+r],[p.x+r,p.z-r]
    ]})
  }
  return out
}
function median(north,south) {
  const row=[]
  for(let i=0;i<=32;i++) {
    const t=i/32
    const a=section(north,t*north.at(-1).s)
    const b=section(south,5.4+t*(south.at(-1).s-5.4))
    const x0=a.x-a.dx,z0=a.z-a.dz,x1=b.x+b.dx,z1=b.z+b.dz
    row.push(point((x0+x1)/2,(z0+z1)/2,(x0-x1)/2,(z0-z1)/2))
  }
  return measure(row)
}
// Surveyed runs across the central dark ventilation slot.
function passage(north,south,t){
  const e=north.at(-1).s*t,w=5.4+(south.at(-1).s-5.4)*t
  function edge(path,s,v){
    const p=section(path,s)
    return [p.x+p.dx*v,p.z+p.dz*v]
  }
  return {base:roofY-.14,h:roofY+.045,outline:[
    edge(north,e-.34,.98),edge(south,w-.34,-.98),
    edge(south,w+.34,-.98),edge(north,e+.34,.98)
  ]}
}
export function fortressRoads(){
  const north=measure([point(538.1,-7.9,-.724,-.828),...east.map(station),point(570.6,-32.7,-.675,-1.272)])
  const south=measure([point(541.8,3.4,-1.195,-1.061),...west.map(station),point(572.7,-29.2,-.7632,-1.22112)])
  const open=ramp()
  const slot=median(north,south),piers=[...pier(north,3),...pier(south,4),...pier(open,4)]
  // Reuse the existing 66-unit carriageway exactly. Only the final
  // covered bend needs a new deck. Adjacent OSM ways share end cuts.
  const [run]=streetNetwork(roadLines.filter(r=>r.points[0][0]===541.8&&r.points[0][1]===3.4))
  const bend=coveredBend()
  // Broader transition at the joint keeps a double-decker clear
  // while the four lanes straighten. Taper it into the old profile.
  run.path[0].dx=-south[0].dx
  run.path[0].dz=-south[0].dz
  const cover=measure([...run.path,...bend.slice(1).map(p=>({...p}))])
  piers.push(...pier(bend,3))
  const passages=[.114,.61].map(t=>passage(north,south,t))
  return {north,south,open,slot,piers,passages,bend,cover}
}
export function fortressContacts(register) {
  const {north,south,open,slot,piers,passages,bend,cover}=fortressRoads()
  for(const path of [north,south,slot,cover]){
    const ring=path.map(p=>[p.x-p.dx,p.z-p.dz])
    for(let i=path.length-1;i>=0;i--)ring.push([path[i].x+path[i].dx,path[i].z+path[i].dz])
    register({outline:ring,h:deckY,base:deckY-.2,deck:true})
    if(path===slot)continue
    // Open portals admit a shot through the lane beneath the roof. The
    // slot, side glazing and the roof barriers are separate solids.
    register({outline:ring,h:roofY,base:roofY-.42})
    for(const side of [-1,1]){
      const wall=path.map(p=>[p.x+p.dx*side,p.z+p.dz*side])
      for(let i=path.length-1;i>=0;i--)wall.push([path[i].x+path[i].dx*side*.958,path[i].z+path[i].dz*side*.958])
      if(side>0)wall.reverse()
      register({outline:wall,h:roofY-.36,base:deckY})
    }
  }
  // Local contacts step by at most .086 on the sloping section. The
  // route joins the flat covered deck at precisely the original datum.
  for(let i=1;i<open.length;i++){
    const a=open[i-1],b=open[i]
    register({base:b.y-.2,h:a.y,deck:'grade',outline:[
      [a.x-a.dx,a.z-a.dz],[b.x-b.dx,b.z-b.dz],
      [b.x+b.dx,b.z+b.dz],[a.x+a.dx,a.z+a.dz]
    ]})
  }
  for(const p of piers)register(p)
  for(const p of passages)register(p)
}
