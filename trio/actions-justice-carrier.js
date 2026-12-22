import {Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {fortis,fortisFire,fortisDuration} from './fire-justice.js'
import {fireGuns,riflePulse} from './fire-guns.js'
import {seatJusticeHead} from './actions-flight-neck.js'
import {tools} from './actions-justice-carrier-tools.js'

const sides=['L','R']
const unit='infinite-justice'
const start=new Vector3(),end=new Vector3()
const headOffset=203/60
const ignore=()=>{}
const tracks=new WeakMap()

// Sample the same braced rig as the isolated Fortis shot. Its two emitters,
// jets and sound score get their own clocks in the combined performance.
function tracksFor(r){
 let layers=tracks.get(r)
 if(!layers){
  const body=Object.assign(Object.create(r),{jet:ignore,sound:ignore,beam:ignore,glow:ignore})
  const head=Object.create(r)
  head.sound=(kind,at,marker)=>r.sound(kind,at+headOffset,marker)
  tracks.set(r,layers={body,head})
 }
 return layers
}

function spread(r,t,edge){
 const load=pulse(t,.02,.36,.48,1.09)
 const reach=ramp(t,.09,.93)
 const seat=pulse(t,.76,.93,.99,1.27)
 const lit=edge?ramp(t,.99,1.37):0
 r.rot('Unit',.034*load,0,-.051*load)
 r.rot('Head',-.048*load,.12*load)
 r.rot('ArmR',-.045*load,0,-.084*load)
 r.rot('ArmL',-.062*load,0,.104*load)
 tools.wings(r,reach+.01*seat,lit)
 r.sound('deploy',.09,'Pack')
 r.sound('servo',.09,'WingL','hinge',.91)
 if(edge){
  r.sound('slash',1,'WingL')
  r.sound('field',1,'WingL','blade',.7)
 }
}

// After release the nose turns through the gap between the white tubes.
// The cut hides the descent behind the legs. Rejoin the foot solver before
// the deck makes its final approach, while both soles still have clearance.
function separate(r,q,mechanism,lifted){
 const rise=ramp(q,.09,.54)
 const withdraw=ramp(q,.028,.37)
 const level=ramp(q,.16,.57)
 const down=lifted?0:ramp(q,.64,1.37)
 const free=rise*(1-down)
 const blend=lifted?1:1-ramp(q,1.18,1.51)
 const drift=lifted?ramp(q,.93,1.85):0
 if(blend>0)r.place('Pack','Unit',-1.86*free-.52*drift,.45+2.32*rise-7.38*down-.97*drift,
  -1.21-3.35*withdraw+.38*down,-Math.PI/2*(1-level)+.14*free-.14*drift,
  .12*free-.06*drift,.07*free+.12*drift,blend)
 r.rot('Nose',Math.PI*(ramp(q,.515,.763)-ramp(mechanism,.62,1.23)))
 r.rot('Fin',.61*(ramp(q,.68,.99)-ramp(mechanism,1.04,1.41)))
 tools.wings(r,ramp(q,.042,.47)-ramp(mechanism,.16,.86))
 const latch=pulse(q,.055,.099,.118,.21)
 if(latch>.001){
  r.n.Dock.getWorldPosition(start)
  r.glow(start,latch,'amber',.57)
 }
}

// The first visible head flash and white-tip charge share frame 2291.
// The earlier rifle release is inferred from the later star-to-beam gap.
function volley(r,head,t){
 const f=t*60
 const kick=pulse(f,296,300,301,313)+pulse(f,334,338,339,351)
 const lag=pulse(f,298,304,306,319)+pulse(f,336,342,344,357)
 r.move('Unit',0,-.037*lag,-.077*kick-.036*lag)
 r.rot('Unit',-.012*lag,0,-.023*lag)
 r.rot('ElbowR',-.039*kick)
 head.fire=0
 fireGuns(head,unit,'vulcan',t-headOffset,0)
 r.fire=Math.max(r.fire,head.fire)
 fortisFire(r,t,281/60)
 riflePulse(r,unit,t,296/60)
 riflePulse(r,unit,t,334/60)
}

// The pink leading edges and the two bright extensions from the white
// tubes stay attached throughout the pass. The yellow nose remains dark.
function pass(r,t){
 const bank=pulse(t,2.18,2.87,3.13,3.91)
 const spring=pulse(t,3.24,3.71,4.81,5.56)
 const run=pulse(t,3.4,4.55,4.89,5.48)
 const peel=pulse(t,4.09,4.85,5.08,5.46)
 const catchUp=pulse(t,5.06,5.72,5.96,6.92)
 r.move('Unit',.68*bank+.66*spring-1.17*peel,.33*bank+.92*spring-.17*catchUp,
  .61*bank-.37*spring+1.48*catchUp)
 r.rot('Unit',.14*bank-.08*spring-.13*catchUp,-.26*bank+.19*peel,.51*bank-.12*spring-.24*peel)
 r.rot('Head',.077*spring,-.17*spring)
 const loose=pulse(t,3.28,3.76,5.38,5.72)
 if(loose>.00001){
  r.n.Pack.getWorldPosition(start)
  r.n.Unit.worldToLocal(start)
  r.place('Pack','Unit',start.x-2.61*run+1.12*peel,start.y-1.18*loose+.42*run,
   start.z+5.42*run,.17*run-.21*peel,-.33*run+.65*peel,.27*run-.54*peel)
 }
 const step=pulse(t,3.33,3.86,5.06,5.49)
 r.rot('HipR',-.35*step,0,-.048*step)
 r.rot('HipL',.38*step,0,.073*step)
 r.rot('KneeR',.24*step)
 r.rot('KneeL',.31*step)
 r.rot('FootR',.14*step)
 r.rot('FootL',.073*step)
 const lit=pulse(t,2.13,2.42,5.57,5.96)
 const tips=pulse(t,2.657,2.88,5.16,5.6)
 const flash=pulse(t,2.657,2.76,2.82,3.09)
 tools.wings(r,0,lit)
 if(tips>.001)for(let i=0;i<2;i++){
  const marker='CannonTip'+sides[i]
  r.n[marker].getWorldPosition(start)
  r.n[marker].localToWorld(end.set(0,0,3.07*tips))
  r.line(start,end,tips,'pink',.119)
  r.glow(start,.67*tips+flash,'pink',.56+.83*flash)
  if(flash>.001)r.spark?.(marker,flash,'pink',.68)
 }
 r.sound('slash',2.16,'WingR')
 r.sound('field',2.16,'WingL','blade',3.8)
 r.sound('field',160/60,'CannonTipR','blade',2.91)
 r.sound('slash',160/60,'CannonTipL')
 r.sound('jet',3.42,'Pack')
 r.sound('slash',4.067,'WingL')
 r.sound('deploy',5.71,'Pack')
 return .34*bank+.68*run+.28*peel
}

export function carrier(r,id,t,d){
 if(id==='spread'||id==='wingedge')return spread(r,t,id==='wingedge')
 const lifted=id==='lifted',attack=id==='fatum',sweep=id==='sweep'
 const q=attack||sweep?Math.min(t,d-t):t
 const a=Math.min(1.14*q,lifted?1.02:2.13)
 const clock=attack?Math.max(a,Math.min(fortisDuration-a,t-149/60)):a
 // Extend the keyed post under the swivel before leaning over the left
 // apron. Apply this before placing the deck so the feet cannot follow it.
 if(!lifted)r.move('Torso',0,.10*ramp(q,.96,1.58),0)
 const layers=tracksFor(r)
 fortis(layers.body,clock,tools.wings)
 const leap=lifted?0:pulse(q,.89,1.16,1.24,1.77)
 const lift=pulse(q,.26,.59,.73,1.38)
 const boost=lifted?0:pulse(t,117/60,124/60,2.29,2.73)
 const ease=lifted?0:pulse(t,2.36,2.59,2.73,3.21)
 const track=attack?pulse(t,2.5,3.28,3.58,4.61):0
 r.move('Unit',.45*lift-.29*leap+.82*track,.04*lift+.59*leap+.18*boost-.065*ease+.21*track,
  .12*leap+.57*boost+.19*ease+.58*track)
 r.rot('Unit',-.048*lift+.065*leap+.135*boost-.052*ease,
  -.16*lift+.14*boost+.22*track,.174*lift-.147*leap-.185*boost+.067*ease+.27*track)
 r.rot('Head',.075*lift-.11*boost,.24*lift-.12*track)
 separate(r,q,Math.min(clock,fortisDuration-clock),lifted)
 const cut=sweep?pass(r,t):0
 seatJusticeHead(r,.039*ramp(q,.96,1.66)+.041*boost+.043*lift+(sweep?.037*pulse(t,3.24,3.71,4.81,5.56):0))
 if(attack)volley(r,layers.head,t)
 const jet=.26*ramp(q,.135,.28)+.62*pulse(q,.14,.22,.31,.66)+.34*leap+.68*boost+.17*track+cut
 const leapJet=lifted?0:pulse(q,.936,64/60,1.086,1.21)
 const lock=attack?pulse(t,4.8,4.88,4.95,5.24):0
 for(let i=0;i<2;i++){
  const s=sides[i],sign=i?-1:1
  const power=Math.min(1,jet+.34*lock+sign*(.077*lift+.08*boost+.087*track))
  r.jet('Jet'+s,power,'blue',1.15+2.09*power+1.27*cut+.87*boost,lifted ? 1 : 2)
  if(leapJet>.001)for(const vent of r.soles[s])r.jet(vent,(i?.56:1)*leapJet,'cyan',1.16+.62*leapJet,2)
 }
 r.sound('deploy',5/60,'Dock')
 r.sound('jet',9/60,'Pack')
 r.sound('servo',.14,'Pack','hinge',.54)
 r.sound('thrust',9/60,'Pack','cruise',d-((attack||sweep) ? .29 : .15))
 r.sound('deploy',.55,'Nose')
 if(!lifted){
  r.sound('jet',.95,'SoleRearL')
  r.sound('deploy',1.78,'Pack')
  r.sound('jet',117/60,'Pack')
 }
 if(attack||sweep){
  r.sound('jet',d-1.21,'SoleRearR')
  r.sound('deploy',d-.65,'Nose')
  r.sound('deploy',d-.1,'Dock')
 }
}
