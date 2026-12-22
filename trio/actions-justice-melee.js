// Studio clocks are absolute, including the shorter EX cuts. The occupied
// right arm, shared wing hinges and flight thrust belong to the EX score.
import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {edge} from './actions-justice-melee-edge.js'

const sides=['L','R']
const axes=new Euler(),pose=new Quaternion(),shoulder=new Quaternion()
const forward=new Vector3(),normal=new Vector3(),goal=new Vector3(),point=new Vector3()
const a=new Vector3(),b=new Vector3(),control=new Vector3()
const clock={offset:0,scale:1,ex:false}

function tilt(r,name,k,x,y,z,order='XYZ'){
 r.n[name].quaternion.slerp(pose.setFromEuler(axes.set(x,y,z,order)),k)
}

// Rotate the shell about the same axle as the humerus. The idle splay
// belongs to the arm only and must not be inherited by the armour.
function lift(r,s,k,pitch,roll,yaw=0){
 const cap=r.n['Shoulder'+s]
 const flare=(s==='L'?1:-1)*13*Math.PI/180
 tilt(r,'Arm'+s,k,pitch,0,flare+roll)
 shoulder.setFromEuler(axes.set(pitch,0,roll))
 cap.quaternion.slerp(shoulder,k)
 r.rot('Arm'+s,0,k*yaw)
}

// EEQ8 lifts clear of the red guides first. Hold the tooth at a point in
// the model's parent frame while the elbow and shield load the line.
function stinger(r,t,d,hold,tools,{offset,scale,ex}){
 const hit=ex?1.82:1.42
 const ready=ramp(t,.03,.63)*(hold?1:1-ramp(t,2.96,3.62))
 const rise=ramp(t,.61,.79)*(hold?1:1-ramp(t,2.84,3.04))
 const travel=ramp(t,.74,hit)*(hold?1:1-ramp(t,2.38,2.90))
 const spread=ramp(t,.81,1.12)*(hold?1:1-ramp(t,2.50,2.78))
 const bite=hold?0:pulse(t,hit-.03,hit+.11,2.26,2.53)
 const heave=hold?0:pulse(t,hit+.08,2.23,2.35,2.84)
 const spark=hold?0:pulse(t,hit-.065,hit,hit+.045,hit+.19)
 const reel=hold?0:pulse(t,2.38,2.55,2.72,2.98)
 const recoil=pulse(t,.71,.81,.86,1.19)
 r.rot('Unit',.08*ready-.14*heave,-.40*ready+.19*heave,.06*recoil-.085*heave)
 r.rot('Torso',-.02*heave,-.07*ready+.11*heave,0)
 r.move('Head',0,.055*ready,0)
 r.rot('Head',-.018*ready+.047*heave,.14*ready-.093*heave,0)
 if(!ex){
  r.move('Unit',-.12*heave,.087*ready+.058*recoil,.37*heave-.13*recoil)
  tools.wings(r,ramp(ready,0,.97)*.89)
  lift(r,'R',ready,.36-.39*heave,-.27)
  r.rot('ElbowR',-.10*ready-.21*heave)
  for(let i=0;i<2;i++){
   const power=(.21*ready+.33*heave+.28*reel)*(i?.84:1)
   r.jet('Jet'+sides[i],power,'blue',1.25+power)
  }
 }
 tilt(r,'HipR',ready,-.16-.22*heave,-.037,-.195,'ZXY')
 r.rot('KneeR',.094*ready+.13*heave)
 r.rot('HipL',.21*ready-.12*recoil)
 r.rot('KneeL',-.09*ready+.11*heave)
 lift(r,'L',ready,-1.13+.13*recoil+.39*heave,.06+.17*heave)
 // Track the cable under tension so the outside strands stay between
 // the cheeks while the upper arm pulls the reel across the chest.
 r.rot('Shield',0,0,-.276*heave)
 r.rot('ElbowL',-.036*ready-.055*heave,.052*ready)
 tools.fingers(r,'L',.36*rise*(1-bite))
 r.move('Grapple',0,-.14*ramp(rise,0,.43)-.18*rise,.32*ramp(rise,.22,1))
 r.rot('Grapple',-.23*rise)
 for(let i=0;i<2;i++)r.rot('Jaw'+sides[i],0,(i?-1:1)*.57*spread*(1-bite))

 if(rise>0){
  const n=r.n,tool=n.Grapple
  n.CableBase.getWorldPosition(a)
  n.Unit.parent.localToWorld(goal.set(1.35,.92,7.31))
  tool.position.lerp(n.Shield.worldToLocal(point.copy(goal)),travel)
  // Preserve the roll inherited from the actual launch channel.
  const axis=forward.copy(goal).sub(a).normalize()
  const tip=point.copy(axis).applyQuaternion(n.Shield.getWorldQuaternion(pose).invert())
  control.set(0,0,1).applyQuaternion(tool.quaternion)
  pose.setFromUnitVectors(control,tip)
  tool.quaternion.premultiply(shoulder.identity().slerp(pose,travel))
  n.GrappleTail.getWorldPosition(b)
  const whip=4*travel*(1-travel)
  // The guide is a U opening towards shield -Y. Feed through its
  // mouth before curling away, then pull the slack out at the bite.
  const feed=rise*(1-travel)
  normal.set(.54*whip,-.46*whip-.135*feed,.11*whip+.19*travel*(1-bite))
  normal.add(n.CableBase.position).applyMatrix4(n.Shield.matrixWorld).sub(a)
  control.lerpVectors(a,b,.5).add(normal)
  r.cable(a,control,b,ramp(rise,0,.29))
  if(spark>0){
   n.GrappleTip.getWorldPosition(point)
   r.glow(point,spark,'cyan',1.04)
   r.spark?.('GrappleTip',spark,'blue',.36)
  }
  r.glow(a,.71*recoil+.22*reel,'cyan',.71)
 }
 r.sound('deploy',offset+.61*scale,'CableBase')
 r.sound('servo',offset+.61*scale,'CableBase','cable',(hit-.61)*scale)
 if(!ex)r.sound('thrust',.07,'Pack','cruise',d-(hold?.07:.16))
 if(!hold){
  r.sound('gun',offset+hit*scale,'GrappleTip')
  r.sound('deploy',offset+2.38*scale,'CableBase')
  r.sound('servo',offset+2.38*scale,'CableBase','cable',.66*scale)
 }
}

export function shin(r,s,lit,surge=0){
 if(lit<=.001)return
 r.n['Shin'+s].getWorldPosition(a)
 r.n['Toe'+s].getWorldPosition(b)
 b.lerpVectors(a,b,lit)
 r.line(a,b,lit,'pink',.106+.032*surge)
 r.glow(a,.54*lit+.28*surge,'pink',.54)
 r.glow(b,.58*lit+.38*surge,'pink',.47)
}

// The right knee chambers before the heel swings through. Turn the hips
// under the torso, strike across the sightline, then brake with a bent knee.
function griffon(r,t,d,q,hold,tools,{offset,scale,ex}){
 const open=ramp(q,.06,.77),set=ramp(q,.52,1.02)
 const time=hold?1.32*t:t
 const chamber=pulse(time,.66,1.22,1.38,1.95)
 const drive=hold?ramp(time,1.17,1.73):pulse(t,1.17,1.69,2.15,2.68)
 const flick=hold?ramp(time,1.55,2.02):pulse(t,1.55,2.02,2.51,2.97)
 const roll=hold?ramp(time,1.31,2.16):pulse(t,1.31,2.16,2.37,3.37)
 const stop=hold?0:pulse(t,2.43,2.87,2.94,3.47)
 const hit=hold?0:pulse(t,1.99,2.065,2.12,2.28)
 const trail=hold?0:pulse(t,2.08,2.55,2.64,3.27)
 const light=ramp(q,.75,.93)
 const toeOff=hold?0:pulse(t,1.05,1.35,1.51,1.89)
 r.rot('Unit',0,0,.13*chamber-.33*roll+.095*stop)
 r.rot('Unit',0,.48*chamber-.94*roll-.29*trail+.14*stop)
 r.rot('Unit',.24*chamber-.31*flick+.085*stop)
 r.rot('Torso',.012*chamber-.011*flick,-.042*chamber+.098*roll-.027*trail,.005*roll)
 r.move('Head',0,.072*set+.036*roll,0)
 r.rot('Head',-.042*chamber+.028*flick,-.12*chamber+.34*roll+.036*trail,.021*roll)
 if(!ex){
  r.move('Unit',.21*chamber-.58*roll-.16*trail,.18*chamber+.39*drive-.14*stop,
   -.23*chamber+.68*drive+.17*trail-.09*stop)
  tools.wings(r,open,hold?0:light*drive)
  if(!hold)tools.store(r,q)
  lift(r,'R',ramp(q,.79,1.11),.43*chamber+.39*roll,-.31-.26*drive)
  r.rot('ElbowR',-.14*chamber*ramp(q,.68,.79)-.18*drive)
  for(let i=0;i<2;i++){
   const s=sides[i]
   const power=hold?0:.17*ramp(q,.87,1.02)+(.57+(i?-.11:.11))*drive+.19*toeOff+.39*stop*ramp(q,.87,1.08)
   r.jet('Jet'+s,power,'blue',1.29+1.33*power)
   const kick=hold?0:i?.42*toeOff+.56*stop:.31*toeOff+.57*drive+.23*stop
   for(const sole of r.soles[s])r.jet(sole,kick,'cyan',.62+.70*kick)
  }
 }
 lift(r,'L',set,.14-.43*chamber+.18*flick,.13+.36*drive)
 r.rot('ElbowL',-.12*set-.16*chamber)
 tools.fingers(r,'L',.36*drive+.13*stop)
 tilt(r,'HipL',set,-.17-.22*chamber+.16*drive,.042,.21,'ZXY')
 tilt(r,'KneeL',set,.39+.23*chamber+.13*drive,0,0)
 tilt(r,'FootL',set,.026+.071*drive,0,-.09)
 tilt(r,'HipR',set,-.54-.33*chamber-.60*flick-.22*stop,-.042,-.18,'ZXY')
 tilt(r,'KneeR',set,.42+.27*chamber-.32*flick+.21*stop,0,0)
 tilt(r,'FootR',set,.068-.08*chamber+.095*flick,0,.086)
 const clear=ramp(.33*chamber+.60*flick+.22*stop,.21,.54)
 r.rot('SkirtR',-.285*clear)
 r.move('SkirtR',0,0,.127*clear)
 r.rot('HipR',0,.045*flick)
 r.rot('KneeR',0,.24*flick)
 shin(r,'R',light,hit)
 shin(r,'L',ramp(q,.82,.99),.38*hit)
 if(hit>0&&!ex){
  r.n.ToeR.getWorldPosition(point)
  r.glow(point,hit,'amber',1.47)
  r.spark?.('ToeR',hit,'gold',.61)
 }
 r.sound('deploy',offset+.21*scale,'WingL')
 r.sound('slash',offset+.75*scale,'ShinR')
 r.sound('field',offset+.75*scale,'ShinR','blade',(d-(hold?.75:1.5))*scale)
 if(!hold&&!ex){
  r.sound('field',1.17,'WingRootL','blade',1.51)
  r.sound('thrust',.87,'Pack','cruise',d-1.74)
 }
 if(!hold){
  if(!ex)r.sound('jet',offset+1.12*scale,'Pack')
  r.sound('slash',offset+1.85*scale,'ToeR')
 }
}

export function melee(r,id,t,d,hold,tools,timing=clock){
 const q=hold?t:Math.min(t,d-t)
 if(id==='edge'||id==='edgeheld')return edge(r,t,d,hold,tools,timing)
 if(id==='clawout'||id==='grapple')stinger(r,t,d,hold,tools,timing)
 else griffon(r,t,d,q,hold,tools,timing)
}
