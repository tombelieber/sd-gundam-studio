import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,Quaternion,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {registerHooks} from 'node:module'

// Resolve the browser-side radiator imports for the duration of module loading.
const hook=registerHooks({
 resolve(specifier,context,next){
  if(specifier==='./fans.json')return {...next(specifier,context),importAttributes:{type:'json'}}
  return next(specifier==='./stage/effects'?'./stage/effects.js':specifier,context)
 }
})
const {actions,animate}=await import('./destiny.js').finally(()=>hook.deregister())

const {PI}=Math
const sides=[['L',1],['R',-1]]
const neutral=new Quaternion()

// Physical pivot chain under a rotated, translated model. Use the Studio
// driver and the same bind reset for sequential playback and random seeks.
function fixture(){
 const root=new Group()
 root.position.set(.22,1.5,-.61)
 root.rotation.set(.12,.72,-.28)
 function part(parent,name,x=0,y=0,z=0){
  const obj=new Group()
  obj.name=name
  obj.position.set(x,y,z)
  parent.add(obj)
  return obj
 }
 const unit=part(root,'Unit'),body=part(unit,'Torso'),pack=part(body,'Pack',0,.71,-1)
 const waist=part(unit,'Waist')
 part(body,'Head',0,1.079,.058)
 const cannon=part(pack,'Cannon',1.76,.88,-.422)
 cannon.rotation.x=-PI
 const hinge=part(cannon,'CannonFold',-.95,2.49,-.173)
 hinge.rotation.x=PI
 part(hinge,'CannonTip',0,2.032,.218).rotation.x=-PI/2
 part(cannon,'CannonGrip',-.728,1.06,-.286).rotation.z=-PI
 for(const [side,s] of sides){
  const left=side==='L'
  part(pack,'Jet'+side,0,left?-.17:-.44,-.923)
  part(pack,'Wing'+side,s*1.19,.34,-.38)
  const hip=part(unit,'Hip'+side,s*.54,-.47)
  const knee=part(hip,'Knee'+side,0,-.89)
  part(knee,'Foot'+side,0,-1.04)
  part(knee,'Cuff'+side,0,-1.04)
  part(waist,'SkirtFront'+side,s*.48,-.132,.376)
  part(waist,'SkirtRear'+side,s*.48,-.132,-.376)
  part(body,'Shoulder'+side,s*1.26,.63)
  const arm=part(body,'Arm'+side,s*1.26,.63)
  arm.rotation.z=s*.23
  const elbow=part(arm,'Elbow'+side,0,-.79)
  elbow.rotation.x=left?-.2:-PI/2
  const hand=part(elbow,'Hand'+side,0,-.76)
  if(left)part(elbow,'Shield',.42,-.57,.19).rotation.y=1.1
  else{
   hand.rotation.x=PI/2
   const gun=part(hand,'Rifle',0,.04,.348)
   part(gun,'Foregrip',0,.124,.813)
   part(gun,'Scope',0,.46,.46)
   part(gun,'RifleTip',0,.334,2.163)
  }
  const palm=part(hand,'PalmFrame'+side,s*.224,left?-.26:.04,left?-.282:.036)
  palm.quaternion.set(-.5,-s*.5,s*.5,.5)
  part(palm,'Palma'+side,0,-.28,.145)
  part(palm,'Thumb'+side,s*.119,-.181,.057)
  for(let i=0;i<4;i++){
   part(pack,'Vane'+i+side,s*1.19,.34,-.38)
   const digit=i+side
   const finger=part(palm,'Finger'+digit,s*(.15-.1*i),-.451,.08)
   const knuckle=part(finger,'Knuckle'+digit,0,-.23)
   finger.rotation.x=knuckle.rotation.x=-1.42
   part(knuckle,'Tip'+digit,0,-.242).rotation.x=-1.25
  }
 }
 const r=rig(root)
 function sample(id,frame){
  const clip=actions.find(a=>a.id===id),t=frame/60
  const beams=[],sounds=[],jets=[]
  Object.assign(r,{
   beam:(...v)=>beams.push(v),sound:(...v)=>sounds.push(v),
   jet:(name,k)=>{if(k>.001)jets.push(name)},glow(){},spark(){}
  })
  r.reset()
  restMotion(r,'destiny',id,t,clip.duration)
  animate(r,id,t,clip.duration)
  root.updateMatrixWorld(true)
  return {beams,sounds,jets}
 }
 const axis=key=>new Vector3(0,0,1).transformDirection(r.n[key].matrixWorld)
 const local=(frame,key,x,y,z)=>r.n[frame].worldToLocal(r.world(key,x,y,z))
 return {r,axis,local,sample,root}
}

test('one deployed left bore, then a gold line followed by a red shaft',()=>{
 const {r,sample,axis,local,root}=fixture()
 const forward=new Vector3(0,0,1).applyQuaternion(root.quaternion)
 const grip=new Vector3(0,-.312,.224)
 for(let f=0;f<=366;f++){
  const {beams,jets,sounds}=sample('cannon',f)
  const active=f>=138&&f<=261
  assert.equal(beams.length,Number(active))
  if(f>=63&&f<=303)assert.ok(local('PalmFrameL','CannonGrip',-.286,0,-.278).distanceTo(grip)<1e-6)
  if(!active)continue
  assert.equal(beams[0][0],'CannonTip')
  assert.equal(beams[0][2],f<180?'gold':'red')
  assert.ok(axis('CannonTip').dot(forward)>.985)
  assert.ok(axis('RifleTip').dot(forward)<.85)
  assert.ok(r.n.CannonFold.quaternion.angleTo(neutral)<1e-6)
  assert.deepEqual(jets,['JetL','JetR'])
  assert.deepEqual(sounds.filter(s=>s[2]==='CannonTip'),[['charge',2.3,'CannonTip'],['burst',3,'CannonTip']])
 }
})

test('two open palms fire forty frames apart with the folded rifle behind the waist',()=>{
 const {r,sample,axis,local,root}=fixture()
 const forward=new Vector3(0,0,1).applyQuaternion(root.quaternion)
 const seated=new Vector3(-.055,-.86,-.765)
 for(let f=0;f<=270;f++){
  const {beams,sounds}=sample('palma',f)
  const name=f>=90&&f<=113?'PalmaR':f>=130&&f<=153?'PalmaL':null
  assert.deepEqual(beams.map(b=>b[0]),name?[name]:[])
  if(!name)continue
  assert.equal(beams[0][2],'cyan')
  assert.ok(axis(name).dot(forward)>.99)
  assert.ok(local('Torso','Rifle').distanceTo(seated)<1e-6)
  assert.ok(Math.abs(r.n.Scope.rotation.z-PI/2)<1e-6)
  assert.ok(Math.abs(r.n.Foregrip.rotation.x+PI/2)<1e-6)
  const cue=sounds.find(s=>s[2]===name)
  assert.equal(cue[0],'beam')
  assert.equal(Math.round(cue[1]*60),name==='PalmaR'?90:130)
  for(const [side] of sides){
   // The right hand starts relaxing during the left shot's tail.
   if(side==='R'&&f>=150)continue
   for(let i=0;i<4;i++){
    for(const segment of ['Tip','Knuckle']){
     assert.ok(r.n[segment+i+side].quaternion.angleTo(neutral)<1e-6)
    }
   }
  }
 }
})

test('non-firing state previews, smooth transfers, and deterministic return after a seek',()=>{
 const {r,sample}=fixture()
 const tracked=['Rifle','Cannon','CannonFold','HandL','HandR','PalmFrameL','PalmFrameR']
 for(const id of ['cannon','palma','cannonReady','holster']){
  const duration=actions.find(a=>a.id===id).duration
  const last=Math.round(60*duration)
  const reference=Object.values(r.n)
  sample(id,0)
  const start=reference.map(n=>n.matrixWorld.clone())
  const prev=tracked.map(k=>r.n[k].quaternion.clone())
  for(let f=1;f<=last;f++){
   const {beams}=sample(id,f)
   if(id==='cannonReady'||id==='holster')assert.deepEqual(beams,[])
   tracked.forEach((key,j)=>{
    const rotation=r.n[key].quaternion
    assert.ok(rotation.angleTo(prev[j])<.39,key+' at '+f)
    prev[j].copy(rotation)
   })
  }
  if(id==='cannon'||id==='palma')reference.forEach((n,j)=>{
   n.matrixWorld.elements.forEach((value,k)=>assert.ok(Math.abs(value-start[j].elements[k])<1e-6,n.name))
  })
  sample('cannon',181)
  sample('palma',140)
  sample(id,0)
  reference.forEach((n,j)=>assert.ok(n.matrixWorld.equals(start[j]),n.name))
 }
})
