// A single reversible score for X19A. All clocks are studio seconds. Neither
// the attack holds nor the pauses at camera cuts are gameplay cooldowns.
import {Euler,Quaternion} from 'three'
import {pulse, ramp} from '../wing/score.js'
import {fortis,fortisDuration,fortisHero} from './fire-justice.js'
import {tools} from './actions-justice-carrier-tools.js'
import {blades} from './actions-justice-blades.js'
import {melee} from './actions-justice-melee.js'
import {carrier} from './actions-justice-carrier.js'
import {finale} from './actions-justice-carrier-ex.js'
import {seatJusticeHead} from './actions-flight-neck.js'
export {init} from './actions-justice-melee-edge.js'
const {wings,store,seatRifle}=tools

const state = (id,en,zh,plate,duration=2.4) => ({id,en,zh,plate,duration,hero:duration,type:'state'})
const attack = (id,en,zh,plate,duration,hero) => ({id,en,zh,plate,duration,hero,type:'attack'})
export const actions = [
 state('stowed','Rifle docked','步槍後掛','L',1.1),
 state('spread','Fatum-01 · spread','飛行器展翼','J',1.3),
 state('wingedge','Griffon · wing blades','翼刃展開','O',1.7),
 state('lifted','Fatum-01 · detached','飛行器離架','I',1.85),
 state('ride','Fatum-01 · mounted','踏上飛行器','I',194/60),
 state('single','Lacerta · right','右手光劍','M'),
 state('dual','Lacerta · pair','雙手光劍','M'),
 state('joined','Linked hilts','雙柄連結','M',2.4),
 state('linked','Beam staff','雙頭光劍','M',177/60),
 state('shins','Griffon · shins','小腿光刃','G',1.7),
 state('edgeheld','Shining Edge · drawn','抽出迴旋鏢','L',1.85),
 state('clawout','Grapple · extended','線爪展開','L',1.55),
 attack('hyper','Hyper Fortis','雙管光束炮','I',fortisDuration,fortisHero),
 attack('fatum','Fatum-01 · volley','騎乘齊射','I',503/60,5.65),
 attack('sweep','Fatum-01 · pass','翼刃突擊','O',479/60,3.12),
 attack('edge','Shining Edge','光束迴旋鏢','L',4.9,2.21),
 attack('lacerta','Super Lacerta','雙刃掠斬','M',6.9,3.44),
 attack('staff','Lacerta · whirl','連結迴斬','M',7.2,3.63),
 attack('grapple','Grapple Stinger','線爪收擊','L',3.65,1.42),
 attack('griffon','Griffon Beam Blade','光刃飛踢','G',3.95,2.1),
 attack('justiceEX','Griffon EX','光刃連擊 EX','G',14.2,10.9),
]

const both = [['L',1],['R',-1]]
const sleeveTurn=new Quaternion()
const sleeves=both.map(([s,sign])=>[s,new Quaternion().setFromEuler(new Euler(0,0,-sign*13*Math.PI/180))])
const freeNeck=new Set(['single','dual','joined','linked','shins','edgeheld','clawout','edge','lacerta','staff','grapple','griffon'])
const deckClips=new Set(['stowed','spread','wingedge','lifted','ride','sweep','fatum'])
const cards=new Map(actions.map(a=>[a.id,a]))
const handSignals=new Set(['wave','salute','thanks','roger','gather','heal','ultimate','gg'])
const rearMount=new Set(['stowed','single','dual','joined','linked','lacerta','staff','edge','edgeheld','justiceEX','griffon'])
export function animate(r,id,t,duration) {
 r.justiceTrail?.clear()
 const hold=cards.get(id)?.type==='state'
 const signal=handSignals.has(id)
 let q=hold?t:Math.min(t,duration-t)
 // Start the gimbal before the rifle reaches the rear catch. Both
 // engine axes pass behind the stock in the hands-free actions.
 if(rearMount.has(id)||signal){
  const gimbal=signal?pulse(q,.32,.65,.8,1.02):ramp(q,.32,.65)
  const slide=(signal ? .119 : .062)*gimbal
  const pitch=.205*gimbal,c=Math.cos(pitch),s=Math.sin(pitch)
  r.move('Pack',0,.12*(c-1)+.56*s,.12*s+.56*(1-c)-slide)
  r.move('Dock',0,0,-slide)
  r.rot('Dock',pitch)
  r.rot('Pack',pitch)
  r.rot('CannonL',-.17*gimbal)
  r.rot('CannonR',-.17*gimbal)
 }
 switch(id) {
  case 'flight':
   wings(r,ramp(t,.05,.91))
   r.sound('deploy',.08)
   break
  case 'dash': case 'arrival': case 'flip':
   wings(r,pulse(t,0,.49,duration-.68,duration))
   break
  case 'stowed':
   store(r,t)
   r.sound('servo',.08,'RifleStore','hinge',.74)
   break
  case 'spread':case 'wingedge':case 'lifted':case 'ride':case 'sweep':case 'fatum':
   carrier(r,id,t,duration);break
  case 'hyper':fortis(r,t,wings);break
  case 'single':case 'dual':case 'joined':case 'linked':case 'lacerta':case 'staff':
   q=blades(r,id,t,duration,hold,tools)??q
   break
  case 'edge':case 'edgeheld':case 'grapple':case 'clawout':case 'griffon':case 'shins':
   q=melee(r,id,t,duration,hold,tools)??q
   break
  case 'justiceEX':finale(r,t,duration);break
 }
 const seat=ramp(hold?t:Math.min(t,duration-t),0,.16)
 if(id==='stowed'||id==='spread'||id==='wingedge'||id==='justiceEX')seatJusticeHead(r)
 // Blend the short collar transport into the independently posed sword,
 // chain and leg actions while the pressure comes off the neck bearing.
 if(seat<1&&freeNeck.has(id))seatJusticeHead(r,0,1-seat)
 if(deckClips.has(id)){
  for(const [s,offset] of sleeves){
   const plate=r.n['Shoulder'+s].quaternion
   sleeveTurn.copy(r.n['Arm'+s].quaternion).multiply(offset)
   plate.slerp(sleeveTurn,seat)
  }
 }
 r.place('Guard','Shield',0,.32,.19,0,0,0,1)
 if(rearMount.has(id))seatRifle(r,q)
 for(const [s] of both) {
  const pitch=r.n['Hip'+s].rotation.x
  r.rot('Skirt'+s,Math.min(0,(pitch+.11)*.78),0,0)
 }
}
