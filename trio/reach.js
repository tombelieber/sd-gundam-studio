import {Matrix4,Vector3} from 'three'
import {extendOptics} from './framing.js'

// The reach of moving metal, extended blades and light, in tangent space.
// Cast the local boxes of the visible pieces, including split offsets.
export function reach(camera,parts,scene,o){
 const matrix=new Matrix4(),point=new Vector3()
 let left,right,top,bottom,near
 function include(x,y,z,r=0){
  span(x,y,z,r,r,r)
 }
 function span(x,y,z,u,v,w){
  near=Math.max(near,z+w)
  const d=1/Math.max(1e-6,-z-w),far=1/Math.max(1e-6,-z+w)
  left=Math.min(left,(x-u)*(x>u?far:d))
  right=Math.max(right,(x+u)*(-x>u?far:d))
  bottom=Math.min(bottom,(y-v)*(y>v?far:d))
  top=Math.max(top,(y+v)*(-y>v?far:d))
 }
 function batch(world,rows,moved){
  const m=matrix.multiplyMatrices(camera.matrixWorldInverse,world).elements
  const a=Math.abs(m[0]),b=Math.abs(m[4]),c=Math.abs(m[8])
  const d=Math.abs(m[1]),e=Math.abs(m[5]),f=Math.abs(m[9])
  const g=Math.abs(m[2]),h=Math.abs(m[6]),i=Math.abs(m[10])
  for(const row of rows){
   const {min,max}=row.box
   const u=(max.x-min.x)*.5,v=(max.y-min.y)*.5,w=(max.z-min.z)*.5
   point.set(min.x+u,min.y+v,min.z+w)
   if(moved)point.addScaledVector(row.delta,o.explode)
   point.applyMatrix4(matrix)
   span(point.x,point.y,point.z,a*u+b*v+c*w,d*u+e*v+f*w,g*u+h*v+i*w)
  }
 }
 return function measure(out){
  left=bottom=Infinity
  right=top=-Infinity
  near=-Infinity
  camera.updateMatrixWorld(true)
  parts.visitBoxes(batch)
  if(o.showFX&&!o.clay&&!o.explode)extendOptics(scene,camera.matrixWorldInverse,include)
  out.left=left;out.right=right;out.top=top;out.bottom=bottom;out.near=near
  return out
 }
}
