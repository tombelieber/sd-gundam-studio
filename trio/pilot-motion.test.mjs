import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {pilotMotion} from './pilot-motion.js'
import {rig} from './rig.js'
import {studioEffects} from './studio-fx.js'

const units=['destiny','infinite-justice','legend']
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)
const sides=['L','R']

// Use live rig and effect queues. The fixture includes only the pivots the
// movement layer can touch, with no synthetic calf outlets on Justice.
function setup(unit){
 const root=new Group(),actor=new Group()
 root.add(actor)
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 function add(parent,key,x=0,y=0,z=0){
  const node=new Group()
  node.name=key
  node.position.set(x,y,z)
  parent.add(node)
  return node
 }
 const body=add(actor,'Unit'),chest=add(body,'Torso')
 add(chest,'Head',0,2.07,.13)
 const pack=add(chest,'Pack')
 if(ij){
  add(chest,'Dock')
  add(body,'RifleStore',-.44,-2.016,-1.199)
 }else if(!dy)add(pack,'Clamp',0,-.04,-.49)
 for(let i=0;i<2;i++){
  const s=i?-1:1,side=sides[i]
  const hip=add(body,'Hip'+side,.52*s,-1.02)
  const knee=add(hip,'Knee'+side,0,-.91)
  const foot=add(knee,'Foot'+side,0,-1.14,.03)
  const arm=add(chest,'Arm'+side,1.18*s,.98)
  const elbow=add(arm,'Elbow'+side,0,-.85)
  const hand=add(elbow,'Hand'+side,0,-.83)
  const plate=add(chest,'Shoulder'+side,1.18*s,.98)
  if(!i){
   const shield=add(elbow,'Shield')
   add(shield,'ShieldTop')
   add(shield,'ShieldBottom')
   const palm=add(hand,'PalmFrameL')
   if(dy)add(palm,'GuardL')
   else add(elbow,'Guard')
  }else{
   const gun=add(hand,'Rifle')
   if(dy){
    add(hand,'ThumbR')
    add(pack,'Vane3R')
    add(gun,'Foregrip')
    add(gun,'Scope')
   }else if(!ij){
    add(hand,'GripR')
    add(gun,'RifleGrip')
    add(gun,'RifleSlide')
   }
   for(let d=0;d<5;d++)for(let j=0;j<3;j++){
    const name=dy?['Finger','Knuckle','Tip'][j]+d:'Finger'+(d+1)+(ij?'':'_')+(j+1)
    add(hand,name+'R')
   }
  }
  if(ij){
   add(pack,'Wing'+side)
   add(pack,'Cannon'+side)
  }
  const drive=add(pack,'Jet'+side,.52*s,0,-.415)
  if(ij)drive.rotation.x=-Math.PI/2
  if(dy){
   add(body,'SkirtFront'+side)
   add(body,'SkirtRear'+side)
   add(knee,'Cuff'+side)
   add(knee,'CalfHood'+side)
   add(add(knee,'CalfPivot'+side),'Calf'+side)
  }else{
   add(body,'Skirt'+side)
   if(!ij){
    add(drive,'JetUpper'+side)
    add(drive,'JetLower'+side)
    add(knee,'CalfAft'+side)
    add(knee,'CalfSide'+side)
    add(plate,'MantleOutlet'+side)
   }
  }
  const toes=dy?['0','1','2','3','4']:ij?['Inner','Outer','Rear']:['','Inner','Outer','Rear','RearInner']
  for(let j=0;j<toes.length;j++)add(foot,'Sole'+toes[j]+side,(j%2?.18:-.18)*s,-.6,j<2?.51:-.3)
 }
 const r=rig(actor),m=pilotMotion(unit),n=r.n,jets=new Map(),guards=[]
 const fx={
  shield:(name,k)=>guards.push([name,k]),
  jet(name,k,color,length,mode){
   assert.ok(n[name]&&!jets.has(name)&&k>0&&k<=1&&length>0,name)
   jets.set(name,{k,length,mode})
  }
 }
 Object.assign(r,fx,{sound(){}})
 const effects=studioEffects({unit,r,fx,options:{showFX:true}})
 const update=(x,y,air=false,state,reduced=false)=>m.update(1/60,root,x,y,air,reduced,state?.active==='dash',state)
 function pose(id,t=2.5,score){
  const clip={id}
  jets.clear();guards.length=0
  r.reset()
  m.bind(r)
  effects.begin(clip,t,m.active(clip))
  score?.(r)
  m.apply(r,clip,t)
  root.updateMatrixWorld(true)
  effects.finish()
 }
 return {r,n,root,m,jets,guards,update,pose}
}

for(const unit of units){
 test(unit+' settles, steps through a reversal, and releases the travel frame',()=>{
  const {n,root,m,update,pose}=setup(unit)
  assert.equal(m.active(),false)
  let previous=n.HipL.quaternion.clone(),min=1,max=-1
  for(let frame=0;frame<180;frame++){
   update(frame<70?0:frame<112?1:-1,frame<112?1:-1)
   pose('idle')
   const twist=n.HipL.rotation.x-n.HipR.rotation.x
   min=Math.min(min,twist);max=Math.max(max,twist)
   assert.ok(previous.angleTo(n.HipL.quaternion)<.12)
   previous.copy(n.HipL.quaternion)
  }
  assert.ok(max-min>.7&&n.KneeL.rotation.x!==n.KneeR.rotation.x)
  assert.ok(root.position.x<0&&root.rotation.z>0&&n.Torso.rotation.y!==0)
  const q=n.KneeL.quaternion.clone(),time=m.clock()
  pose('idle')
  assert.ok(n.KneeL.quaternion.equals(q))
  assert.equal(m.clock(),time)
  assert.equal(m.active({id:'justiceEX'}),false)
  for(let i=0;i<120;i++)update(0,0)
  assert.equal(m.active(),false)
  m.reset()
  near(root.position.length(),0)
  near(root.quaternion.w,1)
  near(m.clock(),0)
  update(1,0,false,{},true)
  pose('idle')
  assert.ok(root.position.x>0)
  near(root.quaternion.w,1)
  near(n.HipL.quaternion.w,1)
 })
 test(unit+' replaces hover trim with confirmed open outlets and meters a bank reversal',()=>{
  const {r,n,jets,update,pose}=setup(unit)
  const key=r.soles.L[0]
  const ignition=()=>r.jet(key,.71,'cyan',1,1)
  update(0,1)
  pose('idle',.9,ignition)
  assert.equal(jets.size,0)
  update(1,1,true)
  pose('flight',.7,ignition)
  near(jets.get(key).k,.71)
  for(let i=0;i<120;i++)update(1,1,true)
  pose('flight',5,ignition)
  for(const s of sides)for(const port of [...r.soles[s],...r.drives[s]])assert.equal(jets.get(port)?.mode,1)
  assert.ok(jets.get(key).k>jets.get(r.soles.R[0]).k)
  if(unit==='destiny')assert.ok(jets.has('CalfR'))
  if(unit==='legend')assert.ok(!jets.has('JetL')&&jets.has('JetUpperR'))
  if(unit==='infinite-justice'){
   assert.equal(jets.size,8)
   const seat=n.Torso.worldToLocal(r.world('Head',0,-.635,0))
   near(seat.x,0);near(seat.y,1.435);near(seat.z,.13)
  }
  for(let i=0;i<4;i++)update(-1,-1,true)
  pose('flight',5)
  if(unit==='legend')assert.ok(jets.has('CalfSideL')&&jets.has('MantleOutletL')&&!jets.has('CalfSideR'))
 })
}

test('Justice cuts back the carrier jet when the rifle stance brings a heel into its path',()=>{
 const {r,n,jets,update,pose}=setup('infinite-justice')
 for(let i=0;i<100;i++)update(0,0,true)
 pose('rifle')
 const local=n.JetR.worldToLocal(r.world('FootR',0,-.34,-.445))
 assert.ok(Math.hypot(local.x,local.y)<.38)
 const {k,length}=jets.get('JetR')
 assert.ok(length*(.24+.76*Math.sqrt(k))*(1+.39*k)<-local.z-.3)
})

for(const unit of units.slice(0,2))test(unit+' carries only the held left guard through rifle recoil',()=>{
 const {n,guards,update,pose}=setup(unit)
 const key=unit==='destiny'?'GuardL':'Guard'
 update(0,0,false,{guarding:true})
 pose('guard',1.95,r=>{
  r.rot('Torso',0,-.42,.16)
  r.rot('ArmL',-1.23,0,.16)
  r.rot('ElbowL',-.32,.27,-.5)
 })
 const normal=()=>new Vector3(0,0,1).transformDirection(n[key].matrixWorld)
 const facing=normal()
 update(0,0,false,{guarding:true})
 pose('rifle',1.98,r=>{
  r.rot('Unit',.027,.16,-.185)
  r.rot('ArmR',-.71)
 })
 assert.deepEqual(guards,[[key,1]])
 near(normal().distanceTo(facing),0)
 near(n.ArmR.rotation.x,-.71)
 for(let i=0;i<20;i++)update(0,0)
 pose('rifle')
 assert.equal(guards.length,0)
 near(n.ArmL.quaternion.w,1)
})

for(const unit of units)test(unit+' transfers the rifle in flight and retraces a partially released grip',()=>{
 const {r,n,m,update,pose}=setup(unit)
 const state={active:'flight',stowed:false}
 const parent=n.Rifle.parent
 const key=unit==='destiny'?'Torso':unit==='legend'?'Clamp':'RifleStore'
 const seat=unit==='destiny'?new Vector3(-.055,-.86,-.765):new Vector3()
 function tick(stow){
  state.stowed=stow
  update(0,0,true,state)
  pose('flight',5)
  assert.equal(n.Rifle.parent,parent)
  return n[key].worldToLocal(r.world('Rifle'))
 }
 const home=tick(false),path=[home]
 for(let i=0;i<32;i++)path.push(tick(true))
 assert.ok(!m.drawn()&&path[32].distanceTo(home)>.1&&path[32].distanceTo(seat)>.1)
 for(let i=31;i>=0;i--)near(tick(false).distanceTo(path[i]),0)
 for(let i=0;i<100;i++)tick(true)
 near(tick(true).distanceTo(seat),0)
 assert.equal(m.drawn(),false)
 for(let i=0;i<100;i++)tick(false)
 near(tick(false).distanceTo(home),0)
 assert.equal(m.drawn(),true)
})

test('airborne rifle handoff retains the wing pose, settles the barrel and eases into landing',()=>{
 const {n,update,pose}=setup('infinite-justice')
 const state={active:'flight'}
 for(let i=0;i<120;i++)update(0,0,true,state)
 pose('flight',5,r=>{
  r.move('Unit',0,.312,1)
  r.rot('Unit',.46)
  r.rot('WingL',0,-1.4)
  r.rot('ArmR',.21)
 })
 const start=n.Unit.position.clone(),rotation=n.Unit.quaternion.clone()
 state.active='rifle'
 function tick(f,air){
  update(0,0,air,state)
  pose('rifle',f/60,r=>r.rot('ArmR',-.8))
 }
 tick(0,true)
 near(n.Unit.position.distanceTo(start),0)
 near(n.Unit.quaternion.angleTo(rotation),0)
 near(n.WingL.rotation.y,-1.4)
 for(let i=1;i<=20;i++)tick(i,true)
 near(n.ArmR.rotation.x,-.8)
 near(n.Unit.position.z,1)
 near(n.WingL.rotation.y,-1.4)
 tick(21,false)
 near(n.WingL.rotation.y,-1.4)
 for(let i=22;i<=29;i++)tick(i,false)
 assert.ok(n.WingL.rotation.y> -1.4&&n.WingL.rotation.y<0)
 for(let i=30;i<=90;i++)tick(i,false)
 near(n.WingL.rotation.y,0)
 near(n.Unit.position.z,0)
})

test('a dash gains travel only on the boost beat and preserves its own ignition',()=>{
 const {root,update,pose,jets}=setup('destiny')
 const state={active:'dash',t:.8}
 for(let f=0;f<30;f++)update(1,0,false,state)
 const before=root.position.x
 update(1,0,false,state)
 const cruise=root.position.x-before
 state.t=1.51
 for(let f=0;f<8;f++)update(1,0,false,state)
 const firing=root.position.x
 update(1,0,false,state)
 assert.ok(root.position.x-firing>1.42*cruise)
 pose('dash',state.t,r=>r.jet('JetL',.94,'blue',4.3,2))
 assert.deepEqual(jets.get('JetL'),{k:.94,length:4.3,mode:2})
})

for(const unit of units)test(unit+' carries the live latch through a guard and can draw partway back',()=>{
 const {r,n,m,update,pose}=setup(unit)
 const state={active:'flight',railTime:0,stowed:false,guarding:false}
 function tick(){
  update(0,0,true,state)
  pose(state.active,state.guarding?1.95:5)
  return n.Unit.worldToLocal(r.world('Rifle'))
 }
 for(let i=0;i<100;i++)tick()
 state.stowed=true
 for(let i=0;i<29;i++)tick()
 const half=tick()
 near(state.railTime,.5)
 state.guarding=true
 state.active='guard'
 assert.ok(tick().distanceTo(half)<.3)
 near(state.railTime,31/60)
 state.drawing=true
 state.stowed=false
 tick()
 near(state.railTime,.5)
 for(let i=0;i<34;i++)tick()
 assert.ok(m.drawn())
 near(state.railTime,0)
 state.stowed=true
 state.drawing=false
 for(let i=0;i<100;i++)tick()
 const hand=r.world('HandR'),tip=r.world('Rifle')
 state.active='flight'
 state.guarding=false
 tick()
 near(hand.distanceTo(r.world('HandR')),0)
 near(tip.distanceTo(r.world('Rifle')),0)
})

test('an airborne counter keeps real engines running until landing before a signal',()=>{
 const {update,pose,jets,n}=setup('legend')
 const state={active:'flight',landing:false}
 for(let i=0;i<120;i++)update(0,0,true,state)
 pose('flight',5,r=>r.move('Unit',0,.312,1))
 state.active='aegis'
 update(0,0,true,state)
 pose('aegis',1.68)
 assert.ok(jets.has('JetUpperR')&&jets.has('JetLowerR'))
 state.landing=true
 for(let i=0;i<70;i++){
  update(0,0,true,state)
  pose('aegis',1.68)
 }
 near(n.Unit.position.z,0)
 assert.equal(jets.size,0)
})

test('Legend lowers the aimed barrel before the airborne handoff to the rifle clamp',()=>{
 const {update,pose,n,m}=setup('legend')
 const state={active:'rifle',railTime:0,stowed:false}
 function tick(){
  update(0,0,true,state)
  pose(state.active,state.stowed?5:1.2,r=>{
   if(!state.stowed){
    r.rot('ArmR',-.8)
    r.move('RifleSlide',0,0,.33)
   }
  })
 }
 for(let i=0;i<60;i++)tick()
 state.active='flight'
 state.stowed=true
 tick()
 near(n.RifleSlide.position.z,.33)
 near(n.ArmR.rotation.x,-.8)
 for(let i=0;i<10;i++)tick()
 assert.ok(n.RifleSlide.position.z>0&&n.RifleSlide.position.z<.33)
 assert.ok(n.ArmR.rotation.x>-.8&&n.ArmR.rotation.x<0)
 near(state.railTime,0)
 for(let i=0;i<15;i++)tick()
 near(n.RifleSlide.position.z,0)
 near(state.railTime,26/60-.24)
 assert.ok(!m.drawn())
})

for(const unit of units)test(unit+' draws from the seated latch on the first flight frame',()=>{
 const {r,update,pose,m}=setup(unit)
 const state={active:unit==='destiny'?'holster':'stowed',railTime:0,stowed:true}
 update(0,0,false,state)
 // The controller changes the clip after the update, as soon as the
 // ground latch finishes. The next command lands before another tick.
 state.active='flight'
 pose('flight',0)
 const seated=r.world('Rifle'),duration=state.railTime
 state.drawing=true
 state.stowed=false
 state.landing=true
 update(0,0,true,state)
 pose('flight',0)
 near(state.railTime,duration-1/60)
 assert.ok(!m.drawn()&&seated.distanceTo(r.world('Rifle'))<.04)
 for(let f=0;f<100;f++)update(0,0,true,state)
 assert.ok(m.drawn())
})
