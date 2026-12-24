#!/usr/bin/env node
/**
 * Local $0 Harness Speed Telemetry Report (`npm run perf:stats [--json]`).
 * Reads `<git-common-dir>/sd-gundam-studio-perf-log.jsonl` and compares P50/P95/latest
 * against `tools/speed-budgets.json`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPerfLogPath, readPerfSamples, summarizePerfSamples } from './harness-lib.mjs'

function main() {
  const jsonOut = process.argv.includes('--json')
  const budgetsPath = path.resolve('tools/speed-budgets.json')
  const budgetsDoc = fs.existsSync(budgetsPath) ? JSON.parse(fs.readFileSync(budgetsPath, 'utf8')) : {}
  const budgets = budgetsDoc.stages || {}
  const samples = readPerfSamples(process.cwd())
  const summary = summarizePerfSamples(samples, budgets)
  const report = {
    logPath: getPerfLogPath(process.cwd()),
    totalSamples: samples.length,
    budgets,
    summary,
  }
  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  console.log(`[perf:stats] log=${report.logPath} (samples=${samples.length})`)
  if (!samples.length) {
    console.log('No local harness timing samples yet. Run `npm run check` or `npm run verify:affected` first.')
    return
  }
  console.table(summary)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
