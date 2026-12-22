// Optional full-rig qualification against the same input directory as verify.mjs.
// The unit tests in pose-editor.test.mjs also run without model files.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {join} from 'node:path'
import {Matrix4,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {poseCatalog} from './pose-catalog.js'
import {poseRig} from './pose-rig.js'

const source=process.env.TRIO_MODELS
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
async function loadLibrary(){
 const hook=registerHooks({
  resolve(name,context,next){
   if(name==='./fans.json')return {...next(name,context),importAttributes:{type:'json'}}
   return next(name==='./stage/effects'?'./stage/effects.js':name,context)
  }
 })
 return (await import('./library.js').finally(()=>hook.deregister())).library
}
const library=source&&await loadLibrary()

async function load(unit){
 const bytes=readFileSync(join(source,unit,'model.glb'))
 const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
 const pivots=new Set()
 // A multi-material glTF solid has a group between the primitive and its
 // pivot. Walk up from the holder, just as the enamel surface import does.
 model.traverse(mesh=>{
  if(!mesh.isMesh)return
  const holder=mesh.userData.plate?mesh:mesh.parent
  for(let p=holder.parent;p&&p!==model;p=p.parent)pivots.add(p.name)
 })
 const r=rig(model)
 const all=Object.values(r.n)
 Object.assign(r,{sound(){},glow(){},jet(){},spark(){},line(){},beam(){},shield(){},cable(){}})
 const {actions,score}=library[unit]
 const o={edits:new Map(),explode:0}
 const edit=poseRig({app:{r},unit,o,tr:en=>en})
 function sample(clip,t){
  r.reset()
  restMotion(r,unit,clip.id,t,clip.duration)
  score.animate(r,clip.id,t,clip.duration)
  edit.apply(r,clip,t)
 }
 function pose(clip,t=clip.hero){
  sample(clip,t)
  model.updateMatrixWorld(true)
 }
 const at=id=>pose(actions.find(a=>a.id===id))
 const snapshot=()=>all.map(node=>node.matrixWorld.toArray())
 return {model,pivots,r,n:r.n,edit,sample,pose,at,actions,snapshot}
}

function relative(n,part,parent){
 return new Matrix4().copy(n[parent].matrixWorld).invert().multiply(n[part].matrixWorld)
}
function attached(f,id,part,parent,joint,t){
 const {edit,pose,actions,n}=f
 const clip=actions.find(a=>a.id===id)
 edit.reset();pose(clip,t)
 const initial=relative(n,part,parent)
 const start=n[part].matrixWorld.clone()
 edit.rotate(joint,0,-.29);edit.rotate(joint,2,.33)
 pose(clip,t)
 const after=relative(n,part,parent)
 for(let i=0;i<16;i++)near(initial.elements[i],after.elements[i])
 if(parent!=='RifleStore'&&parent!=='Torso'&&parent!=='Clamp')assert.ok(!start.equals(n[part].matrixWorld),part+' must follow '+joint)
}
function detached(f,id,t,part,...joints){
 const {edit,pose,actions,n}=f
 const clip=actions.find(a=>a.id===id)
 edit.reset();pose(clip,t)
 const start=n[part].matrixWorld.clone()
 for(const key of joints)edit.rotate(key,2,.36)
 pose(clip,t)
 for(let i=0;i<16;i++)near(start.elements[i],n[part].matrixWorld.elements[i])
}

// The clip may already have a fast swing. Compare each step of the
// edited handle and tip with the original step at the same instant.
const transfers={
 destiny:[
  ['sword','ArmR','Sword','SwordPoint'],['holster','ArmR','Rifle','RifleTip'],
  ['cannonReady','ArmL','Cannon','CannonTip'],['flashSaber','ArmR','BoomL','BoomTipL'],
  ['flash','ArmR','BoomL','BoomTipL']
 ],
 'infinite-justice':[
  ['linked','ArmR','SaberR','SaberTipR'],['stowed','ArmR','Rifle','RifleTip'],
  ['edgeheld','ArmR','Boomerang','BoomerangTip'],['dual','ArmL','SaberL','SaberTipL']
 ],
 legend:[
  ['linked','ArmR','SaberR','SaberTipR'],['stowed','ArmR','Rifle','RifleTip'],
  ['arsenal','ArmL','Rifle','RifleTip'],['sabers','ArmL','SaberL','SaberTipL']
 ]
}

for(const unit of Object.keys(transfers)){
 test(unit+' transfers weapons smoothly at 60 Hz while the upper arm is edited',{skip:!source},async()=>{
  const {actions,n,edit,sample}=await load(unit)
  for(const [id,arm,handle,tip] of transfers[unit]){
   const clip=actions.find(a=>a.id===id)
   const positions=()=>[n[handle],n[tip]].map(p=>p.getWorldPosition(new Vector3()))
   let original,edited
   for(let frame=0;frame<=Math.ceil(clip.duration*60);frame++){
    const t=Math.min(frame/60,clip.duration)
    edit.reset();sample(clip,t)
    const before=positions()
    edit.rotate(arm,2,25*Math.PI/180);sample(clip,t)
    const after=positions()
    if(frame)for(let i=0;i<2;i++){
     const extra=after[i].distanceTo(edited[i])-before[i].distanceTo(original[i])
     assert.ok(extra<.14,id+' '+(i?tip:handle)+' jumps by '+extra+' at frame '+frame)
    }
    original=before;edited=after
   }
  }
 })
 test(unit+' imported pivots, hand articulation, attachments and exact resampling',{skip:!source},async()=>{
  const f=await load(unit)
  const {n,r,edit,pivots,actions,pose,snapshot}=f
  const names=poseCatalog(unit).flatMap(g=>g.rows.flatMap(item=>[item.name,item.right].filter(Boolean)))
  assert.deepEqual(new Set(names),pivots)
  assert.equal(names.length,pivots.size)
  f.model.rotation.set(.23,-.71,.12)
  f.model.position.set(-1.6,.25,.68)

  for(const key of names){
   edit.reset();r.reset()
   const q=n[key].quaternion.clone()
   edit.rotate(key,1,.21)
   edit.apply(r)
   near(q.angleTo(n[key].quaternion),.21)
  }
  for(const key of edit.controls.keys()){
   edit.reset();r.reset()
   edit.deploy(key,0);edit.apply(r)
   const initial=names.map(k=>{n[k].updateMatrix();return n[k].matrix.clone()})
   r.reset();edit.deploy(key,1);edit.apply(r)
   assert.ok(names.some((k,i)=>{n[k].updateMatrix();return !initial[i].equals(n[k].matrix)}),key+' has no travel')
  }
  const fingers=names.filter(k=>/^(Finger|Knuckle|Thumb|Tip\d[LR])/.test(k))
  for(const side of ['L','R']){
   for(const k of [-1,0,1]){
    edit.reset();r.reset()
    const saved=fingers.map(key=>n[key].quaternion.clone())
    edit.curl(side,k);edit.apply(r)
    fingers.forEach((key,i)=>{
     const node=n[key],selected=key.endsWith(side)
     if(!selected)assert.ok(saved[i].equals(node.quaternion))
     else if(unit==='legend'){
      const field=k<0?'openQuat':k>0?'fistQuat':'gripQuat'
      assert.deepEqual(node.quaternion.toArray(),node.userData[field])
     }else if(!k)assert.ok(saved[i].equals(node.quaternion))
     else assert.ok(!saved[i].equals(node.quaternion),key)
    })
   }
  }
  if(unit==='destiny'){
   attached(f,'sword','Sword','HandR','HandR')
   attached(f,'cannonReady','Cannon','PalmFrameL','ElbowL')
   attached(f,'flashSaber','BoomL','PalmFrameR','ArmR')
   attached(f,'holster','Rifle','Torso','ArmR')
   attached(f,'sword','Sword','HandR','ArmR',2.112)
   attached(f,'palmaSword','Sword','PalmFrameL','ArmL',3.788)
   attached(f,'arondightEX','Sword','PalmFrameR','HandR',5.61)
   attached(f,'flash','BoomL','PalmFrameR','ArmR',3.958)
   detached(f,'arondightEX',4.4,'Sword','Pack','ArmR','Unit')
   detached(f,'arondightEX',6.8,'Sword','Pack','ArmR','Unit')
   for(const s of ['L','R'])detached(f,'flash',3.14,'Boom'+s,'ArmL','ArmR','Torso','Unit')
  }else if(unit==='infinite-justice'){
   attached(f,'stowed','Rifle','RifleStore','ElbowR')
   attached(f,'guard','Guard','Shield','Shield')
   attached(f,'edgeheld','Boomerang','GripR','ArmR')
   attached(f,'linked','SaberL','SaberR','HandR')
   attached(f,'dual','SaberL','GripL','HandL')
   attached(f,'linked','SaberL','SaberR','ArmR',1.9)
   attached(f,'linked','SaberR','GripR','ArmR',2.11)
   attached(f,'stowed','Rifle','RifleStore','ArmR',.849)
   detached(f,'edge',2.5,'Boomerang','Shield','ArmL','ArmR')
   detached(f,'justiceEX',4.38,'Boomerang','Shield','ArmL','ArmR')
   detached(f,'grapple',1.6,'Grapple','Shield','Torso','Unit')
   detached(f,'justiceEX',7.7,'Grapple','Shield','Torso','Unit')
  }else{
   attached(f,'linked','SaberL','SaberR','HandR')
   attached(f,'arsenal','Rifle','GripL','ArmL')
   attached(f,'stowed','Rifle','Clamp','HandR')
   attached(f,'linked','SaberL','SaberR','ArmR',2.8)
   attached(f,'arsenal','Rifle','GripL','ArmL',4.809)
   detached(f,'stowed',.61*1.52,'Rifle','ArmR','Pack')
   detached(f,'arsenal',4+.39*1.3,'Rifle','ArmL','ArmR','Pack')
   detached(f,'arsenal',4.46,'Rifle','ArmR')
   detached(f,'sabers',3.2,'SaberL','KneeL')
   edit.reset();f.at('formation')
   const pod=n.Pod0.getWorldPosition(new Vector3())
   edit.rotate('DiscL',0,.15);f.at('formation')
   near(pod.distanceTo(n.Pod0.getWorldPosition(new Vector3())),0)
  }

  if(unit!=='destiny'){
   const clip=actions.find(a=>a.id==='linked')
   const t=unit==='legend'?2.9:1.94
   edit.reset();pose(clip,t)
   const joined=relative(n,'SaberL','SaberR')
   near(joined.elements[13],unit==='legend'?-.76:-.92)
   edit.rotate('HandL',0,.23);pose(clip,t)
   const released=relative(n,'SaberL','SaberR')
   for(let i=0;i<16;i++)near(joined.elements[i],released.elements[i])
  }

  for(const clip of actions){
   edit.reset();pose(clip)
   const before=snapshot()
   edit.curl('L',-1)
   edit.curl('R',.77)
   for(const key of names)edit.rotate(key,1,.09)
   for(const key of edit.controls.keys())edit.deploy(key,.65)
   pose(clip)
   const changed=snapshot()
   assert.ok(changed.every(matrix=>matrix.every(Number.isFinite)))
   assert.notDeepEqual(changed,before)
   pose(clip,.02)
   pose(clip)
   assert.deepEqual(snapshot(),changed,clip.id+' repeated sample')
   edit.reset();pose(clip)
   assert.deepEqual(snapshot(),before,clip.id+' reset')
  }
 })
}
