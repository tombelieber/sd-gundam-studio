import { Color } from 'three'
import { streetNetwork } from './roads-paths.mjs'
import { promenades } from './roads-promenades.mjs'
import { tramStops } from './roads-transit.mjs'

export function publicWays() {
  return streetNetwork(promenades.map(([profile,...coords])=>{
    const points=[]
    for (let i=0;i<coords.length;i+=2) points.push([coords[i]/5,coords[i+1]/5])
    return {points,layer:0,width:[.65,.66,1.02,.96,.46][profile],lanes:-1-profile}
  }))
}

export function nearest(path,x,z) {
  let best=Infinity, along, index
  for (let k=1;k<path.length;k++) {
    const a=path[k-1], b=path[k], dx=b.x-a.x, dz=b.z-a.z
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)))
    const d=(x-a.x-t*dx)**2+(z-a.z-t*dz)**2
    if (d<best) {
      best=d
      index=k
      along=a.s+t*(b.s-a.s)
    }
  }
  return {index,along,distance:Math.sqrt(best)}
}

// The two main-line tracks are continuous from west of Sai Ying Pun to
// North Point. Keeping them separate matters on the sharp turn at Sheung Wan.
// The depot, terminal sidings and Happy Valley loop carry no moving trams.
export function tramRoutes(ways) {
  const rails=ways.filter(r=>r.lanes===-5)
  const livery=[0x22744d,0xad4020,0xe9a729,0x166187,0x226449]
  function build(indices,direction) {
    const points=[]
    for (const id of indices) {
      const link=rails[id].points
      points.push(...(points.length ? link.slice(1) : link))
    }
    const [{path,length}]=streetNetwork([{layer:0,width:.46,points}])
    for (const p of path) p.y+=.017
    const stops=[]
    for (const [x,z,heading] of tramStops) {
      if (heading!==direction) continue
      const p=nearest(path,x/10,z/10)
      if (p.distance<=.26) stops.push(p.along)
    }
    stops.sort((a,b)=>a-b)
    // Piecewise constant acceleration, cruise, brake and hold. The vehicle
    // offset is a time, keeping headways stable through every station.
    const legs=[]
    let start=0, duration=0
    for (const end of [...stops,length]) {
      const span=end-start
      const speed=Math.min(1.64,Math.sqrt(span*.43))
      const ramp=speed/.43, cruise=span/speed-ramp
      const run=2*ramp+cruise
      legs.push({start,end,time:duration,speed,ramp,run})
      start=end
      duration+=run+2.8
    }
    const count=Math.round(duration/42)
    const cars=Array.from({length:count},(_,i)=>({
      offset:(i+(direction>0 ? .58:.15))/count,
      color:new Color(livery[i%livery.length]),tram:true,side:0,velocity:1
    }))
    return {path,length,cars,legs,duration,stops,direction}
  }
  return [build([3,18,24,25,32,33,42],1),build([40,37,28,22,4],-1)]
}

export function tramDistance({legs,duration},t) {
  const time=t-Math.floor(t/duration)*duration
  let lo=0, hi=legs.length
  while (lo+1<hi) {
    const mid=(lo+hi)>>1
    if (legs[mid].time<=time) lo=mid
    else hi=mid
  }
  const {time:start,start:s0,end,speed,ramp,run}=legs[lo]
  const u=time-start
  if (u>=run) return end
  if (u<ramp) return s0+.5*speed*u*u/ramp
  if (run-u<ramp) return end-.5*speed*(run-u)**2/ramp
  return s0+speed*(u-.5*ramp)
}
