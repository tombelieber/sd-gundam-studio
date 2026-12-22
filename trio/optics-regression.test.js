import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {optics} from './optics.js'

function fixture(extra=[]){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera()
 const rig=new T.Group()
 scene.add(rig)
 const n={}
 for(const key of ['Tip','JetR','SoleRearInnerR','Guard','GuardL','GuardR',...extra]){
   n[key]=new T.Group()
   rig.add(n[key])
 }
 const uniforms={lightCount:{value:0},opticalCover:{value:0},
   lightColor:{value:[new T.Vector4()]},lightPoint:{value:[new T.Vector4()]}}
 const fx=optics(scene,camera,n,uniforms)
 const get=name=>scene.getObjectByName(name)
 const attr=(name,field,i=0)=>new T.Vector3().fromBufferAttribute(get(name).geometry.getAttribute(field),i)
 return {scene,camera,fx,rig,n,get,attr,uniforms}
}

test('sample transformed muzzle at end, preserve world-space shaft and sole directions',()=>{
 const {fx,scene,camera,rig,n,get,attr,uniforms}=fixture()
 fx.begin(.25)
 fx.beam('Tip',1,'mint')
 fx.jet('JetR',1,'blue')
 fx.jet('SoleRearInnerR',1,'blue')
 n.Tip.position.z=1
 rig.rotation.y=Math.PI/2
 rig.position.set(3,2,1)
 scene.updateMatrixWorld()
 fx.end()
 assert.ok(attr('Studio beam','sourceLength').distanceTo(new T.Vector3(4,2,1))<1e-5)
 assert.ok(attr('Studio beam','directionRadius').x>.99999)
 assert.ok(attr('Studio plume','directionRadius').x<-.99999)
 assert.ok(attr('Studio plume','directionRadius',1).y<-.99999)
 assert.ok(camera.layers.test(get('Studio beam').layers))
 assert.equal(uniforms.lightCount.value,1)
 assert.equal(uniforms.opticalCover.value,1)
 fx.begin(0)
 fx.end()
 assert.equal(uniforms.lightCount.value,0)
 assert.equal(uniforms.opticalCover.value,0)
 assert.equal(get('Studio beam').visible,false)
 assert.equal(get('Studio plume').visible,false)
})

test('all simultaneous shots, swords and plumes fit bounded batches across scrubs',()=>{
 const {fx,scene,get}=fixture()
 const children=scene.getObjectByName('Studio optics').children.length
 const a=new T.Vector3(),b=new T.Vector3(0,1,0)
 scene.updateMatrixWorld()
 for(const t of [1.2,.12,1.2]){
   fx.begin(t)
   for(let i=0;i<48;i++)fx.beam('Tip',.98,'red',.4,14,.47)
   for(let i=0;i<64;i++)fx.jet('JetR',.5,'blue')
   for(let i=0;i<128;i++)fx.glow(a,1,'amber')
   for(let i=0;i<32;i++)fx.spark('Tip',1,'amber')
   for(let i=0;i<64;i++)fx.line(a,b,.4,'pink')
   assert.throws(()=>fx.beam('Tip',1,'red'),/beam budget/)
   assert.throws(()=>fx.jet('JetR',1,'blue'),/jet budget/)
   assert.throws(()=>fx.line(a,b,1,'pink'),/line budget/)
   assert.throws(()=>fx.glow(a,1,'mint'),/glow budget/)
   assert.throws(()=>fx.spark('Tip',1,'amber'),/spark budget/)
   fx.end()
   assert.equal(get('Studio beam').geometry.instanceCount,112)
   assert.equal(get('Studio star').geometry.instanceCount,80)
   assert.equal(get('Studio plume').geometry.instanceCount,64)
   const layers=get('Studio optics').children.filter(mesh=>mesh.name==='Optical layer')
   assert.equal(layers[0].geometry.drawRange.count,256*6)
   assert.equal(layers[1].geometry.drawRange.count,64*6)
   assert.equal(scene.getObjectByName('Studio optics').children.length,children)
   for(const kind of ['beam','plume','star']){
     assert.ok(get('Studio '+kind).geometry.getAttribute('sourceLength').data.array.every(Number.isFinite))
   }
 }
})

test('independent iris guards and grapple remain finite on the centreline, reset on seek',()=>{
 const {fx,n,get,scene}=fixture()
 n.GuardL.position.x=2
 n.GuardR.position.x=-2
 scene.updateMatrixWorld()
 fx.begin(.88)
 fx.shield('Guard',1)
 fx.shield('GuardR',.5)
 fx.cable(new T.Vector3(),new T.Vector3(0,1,0),new T.Vector3(0,2,0),1)
 fx.end()
 const guards=[]
 scene.traverse(o=>{if(o.isMesh&&o.visible&&o.name==='Optical layer')guards.push(o)})
 assert.deepEqual(guards.map(o=>o.parent.matrixWorld.elements[12]),[2,-2])
 const tether=get('Grapple tether')
 assert.ok(tether.visible)
 assert.ok(tether.geometry.attributes.position.array.every(Number.isFinite))
 assert.equal(tether.geometry.attributes.position.getY(32*8),2)
 fx.begin(0)
 fx.end()
 assert.ok(!guards.some(o=>o.visible))
 assert.ok(!tether.visible)
})


test('use the two disc throats independently and sample each local nozzle after the pose',()=>{
 const {fx,scene,rig,n,attr,get}=fixture([
   'JetUpperR','JetLowerR','MantleOutletR','Tail1','Vernier1A','CalfAftR'
 ])
 fx.begin(.5)
 for(const name of ['JetR','MantleOutletR','Tail1','Vernier1A','CalfAftR','SoleRearInnerR']){
   fx.jet(name,1,'blue',.93)
 }
 rig.rotation.set(.1,.7,-.3)
 n.JetUpperR.position.y=.24
 n.JetLowerR.position.y=-.24
 n.MantleOutletR.rotation.x=.61
 n.Vernier1A.rotation.z=.86
 n.CalfAftR.rotation.y=.49
 scene.updateMatrixWorld(true)
 fx.end()
 const geo=get('Studio plume').geometry
 assert.equal(geo.instanceCount,7)
 const keys=['JetUpperR','JetLowerR','MantleOutletR','Tail1','Vernier1A','CalfAftR','SoleRearInnerR']
 for(const [i,name] of keys.entries()){
   const {matrixWorld}=n[name]
   const dir=new T.Vector3(0,i===6?-1:0,i===6?0:i===2?1:-1).transformDirection(matrixWorld)
   const pos=new T.Vector3().setFromMatrixPosition(matrixWorld)
   assert.ok(attr('Studio plume','directionRadius',i).distanceTo(dir)<1e-6,name)
   assert.ok(attr('Studio plume','sourceLength',i).distanceTo(pos)<1e-6,name)
   assert.ok(geo.attributes.sourceLength.getW(i)<=.93)
 }
 assert.ok(geo.attributes.ignition.getX(4)<geo.attributes.ignition.getX(3))
})

test('fixed apertures and phase survive changing volley order and reverse seeks',()=>{
 const {fx,n,scene,get,attr}=fixture(['Vent2L','Vent2R','Spike0A','RifleTip','CannonTip'])
 n.Vent2L.position.x=.117
 n.Vent2R.position.x=-.117
 scene.updateMatrixWorld(true)
 const beam=get('Studio beam'),star=get('Studio star')
 const store=beam.geometry.attributes.sourceLength.data
 const seed=[]
 for(const [t,flash] of [[.1,1],[.26,0],[.1,1]]){
   fx.begin(t)
   if(!flash)fx.beam('RifleTip',1,'mint',.1,14)
   fx.beam('Vent2L',.96,'mint',.05,15,flash)
   fx.beam('Vent2R',.96,'mint',.05,15,flash)
   fx.beam('Spike0A',.96,'mint',.05,15,flash)
   fx.beam('CannonTip',1,'red',.36,19,flash)
   fx.end()
   const i=1-flash
   const a=beam.geometry.attributes
   assert.equal(store,a.sourceLength.data)
   assert.deepEqual(store.updateRanges,[{start:0,count:(4+i)*store.stride}])
   assert.equal(beam.geometry.instanceCount,4+i)
   assert.equal(star.geometry.instanceCount,4+i)
   assert.ok(attr('Studio beam','sourceLength',i).x>.116)
   assert.ok(attr('Studio beam','sourceLength',i+1).x<-.116)
   assert.ok(attr('Studio beam','directionRadius',i).equals(attr('Studio beam','directionRadius',i+1)))
   assert.equal(a.ignition.getY(i),1)
   assert.equal(a.ignition.getY(i+3),0)
   assert.ok(a.ignition.getX(i)<.006)
   assert.ok(a.ignition.getX(i+2)<.01235)
   assert.equal(a.ignition.getZ(i),flash)
   assert.equal(star.geometry.attributes.ignition.getZ(i),flash)
   assert.equal(a.profile.getZ(i+3),1)
   assert.equal(a.profile.getZ(i),0)
   assert.notEqual(a.profile.getX(i),a.profile.getX(i+1))
   seed.push([a.profile.getX(i),star.geometry.attributes.directionRadius.getW(i)])
 }
 assert.deepEqual(seed[0],seed[2])
 assert.equal(seed[0][0],seed[1][0])
 assert.ok(seed[0][1]>seed[1][1])
})

test('the same orange dye reaches both CIWS strokes and their ignition flash',()=>{
 const {fx,get}=fixture()
 const pos=new T.Vector3()
 fx.begin(.03)
 fx.glow(pos,1,'amber')
 fx.line(pos,new T.Vector3(1,0,2),1,'amber',.012)
 fx.end()
 const stroke=get('Studio beam').geometry.attributes.emission
 const glow=get('Optical layer').geometry.attributes.aTint
 assert.equal(stroke.getX(0),1)
 assert.ok(stroke.getY(0)>.3&&stroke.getY(0)<.4)
 assert.ok(stroke.getZ(0)<.04)
 assert.ok(new T.Vector3().fromBufferAttribute(glow,0).equals(new T.Vector3().fromBufferAttribute(stroke,0)))
 assert.equal(get('Studio beam').geometry.attributes.profile.getW(0),0)
})

test('the six dorsal charges share a saturated green spark and glow while firing mint shafts',()=>{
 const lips=Array.from({length:6},(_,i)=>'Vent'+(i+2)+'L')
 const {fx,n,scene,attr}=fixture(lips)
 for(const [i,key] of lips.entries())n[key].position.x=i*.23
 scene.updateMatrixWorld(true)
 fx.begin(.5)
 for(const key of lips){
   fx.spark(key,.8,'jade',1.04)
   fx.glow(n[key].position,1.28,'jade',1.85)
   fx.beam(key,1,'mint',.12,16)
 }
 fx.end()
 for(let i=0;i<lips.length;i++){
   const spark=attr('Studio star','emission',lips.length+i)
   assert.ok(spark.distanceTo(new T.Vector3(.015,1.31,.025))<1e-6)
   assert.ok(spark.equals(attr('Optical layer','aTint',i*4)))
   assert.ok(attr('Studio beam','emission',i).distanceTo(new T.Vector3(.018,.984,.19))<1e-6)
 }
})

test('X7 green group shares the moved central axis and retains all four independent lips',()=>{
 const spikes=['Spike0A','Spike0B','Spike0C','Spike0D']
 const {fx,n,scene,attr,get}=fixture(['Tip0',...spikes])
 fx.begin(.4)
 fx.beam('Tip0',1,'mint',.065,12)
 for(const [i,key] of spikes.entries()){
   fx.beam(key,1,'mint',.04,12,.61,'Tip0')
   n[key].position.set(Math.cos(i*Math.PI/2)*.148,Math.sin(i*Math.PI/2)*.148,1.73)
   n[key].rotation.y=i%2?-.57:.57
 }
 assert.throws(()=>fx.beam('Spike0A',1,'mint',.04,12,0,'Wrong'),/Missing beam axis/)
 n.Tip0.rotation.set(.1,.45,-.2)
 scene.updateMatrixWorld(true)
 fx.end()
 for(const kind of ['Studio beam','Studio star']){
   assert.equal(get(kind).geometry.instanceCount,5)
   const axis=attr(kind,'directionRadius')
   for(const [i,key] of spikes.entries()){
     assert.ok(attr(kind,'directionRadius',i+1).equals(axis))
     assert.ok(attr(kind,'sourceLength',i+1).distanceTo(n[key].position)<1e-6)
     assert.ok(get(kind).geometry.attributes.ignition.getX(i+1)<.01235)
   }
 }
 fx.begin(.41)
 fx.beam('Spike0A',1,'pink',.05,1.1)
 fx.end()
 const dir=new T.Vector3(0,0,1).transformDirection(n.Spike0A.matrixWorld)
 assert.ok(attr('Studio beam','directionRadius').distanceTo(dir)<1e-6)
})

test('Fortis ignition shrinks to the paired tubes without narrowing the shafts',()=>{
 const {fx,get,scene}=fixture(['CannonTipL','CannonTipR'])
 scene.updateMatrixWorld(true)
 fx.begin(2.35)
 for(const side of ['L','R'])fx.beam('CannonTip'+side,1,'mint',.215,16,1)
 fx.end()
 const stars=get('Studio star').geometry.attributes
 const beams=get('Studio beam').geometry.attributes
 for(let i=0;i<2;i++){
   assert.ok(stars.directionRadius.getW(i)<=10*stars.ignition.getX(i)+1e-6)
   assert.ok(Math.abs(beams.directionRadius.getW(i)-.215*3.85)<1e-6)
 }
})


test('a standalone spark samples the final lip without a shaft or an opaque disc',()=>{
 const {scene,fx,n,get,attr,uniforms}=fixture(['VulcanLowerL','RifleTip'])
 fx.begin(1.3)
 fx.spark('VulcanLowerL',1,'amber',.58)
 n.VulcanLowerL.position.set(-.42,.8,.94)
 scene.updateMatrixWorld(true)
 fx.end()
 const star=get('Studio star')
 assert.equal(star.geometry.instanceCount,1)
 assert.equal(star.geometry.attributes.sourceLength.getW(0),0)
 assert.ok(attr('Studio star','sourceLength').distanceTo(n.VulcanLowerL.position)<1e-6)
 assert.ok(Math.abs(star.geometry.attributes.emission.getY(0)-.329)<1e-6)
 assert.ok(star.material.fragmentShader.includes('float orb=exp(-sq(d/coreRadius))'))
 assert.equal(get('Studio beam').geometry.instanceCount,0)
 assert.equal(uniforms.opticalCover.value,1)
 fx.begin(1.983)
 fx.spark('RifleTip',.4,'jade')
 fx.beam('RifleTip',1,'mint',.14,14,.8)
 fx.end()
 assert.equal(star.geometry.instanceCount,2)
 assert.equal(star.geometry.attributes.sourceLength.getW(0),14)
 assert.equal(star.geometry.attributes.sourceLength.getW(1),0)
 assert.ok(attr('Studio star','emission',0).distanceTo(new T.Vector3(.049,.974,.041))<1e-6)
 assert.ok(attr('Studio star','emission',1).distanceTo(new T.Vector3(.015,1.31,.025))<1e-6)
 fx.begin(.2)
 fx.end()
 assert.equal(star.visible,false)
 assert.equal(uniforms.opticalCover.value,0)
})

test('flight profile follows throttle at each real lip, without leaking into firing or reverse scrubs',()=>{
 const {fx,n,rig,scene,get}=fixture(['JetUpperR','JetLowerR'])
 n.JetUpperR.position.set(-.68,1.24,-1.77)
 n.JetLowerR.position.set(-.68,1.06,-1.81)
 n.SoleRearInnerR.position.set(-.78,-3.52,.11)
 rig.rotation.set(.43,-.33,.75)
 scene.updateMatrixWorld(true)
 function sample(mode,k=1,t=1.3){
   fx.begin(t)
   fx.jet('JetR',k,'blue',3,mode)
   fx.jet('SoleRearInnerR',k,'blue',1,mode)
   fx.end()
   const plume=get('Studio plume').geometry
   assert.equal(plume.instanceCount,3)
   return ['JetUpperR','JetLowerR','SoleRearInnerR'].map((name,i)=>{
     const port=n[name]
     const a=plume.getAttribute('sourceLength'),b=plume.getAttribute('directionRadius')
     const pos=new T.Vector3().fromBufferAttribute(a,i)
     const dir=new T.Vector3().fromBufferAttribute(b,i)
     const local=i===2?new T.Vector3(0,-1,0):new T.Vector3(0,0,-1)
     assert.ok(pos.distanceTo(port.getWorldPosition(new T.Vector3()))<1e-5)
     assert.ok(dir.distanceTo(local.transformDirection(port.matrixWorld))<1e-5)
     const seal=plume.getAttribute('profile')
     assert.equal(seal.getZ(i),mode||0)
     assert.equal(plume.getAttribute('ignition').getY(i),mode&&i===2?1:0)
     assert.equal(seal.getW(i),mode&&i!==2?1:0)
     return {length:a.getW(i),radius:b.getW(i),lip:plume.getAttribute('ignition').getX(i)}
   })
 }
 const standard=sample(),pilot=sample(1),dash=sample(2),trim=sample(2,.15),cold=sample(2,.01)
 for(let i=0;i<3;i++){
   assert.equal(standard[i].lip,dash[i].lip)
   assert.ok(cold[i].length<trim[i].length&&trim[i].length<pilot[i].length)
   const ratio=i===2?1.18:1.88
   assert.ok(Math.abs(dash[i].length/standard[i].length-ratio)<1e-5)
   if(i<2)assert.ok(pilot[i].radius<dash[i].radius&&pilot[i].length<dash[i].length)
   else assert.deepEqual(pilot[i],dash[i])
 }
 sample(1,.8,.2)
 assert.deepEqual(sample(),standard)
 assert.deepEqual(sample(2),dash)
})
