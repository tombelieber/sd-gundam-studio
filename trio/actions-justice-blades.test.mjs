import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {fixture} from './actions-justice-carrier-fixture.js'
import {actions,animate} from './infinite-justice.js'
import {restMotion} from './common.js'

const ids=['single','dual','joined','linked','lacerta','staff','justiceEX']
const clip=id=>actions.find(score=>score.id===id)
const close=(a,b,message)=>assert.ok(Math.abs(a-b)<2e-6,message||`${a} differs from ${b}`)
const same=(a,b,message)=>close(a.distanceTo(b),0,message)
const local=(r,ref,key)=>r.n[ref].worldToLocal(r.world(key))
const axis=(r,key)=>new Vector3(0,1,0).transformDirection(r.n[key].matrixWorld)
const keys=['Unit','Torso','Head','ArmR','ArmL','ElbowR','ElbowL','HandR','HandL','ShoulderR','ShoulderL',
 'SaberR','SaberL','SaberBandR','SaberBandL','Finger11R','Finger11L']

function sample(r,id,t){
 const {duration}=clip(id)
 const fx={line:[],sound:[],glow:[],jet:[],spark:[],cable:[]}
 for(const name in fx)r[name]=(...args)=>fx[name].push(args.map(x=>x?.isVector3?x.clone():x))
 r.reset()
 restMotion(r,'infinite-justice',id,t,duration)
 animate(r,id,t,duration)
 r.n.Unit.parent.updateMatrixWorld(true)
 return fx
}

test('the carrier presents each heel before the palm closes, with the second hand trailing',()=>{
 const r=fixture()
 const closed=r.n.Finger11R.rotation.x
 sample(r,'dual',.79)
 const rest=r.n.SaberR.position.clone()
 sample(r,'dual',.94)
 assert.ok(r.n.SaberR.position.z>rest.z+.35)
 assert.ok(r.n.SaberL.position.z<r.n.SaberR.position.z-.1)
 close(r.n.Finger11R.rotation.x,-.16)
 sample(r,'dual',1.13)
 same(r.world('SaberR'),r.world('GripR'))
 assert.ok(r.world('SaberL').distanceTo(r.world('GripL'))>.05)
 sample(r,'dual',1.32)
 close(r.n.Finger11R.rotation.x,closed)
 same(r.world('SaberL'),r.world('GripL'))
 sample(r,'joined',2.075)
 close(r.n.Finger11L.rotation.x,-.16)
 assert.ok(r.world('SaberL').distanceTo(r.world('GripL'))>.06)
})

test('all seven scores retain their grips and return smoothly under a rotated stage at 60 Hz',()=>{
 const r=fixture(),n=r.n
 const bindLeft=n.SaberL.position.clone()
 for(const id of ids){
  const {duration,type}=clip(id),join=id!=='single'&&id!=='dual'
  const prev=keys.map(key=>n[key].quaternion.clone())
  let start
  for(let frame=0;frame<=Math.ceil(60*duration);frame++){
   const t=Math.min(duration,frame/60),q=type==='state'?t:Math.min(t,duration-t)
   const {line}=sample(r,id,t)
   if(!frame)start=keys.map(key=>n[key].matrixWorld.clone())
   for(const [i,key] of keys.entries()){
    const current=n[key].quaternion
    if(frame)assert.ok(current.angleTo(prev[i])<.26,`${id} ${key} jumped at ${frame}`)
    prev[i].copy(current)
   }
   if(id==='single')same(n.SaberL.position,bindLeft)
   if(q>=1.13){
    const offset=local(r,'GripR','SaberR')
    close(offset.x,0)
    close(offset.z,0)
    close(axis(r,'GripR').dot(axis(r,'SaberR')),1)
    if(!join||q<=2.015)close(offset.y,0)
    else if(q>=2.25)close(offset.y,.46)
    else assert.ok(offset.y>=-1e-6&&offset.y<=.460001)
   }
   if(id!=='single'&&q>=1.22&&(!join||q<=1.965))same(r.world('GripL'),r.world('SaberL'),id+' left '+frame+' q '+q)
   if(join&&q>=1.9-1e-8){
    same(r.world('SaberR',0,-.46),r.world('SaberL',0,-.46))
    close(axis(r,'SaberL').dot(axis(r,'SaberR')),-1)
    close(r.world('SaberL').distanceTo(r.world('SaberR')),.92)
    if(q>=2.25)same(r.world('GripR'),r.world('SaberR',0,-.46))
   }
   for(const [i,s] of ['R','L'].entries()){
    const tip='SaberTip'+s
    const beams=line.filter(([p,,,,w])=>w>.1&&p.distanceTo(r.world(tip))<1e-6)
    const enabled=id!=='joined'&&(!i||id!=='single')
    const ignition=join?2.50:1.77+.10*i
    if(!enabled||q<=ignition-1/60)assert.equal(beams.length,0)
    if(enabled&&q>=ignition){
     assert.equal(beams.length,1,`${id} ${tip} dark at ${frame}`)
     const [[a,b,k,color]]=beams
     assert.equal(color,'pink')
     close(axis(r,tip).dot(b.clone().sub(a).normalize()),1)
     close(a.distanceTo(b),k*(join?2.8:3.06))
    }
   }
  }
  if(type==='attack')for(const [i,key] of keys.entries()){
   n[key].matrixWorld.elements.forEach((e,j)=>close(e,start[i].elements[j],id+' failed to reset '+key))
  }
 }
})

test('the first point flashes alone, the coupled discharge peaks and settles in eight frames',()=>{
 const r=fixture()
 assert.equal(sample(r,'joined',2.4).line.length,0)
 const flash=sample(r,'linked',146/60)
 assert.equal(flash.line.length,0)
 assert.ok(flash.glow.length>0)
 for(const [point] of flash.glow)same(point,r.world('SaberTipL'))
 const start=sample(r,'linked',150/60)
 const peak=sample(r,'linked',152/60)
 const settled=sample(r,'linked',158/60)
 for(const i of [0,1]){
  assert.ok(start.line[i][2]<1)
  assert.ok(peak.line[i][4]>settled.line[i][4]+.035)
 }
 const cross=sample(r,'staff',3.63)
 assert.equal(cross.line.length,4)
 for(const s of ['L','R']){
  const beam=cross.line.find(([p])=>p.distanceTo(r.world('Shin'+s))<1e-6)
  same(beam[1],r.world('Toe'+s))
 }
 assert.ok(cross.sound.some(([type,time])=>type==='slash'&&time===3.36))
 assert.ok(cross.jet.some(([key,power])=>key.startsWith('Sole')&&power>.05))
})

test('the fading pass traces the actual tip history on any seek',()=>{
 const r=fixture(),d=clip('lacerta').duration
 const t=3.441
 const {line}=sample(r,'lacerta',t)
 assert.equal(line.length,42)
 for(let f=1;f<=10;f++){
  const old=sample(r,'lacerta',t-f/60)
  for(let i=0;i<2;i++){
   const slot=2+4*(f-1)+2*i
   const [a,b,k,color,width]=line[slot]
   const [c,e,h,,reverseWidth]=line[slot+1]
   const prev=line[f===1?i:slot-4]
   same(a,prev[1])
   same(b,c)
   same(a,e)
   assert.ok(reverseWidth<.04&&h<k)
   same(b,old.line[i][1])
   assert.equal(color,'pink')
   assert.ok(width<.04&&k<prev[2])
  }
 }
 sample(r,'justiceEX',5.83)
 sample(r,'lacerta',d)
 assert.deepEqual(sample(r,'lacerta',t).line,line)
 assert.equal(sample(r,'lacerta',4.01).line.length,2)
})
