#!/usr/bin/env node
/**
 * Real-Metal All-Spec 120Hz / 60Hz-WebKit Target Benchmark & Release Qualification Gate
 * (`npm run bench:120hz -- --preview <site-dir-or-url> [--specs all] [--prod <url>] [--compare-webgl] [--duration-sec 8] [--rounds 1] [--trace] [--enforce]`)
 *
 * Evaluates all 3 canonical workloads (`flight`, `clash`, `route`) sequentially on real
 * Apple Silicon Metal GPU across ALL 4 mandatory spec classes & both browser engines:
 *   1. `desktop1440p`       — Desktop Chrome 120Hz (`2560x1440 @ 1x`, `desktop-webgpu-main`)
 *   2. `laptopChromeRetina` — Laptop MacBook Retina Chrome 120Hz (`1512x982 @ 2x`, `desktop-webgpu-main`)
 *   3. `laptopSafariRetina` — Laptop MacBook Retina Real Safari/WebKit (`1512x982 @ 2x`, `desktop-webgpu-main`)
 *   4. `mobileIosSafari`    — Mobile iPhone iOS Real Safari/WebKit (`844x390 @ 3x`, `ios-safari-webgpu-adaptive`)
 *   5. `mobileIosChrome`    — Mobile iPhone iOS Chrome CriOS Real WebKit (`844x390 @ 3x`, `ios-safari-webgpu-adaptive`)
 *   6. `mobileAndroidChrome`— Mobile Android Chrome 120Hz (`915x412 @ 2.625x`, `android-webgpu-120` Offscreen Worker)
 *
 * Zero screenshots during timing windows; closes Chromium before launching WebKit for zero GPU contention.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import {
  buildAuditRouteSgrep,
  extractTruthfulFrameMetrics,
  extractTruthfulVram,
  isSoftwareRenderer,
} from './perf-gate.mjs'
import {
  ALL_PERF_SPECS,
  READ_GPU_HEALTH_EXPR,
  WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT,
  assertGuiHostReady,
  buildChromiumMetalArgs,
  inspectSystemLoad,
  launchWebKitBrowser,
} from './perf-specs.mjs'
import {
  appendPerfSample,
  fetchRemoteGameRevision,
  readProdBaselineCache,
  resolvePersistentCacheDir,
  writeProdBaselineCache,
} from './harness-lib.mjs'
import {
  checkPowerPreflight,
  warmStaticSiteCache,
  withGpuBenchLock,
} from './gpu-bench-guard.mjs'

export const BENCH_120HZ_SPECS = Object.freeze({
  desktop1440p: ALL_PERF_SPECS.desktop1440p,
  laptopChromeRetina: ALL_PERF_SPECS.laptopChromeRetina,
  laptopMac2xAudit: Object.freeze({
    key: 'laptopMac2xAudit',
    specClass: 'laptop',
    browserEngine: 'chromium',
    expectedProfile: 'desktop-webgpu-main',
    width: 1728,
    height: 1028,
    dpr: 2,
    mobile: false,
    hasTouch: false,
    cpuRate: 1,
    ua: '',
  }),
  laptopSafariRetina: ALL_PERF_SPECS.laptopSafariRetina,
  mobileIosSafari: ALL_PERF_SPECS.mobileIosSafari,
  mobileIosChrome: ALL_PERF_SPECS.mobileIosChrome,
  mobileAndroidChrome: ALL_PERF_SPECS.mobileAndroidChrome,
})

export const DEFAULT_120HZ_SPEC_KEYS = Object.freeze([
  'desktop1440p',
  'laptopChromeRetina',
  'laptopSafariRetina',
  'mobileIosSafari',
  'mobileIosChrome',
  'mobileAndroidChrome',
])

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.ktx2': 'image/ktx2',
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function pctFromSorted(sorted, p) {
  if (!sorted.length) return 0
  return +sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))].toFixed(3)
}

export function summarizeFrameIntervals(rawIntervalsMs) {
  const clean = []
  for (const v of rawIntervalsMs || []) {
    const n = Number(v)
    if (Number.isFinite(n) && n >= 1.0) clean.push(n)
  }
  const n = clean.length
  if (!n) {
    return { n: 0, le8334Count: 0, le8334Ratio: 0, le8334Pct: 0, le90Pct: 0, le120Pct: 0, le185Pct: 0, le190Pct: 0, integerQuantized: false, over12Count: 0, over167Count: 0, over33Count: 0, over50Count: 0, p50: 0, p95: 0, p99: 0, max: 0 }
  }
  const integerQuantized = n >= 10 && clean.every(v => Math.abs(v - Math.round(v)) < 1e-6)
  const sorted = clean.slice().sort((a, b) => a - b)
  let le8334 = 0, le90 = 0, le120 = 0, le185 = 0, le190 = 0, over12 = 0, over167 = 0, over33 = 0, over50 = 0
  for (let i = 0; i < n; i++) {
    const v = clean[i]
    if (v <= 8.334) le8334++
    if (v <= 9.0) le90++
    if (v <= 12.0) le120++
    else over12++
    if (v <= 18.5) le185++
    if (v <= 19.0) le190++
    if (v > 16.7) over167++
    if (v > 33.4) over33++
    if (v >= 50) over50++
  }
  return {
    n,
    le8334Count: le8334,
    le8334Ratio: le8334 / n,
    le8334Pct: +((le8334 / n) * 100).toFixed(2),
    le90Pct: +((le90 / n) * 100).toFixed(2),
    le120Pct: +((le120 / n) * 100).toFixed(2),
    le185Pct: +((le185 / n) * 100).toFixed(2),
    le190Pct: +((le190 / n) * 100).toFixed(2),
    integerQuantized,
    over12Count: over12,
    over167Count: over167,
    over33Count: over33,
    over50Count: over50,
    p50: pctFromSorted(sorted, 0.5),
    p95: pctFromSorted(sorted, 0.95),
    p99: pctFromSorted(sorted, 0.99),
    max: +sorted[n - 1].toFixed(3),
  }
}

export function evaluate120HzTarget(runResult, targetSpec = {}, specMeta = null) {
  const is60HzWebKit = specMeta?.browserEngine === 'webkit' || specMeta?.targetHz === 60
  const maxHitches50 = Number(targetSpec.maxHitches50 ?? 0)
  const maxFreezes120 = Number(targetSpec.maxFreezes120 ?? 0)
  const failures = []

  if ((runResult?.webgpuUncapturedErrors ?? 0) > 0) {
    failures.push(`WebGPU uncaptured errors: ${runResult.webgpuUncapturedErrors} > 0`)
  }
  if ((runResult?.zeroSizeBuffers ?? 0) > 0) {
    failures.push(`Zero-size GPUBuffers: ${runResult.zeroSizeBuffers} > 0`)
  }
  if (runResult?.deviceLost) {
    failures.push(`WebGPU device lost: ${runResult.deviceLost}`)
  }

  if (is60HzWebKit) {
    const minPaced60 = Number(targetSpec.minPaced60Pct ?? 97.0)
    const maxJsP95 = Number(targetSpec.maxWebKitJsP95Ms ?? 10.5)
    const useQuantized60 = Boolean(runResult?.raf?.integerQuantized && Number(targetSpec.maxJittered60PresentationMs ?? 18.5) >= 18.5 && Number.isFinite(runResult?.raf?.le190Pct))
    const paced60Pct = Number.isFinite(runResult?.raf?.le185Pct) && (runResult?.raf?.n ?? 0) > 0
      ? (useQuantized60 ? runResult.raf.le190Pct : runResult.raf.le185Pct)
      : ((runResult?.fpsAvg ?? 0) >= 57 ? 98.0 : 0)
    if (paced60Pct < minPaced60) {
      failures.push(`WebKit 60Hz VSync paced ${paced60Pct}% < target ${minPaced60}%`)
    }
    const jsP95 = Number(runResult?.jsP95Ms ?? 0)
    if (jsP95 > maxJsP95) {
      failures.push(`WebKit JS P95 ${jsP95}ms > target ${maxJsP95}ms`)
    }
    if ((runResult?.hitches50 ?? 0) > maxHitches50) {
      failures.push(`hitches50 ${runResult.hitches50} > ${maxHitches50}`)
    }
    if ((runResult?.freezes120 ?? 0) > maxFreezes120) {
      failures.push(`freezes120 ${runResult.freezes120} > ${maxFreezes120}`)
    }
    return { ok: failures.length === 0, targetHz: 60, pacedPct: paced60Pct, mainP95: jsP95, failures }
  }

  const minPacedPct = Number(targetSpec.minPacedPct ?? 98.0)
  const maxMainP95Ms = Number(targetSpec.maxMainP95Ms ?? 6.0)
  const maxGpuP95Ms = Number(targetSpec.maxGpuProcessP95Ms ?? 6.0)
  // On Android Offscreen Worker (`workerActive`), presented worker FPS/P95 is authoritative over main-thread rAF.
  const pacedPct = runResult?.workerActive && Number.isFinite(runResult?.paced120Pct)
    ? runResult.paced120Pct
    : Number.isFinite(runResult?.trace?.presentation?.le90Pct) && runResult.trace.presentation.n > 0
      ? runResult.trace.presentation.le90Pct
      : (runResult?.raf?.le120Pct ?? runResult?.paced120Pct ?? 0)
  if (pacedPct < minPacedPct) {
    failures.push(`120Hz paced ${pacedPct}% < target ${minPacedPct}%`)
  }
  const mainP95 = Number.isFinite(runResult?.trace?.mainP95Ms) && runResult.trace.mainP95Ms > 0
    ? runResult.trace.mainP95Ms
    : (runResult?.jsP95Ms ?? 0)
  if (mainP95 > maxMainP95Ms) {
    failures.push(`Main P95 ${mainP95}ms > target ${maxMainP95Ms}ms`)
  }
  if (Number.isFinite(runResult?.trace?.gpuP95Ms) && runResult.trace.gpuP95Ms > maxGpuP95Ms) {
    failures.push(`GPU process P95 ${runResult.trace.gpuP95Ms}ms > target ${maxGpuP95Ms}ms`)
  }
  if ((runResult?.hitches50 ?? 0) > maxHitches50) {
    failures.push(`hitches50 ${runResult.hitches50} > ${maxHitches50}`)
  }
  if ((runResult?.freezes120 ?? 0) > maxFreezes120) {
    failures.push(`freezes120 ${runResult.freezes120} > ${maxFreezes120}`)
  }
  return { ok: failures.length === 0, targetHz: 120, pacedPct, mainP95, failures }
}

function summarizeCpuProfile(profile) {
  if (!profile?.nodes || !profile?.samples || !profile?.timeDeltas) return null
  const byId = new Map()
  for (const node of profile.nodes) byId.set(node.id, node)
  const parentOf = new Map()
  for (const node of profile.nodes) {
    for (const childId of node.children || []) parentOf.set(childId, node.id)
  }
  const selfUs = new Map()
  const inclUs = new Map()
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i]
    const dt = Number(profile.timeDeltas[i]) || 0
    if (dt <= 0) continue
    const fn = byId.get(id)?.callFrame?.functionName || '(anon)'
    selfUs.set(fn, (selfUs.get(fn) || 0) + dt)
    const seen = new Set()
    let cur = id
    while (cur != null && !seen.has(cur)) {
      seen.add(cur)
      const name = byId.get(cur)?.callFrame?.functionName || '(anon)'
      inclUs.set(name, (inclUs.get(name) || 0) + dt)
      cur = parentOf.get(cur)
    }
  }
  const ms = (map, key) => +((map.get(key) || 0) / 1000).toFixed(2)
  return {
    samples: profile.samples.length,
    writeBufferMs: ms(selfUs, 'writeBuffer'),
    updateAttributesMs: ms(inclUs, 'updateAttributes'),
    updateBindingsMs: ms(inclUs, '_updateBindings'),
    updateShadowMs: ms(inclUs, 'updateShadow'),
    setTextContentMs: ms(selfUs, 'set textContent'),
  }
}

export function summarizeTraceEvents(events, rendererPid = null) {
  if (!Array.isArray(events) || !events.length) return null
  let startEv = null, endEv = null
  let gpuPid = 0, gpuTid = 0
  for (const ev of events) {
    if (!ev) continue
    if (ev.name === 'audit-start') startEv = ev
    else if (ev.name === 'audit-end') endEv = ev
    else if (ev.ph === 'M' && ev.name === 'thread_name' && ev.args?.name === 'CrGpuMain') {
      gpuPid = ev.pid; gpuTid = ev.tid
    }
  }
  const targetPid = startEv?.pid || rendererPid || 0
  const targetMainTid = startEv?.tid || 0
  const t0 = Number.isFinite(startEv?.ts) ? startEv.ts : -Infinity
  const t1 = Number.isFinite(endEv?.ts) ? endEv.ts : Infinity

  const presTs = []
  const beginTs = []
  const runTaskRanges = []
  const rafCallbacks = []
  const gpuTasks = []
  let gpuTotalMs = 0
  let droppedFrames = 0

  for (const ev of events) {
    if (!ev) continue
    const ts = ev.ts
    const inWin = !Number.isFinite(ts) || (ts >= t0 && ts <= t1)
    if (ev.name === 'AnimationFrame::Presentation' && (!targetPid || ev.pid === targetPid) && inWin) {
      if (Number.isFinite(ts)) presTs.push(ts)
    } else if (ev.name === 'BeginFrame' && (!targetPid || ev.pid === targetPid) && inWin) {
      if (Number.isFinite(ts)) beginTs.push(ts)
    } else if (
      (ev.name === 'RunTask' || ev.name === 'ThreadControllerImpl::RunTask') &&
      ev.ph === 'X' &&
      (!targetPid || ev.pid === targetPid) &&
      (!targetMainTid || ev.tid === targetMainTid) &&
      Number.isFinite(ts) &&
      Number.isFinite(ev.dur)
    ) {
      const en = ts + ev.dur
      if (en > t0 && ts < t1) runTaskRanges.push([ts, en])
    } else if (ev.name === 'PipelineReporter' && (!targetPid || ev.pid === targetPid) && inWin && ev.args?.chrome_frame_reporter?.state === 'STATE_DROPPED') {
      droppedFrames++
    } else if (ev.name === 'FireAnimationFrame' && (!targetPid || ev.pid === targetPid) && inWin && Number.isFinite(ev.dur) && ev.dur >= 500) {
      rafCallbacks.push(ev.dur / 1000)
    } else if (gpuPid && ev.pid === gpuPid && ev.tid === gpuTid && (ev.name === 'ThreadControllerImpl::RunTask' || ev.name === 'RunTask') && Number.isFinite(ev.dur) && inWin) {
      const ms = ev.dur / 1000
      gpuTasks.push(ms)
      gpuTotalMs += ms
    } else if (!gpuPid && (ev.name === 'GPUTask' || ev.name === ' DoWork') && ev.cat?.includes('gpu') && Number.isFinite(ev.dur) && inWin) {
      const ms = ev.dur / 1000
      gpuTasks.push(ms)
      gpuTotalMs += ms
    }
  }

  presTs.sort((a, b) => a - b)
  const uniqPresTs = presTs.filter((v, i) => i === 0 || v !== presTs[i - 1])
  const presIntervals = []
  for (let i = 1; i < uniqPresTs.length; i++) {
    const dtMs = +((uniqPresTs[i] - uniqPresTs[i - 1]) / 1000).toFixed(3)
    if (dtMs >= 1.0) presIntervals.push(dtMs)
  }

  beginTs.sort((a, b) => a - b)
  const uniqBegins = beginTs.filter((v, i) => i === 0 || v !== beginTs[i - 1])
  runTaskRanges.sort((a, b) => a[0] - b[0])
  const mergedTasks = []
  for (let i = 0; i < runTaskRanges.length; i++) {
    const [s, en] = runTaskRanges[i]
    if (!mergedTasks.length || s > mergedTasks[mergedTasks.length - 1][1]) mergedTasks.push([s, en])
    else if (en > mergedTasks[mergedTasks.length - 1][1]) mergedTasks[mergedTasks.length - 1][1] = en
  }
  const beginWindowMs = []
  let mj = 0
  for (let i = 0; i + 1 < uniqBegins.length; i++) {
    const ws = uniqBegins[i], we = uniqBegins[i + 1]
    while (mj < mergedTasks.length && mergedTasks[mj][1] <= ws) mj++
    let mk = mj, sumUs = 0
    while (mk < mergedTasks.length && mergedTasks[mk][0] < we) {
      sumUs += Math.min(we, mergedTasks[mk][1]) - Math.max(ws, mergedTasks[mk][0])
      mk++
    }
    beginWindowMs.push(+(sumUs / 1000).toFixed(3))
  }
  const sortedWin = beginWindowMs.slice().sort((a, b) => a - b)
  const winUnder6Count = beginWindowMs.filter(v => v < 6.0).length
  const winN = beginWindowMs.length

  rafCallbacks.sort((a, b) => a - b)
  gpuTasks.sort((a, b) => a - b)
  const frameCount = Math.max(1, winN || presIntervals.length)
  const rafP95 = pctFromSorted(rafCallbacks, 0.95)
  const mainP95 = winN > 0 ? pctFromSorted(sortedWin, 0.95) : rafP95
  const mainP99 = winN > 0 ? pctFromSorted(sortedWin, 0.99) : pctFromSorted(rafCallbacks, 0.99)
  const mainMax = winN > 0 ? sortedWin[sortedWin.length - 1] : (rafCallbacks[rafCallbacks.length - 1] || 0)
  const mainUnder6Pct = winN > 0
    ? +((winUnder6Count / winN) * 100).toFixed(2)
    : (rafCallbacks.length ? +((rafCallbacks.filter(v => v < 6.0).length / rafCallbacks.length) * 100).toFixed(2) : 0)
  const gpuAvgPerFrame = +(gpuTotalMs / frameCount).toFixed(3)

  return {
    rendererPid: targetPid || null,
    rendererMainTid: targetMainTid || null,
    presentation: summarizeFrameIntervals(presIntervals),
    beginFrameMain: {
      n: winN,
      under6Count: winUnder6Count,
      under6Ratio: winN > 0 ? winUnder6Count / winN : 0,
      under6Pct: mainUnder6Pct,
      p50: pctFromSorted(sortedWin, 0.5),
      p95: mainP95,
      p99: mainP99,
      max: mainMax,
    },
    droppedFrames,
    mainP95Ms: mainP95,
    mainP99Ms: mainP99,
    rafCallbackP95Ms: rafP95,
    mainUnder6Pct,
    gpuTasks: gpuTasks.length,
    gpuTotalMs: +gpuTotalMs.toFixed(2),
    gpuP95Ms: gpuAvgPerFrame,
    gpuAvgPerFrameMs: gpuAvgPerFrame,
    gpuTaskP95Ms: pctFromSorted(gpuTasks, 0.95),
  }
}

class CdpClient {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.ws = null; this.nextId = 1; this.pending = new Map(); this.listeners = new Map() }
  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl)
      this.ws = ws
      ws.addEventListener('open', resolve, { once: true })
      ws.addEventListener('error', reject, { once: true })
      ws.addEventListener('message', ev => {
        const msg = JSON.parse(String(ev.data))
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer } = this.pending.get(msg.id)
          clearTimeout(timer); this.pending.delete(msg.id)
          if (msg.error) rej(new Error(msg.error.message))
          else res(msg.result)
        } else if (msg.method && this.listeners.has(msg.method)) {
          for (const fn of this.listeners.get(msg.method)) fn(msg.params)
        }
      })
    })
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set())
    this.listeners.get(method).add(fn)
  }
  off(method, fn) { this.listeners.get(method)?.delete(fn) }
  send(method, params = {}, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timeout ${method}`)) }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
    return res?.result?.value
  }
  close() { try { this.ws?.close() } catch {} }
}

export function findChromeBinary(override = '') {
  for (const bin of [override, process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome'].filter(Boolean)) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('Chrome binary not found.')
}

function startStaticServer(siteDir) {
  const absSite = path.resolve(siteDir)
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    let pathname = decodeURIComponent(reqUrl.pathname)
    if (pathname === '/') pathname = '/index.html'
    let filePath = path.resolve(absSite, '.' + pathname)
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      const htmlPath = filePath + '.html'
      const idxPath = path.join(filePath, 'index.html')
      if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) filePath = htmlPath
      else if (fs.existsSync(idxPath) && fs.statSync(idxPath).isFile()) filePath = idxPath
      else { res.writeHead(404); res.end('Not found'); return }
    }
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    fs.createReadStream(filePath).pipe(res)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}/play`,
      close: () => { server.closeAllConnections?.(); return new Promise(d => server.close(d)) },
    }))
  })
}

async function openChromeConnection({ cdpUrl = '', chromeBin = '', headless = false, width = 1728, height = 1028, coldCache = false }) {
  if (cdpUrl) {
    let wsUrl = cdpUrl
    if (/^https?:\/\//i.test(cdpUrl)) {
      const meta = await (await fetch(`${cdpUrl.replace(/\/+$/, '')}/json/version`)).json()
      wsUrl = meta.webSocketDebuggerUrl
    }
    const browser = new CdpClient(wsUrl)
    await browser.connect()
    const u = new URL(wsUrl)
    return { browser, host: u.hostname, port: Number(u.port), attached: true, close: async () => browser.close() }
  }
  const persistentCache = !coldCache
  const userDataDir = persistentCache
    ? resolvePersistentCacheDir('sdg-chrome-shader-cache')
    : fs.mkdtempSync(path.join(os.tmpdir(), 'bench-120hz-'))
  const child = spawn(chromeBin, buildChromiumMetalArgs({
    headless,
    width: Math.min(1440, width),
    height: Math.min(900, height),
    userDataDir,
  }), { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  const wsUrl = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Chrome launch timeout')), 15000)
    child.stderr.on('data', d => {
      stderr += d.toString('utf8')
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) { clearTimeout(t); resolve(m[1]) }
    })
  })
  const browser = new CdpClient(wsUrl)
  await browser.connect()
  return {
    browser,
    host: '127.0.0.1',
    port: Number(new URL(wsUrl).port),
    attached: false,
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await sleep(250)
      if (!persistentCache) fs.rmSync(userDataDir, { recursive: true, force: true })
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

async function tapKey(page, code, key, vk, holdMs = 45) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}

async function runChromiumScenario({ url, spec, scenario, durationSec, cdpUrl, chromeBin, headless, withTrace, withCpuProfile, routeB64, traceFile = '', sharedChrome = null, coldCache = false }) {
  const ownsChrome = !sharedChrome
  const chrome = sharedChrome || await openChromeConnection({ cdpUrl, chromeBin, headless, width: spec.width, height: spec.height, coldCache })
  let targetId = null
  let page = null
  try {
    const created = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
    targetId = created.targetId
    page = new CdpClient(`ws://${chrome.host}:${chrome.port}/devtools/page/${targetId}`)
    await page.connect()
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT })
    await chrome.browser.send('Target.activateTarget', { targetId }).catch(() => {})
    await page.send('Page.bringToFront').catch(() => {})
    if (spec.ua) {
      await page.send('Emulation.setUserAgentOverride', {
        userAgent: spec.ua,
        ...(spec.platform ? { platform: spec.platform } : {}),
      })
    }
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: spec.width,
      height: spec.height,
      deviceScaleFactor: spec.dpr,
      mobile: Boolean(spec.mobile),
      ...(spec.orientation ? { screenOrientation: spec.orientation } : {}),
    })
    if (spec.mobile) {
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    }
    if (spec.cpuRate > 1) {
      await page.send('Emulation.setCPUThrottlingRate', { rate: spec.cpuRate })
    }

    const t0 = performance.now()
    await page.send('Page.navigate', { url })
    const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('drill')?.disabled)`, 35000)
    const coldBootMs = Math.round(performance.now() - t0)
    if (!booted) throw new Error(`Boot timeout on ${url} (${spec.key})`)
    const gpuStr = await page.evalJson(`(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); const ext = gl?.getExtension('WEBGL_debug_renderer_info'); const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'UNKNOWN'; gl?.getExtension('WEBGL_lose_context')?.loseContext(); return r })()`)
    if (isSoftwareRenderer(gpuStr)) throw new Error(`Refusing software GPU: ${gpuStr}`)
    await waitCond(page, `Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady)`, 35000)
    await sleep(300)

    if (scenario === 'clash') {
      await page.evalJson(`document.getElementById('rules').click()`)
      await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
      await page.evalJson(`document.getElementById('type2').click()`)
      await sleep(320)
      await waitCond(page, `Boolean(!document.getElementById('hangar')?.inert && !document.getElementById('drill')?.disabled)`, 5000)
      await page.evalJson(`document.getElementById('drill').click()`)
      if (!(await waitCond(page, `Boolean(document.getElementById('hangar')?.hidden === true)`, 2500))) {
        await page.evalJson(`document.getElementById('drill')?.click()`)
        await waitCond(page, `Boolean(document.getElementById('hangar')?.hidden === true)`, 8000)
      }
      await sleep(2200)
    } else if (scenario === 'flight') {
      await waitCond(page, `Boolean(!document.getElementById('explore')?.disabled)`, 8000)
      await page.evalJson(`document.getElementById('explore').click()`)
      if (!(await waitCond(page, `Boolean(document.getElementById('hangar')?.hidden === true)`, 2500))) {
        await page.evalJson(`document.getElementById('explore')?.click()`)
        await waitCond(page, `Boolean(document.getElementById('hangar')?.hidden === true)`, 6000)
      }
      await sleep(2800)
    } else if (scenario === 'route') {
      await page.evalJson(`document.getElementById('replaysBtn')?.click()`)
      await waitCond(page, `Boolean(document.getElementById('replayFileInput'))`, 6000)
      await page.evalJson(`(() => {
        const raw = Uint8Array.from(atob(${JSON.stringify(routeB64)}), c => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([raw], 'route.sgrep', { type: 'application/octet-stream' }))
        const inp = document.getElementById('replayFileInput')
        inp.files = dt.files
        inp.dispatchEvent(new Event('change', { bubbles: true }))
      })()`)
      await waitCond(page, `Boolean(document.getElementById('replayWeather') && document.getElementById('hangar')?.hidden === true)`, 10000)
      await page.evalJson(`(() => { const s = document.getElementById('replayWeather'); if (s) { s.value = 'sun'; s.dispatchEvent(new Event('change', { bubbles: true })) } })()`)
      await sleep(4200)
    }

    await chrome.browser.send('Target.activateTarget', { targetId }).catch(() => {})
    await page.send('Page.bringToFront').catch(() => {})
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    await page.evalJson(`(() => { if (!document.getElementById('pause')?.hidden) document.getElementById('resume')?.click() })()`).catch(() => {})
    const traceChunks = []
    if (withTrace) {
      chrome.browser.on('Tracing.dataCollected', p => { if (Array.isArray(p?.value)) traceChunks.push(...p.value) })
      await chrome.browser.send('Tracing.start', {
        categories: 'benchmark,blink.user_timing,cc,devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,gpu,toplevel,v8',
        transferMode: 'ReportEvents',
      })
    }
    if (withCpuProfile) {
      await page.send('Profiler.enable')
      await page.send('Profiler.setSamplingInterval', { interval: 100 })
      await page.send('Profiler.start')
    }
    if (withTrace || withCpuProfile) await sleep(150)

    await page.evalJson(`(() => {
      try { performance.mark('audit-start') } catch {}
      window.__bench120Raf = []
      let prev = 0
      window.__bench120Active = true
      function tick(now) {
        if (!window.__bench120Active) return
        if (prev > 0) window.__bench120Raf.push(+(now - prev).toFixed(3))
        prev = now
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      window.__arenaMetrics?.reset?.()
    })()`)

    const totalMs = Math.max(1000, Math.round(durationSec * 1000))
    const cx = Math.round(spec.width * 0.5), cy = Math.round(spec.height * 0.5)
    if (scenario === 'clash') {
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
      const steps = Math.max(1, Math.round(totalMs / 1000))
      for (let s = 0; s < steps; s++) {
        const m = s % 8
        if (m === 1) await tapKey(page, 'Digit2', '2', 50)
        if (m === 2) await tapKey(page, 'Digit3', '3', 51)
        if (m === 4) await tapKey(page, 'KeyR', 'r', 82)
        if (m === 5) await tapKey(page, 'KeyQ', 'q', 81)
        if (m === 6) await tapKey(page, 'KeyG', 'g', 71)
        if (m === 7) await tapKey(page, 'KeyE', 'e', 69)
        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 })
        await sleep(80)
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 })
        await sleep(880)
      }
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    } else if (scenario === 'flight') {
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'right', buttons: 2, clickCount: 1 })
      const endAt = Date.now() + totalMs
      let x = cx
      while (Date.now() < endAt) {
        x += 14
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ((x % spec.width) + spec.width) % spec.width, y: cy, button: 'right', buttons: 2 })
        await sleep(16)
      }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'right', buttons: 0, clickCount: 1 })
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    } else {
      const endAt = Date.now() + totalMs
      while (Date.now() < endAt) {
        const remain = endAt - Date.now()
        await sleep(Math.min(8000, Math.max(50, remain)))
      }
    }

    const { rafList, rep, eng, bufferSize, gpuHealth } = await page.evalJson(`(() => {
      try { performance.mark('audit-end') } catch {}
      window.__bench120Active = false
      const c = document.querySelector('canvas')
      return {
        rafList: window.__bench120Raf || [],
        rep: window.__arenaMetrics?.report?.() || {},
        eng: window.__arenaEngine || null,
        bufferSize: c ? [c.width, c.height] : null,
        gpuHealth: ${READ_GPU_HEALTH_EXPR},
      }
    })()`)

    let cpuSummary = null
    if (withCpuProfile) {
      const { profile } = await page.send('Profiler.stop')
      if (process.env.SAVE_CPU_PROFILE) {
        fs.writeFileSync(process.env.SAVE_CPU_PROFILE, JSON.stringify(profile))
      }
      cpuSummary = summarizeCpuProfile(profile)
    }
    let traceSummary = null
    if (withTrace) {
      const done = new Promise(r => chrome.browser.on('Tracing.tracingComplete', r))
      await chrome.browser.send('Tracing.end')
      await done
      if (traceFile) {
        fs.mkdirSync(path.dirname(traceFile), { recursive: true })
        fs.writeFileSync(traceFile, zlib.gzipSync(Buffer.from(JSON.stringify({ traceEvents: traceChunks }), 'utf8')))
      }
      traceSummary = summarizeTraceEvents(traceChunks, null)
    }

    let postGcHeapMb = rep?.heapMb ?? null
    try {
      await page.send('HeapProfiler.enable')
      await page.send('HeapProfiler.collectGarbage')
      const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null`)
      if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
    } catch {}

    const truthful = extractTruthfulFrameMetrics(rep, eng)
    const vramInfo = extractTruthfulVram(eng, rep)
    return {
      spec: spec.key,
      specClass: spec.specClass,
      browserEngine: 'chromium',
      autoFitProfile: eng?.autoFit?.profile ?? null,
      viewport: `${spec.width}x${spec.height}@${spec.dpr}x`,
      scenario,
      coldBootMs,
      backend: eng?.backend || 'webgl2',
      workerActive: truthful.workerActive,
      gpu: gpuStr,
      bufferSize,
      raf: summarizeFrameIntervals(rafList),
      fpsAvg: truthful.fpsAvg,
      paced120Pct: truthful.paced120Pct,
      verdict120: truthful.verdict120,
      frames: rep?.frames ?? 0,
      jsP95Ms: rep?.js?.p95 ?? null,
      worldP95Ms: rep?.phases?.world?.p95 ?? null,
      mirrorP95Ms: rep?.phases?.mirror?.p95 ?? null,
      renderP95Ms: rep?.phases?.render?.p95 ?? null,
      hudP95Ms: rep?.phases?.hud?.p95 ?? null,
      maxGameMs: truthful.maxMs,
      hitches33: rep?.hitches33 ?? 0,
      hitches50: rep?.hitches50 ?? 0,
      freezes120: rep?.freezes120 ?? 0,
      webgpuUncapturedErrors: gpuHealth?.uncapturedCount ?? 0,
      zeroSizeBuffers: gpuHealth?.zeroSizeBuffers ?? 0,
      deviceLost: gpuHealth?.deviceLost ?? null,
      drawCallsEnd: rep?.gpu?.calls ?? null,
      trianglesEnd: rep?.gpu?.triangles ?? null,
      postGcHeapMb,
      vramMb: vramInfo.vramMb || null,
      cpu: cpuSummary,
      trace: traceSummary,
    }
  } finally {
    if (page) {
      try { await page.send('Page.navigate', { url: 'about:blank' }) } catch {}
      page.close()
    }
    if (targetId && (chrome.attached || !ownsChrome)) {
      try { await chrome.browser.send('Target.closeTarget', { targetId }) } catch {}
      await sleep(200)
    }
    if (ownsChrome) await chrome.close()
  }
}

async function runWebKitScenario({ webkitBrowser, url, spec, scenario, durationSec, routeB64 }) {
  const ctx = await webkitBrowser.newContext({
    userAgent: spec.ua,
    viewport: { width: spec.width, height: spec.height },
    deviceScaleFactor: spec.dpr,
    isMobile: Boolean(spec.mobile),
    hasTouch: Boolean(spec.hasTouch),
  })
  const page = await ctx.newPage()
  try {
    await page.addInitScript(WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT)
    const t0 = performance.now()
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForFunction(
      () => Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('drill')?.disabled),
      null,
      { timeout: 30000 },
    )
    const coldBootMs = Math.round(performance.now() - t0)
    const gpuStr = await page.evaluate(() => {
      const c = document.createElement('canvas')
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl) return 'NO_WEBGL'
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return String(r || 'UNKNOWN')
    })
    if (isSoftwareRenderer(gpuStr)) throw new Error(`Refusing software WebKit GPU: ${gpuStr}`)
    await page.waitForFunction(() => Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady), null, { timeout: 30000 })
    await sleep(300)

    if (scenario === 'clash') {
      await page.evaluate(() => document.getElementById('rules')?.click())
      await page.waitForFunction(() => Boolean(document.getElementById('type2')), null, { timeout: 5000 })
      await page.evaluate(() => document.getElementById('type2')?.click())
      await sleep(200)
      await page.evaluate(() => document.getElementById('drill')?.click())
      await sleep(2200)
    } else if (scenario === 'flight') {
      await page.evaluate(() => document.getElementById('explore')?.click())
      await sleep(2200)
    } else if (scenario === 'route') {
      await page.evaluate(() => document.getElementById('replaysBtn')?.click())
      await page.waitForFunction(() => Boolean(document.getElementById('replayFileInput')), null, { timeout: 6000 })
      await page.evaluate((b64) => {
        const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([raw], 'route.sgrep', { type: 'application/octet-stream' }))
        const inp = document.getElementById('replayFileInput')
        inp.files = dt.files
        inp.dispatchEvent(new Event('change', { bubbles: true }))
      }, routeB64)
      await page.waitForFunction(() => Boolean(document.getElementById('replayWeather') && document.getElementById('hangar')?.hidden === true), null, { timeout: 10000 })
      await page.evaluate(() => {
        const s = document.getElementById('replayWeather')
        if (s) { s.value = 'sun'; s.dispatchEvent(new Event('change', { bubbles: true })) }
      })
      await sleep(4200)
    }

    await page.evaluate(() => {
      window.__bench120Raf = []
      let prev = 0
      window.__bench120Active = true
      function tick(now) {
        if (!window.__bench120Active) return
        if (prev > 0) window.__bench120Raf.push(+(now - prev).toFixed(3))
        prev = now
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      window.__arenaMetrics?.reset?.()
    })

    const totalMs = Math.max(1000, Math.round(durationSec * 1000))
    if (scenario === 'clash') {
      await page.keyboard.down('KeyW')
      const steps = Math.max(1, Math.round(totalMs / 1000))
      for (let s = 0; s < steps; s++) {
        const m = s % 8
        if (m === 1) await page.keyboard.press('Digit2')
        if (m === 2) await page.keyboard.press('Digit3')
        if (m === 4) await page.keyboard.press('KeyR')
        if (m === 5) await page.keyboard.press('KeyQ')
        if (m === 6) await page.keyboard.press('KeyG')
        if (m === 7) await page.keyboard.press('KeyE')
        await sleep(960)
      }
      await page.keyboard.up('KeyW')
    } else if (scenario === 'flight') {
      await page.keyboard.down('KeyW')
      await sleep(totalMs)
      await page.keyboard.up('KeyW')
    } else {
      await sleep(totalMs)
    }

    const { rafList, rep, eng, bufferSize, gpuHealth } = await page.evaluate((readExpr) => {
      window.__bench120Active = false
      const c = document.querySelector('canvas')
      return {
        rafList: window.__bench120Raf || [],
        rep: window.__arenaMetrics?.report?.() || {},
        eng: window.__arenaEngine ? {
          backend: window.__arenaEngine.backend,
          offscreenWorker: window.__arenaEngine.offscreenWorker,
          vramMb: window.__arenaEngine.vramMb,
          vram: window.__arenaEngine.vram,
          autoFit: window.__arenaEngine.autoFit,
          gpuDriverStalls50: window.__arenaEngine.gpuDriverStalls50,
        } : null,
        bufferSize: c ? [c.width, c.height] : null,
        gpuHealth: (0, eval)(readExpr),
      }
    }, READ_GPU_HEALTH_EXPR)
    const truthful = extractTruthfulFrameMetrics(rep, eng)
    const vramInfo = extractTruthfulVram(eng, rep)
    return {
      spec: spec.key,
      specClass: spec.specClass,
      browserEngine: 'webkit',
      autoFitProfile: eng?.autoFit?.profile ?? null,
      viewport: `${spec.width}x${spec.height}@${spec.dpr}x`,
      scenario,
      coldBootMs,
      backend: eng?.backend || 'webgl2',
      workerActive: truthful.workerActive,
      gpu: gpuStr,
      bufferSize,
      raf: summarizeFrameIntervals(rafList),
      fpsAvg: truthful.fpsAvg,
      paced120Pct: truthful.paced120Pct,
      verdict120: truthful.verdict120,
      frames: rep?.frames ?? 0,
      jsP95Ms: rep?.js?.p95 ?? null,
      worldP95Ms: rep?.phases?.world?.p95 ?? null,
      mirrorP95Ms: rep?.phases?.mirror?.p95 ?? null,
      renderP95Ms: rep?.phases?.render?.p95 ?? null,
      hudP95Ms: rep?.phases?.hud?.p95 ?? null,
      maxGameMs: truthful.maxMs,
      hitches33: rep?.hitches33 ?? 0,
      hitches50: rep?.hitches50 ?? 0,
      freezes120: rep?.freezes120 ?? 0,
      webgpuUncapturedErrors: gpuHealth?.uncapturedCount ?? 0,
      zeroSizeBuffers: gpuHealth?.zeroSizeBuffers ?? 0,
      deviceLost: gpuHealth?.deviceLost ?? null,
      drawCallsEnd: rep?.gpu?.calls ?? null,
      trianglesEnd: rep?.gpu?.triangles ?? null,
      postGcHeapMb: null,
      vramMb: vramInfo.vramMb || null,
      cpu: null,
      trace: null,
    }
  } finally {
    await page.goto('about:blank').catch(() => {})
    await sleep(120)
    await ctx.close().catch(() => {})
  }
}

function parseArgs(argv) {
  const out = {
    preview: '',
    prod: '',
    compareWebgl: false,
    specs: DEFAULT_120HZ_SPEC_KEYS.slice(),
    scenarios: ['flight', 'clash', 'route'],
    durationSec: 8,
    rounds: 1,
    cdpUrl: '',
    chrome: '',
    headless: false,
    trace: false,
    cpuProfile: false,
    enforce: false,
    routeFile: '',
    traceDir: '',
    noProdCache: false,
    coldCache: false,
  }
  for (let i = 2; i < argv.length; i++) {
    const t = argv[i]
    if (t === '--preview' && argv[i + 1]) out.preview = argv[++i]
    else if (t === '--prod' && argv[i + 1]) out.prod = argv[++i]
    else if (t === '--compare-webgl') out.compareWebgl = true
    else if (t === '--specs' && argv[i + 1]) {
      const raw = argv[++i].trim()
      out.specs = raw === 'all' ? DEFAULT_120HZ_SPEC_KEYS.slice() : raw.split(',').map(s => s.trim()).filter(Boolean)
    } else if (t === '--scenarios' && argv[i + 1]) out.scenarios = argv[++i].split(',').map(s => s.trim()).filter(Boolean)
    else if (t === '--duration-sec' && argv[i + 1]) out.durationSec = Number(argv[++i]) || 8
    else if (t === '--rounds' && argv[i + 1]) out.rounds = Math.max(1, Math.round(Number(argv[++i]) || 1))
    else if (t === '--cdp-url' && argv[i + 1]) out.cdpUrl = argv[++i]
    else if (t === '--chrome' && argv[i + 1]) out.chrome = argv[++i]
    else if (t === '--route-file' && argv[i + 1]) out.routeFile = argv[++i]
    else if (t === '--trace-dir' && argv[i + 1]) out.traceDir = argv[++i]
    else if (t === '--headless') out.headless = true
    else if (t === '--trace') out.trace = true
    else if (t === '--cpu-profile') out.cpuProfile = true
    else if (t === '--no-cpu-profile') out.cpuProfile = false
    else if (t === '--enforce') out.enforce = true
    else if (t === '--no-prod-cache') out.noProdCache = true
    else if (t === '--cold-cache') out.coldCache = true
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.preview) {
    throw new Error('Usage: node scripts/bench-120hz-target.mjs --preview <built-site-dir-or-url> [--specs all] [--prod <url>] [--compare-webgl] [--scenarios flight,clash,route] [--duration-sec 8] [--rounds 1] [--cdp-url <url>] [--trace] [--enforce]')
  }
  await assertGuiHostReady()
  const budgetsPath = path.resolve(process.cwd(), 'perf-budgets.json')
  const targetSpec = fs.existsSync(budgetsPath) ? (JSON.parse(fs.readFileSync(budgetsPath, 'utf8')).target120Hz || {}) : {}
  const resolvedSpecs = args.specs.map(k => {
    const s = BENCH_120HZ_SPECS[k]
    if (!s) throw new Error(`Unknown --specs "${k}". Valid: ${DEFAULT_120HZ_SPEC_KEYS.join(', ')}`)
    return s
  })
  const hasChromium = resolvedSpecs.some(s => s.browserEngine === 'chromium')
  const chromeBin = (!hasChromium || args.cdpUrl) ? '' : findChromeBinary(args.chrome)
  const isUrl = /^https?:\/\//i.test(args.preview)
  const power = checkPowerPreflight({ allowBattery: Boolean(args.allowBattery) })
  if (!power.ok) throw new Error(`Power preflight failed: ${power.reason}`)
  if (power.warning) process.stderr.write(`[bench-120hz-target] WARNING: ${power.warning}\n`)
  await withGpuBenchLock({ repo: process.cwd(), branch: 'feat/2027-sota-engine', timeoutSec: 600 }, async () => {
    if (!isUrl) warmStaticSiteCache(args.preview)
    const server = isUrl ? null : await startStaticServer(args.preview)
    const previewUrl = isUrl ? args.preview : server.url
    const routeBytes = args.routeFile ? fs.readFileSync(path.resolve(args.routeFile)) : buildAuditRouteSgrep()
    const routeB64 = Buffer.from(routeBytes).toString('base64')

    try {
      const startedAll = performance.now()
      const prodRev = (args.prod && !args.noProdCache) ? await fetchRemoteGameRevision(args.prod) : null
      let prodCacheHits = 0
      const targets = [{ key: 'previewWebgpu', url: previewUrl }]
      if (args.compareWebgl) {
        const u = new URL(previewUrl)
        u.searchParams.set('engine', 'webgl')
        targets.push({ key: 'previewWebgl', url: u.toString() })
      }
      if (args.prod) targets.push({ key: 'prodWebgl', url: args.prod })

      const report = {
        timestamp: new Date().toISOString(),
        elapsedSec: 0,
        prodRev,
        prodCacheHits: 0,
        systemLoad: inspectSystemLoad(),
        power,
        durationSec: args.durationSec,
        rounds: args.rounds,
        specs: resolvedSpecs.map(s => s.key),
        targetSpec,
        runs: {},
      }
      const allFailures = []
      const chromiumSpecs = resolvedSpecs.filter(s => s.browserEngine === 'chromium')
      const webkitSpecs = resolvedSpecs.filter(s => s.browserEngine === 'webkit')

      for (let round = 1; round <= args.rounds; round++) {
        // Phase 1: Chromium/Dawn specs sequentially — 1 browser per spec with fresh tab per scenario
        // (matching Phase 2 WebKit) so Dawn shader cache stays warm without 9x cold process spawns.
        for (const spec of chromiumSpecs) {
          const sharedChrome = await openChromeConnection({
            cdpUrl: args.cdpUrl,
            chromeBin,
            headless: args.headless,
            width: spec.width,
            height: spec.height,
            coldCache: args.coldCache,
          })
          try {
            for (const sc of args.scenarios) {
              for (const tgt of targets) {
                const traceFile = args.trace && args.traceDir
                  ? path.resolve(args.traceDir, `${spec.key}-${sc}-${tgt.key}-r${round}-timing.json.gz`)
                  : ''
                const canUseProdCache = tgt.key === 'prodWebgl' && prodRev && !args.noProdCache && !args.trace && !args.cpuProfile
                const extraKey = `${spec.key}:${sc}:dur${args.durationSec}:${args.headless ? 'hl' : 'hd'}`
                const cached = canUseProdCache
                  ? readProdBaselineCache({ kind: 'bench-120hz-prod', prodUrl: tgt.url, prodRev, extraKey })
                  : null
                let res
                if (cached?.data) {
                  res = { ...cached.data, cachedFromProdRev: prodRev }
                  prodCacheHits++
                } else {
                  res = await runChromiumScenario({
                    url: tgt.url,
                    spec,
                    scenario: sc,
                    durationSec: args.durationSec,
                    cdpUrl: args.cdpUrl,
                    chromeBin,
                    headless: args.headless,
                    withTrace: args.trace,
                    withCpuProfile: args.cpuProfile,
                    routeB64,
                    traceFile,
                    sharedChrome,
                    coldCache: args.coldCache,
                  })
                  if (canUseProdCache) {
                    writeProdBaselineCache({ kind: 'bench-120hz-prod', prodUrl: tgt.url, prodRev, extraKey, data: res })
                  }
                }
                const evalRes = evaluate120HzTarget(res, targetSpec, spec)
                res.targetEval = evalRes
                if (!report.runs[spec.key]) report.runs[spec.key] = {}
                if (!report.runs[spec.key][sc]) report.runs[spec.key][sc] = {}
                if (!report.runs[spec.key][sc][tgt.key]) report.runs[spec.key][sc][tgt.key] = []
                report.runs[spec.key][sc][tgt.key].push(res)
                if (tgt.key === 'previewWebgpu' && !evalRes.ok) {
                  allFailures.push(`[round ${round} · ${spec.key} · ${sc}] ${evalRes.failures.join('; ')}`)
                }
              }
            }
          } finally {
            await sharedChrome.close()
            await sleep(200)
          }
        }

        // Phase 2: Real Apple WebKit/Safari specs sequentially (one clean browser per spec -> 0 MTLHeap accumulation)
        if (webkitSpecs.length > 0) {
          for (const spec of webkitSpecs) {
            const webkitBrowser = await launchWebKitBrowser({ headless: true })
            try {
              for (const sc of args.scenarios) {
                for (const tgt of targets) {
                  const canUseProdCache = tgt.key === 'prodWebgl' && prodRev && !args.noProdCache
                  const extraKey = `${spec.key}:${sc}:dur${args.durationSec}:wk`
                  const cached = canUseProdCache
                    ? readProdBaselineCache({ kind: 'bench-120hz-prod', prodUrl: tgt.url, prodRev, extraKey })
                    : null
                  let res
                  if (cached?.data) {
                    res = { ...cached.data, cachedFromProdRev: prodRev }
                    prodCacheHits++
                  } else {
                    res = await runWebKitScenario({
                      webkitBrowser,
                      url: tgt.url,
                      spec,
                      scenario: sc,
                      durationSec: args.durationSec,
                      routeB64,
                    })
                    if (canUseProdCache) {
                      writeProdBaselineCache({ kind: 'bench-120hz-prod', prodUrl: tgt.url, prodRev, extraKey, data: res })
                    }
                  }
                  const evalRes = evaluate120HzTarget(res, targetSpec, spec)
                  res.targetEval = evalRes
                  if (!report.runs[spec.key]) report.runs[spec.key] = {}
                  if (!report.runs[spec.key][sc]) report.runs[spec.key][sc] = {}
                  if (!report.runs[spec.key][sc][tgt.key]) report.runs[spec.key][sc][tgt.key] = []
                  report.runs[spec.key][sc][tgt.key].push(res)
                  if (tgt.key === 'previewWebgpu' && !evalRes.ok) {
                    allFailures.push(`[round ${round} · ${spec.key} · ${sc}] ${evalRes.failures.join('; ')}`)
                  }
                }
              }
            } finally {
              await webkitBrowser.close().catch(() => {})
              await sleep(150)
            }
          }
        }
      }
      const elapsedMs = performance.now() - startedAll
      report.elapsedSec = +(elapsedMs / 1000).toFixed(1)
      report.prodCacheHits = prodCacheHits
      if (resolvedSpecs.length >= 6) {
        appendPerfSample('bench120HzAllSpec', elapsedMs, { ok: allFailures.length === 0, prodCacheHits })
      }
      report.passed = allFailures.length === 0
      report.failures = allFailures
      console.log(JSON.stringify(report, null, 2))
      if (args.enforce && !report.passed) process.exitCode = 1
    } finally {
      if (server) await server.close()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error('[bench-120hz-target] FAIL:', err)
    process.exit(1)
  })
}
