import assert from 'node:assert/strict'
import test from 'node:test'
import {eastCorridor} from './roads-east.mjs'
import {throughTraffic} from './roads-through.mjs'
import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {obstruction} from './map.mjs'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
function roadAt(x,z,end=0) {
  return streetNetwork(roadLines.filter(r=>{
    const pt=r.points.at(end)
    return r.elevated&&pt[0]===x&&pt[1]===z
  }))[0]
}
test('both eastern carriageways share the old profile and reach their landings',()=>{
  const [east,west,endEast,endWest]=eastCorridor()
  const same=(a,b)=>{for(const k of ['x','y','z','dx','dz'])near(a[k],b[k])}
  same(east.path[0],roadAt(730,-67.6,-1).path.at(-1))
  same(west.path.at(-1),roadAt(730,-64.5).path[0])
  same(endEast.path[0],east.path.at(-1))
  same(endWest.path.at(-1),west.path[0])
  assert.ok(east.length>200&&west.length>200)
  for(const r of [east,west]){
    for(let i=1;i<r.path.length;i++){
      const a=r.path[i-1],b=r.path[i]
      assert.ok(b.s>a.s&&Math.abs(b.y-a.y)<.2*(b.s-a.s))
    }
  }
})

test('traffic travels across the former cutoff without moving an existing car at launch',()=>{
  const extension=eastCorridor()
  const a=roadAt(728.2,-67.2,-1),b=roadAt(730,-64.5)
  for(const [r,shift] of [[a,0],[b,extension[1].length]]) {
    const corridor={start:1.68,length:r.length-3.36}
    const count=14
    const cars=Array.from({length:count},(_,i)=>({side:0,offset:(i+.5)/count,corridor,velocity:3.5}))
    const traffic={...r,cars,right:730,top:-70,bottom:-41}
    throughTraffic([traffic],extension)
    assert.ok(traffic.right>910&&traffic.cars.length>count)
    for(let i=0;i<count;i++){
      const c=traffic.cars[i]
      near(c.offset*c.corridor.length,cars[i].offset*corridor.length+shift)
      near(c.velocity,cars[i].velocity)
    }
    const {path}=traffic
    for(let i=1;i<path.length;i++)near(path[i].s-path[i-1].s,Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z))
  }
})

test('a shot across the flight boundary can strike the slab and pass beneath it',()=>{
  const air=freeAirspace()
  const shot=(y,area)=>obstruction({x:709,y,z:-72.5},{x:785,y,z:-72.5},0,[],area)
  near(shot(.6,air),1)
  near(shot(3,air),1)
  near(shot(2.7),1)
  near(709+76*shot(2.7,air),749.1269897273)
  const shafts=air.shells.filter(b=>b.x>730&&b.w===.31&&b.d===.31&&b.h===2.628)
  assert.equal(shafts.length,20)
  assert.ok(shafts.every(s=>s.base<=-3.6))
})

test('the offshore box girder and its transverse caps have a finite underside',()=>{
  const air=freeAirspace()
  const above=(x,z)=>1.8+1.2*obstruction({x,y:1.8,z},{x,y:3,z},0,[],air)
  near(above(742.2,-69.9),2.398)
  const caps=air.shells.filter(b=>b.x>730&&b.w===1.56&&b.d===.45)
  assert.equal(caps.length,20)
  for(const c of caps)near(above(c.x+.5*c.u,c.z+.5*c.v),2.218)
})
