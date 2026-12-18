import assert from 'node:assert/strict'
import test from 'node:test'
import { arrival, paths, returnPan } from './audio-paths.mjs'
import { reflections } from './audio-reflections.mjs'
import { firstStructure, applyDamage } from './destruction.mjs'

test('arrival is a moving image-source path, with no reflection for escape or crossing', () => {
  const c = 343 / 5
  const d = 3.9
  for (const [approach, across] of [[0, 0], [14, 0], [-8, 14], [21, -12]]) {
    const seconds = arrival(d, approach, approach**2 + across**2)
    assert.ok(seconds > 0)
    assert.ok(Math.abs(Math.hypot(2*d - approach*seconds, across*seconds) - seconds*c) < 1e-8)
  }
  assert.equal(arrival(3, -70, 70**2), 0)
  assert.equal(arrival(3, 71, 71**2), 0)
  assert.equal(arrival(20, 0, 0), 0)
  assert.equal(arrival(-1, 0, 0), 0)
})

test('a street has directional wall taps that exchange sides on camera rotation', () => {
  const point = {x: 73, y: -1, z: -132}
  const a = paths(point, null, [])
  const b = paths(point, {matrixWorld: {elements: [-1, 0, 0]}}, [])
  const walls = a.filter(p => p.material === 'wall')
  assert.equal(walls.length, 2)
  assert.ok(walls[0].pan < -.75 && walls[1].pan > .75)
  assert.ok(a.some(p => p.material === 'crossing'))
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i].pan + b[i].pan) < 1e-6)
    assert.equal(a[i].seconds, b[i].seconds)
  }
})

test('ground and water use different path lengths and no vertical slap survives at altitude', () => {
  const deck = paths({x: 0, z: 0, y: 0})
  const sea = paths({x: 135, z: 0, y: -2.6})
  const sky = paths({x: 135, z: 0, y: 34})
  assert.deepEqual(deck.map(p => p.material), ['ground'])
  assert.deepEqual(sea.map(p => p.material), ['sea'])
  assert.ok(Math.abs(deck[0].seconds - 16 / 343) < 1e-6)
  assert.ok(Math.abs(sea[0].seconds - 20 / 343) < 1e-6)
  assert.deepEqual(sky, [])
})

test('dented cover reflects a nearby shot and the opened portion stops reflecting', () => {
  const local = {x: 10, z: 0, y: 0}
  const state = {damageChunks: []}
  const hit = firstStructure({...local, y: 1.6}, {x: 22, y: 1.6, z: 0}, state.damageChunks)
  const visible = () => paths(local, null, state.damageChunks).some(p => p.material === 'wall')
  assert.ok(visible())
  applyDamage(state, hit.id, 2)
  assert.ok(visible())
  applyDamage(state, hit.id, 500)
  assert.ok(!visible())
})

test('a sea reflection trails the moving listener even when the camera turns', () => {
  const [sea] = paths({x: 135, z: 0, y: -2.6, vx: 18})
  assert.equal(sea.material, 'sea')
  assert.ok(sea.pan < -.2)
  assert.ok(Math.abs(Math.hypot(sea.dx, sea.dy, sea.dz) - 1) < 1e-6)
  assert.ok(Math.abs(returnPan(sea, null, Math.PI) + sea.pan) < 1e-6)
})

test('a pending shot returns from the same wall after a turn and follows the listener until it fades', () => {
  const pans = []
  const param = {setValueAtTime() {}, setTargetAtTime() {}}
  const node = () => ({connect(to) { return to }})
  const context = {
    currentTime: 0,
    createBiquadFilter: () => ({...node(), frequency: param, Q: {}}),
    createGain: () => ({...node(), gain: param}),
    createBufferSource: () => ({...node(), playbackRate: {}, start() {}}),
    createStereoPanner() {
      const moves = []
      pans.push(moves)
      const record = value => moves.push(value)
      return {...node(), pan: {setValueAtTime: record, setTargetAtTime: record}}
    }
  }
  const stage = reflections(context, {})
  const me = {x: -48, y: 0, z: 38}
  const turn = (time, x) => {
    context.currentTime = time
    stage.listen(me, {matrixWorld: {elements: [x, 0, x ? 0 : 1]}}, [])
  }
  turn(0, 1)
  stage.fire('rails', {}, 0, 1, 1)
  const [wall, floor] = pans
  assert.ok(wall[0] > .85)
  turn(.16, -1) // 204 ms flight to this wall and back
  assert.ok(wall.at(-1) < -.85)
  turn(.27, 0)
  assert.equal(Math.abs(wall.at(-1)), 0)
  turn(.3, 0)
  turn(.9, 1)
  assert.equal(wall.length, 3)
  assert.equal(floor.length, 1)
})
