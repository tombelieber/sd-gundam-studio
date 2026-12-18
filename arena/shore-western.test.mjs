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

test('Western Wholesale Food Market clerestories mesh, visibility, collision, and disposal', () => {
  const s = new T.Scene()
  const coast = shores(s)
  const name = 'Western Wholesale Food Market • clerestories'
  const market = s.getObjectByName(name)

  assert.ok(market, 'market mesh should exist')
  assert.equal(market.isMesh, true)
  assert.equal(market.children.length, 0)
  let matches = 0
  s.traverse((obj) => {
    if (obj.name === name) matches++
  })
  assert.equal(matches, 1)
  assert.equal(market.visible, false)

  const pos = market.geometry.getAttribute('position')
  const norm = market.geometry.getAttribute('normal')
  const idx = market.geometry.getIndex()
  assertFinite(pos?.array, 'position')
  assertFinite(norm?.array, 'normal')
  assert.ok(idx && idx.count > 0 && idx.count / 3 < 5000, 'triangle count must be under 5000')

  const cam = { position: new T.Vector3(-612, 22, 33) }
  coast.update(0, 1 / 60, cam, {}, {})
  assert.equal(market.visible, false)
  coast.update(0, 1 / 60, cam, {}, { flight: true })
  assert.equal(market.visible, false)
  coast.update(0, 1 / 60, cam, {}, { flight: true, airspace: {} })
  assert.equal(market.visible, true)
  coast.update(0, 1 / 60, cam, {}, {})
  assert.equal(market.visible, false)
  coast.update(0, 1 / 60, cam, {}, { flight: true, airspace: {} })
  assert.equal(market.visible, true)

  s.updateMatrixWorld(true)
  const ray = new T.Raycaster()
  const down = new T.Vector3(0, -1, 0)
  const hitTop = (x, z) => {
    ray.set(new T.Vector3(x, 6, z), down)
    const hits = ray.intersectObject(market, false)
    return hits.length ? hits[0].point.y : null
  }

  for (const [x, z, lo, hi] of [
    [-601.13, 37.02, 2.45, 2.62],
    [-633.24, 45.66, 2.43, 2.6],
    [-611.3, 32.2, 0.77, 0.82]
  ]) {
    const y = hitTop(x, z)
    assert.ok(y !== null && y >= lo && y <= hi, `expected (${x}, ${z}) top in [${lo}, ${hi}], got ${y}`)
  }

  ray.set(new T.Vector3(-616.2, 6, 42.9), down)
  assert.equal(ray.intersectObject(market, false).length, 0)

  coast.dispose()
  assert.equal(s.children.length, 0)
})
