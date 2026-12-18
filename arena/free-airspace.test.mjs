import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { createMatch, join, step } from './sim.mjs'
import { displace, move } from './sim-flight.mjs'
import { center, impact } from './sim-aim.mjs'
import { floorAt, obstruction } from './map.mjs'
import { applyDamage, firstStructure } from './destruction.mjs'
import { chase } from './chase.mjs'
import { freeAirspace } from './free-airspace.mjs'

const boost={mz:1,boost:true,weapon:2,yaw:Math.PI/2,pitch:0}
const east=(state,x=545)=>Object.assign(state.players[0],{x,y:105,z:45,vx:70,yaw:boost.yaw})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)

test('only untimed free flight crosses the old limit, including after damage, restore and role selection',()=>{
  let state=createMatch('flight',.4)
  state.airspace=freeAirspace()
  const old=state.damageChunks
  const hit=firstStructure({x:32,y:1.6,z:13},{x:32,y:1.6,z:-1},old)
  applyDamage(state,hit.id,2)
  assert.notEqual(state.damageChunks,old)
  state=JSON.parse(JSON.stringify(state))
  for(const role of [0,1,2]) {
    join(state,0,role)
    const p=east(state)
    step(state,[boost],.5)
    near(p.x,580)
    displace(p,45,0,0,state.damageChunks,state.airspace)
    near(p.x,625)
    displace(p,115,0,0,state.damageChunks,state.airspace)
    near(p.x,710)
  }
  for(const mode of ['flight',undefined,'relay']) {
    const s=createMatch(mode,.4),p=east(s)
    step(s,s.players.map(()=>boost),.5)
    near(p.x,560)
    near(p.vx,0)
    assert.equal(s.airspace,undefined)
  }
})

test('the edge brakes smoothly, holds without oscillation and preserves tangential and inward thrust',()=>{
  const space=freeAirspace()
  for(const hz of [30,60,90,120]) for(const sign of [-1,1]) {
    const p=east(createMatch('flight'),580*sign)
    p.vx=70*sign
    const input={...boost,yaw:boost.yaw*sign}
    for(let i=0;i<hz*4;i++) {
      const v=p.vx*sign
      move(p,input,1/hz,true,[],space)
      assert.ok(p.vx*sign>=0 && p.vx*sign<=v+1e-7 && p.x*sign<=710)
      assert.ok((v-p.vx*sign)*hz<=120.001)
    }
    near(p.x,710*sign)
    near(p.vx,0)
    assert.equal(p.dashing,false)
    move(p,{...input,yaw:0},1/hz,true,[],space)
    near(p.vz,-120/hz)
    move(p,{...input,yaw:-input.yaw},1/hz,true,[],space)
    near(p.vx*sign,-120/hz)
    Object.assign(p,{x:710*sign,z:440,y:155,vx:0,vy:0,vz:0})
    move(p,{...input,yaw:2.4*sign,pitch:.63},1/hz,true,[],space)
    near(p.x,710*sign)
    near(p.y,155)
    near(p.z,440)
    near(Math.hypot(p.vx,p.vy,p.vz),0)
  }
})

test('measured estates stop the pilot, chase boom and rifle ray at the same rotated facade',()=>{
  const s=createMatch('flight')
  const air=s.airspace=freeAirspace()
  const b=air.shells.find(q=>q.x===669&&q.z===38)
  const gap=b.w*.5+2
  const p=Object.assign(s.players[0],{x:b.x+b.u*gap,y:b.h-2.1,z:b.z+b.v*gap,yaw:Math.atan2(-b.u,b.v)})
  const at=impact(p,12,[],air)
  near(Math.hypot(at.x-p.x,at.z-p.z),2)
  near(floorAt(b.x,b.z,0,[],b.h,3.2,air),b.h)
  assert.ok(floorAt(b.x,b.z)<b.h)
  const camera=new PerspectiveCamera(54,1.6,.14,3500)
  const c=chase(camera)
  c.update(p,{yaw:p.yaw+Math.PI,pitch:0},1/60,[],0,s)
  near(obstruction(center(p),camera.position,0,[],air),1)
  assert.ok(camera.position.distanceTo(center(p))<4)
  displace(p,-b.u*5,-b.v*5,0,[],air)
  assert.ok((p.x-b.x)*b.u+(p.z-b.z)*b.v >= b.w*.5+.92)
})
