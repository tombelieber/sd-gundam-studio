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

test('deferred base load, safe handoff guard, detail upgrade, quality eviction, exit and cached reentry', async () => {
  const scene = new THREE.Scene()
  const events = []
  const calls = []
  const load = async (url, id, tier, signal) => {
    calls.push({ url, id, tier, signal })
    return makeAsset()
  }

  const mgr = surveyDistricts(
    scene,
    manifest,
    (id, on) => events.push([id, on]),
    null,
    load,
  )
  mgr.setQuality(2)
  await mgr.ready

  assert.equal(calls.length, 0)
  assert.deepEqual(events, [])

  const free1 = { flight: true, airspace: {} }
  mgr.update(0, 0.016, cam(far), null, free1, far)
  mgr.update(1, 0.016, cam(near), null, {}, near)
  mgr.update(2, 0.016, cam(near), null, { flight: true }, near)
  await tick()

  assert.equal(calls.length, 0)
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)

  mgr.update(3, 0.016, cam(near), null, free1, near)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '17/base')
  assert.equal(calls[0].id, 17)
  assert.equal(calls[0].tier, 'base')
  await tick()
  assert.equal(calls.length, 1)
  assert.deepEqual(events, [])

  mgr.update(4, 0.016, cam(near), null, free1, inside)
  await tick()
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(calls.length, 1)
  assert.notEqual(scene.getObjectByName('District 17 · base')?.visible, true)

  mgr.update(5, 0.016, cam(inside), null, free1, near)
  await tick()
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(calls.length, 1)
  assert.notEqual(scene.getObjectByName('District 17 · base')?.visible, true)

  mgr.update(6, 0.016, cam(near), null, free1, near)
  assert.equal(free1.airspace.peak, true)
  assert.deepEqual(events, [[17, true]])
  const base = scene.getObjectByName('District 17 · base')
  assert.ok(base)
  assert.equal(base.visible, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, '17/detail')
  assert.equal(calls[1].id, 17)
  assert.equal(calls[1].tier, 'detail')

  await tick()
  const detail = scene.getObjectByName('District 17 · detail')
  assert.ok(detail)
  assert.equal(detail.visible, true)
  assert.equal(base.visible, false)

  mgr.setQuality(0)
  mgr.update(7, 0.016, cam(near), null, free1, near)
  assert.equal(scene.getObjectByName('District 17 · detail'), undefined)
  assert.equal(base.visible, true)
  assert.equal(free1.airspace.peak, true)
  assert.deepEqual(events, [[17, true]])
  assert.equal(calls.length, 2)

  mgr.update(8, 0.016, cam(near), null, {}, near)
  assert.deepEqual(events, [[17, true], [17, false]])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(base.visible, false)

  const free2 = { flight: true, airspace: {} }
  mgr.update(9, 0.016, cam(near), null, free2, near)
  assert.equal(calls.length, 2)
  assert.equal(free2.airspace.peak, true)
  assert.deepEqual(events, [[17, true], [17, false], [17, true]])
  assert.equal(base.visible, true)

  mgr.dispose()
})

test('late aborted deferred fetch on exit is ignored and next flight recovers after one retry', async () => {
  const scene = new THREE.Scene()
  const events = []
  const calls = []
  let releaseFirst
  const load = (url, id, tier, signal) => {
    calls.push({ url, id, tier, signal })
    if (calls.length === 1) {
      return new Promise((resolve) => {
        releaseFirst = () => resolve(makeAsset())
      })
    }
    return Promise.resolve(makeAsset())
  }

  const mgr = surveyDistricts(
    scene,
    manifest,
    (id, on) => events.push([id, on]),
    null,
    load,
  )
  mgr.setQuality(2)
  await mgr.ready

  const free1 = { flight: true, airspace: {} }
  mgr.update(0, 0.016, cam(near), null, free1, near)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].tier, 'base')
  assert.equal(calls[0].signal.aborted, false)

  mgr.update(1, 0.016, cam(near), null, {}, near)
  assert.equal(calls[0].signal.aborted, true)
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)

  releaseFirst()
  await tick()
  mgr.update(2, 0.016, cam(near), null, {}, near)
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(scene.getObjectByName('District 17 · base'), undefined)

  const free2 = { flight: true, airspace: {} }
  mgr.update(3, 0.016, cam(near), null, free2, near)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, '17/base')
  assert.equal(calls[1].tier, 'base')
  assert.equal(calls[1].signal.aborted, false)

  await tick()
  mgr.update(4, 0.016, cam(near), null, free2, near)
  assert.equal(free2.airspace.peak, true)
  assert.deepEqual(events, [[17, true]])
  const base = scene.getObjectByName('District 17 · base')
  assert.ok(base)
  assert.equal(base.visible, true)
  assert.equal(calls.length, 3)
  assert.equal(calls[2].tier, 'detail')

  await tick()
  const detail = scene.getObjectByName('District 17 · detail')
  assert.ok(detail)
  assert.equal(detail.visible, true)
  assert.equal(base.visible, false)

  mgr.dispose()
})

test('rejected offline base keeps fallback with one try per flight and retries on next flight', async () => {
  const scene = new THREE.Scene()
  const events = []
  const calls = []
  let failBase = true
  const load = async (url, id, tier, signal) => {
    calls.push({ url, id, tier, signal })
    if (failBase && tier === 'base') throw new Error('offline')
    return makeAsset()
  }

  const mgr = surveyDistricts(
    scene,
    manifest,
    (id, on) => events.push([id, on]),
    null,
    load,
  )
  mgr.setQuality(2)
  await mgr.ready

  const free1 = { flight: true, airspace: {} }
  mgr.update(0, 0.016, cam(near), null, free1, near)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].tier, 'base')
  await tick()

  mgr.update(1, 0.016, cam(near), null, free1, near)
  mgr.update(2, 0.016, cam(near), null, free1, near)
  await tick()
  assert.equal(calls.length, 1)
  assert.deepEqual(events, [])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(scene.getObjectByName('District 17 · base'), undefined)

  mgr.update(3, 0.016, cam(near), null, {}, near)
  failBase = false

  const free2 = { flight: true, airspace: {} }
  mgr.update(4, 0.016, cam(near), null, free2, near)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].tier, 'base')
  await tick()

  mgr.update(5, 0.016, cam(near), null, free2, near)
  assert.equal(free2.airspace.peak, true)
  assert.deepEqual(events, [[17, true]])
  const base = scene.getObjectByName('District 17 · base')
  assert.ok(base)
  assert.equal(base.visible, true)

  await tick()
  const detail = scene.getObjectByName('District 17 · detail')
  assert.ok(detail)
  assert.equal(detail.visible, true)
  assert.equal(base.visible, false)

  mgr.dispose()
})

test('pending detail is cancelled while leaving and dispose leaves no leaks', async () => {
  const scene = new THREE.Scene()
  const events = []
  const calls = []
  const disposed = { geometry: 0, map: 0 }
  const resolvers = []
  const load = (url, id, tier, signal) => {
    calls.push({ url, id, tier, signal })
    if (tier === 'detail') {
      return new Promise((resolve) => {
        resolvers.push(() => resolve(makeAsset((kind) => disposed[kind]++)))
      })
    }
    return Promise.resolve(makeAsset((kind) => disposed[kind]++))
  }

  const mgr = surveyDistricts(
    scene,
    manifest,
    (id, on) => events.push([id, on]),
    null,
    load,
  )
  mgr.setQuality(2)
  await mgr.ready

  const free1 = { flight: true, airspace: {} }
  mgr.update(0, 0.016, cam(near), null, free1, near)
  await tick()
  mgr.update(1, 0.016, cam(near), null, free1, near)

  assert.equal(calls.length, 2)
  assert.equal(calls[1].tier, 'detail')
  assert.equal(calls[1].signal.aborted, false)
  const base = scene.getObjectByName('District 17 · base')
  assert.ok(base)
  assert.equal(base.visible, true)

  mgr.update(2, 0.016, cam(far), null, {}, far)
  assert.equal(calls[1].signal.aborted, true)
  assert.deepEqual(events, [[17, true], [17, false]])
  assert.equal(free1.airspace.peak, undefined)
  assert.equal(base.visible, false)

  resolvers.shift()()
  await tick()
  assert.equal(scene.getObjectByName('District 17 · detail'), undefined)
  assert.equal(base.visible, false)

  const free2 = { flight: true, airspace: {} }
  mgr.update(3, 0.016, cam(near), null, free2, near)
  assert.equal(calls.length, 3)
  assert.equal(calls[2].tier, 'detail')
  assert.equal(calls[2].signal.aborted, false)

  mgr.dispose()
  assert.equal(calls[2].signal.aborted, true)

  resolvers.shift()()
  await tick()
  assert.equal(scene.children.length, 0)
  assert.equal(scene.getObjectByName('District 17 · base'), undefined)
  assert.equal(scene.getObjectByName('District 17 · detail'), undefined)
  assert.ok(disposed.geometry >= 1)
  assert.ok(disposed.map >= 1)
})
