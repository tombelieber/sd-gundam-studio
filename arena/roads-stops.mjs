import { nearBuildings } from './skyline-collision.mjs'
import { kerbLayout } from './roads-kerbs.mjs'
import { nearest } from './roads-rail.mjs'
import { roadIndex } from './roads-index.mjs'
import { crosswalkSites } from './roads-crossings.mjs'
import { busStops, signalSites } from './roads-transit.mjs'

function station(road,along,index) {
  const a=road.path[index-1],b=road.path[index]
  const u=(along-a.s)/(b.s-a.s)
  const x=a.x+u*(b.x-a.x), z=a.z+u*(b.z-a.z)
  const dx=(b.x-a.x)/(b.s-a.s), dz=(b.z-a.z)/(b.s-a.s)
  return {x,y:a.y+u*(b.y-a.y),z,dx,dz,along,road}
}

// Identify the road served by each surveyed stop or signal. Sites are binned
// once, so resolving them does not require a city-wide nearest-road scan.
function connections(network) {
  const bins=new Map(), cell=v=>Math.floor(v/16)
  for (const road of network) {
    if (!road.speed || road.elevated || road.length<8) continue
    let minX=Infinity, maxX=-Infinity, minZ=Infinity, maxZ=-Infinity
    for (const {x,z} of road.path) {
      minX=Math.min(minX,x)
      maxX=Math.max(maxX,x)
      minZ=Math.min(minZ,z)
      maxZ=Math.max(maxZ,z)
    }
    for (let i=cell(minX-3);i<=cell(maxX+3);++i) {
      for (let j=cell(minZ-3);j<=cell(maxZ+3);++j) {
        const id=i*256+j
        let bin=bins.get(id)
        if (!bin) bins.set(id,bin=[])
        bin.push(road)
      }
    }
  }
  return (x,z,bus)=>{
    let pick,best=bus ? 1.1:.52
    for (const road of bins.get(cell(x)*256+cell(z))??[]) {
      const {along,distance,index}=nearest(road.path,x,z)
      const score=bus ? Math.abs(distance-road.width*.5) : distance
      if (score<best) {
        best=score
        pick=station(road,along,index)
      }
    }
    return pick
  }
}

export function stopPlan(network,trams,{includeRails=true}={}) {
  const connect=connections(network)
  const track=roadIndex(trams.map(({path})=>({path,width:.46})))
  const street=roadIndex(network)
  const stops=[],signals=[],controllers=new Map(),crossings=new Map()
  for (const [x,z,kind] of crosswalkSites) {
    const p=connect(x/10,z/10,false)
    if (!p || p.along<.35 || p.along>p.road.length-.35) continue
    const road=p.road
    let sites=crossings.get(road)
    if (!sites) crossings.set(road,sites=[])
    const station=road.length-p.along
    if (sites.every(v=>Math.abs(Math.abs(v)-station)>1.95)) sites.push(kind===2?-station:station)
  }
  function free({x,y,z,dx,dz},offset,halfLength,pad) {
    for (let i=-1;i<=1;i++) {
      const px=x+dx*halfLength*i+dz*offset, pz=z+dz*halfLength*i-dx*offset
      if (nearBuildings(px,pz,pad).length || street(px,pz,pad,y+1)>y-.9 ||
          track(px,pz,pad)>y-.9) return false
    }
    return true
  }
  for (const [x,z] of busStops) {
    const p=connect(x/10,z/10,true)
    if (!p) continue
    const side=Math.sign((x/10-p.x)*p.dz-(z/10-p.z)*p.dx)
    const offset=(p.road.width*.5+.3)*side
    if (!free(p,offset,.82,.2)) continue
    stops.push({...p,offset})
  }
  for (const tram of trams) {
    for (const along of tram.stops) {
      const p=station(tram,along,tram.path.findIndex(a=>a.s>=along))
      if (free(p,.51,.86,.2)) stops.push({...p,offset:.51,rail:true})
    }
  }
  for (const [x,z] of signalSites) {
    const p=connect(x/10,z/10,false)
    if (!p || controllers.has(p.road)) continue
    const {along,road}=p
    const direction=road.oneWay || along>=road.length*.5 ? 1 : -1
    const offset=(road.width*.5+.103)*direction
    if (!free(p,offset,.035,.045)) continue
    // Neighbouring junctions share a local progression. Corridors in other
    // districts keep moving when a given group of lights turns red.
    const district=(Math.floor(p.x/47)*5+Math.floor(p.z/59)*3+360)%18
    const phase=(district+(Math.abs(p.dx)>.707 ? 0 : 9))%18
    const control={direction,along,phase}
    controllers.set(road,control)
    signals.push({...p,...control,offset})
  }
  const rails=includeRails ? kerbLayout(network,street,stops,crossings) : []
  return {stops,signals,controllers,crossings,rails}
}

// A green wave: place the front of the queue just short of its signal. Every
// cycle advances an integer number of headways. Cars return to a complete
// stop with a gentle brake on amber, with no jumps when the clock wraps.
export function approach(t,headway,velocity) {
  const round=Math.floor(t/18),u=t-round*18
  const steps=Math.max(1,Math.round(velocity*8.4/headway))
  if (u<1.6) return steps*(round+u*u/(3.2*8.4))
  if (u<8.4) return steps*(round+(u-.8)/8.4)
  if (u<10) return steps*(round+1-(10-u)**2/(3.2*8.4))
  return steps*(round+1)
}

// On a long arterial, only the short queue at the lights comes to a
// complete halt. Blend back to average cruise far from that queue. An
// explicit compression bound keeps headways stable for long vehicles.
export function queuePhase(car,t) {
  const {control,offset,n,corridor,velocity,hold}=car
  const clock=t+control.phase
  const spacing=corridor.length/n
  const speed=Math.abs(velocity)
  const stop=offset+control.direction*approach(clock,spacing,speed)/n
  if (n<10) return stop
  const steps=Math.max(1,Math.round(speed*8.4/spacing))
  const flow=offset+control.direction*steps*clock/(18*n)
  const d=stop-hold/corridor.length
  const r=Math.max(0,Math.min(1,(Math.abs(d-Math.round(d))-.046)/.434))
  const mix=r*r*(3-2*r)
  return stop+(flow-stop)*mix*Math.min(1,n*.086/steps)
}

// The shelters and trolley wire piggyback on the existing furniture batch.
export function transitFurniture(plan,trams,{origin,vec,face,sign,bulbs}) {
  function pole(d,a,h,tint) {
    sign(d,0,a-.016,.032,h,tint)
    face(vec(d-.016,0,a),vec(d+.016,0,a),vec(d+.016,h,a),vec(d-.016,h,a),tint)
  }
  for (const route of trams) {
    let prev
    for (const p of route.path) {
      const a=[p.x,p.y+1.227,p.z],b=[p.x,p.y+1.213,p.z]
      if (prev && Math.abs(p.x)<555) face(prev.a,prev.b,b,a,0x323d43)
      prev={a,b}
    }
  }
  for (const {x,y,z,dx,dz,offset,rail} of plan.stops) {
    const side=Math.sign(offset)
    origin(x+dz*offset,y-.025,z-dx*offset,dx*side,dz*side)
    const red=rail ? 0x146a54 : 0xc33229
    for (const d of [-.76,.76]) pole(d,.125,.542,0x506066)
    face(vec(-.84,.53,-.22),vec(.84,.53,-.22),vec(.84,.56,.2),vec(-.84,.56,.2),0x929e9f)
    face(vec(-.84,.46,-.22),vec(-.84,.536,-.22),vec(.84,.536,-.22),vec(.84,.46,-.22),red,.18)
    face(vec(-.78,.45,-.216),vec(-.78,.46,-.216),vec(.78,.46,-.216),vec(.78,.45,-.216),0xffecc4,2)
    face(vec(-.69,.1,.12),vec(-.69,.1,-.017),vec(.48,.1,-.017),vec(.48,.1,.12),0x727778)
    for (let i=0;i<2;i++) {
      const x=.48+i*.155
      face(vec(x,.106,.07),vec(x,.435,.07),vec(x+.146,.435,.07),vec(x+.146,.106,.07),i ? 0xf39837:0xd4efe5,.72)
    }
    face(vec(.32,.453,-.222),vec(.32,.543,-.222),vec(-.32,.543,-.222),vec(-.32,.453,-.222),red,.16,rail?12:11)
    bulbs.push(vec(-.51,.448,-.19))
    pole(-.96,-.08,.64,0x738188)
    sign(-.96,.525,-.172,.184,.15,red,.16)
    sign(-.965,.56,-.15,.14,.032,0xdfe9de,.55)
    if (rail) {
      pole(.76,.125,1.25,0x454d54)
      sign(.76,1.225,-offset-.08,offset+.205,.018,0x4d565c)
      face(vec(-.93,.018,-.213),vec(.94,.018,-.213),vec(.94,.018,.23),vec(-.93,.018,.23),0xb7b399)
    }
  }
  for (const {x,y,z,dx,dz,direction,offset,phase} of plan.signals) {
    origin(x+dz*offset,y-.025,z-dx*offset,dx*direction,dz*direction)
    pole(0,0,.882,0x595e60)
    sign(0,.586,-.091,.182,.334,0x2a2e30)
    sign(-.005,.597,-.08,.16,.31,0x101617)
    // Negative lamp values encode signal phase and colour for the shader.
    sign(-.01,.795,-.036,.072,.072,0xff250e,-1-phase)
    sign(-.01,.714,-.036,.072,.072,0xffab26,-21-phase)
    sign(-.01,.633,-.036,.072,.072,0x23f7ba,-41-phase)
  }
}
