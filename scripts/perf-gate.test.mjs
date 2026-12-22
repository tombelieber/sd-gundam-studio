import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluateBudgets, isSoftwareRenderer, ratchetBudgets } from './perf-gate.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUDGETS = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'perf-budgets.json'), 'utf8'))

const GOOD_METRICS = {
  coldLoad: {
    bootMs: 1680,
    mainJsBytes: 824,
    startupJsBytes: 3642947,
    cityBinBytes: 446082,
  },
  desktopDrill: {
    frames: 320,
    maxMs: 17.4,
    entryFreezes120: 0,
    hitches33: 0,
    freezes120: 0,
    programsDelta: 0,
    callsWol: 113,
    trianglesWol: 1230000,
    jsP95Ms: 4.1,
    hudMaxMs: 1.5,
    vramMb: 180,
  },
  desktopExplore: {
    frames: 150,
    maxMs: 17.0,
    freezes120: 0,
    callsWol: 90,
    trianglesWol: 1450000,
  },
  mobileDrill4x: {
    frames: 180,
    maxMs: 27.6,
    entryFreezes120: 0,
    hitches33: 0,
    freezes120: 0,
    callsWol: 100,
    trianglesWol: 355000,
    hudMaxMs: 2.4,
    jsP95Ms: 11.2,
    postGcHeapMb: 178,
    vramMb: 120,
  },
}

test('evaluateBudgets passes healthy v1.22 baseline metrics', () => {
  const res = evaluateBudgets(BUDGETS, GOOD_METRICS, [])
  assert.equal(res.ok, true, JSON.stringify(res.failures))
})

test('evaluateBudgets fails closed on freezes, shader compile deltas, draw call spikes, low frames, and runtime errors', () => {
  const bad = structuredClone(GOOD_METRICS)
  bad.coldLoad.bootMs = 5400
  bad.coldLoad.mainJsBytes = 5_674_143
  bad.desktopDrill.freezes120 = 1
  bad.desktopDrill.programsDelta = 2
  bad.desktopExplore.callsWol = 190
  bad.mobileDrill4x.hudMaxMs = 9.2
  bad.mobileDrill4x.trianglesWol = 980000
  bad.mobileDrill4x.postGcHeapMb = 320
  bad.mobileDrill4x.frames = 0

  const res = evaluateBudgets(BUDGETS, bad, ['[desktopDrill] exception: Boom'])
  assert.equal(res.ok, false)
  assert.ok(res.failures.some(f => f.metric === 'consoleError'))
  assert.ok(res.failures.some(f => f.scenario === 'coldLoad' && f.metric === 'bootMs'))
  assert.ok(res.failures.some(f => f.scenario === 'coldLoad' && f.metric === 'mainJsBytes'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'freezes120'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'programsDelta'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopExplore' && f.metric === 'callsWol'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'hudMaxMs'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'trianglesWol'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'postGcHeapMb'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'frames'))
})

test('ratchetBudgets only tightens caps and never loosens existing budgets', () => {
  const next = ratchetBudgets(BUDGETS, GOOD_METRICS, 1.2)
  assert.ok(next.scenarios.desktopDrill.maxFrameMs <= BUDGETS.scenarios.desktopDrill.maxFrameMs)
  assert.ok(next.scenarios.desktopDrill.maxCallsWol <= BUDGETS.scenarios.desktopDrill.maxCallsWol)
  assert.ok(next.scenarios.mobileDrill4x.maxHudMaxMs < BUDGETS.scenarios.mobileDrill4x.maxHudMaxMs)

  const slower = structuredClone(GOOD_METRICS)
  slower.desktopDrill.maxMs = 25.5
  const nonLoosened = ratchetBudgets(BUDGETS, slower, 1.2)
  assert.equal(nonLoosened.scenarios.desktopDrill.maxFrameMs, BUDGETS.scenarios.desktopDrill.maxFrameMs)
})

test('isSoftwareRenderer rejects SwiftShader/llvmpipe and allows Metal', () => {
  assert.equal(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))'), true)
  assert.equal(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)'), true)
  assert.equal(isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)'), false)
})
