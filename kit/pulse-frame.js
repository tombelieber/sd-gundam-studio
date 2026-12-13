import * as T from 'three'

// The moving lights leave the viewport. The solid sculpture must remain
// available for picking on either side of a 360-degree turn. Orbit the
// actual sculpture, and reserve the lead room in projection only.
export function pulseFrame(camera,canvas){
 const bounds=new T.Box3(),v=new T.Vector3(),last=new T.Quaternion()
 const inverse=new T.Quaternion(),points=[]
 let setup=null
 function fit(parts,extra,context,colorMode){
   bounds.makeEmpty()
   points.length=0
   for(const mesh of parts){
      const {min,max}=mesh.geometry.boundingBox
      for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
         const p=new T.Vector3(x,y,z).applyMatrix4(mesh.matrixWorld)
         bounds.expandByPoint(p)
         points.push(p)
      }
   }
   const center=bounds.getCenter(new T.Vector3())
   bounds.getSize(v)
   const span=context?Math.max(v.x,v.y,v.z):Math.max(v.x,v.y,v.z,4.4)
   const distance=Math.min(42,Math.max(14.1,span*2.25))
   for(const p of extra)points.push(p.clone())
   for(const p of points)p.sub(center)
   setup={center,distance,context,colorMode}
   last.set(0,0,0,0)
   return setup
 }
 function follow(){
   if(last.equals(camera.quaternion))return
   last.copy(camera.quaternion)
   inverse.copy(last).invert()
   const {distance,context,colorMode}=setup
   // Use the fit distance, not the dolly distance. Intentional zoom-in
   // is left untouched, including when the user rotates a close-up.
   bounds.makeEmpty()
   for(const p of points){
      v.copy(p).applyQuaternion(inverse)
      v.multiplyScalar(distance/(distance-v.z))
      bounds.expandByPoint(v)
   }
   const w=canvas.clientWidth,h=canvas.clientHeight
   const width=bounds.max.x-bounds.min.x,height=bounds.max.y-bounds.min.y
   const edge=Math.min(h*.266,w<550?56:68)
   const maxHeight=context?Math.min(.84*h,h-2*edge):Math.min(.756*h,h-2*edge)
   const px=colorMode?Math.min(w*.89/width,maxHeight/height):Math.min(w*.89/width,maxHeight/height,w*.149,h*.261)
   const x=(bounds.min.x+bounds.max.x)*px*.5
   const y=-(bounds.min.y+bounds.max.y)*px*.5
   camera.zoom=px*distance*2*Math.tan(camera.fov*Math.PI/360)/h
   camera.setViewOffset(w,h,x,y,w,h)
 }
 return {fit,follow}
}
