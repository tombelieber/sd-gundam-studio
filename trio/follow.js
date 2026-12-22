import {Vector3} from 'three'
import {kitShot} from './kit-catalog.js'
import {reach} from './reach.js'
import curves from './lens.json' with {type:'json'}

// Sparse 30 Hz extents in the reference camera. Anticipate deployment before
// the first luminous frame. An arbitrary orbit still fits the actual geometry.
function anticipate(keys,frame,weight,out){
 if(!keys||!weight)return
 let j=5
 while(j<keys.length-5&&keys[j]<frame)j+=5
 const k=Math.min(1,Math.max(0,(frame-keys[j-5])/(keys[j]-keys[j-5])))
 const v=weight*.0001
 out.left=Math.min(out.left,-v*(keys[j-4]*(1-k)+keys[j+1]*k))
 out.right=Math.max(out.right,v*(keys[j-3]*(1-k)+keys[j+2]*k))
 out.bottom=Math.min(out.bottom,-v*(keys[j-2]*(1-k)+keys[j+3]*k))
 out.top=Math.max(out.top,v*(keys[j-1]*(1-k)+keys[j+4]*k))
}

function aimAt(prev,lo,hi,room,k){
 const pad=.89*room,limit=.966*room
 const mid=.5*(lo+hi)
 const target=Math.max(Math.min(hi-pad,mid),Math.min(0,Math.max(lo+pad,mid)))
 return Math.max(hi-limit,Math.min(lo+limit,prev+(target-prev)*k))
}

export function follow(unit,camera,controls,parts,scene,o){
 const measure=reach(camera,parts,scene,o),bounds={}
 const point=new Vector3(),last=new Vector3(),offset=new Vector3()
 let aim=false,manual=false,radius=0,scale=1,dx=0,dy=0,first=true
 let yaw=0,pitch=0,group=''
 function reset(){
  first=true;manual=false
  radius=camera.position.distanceTo(controls.target)
  aim=!!(o.plates&&!o.lab)
  if(aim)parts.bounds(o.solid).getCenter(last)
  const shot=aim&&o.kitPlate?kitShot(unit,o.kitPlate,o.side):null
  group=shot?o.kitPlate+o.side:'*'
  yaw=shot?.yaw??.28;pitch=shot?.pitch??.105
  scale=1;dx=dy=0
 }
 function center(){
  if(!aim||!o.plates||o.lab)return
  parts.bounds(o.solid).getCenter(point)
  offset.subVectors(point,last)
  last.copy(point)
  controls.target.add(offset)
  camera.position.add(offset)
 }
 function project(rect,base){
  const {l,r,t,b}=rect,w=camera.aspect
  const zoom=base*scale,k=.5*zoom/Math.tan(camera.fov*Math.PI/360)
  camera.zoom=zoom
  camera.setViewOffset(w,1,(r-l)*w*.5+dx*k,(b-t)*.5-dy*k,w,1)
 }
 function fit(rect,base,dt,clip,time){
  if(!o.pilot&&!aim||manual||!parts.visitBoxes)return
  if(Math.abs(camera.position.distanceTo(controls.target)-radius)>radius*.0001){
   // Leave pinch, wheel and dolly to the artist until the next preset.
   manual=true
   return
  }
  measure(bounds)
  const {near}=bounds
  if(near>-camera.near*2){
   offset.subVectors(camera.position,controls.target).normalize()
   const step=near+Math.max(.1,radius*.35,camera.near*2)
   camera.position.addScaledVector(offset,step)
   radius+=step
   measure(bounds)
  }
  if(!o.solid&&!o.explode&&o.showFX&&!o.clay&&clip&&(o.pilot||o.kitPlate)){
   const delta=1-Math.cos(controls.getAzimuthalAngle()-yaw)+1-Math.cos(Math.PI/2-controls.getPolarAngle()-pitch)
   anticipate(curves[unit]?.[group+'/'+clip.id],time*30,Math.max(0,1-delta*3),bounds)
  }
  const {l,r,t,b}=rect,{left,right,top,bottom}=bounds
  const tan=Math.tan(camera.fov*Math.PI/360)/base
  const x=tan*(1-l-r)*camera.aspect,y=tan*(1-t-b)
  const blend=first||!dt?1:1-Math.exp(-dt*10)
  const cap=aim&&!o.solid?24:1
  const fit=Math.min(x/(right-left),y/(top-bottom))
  const fill=Math.min(cap,1.76*fit)
  const safe=Math.min(cap,1.92*fit)
  scale=Math.min(safe,scale+(fill-scale)*(fill<scale?1-(1-blend)**3:1-(1-blend)**.48))
  dx=aimAt(dx,left,right,x/scale,blend)
  dy=aimAt(dy,bottom,top,y/scale,blend)
  first=false
  project(rect,base)
 }
 return {reset,center,project,fit}
}
