import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeTraceEvents } from './bench-120hz-target.mjs'
import {
  classifyHkZone,
  evaluate50pPvpChecklist,
  summarizeNumericSeries,
} from './qualify-50p-hk-pvp.mjs'

test('classifyHkZone partitions Kowloon, Victoria Harbour, and Hong Kong Island coordinates', () => {
  assert.equal(classifyHkZone(120, -120), 'kowloon')
  assert.equal(classifyHkZone(0, 10), 'victoria_harbour')
  assert.equal(classifyHkZone(-135, 145), 'hk_island')
  assert.equal(classifyHkZone(NaN, 0), 'unknown')
})

test('summarizeNumericSeries computes deterministic percentiles', () => {
  const s = summarizeNumericSeries([16.5, 16.7, 16.6, 16.8, 17.0])
  assert.equal(s.n, 5)
  assert.equal(s.min, 16.5)
  assert.equal(s.p50, 16.7)
  assert.equal(s.max, 17.0)
})

test('evaluate50pPvpChecklist enforces >=50 active players, roster parity, >=99% chase presentation, and >=99% converge main-thread windows', () => {
  const passingReport = {
    phases: {
      spread: {
        minActivePlayers: 52,
        serverActiveCount: 52,
        roomOverlayCount: 52,
        zones: { kowloon: 18, victoria_harbour: 15, hk_island: 19 },
      },
      chase: {
        minActivePlayers: 52,
        distantToVisibleVerified: true,
        sharedDamageChunks: 14,
        damageLedgerAgreed: true,
        trace: { presentation: { n: 960, le8334Count: 958, le8334Ratio: 958 / 960 } },
      },
      converge: {
        minActivePlayers: 52,
        peakConvergedInBowl: 52,
        unexpectedDisconnects: 0,
        combat: { hits: 140, kills: 18, respawns: 16, outcomeParityOk: true },
        trace: { beginFrameMain: { n: 960, under6Count: 955, under6Ratio: 955 / 960 } },
      },
    },
  }
  assert.deepEqual(evaluate50pPvpChecklist(passingReport, 50), { ok: true, failures: [] })

  const failingReport = structuredClone(passingReport)
  failingReport.phases.chase.trace.presentation = { n: 960, le8334Count: 940, le8334Ratio: 940 / 960 }
  failingReport.phases.converge.trace.beginFrameMain = { n: 960, under6Count: 945, under6Ratio: 945 / 960 }
  const res = evaluate50pPvpChecklist(failingReport, 50)
  assert.equal(res.ok, false)
  assert.equal(res.failures.length, 2)
})

test('summarizeTraceEvents deduplicates Presentation timestamps (<1ms) and merges nested RunTask durations inside BeginFrame windows', () => {
  const events = [
    { name: 'audit-start', pid: 42, tid: 7, ts: 100_000 },
    // 3 BeginFrame markers -> 2 windows: [100_000, 108_333] and [108_333, 116_666]
    { name: 'BeginFrame', pid: 42, tid: 7, ts: 100_000 },
    { name: 'BeginFrame', pid: 42, tid: 7, ts: 108_333 },
    { name: 'BeginFrame', pid: 42, tid: 7, ts: 116_666 },
    // Window 1: nested RunTask [101_000, 105_200] + inner [102_000, 104_000] => merged 4.200ms (< 6.000ms)
    { name: 'ThreadControllerImpl::RunTask', ph: 'X', pid: 42, tid: 7, ts: 101_000, dur: 4_200 },
    { name: 'RunTask', ph: 'X', pid: 42, tid: 7, ts: 102_000, dur: 2_000 },
    // Window 2: 6.400ms (>= 6.000ms)
    { name: 'ThreadControllerImpl::RunTask', ph: 'X', pid: 42, tid: 7, ts: 109_000, dur: 6_400 },
    // Presentation timestamps with a <1ms duplicate (100_500, 100_800 -> 0.3ms ignored, 108_833 -> 8.033ms <= 8.334ms)
    { name: 'AnimationFrame::Presentation', pid: 42, tid: 1, ts: 100_500 },
    { name: 'AnimationFrame::Presentation', pid: 42, tid: 1, ts: 100_800 },
    { name: 'AnimationFrame::Presentation', pid: 42, tid: 1, ts: 108_833 },
    { name: 'audit-end', pid: 42, tid: 7, ts: 120_000 },
  ]
  const summary = summarizeTraceEvents(events, 42)
  assert.equal(summary.beginFrameMain.n, 2)
  assert.equal(summary.beginFrameMain.under6Count, 1)
  assert.equal(summary.beginFrameMain.under6Ratio, 0.5)
  assert.equal(summary.presentation.n, 1)
  assert.equal(summary.presentation.le8334Count, 1)
  assert.equal(summary.presentation.le8334Ratio, 1)
})
