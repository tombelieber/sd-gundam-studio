#!/usr/bin/env node
/**
 * Fast, Zero-Flake Local Unit Test Runner (`npm test`).
 *
 * Splits wall-clock timing-budget stress tests (3 files) out of the high-concurrency
 * worker pool so 305+ normal unit tests run at peak CPU saturation (~5-6s) without
 * starving wall-clock P95 assertions in `stress-100-pilots.test.mjs`, then runs the
 * 3 timing-sensitive tests cleanly at concurrency=2 (~0.7s).
 *
 * Supports:
 *   - forwarding explicit test files or node:test flags
 *   - `--allow-cached`: reuses valid 15-min git-tree-fingerprint receipt (0.1s)
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendPerfSample, readValidCheckReceipt } from './harness-lib.mjs'

const SKIP_DIRS = new Set(['node_modules', '.git', '.wrangler', 'dist', 'output'])
const TIMING_SENSITIVE_TESTS = new Set([
  'arena/stress-100-pilots.test.mjs',
  'arena/collapse-hazards.test.mjs',
  'arena/domino-cascade.test.mjs',
  'arena/rubble-mounds.test.mjs',
  'scripts/check-perf-invariants.test.mjs',
])

export function discoverTestFiles(rootDir = process.cwd()) {
  const absRoot = path.resolve(rootDir)
  const out = []
  const walk = (dir, relBase = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, rel)
      } else if (entry.isFile() && /\.test\.(?:mjs|js|cjs)$/.test(entry.name)) {
        out.push(rel)
      }
    }
  }
  walk(absRoot)
  return out.sort()
}

export function splitTestBatches(files) {
  const parallel = []
  const timing = []
  for (const f of files) {
    const norm = String(f).replaceAll('\\', '/').replace(/^\.\//, '')
    if (TIMING_SENSITIVE_TESTS.has(norm)) timing.push(norm)
    else parallel.push(norm)
  }
  return { parallel, timing }
}

function runNodeTest(files, { concurrency, extraArgs = [], cwd = process.cwd() }) {
  if (!files.length) return { status: 0 }
  const args = ['--test', `--test-concurrency=${concurrency}`, ...extraArgs, ...files]
  return spawnSync(process.execPath, args, { cwd, stdio: 'inherit' })
}

function main() {
  const rawArgs = process.argv.slice(2)
  let allowCached = false
  let customConcurrency = null
  const extraFlags = []
  const explicitFiles = []

  for (let i = 0; i < rawArgs.length; i++) {
    const tok = rawArgs[i]
    if (tok === '--allow-cached') {
      allowCached = true
    } else if (tok.startsWith('--test-concurrency=')) {
      customConcurrency = Math.max(1, Number.parseInt(tok.split('=')[1], 10) || 1)
    } else if (tok === '--test-concurrency' && rawArgs[i + 1]) {
      customConcurrency = Math.max(1, Number.parseInt(rawArgs[++i], 10) || 1)
    } else if (tok.startsWith('-')) {
      extraFlags.push(tok)
    } else {
      explicitFiles.push(tok)
    }
  }

  if (allowCached && explicitFiles.length === 0 && extraFlags.length === 0) {
    const check = readValidCheckReceipt({ requiredChecks: ['test'] })
    if (check.valid) {
      const ageSec = Math.round(check.ageMs / 1000)
      console.log(`[run-tests] Reusing verified check receipt (age=${ageSec}s, head=${check.receipt.head.slice(0, 7)})`)
      process.exit(0)
    }
  }

  const started = performance.now()
  const files = explicitFiles.length ? explicitFiles : discoverTestFiles(process.cwd())
  const { parallel, timing } = splitTestBatches(files)
  const cpus = typeof os.availableParallelism === 'function' ? os.availableParallelism() : (os.cpus()?.length || 4)
  const fastConcurrency = customConcurrency ?? Math.min(16, Math.max(4, cpus))

  if (parallel.length > 0) {
    const res1 = runNodeTest(parallel, { concurrency: fastConcurrency, extraArgs: extraFlags })
    if (res1.status !== 0) process.exit(res1.status || 1)
  }
  if (timing.length > 0) {
    const timingConcurrency = Math.min(2, customConcurrency ?? 2)
    const res2 = runNodeTest(timing, { concurrency: timingConcurrency, extraArgs: extraFlags })
    if (res2.status !== 0) process.exit(res2.status || 1)
  }

  const elapsedMs = performance.now() - started
  if (explicitFiles.length === 0) {
    appendPerfSample('unitTests', elapsedMs, { files: files.length, concurrency: fastConcurrency })
    console.log(`[run-tests] PASS (${files.length} files in ${(elapsedMs / 1000).toFixed(2)}s, parallel=${fastConcurrency}, timing=2)`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
