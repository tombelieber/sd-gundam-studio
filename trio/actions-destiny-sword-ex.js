import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'
import {arm,ready,empty} from './actions-destiny-sword-joints.js'

const {PI,sin,cos}=Math
const reach=[.07,-.18,-1.94,-.15,0, -1.14,0,-.6, 2.27,.10,.53]
const fist=[.075,-.13,-1.17,-.06,.033, -.55,0,.43, 1.53,.92,.28]
const receive=[.06,-.2,-1.05,-.09,0, -.79,0,.25, 2.21,.22,-.06]
const follow=[.064,-.16,-1.17,-.03,.1, -.37,-.12,.4, 2.19,.88,.95]
const away=[.08,-.23,-.67,-.06,.0, -.79,0,-.76, 2.02,-.09,.63]
const axis=new Vector3(),target=new Vector3(),q=new Quaternion(),a=new Euler()
const point=new Vector3(),start=new Vector3(),end=new Vector3()

function grip(r,t){
 for(let i=0;i<4;i++){
  const u=t+.014*i
  const open=pulse(u,3.24,3.46,3.78,4.25)+pulse(u,7.81,8.037,8.256,8.367)
  r.rot('Tip'+i+'R',1.25*open)
  r.rot('Knuckle'+i+'R',1.19*open)
  r.rot('Finger'+i+'R',.88*pulse(u,3.75,3.89,3.97,4.19))
 }
}

// Swing up across the face. Keep the empty arm extended long enough
// to read the release before drawing back for the separate pommel hit.
export function exPose(r,t,boost){
 const wind=pulse(t,2.85,3.15,3.21,3.61)
 const lift=pulse(t,3.21,3.61,3.84,4.62)
 const punch=pulse(t,5.02,5.605,5.807,6.27)
 const drive=pulse(t,5.18,5.64,5.82,6.21)
 const followThrough=pulse(t,8.39,8.635,8.72,9.12)
 const turn=pulse(t,8,8.37,8.41,8.68)
 if(t>=2.85&&t<3.21)arm(r,'R',ready,follow,wind)
 else if(t>=3.21&&t<3.84)arm(r,'R',follow,reach,lift)
 else if(t>=3.84&&t<4.62)arm(r,'R',empty,reach,lift)
 else if(t>=4.62&&t<7.72)arm(r,'R',empty,fist,punch)
 else if(t>=7.72&&t<8.18)arm(r,'R',empty,receive,ramp(t,7.72,8.04))
 else if(t>=8.18&&t<8.39)arm(r,'R',receive,follow,ramp(t,8.18,8.39))
 else if(t>=8.39&&t<8.72)arm(r,'R',follow,away,followThrough)
 else if(t>=8.72&&t<9.12)arm(r,'R',ready,away,followThrough)
 grip(r,t)
 r.rot('ElbowR',.067*pulse(t,5.57,5.64,5.69,5.79))
 r.n.Unit.rotation.set(.24*wind-.17*lift+.19*drive+.17*turn+.07*followThrough,
   .32*wind-.35*lift+.26*drive+.78*turn-.64*followThrough,
   .15*wind-.16*lift-.19*drive+.11*turn-.22*followThrough,'YXZ')
 r.rot('Head',-.10*lift-.056*drive,-.23*drive-.36*turn+.21*followThrough,0)
 r.move('Unit',-.18*wind+.24*lift-.32*drive,.38*lift-.16*wind+.12*drive,.55*lift+1.25*drive+.47*followThrough)
 r.rot('HipR',-.56*wind-.48*lift-.59*drive-.49*followThrough,0,-.13*drive)
 r.rot('HipL',.25*wind+.18*lift+.31*drive+.21*followThrough,0,.08*lift)
 r.rot('KneeR',.47*wind+.53*lift+.61*drive+.57*followThrough)
 r.rot('KneeL',-.18*lift-.21*drive-.18*followThrough)
 r.rot('FootR',.09*wind-.17*lift-.18*drive)
 r.rot('FootL',.19*lift+.26*drive+.12*followThrough)
 const counter=pulse(t,6.06,6.46,7.44,7.91)
 const recoil=pulse(t,6.55,6.638,6.68,6.865)+pulse(t,7.217,7.307,7.36,7.545)
 boost(r,'L',.93*lift+.96*drive+.63*followThrough+.32*counter+.54*recoil,t)
 boost(r,'R',.74*lift+.85*drive+.56*turn+.28*counter+.47*recoil,t-.016)
 r.sound('thrust',3.21,'JetL','burn',1.32)
 r.sound('thrust',5.22,'JetL','burn',.97)
 r.sound('thrust',6.175,'JetL','burn',1.582)
 r.sound('jet',6.166,'JetL')
 r.sound('thrust',8.15,'JetR','burn',.89)
 r.sound('jet',3.245,'JetL')
 r.sound('slash',3.49,'SwordBase')
 r.sound('jet',5.276,'JetR')
 r.sound('burst',5.567,'GuardR')
 r.sound('slash',8.45,'SwordBase')
 return pulse(t,3.42,3.57,3.64,3.88)+pulse(t,8.43,8.51,8.565,8.69)
}

// The pivot during free flight belongs to the blade's mass, not to the
// handle. Keep the ballistic centre in the model's parent frame so the
// advancing pilot cannot drag the unheld weapon along.
function orbit(r,x,y,z,pitch,yaw,roll,twist,k){
 const {Unit,Torso,Pack,Sword}=r.n
 q.setFromEuler(a.set(pitch,yaw,roll,'YXZ'))
 q.multiply(axisQ.setFromAxisAngle(up,twist))
 axis.set(0,1.42,0).applyQuaternion(q)
 target.set(x,y,z).sub(axis).sub(Unit.position)
 for(const node of [Unit,Torso,Pack]){
  if(node!==Unit)target.sub(node.position)
  axisQ.copy(node.quaternion).invert()
  target.applyQuaternion(axisQ)
  q.premultiply(axisQ)
 }
 Sword.position.lerp(target,k)
 Sword.quaternion.slerp(q,k)
}
const axisQ=new Quaternion(),up=new Vector3(0,1,0)

function impact(r,t){
 const flash=pulse(t,5.553,5.6,5.664,5.806)
 if(!flash)return
 const palm=r.n.PalmFrameR
 palm.localToWorld(point.set(0,-.426,-.1876))
 r.glow(point,flash,'amber',.87)
 r.glow(point,.83*flash,'white',.42)
 for(let i=0;i<12;i++){
  const angle=i*2.39996
  const u=ramp(t,5.56+(i%4)*.023,5.72+(i%4)*.03)
  if(!u||u===1)continue
  axis.set(.74*cos(angle),.74*sin(angle),-.14-.02*i).transformDirection(palm.matrixWorld)
  start.copy(point).addScaledVector(axis,u*u*.49)
  end.copy(point).addScaledVector(axis,.51*u+.16*sin(PI*u))
  r.line(start,end,flash*sin(u*PI),'amber',.014)
 }
}

export function exBlade(r,t){
 if(t<=3.46||t>=8.2)return
 if(t<3.81)r.place('Sword','HandR',1.07*ramp(t,3.46,3.705),.024,.348,0,3.32,0)
 if(t<5.56){
  const spin=ramp(t,3.765,5.21)
  const travel=ramp(t,3.59,5.24)
  orbit(r,-2.34+1.23*travel,4.42+1.48*sin(PI*travel)-3.37*travel,
   1.41+5.77*travel,-.86+(4*PI+PI/2+.86)*spin,-.26,.81*(1-spin),
   3.32+1.6*spin,ramp(t,3.595,3.80))
 }
 if(t>5.19&&t<6.23){
  const distance=1.3*(1-ramp(t,5.23,5.567))+2.49*ramp(t,5.805,6.18)
  r.place('Sword','PalmFrameR',0,-.426,-.6406-distance,-PI/2,0,0,ramp(t,5.19,5.56))
  impact(r,t)
 }
 if(t>5.87){
  const arc=ramp(t,6.09,7.79)
  orbit(r,-1.38-2.83*sin(PI*arc),1.16+1.89*sin(PI*arc)+.33*arc,7.3-4.47*arc,
   PI/2-1.05*arc,-.13,.47*arc,4.91-1.59*arc,ramp(t,5.87,6.17))
  r.place('Sword','HandR',.59*(1-ramp(t,8.09,8.20)),.024,.348,0,3.32,0,ramp(t,7.67,8.035))
 }
}

// The last cut leaves a short luminous arc (source 5182). Reconstruct
// past edge positions from the actual joint chain, never from a queue of
// previously displayed samples. A backwards scrub traces the same path.
const trail=Array.from({length:19},()=>new Vector3())
const blade=new Quaternion().setFromAxisAngle(up,3.32)
const pose=new Float64Array(11),shift=new Vector3()
function edgeAt(t,p,parent){
 const k=ramp(t,8.39,8.635),turn=pulse(t,8,8.37,8.41,8.68)
 for(let j=0;j<pose.length;j++)pose[j]=follow[j]+(away[j]-follow[j])*k
 p.set(0,3.11,-.112).applyQuaternion(blade).add(shift.set(0,.024,.348))
 p.applyQuaternion(q.setFromEuler(a.set(pose[8],pose[9],pose[10],'XYZ')))
 p.y-=.76
 p.applyQuaternion(q.setFromEuler(a.set(pose[5],pose[6],pose[7],'XYZ')))
 p.y-=.79
 p.applyQuaternion(q.setFromEuler(a.set(0,0,pose[4],'XYZ')))
 p.applyQuaternion(q.setFromEuler(a.set(pose[2],pose[3],pose[1],'ZXY')))
 p.add(shift.set(-1.26-pose[0],.63,0))
 p.applyQuaternion(q.setFromEuler(a.set(.17*turn+.07*k,.78*turn-.64*k,.11*turn-.22*k,'YXZ')))
 p.z+=.47*k
 p.applyMatrix4(parent.matrixWorld)
}

export function exAfterglow(r,t){
 const light=pulse(t,8.402,8.487,8.592,8.716)
 if(!light)return
 const parent=r.n.Unit.parent
 r.n.SwordEnd.getWorldPosition(trail[0])
 for(let j=1;j<trail.length;j++){
  const stamp=Math.max(8.39,t-.007*j)
  const fade=1-j/trail.length
  edgeAt(stamp,trail[j],parent)
  r.line(trail[j-1],trail[j],.6*light*fade,'pink',.019+.018*fade)
  if(stamp===8.39)break
 }
}
