import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, PerspectiveCamera, Texture } from 'three'
import { bridgeAt } from './roads-bridges.mjs'
import { roadIndex } from './roads-index.mjs'
import { roadLines } from './roads-data.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { publicWays, tramDistance, tramRoutes } from './roads-rail.mjs'
import { tramStops } from './roads-transit.mjs'
import { lanePlanner } from './roads-lanes.mjs'
import { roadJunctions } from './roads-junctions.mjs'
import { roadLight } from './roads-lighting.mjs'
import { arteries } from './roads-arteries.mjs'
import { approach, queuePhase, stopPlan } from './roads-stops.mjs'
import { nearBuildings } from './skyline-collision.mjs'
import { roads } from './roads.mjs'

test('vehicle roads keep the berth clear and all raised lanes have flight collision',()=>{
  const network=streetNetwork(roadLines)
  let raised=0
  for (const {width,path,length,elevated} of network) {
    assert.ok(width>0 && length>0)
    let previous=-1
    for (const {x,z,y,s,ground,dx,dz} of path) {
      assert.ok(s>previous && Number.isFinite(x+z+y+dx+dz))
      assert.ok(Math.abs(x)>48+width/2 || Math.abs(z)>64+width/2)
      if (elevated && y-ground>.09) {
        // Another carriageway can be higher at a multilevel junction.
        assert.ok(bridgeAt(x,z)>=y-1e-5)
        raised++
      }
      previous=s
    }
  }
  assert.ok(raised>1000)
  assert.equal(bridgeAt(0,0),-Infinity)
})

test('pier placement excludes lower streets while flight lands on the highest deck',()=>{
  const lines=[
    {width:2,path:[{x:0,z:-4,y:0,ground:0},{x:0,z:4,y:0,ground:0}]},
    {width:2,path:[{x:-3,z:0,y:1,ground:0},{x:3,z:0,y:2,ground:0}]},
  ]
  const height=roadIndex(lines)
  assert.equal(height(0,0),1.5)
  assert.equal(height(0,0,.24,1),0)
  assert.equal(height(2,0,.24,1),-Infinity)
  assert.equal(height(1.08,2.5),-Infinity)
  assert.equal(height(1.08,2.5,.1),0)
  assert.equal(roadIndex(lines,true)(0,2),-Infinity)
})

test('camera-local traffic stays batched, moves with time and releases scene resources',()=>{
  const scene=new Scene(), camera=new PerspectiveCamera(46,16/9,.14,3500)
  camera.position.set(-48,5,242)
  camera.lookAt(-76,.5,221)
  const pavement=new Texture()
  let sourceReleased=false
  pavement.addEventListener('dispose',()=>{ sourceReleased=true })
  const system=roads(scene,pavement)
  const draws=scene.children[0].children
  assert.ok(draws.length<=10)
  const instances=draws.filter(m=>m.isInstancedMesh)
  assert.equal(instances.length,6)
  const tick=t=>system.update(t,1/60,camera,{night:.4,wet:.7})
  tick(1)
  const glow=draws.find(m=>m.geometry.isInstancedBufferGeometry)
  assert.ok(glow.visible && glow.geometry.instanceCount>0)
  assert.ok(glow.geometry.instanceCount<=glow.geometry.getAttribute('lightCentre').count)
  const initial=instances.map(m=>m.instanceMatrix.array.slice(0,m.count*16))
  tick(2)
  for (const [i,mesh] of instances.entries()) {
    assert.ok(mesh.count<=mesh.instanceMatrix.count)
    if (i>=3 && !mesh.count) continue
    assert.ok(mesh.count>0)
    const poses=mesh.instanceMatrix.array.slice(0,mesh.count*16)
    assert.ok(poses.every(Number.isFinite))
    assert.notDeepEqual(poses,initial[i])
  }
  // Regression views from the Wan Chai ramps, western split, Causeway
  // Bay turning lane and Hung Hom bend where end-to-end queues used to meet.
  for (const [x,z,t] of [[69.7,256,21],[-429,52,24],[403,292,30],[357,-333,14]]) {
    camera.position.set(x,12,z+5)
    camera.lookAt(x,0,z)
    tick(t)
    const seen=[]
    for (const m of instances) {
      const arr=m.instanceMatrix.array
      for (let i=0;i<m.count*16;i+=16) {
        const px=arr[i+12],py=arr[i+13],pz=arr[i+14]
        assert.equal(nearBuildings(px,pz,.16).length,0)
        for (const p of seen) {
          assert.ok(Math.abs(px-p.x)>.29 || Math.abs(py-p.y)>.39 || Math.abs(pz-p.z)>.29)
        }
        seen.push({x:px,y:py,z:pz})
      }
    }
    assert.ok(seen.length>0)
  }
  // A close Nathan Road pass activates saloons and buses. Low quality
  // keeps moving traffic and contact shading with no high-detail batches.
  // On this short Tsim Sha Tsui bend the old rear overhang crossed the
  // corner of a podium at the start of a newly reserved stretch.
  camera.position.set(76,3,-110)
  camera.lookAt(76,-1,-115)
  for (const t of [100,106,117.5,131.75]) {
    tick(t)
    for (const mesh of [instances[1],instances[4]]) {
      const poses=mesh.instanceMatrix.array
      for (let i=0;i<mesh.count*16;i+=16) {
        if (Math.hypot(poses[i+12]-76,poses[i+14]+114)>5) continue
        for (const end of [-1.146,1.146]) {
          const px=poses[i+12]+poses[i+8]*end,pz=poses[i+14]+poses[i+10]*end
          assert.equal(nearBuildings(px,pz,.243).length,0)
        }
      }
    }
  }
  camera.position.set(117.35,.48,-141)
  camera.lookAt(118.3,-.66,-144.4)
  tick(14)
  assert.ok(instances[3].count>8 && instances[4].count>0)
  const drive=instances[3].geometry.getAttribute('drive')
  assert.ok(drive.array.every(Number.isFinite))
  const angle=drive.getX(0)
  tick(14.5)
  assert.notEqual(drive.getX(0),angle)
  system.update(14.5,1/60,camera,{rain:1,windX:.6,windZ:3,wet:1})
  assert.equal(glow.geometry.drawRange.count,66)
  assert.equal(glow.material.uniforms.uRoadWind.value.y,3)
  system.setQuality(0)
  tick(14.5)
  assert.ok(instances[0].count>0 && glow.visible)
  assert.equal(glow.geometry.drawRange.count,18)
  system.update(14.5,1/60,camera,{night:0,wet:.2})
  assert.equal(glow.geometry.drawRange.count,6)
  assert.ok(instances.slice(3).every(m=>m.count===0))
  camera.position.set(0,120,0)
  camera.lookAt(0,220,0)
  system.setQuality(0)
  tick(3)
  assert.equal(glow.visible,false)
  assert.ok(instances.every(m=>m.count===0))
  system.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(sourceReleased,false)
  pavement.dispose()
})

test('island trams remain on continuous tracks and brake at each mapped stop',()=>{
  const routes=tramRoutes(publicWays())
  assert.equal(routes[0].stops.length+routes[1].stops.length,tramStops.length)
  for (const route of routes) {
    const {path,stops,legs,duration,length}=route
    assert.ok(length>1400 && stops.length>=25)
    for (let i=1;i<path.length;i++) {
      assert.ok(path[i].s>path[i-1].s && path[i].s-path[i-1].s<=32)
    }
    for (const {time,run,end} of legs) {
      const arrival=time+run
      assert.ok(tramDistance(route,arrival-1)<end)
      assert.equal(tramDistance(route,arrival+1),end)
      assert.ok(Math.abs(tramDistance(route,arrival+duration+1)-end)<1e-5)
    }
    assert.equal(tramDistance(route,0),0)
    assert.equal(tramDistance(route,duration),0)
  }
})

test('signalled traffic brakes smoothly, waits and advances full headways each cycle',()=>{
  const travel=t=>approach(t,9.5,2.25)
  for (const t of [1.6,8.4,10,18,19.6,26.4,28,36]) {
    assert.ok(Math.abs(travel(t)-travel(t-.00001))<1e-5)
    assert.ok(Math.abs(travel(t)-travel(t+.00001))<1e-5)
  }
  assert.equal(travel(10),travel(17.99))
  assert.equal(travel(18)%1,0)
  assert.ok(travel(19)>travel(18))
})

test('the lane planner reserves crossing traffic but allows an elevated road above it',()=>{
  const reserve=lanePlanner([])
  function straight(x,z,dx,dz,y) {
    return {path:[{x,z,y,s:0,dx:0,dz:0},{x:x+dx,z:z+dz,y,s:30,dx:0,dz:0}]}
  }
  assert.ok(reserve(straight(-15,0,30,0,0),0))
  assert.equal(reserve(straight(0,-15,0,30,0),0),null)
  assert.ok(reserve(straight(0,-15,0,30,2),0))
  assert.equal(reserve(straight(-15,.26,30,0,0),0),null)
  const short=straight(-15,0,30.8,0,0)
  short.path[1].s=30.8
  const corridor=lanePlanner([])(short,0)
  assert.ok(corridor.length>28 && corridor.clearance<1.18)
})

test('the shoulder tapers at width changes without adding a cross-street wedge',()=>{
  const make=(a,b,width)=>({points:[a,b],speed:2,width,layer:0,elevated:false})
  const network=streetNetwork([
    make([-10,0],[0,0],2),make([0,0],[10,0],1),make([0,0],[0,10],1)
  ])
  const joints=roadJunctions(network)
  assert.ok(joints.crossing({x:0,z:0}))
  const shoulders=[]
  joints.shoulders((...face)=>shoulders.push(face))
  assert.equal(shoulders.length,2)
  for (const [ax,az,bx,bz,cx,cz] of shoulders) {
    assert.equal(ax,0)
    assert.equal(bx,0)
    assert.ok(cx>0)
    assert.equal(Math.abs(az),1)
    assert.equal(Math.abs(bz),.5)
    assert.equal(bz,cz)
  }
})

test('linked arterials preserve every alignment and project all surveyed crossings',()=>{
  const network=streetNetwork(roadLines)
  const {controllers,crossings,rails}=stopPlan(network,[])
  const joined=arteries(network,controllers)
  const total=rows=>rows.reduce((d,row)=>d+row.length,0)
  assert.ok(joined.length<network.length)
  assert.ok(Math.abs(total(joined)-total(network))<1e-7)
  const nathan=joined.find(r=>r.path.some(p=>p.x===118.7 && p.z===-101.9) &&
    r.path.some(p=>p.x===107.9 && p.z===-270.1))
  assert.ok(nathan && nathan.length>168)
  assert.ok(rails.length>150)
  for (const {road,s,half} of rails) {
    const sites=crossings.get(road)??[]
    assert.ok(sites.every(m=>Math.abs(road.length-s-Math.abs(m))>half+.55))
  }
  const systemScene=new Scene()
  const system=roads(systemScene)
  const mesh=systemScene.children[0].children.find(m=>m.geometry.attributes.crossing)
  const marks=mesh.geometry.attributes.crossing.array
  const observed=new Set(marks)
  const sites=[...crossings.values()].flat()
  assert.ok(sites.length>500 && sites.some(x=>x<0) && sites.some(x=>x>0))
  for (const site of sites) assert.ok(observed.has(Math.fround(site)))
  system.dispose()
})

test('a stopped queue allows upstream movement without vehicle overlap or sudden jumps',()=>{
  const n=46,spacing=3.35,length=n*spacing
  const cars=Array.from({length:n},(_,i)=>({
    n,corridor:{length},hold:length*.3,offset:.3+i/n,control:{phase:0,direction:1},velocity:1.83
  }))
  for(let t=0;t<56;t+=.125) {
    for(let i=0;i<n;i++) {
      const a=queuePhase(cars[i],t)
      const b=queuePhase(cars[(i+1)%n],t)+(i===n-1?1:0)
      assert.ok((b-a)*length>2.74)
      const next=queuePhase(cars[i],t+.125)
      assert.ok(next>=a-1e-9 && (next-a)*length<.41)
    }
  }
  assert.equal(queuePhase(cars[n-5],11),queuePhase(cars[n-5],17))
  assert.ok(queuePhase(cars[20],17)>queuePhase(cars[20],11))
})

test('sign lookup activates on demand and never disposes a shared atlas or irradiance map',()=>{
  const quality={value:1},setting={value:1}
  const lighting=roadLight(setting,setting,quality)
  const scene=new Scene(),u=lighting.uniforms
  const texture=new Texture(),atlas=new Texture()
  let released=0
  for (const tex of [texture,atlas]) tex.addEventListener('dispose',()=>{released++})
  lighting.update(scene,0,{})
  assert.equal(u.uRoadShops.value,0)
  const sign={x:0,y:-1,z:0,nx:.8,nz:.6,reach:1,lift:1,height:1,seed:.1,w:1,style:5,projecting:true}
  scene.userData.neonMap={texture,atlas,stores:[sign],rect:[-360,-360,720,720],revision:0}
  lighting.update(scene,1,{})
  assert.equal(u.uRoadShops.value,1)
  assert.equal(u.uSignIndex.value,null)
  quality.value=2
  lighting.update(scene,1,{})
  assert.ok(u.uSignIndex.value.image.data.includes(1))
  assert.ok(u.uSignPlanes.value.image.data.every(Number.isFinite))
  const poses=u.uSignPlanes.value,initial=poses.version
  const index=u.uSignIndex.value
  assert.equal(poses.image.data[10],0)
  sign.dark=true
  scene.userData.neonMap.revision++
  lighting.update(scene,1.25,{})
  assert.ok(poses.image.data[10]<-900)
  assert.equal(poses.version,initial+1)
  lighting.update(scene,1.5,{})
  assert.equal(poses.version,initial+1)
  sign.dark=false
  scene.userData.neonMap.revision++
  lighting.update(scene,1.75,{})
  assert.equal(poses.image.data[10],0)
  assert.equal(poses.version,initial+2)
  assert.equal(index,u.uSignIndex.value)
  for (const lookup of [u.uSignIndex.value,u.uSignPlanes.value]) {
    lookup.addEventListener('dispose',()=>{released++})
  }
  delete scene.userData.neonMap
  lighting.update(scene,2,{})
  assert.equal(u.uSignIndex.value,null)
  assert.equal(u.uRoadShops.value,0)
  lighting.dispose()
  assert.equal(released,2)
  texture.dispose()
  atlas.dispose()
})
