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
function render(id,phase='ready',cover='L',progress=1){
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
 const panels={L:cover==='R'?0:progress,R:cover==='L'?0:progress}
 apply(n,{id,phase,cover,panels,draw:phase==='stowed'?0:1})
 root.updateMatrixWorld()
 return {n,anchors}
}
function outward(n,side,raised=false){
 const sign=side==='L'?1:-1
 const face=axis(n['Guard.'+side],0,0,1)
 const palm=axis(n['Wrist.'+side],0,0,1)
 const thumb=axis(n['Wrist.'+side],sign,0,0)
 assert.ok(sign*face.x>.8)
 assert.ok(sign*palm.x<-.8)
 assert.ok(thumb.z>(raised?.4:.65))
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
       const active=cover===s||cover==='both'
       const face=outward(n,s,active)
       const halo=n['Halo.'+s]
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

test('a guarded arm drops under the shoulder and bends ahead of the hip on both sides',()=>{
 for(const cover of [...sides,'both']){
   const {n}=render('twin','guard',cover)
   for(const s of sides.filter(s=>cover===s||cover==='both')){
     const upper=position(n['Upper arm.'+s])
     const elbow=position(n['Elbow.'+s])
     const wrist=position(n['Wrist.'+s])
     const fore=wrist.clone().sub(elbow).normalize()
     const thumb=axis(n['Wrist.'+s],s==='L'?1:-1,0,0)
     assert.ok(upper.y-elbow.y>.62)
     assert.ok(Math.abs(upper.x-elbow.x)<.52)
     assert.ok(Math.abs(fore.x)<.16)
     assert.ok(fore.z>.76&&fore.y<-.19)
     assert.ok(thumb.y>.65&&thumb.z>.29)
     assert.ok(Math.abs(axis(n['Guard.'+s],0,0,1).z)<.25)
   }
 }
})

test('the arm starts to fold before the side light, then settles without a step',()=>{
 for(const s of sides){
   const sample=t=>render('twin','guard',s,t).n
   const wrist=n=>position(n['Wrist.'+s])
   const start=wrist(render('twin').n)
   assert.ok(wrist(sample(0)).distanceTo(start)<1e-6)
   assert.ok(wrist(sample(.25)).z>start.z)
   assert.ok(sample(.25)['Halo.'+s].scale.x<.001)
   let prev=start
   for(let i=1;i<=16;i++){
     const next=wrist(sample(i/16))
     assert.ok(prev.distanceTo(next)<.12)
     assert.ok(next.z>=prev.z-1e-6)
     prev=next
   }
 }
})

test('linked rifle breaks smoothly into single or dual guard without snapping or holding empty air',()=>{
 for(const cover of [...sides,'both']){
   const prevW={L:null,R:null}
   let prevSet={L:Infinity,R:Infinity}
   for(let i=0;i<=16;i++){
     const p=i/16
     const {n}=render('linked','guard',cover,p)
     for(const s of sides){
       const wPos=position(n['Wrist.'+s])
       if(prevW[s])assert.ok(prevW[s].distanceTo(wPos)<.21,`wrist.${s} snapped at step ${i} for cover=${cover}: ${prevW[s].distanceTo(wPos)}`)
       prevW[s]=wPos
       const setScale=n['Set.'+s].scale.x
       assert.ok(setScale<=prevSet[s]+1e-6,`Set.${s} scale non-monotonic at step ${i}`)
       prevSet[s]=setScale
       if(i===0)assert.equal(setScale,1)
       if(i===2)assert.ok(setScale>.001&&setScale<1,`expected smooth linked uncouple at step 2, got ${setScale}`)
       if(i===4)assert.ok(setScale<=.001,`expected linked rifle stowed before Halo bloom, got ${setScale}`)
     }
   }
   const {n}=render('linked','guard',cover,1)
   for(const s of sides){
     const active=cover===s||cover==='both'
     if(active){
       outward(n,s,true)
       assert.ok(n['Halo.'+s].scale.x>1)
     }else{
       assert.ok(n['Halo.'+s].scale.x<.001)
       const wPos=position(n['Wrist.'+s])
       const sign=s==='L'?1:-1
       assert.ok(wPos.x*sign>1.25,`unshielded Wrist.${s} stayed across body (${wPos.x})`)
     }
   }
 }
})
