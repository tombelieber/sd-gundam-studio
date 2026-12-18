import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { tramCars } from './tram-cars.mjs'
import { tramBody, tramMotion, journey, layover } from './tram-motion.mjs'

const getWorldAxes = (mat) => {
  const pos = new T.Vector3()
  const quat = new T.Quaternion()
  const scale = new T.Vector3()
  mat.decompose(pos, quat, scale)
  return {
    pos,
    x: new T.Vector3(1, 0, 0).applyQuaternion(quat),
    y: new T.Vector3(0, 1, 0).applyQuaternion(quat),
    z: new T.Vector3(0, 0, 1).applyQuaternion(quat),
    mat,
  }
}

test('tramCars builds single 4-instance 6th-gen funicular fleet strictly within clearance envelope', () => {
  const mesh = tramCars()
  assert.equal(mesh.isInstancedMesh, true)
  assert.equal(mesh.count, 4)
  assert.equal(mesh.castShadow, false)
  assert.equal(mesh.receiveShadow, true)
  assert.equal(mesh.frustumCulled, false)
  assert.equal(mesh.material.customProgramCacheKey(), 'peakTramCar_v1')

  const pos = mesh.geometry.getAttribute('position')
  const nrm = mesh.geometry.getAttribute('normal')
  const col = mesh.geometry.getAttribute('color')
  const part = mesh.geometry.getAttribute('partAttr')
  const state = mesh.geometry.getAttribute('aCarState')
  assert.ok(pos && nrm && col && part && state)
  assert.equal(nrm.count, pos.count)
  assert.equal(col.count, pos.count)
  assert.equal(part.count, pos.count)
  assert.equal(state.count, 4)

  const triCount = pos.count / 3
  assert.ok(triCount > 200 && triCount < 3500, `expected compact car geometry < 3500 tris, got ${triCount}`)

  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox
  assert.ok(box.min.x >= -0.285 && box.max.x <= 0.285, `width overflow: [${box.min.x}, ${box.max.x}]`)
  assert.ok(box.min.y >= 0.004 && box.max.y <= 0.680, `height overflow: [${box.min.y}, ${box.max.y}]`)
  assert.ok(box.min.z >= -1.650 && box.max.z <= 1.650, `length overflow: [${box.min.z}, ${box.max.z}]`)

  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <emissivemap_fragment>',
  }
  mesh.material.onBeforeCompile(shader)
  assert.ok(shader.uniforms.uNight)
  assert.ok(shader.vertexShader.includes('aCarState') && shader.vertexShader.includes('partAttr'))
  assert.ok(shader.fragmentShader.includes('uNight') && shader.fragmentShader.includes('vTramLocal'))

  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('tramCars orients coupled pairs cleanly along rails, connects gangways, and clears passing loop', () => {
  const mesh = tramCars()
  const mat = new T.Matrix4()
  const mPose = {}
  const bPose = {}
  const state = mesh.geometry.getAttribute('aCarState')

  for (const t of [15, 180, 365, journey + layover + 20]) {
    mesh.userData.update(t, { night: t === 365 ? 1 : 0, rain: 0 })
    const cars = [[], []]
    for (let lane = 0; lane < 2; lane++) {
      tramMotion(t, lane, mPose)
      for (let unit = 0; unit < 2; unit++) {
        const idx = lane * 2 + unit
        mesh.getMatrixAt(idx, mat)
        const axes = getWorldAxes(mat.clone())
        cars[lane].push(axes)
        tramBody(lane, mPose.s, unit, bPose)

        const tangent = new T.Vector3(bPose.tx, bPose.ty, bPose.tz).normalize()
        const expectedZ = unit === 1 ? tangent : tangent.clone().negate()
        assert.ok(axes.z.dot(expectedZ) > 0.9999, `wrong heading at t=${t}, lane=${lane}, unit=${unit}`)
        assert.ok(axes.y.y > 0.85, `roof inverted/tilted at t=${t}`)

        // Door side sign aligns +1 with -rx (open platform side)
        const rightWorld = new T.Vector3(bPose.rx, 0, bPose.rz)
        const doorDirWorld = axes.x.clone().multiplyScalar(state.getZ(idx))
        assert.ok(doorDirWorld.dot(rightWorld) < -0.95, `doors facing away from -rx platform at lane=${lane}, unit=${unit}`)
      }
      // Inner gangway bellows (-Z ends) meet seamlessly between unit 0 and unit 1
      const g0 = new T.Vector3(0, 0.3, -1.63).applyMatrix4(cars[lane][0].mat)
      const g1 = new T.Vector3(0, 0.3, -1.63).applyMatrix4(cars[lane][1].mat)
      assert.ok(g0.distanceTo(g1) < 0.08, `gangway gap too large (${g0.distanceTo(g1)}) at t=${t}, lane=${lane}`)
    }

    if (t === 180) {
      // Check minimum 2D separation between all corner points of Lane 0 vs Lane 1 at the passing loop
      const corners = []
      for (const sx of [-0.28, 0.28]) for (const sz of [-1.64, 1.64]) corners.push(new T.Vector3(sx, 0.3, sz))
      let minDist = Infinity
      for (const u0 of cars[0]) {
        for (const u1 of cars[1]) {
          for (const c0 of corners) {
            const p0 = c0.clone().applyMatrix4(u0.mat)
            for (const c1 of corners) {
              const p1 = c1.clone().applyMatrix4(u1.mat)
              minDist = Math.min(minDist, Math.hypot(p0.x - p1.x, p0.z - p1.z))
            }
          }
        }
      }
      assert.ok(minDist > 0.20, `passing loop corner clearance too small: ${minDist}`)
    }
  }

  // Verify headlamp polarity flips cleanly between downhill run (t=15) and uphill return (t=415) and doors open on dwell
  mesh.userData.update(15, null)
  assert.equal(state.getX(0), -1) // lane 0 downhill: unit 0 trailing, unit 1 leading
  assert.equal(state.getX(1), 1)
  assert.equal(state.getY(0), 0)

  mesh.userData.update(365, { night: 0.9, rain: 0 })
  assert.equal(state.getX(0), 0) // dwell
  assert.ok(state.getY(0) > 0.99, `expected doors open on dwell, got ${state.getY(0)}`)

  mesh.userData.update(journey + layover + 15, null)
  assert.equal(state.getX(0), 1) // lane 0 uphill: unit 0 leading, unit 1 trailing
  assert.equal(state.getX(1), -1)

  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('tramCars derails, chars, extinguishes lights at dmg >= 120 and auto-replenishes at dmg === 0', () => {
  const mesh = tramCars()
  const matIntact = new T.Matrix4()
  const matWreck = new T.Matrix4()
  const matLater = new T.Matrix4()
  const matRestored = new T.Matrix4()
  const state = mesh.geometry.getAttribute('aCarState')

  // Intact baseline at t = 15
  mesh.userData.update(15, { night: 1, rain: 0 }, [])
  mesh.getMatrixAt(1, matIntact)
  const intactAxes = getWorldAxes(matIntact.clone())
  assert.equal(state.getX(1), 1)
  assert.equal(state.getW(1), 0)

  // Destroy lane 0 unit 1 (id = 101_001, HP = 120)
  mesh.userData.update(15, { night: 1, rain: 0 }, [[101_001, 120]])
  assert.equal(mesh.count, 4)
  mesh.getMatrixAt(1, matWreck)
  const wreckAxes = getWorldAxes(matWreck.clone())
  assert.equal(state.getX(1), 0)
  assert.equal(state.getY(1), 0)
  assert.equal(state.getW(1), 1)
  assert.equal(state.getW(0), 0)
  assert.equal(state.getW(2), 0)
  assert.equal(state.getW(3), 0)
  assert.ok(wreckAxes.y.dot(intactAxes.y) < 0.99, 'expected derailed unit to tilt away from upright')
  assert.ok(wreckAxes.pos.distanceTo(intactAxes.pos) > 0.05, 'expected slight derail offset')

  // Remains frozen at impact derail pose as simTime advances while undamaged units keep moving
  const matUnit0Before = new T.Matrix4()
  mesh.getMatrixAt(0, matUnit0Before)
  mesh.userData.update(45, { night: 1, rain: 0 }, [[101_001, 120]])
  mesh.getMatrixAt(1, matLater)
  assert.ok(matLater.equals(matWreck), 'expected wrecked unit to stay frozen at impact pose')
  const matUnit0After = new T.Matrix4()
  mesh.getMatrixAt(0, matUnit0After)
  assert.ok(!matUnit0After.equals(matUnit0Before), 'expected undamaged coupled unit to keep moving')

  // Auto-replenish cleanly when dmg === 0
  mesh.userData.update(60, { night: 1, rain: 0 }, [])
  mesh.getMatrixAt(1, matRestored)
  const restoredAxes = getWorldAxes(matRestored.clone())
  const mPose = {}
  const bPose = {}
  tramMotion(60, 0, mPose)
  tramBody(0, mPose.s, 1, bPose)
  assert.equal(state.getW(1), 0)
  assert.equal(state.getX(1), 1)
  assert.ok(restoredAxes.pos.distanceTo(new T.Vector3(bPose.x, bPose.y, bPose.z)) < 1e-4, 'expected replenished unit to resume live rail pose')
  assert.ok(restoredAxes.y.y > 0.85, 'expected replenished unit to be upright')

  mesh.geometry.dispose()
  mesh.material.dispose()
})
