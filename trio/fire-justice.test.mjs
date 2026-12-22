import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {actions,animate} from './infinite-justice.js'
import {fortisFire} from './fire-justice.js'

const clip=actions.find(a=>a.id==='hyper')
const sides=[['L',1],['R',-1]]
const tips=['CannonTipL','CannonTipR']

// X19A's authored link lengths and pivots in a rotated parent frame.
function fixture(){
 const root=new Group()
 root.position.set(1,2,-2)
 root.rotation.set(.25,.53,-.09)
 function add(name,parent,x=0,y=0,z=0){
  const o=new Group()
  o.name=name
  o.position.set(x,y,z)
  parent.add(o)
  return o
 }
 const unit=add('Unit',root),torso=add('Torso',unit,0,-.65)
 add('Head',torso,0,2.07,.13)
 add('Dock',torso,0,.98,-.65)
 const pack=add('Pack',torso,0,1.1,-1.21)
 pack.rotation.x=-Math.PI/2
 add('Nose',pack,0,.226,.12).rotation.x=-Math.PI
 add('Fin',pack,0,.191,-.58).rotation.x=-.61
 for(const [s,sign] of sides){
  add('Skirt'+s,unit,sign*.45,-.709,.397)
  const hip=add('Hip'+s,unit,sign*.52,-1.02)
  const knee=add('Knee'+s,hip,0,-.91)
  const foot=add('Foot'+s,knee,0,-1.14,.03)
  add('Sole'+s,foot,0,-.6)
  add('Shoulder'+s,torso,sign*1.18,.98)
  const arm=add('Arm'+s,torso,sign*1.18,.98)
  arm.rotation.z=sign*13*Math.PI/180
  const elbow=add('Elbow'+s,arm,0,-.85)
  elbow.rotation.x=-Math.PI/20
  const hand=add('Hand'+s,elbow,0,-.83)
  hand.rotation.set(Math.PI/20,0,-arm.rotation.z,'ZYX')
  if(s==='R'){
   add('GripR',hand,0,-.344,.165)
   add('RifleTip',add('Rifle',hand,0,-.344,.165),-.447,.496,1.977)
  }else{
   add('Shield',elbow,.645,-.53,.19)
   add('Guard',elbow)
  }
  add('Wing'+s,pack,sign*1.52,0,-.13).rotation.y=sign*1.4
  add('Jet'+s,pack,sign*1.047,0,-1.549)
  add('CannonTip'+s,add('Cannon'+s,pack,sign*.51,.04,.6),0,0,1.62)
 }
 const r=rig(root)
 const axis=(name,z=1)=>new Vector3(0,0,z).transformDirection(r.n[name].matrixWorld)
 function sample(frame,offset){
  const t=frame/60,beams=[],jets=[],glows=[],sounds=[]
  Object.assign(r,{
   sound:(...args)=>sounds.push(args),
   glow:(p,k,color)=>glows.push([p.clone(),color]),
   beam:(...args)=>beams.push(args),
   jet:(name,k,color)=>{if(k>.001)jets.push([name,k,color])}
  })
  r.reset()
  restMotion(r,'infinite-justice',clip.id,t,clip.duration)
  if(offset===undefined)animate(r,clip.id,t,clip.duration)
  else fortisFire(r,t,offset)
  root.updateMatrixWorld(true)
  return {beams,jets,glows,sounds}
 }
 return {r,axis,sample}
}

test('two physical tips light seven frames before the shot, including on a shifted clock',()=>{
 const {r,sample}=fixture()
 for(const offset of [undefined,1.5]){
  const first=offset===undefined?132:90
  assert.deepEqual(sample(first-1,offset).glows,[])
  for(let f=first;f<first+7;f++){
   const {beams,glows}=sample(f,offset)
   assert.deepEqual(beams,[])
   assert.equal(glows.length,4)
   for(const tip of tips){
    assert.deepEqual(glows.filter(([p])=>p.distanceTo(r.world(tip))<1e-6).map(g=>g[1]),['mint','white'])
   }
  }
  const {sounds,beams}=sample(first+7,offset)
  assert.deepEqual(beams.map(b=>b[0]),tips)
  for(const tip of tips){
   assert.deepEqual(sounds.filter(s=>s[2]===tip).map(([kind,at])=>[kind,Math.round(at*60)]),
    [['charge',first],['beam',first+7]])
  }
 }
})

test('one sustained green pair fires along parallel axes with both trunnions fixed',()=>{
 const {r,axis,sample}=fixture()
 for(let f=0;f<=Math.round(clip.duration*60);f++){
  const {beams,jets}=sample(f)
  assert.deepEqual(beams.map(b=>b[0]),f>=139&&f<=216?tips:[])
  for(const [name,k,color,width,length] of beams){
   assert.equal(color,'mint')
   assert.ok(k>0&&width>0&&length>0)
   assert.ok(axis(name).dot(axis('Unit'))>.995)
  }
  assert.ok(axis(tips[0]).dot(axis(tips[1]))>.999999)
  for(const [s,sign] of sides){
   const pivot=r.n.Pack.worldToLocal(r.world('Cannon'+s))
   assert.ok(pivot.distanceTo(new Vector3(sign*.51,.04,.6))<1e-6)
  }
  for(const [name,k,color] of jets){
   assert.match(name,/^Jet[LR]$/)
   assert.equal(color,'blue')
   assert.ok(k<=1&&axis(name,-1).dot(axis('Pack',-1))>.999999)
  }
 }
 const start=sample(139).beams[0],hot=sample(141).beams[0],end=sample(202).beams[0]
 assert.ok(start[4]<hot[4]&&hot[4]===16)
 assert.ok(hot[3]>end[3]&&hot[5]===1&&end[5]===0)
 assert.ok(sample(216).beams[0][1]<end[1])
})

test('knee spring and recoil leave both soles planted and the silent rifle seated',()=>{
 const {r,axis,sample}=fixture()
 for(let f=122;f<=232;f++){
  sample(f)
  for(const [s,sign] of sides){
   const sole=r.n.Pack.worldToLocal(r.world('Sole'+s))
   assert.ok(sole.distanceTo(new Vector3(sign*1.047,.4023,.255))<1e-6)
  }
  assert.ok(r.world('Rifle').distanceTo(r.world('GripR'))<1e-6)
  assert.ok(axis('RifleTip').dot(axis('Unit'))>.97)
 }
 const idleJet=sample(132).jets[0][1]
 const z=r.n.Unit.position.z,y=r.n.Unit.position.y,bend=r.n.KneeR.rotation.x
 const kickJet=sample(143).jets[0][1]
 assert.ok(kickJet>idleJet&&r.n.Unit.position.z<z-.11)
 sample(149)
 assert.ok(r.n.Unit.position.y<y-.08&&r.n.KneeR.rotation.x>bend+.15)
 sample(0)
 const dock=r.n.Pack.matrixWorld.clone()
 sample(Math.round(clip.hero*60))
 assert.ok(sample(Math.round(clip.duration*60)).jets.length===0)
 assert.ok(dock.equals(r.n.Pack.matrixWorld))
})
