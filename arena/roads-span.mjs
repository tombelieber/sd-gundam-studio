export const seaFront = p=>p.x>=227 && p.x<473 && p.z>129 && p.z<251

// Stay inside the deck projection. The road height index and collision
// broad phase continue to use the actual lane path and its existing pad.
export function portalPier(p,face) {
  const r=Math.hypot(p.dx,p.dz)
  const c=p.dx/r, s=p.dz/r
  const crown=p.y-.18, foot=p.ground
  function loop(y,w,d) {
    return [[-w,-d],[w,-d],[w,d],[-w,d]].map(([a,b])=>[p.x+c*a-s*b,y,p.z+s*a+c*b])
  }
  const stem=Math.min(.215,r*.55)
  let bottom=loop(foot,stem,.17)
  for (const [y,w,d,f] of [
    [foot+.093,stem,.17,.31],
    [foot+.12,stem*.82,.14,.64],
    [Math.max(foot+.13,crown-.32),stem*.82,.14,.75],
    [crown-.123,.69*r,.19,.52],[crown-.059,.69*r,.19,.88],[crown,.57*r,.165,.22],
  ]){
    const upper=loop(y,w,d)
    for(let a=0,b=3;a<4;b=a++)face(bottom[b],bottom[a],upper[a],upper[b],f)
    bottom=upper
  }
}

// Shade the inside of the parapet, metal coping seam and sloped fascia.
// The original master deck remains the underside, including shadow depth.
export function spanFace(prev,next,j,face) {
  const edge=(q,along,h)=>{
    const a=q.top[j],b=q.bottom[j],c=q.inner[j]
    return [a[0]+along*(c[0]-a[0]),a[1]+h*(b[1]-a[1]),a[2]+along*(c[2]-a[2])]
  }
  const panel=(u,v,k,w,f)=>face(edge(prev,u,v),edge(next,u,v),edge(next,k,w),edge(prev,k,w),f)
  panel(1,.39,1,0,.63)
  panel(1,0,0,0,1.8)
  panel(0,0,0,.23,1.22)
  panel(0,.23,.19,.33,.43)
  panel(.19,.33,.19,.72,.83)
  panel(.19,.72,0,1,.46)
}
