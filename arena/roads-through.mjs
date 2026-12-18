import {forkVehiclePath,forkStart} from './roads-fork.mjs'
import {fortressRoads,section} from './roads-shelter.mjs'

// Extend only two existing expressway flows. Avoid consuming additional
// random values, so the rest of the city's traffic keeps its exact phase.
export function throughTraffic(routes,continuation) {
  const [east,west]=continuation
  for (const route of routes) {
    route.path=forkVehiclePath(route)
    const first=route.path[0],last=route.path.at(-1)
    if(first.x===730&&first.z===-64.5)extend(route,west,true)
    if(last.x===728.2&&last.z===-67.2)extend(route,east,false)
  }
}

// A short run into each shelter carries cars across the visible threshold.
// Through traffic on other roads retains the original routes and timings.
export function shelteredTraffic(routes) {
  const {open,south,north,bend}=fortressRoads()
  // The measured roof covers merging lanes. Use a constant-speed
  // approach from each road tangent rather than following the flaring
  // shell edge. Otherwise long vehicles clip the portal mouth.
  function stub(path,reverse=false) {
    const start=reverse?path.at(-1):path[0]
    const sign=reverse?-1:1,width=Math.min(1.44,Math.hypot(start.dx,start.dz))
    const point=d=>section(path,start.s+sign*d)
    const end=point(7.6)
    const a=point(5.4),b=point(9.8)
    const v=Math.hypot(b.x-a.x,b.z-a.z)
    const x1=start.x-sign*start.dz*2.2/width,z1=start.z+sign*start.dx*2.2/width
    const x2=end.x-2.6*(b.x-a.x)/v,z2=end.z-2.6*(b.z-a.z)/v
    const run=[]
    const limit=Math.min(width,Math.hypot(end.dx,end.dz)*.72)
    for(let i=0;i<=12;i++){
      const t=i/12,u=1-t
      const p=(a,b,c,d)=>a*u*u*u+3*b*u*u*t+3*c*u*t*t+d*t*t*t
      const tangent=(a,b,c,d)=>sign*((b-a)*u*u+2*(c-b)*u*t+(d-c)*t*t)
      const argsX=[start.x,x1,x2,end.x],argsZ=[start.z,z1,z2,end.z]
      const tx=tangent(...argsX),tz=tangent(...argsZ)
      const scale=(width+(limit-width)*t*t*(3-2*t))/Math.hypot(tx,tz)
      run.push({x:p(...argsX),z:p(...argsZ),dx:tz*scale,dz:-tx*scale,y:start.y})
    }
    if(reverse)run.reverse()
    run[0].s=0
    for(let i=1;i<run.length;i++)run[i].s=run[i-1].s+Math.hypot(run[i].x-run[i-1].x,run[i].z-run[i-1].z)
    return run
  }
  function flip(path) {
    const length=path.at(-1).s
    return path.reverse().map(p=>({...p,dx:-p.dx,dz:-p.dz,s:length-p.s}))
  }
  const down=flip(stub(south,true))
  const tail=open.at(-1)
  const offset=tail.s+Math.hypot(tail.x-down[0].x,tail.z-down[0].z)
  const covered=open.concat(down.map(p=>({...p,s:offset+p.s})))
  // Shift between four and three lanes under the enclosure. Each
  // reserve stops short of the join by at least a bus half-length.
  const split=bend.findIndex(p=>p.s>=bend.at(-1).s-12)
  const outgoing=bend.slice(0,split+1)
  const last=bend.at(-1)
  const incomingPath=bend.slice(split).map(p=>{
    const t=(p.s-outgoing.at(-1).s)/(last.s-outgoing.at(-1).s)
    const shift=.25*t*t*(3-2*t)
    return {...p,x:p.x-p.dx*shift,z:p.z-p.dz*shift,s:p.s-outgoing.at(-1).s,dx:p.dx*(1-shift),dz:p.dz*(1-shift)}
  })
  return routes.map(route=>{
    const start=route.path[0],end=route.path.at(-1)
    let path,incoming=false
    if(end.x===600.2&&end.z===-41.6&&route.right>=730)path=covered
    if(end.x===538.1&&end.z===-7.9)path=stub(north)
    if(start.x===570.6&&start.z===-32.7) {
      path=stub(north,true)
      incoming=true
    }
    if(start.x===541.8&&start.z===3.4) {
      path=flip(stub(south))
      incoming=true
    }
    if(forkStart(start)){
      const tail=incomingPath.at(-1)
      const gap=Math.hypot(start.x-tail.x,start.z-tail.z)
      path=incomingPath.concat({...start,s:incomingPath.at(-1).s+gap})
      incoming=true
    }
    if(!path)return route
    const branch={...route}
    extend(branch,{path,length:path.at(-1).s},incoming)
    if(end.x===498&&end.z===53.6)extend(branch,{path:outgoing,length:outgoing.at(-1).s},false)
    return branch
  })
}

function extend(route,road,incoming) {
  const {path,length}=route
  const join=road.path[0]
  const end=path.at(-1)
  const gap=incoming?0:Math.hypot(join.x-end.x,join.z-end.z)
  const extra=road.length+gap
  if(incoming) {
    route.path=road.path.slice(0,-1).concat(path.map(p=>({...p,s:p.s+extra})))
  } else if(gap===0) {
    route.path=path.concat(road.path.slice(1).map(p=>({...p,s:p.s+length})))
  } else {
    // The last 1.8 units before the cut carry a flared slip-lane
    // shoulder. Keep through traffic on the narrower three-lane axis.
    const scale=road.width/(2*Math.hypot(join.dx,join.dz))
    const seam={...join,s:length+gap,dx:join.dx*scale,dz:join.dz*scale}
    route.path=path.concat(seam,road.path.slice(1).map(p=>({...p,s:p.s+length+gap})))
  }
  route.length+=extra
  for(const p of road.path) {
    route.left=Math.min(route.left,p.x)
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
