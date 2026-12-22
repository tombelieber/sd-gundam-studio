import {stow} from './actions-legend-rack-stow.js'
import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {stowRifle} from './actions-destiny-shield.js'
import {pauldron} from './fire-destiny-joints.js'
import {tools} from './actions-justice-carrier-tools.js'

const {PI}=Math
const sides=['L','R']
const turn=new Quaternion(),angles=new Euler(),axis=new Quaternion()
const anchor=new Vector3(),bearing=new Quaternion(),inverse=new Quaternion()
const legendMount=new Quaternion().setFromEuler(new Euler(-5*PI/180,0,26*PI/180,'ZYX'))
const spread=[.16,.045,-.08,-.25]
const gauntletCurl=[.05,.12,.16],carrierCurl=[.16,.24,.14]
const digits={}
for(const s of sides){
 const names=digits[s]=[]
 for(let f=0;f<5;f++)for(let j=0;j<3;j++){
  names.push({
   dy:(j===0?'Finger':j===1?'Knuckle':'Tip')+f+s,
   ij:'Finger'+(f+1)+(j+1)+s,
   lg:'Finger'+(f+1)+'_'+(j+1)+s
  })
 }
}

// Unroll the distal links before the proximal ones. Each suit has its own
// palm construction, so the bind pose stays intact throughout a rifle grip.
export function fingers(r,unit,s,k,open,splay=0){
 if(k<=0)return
 const sign=s==='L'?1:-1,names=digits[s]
 for(let i=0;i<15;i++){
  const f=Math.floor(i/3),j=i%3
  const a=k*(.91+.045*j+.045*k*(2-j))
  // A closed hand tightens beyond the rifle grip once the trigger is free.
  const amount=open*a,tight=a*(1-open)*(1-open)
  const key=names[i]
  if(unit==='destiny'){
   if(f<4)r.rot(key.dy,(j===2?1.25:1.42)*amount-gauntletCurl[j]*tight,0,j?0:sign*spread[f]*splay*amount)
   else if(!j)r.rot('Thumb'+s,1.15*amount-.068*tight,0,sign*((.51+.29*splay)*amount-.064*tight))
  }else if(unit==='infinite-justice'){
   const digit=r.n[key.ij]
   if(f<4){
    digit.rotation.x+=(-.045-digit.rotation.x)*amount-carrierCurl[j]*tight
    if(!j)digit.rotation.z+=sign*spread[f]*splay*amount
   }else{
    digit.rotation.x+=(j===0?.89:j===2?.26:-.16)*amount
    digit.rotation.z+=sign*(j===0?.16:.38)*amount
    if(!j)r.rot(key.ij,-.265*tight,0,sign*.10*tight)
   }
  }else{
   const digit=r.n[key.lg]
   turn.fromArray(digit.userData.fistQuat)
   turn.slerp(axis.fromArray(digit.userData.openQuat),open)
   digit.quaternion.slerp(turn,a)
   if(!j&&f<4)digit.rotation.z-=sign*.2*(1.5-f)*(1-splay)*amount
  }
 }
}

// Both members ride the same bearing. The offset in the sleeve is authored
// at bind, so turning just the upper arm cuts straight through the apron.
export function sleeves(r,unit,time,load,guard=false){
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1
  if(unit==='destiny'){
   pauldron(r,s,time,.049*load)
   continue
  }
  const plate=r.n['Shoulder'+s],arm=r.n['Arm'+s]
  if(unit==='legend'){
   const slide=.057*load
   arm.position.x+=sign*slide
   plate.position.x=arm.position.x
   axis.copy(legendMount)
   axis.y*=sign
   axis.z*=sign
  }else axis.setFromEuler(angles.set(0,0,sign*13*PI/180,'XYZ'))
  // The trailing horn is already tucked during the rack's carry stroke.
  // Re-engage the sleeve as the empty arm returns from the rear.
  turn.copy(arm.quaternion).multiply(axis.invert())
  if(unit==='legend'&&i===1&&!guard)plate.quaternion.slerp(turn,ramp(time,.85,1.11))
  else plate.quaternion.slerp(turn,ramp(time,0,.16))
 }
}

// Chamber and retrieve using the established mechanical sequence. Cache only
// the current sample's latch, never a preceding frame or a world-space pose.
export function store(r,unit,q,duration){
 if(unit==='destiny'){
  stowRifle(r,q)
  // The thumb clears the opening index finger before the rifle heel slides.
  r.rot('ThumbR',-.145*pulse(q,.37,.492,.981,1.103))
  r.sound('servo',duration-.39,'Foregrip','hinge',.28)
  r.sound('deploy',duration-1.269,'Rifle')
  r.sound('deploy',duration-.28,'Rifle')
  if(q>=1.28){
   const gun=r.n.Rifle,hand=r.n.HandR
   r.n.Torso.worldToLocal(hand.localToWorld(anchor.copy(gun.position)))
   gun.getWorldQuaternion(bearing).premultiply(r.n.Torso.getWorldQuaternion(inverse).invert())
  }
 }else if(unit==='infinite-justice'){
  // Once the stock is free, let the elbow trail the latch by four frames.
  tools.store(r,q-.068*ramp(q,.674,.91))
  r.sound('deploy',duration-.77,'RifleStore')
 }else{
  if(q<1.16)stow(r,q/1.16)
  r.sound('deploy',1.04,'Clamp')
  r.sound('deploy',duration-1.04,'Clamp')
 }
}
export function latch(r,unit,q){
 if(unit==='destiny'){
  if(q>=1.28){
   const gun=r.n.Rifle,hand=r.n.HandR
   gun.position.copy(hand.worldToLocal(r.n.Torso.localToWorld(anchor)))
   bearing.premultiply(r.n.Torso.getWorldQuaternion(inverse))
   gun.quaternion.multiplyQuaternions(hand.getWorldQuaternion(inverse).invert(),bearing)
  }
 }else if(unit==='infinite-justice')tools.seatRifle(r,q)
 else if(q>=1.16)stow(r,1)
}

// A local wrist turn puts the same palm normal on three different carpi.
// A short stroke lets the Justice fork clear its socket during pronation.
export function arm(r,unit,s,k,x,z,bend,twist=0,yaw=0,pitch=0,tilt=0){
 if(k<=0)return
 const arm=r.n['Arm'+s],forearm=r.n['Elbow'+s],hand=r.n['Hand'+s]
 const base=arm.rotation
 arm.quaternion.setFromEuler(angles.set(base.x+(x-base.x)*k,base.y*(1-k),base.z+(z-base.z)*k,'XYZ'))
 forearm.quaternion.slerp(turn.setFromEuler(angles.set(bend,twist,0,'YXZ')),k)
 if(s==='R'||unit==='legend'){
  turn.setFromEuler(angles.set(unit==='legend'?PI*.5:PI*.5+pitch,yaw,unit==='legend'?0:tilt,'YZX'))
  hand.quaternion.slerp(turn,k)
  if(unit==='infinite-justice')hand.position.y-=.059*k
 }
}

// The shield occupies the left wrist's opening arc. Unlock the crank before
// the glove comes round, returning the hand to its grip before closing up.
const recess=new Vector3(.104,-.117,-.074)
export function signalHand(r,unit,k){
 if(unit==='destiny'){
  const palm=r.n.PalmFrameL
  palm.position.lerp(recess,k)
  const slip=Math.sin(PI*k)
  palm.position.x+=.042*slip*ramp(k,.45,.69)*ramp(1-k,.18,.25)
  palm.position.y+=.02*slip
  palm.quaternion.slerp(turn.setFromEuler(angles.set(0,-3,0,'XYZ')),k)
 }else if(unit==='infinite-justice'){
  r.rot('Shield',0,0,-.79*ramp(k,0,.69))
  const open=ramp(k,.34,1)
  r.n.HandL.quaternion.slerp(turn.setFromEuler(angles.set(.67,-1.15,0,'YXZ')),open)
  r.move('HandL',0,-.059*open)
 }
}
