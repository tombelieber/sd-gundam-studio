import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { relayBeacon } from './relay-beacon.mjs'
import { relayDelay, relayPeriod, zones } from './relay.mjs'

function setup(t) {
  const scene=new Scene(),camera=new PerspectiveCamera()
  const beacon=relayBeacon(scene)
  t.after(beacon.dispose)
  const marker=scene.getObjectByName('Sky Relay')
  function frame(time,values={},team=0){
    beacon.update(0,1/60,camera,{}, {relay:true,time,...values},{team})
  }
  return {camera,marker,frame,u:marker.material.uniforms}
}

test('deck and flight hide the marker and disposal releases both GPU resources',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera()
  const beacon=relayBeacon(scene)
  const [marker]=scene.children
  assert.equal(marker.visible,false)
  const disposed=[]
  for(const resource of [marker.geometry,marker.material]){
    resource.addEventListener('dispose',()=>disposed.push(resource))
  }
  for(const state of [undefined,{flight:true},{relay:true,time:32},{relay:false},{}]){
    beacon.update(1,.05,camera,{},state)
    assert.equal(marker.visible,!!state?.relay)
  }
  beacon.dispose()
  assert.deepEqual(scene.children,[])
  assert.deepEqual(disposed,[marker.geometry,marker.material])
})

test('one reusable, depth-tested mesh spans the capture sphere including the poles',t=>{
  const {marker,frame}=setup(t)
  const {geometry,material}=marker
  assert.equal(material.depthWrite,false)
  assert.equal(material.depthTest,true)
  assert.equal(material.forceSinglePass,true)
  assert.equal(marker.userData.noReflection,true)
  const {position}=geometry.attributes
  const p=new Vector3()
  const levels=new Set()
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i)
    assert.ok(Math.abs(p.length()-1)<1e-6)
    levels.add(p.y)
  }
  assert.ok(levels.has(-1)&&levels.has(0)&&levels.has(1))
  assert.ok(geometry.index.array.every(i=>i<position.count))
  for(const [i,zone] of zones.entries()){
    frame(i*relayPeriod)
    assert.equal(marker.geometry,geometry)
    assert.deepEqual(marker.position.toArray(),[zone.x,zone.y,zone.z])
    assert.deepEqual(marker.scale.toArray(),[zone.r,zone.r,zone.r])
  }
})

test('transitions and unlock wave follow match time even after joining midway',t=>{
  const {frame,u}=setup(t)
  frame(relayPeriod-.5)
  assert.ok(u.ending.value>0)
  for(let i=1;i<zones.length;i++){
    const shift=i*relayPeriod
    frame(shift,{capture:1,contested:true,owner:1})
    assert.equal(u.locked.value,1)
    assert.equal(u.ending.value,0)
    assert.equal(u.contested.value,0)
    assert.equal(u.progress.value,0)
    frame(shift+relayDelay/2)
    assert.equal(u.progress.value,.5)
    frame(shift+relayDelay)
    assert.equal(u.locked.value,0)
    assert.equal(u.release.value,0)
    assert.equal(u.progress.value,0)
    frame(shift+relayDelay+.25)
    assert.ok(u.release.value>0&&u.release.value<1)
    frame(shift+relayDelay+1)
    assert.equal(u.release.value,1)
  }
  frame(zones.length*relayPeriod+5)
  assert.equal(u.ending.value,0)
})

test('capture colour is relative to the viewing pilot and resets at neutral',t=>{
  const {camera,frame,u}=setup(t)
  camera.position.copy(zones[0])
  frame(10)
  const neutral=u.base.value.getHex()
  assert.ok(u.eye.value.toArray().every(Number.isFinite))
  frame(11,{capture:-1,owner:0})
  const friendly=u.base.value.getHex()
  assert.notEqual(friendly,neutral)
  frame(11,{capture:-1,owner:0},1)
  const hostile=u.base.value.getHex()
  assert.notEqual(hostile,friendly)
  frame(12,{capture:.42,owner:-1,contested:true},1)
  assert.equal(u.contested.value,1)
  assert.equal(u.progress.value,.42)
  assert.equal(u.claim.value.getHex(),friendly)
  assert.equal(u.base.value.getHex(),neutral)
  frame(13,{capture:1,owner:1})
  assert.equal(u.base.value.getHex(),hostile)
  frame(14)
  assert.equal(u.contested.value,0)
  assert.equal(u.claim.value.getHex(),neutral)
})
