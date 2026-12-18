import { isLand } from './shore.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadLines } from './roads-data.mjs'
import { outbound, inbound, eastLanding, westLanding } from './roads-east-data.mjs'

// Keep the old road registry and all of its route identities intact. The
// arterial alone continues across the old cut, with three through lanes.
export function eastCorridor() {
  const ways=[outbound,inbound,eastLanding,westLanding].map((points,i)=>({
    points, width:2.2, lanes:3, elevated:i<2, layer:i<2?3:0,
    speed:2, oneWay:true, fromGround:i===1, toGround:i===0
  }))
  const roads=streetNetwork(ways)
  const [east,west,endEast,endWest]=roads
  // Use the actual last cross-section including the flared eastern slip
  // lane. This puts both the asphalt edge and the soffit on shared points.
  for(const r of roadLines) {
    if(!r.elevated)continue
    const start=r.points[0],end=r.points.at(-1)
    if(end[0]===730&&end[1]===-67.6)setSeam(east.path[0],streetNetwork([r])[0].path.at(-1))
    if(start[0]===730&&start[1]===-64.5)setSeam(west.path.at(-1),streetNetwork([r])[0].path[0])
  }
  setSeam(endEast.path[0],east.path.at(-1))
  setSeam(endWest.path.at(-1),west.path[0])
  for(const road of [east,west])for(const p of road.path){
    if(!isLand(p.x,p.z))p.foot=-3.6
    p.slab=Math.min(.4,Math.max(.2,p.y-p.ground-.1))
  }
  return roads
}

function setSeam(p,q) {
  p.dx=q.dx
  p.dz=q.dz
}

// The offshore girder bears on a wider transverse cap at each shaft.
export function eastCap(p) {
  const h=p.y-p.slab
  return {x:p.x,z:p.z,w:1.56,d:.45,base:h-.18,h,angle:Math.atan2(p.dz,p.dx)}
}

// The offshore plate is flat for the whole range reachable from the
// present flight limit. The sloped landings begin beyond that envelope.
export function eastContacts(addPlate,addSupport,rangeX) {
  const [east,west]=eastCorridor()
  for (const {path} of [east,west]) {
    const flat=path.filter(p=>p.y===2.798&&p.x<=rangeX+6)
    if(flat.length<2)continue
    const outline=flat.map(p=>[p.x-p.dx,p.z-p.dz])
    for(let i=flat.length-1;i>=0;i--){
      const p=flat[i]
      outline.push([p.x+p.dx,p.z+p.dz])
    }
    addPlate({base:flat[0].y-flat[0].slab,h:flat[0].y,outline})
    // The same spacing phase as bridgeWorks. No cross streets lie
    // underneath these sections offshore.
    let next=5
    for(const p of path) {
      if(p.y<=p.ground+.58||p.s<next)continue
      next=p.s+7
      if(p.x>rangeX+1)continue
      addSupport(p.x,p.z,.31,.31,p.foot??p.ground,p.y-.17,0)
      const c=eastCap(p)
      addSupport(c.x,c.z,c.w,c.d,c.base,c.h,c.angle)
    }
  }
}
