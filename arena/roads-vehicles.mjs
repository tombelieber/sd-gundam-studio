import * as T from 'three'
import { throughTraffic, shelteredTraffic } from './roads-through.mjs'
import { lanePlanner } from './roads-lanes.mjs'
import { arteries, service } from './roads-arteries.mjs'
import { queuePhase } from './roads-stops.mjs'
import { tramDistance } from './roads-rail.mjs'
import { streetGlow } from './roads-glow.mjs'
import { closeVehicle } from './roads-coat.mjs'
import { vehicleMesh } from './roads-fleet.mjs'

const WHEEL_RADIUS = [.067,.091,.073]
function syncAttr(attr,count) {
  if (!attr) return
  attr.clearUpdateRanges()
  attr.addUpdateRange(0,count*attr.itemSize)
  attr.needsUpdate=true
}

function routes(network,trams,controllers) {
  const cabs = [0xd32a21,0xc71b1b,0xc72125,0x8a969c,0x20262d,0xd8d9d7,0x414c55,0x253340,0x162837]
  const buses = [0xb43124,0xa49873,0xdfac38,0xd8d2c3,0x42827d,0x95404a]
  let seed=1998
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const paths=[]
  const merges=new Set()
  const reserve=lanePlanner(trams)
  for (const {points,lanes} of network) {
    if (lanes>=3) for (const [x,z] of points) merges.add(Math.round(10*x)*20000+Math.round(10*z))
  }
  const priority=arteries(network,controllers)
  for (const road of priority) {
    const {path,length,elevated,lanes,speed,oneWay}=road
    const signal=road.signal
    if (!speed || length<(lanes>=2 ? 22 : 33)) continue
    // Don't send independent traffic through an occupied merging lane.
    if (lanes===1 && path.some(p=>merges.has(Math.round(p.x*10)*20000+Math.round(p.z*10)))) continue
    let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity, ok=true
    for (let i=0; i<path.length; ++i) {
      const {x,z,y,s} = path[i]
      if (y>7 || (i && Math.abs(y-path[i-1].y) > (s-path[i-1].s)*.26)) { ok=false; break }
      left=Math.min(left,x); right=Math.max(right,x)
      top=Math.min(top,z); bottom=Math.max(bottom,z)
    }
    if (!ok) continue
    // Keep a vehicle's headway fixed within a lane to avoid clipping at turns.
    const cars=[]
    for (let lane=0;lane<lanes;++lane) {
      const forward = oneWay || lane<lanes/2
      const side=1-(2*lane+1)/lanes
      const corridor=reserve(road,side)
      if (!corridor) continue
      const spacing=service(path,lanes,elevated)
      const express=spacing<4
      const n=Math.max(2,Math.floor(corridor.length/(spacing*(.98+.09*random()))))
      const velocity=(forward?1:-1) * ((express?1.04:1.45)+speed*.46+random()*.43+(elevated?.8:0))
      const offset=random()
      const braking=signal ? signal.along-signal.direction*(1.45+random()*.54)-corridor.start : -1
      const control=signal?.direction===Math.sign(velocity) && braking>=-.45 &&
        braking<=corridor.length+.45 ? signal:null
      // Keep the leading stop point just inside this stretch. A stop at
      // exactly its length would wrap the front car back to the entrance.
      const hold=Math.min(corridor.length-.14,Math.max(.14,braking))
      for(let j=0;j<n;++j) {
        const scheduled = corridor.bus && corridor.length>28 && (lane===0 || (!oneWay && lane===lanes-1)) && (express ? ((j+1)%4===0 || random()<.09) : random()<.245)
        const bus=scheduled && corridor.clearance>=1.18
        const colors = bus ? buses:cabs
        const color=new T.Color(colors[Math.floor(random()*colors.length)])
        const stagger=(random()-.5)*(bus?.15:.28)
        const start=(j+offset+stagger)/n
        const stop=control ? hold/corridor.length+(j+stagger*.67)/n : start
        cars.push({side,velocity,offset:stop,bus,color,control,n,corridor,hold})
      }
    }
    if (cars.length) paths.push({left,right,top,bottom,cars,path,length})
  }
  return paths
}

export function roadTraffic(group,network,night,trams,lamps,plan,lighting,atlas,extension) {
  const cars=vehicleMesh(0,night,atlas), buses=vehicleMesh(1,night,atlas), rail=vehicleMesh(2,night,atlas)
  const all=routes(network,trams,plan.controllers)
  if(extension)throughTraffic(all,extension)
  const glow=streetGlow(group,lighting,lamps,plan.signals)
  // Layover bays beside the Central ferry piers, clear of the moving lanes.
  const parked=[
    [-140.255,103.394,.993,0xdf3123],[-135.467,110.975,.973,0xe3bc77],
    [-133.29,105.445,1.051,0xe6ba22]
  ].map(([x,z,yaw,tint])=>({x,z,yaw,color:new T.Color(tint)}))
  const frame=new T.Object3D()
  const frustum = new T.Frustum(), view = new T.Matrix4()
  const sphere = new T.Sphere(new T.Vector3(),2.5)
  const detailed=[0,1,2].map(i=>closeVehicle(i,lighting,atlas))
  const fleet=[cars,buses,rail,...detailed]
  let closeRange=24
  group.add(...fleet)
  function draw(route,t,camera,range) {
    const {path}=route
    for (const car of route.cars) {
      const type=car.tram?2:car.bus?1:0
      const length=car.corridor?.length ?? route.length
      const phase=car.control ? queuePhase(car,t):car.offset+t*car.velocity/length
      const s = car.tram ? tramDistance(route,t+car.offset*route.duration) : car.corridor.start+(phase-Math.floor(phase))*length
      let lo=0, hi=path.length-1
      while (lo+1<hi) {
        const mid=(lo+hi)>>1
        if (s>=path[mid].s) lo=mid
        else hi=mid
      }
      const a=path[lo], b=path[hi], u=(s-a.s)/(b.s-a.s)
      const side=car.side
      const ax=a.x+a.dx*side, az=a.z+a.dz*side
      const dx=b.x+b.dx*side-ax, dz=b.z+b.dz*side-az
      const x=ax+u*dx, z=az+u*dz, y=a.y+u*(b.y-a.y)
      const d2=(x-camera.x)**2+(z-camera.z)**2+(y-camera.y)**2
      if (d2>range*range || (car.tram && Math.abs(x)>613)) continue
      sphere.center.set(x,y,z)
      if (!frustum.intersectsSphere(sphere)) continue
      const high=detailed[type]
      const radius=closeRange*(type===0?1:1.33)
      const batch=d2<radius*radius && high.count<high.instanceMatrix.count ? high:fleet[type]
      if (batch.count>=batch.instanceMatrix.count) continue
      const heading=Math.sign(car.velocity)
      // Blend orientation only near a bend, keeping rigid vehicles tangent
      // to the same mitered lane edge as the visible street.
      const d=b.s-a.s, wheelbase=car.bus ? .93 : car.tram ? .69 : .4
      const fa=Math.max(0,1-u*d/wheelbase), fb=Math.max(0,1-(1-u)*d/wheelbase)
      const norm=Math.max(1,fa+fb)
      const tx=(1-fa/norm-fb/norm)*dx/d - (fa*a.dz+fb*b.dz)/norm
      const tz=(1-fa/norm-fb/norm)*dz/d + (fa*a.dx+fb*b.dx)/norm
      frame.rotation.set(-heading*Math.atan2(b.y-a.y,d),Math.atan2(tx*heading,tz*heading),0,'YXZ')
      frame.position.set(x,y,z)
      frame.updateMatrix()
      if (batch===high) {
        const cycle=car.control ? (t+car.control.phase)%18:0
        const brake=cycle>8.4 && cycle<17.9 &&
          (car.n<10 || Math.abs(s-car.corridor.start-car.hold)<length*.29) ? 1:0
        const spin=s*heading/WHEEL_RADIUS[type]
        const seed=car.offset*437.93
        const speed=car.control ? Math.abs(queuePhase(car,t+.04)-phase)*length*25:Math.abs(car.velocity)
        batch.geometry.attributes.drive.setXYZW(batch.count,spin,brake,Math.min(1,speed*.42),seed-Math.floor(seed))
      }
      batch.setMatrixAt(batch.count,frame.matrix)
      batch.setColorAt(batch.count,car.color)
      batch.count++
    }
  }
  let covered
  return (t,camera,quality,flight) => {
    for (const batch of fleet) batch.count=0
    camera.updateWorldMatrix(true,false)
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const pos=camera.position
    closeRange=quality===2?24:quality===1?12:0
    const range=quality===0 ? 72 : quality===1 ? 119 : 168
    for (const {x,z,yaw,color} of parked) {
      if ((x-pos.x)**2+(z-pos.z)**2+(.952+pos.y)**2>range*range) continue
      sphere.center.set(x,-.952,z)
      if (!frustum.intersectsSphere(sphere)) continue
      frame.rotation.set(0,yaw,0)
      frame.position.copy(sphere.center)
      frame.updateMatrix()
      const batch=pos.distanceToSquared(sphere.center)<closeRange*closeRange*1.7 ? detailed[1]:buses
      batch.geometry.attributes.drive?.setXYZW(batch.count,0,0,0,Math.abs(x%1))
      batch.setMatrixAt(batch.count,frame.matrix)
      batch.setColorAt(batch.count,color)
      batch.count++
    }
    // Submit nearby routes before the far side of a busy district. When a
    // batch fills up, important cars close to the player always win a slot.
    const flows=flight?(covered??=shelteredTraffic(all)):all
    for (let pass=0;pass<2;pass++) for (const p of flows) {
      const near=pos.x+50>=p.left && pos.x-50<=p.right && pos.z+50>=p.top && pos.z-50<=p.bottom
      if (near!==(pass===0)) continue
      if (pos.x+range<p.left || pos.x-range>p.right || pos.z+range<p.top || pos.z-range>p.bottom) continue
      draw(p,t,pos,range)
    }
    for (const p of trams) draw(p,t,pos,range)
    glow(pos,quality,fleet,frustum,sphere)
    for (let i=0;i<fleet.length;++i) {
      const batch=fleet[i]
      batch.visible=batch.count>0
      if (!batch.visible) continue
      syncAttr(batch.geometry.attributes.drive,batch.count)
      syncAttr(batch.instanceMatrix,batch.count)
      syncAttr(batch.instanceColor,batch.count)
    }
  }
}
