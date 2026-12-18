import { samplePath, makePath } from './wake-path.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('variable Hz, equal t, delay & offset clamp', () => {
  const path = makePath(),
    out = { x: 0, z: 0, continuous: false },
    wet = () => true
  let t = 0
  for (const dt of [0, 1 / 16, 1 / 240, 0, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]) {
    t += dt
    samplePath(path, out, { x: t * 40, z: 0, vx: 40, vz: 0 }, t, 0.2, wet)
  }
  assert.ok(out.continuous && Math.abs(out.x - (t - 0.2) * 40) < 1e-9)
  assert.ok(
    samplePath(path, out, { x: t * 40, z: 0, vx: 40, vz: 0 }, t, 0.9, wet) === out &&
      Math.hypot(out.x - t * 40, out.z) <= 14,
  )
})
test('reversal, discontinuities, reset & small island', () => {
  const path = makePath(),
    out = { x: 0, z: 0, continuous: false },
    wet = () => true,
    isl = (x) => x < 9.8 || x > 10.2
  for (let i = 0; i <= 10; i++)
    samplePath(path, out, { x: i * 1.5, z: 0, vx: 30, vz: 0 }, i * 0.05, 0.2, wet)
  assert.ok(
    samplePath(path, out, { x: 13.5, z: 0, vx: -30, vz: 0 }, 0.55, 0.2, wet).continuous &&
      Math.abs(out.x - 10.5) < 1e-9,
  )
  assert.ok(
    !samplePath(path, out, { x: 13.5, z: 0, vx: 0, vz: 0 }, 0.75, 0.2, wet).continuous &&
      !samplePath(path, out, { x: 13.6, z: 0, vx: 0, vz: 0 }, 0.7501, 0.2, wet).continuous &&
      !samplePath(path, out, { x: NaN, z: 0, vx: 0, vz: 0 }, 0.76, 0.2, wet).continuous,
  )
  for (let i = 0; i <= 9; i++)
    samplePath(path, out, { x: i * 2, z: 0, vx: 40, vz: 0 }, i * 0.05, 0.22, isl)
  assert.ok(
    out.continuous &&
      !samplePath(path, out, { x: 20, z: 0, vx: 40, vz: 0 }, 0.5, 0.22, isl).continuous &&
      samplePath(path, out, { x: 22, z: 0, vx: 40, vz: 0 }, 0.55, 0.22, isl).continuous,
  )
  path.last = -1
  assert.equal(samplePath(path, out, { x: 23, z: 0, vx: 40, vz: 0 }, 0.6, 0.22, isl).continuous, false)
})
