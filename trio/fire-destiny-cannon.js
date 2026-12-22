import {pauldron,seat} from './fire-destiny-joints.js'
import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

const {PI,sin}=Math
const angles=new Euler(),attitude=new Quaternion(),hinge=new Quaternion(),neutral=new Quaternion()
const lamp=new Vector3()
const ignition=3, chargeAt=ignition-.7

// Both clips run the same withdrawal, including the final overshoot. The
// firing clip reverses the carriage path only after the reaction has settled.
export function cannonClock(t,duration,hold){
 return hold?t:Math.min(t,duration-t)
}

function carry(r,t,kick){
 const lift=ramp(t,.16,.79),level=ramp(t,.98,1.63)
 const reach=lift-level,brace=ramp(t,.36,1.67)
 const {ArmL,ElbowL,PalmFrameL}=r.n
 const crouch=ramp(t,.89,1.65)
 r.rot('Unit',.21*crouch,0,.223*crouch)
 r.rot('Torso',-.037*kick,-.21*brace-.134*crouch)
 r.rot('Head',.021*kick+.053*crouch,.16*brace+.122*crouch,-.054*crouch)
 // Absorb the idle shoulder sway while handling the locking ring.
 r.rot('ArmL',0,0,(.268-ArmL.rotation.z)*lift)
 r.rot('ArmL',-.34*lift-.38*level+.058*kick,0,.80*lift-.56*level)
 r.rot('ElbowL',-.42*lift-.17*level-.052*kick,-.34*reach-.08*level)
 r.rot('Shield',0,0,-.64*reach-.34*level)
 pauldron(r,'L',t,.055*reach+.027*level+.039*lift*(1-lift)+.055*level*(1-level))
 r.rot('ArmR',.16*brace,0,-.22*brace)
 r.rot('ElbowR',.35*brace)
 pauldron(r,'R',t,.023*brace)
 r.rot('HipL',.67*crouch,.17*crouch,.31*crouch)
 r.rot('KneeL',-.33*crouch)
 r.rot('FootL',.37*crouch)
 r.rot('HipR',-.54*brace,0,-.14*brace)
 r.rot('KneeR',.61*brace)
 r.rot('FootR',.08*brace)

 // Turn the palm on its eccentric bearing, leaving the wrist spindle
 // inside its socket. Keep the carrier roll independent of the sight line.
 const pitch=.10-.35*ramp(t,.97,1.27)+.26*ramp(t,1.43,1.673)+.032*kick-.213*crouch
 attitude.setFromEuler(angles.set(pitch,.21*brace+.101*crouch-.038+.38*reach,.52+.87*reach))
 hinge.multiplyQuaternions(ArmL.quaternion,ElbowL.quaternion).invert().multiply(attitude).slerp(neutral,1-lift)
 PalmFrameL.position.applyQuaternion(hinge)
 PalmFrameL.position.y-=.254*lift-.014*pulse(t,.595,.686,.93,1.092)
 PalmFrameL.quaternion.premultiply(hinge)
 seat(r,'L',lift,.117,-.211,.036)
}

function withdraw(r,t){
 // The folded tool slides down through the two detents. Going directly
 // outboard clips the cradle and the bottom feather even with the fan open.
 const drop=1.45*ramp(t,.08,.36),swing=ramp(t,.35,.56)
 const guide=.072*ramp(t,.03,.13)+.073*ramp(drop,.25,.54)
 r.rot('Vane3L',0,0,.27*pulse(t,.08,.37,.57,.94))
 r.move('Cannon',.76*swing,-drop,guide+.56*ramp(swing,.36,1))

 // Close the fingers progressively as the deployed grip slips between
 // them. Its centre stays at (0,-.312,.224) in the actual palm thereafter.
 const open=.4*pulse(t,.18,.53,.832,1.05)
 for(let i=0;i<4;i++){
  r.rot('Finger'+i+'L',1.42*open)
  r.rot('Knuckle'+i+'L',1.42*open)
  r.rot('Tip'+i+'L',1.25*open)
 }
 const gap=.59*open+.09*(1-ramp(t,.72,.83))
 r.place('Cannon','PalmFrameL',0,.748,-.226+gap,PI,-PI/2,0,ramp(t,.49,.815))
 r.rot('CannonGrip',0,PI/2*ramp(t,.59,.805))
 r.rot('CannonFold',PI*ramp(t,.85,1.175))
}

function muzzle(r,t){
 const dt=t-ignition
 // The gold alignment ray is visible from 700 ms before ignition.
 // The cut obscures the red shaft's onset. Its length of hold is staged.
 const charge=pulse(t,chargeAt-.016,chargeAt+.13,ignition-.017,ignition)
 const flash=pulse(dt,-.016,0,.034,.155)
 const fire=pulse(dt,-.012,.042,1.176,1.36)
 const spark=pulse(t,1.132,1.1667,1.20,1.283)
 if(spark)r.glow(r.n.CannonFold.getWorldPosition(lamp),.79*spark,'gold',.64)
 if(charge)r.beam('CannonTip',charge,'gold',.016+.011*charge,7)
 if(fire)r.beam('CannonTip',fire,'red',.36+.083*flash,19,flash)
 if(flash||charge)r.glow(r.n.CannonTip.getWorldPosition(lamp),flash+.28*charge,'white',.77+1.76*flash)
 r.fire=Math.max(r.fire,flash,.22*charge)
 r.sound('charge',chargeAt,'CannonTip')
 r.sound('burst',ignition,'CannonTip')
}

export function cannon(r,t,duration,hold){
 const time=cannonClock(t,duration,hold)
 const kick=hold?0:pulse(t,ignition,3.087,3.123,3.56)-.19*pulse(t,3.41,3.57,3.61,3.86)
 carry(r,time,kick)
 withdraw(r,time)
 r.sound('deploy',.08,'Cannon')
 r.sound('deploy',1.1667,'CannonFold')
 if(hold)return
 r.move('Unit',0,0,-.071*kick)
 const brace=pulse(t,.93,1.58,4.29,4.78)
 const thrust=.69*brace+.268*pulse(t,2.95,3.115,3.22,3.68)
 // JetL and JetR are stacked, with the lower channel trailing the upper.
 r.jet('JetL',thrust*(1+.033*sin(42*t)),'cyan',3.26)
 r.jet('JetR',.61*pulse(t,1,1.63,4.34,4.83)+.33*pulse(t,3,3.16,3.24,3.71),'blue',3.04)
 r.sound('jet',1.12,'JetL')
 muzzle(r,t)
 r.sound('deploy',duration-1.175,'CannonFold')
 r.sound('deploy',duration-.19,'Cannon')
}
