import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { surveyDistricts } from './survey-districts.mjs'

const manifest = {
  survey: [{ id: 17, base: '17/base', detail: '17/detail' }],
}

const near = { x: -340, y: 88, z: 405 }
const inside = { x: -340, y: 83, z: 445 }
const far = { x: 10, y: 50, z: 0 }
const cam = (position) => ({ position })
const tick = () => new Promise((resolve) => setImmediate(resolve))

const makeAsset = (onDispose) => {
  const geometry = new THREE.BufferGeometry()
  const map = new THREE.Texture()
  if (onDispose) {
    const geoDispose = geometry.dispose.bind(geometry)
    const mapDispose = map.dispose.bind(map)
    geometry.dispose = () => {
      onDispose('geometry')
      geoDispose()
    }
    map.dispose = () => {
      onDispose('map')
      mapDispose()
    }
  }
  return { geometry, map, scale: 1, min: [1, 2, 3] }
}

const isVisibleIn = (scene, obj) => {
  if (!obj) return false
  let cur = obj
  while (cur) {
    if (!cur.visible) return false
    if (cur === scene) return true
    cur = cur.parent
  }
  return false
}

const hasResource = (scene) => {
  let found = false
  scene.traverse((obj) => {
    if (obj !== scene && (obj.isMesh || obj.geometry || obj.material || /^District \d+/.test(obj.name))) {
      found = true
    }
  })
  return found
}

const setupDistricts = async (manifest, { failDetail = false } = {}) => {
  const scene = new THREE.Scene()
  const state = { airspace: {} }
  const reqs = []
  const calls = []
  const load = async (url) => {
    reqs.push(url)
    if (failDetail && url === 'detail') throw new Error('detail unavailable')
    return makeAsset()
  }
  const d = surveyDistricts(scene, manifest, (id, visible) => calls.push([id, visible]), null, load)
  await d.ready
  d.setQuality(2)
  let t = 0
  const step = (st = state, pos = near, pilot = near) => {
    t += 0.1
    d.update(t, 0.1, cam(pos), null, st, pilot)
  }
  const pump = async (n, st = state) => {
    let i = n
    while (i > 0) {
      i -= 1
      await tick()
      step(st)
    }
  }
  return { d, scene, state, reqs, calls, step, pump }
}

test('empty and detail-only survey manifests stay idle without requests or resources', async () => {
  for (const manifest of [{}, { survey: [] }, { survey: [{ id: 17, detail: 'detail' }] }]) {
    const { d, scene, state, reqs, calls, step, pump } = await setupDistricts(manifest)
    try {
      step()
      await pump(3)
      assert.deepEqual(reqs, [])
      assert.deepEqual(calls, [])
      assert.equal(Boolean(state.airspace.peak), false)
      assert.equal(hasResource(scene), false)
    } finally {
      d.dispose()
    }
  }
})

test('base-only survey district loads once, activates peak, and notifies once', async () => {
  const { d, scene, state, reqs, calls, step, pump } = await setupDistricts({
    survey: [{ id: 17, base: 'base' }]
  })
  try {
    step()
    assert.equal(Boolean(state.airspace.peak), false)
    await pump(3)
    const base = scene.getObjectByName('District 17 · base')
    assert.deepEqual(reqs, ['base'])
    assert.ok(isVisibleIn(scene, base))
    assert.equal(state.airspace.peak, true)
    assert.deepEqual(calls, [[17, true]])
  } finally {
    d.dispose()
  }
})

test('detail failure keeps base active and returning to ordinary battle hides it', async () => {
  const { d, scene, state, reqs, calls, step, pump } = await setupDistricts(
    { survey: [{ id: 17, base: 'base', detail: 'detail' }] },
    { failDetail: true }
  )
  try {
    step()
    assert.equal(Boolean(state.airspace.peak), false)
    await pump(3)
    const base = scene.getObjectByName('District 17 · base')
    assert.deepEqual(reqs, ['base', 'detail'])
    assert.ok(isVisibleIn(scene, base))
    assert.equal(state.airspace.peak, true)
    assert.deepEqual(calls, [[17, true]])
    await pump(2)
    assert.deepEqual(reqs, ['base', 'detail'])
    assert.equal(scene.getObjectByName('District 17 · base'), base)
    assert.ok(isVisibleIn(scene, base))
    assert.equal(state.airspace.peak, true)
    assert.deepEqual(calls, [[17, true]])
    step({})
    await tick()
    assert.equal(Boolean(state.airspace.peak), false)
    assert.equal(isVisibleIn(scene, base), false)
    assert.deepEqual(calls, [[17, true], [17, false]])
    assert.deepEqual(reqs, ['base', 'detail'])
  } finally {
    d.dispose()
  }
})
