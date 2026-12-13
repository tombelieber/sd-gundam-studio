import test from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,PerspectiveCamera,Vector3} from 'three'
import {pilot} from './control.mjs'
import {pilotRig} from './rig.js'

// Keep the hip, wrist and wing samples distinct without bundling the model.
function fixture(){
 const model=new Object3D(),nodes={}
 function add(key,parent=model){
   const joint=nodes[key]=new Object3D()
   parent.add(joint)
   return joint
 }
 const body=add('ZGMF-X20A')
 add('Helmet',body)
 const pelvis=add('Pelvis',body)
 for(const side of ['.L','.R']){
   const arm=add('Upper arm'+side,body)
   const elbow=add('Elbow'+side,arm)
   const wrist=add('Wrist'+side,elbow)
   add('Set'+side,wrist)
   add('Halo'+side,add('Guard'+side,elbow))
   add('Cameo'+side,add('Binder'+side,pelvis))
   for(const part of ['Thigh','Knee','Ankle'])add(part+side,pelvis)
   add('Plume0'+side,add('Fan0'+side,body))
 }
 function sample(clip,t){
   for(const o of Object.values(nodes)){
     o.quaternion.identity()
     o.scale.setScalar(1)
   }
   for(const side of ['.L','.R']){
     if(clip==='Arrival')nodes['Wrist'+side].rotateY(1)
     const folded=clip==='Crosslight'&&t===0
     const flare=clip==='Arrival'
     nodes['Fan0'+side].rotateZ(folded?0:flare?2:1)
     nodes['Plume0'+side].scale.setScalar(flare?1:.0001)
   }
 }
 const camera=new PerspectiveCamera()
 camera.position.z=20
 const surface={model,camera,actor:{nodes,sample},prepare:sample,draw(){}}
 const rig=pilotRig(surface,{target:new Vector3()},{getBoundingClientRect:()=>({width:0})})
 const p=pilot()
 function step(n){
   for(let i=0;i<n;i++){
     p.tick(1/60)
     rig.paint(p.frame(),1/60,{})
   }
 }
 return {nodes,rig,p,step}
}

test('interrupting a transfer keeps the free wrist on its track without borrowing the wing flare',t=>{
 for(const [key,value] of [['innerWidth',1440],['innerHeight',900]]){
   const original=Object.getOwnPropertyDescriptor(globalThis,key)
   t.after(()=>original?Object.defineProperty(globalThis,key,original):delete globalThis[key])
   globalThis[key]=value
 }
 const {nodes,p,rig,step}=fixture()
 p.equip()
 step(18)
 const wrist=nodes['Wrist.R'].quaternion.clone()
 assert.equal(p.frame().phase,'stow')
 assert.ok(nodes['Plume0.L'].scale.x<.001)
 p.guard(true)
 step(22)
 assert.equal(p.frame().panels.L,1)
 assert.ok(nodes['Halo.L'].scale.x>1)
 assert.ok(nodes['Halo.R'].scale.x<.001)
 assert.ok(nodes['Wrist.R'].quaternion.angleTo(wrist)<1e-6)
 for(const side of ['.L','.R']){
   assert.ok(nodes['Plume0'+side].scale.x<.001)
   assert.ok(Math.abs(nodes['Fan0'+side].rotation.z-1)<1e-6)
 }
 p.guard(false)
 step(18)
 assert.equal(p.frame().phase,'stow')
 assert.ok(nodes['Wrist.R'].quaternion.angleTo(wrist)<1e-6)
 assert.ok(nodes['Plume0.L'].scale.x<.001)
 step(48)
 assert.equal(p.frame().phase,'stowed')
 p.guard(true)
 step(22)
 for(const side of ['.L','.R']){
   assert.ok(Math.abs(nodes['Fan0'+side].rotation.z)<1e-6)
   assert.ok(nodes['Plume0'+side].scale.x<.001)
 }
 rig.release()
})
