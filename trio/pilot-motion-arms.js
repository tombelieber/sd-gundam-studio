import {Quaternion,Vector3} from 'three'
import {ramp} from '../wing/score.js'
import {stow} from './actions-legend-rack-stow.js'
import {stowRifle} from './actions-destiny-shield.js'
import {tools} from './actions-justice-carrier-tools.js'
import {canCarry} from './pilot-handoff.js'

// Move the carrier away from the stock before engaging the rear rail.
function gimbal(r,k){
 const pitch=.205*k,c=Math.cos(pitch),s=Math.sin(pitch)
 r.move('Pack',0,.12*(c-1)+.56*s,.12*s+.56*(1-c)-.062*k)
 r.move('Dock',0,0,-.062*k)
 r.rot('Dock',pitch)
 r.rot('Pack',pitch)
 r.rot('CannonL',-.17*k)
 r.rot('CannonR',-.17*k)
}

export const carriesRifle=id=>id==='idle'||canCarry(id)

const pose=key=>({key,p:new Vector3(),q:new Quaternion()})
function save(n,item){
 item.p.copy(n[item.key].position)
 item.q.copy(n[item.key].quaternion)
}
function blend(n,{key,p,q},amount){
 n[key].position.lerp(p,amount)
 n[key].quaternion.slerp(q,amount)
}

// The flight clock may already be held on the final frame. Run the
// authored rifle transfer in its own reversible interval on the pilot
// clock. Preserve the settled grip on the empty hand through one-arm
// guard, dash and recovery. A fixed gun alone still lets the hand jump.
export function flightHolster(unit){
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const duration=dy?1.3:ij?1.1:1.52
 const rest=['ArmR','ShoulderR','ElbowR','HandR'].map(pose)
 const plate=pose('ShoulderL')
 const transfer={sound(){}}
 let at=0,last='',bound,release=0
 function bind(r){
  if(bound===r)return
  for(const item of rest)save(r.n,item)
  Object.assign(transfer,{n:r.n,rot:r.rot,move:r.move,place:r.place})
  bound=r
 }
 function reset(){at=release=0;last=''}
 function update(dt,state){
  const active=state?.active
  // A draw can arrive exactly when a ground latch hands over to flight.
  // Retrace from the seated sample even on that first airborne tick.
  const latch=last==='holster'||last==='stowed'
  if(carriesRifle(active)&&last&&(!latch||state.drawing)){
   // Let the aimed shoulder and barrel lower before swinging the stock
   // aft. Advancing both strokes together doubles the muzzle velocity.
   if(!state.stowed)release=0
   else if(last==='rifle'||last==='aegis')release=.24
   const step=Math.max(0,dt-release)
   release=Math.max(0,release-dt)
   at=state.stowed?Math.min(duration,at+step):Math.max(0,at-step)
  }else{
   release=0
   at=state?.stowed?duration:0
  }
  // Give the controller the precise rail sample on an interrupted lift.
  // Standalone motion previews need not provide a writable controller.
  if(state&&'railTime' in state)state.railTime=at
  last=active
 }
 function apply(r){
  if(!at)return
  bind(r)
  const k=ramp(at,0,.19)
  for(const item of rest)blend(r.n,item,k)
  if(dy){
   const before=r.n.HipR.rotation.x
   save(r.n,plate)
   stowRifle(transfer,at,true)
   blend(r.n,plate,1)
   const after=r.n.HipR.rotation.x
   r.rot('SkirtFrontR',.88*(Math.min(0,after)-Math.min(0,before)))
   r.rot('SkirtRearR',.74*(Math.max(0,after)-Math.max(0,before)))
  }else if(ij){
   gimbal(r,ramp(at,.32,.65))
   tools.store(transfer,at)
   tools.seatRifle(r,at)
  }else stow(r,at/duration)
 }
 return {bind,reset,update,apply,drawn:()=>at===0}
}

// The controller first reaches the held guard in the normal score. Carry
// just its articulated left chain through the rifle counter. Neither a
// remembered world matrix nor the rifle hand participates in the blend.
export function guardArm(unit){
 const keys=unit==='destiny'
  ? ['ArmL','ShoulderL','ElbowL','HandL','PalmFrameL','Shield','ShieldTop','ShieldBottom']
  : ['ArmL','ShoulderL','ElbowL','Shield','Guard']
 const links=keys.map(pose)
 const shoulder=new Quaternion(),turn=new Quaternion(),target=new Quaternion()
 let held='',weight=0
 function reset(){held='';weight=0}
 function update(dt,guarding){
  if(!guarding)weight=Math.max(0,weight-dt/.24)
  if(!weight)held=''
 }
 function apply(r,id,t,guarding){
  if(unit==='legend')return // Its counter has a dedicated full-body score.
  const n=r.n
  if(guarding&&(id==='guard'||id==='shieldLong')&&t>=1.4&&t<=2.1){
   held=id;weight=1
   shoulder.copy(n.Unit.quaternion).multiply(n.Torso.quaternion)
   for(const item of links)save(n,item)
   return
  }
  if(!held)return
  if(held==='guard'&&(id==='rifle'||!guarding&&id!=='guard')){
   const power=ramp(weight,.61,1)
   if(power)r.shield(unit==='destiny'?'GuardL':'Guard',power)
  }
  if(id!=='rifle')return
  const blend=ramp(weight,0,.84)
  turn.copy(n.Unit.quaternion).multiply(n.Torso.quaternion).invert().multiply(shoulder)
  for(let i=0;i<links.length;i++){
   const {key,p,q}=links[i],joint=n[key]
   joint.position.lerp(p,blend)
   joint.quaternion.slerp(i<2?target.multiplyQuaternions(turn,q):q,blend)
  }
 }
 return {update,apply,reset,active:()=>weight>0}
}
