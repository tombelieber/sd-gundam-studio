import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { surveyDistricts } from './survey-districts.mjs'

const tick = () => new Promise(r => setImmediate(r))
const asset = () => ({ geometry: new T.BufferGeometry(), map: new T.Texture(), scale: 1, min: [0, 0, 0] })
const pt = (x, y, z) => new T.Vector3(x, y, z)
const meshes = o => (o.isMesh ? 1 : 0) + o.children.reduce((n, c) => n + meshes(c), 0)
const setup = async () => {
  const scene = new T.Scene()
  const [events, reqs, state] = [[], [], {}]
  const load = (url, id, tier, signal) => new Promise((resolve, reject) => reqs.push({ url, id, tier, signal, resolve, reject }))
  const d = surveyDistricts(scene, { survey: [{ id: 17, base: 'a' }, { id: 19, base: 'b' }] }, (id, visible) => events.push([id, visible]), null, load)
  await d.ready
  assert.equal(reqs.length, 0)
  d.setQuality(2)
  let t = 0
  const step = (position, pilot, match = { airspace: state }) => d.update(t += 0.04, 0.04, { position }, null, match, pilot)
  const finish = (id, err) => {
    const r = reqs.find(x => x.id === id)
    err ? r.reject(err) : r.resolve(asset())
    return tick()
  }
  return { scene, events, reqs, state, d, step, finish }
}

test('deferred handoff gates on clearance, exits cleanly, and reenters cached', async () => {
  const { scene, events, reqs, state, d, step, finish } = await setup()
  const pos = pt(-414, 82, 409)
  const pilot = pt(-412, 82, 409)
  step(pos, pilot)
  assert.deepEqual(reqs.map(r => r.id).sort((a, b) => a - b), [17, 19])
  await finish(19)
  step(pos, pilot)
  assert.deepEqual([state, events], [{}, []])
  await finish(17)
  step(pos, pilot)
  assert.deepEqual([state, events], [{ peak: true }, [[17, true]]])
  pos.set(-338, 82, 372)
  step(pos, pilot)
  assert.deepEqual(state, { peak: true })
  pilot.set(-338, 82, 372)
  step(pos, pilot)
  assert.deepEqual([state, events], [{ peak: true, peakHomes: true }, [[17, true], [19, true]]])
  step(pos, pilot, {})
  assert.deepEqual([state, events.slice(-2).sort((a, b) => a[0] - b[0])], [{}, [[17, false], [19, false]]])
  step(pos, pilot)
  assert.deepEqual([reqs.length, state, events.slice(-2).sort((a, b) => a[0] - b[0])], [2, { peak: true, peakHomes: true }, [[17, true], [19, true]]])
  d.dispose()
  assert.equal(meshes(scene), 0)
})

test('late responses preserve the other district and leave battle proxies active', async () => {
  const clear = pt(-338, 82, 372)
  const a = await setup()
  a.step(clear, clear)
  await a.finish(19, new Error('fail'))
  await a.finish(17)
  a.step(clear, clear)
  assert.deepEqual([a.state, a.events], [{ peak: true }, [[17, true]]])
  a.d.dispose()
  assert.equal(meshes(a.scene), 0)
  const b = await setup()
  b.step(clear, clear)
  b.step(clear, clear, {})
  await b.finish(17)
  b.step(clear, clear, {})
  assert.deepEqual([b.state, b.events], [{}, []])
  b.d.dispose()
  await b.finish(19)
  assert.deepEqual([b.state, meshes(b.scene)], [{}, 0])
})
