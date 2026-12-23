#!/usr/bin/env node
/**
 * Apples-to-Apples 5v5 Kowloon Clash Stress Benchmark: Prod Baseline vs New Preview
 * (`npm run bench:5v5 -- --preview <built-site-dir-or-url> [--prod https://sd-gundam-studio.tomtang3.ai/play]`)
 *
 * Runs active 5v5 Kowloon Clash combat (10 full 3D skeletal Gundams fighting with beams,
 * DRAGOONs, Wings of Light, shields, and destruction — NEVER idle load/fly!) on real
 * Apple Silicon Metal GPU across:
 *   1. Desktop (1280x720 @ 1x)
 *   2. Mobile 4x CPU Throttle (844x390 @ 2x, 4x CPU slowdown)
 * Zero screenshots are taken during timing windows so GPU readback never pollutes p95/maxMs.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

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

function parseArgs(argv) {
  const out = { preview: '', prod: 'https://sd-gundam-studio.tomtang3.ai/play' }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--preview' && argv[i + 1]) out.preview = argv[++i]
    else if (argv[i] === '--prod' && argv[i + 1]) out.prod = argv[++i]
  }
  return out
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
        }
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

async function launchIsolatedChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-5v5-iso-'))
  const child = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--mute-audio', '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`, '--window-size=1280,720', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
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
    browser, port: Number(new URL(wsUrl).port),
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await sleep(300)
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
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
  while (Date.now() < end) { if (await page.evalJson(expr)) return true; await sleep(100) }
  return false
}

async function measure5v5Run(url, { mobile = false, cpuRate = 1, label = '' }) {
  const chrome = await launchIsolatedChrome()
  try {
    const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
    const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
    await page.connect()
    await page.send('Page.enable'); await page.send('Runtime.enable')
    if (mobile) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 844, height: 390, deviceScaleFactor: 2, mobile: true,
        screenOrientation: { type: 'landscapePrimary', angle: 90 }
      })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    } else {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
    }
    if (cpuRate > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })

    const t0 = performance.now()
    await page.send('Page.navigate', { url })
    const ok = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('rules')?.disabled)`, 30000)
    const coldBootMs = Math.round(performance.now() - t0)
    if (!ok) throw new Error(`${label}: boot timeout`)
    await sleep(mobile ? 1000 : 700)

    // Enter 5v5 Kowloon Clash (#rules -> #type2 -> #drill)
    await page.evalJson(`document.getElementById('rules').click()`)
    await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
    await page.evalJson(`document.getElementById('type2').click()`)
    await sleep(250)
    await page.evalJson(`window.__arenaMetrics?.reset?.()`)
    await page.evalJson(`document.getElementById('drill').click()`)
    await sleep(1600)
    const entryRep = await page.evalJson(`window.__arenaMetrics?.report?.()`)
    const entryFreezes120 = entryRep?.freezes120 ?? 0

    // Reset metrics after initial entry and run 8s intense 5v5 Kowloon Clash combat (all 9 bots + player firing/dashing/WoL)
    await page.evalJson(`window.__arenaMetrics?.reset?.()`)
    const cx = mobile ? 422 : 640, cy = mobile ? 195 : 360
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    for (let step = 0; step < 8; step++) {
      if (step === 1) await tapKey(page, 'Digit2', '2', 50)
      if (step === 2) await tapKey(page, 'Digit3', '3', 51)
      if (step === 4) await tapKey(page, 'KeyR', 'r', 82)
      if (step === 5) await tapKey(page, 'Digit2', '2', 50)
      if (step === 6) await tapKey(page, 'KeyE', 'e', 69)
      if (step === 7) await tapKey(page, 'KeyE', 'e', 69)
      await clickMouse(page, cx, cy, 'left', 90)
      await sleep(880)
    }
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 })
    await sleep(300)

    const result = await page.evalJson(`(() => {
      try { window.gc?.() } catch {}
      const rep = window.__arenaMetrics?.report?.() || {};
      const eng = window.__arenaEngine || {};
      const heapMb = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
      return {
        backend: eng.backend || 'webgl2',
        worker: Boolean(eng.offscreenWorker),
        vramMb: eng.vramMb ?? null,
        heapMb,
        fpsAvg: rep.fpsAvg ?? null,
        totalP95: rep.total?.p95 ?? null,
        simP95: rep.sim?.p95 ?? null,
        renderP95: rep.render?.p95 ?? null,
        maxMs: rep.maxMs ?? null,
        hitches50: rep.hitches50 ?? 0,
        freezes120: rep.freezes120 ?? 0,
        drawCalls: rep.callsPeak ?? rep.calls ?? eng.calls ?? null,
        triangles: rep.trianglesPeak ?? rep.triangles ?? eng.triangles ?? null
      };
    })()`)
    page.close()
    return { label, coldBootMs, entryFreezes120, ...result }
  } finally {
    await chrome.close()
  }
}

function pctDelta(base, cur) {
  if (!Number.isFinite(base) || !Number.isFinite(cur) || base === 0) return 'n/a'
  const d = ((cur - base) / base) * 100
  return `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.preview) throw new Error('Usage: node scripts/bench-5v5-vs-prod.mjs --preview <built-site-dir-or-url> [--prod <prod-play-url>]')
  const isUrl = /^https?:\/\//i.test(args.preview)
  const server = isUrl ? null : await startStaticServer(args.preview)
  const previewUrl = isUrl ? args.preview : server.url

  try {
    const prodDesktop = await measure5v5Run(args.prod, { mobile: false, cpuRate: 1, label: 'Prod v1.31 (Desktop 5v5)' })
    const prevDesktop = await measure5v5Run(previewUrl, { mobile: false, cpuRate: 1, label: 'Preview WebGPU (Desktop 5v5)' })
    const prodMobile4x = await measure5v5Run(args.prod, { mobile: true, cpuRate: 4, label: 'Prod v1.31 (Mobile 4x 5v5)' })
    const prevMobile4x = await measure5v5Run(previewUrl, { mobile: true, cpuRate: 4, label: 'Preview WebGPU (Mobile 4x 5v5)' })

    console.log(JSON.stringify({
      prodDesktop, prevDesktop,
      desktopDeltas: {
        coldBootMs: pctDelta(prodDesktop.coldBootMs, prevDesktop.coldBootMs),
        totalP95: pctDelta(prodDesktop.totalP95, prevDesktop.totalP95),
        maxMs: pctDelta(prodDesktop.maxMs, prevDesktop.maxMs),
        vramMb: pctDelta(prodDesktop.vramMb, prevDesktop.vramMb),
        heapMb: pctDelta(prodDesktop.heapMb, prevDesktop.heapMb),
      },
      prodMobile4x, prevMobile4x,
      mobile4xDeltas: {
        coldBootMs: pctDelta(prodMobile4x.coldBootMs, prevMobile4x.coldBootMs),
        totalP95: pctDelta(prodMobile4x.totalP95, prevMobile4x.totalP95),
        maxMs: pctDelta(prodMobile4x.maxMs, prevMobile4x.maxMs),
        vramMb: pctDelta(prodMobile4x.vramMb, prevMobile4x.vramMb),
        heapMb: pctDelta(prodMobile4x.heapMb, prevMobile4x.heapMb),
      }
    }, null, 2))
  } finally {
    if (server) await server.close()
  }
}

main().catch(err => {
  console.error('[bench-5v5-vs-prod] FAIL:', err)
  process.exit(1)
})
