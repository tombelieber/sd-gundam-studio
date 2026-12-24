import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildProdBaselineCacheKey,
  readProdBaselineCache,
  resolveArenaCacheDir,
  summarizePerfSamples,
  writeProdBaselineCache,
} from './harness-lib.mjs'
import { splitTestBatches } from './run-tests.mjs'
import { resolveAffectedPlan } from './verify-affected.mjs'
import { buildChromiumMetalArgs, CHROMIUM_METAL_P_CORE_FEATURES } from './perf-specs.mjs'

test('buildChromiumMetalArgs enforces Apple Silicon P-core flags and Metal WebGPU flags', () => {
  const args = buildChromiumMetalArgs({ headless: true, width: 1440, height: 900, userDataDir: '/tmp/u' })
  assert.ok(args.includes('--headless=new'))
  assert.ok(args.includes('--enable-unsafe-webgpu'))
  assert.ok(args.includes(`--disable-features=${CHROMIUM_METAL_P_CORE_FEATURES}`))
  assert.ok(args.some(a => a.includes('MacAllowBackgroundingRenderProcesses')))
  assert.ok(args.some(a => a.includes('UseEcoQoSForBackgroundProcess')))
  assert.ok(args.includes('--user-data-dir=/tmp/u'))
})

test('resolveArenaCacheDir stores persistent cache outside output/ and supports env override', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdg-cache-test-'))
  const orig = process.env.SDG_BUILD_CACHE_DIR
  try {
    process.env.SDG_BUILD_CACHE_DIR = path.join(tmp, 'custom-cache')
    const dir = resolveArenaCacheDir(tmp)
    assert.equal(dir, path.join(tmp, 'custom-cache'))
    assert.ok(fs.existsSync(dir))
    delete process.env.SDG_BUILD_CACHE_DIR
    const fallback = resolveArenaCacheDir(process.cwd())
    assert.ok(!fallback.includes(`${path.sep}output${path.sep}`), `cache must live outside output/: ${fallback}`)
  } finally {
    if (orig == null) delete process.env.SDG_BUILD_CACHE_DIR
    else process.env.SDG_BUILD_CACHE_DIR = orig
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('Prod baseline cache round-trips and invalidates automatically on new prodRev', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdg-prod-cache-'))
  try {
    const keyA = buildProdBaselineCacheKey({ kind: 'bench-5v5-prod', prodUrl: 'https://example.com/play', prodRev: 'revA', extraKey: 'desktop1440p' })
    const keyB = buildProdBaselineCacheKey({ kind: 'bench-5v5-prod', prodUrl: 'https://example.com/play', prodRev: 'revB', extraKey: 'desktop1440p' })
    assert.notEqual(keyA, keyB)

    writeProdBaselineCache({
      kind: 'bench-5v5-prod',
      prodUrl: 'https://example.com/play',
      prodRev: 'revA',
      extraKey: 'desktop1440p',
      data: { fpsAvg: 120 },
      cwd: tmp,
    })
    const hit = readProdBaselineCache({
      kind: 'bench-5v5-prod',
      prodUrl: 'https://example.com/play',
      prodRev: 'revA',
      extraKey: 'desktop1440p',
      cwd: tmp,
    })
    assert.equal(hit?.data?.fpsAvg, 120)

    const miss = readProdBaselineCache({
      kind: 'bench-5v5-prod',
      prodUrl: 'https://example.com/play',
      prodRev: 'revB',
      extraKey: 'desktop1440p',
      cwd: tmp,
    })
    assert.equal(miss, null)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('splitTestBatches isolates wall-clock stress tests from high-concurrency pool', () => {
  const { parallel, timing } = splitTestBatches([
    'arena/hud.test.mjs',
    'arena/stress-100-pilots.test.mjs',
    'arena/domino-cascade.test.mjs',
    'scripts/perf-gate.test.mjs',
  ])
  assert.deepEqual(parallel, ['arena/hud.test.mjs', 'scripts/perf-gate.test.mjs'])
  assert.deepEqual(timing, ['arena/stress-100-pilots.test.mjs', 'arena/domino-cascade.test.mjs'])
})

test('resolveAffectedPlan routes HUD diffs to targeted HUD tests + verify:matrix --only hud', () => {
  const plan = resolveAffectedPlan(
    ['arena/hud.mjs'],
    ['arena/hud.test.mjs', 'arena/mobile-touch-layout.test.mjs', 'scripts/perf-gate.test.mjs'],
    process.cwd(),
  )
  assert.ok(plan.layers.includes('hud'))
  assert.ok(plan.affectedTests.includes('arena/hud.test.mjs'))
  assert.ok(plan.followUpGates.some(g => g.includes('--only hud')))
})

test('summarizePerfSamples computes P50/P95 and flags budget breaches', () => {
  const out = summarizePerfSamples([
    { stage: 'checkFast', durationSec: 0.2 },
    { stage: 'checkFast', durationSec: 0.4 },
    { stage: 'unitTests', durationSec: 9.5 },
  ], { checkFast: 1.0, unitTests: 8.0 })
  assert.equal(out.checkFast.overBudget, false)
  assert.equal(out.unitTests.overBudget, true)
  assert.equal(out.unitTests.latestSec, 9.5)
})
