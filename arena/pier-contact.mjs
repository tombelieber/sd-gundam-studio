// Use the same surveyed outline for support, pilot clearance and camera
// contact. A corner has a circular offset, even beside an inset entrance.
const eps=1e-9
const clamp=t=>Math.max(0,Math.min(1,t))
export function covers(pts,x,z,pad=0) {
  let inside=false
  for(let j=pts.length-1,i=0;i<pts.length;j=i++){
    const a=pts[j],b=pts[i],u=b[0]-a[0],v=b[1]-a[1]
    const length=u*u+v*v
    if(!length)continue
    const px=x-a[0],pz=z-a[1]
    const t=clamp((px*u+pz*v)/length)
    const rx=px-t*u,rz=pz-t*v
    if(rx*rx+rz*rz<=(pad+eps)*(pad+eps))return true
    if((a[1]>z)!==(b[1]>z)&&px<u*pz/v)inside=!inside
  }
  return inside
}

// Clip the segment vertically first. Its earliest horizontal contact is
// either already inside that slice, on an offset side, or on a corner arc.
export function contact(pts,lo,hi,a,b,pad=0) {
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z
  let start=0,stop=1
  if(dy){
    const floor=(lo-pad-a.y)/dy,roof=(hi+pad-a.y)/dy
    start=Math.max(0,Math.min(floor,roof))
    stop=Math.min(1,Math.max(floor,roof))
    if(start>stop+eps)return Infinity
  }else if(a.y<lo-pad-eps||a.y>hi+pad+eps)return Infinity
  if(covers(pts,a.x+start*dx,a.z+start*dz,pad))return Math.min(1,start)
  const speed=dx*dx+dz*dz
  if(!speed)return Infinity
  let best=Infinity
  for(let j=pts.length-1,i=0;i<pts.length;j=i++){
    const p=pts[j],q=pts[i],u=q[0]-p[0],v=q[1]-p[1]
    const x=a.x-p[0],z=a.z-p[1]
    const rate=u*dz-v*dx
    if(rate){
      const len=u*u+v*v
      const t=(v*x-u*z-Math.sign(rate)*pad*Math.sqrt(len))/rate
      if(t>=start-eps&&t<=stop+eps&&t<best){
        const along=(x+t*dx)*u+(z+t*dz)*v
        if(along>=-eps&&along<=len+eps)best=t
      }
    }
    const cross=x*dz-z*dx
    const disc=speed*pad*pad-cross*cross
    if(disc>=-eps*speed){
      const t=(-x*dx-z*dz-Math.sqrt(Math.max(0,disc)))/speed
      if(t>=start-eps&&t<=stop+eps&&t<best)best=t
    }
  }
  return best===Infinity?Infinity:clamp(best)
}

// XZ rings run clockwise. Use the closest edge tangent to keep scorch marks
// on their own panel and orient the impact spray away from the wall.
export function face(pts,x,z) {
  let distance=Infinity,nx=0,nz=0,span=0
  for(let j=pts.length-1,i=0;i<pts.length;j=i++){
    const a=pts[j],b=pts[i],u=b[0]-a[0],v=b[1]-a[1]
    const length=Math.hypot(u,v)
    if(!length)continue
    const px=x-a[0],pz=z-a[1]
    const t=clamp((px*u+pz*v)/(length*length))
    const d=Math.hypot(px-t*u,pz-t*v)
    if(d<distance){
      distance=d
      nx=-v/length
      nz=u/length
      span=length*Math.min(t,1-t)
    }
  }
  return {distance,nx,nz,span}
}
