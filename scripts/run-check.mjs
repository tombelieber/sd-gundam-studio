#!/usr/bin/env node
/**
 * SOTA Local-First Quality Gate Runner (`npm run check:fast` & `npm run check`).
 *
 * - `--fast`: runs `perf:static` + `typecheck` in parallel (< 1s budget)
 * - default (`check`): runs `--fast` + full unit test suite (`< 8s` budget) and stamps
 *   a 15-minute fail-closed git-tree-fingerprint check receipt for `.githooks/pre-push`.
 * - `--allow-cached`: reuses valid check receipt when the git tree is byte-identical.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  appendPerfSample,
  readValidCheckReceipt,
  writeCheckReceipt,
} from './harness-lib.mjs'

function runAsync(cmd, args, { label }) {
  return new Promise((resolve) => {
    const t0 = performance.now()
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', d => { out += d.toString('utf8') })
    child.stderr.on('data', d => { out += d.toString('utf8') })
    child.on('close', code => {
      resolve({
        label,
        code: code ?? 1,
        durationMs: performance.now() - t0,
        output: out,
      })
    })
  })
}

async function runFastStage() {
  const t0 = performance.now()
  const tscBin = path.resolve('node_modules/.bin/tsc')
  const [inv, tsc] = await Promise.all([
    runAsync(process.execPath, ['scripts/check-perf-invariants.mjs'], { label: 'perf:static' }),
    runAsync(tscBin, ['--noEmit'], { label: 'typecheck' }),
  ])
  const fastMs = performance.now() - t0
  for (const r of [inv, tsc]) {
    if (r.code !== 0) {
      process.stderr.write(`[check] FAIL ${r.label} (${(r.durationMs / 1000).toFixed(2)}s)\n${r.output}\n`)
      return { ok: false, fastMs, inv, tsc }
    }
  }
  appendPerfSample('checkFast', fastMs, {
    perfStaticSec: +(inv.durationMs / 1000).toFixed(3),
    typecheckSec: +(tsc.durationMs / 1000).toFixed(3),
  })
  const invLine = inv.output.trim().split('\n').pop() || 'OK'
  console.log(`[check:fast] PASS in ${(fastMs / 1000).toFixed(2)}s (${invLine}; typecheck ${(tsc.durationMs / 1000).toFixed(2)}s)`)
  return { ok: true, fastMs, inv, tsc }
}

async function main() {
  const rawArgs = process.argv.slice(2)
  let fastOnly = false
  let allowCached = false
  const testArgs = []
  for (const tok of rawArgs) {
    if (tok === '--fast') fastOnly = true
    else if (tok === '--allow-cached') allowCached = true
    else testArgs.push(tok)
  }

  if (allowCached && !fastOnly && testArgs.length === 0) {
    const cached = readValidCheckReceipt({ requiredChecks: ['perf:static', 'typecheck', 'test'] })
    if (cached.valid) {
      const ageSec = Math.round(cached.ageMs / 1000)
      console.log(`[check] Reusing verified check receipt (age=${ageSec}s, head=${cached.receipt.head.slice(0, 7)}, checks=${cached.receipt.checks.join(',')})`)
      process.exit(0)
    }
  }

  const started = performance.now()
  const fast = await runFastStage()
  if (!fast.ok) process.exit(1)
  if (fastOnly) process.exit(0)

  const testStart = performance.now()
  const testCode = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['scripts/run-tests.mjs', ...testArgs], { stdio: 'inherit' })
    child.on('close', code => resolve(code ?? 1))
  })
  if (testCode !== 0) process.exit(testCode)

  const totalMs = performance.now() - started
  const testMs = performance.now() - testStart
  appendPerfSample('check', totalMs, { testSec: +(testMs / 1000).toFixed(3) })
  writeCheckReceipt({
    checks: ['perf:static', 'typecheck', 'test'],
    durationMs: totalMs,
    passed: true,
  })
  console.log(`[check] PASS in ${(totalMs / 1000).toFixed(2)}s (receipt stamped for pre-push reuse)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('[check] FAIL:', err)
    process.exit(1)
  })
}
