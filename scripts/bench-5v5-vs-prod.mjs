#!/usr/bin/env node
/**
 * Apples-to-Apples 5v5 Kowloon Clash Stress Benchmark: Prod v1.31 vs Preview WebGPU
 * (`npm run bench:5v5 -- --preview <built-site-dir-or-url> [--prod https://sd-gundam-studio.tomtang3.ai/play]`)
 *
 * Runs active 5v5 Kowloon Clash combat (10 full 3D skeletal Gundams fighting with beams,
 * DRAGOONs, Wings of Light, shields, and destruction — NEVER idle load/fly!) on real
 * Apple Silicon Metal GPU across:
 *   1. Desktop 1440p (2560x1440 @ 1x)
 *   2. iPhone 3x DPR Portrait (402x874 @ 3x)
 *   3. iPhone 3x DPR Landscape (874x402 @ 3x)
 *   4. Mobile 4x CPU Throttle (844x390 @ 2x, 4x CPU slowdown)
 *
 * Reports truthful presented render-frame intervals (`workerFps` / `workerP95Ms` / `workerMaxMs`
 * when an Offscreen Render Worker is active — NEVER idle Main-Thread rAF), `gpuDriverStalls50`,
 * cold boot, hitches, JS/sim/render/HUD P95, draw calls/triangles, post-GC JS heap, complete
 * VRAM breakdown (`surveyAtlas` + `RenderTargets` + `KTX2` + `DataTextures`), and exact `%` deltas.
 * Zero screenshots are taken during timing windows so GPU readback never pollutes p95/maxMs.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  extractTruthfulFrameMetrics,
  extractTruthfulVram,
  isSoftwareRenderer,
} from './perf-gate.mjs'
import {
  READ_GPU_HEALTH_EXPR,
  USER_AGENTS,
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

const IPHONE_UA = USER_AGENTS.iphoneSafari
const sleep = ms => new Promise(r => setTimeout(r, ms))

export const BENCH_PROFILES = Object.freeze({
  desktopMac2x: {
    key: 'desktopMac2x',
    specClass: 'laptop',
    browserEngine: 'chromium',
    title: 'Laptop MacBook Pro Chrome 2x (1728x1028 @ 2x)',
    width: 1728,
    height: 1028,
    dpr: 2,
    mobile: false,
    cpuRate: 1,
    ua: USER_AGENTS.macosChrome,
    platform: 'MacIntel',
    orientation: null,
  },
  desktop1440p: {
    key: 'desktop1440p',
    specClass: 'desktop',
    browserEngine: 'chromium',
    title: 'Desktop 1440p Chrome (2560x1440 @ 1x)',
    width: 2560,
    height: 1440,
    dpr: 1,
    mobile: false,
    cpuRate: 1,
    ua: USER_AGENTS.macosChrome,
    platform: 'MacIntel',
    orientation: null,
  },
  laptopSafari2x: {
    key: 'laptopSafari2x',
    specClass: 'laptop',
    browserEngine: 'webkit',
    title: 'Laptop MacBook Retina Safari WebKit (1512x982 @ 2x)',
    width: 1512,
    height: 982,
    dpr: 2,
    mobile: false,
    cpuRate: 1,
    ua: USER_AGENTS.macosSafari,
    platform: 'MacIntel',
    orientation: null,
  },
  iphonePortrait3x: {
    key: 'iphonePortrait3x',
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    title: 'iPhone 3x Portrait Safari WebKit (402x874 @ 3x)',
    width: 402,
    height: 874,
    dpr: 3,
    mobile: true,
    cpuRate: 1,
    ua: IPHONE_UA,
    platform: 'iPhone',
    orientation: { type: 'portraitPrimary', angle: 0 },
  },
  iphoneLandscape3x: {
    key: 'iphoneLandscape3x',
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    title: 'iPhone 3x Landscape Safari WebKit (874x402 @ 3x)',
    width: 874,
    height: 402,
    dpr: 3,
    mobile: true,
    cpuRate: 1,
    ua: IPHONE_UA,
    platform: 'iPhone',
    orientation: { type: 'landscapePrimary', angle: 90 },
  },
  iphoneChrome3x: {
    key: 'iphoneChrome3x',
    specClass: 'mobile-chrome',
    browserEngine: 'webkit',
    title: 'iPhone 3x Landscape Chrome CriOS WebKit (844x390 @ 3x)',
    width: 844,
    height: 390,
    dpr: 3,
    mobile: true,
    cpuRate: 1,
    ua: USER_AGENTS.iphoneChrome,
    platform: 'iPhone',
    orientation: { type: 'landscapePrimary', angle: 90 },
  },
  androidChrome120: {
    key: 'androidChrome120',
    specClass: 'mobile-chrome',
    browserEngine: 'chromium',
    title: 'Android Chrome 120Hz (915x412 @ 2.625x)',
    width: 915,
    height: 412,
    dpr: 2.625,
    mobile: true,
    cpuRate: 1,
    ua: USER_AGENTS.androidChrome,
    platform: 'Linux armv81',
    orientation: { type: 'landscapePrimary', angle: 90 },
  },
  mobile4x: {
    key: 'mobile4x',
    specClass: 'mobile-chrome',
    browserEngine: 'chromium',
    title: 'Android Mobile Chrome 4x CPU (915x412 @ 2.625x, 4x CPU)',
    width: 915,
    height: 412,
    dpr: 2.625,
    mobile: true,
    cpuRate: 4,
    ua: USER_AGENTS.androidChrome,
    platform: 'Linux armv81',
    orientation: { type: 'landscapePrimary', angle: 90 },
  },
})

const DEFAULT_PROFILE_KEYS = [
  'desktop1440p',
  'desktopMac2x',
  'laptopSafari2x',
  'iphonePortrait3x',
  'iphoneLandscape3x',
  'iphoneChrome3x',
  'androidChrome120',
  'mobile4x',
]

function parseArgs(argv) {
  const out = {
    preview: '',
    prod: 'https://sd-gundam-studio.tomtang3.ai/play',
    profiles: DEFAULT_PROFILE_KEYS.slice(),
    allowSoftware: false,
    chrome: '',
    cdpUrl: '',
    noProdCache: false,
    coldCache: false,
  }
  for (let i = 2; i < argv.length; i++) {
    const tok = argv[i]
    if (tok === '--preview' && argv[i + 1]) out.preview = argv[++i]
    else if (tok === '--prod' && argv[i + 1]) out.prod = argv[++i]
    else if (tok === '--profiles' && argv[i + 1]) {
      out.profiles = argv[++i].split(',').map(s => s.trim()).filter(Boolean)
    } else if (tok === '--chrome' && argv[i + 1]) out.chrome = argv[++i]
    else if (tok === '--cdp-url' && argv[i + 1]) out.cdpUrl = argv[++i]
    else if (tok === '--allow-software') out.allowSoftware = true
    else if (tok === '--no-prod-cache') out.noProdCache = true
    else if (tok === '--cold-cache') out.coldCache = true
  }
  return out
}

function findChromeBinary(override = '') {
  const candidates = [
    override,
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('Could not locate Chrome binary. Pass --chrome <path> or set CHROME_BIN.')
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
    const ext = path.extname(filePath).toLowerCase()
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    fs.createReadStream(filePath).pipe(res)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/play`,
        close: () => {
          server.closeAllConnections?.()
          return new Promise(d => server.close(d))
        },
      })
    })
  })
}

class CdpClient {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.ws = null; this.nextId = 1; this.pending = new Map() }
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
        }
      })
    })
  }
  send(method, params = {}, timeoutMs = 25000) {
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

async function launchIsolatedChrome(chromeBin, width, height, { coldCache = false } = {}) {
  const persistentCache = !coldCache
  const userDataDir = persistentCache
    ? resolvePersistentCacheDir('sdg-chrome-shader-cache')
    : fs.mkdtempSync(path.join(os.tmpdir(), 'bench-5v5-iso-'))
  const child = spawn(chromeBin, buildChromiumMetalArgs({
    headless: true,
    width: Math.min(width, 2560),
    height: Math.min(height, 1440),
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
    port: Number(new URL(wsUrl).port),
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await sleep(250)
      if (!persistentCache) fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

async function tapKey(page, code, key, vk, holdMs = 45) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}

async function clickMouse(page, x, y, button = 'left', holdMs = 65) {
  const buttons = button === 'right' ? 2 : 1
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons, clickCount: 1 })
  await sleep(holdMs)
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 })
}

async function waitCond(page, expr, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (await page.evalJson(expr)) return true
    await sleep(100)
  }
  return false
}

export function pctDelta(base, cur) {
  if (!Number.isFinite(base) || !Number.isFinite(cur) || base === 0) return 'n/a'
  const d = ((cur - base) / base) * 100
  return `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`
}

export function computeProfileDeltas(prod, preview) {
  return {
    coldBootMs: pctDelta(prod?.coldBootMs, preview?.coldBootMs),
    fpsAvg: pctDelta(prod?.fpsAvg, preview?.fpsAvg),
    paced120PctDiff: (Number.isFinite(prod?.paced120Pct) && Number.isFinite(preview?.paced120Pct))
      ? +(preview.paced120Pct - prod.paced120Pct).toFixed(2)
      : null,
    frameP95Ms: pctDelta(prod?.frameP95Ms, preview?.frameP95Ms),
    maxMs: pctDelta(prod?.maxMs, preview?.maxMs),
    jsP95Ms: pctDelta(prod?.jsP95Ms, preview?.jsP95Ms),
    simP95Ms: pctDelta(prod?.simP95Ms, preview?.simP95Ms),
    renderP95Ms: pctDelta(prod?.renderP95Ms, preview?.renderP95Ms),
    hudP95Ms: pctDelta(prod?.hudP95Ms, preview?.hudP95Ms),
    drawCallsWol: pctDelta(prod?.drawCallsWol, preview?.drawCallsWol),
    trianglesWol: pctDelta(prod?.trianglesWol, preview?.trianglesWol),
    heapMb: pctDelta(prod?.heapMb, preview?.heapMb),
    postGcHeapMb: pctDelta(prod?.postGcHeapMb, preview?.postGcHeapMb),
    vramMb: pctDelta(prod?.vramMb, preview?.vramMb),
    hitches33Diff: (preview?.hitches33 ?? 0) - (prod?.hitches33 ?? 0),
    hitches50Diff: (preview?.hitches50 ?? 0) - (prod?.hitches50 ?? 0),
    freezes120Diff: (preview?.freezes120 ?? 0) - (prod?.freezes120 ?? 0),
    gpuDriverStalls50Diff: (preview?.gpuDriverStalls50 ?? 0) - (prod?.gpuDriverStalls50 ?? 0),
  }
}

async function attachExistingChrome(cdpUrl) {
  let wsUrl = cdpUrl
  if (/^https?:\/\//i.test(cdpUrl)) {
    const base = cdpUrl.replace(/\/+$/, '')
    const meta = await (await fetch(`${base}/json/version`)).json()
    wsUrl = meta.webSocketDebuggerUrl
  }
  const browser = new CdpClient(wsUrl)
  await browser.connect()
  const u = new URL(wsUrl)
  return {
    browser,
    host: u.hostname,
    port: Number(u.port),
    attached: true,
    async close() {
      browser.close()
    },
  }
}

async function measure5v5Run(url, profile, { label, chromeBin, cdpUrl = '', allowSoftware = false, sharedChrome = null, coldCache = false }) {
  const ownsChrome = !sharedChrome
  const chrome = sharedChrome || (cdpUrl
    ? await attachExistingChrome(cdpUrl)
    : await launchIsolatedChrome(chromeBin, profile.width, profile.height, { coldCache }))
  let targetId = null
  let page = null
  try {
    const created = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
    targetId = created.targetId
    const pageHost = chrome.host || '127.0.0.1'
    page = new CdpClient(`ws://${pageHost}:${chrome.port}/devtools/page/${targetId}`)
    await page.connect()
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT })
    if (profile.ua) {
      await page.send('Emulation.setUserAgentOverride', {
        userAgent: profile.ua,
        ...(profile.platform ? { platform: profile.platform } : { platform: 'iPhone' }),
      })
    }
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: profile.width,
      height: profile.height,
      deviceScaleFactor: profile.dpr,
      mobile: profile.mobile,
      ...(profile.orientation ? { screenOrientation: profile.orientation } : {}),
    })
    if (profile.mobile) {
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    }
    if (profile.cpuRate > 1) {
      await page.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate })
    }

    const t0 = performance.now()
    await page.send('Page.navigate', { url })
    const ok = await waitCond(
      page,
      `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('rules')?.disabled)`,
      35000,
    )
    const coldBootMs = Math.round(performance.now() - t0)
    if (!ok) throw new Error(`${label}: boot timeout`)

    const renderer = await page.evalJson(`(() => {
      const c = document.createElement('canvas')
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl) return 'NO_WEBGL'
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return String(r || 'UNKNOWN')
    })()`)
    if (!allowSoftware && isSoftwareRenderer(renderer)) {
      throw new Error(`${label}: refusing software GPU "${renderer}"`)
    }

    // Keep coldBootMs strictly measured at Hangar ready, then let fresh --user-data-dir
    // Metal cache finish Hangar async WebGPU pipeline warmup before 5v5 Clash entry.
    await waitCond(page, `Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady)`, 35000)
    await sleep(profile.mobile ? 1000 : 750)

    // Enter 5v5 Kowloon Clash (#rules -> #type2 -> #drill)
    await page.evalJson(`document.getElementById('rules').click()`)
    await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
    await page.evalJson(`document.getElementById('type2').click()`)
    await sleep(250)
    await page.evalJson(`window.__arenaMetrics?.reset?.()`)
    await page.evalJson(`document.getElementById('drill').click()`)
    await sleep(1800)
    const entryRep = await page.evalJson(`window.__arenaMetrics?.report?.()`)
    const entryFreezes120 = entryRep?.freezes120 ?? 0
    const entryMaxMs = entryRep?.maxMs ?? 0

    // Reset metrics after initial entry and run 8s intense 5v5 Kowloon Clash combat
    await page.evalJson(`window.__arenaMetrics?.reset?.()`)
    const cx = Math.round(profile.width * 0.5)
    const cy = Math.round(profile.height * 0.5)
    let wolRep = null
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    for (let step = 0; step < 8; step++) {
      if (step === 1) await tapKey(page, 'Digit2', '2', 50)
      if (step === 2) await tapKey(page, 'Digit3', '3', 51)
      if (step === 4) await tapKey(page, 'KeyR', 'r', 82)
      if (step === 5) {
        await tapKey(page, 'KeyQ', 'q', 81)
        await sleep(350)
        wolRep = await page.evalJson(`window.__arenaMetrics?.report?.()`)
      }
      if (step === 6) await tapKey(page, 'KeyG', 'g', 71)
      if (step === 7) await tapKey(page, 'KeyE', 'e', 69)
      await clickMouse(page, cx, cy, 'left', 90)
      await sleep(step === 5 ? 530 : 880)
    }
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    await sleep(300)

    const { rep, eng, liveHeapMb, gpuHealth } = await page.evalJson(`(() => ({
      rep: window.__arenaMetrics?.report?.() || {},
      eng: window.__arenaEngine || null,
      liveHeapMb: performance?.memory?.usedJSHeapSize ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      gpuHealth: ${READ_GPU_HEALTH_EXPR},
    }))()`)

    // Trigger GC strictly AFTER timed window completes to measure retained JS heap.
    let postGcHeapMb = liveHeapMb ?? rep?.heapMb ?? null
    try {
      await page.send('HeapProfiler.enable')
      await page.send('HeapProfiler.collectGarbage')
      const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null`)
      if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
    } catch {}

    const truthful = extractTruthfulFrameMetrics(rep, eng)
    const vramInfo = extractTruthfulVram(eng, rep)
    const wolCalls = wolRep?.gpu?.calls ?? rep?.gpu?.calls ?? null
    const wolTris = wolRep?.gpu?.triangles ?? rep?.gpu?.triangles ?? null

    return {
      label,
      profile: profile.key,
      specClass: profile.specClass || null,
      browserEngine: 'chromium',
      viewport: `${profile.width}x${profile.height}@${profile.dpr}x`,
      cpuRate: profile.cpuRate,
      renderer,
      backend: eng?.backend || 'webgl2',
      autoFitProfile: eng?.autoFit?.profile ?? null,
      quality: eng?.quality ?? null,
      workerActive: truthful.workerActive,
      coldBootMs,
      entryFreezes120,
      entryMaxMs,
      frames: rep?.frames ?? 0,
      fpsAvg: truthful.fpsAvg,
      paced120Pct: truthful.paced120Pct,
      over12Frames: truthful.over12Frames,
      verdict120: truthful.verdict120,
      frameP95Ms: truthful.frameP95Ms,
      maxMs: truthful.maxMs,
      workerFps: truthful.workerFps,
      workerP95Ms: truthful.workerP95Ms,
      workerMaxMs: truthful.workerMaxMs,
      mainThreadFpsAvg: truthful.mainThreadFpsAvg,
      mainThreadP95Ms: truthful.mainThreadP95Ms,
      mainThreadMaxMs: truthful.mainThreadMaxMs,
      hitches33: rep?.hitches33 ?? 0,
      hitches50: rep?.hitches50 ?? 0,
      freezes120: rep?.freezes120 ?? 0,
      gpuDriverStalls50: truthful.gpuDriverStalls50,
      webgpuUncapturedErrors: gpuHealth?.uncapturedCount ?? 0,
      zeroSizeBuffers: gpuHealth?.zeroSizeBuffers ?? 0,
      deviceLost: gpuHealth?.deviceLost ?? null,
      jsP95Ms: rep?.js?.p95 ?? null,
      simP95Ms: rep?.phases?.sim?.p95 ?? null,
      renderP95Ms: rep?.phases?.render?.p95 ?? null,
      hudP95Ms: rep?.phases?.hud?.p95 ?? null,
      drawCallsWol: wolCalls,
      trianglesWol: wolTris,
      drawCallsEnd: rep?.gpu?.calls ?? null,
      trianglesEnd: rep?.gpu?.triangles ?? null,
      textures: rep?.gpu?.textures ?? null,
      heapMb: liveHeapMb ?? rep?.heapMb ?? null,
      postGcHeapMb,
      vramMb: vramInfo.vramMb || null,
      vramBreakdown: vramInfo.vramBreakdown,
      verdict: rep?.verdict ?? 'unknown',
      worst: (rep?.worst || []).slice(0, 3),
    }
  } finally {
    if (page) {
      try { await page.send('Page.navigate', { url: 'about:blank' }) } catch {}
      page.close()
    }
    if (targetId && (chrome.attached || !ownsChrome)) {
      try { await chrome.browser.send('Target.closeTarget', { targetId }) } catch {}
      await sleep(250)
    }
    if (ownsChrome) await chrome.close()
  }
}

async function measure5v5WebKitRun(url, profile, { label, webkitBrowser, allowSoftware = false }) {
  const ctx = await webkitBrowser.newContext({
    userAgent: profile.ua,
    viewport: { width: profile.width, height: profile.height },
    deviceScaleFactor: profile.dpr,
    isMobile: Boolean(profile.mobile),
    hasTouch: Boolean(profile.mobile),
  })
  const page = await ctx.newPage()
  try {
    await page.addInitScript(WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT)
    const t0 = performance.now()
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 })
    await page.waitForFunction(
      () => Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('rules')?.disabled),
      null,
      { timeout: 35000 },
    )
    const coldBootMs = Math.round(performance.now() - t0)
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas')
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl) return 'NO_WEBGL'
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return String(r || 'UNKNOWN')
    })
    if (!allowSoftware && isSoftwareRenderer(renderer)) {
      throw new Error(`${label}: refusing software WebKit GPU "${renderer}"`)
    }
    await page.waitForFunction(() => Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady), null, { timeout: 35000 })
    await sleep(profile.mobile ? 900 : 700)

    await page.evaluate(() => document.getElementById('rules')?.click())
    await page.waitForFunction(() => Boolean(document.getElementById('type2')), null, { timeout: 5000 })
    await page.evaluate(() => document.getElementById('type2')?.click())
    await sleep(250)
    await page.evaluate(() => {
      window.__arenaMetrics?.reset?.()
      document.getElementById('drill')?.click()
    })
    await sleep(1800)
    const entryRep = await page.evaluate(() => window.__arenaMetrics?.report?.())
    const entryFreezes120 = entryRep?.freezes120 ?? 0
    const entryMaxMs = entryRep?.maxMs ?? 0

    await page.evaluate(() => window.__arenaMetrics?.reset?.())
    let wolRep = null
    await page.keyboard.down('KeyW')
    for (let step = 0; step < 8; step++) {
      if (step === 1) await page.keyboard.press('Digit2')
      if (step === 2) await page.keyboard.press('Digit3')
      if (step === 4) await page.keyboard.press('KeyR')
      if (step === 5) {
        await page.keyboard.press('KeyQ')
        await sleep(350)
        wolRep = await page.evaluate(() => window.__arenaMetrics?.report?.())
      }
      if (step === 6) await page.keyboard.press('KeyG')
      if (step === 7) await page.keyboard.press('KeyE')
      await sleep(step === 5 ? 620 : 970)
    }
    await page.keyboard.up('KeyW')
    await sleep(300)

    const { rep, eng, gpuHealth } = await page.evaluate((readExpr) => ({
      rep: window.__arenaMetrics?.report?.() || {},
      eng: window.__arenaEngine ? {
        backend: window.__arenaEngine.backend,
        offscreenWorker: window.__arenaEngine.offscreenWorker,
        quality: window.__arenaEngine.quality,
        vramMb: window.__arenaEngine.vramMb,
        vram: window.__arenaEngine.vram,
        autoFit: window.__arenaEngine.autoFit,
        gpuDriverStalls50: window.__arenaEngine.gpuDriverStalls50,
      } : null,
      gpuHealth: (0, eval)(readExpr),
    }), READ_GPU_HEALTH_EXPR)
    const truthful = extractTruthfulFrameMetrics(rep, eng)
    const vramInfo = extractTruthfulVram(eng, rep)
    return {
      label,
      profile: profile.key,
      specClass: profile.specClass || null,
      browserEngine: 'webkit',
      viewport: `${profile.width}x${profile.height}@${profile.dpr}x`,
      cpuRate: profile.cpuRate,
      renderer,
      backend: eng?.backend || 'webgl2',
      autoFitProfile: eng?.autoFit?.profile ?? null,
      quality: eng?.quality ?? null,
      workerActive: truthful.workerActive,
      coldBootMs,
      entryFreezes120,
      entryMaxMs,
      frames: rep?.frames ?? 0,
      fpsAvg: truthful.fpsAvg,
      paced120Pct: truthful.paced120Pct,
      over12Frames: truthful.over12Frames,
      verdict120: truthful.verdict120,
      frameP95Ms: truthful.frameP95Ms,
      maxMs: truthful.maxMs,
      workerFps: truthful.workerFps,
      workerP95Ms: truthful.workerP95Ms,
      workerMaxMs: truthful.workerMaxMs,
      mainThreadFpsAvg: truthful.mainThreadFpsAvg,
      mainThreadP95Ms: truthful.mainThreadP95Ms,
      mainThreadMaxMs: truthful.mainThreadMaxMs,
      hitches33: rep?.hitches33 ?? 0,
      hitches50: rep?.hitches50 ?? 0,
      freezes120: rep?.freezes120 ?? 0,
      gpuDriverStalls50: truthful.gpuDriverStalls50,
      webgpuUncapturedErrors: gpuHealth?.uncapturedCount ?? 0,
      zeroSizeBuffers: gpuHealth?.zeroSizeBuffers ?? 0,
      deviceLost: gpuHealth?.deviceLost ?? null,
      jsP95Ms: rep?.js?.p95 ?? null,
      simP95Ms: rep?.phases?.sim?.p95 ?? null,
      renderP95Ms: rep?.phases?.render?.p95 ?? null,
      hudP95Ms: rep?.phases?.hud?.p95 ?? null,
      drawCallsWol: wolRep?.gpu?.calls ?? rep?.gpu?.calls ?? null,
      trianglesWol: wolRep?.gpu?.triangles ?? rep?.gpu?.triangles ?? null,
      drawCallsEnd: rep?.gpu?.calls ?? null,
      trianglesEnd: rep?.gpu?.triangles ?? null,
      textures: rep?.gpu?.textures ?? null,
      heapMb: null,
      postGcHeapMb: null,
      vramMb: vramInfo.vramMb || null,
      vramBreakdown: vramInfo.vramBreakdown,
      verdict: rep?.verdict ?? 'unknown',
      worst: (rep?.worst || []).slice(0, 3),
    }
  } finally {
    try { await page.goto('about:blank') } catch {}
    await ctx.close().catch(() => {})
    await sleep(350)
  }
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.preview) {
    throw new Error('Usage: node scripts/bench-5v5-vs-prod.mjs --preview <built-site-dir-or-url> [--prod <prod-play-url>] [--profiles desktop1440p,desktopMac2x,laptopSafari2x,iphonePortrait3x,iphoneLandscape3x,iphoneChrome3x,androidChrome120,mobile4x]')
  }
  await assertGuiHostReady()
  const resolvedProfiles = args.profiles.map(key => {
    const p = BENCH_PROFILES[key]
    if (!p) throw new Error(`Unknown benchmark profile "${key}". Valid: ${Object.keys(BENCH_PROFILES).join(', ')}`)
    return p
  })
  const hasChromium = resolvedProfiles.some(p => p.browserEngine !== 'webkit')
  const chromeBin = (!hasChromium || args.cdpUrl) ? '' : findChromeBinary(args.chrome)
  const isUrl = /^https?:\/\//i.test(args.preview)
  const power = checkPowerPreflight({ allowBattery: Boolean(args.allowBattery) })
  if (!power.ok) throw new Error(`Power preflight failed: ${power.reason}`)
  if (power.warning) process.stderr.write(`[bench-5v5-vs-prod] WARNING: ${power.warning}\n`)
  await withGpuBenchLock({ repo: process.cwd(), branch: 'feat/2027-sota-engine', timeoutSec: 600 }, async () => {
    if (!isUrl) warmStaticSiteCache(args.preview)
    const server = isUrl ? null : await startStaticServer(args.preview)
    const previewUrl = isUrl ? args.preview : server.url

    try {
      const startedAll = performance.now()
      const prodRev = args.noProdCache ? null : await fetchRemoteGameRevision(args.prod)
      const results = {}
      let prodCacheHits = 0
      // Phase 1: Chromium profiles sequentially (1 shared Chrome browser -> warm Dawn cache, 0 GPU contention)
      const chromiumProfiles = resolvedProfiles.filter(p => p.browserEngine !== 'webkit')
      if (chromiumProfiles.length > 0) {
        const sharedChrome = args.cdpUrl
          ? await attachExistingChrome(args.cdpUrl)
          : await launchIsolatedChrome(chromeBin, 2560, 1440, { coldCache: args.coldCache })
        try {
          for (const profile of chromiumProfiles) {
            const cachedProd = (!args.noProdCache && prodRev)
              ? readProdBaselineCache({ kind: 'bench-5v5-prod', prodUrl: args.prod, prodRev, extraKey: profile.key })
              : null
            let prod
            if (cachedProd?.data) {
              prod = { ...cachedProd.data, cachedFromProdRev: prodRev }
              prodCacheHits++
            } else {
              prod = await measure5v5Run(args.prod, profile, {
                label: `Prod (${profile.title})`,
                chromeBin,
                cdpUrl: args.cdpUrl,
                allowSoftware: args.allowSoftware,
                sharedChrome,
                coldCache: args.coldCache,
              })
              if (!args.noProdCache && prodRev) {
                writeProdBaselineCache({ kind: 'bench-5v5-prod', prodUrl: args.prod, prodRev, extraKey: profile.key, data: prod })
              }
            }
            const preview = await measure5v5Run(previewUrl, profile, {
              label: `Preview WebGPU (${profile.title})`,
              chromeBin,
              cdpUrl: args.cdpUrl,
              allowSoftware: args.allowSoftware,
              sharedChrome,
              coldCache: args.coldCache,
            })
            results[profile.key] = {
              profile: profile.title,
              specClass: profile.specClass,
              browserEngine: 'chromium',
              prod,
              preview,
              deltas: computeProfileDeltas(prod, preview),
            }
          }
        } finally {
          await sharedChrome.close()
          await sleep(350)
        }
      }
      // Phase 2: Real Apple WebKit profiles sequentially — launch a fresh WebKit GPUProcess per
      // profile so ~300MB contexts never pile up in WebKit.GPU.
      const webkitProfiles = resolvedProfiles.filter(p => p.browserEngine === 'webkit')
      for (const profile of webkitProfiles) {
        const cachedProd = (!args.noProdCache && prodRev)
          ? readProdBaselineCache({ kind: 'bench-5v5-prod', prodUrl: args.prod, prodRev, extraKey: profile.key })
          : null
        const webkitBrowser = await launchWebKitBrowser({ headless: true })
        try {
          let prod
          if (cachedProd?.data) {
            prod = { ...cachedProd.data, cachedFromProdRev: prodRev }
            prodCacheHits++
          } else {
            prod = await measure5v5WebKitRun(args.prod, profile, {
              label: `Prod (${profile.title})`,
              webkitBrowser,
              allowSoftware: args.allowSoftware,
            })
            if (!args.noProdCache && prodRev) {
              writeProdBaselineCache({ kind: 'bench-5v5-prod', prodUrl: args.prod, prodRev, extraKey: profile.key, data: prod })
            }
          }
          const preview = await measure5v5WebKitRun(previewUrl, profile, {
            label: `Preview WebGPU (${profile.title})`,
            webkitBrowser,
            allowSoftware: args.allowSoftware,
          })
          results[profile.key] = {
            profile: profile.title,
            specClass: profile.specClass,
            browserEngine: 'webkit',
            prod,
            preview,
            deltas: computeProfileDeltas(prod, preview),
          }
        } finally {
          await webkitBrowser.close().catch(() => {})
          await sleep(200)
        }
      }
      const elapsedMs = performance.now() - startedAll
      const gpuErrors = []
      for (const [k, r] of Object.entries(results)) {
        const pv = r?.preview
        if (!pv) continue
        if ((pv.webgpuUncapturedErrors ?? 0) > 0) gpuErrors.push(`${k}: ${pv.webgpuUncapturedErrors} WebGPU uncaptured error(s)`)
        if ((pv.zeroSizeBuffers ?? 0) > 0) gpuErrors.push(`${k}: ${pv.zeroSizeBuffers} zero-size GPUBuffer(s)`)
        if (pv.deviceLost) gpuErrors.push(`${k}: WebGPU device lost (${pv.deviceLost})`)
      }
      appendPerfSample('bench5v5CachedProd', elapsedMs, { profiles: resolvedProfiles.length, prodCacheHits, prodRev, gpuErrors: gpuErrors.length })
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        elapsedSec: +(elapsedMs / 1000).toFixed(1),
        prodRev,
        prodCacheHits,
        systemLoad: inspectSystemLoad(),
        power,
        prodUrl: args.prod,
        previewUrl,
        passed: gpuErrors.length === 0,
        gpuErrors,
        profiles: results,
      }, null, 2))
      if (gpuErrors.length > 0) process.exitCode = 1
    } finally {
      if (server) await server.close()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error('[bench-5v5-vs-prod] FAIL:', err)
    process.exit(1)
  })
}
