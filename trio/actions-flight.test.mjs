import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {rig} from './rig.js'
import {commonFor,restMotion} from './common.js'

const ids=['idle','flight','dash','arrival','flip']
const names=['destiny','infinite-justice','legend']
const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b)

// Bind rotations of the loaded rifle, the legs and the fixed carrier.
// Exercise the public pose entry point with no camera or render dependency.
function fixture(model){
 const root=new Group()
 function add(name,parent,x=0,y=0,z=0){
  const joint=new Group()
  joint.name=name
  joint.position.set(x,y,z)
  parent.add(joint)
  return joint
 }
 const dy=model==='destiny',ij=model==='infinite-justice',lg=model==='legend'
 const unit=add('Unit',root),torso=add('Torso',unit,0,ij?-.65:0)
 add('Head',torso,0,ij?2.07:1.079,ij?.13:.058)
 const pack=add('Pack',torso,0,1.1,-1.21)
 if(ij)pack.rotation.x=-Math.PI/2
 for(const [side,s] of [['L',1],['R',-1]]){
  add('Shoulder'+side,torso)
  const arm=add('Arm'+side,torso,1.2*s,.8)
  const elbow=add('Elbow'+side,arm,0,-.85)
  const hand=add('Hand'+side,elbow,0,-.83)
  if(side==='R'){
   arm.rotation.z=dy?-.23:ij?-13*Math.PI/180:0
   if(lg)arm.quaternion.set(-.0425014,.0098122,-.224737,.9734427).normalize()
   if(lg)elbow.quaternion.set(-.2580212,-.0203067,.0757857,.9629483).normalize()
   else elbow.rotation.x=dy?-Math.PI/2:-Math.PI/20
   if(ij)hand.quaternion.set(.0779548,.0088818,.1128542,.990509).normalize()
   else hand.rotation.x=Math.PI/2
   const gun=add('Rifle',hand,0,.04,.348)
   add('RifleTip',lg?add('RifleSlide',gun):gun,0,.37,2.1)
  }else{
   for(let d=0;d<4;d++)for(let j=0;j<3;j++){
    const key=dy?['Finger','Knuckle','Tip'][j]+d:'Finger'+(d+1)+(lg?'_':'')+(j+1)
    const digit=add(key+side,hand)
    digit.rotation.x=-1
    digit.userData.openQuat=[0,0,0,1]
   }
  }
  add('Skirt'+side,unit)
  const hip=add('Hip'+side,unit,.52*s,ij?-1.02:-.47)
  const knee=add('Knee'+side,hip,0,-.91)
  const foot=add('Foot'+side,knee,0,ij?-1.14:-1.2,ij?.03:0)
  if(ij){
   hip.quaternion.set(-.0521368,-.0045614*s,.0870363*s,.9948295).normalize()
   knee.quaternion.set(.0958458,0,0,.9953962).normalize()
   foot.quaternion.set(-.0479509,.0558836*s,-.0846793*s,.9936836).normalize()
  }
  const main=add('Jet'+side,pack,1.047*s,0,-1.549)
  if(lg){
   add('JetUpper'+side,main,0,.1245,.006)
   add('JetLower'+side,main,0,-.1245,.006)
  }
  add('Sole'+side,foot)
  const keys=dy?['0','1','2','3','4']:ij?['Inner','Outer','Rear']:['Inner','Outer','Rear','RearInner']
  keys.forEach((name,i)=>add('Sole'+name+side,foot,s*(i%2?.18:-.18),-.59,i<2?.43:-.29))
 }
 const r=rig(root),clips=commonFor(model).filter(a=>ids.includes(a.id))
 const events=[],jets=new Map()
 r.sound=(...args)=>events.push(args)
 r.jet=(name,k,color,length,mode)=>{
  assert.ok(r.n[name]&&!jets.has(name)&&length>0&&k>0&&k<=1,name)
  jets.set(name,{k,length,mode})
 }
 function pose(id,frame){
  r.reset();jets.clear();events.length=0
  restMotion(r,model,id,frame/60,clips.find(a=>a.id===id).duration)
  root.updateMatrixWorld(true)
 }
 return {r,clips,pose,jets,events}
}

for(const model of names){
 test(model+' shifts to the firing foot and rises after both trim impulses',()=>{
  const {pose,jets,r}=fixture(model)
  pose('idle',0)
  const rest=r.world('Unit')
  for(const [frame,side,sign] of [[60,'R',1],[180,'L',-1]]){
   pose('idle',frame)
   const low=r.world('Unit')
   assert.ok((low.x-rest.x)*sign>.07&&low.y<rest.y-.11&&low.z>rest.z+.04)
   assert.ok(r.soles[side].every(key=>jets.has(key)))
   pose('idle',frame+30)
   assert.ok(r.world('Unit').y>low.y+.05)
   assert.equal(jets.size,0)
  }
 })
 test(model+' emits spatial cues from active flight nozzles',()=>{
  const {clips,pose,jets,events}=fixture(model)
  for(const {id,duration} of clips){
   pose(id,0)
   const cues=events.slice()
   assert.ok(cues.length<=5&&cues.some(([type])=>type==='thrust'))
   for(const [type,at,marker,mode,length] of cues){
    pose(id,at*60)
    const tag=id+' '+marker+' @ '+at
    assert.ok(jets.get(marker)?.k>.001,tag)
    if(type==='jet')continue
    assert.ok(['trim','burn','cruise','brake'].includes(mode))
    assert.ok(length>0&&at+length<=duration+1e-6,tag)
    pose(id,(at+.5*length)*60)
    assert.ok(jets.get(marker)?.k>.001,tag)
   }
  }
 })
 test(model+' flight follows the same trajectory while stepping or scrubbing',()=>{
  const {r,clips,pose,jets}=fixture(model)
  const outlets=[...r.drives.L,...r.drives.R,...r.soles.L,...r.soles.R]
  const links=Object.values(r.n),last=links.map(j=>j.quaternion.clone())
  const snapshot=()=>links.flatMap(j=>j.matrixWorld.elements)
  const grip=r.n.Rifle.quaternion.clone()
  assert.equal(clips.length,5)
  pose('idle',0)
  const home=snapshot()
  for(const clip of clips){
   const {id,hero,duration}=clip
   pose(id,hero*60)
   const still=snapshot(),atHero=[...jets]
   for(let f=0;f<=duration*60;f++){
    pose(id,f)
    for(let i=0;i<links.length;i++){
     const node=links[i]
     if(f)assert.ok(last[i].angleTo(node.quaternion)<.106,id+' '+node.name+' '+f)
     last[i].copy(node.quaternion)
    }
    for(const [key,jet] of jets){
     assert.ok(outlets.includes(key),key)
     assert.equal(jet.mode,id==='dash'?2:1)
    }
    assert.deepEqual(r.n.Rifle.quaternion.toArray(),grip.toArray())
    if(f===0||f===duration*60&&id!=='flight'){
     snapshot().forEach((v,i)=>near(v,home[i]))
     assert.equal(jets.size,0)
    }
   }
   pose(id,hero*60)
   assert.deepEqual(snapshot(),still)
   assert.deepEqual([...jets],atHero)
  }
 })
 test(model+' builds a staggered boost, rolls through inversion and levels the rifle',()=>{
  const {r,pose,jets,events}=fixture(model)
  const key=r.drives.L[0]
  pose('dash',60)
  const pilot=jets.get(key)
  pose('dash',79)
  assert.ok(jets.get(key).k>pilot.k*3)
  assert.ok(events.some(([sound,at])=>sound==='jet'&&at<1.3))
  assert.equal(jets.size,model==='destiny'?12:model==='legend'?14:8)
  const up=()=>new Vector3(0,1,0).transformDirection(r.n.Unit.matrixWorld)
  pose('flip',105)
  assert.ok(up().y<-.8)
  pose('flip',186)
  assert.ok(up().y>.98)
  pose('arrival',162)
  const aim=new Vector3(0,0,1).transformDirection(r.n.RifleTip.matrixWorld)
  assert.ok(Math.abs(aim.y)<.05&&aim.z>.9)
 })
}

test('the stacked outlets take over from the low launch plume, then coast',()=>{
 const {pose,jets,r}=fixture('destiny')
 pose('flight',43)
 assert.ok(!jets.has('JetL')&&jets.get('Sole3L').k>.88)
 assert.ok(jets.get('Sole3L').k>jets.get('Sole3R').k)
 pose('flight',48)
 assert.ok(jets.get('JetL').k>jets.get('JetR').k)
 assert.ok(jets.get('JetL').length>3)
 pose('flight',61)
 assert.ok((jets.get('JetL')?.k||0)<.06)
 pose('arrival',156)
 assert.ok(jets.has('Sole3R')&&!jets.has('Sole3L'))
 pose('arrival',163)
 assert.ok(jets.get('Sole3L').k>(jets.get('Sole3R')?.k||0))
 const aft=new Vector3(0,-1,0).transformDirection(r.n.FootL.matrixWorld)
 assert.ok(aft.z<-.64)
 assert.ok(r.world('Head').x>r.world('Unit').x+.2)
 pose('dash',78)
 assert.ok(r.world('HipR').y>r.world('HipL').y+.12)
})

test('the split banks never fire through their divider or wash out the upturned boots',()=>{
 const {pose,jets,r}=fixture('legend')
 pose('flight',39)
 for(const side of ['L','R']){
  assert.ok(jets.get('JetUpper'+side).k>jets.get('JetLower'+side).k)
  assert.ok(!jets.has('Jet'+side))
 }
 pose('arrival',155)
 for(const side of ['L','R']){
  assert.ok(new Vector3(0,-1,0).transformDirection(r.n['Foot'+side].matrixWorld).z>.86)
  assert.ok(r.soles[side].every(key=>!jets.has(key)))
 }
})

test('Fatum clears both heels during thrust and the helmet turns around its bearing',()=>{
 const {pose,jets,r,clips}=fixture('infinite-justice')
 for(const {id,duration} of clips)for(let f=0;f<=duration*60;f++){
  pose(id,f)
  const at=r.n.Torso.worldToLocal(r.world('Head',0,-.635,0))
  near(at.x,0);near(at.z,.13)
  assert.ok(at.y>=1.435-1e-6&&at.y<1.52)
  for(const side of ['L','R']){
   const key='Jet'+side
   if(!jets.has(key))continue
   const heel=r.n[key].worldToLocal(r.world('Foot'+side,0,-.34,-.445))
   const {k,length,mode}=jets.get(key)
   // Upper envelope of the optical reach, including the brightest flicker.
   const reach=length*(.24+.76*Math.sqrt(k))*(1+(mode===2?.88:.39)*k)
   if(-heel.z<=reach)assert.ok(Math.hypot(heel.x,heel.y)>.38,id+' '+key+' @ '+f)
  }
 }
})
