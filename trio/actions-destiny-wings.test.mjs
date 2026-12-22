import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {Group,Matrix4,PerspectiveCamera,Quaternion,Scene,Vector3} from 'three'
import {rig} from './rig.js'
import {restMotion} from './common.js'

const hook=registerHooks({
 resolve(key,context,next){
  if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
  return next(key==='./stage/effects'?'./stage/effects.js':key,context)
 }
})
const {actions,init,animate}=await import('./destiny.js').finally(()=>hook.deregister())
const {PI}=Math,half=PI/2
const sides=[['L',1,'R'],['R',-1,'L']]
const tips=[[1.938,-1.8045,-.078],[1.405,-1.931,-.015],[1.034,-2.025,.048],[.169,-3.18,.123]]
const close=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b)
const point=(a,b)=>close(a.distanceTo(b),0)

// A transformed copy of the physical pivot chain, with the actuators,
// bearings and optical ports independent of the downloadable geometry.
function fixture(){
 const scene=new Scene(),camera=new PerspectiveCamera(26,16/9,.3,80)
 const part=(parent,name,x=0,y=0,z=0)=>{
  const node=new Group()
  node.name=name;node.position.set(x,y,z);parent.add(node)
  return node
 }
 const model=part(scene,'Model',.42,1.91,-.64)
 model.rotation.set(.27,.72,-.31)
 const unit=part(model,'Unit'),body=part(unit,'Torso'),pack=part(body,'Pack',0,.71,-1)
 const waist=part(unit,'Waist')
 part(body,'Head',0,1.079,.058)
 for(const [side,s] of sides){
  const left=s===1
  const wing=part(pack,'Wing'+side,s*1.19,.34,-.38)
  part(wing,'WingTip'+side,s*.537264,-3.918775,-.205)
  const hip=part(unit,'Hip'+side,s*.54,-.47)
  hip.rotation.set(0,s*PI/30,s*PI/30)
  const knee=part(hip,'Knee'+side,0,-.89)
  part(knee,'Foot'+side,0,-1.04).rotation.z=-s*PI/30
  for(const name of ['Cuff','CalfHood','CalfPivot'])part(knee,name+side)
  for(const name of ['SkirtFront','SkirtRear'])part(waist,name+side)
  const plate=part(body,'Shoulder'+side,s*1.26,.63)
  const boom=part(plate,'Boom'+side,s*.37,.17)
  part(boom,'BoomPoint'+side,s*1.06,.66)
  part(boom,'BoomTip'+side).quaternion.setFromUnitVectors(new Vector3(0,0,1),new Vector3(-s*1.06,-.66,0).normalize())
  const arm=part(body,'Arm'+side,s*1.26,.63)
  arm.rotation.z=s*.23
  const elbow=part(arm,'Elbow'+side,0,-.79)
  elbow.rotation.x=left?-.2:-half
  const hand=part(elbow,'Hand'+side,0,-.76)
  if(left)part(elbow,'Shield',.42,-.57,.19).rotation.y=1.1
  else{
   hand.rotation.x=half
   const gun=part(hand,'Rifle',0,.04,.348)
   part(gun,'Foregrip',0,.124,.813)
   part(gun,'Scope',0,.46,.46)
  }
  const palm=part(hand,'PalmFrame'+side,s*.224,left?-.26:.04,left?-.282:.036)
  palm.quaternion.set(-.5,-s*.5,s*.5,.5)
  part(palm,'Thumb'+side,s*.119,-.181,.057)
  tips.forEach(([x,y,z],i)=>{
   part(part(pack,'Vane'+i+side,s*1.19,.34,-.38),'VaneTip'+i+side,s*x,y,z)
   const finger=part(palm,'Finger'+i+side,s*(.15-.1*i),-.451,.08)
   const knuckle=part(finger,'Knuckle'+i+side,0,-.23)
   finger.rotation.x=knuckle.rotation.x=-1.42
   part(knuckle,'Tip'+i+side,0,-.242).rotation.x=-1.25
  })
 }
 const r=rig(model),lines=[],sounds=[]
 Object.assign(r,{
  sound:(...e)=>sounds.push(e),jet(){},glow(){},
  line:(start,end,k,color)=>lines.push({start:start.clone(),end:end.clone(),k,color})
 })
 const fx=init(r,scene,camera),sheet=scene.getObjectByName('Air light')
 const trail=side=>scene.getObjectByName('Flash sweep '+side)
 function pose(id,t,edit,plates,side){
  const {duration}=actions.find(a=>a.id===id)
  lines.length=sounds.length=0
  r.reset()
  if(edit)fx.prepare()
  restMotion(r,'destiny',id,t,duration)
  animate(r,id,t,duration)
  if(edit){edit(r);fx.filter(plates,side);fx.refresh()}
  scene.updateMatrixWorld(true)
 }
 const local=(key,v)=>r.n[key].worldToLocal(v.clone())
 return {r,model,fx,pose,lines,sounds,sheet,trail,local}
}

test('the rifle seats before a horizontal spark, high V and brief white flare',()=>{
 const {r,pose,lines,sounds,sheet,local}=fixture()
 const rise=()=>local('Pack',r.world('WingTipL')).y-r.n.WingL.position.y
 pose('folded',1.45)
 for(const side of ['L','R'])for(const part of ['Wing','Vane0','Vane1','Vane2','Vane3']){
  close(r.n[part+side].rotation.z,0)
 }
 pose('light',115/60)
 assert.ok(rise()<-1.3)
 point(local('Torso',r.world('Rifle')),new Vector3(-.055,-.86,-.765))
 pose('light',119/60)
 assert.ok(Math.abs(rise())<.07)
 assert.equal(lines.length,4)
 assert.equal(sheet.count,0)
 pose('light',123/60)
 assert.ok(rise()>1.8)
 assert.equal(sheet.count,0)
 pose('light',125/60)
 assert.ok(sheet.count>0&&sheet.count<8)
 pose('light',129/60)
 assert.equal(sheet.count,8)
 assert.ok(r.fire>.8)
 const span=()=>{
  const m=new Matrix4()
  sheet.getMatrixAt(0,m)
  return new Vector3().setFromMatrixColumn(m,1).length()
 }
 const peak=span()
 assert.ok(sounds.some(([type,t,key,voice])=>type==='field'&&key==='Pack'&&voice==='wings'&&Math.abs(t-124/60)<1e-6))
 pose('light',3)
 assert.equal(r.fire,0)
 assert.ok(peak>span()*1.21)
 assert.ok(local('Unit',r.world('FootL')).x<.65)
 pose('spread',161/60)
 assert.equal(sheet.count,0)
 assert.equal(lines.length,0)
 assert.ok(rise()>2.2)
})

test('sparse sectors and a one-side hinge edit keep physical roots on a banked pack',()=>{
 const {r,pose,sheet,fx,lines}=fixture()
 const snapshot=()=>['aSpan','aFlank','aSeed','aLevel'].map(key=>[...sheet.geometry.attributes[key].array])
 pose('light',3)
 const full=snapshot()
 const frame=new Matrix4()
 pose('light',125/60)
 pose('light',129/60,x=>x.rot('WingR',0,.16,-.33),['O'],'R')
 assert.equal(sheet.count,4)
 sheet.getMatrixAt(0,frame)
 const axis=r.n.WingTipR.position.clone().applyQuaternion(r.n.WingR.quaternion).normalize()
 const anchor=r.n.WingR.position.clone().addScaledVector(axis,.49)
 anchor.z-=.085
 point(new Vector3().setFromMatrixPosition(frame),r.n.Pack.localToWorld(anchor))
 pose('light',3)
 assert.deepEqual(snapshot(),full)
 pose('light',129/60,()=>{},['J'])
 assert.equal(sheet.visible,false)
 assert.equal(lines.length,0)
 fx.clear()
 assert.equal(sheet.count,0)
})

for(const id of ['flash','flashSaber'])test(id+' uses real opposite grips, ports, shoulder rails and a continuous return',()=>{
 const {r,pose,lines,trail,local}=fixture()
 const {duration}=actions.find(a=>a.id===id)
 const saber=id==='flashSaber'
 const previous={},held={},initial={}
 for(let i=0;i<=duration*60;i++){
  const t=i/60
  pose(id,t)
  const blades=lines.filter(a=>a.color==='pink')
  for(const [side,s,other] of sides){
   const boom=r.n['Boom'+other]
   const quat=boom.getWorldQuaternion(new Quaternion())
   if(i===0)initial[side]=boom.matrixWorld.clone()
   if(previous[side]){
    const airborne=!saber&&t>2.48&&t<3.98
    assert.ok(previous[side].angleTo(quat)<(airborne?.66:.27),side+' at '+i)
   }
   previous[side]=quat
   if(i===(s>0?85:87)){
    close(boom.position.x*-s,1.09,.003)
    close(boom.position.y,.68,.003)
   }
   const time=Math.min(t,duration-t)
   const grasp=time>=2.067&&(saber||t<=2.48||t>=3.958)
   if(grasp){
    const hilt=r.world('Boom'+other,-s*.64,.222)
    point(local('PalmFrame'+side,hilt),new Vector3(0,-.312,.224))
    held[side]=(held[side]||0)+1
   }
   if(blades.length){
    const tip='BoomTip'+other
    const shaft=blades[s>0?0:1]
    point(shaft.start,r.world(tip))
    point(shaft.end,r.world(tip,0,0,(saber?2.746:.846)*shaft.k))
   }
   const track=trail(other)
   if(track.visible){
    assert.ok(!saber&&t>2.48&&t<3.958)
    const u=track.material.uniforms
    point(u.hub.value.clone().add(u.radius.value),blades[s>0?0:1].end)
    close(u.spinAxis.value.dot(u.radius.value),0)
    assert.ok(u.sweep.value*s<0)
   }
   if(i===161)assert.equal(track.visible,!saber)
   if(i===duration*60)boom.matrixWorld.elements.forEach((x,j)=>close(x,initial[side].elements[j]))
  }
  if(i===145&&!saber){
   const x=p=>local('Model',p).x
   assert.ok(x(blades[0].start)>0&&x(blades[0].end)<0)
   assert.ok(x(blades[1].start)<0&&x(blades[1].end)>0)
  }
 }
 assert.ok(held.L>35&&held.R>35)
})

test('a deferred wrist edit moves the lit port and the complete world-space sweep together',()=>{
 const {fx,r,pose,trail,lines,sheet}=fixture()
 pose('flash',2.818,x=>x.rot('BoomR',.2,.35,-.4),['J'],'R')
 assert.equal(sheet.visible,false)
 assert.equal(lines.length,1)
 assert.equal(trail('L').visible,false)
 const ring=trail('R')
 assert.equal(ring.visible,true)
 const u=ring.material.uniforms
 close(u.sweep.value,-2*PI)
 point(lines[0].start,r.world('BoomTipR'))
 point(u.hub.value.clone().add(u.radius.value),r.world('BoomTipR',0,0,.846))
 point(u.spinAxis.value,new Vector3(0,0,1).transformDirection(r.n.BoomR.matrixWorld))
 assert.ok(!/uniform [^;]*\bnormal\b/.test(ring.material.vertexShader))
 fx.clear()
 assert.equal(ring.visible,false)
 pose('flash',2.818)
 assert.equal(sheet.count,8)
 pose('folded',1)
 assert.equal(ring.visible,false)
 assert.equal(sheet.visible,false)
})

test('the long cut clears the crown between 60 Hz samples while the eccentric bearing stays seated',()=>{
 const {r,pose,lines,local}=fixture()
 for(let i=681;i<=696;i++){
  pose('flashSaber',i/240)
  const blade=lines.find(l=>l.color==='pink'&&l.start.distanceTo(r.world('BoomTipR'))<1e-6)
  assert.ok(blade)
  // Both ends stay outboard of the helmet during the closest part of the cut.
  assert.ok(local('Unit',blade.start).x>2.25)
  assert.ok(local('Unit',blade.end).x>2.14)
  const bearing=new Vector3(.094,-.014,-.085).multiplyScalar(.789)
  const pivot=r.n.HandL.localToWorld(bearing.clone())
  point(local('ElbowL',pivot),bearing.add(new Vector3(0,-.76,0)))
 }
})

test('the front camera reads a crossed pair before opposite high and low release paths',()=>{
 const {model,r,pose,lines,trail}=fixture()
 const camera=new PerspectiveCamera(26,16/9,.3,80)
 function view(eye,focus,fov){
  camera.fov=fov
  camera.position.copy(model.localToWorld(new Vector3(...eye)))
  camera.up.set(0,1,0).transformDirection(model.matrixWorld)
  camera.lookAt(model.localToWorld(new Vector3(...focus)))
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
 }
 const screen=v=>v.clone().project(camera)
 pose('flash',2.425)
 view([2.584,2.09,19.397],[-.12,.39,.16],26)
 assert.ok(screen(lines[0].start).x>screen(lines[1].start).x)
 assert.ok(screen(lines[0].end).x<screen(lines[1].end).x)
 pose('flash',2.818)
 view([1.504,1.523,20.971],[-2.82,-1.4,.63],52)
 const centre=side=>screen(trail(side).material.uniforms.hub.value)
 const low=centre('R'),high=centre('L')
 assert.ok(low.x-high.x>.25&&high.y-low.y>.08)
 for(const [key] of sides){
  const m=new Matrix4().multiplyMatrices(camera.matrixWorldInverse,r.n['Boom'+key].matrixWorld)
  const axis=new Vector3(0,0,1).transformDirection(m)
  const visible=trail(key).material.uniforms.spinAxis.value.clone().transformDirection(camera.matrixWorldInverse)
  point(axis,visible)
  assert.ok(Math.abs(axis.z)>.3)
 }
})
