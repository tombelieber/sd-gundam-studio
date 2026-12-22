import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,Quaternion,Vector3} from 'three'
import {restMotion} from './common.js'
import {actions,animate} from './legend.js'
import {rig} from './rig.js'

const sides=['R','L'],half=Math.PI/2
const close=(a,b,eps=1e-6)=>assert.ok(a.distanceTo(b)<eps,`${a.toArray()} vs ${b.toArray()}`)
const action=id=>actions.find(a=>a.id===id)

// Reduced bind hierarchy with the exported arm lengths, palm offset, mirrored
// calf frames and both rifle sockets. Rotate the whole scene to catch world
// offsets accidentally used in an animated parent frame.
function fixture(){
 const root=new Group()
 root.position.set(.9,1.7,-.6)
 root.rotation.set(-.23,.44,-.13)
 function add(name,parent,x=0,y=0,z=0){
  const node=new Group()
  node.name=name
  parent.add(node)
  node.position.set(x,y,z)
  return node
 }
 const unit=add('Unit',root),torso=add('Torso',unit),pack=add('Pack',torso,0,1.02,-1.55)
 add('Head',torso,0,2.34,.08)
 add('Clamp',pack,0,-.04,-.49).rotation.x=-half
 for(const side of sides){
  const s=side==='L'?1:-1
  for(const key of ['JetUpper','JetLower'])add(key+side,pack)
  add('Socket'+side,unit,s,-.12)
  add('Skirt'+side,unit,s*.47,-.092,.497)
  add('RearSkirt'+side,unit,s*.47,-.092,-.497)
  const hip=add('Hip'+side,unit,s*.52,-.32)
  hip.quaternion.set(-.0652,s*.03663,s*.09855,.99232).normalize()
  const knee=add('Knee'+side,hip,0,-.91)
  knee.rotation.x=Math.PI/12
  const foot=add('Foot'+side,knee,0,-1.2)
  for(const toe of ['','Inner','Outer','Rear','RearInner'])add('Sole'+toe+side,foot)
  const mount=add('CalfMount'+side,knee)
  mount.rotation.y=-s*half
  add('Bay'+side,mount,0,-1.08,-.503)
  const saber=add('Saber'+side,mount,0,-.515,-.36)
  saber.rotation.z=-Math.PI
  add('SaberTip'+side,saber,0,.38)
  add('SaberKey'+side,saber)
  add('Shoulder'+side,torso,s*1.26,1.06)
  const arm=add('Arm'+side,torso,s*1.26,1.06)
  arm.quaternion.set(-.0425,-s*.00981,s*.22474,.97344).normalize()
  const elbow=add('Elbow'+side,arm,0,-.85)
  elbow.quaternion.set(-.25802,s*.02031,-s*.07579,.96295).normalize()
  const hand=add('Hand'+side,elbow,0,-.89)
  hand.rotation.x=half
  add('Grip'+side,hand,-s*.195,0,.239)
  for(let i=1;i<=5;i++){
   let joint=hand
   for(let j=1;j<=3;j++){
    joint=add('Finger'+i+'_'+j+side,joint)
    joint.rotation.x=-.83
    joint.userData.openQuat=[0,0,0,1]
   }
  }
  if(side==='R')add('RifleGrip',add('Rifle',hand,.195,0,.239),0,.279)
 }
 const r=rig(root),lines=[],jets=[],audio=[],glows=[]
 Object.assign(r,{
  line(a,b,k,color){if(k>.001&&color==='pink')lines.push([a.clone(),b.clone()])},
  glow(p,k,color){if(k>.001)glows.push([p.clone(),color])},
  jet(name,k){if(k>.001)jets.push(name)},
  sound(...args){audio.push(args)}
 })
 function take(id,t){
  const {duration}=action(id)
  r.reset()
  lines.length=jets.length=audio.length=glows.length=0
  restMotion(r,'legend',id,t,duration)
  animate(r,id,t,duration)
  root.updateMatrixWorld(true)
 }
 const axis=name=>r.world(name,0,1,0).sub(r.world(name)).normalize()
 const stage=(name,y=0)=>root.worldToLocal(r.world(name,0,y))
 return {r,take,axis,stage,lines,jets,audio,glows}
}

test('waist units clear both calf hinges before the hilts leave the jaws',()=>{
 const {take,r,lines}=fixture()
 for(const id of ['bay','staff']){
  take(id,id==='bay'?.39:1)
  assert.ok(r.n.SocketL.rotation.x>.5)
  assert.ok(Math.abs(r.n.BayR.rotation.x)<1e-8)
  take(id,id==='bay'?.55:1.12)
  assert.ok(r.n.BayL.rotation.x<-.3&&r.n.BayL.rotation.x>-1.2)
  take(id,id==='bay'?1.25:1.245)
  for(const side of sides){
   assert.ok(Math.abs(r.n['Bay'+side].rotation.x+1.39)<1e-8)
   close(r.n['Saber'+side].position,new Vector3(0,-.515,-.36))
  }
  assert.equal(lines.length,0)
 }
 take('staff',1.4)
 close(r.n.SaberL.position,new Vector3(0,-.515,-.55))
 take('staff',1.68)
 close(r.n.SaberL.position,new Vector3(0,-.135,-.88))
 assert.ok(r.n.Finger5_1L.rotation.x<-1.5)
 take('staff',1.94)
 assert.ok(r.n.Finger5_1L.rotation.x>-.9)
 for(const side of sides)close(r.world('Grip'+side),r.world('Saber'+side))
})

test('the keys seat at the seam, then both actual tips ignite ten frames later',()=>{
 const {take,r,lines,audio,glows,axis}=fixture()
 for(const id of ['linked','arsenal','staff']){
  take(id,2.8)
  close(r.world('SaberL',0,-.38),r.world('SaberR',0,-.38))
  close(axis('SaberL'),axis('SaberR').negate())
  for(const side of sides){
   assert.equal(r.n['SaberKey'+side].position.y,-.056)
   close(r.world('Grip'+side),r.world('Saber'+side))
  }
  assert.ok(glows.some(([,color])=>color==='gold'))
  assert.ok(audio.some(([cue,t,key])=>cue==='deploy'&&t===2.8&&key==='SaberKeyR'))
  take(id,177/60)
  assert.equal(lines.length,0)
  take(id,178/60)
  assert.equal(lines.length,id==='linked'?0:2)
  if(id==='linked'){
   take(id,action(id).duration)
   assert.equal(lines.length,0)
   assert.ok(!audio.some(([cue])=>cue==='field'))
  }else{
   assert.ok(audio.some(([cue,t,key,patch])=>cue==='field'&&Math.abs(t-178/60)<1e-6&&key==='SaberTipR'&&patch==='blade'))
   for(const [i,[a,b]] of lines.entries()){
    const tip='SaberTip'+sides[i]
    close(a,r.world(tip))
    close(b.sub(a).normalize(),axis(tip))
   }
  }
 }
})

test('the staff rush shifts to one hand, keeps the shaft level and brings the left hand back',()=>{
 const {take,r,stage,jets,lines}=fixture()
 take('staff',action('staff').hero)
 const blade=stage('SaberR',1).sub(stage('SaberR'))
 assert.ok(blade.x<-.55&&Math.abs(blade.y)<.17&&blade.z>.7)
 assert.ok(r.n.Torso.worldToLocal(r.world('GripR')).y>1.4)
 assert.ok(r.n.Torso.worldToLocal(r.world('GripL')).z<-.95)
 assert.ok(r.n.Head.rotation.x>-.50)
 assert.equal(lines.length,2)
 assert.equal(new Set(jets).size,14)
 for(const side of sides)for(const name of [...r.drives[side],...r.soles[side]])assert.ok(jets.includes(name))
 take('staff',action('staff').hero+2/60)
 const passing=stage('SaberR',1).sub(stage('SaberR'))
 assert.ok(passing.z>blade.z+.08)
 take('staff',4.08)
 assert.ok(stage('SaberR',1).sub(stage('SaberR')).y>.6)
 take('staff',4.7)
 for(const side of sides)close(r.world('Grip'+side),r.world('Saber'+side))
})

test('separate blades and the left-hand rifle are marked demonstrations',()=>{
 const {take,r,lines}=fixture()
 for(const id of ['sabers','arsenal'])assert.equal(action(id).demonstration,true)
 take('sabers',3.25)
 assert.ok(r.world('SaberR').distanceTo(r.world('SaberL'))>1.4)
 assert.equal(lines.length,2)
 assert.equal(r.n.SaberKeyL.position.y,0)
 take('arsenal',3.3)
 close(r.world('Rifle'),r.world('Clamp'))
 close(r.world('SaberL'),r.world('GripL'))
 take('arsenal',action('arsenal').duration)
 close(r.world('Rifle'),r.world('GripL'))
 close(r.world('SaberR'),r.world('GripR'))
 close(r.world('SaberL',0,-.38),r.world('SaberR',0,-.38))
})

test('60 Hz grips and couplings remain registered across seeks and recovery',()=>{
 const {take,r,axis}=fixture()
 const moving=Object.entries(r.n).filter(([name])=>/^(Unit|Torso|Head|Hand|Arm|Elbow|Shoulder|Hip|Foot|Knee|Bay|Saber|Rifle|Finger)/.test(name))
 const snapshot=()=>moving.map(([,node])=>node.matrixWorld.toArray())
 for(const id of ['staff','sabers','linked','arsenal','bay']){
  const {duration,hero,type}=action(id)
  take(id,hero)
  const expected=snapshot()
  take(id,0)
  const start=snapshot()
  const rotations=moving.map(()=>new Quaternion())
  for(let frame=0;frame<=Math.round(duration*60);frame++){
   const t=frame/60,phase=type==='attack'?Math.min(t,duration-t):t
   take(id,t)
   for(const [j,[key,node]] of moving.entries()){
    if(frame)assert.ok(rotations[j].angleTo(node.quaternion)<.25,`${id} ${frame} ${key}`)
    rotations[j].copy(node.quaternion)
   }
   if(phase>=1.79){
    close(r.world('SaberR'),r.world('GripR'))
    if(!(id==='staff'&&t>3.18&&t<4.65)&&!(id==='arsenal'&&t>3.3))close(r.world('SaberL'),r.world('GripL'))
   }
   if(phase>=2.8&&id!=='sabers'){
    close(r.world('SaberL',0,-.38),r.world('SaberR',0,-.38))
    close(axis('SaberR'),axis('SaberL').negate())
   }
  }
  if(type==='attack')for(const [i,row] of snapshot().entries())for(const [j,value] of row.entries())assert.ok(Math.abs(value-start[i][j])<1e-6)
  take(id,hero)
  assert.deepEqual(snapshot(),expected)
 }
})

test('drawing, releasing and regripping interpolate even across subframe boundaries',()=>{
 const {take,r}=fixture()
 const names=['HandL','HandR','SaberL','SaberR','SaberTipL','SaberTipR']
 for(const [id,times] of [['staff',[1.79,3.18,4.65,7.8-1.79]],['arsenal',[1.79,3.3]]]){
  for(const t of times){
   take(id,t-1e-7)
   const before=names.map(name=>r.world(name))
   take(id,t+1e-7)
   for(const [i,name] of names.entries())close(before[i],r.world(name),1e-5)
  }
 }
})
