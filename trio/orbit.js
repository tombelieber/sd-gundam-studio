import {Vector3} from 'three'
import {cinema} from './cinema.js'
import {follow} from './follow.js'
import {fitAssembly} from './framing.js'

const empty={l:0,r:0,t:0,b:0}
export function orbit(unit,camera,controls,r,model,scene,parts,o){
 const track=cinema(unit,camera,controls,r)
 const target=new Vector3(),motion=follow(unit,camera,controls,parts,scene,o)
 let rect=empty,width=1,height=1,base=1,tracked=false
 function layout(next=rect){
  rect=next
  if(o.cinema)return
  const {l,r,t,b}=rect,w=camera.aspect
  base=Math.max(.005,Math.min((1-t-b)/height,w*(1-l-r)/width))
  motion.project(rect,base)
 }
 function place(yaw,pitch,radius,focus,x,y){
  o.cinema=tracked=false
  width=x;height=y
  camera.near=Math.min(.18,Math.max(.0005,radius*.007))
  controls.minDistance=Math.max(.004,radius*.035)
  controls.maxDistance=Math.max(90,5*radius)
  camera.far=Math.max(130,controls.maxDistance+40)
  controls.target.copy(focus)
  camera.position.setFromSphericalCoords(radius,Math.PI/2-pitch,yaw).add(focus)
  // Flush any residual damped delta before assigning an exact preset.
  controls.autoRotate=false
  controls.enableDamping=false;controls.update(0)
  controls.target.copy(focus)
  camera.position.setFromSphericalCoords(radius,Math.PI/2-pitch,yaw).add(focus)
  motion.reset()
  layout();controls.update(0);controls.enableDamping=true
  camera.updateMatrixWorld(true)
 }
 function view(yaw=.46,pitch=.19,scale=1,portrait=false,box=null){
  const fit=fitAssembly(scene,model,yaw,pitch,camera.fov,portrait,box)
  if(!fit)return
  // Keep the moving plate outside the near plane even when its folded
  // form is smaller than one hand. Zoom retains a full-size detail view.
  if(o.plates&&!o.lab&&!o.solid){
   parts.bounds().getCenter(target)
   place(yaw,pitch,18,target,fit.width*fit.radius/18,fit.height*fit.radius/18)
  }else place(yaw,pitch,fit.radius*scale,fit.focus,fit.width,fit.height)
 }
 function preset([yaw,pitch,x,y,z,radius,aspect],margin=1){
  place(yaw,pitch,radius*margin,target.set(x,y,z),aspect,1)
 }
 function bookmark(){
  const yaw=controls.getAzimuthalAngle(),pitch=Math.PI/2-controls.getPolarAngle()
  const focus=controls.target.clone(),distance=camera.position.distanceTo(focus)
  const x=width,y=height,{minDistance,maxDistance}=controls,{near,far}=camera
  return ()=>{
   place(yaw,pitch,distance,focus,x,y)
   Object.assign(controls,{minDistance,maxDistance})
   Object.assign(camera,{near,far})
   camera.updateProjectionMatrix()
  }
 }
 function reframe(){
  view(controls.getAzimuthalAngle(),Math.PI/2-controls.getPolarAngle())
 }
 function release(){
  if(!o.cinema&&!tracked)return
  o.cinema=tracked=false
  const {l,r,t,b}=rect
  // Record the current scale. The first orbit starts at the exact film frame.
  height=(1-t-b)/camera.zoom
  width=camera.aspect*(1-l-r)/camera.zoom
 }
 function draw(clip,t,dt){
  if(o.cinema&&track(clip,t,rect)){
   tracked=true
   return
  }
  if(tracked){release();layout()}
  motion.center()
  controls.autoRotate=o.spin;controls.autoRotateSpeed=1.35
  controls.update(dt)
  motion.fit(rect,base,dt,clip,t)
 }
 return {view,preset,bookmark,reframe,layout,release,draw}
}
