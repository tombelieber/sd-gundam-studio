// Island Eastern Corridor has a pale concrete parapet over a dark box
// girder. Fit both to the existing carriageway edge in the viaduct batch.
export const ferrySpan=p=>p.slab || (
  p.x>=600 && p.x<=730 && p.z>-75 && p.z<-38 && p.y-p.ground>3.62
)

export function eastEdge(a,b,j,face) {
  const edge=(q,u,t)=>{
    const x=q.top[j],y=q.bottom[j],z=q.inner[j]
    return [x[0]+u*(z[0]-x[0]),x[1]+t*(y[1]-x[1]),x[2]+u*(z[2]-x[2])]
  }
  const band=(u,t,v,h,k)=>face(edge(a,u,t),edge(b,u,t),edge(b,v,h),edge(a,v,h),k)
  // A dark inner wall and bright coping keep the outline visible from
  // above. The recessed lower web reads against the lighter sea.
  band(1,.38,1,0,.28)
  band(1,0,0,0,2.52)
  band(0,0,0,.23,1.71)
  band(0,.23,.16,.32,.54)
  band(.16,.32,.16,.77,.27)
  band(.16,.77,0,1,.12)
}

export function endPlate(q,face) {
  const {p,bottom:[a,b]}=q
  if(p.x===730 && p.slab) {
    // Close the step down from the shallower existing ferry span.
    face(a,b,[b[0],p.y-.2,b[2]],[a[0],p.y-.2,a[2]],.25)
  } else if(p.x===728.2 && p.z===-67.2 && p.s===0) {
    // The outer slip lane flares at this node. Cap its exposed side.
    face(a,b,[b[0],p.y,b[2]],[a[0],p.y,a[2]],.34)
  }
}

export function capFaces(cap,face) {
  const {x,z,w,d,base,h,angle}=cap
  const c=Math.cos(angle),s=Math.sin(angle)
  const corner=(u,y,v)=>[x+u*w*c-v*d*s,y,z+u*w*s+v*d*c]
  const ring=y=>[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>corner(u,y,v))
  const lower=ring(base),upper=ring(h)
  for(let i=0,j=3;i<4;j=i++)face(lower[j],lower[i],upper[i],upper[j],.51)
  face(...lower,.19)
}
