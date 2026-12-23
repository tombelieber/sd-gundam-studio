import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { roadLines } from './roads-data.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { publicWays, tramRoutes } from './roads-rail.mjs'
import { stopPlan } from './roads-stops.mjs'
import { eastCorridor } from './roads-east.mjs'
import { roadLight } from './roads-lighting.mjs'
import { roadTraffic } from './roads-vehicles.mjs'
import {
  PARKED_BUSES,
  getHeadlessTraffic,
  sampleRoadCarPose,
} from './road-vehicle-layout.mjs'
import { bridgeAt, bridgeSpans, BRIDGE_HP } from './roads-bridges.mjs'
import { roads } from './roads.mjs'
import { createBreachField } from './breach-field.mjs'

const CHARRED_COLOR = new T.Color(0x161412)

function setupTraffic() {
  const group = new T.Group()
  const network = streetNetwork(roadLines)
  const paths = publicWays()
  const trams = tramRoutes(paths)
  const plan = stopPlan(network, trams)
  const extension = eastCorridor()
  const wet = { value: 0 }
  const night = { value: 0 }
  const quality = { value: 2 }
  const lighting = roadLight(wet, night, quality, null)
  const move = roadTraffic(group, network, night, trams, [], plan, lighting, null, extension)
  // group.children: [glowMesh, cars, buses, rail, detailedCars, detailedBuses, detailedRail]
  const batches = group.children.filter(c => c.isInstancedMesh)
  return { group, move, batches, lighting }
}

function makeCameraAt(x, y, z) {
  const camera = new T.PerspectiveCamera(60, 1.6, 0.1, 400)
  camera.position.set(x, y + 6, z + 10)
  camera.lookAt(x, y, z)
  camera.updateMatrixWorld(true)
  camera.updateProjectionMatrix()
  return camera
}

function findInstanceNear(batches, x, y, z, tol = 0.05) {
  const mat = new T.Matrix4()
  const pos = new T.Vector3()
  const quat = new T.Quaternion()
  const scale = new T.Vector3()
  const color = new T.Color()
  for (const batch of batches) {
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, mat)
      mat.decompose(pos, quat, scale)
      if (Math.hypot(pos.x - x, pos.y - y, pos.z - z) <= tol) {
        batch.getColorAt(i, color)
        const driveAttr = batch.geometry.attributes.drive
        const drive = driveAttr
          ? [driveAttr.getX(i), driveAttr.getY(i), driveAttr.getZ(i), driveAttr.getW(i)]
          : null
        return {
          batch,
          index: i,
          pos,
          quat,
          up: new T.Vector3(0, 1, 0).applyQuaternion(quat),
          color,
          drive,
        }
      }
    }
  }
  return null
}

function colorsClose(a, b, eps = 1e-3) {
  return Math.abs(a.r - b.r) < eps && Math.abs(a.g - b.g) < eps && Math.abs(a.b - b.b) < eps
}

test('parked Central bus wrecks with tilt + charred color at dmg >= 70 and auto-replenishes at dmg === 0', () => {
  const { move, batches } = setupTraffic()
  const bus = PARKED_BUSES[0] // chunkId = 102_000, hp = 70
  const cam = makeCameraAt(bus.x, bus.y, bus.z)

  // Intact baseline
  move(10, cam, 2, false, [])
  const intact = findInstanceNear(batches, bus.x, bus.y, bus.z, 0.02)
  assert.ok(intact, 'expected parked bus to be rendered intact')
  assert.ok(intact.up.y > 0.999, `expected intact parked bus upright, got up.y=${intact.up.y}`)
  assert.ok(colorsClose(intact.color, new T.Color(bus.colorHex)), 'expected original livery color')

  // Wrecked at dmg = 70
  move(10, cam, 2, false, [[bus.chunkId, 70]])
  const wrecked = findInstanceNear(batches, bus.x, bus.y, bus.z, 0.02)
  assert.ok(wrecked, 'expected wrecked parked bus to remain rendered at impact pose')
  assert.ok(wrecked.up.y < 0.97, `expected wrecked tilt (roll ±0.25, pitch ±0.12), got up.y=${wrecked.up.y}`)
  assert.ok(colorsClose(wrecked.color, CHARRED_COLOR), 'expected charred instanceColor 0x161412')
  if (wrecked.drive) {
    assert.equal(wrecked.drive[0], 0)
    assert.equal(wrecked.drive[1], 0)
    assert.equal(wrecked.drive[2], 0)
  }

  // Auto-replenish at dmg === 0
  move(20, cam, 2, false, [])
  const restored = findInstanceNear(batches, bus.x, bus.y, bus.z, 0.02)
  assert.ok(restored, 'expected replenished parked bus')
  assert.ok(restored.up.y > 0.999, 'expected replenished parked bus upright again')
  assert.ok(colorsClose(restored.color, new T.Color(bus.colorHex)), 'expected restored livery color')
})

test('moving road taxi freezes at impact pose, tilts, chars, zeroes drive at dmg >= 40 and auto-replenishes', () => {
  const { move, batches } = setupTraffic()
  const { baseRoutes } = getHeadlessTraffic()

  // Pick a moving taxi (non-bus, non-control so it moves smoothly between t=10 and t=25)
  let targetRoute = null
  let targetCar = null
  for (const r of baseRoutes) {
    for (const c of r.cars) {
      if (!c.bus && !c.control && Math.abs(c.velocity) > 1.2) {
        targetRoute = r
        targetCar = c
        break
      }
    }
    if (targetCar) break
  }
  assert.ok(targetCar && targetCar.chunkId >= 102_003 && targetCar.hp === 40)

  const pose10 = {}
  sampleRoadCarPose(targetRoute, targetCar, 10, pose10)
  const cam10 = makeCameraAt(pose10.x, pose10.y, pose10.z)

  // Intact at t = 10
  move(10, cam10, 2, false, [])
  const intact = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(intact, 'expected moving taxi rendered at deterministic headless pose')
  assert.ok(intact.up.y > 0.98, 'expected intact taxi upright')
  assert.ok(!colorsClose(intact.color, CHARRED_COLOR), 'expected non-charred taxi color')

  // Destroy at t = 10 (dmg = 40)
  move(10, cam10, 2, false, [[targetCar.chunkId, 40]])
  const wrecked = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(wrecked, 'expected wrecked taxi at impact pose')
  assert.ok(wrecked.up.y < 0.97, `expected wrecked tilt, got up.y=${wrecked.up.y}`)
  assert.ok(colorsClose(wrecked.color, CHARRED_COLOR), 'expected charred taxi color')
  assert.ok(wrecked.drive, 'expected close-range taxi in detailed batch with drive attr')
  assert.equal(wrecked.drive[0], 0, 'expected zero wheel spin on wrecked taxi')
  assert.equal(wrecked.drive[1], 0, 'expected zero brake light on wrecked taxi')
  assert.equal(wrecked.drive[2], 0, 'expected zero speed on wrecked taxi')

  // Advance to t = 25 while still wrecked: stays frozen at t = 10 impact pose
  move(25, cam10, 2, false, [[targetCar.chunkId, 40]])
  const frozen = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(frozen, 'expected wrecked taxi to stay frozen at impact pose as simTime advances')
  assert.ok(colorsClose(frozen.color, CHARRED_COLOR))

  // Auto-replenish at dmg === 0: resumes live pose at t = 25
  const pose25 = {}
  sampleRoadCarPose(targetRoute, targetCar, 25, pose25)
  assert.ok(Math.hypot(pose25.x - pose10.x, pose25.z - pose10.z) > 1.0, 'expected live pose to have moved')
  const cam25 = makeCameraAt(pose25.x, pose25.y, pose25.z)
  move(25, cam25, 2, false, [])
  const restored = findInstanceNear(batches, pose25.x, pose25.y, pose25.z, 0.05)
  assert.ok(restored, 'expected replenished taxi at live t=25 pose')
  assert.ok(restored.up.y > 0.98, 'expected replenished taxi upright')
  assert.ok(!colorsClose(restored.color, CHARRED_COLOR), 'expected restored taxi livery color')
})

test('Ding Ding Island Tram wrecks at dmg >= 80, stays frozen, and auto-replenishes at dmg === 0', () => {
  const { move, batches } = setupTraffic()
  const { trams } = getHeadlessTraffic()

  const pose10 = {}
  let targetRoute = null
  let targetTram = null
  for (const r of trams) {
    for (const c of r.cars) {
      sampleRoadCarPose(r, c, 10, pose10)
      if (Math.abs(pose10.x) < 400) {
        targetRoute = r
        targetTram = c
        break
      }
    }
    if (targetTram) break
  }
  assert.ok(targetTram && targetTram.chunkId >= 101_100 && targetTram.chunkId < 102_000 && targetTram.hp === 80)

  const cam10 = makeCameraAt(pose10.x, pose10.y, pose10.z)
  move(10, cam10, 2, false, [])
  const intact = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(intact, 'expected Ding Ding tram rendered at headless pose')
  assert.ok(intact.up.y > 0.98)

  // Wreck at dmg = 80
  move(10, cam10, 2, false, [[targetTram.chunkId, 80]])
  const wrecked = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(wrecked, 'expected wrecked Ding Ding tram at impact pose')
  assert.ok(wrecked.up.y < 0.97, `expected wrecked tilt, got up.y=${wrecked.up.y}`)
  assert.ok(colorsClose(wrecked.color, CHARRED_COLOR), 'expected charred tram color')
  if (wrecked.drive) {
    assert.equal(wrecked.drive[0], 0)
    assert.equal(wrecked.drive[1], 0)
    assert.equal(wrecked.drive[2], 0)
  }

  // Frozen at t = 30
  move(30, cam10, 2, false, [[targetTram.chunkId, 80]])
  const frozen = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.05)
  assert.ok(frozen, 'expected wrecked Ding Ding tram to remain frozen at impact pose')

  // Auto-replenish at dmg === 0
  const pose30 = {}
  sampleRoadCarPose(targetRoute, targetTram, 30, pose30)
  const cam30 = makeCameraAt(pose30.x, pose30.y, pose30.z)
  move(30, cam30, 2, false, [])
  const restored = findInstanceNear(batches, pose30.x, pose30.y, pose30.z, 0.05)
  assert.ok(restored, 'expected replenished Ding Ding tram at live t=30 pose')
  assert.ok(restored.up.y > 0.98)
  assert.ok(!colorsClose(restored.color, CHARRED_COLOR))
})

test('elevated vehicle drops into breached bridge gap, wrecks, and recovers when bridge repairs', () => {
  const { move, batches } = setupTraffic()
  const { baseRoutes } = getHeadlessTraffic()

  // Find an elevated moving vehicle directly over a known bridgeSpan at t = 10
  const pose10 = {}
  let targetRoute = null
  let targetCar = null
  let targetSpan = null
  for (const r of baseRoutes) {
    for (const c of r.cars) {
      sampleRoadCarPose(r, c, 10, pose10)
      if (pose10.y < 0.8) continue
      const deck = bridgeAt(pose10.x, pose10.z, 0.15, null, null)
      if (deck < pose10.y - 0.35) continue
      const span = bridgeSpans.find(s =>
        Math.abs(pose10.x - s.x) <= s.w * 0.5 &&
        Math.abs(pose10.z - s.z) <= s.d * 0.5 &&
        Math.abs(pose10.y - s.y) <= s.h + 0.6
      )
      if (!span) continue
      // Confirm breaching this span actually drops bridgeAt at this point
      if (bridgeAt(pose10.x, pose10.z, 0.15, null, [[span.id, BRIDGE_HP]]) < pose10.y - 0.35) {
        targetRoute = r
        targetCar = c
        targetSpan = span
        break
      }
    }
    if (targetCar) break
  }
  assert.ok(targetCar && targetSpan, 'expected an elevated vehicle above a breachable bridge span')

  const cam = makeCameraAt(pose10.x, pose10.y, pose10.z)
  // Intact baseline at t = 10
  move(10, cam, 2, false, [])
  const intact = findInstanceNear(batches, pose10.x, pose10.y, pose10.z, 0.08)
  assert.ok(intact, 'expected elevated vehicle intact on viaduct')
  assert.ok(!colorsClose(intact.color, CHARRED_COLOR))

  // Breach the bridge span at t = 10, then advance to t = 11.2 so gravity drops the vehicle
  const damage = [[targetSpan.id, BRIDGE_HP]]
  move(10, cam, 2, false, damage)
  move(11.2, cam, 2, false, damage)

  // Find the fallen vehicle at (pose10.x, *, pose10.z) with lower y
  const mat = new T.Matrix4()
  const pos = new T.Vector3()
  const quat = new T.Quaternion()
  const scale = new T.Vector3()
  const color = new T.Color()
  let fallen = null
  for (const batch of batches) {
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, mat)
      mat.decompose(pos, quat, scale)
      if (Math.hypot(pos.x - pose10.x, pos.z - pose10.z) <= 0.08 && pos.y < pose10.y - 0.4) {
        batch.getColorAt(i, color)
        fallen = { pos: pos.clone(), up: new T.Vector3(0, 1, 0).applyQuaternion(quat), color: color.clone() }
        break
      }
    }
    if (fallen) break
  }
  assert.ok(fallen, `expected elevated vehicle to drop below deck y=${pose10.y}`)
  assert.ok(fallen.up.y < 0.97, `expected fallen vehicle tilted, got up.y=${fallen.up.y}`)
  assert.ok(colorsClose(fallen.color, CHARRED_COLOR), 'expected fallen vehicle charred')

  // Repair bridge (damageChunks = []): vehicle cleanly resumes live traffic at t = 20
  const pose20 = {}
  sampleRoadCarPose(targetRoute, targetCar, 20, pose20)
  const cam20 = makeCameraAt(pose20.x, pose20.y, pose20.z)
  move(20, cam20, 2, false, [])
  const restored = findInstanceNear(batches, pose20.x, pose20.y, pose20.z, 0.08)
  assert.ok(restored, 'expected vehicle to resume live viaduct traffic after bridge repair')
  assert.ok(!colorsClose(restored.color, CHARRED_COLOR))
})

test('roads-surface, roads-furniture, and tram-overpass patch materials with scene breachField', () => {
  const scene = new T.Scene()
  const breach = createBreachField(scene)
  const city = roads(scene, null)
  city.surveyPeak(true)

  const group = scene.children.find(c => c.name === 'Victoria Harbour streets')
  assert.ok(group)
  const surf = group.children.find(c => c.name === 'City roads · lane markings')
  const viaducts = group.children.find(c => c.name === 'Viaducts · fascia and pier caps')
  const furniture = group.children.find(c => c.name === 'Tunnel portals · guide signs · streetlights')
  const overpass = group.children.find(c => c.name === 'Magazine Gap and MacDonnell Road crossings')

  assert.ok(surf && viaducts && furniture && overpass, 'expected all infrastructure meshes')
  assert.ok(surf.material.customProgramCacheKey().includes('|breach-vRoad-'), 'asphalt patched with breachField')
  assert.ok(viaducts.material.customProgramCacheKey().includes('|breach-'), 'viaducts patched with breachField')
  assert.ok(viaducts.customDepthMaterial?.customProgramCacheKey().includes('|breach-'), 'viaducts shadow depth patched')
  assert.equal(viaducts.material.side, T.DoubleSide)
  assert.ok(furniture.material.customProgramCacheKey().includes('|breach-'), 'furniture patched with breachField')
  assert.ok(overpass.material.customProgramCacheKey().includes('|breach-'), 'tram overpass patched with breachField')
  assert.equal(overpass.material.side, T.DoubleSide)

  city.dispose()
  breach.dispose()
})

test('roadTraffic deduplicates WebGPU _wgInstStorage/_wgInstColorStorage active-slice uploads', () => {
  const { move, batches } = setupTraffic()
  const bus = PARKED_BUSES[0]
  const cam = makeCameraAt(bus.x, bus.y, bus.z)
  const mkStorage = () => ({
    needsUpdate: false,
    updateRanges: [],
    clearUpdateRanges() { this.updateRanges.length = 0 },
    addUpdateRange(start, count) { this.updateRanges.push({ start, count }) },
  })
  const prevVers = new Map()
  for (const batch of batches) {
    batch.userData._wgInstStorage = mkStorage()
    batch.userData._wgInstColorStorage = mkStorage()
    prevVers.set(batch, { mat: batch.instanceMatrix.version, col: batch.instanceColor.version })
  }
  move(10, cam, 2, false, [])
  let activeBatches = 0
  for (const batch of batches) {
    const prev = prevVers.get(batch)
    if (batch.count > 0) {
      activeBatches++
      assert.equal(batch.userData._wgInstStorage.needsUpdate, true)
      assert.deepEqual(batch.userData._wgInstStorage.updateRanges, [{ start: 0, count: batch.count * 16 }])
      assert.equal(batch.userData._wgInstColorStorage.needsUpdate, true)
      assert.deepEqual(batch.userData._wgInstColorStorage.updateRanges, [{ start: 0, count: batch.count * 3 }])
      assert.equal(batch.instanceMatrix.version, prev.mat, 'roadTraffic must skip duplicate instanceMatrix upload on WebGPU')
      assert.equal(batch.instanceColor.version, prev.col, 'roadTraffic must skip duplicate instanceColor upload on WebGPU')
    }
  }
  assert.ok(activeBatches > 0, 'expected at least one visible vehicle batch')
})
