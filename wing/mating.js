import {Matrix4,Quaternion,Vector3} from 'three'
import fan from '../fans.json'

const {inside,heel,tip,outside}=fan.profile
const length=w=>fan.length[w.i]-fan.socket
const signedWidth=w=>w.side*fan.flank[w.i]*fan.width[w.i]

// Smooth inside and stepped outside are not interchangeable. Define the
// placement by the line shared by the actual two inner edges in the mesh.
export function seamPose(w,origin,forward,normal,gap=0){
 const slot=w.side,sign=slot*fan.flank[w.i],width=fan.width[w.i]
 const slope=width*(inside-tip)/(length(w)-heel)
 const intercept=width*(inside-fan.offset)+slope*heel
 const h=Math.hypot(1,slope)
 const y=forward.clone().addScaledVector(normal,-slot*slope).divideScalar(h)
 const x=normal.clone().addScaledVector(forward,slot*slope).multiplyScalar(-slot*sign/h)
 const z=new Vector3().crossVectors(x,y)
 const q=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z))
 const p=origin.clone().addScaledVector(x,-sign*intercept).addScaledVector(normal,slot*gap)
 return {p,q}
}

export function localNose(w,contact=false){
 const across=contact?tip:(outside+tip)*.5
 return new Vector3(signedWidth(w)*(across-fan.offset),length(w),0)
}

export function nose(w,contact=false){
 return localNose(w,contact).applyMatrix4(w.carrier.matrixWorld)
}

// There are exactly two sources until the rails touch. After contact one
// source belongs to the coincident vertices. No midpoint object exists.
export function pairLight(a,b,fx,direction,k,span,t){
 const p=nose(a,true),r=nose(b,true)
 const seated=p.distanceToSquared(r)<1e-11
 if(k>.0001){
   const show=(w,from,intensity)=>{
     if(intensity>.0001)fx.blade(from,from.clone().addScaledVector(direction,span),intensity,t,w.index)
   }
   if(seated)show(a,p,k)
   else{
      const d=p.distanceTo(r)
      const separation=Math.min(1,d/.33)
      const first=nose(a).lerp(p,1-separation)
      const second=nose(b).lerp(r,1-separation)
      show(a,first,k*(.57+.43*separation))
      show(b,second,k*(.43+.57*separation))
   }
 }
 return seated?p:null
}
