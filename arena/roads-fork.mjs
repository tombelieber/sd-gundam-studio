// The original roads intersect at a single OSM centreline node. Split
// that end cut into four real lanes. Both downstream ribbons now share
// a median tip, with room for the two separate barriers as they diverge.
const endX=476.6,endZ=81.1
const dx=1.44/Math.hypot(2,1)*2,dz=dx*.5
export function forkRoad(road) {
  const [a,b]=road.path
  if(a.x!==endX||a.z!==endZ||!b)return road
  const main=b.x===475&&b.z===83.3
  if(!main&&!(b.x===475.6&&b.z===85.1))return road
  const fraction=main?.75:.25,offset=main?-.25:.75
  const mouth={...a,x:endX+dx*offset,z:endZ+dz*offset,dx:fraction*dx,dz:fraction*dz}
  const second=main?{x:475.05,z:83.32,dx:.968,dz:.502}:{x:475.914,z:85.22,dx:.399,dz:.13}
  // Preserve the original stations for existing traffic, signals and
  // crossings. Only the first two centres and their crosscuts change.
  return {...road,path:[mouth,{...b,...second},...road.path.slice(2)]}
}
export const forkStart=p=>p.x===endX-dx*.25&&p.z===endZ-dz*.25

// The outer wheel of a rigid double-decker sweeps further than its
// centre at the next bend. Move the two outer traffic lanes in slightly.
export function forkVehiclePath(route) {
  const fork=forkRoad(route)
  if(fork===route||!forkStart(fork.path[0]))return route.path
  return fork.path.map((p,i)=>{
    const k=i===2?.84:i===1||i===3?.94:1
    return k===1?p:{...p,dx:p.dx*k,dz:p.dz*k}
  })
}
