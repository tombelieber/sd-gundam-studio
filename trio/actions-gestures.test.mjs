import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Matrix4,Vector3} from 'three'
import {rig} from './rig.js'
import {shieldAction} from './actions-destiny-shield.js'
import {restMotion,commonFor} from './common.js'

const units=['destiny','infinite-justice','legend']
const half=Math.PI/2
const near=(x,y,epsilon=1e-6)=>assert.ok(Math.abs(x-y)<epsilon,x+' vs '+y)

// Authored centres and local axes. The rotated parent catches world-space
// placement bugs during replay and keeps tests independent of display scale.
function fixture(model){
 const dy=model==='destiny',ij=model==='infinite-justice',lg=model==='legend'
 const root=new Group()
 root.rotation.set(-.193,.41,.025)
 root.position.set(.3,-1,.7)
 function add(name,parent,x=0,y=0,z=0){
  const o=new Group()
  o.name=name
  o.position.set(x,y,z)
  parent.add(o)
  return o
 }
 const base=add('Unit',root)
 const torso=add('Torso',base,0,ij?-.65:0)
 const pack=add('Pack',torso,0,dy?.71:ij?1.1:1.02,dy?-1:ij?-1.21:-1.55)
 add('Head',torso,0,dy?1.079:ij?2.07:2.34,dy?.058:ij?.13:.08)
 if(lg)add('Clamp',pack,0,-.04,-.49).rotation.x=-half
 if(ij){
  add('RifleStore',base,-.44,-2.016,-1.199).rotation.y=half
  pack.rotation.x=-half
 }
 const palm=ij?'PalmSeat':'PalmFrame'
 for(const [s,sign] of [['L',1],['R',-1]]){
  const hip=add('Hip'+s,base,.52*sign,-.47),knee=add('Knee'+s,hip,0,-.91)
  add('Foot'+s,knee,0,-1.1)
  add('Skirt'+s,base)
  const wing=add('Wing'+s,pack,1.52*sign)
  if(ij)wing.rotation.y=sign*1.4
  if(dy)add('Vane3'+s,pack)
  const x=sign*(ij?1.18:1.26),y=dy?.63:ij?.98:1.06
  add('Shoulder'+s,torso,x,y)
  const arm=add('Arm'+s,torso,x,y)
  const elbow=add('Elbow'+s,arm,0,dy?-.79:-.85)
  const hand=add('Hand'+s,elbow,0,dy?-.76:ij?-.83:-.89)
  if(lg){
   arm.rotation.set(-5*Math.PI/180,0,sign*26*Math.PI/180,'ZYX')
   arm.rotation.reorder('XYZ')
   elbow.quaternion.set(-.258021,.020307*sign,-.075786*sign,.962948).normalize()
  }else{
   arm.rotation.z=sign*(dy?.23:13*Math.PI/180)
   elbow.rotation.x=ij?-Math.PI/20:s==='R'?-half:-.2
  }
  if(ij)hand.quaternion.set(.077955,-.008882*sign,-.112854*sign,.990509).normalize()
  else hand.rotation.x=dy&&s==='L'?0:half
  const frame=add(palm+s,hand,ij?sign*.195:dy?sign*.224:0,ij?-.344:dy?(s==='R'?.04:-.26):0,ij?-.074:dy?(s==='R'?.036:-.282):0)
  frame.quaternion.set(-.5,-sign*.5,sign*.5,.5)
  if(dy)add('Thumb'+s,frame)
  for(let i=0;i<(dy?4:5);i++){
   let parent=frame
   for(let j=0;j<3;j++){
    const id=dy?['Finger','Knuckle','Tip'][j]+i:'Finger'+(i+1)+(lg?'_':'')+(j+1)
    parent=add(id+s,parent,0,j?-.18:-.32)
    parent.rotation.x=dy?(j===2?-1.25:-1.42):[-1.26,-.81,-1.16][j]
    parent.userData.fistQuat=[-.60,0,0,.80]
    parent.userData.openQuat=[0,0,0,1]
   }
  }
  if(s==='R'){
   const coords=dy?[0,.04,.348]:ij?[0,-.344,.165]:[.195,0,.239]
   const rifle=add('Rifle',hand,...coords)
   add('GripR',hand,...coords)
   add('RifleGrip',rifle)
   add('Foregrip',rifle)
   add('Scope',rifle)
  }else if(lg){
   add('Guard',hand,.283928,0,.299302).rotation.y=1.117
  }else{
   const shield=add('Shield',elbow,ij?.645:.42,ij?-.53:-.57,.19)
   if(ij){
    shield.quaternion.set(.043388,.558426,-.029266,.827901).normalize()
    add('Guard',elbow)
   }else{
    shield.rotation.y=1.1
    add('GuardL',frame,0,-.308,-.2).rotation.y=-Math.PI
   }
  }
 }
 const r=rig(root),n=r.n
 const clips=commonFor(model).filter(a=>a.type==='emote'||a.id==='guard')
 const sounds=[],fields=[],glows=[]
 r.sound=(...args)=>sounds.push(args)
 r.shield=(...args)=>fields.push(args)
 r.glow=(p,k,color)=>glows.push([p.clone(),k,color])
 function pose(id,f){
  const d=clips.find(a=>a.id===id).duration
  sounds.length=fields.length=glows.length=0
  r.reset()
  restMotion(r,model,id,f/60,d)
  if(dy&&id==='guard')shieldAction(r,id,f/60,d)
  root.updateMatrixWorld(true)
 }
 const axis=(key,x=0,y=0,z=1)=>new Vector3(x,y,z).transformDirection(n[key].matrixWorld).applyQuaternion(root.quaternion.clone().invert())
 const at=key=>root.worldToLocal(r.world(key))
 return {pose,r,n,clips,sounds,fields,glows,palm,axis,at,holder:dy?'Torso':ij?'RifleStore':'Clamp'}
}

for(const model of units){
 test(model+' gestures retain the parked rifle and recover on every seek',()=>{
  const {pose,r,n,clips,sounds,glows,palm,holder}=fixture(model)
  assert.equal(clips.length,9)
  const nodes=Object.values(n)
  const prev=nodes.map(o=>o.quaternion.clone())
  const release=model==='destiny'?.655:model==='legend'?.43848:.525
  const grip=n.Rifle.position.clone()
  const lastHand=new Vector3(),hand=new Vector3()
  const sample=()=>nodes.flatMap(o=>o.matrixWorld.elements)
  const seated=()=>new Matrix4().copy(n[holder].matrixWorld).invert().multiply(n.Rifle.matrixWorld)
  const glove=()=>r.world(palm+'L',0,-.28,.12)
  for(const {id,type,hero,duration} of clips){
   const emote=type==='emote'
   pose(id,hero*60)
   const still=sample(),reference=seated()
   if(emote){
    assert.ok(sounds.some(([sound,,key,mode])=>sound==='servo'&&n[key]&&mode==='raise'))
    assert.ok(sounds.some(([sound,,key,mode])=>sound==='servo'&&n[key]&&mode==='settle'))
   }
   let home
   for(let f=0;f<=duration*60;f++){
    pose(id,f)
    if(!f)home=sample()
    for(let j=0;j<nodes.length;j++){
     const o=nodes[j]
     if(f)assert.ok(o.quaternion.angleTo(prev[j])<.27,id+' @'+f+' '+o.name)
     prev[j].copy(o.quaternion)
    }
    const edge=Math.min(f,duration*60-f)/60
    if(!emote||edge<=release)near(n.Rifle.position.distanceTo(grip),0)
    if(emote&&edge>=1.28)seated().elements.forEach((v,i)=>near(v,reference.elements[i]))
    n.HandR.getWorldPosition(hand)
    if(f)assert.ok(lastHand.distanceTo(hand)<.205,id+' right wrist @'+f)
    lastHand.copy(hand)
    if(id==='heal'&&glows.length)near(glows[0][0].distanceTo(glove()),0)
    if(id==='ultimate'&&glows.length){
     near(glows[0][0].distanceTo(r.world('HandL')),0)
     near(glows[1][0].distanceTo(r.world('HandR')),0)
    }
   }
   sample().forEach((x,i)=>near(x,home[i]))
   pose(id,hero*60)
   assert.deepEqual(sample(),still)
  }
 })

 test(model+' palm, eye line and finger axes read from the front camera',()=>{
  const {pose,n,palm,axis,at,sounds,glows}=fixture(model)
  const digit=model==='destiny'?'Tip0R':model==='legend'?'Finger1_3R':'Finger13R'
  const loaded=n[digit].quaternion.clone()
  const aim=()=>axis(palm+'R',0,-1,0)
  pose('wave',150)
  assert.ok(aim().y>.93&&axis(palm+'R').z>.92)
  assert.ok(loaded.angleTo(n[digit].quaternion)>.8)
  const reach=at(palm+'R').x+aim().x
  pose('wave',model==='legend'?126:130)
  assert.ok(Math.abs(at(palm+'R').x+aim().x-reach)>.6)
  pose('salute',150)
  assert.ok(aim().x>.29&&aim().y>.69&&Math.abs(aim().z)<.31)
  assert.ok(sounds.some(([type,,key,mode])=>type==='servo'&&key==='HandR'&&mode==='snap'))
  pose('thanks',150)
  assert.ok(axis('Head').y<-.49&&aim().x>.83)
  pose('roger',124)
  assert.ok(axis('Head').y<-.15)
  pose('roger',140)
  assert.ok(axis('Head').y>.01)
  pose('roger',151)
  assert.ok(axis('Head').y<-.15)
  pose('gather',122)
  const first=at('HandR').y
  pose('gather',140)
  const low=at('HandR').y
  pose('gather',157)
  assert.ok(first>low+.42&&at('HandR').y>low+.42)
  pose('heal',150)
  assert.ok(at('HandL').y-at('HandR').y>1.68)
  assert.equal(glows[0][2],'mint')
  pose('ultimate',150)
  assert.ok(at('HandL').x-at('HandR').x>4.2)
  assert.equal(glows.length,2)
  pose('gg',150)
  assert.ok(at('HandL').y>1.75&&at('HandR').y>1.75)
  const bend=loaded.angleTo(n[digit].quaternion)
  assert.ok(bend>.045&&bend<.25)
 })

 test(model+' guard faces the threat for the full field lifetime',()=>{
  const {pose,axis,fields,r,glows}=fixture(model)
  let live=0
  for(let f=0;f<=240;f++){
   pose('guard',f)
   for(const [position] of glows)near(position.distanceTo(r.world(model==='destiny'?'GuardL':'Guard')),0)
   for(const [key,k] of fields){
    if(!k)continue
    live++
    near(axis(key).z,1)
    if(model==='infinite-justice')near(r.world(key).distanceTo(r.world('Shield',0,.32,.19)),0)
   }
  }
  assert.ok(live>100)
 })
}
