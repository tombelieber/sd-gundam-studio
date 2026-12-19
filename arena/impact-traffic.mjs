import { roadBearing, bridgeSpans, BRIDGE_ID_BASE } from './roads-bridges.mjs'
import { sampleRoadCarPose } from './road-vehicle-layout.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { isLand } from './shore.mjs'
import { seaLevel } from './water-height.mjs'
import { descent, gravity, hitTime } from './impact-support.mjs'
import { channels } from './impact-channel.mjs'
import { damageRow } from './impact-body.mjs'

const cache=new WeakMap()

// The centre and both wheel tracks must lose support. A bus can bridge
// a small opening which would catch a short-wheelbase car. Also check for
// lower ramps so debris does not fall through a second, intact roadway.
function gap(at,car,box,rows) {
  const {x,y,z,yaw}=at
  if(Math.abs(x-box.x)>box.w*.5 || Math.abs(z-box.z)>box.d*.5 ||
      Math.abs(y-box.y)>box.h*.5+.25) return
  const live=roadBearing(x,z,.10,rows,y+.35)
  if(live>=y-.35 || roadBearing(x,z,.10,null,y+.35)<y-.35) return
  const dx=Math.sin(yaw),dz=Math.cos(yaw)
  const half=car.bus?.77:.32, track=car.bus?.21:.15
  let lost=0,pitch=0,roll=0
  for(const forward of [-1,1]) for(const side of [-1,1]) {
    const u=x+dx*half*forward+dz*track*side,v=z+dz*half*forward-dx*track*side
    if(roadBearing(u,v,.055,rows,y+.35)>=y-.35) continue
    lost++
    pitch+=forward
    roll-=side
  }
  if(lost<2 || (lost===2 && !pitch && !roll)) return
  const ground=Math.max(live,isLand(x,z)?Math.max(-.98,terrainHeight(x,z)):seaLevel)
  return {x,y,z,yaw,pitch:at.pitch,ground,
    rollDelta:(Math.sign(roll)||Math.sign(car.side)||1)*.32,
    pitchDelta:(Math.sign(pitch)||1)*.24}
}

// The elevated lanes have constant speed and a periodic station. Locate
// the first unsupported station only when the associated bridge row changes.
// A later camera pan, missing frame or late join must not restart the drop.
function schedule(row,routes,rows,start) {
  const box=bridgeSpans[row[0]-BRIDGE_ID_BASE], drops=[]
  if(!box || (row[1]<box.hp && !row[2]?.length)) return drops
  if(row[1]<box.hp && !channels(box,row[2]).some(a=>a.through)) return drops
  const pose={}
  const halfX=box.w*.5+2, halfZ=box.d*.5+2
  for(const route of routes) {
    if(route.right<box.x-halfX || route.left>box.x+halfX ||
       route.bottom<box.z-halfZ || route.top>box.z+halfZ) continue
    let near=Infinity,far=-Infinity
    for(let i=1;i<route.path.length;i++) {
      const a=route.path[i-1], b=route.path[i]
      if(Math.min(a.x,b.x)>box.x+halfX || Math.max(a.x,b.x)<box.x-halfX ||
         Math.min(a.z,b.z)>box.z+halfZ || Math.max(a.z,b.z)<box.z-halfZ ||
         Math.min(a.y,b.y)>box.y+box.h*.5+.25 || Math.max(a.y,b.y)<box.y-box.h*.5-.25) continue
      near=Math.min(near,a.s)
      far=Math.max(far,b.s)
    }
    if(far<near) continue
    const lanes=new Map()
    for(const car of route.cars) {
      sampleRoadCarPose(route,car,start,pose)
      let fall=gap(pose,car,box,rows), wait=0
      if(!fall) {
        if(car.control || !car.velocity || !car.corridor) continue
        const key=car.side+'|'+(+car.bus)+'|'+Math.sign(car.velocity)
        if(!lanes.has(key)) {
          const from=Math.max(near,car.corridor.start)
          const to=Math.min(far,car.corridor.start+pose.length)
          const dir=Math.sign(car.velocity)
          const scratch={}
          let station
          for(let s=dir>0 ? from : to-.001;s>=from && s<to;s+=.16*dir) {
            const t=(s-car.corridor.start-car.offset*pose.length)/car.velocity
            sampleRoadCarPose(route,car,t,scratch)
            const data=gap(scratch,car,box,rows)
            if(data) {station={s,data};break}
          }
          lanes.set(key,station)
        }
        const station=lanes.get(key)
        if(!station) continue
        const ahead=(station.s-pose.s)*Math.sign(car.velocity)
        wait=(ahead<0?ahead+pose.length:ahead)/Math.abs(car.velocity)
        fall=station.data
      }
      const id=car.chunkId
      const t0=start+wait
      const speed=row[3]==null ? 0 : Math.min(2.4,Math.abs(car.velocity)*.54)
      drops.push({id,t0,speed,car,route,...fall})
    }
  }
  return drops
}

// An adjacent span can carry the other axle or catch a fall. Sweep in X
// so independent breaks across the harbour don't all compare to each other.
// Restore ID order for the road query and reuse unchanged lane schedules.
function neighbours(bridges) {
  const spans=bridges.map(row=>{
    const {x,z,w,d}=bridgeSpans[row[0]-BRIDGE_ID_BASE]
    return {row,left:x-w*.5,right:x+w*.5+1.5,lo:z-d*.5,hi:z+d*.5+1.5,local:[row]}
  })
  spans.sort((a,b)=>a.left-b.left)
  for(let i=0;i<spans.length;i++) {
    const a=spans[i]
    for(let j=i+1;j<spans.length;j++) {
      const b=spans[j]
      if(b.left>=a.right) break
      if(b.lo>=a.hi || a.lo>=b.hi) continue
      a.local.push(b.row)
      b.local.push(a.row)
    }
  }
  return new Map(spans.map(s=>[s.row,s.local.sort((a,b)=>a[0]-b[0])]))
}

export function roadFalls(rows,routes,now) {
  if(!rows?.length || rows.at(-1)[0]<BRIDGE_ID_BASE || rows[0][0]>=BRIDGE_ID_BASE+bridgeSpans.length) return
  let index=cache.get(routes)
  if(!index) {
    index={spans:new WeakMap(),ledgers:new WeakMap()}
    cache.set(routes,index)
  }
  if(index.ledgers.has(rows)) return index.ledgers.get(rows)
  const bridges=[]
  for(const row of rows) {
    if(row[0]<BRIDGE_ID_BASE) continue
    if(row[0]>=BRIDGE_ID_BASE+bridgeSpans.length) break
    bridges.push(row)
  }
  const nearby=bridges.length>1 ? neighbours(bridges) : null
  let result
  for(const row of bridges) {
    const box=bridgeSpans[row[0]-BRIDGE_ID_BASE]
    const local=nearby ? nearby.get(row) : bridges
    let entry=index.spans.get(row)
    if(entry?.local.length!==local.length || local.some((r,i)=>r!==entry.local[i])) {
      // Legacy two-field breaches have no clock. Pin them on first sight.
      // Only a restored room (negative tick) restarts traffic at t=0.
      const start=entry?.start ?? (row[3]<0 ? 0 : hitTime(row,now))
      entry={local,start,drops:schedule(row,routes,local,start)}
      index.spans.set(row,entry)
    }
    for(let fall of entry.drops) {
      const wreck=damageRow(rows,fall.id)
      if(wreck && wreck[1]>=fall.car.hp) {
        const stop=hitTime(wreck,0)
        if(wreck[3]<0 || stop<fall.t0) {
          const {start}=entry
          if(wreck[3]>=0 && stop>start) continue
          const pose={}
          sampleRoadCarPose(fall.route,fall.car,stop,pose)
          const stationary=gap(pose,fall.car,box,local)
          if(!stationary) continue
          fall={id:fall.id,t0:start,speed:0,...stationary}
        }
      }
      result??=new Map()
      const other=result.get(fall.id)
      if(!other || other.t0>fall.t0) result.set(fall.id,fall)
    }
  }
  index.ledgers.set(rows,result)
  return result
}

export function fallingPose(fall,time,out) {
  if(!fall || time<fall.t0) return false
  const t=time-fall.t0, height=Math.max(.01,fall.y-fall.ground)
  const drop=descent(height,t), f=drop/height
  const travel=fall.speed*Math.min(t,Math.sqrt(2*height/gravity))
  out.x=fall.x+Math.sin(fall.yaw)*travel
  out.z=fall.z+Math.cos(fall.yaw)*travel
  out.y=fall.y-drop
  if(fall.ground<=seaLevel && f===1) out.y-=Math.min(2.7,Math.max(0,t-Math.sqrt(2*height/gravity))*1.6)
  out.yaw=fall.yaw
  out.pitch=fall.pitch+fall.pitchDelta*f
  out.roll=fall.rollDelta*f
  return true
}
