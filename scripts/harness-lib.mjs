import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_CHECK_RECEIPT_TTL_MS = 15 * 60 * 1000
export const PERF_LOG_FILENAME = 'sd-gundam-studio-perf-log.jsonl'
export const CHECK_RECEIPT_FILENAME = 'sdg-check-receipt.json'
export const PROD_CACHE_SCHEMA_VERSION = 1

let cachedGitCommonDir = new Map()

export function resolveGitCommonDir(cwd = process.cwd()) {
  const absCwd = path.resolve(cwd)
  if (cachedGitCommonDir.has(absCwd)) return cachedGitCommonDir.get(absCwd)
  try {
    const raw = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: absCwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (raw) {
      const resolved = path.resolve(absCwd, raw)
      cachedGitCommonDir.set(absCwd, resolved)
      return resolved
    }
  } catch {}
  cachedGitCommonDir.set(absCwd, null)
  return null
}

/**
 * Resolve a persistent local cache directory that survives `rm -rf output`,
 * is shared across all git worktrees of this repo, and is never committed to Git.
 */
export function resolvePersistentCacheDir(subdir, cwd = process.cwd()) {
  const safeSubdir = String(subdir || 'sdg-cache').replace(/[^a-zA-Z0-9._/-]/g, '_')
  const gitCommon = resolveGitCommonDir(cwd)
  const base = gitCommon || path.resolve(cwd, 'node_modules', '.cache')
  const target = path.join(base, safeSubdir)
  fs.mkdirSync(target, { recursive: true })
  return target
}

/**
 * Resolve the persistent cross-worktree build cache for `arena/pack.mjs` and `scripts/bake-ktx2.mjs`.
 * If legacy `output/arena-cache` exists locally, migrates/seeds any missing entries on first use
 * so developers/agents never pay a cold 24s KTX2 + Freedom.glb re-bake.
 */
export function resolveArenaCacheDir(cwd = process.cwd()) {
  if (process.env.SDG_BUILD_CACHE_DIR) {
    const envDir = path.resolve(process.env.SDG_BUILD_CACHE_DIR)
    fs.mkdirSync(envDir, { recursive: true })
    return envDir
  }
  const cacheDir = resolvePersistentCacheDir('sdg-arena-cache', cwd)
  const legacyDir = path.resolve(cwd, 'output', 'arena-cache')
  if (legacyDir !== cacheDir && fs.existsSync(legacyDir)) {
    seedDirectoryMissingFiles(legacyDir, cacheDir)
  }
  return cacheDir
}

function seedDirectoryMissingFiles(srcDir, dstDir) {
  try {
    fs.mkdirSync(dstDir, { recursive: true })
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = path.join(srcDir, entry.name)
      const dstPath = path.join(dstDir, entry.name)
      if (entry.isDirectory()) {
        seedDirectoryMissingFiles(srcPath, dstPath)
      } else if (entry.isFile() && !fs.existsSync(dstPath)) {
        try {
          fs.linkSync(srcPath, dstPath)
        } catch {
          try { fs.copyFileSync(srcPath, dstPath) } catch {}
        }
      }
    }
  } catch {}
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

export function computeTreeFingerprint(cwd = process.cwd()) {
  const absCwd = path.resolve(cwd)
  try {
    const git = (...args) => execFileSync('git', args, {
      cwd: absCwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const head = git('rev-parse', 'HEAD').trim()
    const status = git('status', '--porcelain=v1', '-uall')
    const diffUnstaged = git('diff', '--no-ext-diff', '--binary')
    const diffStaged = git('diff', '--cached', '--no-ext-diff', '--binary')
    const h = crypto.createHash('sha256')
    h.update(`node:${process.version}\nhead:${head}\nstatus:\n${status}\n`)
    h.update(`unstaged:${sha256Text(diffUnstaged)}\n`)
    h.update(`staged:${sha256Text(diffStaged)}\n`)
    for (const line of status.split('\n')) {
      if (!line.startsWith('?? ')) continue
      const rel = line.slice(3).trim()
      if (!rel) continue
      const full = path.join(absCwd, rel)
      try {
        const st = fs.lstatSync(full)
        if (st.isFile() && st.size <= 4 * 1024 * 1024) {
          h.update(`untracked:${rel}:`)
          h.update(fs.readFileSync(full))
          h.update('\n')
        } else {
          h.update(`untracked-meta:${rel}:${st.size}:${st.mtimeMs}\n`)
        }
      } catch {
        h.update(`untracked-missing:${rel}\n`)
      }
    }
    return {
      ok: true,
      head,
      clean: status.trim().length === 0,
      fingerprint: h.digest('hex'),
    }
  } catch (err) {
    return { ok: false, error: err?.message || String(err), fingerprint: null }
  }
}

export function getCheckReceiptPath(cwd = process.cwd()) {
  const gitCommon = resolveGitCommonDir(cwd)
  const dir = gitCommon || path.resolve(cwd, 'node_modules', '.cache')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, CHECK_RECEIPT_FILENAME)
}

export function writeCheckReceipt({ checks = [], durationMs = 0, passed = true, cwd = process.cwd() } = {}) {
  if (!passed) return null
  const fp = computeTreeFingerprint(cwd)
  if (!fp.ok || !fp.fingerprint) return null
  const receipt = {
    schema: 1,
    timestamp: new Date().toISOString(),
    createdAtMs: Date.now(),
    head: fp.head,
    clean: fp.clean,
    fingerprint: fp.fingerprint,
    nodeVersion: process.version,
    checks,
    durationMs: Math.round(durationMs),
  }
  const receiptPath = getCheckReceiptPath(cwd)
  const tmpPath = `${receiptPath}.${process.pid}.tmp`
  fs.writeFileSync(tmpPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8')
  fs.renameSync(tmpPath, receiptPath)
  return receipt
}

export function readValidCheckReceipt({
  requiredChecks = ['perf:static', 'typecheck', 'test'],
  ttlMs = DEFAULT_CHECK_RECEIPT_TTL_MS,
  cwd = process.cwd(),
  nowMs = Date.now(),
} = {}) {
  const receiptPath = getCheckReceiptPath(cwd)
  if (!fs.existsSync(receiptPath)) return { valid: false, reason: 'missing' }
  let receipt
  try {
    receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  } catch {
    return { valid: false, reason: 'corrupt' }
  }
  if (!receipt || receipt.schema !== 1 || !receipt.fingerprint) {
    return { valid: false, reason: 'invalid-schema' }
  }
  const ageMs = nowMs - Number(receipt.createdAtMs || 0)
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > ttlMs) {
    return { valid: false, reason: 'expired', ageMs }
  }
  const present = new Set(Array.isArray(receipt.checks) ? receipt.checks : [])
  for (const req of requiredChecks) {
    if (!present.has(req)) return { valid: false, reason: `missing-check:${req}` }
  }
  const fp = computeTreeFingerprint(cwd)
  if (!fp.ok || fp.fingerprint !== receipt.fingerprint) {
    return { valid: false, reason: 'tree-changed' }
  }
  return { valid: true, receipt, ageMs }
}

export function getPerfLogPath(cwd = process.cwd()) {
  const gitCommon = resolveGitCommonDir(cwd)
  const dir = gitCommon || path.resolve(cwd, 'node_modules', '.cache')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, PERF_LOG_FILENAME)
}

export function appendPerfSample(stage, durationMs, meta = {}, cwd = process.cwd()) {
  try {
    const logPath = getPerfLogPath(cwd)
    const entry = {
      ts: new Date().toISOString(),
      stage: String(stage),
      durationSec: +(Math.max(0, Number(durationMs) || 0) / 1000).toFixed(3),
      ...meta,
    }
    fs.appendFileSync(logPath, `${JSON.stringify(entry)}\n`, 'utf8')
    return entry
  } catch {
    return null
  }
}

export function readPerfSamples(cwd = process.cwd()) {
  const logPath = getPerfLogPath(cwd)
  if (!fs.existsSync(logPath)) return []
  const lines = fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean)
  const out = []
  for (const line of lines) {
    try { out.push(JSON.parse(line)) } catch {}
  }
  return out
}

export function summarizePerfSamples(samples, budgets = {}) {
  const byStage = new Map()
  for (const s of samples) {
    if (!s?.stage || !Number.isFinite(s.durationSec)) continue
    if (!byStage.has(s.stage)) byStage.set(s.stage, [])
    byStage.get(s.stage).push(s.durationSec)
  }
  const summary = {}
  for (const [stage, vals] of byStage.entries()) {
    const sorted = vals.slice().sort((a, b) => a - b)
    const pct = p => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]
    const latest = vals[vals.length - 1]
    const budgetSec = Number.isFinite(budgets[stage]) ? budgets[stage] : null
    summary[stage] = {
      runs: vals.length,
      latestSec: +latest.toFixed(2),
      p50Sec: +pct(0.5).toFixed(2),
      p95Sec: +pct(0.95).toFixed(2),
      budgetSec,
      overBudget: budgetSec != null ? latest > budgetSec : false,
    }
  }
  return summary
}

/**
 * Lightweight 100ms probe of a remote `/play` URL's embedded `<meta name="game-revision" content="...">`.
 * Used to key local Prod baseline caches (auto-invalidates immediately whenever Prod ships a new revision).
 */
export async function fetchRemoteGameRevision(playUrl, timeoutMs = 6000) {
  if (!/^https?:\/\//i.test(String(playUrl || ''))) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(playUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'Cache-Control': 'no-cache' },
    })
    if (!res.ok) return null
    const html = await res.text()
    const m = html.match(/<meta\s+name=["']game-revision["']\s+content=["']([^"']+)["']/i)
      || html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']game-revision["']/i)
    return m ? m[1].trim() : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function buildProdBaselineCacheKey({ kind, prodUrl, prodRev, extraKey = '' }) {
  const hostTag = `${os.platform()}-${os.arch()}-${os.cpus()?.[0]?.model || 'cpu'}`
  return sha256Text(JSON.stringify({
    schema: PROD_CACHE_SCHEMA_VERSION,
    kind,
    prodUrl: String(prodUrl || '').replace(/\/+$/, ''),
    prodRev,
    extraKey,
    hostTag,
  })).slice(0, 24)
}

export function getProdBaselineCachePath({ kind, prodUrl, prodRev, extraKey = '', cwd = process.cwd() }) {
  const dir = resolvePersistentCacheDir('sdg-bench-cache', cwd)
  const key = buildProdBaselineCacheKey({ kind, prodUrl, prodRev, extraKey })
  const safeKind = String(kind || 'prod').replace(/[^a-zA-Z0-9_-]/g, '_')
  const safeRev = String(prodRev || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20)
  return path.join(dir, `${safeKind}-${safeRev}-${key}.json`)
}

export function readProdBaselineCache({ kind, prodUrl, prodRev, extraKey = '', maxAgeMs = 14 * 24 * 3600 * 1000, cwd = process.cwd() }) {
  if (!prodRev) return null
  const filePath = getProdBaselineCachePath({ kind, prodUrl, prodRev, extraKey, cwd })
  if (!fs.existsSync(filePath)) return null
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (parsed?.schema !== PROD_CACHE_SCHEMA_VERSION || parsed?.prodRev !== prodRev) return null
    const age = Date.now() - Number(parsed.cachedAtMs || 0)
    if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) return null
    return { path: filePath, ...parsed }
  } catch {
    return null
  }
}

export function writeProdBaselineCache({ kind, prodUrl, prodRev, extraKey = '', data, cwd = process.cwd() }) {
  if (!prodRev) return null
  const filePath = getProdBaselineCachePath({ kind, prodUrl, prodRev, extraKey, cwd })
  const payload = {
    schema: PROD_CACHE_SCHEMA_VERSION,
    kind,
    prodUrl,
    prodRev,
    extraKey,
    cachedAt: new Date().toISOString(),
    cachedAtMs: Date.now(),
    data,
  }
  const tmpPath = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  fs.renameSync(tmpPath, filePath)
  return filePath
}
