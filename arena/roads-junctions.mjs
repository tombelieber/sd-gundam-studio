// A carriageway can change lane count at a shared OSM node, leaving an
// abrupt step. Fill a short tapered shoulder *under* the marking ribbons.
// Only nearly straight continuations at the same grade are candidates.
export function roadJunctions(network) {
  const nodes=new Map()
  const key=({x,z})=>Math.round(x*10)*20000+Math.round(z*10)
  for (const road of network) {
    if (road.elevated) continue
    const {path}=road
    for (const k of [0,path.length-1]) {
      const id=key(path[k])
      let row=nodes.get(id)
      if (!row) nodes.set(id,row=[])
      row.push({road,p:path[k],direction:k ? -1:1})
    }
  }
  function shoulders(add) {
    for (const row of nodes.values()) {
      if (row.length<2) continue
      for (const a of row) {
        if (!a.road.speed || a.road.length<2 || a.p.ground>-1) continue
        const {p}=a
        let best=-.87, through
        for (const b of row) {
          if (a.road.width-b.road.width<.30 || !b.road.speed || b.road.length<2) continue
          const dot=4*a.direction*b.direction*(p.dx*b.p.dx+p.dz*b.p.dz)/(a.road.width*b.road.width)
          if (dot<best) {
            best=dot
            through=b
          }
        }
        if (!through) continue
        const {p:n,direction,road}=through
        const delta=Math.min(2.4,road.length*.42,(a.road.width-road.width)*1.42)
        const lead=delta*2*direction/road.width
        const y=p.y-.005
        for (const side of [-1,1]) {
          const qx=p.x+side*p.dx, qz=p.z+side*p.dz
          const sign=-side*a.direction*direction
          const x=n.x+sign*n.dx, z=n.z+sign*n.dz
          add(qx,qz,x,z,x-lead*n.dz,z+lead*n.dx,y)
        }
      }
    }
  }
  return {shoulders,crossing:p=>(nodes.get(key(p))?.length??0)>=3}
}
