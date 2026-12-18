import test from 'node:test'
import assert from 'node:assert/strict'
import {freeLimits,matchLimits,southLimit,southSlope,southFoot} from './flight-limits.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {move,displace} from './sim-flight.mjs'
import {floorAt,obstruction,nearby} from './map.mjs'
import {createMatch,step} from './sim.mjs'

const air=freeAirspace()
const near=(a,b,max=1e-6)=>assert.ok(Math.abs(a-b)<max,a+' vs '+b)
const pilot=(x,z,speed,yaw)=>({x,z,y:143,yaw,vx:speed*Math.sin(yaw),vz:-speed*Math.cos(yaw),vy:0,boost:100,dashing:speed>21})
const drive=(speed,yaw)=>({yaw,mz:speed<21?speed/21:1,boost:speed>21,pitch:0})
const south=x=>southLimit(x,air)

test('the summit bank is level at the joins and its bearing points to the nearest boundary',()=>{
  for(const x of [-616,-392,-288,-64]){
    near(south(x),Math.abs(x+340)<=52?510:440)
    near(southSlope(x,air),0)
    near(southLimit(x,matchLimits),440)
    near((south(x+.01)-south(x-.01))/.02,0)
  }
  for(const x of [-540,-483,-240,-140]){
    const m=southSlope(x,air)
    near((south(x+.01)-south(x-.01))/.02,m)
    const q=southFoot(x+20*m,south(x)-20,freeLimits)
    near(q,x,.001)
  }
})

test('steady approaches brake to a hold without lateral drift at creep, cruise and boost',()=>{
  for(const hz of [30,60,120])for(const speed of [1.4,21,70])for(const x of [-504,-340,-176]){
    const p=pilot(x,south(x)-(speed===70?55:speed===21?10:1),speed,Math.PI)
    const cmd=drive(speed,Math.PI)
    for(let i=0;i<3*hz;i++){
      const v=p.vz
      move(p,cmd,1/hz,true,[],air)
      assert.ok(p.vz>=0&&p.vz<=v+1e-7&&p.z<=south(x)+1e-8)
      assert.ok((v-p.vz)*hz<=120.001)
    }
    near(p.x,x)
    near(p.z,south(x))
    near(p.vz,0)
    assert.equal(p.dashing,false)
    move(p,drive(speed,0),1/hz,true,[],air)
    assert.ok(p.vz<0)
  }
})

test('a tangent boost follows either narrowing bank without a speed bonus or a hard stop',()=>{
  for(const hz of [30,60,120])for(const side of [-1,1]){
    const yaw=side*Math.PI/2,p=pilot(-340+side*15,510,70,yaw)
    for(let i=0;i<4*hz;i++){
      const {vx,vz}=p
      move(p,drive(70,yaw),1/hz,true,[],air)
      const speed=Math.hypot(p.vx,p.vz)
      assert.ok(speed>69.8&&speed<70.001)
      assert.ok(Math.hypot(p.vx-vx,p.vz-vz)*hz<120.001)
      assert.ok(p.z<=south(p.x)+1e-6&&p.vx*side>55)
    }
    assert.ok((p.x+340)*side>270)
    near(p.z,440,.01)
  }
})

test('knockback, saved profile and Circuit use the correct independent limits',()=>{
  const copy=JSON.parse(JSON.stringify(air))
  for(const a of [undefined,copy]){
    const s=createMatch('flight',.4)
    if(a)s.airspace=a
    const p=Object.assign(s.players[0],pilot(-340,433,70,Math.PI))
    for(let i=0;i<75;i++)step(s,[drive(70,Math.PI)],1/30)
    near(p.z,a?510:440)
    displace(p,-246,13,0,s.damageChunks,a)
    near(p.z,a?south(p.x):440)
    displace(p,0,-1200,0,s.damageChunks,a)
    near(p.z,-440)
  }
})

test('summit estate shells share the visual roof with feet, shots and local impact lookup',()=>{
  const roofs=air.shells.slice(air.peakStart).filter(b=> !b.peak && !b.peakHomes && b.z<=south(b.x))
  assert.ok(roofs.length>=12)
  for(const b of roofs){
    const {x,z,h}=b
    near(floorAt(x,z,0,[],Infinity,3.2,air),h)
    assert.ok(nearby(x,z,0,[],air).includes(b))
    near(obstruction({x,y:h+2,z},{x,y:h-1,z},0,[],air),2/3)
  }
})
