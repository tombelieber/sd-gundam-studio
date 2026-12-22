import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {fixture} from './actions-justice-carrier-fixture.js'
import {restMotion} from './common.js'
import {actions,animate} from './infinite-justice.js'

const tips=['CannonTipL','CannonTipR']
const wings=['WingRootL','WingRootR']
const jets=['JetL','JetR']
const near=(p,q,tol=1e-6)=>assert.ok(p.distanceTo(q)<tol,
 'expected '+q.toArray()+' but observed '+p.toArray())

function take(id){
 const r=fixture(),clip=actions.find(a=>a.id===id)
 const length=Math.ceil(clip.duration*60)
 function sample(f){
  const t=Math.min(clip.duration,f/60),events={}
  for(const key of ['line','glow','spark','beam','jet','sound','cable','shield']){
   const track=events[key]=[]
   r[key]=(...args)=>{
    const index=key==='cable'?3:key==='line'?2:1
    if(key==='sound'||args[index]>.001)track.push(args.map(v=>v?.isVector3?v.clone():v))
   }
  }
  r.reset()
  restMotion(r,'infinite-justice',id,t,clip.duration)
  animate(r,id,t,clip.duration)
  r.n.Unit.parent.updateMatrixWorld(true)
  return events
 }
 return {r,length,sample}
}

function seated(r){
 for(const [side,sign] of [['L',1],['R',-1]]){
  const sole=r.n.Pack.worldToLocal(r.world('Sole'+side))
  near(sole,new Vector3(sign*1.047,.4023,.255))
 }
}

test('right hand carries the rifle behind the hip before the retainer catches it',()=>{
 const {r,length,sample}=take('stowed')
 for(let f=0;f<=length;f++){
  const {beam,jet}=sample(f)
  assert.deepEqual([beam,jet],[[],[]])
  if(f<=31)near(r.world('Rifle'),r.world('GripR'))
  if(f===31)assert.ok(r.n.Unit.worldToLocal(r.world('GripR')).z< -1.20)
  if(f===36)assert.ok(r.world('Rifle').distanceTo(r.world('GripR'))<.62)
  if(f>=51)near(r.world('Rifle'),r.world('RifleStore'))
 }
 const {sound}=sample(0)
 assert.equal(sound.filter(([k])=>k==='servo').length,1)
 near(r.world('Rifle'),r.world('GripR'))
})

test('both leading edges stay dark until their actual rails are clear',()=>{
 const {r,sample,length}=take('wingedge')
 for(let f=0;f<60;f++)assert.equal(sample(f).line.length,0)
 const {line}=sample(length)
 assert.equal(line.length,2)
 for(let i=0;i<2;i++){
  near(line[i][0],r.world(wings[i]))
  near(line[i][1],r.world(i?'WingEndR':'WingEndL'))
  assert.equal(line[i][3],'pink')
 }
 assert.deepEqual(take('spread').sample(78).line,[])
})

test('release passes the upper saddle, fires both boots, then settles to the tread tops',()=>{
 const {r,sample,length}=take('ride')
 const initial=sample(0)
 assert.deepEqual(initial.jet,[])
 const raised=sample(34)
 assert.deepEqual(raised.jet.map(j=>j[0]),jets)
 const pack=r.n.Unit.worldToLocal(r.world('Pack'))
 assert.ok(pack.y>2.55&&pack.z< -4)
 assert.ok(Math.abs(r.n.Nose.rotation.x)>2.3)
 sample(48)
 assert.ok(Math.abs(r.n.Nose.rotation.x)<1e-5)
 const airborne=sample(64)
 const ports=airborne.jet.map(j=>j[0])
 assert.deepEqual(ports,[jets[0],...r.soles.L,jets[1],...r.soles.R])
 assert.ok(airborne.jet[1][1]>airborne.jet[5][1])
 for(let f=107;f<=length;f++){
  const {jet,beam}=sample(f)
  assert.deepEqual(jet.map(j=>j[0]),jets)
  if(f===124)assert.ok(jet.every(j=>j[1]>.83))
  assert.deepEqual(beam,[])
  seated(r)
 }
})

test('volley fires one paired Fortis burst, two rifle pulses and fifteen bilateral CIWS pairs',()=>{
 const {r,sample,length}=take('fatum')
 const {sound}=sample(0)
 const guns=sound.filter(a=>a[0]==='gun')
 assert.equal(guns.length,30)
 assert.deepEqual(guns.slice(0,2).map(a=>[Math.round(a[1]*60),a[2]]),[[281,'VulcanL'],[281,'VulcanR']])
 let pairs=0,rifle=0
 for(let f=0;f<=length;f++){
  const {beam,glow,line,spark}=sample(f)
  if(f>=107&&f<=396)seated(r)
  near(r.world('Rifle'),r.world('GripR'))
  if(f===281){
   assert.deepEqual(spark.map(x=>x[0]),['VulcanL','VulcanR'])
   for(const name of tips){
    const p=r.world(name)
    assert.deepEqual(glow.filter(x=>x[0].distanceTo(p)<1e-6).map(x=>x[2]),['mint','white'])
   }
  }
  if(f===284)assert.equal(line.filter(x=>x[3]==='amber').length,2)
  const live=f>=288&&f<=365,shoot=(f>=296&&f<=304)||(f>=334&&f<=342)
  const expected=[...(live?tips:[]),...(shoot?['RifleTip']:[])]
  assert.deepEqual(beam.map(x=>x[0]),expected)
  assert.ok(beam.every(x=>x[2]==='mint'&&x[4]>0))
  if(live)pairs++
  if(shoot)rifle++
 }
 assert.deepEqual([pairs,rifle],[78,18])
})

test('the wing pass leaves the deck, keeps all four pink lines attached and catches both soles',()=>{
 const {r,sample,length}=take('sweep')
 for(let f=0;f<=length;f++){
  const {line,beam}=sample(f)
  assert.equal(beam.length,0)
  if((f>=107&&f<=196)||(f>=344&&f<=371))seated(r)
  if(f>=160&&f<=309){
   assert.equal(line.length,4)
   for(const [i,anchor] of [...wings,...tips].entries()){
    near(line[i][0],r.world(anchor))
    assert.equal(line[i][3],'pink')
   }
  }
  if(f===268)assert.ok(r.n.Unit.worldToLocal(r.world('Pack')).z>5)
 }
 assert.deepEqual(sample(length).jet,[])
})

test('EX uses physical grapple, high twin wing rails and a braked return to the latch',()=>{
 const {r,sample,length}=take('justiceEX')
 sample(0)
 const dock=r.world('Pack')
 const {cable}=sample(446)
 assert.equal(cable.length,1)
 near(cable[0][0],r.world('CableBase'))
 near(cable[0][2],r.world('GrappleTail'))
 const {line}=sample(654)
 assert.equal(line.filter(x=>x[3]==='pink').length,6)
 for(const [i,name] of wings.entries()){
  near(line.at(-2+i)[0],r.world(name))
  const a=r.n.Unit.parent.worldToLocal(line.at(-2+i)[0].clone())
  const b=r.n.Unit.parent.worldToLocal(line.at(-2+i)[1].clone())
  assert.ok(b.y>a.y)
 }
 assert.equal(sample(710).jet.filter(j=>j[0].startsWith('Sole')).length,6)
 const end=sample(length)
 assert.deepEqual([end.jet,end.line,end.cable],[[],[],[]])
 near(r.world('Pack'),dock)
})

test('one end frame per clip and a clean return after seeking across unrelated mechanisms',()=>{
 for(const {id,duration} of actions){
  assert.ok(Math.abs(duration*60-Math.round(duration*60))<1e-8,id)
 }
 const r=fixture(),clips=new Map(actions.map(c=>[c.id,c]))
 const silent=()=>{}
 Object.assign(r,{line:silent,glow:silent,beam:silent,jet:silent,sound:silent,spark:silent,cable:silent})
 function matrices(id,t){
  const d=clips.get(id).duration
  r.reset()
  restMotion(r,'infinite-justice',id,t,d)
  animate(r,id,t,d)
  r.n.Unit.parent.updateMatrixWorld(true)
  return ['Head','Rifle','CannonL','JetR','FootR','SaberR'].flatMap(key=>r.n[key].matrixWorld.toArray())
 }
 const before=matrices('fatum',334/60)
 matrices('justiceEX',10.9)
 matrices('sweep',4.28)
 matrices('stowed',.621)
 assert.deepEqual(matrices('fatum',334/60),before)
})
