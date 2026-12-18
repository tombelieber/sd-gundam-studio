import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'
import {roadIndex} from './roads-index.mjs'

// The level pair of carriageways at North Point leaves daylight over the
// water and over the pier. Lower ramps still use the ordinary road index.
// Include adjacent streets when selecting supports to match bridgeWorks.
export function northPointSpan(addPlate,addSupport) {
  const local=roadLines.filter(r=>r.points.some(([x,z])=>x>590&&x<765&&z>-120&&z<15))
  const roads=streetNetwork(local),height=roadIndex(roads)
  const span={west:598,east:733,north:-73,south:-38,deck:2.798}
  for(const {path,elevated} of roads) {
    if(!elevated)continue
    const flat=path.filter(p=>p.y===span.deck&&p.x>=span.west&&p.x<=span.east&&p.z>=span.north&&p.z<=span.south)
    if(flat.length<2)continue
    const outline=flat.map(p=>[p.x-p.dx,p.z-p.dz])
    for(let i=flat.length-1;i>=0;i--){
      const p=flat[i]
      outline.push([p.x+p.dx,p.z+p.dz])
    }
    addPlate({base:span.deck-.2,h:span.deck,outline})

    // Keep the original support spacing phase even on the approach ramps.
    let next=5
    for(const p of path) {
      if(p.y<=p.ground+.58||p.s<next||height(p.x,p.z,.24,p.y-.48)!==-Infinity)continue
      next=p.s+7
      if(flat.includes(p))addSupport(p.x,p.z,.31,.31,p.ground,p.y-.17,0)
    }
  }
  return span
}
