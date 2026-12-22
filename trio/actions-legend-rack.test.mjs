import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,PerspectiveCamera,Quaternion,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {actions,animate} from './legend.js'
import {stow} from './actions-legend-rack-stow.js'

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' / '+b)
const half=Math.PI/2
const clip=id=>actions.find(c=>c.id===id)

// Model-space sockets and revolute joints suffice for a score test. No
// renderer, saved pose cache or previous playhead sample is required.
function fixture(){
 const root=new Group()
 const add=(name,parent,x=0,y=0,z=0)=>{
  const n=new Group()
  n.name=name
  n.position.set(x,y,z)
  parent.add(n)
  return n
 }
 const unit=add('Unit',root),torso=add('Torso',unit)
 const pack=add('Pack',torso,0,1.02,-1.55)
 add('Head',torso,0,2.34,.08)
 add('Clamp',pack,0,-.04,-.49).rotation.x=-half
 for(const [side,s] of [['L',1],['R',-1]]){
  const disc=add('Disc'+side,pack,.12*s)
  for(const name of ['JetUpper','JetLower'])add(name+side,disc)
  add('Socket'+side,unit,s,-.12)
  for(const joint of ['Foot','Hip','Knee','Skirt','Sole','SoleInner','SoleOuter','SoleRear','SoleRearInner'])add(joint+side,unit)
  add('Shoulder'+side,torso,1.26*s,1.06)
  const arm=add('Arm'+side,torso,1.26*s,1.06)
  arm.quaternion.set(-.0425,-.00981*s,.22474*s,.97344).normalize()
  const elbow=add('Elbow'+side,arm,0,-.85)
  elbow.quaternion.set(-.25802,.02031*s,-.07579*s,.96295).normalize()
  const hand=add('Hand'+side,elbow,0,-.89)
  hand.rotation.x=half
  add('Grip'+side,hand,-.195*s,0,.239)
  for(let i=1;i<=5;i++)for(let j=1;j<=3;j++)add('Finger'+i+'_'+j+side,hand)
  if(s===1)add('Guard',hand,.284,0,.299).rotation.y=1.117
  else{
   const gun=add('Rifle',hand,.195,0,.239)
   add('RifleGrip',gun,0,.279)
   add('RifleTip',add('RifleSlide',gun),0,.537,2.1)
  }
 }
 const pods=[]
 for(let i=0;i<10;i++){
  const s=i%2?-1:1,rank=i>>1
  const x=[.54,1.084,1.5,1.084,.055][rank],y=[1.45,1.084,0,-1.084,-.29][rank]
  const parent=(i<8?'Disc':'Socket')+(s>0?'L':'R')
  const pod=add('Pod'+i,root.getObjectByName(parent),s*x,y)
  const axis=rank===0?v(0,1,0):rank===4?v(.326*s,-.946,0):v(s*x,y,0)
  pod.quaternion.setFromUnitVectors(v(0,0,1),axis.normalize())
  if(i<2)pod.rotateZ(Math.PI/4)
  pods.push({node:pod,seat:pod.position.clone(),turn:pod.quaternion.clone()})
  add('Tail'+i,pod,0,0,i<2?-.17:-.035)
  add('Tip'+i,pod,0,0,i<2?2.25:1.39)
  if(i<2)for(const a of 'ABCD'){
   add('Spike'+i+a,pod,.105,.105,1.73).rotation.x=.733
   add('Vernier'+i+a,pod)
  }
  else for(const side of ['L','R'])add('Vent'+i+side,pod,side==='L'?.117:-.117,0,.321)
 }
 const r=rig(root)
 const released=()=>pods.flatMap(({node,seat,turn},i)=>
  node.position.distanceTo(seat)>1e-6||node.quaternion.angleTo(turn)>1e-6?[i]:[])
 function sample(id,t){
  const duration=clip(id).duration,raw=[]
  r.reset()
  for(const key of ['jet','beam','glow','spark','line','shield','sound'])r[key]=(...args)=>{
   if((key==='jet'||key==='beam'||key==='spark'||key==='shield')&&args[1]<=.001)return
   raw.push([key,...args])
  }
  restMotion(r,'legend',id,t,duration)
  animate(r,id,t,duration)
  const events=key=>raw.filter(e=>e[0]===key)
  const names=key=>events(key).map(e=>e[1])
  return {events,names,beams:names('beam'),free:released()}
 }
 return {r,pods,sample,ex:t=>sample('legendEx',t)}
}

test('EX opens with all ten pods retained, then unlocks five pairs in order',()=>{
 const {ex}=fixture()
 for(const t of [1.1,1.52,3.34,4.54])assert.deepEqual(ex(t).free,[])
 assert.equal(ex(1.1).names('spark').length,6)
 assert.equal(ex(1.5).beams.length,12)
 for(const [delta,ids] of [[0,[6,7]],[6,[4,5,6,7]],[9,[2,3,4,5,6,7]],[13,[2,3,4,5,6,7,8,9]]]){
  assert.deepEqual(ex(4.55+(delta+.5)/60).free,ids)
 }
 assert.equal(ex(4.81).free.length,10)
 assert.deepEqual(ex(10.27).free,[2,3,4,5,6,7,8,9])
 assert.deepEqual(ex(14.23).free,[8,9])
 assert.deepEqual(ex(15.2).free,[])
})

test('pink, diagonal, and final green cues stay on their own clocks and outlets',()=>{
 const {ex}=fixture()
 assert.ok(ex(6.93).beams.includes('RifleTip'))
 const forks=ex(7.33)
 assert.equal(forks.events('line').filter(e=>e[4]==='pink').length,8)
 assert.deepEqual(forks.beams,[])
 near(forks.events('sound').find(e=>e[1]==='slash')[2],7.2)
 for(const [f,n] of [[0,4],[6,8],[10,12],[14,16]])assert.equal(ex(8.23+f/60).beams.length,n)
 assert.deepEqual(ex(9.22).events('line').filter(e=>e[4]==='pink'),[])
 const hero=ex(clip('legendEx').hero)
 assert.deepEqual(hero.beams,[])
 assert.ok(hero.names('spark').includes('RifleTip'))
 for(const [f,n] of [[0,16],[3,17],[6,17],[7,27],[10,27]])assert.equal(ex(11.70+f/60).beams.length,n)
 const shot=ex(11.83)
 for(const [_,key,,,,,,axis] of shot.events('beam')){
  if(key.startsWith('Spike'))assert.equal(axis,'Tip'+key[5])
 }
 assert.equal(new Set(shot.beams).size,27)
 assert.ok(!shot.names('jet').some(k=>/^(Tail[01]|Vernier)/.test(k)))
})

test('detached pods stay continuous across rack lift and are seek-independent',()=>{
 const {ex,pods,r}=fixture()
 const pose=()=>pods.flatMap(({node:n})=>[...n.position,...n.quaternion])
 ex(11.84)
 const before=pose(),q=new Quaternion()
 const past=pods.map(()=>new Quaternion())
 for(let i=0;i<=912;i++){
  ex(i/60)
  for(let j=0;j<10;j++){
   const node=pods[j].node
   node.getWorldQuaternion(q)
   if(i)assert.ok(past[j].angleTo(q)<.15,'frame '+i+' / '+node.name)
   past[j].copy(q)
  }
  assert.ok(r.n.DiscL.position.x<=.600001)
  assert.ok(r.n.Pack.position.y<=1.620001)
 }
 ex(11.84)
 assert.deepEqual(pose(),before)
})

test('shield normal follows the incoming line and the muzzle clears the field',()=>{
 const {r,sample}=fixture()
 const camera=new PerspectiveCamera(20,16/9,.3,80)
 camera.position.set(6.94,3.37,18)
 camera.lookAt(.15,.7,.32)
 camera.updateMatrixWorld(true)
 const shot=sample('aegis',1.71)
 assert.ok(clip('aegis').demonstration)
 assert.deepEqual(shot.names('shield'),['Guard'])
 assert.deepEqual(shot.beams,['RifleTip'])
 const local=v=>r.n.Unit.worldToLocal(v)
 const dir=local(r.world('Guard',0,0,1)).sub(local(r.world('Guard')))
 assert.ok(dir.z>.99)
 assert.ok(r.n.Guard.worldToLocal(r.world('RifleTip')).z>2)
 assert.ok(r.world('Guard').project(camera).x>r.world('RifleTip').project(camera).x+.28)
 near(r.world('Rifle').distanceTo(r.world('GripR')),0)
})

test('right grip, rear latch and left grip remain exact through a scrub',()=>{
 const {r,sample}=fixture()
 for(const [k,swap,key] of [[0,0,'GripR'],[1,0,'Clamp'],[1,1,'GripL'],[1,0,'Clamp']]){
  r.reset()
  stow(r,k,swap)
  near(r.world('Rifle').distanceTo(r.world(key)),0)
  near(r.world('Rifle',0,0,1).distanceTo(r.world(key,0,0,1)),0)
  near(r.n.RifleGrip.rotation.x,key==='Clamp'?-half:0)
 }
 sample('stowed',1.65)
 near(r.world('Rifle').distanceTo(r.world('Clamp')),0)
})

test('waist leaves the disc parked, spikes expose the two long cones only',()=>{
 const {r,sample}=fixture()
 assert.deepEqual(sample('waist',1.9).free,[8,9])
 near(r.n.DiscL.position.x,.12)
 assert.deepEqual(sample('spikes',1.62).free,[0,1])
 assert.ok(r.n.Unit.worldToLocal(r.world('Pod0')).z>3.9)
 assert.equal(sample('spikes',1.52).events('glow').filter(e=>e[3]==='pink').length,8)
 assert.deepEqual(sample('raised',1.5).free,[])
 near(r.n.Pack.position.y,1.62)
 near(r.n.Pack.position.z,-2.03)
})

test('X5 rays clear the housing on every EX pass without changing isolated fire',()=>{
 const {sample,ex}=fixture()
 for(const t of [1.56,6.07,8.50,11.83]){
  const rays=ex(t).events('beam')
  assert.ok(rays.some(e=>e[1].startsWith('Vent')))
  for(const e of rays)assert.equal(!!e[8],e[1].startsWith('Vent'))
 }
 for(const [id,t] of [['mounted',1.56],['dragoon',2.46],['crossFire',2.35]]){
  const rays=sample(id,t).events('beam')
  assert.ok(rays.some(e=>e[1].startsWith('Vent')))
  assert.ok(rays.every(e=>!e[8]))
 }
})

test('a launch lights only the cleared tails and keeps the drive wash distinct',()=>{
 const {sample,ex}=fixture()
 assert.ok(ex(4.699).events('jet').every(e=>!e[1].startsWith('Tail')))
 for(const [id,t,n] of [['legendEx',5.04,10],['formation',.84,10],['waist',.91,2]]){
  const shot=sample(id,t)
  const jets=shot.events('jet')
  const tails=jets.filter(e=>e[1].startsWith('Tail'))
  assert.equal(tails.length,n)
  assert.ok(tails.every(e=>e[5]===2&&e[2]>.8&&e[2]<=1))
  assert.equal(shot.events('glow').filter(e=>e[3]==='white').length,n)
  assert.equal(jets.filter(e=>e[5]===1).length,14)
 }
 assert.ok(ex(5.63).events('glow').every(e=>e[3]!=='white'))
 assert.ok(sample('spikes',1.52).events('jet').every(e=>!e[5]))
})

test('the hand carries the muzzle aft before release and clears the handle as it folds',()=>{
 const {r,sample}=fixture()
 const gun=k=>r.n.Torso.worldToLocal(r.world(k))
 sample('stowed',0)
 const front=gun('Rifle')
 sample('stowed',.57)
 assert.ok(gun('Rifle').z<front.z-1.44)
 near(gun('Rifle').distanceTo(gun('GripR')),0)
 near(r.n.RifleGrip.rotation.x,0)
 sample('stowed',.88)
 assert.ok(gun('Rifle').distanceTo(gun('GripR'))>1.4)
 assert.ok(r.n.RifleGrip.rotation.x<0)
 const at=sample('stowed',1.49).events('sound').find(e=>e[3]==='RifleGrip')
 near(at[2],.56*1.52,.001)
 near(at[5],.24*1.52,.001)
 for(const side of ['L','R']){
  const prior=new Quaternion(),tip=v()
  for(let i=0;i<=70;i++){
   r.reset()
   const f=Math.min(1,i/(60*1.16))
   if(side==='R')stow(r,f)
   else stow(r,1,1-f)
   const node=r.n.Rifle
   if(i){
    assert.ok(prior.angleTo(node.quaternion)<.245)
    assert.ok(tip.distanceTo(gun('RifleTip'))<.46)
   }
   prior.copy(node.quaternion)
   tip.copy(gun('RifleTip'))
  }
 }
})
