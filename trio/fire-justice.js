// Hyper Fortis. Source frames are relative to the first light on the white
// tips. The stern, feet, and barrel mounts remain in their authored hierarchy.
import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'

export const fortisDuration=5.9
export const fortisHero=2.7
const ignition=2.2
const sides=['L','R']
const tips=['CannonTipL','CannonTipR']
const axes=new Euler(),thigh=new Quaternion(),shin=new Quaternion(),ankle=new Quaternion()
const sleeve=new Quaternion(),carrier=new Quaternion()
const point=new Vector3()

// Both knees can give under load without sliding the shoes on the housings.
// Solve splay from the fixed spacing of the engine decks, then counter-pitch
// the thighs to leave the ankles directly below the hips in the side view.
function brace(r,k,bend){
 const reach=.91+1.14*Math.cos(bend)+.03*Math.sin(bend)
 const offset=.03*Math.cos(bend)-1.14*Math.sin(bend)
 const spread=Math.asin((1.047-.52)/reach)
 const down=reach*Math.cos(spread)
 const pitch=Math.atan2(offset,down)
 shin.setFromEuler(axes.set(bend,0,0))
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1
  thigh.setFromEuler(axes.set(pitch,0,sign*spread))
  ankle.multiplyQuaternions(thigh,shin).invert()
  r.n['Hip'+s].quaternion.slerp(thigh,k)
  r.n['Knee'+s].quaternion.slerp(shin,k)
  r.n['Foot'+s].quaternion.slerp(ankle,k)
 }
 // Tread tops sit .402 above Pack. Leave a subpixel contact tolerance.
 return -1.02-Math.hypot(down,offset)-.6-.4023
}

// One paired discharge. The second bright pulse above the deck in the
// recording belongs to the hand rifle. Neither it nor the prow fires here.
export function fortisFire(r,t,at=ignition){
 const f=(t-at)*60
 const spark=pulse(f,-.85,.5,6,12)
 const shaft=pulse(f,6,9,70,85)
 const hot=pulse(f,6,9,13,23)
 const width=.093+.076*hot+.046*pulse(f,7,14,49,75)
 const travel=16*ramp(f,6,9)
 for(let i=0;i<2;i++){
  const name=tips[i]
  if(spark>.001){
   r.n[name].getWorldPosition(point)
   r.glow(point,spark,'mint',.53)
   r.glow(point,.8*spark,'white',.21)
  }
  if(shaft>.001)r.beam(name,shaft,'mint',width,travel,hot)
  r.sound('charge',at,name)
  r.sound('beam',at+7/60,name)
 }
}

export function fortis(r,t,wings){
 const q=Math.min(t,fortisDuration-t)
 const clear=ramp(q,.03,.52),level=ramp(q,.38,.95)
 const drop=ramp(q,.45,1.4),slide=ramp(q,1.22,1.88)
 const seat=ramp(q,1.75,2.03),legs=ramp(q,.92,1.72)
 const aim=ramp(q,1.61,2.13)
 const f=(t-ignition)*60
 const kick=pulse(f,7,11,12,26)
 const weight=pulse(f,9,17,21,38)
 const settle=pulse(f,22,29,30,48)
 const lift=pulse(q,.58,1.22,1.59,1.99)
 const shoulder=ramp(q,1.02,1.99)
 const deckY=brace(r,legs,.65+.13*lift+.16*weight-.038*settle)
 r.move('Unit',0,.13*slide+.32*lift-.083*weight,.09*slide-.122*kick+.023*settle)
 r.rot('Torso',.16*shoulder-.068*weight+.014*settle,.27*shoulder-.038*weight,-.19*shoulder)
 r.rot('Head',-.004*shoulder+.008*weight,-.25*shoulder+.025*weight,.024*shoulder)
 wings(r,ramp(q,.16,.86))
 // Withdraw the latch before turning. Clear the extended prow behind the
 // legs, run below both soles, then lift to seat. Local sole Z=.255 puts
 // the heel clear of the scoop while keeping the forefoot on TreadToe.
 r.place('Pack','Unit',0,.45-5.06*drop+(deckY+4.61)*seat,
  -1.21-2.97*clear+3.925*slide,-Math.PI*.5*(1-level),0,0,ramp(q,.03,.19))
 r.rot('Nose',Math.PI*ramp(q,.62,1.23))
 r.rot('Fin',.61*ramp(q,1.04,1.41))
 const jet=.33*level+.51*pulse(t,.96,1.32,1.57,1.93)+.44*kick+.11*weight
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1
  const swing=.065*lift+.052*weight,open=sign*.08*lift
  r.n['Arm'+s].quaternion.slerp(carrier.setFromEuler(axes.set(0,0,sign*13*Math.PI/180)),shoulder)
  sleeve.copy(r.n['Arm'+s].quaternion)
  if(i){
   const raise=.997*shoulder-.045*weight
   r.rot('ArmR',0,-.552*shoulder)
   r.rot('ArmR',-raise,0,open)
   r.rot('ElbowR',-.025*shoulder)
   r.n.HandR.quaternion.slerp(carrier.setFromEuler(axes.set(1.04,.285,.51)),shoulder)
   r.move('HandR',0,-.058*shoulder,0)
  }else{
   r.rot('ArmL',swing+.55*shoulder,-.25*shoulder,open+.57*shoulder)
   r.rot('ElbowL',-.075*shoulder)
  }
  carrier.multiplyQuaternions(r.n['Arm'+s].quaternion,sleeve.invert())
  r.n['Shoulder'+s].quaternion.copy(carrier)
  // The transverse trunnions are fixed. Keep both axes parallel and
  // compensate only with pitch, never a lateral yaw through the bearing.
  r.rot('Cannon'+s,-.064*aim-.012*kick+.003*settle)
  r.jet('Jet'+s,jet,'blue',1.38+1.07*jet)
 }
 r.sound('deploy',.04,'Dock')
 r.sound('jet',.51,'Pack')
 r.sound('deploy',1.98,'Pack')
 r.sound('deploy',fortisDuration-.16,'Dock')
 fortisFire(r,t)
}
