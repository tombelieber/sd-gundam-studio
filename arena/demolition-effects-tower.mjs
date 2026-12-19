import { gridForId,chunkById } from './chunk-layout.mjs'
import { chunkDamage } from './destruction.mjs'
import { orientation } from './lm-survey.mjs'
import { seed,tau,up } from './fx-shapes.mjs'
import { damageRow } from './impact-body.mjs'
import { channels } from './impact-channel.mjs'

// Tip towards the lost bearings. Weight a direct perforation by its area
// and the position of the bore, including narrow one-column towers.
function tilt(g,start,damage,x,z) {
  const first=g.base+Math.max(0,start-1)*g.stride
  let u=0,v=0
  for(let i=0;i<g.stride;i++) {
    const row=damageRow(damage,first+i)
    if(!row || row[1]<g.hp) continue
    const c=chunkById(first+i)
    if(!c) continue
    if(row[2]) {
      for(const a of channels(c,row[2])) {
        u+=(a.x-x)*a.radius**2
        v+=(a.z-z)*a.radius**2
      }
    } else {
      u+=c.x-x
      v+=c.z-z
    }
  }
  return Math.hypot(u,v)>.02?Math.atan2(v,u):tau*seed(g.id+751)
}

// Keep landmark bearing and dimensions during the transition from the
// surveyed facade. A rotated tower's collision envelope can be much wider.
function footprint(g){
  const site=g.landmark
  if(site){
    const {cos,sin}=orientation(site)
    return {x:site.x,z:site.z,width:site.w,depth:site.d,yaw:Math.atan2(sin,cos)}
  }
  const width=g.cw*g.nx,depth=g.cd*g.nz
  return {x:g.left+width*.5,z:g.back+depth*.5,width,depth,yaw:0}
}

// Secondary events are sampled across the tower by the simulation. Rebuild
// contiguous released storeys only between this event's first and last
// samples. Older failures above that interval must never reappear.
export function topple(towers,c,last,damage,quality){
  const g=gridForId(c.id)
  if(g.landmark?.key==='wheel')return
  const start=Math.floor((c.id-g.base)/g.stride)
  const end=Math.floor((last-g.base)/g.stride)
  let layers=0
  for(let j=start;j<=end;j++){
    const base=g.base+j*g.stride
    let supported=false
    for(let i=0;i<g.stride;i++){
      if(g.columns?.[i]===0)continue
      if(chunkDamage(damage,base+i)<g.hp){supported=true;break}
    }
    if(supported)break
    layers++
  }
  if(!layers)return
  const {x,z,width,depth,yaw}=footprint(g)
  const site=g.landmark?.key==='ifc'?1:g.landmark?.key==='icc'?2:g.landmark?.key==='bank'?3:0
  // Broad, shallow structures fail in bays instead of flying as one roof.
  const nx=Math.min(3,Math.ceil(width/19)),nz=Math.min(3,Math.ceil(depth/19))
  const tiers=Math.min(quality===0?3:8,layers,Math.floor(16/(nx*nz)))
  const angle=tilt(g,start,damage,x,z)
  const dx=Math.cos(angle),dz=Math.sin(angle)
  const tip=.097+.071*seed(c.building+46)
  const hinge=.61+.052*seed(c.building+47)
  for(let i=0;i<tiers;i++){
    const low=Math.floor(layers*i/tiers),high=Math.floor(layers*(i+1)/tiers)
    const height=(high-low)*g.ch,radius=(high+low)*g.ch*.5
    for(let j=0;j<nx*nz;j++){
      const key=c.building*419+i*13+j*37
      const u=((j%nx+.5)/nx-.5)*width,v=((Math.floor(j/nx)+.5)/nz-.5)*depth
      const b=towers.take(key,-.052,5.28,Number(c.glass))
      // Original storey heights remain fixed in the falling section's
      // local frame, so its setbacks follow the roof as it tips.
      b.site=site
      b.lower=site?(g.ground+(start+low)*g.ch)/g.site.h:0
      b.upper=site?(g.ground+(start+high)*g.ch)/g.site.h:1
      b.size.set(width*.99/nx,height,depth*.99/nz)
      b.rotation.setFromAxisAngle(up,yaw)
      b.p.set(x+Math.cos(yaw)*u+Math.sin(yaw)*v,g.ground+start*g.ch+radius,
        z-Math.sin(yaw)*u+Math.cos(yaw)*v)
      b.radius=radius
      b.face.set(dx,0,dz)
      b.axis.set(dz,0,-dx)
      // Keep the upper floors nearly coupled until the first storeys
      // buckle. A small shear gradient replaces independently flung boxes.
      const load=1-i/tiers
      b.loaded=i+1<tiers
      b.spin=1.28*tip/hinge+(.005+.018*load)*(seed(key+1)-.5)
      b.v.set((seed(key+2)-.5)*(.08+.28*load),-1.27-.34*load,(seed(key+3)-.5)*(.08+.28*load))
      b.hinge=hinge
      b.tip=tip
    }
  }
}
