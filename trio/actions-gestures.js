import {seatJusticeHead} from './actions-flight-neck.js'
import {arm,fingers,latch,sleeves,store,signalHand} from './actions-gestures-hands.js'
import {tools} from './actions-justice-carrier-tools.js'
import {Euler, Quaternion, Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

const angles=new Euler(),turn=new Quaternion(),parent=new Quaternion()
const flash=new Vector3(),insert=new Quaternion()
const sides=['L','R']

function pose(node,k,x,y=0,z=0){
 node.quaternion.slerp(turn.setFromEuler(angles.set(x,y,z)),k)
}

// Guard is a dorsal crystal on Legend and the centre of a hinged shield on
// Justice. Turn the load-bearing joint with the field still off. During
// deployment the actual insert points down the incoming line, even in a bank.
function defense(r,justice,t,duration){
 const q=Math.min(t,duration-t)
 const load=ramp(q,.04,.73),brace=ramp(q,.12,.89),lock=ramp(q,.29,.91)
 const live=pulse(t,.93,1.21,duration-1.27,duration-.93)
 const push=pulse(t,.64,.97,1.14,1.53)
 const {n,rot}=r
 r.move('Unit',-.07*load,-.12*load,.27*push+.11*brace)
 // The carrier has very little clearance between its skirt and apron.
 // Turn into the threat from the hips first, keeping its mount engaged.
 const waist=justice?.12:1
 const pitch=.07*load-.05*push,yaw=-.44*load,roll=.046*brace
 rot('Unit',pitch*(1-waist),yaw*(1-waist),roll*(1-waist))
 rot('Torso',pitch*waist,yaw*waist,roll*waist)
 if(justice)r.move('Torso',0,.016*load)
 rot('Head',-.052*load+.031*push,.45*load,-.033*brace)
 rot('HipL',-.24*load,.04*brace,.08*load)
 rot('HipR',.18*load,0,-.08*load)
 rot('KneeL',.32*brace)
 rot('KneeR',.13*brace)
 rot('FootL',-.14*brace)
 rot('FootR',.17*brace)
 rot('ArmR',.17*load,0,-(justice?.095:.12)*brace)
 pose(n.ArmL,brace,-1.34+(justice?-.055:.088)*push,0,justice?.22:.4)
 sleeves(r,justice?'infinite-justice':'legend',q,ramp(q,.02,.36),true)
 parent.copy(n.Unit.quaternion).multiply(n.Torso.quaternion).multiply(n.ArmL.quaternion).invert()
 if(justice){
  // Fold the forearm across the sternum. The vertical shield rotates on
  // its centre pin. Neither the jaw, cable nor the boomerang is detached.
  turn.setFromEuler(angles.set(0,0,-1.32)).multiply(insert.copy(n.Shield.quaternion).invert())
  n.ElbowL.quaternion.slerp(turn.premultiply(parent),lock)
  rot('Shield',0,0,1.16*lock)
  r.place('Guard','Shield',0,.32,.19,0,0,0)
 }else{
  // Back-solve the bracer from the crystal. The glove remains seated
  // throughout the lift instead of bending back through its cuff.
  turn.copy(n.Guard.quaternion).invert().multiply(insert.copy(n.HandL.quaternion).invert())
  n.ElbowL.quaternion.slerp(turn.premultiply(parent),lock)
 }
 const seed=pulse(t,.84,.96,1.01,1.25)+.38*pulse(q,.72,.88,.9,.97)
 if(seed)r.glow(n.Guard.getWorldPosition(flash),.52*seed,'cyan',.68)
 r.shield('Guard',live)
 r.sound('servo',.12,'ArmL','raise',.69)
 r.sound('guard',.93,'Guard')
 r.sound('field',.93,'Guard','shield',duration-1.86)
 r.sound('servo',duration-.91,'ElbowL','settle',.76)
}

const {sin,cos}=Math

function stance(r,unit,pitch,yaw,roll,rise,reach){
 const waist=unit==='destiny'?0:unit==='infinite-justice'?.12:.16
 r.rot('Unit',pitch*(1-waist),yaw*(1-waist),roll*(1-waist))
 r.rot('Torso',pitch*waist,yaw*waist,roll*waist)
 r.move('Unit',-.34*roll,rise,reach)
}

function legs(r,k,left,right,bent,spread=0){
 r.rot('HipL',left*k,0,spread*k)
 r.rot('HipR',right*k,0,-spread*k)
 r.rot('KneeL',-.57*left*k)
 r.rot('KneeR',bent*k)
 r.rot('FootL',-.22*left*k)
 r.rot('FootR',(.52*bent+.11*right)*k)
}

// The pilot looks up before the rifle is parked. The recoil from returning
// the rifle is shared by both feet and comes to rest after the grip closes.
const intent={
 wave:[-.16,-.061,-.049],salute:[.028,-.08,.018],
 thanks:[-.044,.052,.021],roger:[-.104,.04,-.021],
 gather:[.184,-.052,.048],heal:[.168,.086,.061],
 ultimate:[0,.087,0],gg:[-.083,.071,-.045]
}

function prepare(r,id,t,duration){
 const [look,nod,tip]=intent[id]
 const lead=pulse(t,.024,.46,.71,1.51)
 const weight=pulse(t,.12,.68,1.03,1.65)
 const returnTime=duration-t
 const grip=pulse(returnTime,.062,.46,.72,1.37)
 const drift=pulse(returnTime,.023,.35,.62,1.21)
 r.rot('Unit',.39*nod*weight+.027*drift,.066*weight+.046*drift,tip*weight+.028*drift)
 r.move('Unit',-.055*weight-.039*drift,-.46*nod*weight-.035*drift,-.051*(weight+drift))
 r.rot('Head',nod*lead+.047*grip,look*lead-.104*grip,.74*tip*lead-.021*grip)
 const load=weight+.72*drift
 r.rot('HipL',.057*load)
 r.rot('KneeL',-.025*load)
 r.rot('FootR',.067*load)
}

function wave(r,u,t,k){
 const loud=u==='destiny'?1.08:u==='legend'?.78:1
 const rate=u==='legend'?7.9:9.6
 const cycle=(t-2.5)*rate
 // Reverse direction every half-cycle, with a lighter stroke on the return.
 const stroke=Math.PI/rate
 for(let i=-2;i<2;i++)r.sound('servo',2.5+i*stroke,'HandR',i%2?'settle':'sweep',stroke*.8)
 const sweep=cos(cycle)*loud
 const lag=cos(cycle-.53)*loud
 const bounce=sin(.5*cycle+.36)
 stance(r,u,-.048*k,(-.13+.053*sweep)*k,(-.083+.031*bounce)*k,(.08+.071*bounce)*k,.06*k)
 r.rot('Head',(-.064+.043*bounce)*k,.1*k,-.09*k)
 arm(r,u,'R',k,-2.12,u==='infinite-justice'?-.28:-.47,-1.04,-.22+.36*sweep,1.03+.13*lag,-.1*lag,-.13*lag)
 fingers(r,u,'R',k,.97+.02*lag,.84+.15*sweep)
 r.rot('ArmL',-.19*k,0,.082*k)
 r.rot('ElbowL',-.22*k)
 legs(r,k,.21,-.29,.32,.037)
}

function salute(r,u,t,k){
 r.sound('servo',1.89,'HandR','snap',.12)
 const settle=pulse(t,1.81,1.96,2.07,2.31)
 stance(r,u,(-.085-.029*settle)*k,.089*k,.018*k,(.061+.026*sin(3*t))*k,.035*k)
 r.rot('Head',-.061*k,-.07*k)
 if(u==='destiny')arm(r,u,'R',k,-1.36,-.71,-1.63,.31,-.28,-.22,.33)
 else if(u==='infinite-justice')arm(r,u,'R',k,-1.76,-.31,-1.29,.37,-.13,-.25,.43)
 else arm(r,u,'R',k,-1.39,-.79,-1.65,.37,-.36)
 fingers(r,u,'R',k,.987,.015)
 r.rot('ArmL',-.068*k)
 legs(r,k,.23,-.15,.2)
}

function acrossChest(r,u,k){
 if(u==='destiny')arm(r,u,'R',k,-.73,-.64,-1.73,1.17,-1.06,-.22,.44)
 else if(u==='infinite-justice')arm(r,u,'R',k,-.99,-.44,-1.62,1.11,-.91,-.2,.21)
 else arm(r,u,'R',k,-.98,-.68,-1.91,1.27,-1.01)
}

function thanks(r,u,t,k){
 r.sound('servo',1.64,'Torso','settle',.62)
 r.sound('servo',2.71,'Torso','raise',.73)
 const bow=pulse(t,1.64,2.29,2.71,3.47)
 const chin=pulse(t,1.48,2.12,2.8,3.58)
 stance(r,u,.46*bow,-.044*k,0,-.127*bow,.04*bow)
 r.rot('Head',.163*chin,.049*k)
 acrossChest(r,u,k)
 fingers(r,u,'R',k,.93,.06)
 r.rot('ArmL',.043*k,0,.14*k)
 legs(r,bow,.02,-.47,.34,.034)
}

function roger(r,u,t,k){
 r.sound('servo',1.83,'Head','settle',.25)
 r.sound('servo',2.32,'Head','settle',.22)
 r.sound('servo',2.82,'ElbowR','snap',.16)
 const nod=pulse(t,1.83,2.04,2.11,2.35)+.86*pulse(t,2.32,2.5,2.57,2.86)
 const check=pulse(t,2.82,3.04,3.09,3.45)
 stance(r,u,.123*nod-.04*k,.11*k,.027*nod,.044*k-.086*nod,.056*k)
 r.rot('Head',.31*nod-.043*k,-.098*k)
 arm(r,u,'R',k,-1.35+.21*check,-.28,-1.24+.2*check,.17,.39)
 fingers(r,u,'R',k,.09-.08*nod)
 legs(r,k,.146,-.18,.24)
}

function gather(r,u,t,k){
 r.sound('servo',1.73,'ElbowR','sweep',.31)
 r.sound('servo',2.33,'ElbowR','sweep',.34)
 const pump=pulse(t,1.73,2.02,2.06,2.39)+pulse(t,2.33,2.59,2.68,3.17)
 const lift=pulse(t,1.81,2.09,2.13,2.48)+pulse(t,2.42,2.69,2.76,3.25)
 stance(r,u,-.086*k-.09*pump,-.17*k,-.061*k,.04*k+.132*lift,.091*k)
 r.rot('Head',-.082*k-.067*pump,.13*k)
 arm(r,u,'R',k,-1.54-1.06*pump,u==='infinite-justice'?-.26:-.39,-1.21+.66*pump,-.11,.51)
 fingers(r,u,'R',k,.49-.48*pump,.34)
 r.rot('ArmL',-.34*k,0,(u==='infinite-justice'?.068:.093)*k)
 legs(r,k,.21,-.34-.09*pump,.48+.16*lift,.09)
}

function heal(r,u,t,k){
 r.sound('signal',1.78,'HandL','heal',.58)
 r.sound('signal',2.32,'HandL','heal',.77)
 const signal=pulse(t,1.78,1.98,2.06,2.36)+pulse(t,2.32,2.54,2.65,3.09)
 const glance=pulse(t,1.48,1.92,2.18,2.6)
 stance(r,u,.16*k,.19*k,.1*k,-.116*k-.041*signal,.06*k)
 r.rot('Head',-.15*k+.1*glance,-.185*k+.25*glance,-.092*k)
 acrossChest(r,u,k)
 fingers(r,u,'R',k,.92,.07)
 arm(r,u,'L',k,-2.04-.09*signal,u==='infinite-justice'?.28:.4,-1.04,.24+.14*signal,-1.08)
 signalHand(r,u,k)
 fingers(r,u,'L',k,.92+.077*signal,.84)
 legs(r,k,-.08,-.39,.54,.078)
 return signal
}

function ultimate(r,u,t,k){
 r.sound('signal',1.81,'Torso','ultimate',.96)
 const gather=pulse(t,1.32,1.61,1.67,2.07)
 const power=pulse(t,1.61,2.13,3.04,3.58)
 const flare=pulse(t,1.81,2.18,2.31,2.77)
 stance(r,u,.19*gather-.21*power,0,0,.16*power-.14*gather,.25*power)
 r.rot('Head',.15*gather-.111*power)
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1
  arm(r,u,s,k,-.84+.79*power,sign*(.28+(u==='infinite-justice'?.18:.50)*power),-.98+.34*power,sign*.89*power,-sign*.39)
  fingers(r,u,s,k,(i?.67:.21)*(1-power),.5)
 }
 legs(r,k,.07,-.18,.22,.12*power)
 return flare
}

function victory(r,u,t,k){
 r.sound('servo',1.72,'ElbowR','sweep',.39)
 r.sound('signal',2.5,'Torso','gg',.75)
 r.sound('servo',2.89,'ElbowL','sweep',.38)
 const phase=(t-2.5)*8.1
 const pump=cos(phase),sway=sin(.5*phase)
 stance(r,u,(-.111-.042*pump)*k,.076*sway*k,.073*sway*k,(.145+.061*pump)*k,.08*k)
 r.rot('Head',-.092*k,-.068*sway*k,-.096*sway*k)
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1,wave=cos(phase+sign*.37)
  arm(r,u,s,k,-2.38-.16*wave,sign*(u==='infinite-justice'?.275:.43),-.83+.16*wave,.49*sign,-.66*sign)
  fingers(r,u,s,k,.035*(1-wave))
 }
 legs(r,k,.18,-.39-.09*pump,(u==='infinite-justice'?.43:.71)+.11*pump,.07)
}

function fittings(r,unit,q){
 const head=r.n.Head.rotation
 if(unit==='infinite-justice'){
  // Keep the aft boot rim forward of the greave during the knee tuck.
  const shift=ramp(q,0,.26)
  for(const s of sides){
   const foot=r.n['Foot'+s].rotation.x
   r.rot('Foot'+s,(-.098-.069*Math.tanh(4*foot)-foot)*shift)
  }
  head.x=.12*Math.tanh(head.x/.12)
  head.y=.31*Math.tanh(head.y/.31)
  head.z*=.52
  const pitchLift=.067*ramp(-head.x,.019,.119)+.048*ramp(head.x,.06,.123)
  const tiltLift=.022*ramp(Math.abs(head.y),.018,.21)+.032*ramp(Math.abs(head.z),.017,.048)
  seatJusticeHead(r,Math.min(.082,pitchLift+tiltLift))
 }else if(unit==='destiny'){
  head.x=.164*Math.tanh(head.x/.164)
  head.z*=.64
  const lift=ramp(-head.x,.026,.156)
  r.move('Head',0,.091*lift,.012*lift)
 }
}

const motions={wave,salute,thanks,roger,gather,heal,ultimate,gg:victory}
export function gestureMotion(r,unit,id,t,duration){
 const q=Math.min(t,duration-t)
 if(id==='guard'){
  // Destiny's telescoping shield and independently seated emitter use its
  // dedicated score, evaluated after this common pass.
  if(unit!=='destiny'){
   defense(r,unit==='infinite-justice',t,duration)
   fittings(r,unit,q)
  }
  return
 }
 if(!Object.hasOwn(motions,id))return
 const up=id==='salute'||id==='roger'?1.9:2.01
 const k=ramp(q,1.28,up)
 const driver=id==='heal'?'ArmL':id==='gg'||id==='ultimate'?'Torso':'ArmR'
 r.sound('servo',1.28,driver,'raise',up-1.28)
 r.sound('servo',duration-up,driver,'settle',up-1.28)
 const spread=id==='ultimate'?.85:id==='gg'?.56:id==='gather'?.26:0
 prepare(r,id,t,duration)
 store(r,unit,q,duration)
 const signal=motions[id](r,unit,t,k)
 if(unit==='infinite-justice'&&spread)tools.wings(r,spread*ramp(q,1.38,2.23))
 if(unit==='infinite-justice'&&(id==='gg'||id==='ultimate'))r.rot('Shield',0,0,-.44*ramp(k,0,.6))
 fittings(r,unit,q)
 sleeves(r,unit,q,ramp(q,1.28,1.61))
 latch(r,unit,q)
 // Read the emitters after the shoulder slide and final weapon seating.
 if(signal&&id==='heal'){
  const palm=r.n.PalmFrameL||r.n.PalmSeatL
  r.glow(palm.localToWorld(flash.set(0,-.28,.12)),.5*signal,'mint',.78)
 }else if(signal&&id==='ultimate'){
  for(const s of sides)r.glow(r.n['Hand'+s].getWorldPosition(flash),.25*signal,'gold',.65)
 }
}
