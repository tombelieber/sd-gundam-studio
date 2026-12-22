import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Group,PerspectiveCamera,Vector3} from 'three'
import {packLab,packRoute} from './pack-lab.js'
import {packControls,packJoints} from './pack-controls.js'
import {packView} from './pack-view.js'
import {changeover} from './changeover.js'
import {rig} from './rig.js'

const degree=Math.PI/180
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
const tr=en=>en
function group(parent,name){
 const node=new Group()
 node.name=name
 parent.add(node)
 return node
}
function fixture(unit){
 const model=new Group()
 const body=group(model,'Unit'),pack=group(body,'Pack')
 for(const joint of packJoints(unit,tr)){
  for(const side of joint.paired?['L','R']:['']){
   const node=group(joint.id==='Socket'?body:pack,joint.id+side)
   node.rotation[joint.axis]=(side==='R'?-1:1)*joint.base
  }
 }
 if(unit==='legend')for(let i=0;i<10;i++){
  const dock=model.getObjectByName((i<8?'Disc':'Socket')+(i%2?'R':'L'))
  const node=group(dock,'Pod'+i)
  node.position.set(i%2?-1:1,3-(i>>1),0)
  group(node,'Tip'+i).position.z=1.1
  group(node,'Tail'+i).position.z=-.1
 }
 const r=rig(model)
 return {r,controls:packControls(unit,r,tr)}
}

test('Wings links only target actions that use the selected pack',()=>{
 const go=(unit,q)=>packRoute(unit,new URLSearchParams(q))
 assert.equal(go('legend','mode=waist'),'waist')
 assert.equal(go('legend','clip=rifle&mode=raised'),'raised')
 assert.equal(go('legend','clip=rifle'),'formation')
 assert.equal(go('legend','mode=__proto__'),'formation')
 assert.equal(go('destiny','mode=fold'),'folded')
 assert.equal(go('destiny','clip=blast&mode=light'),'blast')
 assert.equal(go('infinite-justice','clip=fatum'),'fatum')
 assert.equal(go('infinite-justice','mode=ride'),'ride')
 assert.equal(go('infinite-justice','mode=formation'),'wingedge')
})

test('absolute hinge edits keep asymmetric motion and reset only the selected side',()=>{
 const {r,controls:c}=fixture('destiny')
 const sample=()=>{
  r.reset()
  r.rot('WingL',.035,0,40*degree)
  r.rot('WingR',.035,0,-32*degree)
  c.apply(r)
 }
 sample()
 c.set(5,true);sample()
 assert.deepEqual(c.values(),[45,37])
 close(r.n.WingL.rotation.z,45*degree)
 close(r.n.WingR.rotation.z,-37*degree)
 close(r.n.WingR.rotation.x,.035)
 c.select('Wing','R');c.reset(false)
 c.tick(.115);sample()
 close(r.n.WingR.rotation.z,-34.5*degree)
 close(r.n.WingL.rotation.z,45*degree)
 c.tick(.13);sample()
 close(r.n.WingR.rotation.z,-32*degree)
 c.reset();c.tick(.25);sample()
 assert.equal(c.active(),false)
 close(r.n.WingL.rotation.z,40*degree)
})

test('Fatum joints obey local axes on both wings, folded nose, tail and white guns',()=>{
 const {r,controls:c}=fixture('infinite-justice')
 assert.deepEqual(c.values(),[0,0])
 c.set(25)
 c.select('Nose');c.set(125)
 c.select('Fin');c.set(22)
 c.select('Cannon','R');c.set(-5)
 for(let j=0;j<3;j++){
  r.reset();c.apply(r)
  close(r.n.WingL.rotation.y,1.4-25*degree)
  close(r.n.WingR.rotation.y,-1.4+25*degree)
  close(r.n.Nose.rotation.x,-Math.PI+125*degree)
  close(r.n.Fin.rotation.x,-.61+22*degree)
  close(r.n.CannonR.rotation.x,-5*degree)
  close(r.n.CannonL.rotation.x,0)
 }
})

test('loaded hardware follows its tray while deployed pods retain position and aim',()=>{
 const {r,controls:c}=fixture('legend')
 r.rot('Unit',.13,.23,-.34)
 r.move('Pod0',3,-1,4)
 r.move('Pod9',1,-3,3)
 const before=['Tip0','Tail0','Tip9','Tail9','Tip2','Tip8'].map(key=>r.world(key))
 c.select('Disc','L');c.set(48)
 c.select('Socket','');c.set(23)
 c.apply(r)
 for(const [i,key] of ['Tip0','Tail0','Tip9','Tail9'].entries())close(r.world(key).distanceTo(before[i]),0)
 assert.ok(r.world('Tip2').distanceTo(before[4])>.4)
 assert.ok(r.world('Tip8').distanceTo(before[5])>.4)
 assert.ok(r.n.Pack.position.y>.5)
 close(r.n.DiscR.rotation.x,0)
})

test('following an individual X5 preserves orbit and zoom as it leaves its seat',()=>{
 const {r}=fixture('legend')
 const camera=new PerspectiveCamera(),target=new Vector3()
 const app={r,camera,controls:{target},view(yaw,pitch,scale,portrait,box){
  box.getCenter(target);camera.position.copy(target).add(new Vector3(-2,1,3))
 }}
 const view=packView({app,unit:'legend',o:{},redraw(){}})
 view.focus(9,'formation')
 const start=target.clone(),offset=camera.position.clone().sub(target)
 r.move('Pod9',1.32,-2.31,.4);view.track(r)
 close(target.distanceTo(start.add(new Vector3(1.32,-2.31,.4))),0)
 close(camera.position.clone().sub(target).distanceTo(offset),0)
 view.release()
 r.move('Pod9',.13,.21,.52);view.track(r)
 close(target.distanceTo(start),0)
})

test('the reel returns through the authored pose, stops docked, and can loop',()=>{
 const {r}=fixture('destiny'),transition=changeover()
 const records=[]
 const clips=new Map()
 const state={loop:false}
 const ctx={
  unit:'destiny',tr,params:new URLSearchParams('mode=reel'),o:{},read:()=>state,
  app:{r,parts:{bounds:()=>new Box3()},view(){}},redraw(){},
  play(id,run,at){
   const type=['arrival','dash'].includes(id)?'motion':'state'
   if(!clips.has(id))clips.set(id,{id,duration:2,hero:1.81,type,en:id})
   Object.assign(state,{clip:clips.get(id),t:at??(run?0:1.81),playing:run})
   records.push(id)
  },
  change(id,run,after){
   state.playing=false
   transition.queue(state.clip,state.t,()=>{ctx.play(id,run);after()})
  }
 }
 const lab=packLab(ctx)
 lab.init()
 assert.equal(ctx.o.plates,'IO')
 for(let lap=0;lap<6;lap++){
  const clip=state.clip
  state.t=clip.duration
  assert.ok(lab.ended(clip))
  if(clip.type==='state'){
   assert.equal(state.clip,clip)
   const mid=transition.advance(.44)
   close(mid,1)
   transition.advance(.45)
  }
 }
 assert.deepEqual(records,['folded','spread','light','flight','dash','arrival','folded'])
 assert.equal(state.playing,false)
 assert.equal(state.t,0)
 state.loop=true
 state.clip=clips.get('arrival');state.t=state.clip.duration
 lab.ended(state.clip)
 assert.equal(state.clip.id,'folded')
 assert.equal(state.playing,true)
})
