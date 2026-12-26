#!/usr/bin/env node
/**
 * Full-Matrix Real-Metal-GPU Self-Verification Gate (`npm run verify:matrix -- --site <dir> [--shots-dir <dir>]`)
 *
 * Self-verifies without human back-and-forth:
 * 1. Hardware Apple Metal WebGPU active (fails closed on SwiftShader / software renderer).
 * 2. Zero console errors & zero THREE.TSL NodeErrors across Main Thread + Render Worker.
 * 3. Dynamic Player-State HUD Audit across ALL 7 viewports:
 *    - Desktop (1440x900, 2560x1440)
 *    - iPhone 3x Portrait (402x874, 402x682)
 *    - iPhone 3x Landscape (874x402, 874x348, 874x292 Safari tab bar)
 *    Triggers live visible `#notice` toast + 3-line closed `.rchat-log` + simultaneous
 *    `DESCEND` `flightWarning` & `ICC` `bearing`, asserting:
 *    - 0px AABB overlap across all HUD elements (incl. `#notice` vs stacked Portrait cards, `flightWarning` vs `bearing`)
 *    - 0 half-clipped top/bottom chat lines in `.rchat-log`
 *    - `.rchat-log` strictly clear of center Gundam/reticle box (`x = 50%`)
 *    - 0px horizontal overflow & free-look touch zone hits `#space` directly
 * 4. District 16 (Sheung Wan UBS) crisp `2048` detail loaded when positioned in front of UBS.
 * 5. `-80 deg` steep ocean dive screenshot + automated PNG pixel/line check free of center vertical cyan streak.
 * 6. iPhone Portrait -> Landscape -> Short-Safari-Landscape live rotation immunity (`targetHz >= 120`).
 * 7. Live 5v5 Kowloon Clash + all 6 weapons (`w8`, `w5`, `w6`, `w1`, `w2`, `w7`) with `G` passive side shield + `R` WoL + `Q` Full Burst + `w5` weld.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import { buildChromiumMetalArgs } from './perf-specs.mjs'
import { appendPerfSample, resolvePersistentCacheDir } from './harness-lib.mjs'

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

const IGNORED_NET_ERR_RE = /\/(?:auth|battle|api|telemetry)\b|Failed to load resource: the server responded with a status of 404/i
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1'
const sleep = ms => new Promise(r => setTimeout(r, ms))

// Pure-Node zero-dependency 8-bit non-interlaced PNG decoder (RGB/RGBA).
export function decodePngRgba(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error('Invalid PNG signature')
  }
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idatParts = []
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buf.length) break
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart)
      height = buf.readUInt32BE(dataStart + 4)
      bitDepth = buf[dataStart + 8]
      colorType = buf[dataStart + 9]
      const interlace = buf[dataStart + 12]
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(`Unsupported PNG format: depth=${bitDepth}, colorType=${colorType}, interlace=${interlace}`)
      }
    } else if (type === 'IDAT') {
      idatParts.push(buf.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }
  if (!width || !height || !idatParts.length) {
    throw new Error('Incomplete PNG chunks')
  }
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const inflated = zlib.inflateSync(Buffer.concat(idatParts))
  if (inflated.length < height * (stride + 1)) {
    throw new Error('Truncated PNG image data')
  }
  const recon = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)]
    const rowIn = y * (stride + 1) + 1
    const rowOut = y * stride
    const prevOut = (y - 1) * stride
    for (let i = 0; i < stride; i++) {
      const raw = inflated[rowIn + i]
      const a = i >= bpp ? recon[rowOut + i - bpp] : 0
      const b = y > 0 ? recon[prevOut + i] : 0
      const c = (i >= bpp && y > 0) ? recon[prevOut + i - bpp] : 0
      let val = raw
      if (filter === 1) val = (raw + a) & 0xff
      else if (filter === 2) val = (raw + b) & 0xff
      else if (filter === 3) val = (raw + ((a + b) >> 1)) & 0xff
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c)
        val = (raw + pr) & 0xff
      }
      recon[rowOut + i] = val
    }
  }
  if (bpp === 4) return { width, height, pixels: recon }
  const rgba = new Uint8Array(width * height * 4)
  for (let p = 0, s = 0, d = 0; p < width * height; p++, s += 3, d += 4) {
    rgba[d] = recon[s]
    rgba[d + 1] = recon[s + 1]
    rgba[d + 2] = recon[s + 2]
    rgba[d + 3] = 255
  }
  return { width, height, pixels: rgba }
}

/**
 * Automated pixel/line detector for the `-80 deg` steep ocean-dive vertical cyan
 * condensation-trail streak across upper-center (`x in [42%..58%]`, `y in [6%..44%]`).
 * Uses horizontal contrast against `x ± 2.5%W` neighbors so uniform blue sea/sky never
 * triggers false positives, while a thin bright cyan vertical line spanning >= 16% of
 * viewport height fails closed immediately.
 */
export function detectCenterVerticalCyanStreak(pngBuffer) {
  const { width, height, pixels } = decodePngRgba(pngBuffer)
  const x0 = Math.max(0, Math.floor(width * 0.42))
  const x1 = Math.min(width - 1, Math.ceil(width * 0.58))
  const y0 = Math.max(0, Math.floor(height * 0.06))
  const y1 = Math.min(height - 1, Math.ceil(height * 0.44))
  const span = Math.max(10, Math.round(width * 0.025))
  const minRunPx = Math.max(48, Math.round(height * 0.16))

  const lumaAt = (x, y) => {
    const o = (y * width + x) * 4
    return 0.2126 * pixels[o] + 0.7152 * pixels[o + 1] + 0.0722 * pixels[o + 2]
  }
  const isStreakPixel = (x, y) => {
    if (x - span < 0 || x + span >= width) return false
    const o = (y * width + x) * 4
    const r = pixels[o], g = pixels[o + 1], b = pixels[o + 2]
    const cyanTinted = b >= 175 && g >= 155 && (b - r) >= 24 && (g - r) >= 12
    const brightIceCore = r >= 180 && g >= 225 && b >= 240 && (b - r) >= 14
    if (!cyanTinted && !brightIceCore) return false
    const lCenter = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const lLeft = lumaAt(x - span, y)
    const lRight = lumaAt(x + span, y)
    const bLeft = pixels[(y * width + (x - span)) * 4 + 2]
    const bRight = pixels[(y * width + (x + span)) * 4 + 2]
    return (lCenter - Math.max(lLeft, lRight) >= 28) || (b - Math.max(bLeft, bRight) >= 32)
  }

  let best = { runPx: 0, x: -1, yStart: -1, yEnd: -1 }
  for (let x = x0; x <= x1; x++) {
    let runStart = -1
    let runLast = -1
    let gap = 0
    for (let y = y0; y <= y1; y++) {
      const hit = isStreakPixel(x, y) || isStreakPixel(x - 1, y) || isStreakPixel(x + 1, y)
      if (hit) {
        if (runStart < 0) runStart = y
        runLast = y
        gap = 0
        const len = runLast - runStart + 1
        if (len > best.runPx) {
          best = { runPx: len, x, yStart: runStart, yEnd: runLast }
        }
      } else if (runStart >= 0) {
        gap++
        if (gap > 2) {
          runStart = -1
          runLast = -1
          gap = 0
        }
      }
    }
  }
  const runPct = height > 0 ? +((best.runPx / height) * 100).toFixed(1) : 0
  return {
    detected: best.runPx >= minRunPx,
    width,
    height,
    minRunPx,
    bestRunPx: best.runPx,
    bestRunPct: runPct,
    x: best.x,
    yStart: best.yStart,
    yEnd: best.yEnd,
  }
}

/**
 * Pure-Node Rec.709 luminance analyzer over a normalized ROI of a PNG screenshot.
 * Catches pitch-black survey tower regressions (e.g. NodeMaterial.copy dropping
 * emissiveNode -> Y < 18 across building mass) and vanished Victoria Peak night
 * buildings (zero lit windows / facade glow).
 */
export function analyzeRegionLuminance(pngBuffer, { x0 = 0.14, x1 = 0.86, y0 = 0.24, y1 = 0.72 } = {}) {
  const { width, height, pixels } = decodePngRgba(pngBuffer)
  const px0 = Math.max(0, Math.min(width - 1, Math.floor(width * x0)))
  const px1 = Math.max(px0 + 1, Math.min(width, Math.ceil(width * x1)))
  const py0 = Math.max(0, Math.min(height - 1, Math.floor(height * y0)))
  const py1 = Math.max(py0 + 1, Math.min(height, Math.ceil(height * y1)))
  const hist = new Uint32Array(256)
  let total = 0
  let sumLuma = 0
  let pitchBlack = 0
  let litPixels = 0
  for (let y = py0; y < py1; y++) {
    let o = (y * width + px0) * 4
    for (let x = px0; x < px1; x++, o += 4) {
      const yVal = 0.2126 * pixels[o] + 0.7152 * pixels[o + 1] + 0.0722 * pixels[o + 2]
      const bin = yVal <= 0 ? 0 : yVal >= 255 ? 255 : Math.round(yVal)
      hist[bin]++
      sumLuma += yVal
      if (yVal < 18) pitchBlack++
      if (yVal >= 65) litPixels++
      total++
    }
  }
  const pct = p => {
    const target = Math.max(1, Math.ceil(total * p))
    let acc = 0
    for (let b = 0; b < 256; b++) {
      acc += hist[b]
      if (acc >= target) return b
    }
    return 255
  }
  return {
    width,
    height,
    sampleCount: total,
    meanLuma: total > 0 ? +(sumLuma / total).toFixed(1) : 0,
    medianLuma: total > 0 ? pct(0.5) : 0,
    p75Luma: total > 0 ? pct(0.75) : 0,
    p90Luma: total > 0 ? pct(0.9) : 0,
    pitchBlackPct: total > 0 ? +((pitchBlack / total) * 100).toFixed(1) : 100,
    litPixelPct: total > 0 ? +((litPixels / total) * 100).toFixed(1) : 0,
  }
}

/**
 * Pure pairwise AABB overlap & overflow checker reused both in live CDP audits
 * and offline unit tests.
 */
export function auditDynamicHudBoxes({ width, height, boxes = [], rchatLog = null, chatLines = [] }) {
  const overflows = []
  for (const b of boxes) {
    if (b.left < -1 || b.top < -1 || b.right > width + 1 || b.bottom > height + 1) {
      overflows.push({ id: b.id, box: b, viewport: [width, height] })
    }
  }
  const overlaps = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (ix > 0.5 && iy > 0.5) {
        overlaps.push({ a: a.id, b: b.id, overlapPx: [+ix.toFixed(1), +iy.toFixed(1)], boxA: a, boxB: b })
      }
    }
  }
  const clippedChatLines = []
  let visibleChatLines = 0
  if (rchatLog) {
    for (let i = 0; i < chatLines.length; i++) {
      const r = chatLines[i]
      if (!r || r.h <= 1) continue
      const intersectsLog = r.bottom > rchatLog.top + 0.75 && r.top < rchatLog.bottom - 0.75
      if (!intersectsLog) continue
      const topClipped = r.top < rchatLog.top - 0.75
      const bottomClipped = r.bottom > rchatLog.bottom + 0.75
      if (topClipped || bottomClipped) {
        clippedChatLines.push({ index: i, topClipped, bottomClipped, line: r, container: rchatLog })
      } else {
        visibleChatLines++
      }
    }
  }
  const centerX = width * 0.5
  const centerHalfW = Math.min(32, width * 0.08)
  const centerBox = {
    left: +(centerX - centerHalfW).toFixed(1),
    right: +(centerX + centerHalfW).toFixed(1),
    top: +(height * 0.34).toFixed(1),
    bottom: +(height * 0.72).toFixed(1),
  }
  const chatClearsCenter = !rchatLog || (
    rchatLog.right <= centerX - 16 &&
    !(rchatLog.right > centerBox.left && rchatLog.left < centerBox.right &&
      rchatLog.bottom > centerBox.top && rchatLog.top < centerBox.bottom)
  )
  return {
    overflows,
    overlaps,
    clippedChatLines,
    visibleChatLines,
    chatClearsCenter,
    centerBox,
  }
}

function parseArgs(argv) {
  const out = { site: '', url: '', shotsDir: '', chrome: '', only: 'all', coldCache: false }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--site' && argv[i + 1]) out.site = argv[++i]
    else if (argv[i] === '--url' && argv[i + 1]) out.url = argv[++i]
    else if (argv[i] === '--shots-dir' && argv[i + 1]) out.shotsDir = argv[++i]
    else if (argv[i] === '--chrome' && argv[i + 1]) out.chrome = argv[++i]
    else if (argv[i] === '--only' && argv[i + 1]) out.only = argv[++i]
    else if (argv[i] === '--cold-cache') out.coldCache = true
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
      const indexHtml = path.join(filePath, 'index.html')
      if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) filePath = htmlPath
      else if (fs.existsSync(indexHtml) && fs.statSync(indexHtml).isFile()) filePath = indexHtml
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
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => {
          server.closeAllConnections?.()
          return new Promise(d => server.close(d))
        },
      })
    })
  })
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
        } else if (msg.method) {
          const hs = this.listeners.get(msg.method)
          if (hs) for (const fn of hs) fn(msg.params, msg.sessionId)
        }
      })
    })
  }
  on(m, fn) { if (!this.listeners.has(m)) this.listeners.set(m, new Set()); this.listeners.get(m).add(fn) }
  send(method, params = {}, sessionId = undefined, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timeout ${method}`)) }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      const payload = { id, method, params }
      if (sessionId) payload.sessionId = sessionId
      this.ws.send(JSON.stringify(payload))
    })
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
    return res?.result?.value
  }
  close() { try { this.ws?.close() } catch {} }
}

async function launchMetalChrome(chromeBin, { coldCache = false } = {}) {
  const persistentCache = !coldCache
  const userDataDir = persistentCache
    ? resolvePersistentCacheDir('sdg-chrome-shader-cache')
    : fs.mkdtempSync(path.join(os.tmpdir(), 'verify-matrix-'))
  const child = spawn(chromeBin, buildChromiumMetalArgs({
    headless: true,
    width: 1440,
    height: 900,
    userDataDir,
  }), { stdio: ['ignore', 'ignore', 'pipe'] })
  let buf = ''
  const wsUrl = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Chrome launch timeout')), 15000)
    child.stderr.on('data', c => {
      buf += c.toString('utf8')
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/)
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
      await sleep(200)
      if (!persistentCache) fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

async function tapKey(page, code, key, vk, holdMs = 50) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}

async function notifyPause(page) {
  await page.evalJson(`window.__arenaDebug?.notifyExternalPause?.()`).catch(() => {})
}

async function capturePngBuffer(page, shotsDir, name, { markPause = false } = {}) {
  if (markPause) await notifyPause(page)
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  // Only mark CDP GPU-readback pause on Phase 2 Desktop screenshot sweeps (NEVER on Phase 1
  // iPhone rotation immunity!). Offline ?tsldebug=1 only; perf:gate takes 0 screenshots.
  if (markPause) await notifyPause(page)
  const buf = Buffer.from(data, 'base64')
  let fp = null
  if (shotsDir && name) {
    fs.mkdirSync(shotsDir, { recursive: true })
    fp = path.join(shotsDir, name)
    fs.writeFileSync(fp, buf)
  }
  return { buf, path: fp }
}

async function saveShot(page, shotsDir, name, opts) {
  if (!shotsDir) return null
  const { path: fp } = await capturePngBuffer(page, shotsDir, name, opts)
  return fp
}

async function waitCond(page, expr, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (await page.evalJson(expr)) return true
    await sleep(100)
  }
  return false
}

// Phase A of dynamic HUD audit: trigger live Online PvP controls + `#notice` toast +
// 3-line closed `.rchat-log` + ceiling/ICC pose so `hud.draw()` has 2+ frames to read
// `#notice`/`#hudInvite` DOM bounds and lay out `flightWarning` & `bearing` cleanly.
const PREPARE_DYNAMIC_HUD_EXPR = `(() => {
  const w = window.innerWidth, h = window.innerHeight;
  const ctrl = document.querySelector('.pilot-controls');
  const invite = document.getElementById('hudInvite');
  const inviteShare = document.getElementById('hudInviteShare');
  const inviteLabel = document.getElementById('hudInviteLabel');
  const inviteKey = document.getElementById('hudInviteKey');
  const notice = document.getElementById('notice');
  const emoteBtn = document.querySelector('.cwheel-mobile-btn');
  const chatRoot = document.querySelector('.rchat-root');
  const chatBtn = document.querySelector('.rchat-mobile-btn');
  const chatLog = document.querySelector('.rchat-log');
  const isTouch = document.documentElement.classList.contains('pilot-touch');

  if (ctrl && !ctrl.hidden) {
    ctrl.classList.add('pilot-online', 'pilot-pvp');
  }
  if (invite) {
    invite.hidden = false;
    if (inviteShare) inviteShare.hidden = false;
    if (inviteLabel && (isTouch || w < 860)) inviteLabel.textContent = 'Invite';
    if (inviteKey) inviteKey.hidden = isTouch || w < 860;
    const pad = Math.round(Math.min(52, Math.max(12, Math.min(h, w) * 0.037)));
    if (isTouch || w < 860) {
      if (h > w && w < 640) {
        invite.dataset.placement = 'portrait';
        invite.style.top = (Math.max(12, pad) + 26) + 'px';
        invite.style.left = Math.max(66, pad + 48) + 'px';
        invite.style.right = '';
      } else {
        invite.dataset.placement = 'compact';
        invite.style.top = Math.max(44, pad + 28) + 'px';
        invite.style.left = '';
        invite.style.right = '';
      }
    }
  }

  // Trigger live visible #notice toast (use real __arenaDebug.toast when exposed)
  if (typeof window.__arenaDebug?.toast === 'function') {
    try { window.__arenaDebug.toast('Rooms open · Invite pilots or switch mode', 15000) } catch {}
  }
  if (notice) {
    notice.style.transition = 'none';
    notice.textContent = 'Rooms open · Invite pilots or switch mode';
    notice.classList.add('visible');
  }

  // Trigger live 3-line closed .rchat-log (non-faded, non-open)
  if (chatRoot) {
    chatRoot.hidden = false;
    chatRoot.classList.remove('is-open', 'is-faded');
    if (chatBtn && isTouch) chatBtn.hidden = false;
    const existingLines = chatLog ? chatLog.querySelectorAll('.rchat-line').length : 0;
    if (existingLines < 3 && typeof window.__arenaDebug?.pushChat === 'function') {
      try {
        window.__arenaDebug.pushChat([
          'Formation over Victoria Harbour',
          'Watch Central airspace ceiling',
          'Target locked near ICC'
        ]);
      } catch {}
    }
    if (chatLog && chatLog.querySelectorAll('.rchat-line').length < 3) {
      const sample = [
        ['[Room]', 'Kira', 'Formation over Victoria Harbour'],
        ['[Room]', 'Athrun', 'Watch Central airspace ceiling'],
        ['[Room]', 'Shinn', 'Target locked near ICC']
      ];
      for (const [tagTxt, nameTxt, msgTxt] of sample) {
        const row = document.createElement('div');
        row.className = 'rchat-line';
        const tag = document.createElement('span'); tag.className = 'rchat-tag'; tag.textContent = tagTxt;
        const nm = document.createElement('bdi'); nm.className = 'rchat-name'; nm.textContent = nameTxt;
        const sep = document.createElement('span'); sep.className = 'rchat-sep'; sep.textContent = ':';
        const txt = document.createElement('span'); txt.className = 'rchat-text'; txt.textContent = msgTxt;
        row.append(tag, nm, sep, txt);
        chatLog.append(row);
      }
      chatLog.scrollTop = chatLog.scrollHeight;
    }
    chatRoot.classList.remove('is-open', 'is-faded');
  }
  if (emoteBtn && isTouch) emoteBtn.hidden = false;

  // Position pilot near ceiling facing ICC so DESCEND flightWarning & ICC bearing render simultaneously
  const posed = typeof window.__arenaDebug?.setPilotPose === 'function'
    ? Boolean(window.__arenaDebug.setPilotPose({ x: -129.33, y: 152, z: -100, yaw: 0, pitch: -0.30, vx: 0, vy: 5, vz: 0 }))
    : false;
  void document.body.offsetHeight;
  return { posed };
})()`

// Phase B of dynamic HUD audit: collect settled DOM + 2D canvas `window.__arenaHudRects` boxes
// and `.rchat-log` line metrics for strict 0px-overlap / 0-clipped-line verification.
const COLLECT_DYNAMIC_HUD_EXPR = `(() => {
  const w = window.innerWidth, h = window.innerHeight;
  const invite = document.getElementById('hudInvite');
  const notice = document.getElementById('notice');
  const emoteBtn = document.querySelector('.cwheel-mobile-btn');
  const chatBtn = document.querySelector('.rchat-mobile-btn');
  const chatLog = document.querySelector('.rchat-log');
  const isTouch = document.documentElement.classList.contains('pilot-touch');

  const toBox = (id, r) => ({
    id,
    left: +r.left.toFixed(1),
    top: +r.top.toFixed(1),
    right: +r.right.toFixed(1),
    bottom: +r.bottom.toFixed(1),
    w: +(r.width ?? (r.right - r.left)).toFixed(1),
    h: +(r.height ?? (r.bottom - r.top)).toFixed(1),
  });

  const boxes = [];
  const add = (id, el) => {
    if (!el || el.hidden) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return null;
    const box = toBox(id, r);
    boxes.push(box);
    return box;
  };
  const addRect = (id, raw) => {
    if (!raw) return null;
    const rw = raw.right - raw.left;
    const rh = raw.bottom - raw.top;
    if (!(rw > 1 && rh > 1)) return null;
    const box = toBox(id, raw);
    boxes.push(box);
    return box;
  };

  const noticeBox = add('notice', notice);
  add('hudInvite', invite);
  const rchatLogBox = add('rchatLog', chatLog);
  const chatLines = [];
  if (chatLog && rchatLogBox) {
    for (const ln of chatLog.querySelectorAll('.rchat-line')) {
      const cs = getComputedStyle(ln);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = ln.getBoundingClientRect();
      chatLines.push(toBox('rchatLine', r));
    }
  }

  const hudRects = window.__arenaHudRects || window.__arenaHudBounds || null;
  if (isTouch) {
    add('emoteBtn', emoteBtn);
    add('chatBtn', chatBtn);
    add('pilotTools', document.querySelector('.pilot-tools'));
    add('pilotStick', document.querySelector('.pilot-stick'));
    add('pilotWeapons', document.querySelector('.pilot-weapons'));
    add('pilotDefense', document.querySelector('.pilot-defense'));
    for (const btn of document.querySelectorAll('.pilot-actions button')) {
      add('action:' + (btn.dataset.action || 'btn'), btn);
    }
    if (!addRect('hud2d:stackedHpAmmo', hudRects?.stackedHpAmmo) && h > w && w < 620) {
      const toolsR = document.querySelector('.pilot-tools')?.getBoundingClientRect()?.right || 58;
      boxes.push({ id: 'hud2d:stackedHpAmmo', left: +(toolsR + 8).toFixed(1), top: 85, right: +(toolsR + 154).toFixed(1), bottom: 185, w: 146, h: 100 });
    }
  }

  addRect('hud2d:miniRoster', hudRects?.miniRoster);
  addRect('hud2d:compass', hudRects?.compass);
  const flightWarningBox = addRect('hud2d:flightWarning', hudRects?.flightWarning);
  const bearingBox = addRect('hud2d:bearing', hudRects?.bearing);

  const lookProbeX = Math.round(w * 0.62);
  const lookProbeY = Math.round(h * 0.42);
  const lookHitEl = document.elementFromPoint(lookProbeX, lookProbeY);
  const lookHitId = lookHitEl ? (lookHitEl.id || lookHitEl.className || lookHitEl.tagName) : 'null';

  const hangarEl = document.getElementById('hangar');
  const hangarCs = hangarEl ? getComputedStyle(hangarEl) : null;
  const hangarRect = hangarEl ? hangarEl.getBoundingClientRect() : null;
  const hangarVisible = Boolean(hangarEl && hangarCs && hangarCs.display !== 'none' && hangarRect && hangarRect.width > 1 && hangarRect.height > 1);
  return {
    viewport: [w, h],
    isTouch,
    scrollOverflowX: Math.max(0, document.documentElement.scrollWidth - w),
    boxCount: boxes.length,
    boxes,
    noticeVisible: Boolean(noticeBox),
    rchatLog: rchatLogBox,
    chatLines,
    flightWarning: flightWarningBox,
    bearing: bearingBox,
    lookHitId,
    hangarHiddenAttr: Boolean(hangarEl?.hidden),
    hangarDisplay: hangarCs?.display || '',
    hangarVisible,
  };
})()`

function findDistrictState(districtsPayload, id) {
  if (!districtsPayload) return null
  const list = Array.isArray(districtsPayload)
    ? districtsPayload
    : Array.isArray(districtsPayload.districts)
      ? districtsPayload.districts
      : null
  if (list) {
    return list.find(d => Number(d?.id) === Number(id)) || null
  }
  return districtsPayload[id] || districtsPayload[String(id)] || null
}

async function setWeatherMode(page, mode, { inFlight = false } = {}) {
  const direct = await page.evalJson(`(() => {
    if (typeof window.__arenaDebug?.setWeather === 'function') {
      return Boolean(window.__arenaDebug.setWeather(${JSON.stringify(mode)}))
    }
    return false
  })()`)
  if (direct) return true
  if (inFlight) {
    await notifyPause(page)
    await tapKey(page, 'Escape', 'Escape', 27)
    await sleep(320)
  }
  await page.evalJson(`document.getElementById('settings')?.click()`)
  await waitCond(page, `Boolean(document.getElementById('weather'))`, 5000)
  await page.evalJson(`(() => {
    const sel = document.getElementById('weather')
    if (!sel) return false
    sel.value = ${JSON.stringify(mode)}
    sel.dispatchEvent(new Event('input', { bubbles: true }))
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  await sleep(120)
  await page.evalJson(`document.getElementById('done')?.click()`)
  await sleep(220)
  if (inFlight) {
    await page.evalJson(`document.getElementById('explore')?.click()`)
    await waitCond(page, `((window.__arenaMetrics?.report?.()?.frames || 0) >= 3)`, 8000)
    await notifyPause(page)
  }
  return true
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.site && !args.url) {
    throw new Error('Usage: node scripts/verify-preview-matrix.mjs --site <built-site-dir> [--shots-dir <dir>] [--only all|hud|mobile|city|clash]')
  }
  const onlySet = new Set(String(args.only || 'all').split(',').map(s => s.trim().toLowerCase()).filter(Boolean))
  const runAll = onlySet.has('all')
  const runHud = runAll || onlySet.has('hud')
  const runMobileExtras = runAll || onlySet.has('mobile')
  const runCity = runAll || onlySet.has('city')
  const runClash = runAll || onlySet.has('clash')
  const runPhase1 = runHud || runMobileExtras
  const runPhase2 = runHud || runCity || runClash
  const started = performance.now()
  const chromeBin = findChromeBinary(args.chrome)
  const server = args.site ? await startStaticServer(args.site) : null
  const baseOrigin = args.url ? args.url.replace(/\/play.*$/, '') : server.origin
  const playUrl = `${baseOrigin}/play`
  const chrome = await launchMetalChrome(chromeBin, { coldCache: args.coldCache })
  const failures = []
  const summary = {
    viewports: [],
    oceanDive: null,
    ubsDistrict16: null,
    rotation: null,
    freeFlightStreaming: null,
    surveyBuildingsDay: null,
    victoriaPeak: null,
    clash5v5: null,
    consoleErrors: [],
    tslErrors: [],
  }

  try {
    // --- PHASE 1: Mobile iPhone 3x Viewports + Dynamic HUD + -80 deg Dive + UBS District 16 + Rotation Immunity ---
    if (runPhase1) {
      const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
      const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
      await page.connect()
      await page.send('Page.enable')
      await page.send('Runtime.enable')
      await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
      page.on('Target.attachedToTarget', p => {
        page.send('Runtime.enable', {}, p.sessionId).catch(() => {})
        page.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {})
      })
      page.on('Runtime.consoleAPICalled', p => {
        const txt = (p.args || []).map(a => a.value ?? a.description ?? '').join(' ')
        if (txt.includes('THREE.TSL') && (p.type === 'error' || p.type === 'warning')) summary.tslErrors.push(txt)
        if (p.type === 'error' && !IGNORED_NET_ERR_RE.test(txt)) summary.consoleErrors.push(txt)
      })

      await page.send('Emulation.setUserAgentOverride', { userAgent: IPHONE_UA, platform: 'iPhone' })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 3, mobile: true,
        screenOrientation: { type: 'portraitPrimary', angle: 0 },
      })
      await page.send('Page.navigate', { url: `${playUrl}?${runMobileExtras ? 'tsldebug=1&' : ''}ios120=1` })
      const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('explore')?.disabled)`, 30000)
      if (!booted) throw new Error('iPhone profile failed to boot Hangar')

      if (runMobileExtras) {
        await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 45000)
      }
      await page.evalJson(`document.getElementById('explore').click()`)
      await sleep(runMobileExtras ? 1800 : 700)
      if (runMobileExtras) {
        await tapKey(page, 'Digit2', '2', 50) // Linked Rifle w5
        await sleep(500)
      }

      // Visual Repro A: -80 deg steep ocean dive + Linked Rifle w5 + G passive shield + automated cyan streak check
      if (runMobileExtras) {
        const posed = await page.evalJson(`(() => {
          if (typeof window.__arenaDebug?.setPilotPose !== 'function') return false
          window.__arenaDebug.setPilotPose({ x: 0, y: 54, z: 0, yaw: 0, pitch: -1.396, vx: 12, vy: -10, vz: -16, weapon: 5, passiveShield: 3 })
          return true
        })()`)
        if (!posed) {
          const cx = 270, cy = 480
          await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] })
          for (let s = 1; s <= 14; s++) {
            await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy + s * 22, id: 1 }] })
            await sleep(18)
          }
          await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        }
        await sleep(360)
        const { buf: divePng, path: diveShot } = await capturePngBuffer(page, args.shotsDir, 'iphone-ocean-dive-linked-rifle.png')
        const streak = detectCenterVerticalCyanStreak(divePng)
        summary.oceanDive = { posed, shot: diveShot, ...streak }
        if (streak.detected) {
          failures.push(`-80 deg ocean dive center vertical cyan streak detected: x=${streak.x}, run=${streak.bestRunPx}px (${streak.bestRunPct}% height)`)
        }
      }

      const mobileViewports = [
        { name: 'iphone-portrait-402x874', w: 402, h: 874, angle: 0, type: 'portraitPrimary' },
        { name: 'iphone-portrait-safari-402x682', w: 402, h: 682, angle: 0, type: 'portraitPrimary' },
        { name: 'iphone-landscape-874x402', w: 874, h: 402, angle: 90, type: 'landscapePrimary' },
        { name: 'iphone-landscape-safari-874x348', w: 874, h: 348, angle: 90, type: 'landscapePrimary' },
        { name: 'iphone-landscape-tabbar-874x292', w: 874, h: 292, angle: 90, type: 'landscapePrimary' },
      ]

      for (const vp of mobileViewports) {
        await page.send('Emulation.setDeviceMetricsOverride', {
          width: vp.w, height: vp.h, deviceScaleFactor: 3, mobile: true,
          screenOrientation: { type: vp.type, angle: vp.angle },
        })
        await sleep(360)
        const prep = await page.evalJson(PREPARE_DYNAMIC_HUD_EXPR)
        if (prep?.posed) {
          await waitCond(page, `Boolean(window.__arenaHudRects?.bearing && window.__arenaHudRects?.flightWarning)`, 1500)
        }
        await sleep(240)
        const raw = await page.evalJson(COLLECT_DYNAMIC_HUD_EXPR)
        const evaluated = auditDynamicHudBoxes({
          width: raw.viewport[0],
          height: raw.viewport[1],
          boxes: raw.boxes,
          rchatLog: raw.rchatLog,
          chatLines: raw.chatLines,
        })
        await sleep(120)
        const shot = await saveShot(page, args.shotsDir, `${vp.name}.png`)
        const record = {
          name: vp.name,
          viewport: raw.viewport,
          scrollOverflowX: raw.scrollOverflowX,
          boxCount: raw.boxCount,
          noticeVisible: raw.noticeVisible,
          flightWarningActive: Boolean(raw.flightWarning),
          bearingActive: Boolean(raw.bearing),
          visibleChatLines: evaluated.visibleChatLines,
          clippedChatLines: evaluated.clippedChatLines,
          chatClearsCenter: evaluated.chatClearsCenter,
          lookHitId: raw.lookHitId,
          overflows: evaluated.overflows,
          overlaps: evaluated.overlaps,
          hangarVisible: raw.hangarVisible,
          shot,
        }
        summary.viewports.push(record)
        if (raw.hangarVisible) failures.push(`${vp.name}: #hangar remained visible during active gameplay (hidden=${raw.hangarHiddenAttr}, display=${raw.hangarDisplay})`)
        if (raw.scrollOverflowX > 0) failures.push(`${vp.name}: horizontal scroll overflow ${raw.scrollOverflowX}px`)
        if (!raw.noticeVisible) failures.push(`${vp.name}: live #notice toast not visible during audit`)
        if (prep?.posed && (!raw.flightWarning || !raw.bearing)) {
          failures.push(`${vp.name}: expected simultaneous DESCEND flightWarning & ICC bearing (fw=${Boolean(raw.flightWarning)}, bearing=${Boolean(raw.bearing)})`)
        }
        if (evaluated.overflows.length) failures.push(`${vp.name}: element viewport overflow ${JSON.stringify(evaluated.overflows)}`)
        if (evaluated.overlaps.length) failures.push(`${vp.name}: HUD overlap ${JSON.stringify(evaluated.overlaps)}`)
        if (evaluated.clippedChatLines.length) failures.push(`${vp.name}: half-clipped chat line(s) in .rchat-log ${JSON.stringify(evaluated.clippedChatLines)}`)
        if (raw.rchatLog && !evaluated.chatClearsCenter) failures.push(`${vp.name}: .rchat-log invades center Gundam/reticle lane (right=${raw.rchatLog.right}, centerX=${raw.viewport[0] * 0.5})`)
        if (raw.lookHitId !== 'space') failures.push(`${vp.name}: free-look touch zone blocked by '${raw.lookHitId}' instead of #space`)
      }

      // Visual Repro B: Position at Sheung Wan UBS (District 16) on iPhone 3x Portrait and assert crisp 2048 detail loads!
      if (runMobileExtras) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 3, mobile: true,
        screenOrientation: { type: 'portraitPrimary', angle: 0 },
      })
      await sleep(300)
      await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: -302, y: 18, z: 14, yaw: Math.PI, pitch: -0.05, vx: 0, vy: 0, vz: 0, weapon: 5, passiveShield: 0 })`)
      let d16 = null
      const ubsDeadline = Date.now() + 10000
      while (Date.now() < ubsDeadline) {
        const distPayload = await page.evalJson(`window.__arenaDebug?.getDistricts?.() ?? window.__arenaEngine?.districts ?? null`)
        d16 = findDistrictState(distPayload, 16)
        const d16Res = Number(d16?.detailResolution ?? d16?.resolution ?? 0)
        if (d16 && d16.tier === 'detail' && d16.detailReady && d16Res >= 2048) break
        await sleep(250)
      }
      const ubsShot = await saveShot(page, args.shotsDir, 'iphone-sheung-wan-ubs-d16-2048.png')
      summary.ubsDistrict16 = { state: d16, shot: ubsShot }
      const d16Res = Number(d16?.detailResolution ?? d16?.resolution ?? 0)
      if (!d16 || d16.tier !== 'detail' || !d16.detailReady || d16Res < 2048) {
        failures.push(`District 16 (Sheung Wan UBS) did not load 2048 detail: ${JSON.stringify(d16)}`)
      }

      // Visual Repro C: Enter 5v5 Kowloon Clash on iPhone 3x Portrait & verify rotation immunity + complete VRAM
      await tapKey(page, 'Escape', 'Escape', 27)
      await sleep(350)
      await page.evalJson(`document.getElementById('rules')?.click()`)
      await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
      await page.evalJson(`document.getElementById('type2')?.click()`)
      await sleep(200)
      await page.evalJson(`document.getElementById('drill')?.click()`)
      await sleep(2600)
      await tapKey(page, 'Digit2', '2', 50)
      await sleep(350)
      const buildingShot = await saveShot(page, args.shotsDir, 'iphone-closeup-building-detail-2048.png')

      const rotState = await page.evalJson(`({
        backend: window.__arenaEngine?.backend,
        offscreenWorker: Boolean(window.__arenaEngine?.offscreenWorker),
        targetHz: window.__arenaEngine?.autoFit?.targetHz,
        fallbackReason: window.__arenaEngine?.autoFit?.fallbackReason || '',
        vramMb: window.__arenaEngine?.vramMb,
        vram: window.__arenaEngine?.vram,
      })`)
      summary.rotation = { ...rotState, buildingShot }
      if (rotState.backend !== 'webgpu') failures.push(`Expected WebGPU on iPhone profile, got ${rotState.backend}`)
      if (rotState.offscreenWorker) failures.push('iPhone profile should run Main-Thread WebGPU (useWorker: false) for true zero-copy')
      if (rotState.targetHz < 120) failures.push(`Rotation falsely clamped iPhone targetHz to ${rotState.targetHz} (${rotState.fallbackReason})`)
      if (Number(rotState.vramMb) > 250) failures.push(`iPhone WebGPU total VRAM exceeded 250MB cap: ${rotState.vramMb}MB`)
      }

      page.close()
      await chrome.browser.send('Target.closeTarget', { targetId }).catch(() => {})
    }

    // --- PHASE 2: Desktop 1440x900 + 2560x1440 Dynamic HUD + 5v5 Clash + 6-Weapon G Shield Sweep ---
    if (runPhase2) {
      const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
      const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
      await page.connect()
      await page.send('Page.enable')
      await page.send('Runtime.enable')
      await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
      page.on('Target.attachedToTarget', p => {
        page.send('Runtime.enable', {}, p.sessionId).catch(() => {})
        page.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {})
      })
      page.on('Runtime.consoleAPICalled', p => {
        const txt = (p.args || []).map(a => a.value ?? a.description ?? '').join(' ')
        if (txt.includes('THREE.TSL') && (p.type === 'error' || p.type === 'warning')) summary.tslErrors.push(txt)
        if (p.type === 'error' && !IGNORED_NET_ERR_RE.test(txt)) summary.consoleErrors.push(txt)
      })

      await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
      const needDesktop3d = runCity || runClash
      await page.send('Page.navigate', { url: needDesktop3d ? `${playUrl}?tsldebug=1` : playUrl })
      const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('rules')?.disabled)`, 30000)
      if (!booted) throw new Error('Desktop profile failed to boot Hangar')

      const gpuRenderer = await page.evalJson(`(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
      })()`)
      if (/swiftshader|llvmpipe|software/i.test(gpuRenderer)) {
        throw new Error(`Refusing software GPU in verify-preview-matrix: ${gpuRenderer}`)
      }

      if (needDesktop3d) {
        const combatReady = await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 45000)
        if (!combatReady) failures.push('Desktop WebGPU combatReady timed out (>45s)')
      }

      const resizeDesktop = async (w, h) => {
        await notifyPause(page)
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
        await notifyPause(page)
      }

      // Lock Clear Daytime ('sun') before entering Desktop Free Flight so architectural checks
      // never depend on dynamic clock time-of-day.
      if (runCity) await setWeatherMode(page, 'sun', { inFlight: false })

      // Enter Desktop Free Flight at 1440x900
      await page.evalJson(`window.__arenaMetrics?.reset?.()`)
      await page.evalJson(`document.getElementById('explore').click()`)
      await waitCond(page, `((window.__arenaMetrics?.report?.()?.frames || 0) >= 5)`, 10000)
      await sleep(250)

      // --- Round 2 Check A: Desktop Free Flight Streaming Smoothness (q=2, Main-Thread WebGPU, 0 screenshots during timing) ---
      if (runCity) {
        await page.evalJson(`window.__arenaMetrics?.reset?.()`)
        const sweepWaypoints = [
          { name: 'wanchai', x: 138, y: 34, z: 88, yaw: 3.09, pitch: -0.06, vx: 0, vy: 0, vz: 8 },
          { name: 'central', x: -132, y: 42, z: 20, yaw: 3.13, pitch: -0.04, vx: -6, vy: 0, vz: 8 },
          { name: 'victoria-peak', x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18, vx: 0, vy: 0, vz: 4 },
        ]
        for (const wp of sweepWaypoints) {
          await page.evalJson(`window.__arenaDebug?.setPilotPose?.(${JSON.stringify({ ...wp, weapon: 5, passiveShield: 0 })})`)
          await sleep(1250)
        }
        const ffState = await page.evalJson(`(() => {
          const dq = window.__arenaDebug?.getQuality?.() ?? null
          const q = typeof dq === 'number'
            ? dq
            : (dq && typeof dq.q === 'number')
              ? dq.q
              : (typeof window.__arenaEngine?.quality === 'number'
                ? window.__arenaEngine.quality
                : (window.__arenaMetrics?.report?.()?.quality ?? null))
          return {
            backend: window.__arenaEngine?.backend,
            offscreenWorker: Boolean(window.__arenaEngine?.offscreenWorker),
            autoFitProfile: window.__arenaEngine?.autoFit?.profile || '',
            fallbackReason: window.__arenaEngine?.autoFit?.fallbackReason || '',
            quality: q,
            qualityDetail: dq,
            vramMb: window.__arenaEngine?.vramMb ?? null,
            report: window.__arenaMetrics?.report?.() ?? null,
          }
        })()`)
        summary.freeFlightStreaming = ffState
        if (ffState.backend !== 'webgpu') failures.push(`Desktop Free Flight expected webgpu, got ${ffState.backend}`)
        if (ffState.offscreenWorker) failures.push('Desktop Free Flight expected Main-Thread WebGPU (offscreenWorker === false)')
        if (ffState.autoFitProfile && ffState.autoFitProfile !== 'desktop-webgpu-main') {
          failures.push(`Desktop Free Flight expected autoFit.profile='desktop-webgpu-main', got '${ffState.autoFitProfile}'`)
        }
        if (Number(ffState.quality) !== 2) failures.push(`Desktop Free Flight dropped quality from q=2 to q=${ffState.quality} (fallback=${ffState.fallbackReason})`)
        if (Number(ffState.report?.freezes120 ?? 0) > 0) failures.push(`Desktop Free Flight streaming recorded ${ffState.report.freezes120} freeze(s) >= 120ms (maxMs=${ffState.report.maxMs})`)
        if (Number(ffState.report?.gpuDriverStalls50 ?? 0) > 0) failures.push(`Desktop Free Flight streaming recorded ${ffState.report.gpuDriverStalls50} >50ms gpu-driver-stall(s)`)
      }

      // --- Round 2 Check B: Daytime Wan Chai (HKCEC / Central Plaza) & Central (IFC2 / BoC / Admiralty) Luminance ---
      if (runCity) {
        await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: 138, y: 34, z: 88, yaw: 3.09, pitch: -0.06, vx: 0, vy: 0, vz: 0, weapon: 5, passiveShield: 0 })`)
        await sleep(600)
        const { buf: wcBuf, path: wcShot } = await capturePngBuffer(page, args.shotsDir, 'desktop-1440x900-wanchai-hkcec-day.png', { markPause: true })
        const wcLuma = analyzeRegionLuminance(wcBuf, { x0: 0.14, x1: 0.86, y0: 0.24, y1: 0.72 })

        await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: -132, y: 42, z: 20, yaw: 3.13, pitch: -0.04, vx: 0, vy: 0, vz: 0, weapon: 5, passiveShield: 0 })`)
        await sleep(600)
        const { buf: ctBuf, path: ctShot } = await capturePngBuffer(page, args.shotsDir, 'desktop-1440x900-central-ifc2-day.png', { markPause: true })
        const ctLuma = analyzeRegionLuminance(ctBuf, { x0: 0.14, x1: 0.86, y0: 0.24, y1: 0.72 })

        summary.surveyBuildingsDay = {
          wanchai: { ...wcLuma, shot: wcShot },
          central: { ...ctLuma, shot: ctShot },
        }
        if (wcLuma.medianLuma < 45 || wcLuma.meanLuma < 50 || wcLuma.pitchBlackPct > 25) {
          failures.push(`Daytime Wan Chai/HKCEC/Central Plaza survey buildings appear pitch-black: median=${wcLuma.medianLuma}, mean=${wcLuma.meanLuma}, pitchBlackPct=${wcLuma.pitchBlackPct}%`)
        }
        if (ctLuma.medianLuma < 45 || ctLuma.meanLuma < 50 || ctLuma.pitchBlackPct > 25) {
          failures.push(`Daytime Central/IFC2/BoC survey buildings appear pitch-black: median=${ctLuma.medianLuma}, mean=${ctLuma.meanLuma}, pitchBlackPct=${ctLuma.pitchBlackPct}%`)
        }
      }

      // --- Round 2 Check C: Victoria Peak (District 17 Peak Tower & Galleria) Day + Night ---
      if (runCity) {
        await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18, vx: 0, vy: 0, vz: 0, weapon: 5, passiveShield: 0 })`)
        let d17 = null
        const peakDeadline = Date.now() + 10000
        while (Date.now() < peakDeadline) {
          const distPayload = await page.evalJson(`window.__arenaDebug?.getDistricts?.() ?? window.__arenaEngine?.districts ?? null`)
          d17 = findDistrictState(distPayload, 17)
          if (d17 && d17.hasBase && d17.baseReady && d17.tier !== 'none') break
          await sleep(250)
        }
        const { buf: peakDayBuf, path: peakDayShot } = await capturePngBuffer(page, args.shotsDir, 'desktop-1440x900-victoria-peak-day.png', { markPause: true })
        const peakDayLuma = analyzeRegionLuminance(peakDayBuf, { x0: 0.18, x1: 0.82, y0: 0.26, y1: 0.74 })

        await setWeatherMode(page, 'night', { inFlight: true })
        await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18, vx: 0, vy: 0, vz: 0, weapon: 5, passiveShield: 0 })`)
        await sleep(2200)
        const { buf: peakNightBuf, path: peakNightShot } = await capturePngBuffer(page, args.shotsDir, 'desktop-1440x900-victoria-peak-night.png', { markPause: true })
        const peakNightLuma = analyzeRegionLuminance(peakNightBuf, { x0: 0.18, x1: 0.82, y0: 0.26, y1: 0.74 })

        summary.victoriaPeak = {
          district17: d17,
          day: { ...peakDayLuma, shot: peakDayShot },
          night: { ...peakNightLuma, shot: peakNightShot },
        }
        if (!d17 || !d17.hasBase || !d17.baseReady || d17.tier === 'none') {
          failures.push(`Victoria Peak District 17 failed to load/activate: ${JSON.stringify(d17)}`)
        }
        if (peakDayLuma.medianLuma < 40 || peakDayLuma.meanLuma < 45 || peakDayLuma.pitchBlackPct > 30) {
          failures.push(`Daytime Victoria Peak buildings appear dark/missing: median=${peakDayLuma.medianLuma}, mean=${peakDayLuma.meanLuma}, pitchBlackPct=${peakDayLuma.pitchBlackPct}%`)
        }
        if (peakNightLuma.p90Luma < 38 && peakNightLuma.litPixelPct < 1.5) {
          failures.push(`Nighttime Victoria Peak buildings appear vanished/unlit: p90=${peakNightLuma.p90Luma}, litPixelPct=${peakNightLuma.litPixelPct}%`)
        }

        // Restore daytime weather before Dynamic HUD audit & 5v5 Clash
        await setWeatherMode(page, 'sun', { inFlight: true })
        await sleep(1200)
      }

      // Desktop Free Flight dynamic HUD audit at 1440x900 & 2560x1440 (live #notice + 3-line .rchat-log + DESCEND + ICC)
      if (runHud) {
      const desktopViewports = [
        { name: 'desktop-1440x900', w: 1440, h: 900 },
        { name: 'desktop-2560x1440', w: 2560, h: 1440 },
      ]
      for (const vp of desktopViewports) {
        await resizeDesktop(vp.w, vp.h)
        await sleep(320)
        const prep = await page.evalJson(PREPARE_DYNAMIC_HUD_EXPR)
        if (prep?.posed) {
          await waitCond(page, `Boolean(window.__arenaHudRects?.bearing && window.__arenaHudRects?.flightWarning)`, 1500)
        }
        await sleep(240)
        const raw = await page.evalJson(COLLECT_DYNAMIC_HUD_EXPR)
        const evaluated = auditDynamicHudBoxes({
          width: raw.viewport[0],
          height: raw.viewport[1],
          boxes: raw.boxes,
          rchatLog: raw.rchatLog,
          chatLines: raw.chatLines,
        })
        const shot = await saveShot(page, args.shotsDir, `${vp.name}-dynamic-hud.png`, { markPause: true })
        summary.viewports.push({
          name: vp.name,
          viewport: raw.viewport,
          scrollOverflowX: raw.scrollOverflowX,
          boxCount: raw.boxCount,
          noticeVisible: raw.noticeVisible,
          flightWarningActive: Boolean(raw.flightWarning),
          bearingActive: Boolean(raw.bearing),
          visibleChatLines: evaluated.visibleChatLines,
          clippedChatLines: evaluated.clippedChatLines,
          chatClearsCenter: evaluated.chatClearsCenter,
          overflows: evaluated.overflows,
          overlaps: evaluated.overlaps,
          hangarVisible: raw.hangarVisible,
          shot,
        })
        if (raw.hangarVisible) failures.push(`${vp.name}: #hangar remained visible during active gameplay (hidden=${raw.hangarHiddenAttr}, display=${raw.hangarDisplay})`)
        if (raw.scrollOverflowX > 0) failures.push(`${vp.name}: horizontal scroll overflow ${raw.scrollOverflowX}px`)
        if (!raw.noticeVisible) failures.push(`${vp.name}: live #notice toast not visible during audit`)
        if (prep?.posed && (!raw.flightWarning || !raw.bearing)) {
          failures.push(`${vp.name}: expected simultaneous DESCEND flightWarning & ICC bearing (fw=${Boolean(raw.flightWarning)}, bearing=${Boolean(raw.bearing)})`)
        }
        if (evaluated.overflows.length) failures.push(`${vp.name}: element viewport overflow ${JSON.stringify(evaluated.overflows)}`)
        if (evaluated.overlaps.length) failures.push(`${vp.name}: HUD overlap ${JSON.stringify(evaluated.overlaps)}`)
        if (evaluated.clippedChatLines.length) failures.push(`${vp.name}: half-clipped chat line(s) in .rchat-log ${JSON.stringify(evaluated.clippedChatLines)}`)
        if (raw.rchatLog && !evaluated.chatClearsCenter) failures.push(`${vp.name}: .rchat-log invades center Gundam/reticle lane (right=${raw.rchatLog.right}, centerX=${raw.viewport[0] * 0.5})`)
      }
      }

      // Return to Hangar and enter 5v5 Kowloon Clash (#rules -> #type2 -> #drill)
      if (runClash) {
      await resizeDesktop(1440, 900)
      await sleep(250)
      await tapKey(page, 'Escape', 'Escape', 27)
      await sleep(350)
      await page.evalJson(`document.getElementById('rules').click()`)
      await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
      await page.evalJson(`document.getElementById('type2').click()`)
      await sleep(250)
      await page.evalJson(`document.getElementById('drill').click()`)
      await sleep(2200)

      // Clean 2s zero-screenshot combat telemetry window BEFORE capturing PNGs
      // (SKILL.md §7.8: never sample stalls across CDP Page.captureScreenshot GPU readbacks).
      await page.evalJson(`window.__arenaMetrics?.reset?.()`)
      const gShieldState = await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ passiveShield: 3 }) ?? null`)
      await tapKey(page, 'Digit2', '2', 50); await sleep(650)
      await tapKey(page, 'Digit3', '3', 51); await sleep(650)
      await tapKey(page, 'KeyR', 'r', 82); await sleep(800)
      const cleanReport = await page.evalJson(`window.__arenaMetrics?.report?.() ?? null`)
      await tapKey(page, 'KeyR', 'r', 82); await sleep(700) // Return to Heavy bank for w8/w5/w6 sweep

      // Sweep all 6 weapons with G passive side shield strictly ON (defaults ON in 5v5 Clash —
      // never blindly tap KeyG which toggles it OFF!). Force passiveShield: 3 via __arenaDebug.
      await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ passiveShield: 3 }) ?? null`)
      await sleep(250)
      await tapKey(page, 'Digit1', '1', 49); await sleep(450) // w8 Core Cannon (Heavy bank)
      const shotW8 = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-w8-core-gshield.png', { markPause: true })
      await tapKey(page, 'Digit2', '2', 50); await sleep(550) // w5 Linked Rifle
      const shot3p = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-linked-3p.png', { markPause: true })
      await tapKey(page, 'Digit3', '3', 51); await sleep(450) // w6 DRAGOONs
      const shotW6 = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-w6-dragoon-gshield.png', { markPause: true })
      await tapKey(page, 'Digit3', '3', 51); await sleep(350) // Toggle DRAGOON Mode 1 SWARM 4+4
      await tapKey(page, 'KeyV', 'v', 86); await sleep(450)   // 1P view
      const shot1p = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-dragoon-1p.png', { markPause: true })
      await tapKey(page, 'KeyV', 'v', 86); await sleep(350)   // Back to 3P
      await tapKey(page, 'KeyR', 'r', 82); await sleep(1200)  // Staged WoL transition (Mobility bank: w1/w2/w7)
      await tapKey(page, 'Digit1', '1', 49); await sleep(350) // w1 Dual Blades
      await tapKey(page, 'Digit2', '2', 50); await sleep(350) // w2 Twin Rifles
      await tapKey(page, 'Digit3', '3', 51); await sleep(450) // w7 Waist Railguns
      const shotW7 = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-w7-waist-gshield.png', { markPause: true })

      // Large-screen 2560x1440 5v5 capture
      await resizeDesktop(2560, 1440)
      await sleep(550)
      const shot2k = await saveShot(page, args.shotsDir, 'desktop-2560x1440-5v5-3p.png', { markPause: true })

      const clashRep = await page.evalJson(`({
        gpuRenderer: ${JSON.stringify(gpuRenderer)},
        backend: window.__arenaEngine?.backend,
        offscreenWorker: window.__arenaEngine?.offscreenWorker,
        vramMb: window.__arenaEngine?.vramMb,
        vram: window.__arenaEngine?.vram,
      })`)
      summary.clash5v5 = {
        ...clashRep,
        report: cleanReport,
        passiveShieldForced: gShieldState?.passiveShield ?? null,
        shots: [shotW8, shot3p, shotW6, shot1p, shotW7, shot2k].filter(Boolean),
      }
      if (clashRep.backend !== 'webgpu') failures.push(`Desktop 5v5 expected webgpu, got ${clashRep.backend}`)
      if (Number(clashRep.vramMb) > 520) failures.push(`Desktop 2560x1440 5v5 VRAM exceeded 520MB: ${clashRep.vramMb}MB`)
      const stalls50 = Number(cleanReport?.gpuDriverStalls50 ?? 0)
      if (stalls50 > 0) failures.push(`Desktop 5v5 recorded ${stalls50} >50ms gpu-driver-stall(s)`)
      }

      page.close()
      await chrome.browser.send('Target.closeTarget', { targetId }).catch(() => {})
    }

    if (summary.tslErrors.length) failures.push(`TSL errors/warnings (${summary.tslErrors.length}): ${summary.tslErrors[0]}`)
    if (summary.consoleErrors.length) failures.push(`Console errors (${summary.consoleErrors.length}): ${summary.consoleErrors[0]}`)

    const elapsedMs = performance.now() - started
    const stageName = (onlySet.size === 1 && onlySet.has('hud')) ? 'verifyMatrixHud' : 'verifyMatrixAll'
    appendPerfSample(stageName, elapsedMs, { only: args.only, ok: failures.length === 0 })
    console.log(JSON.stringify({ ok: failures.length === 0, only: args.only, elapsedSec: +(elapsedMs / 1000).toFixed(1), failures, summary }, null, 2))
    if (failures.length > 0) process.exitCode = 1
  } finally {
    await chrome.close()
    if (server) await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error('[verify-preview-matrix] FAIL:', err)
    process.exit(1)
  })
}
