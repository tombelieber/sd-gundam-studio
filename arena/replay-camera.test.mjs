import test from 'node:test'
import assert from 'node:assert/strict'
import {createReplayCamera} from './replay-camera.mjs'

test('free-cam snaps behind followed pilot, flies with WASD, and clamps FOV/pitch', () => {
  const cam = createReplayCamera()
  const me = {x: 100, y: 15, z: -40, yaw: 0}
  cam.setMode('free', me)
  const initial = cam.step(0.016, me)
  assert.equal(initial.freeCam, true)
  assert.ok(initial.position.z > me.z)
  assert.ok(initial.position.y > me.y)

  const startZ = initial.position.z
  cam.onKeyDown('KeyW')
  for (let i = 0; i < 20; i++) cam.step(0.05, me)
  cam.onKeyUp('KeyW')
  const moved = cam.step(0.05, me)
  assert.ok(moved.position.z < startZ - 5, `expected forward motion, got ${moved.position.z} vs ${startZ}`)

  cam.setFov(5)
  assert.equal(cam.fov, 22)
  cam.setFov(120)
  assert.equal(cam.fov, 85)
  cam.setMode('first')
  assert.equal(cam.step(0.016, me), null)
})
