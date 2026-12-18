// Extend only two existing expressway flows. Avoid consuming additional
// random values, so the rest of the city's traffic keeps its exact phase.
export function throughTraffic(routes,continuation) {
  const [east,west]=continuation
  for (const route of routes) {
    const first=route.path[0],last=route.path.at(-1)
    if(first.x===730&&first.z===-64.5)extend(route,west,true)
    if(last.x===728.2&&last.z===-67.2)extend(route,east,false)
  }
}

function extend(route,road,incoming) {
  const {path,length}=route
  const join=road.path[0]
  const end=path.at(-1)
  const gap=incoming?0:Math.hypot(join.x-end.x,join.z-end.z)
  const extra=road.length+gap
  if(incoming) {
    route.path=road.path.slice(0,-1).concat(path.map(p=>({...p,s:p.s+extra})))
  } else {
    // The last 1.8 units before the cut carry a flared slip-lane
    // shoulder. Keep through traffic on the narrower three-lane axis.
    const scale=road.width/(2*Math.hypot(join.dx,join.dz))
    const seam={...join,s:length+gap,dx:join.dx*scale,dz:join.dz*scale}
    route.path=path.concat(seam,road.path.slice(1).map(p=>({...p,s:p.s+length+gap})))
  }
  route.length+=extra
  for(const p of road.path) {
    route.right=Math.max(route.right,p.x)
    route.top=Math.min(route.top,p.z)
    route.bottom=Math.max(route.bottom,p.z)
  }

  // Keep each original car on its original lane at t=0. Fill the newly
  // available arc length using that lane's existing headway and speed.
  const lanes=new Map()
  for(const car of route.cars) {
    const lane=lanes.get(car.side)??[]
    lane.push(car)
    lanes.set(car.side,lane)
  }
  route.cars=[]
  // This generator belongs only to the continuation. Bus colour,
  // timing and lane headway elsewhere consume no new random numbers.
  let seed=incoming?75371:5881
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(const cars of lanes.values()) {
    const old=cars[0].corridor
    const corridor={...old,length:old.length+extra}
    const count=Math.round(extra*cars.length/old.length), n=cars.length+count
    let lead=0,tail=old.length
    for(const car of cars) {
      const phase=car.offset-Math.floor(car.offset)
      lead=Math.max(lead,phase*old.length)
      tail=Math.min(tail,phase*old.length)
      route.cars.push({...car,n,corridor,offset:(phase*old.length+(incoming?extra:0))/corridor.length})
    }
    const spacing=extra/count
    const wave=random()*Math.PI*2
    for(let i=0;i<count;i++) {
      const car=cars[Math.floor(random()*cars.length)]
      const stagger=.23*Math.sin(wave+.51*i)+.28*(random()-.5)
      const offset=(i+.5+stagger)*spacing
      // Leave enough room for a double-decker at either join.
      const arc=Math.min(extra-Math.max(1,3.5-tail),Math.max(offset,1,3.5-old.length+lead))
      const s=(incoming?0:old.length)+arc
      route.cars.push({...car,n,corridor,offset:s/corridor.length})
    }
  }
}
