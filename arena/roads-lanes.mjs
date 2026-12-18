import { nearBuildings } from './skyline-collision.mjs'
import { roadIndex } from './roads-index.mjs'

// Reserve usable stretches in priority order. Where a slip road joins a
// live arterial lane its independent traffic ends before the shared strip.
// The outer lane can be blocked by a podium without losing the entire road.
export function lanePlanner(trams) {
  const rail=roadIndex(trams.map(({path})=>({path,width:.46})))
  const cells=new Map(), cell=v=>Math.floor(v/5)
  function clear(x,y,z,road) {
    if (nearBuildings(x,z,.49).length) return false
    if (z>0 && rail(x,z,.27)>y-1) return false
    const neighbours=cells.get(cell(x)+cell(z)*512)
    if (!neighbours) return true
    for (const b of neighbours) {
      if (b.road===road) continue
      const u=x-b.x,v=z-b.z
      const t=Math.max(0,Math.min(1,(u*b.dx+v*b.dz)*b.inv))
      if (Math.abs(y-b.y-t*b.dy)<.93 && (u-t*b.dx)**2+(v-t*b.dz)**2<.56**2) return false
    }
    return true
  }
  function reserve(road,segments,start,end) {
    for (const s of segments) {
      if (s.s1<start || s.s0>end) continue
      const span={...s,road,inv:1/(s.dx*s.dx+s.dz*s.dz)}
      const x0=cell(Math.min(s.x,s.x+s.dx)-.56),x1=cell(Math.max(s.x,s.x+s.dx)+.56)
      const z0=cell(Math.min(s.z,s.z+s.dz)-.56),z1=cell(Math.max(s.z,s.z+s.dz)+.56)
      for (let x=x0;x<=x1;x++) {
        for (let z=z0;z<=z1;z++) {
          const k=x+z*512
          let bin=cells.get(k)
          if (!bin) cells.set(k,bin=[])
          bin.push(span)
        }
      }
    }
  }
  return (road,side)=>{
    const {path}=road
    const segments=[]
    let start=0, end=0, run=0, bus=true
    for (let i=1;i<path.length;i++) {
      const a=path[i-1],b=path[i]
      // A sharply folded turn can reverse the inner offset at the miter.
      if (i>1) {
        const prev=path[i-2]
        const dot=(a.x-prev.x)*(b.x-a.x)+(a.z-prev.z)*(b.z-a.z)
        const bend=dot/((a.s-prev.s)*(b.s-a.s))
        if (bend<.4) return null
        if (bend<.943) bus=false
      }
      const x=a.x+side*a.dx,z=a.z+side*a.dz
      const dx=b.x+side*b.dx-x,dz=b.z+side*b.dz-z,dy=b.y-a.y
      if (dx*dx+dz*dz<.15*(b.s-a.s)**2) return null
      segments.push({x,y:a.y,z,dx,dz,dy,s0:a.s,s1:b.s})
      const n=Math.ceil((b.s-a.s)/.43)
      for (let j=1;j<=n;j++) {
        const u=j/n, s=a.s+u*(b.s-a.s)
        if (!clear(x+dx*u,a.y+dy*u,z+dz*u,road)) run=s
        else if (s-run>end-start) {
          start=run
          end=s
        }
      }
    }
    if (end-start<21) return null
    reserve(road,segments,start,end)
    // A short stretch can still have 28 usable units after trimming, but
    // its 1.06 margin is shorter than a coach overhang. Reserve another
    // sample interval beyond the nose or tail of the permitted vehicle.
    const margin=end-start>31 ? 1.68:1.06
    return {start:start+margin,length:end-start-2*margin,bus,clearance:margin-.43}
  }
}
