import {makePath,samplePath} from './wake-path.mjs'
import { DECK_X, DECK_Z } from './map.mjs'
import { isLand } from './shore.mjs'
import { seaLevel, waveHeight, pilotPressure } from './water-height.mjs'
import { buildDownwashSample } from './wake-contact.mjs'
import { wakeBrush } from './wakes-brush.mjs'

const overWater=(x,z)=>(Math.abs(x)>DECK_X||Math.abs(z)>DECK_Z)&&!isLand(x,z)
const clamp=x=>Math.max(0,Math.min(1,x))
const powers={ land:.83, shot:.54, missile:.96, burst:1.2, slash:.38, kill:1.2 }
const tau=2*Math.PI

export function wakes(scene) {
  const brush=wakeBrush(scene)
  const waterHit={x:0,z:0,radius:0,strength:0,delay:0}
  const MAX_SEATS=100, MAX_REMOTE_WAKES=16
  const paths=Array.from({length:MAX_SEATS},()=>({history:makePath(),last:-1,next:0,x:0,z:0}))
  const nearWakes=[]
  const queued=[]
  let seed=4537, last=-1, quality=2
  function setQuality(q){quality=Math.max(0,Math.min(2,Math.round(q)))}
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)

  function spray(x,y,z,nx,nz,t,power,front,surge,dx=0,dz=0) {
    const mode=random()
    const mist=mode<.21
    const cluster=!mist&&mode<.52
    const size=mist?.16+random()*.38:cluster?.14+random()*.19:.013+random()**3*.027
    const life=mist?.45+.26*random():.23+.21*random()
    const r=front*(.68+random()*.69)
    const lateral=(3.8+random()*5+surge*9)*(.4+power*.61)
    const scatter=(random()-.5)*4
    const launch=(3.8+random()**1.42*17)*Math.sqrt(power)
    const slip=.11+random()*.22
    brush.spray(x+nx*r,y+.03,z+nz*r,size,
      nx*lateral+nz*scatter+dx*slip,launch,nz*lateral-nx*scatter+dz*slip,
      mist?1:cluster?2:0,
      t,life,power*(mist?.38:cluster?.90:.76),random())
  }

  // A hard landing, a projectile or a hovering jet sends a circular
  // capillary front out from its contact point.
  function pulse(x,z,t,weather,power,hover) {
    const y=waveHeight(x,z,t,weather)
    const n=Math.round((hover?25:125)*power*(.36+.32*quality))
    brush.foam(x,y,z,hover?.72:.21,0,0,3+8*power,1,t,hover?1.02:1.53,Math.min(1.,power*(hover?1.55:1.15)),0)
    for(let i=0;i<n;i++){
      const a=random()*tau
      spray(x,y,z,Math.sin(a),Math.cos(a),t,power,hover?.62:.24,0)
    }
  }

  function impacts(events) {
    for(const e of events) {
      if(queued.length>=32)break
      if(!Object.hasOwn(powers,e.type)||!Number.isFinite(e.y))continue
      const limit=e.type==='kill'?2.4:e.type==='land'?.57:.16
      if(Math.abs(e.y-seaLevel)>limit||!overWater(e.x,e.z))continue
      queued.push(e)
    }
  }

  function trail(p,t,weather,local) {
    const path=paths[p.id]
    if(local)brush.jet.set(0,0,0,0)
    if(!path||!Number.isFinite(p.hp)||!Number.isFinite(p.x)||!Number.isFinite(p.z)||
      !Number.isFinite(p.y)||!(p.y>=seaLevel-.2&&p.y<seaLevel+10)||!(p.hp>0)||
      !Number.isFinite(p.vx)||!Number.isFinite(p.vz)||!overWater(p.x,p.z)){
      if(path)path.history.last=path.last=-1
      return
    }
    const speed=Math.hypot(p.vx,p.vz)
    const hit=buildDownwashSample(waterHit,p.y,speed,seaLevel,p.dashing)
    samplePath(path.history,hit,p,t,hit.delay,overWater)
    if(local){
      const pressure=pilotPressure(brush.jet,p)
      pressure.x=hit.x
      pressure.y=hit.z
    }
    const strength=hit.strength
    const radius=hit.radius
    const surge=clamp(speed/67)
    const power=strength*(.41+.42*surge+.17*clamp(speed/12))
    const elapsed=t-path.last
    // Emit on a time grid, filling the path between snapshots. Never join
    // a previous life or a network correction with a straight line of foam.
    const dx=hit.x-path.x, dz=hit.z-path.z
    if(!hit.continuous||path.last<0||elapsed>.12||dx*dx+dz*dz>100)path.next=t
    const step=speed<4?.27:1/(local?19+7*quality:10+3*quality)
    while(path.next<=t){
      const at=path.next
      path.next+=step
      const k=elapsed>0?(t-at)/elapsed:0
      const x=hit.x-k*dx, z=hit.z-k*dz
      if(power<.015||!overWater(x,z))continue
      if(speed<4){
        pulse(x,z,at,weather,power,true)
        continue
      }
      const y=waveHeight(x,z,at,weather)
      const span=.37+radius*.41+speed*step*.76
      const n=Math.ceil((local?16+16*quality:2+2*quality)*power)
      for(let sign=-1;sign<=1;sign+=2){
        const nx=sign*p.vz/speed,nz=-sign*p.vx/speed
        const swell=.17*Math.sin(14.8*at+sign)+.084*Math.sin(36.*at+.76)
        brush.foam(x,y,z,radius*(.48+swell),nx,nz,5.3+surge*(13.2+3.5*swell),0,at,1.53,power*.92,span)
        for(let i=0;i<n;i++){
          const delta=(random()-.5)*speed*step
          spray(x+delta*p.vx/speed,y,z+delta*p.vz/speed,nx,nz,at,power,.51,surge,p.vx,p.vz)
        }
      }
    }
    // Don't leave a gap on the first acceleration out of a hover.
    path.next=Math.min(path.next,t+step)
    path.x=hit.x; path.z=hit.z; path.last=t
  }
  function update(t,dt,camera,weather,state,me,events=state?.events) {
    if(!state||!me||dt>.4||last>t)return clear()
    last=t
    if(events)impacts(events)
    const eye=camera.position
    for(const e of queued)if(eye.distanceToSquared(e)<140**2)
      pulse(e.x,e.z,t,weather,powers[e.type],false)
    queued.length=0
    trail(me,t,weather,true)
    const maxR2=(55+38*quality)**2
    nearWakes.length=0
    for(const p of state.players) {
      if(!p||p.vacant||p.distant||p.id===me.id||!(p.hp>0))continue
      const d2=eye.distanceToSquared(p)
      if(d2>maxR2)continue
      nearWakes.push({p,d2})
    }
    if(nearWakes.length>MAX_REMOTE_WAKES){
      nearWakes.sort((a,b)=>a.d2-b.d2)
      nearWakes.length=MAX_REMOTE_WAKES
    }
    for(let i=0;i<nearWakes.length;i++) trail(nearWakes[i].p,t,weather,false)
    brush.draw(t,weather)
  }
  function clear(){
    if(last>=0)brush.clear()
    last=-1
    queued.length=0
    brush.jet.set(0,0,0,0)
    for(const path of paths)path.history.last=path.last=-1
  }
  return {update,impacts,setQuality,clear,jet:brush.jet,dispose:brush.dispose}
}
