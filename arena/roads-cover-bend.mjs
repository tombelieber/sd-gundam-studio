/*! Island Eastern Corridor road alignments © OpenStreetMap contributors,
 * ODbL 1.0, https://www.openstreetmap.org/copyright. Geofabrik 2026-12-16. */
// Ways 486609006 and 909080861 continue under the west-facing cover.
// Match each existing deck exactly at its visible end cut.
export function coveredBend() {
  const path=[]
  function span(x0,z0,x1,z1,x2,z2,x3,z3,n){
    for(let i=path.length?1:0;i<=n;i++){
      const t=i/n,u=1-t
      const x=u**3*x0+3*u*u*t*x1+3*u*t*t*x2+t**3*x3
      const z=u**3*z0+3*u*u*t*z1+3*u*t*t*z2+t**3*z3
      const tx=u*u*(x1-x0)+2*u*t*(x2-x1)+t*t*(x3-x2)
      const tz=u*u*(z1-z0)+2*u*t*(z2-z1)+t*t*(z3-z2)
      const k=1.44/Math.hypot(tx,tz)
      const prev=path.at(-1)
      const s=prev?prev.s+Math.hypot(x-prev.x,z-prev.z):0
      path.push({x,z,s,y:.528,dx:tz*k,dz:-tx*k})
    }
  }
  span(498,53.6,493.5333333333333,58.74666666666667,488.79,63.77,484.493,68.933,16)
  span(484.493,68.933,481.807375,72.159875,479.45,75.4,477.6,79.1,10)
  return path
}
