import {Vector3} from 'three'
import {firePalma} from './fire-destiny-palma.js'
import {pulse,ramp} from '../wing/score.js'

// Replay the verified Fiocina armature on the same bind frame. The paired
// gesture owns both arms, the mixed stance keeps the left glove on the hilt.
// Allocate the local pose registers once per rig, never copy scene meshes.
const cache=new WeakMap(),tip=new Vector3()
function layer(r){
 const joints=[]
 for(const [name,node] of Object.entries(r.n)){
  const arm=/^(Arm|Shoulder|Elbow|Hand|PalmFrame|Finger\d|Knuckle\d|Tip\d|Thumb)[LR]$/.test(name)
  const pose=arm||/^(Hip|Knee|Foot)/.test(name)||name==='Shield'||name==='Unit'||name==='Head'
  if(!pose&&!/^(Hip|Knee|Foot|Rifle|Vane|Scope|Foregrip)/.test(name))continue
  joints.push({node,p:node.position.clone(),q:node.quaternion.clone(),
   to:node.position.clone(),rotation:node.quaternion.clone(),
   apply:pose,distal:/^(Hand|PalmFrame|Finger|Knuckle|Tip|Thumb)/.test(name),pair:name==='Shield'||name.endsWith('L')})
 }
 const skip=()=>{}
 const sampler={
  n:r.n,rot:r.rot,move:r.move,aim:r.aim,place:r.place,fire:0,
  sound:skip,jet:skip,glow:skip,
  beam(name,k,color,width,length,flash){
   if(this.rewind||!this.pair&&name==='PalmaL')return
   r.beam(name,k,color,width,length,flash)
  },
  spark(name,k,color,size){
   if(this.rewind||!this.pair&&name==='PalmaL')return
   r.spark?.(name,k,color,size)
  }
 }
 const entry={joints,sampler,weight:0,pair:false,at:0}
 cache.set(r,entry)
 return entry
}

export function palms(r,t,at,both,release){
 const hold=cache.get(r)||layer(r)
 const clock=t-at+1.5
 const rewind=!both&&clock>1.904
 // Leave both recoil windows at source rate. Slow the return at the
 // spindle crossover and let the open fingers take up the difference.
 const back=clock-1.904
 const tail=.155*Math.max(0,clock-2.584)+1.297*Math.max(0,clock-2.806)
 const u=rewind?1.904-1.48*back-.064*Math.sin(7.32*back):
  clock+(both?Math.min(.56,tail):0)-.168*(1-ramp(clock,.805,1.21))
 const k=both?pulse(u,.645,1.31,3.33,3.66):pulse(u,.645,1.36,3.13,3.31)
 hold.right=pulse(u,.645,1.31,3.12,3.42)
 hold.glove=pulse(u,.645,.85,3.125,3.32)
 hold.wrist=pulse(u,.645,.77,both?3.62:3.125,both?3.66:3.31)
 r.sound('beam',at,'PalmaR')
 if(both)r.sound('beam',at+40/60,'PalmaL')
 if(!k)return null
 hold.weight=k
 hold.pair=hold.sampler.pair=both
 hold.at=u
 for(const j of hold.joints){
  j.p.copy(j.node.position)
  j.q.copy(j.node.quaternion)
 }
 hold.sampler.fire=0
 hold.sampler.rewind=rewind
 firePalma(hold.sampler,u,4.5,false,release)
 for(const j of hold.joints){
  if(j.apply){
   j.to.copy(j.node.position)
   j.rotation.copy(j.node.quaternion)
  }
  j.node.position.copy(j.p)
  j.node.quaternion.copy(j.q)
 }
 return hold
}

export function applyPalms(r,hold){
 if(!hold)return
 for(const j of hold.joints){
  if(!j.apply||j.pair&&!hold.pair)continue
  const right=!j.pair&&j.node.name.endsWith('R')
  const k=j.distal?(right?hold.glove:hold.wrist):(right?hold.right:hold.weight)
  j.node.position.lerp(j.to,k)
  j.node.quaternion.slerp(j.rotation,k)
 }
 const flash=hold.sampler.rewind?0:hold.sampler.fire
 if(flash){
  const name=hold.at<1.95?'PalmaR':'PalmaL'
  if(name==='PalmaL'&&!hold.pair)return
  r.n[name].getWorldPosition(tip)
  r.glow(tip,flash,'white',1.55)
  r.fire=Math.max(r.fire,flash)
 }
}
