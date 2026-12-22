import test from 'node:test'
import assert from 'node:assert/strict'
import { autoMaxQuality, isCoarsePointer, pixelBudget, resolveQuality, stepQualityBudget } from './quality-policy.mjs'

test('auto ceiling follows both viewport axes, pointer and reported memory', () => {
  for (const [width, height, coarse, deviceMemory, cap] of [
    [390, 844, false, 8, 1], [932, 430, false, 8, 1], [1024, 768, true, 8, 1],
    [1440, 900, false, 4, 1], [1440, 900, false, 2, 0], [1440, 900, false, 8, 2], [850, 768, false, 0, 2]
  ]) {
    const matchMedia = query => ({ matches: query === '(pointer: coarse)' && coarse })
    const env = { width, height, matchMedia, deviceMemory }
    assert.equal(autoMaxQuality(env), cap)
    assert.equal(resolveQuality('auto', env), cap)
    for (const mode of ['0', '1', '2']) assert.equal(resolveQuality(mode, env), Number(mode))
  }
  assert.equal(autoMaxQuality({ width: 1440, height: 900, deviceMemory: 8, degraded: true }), 0)
  assert.equal(resolveQuality('auto', { width: 1440, height: 900, deviceMemory: 8, degraded: true }), 0)
})

test('sustained slow frames lower quality and recovery never reallocates higher tiers', () => {
  const state = { mode: 'auto', q: 2, slow: 0 }
  for (const q of [2, 1]) {
    for (let i = 0; i < 13; i++) assert.equal(stepQualityBudget(state, .1), q)
    assert.equal(stepQualityBudget(state, .1), q - 1)
    assert.equal(state.slow, 0)
    for (let i = 0; i < 1200; i++) assert.equal(stepQualityBudget(state, .01), q - 1)
  }
  for (let i = 0; i < 20; i++) assert.equal(stepQualityBudget(state, .1), 0)
})

test('background, invalid, stalled and manual frames leave the budget untouched', () => {
  const state = { mode: 'auto', q: 2, slow: 1.3 }
  for (const dt of [0, -1, NaN, .181]) stepQualityBudget(state, dt)
  stepQualityBudget(state, .1, true)
  state.mode = '2'
  stepQualityBudget(state, .1)
  assert.equal(state.q, 2)
  assert.equal(state.slow, 1.3)
  state.mode = 'auto'
  stepQualityBudget(state, .026)
  assert.equal(state.slow, 1.3 - .026 * .65)
})

test('steady 30Hz OS Low Power Mode VSync lock (including ProMotion 41.7ms ticks) never drops quality tier while real stutters still downgrade', () => {
  const lpm = { mode: 'auto', q: 1, slow: 0 }
  for (let i = 0; i < 300; i++) {
    const dt = i % 5 === 0 ? 0.0417 : 1 / 30
    assert.equal(stepQualityBudget(lpm, dt, false), 1, `frame ${i} dropped q under 30Hz ProMotion LPM`)
  }
  assert.equal(lpm.slow, 0)

  // Genuine stuttering GPU (< 22 FPS / erratic spikes) must still step down cleanly.
  const slowGpu = { mode: 'auto', q: 1, slow: 0 }
  for (let i = 0; i < 40; i++) {
    stepQualityBudget(slowGpu, i % 2 === 0 ? 0.048 : 0.062, false)
  }
  assert.equal(slowGpu.q, 0)
})

test('pixelBudget keeps crisp Retina ratios on coarse pointers (>=1.0x CSS floor) and desktop q=2 unchanged', () => {
  assert.equal(isCoarsePointer(q => ({ matches: q === '(pointer: coarse)' })), true)
  assert.equal(isCoarsePointer(() => ({ matches: false })), false)
  assert.equal(isCoarsePointer(() => { throw new Error('blocked') }), false)
  assert.deepEqual(pixelBudget(2, false), { limit: 2.7e6, ratio: 2 })
  assert.deepEqual(pixelBudget(2, true), { limit: 2.7e6, ratio: 2 })
  assert.deepEqual(pixelBudget(1, false), { limit: 1.5e6, ratio: 1.4 })
  assert.deepEqual(pixelBudget(1, true), { limit: 1.5e6, ratio: 1.65 })
  assert.deepEqual(pixelBudget(0, false), { limit: 0.85e6, ratio: 1 })
  assert.deepEqual(pixelBudget(0, true), { limit: 0.85e6, ratio: 1.1 })
})
