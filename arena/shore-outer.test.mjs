import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { shores } from './shore-art.mjs'

const assertFinite = (arr, label) => {
  assert.ok(arr && arr.length > 0, `${label} must be non-empty`)
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), `${label}[${i}] must be finite`)
  }
}

test('North Point and Western District seawall detail meshes visibility and disposal', () => {
  const s = new T.Scene()
  const coast = shores(s)
  const north = s.getObjectByName('North Point • seawall')
  const west = s.getObjectByName('Western District • seawall')
  const pair = [north, west]

  for (const mesh of pair) {
    assert.ok(mesh && mesh.isMesh, 'seawall detail mesh should exist')
    assert.equal(mesh.visible, false)

    const pos = mesh.geometry.getAttribute('position')
    const norm = mesh.geometry.getAttribute('normal')
    const idx = mesh.geometry.getIndex()
    const bs = mesh.geometry.boundingSphere

    assertFinite(pos?.array, `${mesh.name} position`)
    assertFinite(norm?.array, `${mesh.name} normal`)
    assert.ok(bs && Number.isFinite(bs.radius) && bs.radius > 0, `${mesh.name} boundingSphere radius`)
    assert.ok(
      Number.isFinite(bs.center.x) && Number.isFinite(bs.center.y) && Number.isFinite(bs.center.z),
      `${mesh.name} boundingSphere center`
    )
    assert.ok(idx && idx.count > 0 && idx.count / 3 < 4900, `${mesh.name} triangle count must be under 4900`)
  }

  for (const [active, other] of [[north, west], [west, north]]) {
    coast.update(0, 1 / 60, { position: active.geometry.boundingSphere.center.clone() }, { wet: .3 }, {})
    assert.equal(active.visible, true)
    assert.equal(active.userData?.noReflection ?? active.noReflection, true)
    assert.equal(other.visible, false)
  }

  coast.update(0, 1 / 60, { position: new T.Vector3(0, 40, 0) }, { wet: .3 }, {})
  assert.equal(north.visible, false)
  assert.equal(west.visible, false)

  coast.dispose()
  assert.equal(s.children.length, 0)
})
