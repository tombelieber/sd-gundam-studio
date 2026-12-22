import {pass,passBlade} from './actions-destiny-sword-pass.js'
import {exPose,exBlade,exAfterglow} from './actions-destiny-sword-ex.js'
import {palms,applyPalms} from './actions-destiny-sword-palma.js'
import {arm,brace,ready,raised,empty,primary} from './actions-destiny-sword-joints.js'
import {Vector3} from 'three'
import {firePalma} from './fire-destiny-palma.js'
import {ramp,pulse} from '../wing/score.js'

const {PI,sin}=Math
const edge=new Vector3(),base=new Vector3()
const hiltAngle=3.32

// The distal links have to rotate clear of the handle before the proximal
// pair will fit between the blade and the offset knuckle bow.
function fingers(r,t){
 for(let i=0;i<4;i++){
  const u=t+.016*i
  r.rot('Knuckle'+i+'R',1.19*pulse(u,1.44,1.72,2.16,2.29))
  r.rot('Tip'+i+'R',1.25*pulse(u,1.39,1.64,2.19,2.34))
 }
}

function shoulder(r,t){
 const lift=ramp(t,1.28,1.89),lock=ramp(t,2.21,2.85)
 if(t>1.28){
  if(lock>0)arm(r,'R',raised,ready,lock)
  else arm(r,'R',empty,raised,lift)
 }
 fingers(r,t)
}

function withdraw(r,t){
 const slide=2.37*ramp(t,1.125,1.697)
 const guide=.043*ramp(t,1.102,1.189)+.05*ramp(slide,.06,.26)-.093*ramp(slide,.37,.67)
 const turn=ramp(t,1.615,1.94),roll=ramp(slide,1.83,2.37)
 const approach=1-ramp(t,2.01,2.112)
 r.move('Sword',-1.025*roll,slide,guide+1.87*turn+.38*pulse(t,1.516,1.70,1.76,1.871))
 r.rot('Sword',-1.75*turn)
 r.place('Sword','HandR',.535*approach,.024,.348,0,hiltAngle,0,ramp(t,1.732,1.987))
 const breakSeal=ramp(t,1.72,1.955)
 const fold=.135*breakSeal+.865*ramp(t,2.22,2.698)
 r.rot('SwordFold',PI*fold)
 const lock=PI/2*ramp(fold,.72,.99)
 r.rot('SwordGuardFront',lock)
 r.rot('SwordGuardRear',-lock)
}

function lightEdge(r,k,flash){
 if(!k)return
 r.n.SwordBase.getWorldPosition(base)
 r.n.SwordEnd.getWorldPosition(edge)
 edge.lerp(base,1-k)
 r.line(base,edge,k,'pink',.091+.042*flash)
 r.glow(edge,.39*k+.45*flash,'pink',.55)
}

function blast(r,t,boost){
 const braceIn=pulse(t,2.86,3.41,4.63,4.94)
 const coil=pulse(t,2.80,3.36,3.56,3.92)
 const drive=pulse(t,3.37,3.96,4.15,4.82)
 const brake=pulse(t,4.12,4.51,4.61,4.946)
 const chase=pulse(t,3.53,4.10,4.24,4.96)
 brace(r,t,4.25)
 r.rot('Head',-.08*braceIn,-.45*braceIn,.11*braceIn)
 r.n.Unit.rotation.set(.10*coil+.727*drive-.16*brake,
  .24*coil+.61*drive+.25*brake,-.19*coil-.96*drive-.15*brake,'YXZ')
 r.move('Unit',-.21*coil+.21*chase,.16*coil+.33*chase+.15*brake,
  -.59*coil+1.41*chase)
 r.rot('HipR',-.63*coil+.01*drive-.71*brake,0,-.17*braceIn)
 r.rot('HipL',.22*coil+.35*drive+.20*brake,0,.14*braceIn-.16*brake)
 r.rot('KneeR',.52*coil+.872*drive+.66*brake-.058*pulse(t,4.125,4.208,4.346,4.451))
 r.rot('KneeL',-.22*coil+.75*drive+.07*brake)
 r.rot('FootR',-.19*coil+.16*drive-.19*brake)
 r.rot('FootL',.18*coil+.19*drive+.09*brake)
 boost(r,'L',.23*coil+1.41*pulse(t,3.52,3.84,4.07,4.34),t)
 boost(r,'R',.17*coil+1.26*pulse(t,3.58,3.89,4.09,4.198)+.31*brake*ramp(t,4.328,4.51),t-.014)
 r.sound('thrust',3.52,'JetL','burn',.82)
 r.sound('jet',3.53,'JetL')
 r.sound('slash',3.85,'SwordBase')
}

// In the first shot the weapon is still above and behind the pilot. The
// shoulder rolls through, then the pilot reverses and levels the point.
const drawnBack=[0.05382,0.1993,-1.58358,0.08252,0.00543,-0.88548,-0.04985,-0.5259,1.15681,-0.11073,0.94522]
const follow=[.063,-.16,-1.03,-.03,.1, -.38,-.12,.4, 2.33,.85,.79]
const block=[.041,.28,-.98,.01,0, -.34,-.04,.13, .15,.11,-.08]
function sweep(r,t,boost){
 const up=pulse(t,2.85,3.08,3.17,3.53)
 const through=pulse(t,3.17,3.53,3.69,4.13)
 const level=pulse(t,3.69,4.13,4.25,4.77)
 const peel=pulse(t,4.22,4.59,4.66,4.949)
 const sprint=pulse(t,2.86,3.04,3.36,3.79)
 const thrust=pulse(t,3.87,4.16,4.23,4.65)
 const travel=pulse(t,3.11,3.59,4.19,4.922)
 const engage=pulse(t,2.85,3.14,4.31,4.92)
 const impact=pulse(t,3.36,3.45,3.50,3.6)+pulse(t,4.106,4.16,4.21,4.32)
 if(t>=2.85&&t<3.17)arm(r,'R',ready,drawnBack,up)
 else if(t>=3.17&&t<3.69)arm(r,'R',drawnBack,follow,through)
 else if(t>=3.69&&t<4.25)arm(r,'R',follow,primary,level)
 else if(t>=4.25&&t<4.77)arm(r,'R',ready,primary,level)
 if(engage){
  arm(r,'L',block,block,0,engage)
  r.rot('Shield',0,0,-.38*engage)
 }
 const turn=-.49*up+.91*through+.65*level+.15*peel
 r.n.Unit.rotation.set(.41*sprint+.17*through+.28*level-.16*peel,
  turn,-.05*sprint+.18*through-.58*level+.21*peel,'YXZ')
 r.rot('Head',-.114*engage,-.51*turn,.076*level-.09*through)
 r.move('Unit',-.24*sprint+.33*through+.1*peel,.21*sprint-.17*through+.11*thrust+.49*peel,
  -.36*up+.84*travel-.36*through+.83*thrust)
 r.rot('HipR',-.47*up-.61*through-.58*peel,0,-.11*engage)
 r.rot('HipL',.21*sprint+.17*through+.31*level-.49*peel,0,.08*engage)
 r.rot('KneeR',.49*up+.67*through+.32*level+.47*peel)
 r.rot('KneeL',-.13*sprint-.19*through-.24*level+.42*peel)
 r.rot('FootR',.11*sprint-.14*through+.23*level)
 r.rot('FootL',.27*sprint+.16*through+.29*level-.19*peel)
 boost(r,'L',sprint+.26*through+.90*thrust+.33*peel,t)
 boost(r,'R',.77*sprint+.96*thrust+.33*peel,t-.017)
 r.sound('thrust',2.91,'JetL','burn',.86)
 r.sound('thrust',3.88,'JetR','burn',.75)
 r.sound('jet',2.936,'JetL')
 r.sound('slash',3.38,'SwordBase')
 r.sound('jet',3.934,'JetR')
 r.sound('slash',4.092,'SwordBase')
 return impact
}

export function swordAction(r,id,t,duration,{boost,release}){
 const hold=id==='sword'
 const time=hold?t:Math.min(t,duration-t)
 const ex=id==='arondightEX'
 const combo=id==='palmaSword'
 const layer=ex?palms(r,t,6.55,true,release):combo?palms(r,t,4.95,false,release):null
 firePalma(r,time,duration,true,release)
 r.rot('Head',.21*pulse(time,.87,1.21,1.69,2.15),0,-.13*pulse(time,1.35,1.66,2.24,2.68))
 shoulder(r,time)
 let flash=pulse(time,2.72,2.795,2.815,2.93)
 if(id==='blast'){blast(r,t,boost);flash+=pulse(t,3.87,3.97,4.09,4.24)}
 if(id==='arondight')flash+=sweep(r,t,boost)
 if(ex)flash+=exPose(r,t,boost)
 if(combo)pass(r,t,time,boost,duration)
 applyPalms(r,layer)
 const lift=Math.max(ramp(-r.n.Head.rotation.x,.02,.114),ramp(Math.abs(r.n.Head.rotation.y),.1,.37))
 r.move('Head',0,.096*lift+.016*Math.abs(r.n.Head.rotation.z),.024*lift)
 if(time>1.28)r.place('Rifle','Torso',-.055,-.86,-.765,0,-PI/2,0)
 withdraw(r,time)
 if(ex)exBlade(r,t)
 if(combo)passBlade(r,time)
 lightEdge(r,ramp(time,2.707,2.842),flash)
 if(ex)exAfterglow(r,t)
 r.sound('servo',1.72,'SwordFold','hinge',.235)
 r.sound('servo',2.22,'SwordFold','hinge',.478)
 r.sound('field',2.707,'SwordBase','blade',duration-(hold?2.707:5.414))
 r.sound('deploy',1.176,'Sword')
 r.sound('deploy',2.156,'HandR')
 r.sound('deploy',2.693,'SwordFold')
 if(!hold){
   r.sound('servo',duration-2.698,'SwordFold','hinge',.478)
   r.sound('servo',duration-1.955,'SwordFold','hinge',.235)
   r.sound('deploy',duration-2.698,'SwordFold')
   r.sound('deploy',duration-1.169,'Sword')
   r.sound('deploy',duration-1.269,'Rifle')
   r.sound('deploy',duration-.28,'Rifle')
 }
}
