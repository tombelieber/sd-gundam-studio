// The bridge collision query and the search for safe pillar locations
// use the same lane clearances. A temporary index of streets below the
// flyovers also catches lower ramps in multilevel interchanges.
const cell = v => Math.floor(v / 8)

export function roadIndex(network,raisedOnly=false) {
  const buckets = new Map()
  for (const {path,width} of network) {
    const r=width*.5
    for (let n=1;n<path.length;n++) {
      const a=path[n-1], b=path[n]
      if (raisedOnly && a.y-a.ground<.07 && b.y-b.ground<.07) continue
      const dx=b.x-a.x, dz=b.z-a.z
      const span={x:a.x,z:a.z,dx,dz,r,inv:1/(dx*dx+dz*dz),y:a.y,dy:b.y-a.y}
      const x1=cell(Math.max(a.x,b.x)+r), z1=cell(Math.max(a.z,b.z)+r)
      for (let x=cell(Math.min(a.x,b.x)-r);x<=x1;x++) {
        for (let z=cell(Math.min(a.z,b.z)-r);z<=z1;z++) {
          const id=x+z*256
          let bin=buckets.get(id)
          if (!bin) buckets.set(id,bin=[])
          bin.push(span)
        }
      }
    }
  }

  // Same sampled grades and widths as the rendering. Rounded ends connect
  // neighbouring spans on the inside of turns.
  return function elevation(x,z,pad=0,below=Infinity) {
    let result = -Infinity
    const x1=cell(x+pad), z1=cell(z+pad)
    for (let i=cell(x-pad);i<=x1;i++) {
      for (let j=cell(z-pad);j<=z1;j++) {
        const bin=buckets.get(i+j*256)
        if (!bin) continue
        for (const span of bin) {
          const u=x-span.x,v=z-span.z,r=span.r+pad
          const t=Math.min(1,Math.max(0,(u*span.dx+v*span.dz)*span.inv))
          const ex=u-t*span.dx, ez=v-t*span.dz
          const y=span.y+t*span.dy
          if (y<below && ex*ex+ez*ez<=r*r) result=Math.max(result,y)
        }
      }
    }
    return result
  }
}
