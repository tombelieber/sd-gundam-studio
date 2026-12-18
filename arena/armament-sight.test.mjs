import test from 'node:test'
import assert from 'node:assert/strict'
import { sightEnvelope, sightMask } from './armament-sight.mjs'

const run = (hz, aimed) => {
  const e = sightEnvelope()
  let prev = e.sample(0, !aimed)
  for (const i of Array(hz / 10).keys()) {
    const v = e.sample((i + 1) / hz, aimed)
    assert.ok(v >= 0 && v <= 1 && (aimed ? v > prev : v < prev))
    prev = v
  }
  return prev
}
test('monotonicity and 30/60/120 Hz invariance after 100 ms', () => {
  for (const aimed of [true, false]) {
    const [a, b, c] = [30, 60, 120].map(hz => run(hz, aimed))
    assert.ok(Math.abs(a - b) < 1e-4 && Math.abs(b - c) < 1e-4)
  }
})
test('shorter attack than release and endpoint settling', () => {
  const [atk, rel] = [sightEnvelope(), sightEnvelope()]
  atk.sample(0, false)
  rel.sample(0, true)
  assert.ok(atk.sample(0.05, true) > 1 - rel.sample(0.05, false))
  assert.equal(atk.sample(0.2, true), 1)
  assert.ok(rel.sample(0.2, false) > 0)
  assert.equal(rel.sample(0.4, false), 0)
})
test('snaps on first sample, same timestamp, reversal, gap and reset', () => {
  const e = sightEnvelope()
  assert.equal(e.sample(1, true), 1)
  assert.equal(e.sample(1, false), 1)
  assert.equal(e.sample(0.5, false), 0)
  assert.equal(e.sample(0.8, true), 1)
  e.reset()
  assert.equal(e.sample(0.81, false), 0)
})

test('one sight mask registers both light layers and tracks the active lens', () => {
  const sheet = () => ({
    vertexShader: 'void main(){ gl_Position=vec4(1.); }',
    fragmentShader: 'void main(){\n#include <colorspace_fragment>\n}',
    uniforms: {}
  })
  const a = sheet(), b = sheet(), dormant = sheet()
  const mask = sightMask()
  mask.attach(a)
  mask.attach(b)
  assert.equal(a.uniforms.fanSight, b.uniforms.fanSight)
  assert.equal(dormant.uniforms.fanSight, undefined)
  mask.update(0, false, 16/9)
  const u = a.uniforms.fanSight.value
  assert.deepEqual(u, {x:16/9, y:0})
  mask.update(.1, true, 3/4)
  assert.equal(u.x, .75)
  assert.ok(u.y > .96)
  assert.match(a.vertexShader, /fanClip=gl_Position.xyw/)
  assert.match(a.fragmentShader, /<colorspace_fragment>[\s\S]*gl_FragColor\*=/)
  mask.reset()
  mask.update(.11, false)
  assert.equal(u.y, 0)
})
