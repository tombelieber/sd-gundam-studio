import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera} from 'three'
import {move,displace,separate} from './sim-flight.mjs'
import {clashBounds as bounds,clashSite as site} from './clash-site.mjs'
import {computeFlightWarningRect,flightWarning} from './flight-warning.mjs'

const pilot = patch => ({
  x:site.x, y:site.top-6, z:site.z, vx:0, vy:0, vz:0,
  hp:420, boost:100, yaw:0, pitch:0, dashing:false, ...patch
})
const near = (v,w) => assert.ok(Math.abs(v-w)<1e-6, v+' ≠ '+w)
function inside(p) {
  assert.ok(p.x>=bounds.west && p.x<=bounds.x)
  assert.ok(p.z>=bounds.north && p.z<=bounds.z)
  assert.ok(p.y<=bounds.y)
}

test('offset walls brake, hold and allow immediate escape at server and display rates',()=>{
  for (const hz of [30,60,144]) for (const sign of [-1,1]) {
    const p=pilot()
    const east=sign>0 ? bounds.x : bounds.west
    const north=sign>0 ? bounds.north : bounds.z
    for (let i=0;i<hz*4;i++) {
      move(p,{mx:sign,boost:true},1/hz,false,[],bounds)
      inside(p)
      near(p.z,site.z)
      if(i===Math.floor(hz*.6))near(p.vx,sign*70)
    }
    near(p.x,east)
    near(p.vx,0)
    assert.equal(p.dashing,false)
    move(p,{mx:sign,mz:sign,boost:true},1/hz,false,[],bounds)
    near(p.vx,0)
    near(p.vz,-sign*120/hz)
    for(let i=0;i<hz*4;i++){
      move(p,{mx:sign,mz:sign,jump:true,boost:true},1/hz,false,[],bounds)
      inside(p)
    }
    near(p.x,east)
    near(p.z,north)
    near(p.y,bounds.y)
    near(Math.hypot(p.vx,p.vy,p.vz),0)
    assert.equal(p.dashing,false)
    move(p,{mx:-sign,mz:-sign,dive:true,boost:true},1/hz,false,[],bounds)
    near(p.vx,-sign*120/hz)
    near(p.vz,sign*120/hz)
    assert.ok(p.y<bounds.y)
  }
})

test('knockback and contact separation cannot push a pilot through a corner',()=>{
  for (const sign of [-1,1]) {
    const a=pilot({vx:-15,vy:5,vz:12})
    displace(a,sign*150,sign*150,40,[],bounds)
    near(a.x,sign>0?bounds.x:bounds.west)
    near(a.z,sign>0?bounds.z:bounds.north)
    near(a.y,bounds.y)
    assert.deepEqual([a.vx,a.vy,a.vz],[-15,5,12])
    const b=pilot({x:a.x-sign*.1,z:a.z-sign*.1,y:a.y})
    separate([a,b],[],bounds)
    inside(a)
    inside(b)
    assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>.2)
  }
})

function warning(patch,zh=false,w=1280,h=720,minY=0) {
  const p=pilot({y:site.y,...patch})
  const camera=new PerspectiveCamera(60,w/h,.1,1000)
  camera.position.set(p.x,p.y,p.z)
  camera.rotation.y=-p.yaw
  camera.updateMatrixWorld()
  const text=[],angles=[]
  const g=new Proxy({
    rotate:a=>angles.push(a),
    fillText:s=>text.push(s)
  },{get:(obj,key)=>obj[key]??(()=>{})})
  flightWarning(g,w,h,p,camera,bounds,zh,minY)
  return {text,angles}
}

test('a clear midfield, inward bearings, ceiling distance and no warning on KO',()=>{
  assert.deepEqual(warning({vx:70}).text,[])
  assert.deepEqual(warning({hp:0,x:bounds.x}).text,[])
  const west=warning({x:bounds.west+3,vx:-12},true)
  assert.deepEqual(west.text,['返回空域','15 m'])
  near(west.angles[0],Math.PI/2)
  near(warning({x:bounds.x-3,vx:12}).angles[0],-Math.PI/2)
  near(Math.abs(warning({z:bounds.north+3,vz:-12}).angles[0]),Math.PI)
  near(warning({z:bounds.z-3,vz:12}).angles[0],0)
  near(warning({z:bounds.z-3,vz:12,yaw:1}).angles[0],-1)
  assert.deepEqual(warning({y:bounds.y-4,vy:8}).text,['DESCEND','20 m'])
})

test('short touch screens retain an inward arrow and distance beside the sight',()=>{
  const p={x:bounds.west+3,vx:-24}
  assert.deepEqual(warning(p,true,320,568,238).text,['返回空域','15 m'])
  const compact=warning(p,true,320,480,238)
  assert.deepEqual(compact.text,['15 m'])
  near(compact.angles[0],Math.PI/2)
})

test('flightWarning returns exact active bounding rect matching computeFlightWarningRect and null when inactive',()=>{
  const g=new Proxy({},{get:()=>()=>{}})
  const cam=new PerspectiveCamera(60,402/874,.1,1000)
  cam.position.set(site.x,bounds.y-2.2,site.z)
  cam.updateMatrixWorld()
  const activeP=pilot({y:bounds.y-2.2,vy:4})
  const drawn=flightWarning(g,402,874,activeP,cam,bounds,false,238)
  const expected=computeFlightWarningRect(402,874,activeP,bounds,238)
  assert.ok(drawn&&expected)
  assert.equal(drawn.left,expected.left)
  assert.equal(drawn.top,expected.top)
  assert.equal(drawn.right,expected.right)
  assert.equal(drawn.bottom,expected.bottom)
  assert.equal(drawn.compact,false)
  assert.equal(drawn.caption,'DESCEND')
  assert.equal(drawn.meters,11)

  const compactRect=flightWarning(g,320,480,pilot({x:bounds.west+3,vx:-24}),cam,bounds,true,238)
  assert.equal(compactRect.compact,true)
  assert.equal(compactRect.width,70)
  assert.equal(compactRect.height,24)

  assert.equal(flightWarning(g,402,874,pilot({y:site.y}),cam,bounds,false,0),null)
  assert.equal(flightWarning(g,402,874,pilot({hp:0,y:bounds.y}),cam,bounds,false,0),null)
})
