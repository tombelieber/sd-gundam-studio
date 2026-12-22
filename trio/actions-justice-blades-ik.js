// MA-M02G. The forearm cuff conceals the wrist pin. Draw the ball .056 out
// of its seat for clearance. The grip sits .344 below and .165 ahead of it.
import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

const v=()=>new Vector3(), Q=()=>new Quaternion()
const goal=v(),toward=v(),pole=v(),upper=v(),lower=v(),axis=v(),offset=v(),rack=v()
const up=v().set(0,1,0),down=v().set(0,-1,0),hinge=v().set(1,0,0)
const fore=Q(),bicep=Q(),wrist=Q(),pivot=Q(),attitude=Q(),rackQ=Q()
const euler=new Euler()
const half=Math.PI/2

// Solve the two rigid links in the shoulder frame before aligning the palm.
// Put the bend on the transverse elbow pin and let the upper arm take the roll.
function armIK(r,s,sign,k,load,u,dive){
 const arm=r.n['Arm'+s],elbow=r.n['Elbow'+s],hand=r.n['Hand'+s]
 hand.position.y-=.056*k
 const a=elbow.position.length(),b=hand.position.length()
 toward.copy(goal).sub(arm.position).sub(offset.copy(r.n['Grip'+s].position).applyQuaternion(attitude))
 const d=Math.max(.01,Math.min(a+b-.001,toward.length())),along=(d*d+a*a-b*b)/(2*d)
 toward.normalize()
 pole.set(sign,-.64+.43*load,-.53+.36*load).addScaledVector(toward,-pole.dot(toward)).normalize()
 upper.copy(toward).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)))
 lower.copy(toward).multiplyScalar(d).sub(upper).normalize()
 bicep.setFromUnitVectors(down,upper.normalize())
 lower.applyQuaternion(pivot.copy(bicep).invert())
 bicep.multiply(pivot.setFromAxisAngle(up,Math.atan2(lower.x,lower.z)))
 fore.setFromAxisAngle(hinge,-Math.acos(Math.min(1,Math.max(-1,-lower.y))))
 if(s==='L'){
  axis.set(1,0,0).applyQuaternion(pivot.multiplyQuaternions(bicep,fore).invert())
  fore.multiply(pivot.setFromAxisAngle(up,Math.atan2(-axis.z,axis.x)))
 }
 wrist.multiplyQuaternions(bicep,fore).invert().multiply(attitude)
 // Carry the hinged shroud around the same axis, independently of elbow twist.
 const flap=1-ramp(u,1.24,1.36)
 const cap=1-ramp(u,1.24,1.43)
 const brace=ramp(u,1.79,2.4)*ramp(upper.y,-.58,-.43)*(1-ramp(upper.z,.19,.35))
 const raise=Math.min(-.60,Math.atan2(-upper.z,Math.max(.25,-upper.y))-.31)-.206*dive+.108*pulse(u,1.25,1.33,1.35,1.43)
 const flare=.04+.36*cap+.2*flap+.17*brace
 r.n['Shoulder'+s].quaternion.slerp(pivot.setFromEuler(euler.set(raise,.30*sign*flap,sign*flare,'XYZ')),k)
 arm.quaternion.slerp(bicep,k)
 elbow.quaternion.slerp(fore,k)
 hand.quaternion.slerp(wrist,k)
}

// A shaft has two physical halves, each with a .46 end face. The right
// hand moves onto the centre joint after the left hand opens and retreats.
export function draw(r,s,q,join,stroke,tools,weight){
 const right=s==='R',sign=right?-1:1,hilt='Saber'+s
 const lag=right?0:.085,u=q-lag
 const present=ramp(u,.80,.97),lift=ramp(u,1.13,1.50)
 const offer=ramp(u,.93,1.12)
 const lock=join?ramp(q,1.52,1.90):0
 const free=join&&!right?ramp(q,1.98,2.27):0
 const hold=ramp(u,.68,1.04)*(1-free)*weight
 const turn=join?ramp(u,1.11,1.84):0
 const slide=join?ramp(q,2.015,2.25):0
 const open=pulse(u,.72,.94,1.105,1.26)
 const release=join&&!right?pulse(q,1.90,2.045,2.21,2.42):0
 if(hold>0){
  // Slide through the open saddle before the fingers curl.
  const torso=r.n.Torso,saber=r.n[hilt]
  const dock=-sign*1.23
  pivot.setFromEuler(euler.set(.1,0,dock,'ZXY'))
  rackQ.copy(saber.quaternion).slerp(pivot,offer)
  rack.copy(saber.position)
  rack.z+=.420*present-.46
  const rise=.114*ramp(u,.912,1.078)+.029*ramp(u,1.025,1.112)
  rack.y+=rise
  saber.position.copy(rack).add(offset.set(0,.46,0).applyQuaternion(rackQ))
  saber.quaternion.copy(rackQ)
  rack.z+=.420*(1-present)
  rack.y+=.143-rise
  rack.add(offset.set(0,.46,0).applyQuaternion(pivot))
  rack.add(offset.set(sign*.32,-.20,.21).multiplyScalar(1-ramp(u,.94,1.12)))
  pivot.setFromEuler(euler.set(.1,0,dock,'ZXY'))
  rackQ.copy(torso.quaternion).invert().multiply(pivot)
  rack.sub(torso.position).applyQuaternion(pivot.copy(torso.quaternion).invert())
  goal.set(sign*1.19,.24,1.17)
  attitude.setFromEuler(euler.set(-.18,0,-sign*1.13,'ZXY'))
  if(join){
   goal.lerp(offset.set(sign*.46,.47,1.43),lock)
   attitude.slerp(pivot.setFromAxisAngle(axis.set(0,0,1),-sign*half),lock)
   if(right&&q>1.90){
    goal.set(stroke.x,stroke.y,stroke.z)
    attitude.setFromEuler(euler.set(stroke.pitch,stroke.roll,stroke.angle,'ZXY'))
   }
   if(!right){
    goal.z-=.11*ramp(q,1.969,2.069)+.18*free
    goal.y-=.33*free
    goal.x+=.16*free
   }
  }else{
   const finish=ramp(u,1.47,1.76)
   goal.lerp(offset.set(stroke.x,stroke.y,stroke.z),finish)
   attitude.slerp(pivot.setFromEuler(euler.set(stroke.pitch,stroke.roll,stroke.angle,'ZXY')),finish)
  }
  goal.lerp(rack,1-lift)
  attitude.slerp(rackQ,1-lift)
  armIK(r,s,sign,hold,1-ramp(u,1.2,1.56),u,right?stroke.dive:join?0:pulse(u,1.41,1.56,1.63,1.78))
  // The opposed catches face each other across the seam. Their rolls
  // sum to pi to mate around local X with the tabs clear of both wrists.
  r.place(hilt,'Grip'+s,0,right?.46*slide:0,0,0,(right?2.84:Math.PI-2.84)*turn,0,ramp(u,1.119,1.129))
 }
 if(join&&!right&&q>=1.90-1e-8)r.place('SaberL','SaberR',0,-.92,0,Math.PI,0,0)
 if(join)r.move('SaberBand'+s,0,-.578*ramp(q,1.51,1.87),0)
 const ease=join&&right?pulse(q,1.96,2.02,2.24,2.31)*.115:0
 tools.fingers(r,s,Math.max(open,release,ease)*weight)
 if(release)r.rot('Finger51L',-.44*release)
}
