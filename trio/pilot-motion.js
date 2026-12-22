import {Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {carriesRifle,flightHolster,guardArm} from './pilot-motion-arms.js'
import {pilotBlend} from './pilot-motion-blend.js'
import {pilotJets} from './pilot-motion-jets.js'

const {sin,cos,max,min,hypot,exp,abs}=Math
const sides=['L','R']
const clamp=x=>min(1,max(-1,x))
const damp=(from,to,k,dt)=>{
 const delta=(from-to)*exp(-k*dt)
 return abs(delta)<.0005?to:to+delta
}
const free=new Set(['idle','flight','holster','stowed'])
const armed=new Set(['rifle','vulcan','guard','shieldLong','dualSolidus','aegis'])

// The input clock is advanced exactly once per pilot tick. Sampling a pose
// again for a resize or a material change never advances the stride or jets.
export function pilotMotion(unit){
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const shield=guardArm(unit),rifle=flightHolster(unit),blend=pilotBlend(unit)
 const neck=new Vector3(),bearing=new Vector3(),swing=new Quaternion()
 const axle=new Vector3(1,0,0)
 const m={}
 let root
 function reset(){
  if(root){root.position.set(0,0,0);root.rotation.set(0,0,0)}
  root=null
  shield.reset();rifle.reset();blend.reset()
  Object.assign(m,{clock:0,x:0,y:0,z:0,dx:0,dy:0,air:0,speed:0,trail:0,
   stride:0,gait:0,stepX:0,stepY:0,push:0,brake:0,turn:0,steer:0,boost:0,tilt:1,guarding:false,stowed:false,airborne:false,driven:false})
 }
 function active(clip){
  const id=typeof clip==='string'?clip:clip?.id
  if(m.driven&&blend.active(id,m.clock))return true
  if(id&&!free.has(id)&&!armed.has(id))return carriesRifle(id)&&!rifle.drawn()
  return !!(m.speed||m.trail||m.gait||m.steer||m.air||m.boost||m.brake||m.turn||m.guarding||m.stowed||!rifle.drawn()||shield.active())
 }
 function update(dt,travel,x,y,flight,reduced=false,boost=false,state){
  root=travel
  flight=flight&&!state?.landing
  const length=max(1,hypot(x,y))
  x/=length;y/=length
  const step=max(0,min(dt,.18))
  m.clock+=step
  m.guarding=!!state?.guarding
  m.airborne=flight
  m.driven=!!state?.active
  m.stowed=!!state?.stowed
  m.tilt=reduced?0:1
  shield.update(step,m.guarding)
  rifle.update(step,state)
  // Match acceleration to the recorded ignition, not the key-down frame.
  const firing=boost?pulse(state?.t??1.5,dy?1.083:ij?1.167:1.183,1.35,1.69,2.08):0
  m.boost=damp(m.boost,firing,19,step)
  m.air=damp(m.air,+flight,flight?6:9,step)
  const accel=1+m.boost*.55
  const change=x-m.dx,climb=y-m.dy
  const along=(m.dx*change+m.dy*climb)/max(m.speed,.05)
  m.brake=damp(m.brake,min(1,max(0,-along)),11,step)
  m.push=damp(m.push,min(1,max(0,hypot(x,y)-m.speed)),18,step)
  m.steer=damp(m.steer,clamp(change*1.6),16,step)
  m.turn=damp(m.turn,x,9,step)
  m.dx=damp(m.dx,x,14*accel,step)
  m.dy=damp(m.dy,y,14*accel,step)
  m.speed=hypot(m.dx,m.dy)
  m.trail=damp(m.trail,m.speed,8,step)
  // A reversal passes through zero velocity while the legs are still
  // moving. Let the weight transfer finish before relaxing the stance.
  m.gait=damp(m.gait,hypot(x,y),10,step)
  m.stepX=damp(m.stepX,x,10,step)
  m.stepY=damp(m.stepY,y,10,step)
  m.stride=(m.stride+step*8.8*m.gait*(1-m.air))%(2*Math.PI)
  m.x=clamp(m.x+step*m.dx*accel*(1.18+.67*m.air))
  if(flight)m.y=clamp(m.y+step*m.dy*accel*1.6)
  else{
   m.y=damp(m.y,0,10,step)
   m.z=clamp(m.z+step*m.dy*accel*1.2)
  }
  root.position.set(m.x*1.05,m.y*.93,m.z*1.35)
  const bank=(.074+.12*m.air)*m.turn+.052*m.steer
  const pitch=(.071-.196*m.air)*m.dy-.085*m.brake
  root.rotation.set(pitch*m.tilt,.28*m.turn*m.tilt,-bank*m.tilt,'YXZ')
 }
 function legs(r,weight,walk,fly,beat,load){
  const brake=m.brake*weight
  for(let i=0;i<2;i++){
   const s=i?-1:1,side=sides[i],hip='Hip'+side,foot='Foot'+side
   const pitch=r.n[hip].rotation.x,toe=r.n[foot].rotation.x
   const stride=s*beat*walk,lift=max(0,s*load)*walk
   const forward=m.stepY/max(.01,m.gait)
   const lateral=m.stepX/max(.01,m.gait)
   // Bring the staggered hover stance under the waist. The unweighted
   // knee folds on the return stroke, then the ankle rolls onto its heel.
   const reach=-.264*stride*forward-.18*lift
   const drive=(ij&&i?.012:.096)*fly
   const step=(i?-.25:.25)*walk+reach+drive-.21*brake+.061*s*m.turn*fly
   const flex=(i?.13:-.18)*walk+.408*lift+.101*fly+.22*brake
   const swingOut=.085*stride*lateral+.035*lift*s
   r.rot(hip,step,.052*lateral*walk,swingOut+.047*s*brake)
   r.rot('Knee'+side,flex)
   r.rot(foot,-.27*walk-.53*reach-.194*lift+.114*fly-.18*brake,0,-.63*swingOut)
   // Match each apron to the *delta* in pitch. The score has already
   // provided its base clearance and Destiny's sliding ankle cuff.
   const after=r.n[hip].rotation.x
   if(dy){
    r.rot('Cuff'+side,.5*(r.n[foot].rotation.x-toe))
    r.rot('SkirtFront'+side,.88*(min(0,after)-min(0,pitch)))
    r.rot('SkirtRear'+side,.74*(max(0,after)-max(0,pitch)))
   }else if(ij)r.rot('Skirt'+side,.78*(min(0,after+.11)-min(0,pitch+.11)))
   else r.rot('Skirt'+side,.67*(min(0,after)-min(0,pitch)))
  }
 }
 function upper(r,walk,fly,beat,load,carry){
  const cross=beat*walk,shift=load*walk
  const twist=.078*cross-.063*fly*m.turn
  const rise=.083*cross*cross-.092*m.brake
  r.move('Unit',-.116*shift,rise,0)
  r.rot('Unit',.031*walk+.057*fly,twist,.031*shift)
  if(!ij||carry)r.rot('Torso',.041*walk-.038*m.brake,-.74*twist+.064*m.turn,-.043*shift-.038*fly*m.turn)
  // Justice turns around the ball below the exported head origin. Apply
  // only the change in the pivot arm to preserve its existing seat lift.
  if(ij)bearing.set(0,.635,0).applyQuaternion(r.n.Head.quaternion)
  r.rot('Head',-.042*walk+.03*m.brake,.113*m.turn-.048*cross,.044*m.turn)
  if(ij){
   neck.set(0,.635,0).applyQuaternion(r.n.Head.quaternion).sub(bearing)
   r.move('Head',neck.x,neck.y,neck.z)
  }
  if(!carry)return
  for(let i=0;i<2;i++){
   const side=sides[i],angle=(i?-.094:.153)*cross+.032*fly*m.turn
   swing.setFromAxisAngle(axle,angle)
   r.n['Arm'+side].quaternion.premultiply(swing)
   r.n['Shoulder'+side].quaternion.premultiply(swing)
   if(dy){
    const y=-.115*(1-cos(angle)),z=.115*sin(angle)
    r.move('Arm'+side,0,y,z)
    r.move('Shoulder'+side,0,y,z)
   }
  }
 }
 function apply(r,clip,t){
  const id=typeof clip==='string'?clip:clip.id
  if(!active(clip)){
   if(m.driven)blend.apply(r,id,m.clock,0,false)
   return
  }
  const loose=free.has(id),busy=armed.has(id)
  if(loose||busy){
   const weight=(id==='flight'?ramp(t,1.28,1.74):loose?1:.26)*m.tilt
   const walk=m.gait*weight*(1-m.air)
   const fly=m.trail*weight*m.air
   if(walk||fly||m.brake&&weight){
    const beat=sin(m.stride),load=cos(m.stride)
    legs(r,weight,walk,fly,beat,load)
    if(loose)upper(r,walk,fly,beat,load,id==='idle'||id==='flight')
   }
   shield.apply(r,id,t,m.guarding)
  }
  if(m.driven)blend.apply(r,id,m.clock,m.air,m.airborne)
  if(carriesRifle(id))rifle.apply(r)
  if(id==='idle'||id==='flight'||m.air&&busy)pilotJets(r,unit,id,t,m)
 }
 function bind(r){rifle.bind(r);blend.bind(r)}
 reset()
 return {update,apply,active,reset,bind,drawn:rifle.drawn,clock:()=>m.clock}
}
