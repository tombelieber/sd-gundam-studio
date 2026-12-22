import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'

function build(model){
 const root=new Group(),add=(name,parent=root,x=0,y=0,z=0)=>{
  const node=new Group()
  node.name=name
  node.position.set(x,y,z)
  parent.add(node)
  return node
 }
 const unit=add('Unit'),torso=add('Torso',unit),head=add('Head',torso,0,1,0)
 const dy=model==='destiny',ij=model==='infinite-justice',lg=model==='legend'
 root.position.set(2,.7,-1)
 root.rotation.set(.31,-.15,.09)
 for(const [s,sign] of [['L',1],['R',-1]]){
  add('Shoulder'+s,torso,sign*1.2,.6,0)
  const arm=add('Arm'+s,torso,sign*1.2,.6,0)
  const elbow=add('Elbow'+s,arm,0,-.8,0)
  add('Hand'+s,elbow,0,-.83,0)
  add('Vulcan'+s,head,sign*.79,-.10,.247)
  if(ij)add('VulcanLower'+s,head,sign*.725,-.41,.238)
  const hip=add('Hip'+s,unit,sign*.53,-.47,0)
  const knee=add('Knee'+s,hip,.12*sign,-.91,0)
  add('Foot'+s,knee,.11*sign,-1.07,0)
  add((dy?'SkirtFront':'Skirt')+s,unit)
  for(const key of lg?['JetUpper','JetLower']:['Jet'])add(key+s,torso)
  for(const key of dy?['Sole0','Sole1','Sole2','Sole3','Sole4']:['SoleInner','SoleOuter','SoleRear'])add(key+s,unit)
 }
 const named=k=>unit.getObjectByName(k)
 const hand=named('HandR')
 named('ArmR').rotation.z=lg?-.45:-.23
 named('ElbowR').rotation.x=dy?-Math.PI/2:ij?-.157:-.52
 hand.rotation.x=ij?.157:Math.PI/2
 const receiver=add('Rifle',hand,0,.04,.348)
 const slide=lg?add('RifleSlide',receiver):receiver
 add('RifleTip',slide,ij?-.447:0,.462,2.163)
 receiver.updateMatrix()
 const r=rig(root),bind=receiver.matrix.clone()
 function take(clip,frame){
  const beams=[],glows=[],lines=[],flashes=[],sounds=[],jets=[]
  Object.assign(r,{
   sound:(kind,t,key)=>sounds.push([kind,Math.round(t*60),key]),
   glow:(p,k,c)=>{if(k>.001)glows.push([p.clone(),c])},
   line:(a,b,k,c)=>{if(k>.001)lines.push([a.clone(),b.clone(),c])},
   beam:(...args)=>beams.push(args),
   spark:(...args)=>flashes.push(args),
   jet:(...args)=>jets.push(args)
  })
  r.reset()
  restMotion(r,model,clip,frame/60,clip==='rifle'?4.2:3.5)
  root.updateMatrixWorld(true)
  assert.deepEqual(receiver.matrix.elements,bind.elements)
  return {beams,glows,lines,flashes,sounds,jets,slide:slide.position.z,pose:Object.values(r.n).flatMap(n=>n.matrixWorld.toArray())}
 }
 return {take,r}
}
const cases=[
 ['destiny',[73,119,179],10,14],
 ['infinite-justice',[81,119],6,9],
 ['legend',[84,119,166],7,8]
]

for(const [model,shots,early,cut] of cases)test(model+' charges and fires only the main bore, then sheds a travelling tail',()=>{
 const {take,r}=build(model)
 const count=[]
 const first=take('rifle',0)
 assert.deepEqual(first.sounds.filter(([k])=>k==='beam'||k==='charge'),
  shots.flatMap(f=>[['charge',f-early,'RifleTip'],['beam',f,'RifleTip']]))
 for(let f=0;f<=252;f++){
  const q=take('rifle',f)
  const active=shots.some(t=>f>=t&&f<t+cut)
  assert.equal(q.beams.length,+active,model+' @ '+f)
  for(const [name,k,color,width,reach,flash] of q.beams){
   assert.equal(name,'RifleTip')
   assert.equal(color,'mint')
   assert.ok(k>0&&k<=1&&width>0&&reach>0&&flash>=0&&flash<=1)
  }
  for(const [pos,color] of q.glows){
   assert.ok(pos.distanceTo(r.world('RifleTip'))<1e-7)
   assert.equal(color,'mint')
  }
  for(const [name,,color,radius] of q.flashes){
   assert.equal(name,'RifleTip')
   assert.equal(color,active?'jade':'mint')
   if(shots.includes(f))assert.ok(radius>2)
  }
  if(shots.includes(f-4))assert.equal(q.flashes.length,0)
  if(q.jets.length)count.push(f)
  if(shots.includes(f-4))assert.ok(r.n.Unit.position.z<.13)
  if(f===252)assert.deepEqual(q.pose,first.pose)
 }
 if(model==='infinite-justice')assert.deepEqual(count,[])
 else assert.ok(count.length&&Math.max(...count)<shots[0])
 const f=shots[1]
 assert.equal(take('rifle',f-early-1).flashes.length,0)
 assert.equal(take('rifle',f-early).flashes[0][0],'RifleTip')
 const release=take('rifle',f)
 assert.ok(release.beams[0][5]>.99)
 assert.equal(release.flashes[0][2],'jade')
 assert.ok(take('rifle',f+2).beams[0][4]>release.beams[0][4])
 assert.ok(take('rifle',f+cut-1).beams[0][3]<release.beams[0][3])
 if(model==='legend')assert.ok(take('rifle',f+4).slide<release.slide)
 const [[a,b,c]]=take('rifle',f+cut+2).lines
 assert.equal(c,'mint')
 const axis=r.world('RifleTip',0,0,1).sub(r.world('RifleTip'))
 assert.ok(a.distanceTo(r.world('RifleTip'))>.1)
 assert.ok(b.sub(a).normalize().dot(axis)>.999999)
 assert.deepEqual(take('rifle',f).pose,release.pose)
})

for(const [model,shots] of cases)test(model+' loads the rifle side and flexes both legs through recoil',()=>{
 const {take,r}=build(model)
 function brace(frame){
  take('rifle',frame)
  const z=s=>r.n.Unit.worldToLocal(r.world('Foot'+s)).z
  return {lead:z('R')-z('L'),roll:r.n.Unit.rotation.z,root:r.n.Unit.position.z,
   knees:[r.n.KneeR.rotation.x,r.n.KneeL.rotation.x],ankles:[r.n.FootR.rotation.x,r.n.FootL.rotation.x]}
 }
 const rest=brace(0)
 assert.ok(rest.lead<-.4)
 for(const frame of shots){
  const at=brace(frame),kick=brace(frame+4),settle=brace(frame+8)
  assert.ok(at.lead>.45&&at.roll<-.14)
  assert.ok(kick.root<at.root-.1)
  assert.ok(kick.lead>at.lead+.1&&settle.lead<kick.lead-.1)
  for(let i=0;i<2;i++){
   assert.ok(settle.knees[i]>kick.knees[i])
   assert.ok(settle.ankles[i]<kick.ankles[i])
  }
  assert.deepEqual(brace(frame),at)
 }
 assert.deepEqual(brace(252),rest)
})

test('head guns flash in simultaneous pairs before two independent straight armour-clear paths',()=>{
 const {take,r}=build('infinite-justice')
 const snap=take('vulcan',78),names=['VulcanL','VulcanR']
 assert.deepEqual(take('vulcan',77).flashes,[])
 assert.deepEqual(snap.flashes.map(([key,,color])=>[key,color]),names.map(k=>[k,'amber']))
 assert.deepEqual(snap.sounds.slice(0,2),names.map(k=>['gun',78,k]))
 assert.deepEqual(take('vulcan',80).lines,[])
 const release=take('vulcan',81)
 const starts=names.map(k=>r.world(k))
 const axes=names.map((k,j)=>r.world(k,0,0,1).sub(starts[j]))
 for(const f of [81,82,83,84]){
   const shot=take('vulcan',f)
   const trails=shot.lines.filter(l=>l[2]==='amber')
   assert.equal(trails.length,2)
   for(let j=0;j<2;j++){
    const [a,b]=trails[j]
    if(f===81)assert.ok(a.distanceTo(starts[j])<1e-6)
    if(f===83)assert.ok(a.distanceTo(starts[j])>1)
    assert.ok(b.clone().sub(a).normalize().dot(axes[j])>.999999)
    assert.ok(a.clone().sub(starts[j]).cross(axes[j]).length()<1e-6)
   }
 }
 assert.deepEqual(take('vulcan',85).flashes.map(q=>q[0]),['VulcanLowerL','VulcanLowerR'])
 assert.deepEqual(take('vulcan',81),release)
})

for(const model of ['destiny','legend'])test(model+' hardware demo only uses its two physical ports',()=>{
 const {take,r}=build(model)
 const start=take('vulcan',0)
 const used=new Set()
 for(let i=0;i<=210;i++){
  const q=take('vulcan',i)
  assert.deepEqual(q.beams,[])
  for(const [name] of q.flashes){
   used.add(name)
   assert.ok(q.glows[0][0].distanceTo(r.world(name))<1e-6)
  }
  if(i===210)assert.deepEqual(q.pose,start.pose)
 }
 assert.deepEqual([...used].sort(),['VulcanL','VulcanR'])
})


test('the white tracer core starts inside and along its amber envelope even between video frames',()=>{
 for(const [unit,trigger] of [['infinite-justice',78],['destiny',58],['legend',58]]){
  const {take}=build(unit)
  for(const offset of [2.414,2.422,2.432,2.482,2.7,3,4,4.6,5.5]){
   const {lines}=take('vulcan',trigger+offset)
   const hot=lines.filter(e=>e[2]==='white'),outer=lines.filter(e=>e[2]==='amber')
   assert.equal(hot.length,unit==='infinite-justice'?2:1)
   hot.forEach(([a,b],i)=>{
    const [p,q]=outer[i]
    assert.ok(p.distanceTo(a)<1e-6)
    assert.ok(a.distanceTo(b)<p.distanceTo(q))
    assert.ok(b.sub(a).normalize().dot(q.sub(p).normalize())>.999999,unit+' Δ'+offset)
   })
  }
 }
})
