import test from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,PerspectiveCamera,Vector3} from 'three'
import {EMOTE_IDS} from '../arena/emote-poses.mjs'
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
   add('Shoulder'+side,body)
   const arm=add('Upper arm'+side,body)
   const elbow=add('Elbow'+side,arm)
   const wrist=add('Wrist'+side,elbow)
   add('Set'+side,wrist)
   add('Petal'+side,wrist)
   add('Bloom'+side,wrist)
   add('Halo'+side,add('Guard'+side,elbow))
   add('Cameo'+side,add('Binder'+side,pelvis))
   for(const part of ['Thigh','Knee','Ankle','Skirt','Rear flap'])add(part+side,pelvis)
   const dorsal=add('Dorsal'+side,body)
   for(let i=0;i<2;i++){
     add('Leaf'+i+side,dorsal)
     add('Crest'+i+side,dorsal)
   }
   for(let i=0;i<4;i++)add('Plume'+i+side,add('Fan'+i+side,body))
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

test('all 8 studio emotes animate full-body bones and wings cleanly with zero NaN and preserve combat weapons',t=>{
 for(const [key,value] of [['innerWidth',1280],['innerHeight',720]]){
   const original=Object.getOwnPropertyDescriptor(globalThis,key)
   t.after(()=>original?Object.defineProperty(globalThis,key,original):delete globalThis[key])
   globalThis[key]=value
 }
 const {nodes,p,rig,step}=fixture()
 const signatures=new Set()
 for(const id of EMOTE_IDS){
   p.emote(id)
   step(42)
   const f=p.frame()
   assert.equal(f.phase,'emote',id)
   assert.equal(f.emote,id)
   assert.ok(f.emoteWeight>0.95,`${id} should reach full emote weight`)
   // Handheld weapons and halos stay tucked during unarmed emote preview
   for(const side of ['.L','.R']){
     assert.ok(nodes['Set'+side].scale.x<.001,`${id} Set${side} hidden`)
     assert.ok(nodes['Halo'+side].scale.x<.001,`${id} Halo${side} hidden`)
   }
   // Zero NaN across every joint transform
   for(const [name,node] of Object.entries(nodes)){
     for(const v of [...node.position,...node.quaternion,...node.scale]){
       assert.ok(Number.isFinite(v),`NaN/Infinity in ${id} node ${name}`)
     }
   }
   // Capture distinct pose fingerprint (body + arms + dorsal/leaf wings)
   const sig=['ZGMF-X20A','Helmet','Upper arm.R','Elbow.R','Upper arm.L','Leaf0.R','Fan0.R']
     .map(k=>nodes[k].quaternion.toArray().map(n=>n.toFixed(2)).join(','))
     .join('|')
   signatures.add(sig)
 }
 assert.equal(signatures.size,EMOTE_IDS.length,'all 8 emotes should produce distinct 3D poses')

 // Returning to normal weapon attack and guard works with zero regression
 p.choose('twin')
 p.attack()
 step(30)
 assert.equal(p.frame().phase,'attack')
 assert.ok(nodes['Set.R'].scale.x>0.5,'twin rifle restores after emotes')
 p.guard(true)
 step(25)
 assert.equal(p.frame().phase,'guard')
 assert.ok(nodes['Halo.L'].scale.x>1,'guard beam shield restores after emotes')
 rig.release()
})
