import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {Group,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'

const resolver=registerHooks({
 resolve(name,context,next){
  if(name==='./fans.json')return {...next(name,context),importAttributes:{type:'json'}}
  return next(name==='./stage/effects'?'./stage/effects.js':name,context)
 }
})
const {animate,actions}=await import('./destiny.js').finally(()=>resolver.deregister())
const ids=['sword','blast','arondight','arondightEX','palmaSword']
const {PI}=Math
const channels=['Sword','SwordFold','SwordGuardFront','SwordGuardRear','HandR','HandL','PalmFrameR','PalmFrameL','Rifle']
const vector=(...xyz)=>new Vector3(...xyz)
function near(actual,expected,tol=1e-6){
 assert.ok(actual.distanceTo(expected)<tol,actual.toArray()+' vs '+expected.toArray())
}

// Bind axes and eccentric clevises of the exported prop. A transformed
// scene catches accidental comparisons between scene, arm and rack space.
function fixture(){
 const root=new Group()
 root.position.set(-.72,1.44,.21)
 root.rotation.set(.13,.49,-.16)
 function pivot(parent,name,x=0,y=0,z=0){
  const joint=new Group()
  joint.name=name
  joint.position.set(x,y,z)
  parent.add(joint)
  return joint
 }
 const unit=pivot(root,'Unit'),body=pivot(unit,'Torso')
 const pack=pivot(body,'Pack',0,.71,-1)
 pivot(body,'Head',0,1.079,.058)
 const blade=pivot(pack,'Sword',-.78,.6,-.085)
 blade.rotation.z=-PI
 const hinge=pivot(blade,'SwordFold',0,1.72,-.125)
 hinge.rotation.x=-PI
 pivot(blade,'SwordBase',0,.471,-.112)
 pivot(hinge,'SwordEnd',0,1.39,.013)
 pivot(hinge,'SwordPoint',0,2.43,.295)
 pivot(blade,'SwordGuardFront',0,.415,.252).rotation.x=-PI/2
 pivot(blade,'SwordGuardRear',0,.415,-.133).rotation.x=PI/2
 for(const s of [-1,1]){
  const left=s>0,side=left?'L':'R'
  const hip=pivot(unit,'Hip'+side,s*.54,-.47)
  const knee=pivot(hip,'Knee'+side,0,-.89)
  for(const id of ['Foot','Cuff','CalfHood','CalfPivot'])pivot(knee,id+side)
  for(const id of ['SkirtFront','SkirtRear'])pivot(unit,id+side)
  pivot(pack,'Wing'+side)
  pivot(body,'Shoulder'+side,s*1.26,.63)
  const upper=pivot(body,'Arm'+side,s*1.26,.63)
  upper.rotation.z=s*.23
  const elbow=pivot(upper,'Elbow'+side,0,-.79)
  elbow.rotation.x=left?-.2:-PI/2
  const wrist=pivot(elbow,'Hand'+side,0,-.76)
  if(left)pivot(elbow,'Shield',.42,-.57,.19).rotation.y=1.1
  else{
   wrist.rotation.x=PI/2
   const gun=pivot(wrist,'Rifle',0,.04,.348)
   pivot(gun,'Foregrip')
   pivot(gun,'Scope')
  }
  const palm=pivot(wrist,'PalmFrame'+side,s*.224,left?-.26:.04,left?-.282:.036)
  palm.quaternion.set(-.5,-s*.5,s*.5,.5)
  pivot(palm,'Thumb'+side)
  pivot(palm,'Palma'+side,0,-.28,.145)
  for(let i=0;i<4;i++){
   pivot(pack,'Vane'+i+side)
   const finger=pivot(palm,'Finger'+i+side,s*(.15-.1*i),-.451,.08)
   const knuckle=pivot(finger,'Knuckle'+i+side,0,-.23)
   const tip=pivot(knuckle,'Tip'+i+side,0,-.242)
   finger.rotation.x=knuckle.rotation.x=-1.42
   tip.rotation.x=-1.25
  }
 }
 const r=rig(root)
 function sample(id,t){
  const events=[],duration=actions.find(a=>a.id===id).duration
  for(const fn of ['line','beam','glow','jet','spark','sound']){
   r[fn]=(...args)=>events.push([fn,...args.map(v=>v?.isVector3?v.clone():v)])
  }
  r.reset()
  restMotion(r,'destiny',id,t,duration)
  animate(r,id,t,duration)
  root.updateMatrixWorld(true)
  return events
 }
 const local=(parent,key,...v)=>r.n[parent].worldToLocal(r.world(key,...v))
 const pose=()=>channels.map(key=>r.n[key].matrixWorld.elements.slice())
 return {r,sample,local,pose}
}

test('five continuous clips keep one rack, a locked waist catch and an energized cutting edge',()=>{
 const {r,sample,local}=fixture()
 for(const id of ids){
  const {duration}=actions.find(a=>a.id===id)
  let previous
  for(let i=0;i<=Math.round(duration*60);i++){
   const t=i/60,time=id==='sword'?t:Math.min(t,duration-t)
   const events=sample(id,t)
   const lines=events.filter(e=>e[0]==='line')
   assert.ok(lines.length<=64)
   const edge=lines.filter(e=>e[4]==='pink'&&e[5]>=.09)
   assert.equal(edge.length,Number(time>2.707))
   if(edge.length){
    near(edge[0][1],r.world('SwordBase'))
    near(edge[0][2],r.world('SwordBase').lerp(r.world('SwordEnd'),edge[0][3]))
   }
   if(time>1.28)near(local('Torso','Rifle'),vector(-.055,-.86,-.765))
   if(time<=1.10)near(local('Pack','Sword'),vector(-.78,.6,-.085))
   if(time>2.698)near(local('Sword','SwordEnd'),vector(0,3.11,-.112))
   const free=id==='arondightEX'&&t>3.46&&t<8.2||id==='palmaSword'&&time>3.25
   if(time>=2.112&&!free)near(local('HandR','Sword'),vector(0,.024,.348))
   if(id==='palmaSword'&&time>=3.788)near(local('PalmFrameL','Sword'),vector(-.016,-.312,.224))
   if(id==='blast'&&t>=3.66&&t<=4.25)near(local('PalmFrameL','Sword'),vector(.501,-.312,.224),.0001)
   if(previous)for(const key of channels){
    assert.ok(previous[key].q.angleTo(r.n[key].quaternion)<.78,id+' '+i+' '+key)
    assert.ok(previous[key].p.distanceTo(r.n[key].position)<.8,id+' '+i+' '+key)
   }
   previous=Object.fromEntries(channels.map(key=>[key,{q:r.n[key].quaternion.clone(),p:r.n[key].position.clone()}]))
  }
 }
})

test('EX drops the handle, drives the cap with the fist, alternates ports and catches the same prop',()=>{
 const {sample,local}=fixture()
 sample('arondightEX',4.19)
 assert.ok(local('HandR','Sword').length()>2)
 const hit=sample('arondightEX',5.6)
 near(local('PalmFrameR','Sword',0,-.453,0),vector(0,-.426,-.1876))
 assert.ok(hit.some(e=>e[0]==='glow'&&e[3]==='amber'))
 for(const [id,t,port] of [['arondightEX',6.6,'PalmaR'],['arondightEX',7.28,'PalmaL'],['palmaSword',5,'PalmaR']]){
  const beams=sample(id,t).filter(e=>e[0]==='beam')
  assert.deepEqual(beams.map(e=>e[1]),[port])
 }
 assert.ok(!sample('palmaSword',5.62).some(e=>e[0]==='beam'))
 sample('arondightEX',8.58)
 near(local('HandR','Sword'),vector(0,.024,.348))
})

test('the EX arc follows earlier physical edge positions and survives reverse seeks',()=>{
 const {r,sample,pose}=fixture()
 const t=8.57
 const first=sample('arondightEX',t)
 const state=pose()
 const trace=first.filter(e=>e[0]==='line'&&e[4]==='pink'&&e[5]<.04)
 assert.equal(trace.length,18)
 near(trace[0][1],r.world('SwordEnd'))
 for(let i=0;i<trace.length;i++){
  sample('arondightEX',t-.007*(i+1))
  near(trace[i][2],r.world('SwordEnd'))
 }
 for(const id of ids)sample(id,actions.find(a=>a.id===id).hero)
 assert.deepEqual(sample('arondightEX',t),first)
 assert.deepEqual(pose(),state)
})

test('joint, thrust and blade cues follow the mechanism and terminate inside each clip',()=>{
 const {sample}=fixture()
 for(const id of ids){
  const clip=actions.find(a=>a.id===id)
  const sounds=sample(id,0).filter(e=>e[0]==='sound')
  assert.ok(sounds.some(e=>e[1]==='servo'&&e[3]==='SwordFold'))
  const field=sounds.find(e=>e[1]==='field'&&e[3]==='SwordBase')
  assert.equal(field[4],'blade')
  assert.ok(Math.abs(field[2]+field[5]-(clip.duration-(id==='sword'?0:2.707)))<1e-8)
  if(id!=='sword')assert.ok(sounds.some(e=>e[1]==='thrust'))
 }
})


test('at 240 Hz the stowed rifle stays seated through the wrist reversals',()=>{
 const {local,sample}=fixture()
 for(const [id,lo,hi] of [['arondightEX',5.8,8.38],['palmaSword',4.09,6.15]]){
  for(let i=Math.ceil(lo*240);i<=hi*240;i++){
   sample(id,i/240)
   near(local('Torso','Rifle'),vector(-.055,-.86,-.765))
   near(local('Torso','Rifle',0,0,1),vector(-1.055,-.86,-.765))
  }
 }
})
