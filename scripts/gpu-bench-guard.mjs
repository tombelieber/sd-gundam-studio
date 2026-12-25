/**
 * Shared GPU Benchmark Guard — prevents parallel Metal GPU contention,
 * low-battery / Low Power Mode 30Hz throttling false-fails, and cold-SSD
 * boot timing noise across all worktrees and agents.
 *
 * Uses the exact same lock directory & JSON schema as `~/.agents/bin/ship-coordinator.mjs`
 * so `node ~/.agents/bin/ship-coordinator.mjs status` displays active GPU bench locks.
 * Zero external dependencies; Node >= 20 ESM.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_GPU_LOCK_DIR = path.join(os.homedir(), '.agents', 'state', 'ship-locks')
export const DEFAULT_GPU_LOCK_TARGET = 'gpu-bench'

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function readLockFile(lockPath) {
  try {
    return JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  } catch {
    return null
  }
}

function isLockStale(holder, now = Date.now()) {
  if (!holder || typeof holder !== 'object') return true
  if (typeof holder.expiresAt === 'number' && now >= holder.expiresAt) return true
  if (typeof holder.pid === 'number' && !isPidAlive(holder.pid)) return true
  return false
}

const sleepMs = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function claimGpuBenchLock({
  lockDir = DEFAULT_GPU_LOCK_DIR,
  target = DEFAULT_GPU_LOCK_TARGET,
  owner = process.env.USER || 'agent',
  repo = process.cwd(),
  branch = '',
  head = '',
  timeoutSec = 300,
  staleSec = 900,
  pollMs = 500,
  pid = process.pid,
  onWait = null,
} = {}) {
  const slug = String(target || DEFAULT_GPU_LOCK_TARGET).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || DEFAULT_GPU_LOCK_TARGET
  fs.mkdirSync(lockDir, { recursive: true })
  const lockPath = path.join(lockDir, `${slug}.lock`)
  const token = crypto.randomBytes(12).toString('hex')
  const deadline = Date.now() + Math.max(0, timeoutSec) * 1000
  let waitedLogged = false

  while (true) {
    const now = Date.now()
    const payload = {
      token,
      target: slug,
      owner,
      pid,
      host: os.hostname(),
      repo,
      branch,
      head,
      acquiredAt: new Date(now).toISOString(),
      expiresAt: now + Math.max(10, staleSec) * 1000,
    }
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600)
      try {
        fs.writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
      } finally {
        fs.closeSync(fd)
      }
      return { acquired: true, token, lockPath, payload }
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err
    }

    const holder = readLockFile(lockPath)
    if (isLockStale(holder, Date.now())) {
      const again = readLockFile(lockPath)
      if (!again || (holder && again.token === holder.token && isLockStale(again, Date.now()))) {
        try {
          fs.unlinkSync(lockPath)
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err
        }
        continue
      }
    }

    if (Date.now() >= deadline) {
      return { acquired: false, lockPath, holder, reason: 'timeout' }
    }

    if (onWait) {
      onWait(holder)
    } else if (!waitedLogged) {
      waitedLogged = true
      const who = holder ? `${holder.owner} (pid=${holder.pid}, repo=${holder.repo || '?'})` : 'unknown'
      process.stderr.write(`[gpu-bench-guard] GPU lock "${slug}" held by ${who}; waiting for clean Metal slot...\n`)
    }
    const jitter = Math.floor(Math.random() * Math.min(200, Math.max(20, pollMs / 2)))
    await sleepMs(pollMs + jitter)
  }
}

export function releaseGpuBenchLock({
  lockDir = DEFAULT_GPU_LOCK_DIR,
  target = DEFAULT_GPU_LOCK_TARGET,
  token = '',
  force = false,
} = {}) {
  const slug = String(target || DEFAULT_GPU_LOCK_TARGET).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || DEFAULT_GPU_LOCK_TARGET
  const lockPath = path.join(lockDir, `${slug}.lock`)
  if (!fs.existsSync(lockPath)) return { released: false, reason: 'not-found', lockPath }
  const holder = readLockFile(lockPath)
  if (!force && holder && token && holder.token !== token) {
    return { released: false, reason: 'token-mismatch', lockPath, holder }
  }
  if (!force && !token) {
    return { released: false, reason: 'missing-token', lockPath, holder }
  }
  try {
    fs.unlinkSync(lockPath)
    return { released: true, lockPath, holder }
  } catch (err) {
    if (err?.code === 'ENOENT') return { released: false, reason: 'not-found', lockPath }
    throw err
  }
}

export async function withGpuBenchLock(opts, fn) {
  const lock = await claimGpuBenchLock(opts)
  if (!lock.acquired) {
    const holderDesc = lock.holder ? `pid=${lock.holder.pid} (${lock.holder.repo || lock.holder.owner || 'unknown'})` : 'unknown holder'
    throw new Error(`Timed out waiting for GPU benchmark lock "${opts?.target || DEFAULT_GPU_LOCK_TARGET}" held by ${holderDesc}.`)
  }
  let released = false
  const cleanup = () => {
    if (released) return
    released = true
    try {
      releaseGpuBenchLock({ lockDir: opts?.lockDir, target: opts?.target, token: lock.token })
    } catch {}
  }
  const onSigint = () => { cleanup(); process.exit(130) }
  const onSigterm = () => { cleanup(); process.exit(143) }
  process.once('SIGINT', onSigint)
  process.once('SIGTERM', onSigterm)
  try {
    return await fn(lock)
  } finally {
    process.removeListener('SIGINT', onSigint)
    process.removeListener('SIGTERM', onSigterm)
    cleanup()
  }
}

export function parsePmsetBattery(battOutput = '', pmsetOutput = '') {
  const sourceMatch = /Now drawing from '([^']+)'/i.exec(battOutput)
  const powerSource = sourceMatch ? sourceMatch[1] : 'unknown'
  const onAc = /AC Power/i.test(powerSource)
  const onBattery = /Battery Power/i.test(powerSource)
  const pctMatch = /(\d{1,3})%/.exec(battOutput)
  const batteryPct = pctMatch ? Math.min(100, Math.max(0, Number(pctMatch[1]))) : null
  const charging = /\bcharging\b|\bfinishing charge\b/i.test(battOutput) && !/\bdischarging\b/i.test(battOutput)
  const lpmMatch = /\blowpowermode\s+([01])\b/i.exec(pmsetOutput)
  const lowPowerMode = lpmMatch ? lpmMatch[1] === '1' : false
  return { powerSource, onAc, onBattery, batteryPct, charging, lowPowerMode }
}

export function checkPowerPreflight({
  platform = process.platform,
  execFn = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  minBatteryPct = 20,
  allowBattery = process.env.PERF_GATE_ALLOW_BATTERY === '1',
} = {}) {
  if (platform !== 'darwin') {
    return { ok: true, skipped: true, reason: `non-darwin (${platform})`, powerSource: 'unknown', onAc: null, onBattery: null, batteryPct: null, lowPowerMode: false }
  }
  let battOut = ''
  let pmsetOut = ''
  try {
    battOut = String(execFn('pmset', ['-g', 'batt']) || '')
  } catch {
    return { ok: true, skipped: true, reason: 'pmset-unavailable', powerSource: 'unknown', onAc: null, onBattery: null, batteryPct: null, lowPowerMode: false }
  }
  try {
    pmsetOut = String(execFn('pmset', ['-g']) || '')
  } catch {
    pmsetOut = ''
  }
  const parsed = parsePmsetBattery(battOut, pmsetOut)
  if (!allowBattery && parsed.lowPowerMode) {
    return {
      ok: false,
      ...parsed,
      reason: 'Low Power Mode is enabled (causes 30Hz VSync cap). Disable it or pass --allow-battery.',
    }
  }
  if (!allowBattery && parsed.onBattery && parsed.batteryPct != null && parsed.batteryPct < minBatteryPct) {
    return {
      ok: false,
      ...parsed,
      reason: `Battery discharging at ${parsed.batteryPct}% (< ${minBatteryPct}% floor; macOS throttles GPU/rAF to 30Hz). Plug in AC Power or pass --allow-battery.`,
    }
  }
  const warning = parsed.onBattery && parsed.batteryPct != null
    ? `Running on battery (${parsed.batteryPct}%); AC Power recommended for deterministic GPU timings.`
    : null
  return { ok: true, ...parsed, warning }
}

export async function waitForQuietSystemLoad({
  inspectFn,
  maxWaitSec = 120,
  pollMs = 3000,
  onWait = null,
} = {}) {
  if (typeof inspectFn !== 'function') {
    throw new Error('waitForQuietSystemLoad requires inspectFn')
  }
  const started = Date.now()
  const deadline = started + Math.max(0, maxWaitSec) * 1000
  let load = inspectFn()
  if (!load?.contended) {
    return { ...load, waitedSec: 0, settled: true }
  }
  let loggedWait = false
  while (load?.contended && Date.now() < deadline) {
    if (onWait) {
      onWait(load)
    } else if (!loggedWait) {
      loggedWait = true
      process.stderr.write(`[gpu-bench-guard] Host load contended (load1=${load.load1}/${load.cores} cores); auto-waiting up to ${maxWaitSec}s for quiet Metal window...\n`)
    }
    const remainingMs = Math.max(0, deadline - Date.now())
    if (remainingMs === 0) break
    await sleepMs(Math.min(pollMs, remainingMs))
    load = inspectFn()
  }
  const waitedSec = Math.round(((Date.now() - started) / 1000) * 10) / 10
  const settled = !load?.contended
  if (loggedWait && !onWait) {
    process.stderr.write(
      settled
        ? `[gpu-bench-guard] Host load settled (load1=${load.load1}/${load.cores} cores) after ${waitedSec}s.\n`
        : `[gpu-bench-guard] Host load still contended (load1=${load.load1}/${load.cores} cores) after ${waitedSec}s; proceeding.\n`,
    )
  }
  return { ...load, waitedSec, settled }
}

export function warmStaticSiteCache(siteDir, { maxBytes = 64 * 1024 * 1024 } = {}) {
  const absSite = path.resolve(siteDir)
  const playHtmlPath = path.join(absSite, 'play.html')
  if (!fs.existsSync(playHtmlPath)) {
    return { filesWarmed: 0, bytesWarmed: 0, skipped: true }
  }
  const playHtml = fs.readFileSync(playHtmlPath, 'utf8')
  const relTargets = new Set(['play.html'])
  const entryMatch = playHtml.match(/<script\s+type="module"\s+src="([^"]+)"><\/script>/)
  if (entryMatch?.[1]?.startsWith('/')) relTargets.add(entryMatch[1].slice(1))
  for (const m of playHtml.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)">/g)) {
    if (m[1]?.startsWith('/')) relTargets.add(m[1].slice(1))
  }
  const pathsMatch = playHtml.match(/<script\s+type="application\/json"\s+id="paths">([\s\S]*?)<\/script>/)
  if (pathsMatch) {
    try {
      const parsed = JSON.parse(pathsMatch[1])
      for (const val of Object.values(parsed || {})) {
        if (typeof val === 'string' && val.startsWith('/') && !val.includes('..')) {
          relTargets.add(val.slice(1))
        }
      }
    } catch {}
  }

  let filesWarmed = 0
  let bytesWarmed = 0
  for (const rel of relTargets) {
    if (bytesWarmed >= maxBytes) break
    const abs = path.resolve(absSite, rel)
    if (!abs.startsWith(absSite + path.sep) && abs !== playHtmlPath) continue
    try {
      const st = fs.statSync(abs)
      if (!st.isFile() || st.size === 0 || bytesWarmed + st.size > maxBytes) continue
      fs.readFileSync(abs)
      filesWarmed++
      bytesWarmed += st.size
    } catch {}
  }
  return { filesWarmed, bytesWarmed, skipped: false }
}
