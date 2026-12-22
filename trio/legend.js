import {sequence} from './actions-legend-rack-ex.js'
import {counter,display,steering,survey} from './actions-legend-rack.js'
import {Vector3} from 'three'
import {stow} from './actions-legend-rack-stow.js'
import {blades} from './actions-legend-blades.js'
import {ramp,pulse} from '../wing/score.js'
import {mountedFire,remoteFire} from './fire-legend.js'

const attack=(id,en,zh,duration,hero,plate)=>({id,en,zh,duration,hero,plate,type:'attack'})
const state=(id,en,zh,duration,plate)=>({id,en,zh,duration,hero:duration,plate,type:'state'})
export const actions=[
 attack('legendEx','DRAGOON System EX','龍騎兵系統 EX',15.2,11.53,'I'),
 attack('dragoon','DRAGOON crossfire','龍騎兵交叉射擊',5.5,2.44,'J'),
 attack('spikes','GDU-X7 beam spikes','大型龍騎兵光刺',4.4,2.14,'O'),
 attack('crossFire','GDU-X5 lattice','小型龍騎兵光網',4.8,2.35,'J'),
 attack('mounted','Mounted DRAGOON salvo','背盤六連齊射',4.4,1.6,'I'),
 attack('staff','MA-M80S twinblade','雙頭光束劍',7.8,3.73,'M'),
 {...attack('sabers','Paired sabers','雙劍交鋒',7.2,3.78,'M'),demonstration:true},
 {...attack('aegis','MX2351 counter','左盾反擊',3.9,1.75,'N'),demonstration:true},
 {...state('arsenal','Rifle and twinblade','左槍右劍',5.4,'M'),demonstration:true},
 state('raised','Raised backpack','背盤抬升',1.5,'I'),
 state('disc','Split racks','背盤展開',1.2,'I'),
 state('formation','All units deployed','全機分離陣式',2,'J'),
 state('waist','Waist launchers','腰側龍騎兵離架',1.95,'K'),
 state('bay','Calf bays open','小腿劍艙開啟',1.25,'G'),
 state('linked','Hilts coupled','雙柄連結',3.1,'M'),
 state('stowed','Rifle stowed','步槍掛背',1.65,'L')
]

const sides=['L','R']
const V=(x,y,z)=>new Vector3(x,y,z)
const sign=side=>side==='L'?1:-1
// Bank and unlock before moving the split plates. Keep the two top seats
// clear of the helmet as the spine pitches up.
function carriage(r,spread,lift,hips=true){
 r.move('Pack',0,.6*lift,-.48*lift)
 for(const side of sides){
  const s=sign(side)
  r.move('Disc'+side,s*.48*spread,0,0)
  r.rot('Disc'+side,.96*lift,s*.075*spread,-s*.12*spread)
  if(hips)r.rot('Socket'+side,0,0,.18*s*spread)
 }
}

function spark(r,pos,k){
 if(k<=.002)return
 r.glow(pos,k,'gold',.54)
 for(let j=0;j<4;j++){
  const a=1.65*j+.53,d=.09+.24*(1-k)
  const end=pos.clone().add(V(d*Math.cos(a),d*Math.sin(a),.05))
  r.line(end.clone().lerp(pos,.28),end,k,'gold',.012)
 }
}

function drones(r,id,t,duration){
 const lift=ramp(t,0,.66)*ramp(duration-t,0,.64)
 const net=id==='crossFire'?pulse(t,1.58,1.94,2.99,3.3):0
 const pivot=lift*(.12*Math.sin(t*2))
 carriage(r,lift,0)
 r.rot('Torso',lift*.1,pivot,Math.sin(2.5*t)*lift*.051)
 r.rot('Head',-.12*lift,-pivot,.06*lift)
 r.rot('ArmL',-.47*lift,0,.49*lift)
 r.rot('ElbowL',-.46*lift,0,0)
 r.rot('ArmR',-.39*lift,0,-.34*lift)
 r.rot('ElbowR',-.32*lift,0,0)
 r.rot('HipL',-.41*lift,0,.16*lift)
 r.rot('HipR',.19*lift,0,-.12*lift)
 r.rot('KneeL',.18*lift,0,0)
 r.rot('SkirtL',-.35*lift,0,0)
 for(const side of sides){
  for(const nozzle of r.drives[side])r.jet(nozzle,lift*.44,'blue',1.79)
  for(const nozzle of r.soles[side])r.jet(nozzle,lift*.33,'cyan',.81)
 }
 remoteFire(r,id,t,duration,0,net,spark)
}

export function animate(r,id,t,duration){
 // Give each hip-hung unit clearance over its moving knee.
 r.rot('SocketL',0,0,.24)
 r.rot('SocketR',0,0,-.24)
 switch(id){
 case 'mounted':return mountedFire(r,t,1.5)
 case 'legendEx':return sequence(r,t,duration,carriage)
 case 'dragoon':case 'crossFire':return drones(r,id,t,duration)
 case 'formation':case 'spikes':case 'waist':return survey(r,id,t,duration,carriage,spark)
 case 'staff':case 'sabers':case 'linked':case 'arsenal':case 'bay':{
  const {stowed,swap}=blades(r,id,t,duration)
  if(id!=='bay'){
   r.sound('servo',.65,'RifleGrip','hinge',.278)
   r.sound('servo',1.11,'Clamp','snap',.09)
   if(id==='arsenal')r.sound('servo',4.26,'RifleGrip','hinge',.312)
   if(id==='staff'||id==='sabers'){
    r.sound('servo',duration-1.16,'Clamp','snap',.09)
    r.sound('servo',duration-.928,'RifleGrip','hinge',.278)
   }
  }
  return stow(r,stowed,swap)
 }
 case 'aegis':return counter(r,t)
 case 'stowed':
  stow(r,Math.min(1,t/1.52))
  r.sound('deploy',.575,'GripR')
  r.sound('servo',.851,'RifleGrip','hinge',.365)
  return r.sound('deploy',1.49,'Clamp')
 case 'raised':case 'disc':return display(r,id,t)
 case 'ultimate':case 'gg':case 'gather':{
  // Only the plates fan out. Keep the seated rifle and hip trays still
  // while the gesture score takes the hands across the front of the body.
  const spread=id==='ultimate'?.64:id==='gg'?.30:.14
  r.sound('servo',1.4,'DiscL','raise',.76)
  r.sound('servo',2.99,'DiscR','settle',.6)
  return carriage(r,spread*pulse(t,1.4,2.16,2.99,3.59),0,false)
 }
 case 'flight':case 'arrival':case 'dash':case 'flip':{
  const k=ramp(t,0,.86)*(id==='flight'?1:ramp(duration-t,0,.79))
  steering(r,id,t)
  return carriage(r,.32*k,.13*k)
 }
 }
}
