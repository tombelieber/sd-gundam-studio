import { strict as assert } from 'node:assert'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { floorAt } from './map.mjs'
import { createMatch, step } from './sim.mjs'
import { Circuit, crossing, elapsed, gates, radius } from './tour-route.mjs'
import { pointer, tour } from './tour.mjs'

const start = { x: 0, y: 0, z: 53 }
const dt = 1 / 30

test('all ring edges and approach corridors clear the actual world', () => {
  let prev = new Vector3(0, 1.6, 53)
  for (const gate of gates) {
    const { center, normal, en } = gate
    const u = new Vector3(normal.z, 0, -normal.x).normalize()
    const v = normal.clone().cross(u).normalize()
    assert(Math.abs(normal.length() - 1) < 1e-7)
    for (let a = 0; a < 2 * Math.PI; a += .05) {
      for (let r = 0; r < radius + 1.1; r++) {
        const q = center.clone().addScaledVector(u, r * Math.sin(a)).addScaledVector(v, r * Math.cos(a))
        assert(q.y - floorAt(q.x, q.z, 1) >= 1.6, en + ' clearance')
      }
    }
    const n = Math.ceil(prev.distanceTo(center))
    for (let j = 1; j <= n; j++) {
      const q = prev.clone().lerp(center, j / n)
      assert(q.y - floorAt(q.x, q.z, 2) >= 1.6, en + ' approach')
    }
    prev = center
  }
})

test('the boost path completes the whole course under flight physics', () => {
  for (const hz of [15, 30, 60]) {
    const state = createMatch('flight')
    const me = state.players[0]
    const lap = new Circuit()
    lap.start(me)
    for (let i = 0; i < 45 * hz && !lap.finish; i++) {
      const dir = gates[lap.index].center.clone().sub(lap.from)
      const yaw = Math.atan2(dir.x, -dir.z)
      const pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z))
      step(state, [{ mz: 1, boost: true, yaw, pitch, weapon: 2 }], 1 / hz)
      lap.step(me, 1 / hz)
    }
    assert.equal(lap.index, 12)
    assert(lap.time > 26 && lap.time < 35)
    assert.equal(lap.best, lap.time)
    lap.step(me, 8)
    assert.equal(lap.active, false)
  }
})

test('a swept crossing counts in either direction, a fly-by or a miss does not', () => {
  const gate = { center: new Vector3(), normal: new Vector3(0, 0, 1) }
  const a = new Vector3(0, 0, 55), b = new Vector3(0, 0, -45)
  assert.equal(crossing(a, b, gate), .55)
  assert.equal(crossing(b, a, gate), .45)
  b.x = a.x = radius + .3
  assert.equal(crossing(a, b, gate), null)
  a.z = b.z = 1
  b.x = 0
  assert.equal(crossing(a, b, gate), null)
  assert.equal(crossing(b, b, gate), null)
})

test('clock waits for movement and interpolates the finish, keeping the fastest run', () => {
  const lap = new Circuit()
  lap.start(start)
  lap.step(start, 100)
  assert.equal(lap.time, 0)
  assert.equal(elapsed(59.999), '01:00.00')
  assert.equal(elapsed(63.46), '01:03.46')
  const finish = gates.at(-1)
  const before = finish.center.clone().addScaledVector(finish.normal, -3)
  const after = finish.center.clone().addScaledVector(finish.normal, 9)
  for (const time of [20, 25]) {
    lap.start(start)
    lap.index = gates.length - 1
    lap.time = time
    lap.from.copy(before)
    lap.step({ x: after.x, y: after.y - 1.6, z: after.z }, .4)
    assert(Math.abs(lap.time - time - .1) < .00001)
    assert.equal(lap.record, time === 20)
    assert(Math.abs(lap.best - 20.1) < .00001)
  }
})

test('camera-aware direction points towards the side on a missed backward pass', () => {
  const camera = new PerspectiveCamera(60, 1.6, .14, 3500)
  for (const [w, h] of [[1280, 800], [390, 844], [844, 390]]) {
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    for (const gate of gates) {
      camera.position.copy(gate.center).addScaledVector(gate.normal, -90)
      camera.lookAt(gate.center)
      camera.updateMatrixWorld()
      const marker = pointer(camera, gate.center, w, h)
      assert(marker.visible)
      assert(Math.abs(marker.x - w * .5) < .1)
      assert(Math.abs(marker.y - h * .5) < .1)
    }
    for (const sign of [1, -1]) {
      const behind = new Vector3(1 * sign, 0, 90).applyMatrix4(camera.matrixWorld)
      const arrow = pointer(camera, behind, w, h)
      assert(!arrow.visible)
      assert((arrow.x - w / 2) * sign > 0)
    }
  }
})

test('rings are opt-in, stop on leaving flight and release scene objects', () => {
  const scene = new Scene()
  const run = tour(scene)
  assert(!run.active && scene.children.every(child => !child.visible))
  run.start(start)
  run.update(0, dt, new PerspectiveCamera(), {}, { flight: true }, start)
  assert(run.active && scene.children.some(child => child.visible))
  run.update(1, dt, new PerspectiveCamera(), {}, { flight: false }, start)
  assert(!run.active && scene.children.every(child => !child.visible))
  run.dispose()
  assert.equal(scene.children.length, 0)
})

test('best time survives reload, respects other tabs and tolerates denied storage', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let value = 'invalid'
  try {
    const localStorage = { getItem: () => value, setItem: (_, next) => { value = next } }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } })
    const lap = new Circuit()
    lap.start(start)
    assert.equal(lap.best, null)
    function finishCircuit() {
      for (const { center } of gates) {
        lap.step({ x: center.x, y: center.y - 1.6, z: center.z }, 3)
      }
      assert(lap.finish)
    }
    finishCircuit()
    assert.equal(value, '36')
    const reloaded = new Circuit()
    reloaded.start(start)
    assert.equal(reloaded.best, 36)
    lap.start(start)
    value = '31'
    finishCircuit()
    assert.equal(value, '31')
    assert.equal(lap.best, 31)
    Object.defineProperty(globalThis, 'window', {
      configurable: true, value: { get localStorage() { throw new Error('Denied') } }
    })
    lap.start(start)
    assert.equal(lap.best, 31)
    finishCircuit()
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else delete globalThis.window
  }
})
