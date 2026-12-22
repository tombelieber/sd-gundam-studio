import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Group,Vector3} from 'three'
import {rig} from './rig.js'
import {actions,animate} from './legend.js'

function take(id,t){
 const root=new Group(),add=(key,parent=root)=>{
  const o=new Group()
  o.name=key
  parent.add(o)
  return o
 }
 const unit=add('Unit'),torso=add('Torso',unit),pack=add('Pack',torso)
 add('Head',torso).position.set(0,2.34,.08)
 pack.position.set(0,1.02,-1.55)
 for(const side of ['L','R']){
  const disc=add('Disc'+side,pack)
  add('JetUpper'+side,disc)
  add('JetLower'+side,disc)
  add('Socket'+side,unit)
  for(const key of ['Arm','Elbow','Hip','Knee','Skirt'])add(key+side,unit)
 }
 for(let i=0;i<10;i++){
  const parent=root.getObjectByName((i<8?'Disc':'Socket')+(i%2?'R':'L'))
  const pod=add('Pod'+i,parent)
  pod.rotation.x=i<2?-Math.PI/2:Math.PI/2
  add('Tip'+i,pod).position.z=i<2?2.25:1.39
  add('Tail'+i,pod).position.z=i<2?-.17:-.035
  if(i<2)for(const n of 'ABCD'){
   const spike=add('Spike'+i+n,pod)
   const a=Math.PI*(.25+.5*'ABCD'.indexOf(n))
   spike.position.set(.148*Math.cos(a),.148*Math.sin(a),1.73)
   spike.rotation.set(0,.733,a,'ZYX')
  }
  else for(const s of ['L','R'])add('Vent'+i+s,pod).position.set(s==='L'?.117:-.117,0,.321)
 }
 const r=rig(root)
 const beams=[],jets=[],sounds=[],pink=[],glow=[],reach={},sparks=[]
 Object.assign(r,{
  beam:(name,k,c,width,length,flash,axis)=>{
   if(k<=.001)return
   assert.equal(axis,name.startsWith('Spike')?'Tip'+name[5]:name)
   beams.push([name,c])
  },
  jet:(name,k,c,length)=>{
   if(k<=.001)return
   jets.push(name)
   reach[name]=length
  },
  sound:(...args)=>sounds.push(args),
  spark:(name,k,color)=>{if(k>.001)sparks.push([name,color])},
  line:(a,b,k,c)=>{if(k>.001&&c==='pink')pink.push([a.clone(),b.clone()])},
  glow:(a,k,c)=>{if(k>.001&&c==='pink')glow.push(a.clone())}
 })
 animate(r,id,t,actions.find(a=>a.id===id).duration)
 return {r,beams,jets,sounds,pink,glow,reach,sparks}
}

test('lattice opens four banks six, ten and fourteen frames after the first pair',()=>{
 for(const [frame,count] of [[-1,0],[0,4],[5,4],[6,8],[10,12],[14,16]]){
  const {beams,sounds}=take('crossFire',2.05+frame/60)
  assert.equal(beams.length,count)
  for(let i=0;i<count;i++){
   const marker='Vent'+(2+(i>>1))+(i%2?'R':'L')
   assert.deepEqual(beams[i],[marker,'mint'])
  }
  assert.equal(sounds.filter(([type,at])=>type==='burst'&&at<=2.05+frame/60+1e-7).length,count/2)
 }
})

test('normal second volley uses 16 separated vent rays and two five-ray clusters',()=>{
 const {beams}=take('dragoon',2.5)
 assert.equal(beams.length,26)
 assert.equal(new Set(beams.map(([name])=>name)).size,26)
 for(const [name,color] of beams){
  assert.match(name,/^(Vent[2-9][LR]|Tip[01]|Spike[01][A-D])$/)
  assert.equal(color,'mint')
 }
})

test('pink light stays on eight off-axis prongs while both centre openings remain dark',()=>{
 for(const [id,t] of [['dragoon',3.15],['spikes',2.14]]){
  const {r,beams,pink,glow}=take(id,t)
  assert.deepEqual(beams,[])
  assert.equal(pink.length,8)
  const openings=new Set()
  for(const [p,q] of pink){
   const spike=Object.keys(r.n).find(k=>k.startsWith('Spike')&&p.distanceTo(r.world(k))<1e-5)
   assert.ok(spike)
   openings.add(spike)
   assert.ok(q.sub(p).normalize().dot(r.world(spike,0,0,1).sub(p).normalize())>.99999)
  }
  assert.equal(openings.size,8)
  for(const p of glow)for(const i of [0,1])assert.ok(p.distanceTo(r.world('Tip'+i))>.5)
 }
})

test('rail, muzzle, exhaust and latch phases stay separate',()=>{
 const tail=t=>take('spikes',t).jets.filter(k=>k.startsWith('Tail'))
 assert.deepEqual(tail(.69),[])
 const opening=take('dragoon',.59)
 for(let i=2;i<10;i++){
  const length=opening.reach['Tail'+i]
  assert.ok(length>.50&&length<opening.r.n['Pod'+i].position.length())
 }
 assert.deepEqual(tail(2.1),['Tail0','Tail1'])
 assert.deepEqual(tail(3.8),[])
 // At 4.2 s the upper X5 crosses behind this returning X7.
 assert.ok(take('dragoon',4.2).reach.Tail1<1.5)
 const {r,beams,jets}=take('dragoon',5.5)
 assert.deepEqual(beams,[])
 assert.deepEqual(jets,[])
 for(let i=0;i<10;i++)assert.ok(r.n['Pod'+i].position.distanceTo(new Vector3())<1e-8)
})

test('rack release landmarks stay independent from the later firing order',()=>{
 function released(id,frame){
  const {r}=take(id,.35+(frame+.5)/60)
  return Array.from({length:10},(_,i)=>i).filter(i=>r.n['Pod'+i].position.length()>1e-6)
 }
 assert.deepEqual(released('formation',0),[6,7])
 assert.deepEqual(released('formation',6),[4,5,6,7])
 assert.deepEqual(released('formation',9),[2,3,4,5,6,7])
 assert.deepEqual(released('formation',13),[2,3,4,5,6,7,8,9])
 assert.equal(released('formation',15).length,10)
 assert.deepEqual(released('dragoon',0),[2,3,4,5,6,7,8,9])
 assert.equal(released('dragoon',15).length,8)
 assert.equal(released('dragoon',16).length,10)
})

test('mounted opens six dorsal stations in unison after 38 frames of charge',()=>{
 const takeAt=f=>take('mounted',1.5+(f-3642)/60)
 const lit=Array.from({length:6},(_,i)=>['Vent'+(i+2)+'L','jade'])
 assert.deepEqual(takeAt(3603).sparks,[])
 for(const f of [3604,3618,3638,3641]){
  const {sparks,beams,sounds}=takeAt(f)
  assert.deepEqual(sparks,lit)
  assert.deepEqual(beams,[])
  assert.deepEqual(sounds.filter(a=>a[0]==='charge'),lit.map(([name])=>['charge',1.5-38/60,name,'rack']))
 }
 for(const f of [3642,3646,3690,3738,3763]){
  const {beams,sounds}=takeAt(f)
  assert.deepEqual(beams,lit.flatMap(([name])=>[[name,'mint'],[name.slice(0,-1)+'R','mint']]))
  assert.deepEqual(sounds.filter(a=>a[0]==='burst'),lit.map(([name])=>['burst',1.5,name,'rack']))
 }
 assert.deepEqual(takeAt(3764).beams,[])
})

test('mounted dives under its raised rack and keeps the six radial axes camera-facing',()=>{
 const right=new Vector3(1,0,0)
 const view=v=>v.applyAxisAngle(right,42*Math.PI/180)
 for(const t of [1.10,1.50,1.55,2.50,3.50]){
  const {r}=take('mounted',t)
  const head=view(r.world('Head')),pack=view(r.world('Pack'))
  assert.ok(pack.y>head.y+1.4&&pack.x<head.x-.55)
  for(const side of ['L','R']){
   const key='Disc'+side,s=side==='L'?1:-1
   const axis=(x,y,z)=>view(r.world(key,x,y,z).sub(r.world(key)))
   assert.ok(axis(0,0,1).z<-.92)
   for(const angle of [-42,0,42]){
    const a=angle*Math.PI/180
    const d=axis(s*Math.cos(a),Math.sin(a),0)
    assert.ok(s*d.x>0&&d.z>.13)
   }
  }
 }
})

test('mounted leaves all ten pods seated even during recoil and keeps tail jets dark',()=>{
 const parked=take('mounted',0)
 for(const t of [.48,.9,1.5,1.55,1.9,3.45,3.7,4.4]){
  const {r,jets,pink}=take('mounted',t)
  assert.deepEqual(pink,[])
  assert.ok(jets.every(name=>!/^Tail|^Vernier/.test(name)))
  for(let i=0;i<10;i++){
   const a=r.n['Pod'+i],b=parked.r.n['Pod'+i]
   assert.ok(a.position.equals(b.position))
   assert.ok(a.quaternion.equals(b.quaternion))
  }
 }
})
