import { isLand } from './shore.mjs'
import { bridgeAt } from './roads-bridges.mjs'

// Interior mooring fields, leaving the two entrances and the intersecting
// fairways clear. Plan 2020MAR010, Hong Kong Marine Department, 29 Dec 2020.
// https://www.mardep.gov.hk/filemanager/en/share/pub-services/pdf/lpf_ts_cb.pdf
// These are plausible berths, not an inventory of vessels or a navigation aid.
const north = [[343.7,121.5],[434,95.6],[436,102.3],[402.7,140.6]]
const club = [[347,134],[358,130.4],[392.6,141.9],[394,145.8],[356.1,176],[353,167]]
const east = [[449.7,92.4],[457.8,116.6],[452,132.4],[442.3,135.3],[431.8,114.1]]
const south = [[428.4,117.6],[437.9,136.4],[408.8,144.2],[407.7,141.1]]

export const vesselSizes = {
  dinghy:[3.9,1.5], yacht:[17.7,5.9], sloop:[15.5,5.2], launch:[14.8,5.5], speedboat:[11.3,3.9],
  workboat:[15.4,5.9], sampan:[9,3.2], trawler:[24,8.7], houseboat:[20,8.7],
}

const fields = [
  // The long axis of most moorings points across the outer rubble mound.
  [north,.26,5.34,2.12,['yacht','yacht','sloop','speedboat','sloop','launch','yacht','speedboat','speedboat','sloop']],
  [club,-.14,5.23,2.04,['sloop','yacht','sloop','speedboat','yacht']],
  [east,-.36,5.48,2.35,['houseboat','workboat','sampan','trawler','houseboat','workboat']],
  [south,.68,3.5,1.64,['sampan','workboat','sampan','speedboat','sampan']],
]

function contains(ring,x,z) {
  for (let i=0,j=ring.length-1; i<ring.length; j=i++) {
    const [a,b] = ring[j], [c,d] = ring[i]
    if ((c-a)*(z-b)-(d-b)*(x-a) < 0) return false
  }
  return true
}

function afloat(field,p) {
  for (const u of [-p.width,p.width]) for (const v of [-p.length,p.length]) {
    const x=p.x + u*p.c + v*p.s, z=p.z - u*p.s + v*p.c
    if (!contains(field,x,z) || isLand(x,z) || Number.isFinite(bridgeAt(x,z,.3))) return false
  }
  return true
}

function separated(a,b) {
  const along = Math.abs(a.s*b.s+a.c*b.c), across = Math.abs(a.s*b.c-a.c*b.s)
  const x=b.x-a.x, z=b.z-a.z
  return Math.abs(x*a.c-z*a.s)>a.width + b.width*along + b.length*across ||
    Math.abs(x*a.s+z*a.c)>a.length + b.length*along + b.width*across
}

export function overlaps(a,b) {
  return !separated(a,b) && !separated(b,a)
}

export function berths() {
  let seed = 416170
  const random = () => ((seed = Math.imul(seed,1664525)+1013904223>>>0) / 4294967296)
  const fleet = []
  for (const [field,angle,spacing,step,types] of fields) {
    const c=Math.cos(angle), s=Math.sin(angle)
    const cols=field.map(([x,z])=>x*c-z*s), rows=field.map(([x,z])=>x*s+z*c)
    const left=Math.min(...cols), end=Math.max(...cols), last=Math.max(...rows)
    for(let v=Math.min(...rows)+spacing*.4;v<last;v+=spacing*(.91+random()*.22)) {
      const bend=random()*.66-.32
      const group=random()*.41-.20
      let raft=0, stagger=0,trim=0
      for(let u=left+random()*step;u<end;u+=step*(.86+random()*.27)) {
        if(raft<=0){
          if(random()<.46)u+=step*(.4+random()*1.3)
          raft=2+Math.floor(random()*5)
          stagger=.72*Math.sin(u*3.78+v)
          trim=.13*Math.cos(u+v*2.03)
        }
        raft--
        if (random()<.15) continue
        const type=types[Math.floor(random()*types.length)]
        const [l,w] = vesselSizes[type]
        const scale=.16+random()*.067
        const yaw=angle+group+trim+(random()-.5)*.29+(random()<.22?Math.PI:0)
        const dz=bend+stagger+Math.sin(u*.63)*.32+(random()-.5)*.67
        const p = {type,scale,yaw,phase:random()*Math.PI*2,c:Math.cos(yaw),s:Math.sin(yaw),
          x:u*c+(v+dz)*s,z:-u*s+(v+dz)*c,width:w*scale*.5+.18,length:l*scale*.5+.16}
        if (afloat(field,p) && !fleet.some(a=>overlaps(a,p))) fleet.push(p)
      }
    }
  }
  tenders(fleet,random)
  return fleet
}

// Small service craft fill gaps along the edge of the rafts. Use the same
// clearance test as the large hulls, and never cross into another field.
function tenders(fleet,random) {
  const originals=fleet.length
  for(let i=0;i<originals;i++) {
    const a=fleet[i]
    if(a.type==='houseboat'||random()>.18)continue
    const field=fields.find(([ring])=>contains(ring,a.x,a.z))[0]
    const yaw=a.yaw+(random()-.5)*.41, scale=.17+.04*random()
    for(const side of [1,-1]){
      const u=(a.width+.42)*side,v=(random()-.5)*a.length
      const p={type:'dinghy',yaw,scale,phase:random()*Math.PI*2,
        x:a.x+u*a.c+v*a.s,z:a.z-u*a.s+v*a.c,c:Math.cos(yaw),s:Math.sin(yaw),
        width:scale*.75+.16,length:scale*1.95+.16}
      if(!afloat(field,p)||fleet.some(c=>overlaps(c,p)))continue
      fleet.push(p)
      break
    }
  }
}
