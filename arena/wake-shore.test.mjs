import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, PerspectiveCamera, Vector4 } from 'three'
import { wakes } from './wakes.mjs'

const RATES = [30, 60, 120, 240]
const WEATHER = { windX: 2, windZ: 1, night: 0, cloud: 0.2, rain: 0, lightning: 0 }
const ZERO = new Vector4(0, 0, 0, 0)

const makeRig = () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000)
  camera.position.set(-145, 20, 25)
  camera.lookAt(-145, -1, 0)
  camera.updateMatrixWorld()
  const fx = wakes(scene)
  const p = { id: 0, x: -160, z: 0, vx: 30, vz: 0, y: -1, hp: 100, dashing: true }
  return { fx, camera, p, state: { players: [p] } }
}

const step = (fx, camera, state, p, dt, n, t) => {
  for (let i = 0; i < n; i++) {
    t += dt
    p.x += p.vx * dt
    p.z += p.vz * dt
    fx.update(t, dt, camera, WEATHER, state, p, [])
  }
  return t
}

test('lagged jet tracks East history after South turn across 30-240Hz', () => {
  for (const hz of RATES) {
    const dt = 1 / hz
    const { fx, camera, p, state } = makeRig()
    try {
      assert.ok(fx.jet instanceof Vector4)
      fx.update(0, dt, camera, WEATHER, state, p, [])
      const t = step(fx, camera, state, p, dt, Math.round(0.5 * hz), 0)
      const turnX = p.x
      p.vx = 0
      p.vz = 30
      step(fx, camera, state, p, dt, Math.max(1, Math.round(0.04 * hz)), t)
      assert.ok(fx.jet.z > 0, `${hz}Hz: strength positive`)
      assert.ok(fx.jet.w > 0 && Number.isFinite(fx.jet.w), `${hz}Hz: speed ratio`)
      assert.ok(fx.jet.x >= -160 && fx.jet.x < turnX - 0.15, `${hz}Hz: jet.x stays west`)
      assert.ok(Math.abs(fx.jet.y) <= 0.35 && fx.jet.y < p.z * 0.5, `${hz}Hz: jet.y near 0`)
    } finally {
      fx.dispose()
    }
  }
})

test('neighbor isolation, respawn without bridge, invalid reset to zero', () => {
  const dt = 1 / 60
  const solo = makeRig()
  const duo = makeRig()
  duo.state.players.push({ id: 1, x: -132, z: 3, vx: 0, vz: -30, y: -1, hp: 100, dashing: true })
  try {
    solo.fx.update(0, dt, solo.camera, WEATHER, solo.state, solo.p, [])
    duo.fx.update(0, dt, duo.camera, WEATHER, duo.state, duo.p, [])
    let t = step(solo.fx, solo.camera, solo.state, solo.p, dt, 30, 0)
    step(duo.fx, duo.camera, duo.state, duo.p, dt, 30, 0)
    assert.ok(
      duo.fx.jet.clone().sub(solo.fx.jet).length() < 1e-4,
      'neighbor does not overwrite local jet',
    )

    solo.p.hp = 0
    t += dt
    solo.fx.update(t, dt, solo.camera, WEATHER, solo.state, solo.p, [])
    assert.ok(solo.fx.jet.equals(ZERO), 'dead pilot clears zero')

    Object.assign(solo.p, { x: -130, z: 4, vx: -30, vz: 0, y: -1, hp: 100, dashing: true })
    t = step(solo.fx, solo.camera, solo.state, solo.p, dt, 3, t)
    if (solo.fx.jet.z > 0) assert.ok(solo.fx.jet.x > -135 && solo.fx.jet.y > 2.5, 'no respawn bridge')

    for (const bad of [{ x: NaN }, { z: NaN }, { hp: 0 }]) {
      Object.assign(solo.p, { x: -150, z: 1, vx: 30, vz: 0, y: -1, hp: 100, dashing: true }, bad)
      solo.fx.update((t += dt), dt, solo.camera, WEATHER, solo.state, solo.p, [])
      assert.ok(solo.fx.jet.equals(ZERO))
    }
    solo.fx.update(t + dt, dt, solo.camera, WEATHER, solo.state, null, [])
    assert.ok(solo.fx.jet.equals(ZERO), 'null pilot clears zero')
  } finally {
    solo.fx.dispose()
    duo.fx.dispose()
  }
})
