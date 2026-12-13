import {Vector3,Quaternion,Matrix4} from 'three'
const v=(...args)=>new Vector3(...args)

// Inspect real parts in place. The animation, pivots and material assignments
// are never duplicated. Only the camera and mesh visibility change for the pass.
export function inspection({parts,joints,wings},camera){
 const core=parts.filter(({entry})=>entry.mount!=='Backpack')
 const rail=parts.filter(({entry})=>!['Fan0.R','Plume0.R'].includes(entry.mount))
 const hidden=[]
 const basis=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(v(0,1,0),v(1,0,0),v(0,0,-1)))
 const p=v(),q=new Quaternion()
 function enter(mode,target){
   if(mode!=='core'&&mode!=='seat')return
   for(const piece of mode==='core'?core:rail){
     if(piece.holder.visible){piece.holder.visible=false;hidden.push(piece.holder)}
   }
   p.copy(camera.position);q.copy(camera.quaternion)
   if(mode==='seat'){
     const face=wings[4].node.getWorldQuaternion(new Quaternion()).multiply(basis)
     camera.position.sub(target).applyQuaternion(face).add(target)
     camera.quaternion.premultiply(face)
     camera.updateMatrixWorld(true)
   }
 }
 function leave(){
   if(!hidden.length)return
   for(const holder of hidden)holder.visible=true
   hidden.length=0
   camera.position.copy(p);camera.quaternion.copy(q);camera.updateMatrixWorld(true)
 }
 function frame(mode,target){
   switch(mode){
     case 'core':target.copy(joints.Backpack.localToWorld(v(0,.02,-.989)));return 3.53
     case 'seat':target.copy(wings[4].node.localToWorld(v(0,2.96,0)));return 6.54
     case 'grille':target.set(0,.47,-.21);return 6.4
     case 'pair':target.set(.536,.14,0);return 5.05
     case 'throttle':target.set(0,.27,-1.65);return 14.4
     case 'wave':target.set(0,.26,0);return 19.65
     case 'y':target.set(0,-2.09,0);return 11.52
     default:return 0
   }
 }
 return {enter,leave,frame}
}
