// The 48 samples enclose the surveyed stadium. The shell section is an
// interpretation of the closed roof in the 2025 Lands Department orthophoto.
// All pieces stay in one city batch, outside the flight boundary.
import { finish } from './skyline-structure-style.mjs'

export function stadium(batch,x,z,ground,top,wall) {
  const n = wall.length
  const shell = 27, membrane = 28
  const strip = (scale,h) => wall.map(p=>[x+(p.x-x)*scale,h,z+(p.y-z)*scale])
  let lower = strip(1.042,ground-1.6)
  function course(scale,y,kind) {
    const upper = strip(scale,y)
    for (let i=0;i<n;i++) {
      const j=(i+1)%n
      batch.panel(...lower[i],...upper[i],...upper[j],...lower[j],kind,.5,-4)
    }
    lower=upper
  }
  // Shaded pedestrian deck under the overhanging bowl.
  course(1.042,ground+.20,finish.stone)
  course(1.016,ground+.24,finish.coping)
  course(.837,ground+.24,finish.soffit)
  course(.837,ground+.38,finish.steel)
  course(.852,ground+1.91,finish.glazing)
  const foot = strip(.866,ground+.24), rail = strip(.881,ground+1.98)
  for(let i=0;i<n;i++) {
    const a=foot[i], b=rail[i], c=rail[(i+1)%n], d=foot[(i+1)%n]
    const rib=(u,v)=>u.map((p,j)=>p+.107*(v[j]-p))
    batch.panel(...a,...b,...rib(b,c),...rib(a,d),finish.coping,.61,-4)
  }
  course(.879,ground+2.05,finish.lamp)
  course(.904,ground+2.22,finish.soffit)
  course(.951,ground+3.31,shell)
  course(.987,ground+4.85,shell)
  course(1,top-2.45,shell)
  course(.99,top-1.82,shell)
  course(.966,top-1.24,shell)
  course(.922,top-.89,shell)
  course(.893,top-.88,finish.coping)
  course(.893,top-1.22,finish.steel)

  // A continuous deck underneath two bowed, north/south rolling leaves.
  const base=top-1.22
  const start=batch.vertexCount
  batch.reserve(n)
  for(const p of lower) batch.vertex(...p,0,1,0,0,0,1,1,membrane,.32,-4)
  for(let i=1;i<n-1;i++) batch.indices.push(start,start+i+1,start+i)
  function terrace(x0,x1,z0,z1,lo,high,kind) {
    batch.panel(x+x0,lo,z+z0, x+x0,lo,z+z1,
      x+x1,high,z+z1, x+x1,high,z+z0, kind,.56,-4)
  }
  for (const side of [-1,1]) {
    // The two leaves ride on the cross-rails at each end.
    for(let j=0;j<5;j++) {
      const u=.11+1.81*j,v=u+1.81
      const h=a=>top-.01*a*a
      const a=side>0?u:-v,b=side>0?v:-u
      terrace(a,b,-15.98,14.88,h(a),h(b),membrane)
      for(const z0 of [-15.98,14.88]) {
        const left=z0>0?a:b, right=z0>0?b:a
        batch.panel(x+left,base,z+z0,x+right,base,z+z0,
          x+right,h(right),z+z0,x+left,h(left),z+z0,finish.steel,.52,-4)
      }
    }
    const a=side*9.16
    const b=side*.11
    for(const edge of [a,b]) {
      const y=top-.01*edge*edge
      const east=edge===a ? side>0 : side<0
      const back=east ? -15.98 : 14.88, front=east ? 14.88 : -15.98
      batch.panel(x+edge,base,z+back, x+edge,y,z+back,
        x+edge,y,z+front, x+edge,base,z+front,finish.steel,.65,-4)
    }
  }
  terrace(-.11,.11,-16.05,14.95,top-.12,top-.12,finish.steel)
  for(const v of [-16.12,15.04]) terrace(-17.9,17.9,v-.125,v+.125,base+.08,base+.08,finish.steel)
  // The solar array follows the arc at the south end.
  for(let row=0;row<6;row++) {
    const radius=13.55-1.34*row, v=15.68+row*1.06
    for(const side of [-1,1]) {
      terrace(side<0?-radius:.37,side<0?-.37:radius,v,v+.86,base+.08,base+.14,finish.solar)
    }
  }
}
