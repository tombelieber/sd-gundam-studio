import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry, BufferGeometry, Color, Group, InstancedMesh, Matrix4, MeshBasicMaterial,
  PerspectiveCamera, Scene, Texture, Vector2, Vector3, Vector4
} from 'three'
import { atmosphere } from './atmosphere.mjs'
import { climateAt } from './weather.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { sites } from './skyline-sites.mjs'
import { surveyDistrictOf } from './survey-registry.mjs'
import { Batch, stride } from './skyline-mesh.mjs'
import { buildingLayout } from './skyline-structure-layout.mjs'
import { closeFacades, closeRoof } from './skyline-structure-near.mjs'
import { closeStructures } from './skyline-structure.mjs'
import { canopyMesh } from './terrain-canopy.mjs'
import { ruins } from './ruins.mjs'
import { applyDamage, chunkById, chunkNeighbor, firstStructure } from './destruction.mjs'
import { nearBuildings } from './skyline-collision.mjs'
import { ceilingAt, floorAt, hasNearbyAbove, nearby, obstruction } from './map.mjs'
import { chase } from './chase.mjs'
import { freeAirspace } from './free-airspace.mjs'
import { createMatch, join, step } from './sim.mjs'
import { closeTrees } from './shore-crown.mjs'
import { crowds } from './crowds.mjs'
import { neon } from './neon.mjs'
import { helmetMotion } from './cockpit.mjs'
import { flight } from './fx-flight.mjs'

const tick = () => new Promise(resolve => setImmediate(resolve))

function probeAllocations(fn) {
  const OrigSet = globalThis.Set
  const OrigMap = globalThis.Map
  const hadOwnSubarray = Object.hasOwn(Float32Array.prototype, 'subarray')
  const origSubarray = Float32Array.prototype.subarray
  const origSort = Array.prototype.sort
  const origFilter = Array.prototype.filter
  const origReduce = Array.prototype.reduce
  const origEntries = Array.prototype.entries
  const origMapValues = Map.prototype.values
  const origMapKeys = Map.prototype.keys
  const origMapIter = Map.prototype[Symbol.iterator]
  const origV2Clone = Vector2.prototype.clone
  const origV3Clone = Vector3.prototype.clone

  const sortComparators = new OrigSet()
  const metrics = {
    setAllocs: 0,
    mapAllocs: 0,
    subarrayCalls: 0,
    sortCalls: 0,
    uniqueSortComparators: 0,
    filterCalls: 0,
    reduceCalls: 0,
    entriesCalls: 0,
    mapIterCalls: 0,
    vector2CloneCalls: 0,
    vector3CloneCalls: 0,
  }

  globalThis.Set = class TrackedSet extends OrigSet {
    constructor(...args) {
      super(...args)
      metrics.setAllocs++
    }
  }
  globalThis.Map = class TrackedMap extends OrigMap {
    constructor(...args) {
      super(...args)
      metrics.mapAllocs++
    }
  }
  Float32Array.prototype.subarray = function (...args) {
    metrics.subarrayCalls++
    return origSubarray.apply(this, args)
  }
  Array.prototype.sort = function (cmp) {
    metrics.sortCalls++
    if (cmp) sortComparators.add(cmp)
    return origSort.call(this, cmp)
  }
  Array.prototype.filter = function (...args) {
    metrics.filterCalls++
    return origFilter.apply(this, args)
  }
  Array.prototype.reduce = function (...args) {
    metrics.reduceCalls++
    return origReduce.apply(this, args)
  }
  Array.prototype.entries = function () {
    metrics.entriesCalls++
    return origEntries.call(this)
  }
  Map.prototype.values = function () {
    metrics.mapIterCalls++
    return origMapValues.call(this)
  }
  Map.prototype.keys = function () {
    metrics.mapIterCalls++
    return origMapKeys.call(this)
  }
  Map.prototype[Symbol.iterator] = function () {
    metrics.mapIterCalls++
    return origMapIter.call(this)
  }
  Vector2.prototype.clone = function () {
    metrics.vector2CloneCalls++
    return origV2Clone.call(this)
  }
  Vector3.prototype.clone = function () {
    metrics.vector3CloneCalls++
    return origV3Clone.call(this)
  }

  let result
  try {
    result = fn()
  } finally {
    globalThis.Set = OrigSet
    globalThis.Map = OrigMap
    if (hadOwnSubarray) Float32Array.prototype.subarray = origSubarray
    else delete Float32Array.prototype.subarray
    Array.prototype.sort = origSort
    Array.prototype.filter = origFilter
    Array.prototype.reduce = origReduce
    Array.prototype.entries = origEntries
    Map.prototype.values = origMapValues
    Map.prototype.keys = origMapKeys
    Map.prototype[Symbol.iterator] = origMapIter
    Vector2.prototype.clone = origV2Clone
    Vector3.prototype.clone = origV3Clone
  }
  metrics.uniqueSortComparators = sortComparators.size
  return { metrics, result }
}

test('closeStructures high-speed dense Central flight avoids steady-state hot-path allocations with exact geometry parity', (t) => {
  const sampleSite = sites.find(s => s.x === -151.3 && s.z === 177.1)
  assert.ok(sampleSite)
  const layout = buildingLayout(sampleSite)
  const indexed = new Batch(0, true)
  const unindexed = new Batch(0, false)
  for (const batch of [indexed, unindexed]) {
    closeRoof(batch, layout, sampleSite.ground)
    closeFacades(batch, layout, layout.base, sampleSite.ground)
    if (layout.upper) closeFacades(batch, layout, layout.upper, sampleSite.ground)
  }
  assert.ok(indexed.size > 0)
  assert.equal(unindexed.size, indexed.size)
  assert.equal(unindexed.indices.length, 0)
  assert.equal(indexed.indices.length, indexed.size / stride * 1.5)
  for (let i = 0; i < indexed.size; ++i) {
    assert.equal(unindexed.points[i], indexed.points[i])
  }

  t.mock.method(performance, 'now', () => 0)
  const group = new Group(), material = new MeshBasicMaterial(), camera = new PerspectiveCamera()
  const close = closeStructures(group, material)
  const waypointX = step => -148.9 - step * 2.8
  const expectedCounts = []
  for (let s = 0; s < 4; ++s) {
    camera.position.set(waypointX(s), 22, 171.4)
    close.update(camera, 2)
    expectedCounts.push(group.children[0].geometry.drawRange.count)
  }
  assert.equal(group.children.length, 1)
  for (const count of expectedCounts) {
    assert.ok(count > 0 && count <= 65536 * 3)
  }

  // Every step moves 2.8u (2.8^2 = 7.84 > 6.25), triggering query() + stream.write() on all 10 frames.
  const pass = [2, 1, 0, 1, 2, 3, 2, 1, 0, 1]
  const observedCounts = []
  const { metrics } = probeAllocations(() => {
    for (let i = 0; i < pass.length; ++i) {
      camera.position.set(waypointX(pass[i]), 22, 171.4)
      close.update(camera, 2)
      observedCounts.push(group.children[0].geometry.drawRange.count)
    }
  })

  assert.equal(metrics.sortCalls, pass.length)
  assert.equal(metrics.uniqueSortComparators, 1)
  assert.equal(metrics.setAllocs, 0)
  assert.equal(metrics.mapAllocs, 0)
  assert.equal(metrics.mapIterCalls, 0)
  assert.equal(metrics.subarrayCalls, 0)
  assert.equal(metrics.vector2CloneCalls, 0)
  assert.equal(metrics.filterCalls, 0)
  for (let i = 0; i < pass.length; ++i) {
    assert.equal(observedCounts[i], expectedCounts[pass[i]])
  }
  close.dispose()

  // Verify survey retirement compacts parts in-place without Array.prototype.filter.
  const districtSite = sites.find(s => surveyDistrictOf(s.lot) === 1 && s.h - s.ground > 6)
  assert.ok(districtSite)
  const closeDistrict = closeStructures(group, material, [districtSite])
  camera.position.set(districtSite.x + 2, districtSite.h + 2, districtSite.z)
  closeDistrict.update(camera, 2)
  assert.equal(group.children[0].visible, true)
  const retireProbe = probeAllocations(() => closeDistrict.onReady(1))
  assert.equal(retireProbe.metrics.filterCalls, 0)
  assert.equal(retireProbe.metrics.setAllocs, 0)
  assert.equal(retireProbe.metrics.mapIterCalls, 0)
  assert.equal(group.children[0].visible, false)
  closeDistrict.dispose()
  material.dispose()
})

test('surveyDistricts high-speed harbour flight stays allocation-free while keeping resident details', async () => {
  const scene = new Scene()
  const packet = () => ({ geometry: new BufferGeometry(), map: new Texture(), scale: 1, min: [1, 2, 3] })
  const paths = { survey: [1, 3].map(id => ({ id, base: id + '/base', detail: id + '/detail' })) }
  const group = surveyDistricts(scene, paths, null, null, async () => packet())
  group.setQuality(2)
  await group.ready
  const camera = new PerspectiveCamera(54, 1.6, .14, 3500)
  const weather = { sun: new Vector3(.6, .7, -.3).normalize(), cloud: .1, night: .2, lightning: 0, wet: .4 }
  // Districts 1 and 3 overlap across x in [152.6, 186.0], z in [-105.9, -62.3].
  camera.position.set(165, 12, -45)
  camera.lookAt(165, 10, -90)
  camera.updateMatrixWorld()
  for (let k = 0; k < 3; ++k) {
    group.update(k, 1 / 60, camera, weather, { time: k })
    await tick()
  }
  const activeDetails = () => scene.children.filter(m => m.visible && m.name.endsWith('detail')).length
  assert.equal(activeDetails(), 2)

  const state = { time: 1 }
  const { metrics } = probeAllocations(() => {
    for (let k = 0; k < 60; ++k) {
      const t = 1 + k / 60
      state.time = t
      camera.position.set(165 + Math.sin(k * .1) * 14, 12, -45 + Math.cos(k * .1) * 10)
      camera.lookAt(165, 10, -90)
      camera.updateMatrixWorld()
      group.update(t, 1 / 60, camera, weather, state)
    }
  })

  assert.equal(metrics.setAllocs, 0)
  assert.equal(metrics.mapAllocs, 0)
  assert.equal(metrics.sortCalls, 0)
  assert.equal(metrics.subarrayCalls, 0)
  assert.equal(metrics.filterCalls, 0)
  assert.equal(metrics.mapIterCalls, 0)
  assert.equal(metrics.entriesCalls, 0)
  assert.equal(activeDetails(), 2)
  group.dispose()
})

test('canopyMesh and understorey rebuilds during high-speed Peak flight allocate zero subarrays or MapIterators', () => {
  const crowns = []
  const colors = []
  for (let i = 0; i < 120; ++i) {
    const x = -420 + (i % 12) * 10
    const z = 340 + Math.floor(i / 12) * 12
    crowns.push(x, 45, z, 1.2)
    colors.push(.05, .09, .03)
  }
  const shade = { horizon: () => .1 }
  const map = new Texture()
  const sunlight = { value: new Vector4(.6, .7, -.3, 1) }
  const canopy = canopyMesh(crowns, colors, shade, map, sunlight)
  const camera = new PerspectiveCamera(54, 1.6, .14, 3500)
  const weather = { windX: 3, windZ: -1 }

  // Warmup frame triggers lazy boughs geometry & instanceColor buffers.
  camera.position.set(-365, 56, 394)
  camera.lookAt(-365, 45, 420)
  camera.updateMatrixWorld()
  canopy.update(0, camera, weather)
  assert.equal(canopy.mesh.visible, true)
  assert.ok(canopy.mesh.geometry.instanceCount > 0)

  // Every frame shifts by 7u (7^2 = 49 >= 36), forcing a full canopy copy + understorey pass.
  const counts = []
  const { metrics } = probeAllocations(() => {
    for (let k = 0; k < 12; ++k) {
      camera.position.set(-410 + k * 7, 56, 360)
      camera.lookAt(-365, 45, 440)
      camera.updateMatrixWorld()
      canopy.update(1 + k / 60, camera, weather)
      counts.push(canopy.mesh.geometry.instanceCount)
    }
  })

  assert.equal(metrics.subarrayCalls, 0)
  assert.equal(metrics.mapIterCalls, 0)
  assert.equal(metrics.setAllocs, 0)
  assert.equal(metrics.mapAllocs, 0)
  assert.equal(metrics.filterCalls, 0)
  assert.equal(metrics.reduceCalls, 0)
  assert.ok(metrics.uniqueSortComparators <= 1)
  assert.ok(counts.every(n => n > 0))
  const crownArr = canopy.mesh.geometry.getAttribute('crown').array
  const lastCount = counts[counts.length - 1]
  for (let i = 0; i < lastCount * 4; i += 4) {
    assert.ok(Number.isFinite(crownArr[i]) && crownArr[i] >= -420 && crownArr[i] <= -310)
    assert.ok(Number.isFinite(crownArr[i + 1]) && crownArr[i + 2] >= 340 && crownArr[i + 2] <= 460)
  }
  canopy.mesh.geometry.dispose()
  canopy.mesh.material.dispose()
})

test('ruins high-speed flight around damaged IFC avoids replan and stream allocations with identical draw ranges', (t) => {
  t.mock.method(performance, 'now', () => 0)
  const eye = new Vector3(-145, 25, 113), goal = new Vector3(-145, 25, 140)
  const first = firstStructure(eye, goal, []).id
  const second = chunkNeighbor(first, 16)
  const scene = new Scene(), camera = new PerspectiveCamera()
  const rooms = new Texture(), patina = new Texture()
  const model = ruins(scene, { rooms: { value: rooms }, patina: { value: patina } })
  const state = { damageChunks: [] }
  applyDamage(state, first, chunkById(first).hp)
  applyDamage(state, second, chunkById(second).hp)
  const weather = { sun: new Vector3(.6, .7, -.3).normalize(), wet: .4, night: .2, cloud: .1, lightning: 0 }

  const expectedShell = [], expectedEdges = []
  const warmup = probeAllocations(() => {
    for (let s = 0; s < 6; ++s) {
      camera.position.set(-145, 25, 113 - s * 2.5)
      model.update(1 + s / 60, 1 / 60, camera, weather, state)
      expectedShell.push(scene.children[0].geometry.drawRange.count)
      expectedEdges.push(scene.children[1].geometry.drawRange.count)
    }
  })
  assert.equal(warmup.metrics.subarrayCalls, 0)
  assert.ok(expectedShell.every(n => n > 0))
  assert.ok(expectedEdges.every(n => n > 0))

  // Every step moves 2.5u (2.5^2 = 6.25 > 4), forcing plan() + shell.draw() + edges.draw() on all 10 frames.
  const pass = [4, 3, 2, 1, 0, 1, 2, 3, 4, 5]
  const observedShell = [], observedEdges = []
  const { metrics } = probeAllocations(() => {
    for (let i = 0; i < pass.length; ++i) {
      camera.position.set(-145, 25, 113 - pass[i] * 2.5)
      model.update(2 + i / 60, 1 / 60, camera, weather, state)
      observedShell.push(scene.children[0].geometry.drawRange.count)
      observedEdges.push(scene.children[1].geometry.drawRange.count)
    }
  })

  assert.equal(metrics.setAllocs, 0)
  assert.equal(metrics.mapAllocs, 0)
  assert.equal(metrics.subarrayCalls, 0)
  assert.equal(metrics.reduceCalls, 0)
  assert.equal(metrics.mapIterCalls, 0)
  assert.equal(metrics.sortCalls, pass.length)
  assert.equal(metrics.uniqueSortComparators, 1)
  for (let i = 0; i < pass.length; ++i) {
    assert.equal(observedShell[i], expectedShell[pass[i]])
    assert.equal(observedEdges[i], expectedEdges[pass[i]])
  }
  model.dispose()
  rooms.dispose()
  patina.dispose()
})

test('high-speed boost camera and spatial queries preserve exact results with zero scratch-filter allocations', () => {
  const state = createMatch('flight', .5)
  state.airspace = freeAirspace()
  const samples = [
    [0, 0], [12, 35], [-150, 125], [185, 24], [115, -135], [-120, -240],
    [-340, 440], [-415, 414], [0, -100], [320, 110], [-290, 95], [78, -44],
  ]
  for (const peak of [false, true]) {
    state.airspace.peak = peak
    state.airspace.peakHomes = peak
    for (const [x, z] of samples) {
      for (const radius of [5, 25]) {
        for (const low of [-5, 2, 18, 60]) {
          const expected = nearby(x, z, radius, undefined, state.airspace).some(b => b.h > low)
          assert.equal(hasNearbyAbove(x, z, radius, low, state.airspace), expected)
        }
      }
    }
  }
  state.airspace.peak = false
  state.airspace.peakHomes = false

  // Verify nearBuildings scratch reuse matches default fresh array output exactly.
  const scratch = []
  const freshA = nearBuildings(-150, 125, 25)
  const reusedA = nearBuildings(-150, 125, 25, scratch)
  assert.equal(reusedA, scratch)
  assert.deepEqual(reusedA, freshA)
  const freshB = nearBuildings(115, -135, 20)
  const reusedB = nearBuildings(115, -135, 20, scratch)
  assert.equal(reusedB, scratch)
  assert.deepEqual(reusedB, freshB)

  // Verify ceilingAt parity under damaged IFC tunnel floor.
  const eye = new Vector3(-150.35, 19, 90), goal = new Vector3(-150.35, 19, 143)
  const breach = firstStructure(eye, goal, [])
  assert.ok(breach)
  const dmgState = { damageChunks: [] }
  applyDamage(dmgState, breach.id, chunkById(breach.id).hp)
  const cell = chunkById(breach.id)
  const tunnelCeil = ceilingAt(cell.x, cell.z, .31, dmgState.damageChunks, cell.y - cell.h * .4, state.airspace)
  assert.ok(Number.isFinite(tunnelCeil))
  const tunnelFloor = floorAt(cell.x, cell.z, .31, dmgState.damageChunks, cell.y, 3.2, state.airspace)
  assert.ok(Number.isFinite(tunnelFloor))

  // Measure chase + cameraLead + floorAt + obstruction across 40 boosting frames in dense Central.
  const dt = 1 / 60
  const pilot = join(state, 0, 0, 'Vector')
  Object.assign(pilot, { x: 185, y: 18, z: 24, yaw: -1.34, pitch: -.03 })
  const camera = new PerspectiveCamera(54, 1.6, .14, 3500)
  const follow = chase(camera)
  const pivot = new Vector3()
  const input = { mx: 0, mz: 1, yaw: -1.34, pitch: -.03, boost: true, jump: false }
  const events = []
  let clearanceOk = true
  // Warm up 5 frames so boost sprint reaches high speed.
  for (let i = 0; i < 5; ++i) {
    step(state, [input], dt)
    state.events.length = 0
    follow.update(pilot, input, dt, events, i * dt, state)
  }
  const totals = {
    filterCalls: 0, setAllocs: 0, mapAllocs: 0,
    subarrayCalls: 0, mapIterCalls: 0, vector3CloneCalls: 0,
  }
  for (let i = 5; i < 45; ++i) {
    step(state, [input], dt)
    state.events.length = 0
    const { metrics } = probeAllocations(() => {
      follow.update(pilot, input, dt, events, i * dt, state)
      pivot.set(pilot.x, pilot.y + 1.6, pilot.z)
      if (obstruction(pivot, camera.position, .24, state.damageChunks, state.airspace) !== 1) {
        clearanceOk = false
      }
    })
    totals.filterCalls += metrics.filterCalls
    totals.setAllocs += metrics.setAllocs
    totals.mapAllocs += metrics.mapAllocs
    totals.subarrayCalls += metrics.subarrayCalls
    totals.mapIterCalls += metrics.mapIterCalls
    totals.vector3CloneCalls += metrics.vector3CloneCalls
  }

  assert.equal(clearanceOk, true)
  assert.equal(totals.filterCalls, 0)
  assert.equal(totals.setAllocs, 0)
  assert.equal(totals.mapAllocs, 0)
  assert.equal(totals.subarrayCalls, 0)
  assert.equal(totals.mapIterCalls, 0)
  assert.equal(totals.vector3CloneCalls, 0)
})

test('atmosphere, shore crowns, crowds, neon, cockpit motion and flight FX avoid hot-path allocations', () => {
  // 1. weather.mjs climateAt + atmosphere.mjs update
  const climateOut = [0, 0, 0, 0]
  for (const mode of ['sun', 'sunset', 'night', 'storm', 'dynamic']) {
    for (const t of [0, 50, 120, 210]) {
      const ref = climateAt(t, mode)
      const reused = climateAt(t, mode, climateOut)
      assert.equal(reused, climateOut)
      assert.deepEqual(reused, ref)
    }
  }
  const skyScene = new Scene(), skyTex = new Texture(), skyCam = new PerspectiveCamera()
  const sky = atmosphere(skyScene, skyTex, null, null)
  const me = { id: 0, team: 0, hp: 100, maxHp: 100, x: 115, y: 12, z: -135, vx: 30, vy: 2, vz: -40, yaw: 0, pitch: 0, dashing: true, invuln: 1, shield: 0, weapon: 2, guard: 0 }
  const skyProbe = probeAllocations(() => {
    for (let k = 0; k < 60; ++k) sky.update(k / 60, 1 / 60, skyCam, 'dynamic', me, false, false)
  })
  assert.equal(skyProbe.metrics.entriesCalls, 0)
  assert.equal(skyProbe.metrics.setAllocs, 0)
  assert.equal(skyProbe.metrics.mapAllocs, 0)
  assert.ok(Number.isFinite(sky.weather.cloud) && Number.isFinite(sky.weather.wet))
  skyTex.dispose()

  // 2. helmetMotion optional output reuse parity
  const motionA = helmetMotion(), motionB = helmetMotion()
  const out = { head: null, muzzle: 0, flash: null, lean: 0, light: 0, alarm: 0 }
  const ev = [{ type: 'shot', weapon: 2, id: 0, hand: 1 }]
  for (let k = 0; k < 10; ++k) {
    const a = motionA.update(me, 1 / 60, k === 0 ? ev : [], false)
    const b = motionB.update(me, 1 / 60, k === 0 ? ev : [], false, out)
    assert.equal(b, out)
    assert.equal(b.lean, a.lean)
    assert.equal(b.light, a.light)
    assert.equal(b.alarm, a.alarm)
    assert.equal(b.muzzle, a.muzzle)
    assert.deepEqual(b.head.toArray(), a.head.toArray())
  }

  // 3. shore-crown closeTrees deterministic comparator and pooling
  const treeGroup = new Group()
  const treeSites = []
  const trees = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 30)
  const mat = new Matrix4(), col = new Color(1, 1, 1)
  for (let i = 0; i < 30; ++i) {
    const x = (i % 6) * 4 - 10, z = Math.floor(i / 6) * 4 - 10
    treeSites.push({ x, y: 0, z, size: 3 })
    mat.makeTranslation(x, 0, z)
    trees.setMatrixAt(i, mat)
    trees.setColorAt(i, col)
  }
  trees.count = 30
  let rng = 12345
  const rand = () => ((rng = Math.imul(rng, 1664525) + 1013904223 >>> 0) / 4294967296)
  const crowns = closeTrees(treeGroup, trees, treeSites, { value: new Vector3() }, rand)
  const treeCam = new PerspectiveCamera()
  treeCam.position.set(-12, 4, -4)
  crowns.update(treeCam)
  const crownProbe = probeAllocations(() => {
    for (let k = 0; k < 10; ++k) {
      treeCam.position.set(-10 + k * 1.5, 4, -4)
      crowns.update(treeCam)
    }
  })
  assert.equal(crownProbe.metrics.sortCalls, 10)
  assert.equal(crownProbe.metrics.uniqueSortComparators, 1)
  assert.equal(crownProbe.metrics.setAllocs, 0)
  assert.equal(crownProbe.metrics.mapAllocs, 0)
  assert.ok(treeGroup.children[0].count > 0)
  trees.geometry.dispose()
  trees.material.dispose()
  treeGroup.children[0].geometry.dispose()
  treeGroup.children[0].material.dispose()

  // 4. neon store.row uses Float32Array and activates without collection allocations
  const neonScene = new Scene(), art = neon(neonScene)
  const neonMap = neonScene.userData.neonMap
  assert.ok(neonMap.stores.length > 0)
  assert.ok(neonMap.stores.every(s => s.row instanceof Float32Array && s.row.length === 16))
  const neonCam = new PerspectiveCamera(52, 16 / 9, .14, 3500)
  const neonWeather = { night: 1, cloud: .2, wet: .7, windX: 3, windZ: -1 }
  neonCam.position.set(115, 2.5, -138)
  neonCam.lookAt(114.75, 2.32, -140.74)
  neonCam.updateMatrixWorld()
  art.update(1, 1 / 60, neonCam, neonWeather)
  const neonProbe = probeAllocations(() => {
    for (let k = 0; k < 10; ++k) {
      neonCam.position.set(115 + (k + 1) * 2, 2.5, -138)
      neonCam.updateMatrixWorld()
      art.update(1 + k / 60, 1 / 60, neonCam, neonWeather)
    }
  })
  assert.equal(neonProbe.metrics.setAllocs, 0)
  assert.equal(neonProbe.metrics.mapAllocs, 0)
  assert.equal(neonProbe.metrics.subarrayCalls, 0)
  art.dispose()

  // 5. crowds steady-state flight frames avoid collection allocations
  const crowdScene = new Scene(), crowdSys = crowds(crowdScene)
  const crowdCam = new PerspectiveCamera(46, 16 / 9, .14, 3500)
  const storm = { rain: 1, wet: 1, cloud: .87, night: .3, windX: 7, windZ: -5, sun: new Vector3(.65, .53, -.57) }
  const walkerMe = { x: 74, y: 2, z: -44 }
  const crowdState = { flight: true, players: [walkerMe] }
  crowdCam.position.set(71.82, -.61, -44.09)
  crowdCam.lookAt(77.8, -.756, -44.48)
  crowdCam.updateMatrixWorld()
  // Warm up wardrobe cache for visible walkers.
  crowdSys.update(4.6, 1 / 60, crowdCam, storm, crowdState, walkerMe)
  assert.equal(crowdScene.children[0].visible, true)
  const crowdProbe = probeAllocations(() => {
    for (let k = 0; k < 20; ++k) {
      crowdSys.update(4.6 + k / 60, 1 / 60, crowdCam, storm, crowdState, walkerMe)
    }
  })
  assert.equal(crowdProbe.metrics.setAllocs, 0)
  assert.equal(crowdProbe.metrics.mapAllocs, 0)
  assert.equal(crowdProbe.metrics.subarrayCalls, 0)
  assert.ok(crowdProbe.metrics.uniqueSortComparators <= 1)
  crowdSys.dispose()

  // 6. fx-flight reuses caller-owned anchor Vector3 scratch buffers across frames
  const fxScene = new Scene()
  let anchorCalls = 0, outVectorCalls = 0, ringCalls = 0
  const distinctOuts = new Set()
  const fx = flight(fxScene, { line() {}, sprite() {}, ring() { ringCalls++ } }, (_id, _name, outVec) => {
    anchorCalls++
    if (outVec instanceof Vector3) {
      outVectorCalls++
      distinctOuts.add(outVec)
      return outVec.set(115, 14, -135)
    }
    return new Vector3(115, 14, -135)
  })
  const fxCam = new PerspectiveCamera()
  fxCam.position.set(115, 16, -125)
  const fxState = { players: [me], damageChunks: [] }
  const fxProbe = probeAllocations(() => {
    for (let k = 0; k < 10; ++k) {
      fx.update(fxState, me, 1 + k / 60, fxCam, false, false)
    }
  })
  assert.equal(anchorCalls, 40)
  assert.equal(outVectorCalls, 40)
  assert.equal(distinctOuts.size, 2)
  assert.equal(ringCalls, 20)
  assert.equal(fxProbe.metrics.setAllocs, 0)
  assert.equal(fxProbe.metrics.mapAllocs, 0)
  assert.equal(fxProbe.metrics.subarrayCalls, 0)
  assert.equal(fxProbe.metrics.vector3CloneCalls, 0)
  fx.dispose()
})
