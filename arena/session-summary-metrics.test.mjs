import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionPerfTracker, resolveBackendTag } from './session-summary-metrics.mjs'

test('hangar prewarm freezes do not poison a smooth WebGPU session', () => {
  const profiler = { freezes120: 2, hitches50: 4 }
  const tracker = createSessionPerfTracker(profiler)
  tracker.tick(0.5)
  tracker.tick(2.0)
  tracker.tick(45)

  const snap = tracker.snapshot({
    freezes120: profiler.freezes120,
    hitches50: profiler.hitches50,
    offscreenWorker: false,
    total: { p95: 16.7 }
  })
  assert.deepEqual(snap, {
    had_freeze: false,
    freeze_count: 0,
    entry_freeze: false,
    smooth: true
  })
  assert.equal(resolveBackendTag({ engineInfo: { backend: 'webgpu' } }, { engine: 'webgl2' }), 'webgpu')
  assert.equal(resolveBackendTag({ backend: 'webgl2' }, null), 'webgl2')
  assert.equal(resolveBackendTag(null, { engine: 'webgpu' }), 'webgpu')
  assert.equal(resolveBackendTag(null, { engine: 'other' }), '')
})

test('mode-entry freeze within 2s is tracked as entry_freeze without poisoning steady-state', () => {
  const profiler = { freezes120: 1, hitches50: 1 }
  const tracker = createSessionPerfTracker(profiler)
  profiler.freezes120 = 2
  profiler.hitches50 = 2
  tracker.tick(0.8)
  tracker.tick(2.0)
  tracker.tick(90)

  const snap = tracker.snapshot({
    freezes120: 2,
    hitches50: 2,
    offscreenWorker: false,
    total: { p95: 16.8 }
  })
  assert.deepEqual(snap, {
    had_freeze: false,
    freeze_count: 0,
    entry_freeze: true,
    smooth: true
  })
})

test('steady-state freeze marks session unsmooth and second session starts clean', () => {
  const profiler = { freezes120: 1, hitches50: 1 }
  const s1 = createSessionPerfTracker(profiler)
  s1.tick(2.1)
  profiler.freezes120 = 2
  profiler.hitches50 = 3
  s1.tick(15)

  assert.deepEqual(
    s1.snapshot({ freezes120: 2, hitches50: 3, offscreenWorker: false, total: { p95: 17 } }),
    { had_freeze: true, freeze_count: 1, entry_freeze: false, smooth: false }
  )

  const s2 = createSessionPerfTracker(profiler)
  s2.tick(2.5)
  s2.tick(30)
  assert.deepEqual(
    s2.snapshot({ freezes120: 2, hitches50: 3, offscreenWorker: false, total: { p95: 16.5 } }),
    { had_freeze: false, freeze_count: 0, entry_freeze: false, smooth: true }
  )
})

test('short bounce under 2s with entry freeze reports entry_freeze only', () => {
  const profiler = { freezes120: 0, hitches50: 0 }
  const tracker = createSessionPerfTracker(profiler)
  profiler.freezes120 = 1
  tracker.tick(1.2)
  assert.deepEqual(
    tracker.snapshot({ freezes120: 1, hitches50: 1, offscreenWorker: false, total: { p95: 18 } }),
    { had_freeze: false, freeze_count: 0, entry_freeze: true, smooth: false }
  )
})

test('external reset re-anchors cleanly, mid-session tabbing retains freezes, and workerP95Ms governs smooth', () => {
  const profiler = { freezes120: 3, hitches50: 5 }
  const tracker = createSessionPerfTracker(profiler)
  tracker.tick(2.0)

  // Real freeze occurs before tabbing out and back (same tracker instance).
  profiler.freezes120 = 4
  profiler.hitches50 = 6
  tracker.tick(12)
  assert.deepEqual(
    tracker.snapshot({ freezes120: 4, hitches50: 6, offscreenWorker: true, workerP95Ms: 16.2, total: { p95: 40 } }),
    { had_freeze: true, freeze_count: 1, entry_freeze: false, smooth: false }
  )

  // Offscreen workerP95Ms > 25 marks smooth=false even with 0 freezes.
  const workerTracker = createSessionPerfTracker(profiler)
  workerTracker.tick(2.0)
  assert.deepEqual(
    workerTracker.snapshot({ freezes120: 4, hitches50: 6, offscreenWorker: true, workerP95Ms: 28.4, total: { p95: 16 } }),
    { had_freeze: false, freeze_count: 0, entry_freeze: false, smooth: false }
  )

  // Explicit external profiler.reset() drops counters to 0.
  profiler.freezes120 = 0
  profiler.hitches50 = 0
  workerTracker.tick(10)
  profiler.freezes120 = 1
  profiler.hitches50 = 1
  assert.deepEqual(
    workerTracker.snapshot({ freezes120: 1, hitches50: 1, offscreenWorker: true, workerP95Ms: 16.4, total: { p95: 16 } }),
    { had_freeze: true, freeze_count: 1, entry_freeze: false, smooth: false }
  )
})
