import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'
import {pauldron} from './fire-destiny-joints.js'

const {PI,sin}=Math
const anchor=new Vector3(),socket=new Vector3(),offset=new Vector3()
const handFrame=new Quaternion(),turn=new Quaternion(),angles=new Euler()

function carry(r,weight){
 r.move('ArmR',-.06*weight)
 r.rot('ArmR',.818*weight,.166*weight,.011*weight)
}

function lowerHand(r,t){
 const settle=ramp(t,1.03,1.298),open=ramp(t,1.07,1.27)
 r.rot('ElbowR',.73*settle,0,-.032*settle)
 for(let j=0;j<4;j++){
  r.rot('Finger'+j+'R',(.18+.041*j)*open)
  r.rot('Knuckle'+j+'R',(.29+.039*j)*open)
  r.rot('Tip'+j+'R',(.37+.04*j)*open)
 }
 r.rot('ThumbR',.13*open,0,-.09*open)
}

// Take the folded rifle behind the hip before sliding it out of the glove.
// With the upper arm clear of the skirt, the stock can turn under the
// sword and feed into the same rear receiver as the palm shot.
export function stowRifle(r,t,relax=false){
 const {ArmR,HandR,Rifle}=r.n
 const lift=ramp(t,.015,.665),loose=ramp(t,.791,1.103)
 const fold=ramp(t,.11,.39)
 r.rot('HipR',-.249*pulse(t,.16,.56,.96,1.19)-.17*ramp(t,.813,1.1))
 r.rot('Vane3R',0,0,-.9*pulse(t,.31,.67,1.07,1.26))
 r.rot('ArmR',0,0,(-.268-ArmR.rotation.z)*ramp(t,0,.17))
 carry(r,lift)
 r.rot('ElbowR',1.253*lift)
 r.rot('Foregrip',-PI/2*fold)
 r.rot('Scope',0,0,PI/2*fold)
 const close=ramp(t,.871,.987)
 for(let j=0;j<4;j++){
  r.rot('Knuckle'+j+'R',1.18*(ramp(t,.535,.685)-close))
  r.rot('Tip'+j+'R',1.25*(ramp(t,.445,.575)-close))
 }
 r.move('Rifle',.756*ramp(t,.655,.861))
 if(loose){
  // Let the trigger bow clear the fingertips as the wrist rotates away.
  // Hold the rifle in the release frame without changing its parent.
  Rifle.getWorldPosition(anchor)
  Rifle.getWorldQuaternion(turn)
  ArmR.position.x+=.06
  ArmR.rotation.set(0,0,-.268)
  carry(r,1-loose)
  r.rot('ElbowR',(.34-1.253)*loose)
  if(relax)lowerHand(r,t)
  Rifle.position.copy(HandR.worldToLocal(anchor))
  Rifle.quaternion.copy(HandR.getWorldQuaternion(handFrame).invert().multiply(turn))
 }
 pauldron(r,'R',t,0)
 pauldron(r,'L',t,0)
 r.place('Rifle','Torso',-.7,-1.24,-1.29,0,-PI/2,0,ramp(t,.844,1.097))
 // Slide independently of the barrel turn, so the stock does not spin
 // faster as it approaches the receiver.
 if(t>.95){
  const latch=ramp(t,1.151,1.279)
  const y=-1.15+.19*ramp(t,.989,1.19)+.1*latch
  const z=-1.125+.326*ramp(t,1.001,1.192)+.034*latch
  r.n.Torso.localToWorld(anchor.set(-.055,y,z))
  Rifle.position.lerp(HandR.worldToLocal(anchor),ramp(t,.95,1.085))
 }
 r.sound('servo',.11,'Foregrip','hinge',.28)
 r.sound('deploy',.28,'Rifle')
 r.sound('deploy',1.269,'Rifle')
}

// Turn the dorsal insert toward the threat in the model's reference frame.
// Keep the wrist shaft in its sleeve. The glove rolls around the eccentric
// distal ball, with enough travel to pass the lip of the bracer mid-turn.
function wrist(r,side,k){
 if(!k)return
 const left=side==='L'
 const hand=r.n['Hand'+side],palm=r.n['PalmFrame'+side]
 if(left)socket.set(.147,-.213,.070)
 else socket.set(.011,-.077,.105)
 anchor.copy(socket).applyQuaternion(palm.quaternion).add(palm.position)
 hand.getWorldQuaternion(handFrame)
 r.n.Unit.parent.getWorldQuaternion(turn)
 turn.premultiply(handFrame.invert()).multiply(handFrame.copy(r.n['Guard'+side].quaternion).invert())
 palm.quaternion.slerp(turn,k)
 const arc=sin(PI*k)
 if(left){
  angles.set(-.02*k+.593*arc,k+.562*arc,.01*k-.407*arc)
  socket.lerp(offset.set(-.115,-.105,.127),k)
  socket.addScaledVector(offset.set(.073,.0827,-.1408),arc)
 }else{
  angles.set(.695*k,.814*k,-.036*k)
  socket.lerp(offset.set(.021,-.064,.105),k)
  socket.z+=.043*arc
  socket.y+=.047*ramp(k,.69,.97)-.038*arc
 }
 turn.setFromEuler(angles)
 hand.quaternion.multiply(turn)
 palm.quaternion.premultiply(turn.invert())
 palm.position.copy(anchor).sub(socket.applyQuaternion(palm.quaternion))
}

// GuardL and GuardR are the gold fittings on the backs of the gloves.
// The telescoping shield is a separate physical assembly on the left arm.
function field(r,port,time,start,duration,returnRate=0){
 const dt=time-start
 const ignite=pulse(dt,0,.067,.097,.27)
 const power=ramp(dt,.017,.422)-.036*pulse(dt,.393,.46,.48,.62)
 if(ignite)r.glow(r.n[port].getWorldPosition(offset),.84*ignite,'cyan',.72)
 if(power)r.shield(port,power)
 // Guard winds back through the same keys. Both display poses stay lit.
 const rate=returnRate||1,at=(start+.017)/rate
 r.sound('guard',start/rate,port)
 r.sound('field',at,port,'shield',duration-at-(returnRate?at:0))
}

function extend(r,time,lift,reach){
 // Roll on the carrier spindle. Rotating the shield directly toward a
 // point would detach the clamp from the elbow as the arm comes up.
 r.rot('ArmL',-.83*lift,-.01*lift)
 r.rot('ElbowL',.19*reach,-.10*reach,-.84*reach)
 r.rot('Shield',0,0,.15*lift)
 r.move('ShieldTop',0,.34*ramp(time,.67,1.1))
 r.move('ShieldBottom',0,-.34*ramp(time,.76,1.21))
 r.sound('servo',.67,'Shield','hinge',.54)
 r.sound('deploy',.67,'ShieldTop')
 r.sound('deploy',1.2,'ShieldBottom')
}

function pair(r,time,duration){
 const up=ramp(time,1.31,2.15),lock=ramp(time,1.42,2.31)
 r.rot('ArmR',-1.36*up,0,.08*up)
 r.rot('ElbowR',.934*lock,-.08*lock,.13*lock)
 pauldron(r,'R',time,.094*up)
 wrist(r,'R',ramp(time,1.79,2.46))
 // The hand remains the rifle's authored parent. Maintain the same heel
 // detent as the palm shot once the empty arm moves away from the latch.
 r.place('Rifle','Torso',-.055,-.86,-.765,0,-PI/2,0,ramp(time,1.279,1.31))
 field(r,'GuardR',time,2.48,duration)
}

export function shieldAction(r,id,t,duration){
 const both=id==='dualSolidus',physical=id==='shieldLong',guard=id==='guard'
 const rate=guard?1.32:1
 const time=guard?Math.min(t,duration-t)*rate:t
 const lift=ramp(time,.07,.76),reach=ramp(time,.31,1),brace=ramp(time,.12,.83)
 if(both)stowRifle(r,t)
 const yaw=physical?-.48:both?0:-.239
 const roll=physical?.13:.036
 const pitch=physical?.09:.06
 r.rot('Unit',pitch*brace,yaw*brace,roll*brace)
 r.move('Unit',0,-.047*brace,.082*brace-.043*pulse(time,.76,.99,1.02,1.37))
 // Suppress idle pitch while sighting over the rim. Keep the collar inside
 // its ball joint as the shoulder on the shield side rises.
 if(physical)r.move('Head',0,.008*brace,0)
 r.rot('Head',(-.018-r.n.Head.rotation.x)*brace,-.9*yaw*brace,-.44*roll*brace)
 r.rot('HipL',-.12*brace,.07*brace,.08*brace)
 r.rot('KneeL',.14*brace)
 r.rot('HipR',both?-.09*brace:.16*brace,0,-.095*brace)
 r.rot('KneeR',.05*brace)
 r.rot('FootR',.08*brace)
 r.rot('ArmL',0,0,(.268-r.n.ArmL.rotation.z)*lift)
 if(physical)extend(r,time,lift,reach)
 else{
  r.rot('ArmL',(both?-1.109:-1.118)*lift,0,(both?-.042:-.047)*lift)
  r.rot('ElbowL',(both?-.265:-.346)*reach,(both?.096:.060)*reach,(both?-.178:-.039)*reach)
  r.rot('Shield',0,0,-.48*lift-(both?.87:.72)*ramp(time,1.09,1.36))
  wrist(r,'L',ramp(time,.61,1.24))
 }
 pauldron(r,'L',time,.079*lift)
 if(!physical){
  r.sound('deploy',.31/rate,'Shield')
  field(r,'GuardL',time,1.37,duration,guard?rate:0)
  if(guard)r.sound('deploy',duration-1.09/rate,'Shield')
 }
 if(both)pair(r,time,duration)
 else{
  r.rot('ArmR',.12*lift,0,-.21*lift)
  r.rot('ElbowR',.19*lift)
  pauldron(r,'R',time,.025*lift)
 }
}
