import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene } from 'three'
import { isLand } from './shore.mjs'
import { DECK_X, DECK_Z } from './map.mjs'
import { lanes, hulls } from './boats-routes.mjs'
import { boats } from './boats.mjs'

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
