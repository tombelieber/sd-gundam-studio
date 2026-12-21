#!/usr/bin/env node
/**
 * Real-GPU Drill Stress & Phase-Timing Probe (Raw CDP, zero npm deps).
 *
 * Honesty note: production builds expose read-only `window.__arenaMetrics`
 * (`report()`, `reset()`, `telemetry()`) without a 100-pilot entity injector.
 * This script therefore measures real WebGL2 Metal GPU render/world/sim/mirror/HUD
 * phase timings during the live combat Drill sequence (Heavy -> R WOL -> DRAGOON
 * Swarm -> Q Full Burst -> R retract) on desktop and 4x-throttled mobile.
 * Deterministic 100-pilot sim, SGF4 encoding, formation rig/proxy instancing,
 * and VFX pool bounds live in `arena/stress-100-pilots.test.mjs`.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isSoftwareRenderer } from './perf-gate.mjs'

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
}

const IGNORED_STATIC_404_RE = /\/(?:auth|battle|api|telemetry)\b/i
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function findChromeBinary(override = '') {
  const candidates = [
    override,
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('Could not locate Chrome binary. Pass --chrome <path> or set CHROME_BIN.')
}

function startStaticServer(siteDir) {
  const absSite = path.resolve(siteDir)
  if (!fs.existsSync(absSite)) throw new Error(`Built site directory not found: ${absSite}`)
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    let pathname = decodeURIComponent(reqUrl.pathname)
    if (pathname === '/') pathname = '/index.html'
    let filePath = path.resolve(absSite, '.' + pathname)
    if (!filePath.startsWith(absSite + path.sep) && filePath !== absSite) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      const htmlPath = filePath + '.html'
      if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) filePath = htmlPath
      else {
        res.writeHead(404)
        res.end('Not found')
        return
      }
    }
    const ext = path.extname(filePath).toLowerCase()
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    fs.createReadStream(filePath).pipe(res)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(done => server.close(() => done())),
      })
    })
  })
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.ws = null
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
  }
  async connect(timeoutMs = 15000) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP connect timeout: ${this.wsUrl}`)), timeoutMs)
      const ws = new WebSocket(this.wsUrl)
      this.ws = ws
      ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
      ws.addEventListener('error', (ev) => {
        clearTimeout(timer)
        reject(new Error(`CDP WebSocket error: ${ev?.message || 'connection failed'}`))
      }, { once: true })
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data))
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer: t } = this.pending.get(msg.id)
          clearTimeout(t)
          this.pending.delete(msg.id)
          if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`))
          else res(msg.result)
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method)
          if (handlers) for (const fn of handlers) fn(msg.params)
        }
      })
      ws.addEventListener('close', () => {
        for (const [, { reject: rej, timer: t }] of this.pending) {
          clearTimeout(t)
          rej(new Error('CDP WebSocket closed'))
        }
        this.pending.clear()
      })
    })
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set())
    this.listeners.get(method).add(fn)
  }
  send(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP timeout on ${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res?.exceptionDetails) {
      throw new Error(`Page eval failed: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`)
    }
    return res?.result?.value
  }
  close() {
    try { this.ws?.close() } catch {}
  }
}

async function launchChrome(chromeBin) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-gate-stress-'))
  const args = [
    '--headless=new',
    '--use-gl=angle',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,720',
    'about:blank',
  ]
  const child = spawn(chromeBin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderrBuf = ''
  const browserWsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome endpoint timeout\n${stderrBuf.slice(-800)}`)), 15000)
    child.once('exit', (code, sig) => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited early (code=${code}, sig=${sig})\n${stderrBuf.slice(-800)}`))
    })
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8')
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) { clearTimeout(timer); resolve(m[1]) }
    })
  })
  const browser = new CdpClient(browserWsUrl)
  await browser.connect()
  return {
    browser,
    port: Number(new URL(browserWsUrl).port),
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await new Promise((resolve) => {
        const t = setTimeout(() => { try { child.kill('SIGKILL') } catch {}; resolve() }, 2500)
        child.once('exit', () => { clearTimeout(t); resolve() })
      })
      fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

async function waitForCondition(page, expr, timeoutMs = 25000, pollMs = 150) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await page.evalJson(expr)) return true
    await sleep(pollMs)
  }
  return false
}

async function tapKey(page, code, key, keyCode, holdMs = 55) {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
}

async function clickMouse(page, x, y, button = 'left', holdMs = 55) {
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1 })
  await sleep(holdMs)
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 })
}

async function clickElementById(page, id) {
  const box = await page.evalJson(`(() => {
    const el = document.getElementById(${JSON.stringify(id)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, w: r.width, h: r.height }
  })()`)
  if (box && box.w > 0 && box.h > 0) await clickMouse(page, Math.round(box.x), Math.round(box.y), 'left', 45)
  else await page.evalJson(`document.getElementById(${JSON.stringify(id)})?.click()`)
}

function summarizeReport(rep, programsBefore) {
  const programsAfter = rep?.gpu?.programs ?? programsBefore
  return {
    frames: rep?.frames ?? 0,
    fpsAvg: rep?.fpsAvg ?? 0,
    maxMs: rep?.maxMs ?? 0,
    hitches33: rep?.hitches33 ?? 0,
    hitches50: rep?.hitches50 ?? 0,
    freezes120: rep?.freezes120 ?? 0,
    calls: rep?.gpu?.calls ?? 0,
    triangles: rep?.gpu?.triangles ?? 0,
    textures: rep?.gpu?.textures ?? 0,
    geometries: rep?.gpu?.geometries ?? 0,
    programsBefore,
    programsAfter,
    programsDelta: Math.max(0, programsAfter - programsBefore),
    jsP95Ms: rep?.js?.p95 ?? 0,
    heapMb: rep?.heapMb ?? null,
    phases: rep?.phases ?? {},
    verdict: rep?.verdict ?? 'unknown',
    worst: (rep?.worst || []).slice(0, 3),
  }
}

async function runScenario(chrome, playUrl, { mobile = false, cpuRate = 1 } = {}) {
  const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
  const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
  const errors = []
  try {
    await page.connect()
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Log.enable')
    page.on('Runtime.exceptionThrown', (params) => {
      errors.push(`exception: ${params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text}`)
    })
    page.on('Runtime.consoleAPICalled', (params) => {
      if (params?.type !== 'error') return
      const text = (params.args || []).map(a => a.value ?? a.description ?? '').join(' ')
      if (!IGNORED_STATIC_404_RE.test(text)) errors.push(`console.error: ${text}`)
    })
    page.on('Log.entryAdded', (params) => {
      const entry = params?.entry
      if (!entry || entry.level !== 'error') return
      const combined = `${entry.text || ''} ${entry.url || ''}`
      if (!IGNORED_STATIC_404_RE.test(combined)) errors.push(`log.error: ${combined.trim()}`)
    })

    if (mobile) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
        screenOrientation: { type: 'landscapePrimary', angle: 90 },
      })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    } else {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
    }
    if (cpuRate > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })

    await page.send('Page.navigate', { url: playUrl })
    const booted = await waitForCondition(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && document.getElementById('drill') && !document.getElementById('drill').disabled)`)
    if (!booted) throw new Error(`Timed out waiting for /play boot (${playUrl})`)
    await sleep(mobile ? 1000 : 800)

    const renderer = await page.evalJson(`(() => {
      const c = document.createElement('canvas')
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl) return 'NO_WEBGL'
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return String(r || 'UNKNOWN')
    })()`)

    await clickElementById(page, 'drill')
    await sleep(mobile ? 2200 : 1800)
    const before = await page.evalJson('window.__arenaMetrics.report()')
    const programsBefore = before?.gpu?.programs ?? 0
    await page.evalJson('window.__arenaMetrics.reset()')

    await sleep(400)
    await tapKey(page, 'KeyR', 'r', 82)
    await sleep(mobile ? 1600 : 1400)
    const wolPeak = await page.evalJson('window.__arenaMetrics.report()')

    if (!mobile) {
      await tapKey(page, 'Digit3', '3', 51)
      await sleep(120)
      await clickMouse(page, 640, 360, 'right')
      await sleep(700)
      await tapKey(page, 'KeyQ', 'q', 81)
      await sleep(1400)
    } else {
      await sleep(900)
    }
    await tapKey(page, 'KeyR', 'r', 82)
    await sleep(1100)

    const finalRep = await page.evalJson('window.__arenaMetrics.report()')
    return {
      renderer,
      errors,
      wolPeakCalls: wolPeak?.gpu?.calls ?? 0,
      wolPeakTriangles: wolPeak?.gpu?.triangles ?? 0,
      metrics: summarizeReport(finalRep, programsBefore),
    }
  } finally {
    page.close()
    try { await chrome.browser.send('Target.closeTarget', { targetId }) } catch {}
  }
}

function parseCliArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]
    if (!tok.startsWith('--')) continue
    const eq = tok.indexOf('=')
    if (eq > 0) opts[tok.slice(2, eq)] = tok.slice(eq + 1)
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts[tok.slice(2)] = argv[++i]
    else opts[tok.slice(2)] = true
  }
  return opts
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    console.log(`Usage:
  node scripts/perf-gate-stress.mjs --site <built-site-dir> [--chrome <bin>] [--allow-software]
  node scripts/perf-gate-stress.mjs --url <https://.../play> [--chrome <bin>] [--allow-software]`)
    process.exit(0)
  }
  if (!opts.site && !opts.url) throw new Error('Pass either --site <built-site-dir> or --url <base-or-play-url>.')
  const chromeBin = findChromeBinary(typeof opts.chrome === 'string' ? opts.chrome : '')

  let server = null
  let chrome = null
  try {
    let playUrl = ''
    if (opts.site) {
      server = await startStaticServer(opts.site)
      playUrl = `${server.url}/play`
    } else {
      const u = new URL(String(opts.url))
      if (u.pathname === '/' || u.pathname === '') u.pathname = '/play'
      playUrl = u.toString()
    }
    chrome = await launchChrome(chromeBin)
    const desktop = await runScenario(chrome, playUrl, { mobile: false, cpuRate: 1 })
    if (!opts['allow-software'] && isSoftwareRenderer(desktop.renderer)) {
      throw new Error(`Refusing software WebGL renderer "${desktop.renderer}". Pass --allow-software explicitly to override.`)
    }
    const mobile = await runScenario(chrome, playUrl, { mobile: true, cpuRate: 4 })
    const output = {
      stressMode: 'live-drill-gpu-probe',
      note: 'Production builds expose read-only window.__arenaMetrics without a 100-pilot injector; live GPU measurements reflect real Drill combat phase timings (render/world/sim/mirror/hud). Deterministic 100-pilot stress runs in arena/stress-100-pilots.test.mjs.',
      renderer: desktop.renderer,
      desktopDrill: {
        ...desktop.metrics,
        wolPeakCalls: desktop.wolPeakCalls,
        wolPeakTriangles: desktop.wolPeakTriangles,
      },
      mobileDrill4x: {
        ...mobile.metrics,
        wolPeakCalls: mobile.wolPeakCalls,
        wolPeakTriangles: mobile.wolPeakTriangles,
      },
      errors: [...desktop.errors.map(e => `[desktop] ${e}`), ...mobile.errors.map(e => `[mobile] ${e}`)],
    }
    console.log(JSON.stringify(output, null, 2))
    process.exit(output.errors.length === 0 ? 0 : 1)
  } finally {
    if (chrome) await chrome.close()
    if (server) await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[perf-gate-stress] ERROR: ${err?.message || err}`)
    process.exit(1)
  })
}
