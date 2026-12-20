import { gridForId,chunkById } from './chunk-layout.mjs'
import { orientation } from './lm-survey.mjs'
import { seed,tau,up } from './fx-shapes.mjs'
import { damageRow } from './impact-body.mjs'
import { channels } from './impact-channel.mjs'
import { sectionLost } from './impact-support.mjs'

// Match destruction.mjs supportedCell: a pierced wall with >=50% surviving
// bearing still stands and must not be miscounted as collapsed.
export function cellStanding(g,id,damage) {
  const row=damageRow(damage,id)
  if(!row || row[1]<g.hp) return true
  return !!row[2] && !g.site.kind && !sectionLost(chunkById(id),row[2])
}

// Tip towards the lost bearings. Weight a direct perforation by its area
// and the position of the bore, including narrow one-column towers.
function tilt(g,start,damage,x,z) {
  const first=g.base+Math.max(0,start-1)*g.stride
  let u=0,v=0
  for(let i=0;i<g.stride;i++) {
    if(g.columns?.[i]===0) continue
    if(cellStanding(g,first+i,damage)) continue
    const row=damageRow(damage,first+i)
    const c=chunkById(first+i)
    if(!c) continue
    if(row?.[2]) {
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

function emitTiers(towers,g,c,start,layers,x,z,width,depth,yaw,site,angle,quality,full=false,reduced=false){
  // Broad, shallow structures fail in bays instead of flying as one roof.
  const nx=Math.min(3,Math.ceil(width/19)),nz=Math.min(3,Math.ceil(depth/19))
  const tiers=Math.min(reduced||quality===0?3:8,layers,Math.floor(16/(nx*nz)))
  const dx=Math.cos(angle),dz=Math.sin(angle)
  const totalH=Math.max(g.ch,layers*g.ch)
  const spanH=Math.max(.01,g.ny*g.ch)
  // Phase 1 rotational inertia scales with sqrt(H): taller skyscrapers take
  // longer to overcome inertia before tearing loose from the sheared base.
  const tip=(.13+.075*seed(c.building+46))*(reduced?.45:1)
  const hinge=Math.min(1.02,Math.max(.72,.60+.042*Math.sqrt(totalH)+.05*seed(c.building+47)))
  const torque=(1.45*9.81/Math.max(14,totalH))*(reduced?.45:1)
  const baseY=g.ground+start*g.ch
  const floorCap=g.ground+Math.max(0,start-1)*g.ch+.35
  const basePivot=start===0
  const toppleAngle=reduced?.34:Math.min(.78,.58+.16*seed(c.building+49))
  for(let i=0;i<tiers;i++){
    const low=Math.floor(layers*i/tiers),high=Math.floor(layers*(i+1)/tiers)
    const height=(high-low)*g.ch,radius=(high+low)*g.ch*.5
    // Keep all tiers phase-locked through Phase 1 yield so photogrammetry
    // facade triangles spanning tier boundaries pivot without diagonal tearing.
    const lag=.03
    for(let j=0;j<nx*nz;j++){
      const key=c.building*419+i*13+j*37
      const u=((j%nx+.5)/nx-.5)*width,v=((Math.floor(j/nx)+.5)/nz-.5)*depth
      const b=towers.take(key,-lag,9.5,Number(c.glass))
      // Original storey heights remain fixed in the falling section's
      // local frame, so its setbacks follow the roof as it tips.
      b.site=site
      b.buildingId=g.id
      b.grid=g
      b.full=full
      b.lower=site?(baseY+low*g.ch)/g.site.h:(baseY+low*g.ch-g.ground)/spanH
      b.upper=site?(baseY+high*g.ch)/g.site.h:(baseY+high*g.ch-g.ground)/spanH
      b.size.set(width*.99/nx,height,depth*.99/nz)
      b.rotation.setFromAxisAngle(up,yaw)
      b.p.set(x+Math.cos(yaw)*u+Math.sin(yaw)*v,baseY+radius,
        z-Math.sin(yaw)*u+Math.cos(yaw)*v)
      b.radius=radius
      b.face.set(dx,0,dz)
      b.axis.set(dz,0,-dx)
      b.ground=g.ground
      b.floorCap=floorCap
      b.basePivot=basePivot
      b.toppleAngle=toppleAngle
      b.angle=0
      b.torque=torque
      // Keep the upper floors coupled through Phase 1 yield, then carry
      // exact hinge exit velocity (d/dt[tip*(0.45*u^2+0.55*u^3)] at u=1 = 2.55*tip/hinge)
      // with subtle inter-storey shear into the gravity-torque topple.
      const load=1-i/tiers
      b.loaded=i+1<tiers
      const jitter=reduced?.5:1
      b.spin=Math.min(reduced?.28:.62,1.65*tip/hinge+(.006+.02*load)*(seed(key+1)-.5)*jitter)
      b.v.set((seed(key+2)-.5)*(.06+.22*load)*jitter,-.35-.25*load,(seed(key+3)-.5)*(.06+.22*load)*jitter)
      b.hinge=hinge
      b.tip=tip
    }
  }
  return {x,y:baseY,z,width,depth,angle,layers}
}

// Secondary events and authoritative damage transitions describe collapsed
// storeys. Rebuild contiguous full-footprint releases first (advancing past
// any partially-standing transition storey), and fall back to a sized bay
// topple when an unsupported wing or overhang peels off a wider building.
export function topple(towers,c,last,damage,quality,cells=null,reduced=false){
  const g=gridForId(c.id)
  if(!g || g.landmark?.key==='wheel')return null
  const rawStart=Math.floor((c.id-g.base)/g.stride)
  const rawEnd=Math.floor((last-g.base)/g.stride)
  let activeCols=0
  for(let i=0;i<g.stride;i++) if(g.columns?.[i]!==0) activeCols++
  // On single-layer (ny === 1) or exposed ground-level multi-column buildings,
  // if earlier bays already fell, emit only the newly failed cells instead of
  // re-spawning the entire footprint.
  const skipFullLayer=rawStart===rawEnd&&(g.ny===1||rawStart===0)&&cells?.length>0&&cells.length<activeCols
  let fullStart=-1,fullLayers=0
  if(!skipFullLayer){
    for(let j=rawStart;j<=rawEnd;j++){
      const base=g.base+j*g.stride
      let standing=false
      for(let i=0;i<g.stride;i++){
        if(g.columns?.[i]===0)continue
        if(cellStanding(g,base+i,damage)){standing=true;break}
      }
      if(!standing){
        if(fullStart<0)fullStart=j
        fullLayers++
      }else if(fullStart>=0)break
    }
  }
  if(fullLayers>0){
    const {x,z,width,depth,yaw}=footprint(g)
    const site=g.landmark?.key==='ifc'?1:g.landmark?.key==='icc'?2:g.landmark?.key==='bank'?3:0
    const angle=tilt(g,fullStart,damage,x,z)
    return emitTiers(towers,g,c,fullStart,fullLayers,x,z,width,depth,yaw,site,angle,quality,true,reduced)
  }
  // Partial wing / cantilever collapse: only a subset of columns lost support
  // while the rest of the building remains standing.
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity
  let minL=Infinity,maxL=-Infinity,found=0,unsupportedBase=false
  const visit=id=>{
    if(id<g.base || id>=g.end)return
    const row=damageRow(damage,id)
    if(!row || row[1]<g.hp || row[2])return
    const k=id-g.base, layer=Math.floor(k/g.stride)
    if(layer<rawStart || layer>rawEnd)return
    const col=k%g.stride
    if(g.columns?.[col]===0)return
    if(layer>0 && !cellStanding(g,id-g.stride,damage))unsupportedBase=true
    const cx=col%g.nx, cz=Math.floor(col/g.nx)
    if(cx<minX)minX=cx; if(cx>maxX)maxX=cx
    if(cz<minZ)minZ=cz; if(cz>maxZ)maxZ=cz
    if(layer<minL)minL=layer; if(layer>maxL)maxL=layer
    found++
  }
  if(cells?.length){
    for(let i=0;i<cells.length;i++) visit(cells[i])
  }else{
    for(let j=rawStart;j<=rawEnd;j++){
      const base=g.base+j*g.stride
      for(let i=0;i<g.stride;i++) visit(base+i)
    }
  }
  if(!found || (!cells?.length && minL>0 && !unsupportedBase && maxL===minL))return null
  const width=(maxX-minX+1)*g.cw, depth=(maxZ-minZ+1)*g.cd
  const x=g.left+(minX+maxX+1)*.5*g.cw, z=g.back+(minZ+maxZ+1)*.5*g.cd
  // Peel outward away from the surviving columns on the lowest failing storey.
  let sx=0,sz=0,sc=0
  const base=g.base+minL*g.stride
  for(let i=0;i<g.stride;i++){
    if(g.columns?.[i]===0 || !cellStanding(g,base+i,damage))continue
    sx+=g.left+(i%g.nx+.5)*g.cw
    sz+=g.back+(Math.floor(i/g.nx)+.5)*g.cd
    sc++
  }
  const ux=sc?x-sx/sc:0, uz=sc?z-sz/sc:0
  const angle=Math.hypot(ux,uz)>.02?Math.atan2(uz,ux):tilt(g,minL,damage,x,z)
  return emitTiers(towers,g,c,minL,maxL-minL+1,x,z,width,depth,0,0,angle,quality,false,reduced)
}
