import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {Group,Matrix4,PerspectiveCamera,Scene,Vector3} from 'three'
import {fixture} from './actions-justice-carrier-fixture.js'
import {restMotion} from './common.js'
import * as justice from './infinite-justice.js'
import {rig} from './rig.js'
import {optics} from './optics.js'
import {studioEffects} from './studio-fx.js'

const hook=registerHooks({resolve(key,context,next){
 if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
 return next(key==='./stage/effects'?'./stage/effects.js':key,context)
}})
const {init:light}=await import('./actions-destiny-wings-light.js').finally(()=>hook.deregister())
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-6,a.toArray()+' / '+b.toArray())
const all=()=>true

function stage(unit='infinite-justice',r=fixture()){
 const scene=new Scene(),camera=new PerspectiveCamera()
 const model=r.n.Unit.parent
 scene.add(model)
 const fx=optics(scene,camera,r.n)
 const options={showFX:true,clay:false,plates:null,side:'',explode:0,solid:null}
 const keys=['beam','spark','glow','jet','line','shield','cable']
 let calls,visible
 for(const key of keys){
  const draw=fx[key]
  fx[key]=(...args)=>{
   if(args[key==='line'?2:key==='cable'?3:1]>.001)calls[key].push(args.map(v=>v?.isVector3?v.clone():v))
   draw(...args)
  }
 }
 Object.assign(r,fx,{sound:(...a)=>calls.sound.push(a)})
 if(unit==='infinite-justice')justice.init(r,scene)
 if(unit==='destiny')light(r,scene,camera)
 const parts={visible:(joint,plate)=>visible(joint,plate)}
 const effects=studioEffects({unit,r,fx,options,model,scene,parts})
 const get=name=>scene.getObjectByName(name)
 const volume=kind=>get('Studio '+kind).geometry
 function sample(id,t,edit,show=all,score){
  calls={sound:[]}
  for(const key of keys)calls[key]=[]
  const clip=justice.actions.find(c=>c.id===id)??{id,duration:4}
  visible=null
  fx.begin(t);r.reset()
  effects.begin(clip,t,!!edit)
  if(score)score(r)
  else{
   restMotion(r,unit,id,t,clip.duration)
   justice.animate(r,id,t,clip.duration)
  }
  edit?.(r)
  model.updateWorldMatrix(true,true)
  visible=show
  effects.finish(clip,t,!!edit)
  scene.updateMatrixWorld(true)
  fx.end()
  return calls
 }
 return {sample,r,options,volume,get}
}

test('edited wing and shin blades use both final endpoints, including partial ignition and glows',()=>{
 const {sample,r,options}=stage()
 const origin=sample('wingedge',1.7)
 options.plates='JO';options.side='L'
 const edited=sample('wingedge',1.7,r=>r.rot('WingL',.3,.6,-.52),(joint,plate)=>joint==='WingL'&&plate==='O')
 assert.equal(edited.line.length,1)
 near(edited.line[0][0],r.world('WingRootL'))
 near(edited.line[0][1],r.world('WingEndL'))
 near(edited.glow[0][0],r.world('WingEndL'))
 assert.ok(edited.line[0][1].distanceTo(origin.line[0][1])>.5)
 options.plates=null;options.side=''
 assert.deepEqual(sample('wingedge',1.7),origin)
 const {line,glow}=sample('shins',.84,r=>r.rot('FootR',.4,.32,.11))
 const [a,b,k]=line[0]
 assert.ok(k>0&&k<1)
 near(a,r.world('ShinR'))
 near(b,a.clone().lerp(r.world('ToeR'),k))
 near(glow[1][0],b)
})

test('carrier-only volley masks head, rifle, boot, screen flash and their cues but keeps real deck fire',()=>{
 const {sample,r,options,volume}=stage()
 const raw=sample('fatum',4.98)
 assert.ok(raw.beam.some(a=>a[0]==='RifleTip'))
 assert.ok(r.fire>0)
 options.plates='IJO';options.side='R'
 const {beam,jet,spark,sound}=sample('fatum',4.98,r=>r.rot('CannonR',.23,.05),
  joint=>joint==='Pack'||joint==='CannonR')
 assert.deepEqual(beam.map(a=>a[0]),['CannonTipR'])
 assert.deepEqual(jet.map(a=>a[0]),['JetR'])
 assert.deepEqual(spark,[])
 assert.ok(sound.every(a=>a[2]==='CannonTipR'||a[2]==='Pack'))
 assert.equal(r.fire,0)
 near(new Vector3().fromBufferAttribute(volume('beam').getAttribute('sourceLength'),0),r.world('CannonTipR'))
 options.plates='A';options.side='L'
 const shots=sample('vulcan',81/60,null,joint=>joint==='Head')
 assert.deepEqual(shots.spark.map(a=>a[0]),['VulcanL'])
 assert.equal(shots.line.length,2)
 assert.ok(shots.sound.every(a=>a[2].endsWith('L')))
})

test('both halves of the staff wake move with their own hilt and survive reverse seeks',()=>{
 const {sample,r,options}=stage()
 const before=sample('lacerta',3.42)
 assert.equal(before.line.length,42)
 options.plates='M';options.side='L'
 const bend=r=>r.rot('SaberL',.17,.6,.45)
 const selected=joint=>joint==='SaberL'
 const active=sample('lacerta',3.42,bend,selected)
 assert.equal(active.line.length,21)
 near(active.line[0][0],r.world('SaberTipL'))
 near(active.line[0][1],active.line[1][0])
 for(let i=1;i<21;i+=2){
  near(active.line[i][0],active.line[i+1][1])
  near(active.line[i][1],active.line[i+1][0])
 }
 sample('lacerta',2.0,bend,selected)
 assert.deepEqual(sample('lacerta',3.42,bend,selected),active)
})

test('grapple endpoints and sweep tip follow edits, hidden cable, iris and trail disappear on the same frame',()=>{
 const {r,sample,get,options}=stage()
 const tether=get('Grapple tether'),trail=get('Justice sweep')
 const moved=r=>{r.rot('Shield',-.36,.45,.12);r.rot('Grapple',.18,-.12)}
 options.plates='L'
 const {cable}=sample('grapple',1.42,moved)
 assert.ok(tether.visible)
 near(cable[0][0],r.world('CableBase'))
 near(cable[0][2],r.world('GrappleTail'))
 sample('grapple',1.42,moved,joint=>joint==='Shield')
 assert.equal(tether.visible,false)
 sample('edge',2.2,r=>r.rot('Boomerang',.16,.39))
 assert.ok(trail.visible)
 const {hub,radius}=trail.material.uniforms
 near(hub.value.clone().add(radius.value),r.world('BoomerangTip',0,0,1.78))
 options.side='R'
 sample('edge',2.2,null,joint=>joint==='Rifle')
 assert.equal(trail.visible,false)
 options.side='';options.plates='NL'
 assert.equal(sample('guard',1.9,null,(j,p)=>j==='Shield'&&p==='N').shield.length,1)
 assert.equal(sample('guard',1.9,null,(j,p)=>j==='Shield'&&p==='L').shield.length,0)
})

test('clay, hidden effects, detached geometry and single-solid isolation stay dark and restore without a seek',()=>{
 const {sample,get,options,volume}=stage()
 const wake=get('Justice sweep')
 for(const override of [{clay:true},{showFX:false},{explode:.01},{plates:'L',solid:'piece'}]){
  const prior={...options}
  assert.ok(sample('edge',2.2).line.length)
  assert.ok(wake.visible)
  Object.assign(options,override)
  const dark=sample('edge',2.2)
  assert.equal(wake.visible,false)
  assert.deepEqual(dark.line,[])
  for(const kind of ['beam','star','plume'])assert.equal(volume(kind).instanceCount,0)
  Object.assign(options,prior)
 }
 options.solid='piece'
 assert.ok(sample('edge',2.2).line.length)
 assert.ok(wake.visible)
})

test('pilot trim replaces an outlet once and cancels grounded boot thrust without touching other jets',()=>{
 const {sample}=stage()
 const result=sample('idle',1,r=>{
  r.trimJet('JetL',.32,'blue',1.3,2)
  r.trimJet('JetL',.51,'blue',1.6,1)
  r.trimJet('SoleRearL',0,'cyan',0,1)
 },all,r=>{
  r.jet('JetL',.9,'blue',2,1)
  r.jet('JetR',.72,'blue',1,1)
  r.jet('SoleRearL',.3,'cyan',1,1)
 })
 assert.deepEqual(result.jet,[['JetL',.51,'blue',1.6,1],['JetR',.72,'blue',1,1]])
})

function node(parent,name,x=0,y=0,z=0){
 const joint=new Group()
 joint.name=name;joint.position.set(x,y,z);parent.add(joint)
 return joint
}

test('the radiator follows the last vane edit, separates the two banks and clears on a hidden pack',()=>{
 const root=new Group(),pack=node(node(root,'Unit'),'Pack')
 for(const [side,s] of [['L',1],['R',-1]]){
  const wing=node(pack,'Wing'+side,s,0,0)
  node(wing,'WingTip'+side,s*.56,-3.92,-.2)
  for(let i=0;i<4;i++)node(node(pack,'Vane'+i+side,s),'VaneTip'+i+side,s*(2-i*.45),-2,.1)
  node(node(pack,'Boom'+side,s,1,0),'BoomTip'+side,.12,0,.18)
 }
 const {get,sample,options}=stage('destiny',rig(root))
 const sheet=get('Air light')
 const matrix=()=>{const m=new Matrix4();sheet.getMatrixAt(0,m);return m}
 const burn=r=>{r.destinyLight.sweep.clear();r.destinyLight.sample(3,1)}
 sample('light',3,null,all,burn)
 assert.equal(sheet.count,8)
 const before=matrix()
 options.plates='IO';options.side='L'
 sample('light',3,r=>r.rot('WingL',.61),joint=>joint==='WingL',burn)
 assert.equal(sheet.count,4)
 assert.ok(!before.equals(matrix()))
 const ignition=sample('light',2.13,null,joint=>joint==='WingL',r=>r.destinyLight.sample(2.13,1,.9))
 assert.deepEqual(ignition.glow,[])
 options.plates='J'
 const edge=r=>{
  r.destinyLight.sweep.queue(-1,1,.7,false)
  r.destinyLight.sweep.queue(1,1,.7,false)
  r.destinyLight.sample(2.68,0)
 }
 const {line}=sample('flash',2.68,null,joint=>joint==='BoomL',edge)
 assert.equal(sheet.count,0)
 assert.equal(line.length,1)
 assert.ok(get('Flash sweep L').visible)
 assert.ok(!get('Flash sweep R').visible)
 options.showFX=false
 sample('flash',2.68,null,all,edge)
 assert.ok(!get('Flash sweep L').visible)
})

test('partial Arondight follows the fold hinge and the selected palm alone carries its shield',()=>{
 const unit=node(new Group(),'Unit'),pack=node(unit,'Pack'),sword=node(pack,'Sword',.9,.3,.2)
 node(sword,'SwordBase',0,.1,0)
 node(node(sword,'SwordFold',0,.6,0),'SwordEnd',0,2.8,.13)
 for(const side of ['L','R'])node(node(unit,'PalmFrame'+side,side==='L'?1:-1),'Guard'+side,0,-.31,-.2)
 const {sample,r,options}=stage('destiny',rig(unit.parent))
 options.plates='M'
 const blade=sample('sword',2.77,r=>r.rot('SwordFold',.37),all,r=>{
  const start=r.world('SwordBase'),end=r.world('SwordEnd').lerp(start,.6)
  r.line(start,end,.4,'pink',.108)
  r.glow(end,.51,'pink',.55)
 })
 near(blade.line[0][1],r.world('SwordBase').lerp(r.world('SwordEnd'),.4))
 near(blade.glow[0][0],blade.line[0][1])
 options.plates='NF';options.armOnly=true;options.side='R'
 const guard=sample('dualSolidus',3.1,null,name=>name==='PalmFrameR',r=>{
  r.shield('GuardL',1)
  r.shield('GuardR',1)
 })
 assert.deepEqual(guard.shield,[['GuardR',1]])
})

test('X7 main and rim bores share a joint but keep their own plates and axes',()=>{
 const root=new Group(),unit=node(root,'Unit'),pod=node(node(unit,'DiscL'),'Pod0',2,1,.6)
 node(pod,'Tip0',0,0,2)
 node(pod,'Spike0A',.16,.05,1.7).rotation.x=.732
 node(pod,'Tail0',0,0,-.3)
 node(node(unit,'FootL'),'SoleRearL',.16,-.32,0)
 const {sample,r,options}=stage('legend',rig(root))
 options.plates='O'
 const score=r=>{
  r.jet('Tail0',1,'blue',1)
  r.jet('SoleRearL',1,'blue',1)
  r.beam('Tip0',1,'mint',.05,15,1)
  r.beam('Spike0A',1,'mint',.05,15,1,'Tip0')
  r.spark('Tip0',1,'jade',.62)
  r.glow(r.world('Spike0A'),.4,'pink',.3)
  r.line(r.world('Spike0A'),r.world('Spike0A',0,0,1.2),1,'pink',.063)
 }
 const rim=sample('spikes',2.1,r=>r.rot('Pod0',.36,.4), (j,p)=>j==='Pod0'&&p==='O',score)
 assert.deepEqual(rim.jet,[])
 assert.deepEqual(rim.spark,[])
 assert.deepEqual(rim.beam.map(a=>[a[0],a[6]]),[['Spike0A','Tip0']])
 near(rim.line[0][0],r.world('Spike0A'))
 near(rim.line[0][1],r.world('Spike0A',0,0,1.2))
 near(rim.glow[0][0],r.world('Spike0A'))
 options.plates='J'
 const core=sample('formation',2,null,(j,p)=>j==='Pod0'&&p==='J',score)
 assert.deepEqual(core.jet.map(a=>a[0]),['Tail0'])
 assert.deepEqual(core.line,[])
 assert.deepEqual(core.glow,[])
 assert.deepEqual(core.beam.map(a=>a[0]),['Tip0'])
})
