import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, MeshDepthMaterial, PerspectiveCamera, Scene, Texture, Vector3 } from 'three'
import { surveyDistricts } from './survey-districts.mjs'
import { findlayRows } from './findlay-grade.mjs'
import { railPose } from './tram-motion.mjs'
import { readHeader } from './survey-format.mjs'
import { surveyDistrictOf, surveyLandmarkOf, surveyRegistry } from './survey-registry.mjs'
import { outlines } from './skyline-data.mjs'
import { landmarks } from './landmarks.mjs'
import { structures, buildings } from './skyline-collision.mjs'
import { gridOf } from './chunk-layout.mjs'

const tick = () => new Promise(resolve => setImmediate(resolve))
function startupIds(registry, failedId) {
  return registry.filter(entry=>!entry.flightOnly&&entry.id!==failedId).map(entry=>entry.id)
}
function packet() {
  return { geometry: new BufferGeometry(), map: new Texture(), scale: 1, min: [1,2,3] }
}
const assets = (...ids) => ({ survey: ids.map(id => ({id,base: id+'/base',detail: id+'/detail'})) })
const near = { position: {x:78,y:3,z:-44} }
const far = { position: {x:780,y:3,z:-440} }

test('a late join and a restart use the shared clock for the harbour displays', async () => {
  const scene = new Scene()
  const group = surveyDistricts(scene,assets(4),null,null,async ()=>packet())
  await group.ready
  const material = scene.getObjectByName('District 4 · base').material
  const shader = { uniforms:{}, vertexShader:'#include <begin_vertex>', fragmentShader:'#include <opaque_fragment>' }
  material.onBeforeCompile(shader)
  group.update(9,.016,near,null,{time:176})
  assert.equal(shader.uniforms.programmeTime.value,176)
  group.update(10,.016,near,null,{time:0})
  assert.equal(shader.uniforms.programmeTime.value,0)
  group.update(11,.016,near,null)
  assert.equal(shader.uniforms.programmeTime.value,11)
  group.dispose()
})

test('each survey owns one stable set of fallback lots, landmarks and additional contact volumes', () => {
  const all = new Set()
  for (const region of surveyRegistry) {
    const {id, sourceIds, outlineIndices, landmarkKeys, boxes, bounds, roof} = region
    assert.ok(Number.isSafeInteger(id) && id > 0 && !all.has(id))
    all.add(id)
    assert.ok(bounds[2]>bounds[0] && bounds[3]>bounds[1] && roof>0)
    assert.equal(new Set(sourceIds).size, sourceIds.length)
    assert.equal(new Set(outlineIndices).size, outlineIndices.length)
    for (const index of outlineIndices) {
      assert.ok(outlines[index])
      assert.equal(surveyDistrictOf(outlines[index]),id)
    }
    for (const name of landmarkKeys) {
      assert.ok(sourceIds.includes(landmarks.find(m=>m.key===name)?.id))
      assert.equal(surveyLandmarkOf(name),id)
    }
    for (const [x,z,w,d,h] of boxes) {
      assert.ok(w>0 && d>0 && h>0)
      assert.ok(Math.abs(x)-w/2 > 48 || Math.abs(z)-d/2 > 64)
    }
    for (const [source,[start,end]] of Object.entries(region.podiums)) {
      assert.ok(sourceIds.includes(Number(source)))
      assert.ok(start>=0 && start<end && end<=boxes.length)
    }
  }
  assert.equal(surveyLandmarkOf('clock'),1)
  assert.equal(surveyLandmarkOf('ifc'),2)
  assert.equal(surveyDistrictOf([]),0)
  assert.equal(surveyLandmarkOf('wheel'),0)
})

test('the IFC podium follows the roof around the open street, including the area beneath the tower', () => {
  const central = surveyRegistry.find(region=>region.id===2)
  const slabs = central.boxes.slice(...central.podiums[5054])
  const area = slabs.reduce((sum,[x,z,w,d])=>sum+w*d,0)
  assert.ok(area>700 && area<850)
  const heights = new Set(slabs.map(row=>row[4]))
  assert.ok(heights.size>6)
  for (let z=103; z<=118; ++z) {
    assert.ok(!slabs.some(([x0,z0,w,d])=>Math.abs(x0+152)<w/2 && Math.abs(z0-z)<d/2))
  }
})

test('adjacent high-resolution districts can be demoted without losing their bases', async () => {
  const scene = new Scene()
  const group = surveyDistricts(scene,assets(1,3),null,null,async ()=>packet())
  group.setQuality(2)
  await group.ready
  const shared = {position:{x:155,y:6,z:-62}}
  for (let k=0;k<3;++k) { group.update(k,.016,shared,{}); await tick() }
  const visible = () => scene.children.filter(m=>m.visible)
  const detailed = () => visible().filter(m=>m.name.endsWith('detail'))
  assert.equal(detailed().length,2)
  group.setQuality(1)
  assert.equal(detailed().length,1)
  assert.equal(visible().length,2)
  group.setQuality(0)
  assert.equal(detailed().length,0)
  assert.equal(visible().length,2)
  assert.ok(visible().every(mesh=>!mesh.castShadow))
  group.dispose()
})

test('coarse mobile skips 4K detail atlas downloads at q<=1', async () => {
  const scene = new Scene()
  const requested = []
  const group = surveyDistricts(scene,assets(1),null,null,async (url,id,tier)=>{
    requested.push(tier)
    return packet()
  },null,{coarseMobile:true})
  group.setQuality(1)
  await group.ready
  const shared = {position:{x:155,y:6,z:-62}}
  for (let k=0;k<3;++k) { group.update(k,.016,shared,{}); await tick() }
  assert.deepEqual(requested,['base'])
  group.setQuality(2)
  group.update(4,.016,shared,{}); await tick()
  assert.deepEqual(requested,['base','detail'])
  group.dispose()
})

test('a successful base alone retires a fallback, with bounded parallelism and one signal', async () => {
  const scene = new Scene(), ready = []
  const ids = surveyRegistry.map(region=>region.id)
  let concurrent=0, peak=0
  const load = async (url,id,tier) => {
    peak=Math.max(peak,++concurrent)
    await tick()
    --concurrent
    if (id===2) throw Error('offline')
    assert.equal(tier,'base')
    return packet()
  }
  const group = surveyDistricts(scene,assets(...ids,1,0,9999),id=>{
    assert.ok(scene.getObjectByName('District '+id+' · base'))
    ready.push(id)
  },null,load)
  assert.equal(ready.length,0)
  await group.ready
  assert.equal(peak,2)
  assert.deepEqual(ready,startupIds(surveyRegistry, 2))
  assert.equal(scene.children.length,ready.length)
  group.dispose()
  assert.equal(scene.children.length,0)
})

test('sorted map files and shuffled completion preserve registry order and all damage IDs', async () => {
  const scene = new Scene()
  const all = surveyRegistry.map(area=>area.id)
  const ordered = startupIds(surveyRegistry) // Peak loads only on approach in untimed flight.
  const files = assets(...all.slice().sort((a,b)=>a-b))
  const ranges = () => structures.map(({start})=>{
    const g = gridOf(buildings[start])
    return [g.id,g.base,g.end,g.ny,g.hp]
  })
  const before = ranges()
  const ready = []
  const group = surveyDistricts(scene,files,id=>ready.push(id),null,async (url,id)=>{
    if (id===ordered[0]) await tick()
    assert.equal(url,id+'/base')
    return packet()
  })
  try {
    assert.deepEqual(await group.ready,ordered)
    assert.equal(ready[0],ordered[1])
    assert.deepEqual(new Set(ready),new Set(ordered))
    assert.deepEqual(ranges(),before)
  } finally {
    group.dispose()
  }
})

test('upgrades preserve collision identity and release all detail resources on leaving the district', async () => {
  const scene = new Scene(), ready = [], calls = [], released = []
  scene.userData.breachField = {
    mesh(mesh,position,padding) {
      assert.equal(position,'vPoint')
      assert.equal(padding,true)
      mesh.customDepthMaterial = new MeshDepthMaterial()
      for (const resource of [mesh.geometry,mesh.material,mesh.material.map,mesh.customDepthMaterial]) {
        resource.addEventListener('dispose',()=>released.push(resource))
      }
    }
  }
  const group = surveyDistricts(scene,assets(1),id=>ready.push(id),null,async url=>{
    calls.push(url)
    return packet()
  })
  await group.ready
  group.update(1,1,near,{})
  assert.deepEqual(calls,['1/base'])
  group.setQuality(2)
  const away = new PerspectiveCamera(40,1,.1,500)
  away.position.set(80,6,40)
  away.lookAt(80,6,80)
  away.updateMatrixWorld()
  group.update(1,1,away,{})
  assert.deepEqual(calls,['1/base'])
  group.update(1,.016,near,{})
  group.update(2,.016,near,{})
  await tick()
  assert.deepEqual(calls,['1/base','1/detail'])
  assert.deepEqual(ready,[1])
  assert.equal(scene.children[0].visible,false)
  assert.ok(scene.children[1].visible && scene.children[1].castShadow)
  group.update(3,2,far,{})
  assert.equal(released.length,0)
  group.update(7,4,far,{})
  assert.equal(released.length,4)
  assert.ok(scene.children[0].visible)
  group.dispose()
  group.dispose()
  assert.equal(new Set(released).size,8)
  assert.equal(released.length,8)
})

test('an unavailable optional atlas retains base geometry and never loops', async () => {
  const scene = new Scene()
  let fetches = 0
  const group = surveyDistricts(scene,assets(1),null,null,async (url,id,tier)=>{
    ++fetches
    if (tier==='detail') throw Error('unavailable')
    return packet()
  })
  group.setQuality(2)
  await group.ready
  for (let i=0;i<5;i++) { group.update(i,1,near,{}); await tick() }
  assert.equal(fetches,2)
  assert.ok(scene.children[0].visible)
  group.dispose()
})

test('malformed or fractional quality cannot overrun the two-atlas residency budget', async () => {
  const scene = new Scene()
  const group = surveyDistricts(scene,assets(1,3),null,null,async ()=>packet())
  await group.ready
  const shared = {position:{x:155,y:6,z:-62}}
  for (const [setting,count] of [[99,2],[1.5,1],[-1,0],[NaN,0]]) {
    group.setQuality(setting)
    for (let k=0;k<3;++k) { group.update(k,.016,shared,{}); await tick() }
    const active = scene.children.filter(m=>m.visible && m.name.endsWith('detail'))
    assert.equal(active.length,count)
  }
  group.dispose()
})

test('shutdown cancels active work and safely discards an uncancellable late decode', async () => {
  const scene = new Scene(), model = packet()
  let installed = 0, ended = false, received
  model.map.addEventListener('dispose',()=>{ ended = true })
  const group = surveyDistricts(scene,assets(1),()=>++installed,null,async (url,id,tier,signal)=>{
    received=signal
    await tick()
    return model
  })
  group.dispose()
  await group.ready
  assert.ok(received.aborted && ended)
  assert.equal(installed,0)
  assert.equal(scene.children.length,0)
})

test('a late detail never replaces a base after quality reduction', async () => {
  const scene = new Scene()
  let abort
  const group = surveyDistricts(scene,assets(1),null,null,async (url,id,tier,signal)=>{
    if (tier==='detail') { abort=signal; await tick() }
    return packet()
  })
  await group.ready
  group.setQuality(2)
  group.update(1,.1,near,{})
  group.setQuality(0)
  await tick()
  assert.ok(abort.aborted)
  assert.equal(scene.children.length,1)
  assert.ok(scene.children[0].visible)
  group.dispose()
})

test('package boundaries reject mismatched identity, implausible costs and truncated images', () => {
  const build = (override={}) => {
    const head = Buffer.from(JSON.stringify({ format:1,id:1,tier:'base',min:[1,2,3],max:[2,3,4],
      scale:1,vertices:4,count:6,resolution:512,bytes:[2,2,2],packed:2,...override }))
    const start = Buffer.from('SVM1....')
    start.writeUInt32LE(head.length,4)
    return Buffer.concat([start,head,Buffer.from('..RIFF\x04\x00\x00\x00WEBP')])
  }
  const read = input => readHeader(input,1,'base')
  assert.equal(read(build()).mesh.length,2)
  for (const patch of [{id:2},{tier:'detail'},{scale:0},{max:[2,9,4]},{vertices:1e8},{count:5},
    {bytes:[1,-1,2]},{packed:999},{resolution:8192}]) assert.throws(()=>read(build(patch)))
  assert.throws(()=>read(build().subarray(0,-1)))
  assert.throws(()=>read(Buffer.alloc(3)))
})

test('district 17 defers handoff while camera eye is on overpass, rail deck, or Findlay Path and clears on clash', async () => {
  const scene = new Scene()
  const events = []
  let fetches = 0
  const group = surveyDistricts(scene, assets(17), (id, visible = true) => events.push([id, visible]), null, async () => {
    ++fetches
    return packet()
  })
  await group.ready
  assert.equal(fetches, 0)

  const pilot = { x: -280, y: 95, z: 460 }
  const clashState = { clash: true, airspace: { clash: true } }
  group.update(1, 0.016, { position: new Vector3(-280, 95, 460) }, {}, clashState, pilot)
  await tick()
  assert.equal(fetches, 0)
  assert.equal(clashState.airspace.peak, undefined)

  const air = {}
  const flightState = { airspace: air }
  const safeEye = new Vector3(-280, 95, 460)
  group.update(2, 0.016, { position: safeEye }, {}, flightState, pilot)
  await tick()
  assert.equal(fetches, 1)
  const baseMesh = scene.getObjectByName('District 17 · base')
  assert.ok(baseMesh)
  assert.equal(baseMesh.visible, false)

  const rp = railPose(0, 120, {})
  const endRow = findlayRows().at(-1)
  const blockedEyes = [
    new Vector3(-200.15, 24.5, 362.1),
    new Vector3(rp.x, rp.y + 1, rp.z),
    new Vector3(endRow.x, endRow.y + 0.5, endRow.z),
  ]
  for (const eye of blockedEyes) {
    group.update(3, 0.016, { position: eye }, {}, flightState, pilot)
    assert.equal(air.peak, undefined)
    assert.equal(baseMesh.visible, false)
    assert.deepEqual(events, [])
  }

  group.update(4, 0.016, { position: safeEye }, {}, flightState, pilot)
  assert.equal(air.peak, true)
  assert.equal(baseMesh.visible, true)
  assert.deepEqual(events, [[17, true]])

  group.update(5, 0.016, { position: safeEye }, {}, clashState, pilot)
  assert.equal(air.peak, undefined)
  assert.equal(baseMesh.visible, false)
  assert.deepEqual(events, [[17, true], [17, false]])

  group.dispose()
})

for (const quality of [1, 2]) {
  test(`Kowloon Clash Q${quality} keeps junction detail through a full turn and upgrades on approach`, async t => {
    const scene = new Scene(), loads = [], evictions = []
    const group = surveyDistricts(scene, assets(1, 3, 15), null, null, async (url, id, tier) => {
      const data = packet()
      if (tier === 'detail') {
        loads.push(id)
        data.map.addEventListener('dispose', () => evictions.push(id))
      }
      return data
    })
    t.after(() => group.dispose())
    await group.ready
    group.setQuality(quality)
    const camera = new PerspectiveCamera(60, 1, .1, 500)
    camera.position.set(128, 6, -120)
    let time = 0
    async function frame(yaw) {
      camera.rotation.y = yaw
      camera.updateMatrixWorld()
      time += .05
      group.update(time, .05, camera, {}, { clash: true })
      await tick()
    }
    for (let i = 0; i < quality; i++) await frame(Math.PI)
    const initial = [15, 1].slice(0, quality)
    assert.deepEqual(loads, initial)
    for (let i = 1; i <= 120; i++) await frame(Math.PI + i * Math.PI / 60)
    assert.deepEqual(evictions, [])
    assert.deepEqual(loads, initial)
    camera.position.set(202, 6, -70)
    await frame(0)
    assert.deepEqual(evictions, [15])
    assert.deepEqual(loads, [...initial, 3])
    assert.ok(scene.getObjectByName('District 3 · detail').visible)
    assert.ok(scene.getObjectByName('District 15 · base').visible)
  })
}
