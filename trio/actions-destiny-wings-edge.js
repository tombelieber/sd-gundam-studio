import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse,clamp} from '../wing/score.js'
import {firePalma} from './fire-destiny-palma.js'
import {seat} from './fire-destiny-joints.js'

const {PI,sin,cos}=Math
const half=PI/2,angle=Math.atan2(.66,1.06)
const sides=['L','R']
const links=[-.049,.164,.26,.437]
const to=new Quaternion(),turn=new Quaternion(),orientation=new Quaternion(),local=new Quaternion()
const euler=new Euler(),axis=new Vector3(0,0,1),grip=new Vector3(),target=new Vector3()
const p=new Vector3(),q=new Vector3()

// The four curled pads sit against the tapered lower rail. The index and
// little fingertips cannot share a stop, and the thumb closes last.
function fingers(r,side,open,close){
 for(let i=0;i<4;i++){
  const key=i+side
  r.rot('Finger'+key,.34*open+.48*(open-close))
  r.rot('Knuckle'+key,.58*open+.48*(open-close))
  r.rot('Tip'+key,links[i]*close+.93*(open-close))
 }
 r.rot('Thumb'+side,.445*close-.091*(open-close))
}

function body(r,t,time,saber,boost){
 const draw=ramp(time,1.23,2.11)
 const lift=ramp(time,1.37,2.19)
 const load=pulse(t,1.61,2.28,2.365,2.63)
 const lean=saber?pulse(t,2.47,2.951,3.04,3.371):pulse(t,2.253,2.554,2.612,3.029)
 const recover=saber?pulse(t,3.008,3.338,3.535,4.022):pulse(t,3.31,3.844,3.973,4.249)
 const wind=saber?pulse(t,2.311,2.683,2.766,3.083):0
 const twist=.218*load+.381*wind-(saber?.484:.305)*lean+.14*recover
 const recoil=.084*load-.122*lean+.063*recover
 r.rot('Unit',.075*lift+.177*lean-.107*recover,twist,-.139*load+.112*lean+.18*recover)
 r.move('Unit',.066*draw-.237*lean+.167*recover,.11*lift-recoil,.132*draw+.419*lean-.148*recover)
 const nod=-.018*draw-.109*lean+.039*recover
 const liftHead=ramp(-nod,.032,.141)
 r.rot('Head',nod,-.63*twist,.051*load-.042*recover)
 r.move('Head',0,.092*liftHead,.011*liftHead)
 r.rot('HipL',-.23*draw-.297*load+.546*lean-.172*recover,0,.212*lift)
 r.rot('KneeL',.337*load+.143*recover-.163*lean)
 r.rot('HipR',-.117*draw-.477*lean-.338*recover,0,-.348*lift)
 r.rot('KneeR',.237*draw+.402*lean-.13*recover)
 r.rot('FootL',.188*load-.215*lean)
 r.rot('FootR',.317*lift+.131*recover)
 boost(r,'L',.28*lift+.53*lean,t)
 boost(r,'R',.19*draw+.34*load+.47*recover,t)
 r.sound('jet',1.59,'JetL')
}

function arms(r,side,s,t,time,saber){
 const left=side==='L'
 const reach=ramp(time,left?1.12:1.279,left?1.955:2.009)
 const coil=saber?0:pulse(t,1.998,2.242,2.409,2.532)
 const high=saber?pulse(t,2.26,2.731,2.804,3.17):0
 const cast=saber?pulse(t,2.621,3.152,3.34,3.96):pulse(t,2.417,2.683,2.788,3.55)
 const catchArm=saber?0:pulse(t,3.11,3.749,3.973,4.28)
 const fling=cast+catchArm*.71
 const arm=r.n['Arm'+side],elbow=r.n['Elbow'+side],plate=r.n['Shoulder'+side]
 const hand=r.n['Hand'+side],palm=r.n['PalmFrame'+side]
 if(!reach)return
 arm.position.x+=s*(.063*reach+.071*fling)
 plate.position.x=arm.position.x
 arm.position.z+=.104*(reach-fling)
 plate.position.z=arm.position.z
 const pitch=left?-1.15+.22*cast-.19*high-.034*coil:-1.035-.26*cast+.26*high-.015*coil
 const yaw=left?-.203+.528*fling+.26*high:.118-.684*fling-.345*high
 arm.quaternion.slerp(to.setFromEuler(euler.set(pitch,yaw-s*.043*coil,s*(.088+.358*fling+.72*sin(PI*reach)+.22*high),'YXZ')),reach)
 const bend=left?-.397-.18*cast-.48*high:-.235-.14*catchArm-.27*high
 const cross=left?-.818+1.11*fling+.91*high:.785-1.046*fling-1.14*high
 // The plate rides on a trunnion and is offset from the underlying arm.
 plate.quaternion.copy(arm.quaternion)
 r.rot('Shoulder'+side,0,0,-s*.23)
 elbow.quaternion.slerp(to.setFromEuler(euler.set(bend,0,cross-s*.024*coil)),reach)
 const roll=left?3.31-1.48*cast+.327*high+.124*coil:-2.84+1.34*cast+.42*high-.064*coil-(saber?.337*pulse(t,3.58,3.789,3.937,4.02):0)
 if(left){
  r.rot('Shield',0,0,-1.385*reach-.398*pulse(time,1.36,1.482,1.58,1.67))
  turn.setFromEuler(euler.set(half*reach,0,0))
  palm.quaternion.premultiply(turn)
  palm.position.applyQuaternion(turn)
  palm.position.y-=.33*reach+.014*sin(PI*reach)
  palm.position.z+=.262*reach
  hand.rotation.y=roll*reach
  seat(r,side,ramp(reach,.06,.61),.084,-.114,.062)
  // The centre of the eccentric left wrist clevis stays inside its seat.
  p.set(.094,-.014,-.085).multiplyScalar(.64+.149*ramp(reach,.30,.77))
  hand.position.add(p).sub(q.copy(p).applyQuaternion(hand.quaternion))
 }else{
  hand.quaternion.premultiply(to.setFromEuler(euler.set(0,roll*reach,0)))
 }
 // The wrists turn the two live edges across the centreline at different
 // depths, then uncoil before the latches clear the shield.
 const clearFin=left&&saber?pulse(t,2.696,2.816,2.923,3.066):0
 if(coil||clearFin){
  hand.parent.getWorldQuaternion(local)
  q.copy(axis).transformDirection(r.n.Unit.parent.matrixWorld).applyQuaternion(local.invert())
  turn.setFromAxisAngle(q,(left?.83:-.529)*coil-.421*clearFin)
  if(clearFin){
   p.set(.094,-.014,-.085).multiplyScalar(.789).applyQuaternion(hand.quaternion)
   hand.position.add(p).sub(p.applyQuaternion(turn))
  }
  hand.quaternion.premultiply(turn)
 }
 const open=ramp(time,1.339,1.861)
 const loose=saber?0:pulse(t,2.339,2.48,3.992,4.149)
 fingers(r,side,open,ramp(time,2.069,2.235)*(1-loose))
}

// The crossed forearms cannot span both shoulder racks. Let the two latches
// travel on their authored extraction rails first, then guide each free hilt
// around the cowl into the opposite hand.
function transfer(r,side,s,time,boom){
 const left=side==='L',delay=left?0:.033
 const u=time-delay
 const latch=ramp(u,1.18,1.425)
 boom.position.x-=s*.72*latch
 boom.position.y+=.51*latch
 if(u<=1.425)return
 const palm=r.n['PalmFrame'+side]
 const k=ramp(u,1.425,1.941)
 const gap=.754*(1-ramp(u,1.926,2.034))
 palm.localToWorld(target.set(0,-.312,.224+gap))
 boom.parent.worldToLocal(target)
 palm.getWorldQuaternion(orientation)
 orientation.multiply(turn.setFromEuler(euler.set(-half,0,s*angle+PI)))
 boom.parent.getWorldQuaternion(local)
 orientation.premultiply(local.invert())
 grip.set(-s*.64,.222,0)
 p.copy(grip).applyQuaternion(boom.quaternion).add(boom.position)
 q.set(-s*2.69,left?1.65:-.418,4.55)
 r.n.Torso.localToWorld(q)
 boom.parent.worldToLocal(q)
 p.lerp(q,k).lerp(q.lerp(target,k),k)
 // Let the opposite wrist pass the rail normal before turning the hilt.
 // Starting both rotations together would flip its shortest arc.
 boom.quaternion.slerp(orientation,left?k:ramp(u,1.55,1.941))
 boom.position.copy(p).sub(grip.applyQuaternion(boom.quaternion))
}

// Launch and return are resolved in the model's inertial frame. The middle
// of the flight must be independent of the moving arm and pitching torso.
function fly(r,s,t,boom){
 const left=s>0
 const end=left?3.918:3.958
 const u=clamp((t-2.48)/(end-2.48))
 if(!u||u===1)return 0
 const k=pulse(u,.029,.129,.826,.939)
 const phase=clamp((u-.043)/.902)
 const spin=s*PI*10*phase*phase*(3-2*phase)
 grip.set(-s*.64,.222,0)
 const gate=pulse(u,0,.069,.921,1)
 r.n[s>0?'PalmFrameL':'PalmFrameR'].localToWorld(p.set(0,-.312,.224+.883*gate))
 boom.parent.worldToLocal(p)
 const x=left?3.48*sin(PI*u)+.618+1.204*pulse(u,.017,.119,.157,.49)+1.91*ramp(u,.64,.94): -3.197*sin(PI*u)-.61-1.251*pulse(u,.023,.127,.15,.46)
 const y=left?1.647-2.29*sin(PI*u)-.243*sin(2*PI*u)-.728*pulse(u,.034,.138,.181,.44):.38+.539*sin(PI*u)-.22*sin(2*PI*u)
 const z=left?2.5+3.107*sin(PI*u)+.885*sin(2*PI*u):2.28+2.79*sin(PI*u)+.534*sin(2*PI*u)
 target.set(x,y,z)
 const base=r.n.Unit.parent
 base.localToWorld(target)
 boom.parent.worldToLocal(target)
 base.getWorldQuaternion(orientation)
 orientation.multiply(turn.setFromEuler(euler.set(half+(left?.461:.368)+.2*cos(PI*u),0,s*angle+PI)))
 boom.parent.getWorldQuaternion(local)
 orientation.premultiply(local.invert())
 boom.quaternion.slerp(orientation,k).multiply(turn.setFromAxisAngle(axis,spin))
 boom.position.copy(p.lerp(target,k)).sub(grip.applyQuaternion(boom.quaternion))
 return k
}

const rootR=new Vector3(),endR=new Vector3(),rootL=new Vector3(),endL=new Vector3()

// Always register to the bore. A Studio edit can turn the shoulder, wrist,
// hilt or emitter between sampling the clip and drawing the optical pass.
export function expose(r,s,t,ignite,sweep,saber,draw,emit=true){
 const side=s>0?'R':'L'
 const tip=r.n['BoomTip'+side]
 const length=(saber?2.746:.846)*ignite
 const root=s>0?rootR:rootL,end=s>0?endR:endL
 tip.localToWorld(end.set(0,0,length))
 if(emit){
  tip.localToWorld(root.set(0,0,0))
  r.line(root,end,ignite,'pink',.089)
  r.glow(root,.41*ignite,'pink',.49)
 }
 if(!sweep||!draw)return
 const boom=r.n['Boom'+side]
 boom.localToWorld(grip.set(-s*.64,.222,0))
 draw(s,t,boom,grip,end,sweep)
}

export function flashEdge(r,id,t,duration,{boost,release}){
 const saber=id==='flashSaber'
 r.destinyLight?.sweep.clear()
 const time=Math.min(t,duration-t)
 firePalma(r,time,duration,true,release)
 body(r,t,time,saber,boost)
 arms(r,'L',1,t,time,saber)
 arms(r,'R',-1,t,time,saber)
 if(time>=1.279)r.place('Rifle','Torso',-.055,-.86,-.765,0,-half,0)
 for(const side of sides){
  const s=side==='L'?1:-1,other=s>0?'R':'L'
  const boom=r.n['Boom'+other]
  transfer(r,side,s,time,boom)
  const sweep=saber?0:fly(r,s,t,boom)
  const ignite=saber?ramp(time,2.271,2.512):pulse(t,2.365,2.425,3.76,3.893)
  if(!ignite)continue
  if(r.destinyLight)r.destinyLight.sweep.queue(s,ignite,sweep,saber)
  else expose(r,s,t,ignite,sweep,saber)
 }
 const at=saber?2.271:2.365,end=saber?duration-at:3.893
 r.sound('field',at,'BoomTipR','blade',end-at)
 r.sound('deploy',1.186,'BoomR')
 r.sound('deploy',2.133,'HandR')
 r.sound('slash',saber?2.704:2.461,'BoomTipR')
 r.sound('slash',saber?3.05:3.577,'BoomTipL')
 r.sound('deploy',saber?3.91:4.071,'HandL')
 r.sound('deploy',duration-1.269,'Rifle')
 r.sound('deploy',duration-.28,'Rifle')
}
