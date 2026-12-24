#!/usr/bin/env node
/**
 * Diff-Aware Verification Router (`npm run verify:affected [--base origin/main] [--plan-only] [--json]`).
 *
 * Inspects git changes (committed ahead of base + staged + unstaged + untracked),
 * maps changed source files to their exact unit tests (by basename + reverse static import graph),
 * runs `check:fast` + affected unit tests in 1-4s, and outputs the exact minimal browser/GPU gate
 * required for this layer (e.g. `verify:matrix --only hud` for HUD edits instead of 20+ min full suite).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendPerfSample } from './harness-lib.mjs'
import { discoverTestFiles } from './run-tests.mjs'

const DOC_ONLY_RE = /\.(?:md|txt|jsonc?)$/i
const HUD_LAYER_RE = /^arena\/(?:hud|instruments|targeting|panel\.css|play\.css|responsive\.css|chart\.css|play\.html|mobile-touch)/i
const RELEASE_NOTES_RE = /^(?:arena\/release-notes(?:-[a-z]+)?\.mjs|publish\/updates(?:-media\/|\.(?:html|mjs)))$/i
const BUILD_HARNESS_RE = /^(?:publish\/build\.cjs|arena\/pack\.mjs|scripts\/|tools\/|\.githooks\/|harness\.config\.json|package\.json)/i
const RUNTIME_ENGINE_RE = /^(?:arena\/.+\.mjs|render\.js|pilot\/.+\.js)$/i

export function collectChangedFiles({ base = 'origin/main', cwd = process.cwd() } = {}) {
  const files = new Set()
  const runGit = (...args) => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return ''
    }
  }
  const addLines = out => {
    for (const line of out.split('\n')) {
      const f = line.trim()
      if (f) files.add(f.replaceAll('\\', '/'))
    }
  }
  addLines(runGit('diff', '--name-only', `${base}...HEAD`))
  addLines(runGit('diff', '--name-only', '--cached'))
  addLines(runGit('diff', '--name-only'))
  addLines(runGit('ls-files', '--others', '--exclude-standard'))
  return [...files].sort()
}

export function resolveAffectedPlan(changedFiles, allTests, cwd = process.cwd()) {
  const absRoot = path.resolve(cwd)
  const testSet = new Set(allTests)
  const selectedTests = new Set()
  const layers = new Set()

  // Build reverse import lookup once across test files (cheap ~40ms for 308 small files).
  const testSources = new Map()
  const getTestSrc = t => {
    if (!testSources.has(t)) {
      try {
        testSources.set(t, fs.readFileSync(path.join(absRoot, t), 'utf8'))
      } catch {
        testSources.set(t, '')
      }
    }
    return testSources.get(t)
  }

  for (const file of changedFiles) {
    if (testSet.has(file)) {
      selectedTests.add(file)
      layers.add('tests')
      continue
    }
    if (RELEASE_NOTES_RE.test(file)) {
      layers.add('release-notes')
      if (testSet.has('arena/release-notes.test.mjs')) selectedTests.add('arena/release-notes.test.mjs')
      if (testSet.has('scripts/check-release-notes-sync.test.mjs')) selectedTests.add('scripts/check-release-notes-sync.test.mjs')
    } else if (HUD_LAYER_RE.test(file)) {
      layers.add('hud')
    } else if (BUILD_HARNESS_RE.test(file)) {
      layers.add('harness')
    } else if (RUNTIME_ENGINE_RE.test(file)) {
      layers.add('runtime-engine')
    } else if (DOC_ONLY_RE.test(file)) {
      layers.add('docs')
      continue
    } else {
      layers.add('other')
    }

    const base = path.basename(file)
    const stem = base.replace(/\.(?:mjs|cjs|js|css|html|json)$/, '')
    const dir = path.dirname(file)
    for (const t of allTests) {
      if (selectedTests.has(t)) continue
      if (t === `${dir}/${stem}.test.mjs` || t === `${dir}/${stem}.test.js`) {
        selectedTests.add(t)
        continue
      }
      if (stem.length >= 4 && getTestSrc(t).includes(base)) {
        selectedTests.add(t)
      }
    }
  }

  const followUpGates = []
  if (layers.has('runtime-engine')) {
    followUpGates.push('npm run perf:gate -- --site <built-site-dir> (all-spec mandatory before ship)')
    followUpGates.push('npm run verify:matrix -- --site <built-site-dir> --only hud,clash')
  } else if (layers.has('hud')) {
    followUpGates.push('npm run verify:matrix -- --site <built-site-dir> --only hud (~20s)')
  }
  if (layers.has('release-notes')) {
    followUpGates.push('node scripts/check-release-notes-sync.mjs --require-synced --require-bump-on-player-change')
  }

  return {
    changedFiles,
    layers: [...layers].sort(),
    affectedTests: [...selectedTests].sort(),
    followUpGates,
    requiresFullSuite: selectedTests.size === 0 && changedFiles.some(f => !DOC_ONLY_RE.test(f)),
  }
}

function main() {
  const argv = process.argv.slice(2)
  let base = 'origin/main'
  let planOnly = false
  let jsonOut = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base' && argv[i + 1]) base = argv[++i]
    else if (argv[i] === '--plan-only') planOnly = true
    else if (argv[i] === '--json') jsonOut = true
  }

  const started = performance.now()
  const changed = collectChangedFiles({ base })
  const allTests = discoverTestFiles(process.cwd())
  const plan = resolveAffectedPlan(changed, allTests, process.cwd())

  if (planOnly) {
    console.log(JSON.stringify(plan, null, 2))
    return
  }

  // Always run fast static + typecheck gate (< 0.4s)
  const fast = spawnSync(process.execPath, ['scripts/run-check.mjs', '--fast'], { stdio: jsonOut ? 'pipe' : 'inherit' })
  if (fast.status !== 0) {
    if (jsonOut) console.log(JSON.stringify({ ok: false, stage: 'check:fast', plan, stderr: fast.stderr?.toString('utf8') }, null, 2))
    process.exit(fast.status || 1)
  }

  let ranTests = []
  if (plan.affectedTests.length > 0) {
    ranTests = plan.affectedTests
    const res = spawnSync(process.execPath, ['scripts/run-tests.mjs', ...ranTests], { stdio: jsonOut ? 'pipe' : 'inherit' })
    if (res.status !== 0) {
      if (jsonOut) console.log(JSON.stringify({ ok: false, stage: 'affected-tests', plan, ranTests }, null, 2))
      process.exit(res.status || 1)
    }
  } else if (plan.requiresFullSuite) {
    ranTests = ['<full-suite>']
    const res = spawnSync(process.execPath, ['scripts/run-tests.mjs'], { stdio: jsonOut ? 'pipe' : 'inherit' })
    if (res.status !== 0) process.exit(res.status || 1)
  }

  const elapsedMs = performance.now() - started
  appendPerfSample('verifyAffected', elapsedMs, {
    changed: changed.length,
    testsRun: plan.affectedTests.length,
    layers: plan.layers,
  })

  if (jsonOut) {
    console.log(JSON.stringify({
      ok: true,
      elapsedSec: +(elapsedMs / 1000).toFixed(2),
      plan,
      ranTests,
    }, null, 2))
  } else {
    console.log(`[verify:affected] PASS in ${(elapsedMs / 1000).toFixed(2)}s (changed=${changed.length}, layers=[${plan.layers.join(',')}], tests=${plan.affectedTests.length})`)
    if (plan.followUpGates.length) {
      console.log(`[verify:affected] Recommended browser gate(s):\n  - ${plan.followUpGates.join('\n  - ')}`)
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
