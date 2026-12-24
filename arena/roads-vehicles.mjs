import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'
import { queuePhase } from './roads-stops.mjs'
import { streetGlow } from './roads-glow.mjs'
import { closeVehicle } from './roads-coat.mjs'
import { vehicleMesh } from './roads-fleet.mjs'
import { chunkById, chunkDamage } from './destruction.mjs'
import { damageRow } from './impact-body.mjs'
import {
  DING_TRAM_ID_BASE,
  VEHICLE_ID_END,
  hasDamageInRange,
} from './dynamic-destructibles.mjs'
import {
  PARKED_BUSES,
  buildRoadRoutes,
  buildShelteredRoutes,
  sampleRoadCarPose,
} from './road-vehicle-layout.mjs'
import { fallingPose, roadFalls } from './impact-traffic.mjs'
import { descent, hitTime, reaction, sinceHit } from './impact-support.mjs'

const WHEEL_RADIUS = [.067,.091,.073]
const CHARRED_COLOR = new T.Color(0x161412)
const WRECK_ROLL = 0.25
const WRECK_PITCH = 0.12

function syncAttr(attr,count) {
  if (!attr || count <= 0) return
  uploadRange(attr,count*attr.itemSize)
}

function hydrateColors(routeList) {
  for (const route of routeList) {
    for (const car of route.cars) {
      if (!car.color) car.color = new T.Color(car.colorHex)
    }
  }
}

export function roadTraffic(group,network,night,trams,lamps,plan,lighting,atlas,extension) {
  const cars=vehicleMesh(0,night,atlas), buses=vehicleMesh(1,night,atlas), rail=vehicleMesh(2,night,atlas)
  const { routes: all, nextVehicleId } = buildRoadRoutes(network,trams,plan.controllers,extension)
  hydrateColors(all)
  hydrateColors(trams)
  const glow=streetGlow(group,lighting,lamps,plan.signals,plan.stops?.length)
  // Layover bays beside the Central ferry piers, clear of the moving lanes.
  const parked=PARKED_BUSES.map(b=>({...b,color:new T.Color(b.colorHex)}))
  const frame=new T.Object3D()
  const frustum = new T.Frustum(), view = new T.Matrix4()
  const sphere = new T.Sphere(new T.Vector3(),2.5)
  const detailed=[0,1,2].map(i=>closeVehicle(i,lighting,atlas))
  const fleet=[cars,buses,rail,...detailed]
  for(const batch of fleet) group.userData.breachField?.instances(batch)
  const wrecks=new Map(), respawns=new Map()
  const pose={x:0,y:0,z:0,yaw:0,pitch:0,heading:1,s:0,phase:0,length:1}
  let closeRange=24, lastTime=NaN
  group.add(...fleet)

  function draw(route,t,camera,range,damageChunks,hasRoadDamage,falls) {
    for (const car of route.cars) {
      const type=car.tram?2:car.bus?1:0
      const id=car.chunkId
      const row=hasRoadDamage ? damageRow(damageChunks,id) : undefined
      const response=row?.[2] && reaction(chunkById(id),row[2])
      const isWrecked=(row?.[1]??0)>=car.hp
      let x, y, z, yaw, pitch, roll=0, damaged=isWrecked
      if (fallingPose(falls?.get(id),t,pose)) {
        x=pose.x;y=pose.y;z=pose.z;yaw=pose.yaw;pitch=pose.pitch;roll=pose.roll
        damaged=true
        if(y< -5) continue
      } else if (isWrecked) {
        let w=wrecks.get(id)
        if (!w) {
          sampleRoadCarPose(route,car,hitTime(row,t),pose)
          const rollSign=Math.sign(response?.roll)||((id & 1) ? 1 : -1)
          const pitchSign=Math.sign(response?.pitch)||((id & 2) ? 1 : -1)
          w={
            x:pose.x,
            y:pose.y,
            z:pose.z,
            yaw:pose.yaw,
            pitch:pose.pitch,pitchDelta:pitchSign*WRECK_PITCH,
            roll:rollSign * WRECK_ROLL,
          }
          wrecks.set(id,w)
        }
        const settle=row?.[3]==null ? 1 : Math.min(1,descent(.25,sinceHit(row,t))/.25)
        x=w.x; y=w.y; z=w.z; yaw=w.yaw; pitch=w.pitch+w.pitchDelta*settle; roll=w.roll*settle
      } else {
        sampleRoadCarPose(route,car,t,pose)
        x=pose.x; y=pose.y; z=pose.z; yaw=pose.yaw; pitch=pose.pitch
      }
      if(response && !isWrecked) {
        y-=response.sink
        roll+=response.list
        pitch+=response.trim
      }
      const d2=(x-camera.x)**2+(z-camera.z)**2+(y-camera.y)**2
      if (d2>range*range || (car.tram && Math.abs(x)>613)) continue
      sphere.center.set(x,y,z)
      if (!frustum.intersectsSphere(sphere)) continue
      const high=detailed[type]
      const radius=closeRange*(type===0?1:1.33)
      const batch=d2<radius*radius && high.count<high.instanceMatrix.count ? high:fleet[type]
      if (batch.count>=batch.instanceMatrix.count) continue
      frame.rotation.set(pitch,yaw,roll,'YXZ')
      frame.position.set(x,y,z)
      const respawnStart=respawns.get(id)
      if(respawnStart!==undefined&&!damaged){
        const age=t-respawnStart
        if(age>=0.5||age<0){respawns.delete(id);frame.scale.setScalar(1)}
        else frame.scale.setScalar(Math.max(0.001,T.MathUtils.smoothstep(age,0,0.5)))
      }else frame.scale.setScalar(1)
      frame.updateMatrix()
      if (batch===high) {
        const seed=car.offset*437.93
        if (damaged) {
          batch.geometry.attributes.drive.setXYZW(batch.count,0,0,0,seed-Math.floor(seed))
        } else {
          const cycle=car.control ? (t+car.control.phase)%18:0
          const brake=cycle>8.4 && cycle<17.9 &&
            (car.n<10 || Math.abs(pose.s-car.corridor.start-car.hold)<pose.length*.29) ? 1:0
          const spin=pose.s*pose.heading/WHEEL_RADIUS[type]
          const speed=car.control ? Math.abs(queuePhase(car,t+.04)-pose.phase)*pose.length*25:Math.abs(car.velocity)
          batch.geometry.attributes.drive.setXYZW(batch.count,spin,brake,Math.min(1,speed*.42),seed-Math.floor(seed))
        }
      }
      batch.userData.bindCut?.(batch.count,id)
      batch.setMatrixAt(batch.count,frame.matrix)
      batch.setColorAt(batch.count,damaged ? CHARRED_COLOR : car.color)
      batch.count++
    }
  }
  let covered
  function ensureCovered() {
    if (!covered) {
      covered=buildShelteredRoutes(all,nextVehicleId)
      hydrateColors(covered)
    }
    return covered
  }
  const update = (t,camera,quality,flight,damageChunks) => {
    for (const batch of fleet) batch.count=0
    camera.updateWorldMatrix(true,false)
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const pos=camera.position
    closeRange=quality===2?24:quality===1?12:0
    const range=quality===0 ? 72 : quality===1 ? 119 : 168
    const hasRoadDamage=hasDamageInRange(damageChunks,DING_TRAM_ID_BASE,VEHICLE_ID_END)
    if (!hasRoadDamage) {
      if (wrecks.size) {
        if (Number.isFinite(lastTime)) for (const id of wrecks.keys()) respawns.set(id,t)
        wrecks.clear()
      }
    } else if (wrecks.size) {
      for (const id of wrecks.keys()) {
        if (chunkDamage(damageChunks,id)===0) {
          respawns.set(id,t)
          wrecks.delete(id)
        }
      }
    }
    lastTime=t
    for (const b of parked) {
      const id=b.chunkId
      const row=hasRoadDamage ? damageRow(damageChunks,id) : undefined
      const response=row?.[2] && reaction(chunkById(id),row[2])
      const isWrecked=(row?.[1]??0)>=b.hp
      let x=b.x, y=b.y, z=b.z, yaw=b.yaw, pitch=0, roll=0
      if (isWrecked) {
        let w=wrecks.get(id)
        if (!w) {
          const rollSign=Math.sign(response?.roll)||((id & 1) ? 1 : -1)
          const pitchSign=Math.sign(response?.pitch)||((id & 2) ? 1 : -1)
          w={x:b.x,y:b.y,z:b.z,yaw:b.yaw,pitch:pitchSign*WRECK_PITCH,roll:rollSign*WRECK_ROLL}
          wrecks.set(id,w)
        }
        const settle=row?.[3]==null ? 1 : Math.min(1,descent(.25,sinceHit(row,t))/.25)
        pitch=w.pitch*settle; roll=w.roll*settle
      } else if(response) {
        y-=response.sink
        roll+=response.list
        pitch+=response.trim
      }
      if ((x-pos.x)**2+(z-pos.z)**2+(pos.y-y)**2>range*range) continue
      sphere.center.set(x,y,z)
      if (!frustum.intersectsSphere(sphere)) continue
      frame.rotation.set(pitch,yaw,roll,'YXZ')
      frame.position.copy(sphere.center)
      const pRespawn=respawns.get(id)
      if(pRespawn!==undefined&&!isWrecked){
        const age=t-pRespawn
        if(age>=0.5||age<0){respawns.delete(id);frame.scale.setScalar(1)}
        else frame.scale.setScalar(Math.max(0.001,T.MathUtils.smoothstep(age,0,0.5)))
      }else frame.scale.setScalar(1)
      frame.updateMatrix()
      const batch=pos.distanceToSquared(sphere.center)<closeRange*closeRange*1.7 ? detailed[1]:buses
      if (batch.count>=batch.instanceMatrix.count) continue
      batch.geometry.attributes.drive?.setXYZW(batch.count,0,0,0,Math.abs(x%1))
      batch.userData.bindCut?.(batch.count,id)
      batch.setMatrixAt(batch.count,frame.matrix)
      batch.setColorAt(batch.count,isWrecked ? CHARRED_COLOR : b.color)
      batch.count++
    }
    // Submit nearby routes before the far side of a busy district. When a
    // batch fills up, important cars close to the player always win a slot.
    const flows=flight ? ensureCovered() : all
    const falls=roadFalls(damageChunks,flows,t)
    for (let pass=0;pass<2;pass++) for (const p of flows) {
      const near=pos.x+50>=p.left && pos.x-50<=p.right && pos.z+50>=p.top && pos.z-50<=p.bottom
      if (near!==(pass===0)) continue
      if (pos.x+range<p.left || pos.x-range>p.right || pos.z+range<p.top || pos.z-range>p.bottom) continue
      draw(p,t,pos,range,damageChunks,hasRoadDamage,falls)
    }
    for (const p of trams) {
      if (pos.x+range<p.left || pos.x-range>p.right || pos.z+range<p.top || pos.z-range>p.bottom) continue
      draw(p,t,pos,range,damageChunks,hasRoadDamage)
    }
    glow(pos,quality,fleet,frustum,sphere,damageChunks)
    for (let i=0;i<fleet.length;++i) {
      const batch=fleet[i]
      batch.visible=batch.count>0
      if (!batch.visible) continue
      syncAttr(batch.geometry.attributes.drive,batch.count)
      if (batch.userData?._wgInstStorage) uploadRange(batch.userData._wgInstStorage,batch.count*16)
      else uploadRange(batch.instanceMatrix,batch.count*16)
      if (batch.userData?._wgInstColorStorage) uploadRange(batch.userData._wgInstColorStorage,batch.count*3)
      else uploadRange(batch.instanceColor,batch.count*3)
    }
  }
  update.prepare = ensureCovered
  return update
}
