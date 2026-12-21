import assert from 'node:assert/strict'
import test from 'node:test'
import { firstStaticProp, fixtureDamage, staticPropById } from './static-props.mjs'
import { bridgeAt, bridgeSpans } from './roads-bridges.mjs'
import { fortressRoads } from './roads-shelter.mjs'
import { chunkById, chunkDamage, firstStructure } from './destruction.mjs'
import { freeAirspace } from './free-airspace.mjs'
import { gridOf, gridForId } from './chunk-layout.mjs'
import { blocked, ceilingAt, floorAt, obstruction } from './map.mjs'
import { bodyBetween, contact, resolveStructures, surfaceContact } from './sim-structures.mjs'
import { tramBody, tramMotion } from './tram-motion.mjs'
import { channels } from './impact-channel.mjs'
import { sectionLost, reaction, descent } from './impact-support.mjs'
import { roadFalls, fallingPose } from './impact-traffic.mjs'
import { firstDynamic } from './dynamic-destructibles.mjs'
import { getHeadlessTraffic, PARKED_BUSES } from './road-vehicle-layout.mjs'
import { lanes } from './boats-routes.mjs'
import { seaLevel } from './water-height.mjs'
import { createMatch, join, step } from './sim.mjs'
import { prepareWeapon, updateWeapon } from './sim-combat.mjs'
import { stepProjectiles } from './sim-projectiles.mjs'
import { damageChanges, damageBytes } from './network-damage.mjs'
import { encodeBinaryFrame, decodeBinaryFrame } from './network-wire.mjs'
import { decodeOpenWorldFrame } from './network-binary-ow.mjs'
import { createInterestManager } from './world-interest.mjs'

const flight=freeAirspace()
const room=(time=4)=>({time,events:[],players:[],airspace:flight,damageChunks:[]})
function shoot(s,w,from,to) {
  const queue=[]
  const at=contact(s,queue,{id:0,team:0},w,from,to)
  s.events.length=0
  resolveStructures(s,queue)
  if (at) assert.deepEqual(at,{x:queue[0].hit.x,y:queue[0].hit.y,z:queue[0].hit.z})
  return queue[0]?.hit
}
const close=(x,y,tolerance=.0001)=>assert.ok(Math.abs(x-y)<tolerance,`${x} vs ${y}`)

test('equipment loses its deck mounting, hitbox and night light until the bearing is restored',()=>{
  const lamp=staticPropById(211418), rows=[[200910,180]]
  const {x,y,z}=lamp
  const ray=damage=>firstStaticProp({x,y:y+1.5,z},{x,y:y-.2,z},damage)?.id
  assert.equal(ray([]),lamp.id)
  const mounts=fixtureDamage(rows)
  assert.ok(mounts.gone.has(lamp.id))
  assert.deepEqual(mounts.byDeck.get(200910),[lamp])
  assert.equal(fixtureDamage([...rows,[lamp.id,lamp.hp]]).byDeck.size,0)
  assert.deepEqual(mounts.display,[...rows,[lamp.id,lamp.hp]])
  assert.equal(ray(rows),undefined)
  assert.deepEqual(rows,[[200910,180]])
  assert.equal(ray([]),lamp.id)
})

test('a severed offshore column drops only the unsupported span and clears its survey proxy',()=>{
  const s=room(10)
  const posts=[]
  for(let id=203000;id<209000;id++) {
    const pier=staticPropById(id)
    if(!pier) continue
    assert.ok(pier.joints.length && pier.joints.every(j=>j.posts.includes(id) && chunkById(j.deck)?.segments))
    posts.push(pier)
  }
  assert.equal(posts.length,713)
  const {x,y,z}=staticPropById(208063)
  const a={x,y,z:z-1.2},b={x,y,z:z+.48}
  assert.equal(blocked(a,b,0,[],flight),true)
  assert.equal(shoot(s,7,a,b).id,208063)
  assert.equal(blocked(a,b,0,s.damageChunks,flight),false)
  assert.equal(shoot(s,7,a,b),undefined)
  assert.equal(chunkDamage(s.damageChunks,200469),180)
  assert.equal(s.damageChunks[0][3],1000)
  assert.equal(chunkDamage(s.damageChunks,200995),0,'shared cap can cantilever')
  const p=staticPropById(207146)
  assert.equal(shoot(s,7,{x:p.x,y:p.y,z:p.z-1.2},{x:p.x,y:p.y,z:p.z+.48}).id,p.id)
  assert.equal(chunkDamage(s.damageChunks,200995),180)
  assert.deepEqual(s.damageChunks.map(r=>r[0]),s.damageChunks.map(r=>r[0]).sort((a,b)=>a-b))
})

test('solo repair waits for the last impact and never closes a bridge around a pilot',()=>{
  const s=createMatch('flight',.41)
  const {x,y,z}=staticPropById(200910)
  s.damageChunks=[[200910,25]]
  step(s,[],.02)
  s.time+=59
  s.damageChunks=[[200910,180]]
  step(s,[],.02)
  s.time+=2
  step(s,[],.02)
  assert.equal(chunkDamage(s.damageChunks,200910),180)
  s.time+=59
  Object.assign(s.players[0],{x,y:y-1.2,z})
  step(s,[],.02)
  assert.equal(chunkDamage(s.damageChunks,200910),180)
  s.players[0].y+=10
  step(s,[],.02)
  assert.equal(s.damageChunks.length,0)
})

test('equal damage at the IFC base leaves distinct bearings under rail fire and a wide beam',()=>{
  function blast(weapon,n) {
    const s=room()
    for (const x of [-151,-151,-146]) {
      for (let k=0;k<n;k++) shoot(s,weapon,{x,y:10.8,z:113},{x,y:10.8,z:161})
    }
    for (const id of [59,60,61]) {
      const c=chunkById(id)
      assert.equal(chunkDamage(s.damageChunks,id),c.hp)
      assert.equal(sectionLost(c,s.damageChunks.find(r=>r[0]===id)[2]),weapon===8)
    }
    return s
  }
  const narrow=blast(7,2), wide=blast(8,1)
  const shot=[{x:-151,y:10.8,z:113},{x:-151,y:10.8,z:139}]
  assert.equal(firstStructure(...shot,narrow.damageChunks),null)
  assert.ok(firstStructure(...shot,narrow.damageChunks,.92)===null)
  assert.ok(floorAt(-151,125,.92,narrow.damageChunks,9.2)>10.8,'a pilot is taller than the rail bore')
  assert.equal(narrow.damageChunks.length,3)
  assert.ok(wide.damageChunks.length>32)
  assert.ok(wide.events.some(e=>!e.amount && e.y>73))
  assert.ok(wide.events.length<=32)
})

test('a hole opens at the real surface of a sloped deck and severs only a narrow span',()=>{
  const miss={x:-385.75,y:24,z:206.25}
  assert.equal(firstStaticProp(miss,{...miss,y:19},[]),null,'inside the box but off the bend')
  for (const c of [bridgeSpans[6],bridgeSpans[910]]) {
    const d=c.segments[Math.floor(c.segments.length/2)]
    const x=d.x+d.dx*.5, z=d.z+d.dz*.5, y=d.y+d.dy*.5
    const s=room(), a={x,y:y+2,z}, b={x,y:y-.7,z}
    const one=shoot(s,2,a,b)
    close(one.y,y)
    assert.equal(one.id,c.id)
    assert.equal(s.damageChunks[0][1],25)
    const two=shoot(s,2,a,b)
    assert.equal(two.id,c.id)
    assert.ok(two.y<one.y-.01 && two.y>one.y-.2)
    assert.equal(blocked(a,b,0,s.damageChunks,flight),false)
    assert.equal(shoot(s,2,a,b),undefined)
    assert.equal(s.damageChunks[0][1],d.r<.5 ? c.hp : 50)
    assert.ok(bridgeAt(x,z,0,null,s.damageChunks)<y-.1)
    if (d.r>.5) {
      close(bridgeAt(x,z,.65,null,s.damageChunks),y)
      close(bridgeAt(x+d.dz*.68*Math.sqrt(d.inv),z-d.dx*.68*Math.sqrt(d.inv),0,null,s.damageChunks),y)
    }
  }
})

test('the survey, ceiling, shots and wheels share the viaduct gap at North Point and in the eastern extension',()=>{
  for(const xz of [[606.57855,-44.08417],[742.2,-69.9]]) {
    const [x,z]=xz, s=room()
    const a={x,y:3.8,z},b={x,y:1.9,z}
    close(floorAt(x,z,0,[],3,3.2,flight),2.798)
    const h=shoot(s,2,a,b)
    assert.equal(h.kind,'bridge')
    assert.equal(shoot(s,2,a,b).id,h.id)
    assert.equal(obstruction(a,b,0,s.damageChunks,flight),1)
    assert.equal(obstruction(b,a,0,s.damageChunks,flight),1)
    assert.ok(floorAt(x,z,0,s.damageChunks,3,3.2,flight)<1.9)
    assert.ok(ceilingAt(x,z,0,s.damageChunks,-1.1,flight)>3)
    assert.equal(s.damageChunks.length,1)
  }
  const ramp=fortressRoads().open[16],s=room()
  const from={...ramp,y:ramp.y+.85},to={...ramp,y:ramp.y-.55}
  const hit=shoot(s,2,from,to)
  assert.equal(hit.kind,'bridge')
  close(hit.y,ramp.y)
  assert.equal(shoot(s,2,from,to).id,hit.id)
})

test('a falling car can be hit at the same location by a late joiner, independently of camera and frame rate',()=>{
  const s=createMatch('shared-flight',.1,4)
  join(s,0,0,'A')
  s.time=10
  const a={x:606.5785493657733,y:7.798,z:-44.0841657445}
  assert.equal(shoot(s,4,a,{...a,y:-.2}).id,201165)
  assert.equal(s.damageChunks[0][3],1000)
  const update=damageChanges(s.damageChunks,[],true)
  assert.equal(damageBytes(update),18)
  assert.deepEqual(decodeBinaryFrame(encodeBinaryFrame(s,0,update),[]).damageChunks,s.damageChunks)
  const mgr=createInterestManager(s.players.length)
  mgr.prepare(s)
  const rows=decodeOpenWorldFrame(mgr.buildFrame(mgr.createView(),0,s),[],null).damageChunks
  assert.deepEqual(rows,s.damageChunks)
  const routes=getHeadlessTraffic().flightRoutes
  const hit=roadFalls(s.damageChunks,routes,10).get(102596)
  const late=roadFalls(rows,routes,10.42).get(102596)
  assert.deepEqual(hit,late)
  const distant=[[200002,20],[200005,10],[200048,60],...rows]
  assert.deepEqual(roadFalls(distant,routes,10.42).get(102596),hit)
  const adjacent=[...distant,[201166,12]]
  assert.deepEqual(roadFalls(adjacent,routes,10.42).get(102596),hit)
  assert.deepEqual(roadFalls(rows.slice(),routes,12).get(102596),hit)
  const p={}
  assert.equal(fallingPose(hit,9.9,p),false)
  assert.ok(fallingPose(late,10.42,p))
  close(p.y,2.798-descent(5.798,.42))
  assert.ok(p.pitch>0 && p.roll<0)
  assert.equal(firstDynamic({...p,y:p.y+1},{...p,y:p.y-.4},10.42,rows,flight).id,102596)
  assert.ok(fallingPose(late,10.82,p) && p.y<seaLevel)
  assert.equal(firstDynamic({...p,y:p.y+1},{...p,y:p.y-.4},12.5,rows,flight)?.id===102596,false)
  const restored=[[201165,180,rows[0][2],-1001]]
  const afterWake=roadFalls(restored,routes,12)
  assert.ok([...afterWake.values()].some(f=>Number.isFinite(f.t0) && f.t0>12),'future traffic encounters restored gaps')
  const frozen=[[102510,chunkById(102510).hp,rows[0][2],900],...rows]
  assert.ok(!roadFalls(frozen,routes,12).has(102510),'wrecked traffic cannot drive into a later gap')
  assert.equal(roadFalls([],routes,10.82),undefined)
})

test('locking an enemy cannot skip a bus, then a follow-up ray fits through the same hole',()=>{
  const s=createMatch('shared-flight',.1,4)
  join(s,0,0,'A')
  join(s,1,1,'B')
  const [p,q]=s.players,b=PARKED_BUSES[0]
  const side=d=>({x:b.x+d*Math.cos(b.yaw),z:b.z-d*Math.sin(b.yaw),y:b.y+.51-1.6,
    yaw:Math.PI*1.5-b.yaw,pitch:0,invuln:0})
  Object.assign(p,side(2),{team:0})
  Object.assign(q,side(-2),{team:1})
  const input={fire:true,lock:true,weapon:2}
  for(const pass of [false,true]) {
    const hits=[],impacts=[]
    prepareWeapon(s,p,input,.30,hits,impacts)
    updateWeapon(s,p,input,hits,impacts)
    stepProjectiles(s,1/30,hits,impacts)
    assert.equal(p.target,q.id)
    assert.equal(impacts[0]?.hit.id,pass?undefined:b.chunkId)
    assert.equal(hits[0]?.q,pass?q:undefined)
    resolveStructures(s,impacts)
  }
})

test('the combat path reaches the Peak Tram above lowland traffic, including repeat fire through the same window',()=>{
  const s=room(77)
  const p=tramBody(0,tramMotion(s.time,0).s,1)
  const point=d=>({x:p.x+p.rx*d,y:p.y+.36,z:p.z+p.rz*d})
  const a=point(1.2),b=point(-1.2)
  assert.ok(a.y>65)
  assert.equal(bodyBetween(s,a,b)?.id,101001)
  assert.equal(shoot(s,2,a,b)?.id,101001)
  assert.equal(bodyBetween(s,a,b),null)
  assert.equal(shoot(s,2,a,b),undefined)
  assert.equal(s.damageChunks.length,1)
  assert.equal(s.damageChunks[0][1],25)
})

test('a hillside streetlight is hittable up to its own top and misses just above the fixture',()=>{
  const lamp=staticPropById(210097),s=room()
  const point=(offset,z)=>({x:lamp.x,y:lamp.y+lamp.h*.5+offset,z:lamp.z+z})
  assert.ok(point(-.16,0).y>40)
  assert.equal(bodyBetween(s,point(.05,-1),point(.05,1)),null)
  assert.equal(shoot(s,7,point(-.16,-1),point(-.16,1))?.id,lamp.id)
})

test('a bus retains a local perforation and a ferry lists only if pierced near the waterline',()=>{
  const b=PARKED_BUSES[0],s=room()
  const side=(d,h)=>({x:b.x+Math.cos(b.yaw)*d,y:b.y+h,z:b.z-Math.sin(b.yaw)*d})
  assert.equal(shoot(s,2,side(1.37,.51),side(-1.37,.51)).id,b.chunkId)
  assert.equal(shoot(s,2,side(1.37,.51),side(-1.37,.51)),undefined)
  assert.equal(shoot(s,2,side(1.37,.84),side(-1.37,.84)).id,b.chunkId)
  const p={}
  lanes[0].sample(4,p)
  function blast(h,sign) {
    const s=room()
    const point=d=>({x:p.x+p.dz*d*sign,y:seaLevel+h,z:p.z-p.dx*d*sign})
    const hit=shoot(s,2,point(3),point(-3))
    assert.equal(hit.id,100000)
    const c=chunkById(hit.id),l=s.damageChunks[0][2]
    assert.ok(channels(c,l)[0].through)
    return reaction(c,l)
  }
  const top=blast(1.45,1),port=blast(.11,-1),starboard=blast(.11,1)
  assert.equal(top.flood,0)
  assert.ok(port.flood>0 && starboard.sink>0)
  close(port.list,-starboard.list)
  assert.ok(port.list>0)
})

test('a fifth dispersed hit does not reseal four clean firing lines through a moving hull',()=>{
  const s=room(),p={}
  lanes[0].sample(s.time,p)
  const at=(d,r)=>({x:p.x+p.dx*r+p.dz*d,y:seaLevel+1.33,z:p.z+p.dz*r-p.dx*d})
  const holes=[-2.6,-1.3,0,1.3]
  for(const r of [...holes,2.6]) assert.equal(shoot(s,9,at(3,r),at(-3,r)).id,100000)
  assert.equal(s.damageChunks[0][1],90)
  assert.equal(s.damageChunks[0][2].length,4)
  for(const r of holes) assert.equal(firstDynamic(at(3,r),at(-3,r),s.time,s.damageChunks,flight),null)
  assert.equal(firstDynamic(at(3,.65),at(-3,.65),s.time,s.damageChunks,flight).id,100000)
})

test('every surveyed outer shell is registered once or owned by a deck, including rotated housing',()=>{
  const unique=new Map()
  for (const b of flight.shells) {
    if (b.deck) {assert.equal(gridOf(b),undefined);continue}
    const g=gridOf(b)
    assert.ok(g.base>=400000 && g.end-g.base<=256 && g.end<=0x7fffffff)
    assert.equal(gridForId(g.end-1),g)
    if (unique.has(g.base)) assert.deepEqual(b,unique.get(g.base))
    unique.set(g.base,b)
  }
  assert.ok(unique.size>=516)
  const b=flight.shells.find(q=>q.x===669&&q.z===38)
  const at=k=>({x:b.x+k*b.u,z:b.z+k*b.v,y:b.h-2.1})
  const from=at(b.w/2+2), to=at(-b.w/2-2), s=room()
  const hit=shoot(s,7,from,to)
  assert.equal(hit.id,gridOf(b).base)
  close(hit.z,at(b.w/2).z)
  assert.equal(blocked(from,at(-b.w/2-1),0,s.damageChunks,flight),false)
  assert.equal(surfaceContact(s,from,to).id,27095,'the building across the street still stops the shot')
  assert.equal(blocked(from,to,0,[],flight),true)
  const later=freeAirspace().shells.find(q=>q.x===669&&q.z===38)
  assert.equal(gridOf(later).base,hit.id)
})
