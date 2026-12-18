import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Raycaster, Scene, Texture, Vector3 } from 'three'
import { crowds } from './crowds.mjs'
import { population, travel } from './crowd-paths.mjs'
import { animator, stride, wardrobe, width } from './crowd-motion.mjs'
import { bone } from './crowd-tailor.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadLines } from './roads-data.mjs'
import { roadIndex } from './roads-index.mjs'
import { nearBuildings } from './skyline-collision.mjs'
import { isLand } from './shore.mjs'

const storm = Object.freeze({
  rain:1, wet:1, cloud:.87, night:.3, windX:7, windZ:-5, sun:new Vector3(.65,.53,-.57)
})

test('promenades stay on land, clear of lanes, towers and the combat deck',()=>{
  const road = roadIndex(streetNetwork(roadLines))
  const sites = population()
  const spot = {}
  let walkers=0, waiting=0, pairs=0
  for (const {route, people} of sites) {
    for (const person of people) {
      if (person.still) waiting++
      else walkers++
      if (person.pair===1) pairs++
      for (const t of [0,29.3,113.03,179.9]) {
        const {x,y,z,fx,fz,speed} = travel(route,person,t,spot)
        assert.ok(isLand(x,z))
        assert.ok(Math.abs(x)>48 || Math.abs(z)>64)
        assert.equal(nearBuildings(x,z,.075).length,0)
        if (y<0) assert.equal(road(x,z,.115,0),-Infinity)
        assert.ok(Math.abs(Math.hypot(fx,fz)-1)<1e-6)
        assert.ok(person.still ? speed===0 : speed>0 && speed<.4)
      }
    }
  }
  assert.ok(walkers>450 && waiting>30 && pairs>30)
})

test('planted shoes run at pavement speed and stay level through footfall',()=>{
  const span = 1.318
  for (const t of [.01,.26,.54]) {
    const a = stride(t,span,.91,true,{})
    const b = stride(t+.001,span,.91,true,{})
    assert.ok(Math.abs((b.z-a.z)/.001+span)<.0001)
    assert.equal(a.pitch,0)
    assert.equal(a.ankle,.079)
  }
  for (let i=0;i<=64;i++) {
    const foot=stride(i/64,span,.91,true,{})
    const roll=Math.sin(foot.pitch)
    assert.ok(foot.ankle-Math.max(.179*roll,-.095*roll)>=.0789)
    assert.ok(foot.knee>foot.ankle && foot.knee<.91)
  }
  assert.ok(stride(.79,span,.91,true,{}).ankle>.13)
})

test('canopies react to wind, sharing, shelter and the individual rain threshold',()=>{
  const {route,people}=population()[0]
  const i=people.findIndex(p=>p.pair===-1)
  const data=new Float32Array(width*4)
  const pose = animator(data)
  function umbrella(p,weather,shelter=false) {
    const at=travel(route,p,9,{})
    const cover=pose(0,{...p,colors:wardrobe(p.seed,p.style)},at,9,weather,shelter)
    assert.ok(data.every(Number.isFinite))
    const top=data[bone.head*12+7]+.134*.2*p.scale-at.y
    assert.ok(top>.31 && top<.38)
    const canopy=bone.canopy*12
    const shaft=data.slice(canopy+4,canopy+7)
    assert.equal(Math.hypot(...shaft)>0,cover>0)
    return {cover,shaft}
  }
  const walker=people[i]
  assert.equal(umbrella(walker,{...storm,rain:0}).cover,0)
  assert.equal(umbrella(walker,storm,true).cover,0)
  assert.equal(umbrella(people[i+1],storm).cover,0)
  assert.equal(umbrella(walker,storm).cover,1)
  const opening=umbrella(walker,{...storm,rain:walker.rain*.83+.11})
  assert.ok(opening.cover>0 && opening.cover<1)
  assert.notDeepEqual(umbrella(walker,storm).shaft,umbrella(walker,{...storm,windX:-7}).shaft)
})

test('a free flight pass uses bounded draws and yields no gameplay ray hits',()=>{
  const scene=new Scene(), camera=new PerspectiveCamera(46,16/9,.14,3500)
  const system=crowds(scene), group=scene.children[0]
  const me=Object.freeze({x:74,y:2,z:-44})
  const state=Object.freeze({flight:true,players:Object.freeze([me])})
  camera.position.set(71.82,-.61,-44.09)
  camera.lookAt(77.8,-.756,-44.48)
  camera.updateMatrixWorld()
  const pass=(s,p=me)=>system.update(4.6,1/60,camera,storm,s,p)
  for(const s of [undefined,{flight:false},{}]){
    pass(s)
    assert.equal(group.visible,false)
  }
  pass(state,{x:4,z:11,y:3})
  assert.equal(group.visible,false)
  const light=new Texture()
  scene.userData.neonMap={texture:light,rect:[-396,-448,792,808]}
  let max=0
  for (const [q,budget] of [[0,34],[1,82],[2,144]]) {
    system.setQuality(q)
    pass(state)
    assert.equal(group.visible,true)
    assert.equal(group.children.length,3)
    const [shadows,near,far]=group.children.map(mesh=>mesh.geometry.instanceCount)
    assert.equal(shadows,near+far)
    assert.ok(shadows>max && shadows<=budget && near<=32)
    max=shadows
  }
  const ray=new Raycaster(new Vector3(0,1,2),new Vector3(0,0,-1))
  assert.equal(ray.intersectObject(group,true).length,0)
  assert.equal(state.players.length,1)
  pass({flight:false})
  assert.equal(group.visible,false)
  camera.position.y=95
  camera.updateMatrixWorld()
  pass(state)
  assert.equal(group.visible,false)
  let disposed=0
  for (const mesh of group.children) mesh.geometry.addEventListener('dispose',()=>disposed++)
  system.dispose()
  assert.equal(disposed,3)
  assert.deepEqual(scene.children,[])
  light.dispose()
})
