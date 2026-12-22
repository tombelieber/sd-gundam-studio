import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {Group,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion,commonFor} from './common.js'

const hook=registerHooks({
 resolve(name,context,next){
  if(name==='./fans.json')return {...next(name,context),importAttributes:{type:'json'}}
  return next(name==='./stage/effects'?'./stage/effects.js':name,context)
 }
})
const {animate,actions}=await import('./destiny.js').finally(()=>hook.deregister())
const clips=actions.concat(commonFor('destiny'))
const {PI}=Math

// The two gold projectors are on the hand backs. The forearm plate rides a
// different bearing. Move the model off-axis to expose any scene-space aim.
function fixture(){
 const model=new Group()
 model.position.set(-.67,.8,1.15)
 model.rotation.set(.22,-.91,.14)
 function pivot(parent,name,x=0,y=0,z=0){
  const p=new Group()
  p.name=name
  p.position.set(x,y,z)
  parent.add(p)
  return p
 }
 const unit=pivot(model,'Unit'),body=pivot(unit,'Torso')
 const pack=pivot(body,'Pack',0,.71,-1)
 pivot(body,'Head',0,1.079,.058)
 for(const [side,s] of [['L',1],['R',-1]]){
  const left=s>0
  const hip=pivot(unit,'Hip'+side,s*.54,-.47),knee=pivot(hip,'Knee'+side,0,-.89)
  for(const key of ['Foot','Cuff'])pivot(knee,key+side,0,-1.04)
  for(const key of ['SkirtFront','SkirtRear'])pivot(unit,key+side)
  pivot(pack,'Wing'+side,s*1.19,.34,-.38)
  const arm=pivot(body,'Arm'+side,s*1.26,.63)
  arm.rotation.z=s*.23
  pivot(body,'Shoulder'+side,s*1.26,.63)
  const elbow=pivot(arm,'Elbow'+side,0,-.79),hand=pivot(elbow,'Hand'+side,0,-.76)
  elbow.rotation.x=left?-.2:-PI/2
  const palm=pivot(hand,'PalmFrame'+side,s*.224,left?-.26:.04,left?-.282:.036)
  palm.quaternion.set(-.5,-s*.5,s*.5,.5)
  pivot(palm,'Guard'+side,0,-.308,-.2).rotation.y=PI
  pivot(palm,'Thumb'+side,s*.119,-.181,.057)
  for(let i=0;i<4;i++){
   pivot(pack,'Vane'+i+side)
   const finger=pivot(palm,'Finger'+i+side)
   const knuckle=pivot(finger,'Knuckle'+i+side)
   finger.rotation.x=knuckle.rotation.x=-1.42
   pivot(knuckle,'Tip'+i+side).rotation.x=-1.25
  }
  if(left){
   const shield=pivot(elbow,'Shield',.42,-.57,.19)
   shield.rotation.y=1.1
   pivot(shield,'ShieldTop')
   pivot(shield,'ShieldBottom')
  }else{
   hand.rotation.x=PI/2
   const gun=pivot(hand,'Rifle',0,.04,.348)
   pivot(gun,'Scope',0,.46,.46)
   pivot(gun,'Foregrip',0,.124,.813)
  }
 }
 const r=rig(model),n=r.n
 const spindle=new Vector3(0,0,1).applyQuaternion(n.Shield.quaternion)
 function sample(id,t){
  const {duration}=clips.find(a=>a.id===id)
  const sounds=[],fields=[],flashes=[]
  Object.assign(r,{
   sound:(...a)=>sounds.push(a),shield:(...a)=>fields.push(a),glow:p=>flashes.push(p.clone())
  })
  r.reset()
  restMotion(r,'destiny',id,t,duration)
  animate(r,id,t,duration)
  model.updateMatrixWorld(true)
  assert.ok(n.Shield.position.distanceTo(new Vector3(.42,-.57,.19))<1e-8)
  assert.ok(new Vector3(0,0,1).applyQuaternion(n.Shield.quaternion).dot(spindle)>.999999)
  return {fields,sounds,flashes}
 }
 return {r,n,model,sample}
}

test('upper and lower shield rails start in sequence, with no optical field',()=>{
 const {sample,n}=fixture()
 let top=0,bottom=0
 for(let frame=0;frame<=102;frame++){
  const {fields,sounds}=sample('shieldLong',frame/60)
  assert.equal(fields.length,0)
  assert.ok(sounds.some(([kind,at,key])=>kind==='servo'&&key==='Shield'&&at===.67))
  const a=n.ShieldTop.position.y,b=-n.ShieldBottom.position.y
  assert.ok(a>=top&&a-top<.021&&b>=bottom&&b-bottom<.021)
  if(frame===45)assert.ok(a>0&&b===0)
  top=a
  bottom=b
 }
 assert.equal(top,.34)
 assert.equal(bottom,.34)
})

test('the trigger rides the palm behind the hip and the rifle settles on the rear latch',()=>{
 const {sample,r,n}=fixture()
 for(const id of ['holster','dualSolidus']){
  const grip=new Vector3(0,-.312,.224)
  const rear=new Vector3(-.055,-.86,-.765)
  let axis
  for(let frame=0;frame<=78;frame++){
   const t=frame/60
   sample(id,t)
   const point=r.world('Rifle')
   if(t<=.655){
    assert.ok(n.PalmFrameR.worldToLocal(point.clone()).distanceTo(grip)<1e-6)
    if(frame===39)assert.ok(n.Torso.worldToLocal(point).z<-.95)
   }
   const next=new Vector3(0,0,1).transformDirection(n.Rifle.matrixWorld)
   if(axis)assert.ok(axis.angleTo(next)<.24)
   axis=next
   if(t>=1.279){
    assert.ok(n.Torso.worldToLocal(point).distanceTo(rear)<1e-6)
    assert.ok(Math.abs(n.Foregrip.rotation.x+PI/2)<1e-6)
    assert.ok(Math.abs(n.Scope.rotation.z-PI/2)<1e-6)
    if(id==='holster'){
     assert.ok(n.ElbowR.rotation.x>-.55)
     assert.ok(n.Finger2R.rotation.x>-1.2)
    }
   }
  }
 }
})

for(const id of ['solidus','dualSolidus','guard'])test(id+' lights only the aligned glove ports',()=>{
 const {sample,n,model,r}=fixture()
 const before=Object.values(n).map(o=>o.quaternion.clone())
 const {duration,hero}=clips.find(c=>c.id===id)
 const pair=id==='dualSolidus',forward=new Vector3(0,0,1).applyQuaternion(model.quaternion)
 const expected=pair?['GuardL','GuardR']:['GuardL']
 const pose=()=>Object.values(n).flatMap(o=>o.matrixWorld.toArray())
 sample(id,0)
 const start=pose()
 for(let f=0;f<=duration*60;f++){
  const t=f/60,{fields,sounds,flashes}=sample(id,t)
  for(const p of flashes)assert.ok(expected.some(key=>p.distanceTo(r.world(key))<1e-6))
  assert.equal(n.ShieldTop.position.y,0)
  assert.equal(n.ShieldBottom.position.y,0)
  Object.values(n).forEach((o,i)=>{
   if(f)assert.ok(o.quaternion.angleTo(before[i])<.27,o.name+' at '+f)
   before[i].copy(o.quaternion)
  })
  if(pair&&t>=1.279){
   const seat=n.Torso.worldToLocal(r.world('Rifle'))
   assert.ok(seat.distanceTo(new Vector3(-.055,-.86,-.765))<1e-7)
  }
  for(const [port,k] of fields){
   assert.ok(expected.includes(port)&&k>0&&k<=1)
   const axis=new Vector3(0,0,1).transformDirection(n[port].matrixWorld)
   assert.ok(forward.dot(axis)>.999999)
   const [,at,,,length]=sounds.find(([kind,,key])=>kind==='field'&&key===port)
   assert.ok(t>=at&&t<=at+length+1e-8)
  }
 }
 if(id==='guard')assert.deepEqual(pose(),start)
 const {fields}=sample(id,hero)
 assert.deepEqual(fields.map(([key])=>key),expected)
 assert.ok(fields.every(([,k])=>k>.96))
 if(pair)assert.ok(r.world('GuardL').distanceTo(r.world('GuardR'))>2.2)
 const reference=pose()
 sample('shieldLong',1.6)
 sample(id,hero)
 assert.deepEqual(pose(),reference)
})
