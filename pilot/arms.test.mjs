import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,Vector3,Quaternion} from 'three'
import {armLayer} from './arms.js'
import {sets} from './control.mjs'

// Minimal joint hierarchy in model space. The hand and the plate mount
// independently on the elbow. The light inherits the plate transform.
const sides=['L','R']
const axis=(node,x,y,z)=>new Vector3(x,y,z).applyQuaternion(node.getWorldQuaternion(new Quaternion()))
const position=node=>node.getWorldPosition(new Vector3())
function render(id,phase='ready',cover='L'){
 const n={}
 const joint=(key,parent,x=0,y=0,z=0)=>{
   const o=n[key]=new Object3D()
   o.position.set(x,y,z)
   parent?.add(o)
   return o
 }
 const root=joint('ZGMF-X20A')
 joint('Helmet',root)
 joint('Pelvis',root)
 for(const s of sides){
   const upper=joint('Upper arm.'+s,root,s==='L'?1.31:-1.31)
   const elbow=joint('Elbow.'+s,upper,0,-.882)
   const wrist=joint('Wrist.'+s,elbow,0,-1.034)
   const guard=joint('Guard.'+s,elbow,0,-.073,.229)
   joint('Halo.'+s,guard,0,-.281,.236).scale.setScalar(.0001)
   joint('Set.'+s,wrist,0,-.239,.195)
   joint('Finger 1.1.'+s,wrist)
 }
 const pose=Object.fromEntries(Object.entries(n).map(([key,o])=>
   [key,[o.position.clone(),o.quaternion.clone(),o.scale.clone()]]))
 function blend(o,[p,q,s],k=1){
   o.position.lerp(p,k)
   o.quaternion.slerp(q,k)
   o.scale.lerp(s,k)
 }
 const apply=armLayer(pose,pose,pose,blend,blend)
 root.updateMatrixWorld()
 const anchors=sides.map(s=>n['Set.'+s].matrixWorld.clone())
 apply(n,{id,phase,cover,draw:phase==='stowed'?0:1,shield:phase==='guard'?1:0})
 root.updateMatrixWorld()
 return {n,anchors}
}
function outward(n,side){
 const sign=side==='L'?1:-1
 const face=axis(n['Guard.'+side],0,0,1)
 const palm=axis(n['Wrist.'+side],0,0,1)
 const thumb=axis(n['Wrist.'+side],sign,0,0)
 assert.ok(sign*face.x>.8)
 assert.ok(sign*palm.x<-.8)
 assert.ok(thumb.z>.65)
 assert.ok(position(n['Wrist.'+side]).y<position(n['Elbow.'+side]).y)
 return face
}
test('resting plates are edge-on from the front on either hand',()=>{
 for(const id of Object.keys(sets)){
   for(const phase of ['ready','stowed']){
     // The linked ready pose is baked as one assembly on the source track.
     if(id==='linked'&&phase==='ready')continue
     const {n,anchors}=render(id,phase)
     for(const [i,s] of sides.entries()){
       assert.ok(Math.abs(outward(n,s).z)<.01)
       assert.ok(n['Halo.'+s].scale.x<.001)
       if(phase==='stowed'&&sets[id].pair&&(!sets[id].hand||sets[id].hand===s)){
         const world=n['Set.'+s].matrixWorld
         assert.ok(world.elements.every((x,j)=>Math.abs(x-anchors[i].elements[j])<1e-6))
       }
     }
   }
 }
})
test('guard opens laterally on the selected side and leaves the other grip alone',()=>{
 for(const id of ['twin','left','right']){
   const rest=render(id).n
   for(const cover of [...sides,'both']){
     const {n}=render(id,'guard',cover)
     for(const s of sides){
       const face=outward(n,s)
       const halo=n['Halo.'+s]
       const active=cover===s||cover==='both'
       assert.equal(halo.scale.x>1,active)
       if(active){
          assert.ok(face.z>0&&face.z<.55)
          assert.ok(axis(halo,0,0,1).dot(face)>.999)
          assert.ok(n['Set.'+s].scale.x<.001)
       }else{
          assert.ok(position(n['Wrist.'+s]).distanceTo(position(rest['Wrist.'+s]))<1e-6)
          assert.equal(n['Set.'+s].scale.x,rest['Set.'+s].scale.x)
       }
     }
   }
 }
})
