import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture, Vector3 } from 'three'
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
    const initial = [15]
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

test('Item 10: WebGPU mobile allows detailBudget=2 (<=2048 zero-mip) and 8u swap hysteresis so Sheung Wan UBS (District 16) upgrades crisply near Central (District 2)', async t => {
  const scene = new Scene()
  const detailRequests = []
  const load = async (url, id, tier, _sig, opts) => {
    const res = tier === 'detail' ? (opts?.maxResolution || 4096) : 512
    const map = new Texture({ width: res, height: res })
    map.generateMipmaps = !opts?.noMipmaps
    if (tier === 'detail') detailRequests.push({ id, opts })
    return { geometry: new BufferGeometry(), map, scale: 1, min: [0, 0, 0], resolution: res }
  }
  const group = surveyDistricts(scene, assets(2, 16, 14), null, null, load, null, { coarseMobile: true, isWebGPU: true })
  t.after(() => group.dispose())
  group.setQuality(1)
  await group.ready

  // 1. Start in Central (District 2) -> loads District 2 base + 2048 zero-mip detail
  const centralCam = { position: new Vector3(-200, 12, 100) }
  for (let i = 0; i < 4; i++) { group.update(i, 0.05, centralCam, {}); await tick() }
  let st = group.inspect()
  assert.equal(st.detailBudget, 2)
  assert.equal(st.webgpuMobile, true)
  assert.ok(st.activeDetailIds.includes(2), 'Central District 2 detail must load')

  // 2. Fly in front of Sheung Wan UBS (District 16, ~26u from Central District 2)
  const ubsCam = { position: new Vector3(-318, 12, 55) }
  for (let i = 4; i < 9; i++) { group.update(i, 0.05, ubsCam, {}); await tick() }
  st = group.inspect()
  assert.equal(scene.userData.surveyDistricts.inspect().detailBudget, 2)
  const d16 = st.districts.find(d => d.id === 16)
  assert.ok(d16, 'District 16 must be present in inspect()')
  assert.equal(d16.tier, 'detail', 'District 16 UBS must upgrade from base to detail')
  assert.equal(d16.detailReady, true)
  assert.equal(d16.detailVisible, true)
  assert.equal(d16.detailResolution, 2048)
  assert.equal(d16.resolution, 2048)
  assert.ok(st.activeDetailIds.includes(16))
  assert.ok(st.activeDetailIds.includes(2), 'detailBudget=2 keeps both Central (2) and Sheung Wan UBS (16) crisp')
  const req16 = detailRequests.find(r => r.id === 16)
  assert.deepEqual(req16.opts, { maxResolution: 2048, noMipmaps: true })
})

test('Item 10: 8u hysteresis margin when next.distance < 20 breaks Q1 detail deadlock between Central (District 2) and Sheung Wan UBS (District 16)', async t => {
  const scene = new Scene()
  const group = surveyDistricts(scene, assets(2, 16), null, null, async (_url, _id, tier) => {
    const res = tier === 'detail' ? 4096 : 512
    return { geometry: new BufferGeometry(), map: new Texture({ width: res, height: res }), scale: 1, min: [0, 0, 0], resolution: res }
  })
  t.after(() => group.dispose())
  await group.ready
  group.setQuality(1) // detailBudget = 1

  // Load Central District 2 detail first
  group.update(1, 0.05, { position: new Vector3(-200, 12, 100) }, {})
  await tick()
  assert.deepEqual(group.inspect().activeDetailIds, [2])

  // Move to UBS in District 16: inside District 16 (distance=0 < 20), ~26u from District 2 (< old 30u deadlock!)
  const ubsPos = new Vector3(-318, 12, 55)
  group.update(2, 0.05, { position: ubsPos }, {})
  await tick()
  const st = group.inspect()
  const d2 = st.districts.find(d => d.id === 2)
  const d16 = st.districts.find(d => d.id === 16)
  assert.ok(d2.distance > 20 && d2.distance < 30, `expected Central District 2 distance ~26u, got ${d2.distance}`)
  assert.equal(d16.distance, 0)
  assert.equal(d16.tier, 'detail', '8u margin must immediately evict 26u-away District 2 and upgrade District 16')
  assert.deepEqual(st.activeDetailIds, [16])
})

test('Desktop WebGPU requests zero-mip 2048 detail atlases (q=1, q=2 Free Flight & Clash) and zero-mip base atlases', async t => {
  const scene = new Scene()
  const calls = []
  const group = surveyDistricts(
    scene,
    assets(1, 2),
    null,
    null,
    async (_url, id, tier, _signal, opts) => {
      calls.push({ id, tier, opts })
      const res = tier === 'detail' ? (opts?.maxResolution ?? 4096) : 512
      const map = new Texture({ width: res, height: res })
      if (opts?.noMipmaps) map.generateMipmaps = false
      return { geometry: new BufferGeometry(), map, scale: 1, min: [0, 0, 0], resolution: res }
    },
    null,
    { coarseMobile: false, isWebGPU: true }
  )
  t.after(() => group.dispose())
  await group.ready

  const baseCalls = calls.filter(c => c.tier === 'base')
  assert.equal(baseCalls.length, 2)
  assert.deepEqual(baseCalls[0].opts, { noMipmaps: true }, 'WebGPU base atlases skip synchronous 10-pass mipmap generation')

  // q=1 -> 2048 zero-mip detail
  group.setQuality(1)
  group.update(1, 0.05, { position: new Vector3(-200, 12, 100) }, {})
  await tick()
  const q1Detail = calls.find(c => c.tier === 'detail' && c.id === 2)
  assert.deepEqual(q1Detail?.opts, { maxResolution: 2048, noMipmaps: true })
  assert.equal(group.inspect().districts.find(d => d.id === 2)?.detailResolution, 2048)

  // q=2 Free Flight -> 2048 zero-mip detail (16MB, <4ms upload, eliminates 312–401ms 64MB 4K stalls)
  group.setQuality(2)
  group.update(2, 0.05, { position: new Vector3(10, 12, 10) }, {})
  await tick()
  const q2Detail = calls.find(c => c.tier === 'detail' && c.id === 1)
  assert.deepEqual(q2Detail?.opts, { maxResolution: 2048, noMipmaps: true })
  assert.equal(group.inspect().districts.find(d => d.id === 1)?.detailResolution, 2048)

  // q=2 active Clash -> 2048 zero-mip detail
  group.setQuality(0)
  group.setQuality(2)
  group.update(3, 0.05, { position: new Vector3(10, 12, 10) }, {}, { clash: true })
  await tick()
  const q2ClashDetail = calls.filter(c => c.tier === 'detail' && c.id === 1).at(-1)
  assert.deepEqual(q2ClashDetail?.opts, { maxResolution: 2048, noMipmaps: true })
  assert.equal(group.inspect().districts.find(d => d.id === 1)?.detailResolution, 2048)
})

test('Clash caps detailBudget to 1 (evicting excess resident details) while Free Flight keeps detailBudget=2', async t => {
  const scene = new Scene()
  const group = surveyDistricts(
    scene,
    assets(2, 16),
    null,
    null,
    async (_url, _id, tier, _signal, opts) => {
      const res = tier === 'detail' ? (opts?.maxResolution ?? 2048) : 512
      const map = new Texture({ width: res, height: res })
      return { geometry: new BufferGeometry(), map, scale: 1, min: [0, 0, 0], resolution: res }
    },
    null,
    { coarseMobile: true, isWebGPU: true }
  )
  t.after(() => group.dispose())
  group.setQuality(1)
  await group.ready

  // Free Flight (!state.clash): both Central (2) and Sheung Wan UBS (16) stay resident (detailBudget=2)
  for (let i = 0; i < 4; i++) { group.update(i, 0.05, { position: new Vector3(-200, 12, 100) }, {}); await tick() }
  for (let i = 4; i < 8; i++) { group.update(i, 0.05, { position: new Vector3(-318, 12, 55) }, {}); await tick() }
  assert.equal(group.inspect().detailBudget, 2)
  assert.equal(group.inspect().activeDetailIds.length, 2)

  // Entering Clash (state.clash=true): caps detailBudget=1 and immediately evicts farther detail district
  group.update(9, 0.05, { position: new Vector3(-318, 12, 55) }, {}, { clash: true })
  await tick()
  const st = group.inspect()
  assert.equal(st.inClash, true)
  assert.equal(st.detailBudget, 1)
  assert.deepEqual(st.activeDetailIds, [16], 'closest detail (District 16) stays while excess District 2 is evicted')
})

test('WebGPU surveyDistricts clones one prototype material/depth material and awaits precompileMesh before revealing detail', async t => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { createBreachField } = await import('./breach-field.mjs')
  const prevRt = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { WebGPU, TSL }
  const scene = new WebGPU.Scene()
  const bf = createBreachField(scene)
  let releaseCompile
  const precompiled = []
  const group = surveyDistricts(
    scene,
    assets(1, 2),
    null,
    null,
    async (_url, _id, tier) => {
      const res = tier === 'detail' ? 4096 : 512
      const map = new Texture({ width: res, height: res })
      return { geometry: new BufferGeometry(), map, scale: 1, min: [0, 0, 0], resolution: res }
    },
    null,
    {
      coarseMobile: false,
      isWebGPU: true,
      precompileMesh: async (mesh) => {
        precompiled.push({ name: mesh.name, visibleDuringCompile: mesh.visible })
        await new Promise(resolve => { releaseCompile = resolve })
      }
    }
  )
  t.after(() => {
    group.dispose()
    bf.dispose()
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRt
  })
  await group.ready

  const b1 = scene.getObjectByName('District 1 · base')
  const b2 = scene.getObjectByName('District 2 · base')
  assert.ok(b1 && b2)
  assert.equal(b1.material.colorNode, b2.material.colorNode, 'WebGPU districts must share prototype colorNode (zero NodeBuilder stall)')
  assert.ok(b1.material.emissiveNode, 'cloned survey material MUST preserve non-null emissiveNode (prevents pitch-black towers)')
  assert.equal(b1.material.emissiveNode, b2.material.emissiveNode)
  assert.equal(b1.material.alphaTest, 0.42, 'cloned survey material MUST preserve alphaTest 0.42')
  assert.equal(b1.material.side, DoubleSide)
  assert.equal(b1.material.fog, true)
  assert.equal(b1.material.customProgramCacheKey(), b2.material.customProgramCacheKey())
  assert.notEqual(b1.material.map, b2.material.map, 'each district clone binds its own atlas map')
  assert.ok(b1.customDepthMaterial && b2.customDepthMaterial)
  assert.equal(b1.customDepthMaterial.opacityNode, b2.customDepthMaterial.opacityNode)
  assert.equal(b1.customDepthMaterial.alphaTest, 0.42, 'cloned depth material MUST preserve alphaTest 0.42')

  // Detail install awaits precompileMesh while hidden, then reveals cleanly
  group.setQuality(2)
  group.update(1, 0.05, { position: new Vector3(10, 12, 10) }, {})
  await tick()
  const d1 = scene.getObjectByName('District 1 · detail')
  assert.ok(d1, 'District 1 detail mesh created')
  assert.equal(precompiled.length, 1)
  assert.equal(precompiled[0].visibleDuringCompile, false, 'detail mesh stays hidden during precompileMesh')
  assert.equal(d1.visible, false, 'detail mesh remains hidden until precompileMesh resolves')
  assert.equal(b1.visible, true, 'base stays visible until detail reveal')
  releaseCompile()
  await tick()
  assert.equal(d1.visible, true, 'detail reveals once precompileMesh finishes')
  assert.equal(b1.visible, false, 'base hides once detail reveals')
})

test('WebGPU cloned survey material compiles byte-identical WGSL with textureSample, alphaTest discard, and real slEval emissiveNode (<=2048B var<private>)', async t => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { createBreachField } = await import('./breach-field.mjs')
  const prevRt = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { WebGPU, TSL }
  const scene = new WebGPU.Scene()
  const bf = createBreachField(scene)
  let preparedSample = null
  const makeAtlas = (minFilter) => {
    const tex = new DataTexture(new Uint8Array([180, 190, 200, 255]), 1, 1)
    tex.colorSpace = SRGBColorSpace
    tex.minFilter = minFilter
    tex.magFilter = LinearFilter
    tex.generateMipmaps = minFilter === LinearMipmapLinearFilter
    tex.needsUpdate = true
    return tex
  }
  const group = surveyDistricts(
    scene,
    assets(1, 2),
    null,
    null,
    async (_url, id) => {
      const map = makeAtlas(id === 1 ? LinearFilter : LinearMipmapLinearFilter)
      return { geometry: new BufferGeometry(), map, scale: 1, min: [0, 0, 0], resolution: 512 }
    },
    null,
    { coarseMobile: false, isWebGPU: true }
  )
  t.after(() => {
    group.dispose()
    bf.dispose()
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRt
  })
  await group.prepare({
    compileAsync: async (obj) => {
      if (!preparedSample && obj?.material?.isNodeMaterial && !obj.material.userData?.isBreachDepth) {
        preparedSample = obj
      }
    }
  }, new PerspectiveCamera())
  await group.ready

  const b1 = scene.getObjectByName('District 1 · base')
  const b2 = scene.getObjectByName('District 2 · base')
  assert.ok(preparedSample && b1 && b2)
  assert.equal(preparedSample.material.map.minFilter, LinearFilter, 'prepare() dummyMap must use LinearFilter')
  assert.equal(preparedSample.material.map.magFilter, LinearFilter, 'prepare() dummyMap must use LinearFilter')
  assert.equal(preparedSample.material.map.colorSpace, SRGBColorSpace, 'prepare() dummyMap must use SRGBColorSpace')

  const SHARED_BACKEND = {
    isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
    capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
    getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true
  }
  const WGSL_TYPE_BYTES = { f32: 4, i32: 4, u32: 4, bool: 4, vec2f: 8, vec3f: 12, vec4f: 16, mat2x2f: 16, mat3x3f: 48, mat4x4f: 64 }
  const buildFS = (mat) => {
    const b = new WebGPU.WGSLNodeBuilder(new WebGPU.Mesh(preparedSample.geometry, mat), {
      autoClear: true, xr: { enabled: false }, debug: { checkShaderErrors: false, diagnostics: { keywords: false } }, shadowMap: { enabled: false, type: 1 },
      backend: SHARED_BACKEND,
      library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: true }, contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem, toneMapping: WebGPU.ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace,
      getOutputColorSpace: () => SRGBColorSpace, getDrawingBufferSize: v => v.set(1280, 720), getPixelRatio: () => 1,
      hasFeature: () => true, getContext: () => ({}), nodes: { hasFog: () => false },
      getRenderTarget: () => null, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getMRT: () => null,
    })
    b.scene = scene; b.camera = new PerspectiveCamera(); b.lightsNode = TSL.lights([]); b.build()
    const fs = b.fragmentShader || ''
    let privBytes = 0
    for (const m of fs.matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
      const t = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
      privBytes += WGSL_TYPE_BYTES[t] || 16
    }
    return { fs, main: fs.slice(fs.indexOf('fn main(')), privBytes }
  }

  const resPrep = buildFS(preparedSample.material)
  const resLin = buildFS(b1.material)
  const resMip = buildFS(b2.material)
  assert.equal(resLin.fs, resPrep.fs, 'cloned LinearFilter district must produce byte-identical WGSL to prepare()')
  assert.equal(resMip.fs, resPrep.fs, 'cloned LinearMipmapLinearFilter district must produce byte-identical WGSL to prepare()')
  assert.ok(resLin.main.includes('textureSample('), 'survey atlas must use filtered textureSample()')
  assert.ok(resLin.main.includes('textureSampleLevel('), 'close-up Cardinal Bicubic magnification branch must emit textureSampleLevel(..., 0.0)')
  assert.equal(resLin.main.includes('textureLoad('), false, 'survey atlas must NOT regress to unfiltered textureLoad()')
  assert.ok(resLin.main.includes('discard;'), 'alphaTest=0.42 must emit fragment discard')
  assert.match(resLin.main, /EmissiveColor\s*=\s*\(\s*\(\s*nodeVar\d+\[\s*1u\s*\]\s*\*\s*vec3<f32>\(\s*vBreachEmissiveScale\s*\)\s*\)\s*\+\s*vBreachMoltenGlow\s*\)/,
    'EmissiveColor must consume slEval[1u] emissiveNode (never dropped to vec3(0))')
  assert.ok(resLin.privBytes <= 2048, `survey FS var<private> = ${resLin.privBytes}B > 2048B`)
})

test('WebGPU surveyDistricts seeds shared lightweight _cacheShadowNodes across all districts (zero evalSurvey in shadow pass, dynamic per-district material.map)', async t => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { createBreachField } = await import('./breach-field.mjs')
  const prevRt = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { WebGPU, TSL }
  const scene = new WebGPU.Scene()
  const bf = createBreachField(scene)
  const cacheShadowNodes = new WeakMap()
  let preparedSample = null
  const makeAtlas = (r) => {
    const tex = new DataTexture(new Uint8Array([r, 128, 128, 255]), 1, 1)
    tex.colorSpace = SRGBColorSpace
    tex.minFilter = LinearFilter
    tex.magFilter = LinearFilter
    tex.generateMipmaps = false
    tex.needsUpdate = true
    return tex
  }
  const group = surveyDistricts(
    scene,
    assets(1, 2),
    null,
    null,
    async (_url, id) => ({ geometry: new BufferGeometry(), map: makeAtlas(id * 80), scale: 1, min: [0, 0, 0], resolution: 512 }),
    null,
    { coarseMobile: false, isWebGPU: true }
  )
  t.after(() => {
    group.dispose()
    bf.dispose()
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRt
  })
  // Test backfill when base districts mount BEFORE prepare() AND seeding for sample/future districts
  await group.ready
  await group.prepare({
    _cacheShadowNodes: cacheShadowNodes,
    compileAsync: async (obj) => {
      if (!preparedSample && obj?.material?.isNodeMaterial && !obj.material.userData?.isBreachDepth) {
        preparedSample = obj
      }
    }
  }, new PerspectiveCamera())
  group.setQuality(2)
  group.update(1, 0.05, { position: new Vector3(10, 12, 10) }, {})
  await tick()

  const b1 = scene.getObjectByName('District 1 · base')
  const b2 = scene.getObjectByName('District 2 · base')
  const d1 = scene.getObjectByName('District 1 · detail')
  assert.ok(preparedSample && b1 && b2 && d1)

  const sSample = cacheShadowNodes.get(preparedSample.material)
  const s1 = cacheShadowNodes.get(b1.material)
  const s2 = cacheShadowNodes.get(b2.material)
  const sd1 = cacheShadowNodes.get(d1.material)
  assert.ok(sSample && s1 && s2 && sd1, 'all WebGPU survey districts must be seeded in renderer._cacheShadowNodes')
  assert.equal(s1.version, b1.material.version)
  assert.equal(s1.colorNode, sSample.colorNode, 'all districts share ONE shadow colorNode')
  assert.equal(s2.colorNode, s1.colorNode)
  assert.equal(sd1.colorNode, s1.colorNode)
  assert.equal(s1.positionNode, s2.positionNode)
  assert.equal(s1.depthNode, null)
  assert.notEqual(s1.colorNode, b1.material.colorNode, 'shadow pass must NOT pull heavy evalSurvey mat.colorNode')

  // Compile actual WebGPU shadow override material with WGSLNodeBuilder on b1 & b2:
  // verify byte-identical WGSL, ZERO `slEval`, dynamic `material.map` binding per mesh, and `discard;`!
  const SHARED_BACKEND = {
    isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
    capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
    getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true
  }
  const buildShadow = (mesh) => {
    const shadowMat = new WebGPU.MeshBasicNodeMaterial()
    shadowMat.alphaTest = mesh.material.alphaTest
    shadowMat.colorNode = cacheShadowNodes.get(mesh.material).colorNode
    shadowMat.positionNode = cacheShadowNodes.get(mesh.material).positionNode
    const fakeMesh = new WebGPU.Mesh(preparedSample.geometry, mesh.material)
    const b = new WebGPU.WGSLNodeBuilder(fakeMesh, {
      autoClear: true, xr: { enabled: false }, debug: { checkShaderErrors: false, diagnostics: { keywords: false } }, shadowMap: { enabled: false, type: 1 },
      backend: SHARED_BACKEND,
      library: { fromMaterial: () => shadowMat, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: false }, contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem, toneMapping: 0, outputColorSpace: SRGBColorSpace,
      getOutputColorSpace: () => SRGBColorSpace, getDrawingBufferSize: v => v.set(1024, 1024), getPixelRatio: () => 1,
      hasFeature: () => true, getContext: () => ({}), nodes: { hasFog: () => false },
      getRenderTarget: () => null, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getMRT: () => null,
    })
    b.material = shadowMat
    b.scene = scene; b.camera = new PerspectiveCamera(); b.lightsNode = TSL.lights([]); b.build()
    const boundMaps = []
    for (const bg of b.getBindings()) {
      for (const bind of bg.bindings) {
        if (bind.isSampledTexture && (bind.texture === b1.material.map || bind.texture === b2.material.map)) {
          boundMaps.push(bind.texture)
        }
      }
    }
    return { fs: b.fragmentShader, boundMaps }
  }

  const sh1 = buildShadow(b1)
  const sh2 = buildShadow(b2)
  assert.equal(sh1.fs, sh2.fs, 'shadow pass WGSL must be byte-identical across all survey districts')
  assert.equal(sh1.fs.includes('slEval'), false, 'shadow pass must NEVER pull 800-line slEval shader')
  assert.ok(sh1.fs.includes('brEval'), 'shadow pass retains breach cutout')
  assert.ok(sh1.fs.includes('discard;'), 'shadow pass retains alphaTest discard')
  assert.ok(sh1.boundMaps.includes(b1.material.map), 'District 1 shadow pass dynamically resolves b1.material.map')
  assert.ok(sh2.boundMaps.includes(b2.material.map), 'District 2 shadow pass dynamically resolves b2.material.map')
})

test('2u overlapping-district swapMargin at next.distance===0 unlocks TST One Peking UBS (District 15 inside District 1) without inflating q=1 route detailBudget', async t => {
  const scene = new Scene()
  const group = surveyDistricts(
    scene,
    assets(1, 3, 15),
    null,
    null,
    async (_url, _id, tier, _sig, opts) => {
      const res = tier === 'detail' ? (opts?.maxResolution ?? 2048) : 1024
      return { geometry: new BufferGeometry(), map: new Texture({ width: res, height: res }), scale: 1, min: [0, 0, 0], resolution: res }
    },
    null,
    { coarseMobile: false, isWebGPU: true }
  )
  t.after(() => group.dispose())
  await group.ready

  // Desktop WebGPU q=1 keeps detailBudget=1 (zero mid-route WebKit texture-swap stalls);
  // preload District 1 at low altitude, then rise to One Peking UBS roof where District 15
  // distance === 0 and District 1 distance is ~7.2u (< old 8u deadlock threshold).
  group.setQuality(1)
  const tstLow = { position: new Vector3(110, 12, -55) }
  group.update(1, 0.05, tstLow, {})
  await tick()
  assert.equal(group.inspect().detailBudget, 1)
  assert.deepEqual(group.inspect().activeDetailIds, [1])

  const onePekingUbs = { position: new Vector3(62.2, 29.8, -106.5) }
  group.update(2, 0.5, onePekingUbs, {})
  await tick()
  let st = group.inspect()
  const d1 = st.districts.find(d => d.id === 1)
  const d15 = st.districts.find(d => d.id === 15)
  assert.ok(d1.distance > 2 && d1.distance < 8, `expected District 1 roof distance in (2, 8), got ${d1.distance}`)
  assert.equal(d15.distance, 0)
  assert.equal(d15.tier, 'detail', '2u swapMargin at next.distance===0 must unlock overlapping One Peking UBS District 15')
  assert.deepEqual(st.activeDetailIds, [15])

  // At q=2 (High), detailBudget=2 keeps both overlapping TST District 1 & 15 crisp simultaneously
  group.setQuality(2)
  for (let i = 3; i < 6; i++) { group.update(i, 0.05, onePekingUbs, {}); await tick() }
  st = group.inspect()
  assert.equal(st.detailBudget, 2)
  assert.deepEqual(st.activeDetailIds.slice().sort((a, b) => a - b), [1, 15])
})
