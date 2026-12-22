import {pauldron,seat} from './fire-destiny-joints.js'
import {Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

const {PI,sin}=Math
const right=1.5,left=right+40/60
const offset=new Vector3(),rotation=new Quaternion()
const tipPoint=new Vector3(),forward=new Vector3()

function freeHand(r,t){
 const pull=ramp(t,.015,.43),loose=ramp(t,.78,1.13)
 const swing=pull-loose
 r.rot('ArmR',0,0,(-.268-r.n.ArmR.rotation.z)*ramp(t,0,.17))
 r.rot('ArmR',.77*swing,0,-.91*swing)
 r.move('ArmR',-(.069+.058*(1-swing))*swing)
 r.rot('ElbowR',.28*pull+.06*loose)
 // Uncurl the tips first so the trigger bow passes outside all four fingers.
 const off=ramp(t,.515,.636)
 for(let j=0;j<4;j++){
  r.rot('Knuckle'+j+'R',1.18*(ramp(t,.17,.32)-off))
  r.rot('Tip'+j+'R',1.25*(ramp(t,.08,.21)-off))
 }
}

function park(r,t){
 const fold=ramp(t,.11,.39)
 r.move('Rifle',.73*ramp(t,.29,.53),0,0)
 r.rot('Foregrip',-PI/2*fold)
 r.rot('Scope',0,0,PI/2*fold)
 r.rot('Vane3R',0,0,-.9*pulse(t,.31,.67,1.07,1.26))
 // Pass underneath the blade and only then rise into the rear recess.
 r.place('Rifle','Torso',-2.02,-1.18,-.82,0,-PI/2,0,ramp(t,.555,.83))
 const latch=ramp(t,1.151,1.279)
 const y=-1.15+.19*ramp(t,.989,1.19)+.1*latch
 const z=-1.125+.326*ramp(t,1.001,1.192)+.034*latch
 // Keep the rear skirt clear of the compacted sight.
 r.rot('HipR',-.17*ramp(t,.813,1.1))
 r.place('Rifle','Torso',-.055,y,z,0,-PI/2,0,ramp(t,.775,1.02))
 r.sound('deploy',.28,'Rifle')
 r.sound('deploy',1.269,'Rifle')
}

function point(r,side,reach,roll,stroke){
 const hand='Hand'+side
 const parent=r.n[hand]
 r.aim(hand,forward,reach)
 r.rot(hand,0,0,roll*reach)
 const local=rotation.copy(parent.quaternion).invert()
 const palm=r.n['PalmFrame'+side]
 palm.position.add(offset.set(0,-stroke,0).applyQuaternion(local))
 // The left spindle is off centre. Let the glove rotate on that bearing.
 if(side==='L'){
  palm.position.applyQuaternion(parent.quaternion)
  palm.quaternion.premultiply(parent.quaternion)
  parent.quaternion.identity()
 }
}

function wrists(r,t,release,reachR,reachL){
 const openR=pulse(t,.85,1.378,2.49,3.125),openL=pulse(t,.77,1.31,3.08,3.62)
 release(r,'R',openR)
 release(r,'L',openL)
 point(r,'R',reachR,-2.629,.34*pulse(t,.91,1.131,2.718,3.015))
 point(r,'L',reachL,-1.94,.345*ramp(reachL,.09,.64)+.031*openL*(1-reachL))

 // Each shroud has to travel around the rim before the port can turn.
 const bend=sin(PI*openL)
 const touch=sin(PI*reachL)
 r.move('PalmFrameL',-.22*bend+.122*reachL+.057*touch,
  -.064*pulse(openL,.04,.19,.29,.55)-.126*pulse(reachL,0,.194,.265,.517),
  .235*touch-.118*reachL+.026*pulse(reachL,0,.16,.22,.31))
 const arc=pulse(openR,.097,.278,.443,.793)
 r.move('PalmFrameR',.079*arc,.157*arc,
  -.059*pulse(t,.958,1.012,1.021,1.051)+.052*pulse(t,2.77,2.825,2.876,2.931))
 const palmR=r.n.PalmFrameR
 palmR.position.lerp(offset.set(0,.038,.392).applyQuaternion(palmR.quaternion),ramp(openR,.502,.808))
 seat(r,'R',ramp(openR,.40,.66),0,-.038,-.19)
 const palmL=r.n.PalmFrameL
 palmL.position.add(offset.set(-.044*ramp(reachL,.74,.96)-.068*pulse(reachL,.135,.363,.61,.806),0,0).applyQuaternion(palmL.quaternion))
 seat(r,'L',.114*reachL,0,-.028,-.21)
}

function shot(r,t,name,at){
 const f=60*(t-at)
 // Both dark ports are visible before their first blue-white flash.
 const flash=pulse(f,-.91,.5,7,12)
 const shaft=pulse(f,-.82,2.8,19,24)
 if(shaft)r.beam(name,shaft,'cyan',.14+.102*flash,13.2*ramp(f,-1,3),flash)
 if(flash){
  r.glow(r.n[name].getWorldPosition(tipPoint),flash,'white',1.55)
  r.spark?.(name,.82*flash,'cyan',.64+.44*flash)
  r.fire=Math.max(r.fire,flash)
 }
 r.sound('beam',at,name)
}

function firePair(r,t,release){
 const pivot=pulse(t,.91,1.44,1.85,2.15)-pulse(t,1.85,2.15,2.61,3.13)
 const reachR=pulse(t,1.049,1.469,1.864,2.202)
 const reachL=pulse(t,1.79,2.138,2.52,3.079)
 const outL=pulse(t,.645,1.40,1.775,2.139)+pulse(t,2.52,3.079,3.09,3.595)
 const outR=pulse(t,1.83,2.222,2.587,3.12)
 const kickR=pulse(t,right,1.587,1.629,1.819)
 const kickL=pulse(t,left,2.255,2.31,2.491)
 const kick=kickR+kickL
 const hold=pulse(t,.93,1.38,2.64,3.193)
 r.n.Unit.parent.localToWorld(forward.set(0,.31,13))
 r.rot('Unit',.18*hold-.055*kick,.49*pivot,-.161*pivot)
 r.move('Unit',.10*pivot,.05*hold,.29*hold-.095*kick)
 r.rot('Head',-.095*hold,-.41*pivot,.05*pivot)
 r.rot('ArmR',-1.409*reachR+.171*kickR-.038*outR,0,-.09*reachR-.965*outR)
 r.rot('ArmL',-1.41*reachL+.155*kickL-.038*outL,0,.09*reachL+.965*outL)
 r.rot('ElbowR',.95*reachR-.24*kickR+1.14*outR,.08*outR)
 r.rot('ElbowL',-.09*reachL-.21*kickL+.123*outL,-.09*reachL+.62*outL)
 r.move('ArmR',-.041*reachR-(.068+.046*(1-outR))*outR)
 r.move('ArmL',.048*reachL+(.08+.037*(1-outL))*outL)
 r.rot('Shield',0,0,-.53*outL-.46*reachL)

 const kneeL=pulse(t,.81,1.39,1.78,2.34)
 const kneeR=pulse(t,1.63,2.18,2.54,3.118)
 r.rot('HipL',-.31*kneeL+.29*kneeR,-.12*pivot,.23*hold)
 r.rot('HipR',-.07*hold-.51*kneeR,-.09*pivot,-.22*hold)
 r.rot('KneeL',.38*kneeL-.31*kneeR)
 r.rot('KneeR',.12*kneeL+.42*kneeR)
 r.rot('FootL',.32*kneeR-.13*kneeL)
 r.rot('FootR',.29*kneeL-.14*kneeR)
 wrists(r,t,release,reachR,reachL)
 shot(r,t,'PalmaR',right)
 shot(r,t,'PalmaL',left)
 const gain=.32*hold+.54*kick
 if(gain){
  r.jet('JetL',gain*(1+.046*sin(41*t)),'cyan',2.5)
  r.jet('JetR',.87*gain,'blue',2.14)
 }
 r.sound('jet',1.117,'JetL')
}

export function firePalma(r,t,duration,hold,release){
 const time=hold?t:Math.min(t,duration-t)
 freeHand(r,time)
 if(!hold)firePair(r,t,release)
 pauldron(r,'L',time,0)
 pauldron(r,'R',time,0)
 park(r,time)
 if(!hold){
  r.sound('deploy',duration-1.269,'Rifle')
  r.sound('deploy',duration-.28,'Rifle')
 }
}
