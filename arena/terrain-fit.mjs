import {terrainHeight} from './terrain-height.mjs'

// A straight edge can diverge from a triangulated surface at a crossing of
// X, Z or X+Z grid lines. Split each short triangle once along each axis,
// preserving the height of its edges relative to the surveyed ground.
export function fitRelief(points,indices,pitch,fields) {
  const ground=[]
  for(let i=0;i<points.length;i+=3) ground.push(terrainHeight(points[i],points[i+2]))
  function at(a,axis) {
    if(axis===0) return points[3*a]
    if(axis===1) return points[3*a+2]
    return points[3*a]+points[3*a+2]
  }
  function elevation(a,b,t) {
    const x=points[3*a]*(1-t)+points[3*b]*t
    const z=points[3*a+2]*(1-t)+points[3*b+2]*t
    return terrainHeight(x,z)
  }
  function required(a,b,t,h) {
    return Math.abs(h-ground[a]*(1-t)-ground[b]*t)>.024
  }
  function insert(a,b,t,h) {
    if(t<1e-6) return a
    if(t>1-1e-6) return b
    const x=points[3*a]*(1-t)+points[3*b]*t
    const z=points[3*a+2]*(1-t)+points[3*b+2]*t
    const id=ground.length
    ground.push(h)
    const y0=points[3*a+1]-ground[a],y1=points[3*b+1]-ground[b]
    points.push(x,h+y0*(1-t)+y1*t,z)
    for(const [values,n] of fields) {
      for(let j=0;j<n;j++) values.push(values[a*n+j]*(1-t)+values[b*n+j]*t)
    }
    return id
  }

  for(let axis=0;axis<3;axis++) {
    const end=indices.length
    for(let i=0;i<end;i+=3) {
      let a=indices[i], b=indices[i+1], c=indices[i+2]
      const u=at(a,axis),v=at(b,axis),w=at(c,axis)
      const cut=(1+Math.floor(Math.min(u,v,w)/pitch+1e-7))*pitch
      if(cut>=Math.max(u,v,w)-1e-7) continue
      // Rotate the triangle until A is the isolated corner.
      if((u<cut)===(v<cut)) [a,b,c]=[c,a,b]
      else if((u<cut)===(w<cut)) [a,b,c]=[b,c,a]
      const start=at(a,axis)
      const u1=(cut-start)/(at(b,axis)-start),u2=(cut-start)/(at(c,axis)-start)
      const h1=elevation(a,b,u1),h2=elevation(a,c,u2)
      if(!required(a,b,u1,h1)&&!required(a,c,u2,h2)) continue
      const p=insert(a,b,u1,h1),q=insert(a,c,u2,h2)
      indices[i]=a
      indices[i+1]=p
      indices[i+2]=q
      if(p!==b) indices.push(p,b,c)
      if(q!==c) indices.push(p,c,q)
    }
  }
}
