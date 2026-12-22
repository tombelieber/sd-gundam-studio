import {Euler,Matrix4,Quaternion,Vector3} from 'three'
import {clamp,pulse,ramp} from '../wing/score.js'

const sides=['R','L']
const frame=1/60,latch=2.8,ignition=latch+10*frame
const half=Math.PI/2
const vector=()=>new Vector3(),rotation=()=>new Quaternion()
const angles=new Euler(),bankAngles=new Euler(0,0,0,'YXZ'),basis=new Matrix4()
const radius=vector(),out=vector(),axis=vector(),lower=vector(),upper=vector(),normal=vector()
const upperQ=rotation(),elbowQ=rotation(),wristQ=rotation()
const X=new Vector3(1,0,0),Z=new Vector3(0,0,1)

// Solve in the torso frame. The wrist pin is offset from the real grip.
// Use the plane of both links to clock the upper arm on its elbow hinge.
function reach(r,side,s,goal,attitude,k,brace){
 if(!k)return
 const arm=r.n['Arm'+side],elbow=r.n['Elbow'+side],wrist=r.n['Hand'+side]
 const a=elbow.position.length(),b=wrist.position.length()
 radius.copy(r.n['Grip'+side].position).applyQuaternion(attitude)
 axis.copy(goal).sub(radius).sub(arm.position)
 const d=Math.min(a+b-.0001,Math.max(Math.abs(a-b)+.0001,axis.length()))
 const along=(a*a-b*b+d*d)/(2*d)
 axis.normalize()
 out.set(s,-.61+.37*brace,.11-.11*brace).projectOnPlane(axis).normalize()
 upper.copy(axis).multiplyScalar(along).addScaledVector(out,Math.sqrt(Math.max(0,a*a-along*along)))
 lower.copy(axis).multiplyScalar(d).sub(upper).normalize()
 upper.normalize().negate()
 normal.crossVectors(upper,lower).normalize()
 basis.makeBasis(normal,upper,out.crossVectors(normal,upper))
 upperQ.setFromRotationMatrix(basis)
 elbowQ.setFromAxisAngle(X,-Math.acos(Math.min(1,Math.max(-1,-upper.dot(lower)))))
 wristQ.multiplyQuaternions(upperQ,elbowQ).invert().multiply(attitude)
 arm.quaternion.slerp(upperQ,k)
 elbow.quaternion.slerp(elbowQ,k)
 wrist.quaternion.slerp(wristQ,k)
}

const digits=Object.fromEntries(sides.map(side=>[side,Array.from({length:12},(_,i)=>
 'Finger'+(1+Math.floor(i/3))+'_'+(1+i%3)+side)]))
const turn=rotation(),inverse=rotation()
function openPalm(r,side,k){
 if(!k)return
 for(const name of digits[side]){
  const node=r.n[name]
  node.quaternion.slerp(turn.fromArray(node.userData.openQuat),.37*k)
 }
 // Roll the thumb clear before the grip passes between the fingertips.
 r.n['Finger5_1'+side].quaternion.premultiply(turn.setFromAxisAngle(X,-1.02*k))
}

// The burst starts at the moving catch, then the glowing grains separate.
const end=vector(),core=vector()
function flash(r,p,t,scale){
 if(t<0||t>.2)return
 const fade=1-ramp(t,.034,.2)
 r.glow(p,fade,'gold',scale*.89)
 if(scale>1)r.glow(p,1.38*fade,'white',scale*.47)
 for(let i=0;i<9;i++){
  const a=2.4*i,d=(.13+t*(1.85+i*.29))*scale
  end.set(Math.sin(a)*d,Math.cos(a)*d,.37*d*Math.sin(3*a)).add(p)
  r.line(core.copy(end).lerp(p,.48*fade),end,fade,i%3?'gold':'amber',.017*scale)
 }
}
function doors(r,side,opening,elapsed){
 r.rot('Bay'+side,-1.39*opening)
 if(elapsed>=0&&elapsed<=.2)flash(r,r.world('CalfMount'+side,0,-.14,-.447),elapsed,.52)
}

const grip=vector(),swing=vector(),lock=vector(),shaft=rotation(),hand=rotation()
const target=rotation(),staffAxis=vector()
function draw(r,side,s,phase,t,paired,swap,staff){
 const loose=side==='L'&&staff
 // The left palm opens after ignition, before the right hand drives out.
 const release=swap?ramp(t,3.3,3.55):loose?pulse(t,3.18,3.4,4.43,4.65):0
 const clearing=staff?pulse(t,3.34,3.62,4.15,4.46):0
 const vertical=staff?pulse(t,3.42,3.63,4.16,4.365):0
 const stab=staff?pulse(t,3.56,3.735,3.775,4.09):0
 const name='Saber'+side
 // A short straight release clears the jaws before the unlit grip lifts.
 // Both hands close on the presented grips, then carry them over the rim.
 const unseat=ramp(phase,1.25,1.39),present=ramp(phase,1.48,1.635)
 const lift=ramp(phase,1.9,2.05)
 r.move(name,0,.38*present+.05*lift,-.19*unseat-.33*present-.01*lift)
 r.rot(name,.14*present+.07*lift,-s*.43*present)
 const torso=r.n.Torso
 const mount='CalfMount'+side
 grip.copy(torso.worldToLocal(r.world(mount,0,-.135+.05*lift,-.88-.01*lift)))
 hand.copy(torso.getWorldQuaternion(inverse)).invert().multiply(r.n[mount].getWorldQuaternion(inverse))
 hand.multiply(turn.setFromEuler(angles.set(-.14-.07*lift,s*.43,Math.PI)))
 const approach=ramp(phase,1.14,1.5),spread=ramp(phase,1.94,2.38)
 grip.addScaledVector(radius.set(s,0,0).applyQuaternion(hand),.367*(1-ramp(phase,1.64,1.79)))
 grip.addScaledVector(radius.set(0,-1,0).applyQuaternion(hand),.35*(1-ramp(phase,1.53,1.73)))
 grip.lerp(swing.set(s*2.37,.54,1.07),spread)
 grip.x+=s*.27*Math.sin(Math.PI*spread)
 hand.slerp(target.setFromEuler(angles.set(.29,0,-s*2.08)),spread)
 const join=ramp(phase,2.36,latch)
 if(paired){
  const beat=t-(s<0?.59:0)
  const cleave=pulse(beat,2.89,3.23,3.34,3.82)
  const guard=pulse(beat,2.58,2.91,2.94,3.19)
  grip.lerp(swing.set(s*(1.45-.91*cleave+.13*guard),.56-.18*cleave+.07*guard,1.35-.15*guard),join)
  hand.slerp(target.setFromEuler(angles.set(.51+.79*cleave,0,s*(-.94+1.48*cleave-.21*guard))),join)
 }else{
  grip.lerp(swing.copy(lock).addScaledVector(staffAxis,s*.38),join)
  target.setFromEuler(angles.set(0,0,-s*half)).premultiply(shaft)
  hand.slerp(target,join)
  r.move('SaberKey'+side,0,-.056*ramp(phase,latch-.09,latch))
 }
 if(release){
  grip.set(.38+.2*release,.82-.31*release,1.28+.075*release)
  hand.setFromEuler(angles.set(0,0,-half))
 }else if(side==='R'&&staff){
  grip.lerp(swing.set(-1.82,.74+.74*stab,1.58-.15*stab),clearing)
  grip.z+=.24*Math.sin(clearing*Math.PI)
  hand.slerp(target.setFromEuler(bankAngles.set(.78*stab,.25*stab,0)),vertical)
 }
 const liftArm=pulse(phase,.86,1.2,1.39,1.56)
 r.rot('Arm'+side,.17*liftArm,0,s*.62*liftArm)
 r.rot('Elbow'+side,-.29*liftArm)
 reach(r,side,s,grip,hand,approach*(swap?1-ramp(t,3.55,3.98):1),join)
 if(loose){
  const pull=pulse(t,3.37,3.76,4.04,4.44)
  r.n.ArmL.quaternion.slerp(turn.setFromEuler(angles.set(1.17,0,.77)),pull)
  r.n.ElbowL.quaternion.slerp(turn.setFromAxisAngle(X,-.41),pull)
  r.n.HandL.quaternion.slerp(turn.setFromAxisAngle(X,1.46),pull)
 }
 // The upper arm passes under a separate yoke. Let the front lip rise
 // with the link and the rear lip turn back as the forearm recovers.
 const raise=ramp(phase,2.1,2.43)*(swap?1-ramp(t,3.88,3.98):1)
 const link=radius.copy(r.n['Elbow'+side].position).applyQuaternion(r.n['Arm'+side].quaternion)
 const flex=Math.max(-1.77,Math.min(1.27,Math.atan2(-link.z,-link.y)))
 r.rot('Shoulder'+side,flex*raise,0,-s*.055*raise)
 const catchGrip=pulse(phase,1.12,1.44,1.76,1.93)
 const open=swap?pulse(t,3.09,3.3,3.65,3.93):
  loose?pulse(t,3.02,3.18,3.39,3.6)+pulse(t,4.25,4.44,4.65,4.82):0
 openPalm(r,side,Math.max(catchGrip,open))
 // At release the lock carries the left half rigidly with the right wrist.
 if(release)r.place(name,'SaberR',0,-.76,0,0,0,Math.PI)
 else if(phase>=1.79)r.place(name,'Grip'+side,0,0,0,0,0,0)
}
const kneeTarget=rotation()
function stance(r,side,s,phase,crouch,ready,rush,turning,free,t){
 const hip=r.n['Hip'+side],knee=r.n['Knee'+side]
 r.rot('Hip'+side,-s*.25*ready+(.095-.015*s)*rush+.18*s*turning+.19*s*free,0,s*.11*ready)
 hip.quaternion.slerp(turn.setFromEuler(angles.set(-1.17,0,.48*s)),crouch)
 kneeTarget.setFromEuler(angles.set(.45,.13*s,.64*s)).premultiply(inverse.copy(hip.quaternion).invert())
 knee.quaternion.slerp(kneeTarget,crouch)
 r.rot('Knee'+side,.13*ready+.19*rush+.08*turning)
 r.rot('Foot'+side,-.055*crouch+.12*ready+.08*rush-.12*turning)
 r.rot('Skirt'+side,-.63*crouch-.177*ready)
 r.rot('RearSkirt'+side,.36*rush)
 r.rot('Shoulder'+side,-.2*crouch*(1-ramp(phase,1.97,2.25)),0,s*.04*crouch)
 r.rot('Socket'+side,1.25*crouch,0,-.36*s*crouch)
 doors(r,side,pulse(phase,1.01,1.24,2.08,2.37),t-1.01)
}

function blade(r,side,power,paired,kick){
 if(power<=.001)return
 const marker='SaberTip'+side
 const a=r.world(marker)
 r.glow(a,(.51+.44*kick)*power,'pink',.48+.23*kick)
 r.line(a,r.world(marker,0,power*(paired?2.31:2.85),0),power,'pink',.125+.037*kick)
}

export function blades(r,id,t,duration){
 if(id==='bay'){
  for(const side of sides){
   r.rot('Socket'+side,.62*ramp(t,0,.37))
   doors(r,side,ramp(t,.41,.72),t-.41)
  }
  r.sound('servo',.36,'BayL','hinge',.36)
  r.sound('deploy',.41,'BayL')
  return {stowed:0,swap:0}
 }
 const staff=id==='staff',paired=id==='sabers',display=id==='arsenal',linked=id==='linked'
 const attack=!linked&&!display
 const phase=attack?Math.min(t,duration-t):t
 const crouch=pulse(phase,.66,1.41,1.97,2.72)
 const ready=ramp(phase,2.01,2.72)
 const free=display?ramp(t,3.91,4.59):0
 const wind=attack?pulse(t,2.94,3.24,3.28,3.67):0
 const rush=attack?pulse(t,3.22,3.68,3.74,4.26):0
 const sweep=attack?pulse(t,3.70,4.09,4.23,4.68):0
 const strike=attack?pulse(t,3.44,3.67,3.8,4.18):0
 const spin=paired?.56:1
 const bank=free*.19+.075*wind+.32*rush+.24*sweep
 const pitch=.15*crouch+.12*ready-.17*wind+.75*rush*spin+.35*sweep
 // The nose starts to turn just after the point has passed the target.
 // Lead with the hips, then let the upper body catch up on the sweep.
 const lead=staff?pulse(t,3.72,3.836,3.88,4.15):0
 const yaw=.31*wind-.65*rush*spin+.79*sweep+.59*lead
 r.n.Unit.quaternion.multiply(turn.setFromEuler(bankAngles.set(pitch,yaw,bank)))
 r.move('Unit',.13*wind-.48*strike+.18*sweep,.18*crouch-.093*wind+.32*rush+.21*sweep,.25*ready+.82*rush+.46*sweep)
 r.rot('Torso',.089*crouch+.056*rush,.22*wind-.06*rush*spin+.39*sweep+.14*free,-.054*strike)
 r.move('Torso',0,.046*crouch+.047*rush,0)
 r.rot('Head',.036*crouch-.15*ready-.33*rush+.16*rush*sweep,-.25*wind-.16*rush-.46*sweep*(1-rush),.045*rush-.07*sweep)
 // Lower both grips to the handoff point. The left palm returns there
 // before the lock rises again during recovery.
 const drop=display?ramp(t,2.99,3.3):staff?ramp(phase,2.96,3.15):0
 lock.set(-.97*free,1.22-.4*drop-.25*free,1.32-.04*drop+.19*drop*(1-drop)+.02*free)
 shaft.setFromAxisAngle(Z,-.95*free)
 staffAxis.copy(X).applyQuaternion(shaft)
 const on=paired?2.52:ignition
 const power=linked?0:ramp(phase,on-frame,on+.069)
 const ignitionKick=pulse(t,on-frame,on+.018,on+.058,on+.14)
 const thrust=attack?pulse(t,3.19,3.38,3.63,4.03):0
 const brake=attack?pulse(t,4.01,4.18,4.28,4.55):0
 for(const side of sides){
  const s=side==='L'?1:-1
  stance(r,side,s,phase,crouch,ready,rush,sweep,free,t)
  draw(r,side,s,phase,t,paired,display&&side==='L',staff)
  blade(r,side,power,paired,ignitionKick+.62*strike)
  const boost=.13*crouch+.12*ready+.77*thrust+.28*brake
  for(const key of r.drives[side])r.jet(key,boost,'blue',1.13+3.23*thrust+.68*brake)
  for(const key of r.soles[side])r.jet(key,.42*thrust+.25*brake,'cyan',.84+.52*thrust)
 }
 if(!paired){
  flash(r,r.world('SaberR',0,-.38,.083),t-latch,1.46)
  r.sound('deploy',latch,'SaberKeyR')
 }
 r.sound('deploy',1.01,'BayL')
 r.sound('servo',1.01,'BayL','hinge',.62)
 r.sound('thrust',.66,'Pack','trim',(attack?3.19:duration)-.66)
 if(!linked)r.sound('field',on,'SaberTipR','blade',duration-on-(attack?on:0))
 if(!linked)r.sound('slash',on,'SaberTipR')
 if(attack){
  r.sound('thrust',3.19,'Pack','cruise',1.36)
  r.sound('jet',3.19,'Pack')
  r.sound('thrust',4.55,'Pack','trim',duration-.66-4.55)
  r.sound('slash',paired?3.11:3.57,paired?'SaberTipL':'SaberTipR')
  r.sound('slash',paired?3.7:4.04,paired?'SaberTipR':'SaberTipL')
  r.sound('deploy',duration-1.3,'BayR')
 }
 return {stowed:clamp(phase/1.16),swap:display?clamp((t-4)/1.3):0}
}
