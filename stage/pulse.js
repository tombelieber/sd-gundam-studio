import * as T from 'three'
import {pendantExtension,pendantFace} from '../parts/silhouette.json'
import {layer} from './effects'
import {pen,coverage} from './pulse-trails'
import {lance,glint,vapour} from './pulse-shaders'

const {smoothstep:smooth}=T.MathUtils
const gaussian=(t,c,d)=>Math.exp(-(((t-c)/d)**2))
export const coverTime=.132
export const cycle=2.09
const shift=2/30,beat=12/30
const tmp=new T.Vector3()
export const tipAt=(node,forward=0)=>new T.Vector3(0,-1.186-pendantExtension-forward,pendantFace).applyMatrix4(node.matrixWorld)

// The two light sources are indexed by character side, not by screen x.
// A camera crossing the model must not reorder a pulse already in progress.
export function pulseArt(scene,camera,nodes,reflections){
 const glass=new T.PlaneGeometry(1,1)
 const pool=[],strokes=pen(scene,camera)
 const halo=[1,1,1]
 const axis=new T.Vector3(),up=new T.Vector3(),eye=new T.Vector3(),width=new T.Vector3()
 const q=new T.Quaternion(),basis=new T.Matrix4()
 const pair=new T.Vector2()
 let push=0
 function brush(fragment,order){
   const sprite=layer(scene,glass,fragment)
   pool.push(sprite)
   const {item,uniforms}=sprite
   Object.assign(item.material,coverage)
   item.renderOrder=order
   item.name=order===60?'Bloom':order===58?'Chalk':'Vapour'
   uniforms.extent={value:new T.Vector2()}
   return sprite
 }
 const models=nodes.map(node=>({node,ray:brush(lance,58),star:brush(glint,60),
   vapours:Array.from({length:3},()=>brush(vapour,55))}))
 function clear(){
    for(const item of pool)item.item.visible=false
    for(const v of reflections)v.w=0
    strokes.clear()
    pair.set(0,0);push=0
 }
 function compose(e,p,length,size,alpha,time,seed){
    if(alpha<.001)return
    const {item,uniforms}=e
    item.position.copy(p).addScaledVector(axis,length*.5)
    item.scale.set(length,2*size,1)
    item.quaternion.copy(q)
    uniforms.extent.value.set(length,size)
    uniforms.seed.value=seed
    e.show(halo,alpha,time)
 }
 function draw(elapsed,count=3){
   if(elapsed<-.185||elapsed>(count-1)*beat+shift+.836)return
   models.forEach(({node,ray,star,vapours},side)=>{
     const p=tipAt(node,.008)
     axis.set(0,-1,0).transformDirection(node.matrixWorld)
     eye.subVectors(camera.position,p).normalize()
     up.set(0,0,1).transformDirection(node.matrixWorld)
     width.crossVectors(eye,axis)
     const squash=smooth(width.length(),.015,.343)
     if(width.lengthSq()<.000001)width.copy(up)
     width.normalize()
     if(width.dot(up)<0)width.negate()
     // The bright centre faces the viewer but runs along the 3D vector.
     // Sparks, arcs and forks instead occupy the entire transverse disc.
     basis.makeBasis(axis,width,tmp.crossVectors(axis,width))
     q.setFromRotationMatrix(basis)
     basis.makeBasis(axis,up,tmp.crossVectors(axis,up)).setPosition(p)
     for(let i=0;i<count;i++){
       const t=elapsed-i*beat-(side?shift:0)
       if(t<-.183||t>.828)continue
       const seed=1.31+side*3.451+i*1.762
       const pre=smooth(t,i?-.116:-.181,-.051)*(1-smooth(t,-.009,.015))
       const heat=smooth(t,-.01,.024)*(1-smooth(t,.07,.233))
       const left=gaussian(t,.177,.141)
       const fire=pre*.281+heat*.963+left*.122
       const kick=gaussian(t,.028,.024)-.383*gaussian(t,.079,.039)
       if(fire>reflections[side].w){
         const a=tmp.copy(p).addScaledVector(axis,.185)
         reflections[side].set(a.x,a.y,a.z,fire)
       }
       if(Math.abs(kick)>.006){
         const d=tmp.copy(axis).transformDirection(camera.matrixWorldInverse)
         pair.x-=kick*d.x
         pair.y+=kick*(.49+.26*side-d.y)
         push+=.64*heat+kick*.36
       }
       if(t<.242&&t>=0){
         const alpha=(1-smooth(t,.17,.241))*(.32+.68*squash)
         compose(ray,p,18,.959,alpha,t,seed)
       }
       if(t<.359){
         const shine=1.358*pre+.817*heat+.14*left+.499*(1-squash)*heat
         const size=2.77*pre+2.13*heat+.724*left+.35
         star.item.position.copy(p).addScaledVector(axis,.021)
         star.item.quaternion.copy(camera.quaternion)
         star.item.rotateZ(.146+side*.08+Math.sin(seed)*.043+t*.79)
         star.item.scale.setScalar(size)
         star.uniforms.seed.value=seed
         star.show(halo,shine,t)
       }
       if(t>.094){
         const alpha=smooth(t,.116,.232)*(1-smooth(t,.305,.801))
         compose(vapours[i],p,8.4,1.58,alpha*squash,t,seed)
       }
       strokes.draw(basis,t,seed)
     }
   })
   strokes.finish()
 }
 // Short, non-accumulating lens impulse. World transforms, orbit target,
 // pointer selection and the user's stored zoom are never modified.
 function expose(render){
    if(!push)return render()
    const m=camera.projectionMatrix.elements
    const x=m[8],y=m[9],sx=m[0],sy=m[5]
    m[8]=x+.009*pair.x;m[9]=y-.009*pair.y
    m[0]=sx*(1+push*.012);m[5]=sy*(1+push*.012)
    try{return render()}finally{m[8]=x;m[9]=y;m[0]=sx;m[5]=sy}
 }
 return {clear,draw,expose}
}
