import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Scene,Vector3} from 'three'
import {fixture as carrierFixture} from './actions-justice-carrier-fixture.js'
import {restMotion} from './common.js'
import {actions,animate,init} from './infinite-justice.js'
import {melee} from './actions-justice-melee.js'
import {tools} from './actions-justice-carrier-tools.js'

const score=id=>actions.find(clip=>clip.id===id)
const ids=['edge','edgeheld','clawout','grapple','griffon','shins']
const xyz=(x,y,z)=>new Vector3(x,y,z)
const around=(a,b,e=1e-7)=>assert.ok(Math.abs(a-b)<e,`${a} differs from ${b}`)
const near=(a,b)=>around(a.distanceTo(b),0)
function same(a,b){
 for(let i=0;i<16;i++)around(a.elements[i],b.elements[i])
}

function fixture(){
 const r=carrierFixture(),n=r.n,root=n.Unit.parent
 const scene=new Scene()
 scene.add(root)
 init(r,scene)
 const sweep=scene.getObjectByName('Justice sweep')
 const matrix=key=>n[key].matrixWorld.clone()
 const relative=(base,key)=>matrix(base).invert().multiply(matrix(key))
 const point=key=>root.worldToLocal(r.world(key))
 function sample(id,t,ex){
  const d=score(id).duration
  r.reset()
  const fx={sound:[],line:[],glow:[],spark:[],jet:[],cable:[]}
  for(const key in fx)r[key]=(...args)=>fx[key].push(args.map(a=>a?.isVector3?a.clone():a))
  restMotion(r,'infinite-justice',id,t,d)
  if(ex)melee(r,id,t,d,false,tools,ex)
  else animate(r,id,t,d)
  root.updateMatrixWorld(true)
  return fx
 }
 return {r,n,sample,relative,point,sweep}
}

test('Shining Edge closes around a single rail, turns from its hinge, then returns to that grip',()=>{
 const {r,n,sample,point,relative}=fixture()
 sample('edge',1.25)
 const seated=relative('GripR','BoomWingR')
 const rail=new Vector3(0,0,1).transformDirection(relative('Unit','BoomWingR'))
 assert.ok(rail.x>.5&&rail.y<0)
 for(const t of [1.16,1.32,1.47,1.63,1.8,3.13,3.4,3.71]){
  sample('edge',t)
  same(seated,relative('GripR','BoomWingR'))
  near(n.BoomWingR.position,xyz(-.192,0,.097))
 }
 const fx=sample('edge',2.21)
 assert.ok(point('Boomerang').distanceTo(point('GripR'))>4)
 assert.equal(fx.line.length,1)
 near(fx.line[0][0],r.world('BoomerangTip'))
 near(fx.line[0][1],r.world('BoomerangTip',0,0,1.78))
 assert.ok(fx.jet.some(([k,p])=>k==='JetL'&&p>.5))
 sample('edgeheld',1.85)
 same(seated,relative('GripR','BoomWingR'))
 around(n.BoomWingR.rotation.y,.24)
 around(n.BoomWingL.rotation.y,-.24)
})

test('A continuous, time-limited sweep follows the actual cutting tip across banks, edits and seeks',()=>{
 const {sample,sweep,r}=fixture()
 const u=sweep.material.uniforms
 assert.equal(sweep.visible,false)
 for(const [id,t] of [['edge',2.04],['edge',2.42],['edge',2.90],['justiceEX',3.9],['justiceEX',4.31],['justiceEX',4.79]]){
  const fx=sample(id,t)
  assert.equal(sweep.visible,true)
  const line=fx.line.find(([a])=>a.distanceTo(r.world('BoomerangTip'))<1e-6)
  near(u.hub.value.clone().add(u.radius.value),line[1])
  around(u.radius.value.dot(u.spinAxis.value),0)
  around(u.clock.value,t)
  if(t===2.42){
   around(u.sweep.value,-2*Math.PI)
   // Rear three-quarter shot. The disc rises to screen right as it flies.
   const axis=u.spinAxis.value.clone().applyQuaternion(r.n.Unit.parent.quaternion.clone().invert())
   assert.ok(axis.dot(xyz(-.5,0,Math.sqrt(.75)))<-.55)
   r.rot('Boomerang',.23)
   r.justiceTrail.refresh()
   near(u.hub.value.clone().add(u.radius.value),r.world('BoomerangTip',0,0,1.78))
  }
 }
 for(const [id,t] of [['edge',3.12],['edgeheld',1.85],['shins',1.06],['justiceEX',6.64]]){
  sample(id,t)
  assert.equal(sweep.visible,false)
 }
})

test('EEQ8 line pays out, straightens under load at a fixed catch, then rewinds',()=>{
 const {r,n,point,sample}=fixture()
 function cable(id,t){
  const {cable:[[base,guide,tail,lit]]}=sample(id,t)
  near(base,r.world('CableBase'))
  near(tail,r.world('GrappleTail'))
  around(lit,1)
  return guide.distanceTo(base.lerp(tail,.5))
 }
 assert.ok(cable('grapple',1.08)>.55)
 assert.ok(cable('clawout',1.55)>.1)
 around(n.JawL.rotation.y,.57)
 around(n.JawR.rotation.y,-.57)
 const start=point('CableBase')
 for(const t of [1.55,1.81,2.23]){
  around(cable('grapple',t),0)
  near(point('Grapple'),xyz(1.35,.92,7.31))
  around(n.JawR.rotation.y,0)
 }
 assert.ok(start.distanceTo(point('CableBase'))>.35)
 assert.ok(cable('grapple',2.59)>.35)
 assert.equal(sample('grapple',3.08).cable.length,0)
})

test('The cable exits through the shield guide even as the spindle turns under load',()=>{
 const {sample,n}=fixture()
 // Distances from CableBase to the two cheek edges and end of the lid.
 // Project the .023-radius cable through each plane at its exit angle.
 for(const id of ['grapple','clawout','justiceEX']){
  const t0=id==='justiceEX'?6.1:0
  const t1=id==='justiceEX'?8.75:score(id).duration
  for(let f=Math.round(t0*60);f<=Math.floor(t1*60);f++){
   const line=sample(id,f/60).cable[0]
   if(!line||line[3]<.1)continue
   const [base,guide]=line
   const slope=n.Shield.worldToLocal(guide).sub(n.Shield.worldToLocal(base))
   assert.ok(slope.y<0)
   const dx=Math.abs(slope.x/slope.y),dz=Math.abs(slope.z/slope.y)
   assert.ok(.05*dx+.023*Math.hypot(1,dx)<.0605)
   assert.ok(.06*dz+.023*Math.hypot(1,dz)<.0685)
  }
 }
})

test('Griffon lights each shin from its own root, strikes with the right foot and brakes on six sole ports',()=>{
 const {r,sample,point}=fixture()
 const early=sample('griffon',.81)
 assert.equal(early.line.length,1)
 const [base,tip,k]=early.line[0]
 assert.ok(k>0&&k<1)
 near(base,r.world('ShinR'))
 near(tip,base.clone().lerp(r.world('ToeR'),k))
 for(const [id,t] of [['shins',1.7],['griffon',2.1]]){
  const fx=sample(id,t)
  for(const s of ['R','L']){
   const line=fx.line.find(([p])=>p.distanceTo(r.world('Shin'+s))<1e-7)
   near(line[1],r.world('Toe'+s))
  }
  assert.ok(point('ToeR').y>point('ShinR').y)
  assert.ok(point('ToeR').y-point('ToeL').y>2)
  if(id==='griffon')assert.ok(fx.spark.some(([key])=>key==='ToeR'))
 }
 const stop=sample('griffon',2.88)
 assert.equal(stop.jet.filter(([key,p])=>key.startsWith('Sole')&&p>.2).length,6)
 assert.ok(point('ToeR').y<point('ShinR').y)
})

const cuts=[
 ['edge',3.1,5.6,'field','BoomerangTip',1.44],
 ['grapple',6.1,8.75,'servo','CableBase',.61],
 ['griffon',8.75,12.8,'field','ShinR',.75],
]
test('Compressed EX cuts leave the right arm, rifle and carrier for their own tracks and share one clock',()=>{
 const {sample,n,r}=fixture()
 const keys=['ArmR','ShoulderR','ElbowR','HandR','Finger23R','Rifle','Pack','WingR','WingL']
 for(const [id,offset,end,type,key,onset] of cuts){
  const d=score(id).duration,scale=(end-offset)/d
  for(const t of [.72,1.24,1.67,2.08,2.44,3.18]){
   const fx=sample(id,t,{offset,scale,ex:true})
   const cues=fx.sound.filter(([kind,,marker])=>kind===type&&marker===key)
   const cue=cues[0]
   around(cue[1],offset+onset*scale)
   assert.ok(cue[4]>0&&cue[1]+cue[4]<=end)
   assert.equal(fx.jet.length,0)
   const transforms=keys.map(k=>n[k].matrix.clone())
   r.reset()
   restMotion(r,'infinite-justice',id,t,d)
   n.Unit.parent.updateMatrixWorld(true)
   keys.forEach((k,i)=>same(n[k].matrix,transforms[i]))
  }
 }
})

test('Every 60 Hz sample is finite and reversible, and no attack leaves a blade or tether behind',()=>{
 const {sample,n}=fixture()
 const joints=['Unit','Torso','ArmL','ArmR','ElbowL','ElbowR','HandR','Shield','Boomerang','Grapple','JawL','HipR','KneeR','ToeR']
 for(const id of ids){
  const {duration:d,type,hero}=score(id)
  sample(id,hero)
  const frame=joints.map(k=>n[k].matrixWorld.clone())
  const initial=sample(id,0)
  const zero=joints.map(k=>n[k].matrixWorld.clone())
  const prev=joints.map(k=>n[k].quaternion.clone())
  for(const [,,key] of initial.sound)assert.ok(n[key],`${id} unknown audio marker ${key}`)
  for(let i=1;i<=Math.ceil(d*60);i++){
   const t=Math.min(d,i/60)
   const fx=sample(id,t)
   for(let j=0;j<joints.length;j++){
    const key=joints[j],o=n[key]
    assert.ok(o.matrixWorld.elements.every(Number.isFinite))
    assert.ok(o.quaternion.angleTo(prev[j])<(key==='Boomerang'?.68:.22),`${id} at ${i}, ${key} jumped`)
    prev[j].copy(o.quaternion)
   }
   for(const [,power] of fx.jet)assert.ok(power>=0&&Number.isFinite(power))
   if(type==='attack'&&t===d){
    assert.equal(fx.line.length+fx.cable.length,0)
    for(const [,power] of fx.jet)around(power,0)
    joints.forEach((key,j)=>same(n[key].matrixWorld,zero[j]))
   }
  }
  sample(id,hero)
  joints.forEach((key,j)=>same(n[key].matrixWorld,frame[j]))
 }
})
