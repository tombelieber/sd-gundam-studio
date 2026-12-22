import test from 'node:test'
import assert from 'node:assert/strict'
import {wingStream} from './terrain-stream.mjs'
import {orthoShader, orthoKey} from './terrain-ortho.mjs'

const SPECS = {
  west: {url: '/west.webp', rect: [-800, -8, 256, 320]},
  east: {url: '/east.webp', rect: [544, -120, 256, 320]}
}

const flush = () => new Promise(r => setImmediate(r))
const fakeMap = id => ({id, disposed: 0, dispose() { this.disposed++ }})

function mockLoader() {
  const calls = []
  const load = (spec, signal) => {
    let resolve, reject
    const promise = new Promise((res, rej) => {
      resolve = res
      reject = rej
    })
    calls.push({spec, signal, resolve, reject})
    return promise
  }
  return {calls, load}
}

test('disabled, central and invalid specs make no requests', () => {
  assert.equal(wingStream(null), null)
  assert.equal(wingStream({}), null)
  assert.equal(wingStream({west: {url: '/west.webp', rect: [-800, -8, 0, 320]}}), null)
  assert.equal(wingStream({east: {url: '', rect: [544, -120, 256, 320]}}), null)

  const {calls, load} = mockLoader()
  const s = wingStream({west: {url: '/bad.webp', rect: [0, 0, -1, 10]}, east: SPECS.east}, load)
  assert.ok(s)
  for (const [x, en] of [[600, false], [NaN, true], [Infinity, true], [0, true], [477, true], [-477, true], [-600, true]]) {
    s.update(x, 0.1, en)
  }
  assert.equal(calls.length, 0)
  assert.equal(s.uniforms.map.value, null)
  assert.equal(s.uniforms.weight.value, 0)
})

test('east then west hysteresis, weight ramp and north-up bounds', async () => {
  const {calls, load} = mockLoader()
  const s = wingStream(SPECS, load)
  const {map, bounds, weight} = s.uniforms
  const vec = bounds.value

  s.update(478, 0.12, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].spec.url, '/east.webp')
  const east = fakeMap('east')
  calls[0].resolve(east)
  await flush()

  s.update(400, 0.24, true)
  assert.equal(map.value, east)
  assert.equal(bounds.value, vec)
  assert.deepEqual([vec.x, vec.y, vec.z, vec.w], [544, 200, 1 / 256, -1 / 320])
  assert.ok(Math.abs(weight.value - 0.5) < 1e-6)

  s.update(365, 0.48, true)
  assert.equal(map.value, east)
  assert.equal(weight.value, 1)

  s.update(364, 0.1, true)
  assert.equal(map.value, null)
  assert.equal(weight.value, 0)
  assert.equal(east.disposed, 1)

  s.update(-478, 0.12, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].spec.url, '/west.webp')
  const west = fakeMap('west')
  calls[1].resolve(west)
  await flush()

  s.update(-365, 0.24, true)
  assert.equal(map.value, west)
  assert.deepEqual([vec.x, vec.y, vec.z, vec.w], [-800, 312, 1 / 256, -1 / 320])
  assert.ok(Math.abs(weight.value - 0.5) < 1e-6)

  s.update(365, 0.1, true)
  assert.equal(map.value, null)
  assert.equal(weight.value, 0)
  assert.equal(west.disposed, 1)
})

test('reset releases once and remains reusable', async () => {
  const {calls, load} = mockLoader()
  const s = wingStream(SPECS, load)

  s.update(500, 0.1, true)
  const first = fakeMap('east-1')
  calls[0].resolve(first)
  await flush()
  s.update(500, 0.48, true)
  assert.equal(s.uniforms.map.value, first)

  s.reset()
  s.reset()
  assert.equal(s.uniforms.map.value, null)
  assert.equal(s.uniforms.weight.value, 0)
  assert.equal(first.disposed, 1)

  s.update(500, 0.1, true)
  assert.equal(calls.length, 2)
  const second = fakeMap('east-2')
  calls[1].resolve(second)
  await flush()
  s.update(500, 0.12, true)
  assert.equal(s.uniforms.map.value, second)

  s.update(500, 0.1, false)
  assert.equal(s.uniforms.map.value, null)
  assert.equal(s.uniforms.weight.value, 0)
  assert.equal(second.disposed, 1)
})

test('switching while pending aborts, disposes stale map, then loads opposite', async () => {
  const {calls, load} = mockLoader()
  const s = wingStream(SPECS, load)

  s.update(500, 0.1, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].signal.aborted, false)

  s.update(-500, 0.1, true)
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(calls.length, 1)

  const stale = fakeMap('stale-east')
  calls[0].resolve(stale)
  await flush()
  assert.equal(stale.disposed, 1)
  assert.equal(s.uniforms.map.value, null)
  assert.equal(s.uniforms.weight.value, 0)

  s.update(-500, 0.1, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].spec.url, '/west.webp')
  assert.equal(calls[1].signal.aborted, false)

  const west = fakeMap('west')
  calls[1].resolve(west)
  await flush()
  s.update(-500, 0.48, true)
  assert.equal(s.uniforms.map.value, west)
  assert.equal(s.uniforms.weight.value, 1)
})

test('rejection avoids repeated load spam until reentry', async () => {
  const {calls, load} = mockLoader()
  const s = wingStream(SPECS, load)

  s.update(500, 0.1, true)
  calls[0].reject(new Error('decode failed'))
  await flush()

  s.update(500, 0.1, true)
  s.update(520, 0.1, true)
  assert.equal(calls.length, 1)
  assert.equal(s.uniforms.map.value, null)
  assert.equal(s.uniforms.weight.value, 0)

  s.update(0, 0.1, true)
  s.update(500, 0.1, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].spec.url, '/east.webp')
})

test('orthoKey cache keys and live wing uniform references in single and dual', async () => {
  const {calls, load} = mockLoader()
  const s = wingStream(SPECS, load)
  const single = {texture: {flipY: true}, west: -528, east: 528, north: -464, south: 464}
  const dual = {...single, outer: {texture: {flipY: true}, west: -912, east: 912, north: -700, south: 700}}

  assert.equal(orthoKey(null), 'none')
  assert.equal(orthoKey({wing: s.uniforms}), 'none')
  assert.equal(orthoKey(single), 'single')
  assert.equal(orthoKey({...single, wing: s.uniforms}), 'single-wing')
  assert.equal(orthoKey(dual), 'dual')
  assert.equal(orthoKey({...dual, wing: s.uniforms}), 'dual-wing')

  const shaders = [single, dual].map(base => {
    const plain = {uniforms: {}, fragmentShader: ''}
    orthoShader(plain, base)
    assert.equal(plain.uniforms.hkWingMap, undefined)
    const shader = {uniforms: {}, fragmentShader: ''}
    orthoShader(shader, {...base, wing: s.uniforms})
    assert.equal(shader.uniforms.hkWingMap, s.uniforms.map)
    assert.equal(shader.uniforms.hkWingBounds, s.uniforms.bounds)
    assert.equal(shader.uniforms.hkWingWeight, s.uniforms.weight)
    return shader
  })

  s.update(500, 0.1, true)
  const east = fakeMap('east-live')
  calls[0].resolve(east)
  await flush()
  s.update(500, 0.24, true)

  for (const {uniforms} of shaders) {
    assert.equal(uniforms.hkWingMap.value, east)
    assert.equal(uniforms.hkWingBounds.value, s.uniforms.bounds.value)
    assert.ok(Math.abs(uniforms.hkWingWeight.value - 0.5) < 1e-6)
  }
})

test('queued pacer upload blocks per-frame duplicate loads (2.2GB VRAM leak regression)', async () => {
  const {calls, load} = mockLoader()
  const queuedJobs = []
  const mockPacer = {
    enqueueTexture(tex, code, arg, onUploaded, onFailed) {
      queuedJobs.push({tex, code, arg, onUploaded, onFailed})
      return true
    }
  }
  const s = wingStream(SPECS, load, mockPacer)
  s.update(500, 0.016, true)
  assert.equal(calls.length, 1)
  const east = fakeMap('east-pacer')
  calls[0].resolve(east)
  await flush()
  assert.equal(queuedJobs.length, 1)
  // Simulate 60 consecutive frames while pacer holds the upload in queue -> MUST NOT spawn duplicate loads!
  for (let i = 0; i < 60; i++) s.update(500 + i * 0.1, 0.016, true)
  assert.equal(calls.length, 1, 'wingStream must not spawn duplicate ortho loads while pacer holds upload')
  assert.equal(queuedJobs.length, 1)
  // Complete upload -> activates map cleanly.
  queuedJobs[0].onUploaded()
  assert.equal(s.uniforms.map.value, east)
  assert.equal(east.disposed, 0)
})
