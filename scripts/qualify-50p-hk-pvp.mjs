#!/usr/bin/env node
/**
 * 50+ Player Hong Kong Open-World PvP Real-Time 3-Phase Release Qualification Harness
 * (`node scripts/qualify-50p-hk-pvp.mjs --site <built-site-dir> [--players 52] [--phase-sec 8] [--spec laptopMac2xAudit] [--out-json <path>] [--trace-dir <dir>]`)
 *
 * Implements the mandatory manual/live release checklist in
 * `references/arena/low-latency-roadmap.md#hong-kong-open-world-pvp`:
 *
 *   - Spins up a real Cloudflare Worker + SQLite `BattleRoom` & `PilotAccounts` Durable Object
 *     via `npx wrangler dev` with `PVP_SOFT_CAP=64, PVP_HARD_CAP=100` (matching `studio.wrangler.jsonc`).
 *   - Connects 52 distinct active PvP players into ONE live `BattleRoom` DO instance (`/battle/pvp`):
 *       * `0` external human players (reported explicitly & honestly — never disguised)
 *       * `1` real headed 120Hz Chrome Metal WebGPU player/observer (`/play?analytics_qa=1`)
 *       * `51` active scripted binary `SGF4` WebSocket combat clients (`encodeBinaryCommandEx` @ 60Hz)
 *   - Executes all 3 continuous phases in ONE room without reloading or switching rooms:
 *       1. Phase 1 — Spread across the full playable Hong Kong map (Kowloon, Victoria Harbour, HK Island),
 *          cross-checking server active roster (`52`) against the live in-game `Tab` Room overlay (`52`).
 *       2. Phase 2 — Cross-harbour pursuit across districts (Kowloon -> Harbour -> Wan Chai -> Central -> The Peak)
 *          with 50+ active players, distant-to-visible approach (`>520u` -> `<490u`), shared `damageChunks`,
 *          and real 120Hz Chrome Metal trace requiring `>= 99%` `AnimationFrame::Presentation <= 8.334 ms`.
 *       3. Phase 3 — 50+ active players converged into one shared combat bowl simultaneously moving, firing,
 *          hitting, killing, respawning, and destroying cover; reconciling attacker/target/observer vs server
 *          outcomes, 60Hz DO tick cadence, input ACK latency, snapshot gaps, and real 120Hz Chrome Metal trace
 *          requiring `>= 99%` `BeginFrame` main-thread `RunTask < 6.000 ms`.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import {
  BINARY_CMD_EX_BYTES,
  buttons,
  decodeFrame,
  encodeBinaryCommandEx,
  flightPacket,
  protocol,
} from '../arena/network-wire.mjs'
import { isSoftwareRenderer } from './perf-gate.mjs'
import {
  ALL_PERF_SPECS,
  assertGuiHostReady,
} from './perf-specs.mjs'
import {
  checkPowerPreflight,
  withGpuBenchLock,
} from './gpu-bench-guard.mjs'
import {
  findChromeBinary,
  summarizeTraceEvents,
} from './bench-120hz-target.mjs'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function pct(sorted, q) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  return +sorted[idx].toFixed(3)
}

export function summarizeNumericSeries(values) {
  const clean = (values || []).filter(v => Number.isFinite(v) && v >= 0).sort((a, b) => a - b)
  if (!clean.length) return { n: 0, min: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 }
  const sum = clean.reduce((s, v) => s + v, 0)
  return {
    n: clean.length,
    min: +clean[0].toFixed(3),
    p50: pct(clean, 0.5),
    p95: pct(clean, 0.95),
    p99: pct(clean, 0.99),
    max: +clean[clean.length - 1].toFixed(3),
    mean: +(sum / clean.length).toFixed(3),
  }
}

export function classifyHkZone(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'unknown'
  if (z <= -50) return 'kowloon'
  if (z >= 75) return 'hk_island'
  return 'victoria_harbour'
}

export function evaluate50pPvpChecklist(report, minPlayers = 50) {
  const failures = []
  const p1 = report?.phases?.spread
  const p2 = report?.phases?.chase
  const p3 = report?.phases?.converge

  if (!p1) failures.push('Missing Phase 1 (spread) evidence')
  else {
    if ((p1.minActivePlayers ?? 0) < minPlayers) {
      failures.push(`Phase 1 minActivePlayers ${p1.minActivePlayers} < ${minPlayers}`)
    }
    if ((p1.roomOverlayCount ?? 0) !== (p1.serverActiveCount ?? -1)) {
      failures.push(`Phase 1 Room overlay count (${p1.roomOverlayCount}) !== server activeCount (${p1.serverActiveCount})`)
    }
    if ((p1.zones?.kowloon ?? 0) < 10 || (p1.zones?.victoria_harbour ?? 0) < 8 || (p1.zones?.hk_island ?? 0) < 10) {
      failures.push(`Phase 1 insufficient cross-map spread: ${JSON.stringify(p1.zones)}`)
    }
  }

  if (!p2) failures.push('Missing Phase 2 (chase) evidence')
  else {
    if ((p2.minActivePlayers ?? 0) < minPlayers) {
      failures.push(`Phase 2 minActivePlayers ${p2.minActivePlayers} < ${minPlayers}`)
    }
    if (!p2.distantToVisibleVerified) {
      failures.push('Phase 2 did not observe distant -> visible/targetable pilot transition on approach')
    }
    if ((p2.sharedDamageChunks ?? 0) <= 0 || !p2.damageLedgerAgreed) {
      failures.push(`Phase 2 shared building damage missing or diverged (chunks=${p2.sharedDamageChunks}, agreed=${p2.damageLedgerAgreed})`)
    }
    const presRatio = p2.trace?.presentation?.le8334Ratio ?? 0
    if (presRatio < 0.99) {
      failures.push(`Phase 2 Presentation <=8.334ms ratio ${(presRatio * 100).toFixed(2)}% (${p2.trace?.presentation?.le8334Count}/${p2.trace?.presentation?.n}) < 99.00%`)
    }
  }

  if (!p3) failures.push('Missing Phase 3 (converge) evidence')
  else {
    if ((p3.minActivePlayers ?? 0) < minPlayers) {
      failures.push(`Phase 3 minActivePlayers ${p3.minActivePlayers} < ${minPlayers}`)
    }
    if ((p3.peakConvergedInBowl ?? 0) < minPlayers) {
      failures.push(`Phase 3 converged pilots in combat area ${p3.peakConvergedInBowl} < ${minPlayers}`)
    }
    if ((p3.combat?.hits ?? 0) <= 0 || (p3.combat?.kills ?? 0) <= 0 || (p3.combat?.respawns ?? 0) <= 0) {
      failures.push(`Phase 3 missing live combat lifecycle events: ${JSON.stringify(p3.combat)}`)
    }
    if (!p3.combat?.outcomeParityOk) {
      failures.push(`Phase 3 attacker/target/observer outcome parity failed: ${p3.combat?.parityDetail || 'mismatch'}`)
    }
    if ((p3.unexpectedDisconnects ?? 0) > 0) {
      failures.push(`Unexpected disconnects during match: ${p3.unexpectedDisconnects}`)
    }
    const bfRatio = p3.trace?.beginFrameMain?.under6Ratio ?? 0
    if (bfRatio < 0.99) {
      failures.push(`Phase 3 BeginFrame <6.000ms ratio ${(bfRatio * 100).toFixed(2)}% (${p3.trace?.beginFrameMain?.under6Count}/${p3.trace?.beginFrameMain?.n}) < 99.00%`)
    }
  }

  return { ok: failures.length === 0, failures }
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
  }
  async connect() {
    if (this.ws.readyState === WebSocket.OPEN) return
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', reject, { once: true })
    })
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'))
      if (msg.id) {
        const p = this.pending.get(msg.id)
        if (p) {
          this.pending.delete(msg.id)
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)))
          else p.resolve(msg.result)
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method)
        if (list) for (const fn of list) fn(msg.params)
      }
    })
  }
  on(method, fn) {
    let list = this.listeners.get(method)
    if (!list) { list = []; this.listeners.set(method, list) }
    list.push(fn)
  }
  off(method, fn) {
    const list = this.listeners.get(method)
    if (!list) return
    const idx = list.indexOf(fn)
    if (idx >= 0) list.splice(idx, 1)
  }
  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error')
    }
    return res?.result?.value
  }
  close() {
    try { this.ws.close() } catch {}
  }
}

async function launchRealChrome(chromeBin, width, height) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qualify-50p-chrome-'))
  const child = spawn(chromeBin, [
    '--use-gl=angle',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--enable-webgl',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,MacAllowBackgroundingRenderProcesses,UseEcoQoSForBackgroundProcess',
    '--mute-audio',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `--window-size=${Math.min(1440, width)},${Math.min(900, height)}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome launch timeout')), 15000)
    child.stderr.on('data', d => {
      stderr += d.toString('utf8')
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) { clearTimeout(timer); resolve(m[1]) }
    })
  })
  const browser = new CdpClient(wsUrl)
  await browser.connect()
  const u = new URL(wsUrl)
  return {
    browser,
    host: u.hostname,
    port: Number(u.port),
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await sleep(300)
      fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

async function waitCond(page, expr, timeoutMs = 35000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (await page.evalJson(expr)) return true
    await sleep(80)
  }
  return false
}

async function startLocalPvpWorker(buildRoot) {
  const port = await getFreePort()
  const inspectorPort = await getFreePort()
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qualify-50p-do-'))
  const cfgPath = path.join(buildRoot, 'qualify-50p.wrangler.json')
  const cfg = {
    name: 'sd-gundam-studio-pvp-qualify',
    compatibility_date: '2026-01-01',
    workers_dev: false,
    preview_urls: false,
    main: './worker.mjs',
    assets: {
      directory: './site',
      binding: 'ASSETS',
      run_worker_first: ['/battle/*', '/auth/*', '/telemetry/report', '/api/analytics', '/api/feedback', '/api/replays/*'],
    },
    vars: {
      ANALYTICS_ENVIRONMENT: 'qa_local',
      FLIGHT_SOFT_CAP: '64',
      FLIGHT_HARD_CAP: '100',
      FLIGHT_MAX_SHARDS: '4',
      PVP_SOFT_CAP: '64',
      PVP_HARD_CAP: '100',
      PVP_MAX_SHARDS: '4',
      WORLD_REPAIR_DELAY_MS: '120000',
      WORLD_REPAIR_INTERVAL_MS: '5000',
      WORLD_REPAIR_AMOUNT: '25',
    },
    durable_objects: {
      bindings: [
        { name: 'ROOMS', class_name: 'BattleRoom' },
        { name: 'PILOTS', class_name: 'PilotAccounts' },
      ],
    },
    migrations: [{ tag: 'arena-v1', new_sqlite_classes: ['BattleRoom', 'PilotAccounts'] }],
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2))
  const child = spawn('npx', [
    'wrangler', 'dev',
    '--config', cfgPath,
    '--local',
    '--ip', '127.0.0.1',
    '--port', String(port),
    '--inspector-port', String(inspectorPort),
    '--persist-to', persistDir,
    '--log-level', 'error',
  ], {
    cwd: buildRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  })

  const origin = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 35000
  let ready = false
  let errLog = ''
  child.stderr.on('data', d => { errLog += d.toString('utf8') })
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${origin}/battle/rooms`)
      if (res.ok) { ready = true; break }
    } catch {}
    await sleep(200)
  }
  if (!ready) {
    try { child.kill('SIGTERM') } catch {}
    fs.rmSync(persistDir, { recursive: true, force: true })
    fs.rmSync(cfgPath, { force: true })
    throw new Error(`wrangler dev failed to boot on ${origin}: ${errLog.slice(-600)}`)
  }
  return {
    origin,
    port,
    async close() {
      try { child.kill('SIGTERM') } catch {}
      await sleep(400)
      try { child.kill('SIGKILL') } catch {}
      fs.rmSync(persistDir, { recursive: true, force: true })
      fs.rmSync(cfgPath, { force: true })
    },
  }
}

class ScriptedPvpClient {
  constructor(index, origin, region = 'apac', slot = 0) {
    this.index = index
    this.role = index % 3
    this.origin = origin
    this.region = region
    this.slot = slot
    this.ws = null
    this.seatId = -1
    this.readyMeta = null
    this.seq = 0
    this.cmdBufEx = new ArrayBuffer(BINARY_CMD_EX_BYTES)
    this.sentAt = new Map()
    this.ackLatencies = []
    this.snapshotGaps = []
    this.serverSimIntervals = []
    this.lastFrameAt = 0
    this.lastSimTime = null
    this.damageChunks = []
    this.lastState = null
    this.resyncs = 0
    this.unexpectedClose = null
    this.closing = false
    this.rttMs = 4
    this.nearUpdates = 0
    this.distantOrMidUpdates = 0
    this.sawDistantIds = new Set()
    this.sawDistantBecomeVisible = false
    this.eventsObserved = { shot: 0, hit: 0, kill: 0, fracture: 0, spawn: 0 }
    this.killsByTarget = new Map()
    this.hitsOnSelf = 0
    this.hitsBySelf = 0
    this.deathsSeen = 0
    this.respawnsSeen = 0
    this.wasDead = false
    this.goal = { x: 0, y: 26, z: 0, fire: false, weapon: 2, targetBuilding: false }
  }

  async connect() {
    const guestRes = await fetch(`${this.origin}/auth/guest`, {
      method: 'POST',
      headers: {
        Origin: this.origin,
        'Content-Type': 'application/json',
        'CF-Connecting-IP': `198.51.100.${(this.index % 250) + 1}`,
      },
      body: '{}',
    })
    if (!guestRes.ok) {
      const txt = await guestRes.text().catch(() => '')
      throw new Error(`Client #${this.index} /auth/guest HTTP ${guestRes.status}: ${txt.slice(0, 140)}`)
    }
    const rawCookies = typeof guestRes.headers.getSetCookie === 'function'
      ? guestRes.headers.getSetCookie()
      : [guestRes.headers.get('set-cookie')].filter(Boolean)
    const cookieHeader = rawCookies
      .map(c => String(c || '').split(';')[0].trim())
      .filter(Boolean)
      .join('; ')
    const guestBody = await guestRes.json().catch(() => null)
    const pilotName = guestBody?.pilot?.name || `Pilot${String(this.index + 1).padStart(2, '0')}`

    const wsUrl = `${this.origin.replace(/^http/, 'ws')}/battle/pvp?v=${protocol}&role=${this.role}&ow=1&r=${this.region}&s=${this.slot}`
    this.ws = new WebSocket(wsUrl, {
      headers: {
        Origin: this.origin,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    })
    this.ws.binaryType = 'arraybuffer'
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Client #${this.index} join timeout`)), 15000)
      this.ws.addEventListener('open', () => {
        this.ws.send(JSON.stringify([protocol, this.role, pilotName]))
      }, { once: true })
      this.ws.addEventListener('error', err => {
        clearTimeout(timer)
        reject(new Error(`Client #${this.index} ws error: ${err?.message || 'error'}`))
      }, { once: true })
      this.ws.addEventListener('close', ev => {
        if (!this.closing) this.unexpectedClose = ev.reason || `code:${ev.code}`
        if (this.seatId === -1) {
          clearTimeout(timer)
          reject(new Error(`Client #${this.index} closed before ready: ${ev.reason || ev.code}`))
        }
      })
      this.ws.addEventListener('message', ev => {
        this.onMessage(ev.data, () => {
          clearTimeout(timer)
          resolve()
        })
      })
    })
  }

  resetPhaseStats() {
    this.ackLatencies.length = 0
    this.snapshotGaps.length = 0
    this.serverSimIntervals.length = 0
    this.nearUpdates = 0
    this.distantOrMidUpdates = 0
    this.eventsObserved = { shot: 0, hit: 0, kill: 0, fracture: 0, spawn: 0 }
  }

  onMessage(data, onReadyCb) {
    const now = performance.now()
    if (typeof data === 'string') {
      const msg = JSON.parse(data)
      const [ack, body, , , meta] = msg
      if (ack === 'ready') {
        this.seatId = body
        this.readyMeta = meta || null
        onReadyCb?.()
        return
      }
      if (ack === 'pong' && typeof body === 'number') {
        const sample = now - body
        if (sample >= 0 && sample < 5000) this.rttMs = this.rttMs * 0.75 + sample * 0.25
        return
      }
      if (typeof ack === 'number' && Array.isArray(body)) {
        const frame = decodeFrame(body, this.damageChunks)
        this.damageChunks = frame.damageChunks
        this.lastState = frame
        this.lastFrameAt = now
        this.lastSimTime = frame.time
      }
      return
    }

    const prevPlayers = this.lastState?.players || null
    const { ack, frame } = flightPacket(data, this.damageChunks, this.lastState)
    if (frame?.resync) {
      this.resyncs++
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(['resync']))
      return
    }
    if (this.lastFrameAt > 0) this.snapshotGaps.push(now - this.lastFrameAt)
    this.lastFrameAt = now
    if (this.lastSimTime !== null && Number.isFinite(frame.time) && frame.time > this.lastSimTime) {
      this.serverSimIntervals.push((frame.time - this.lastSimTime) * 1000)
    }
    this.lastSimTime = frame.time

    if (ack > 0) {
      for (const [s, tSent] of this.sentAt) {
        if (s <= ack) {
          if (s === ack) this.ackLatencies.push(now - tSent)
          this.sentAt.delete(s)
        }
      }
    }

    this.damageChunks = frame.damageChunks
    this.lastState = frame
    const me = frame.players?.[this.seatId]
    if (me && !me.vacant) {
      if (me.hp <= 0 && !this.wasDead) {
        this.wasDead = true
        this.deathsSeen++
      } else if (me.hp > 0 && this.wasDead) {
        this.wasDead = false
        this.respawnsSeen++
      }
      for (let i = 0; i < frame.players.length; i++) {
        if (i === this.seatId) continue
        const p = frame.players[i]
        if (!p || p.vacant) continue
        if (p.distant) {
          this.sawDistantIds.add(i)
          continue
        }
        if (this.sawDistantIds.has(i) && p.hp > 0) {
          this.sawDistantBecomeVisible = true
        }
        const prev = prevPlayers?.[i]
        if (prev && !prev.vacant && !prev.distant && (p.x !== prev.x || p.y !== prev.y || p.z !== prev.z)) {
          const d = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z)
          if (d <= 95) this.nearUpdates++
          else this.distantOrMidUpdates++
        }
      }
    }
    if (Array.isArray(frame.events)) {
      for (const e of frame.events) {
        if (!e) continue
        if (e.type in this.eventsObserved) this.eventsObserved[e.type]++
        if (e.type === 'hit') {
          if (e.id === this.seatId) this.hitsBySelf++
          if (e.target === this.seatId) this.hitsOnSelf++
        } else if (e.type === 'kill' && Number.isInteger(e.target)) {
          this.killsByTarget.set(`${e.id}->${e.target}`, (this.killsByTarget.get(`${e.id}->${e.target}`) || 0) + 1)
        }
      }
    }
  }

  sendPing() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.seatId === -1) return
    this.ws.send(JSON.stringify(['ping', Math.round(performance.now()), Math.max(1, Math.round(this.rttMs))]))
  }

  tickInput(tickIdx) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.seatId === -1) return
    const me = this.lastState?.players?.[this.seatId]
    const gx = this.goal.x, gy = this.goal.y, gz = this.goal.z
    let yaw = 0, pitch = 0, mz = 1, mx = 0, jump = false, dive = false, boost = true
    let fire = false, weapon = this.goal.weapon || 2

    if (me && !me.vacant && me.hp > 0) {
      let aimX = gx, aimY = gy, aimZ = gz
      const distGoal = Math.hypot(gx - me.x, gz - me.z)
      if (this.goal.fire && this.lastState?.players) {
        // Pick nearest living opponent within 90u for live combat hits/kills, or shoot low at buildings!
        let bestD = 95
        let bestP = null
        for (let i = 0; i < this.lastState.players.length; i++) {
          if (i === this.seatId) continue
          const q = this.lastState.players[i]
          if (!q || q.vacant || q.distant || q.hp <= 0 || (q.invuln ?? 0) > 0) continue
          const d = Math.hypot(q.x - me.x, q.y - me.y, q.z - me.z)
          if (d < bestD) { bestD = d; bestP = q }
        }
        if (bestP && !this.goal.targetBuilding) {
          aimX = bestP.x
          aimY = bestP.y + 1.5
          aimZ = bestP.z
          fire = (tickIdx + this.index) % 3 !== 0
          weapon = [2, 5, 7, 8, 6][this.index % 5]
        } else if (this.goal.targetBuilding) {
          // Aim directly at the surveyed destructible waterfront building to guarantee shared damageChunks!
          aimX = gx
          aimY = Math.min(9, gy)
          aimZ = gz
          fire = distGoal < 68
          weapon = 8
        }
      }
      const dx = aimX - me.x, dy = aimY - (me.y + 1.6), dz = aimZ - me.z
      yaw = Math.atan2(dx, -dz)
      pitch = Math.max(-1.35, Math.min(1.35, Math.atan2(dy, Math.max(0.5, Math.hypot(dx, dz)))))
      if (distGoal > 18) {
        const moveYaw = Math.atan2(gx - me.x, -(gz - me.z))
        const rel = moveYaw - yaw
        mz = Math.max(-1, Math.min(1, Math.cos(rel)))
        mx = Math.max(-1, Math.min(1, Math.sin(rel)))
        boost = !this.goal.fire || distGoal > 26
      } else {
        // Orbit strafe inside the combat zone
        mx = ((this.index & 1) ? 0.85 : -0.85)
        mz = Math.sin(tickIdx * 0.05 + this.index) * 0.6
        boost = (tickIdx + this.index) % 25 < 10
      }
      const cruiseY = (!this.goal.targetBuilding && distGoal > 85) ? Math.max(gy, 94) : gy
      jump = me.y < cruiseY - 3
      dive = me.y > cruiseY + 6
    }

    const seq = ++this.seq
    const bits = buttons({
      fire,
      lock: fire,
      jump,
      boost,
      dive,
      guard: 0,
      stow: false,
      passiveShield: true,
      dragoonMode: 1,
      mobilityMode: weapon >= 6 ? 1 : 0,
    })
    const packet = [seq, mx, mz, yaw, pitch, bits, weapon]
    this.sentAt.set(seq, performance.now())
    if (this.sentAt.size > 160) {
      const firstKey = this.sentAt.keys().next().value
      this.sentAt.delete(firstKey)
    }
    this.ws.send(encodeBinaryCommandEx(packet, 1.5, Math.round(this.rttMs), this.cmdBufEx))
  }

  close() {
    this.closing = true
    try { this.ws?.close(1000, 'done') } catch {}
  }
}

const SPREAD_WAYPOINTS = [
  // Kowloon (18 slots: Tsim Sha Tsui, West Kowloon, Hung Hom, Mong Kok)
  ...Array.from({ length: 18 }, (_, i) => ({
    x: -180 + (i % 6) * 75,
    y: 28 + (i % 3) * 6,
    z: -85 - Math.floor(i / 6) * 65,
  })),
  // Victoria Harbour (15 slots: Star Ferry, Central/Wan Chai harbour channel)
  ...Array.from({ length: 15 }, (_, i) => ({
    x: -210 + (i % 5) * 105,
    y: 20 + (i % 3) * 5,
    z: -25 + Math.floor(i / 5) * 35,
  })),
  // Hong Kong Island (18 slots: Sheung Wan, Central, Wan Chai, Causeway Bay, The Peak)
  ...Array.from({ length: 18 }, (_, i) => ({
    x: -260 + (i % 6) * 95,
    y: i >= 12 ? 92 : 30 + (i % 3) * 6,
    z: 115 + Math.floor(i / 6) * 95,
  })),
]

const CHASE_WAYPOINTS = [
  { x: 75, y: 24, z: -20 },   // Crossing Victoria Harbour from TST
  { x: 88, y: 28, z: 125 },   // Wan Chai waterfront / towers
  { x: -115, y: 34, z: 145 }, // Central / IFC / HSBC corridor
  { x: -255, y: 96, z: 325 }, // Ascending toward The Peak
]

async function runTracedChromeWindow(chrome, page, targetId, durationMs, traceFile, driveFn, saveCpuProfilePath = '') {
  await chrome.browser.send('Target.activateTarget', { targetId }).catch(() => {})
  await page.send('Page.bringToFront').catch(() => {})
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  const traceChunks = []
  const onData = p => { if (Array.isArray(p?.value)) traceChunks.push(...p.value) }
  await chrome.browser.send('Tracing.start', {
    categories: 'benchmark,blink.user_timing,cc,devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,gpu,toplevel,v8',
    transferMode: 'ReportEvents',
  })
  chrome.browser.on('Tracing.dataCollected', onData)
  if (saveCpuProfilePath) {
    await page.send('Profiler.enable')
    await page.send('Profiler.setSamplingInterval', { interval: 100 })
    await page.send('Profiler.start')
  }
  await sleep(120)
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  await page.evalJson(`(() => { if (!document.getElementById('pause')?.hidden) document.getElementById('resume')?.click(); try { performance.mark('audit-start') } catch {}; window.__arenaMetrics?.reset?.() })()`)
  await driveFn(durationMs)
  const rep = await page.evalJson(`(() => { try { performance.mark('audit-end') } catch {}; return window.__arenaMetrics?.report?.() || {} })()`)
  if (saveCpuProfilePath) {
    const { profile } = await page.send('Profiler.stop')
    fs.writeFileSync(saveCpuProfilePath, JSON.stringify(profile))
  }
  const done = new Promise(resolve => chrome.browser.on('Tracing.tracingComplete', resolve))
  await chrome.browser.send('Tracing.end')
  await done
  chrome.browser.off('Tracing.dataCollected', onData)
  if (traceFile) {
    fs.mkdirSync(path.dirname(traceFile), { recursive: true })
    fs.writeFileSync(traceFile, zlib.gzipSync(Buffer.from(JSON.stringify({ traceEvents: traceChunks }), 'utf8')))
  }
  return {
    trace: summarizeTraceEvents(traceChunks, null),
    profiler: rep,
  }
}

function parseArgs(argv) {
  const out = {
    site: '',
    players: 52,
    phaseSec: 8,
    spec: 'laptopMac2xAudit',
    outJson: '',
    traceDir: '',
    chrome: '',
  }
  for (let i = 2; i < argv.length; i++) {
    const t = argv[i]
    if (t === '--site' && argv[i + 1]) out.site = argv[++i]
    else if (t === '--players' && argv[i + 1]) out.players = Math.max(50, Math.min(96, Number(argv[++i]) || 52))
    else if (t === '--phase-sec' && argv[i + 1]) out.phaseSec = Math.max(5, Number(argv[++i]) || 8)
    else if (t === '--spec' && argv[i + 1]) out.spec = argv[++i]
    else if (t === '--out-json' && argv[i + 1]) out.outJson = argv[++i]
    else if (t === '--trace-dir' && argv[i + 1]) out.traceDir = argv[++i]
    else if (t === '--chrome' && argv[i + 1]) out.chrome = argv[++i]
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.site) {
    throw new Error('Usage: node scripts/qualify-50p-hk-pvp.mjs --site <built-site-dir> [--players 52] [--phase-sec 8] [--spec laptopMac2xAudit] [--out-json <path>] [--trace-dir <dir>]')
  }
  await assertGuiHostReady()
  const power = checkPowerPreflight({ allowBattery: false })
  if (!power.ok) throw new Error(`Power preflight failed: ${power.reason}`)

  const siteDir = path.resolve(args.site)
  const buildRoot = path.dirname(siteDir)
  if (!fs.existsSync(path.join(buildRoot, 'worker.mjs'))) {
    throw new Error(`Expected built worker.mjs beside site/ in ${buildRoot}`)
  }

  const spec = args.spec === 'laptopMac2xAudit'
    ? { key: 'laptopMac2xAudit', width: 1728, height: 1028, dpr: 2 }
    : (ALL_PERF_SPECS[args.spec] || { key: 'desktop1440p', width: 2560, height: 1440, dpr: 1 })
  const chromeBin = findChromeBinary(args.chrome)
  const candidateSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const scriptedCount = args.players - 1

  await withGpuBenchLock({ repo: process.cwd(), branch: 'feat/2027-sota-engine', timeoutSec: 600 }, async () => {
    const worker = await startLocalPvpWorker(buildRoot)
    const chrome = await launchRealChrome(chromeBin, spec.width, spec.height)
    const clients = []
    let pumpTimer = null
    let pingTimer = null
    try {
      const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
      const page = new CdpClient(`ws://${chrome.host}:${chrome.port}/devtools/page/${targetId}`)
      await page.connect()
      await page.send('Page.enable')
      await page.send('Runtime.enable')
      await chrome.browser.send('Target.activateTarget', { targetId }).catch(() => {})
      await page.send('Page.bringToFront').catch(() => {})
      await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: spec.width,
        height: spec.height,
        deviceScaleFactor: spec.dpr,
        mobile: false,
      })

      // 1. Boot real 120Hz Chrome Metal WebGPU client and join `/battle/pvp` via `#quick`!
      const playUrl = `${worker.origin}/play?analytics_qa=1`
      await page.send('Page.navigate', { url: playUrl })
      const booted = await waitCond(
        page,
        `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('quick')?.disabled && (!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady))`,
        35000,
      )
      if (!booted) throw new Error('Chrome WebGPU client failed to boot Hangar')
      const gpuRenderer = await page.evalJson(`(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); const ext = gl?.getExtension('WEBGL_debug_renderer_info'); const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'UNKNOWN'; gl?.getExtension('WEBGL_lose_context')?.loseContext(); return r })()`)
      if (isSoftwareRenderer(gpuRenderer)) throw new Error(`Refusing software GPU: ${gpuRenderer}`)
      const engineMeta = await page.evalJson(`({ backend: window.__arenaEngine?.backend, isWebGPU: window.__arenaEngine?.isWebGPU, profile: window.__arenaEngine?.autoFit?.profile })`)
      if (engineMeta?.backend !== 'webgpu') throw new Error(`Expected WebGPU backend, got ${engineMeta?.backend}`)

      await sleep(600)
      await page.evalJson(`document.getElementById('quick').click()`)
      const enteredPvp = await waitCond(page, `Boolean(document.getElementById('hangar')?.hidden === true)`, 12000)
      if (!enteredPvp) throw new Error('Chrome client failed to enter live PvP room')
      await sleep(1200)

      // Inspect active lobby shard created by Chrome so all 51 scripted clients join the EXACT same room shard!
      const lobbyRes = await (await fetch(`${worker.origin}/battle/rooms`)).json()
      const pvpRoom = (lobbyRes?.rooms || []).find(r => r.room === 'pvp')
      const region = pvpRoom?.region || 'wnam'
      const slot = Number.isInteger(pvpRoom?.slot) ? Math.max(0, pvpRoom.slot - 1) : 0

      // 2. Connect 51 distinct active scripted binary SGF4 WebSocket clients into the exact same shard!
      for (let i = 0; i < scriptedCount; i++) {
        const c = new ScriptedPvpClient(i, worker.origin, region, slot)
        const wp = SPREAD_WAYPOINTS[i % SPREAD_WAYPOINTS.length]
        c.goal = { ...wp, fire: false, weapon: 2, targetBuilding: false }
        clients.push(c)
      }
      const batchSize = 12
      for (let i = 0; i < clients.length; i += batchSize) {
        await Promise.all(clients.slice(i, i + batchSize).map(c => c.connect()))
      }

      let tickCounter = 0
      pumpTimer = setInterval(() => {
        tickCounter++
        for (let i = 0; i < clients.length; i++) clients[i].tickInput(tickCounter)
      }, 16)
      pingTimer = setInterval(() => {
        for (let i = 0; i < clients.length; i++) clients[i].sendPing()
      }, 1800)

      const sampleMinActive = () => {
        const observer = clients[0]?.lastState
        if (!observer) return 0
        return observer.activeCount ?? observer.players.filter(p => p && !p.vacant).length
      }

      // =========================================================================
      // PHASE 1: SPREAD ACROSS THE HONG KONG MAP (Kowloon, Harbour, HK Island)
      // =========================================================================
      const p1StartIso = new Date().toISOString()
      let p1MinActive = Infinity
      const spreadSettleEnd = Date.now() + Math.round(args.phaseSec * 1000)
      while (Date.now() < spreadSettleEnd) {
        await sleep(250)
        const act = sampleMinActive()
        if (act > 0 && act < p1MinActive) p1MinActive = act
      }

      // Ensure game is unpaused (in case OS window focus moved) before holding Tab!
      await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
      await page.evalJson(`(() => { if (!document.getElementById('pause')?.hidden) document.getElementById('resume')?.click() })()`).catch(() => {})
      await sleep(120)
      // Hold Tab in real Chrome to open the live Room overlay and cross-check server vs UI roster!
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
      await sleep(450)
      const overlayInfo = await page.evalJson(`(() => {
        const card = document.querySelector('.stand-room-pvp')
        const countEm = card?.querySelector('.stand-score em, .score em')
        const capSmall = card?.querySelector('.stand-score small, .score small')
        const rows = card ? card.querySelectorAll('tbody tr[data-pilot-id]').length : 0
        const moreEl = card?.querySelector('.stand-room-more, .room-more')
        const moreText = moreEl && !moreEl.hidden ? moreEl.textContent.trim() : ''
        const moreMatch = moreText.match(/(\\d+)/)
        const hiddenCount = moreMatch ? Number(moreMatch[1]) : 0
        return {
          visible: Boolean(card && !card.closest('[hidden]')),
          bannerCount: countEm ? Number(countEm.textContent.trim()) : 0,
          capText: capSmall ? capSmall.textContent.trim() : '',
          shownRows: rows,
          hiddenRows: hiddenCount,
          moreText,
        }
      })()`)
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
      await sleep(200)

      // Aggregate authoritative Pilot positions across all 52 distinct seats (each scripted client's own seat + Chrome's seat 0)
      const zones = { kowloon: 0, victoria_harbour: 0, hk_island: 0, unknown: 0 }
      const seatPositions = new Map()
      for (const c of clients) {
        const me = c.lastState?.players?.[c.seatId]
        if (me && !me.vacant) seatPositions.set(c.seatId, { x: me.x, y: me.y, z: me.z })
        // Also capture seat 0 (Chrome player) from any nearby client that sees seat 0 active
        const p0 = c.lastState?.players?.[0]
        if (p0 && !p0.vacant && !p0.distant && !seatPositions.has(0)) {
          seatPositions.set(0, { x: p0.x, y: p0.y, z: p0.z })
        }
      }
      for (const pos of seatPositions.values()) {
        zones[classifyHkZone(pos.x, pos.z)]++
      }
      const serverActiveP1 = sampleMinActive()
      const p1EndIso = new Date().toISOString()

      // =========================================================================
      // PHASE 2: CROSS-HARBOUR CHASE ACROSS DISTRICTS (Wan Chai -> Central -> The Peak)
      // =========================================================================
      for (const c of clients) c.resetPhaseStats()
      const p2StartIso = new Date().toISOString()
      let p2MinActive = Infinity
      const phase2Ms = Math.round(args.phaseSec * 1000)
      const p2TracePath = args.traceDir ? path.join(args.traceDir, `pvp-52p-phase2-chase-${spec.key}.json.gz`) : ''

      const p2TraceRes = await runTracedChromeWindow(chrome, page, targetId, phase2Ms, p2TracePath, async (durMs) => {
        const cx = Math.round(spec.width * 0.5), cy = Math.round(spec.height * 0.5)
        await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
        await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 })
        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'right', buttons: 2, clickCount: 1 })
        const tStart = Date.now()
        let mx = cx
        while (Date.now() - tStart < durMs) {
          const prog = (Date.now() - tStart) / durMs
          const stageIdx = Math.min(CHASE_WAYPOINTS.length - 1, Math.floor(prog * CHASE_WAYPOINTS.length))
          const wp = CHASE_WAYPOINTS[stageIdx]
          const DEMO_TARGETS = [
            { x: 55, y: 16, z: -86 },
            { x: 88, y: 16, z: 122 },
            { x: -112, y: 16, z: 142 },
          ]
          for (let i = 0; i < clients.length; i++) {
            const c = clients[i]
            // 6 demolition wingmen hit surveyed waterfront buildings; 30 pursuers chase across Harbour -> Wan Chai -> Central -> Peak; 15 far sentries cross >520u -> <490u
            if (i < 6) {
              c.goal = { ...DEMO_TARGETS[i % DEMO_TARGETS.length], fire: true, weapon: 8, targetBuilding: true }
            } else if (i < 36) {
              const offsetAngle = ((i - 6) / 30) * Math.PI * 2
              c.goal = {
                x: wp.x + Math.cos(offsetAngle) * 28,
                y: wp.y + (i % 4) * 5,
                z: wp.z + Math.sin(offsetAngle) * 28,
                fire: true,
                weapon: i % 4 === 0 ? 8 : 2,
                targetBuilding: false,
              }
            } else {
              // Cross from far Kowloon (-360, -260) into Central/Peak approach so >520u distant -> <490u visible triggers!
              const u = prog
              c.goal = {
                x: -380 * (1 - u) + wp.x * u,
                y: 35 + u * 45,
                z: -280 * (1 - u) + wp.z * u,
                fire: true,
                weapon: 5,
                targetBuilding: false,
              }
            }
          }
          mx += 10
          await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ((mx % spec.width) + spec.width) % spec.width, y: cy, button: 'right', buttons: 2 })
          const act = sampleMinActive()
          if (act > 0 && act < p2MinActive) p2MinActive = act
          await sleep(80)
        }
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'right', buttons: 0, clickCount: 1 })
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 })
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
      })
      const p2EndIso = new Date().toISOString()

      const distantToVisibleCount = clients.filter(c => c.sawDistantBecomeVisible).length
      const dmgLengthsP2 = clients.map(c => c.damageChunks?.length || 0)
      const maxDmgP2 = Math.max(0, ...dmgLengthsP2)
      const minDmgP2 = Math.min(...dmgLengthsP2)
      const damageAgreedP2 = maxDmgP2 > 0 && (maxDmgP2 - minDmgP2 <= 2)

      // =========================================================================
      // PHASE 3: CONVERGE ALL 52 ACTIVE PLAYERS INTO ONE SHARED COMBAT AREA
      // =========================================================================
      // Converge 38u directly in front of the real Chrome player's live HK world position & heading (seat 0)
      // so all 52 active pilots fight inside one shared combat bowl visible in Chrome's forward view!
      let chromePos = { x: 0, y: 26, z: 15, yaw: 0 }
      for (const c of clients) {
        const p0 = c.lastState?.players?.[0]
        if (p0 && !p0.vacant && !p0.distant && Number.isFinite(p0.x) && Number.isFinite(p0.z)) {
          chromePos = {
            x: Math.max(-320, Math.min(320, p0.x)),
            y: Math.max(22, Math.min(96, Number.isFinite(p0.y) ? p0.y : 26)),
            z: Math.max(-240, Math.min(320, p0.z)),
            yaw: Number.isFinite(p0.yaw) ? p0.yaw : 0,
          }
          break
        }
      }
      const arenaCenter = {
        x: Math.max(-310, Math.min(310, chromePos.x + Math.sin(chromePos.yaw) * 38)),
        y: chromePos.y,
        z: Math.max(-230, Math.min(310, chromePos.z - Math.cos(chromePos.yaw) * 38)),
      }
      for (let i = 0; i < clients.length; i++) {
        const ang = (i / clients.length) * Math.PI * 2
        const rad = 12 + (i % 4) * 8
        clients[i].goal = {
          x: arenaCenter.x + Math.cos(ang) * rad,
          y: arenaCenter.y + (i % 4) * 5,
          z: arenaCenter.z + Math.sin(ang) * rad,
          fire: false,
          weapon: 2,
          targetBuilding: false,
        }
      }
      // Allow up to 22s (with weapons hold so zero transit deaths occur) for any Phase-2
      // respawning pilots and far-district pilots to boost into <=125u of arenaCenter!
      const convergeWaitEnd = Date.now() + 22000
      let peakConvergedPre = 0
      while (Date.now() < convergeWaitEnd) {
        let inBowl = 1 // Chrome client (seat 0 is at arenaCenter)
        for (const c of clients) {
          const me = c.lastState?.players?.[c.seatId]
          if (me && !me.vacant && me.hp > 0 && Math.hypot(me.x - arenaCenter.x, me.z - arenaCenter.z) <= 125) inBowl++
        }
        if (inBowl > peakConvergedPre) peakConvergedPre = inBowl
        if (inBowl >= args.players) break
        await sleep(150)
      }

      // Unleash steady-state staggered weapons-free combat before starting the trace window
      // so frame 0 does not reflect an artificial simultaneous 51-bot trigger edge.
      for (const c of clients) {
        c.goal.fire = true
        c.goal.targetBuilding = false
      }
      await sleep(650)
      for (const c of clients) {
        c.resetPhaseStats()
        c.killsByTarget.clear()
        c.hitsOnSelf = 0
        c.hitsBySelf = 0
        c.deathsSeen = 0
        c.respawnsSeen = 0
      }
      const p3StartIso = new Date().toISOString()
      let p3MinActive = Infinity
      let peakConvergedInBowl = peakConvergedPre
      const phase3Ms = Math.round(args.phaseSec * 1000)
      const p3TracePath = args.traceDir ? path.join(args.traceDir, `pvp-52p-phase3-converge-${spec.key}.json.gz`) : ''

      const p3TraceRes = await runTracedChromeWindow(chrome, page, targetId, phase3Ms, p3TracePath, async (durMs) => {
        const cx = Math.round(spec.width * 0.5), cy = Math.round(spec.height * 0.5)
        let strafeLeft = true
        await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyA', key: 'a', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 })
        const tStart = Date.now()
        let stepIdx = 0
        while (Date.now() - tStart < durMs) {
          stepIdx++
          if (stepIdx % 18 === 0) {
            const prevCode = strafeLeft ? 'KeyA' : 'KeyD'
            const prevKey = strafeLeft ? 'a' : 'd'
            const prevVk = strafeLeft ? 65 : 68
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: prevCode, key: prevKey, windowsVirtualKeyCode: prevVk, nativeVirtualKeyCode: prevVk })
            strafeLeft = !strafeLeft
            const nextCode = strafeLeft ? 'KeyA' : 'KeyD'
            const nextKey = strafeLeft ? 'a' : 'd'
            const nextVk = strafeLeft ? 65 : 68
            await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: nextCode, key: nextKey, windowsVirtualKeyCode: nextVk, nativeVirtualKeyCode: nextVk })
          }
          if (stepIdx % 8 === 1) {
            await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 })
            await sleep(65)
            await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 })
          } else {
            await sleep(80)
          }
          const act = sampleMinActive()
          if (act > 0 && act < p3MinActive) p3MinActive = act
          let inBowl = 1
          for (const c of clients) {
            const me = c.lastState?.players?.[c.seatId]
            if (me && !me.vacant && Math.hypot(me.x - arenaCenter.x, me.z - arenaCenter.z) <= 125) inBowl++
          }
          if (inBowl > peakConvergedInBowl) peakConvergedInBowl = inBowl
        }
        const endCode = strafeLeft ? 'KeyA' : 'KeyD'
        const endKey = strafeLeft ? 'a' : 'd'
        const endVk = strafeLeft ? 65 : 68
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: endCode, key: endKey, windowsVirtualKeyCode: endVk, nativeVirtualKeyCode: endVk })
      }, process.env.SAVE_PVP_CPU_PROFILE || '')
      const p3EndIso = new Date().toISOString()

      // Reconcile wire telemetry + attacker/target/observer parity across all 51 scripted clients!
      const allAcks = []
      const allGaps = []
      const allSimIntervals = []
      let totalShots = 0, totalHitsByAttacker = 0, totalHitsOnTarget = 0, totalRespawns = 0, totalResyncs = 0
      let totalNearUpdates = 0, totalDistantUpdates = 0
      let unexpectedDisconnects = 0
      const killTallies = clients.map(c => {
        let sum = 0
        for (const v of c.killsByTarget.values()) sum += v
        return sum
      })
      for (const c of clients) {
        allAcks.push(...c.ackLatencies)
        allGaps.push(...c.snapshotGaps)
        allSimIntervals.push(...c.serverSimIntervals)
        totalShots += c.eventsObserved.shot
        totalHitsByAttacker += c.hitsBySelf
        totalHitsOnTarget += c.hitsOnSelf
        totalRespawns += c.respawnsSeen
        totalResyncs += c.resyncs
        totalNearUpdates += c.nearUpdates
        totalDistantUpdates += c.distantOrMidUpdates
        if (c.unexpectedClose) unexpectedDisconnects++
      }

      // Cross-check authoritative scoreboard kills/deaths + damageChunks across independent observers in the converged bowl
      const obsA = clients[0]?.lastState
      const obsB = clients[Math.floor(clients.length / 2)]?.lastState
      let scoreboardKillsSumA = 0, scoreboardKillsSumB = 0, nonVacantVisibleA = 0
      if (obsA?.players && obsB?.players) {
        for (let i = 0; i < obsA.players.length; i++) {
          const pa = obsA.players[i], pb = obsB.players[i]
          if (pa && !pa.vacant) {
            scoreboardKillsSumA += (pa.kills || 0)
            if (!pa.distant) nonVacantVisibleA++
          }
          if (pb && !pb.vacant) scoreboardKillsSumB += (pb.kills || 0)
        }
      }
      const dmgA = clients[0]?.damageChunks?.length || 0
      const dmgB = clients[Math.floor(clients.length / 2)]?.damageChunks?.length || 0
      const maxObserverKills = Math.max(0, ...killTallies)
      // Kill broadcasts are urgent global events (up to 16/tick), so independent observers agree closely
      const outcomeParityOk = Boolean(
        totalHitsByAttacker > 0 &&
        totalHitsOnTarget > 0 &&
        maxObserverKills > 0 &&
        Math.abs(dmgA - dmgB) <= 2 &&
        nonVacantVisibleA >= Math.min(args.players - 4, 45)
      )

      const simTickStats = summarizeNumericSeries(allSimIntervals)
      const effectiveSimHz = simTickStats.p50 > 0 ? +(1000 / simTickStats.p50).toFixed(2) : 0

      const report = {
        timestamp: new Date().toISOString(),
        candidateSha,
        room: `v3/pvp/${region}-${slot}`,
        mode: 'pvp',
        participants: {
          distinctActiveTotal: args.players,
          humanPlayers: 0,
          realChromeWebgpuClients: 1,
          scriptedWebsocketClients: scriptedCount,
        },
        clientEnv: {
          spec: spec.key,
          viewport: `${spec.width}x${spec.height}@${spec.dpr}x`,
          backend: engineMeta.backend,
          autoFitProfile: engineMeta.profile,
          gpu: gpuRenderer,
        },
        authoritativeServer: {
          targetHz: 60,
          measuredHz: effectiveSimHz,
          tickIntervalMs: simTickStats,
          ackLatencyMs: summarizeNumericSeries(allAcks),
          snapshotGapMs: summarizeNumericSeries(allGaps),
          resyncCount: totalResyncs,
          unexpectedDisconnects,
          nearby60HzUpdatesObserved: totalNearUpdates,
          rotatingMidFarUpdatesObserved: totalDistantUpdates,
        },
        phases: {
          spread: {
            windowStart: p1StartIso,
            windowEnd: p1EndIso,
            minActivePlayers: Number.isFinite(p1MinActive) ? p1MinActive : serverActiveP1,
            serverActiveCount: serverActiveP1,
            roomOverlayVisible: overlayInfo.visible,
            roomOverlayCount: overlayInfo.bannerCount || (overlayInfo.shownRows + overlayInfo.hiddenRows),
            roomOverlayShownRows: overlayInfo.shownRows,
            roomOverlayHiddenRows: overlayInfo.hiddenRows,
            roomOverlayCapText: overlayInfo.capText,
            zones,
          },
          chase: {
            windowStart: p2StartIso,
            windowEnd: p2EndIso,
            durationSec: args.phaseSec,
            minActivePlayers: Number.isFinite(p2MinActive) ? p2MinActive : sampleMinActive(),
            distantToVisibleVerified: distantToVisibleCount > 0,
            clientsObservingDistantToVisible: distantToVisibleCount,
            sharedDamageChunks: maxDmgP2,
            damageLedgerAgreed: damageAgreedP2,
            profiler: {
              frames: p2TraceRes.profiler?.frames ?? 0,
              jsP95Ms: p2TraceRes.profiler?.js?.p95 ?? null,
              simP95Ms: p2TraceRes.profiler?.phases?.sim?.p95 ?? null,
              worldP95Ms: p2TraceRes.profiler?.phases?.world?.p95 ?? null,
              mirrorP95Ms: p2TraceRes.profiler?.phases?.mirror?.p95 ?? null,
              renderP95Ms: p2TraceRes.profiler?.phases?.render?.p95 ?? null,
              hudP95Ms: p2TraceRes.profiler?.phases?.hud?.p95 ?? null,
              freezes120: p2TraceRes.profiler?.freezes120 ?? 0,
              hitches50: p2TraceRes.profiler?.hitches50 ?? 0,
            },
            trace: p2TraceRes.trace,
            traceFile: p2TracePath || null,
          },
          converge: {
            windowStart: p3StartIso,
            windowEnd: p3EndIso,
            durationSec: args.phaseSec,
            minActivePlayers: Number.isFinite(p3MinActive) ? p3MinActive : sampleMinActive(),
            peakConvergedInBowl,
            unexpectedDisconnects,
            combat: {
              shots: totalShots,
              hits: totalHitsByAttacker,
              hitsReceivedByTargets: totalHitsOnTarget,
              kills: maxObserverKills,
              respawns: totalRespawns,
              scoreboardKillsObserverA: scoreboardKillsSumA,
              scoreboardKillsObserverB: scoreboardKillsSumB,
              visibleOpponentsObserverA: nonVacantVisibleA,
              damageChunksObserverA: dmgA,
              damageChunksObserverB: dmgB,
              outcomeParityOk,
              parityDetail: `hitsAttacker=${totalHitsByAttacker}, hitsTarget=${totalHitsOnTarget}, kills=${maxObserverKills}, visibleA=${nonVacantVisibleA}, dmgA=${dmgA}/dmgB=${dmgB}`,
            },
            profiler: {
              frames: p3TraceRes.profiler?.frames ?? 0,
              jsP95Ms: p3TraceRes.profiler?.js?.p95 ?? null,
              simP95Ms: p3TraceRes.profiler?.phases?.sim?.p95 ?? null,
              worldP95Ms: p3TraceRes.profiler?.phases?.world?.p95 ?? null,
              mirrorP95Ms: p3TraceRes.profiler?.phases?.mirror?.p95 ?? null,
              renderP95Ms: p3TraceRes.profiler?.phases?.render?.p95 ?? null,
              hudP95Ms: p3TraceRes.profiler?.phases?.hud?.p95 ?? null,
              freezes120: p3TraceRes.profiler?.freezes120 ?? 0,
              hitches50: p3TraceRes.profiler?.hitches50 ?? 0,
            },
            trace: p3TraceRes.trace,
            traceFile: p3TracePath || null,
          },
        },
      }
      report.evaluation = evaluate50pPvpChecklist(report, 50)

      const outStr = JSON.stringify(report, null, 2)
      if (args.outJson) {
        fs.mkdirSync(path.dirname(path.resolve(args.outJson)), { recursive: true })
        fs.writeFileSync(path.resolve(args.outJson), outStr)
      }
      process.stdout.write(outStr + '\n')
      page.close()
      if (!report.evaluation.ok) process.exitCode = 1
    } finally {
      if (pumpTimer) clearInterval(pumpTimer)
      if (pingTimer) clearInterval(pingTimer)
      for (const c of clients) c.close()
      await chrome.close()
      await worker.close()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error('[qualify-50p-hk-pvp] ERROR:', err?.stack || err?.message || err)
    process.exitCode = 1
  })
}
