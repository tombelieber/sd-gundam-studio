import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone } from 'three'
import { createPerfBudget } from './perf-budget.mjs'
import { getDragoonPods, spawnDragoonSwarm, stepDragoonPods } from './sim-projectiles.mjs'
import { setRigCombatState, weaponBlend } from './weapon-blend.mjs'

function makeRigFixture() {
  const bones = []
  const byName = {}
  const add = (name, parent) => {
    const b = new Bone()
    b.name = name
    parent?.add(b)
    bones.push(b)
    byName[name] = b
    return b
  }
  const body = add('ZGMF-X20A')
  add('Helmet', body)
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    const shoulder = add('Shoulder.' + side, body)
    const upper = add('Upper arm.' + side, shoulder)
    const elbow = add('Elbow.' + side, upper)
    add('Wrist.' + side, elbow)
    const guard = add('Guard.' + side, elbow)
    add('Halo.' + side, guard)
    add('Set.' + side, elbow)
    add('Bloom.' + side, elbow)
    for (let i = 0; i < 4; i++) {
      const fan = add('Fan' + i + '.' + side, body)
      add('Plume' + i + '.' + side, fan).position.set(s * 2, -i, -2)
      add('Veil' + i + '.' + side, fan).scale.set(0.0001, 0.0001, 0.0001)
    }
  }
  const studio = {
    paint(f) {
      for (const side of ['L', 'R']) {
        for (let i = 0; i < 4; i++) {
          const s = side === 'L' ? 1 : -1
          byName['Plume' + i + '.' + side].position.set(s * 2, -i, -2)
          byName['Plume' + i + '.' + side].rotation.set(0, 0, 0)
          byName['Plume' + i + '.' + side].scale.set(1, 1, 1)
          byName['Veil' + i + '.' + side].scale.set(
            f.id === 'wings' ? 1 : 0.0001,
            f.id === 'wings' ? 1 : 0.0001,
            f.id === 'wings' ? 1 : 0.0001,
          )
        }
      }
    },
    reset() {},
  }
  return { bones, byName, body, studio }
}

test('weaponBlend calls body.updateMatrixWorld at most once per frame with dual passive shields + active WOL', () => {
  const { bones, byName, body, studio } = makeRigFixture()
  setRigCombatState(null)
  const blend = weaponBlend({ bones, byName }, {}, studio)

  let updateCalls = 0
  const origUpdate = body.updateMatrixWorld.bind(body)
  body.updateMatrixWorld = (force) => {
    updateCalls++
    return origUpdate(force)
  }

  const frame = {
    x: 0, y: 0, z: 0, dx: 0, dy: 0, air: 0, stride: 0,
    clock: 0, dt: 1 / 60,
    panels: { L: 0, R: 0 },
    passive: { L: 1, R: 1 },
    shield: 1, guarding: false, cover: '', draw: 1, pilotId: 0,
    id: 'twin', mobilityMode: false, phase: 'ready', clip: 'Crosslight', t: 0,
  }

  // Docked + passive shields ON -> R WOL deploy transition -> full WOL -> retract
  for (let i = 0; i < 90; i++) {
    frame.clock += frame.dt
    frame.mobilityMode = i >= 10 && i < 60
    updateCalls = 0
    blend.paint(frame, null, false)
    assert.ok(
      updateCalls <= 1,
      `Frame ${i} called body.updateMatrixWorld ${updateCalls} times (expected <= 1)`,
    )
  }
})

test('stepDragoonPods keeps targetObj/cycleTracker non-enumerable and compacts in place without array churn', () => {
  const owner = { id: 0, team: 0, x: 0, y: 80, z: 0, yaw: 0, pitch: 0, hp: 450, deaths: 0, vacant: false, invuln: 0 }
  const target = { id: 1, team: 1, x: 0, y: 80, z: -20, yaw: 0, pitch: 0, hp: 450, deaths: 0, vacant: false, invuln: 0 }
  const state = {
    time: 10,
    players: [owner, target],
    events: [],
    damageChunks: [],
    airspace: null,
  }

  spawnDragoonSwarm(state, owner, target)
  const pods = getDragoonPods(state)
  assert.equal(pods.length, 8)
  const initialArrayRef = state.dragoonPods

  for (const pod of pods) {
    assert.equal(Object.keys(pod).includes('targetObj'), false, 'pod.targetObj must stay non-enumerable')
    assert.equal(Object.keys(pod).includes('cycleTracker'), false, 'pod.cycleTracker must stay non-enumerable')
    const json = JSON.stringify(pod)
    assert.equal(json.includes('targetObj'), false, 'JSON.stringify(pod) must not serialize targetObj')
    assert.equal(json.includes('cycleTracker'), false, 'JSON.stringify(pod) must not serialize cycleTracker')
  }

  const strikes = []
  const impacts = []
  for (let step = 0; step < 30; step++) {
    state.time += 1 / 60
    stepDragoonPods(state, 1 / 60, strikes, impacts)
  }
  assert.equal(state.dragoonPods, initialArrayRef, 'stepDragoonPods must compact in place without replacing array ref')
  assert.equal(state.dragoonPods.length, 8)
})

test('perfBudget.pumpFrame never invokes synchronous renderer.compile() during active frames', () => {
  let syncCompiles = 0
  const renderer = {
    compile() { syncCompiles++ },
    // Intentionally omit compileAsync to verify fail-safe skip inside rAF pumpFrame.
  }
  const budget = createPerfBudget({ renderer })
  budget.warmup.enqueue({ isScene: true }, {}, null, 'scene')
  budget.beginFrame(16.6, 1000)
  budget.pumpFrame(1000)
  assert.equal(syncCompiles, 0, 'pumpFrame must never fall back to synchronous renderer.compile()')
  budget.dispose()
})
