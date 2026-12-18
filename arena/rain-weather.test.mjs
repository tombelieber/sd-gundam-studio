import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Scene} from 'three'
import {rain} from './rain.mjs'

function setup(t){
  const camera=new PerspectiveCamera(60,1.6,.14,3500)
  camera.position.set(0,5,50)
  const scene=new Scene()
  const fx=rain(scene)
  const weather={rain:0,lightning:0,windX:5,windZ:-2,night:0}
  const pilot={hp:420,vx:0,vy:0,vz:0}
  const frame=time=>fx.update(time,1/60,camera,weather,null,pilot)
  t.after(()=>{
    fx.dispose()
    assert.equal(scene.children.length,0)
  })
  return {scene,camera,fx,weather,pilot,frame}
}

test('Rain budgets adapt to speed, quality, deck and pilot state',t=>{
  const {scene,fx,camera,weather,pilot,frame}=setup(t)
  const drops=scene.getObjectByName('Rain curtains')
  const splash=scene.getObjectByName('Deck splashes')
  const wind=scene.getObjectByName('Airstreams')
  frame(0)
  assert.equal(scene.children.filter(mesh=>mesh.visible).length,0)
  pilot.vz=-60
  camera.position.z--
  frame(1/60)
  assert.equal(wind.visible,true)
  assert.ok(wind.material.uniforms.velocity.value.z<0)
  weather.rain=1
  pilot.hp=0
  frame(2/60)
  assert.equal(wind.visible,false)
  assert.equal(splash.visible,true)
  const budget=drops.geometry.instanceCount
  camera.position.set(460,70,100)
  frame(3/60)
  assert.equal(splash.visible,false)
  assert.equal(wind.material.uniforms.velocity.value.length(),0)
  fx.setQuality(0)
  frame(4/60)
  assert.equal(scene.children.filter(mesh=>mesh.visible).length,1)
  assert.ok(drops.geometry.instanceCount<budget)
  assert.equal(drops.userData.noReflection,true)
})

test('Lightning retains a world anchor through a double pulse and respects geometry limits',t=>{
  const {fx,scene,camera,weather,frame}=setup(t)
  const bolt=scene.getObjectByName('Storm leader')
  weather.lightning=.8
  frame(1)
  const start=fx.strike.clone()
  assert.equal(bolt.visible,true)
  assert.equal(start.y,-3)
  weather.lightning=0
  frame(1.1)
  camera.rotation.y+=1.7
  weather.lightning=1
  frame(1.2)
  assert.deepEqual(fx.strike,start)
  assert.equal(bolt.visible,true)
  frame(2.3)
  frame(2.4)
  assert.equal(bolt.visible,false)
  for(let i=0;i<48;i++){
    weather.lightning=0
    frame(i+3)
    weather.lightning=1
    frame(i+3.2)
    assert.equal(bolt.visible,true)
    const {instanceCount,attributes}=bolt.geometry
    assert.ok(instanceCount<=attributes.origin.count)
    // Both glows must survive even a densely branching strike.
    assert.equal(attributes.origin.getW(instanceCount-1),-1)
    assert.equal(attributes.origin.getW(instanceCount-2),-1)
    assert.ok(Number.isFinite(attributes.endPoint.getY(instanceCount-1)))
  }
  assert.notDeepEqual(fx.strike,start)
})
