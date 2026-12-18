import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Texture } from 'three'
import { boats } from './boats.mjs'
import { preparePrograms } from './prepare-programs.mjs'
import { roads } from './roads.mjs'

test('flight shader samples share ship resources and leave no scene or instance behind', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), traffic = boats(scene)
  const original = scene.children.slice()
  const ship = original.find(o => o.isInstancedMesh)
  let disposed = 0, shared = 0
  for (const part of [ship.geometry, ship.material]) part.addEventListener('dispose', () => shared++)
  function compile(samples, view, target) {
    assert.equal(view, camera)
    assert.equal(target, scene)
    assert.equal(samples.parent, null)
    assert.equal(samples.children.length, 2)
    const [wall, moored] = samples.children
    assert.ok(wall.isMesh && !wall.isInstancedMesh)
    assert.ok(moored.isInstancedMesh && moored.instanceColor)
    moored.addEventListener('dispose', () => disposed++)
    for (const mesh of samples.children) {
      assert.equal(mesh.geometry, ship.geometry)
      assert.equal(mesh.material, ship.material)
    }
  }
  try {
    traffic.prepareFlight({compile}, camera)
    assert.throws(() => traffic.prepareFlight({compile(...args) {
      compile(...args)
      throw new Error('interrupted')
    }}, camera), /interrupted/)
    assert.equal(disposed, 2)
    assert.equal(shared, 0)
    assert.deepEqual(scene.children, original)
    assert.equal(scene.getObjectByName('Causeway Bay Typhoon Shelter').children.length, 0)
  } finally {
    traffic.dispose()
  }
  assert.equal(shared, 2)
  assert.equal(scene.children.length, 0)
})

test('the flight-only enclosure is reused and remains hidden outside free flight', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), pavement = new Texture()
  const streets = roads(scene, pavement)
  const find = () => scene.getObjectByName('Fortress Hill • acoustic enclosure')
  let sample, disposed = 0
  try {
    assert.equal(find(), undefined)
    streets.prepareFlight({compile(mesh, view, target) {
      assert.equal(view, camera)
      assert.equal(target, scene)
      assert.equal(mesh.visible, false)
      sample = mesh
    }}, camera)
    assert.ok(sample?.isMesh)
    sample.material.addEventListener('dispose', () => disposed++)
    for (const airspace of [true, false, true]) {
      streets.update(0, 1/60, camera, {}, {airspace})
      assert.equal(find(), sample)
      assert.equal(sample.visible, airspace)
    }
  } finally {
    streets.dispose()
    pavement.dispose()
  }
  assert.equal(find(), undefined)
  assert.equal(disposed, 1)
})

test('only linked, still-live programs are inspected in bounded idle slices', () => {
  const reads = [], queue = []
  let now = 0
  const host = {document:{}, performance:{now:() => now}, requestIdleCallback:cb => queue.push(cb)}
  const program = (id, ready = true) => ({
    isReady:() => ready, getUniforms() { reads.push(id); now += 1.1 }
  })
  const renderer = {info:{programs:[program(1), program(2, false), program(3), program(4), program(5)]}}
  const tick = (time = 8) => queue.shift()({timeRemaining:() => time})
  preparePrograms(renderer, () => true, host)
  renderer.info.programs.splice(3, 1)
  renderer.info.programs.push(program(6))
  tick(2)
  assert.deepEqual(reads, [])
  tick()
  assert.deepEqual(reads, [1,3])
  tick()
  assert.deepEqual(reads, [1,3,5])
  assert.equal(queue.length, 0)
})

test('preparation stops at activation, expiry, hidden document or context loss', () => {
  for (const reason of ['playing', 'expired', 'hidden', 'lost', 'unsupported']) {
    const queue = []
    let time = 0
    const renderer = {
      info:{programs:[{isReady:() => true, getUniforms:() => assert.fail(reason)}]},
      getContext:() => ({isContextLost:() => reason === 'lost'})
    }
    const host = {document:{hidden:reason === 'hidden'}, performance:{now:() => time}}
    if(reason !== 'unsupported') host.requestIdleCallback = cb => queue.push(cb)
    preparePrograms(renderer, () => reason !== 'playing', host)
    if (reason === 'expired') time = 261
    queue.shift()?.({timeRemaining:() => 20})
    assert.equal(queue.length, 0)
  }
})
