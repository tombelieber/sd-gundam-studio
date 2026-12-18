// The two carriageways of Nathan Road and some other one-way arterials
// change OSM way at intersections. Join only unambiguous, nearly straight
// continuations so a car needn't vanish in the middle of the street.
export function arteries(network,controllers) {
  const key=p=>Math.round(p.x*10)*20000+Math.round(p.z*10)
  const starts=new Map(),links=new Map(),used=new Set()
  const trunks=network.filter(r=>r.oneWay && !r.elevated && r.speed && r.lanes>1)
  for (const road of trunks) {
    const id=key(road.path[0])
    if (!starts.has(id)) starts.set(id,[])
    starts.get(id).push(road)
  }
  for (const a of trunks) {
    const p=a.path.at(-1)
    let pick
    for (const b of starts.get(key(p))??[]) {
      if (b===a || a.width!==b.width || a.lanes!==b.lanes || a.speed!==b.speed || used.has(b)) continue
      const q=b.path[0]
      if ((p.dx*q.dx+p.dz*q.dz)*4<a.width*b.width*.978) continue
      if (pick) { pick=null; break }
      pick=b
    }
    let tail=pick
    while (links.has(tail)) tail=links.get(tail)
    if (pick && tail!==a) {
      links.set(a,pick)
      used.add(pick)
    }
  }
  const result=[]
  for (const road of network) {
    if (used.has(road)) continue
    let current=road,signal=controllers.get(current)
    let {path,length}=road
    while (links.has(current)) {
      current=links.get(current)
      const control=controllers.get(current)
      if (control) signal={...control,along:length+control.along}
      path=path.concat(current.path.slice(1).map(p=>({...p,s:p.s+length})))
      length+=current.length
    }
    result.push({...road,path,length,signal})
  }
  return result.sort((a,b)=>b.speed-a.speed || b.length-a.length)
}

// Higher frequency service in the busiest shopping streets. Spacing is
// measured in world units (five metres) between axle group centres.
export function service(path,lanes,elevated) {
  if (elevated) return 8.4
  if (lanes<2) return 8.2
  for (const {x,z} of path) {
    if (z< -110 && z> -436 && Math.abs(x-126-.067*z)<8) return 3.35
    if (z>202 && z<320 && x> -156 && x<336) return 5.1
    if (z< -96 && z> -275 && x>43 && x<202) return 5.5
  }
  return 7.9
}
