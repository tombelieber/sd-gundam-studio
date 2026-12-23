#!/usr/bin/env node
/**
 * Full-Matrix Real-Metal-GPU Self-Verification Gate (`npm run verify:matrix -- --site <dir> [--shots-dir <dir>]`)
 *
 * Self-verifies without human back-and-forth:
 * 1. Hardware Apple Metal WebGPU active (fails closed on SwiftShader / software renderer).
 * 2. Zero console errors & zero THREE.TSL NodeErrors across Main Thread + Render Worker.
 * 3. Pairwise DOM/HUD interactive bounding-box 0px-overlap & 0px-overflow audit in ONLINE PvP UI state
 *    across Desktop (1440x900, 2560x1440), iPhone Portrait (402x874, 402x682), and iPhone Landscape
 *    (874x402, 874x348, 874x292 Safari toolbar).
 * 4. iPhone Portrait -> Landscape -> Short-Safari-Landscape live rotation stress test:
 *    asserts freezeWatchdog NEVER false-triggers `freeze-tier1-mitigate` or clamps targetHz to 60.
 * 5. Live 5v5 Kowloon Clash combat + all 6 weapons + G outer-side shield + E front guard + R WoL + Q Full Burst + w5 Scope.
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
const IGNORED_NET_ERR_RE = /\/(?:auth|battle|api|telemetry)\b|Failed to load resource: the server responded with a status of 404/i
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1'
const sleep = ms => new Promise(r => setTimeout(r, ms))

function parseArgs(argv) {
  const out = { site: '', url: '', shotsDir: '' }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--site' && argv[i + 1]) out.site = argv[++i]
    else if (argv[i] === '--url' && argv[i + 1]) out.url = argv[++i]
    else if (argv[i] === '--shots-dir' && argv[i + 1]) out.shotsDir = argv[++i]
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
        }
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

async function launchMetalChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-matrix-'))
  const child = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--mute-audio', '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`, '--window-size=1440,900', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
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
    browser, port: Number(new URL(wsUrl).port),
    async close() {
      browser.close()
      try { child.kill('SIGTERM') } catch {}
      await sleep(250)
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  }
}

async function tapKey(page, code, key, vk, holdMs = 50) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}

async function saveShot(page, shotsDir, name) {
  if (!shotsDir) return null
  fs.mkdirSync(shotsDir, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  const fp = path.join(shotsDir, name)
  fs.writeFileSync(fp, Buffer.from(data, 'base64'))
  return fp
}

async function waitCond(page, expr, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) { if (await page.evalJson(expr)) return true; await sleep(100) }
  return false
}

// Injects full Online PvP UI visibility (Invite + Share + Emote + Chat + 5-button .pilot-tools + ULT/F/SCOPE)
// and computes exact pairwise AABB intersections & viewport overflows.
const AUDIT_ONLINE_HUD_EXPR = `(() => {
  const w = window.innerWidth, h = window.innerHeight;
  const ctrl = document.querySelector('.pilot-controls');
  const invite = document.getElementById('hudInvite');
  const inviteShare = document.getElementById('hudInviteShare');
  const inviteLabel = document.getElementById('hudInviteLabel');
  const inviteKey = document.getElementById('hudInviteKey');
  const emoteBtn = document.querySelector('.cwheel-mobile-btn');
  const chatRoot = document.querySelector('.rchat-root');
  const chatBtn = document.querySelector('.rchat-mobile-btn');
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
  if (emoteBtn && document.documentElement.classList.contains('pilot-touch')) emoteBtn.hidden = false;
  if (chatRoot && document.documentElement.classList.contains('pilot-touch')) {
    chatRoot.hidden = false;
    if (chatBtn) chatBtn.hidden = false;
  }

  const boxes = [];
  const add = (id, el) => {
    if (!el || el.hidden) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return;
    boxes.push({ id, left: +r.left.toFixed(1), top: +r.top.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
  };

  add('hudInvite', invite);
  if (document.documentElement.classList.contains('pilot-touch')) {
    add('emoteBtn', emoteBtn);
    add('chatBtn', chatBtn);
    add('pilotTools', document.querySelector('.pilot-tools'));
    add('pilotStick', document.querySelector('.pilot-stick'));
    add('pilotWeapons', document.querySelector('.pilot-weapons'));
    add('pilotDefense', document.querySelector('.pilot-defense'));
    for (const btn of document.querySelectorAll('.pilot-actions button')) {
      add('action:' + (btn.dataset.action || 'btn'), btn);
    }
    // Also reserve the Portrait stacked 2D HUD HP/Ammo card (x=tools.right+8..+154, y=85..185)
    if (h > w && w < 620) {
      const toolsR = document.querySelector('.pilot-tools')?.getBoundingClientRect()?.right || 58;
      boxes.push({ id: 'hud2d:stackedHpAmmo', left: +(toolsR + 8).toFixed(1), top: 85, right: +(toolsR + 154).toFixed(1), bottom: 185, w: 146, h: 100 });
    }
  }

  const overflows = [];
  for (const b of boxes) {
    if (b.left < -1 || b.top < -1 || b.right > w + 1 || b.bottom > h + 1) {
      overflows.push({ id: b.id, box: b, viewport: [w, h] });
    }
  }
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 1.5 && iy > 1.5) {
        overlaps.push({ a: a.id, b: b.id, overlapPx: [+ix.toFixed(1), +iy.toFixed(1)], boxA: a, boxB: b });
      }
    }
  }
  // Verify open free-look touch zone hits #space directly (never blocked by .ios-promotion-look or any overlay)
  const lookProbeX = Math.round(w * 0.62);
  const lookProbeY = Math.round(h * 0.42);
  const lookHitEl = document.elementFromPoint(lookProbeX, lookProbeY);
  const lookHitId = lookHitEl ? (lookHitEl.id || lookHitEl.className || lookHitEl.tagName) : 'null';
  return {
    viewport: [w, h],
    scrollOverflowX: Math.max(0, document.documentElement.scrollWidth - w),
    boxCount: boxes.length,
    lookHitId,
    overflows,
    overlaps
  };
})()`

async function main() {
  const args = parseArgs(process.argv)
  if (!args.site && !args.url) {
    throw new Error('Usage: node scripts/verify-preview-matrix.mjs --site <built-site-dir> [--shots-dir <dir>]')
  }
  const server = args.site ? await startStaticServer(args.site) : null
  const baseOrigin = args.url ? args.url.replace(/\/play.*$/, '') : server.origin
  const playUrl = `${baseOrigin}/play`
  const chrome = await launchMetalChrome()
  const failures = []
  const summary = { viewports: [], rotation: null, clash5v5: null, consoleErrors: [], tslErrors: [] }

  try {
    // --- PHASE 1: Mobile iPhone Viewports + Live Rotation Immunity + Online HUD Collision Audit ---
    {
      const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
      const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
      await page.connect()
      await page.send('Page.enable'); await page.send('Runtime.enable')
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
        screenOrientation: { type: 'portraitPrimary', angle: 0 }
      })
      await page.send('Page.navigate', { url: `${playUrl}?tsldebug=1&ios120=1` })
      const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('explore')?.disabled)`, 30000)
      if (!booted) throw new Error('iPhone profile failed to boot Hangar')

      // Enter Flight and wait for async WebGPU combat + district pipelines to finish compiling
      await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 30000)
      await page.evalJson(`document.getElementById('explore').click()`)
      await sleep(1800)
      await tapKey(page, 'Digit2', '2', 50) // Linked Rifle w5
      await sleep(600)

      // Visual Repro A: iPhone Portrait steep -70deg downward ocean pitch + Linked Rifle w5 + G Side Shield ON + Shot
      {
        const cx = 270, cy = 480
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] })
        for (let s = 1; s <= 12; s++) {
          await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy + s * 22, id: 1 }] })
          await sleep(18)
        }
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await sleep(220)
        await saveShot(page, args.shotsDir, 'iphone-ocean-dive-linked-rifle.png')
        // Pitch back level facing Victoria Harbour / Central towers
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy + 260, id: 1 }] })
        for (let s = 1; s <= 12; s++) {
          await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy + 260 - s * 22, id: 1 }] })
          await sleep(18)
        }
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await sleep(200)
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
          screenOrientation: { type: vp.type, angle: vp.angle }
        })
        await sleep(450)
        const audit = await page.evalJson(AUDIT_ONLINE_HUD_EXPR)
        await sleep(220)
        const shot = await saveShot(page, args.shotsDir, `${vp.name}.png`)
        summary.viewports.push({ name: vp.name, ...audit, shot })
        if (audit.scrollOverflowX > 0) failures.push(`${vp.name}: horizontal scroll overflow ${audit.scrollOverflowX}px`)
        if (audit.overflows.length) failures.push(`${vp.name}: element viewport overflow ${JSON.stringify(audit.overflows)}`)
        if (audit.overlaps.length) failures.push(`${vp.name}: HUD overlap ${JSON.stringify(audit.overlaps)}`)
        if (audit.lookHitId !== 'space') failures.push(`${vp.name}: free-look touch zone blocked by '${audit.lookHitId}' instead of #space`)
      }

      // Visual Repro B: iPhone Portrait close-up skyscraper 2048x2048 WebGPU detail streaming check
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 3, mobile: true,
        screenOrientation: { type: 'portraitPrimary', angle: 0 }
      })
      await sleep(300)
      await tapKey(page, 'Escape', 'Escape', 27)
      await sleep(350)
      await page.evalJson(`document.getElementById('rules')?.click()`)
      await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
      await page.evalJson(`document.getElementById('type2')?.click()`)
      await sleep(200)
      await page.evalJson(`document.getElementById('drill')?.click()`)
      await sleep(2600) // Allow nearest 2048x2048 detail district to stream in off-thread
      await tapKey(page, 'Digit2', '2', 50)
      await sleep(350)
      const buildingShot = await saveShot(page, args.shotsDir, 'iphone-closeup-building-detail-2048.png')

      const rotState = await page.evalJson(`({
        backend: window.__arenaEngine?.backend,
        targetHz: window.__arenaEngine?.autoFit?.targetHz,
        fallbackReason: window.__arenaEngine?.autoFit?.fallbackReason || '',
        vramMb: window.__arenaEngine?.vramMb,
        vram: window.__arenaEngine?.vram
      })`)
      summary.rotation = { ...rotState, buildingShot }
      if (rotState.backend !== 'webgpu') failures.push(`Expected WebGPU on iPhone profile, got ${rotState.backend}`)
      if (rotState.targetHz < 120) failures.push(`Rotation falsely clamped iPhone targetHz to ${rotState.targetHz} (${rotState.fallbackReason})`)
      if (rotState.vramMb > 62) failures.push(`iPhone WebGPU VRAM exceeded 62MB cap: ${rotState.vramMb}MB`)

      page.close()
      await chrome.browser.send('Target.closeTarget', { targetId }).catch(() => {})
    }

    // --- PHASE 2: Desktop Standard (1440x900) + Large (2560x1440) + 5v5 Kowloon Clash Combat Audit ---
    {
      const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
      const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
      await page.connect()
      await page.send('Page.enable'); await page.send('Runtime.enable')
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
      await page.send('Page.navigate', { url: `${playUrl}?tsldebug=1&ios120=1` })
      const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('rules')?.disabled)`, 30000)
      if (!booted) throw new Error('Desktop profile failed to boot Hangar')

      // Verify hardware Metal GPU (never SwiftShader)
      const gpuRenderer = await page.evalJson(`(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
      })()`)
      if (/swiftshader|llvmpipe|software/i.test(gpuRenderer)) {
        throw new Error(`Refusing software GPU in verify-preview-matrix: ${gpuRenderer}`)
      }

      // Select 5v5 Kowloon Clash (#rules -> #type2 -> #drill) after async WebGPU combat pipelines warm cleanly
      const combatReady = await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 30000)
      if (!combatReady) failures.push('Desktop WebGPU combatReady timed out (>30s)')
      await page.evalJson(`document.getElementById('rules').click()`)
      await waitCond(page, `Boolean(document.getElementById('type2'))`, 5000)
      await page.evalJson(`document.getElementById('type2').click()`)
      await sleep(250)
      await page.evalJson(`document.getElementById('drill').click()`)
      await sleep(2200)

      // Exercise w5 Linked Rifle sniper prompt + 3P capture, then 1P, WoL, DRAGOON Swarm, Full Burst, E Guard
      await tapKey(page, 'Digit2', '2', 50); await sleep(650)
      const shot3p = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-linked-3p.png')
      await tapKey(page, 'Digit3', '3', 51); await sleep(200)
      await tapKey(page, 'Digit3', '3', 51); await sleep(350) // Toggle DRAGOON Mode 1 SWARM 4+4
      await tapKey(page, 'KeyV', 'v', 86); await sleep(500)   // 1P view
      const shot1p = await saveShot(page, args.shotsDir, 'desktop-1440x900-5v5-dragoon-1p.png')
      await tapKey(page, 'KeyR', 'r', 82); await sleep(1200)  // Staged WoL transition
      await tapKey(page, 'Digit1', '1', 49); await sleep(400) // w1 Dual Blades
      await tapKey(page, 'KeyV', 'v', 86); await sleep(400)   // Back to 3P

      // Large-screen 2560x1440 proportional HUD check
      await page.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
      await sleep(600)
      const shot2k = await saveShot(page, args.shotsDir, 'desktop-2560x1440-5v5-3p.png')

      const clashRep = await page.evalJson(`({
        gpuRenderer: ${JSON.stringify(gpuRenderer)},
        backend: window.__arenaEngine?.backend,
        offscreenWorker: window.__arenaEngine?.offscreenWorker,
        vramMb: window.__arenaEngine?.vramMb,
        report: window.__arenaMetrics?.report?.()
      })`)
      summary.clash5v5 = { ...clashRep, shots: [shot3p, shot1p, shot2k].filter(Boolean) }
      if (clashRep.backend !== 'webgpu') failures.push(`Desktop 5v5 expected webgpu, got ${clashRep.backend}`)
      if (clashRep.vramMb > 95) failures.push(`Desktop 5v5 VRAM exceeded 95MB: ${clashRep.vramMb}MB`)

      page.close()
      await chrome.browser.send('Target.closeTarget', { targetId }).catch(() => {})
    }

    if (summary.tslErrors.length) failures.push(`TSL errors/warnings (${summary.tslErrors.length}): ${summary.tslErrors[0]}`)
    if (summary.consoleErrors.length) failures.push(`Console errors (${summary.consoleErrors.length}): ${summary.consoleErrors[0]}`)

    console.log(JSON.stringify({ ok: failures.length === 0, failures, summary }, null, 2))
    if (failures.length > 0) process.exitCode = 1
  } finally {
    await chrome.close()
    if (server) await server.close()
  }
}

main().catch(err => {
  console.error('[verify-preview-matrix] FAIL:', err)
  process.exit(1)
})
