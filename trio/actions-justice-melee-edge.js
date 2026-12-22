// X19A Shining Edge. The launcher is a moving shield, the grip is one
// of the two long rails, and the emitter stays clear of the fingers.
import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {sweepTrail} from './actions-destiny-wings-trail.js'

const {PI,sin}=Math
const angles=new Euler(),target=new Quaternion()
const a=new Vector3(),b=new Vector3()
const rail=new Vector3(),attitude=new Quaternion(),hinge=new Quaternion()
const pivot=new Vector3(-.192,0,.097)
const sides=['L','R']
// The spread fork's closed-volume centroid lies .169 behind the bridge.
const balance=.169
const bladeLength=spin=>1.33+.45*spin

export function init(r,scene){
 const {item,draw}=sweepTrail(scene,'Justice sweep')
 const axis=new Vector3(),hub=new Vector3(),tip=new Vector3()
 let time=0,power=0,length=0
 function clear(){power=0;item.visible=false}
 function refresh(){
  if(power<=.001)return
  const body=r.n.Boomerang
  body.localToWorld(hub.set(0,0,-balance))
  r.n.BoomerangTip.localToWorld(tip.set(0,0,length))
  axis.set(0,1,0).transformDirection(body.matrixWorld)
  draw(1,time,body,hub,tip,power,axis)
 }
 function sample(t,k,reach){time=t;power=k;length=reach;refresh()}
 clear()
 r.justiceTrail={clear,sample,refresh}
 return r.justiceTrail
}

function pose(r,key,k,x,y,z,order='XYZ'){
 r.n[key].quaternion.slerp(target.setFromEuler(angles.set(x,y,z,order)),k)
}

// The red rail beneath the fingers rotates about its own Y bearing. Apply
// the inverse hinge travel to the bridge so the grasp cannot drift as the
// opposite rail fans out. These are the centre and slope of the right key.
function grasp(r,k,wide,gap){
 const o=r.n.Boomerang,grip=r.n.GripR
 attitude.setFromEuler(angles.set(PI/2+.2,0,PI/2))
 hinge.setFromEuler(angles.set(0,-wide,0))
 rail.copy(pivot).applyQuaternion(hinge).negate().add(pivot)
 rail.applyQuaternion(attitude).add(a.set(-.05+gap,-.665918,.264985))
 grip.localToWorld(rail)
 o.position.lerp(o.parent.worldToLocal(rail),k)
 grip.getWorldQuaternion(target)
 attitude.multiply(hinge).premultiply(target)
 o.parent.getWorldQuaternion(target)
 o.quaternion.slerp(attitude.premultiply(target.invert()),k)
}

function draw(r,q,t,hold,tools){
 const raise=ramp(q,.38,.95),present=pulse(q,.38,.95,1.22,1.65)
 const cross=ramp(q,.70,1.045),load=ramp(q,1.22,1.68)
 const pitch=hold?0:pulse(t,1.63,1.90,2.16,2.53)
 const catchIt=hold?0:pulse(t,2.63,2.97,3.12,3.42)
 const through=pitch+.65*catchIt
 const wide=ramp(q,1.30,1.54)
 const bank=hold?0:pulse(t,1.48,1.95,2.22,2.73)
 const heave=hold?0:pulse(t,2.62,3.05,3.16,3.46)
 const twist=.21*present-.34*load+.69*bank+.24*heave
 const k=ramp(q,.87,1.26)
 r.rot('Unit',.13*bank-.08*heave,twist,-.14*bank+.12*heave)
 r.move('Unit',.13*present-.22*load+.31*bank,.09*load+.15*bank,.21*bank-.11*heave)
 r.rot('Torso',.018*bank,.064*present-.092*load+.22*bank,0)
 r.move('Head',0,.063*raise,0)
 r.rot('Head',.047*present-.028*bank,-.58*twist,.044*bank)
 pose(r,'HipR',k,-.24-.29*bank,-.052,-.19,'ZXY')
 pose(r,'KneeR',k,.41+.18*bank,0,0)
 pose(r,'HipL',k,-.25+.18*bank-.15*heave,.06,.22,'ZXY')
 pose(r,'KneeL',k,.41+.11*bank,0,0)
 tools.wings(r,ramp(q,.05,.83))
 tools.store(r,q)
 for(let i=0;i<2;i++){
  const power=.16*k+(i?.65:.81)*bank+(i?.44:.23)*heave
  r.jet('Jet'+sides[i],power,'blue',1.16+1.60*power)
 }

 // Roll the shield about the spindle, then lift the rail keys out of
 // their channels before drawing the fork lengthwise across the chest.
 const retreat=raise-present
 pose(r,'ArmL',raise,.24,.02,.59)
 pose(r,'ArmL',present,-.827,-1.514,.16,'XZY')
 pose(r,'ShoulderL',raise,.24,0,.36)
 pose(r,'ShoulderL',present,-.827,0,-.067)
 pose(r,'ElbowL',raise,-.31,0,0)
 pose(r,'ElbowL',present,-.187,-.142,0)
 r.rot('Shield',0,0,-.56*present-.10*pulse(q,1.40,1.53,1.58,1.70))
 r.rot('ArmL',.15*bank,0,.13*bank)
 tools.fingers(r,'L',.28*retreat)

 // End of the shield stroke. The left elbow and grip occupy different
 // frames, so hold this catch pose through the brief load transfer.
 pose(r,'ArmR',cross,-1.191,0.779,-0.366)
 pose(r,'ShoulderR',cross,-1.08,0,-.21)
 pose(r,'ElbowR',cross,-1.055,-0.311,-0.067)
 pose(r,'HandR',cross,0.696,-0.333,0.694)
 pose(r,'ArmR',load,-1.39-.08*through,-.21+.48*through,-.35+.26*through)
 pose(r,'ShoulderR',load,-1.04,0,-.21+.16*through)
 pose(r,'ElbowR',load,-.78+.60*through,0,0)
 pose(r,'HandR',load,.68+.05*through,.04,-.62+.44*through)
 r.move('HandR',0,-.063*cross,0)
 const open=hold?0:pulse(t,1.73,1.92,2.98,3.17)
 tools.fingers(r,'R',pulse(q,.77,1.0,1.12,1.26)+open)
 const lift=ramp(q,.86,.98),slide=ramp(q,.97,1.14)
 r.move('Boomerang',0,-.51*slide,.354*lift)
 const gap=.51*pulse(q,.91,.98,1.05,1.15)+(hold?0:.78*pulse(t,1.85,1.98,2.92,3.05))
 grasp(r,ramp(q,.964,1.054),.24*wide,gap)
 // The released fork takes a shallow outward arc to clear the chin.
 const arc=pulse(q,.935,1.005,1.047,1.14)
 if(arc>0){
  r.n.Unit.parent.getWorldQuaternion(attitude)
  r.n.Shield.getWorldQuaternion(target)
  rail.set(.32,0,.44).applyQuaternion(attitude).applyQuaternion(target.invert())
  r.n.Boomerang.position.addScaledVector(rail,arc)
 }
 return wide
}

// EX keeps the combined saber in the right palm. The left shield alone
// accelerates and releases the rails, leaving the other hand untouched.
function reprise(r,t,q,tools){
 const wind=ramp(q,.05,1.07),cast=ramp(q,1.08,1.82)
 const release=pulse(t,1.31,1.80,2.08,2.68)
 r.rot('Unit',.11*release,-.15*wind-.25*release,.06*wind)
 r.rot('Torso',.016*wind,-.076*wind,0)
 r.rot('Head',.018*wind,.14*wind,0)
 r.move('Head',0,.053*wind,0)
 pose(r,'ArmL',wind,-.74-.43*cast,-.64+.41*cast,.35,'XZY')
 pose(r,'ShoulderL',wind,-.74-.43*cast,0,.12)
 pose(r,'ElbowL',wind,-.21,-.17*(1-cast),0)
 r.rot('Shield',0,0,-.54*wind+.45*cast)
 r.move('Boomerang',0,-.83*ramp(q,1.19,1.81),.42*ramp(q,.94,1.24))
 tools.fingers(r,'L',cast*.64)
 return ramp(q,1.32,1.61)
}

// Sweep around the balance point between the bridge and long rails. Only
// the afterimage curves. The actual discharge is straight along local +Z.
function flight(r,t,ex){
 const depart=ex?1.52:1.92,arrive=ex?3.37:2.985
 const ux=(t-depart)/(arrive-depart)
 if(ux<=0||ux>=1)return 0
 const u=ux*ux*(3-2*ux),h=sin(PI*ux),k=pulse(ux,0,.19,.81,1)
 const x=ex?2.4+1.08*sin(2*PI*ux):-.42+3.10*sin(2*PI*ux)
 const y=.38+1.47*h-.37*sin(2*PI*ux)
 r.place('Boomerang','Unit',x,y,2.22+4.63*h,(ex?.17:-.29)*h,.13,ex?.32+.56*h:-.32-.41*h,k)
 r.rot('Boomerang',0,PI*(ex?6:8)*u)
 const body=r.n.Boomerang
 rail.set(0,0,balance*k).applyQuaternion(body.quaternion)
 body.position.add(rail)
 return k
}

function illuminate(r,t,lit,spin,flash){
 const tip=r.n.BoomerangTip
 if(flash>0){
  tip.getWorldPosition(a)
  r.glow(a,flash,'amber',.46)
  r.spark?.('BoomerangTip',flash,'gold',.25)
 }
 if(lit<=.001)return
 tip.getWorldPosition(a)
 const length=bladeLength(spin)*lit
 tip.localToWorld(b.set(0,0,length))
 r.line(a,b,lit,'pink',.109+.026*spin)
 r.glow(a,.74*lit,'pink',.38)
 if(spin<=.001)return
 r.justiceTrail?.sample(t,spin,length)
}

export function edge(r,t,d,hold,tools,clock){
 const {offset,scale,ex}=clock,q=hold?t:Math.min(t,d-t)
 const width=ex?reprise(r,t,q,tools):draw(r,q,t,hold,tools)
 r.rot('BoomWingL',0,-.24*width)
 r.rot('BoomWingR',0,.24*width)
 // Cam the keys out of the guide returns by sliding down the tapered
 // channels before the plate lifts. The bearings themselves stay seated.
 const release=ex?1.0:.89
 const free=pulse(q,release-.18,release-.04,release+.08,release+.17)
 r.move('Boomerang',0,-.048*free,0)
 r.rot('BoomWingL',0,-.064*free)
 r.rot('BoomWingR',0,.064*free)
 const spin=hold?0:flight(r,t,ex)
 illuminate(r,offset+t*scale,ramp(q,1.44,1.63),spin,pulse(q,release-.024,release+.016,release+.048,release+.115))
 if(!ex){
  const latch=pulse(q,1.09,1.15,1.18,1.23)
  if(latch>0){
   r.n.GripR.getWorldPosition(a)
   r.glow(a,.63*latch,'amber',.39)
   r.spark?.('GripR',.72*latch,'gold',.23)
  }
 }
 r.sound('deploy',offset+release*scale,'Shield')
 r.sound('slash',offset+1.44*scale,'BoomerangTip')
 r.sound('field',offset+1.44*scale,'BoomerangTip','blade',(d-(hold?1.44:2.88))*scale)
 if(!ex)r.sound('thrust',.87,'Pack','cruise',d-(hold?.87:1.74))
 if(!hold){
  if(!ex)r.sound('jet',offset+1.58*scale,'Pack')
  r.sound('slash',offset+(ex?1.58:1.90)*scale,'Boomerang')
  r.sound('deploy',offset+(d-release)*scale,'Shield')
 }
}
