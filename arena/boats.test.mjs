import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { isLand } from './shore.mjs'
import { DECK_X, DECK_Z } from './map.mjs'
import { lanes, hulls } from './boats-routes.mjs'
import { boats } from './boats.mjs'
import { boatChunkId, boatHp } from './dynamic-destructibles.mjs'
import { seaLevel } from './water-height.mjs'

test('the complete harbour routes keep hulls apart and clear of the shore and arena', () => {
  const cells = new Map(), p = {}
  for (const lane of lanes) {
    const { length, beam } = hulls[lane.type]
    // Enclose the vessel and allow one second of travel between route samples.
    const radius = Math.hypot(length,beam)/2 + 1.5
    for (let t=0; t<lane.period; t++) {
      lane.sample(t,p)
      const { x,z,dx,dz } = p
      assert.ok(Math.abs(Math.hypot(dx,dz)-1) < 1e-8)
      assert.ok(Math.abs(x) > DECK_X + radius || Math.abs(z) > DECK_Z + radius)
      assert.ok(!isLand(x,z))
      // Reserve every 2.5-unit cell in the swept envelope for the whole trip,
      // so changing the departure phases cannot cause a pair to cross.
      const unit = 2.5
      for(let i=Math.floor((x-radius)/unit);i<=Math.floor((x+radius)/unit);i++) {
        for(let j=Math.floor((z-radius)/unit);j<=Math.floor((z+radius)/unit);j++) {
          const key = i + 1024*j
          assert.ok(!isLand((i+.5)*unit,(j+.5)*unit))
          assert.ok(!cells.has(key) || cells.get(key) === lane)
          cells.set(key,lane)
        }
      }
    }
  }
})

test('ferries stop and reverse at the piers, and all lanes loop continuously', () => {
  for (const lane of lanes) {
    const a = {}, b = {}
    for (let t=0; t<=lane.period; t+=.5) {
      lane.sample(t,a)
      lane.sample(t+.5,b)
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z) < .75)
      if (lane.type === 'ferry') assert.ok(a.dx*b.dx + a.dz*b.dz > .999)
    }
    lane.sample(0,a)
    lane.sample(lane.period,b)
    assert.ok(Math.hypot(a.x-b.x,a.z-b.z) < 1e-8)
  }
})

test('vessel and foam batches remain finite through turns and dispose cleanly', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(54,16/9,.14,3500)
  const fleet = boats(scene)
  assert.equal(scene.children.length,6)
  assert.equal(scene.children.filter(m=>m.isMesh).length,5)
  const seen = new Set()
  const weather = {rain:1, night:1, windX:-12, windZ:3}
  for (const lane of lanes) {
    const p = {}
    lane.sample(13,p)
    camera.position.set(p.x,-1,p.z+8)
    camera.lookAt(p.x,-3,p.z)
    fleet.update(13,1/60,camera,weather)
    for (const m of scene.children.filter(m=>m.isMesh&&m.visible)) {
      seen.add(m)
      if (m.isInstancedMesh) {
        assert.ok(m.count <= m.instanceMatrix.count)
        assert.ok(m.instanceMatrix.array.every(Number.isFinite))
        assert.ok(m.frustumCulled && m.boundingSphere?.radius>0)
        const pose=new Matrix4()
        for(let i=0;i<m.count;i++) {
          m.getMatrixAt(i,pose)
          const hull=m.geometry.boundingSphere.clone().applyMatrix4(pose)
          assert.ok(hull.center.distanceTo(m.boundingSphere.center)+hull.radius<=m.boundingSphere.radius)
        }
      } else {
        assert.equal(m.userData.noReflection,true)
        assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
        assert.ok(m.geometry.drawRange.count<=m.geometry.index.count)
      }
    }
  }
  assert.equal(seen.size,5)
  fleet.dispose()
  assert.equal(scene.children.length,0)
})

test('boats lock to deterministic state.time, sink and suppress wake on destruction, then respawn cleanly', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(54, 16/9, .14, 25)
  const fleet = boats(scene)
  const weather = { rain: 0, night: 0, windX: 0, windZ: 0 }
  const laneIndex = 0
  const lane = lanes[laneIndex]
  const id = boatChunkId(laneIndex)
  const hp = boatHp(lane.type)
  const ferryMesh = scene.getObjectByName('Harbour • ' + lane.type)
  const wakeMesh = scene.getObjectByName('Vessel wash')
  assert.ok(ferryMesh?.isInstancedMesh)
  assert.ok(wakeMesh?.isMesh)

  const mat = new Matrix4(), pos = new Vector3(), color = new Color()
  const p = {}
  const simT0 = 40
  lane.sample(simT0, p)
  // Position camera closely above ferry 0 so only this ferry is in view.
  camera.position.set(p.x, seaLevel + 5, p.z + 9)
  camera.lookAt(p.x, seaLevel, p.z)

  // 1. Deterministic state.time lock (visual clock t = 999 differs from state.time = simT0).
  fleet.update(999, 1/60, camera, weather, { time: simT0, damageChunks: [] })
  assert.equal(ferryMesh.count, 1)
  assert.equal(wakeMesh.visible, true)
  assert.ok(wakeMesh.geometry.drawRange.count > 0)
  ferryMesh.getMatrixAt(0, mat)
  pos.setFromMatrixPosition(mat)
  assert.ok(Math.hypot(pos.x - p.x, pos.z - p.z) < 1e-4)

  // 2. Destroy boat: freezes (x, z), tilts & sinks over 5.5s, chars color, suppresses wake.
  const damaged = { time: simT0, damageChunks: [[id, hp]] }
  fleet.update(999.5, 2.5, camera, weather, damaged)
  assert.equal(ferryMesh.count, 1)
  assert.equal(wakeMesh.visible, false)
  assert.equal(wakeMesh.geometry.drawRange.count, 0)
  ferryMesh.getMatrixAt(0, mat)
  pos.setFromMatrixPosition(mat)
  // Still frozen at simT0 (x, z) even if we advance state.time while sinking.
  assert.ok(Math.hypot(pos.x - p.x, pos.z - p.z) < 1e-4)
  assert.ok(pos.y < seaLevel - 0.5)
  ferryMesh.getColorAt(0, color)
  assert.ok(color.r < 0.7 && color.g < 0.7 && color.b < 0.7)

  // Advance state.time while still sinking; horizontal position stays frozen.
  fleet.update(1001, 1.5, camera, weather, { time: simT0 + 10, damageChunks: [[id, hp]] })
  assert.equal(ferryMesh.count, 1)
  const midY = pos.y
  ferryMesh.getMatrixAt(0, mat)
  pos.setFromMatrixPosition(mat)
  assert.ok(Math.hypot(pos.x - p.x, pos.z - p.z) < 1e-4)
  assert.ok(pos.y < midY)
  assert.equal(wakeMesh.visible, false)

  // 3. Finish sinking (>= 5.5s total): omitted from InstancedMesh and wake stays suppressed.
  fleet.update(1003, 2.0, camera, weather, { time: simT0 + 12, damageChunks: [[id, hp]] })
  assert.equal(ferryMesh.count, 0)
  assert.equal(ferryMesh.visible, false)
  assert.equal(wakeMesh.visible, false)

  // 4. Respawn (dmg === 0): returns to deterministic route at state.time, white color, wake restored.
  const simT1 = simT0 + 25
  lane.sample(simT1, p)
  camera.position.set(p.x, seaLevel + 5, p.z + 9)
  camera.lookAt(p.x, seaLevel, p.z)
  fleet.update(1025, 1/60, camera, weather, { time: simT1, damageChunks: [] })
  assert.equal(ferryMesh.count, 1)
  assert.equal(ferryMesh.visible, true)
  assert.equal(wakeMesh.visible, true)
  assert.ok(wakeMesh.geometry.drawRange.count > 0)
  ferryMesh.getMatrixAt(0, mat)
  pos.setFromMatrixPosition(mat)
  assert.ok(Math.hypot(pos.x - p.x, pos.z - p.z) < 1e-4)
  ferryMesh.getColorAt(0, color)
  assert.ok(color.r > 0.99 && color.g > 0.99 && color.b > 0.99)

  fleet.dispose()
  assert.equal(scene.children.length, 0)
})
