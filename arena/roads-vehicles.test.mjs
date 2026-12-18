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
