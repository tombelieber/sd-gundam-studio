/**
 * Canonical All-Spec Hardware Performance Matrix & Real-WebKit Runner
 *
 * Covers ALL 4 mandatory spec classes across BOTH real browser engines on Apple Silicon Metal:
 *   1. `desktop`           — Desktop High-Res (`2560x1440 @ 1x` & `1280x720 @ 1x`, Chromium/Dawn `desktop-webgpu-main`)
 *   2. `laptop`            — Laptop Retina (`1512x982 @ 2x` / `1728x1028 @ 2x`, BOTH Chromium AND real Apple WebKit/Safari)
 *   3. `mobile-ios-safari` — Mobile iOS Safari (`844x390 @ 3x` / `874x402 @ 3x` / `402x874 @ 3x`, real Apple WebKit `ios-safari-webgpu-adaptive`)
 *   4. `mobile-chrome`     — Mobile Chrome (`iOS Chrome CriOS` on real Apple WebKit `844x390 @ 3x` + `Android Chrome` on Chromium `915x412 @ 2.625x` `1x` & `4x` CPU `android-webgpu-120`)
 *
 * Zero external npm dependencies in package.json; resolves Playwright WebKit dynamically on macOS Aqua hosts
 * and fails closed in restricted sandboxes before ever calling `webkit.launch()`.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

export const CHROMIUM_METAL_P_CORE_FEATURES =
  'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,MacAllowBackgroundingRenderProcesses,UseEcoQoSForBackgroundProcess'

/**
 * Canonical Chromium/Dawn Apple Silicon Metal launch arguments.
 * Always disables macOS Efficiency-Core background demotion (`MacAllowBackgroundingRenderProcesses`,
 * `UseEcoQoSForBackgroundProcess`) so headless/background Metal benchmarks run on P-cores at full speed.
 */
export function buildChromiumMetalArgs({
  headless = true,
  width = 1280,
  height = 720,
  userDataDir,
  extraArgs = [],
} = {}) {
  return [
    ...(headless ? ['--headless=new'] : []),
    '--use-gl=angle',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--enable-webgl',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    `--disable-features=${CHROMIUM_METAL_P_CORE_FEATURES}`,
    '--mute-audio',
    '--remote-debugging-port=0',
    ...(userDataDir ? [`--user-data-dir=${userDataDir}`] : []),
    `--window-size=${Math.max(320, Math.round(width))},${Math.max(240, Math.round(height))}`,
    ...extraArgs,
    'about:blank',
  ]
}

export const REQUIRED_SPEC_CLASSES = Object.freeze([
  'desktop',
  'laptop',
  'mobile-ios-safari',
  'mobile-chrome',
])

export const REQUIRED_BROWSER_ENGINES = Object.freeze([
  'chromium',
  'webkit',
])

export const USER_AGENTS = Object.freeze({
  macosChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  macosSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/135.0.0.0 Mobile/15E148 Safari/604.1',
  androidChrome: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
})

export const ALL_PERF_SPECS = Object.freeze({
  desktop1440p: Object.freeze({
    key: 'desktop1440p',
    specClass: 'desktop',
    browserEngine: 'chromium',
    expectedProfile: 'desktop-webgpu-main',
    title: 'Desktop 1440p Chrome (2560x1440 @ 1x)',
    width: 2560,
    height: 1440,
    dpr: 1,
    mobile: false,
    hasTouch: false,
    cpuRate: 1,
    targetHz: 120,
    ua: USER_AGENTS.macosChrome,
    platform: 'MacIntel',
    orientation: null,
  }),
  laptopChromeRetina: Object.freeze({
    key: 'laptopChromeRetina',
    specClass: 'laptop',
    browserEngine: 'chromium',
    expectedProfile: 'desktop-webgpu-main',
    title: 'Laptop MacBook Retina Chrome (1512x982 @ 2x)',
    width: 1512,
    height: 982,
    dpr: 2,
    mobile: false,
    hasTouch: false,
    cpuRate: 1,
    targetHz: 120,
    ua: USER_AGENTS.macosChrome,
    platform: 'MacIntel',
    orientation: null,
  }),
  laptopSafariRetina: Object.freeze({
    key: 'laptopSafariRetina',
    specClass: 'laptop',
    browserEngine: 'webkit',
    expectedProfile: 'desktop-webgpu-main',
    title: 'Laptop MacBook Retina Safari WebKit (1512x982 @ 2x)',
    width: 1512,
    height: 982,
    dpr: 2,
    mobile: false,
    hasTouch: false,
    cpuRate: 1,
    targetHz: 60,
    ua: USER_AGENTS.macosSafari,
    platform: 'MacIntel',
    orientation: null,
  }),
  mobileIosSafari: Object.freeze({
    key: 'mobileIosSafari',
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    expectedProfile: 'ios-safari-webgpu-adaptive',
    title: 'Mobile iPhone iOS Safari WebKit (844x390 @ 3x)',
    width: 844,
    height: 390,
    dpr: 3,
    mobile: true,
    hasTouch: true,
    cpuRate: 1,
    targetHz: 60,
    ua: USER_AGENTS.iphoneSafari,
    platform: 'iPhone',
    orientation: { type: 'landscapePrimary', angle: 90 },
  }),
  mobileIosSafariPortrait: Object.freeze({
    key: 'mobileIosSafariPortrait',
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    expectedProfile: 'ios-safari-webgpu-adaptive',
    title: 'Mobile iPhone iOS Safari Portrait WebKit (402x874 @ 3x)',
    width: 402,
    height: 874,
    dpr: 3,
    mobile: true,
    hasTouch: true,
    cpuRate: 1,
    targetHz: 60,
    ua: USER_AGENTS.iphoneSafari,
    platform: 'iPhone',
    orientation: { type: 'portraitPrimary', angle: 0 },
  }),
  mobileIosChrome: Object.freeze({
    key: 'mobileIosChrome',
    specClass: 'mobile-chrome',
    browserEngine: 'webkit',
    expectedProfile: 'ios-safari-webgpu-adaptive',
    title: 'Mobile iPhone iOS Chrome CriOS WebKit (844x390 @ 3x)',
    width: 844,
    height: 390,
    dpr: 3,
    mobile: true,
    hasTouch: true,
    cpuRate: 1,
    targetHz: 60,
    ua: USER_AGENTS.iphoneChrome,
    platform: 'iPhone',
    orientation: { type: 'landscapePrimary', angle: 90 },
  }),
  mobileAndroidChrome: Object.freeze({
    key: 'mobileAndroidChrome',
    specClass: 'mobile-chrome',
    browserEngine: 'chromium',
    expectedProfile: 'android-webgpu-120',
    title: 'Mobile Android Chrome 120Hz (915x412 @ 2.625x)',
    width: 915,
    height: 412,
    dpr: 2.625,
    mobile: true,
    hasTouch: true,
    cpuRate: 1,
    targetHz: 120,
    ua: USER_AGENTS.androidChrome,
    platform: 'Linux armv81',
    orientation: { type: 'landscapePrimary', angle: 90 },
  }),
  mobileAndroidChrome4x: Object.freeze({
    key: 'mobileAndroidChrome4x',
    specClass: 'mobile-chrome',
    browserEngine: 'chromium',
    expectedProfile: 'android-webgpu-120',
    title: 'Mobile Android Chrome 4x CPU (915x412 @ 2.625x, 4x CPU)',
    width: 915,
    height: 412,
    dpr: 2.625,
    mobile: true,
    hasTouch: true,
    cpuRate: 4,
    targetHz: 60,
    ua: USER_AGENTS.androidChrome,
    platform: 'Linux armv81',
    orientation: { type: 'landscapePrimary', angle: 90 },
  }),
})

export function inspectSystemLoad() {
  const cores = Math.max(1, os.cpus()?.length || 1)
  const [load1 = 0, load5 = 0, load15 = 0] = os.loadavg?.() || [0, 0, 0]
  return {
    cores,
    load1: +load1.toFixed(2),
    load5: +load5.toFixed(2),
    load15: +load15.toFixed(2),
    contended: load1 > Math.max(4, cores * 0.45),
  }
}

let activeDisplayHold = null

/**
 * Keeps macOS ProMotion `CVDisplayLink` awake (`60Hz` headless / `120Hz` headed) for the
 * lifetime of the current Node benchmark process (`caffeinate -u -w <pid>` auto-exits when
 * `<pid>` terminates, even on SIGKILL, preventing overnight 30Hz display-sleep false hitches).
 */
export function holdMacDisplayLink() {
  if (process.platform !== 'darwin') return () => {}
  if (activeDisplayHold) return activeDisplayHold
  let child = null
  try {
    child = spawn('/usr/bin/caffeinate', ['-u', '-w', String(process.pid)], {
      stdio: 'ignore',
    })
    child.unref?.()
  } catch {
    return () => {}
  }
  const release = () => {
    activeDisplayHold = null
    try { child?.kill('SIGTERM') } catch {}
  }
  activeDisplayHold = release
  return release
}

/**
 * Guard against restricted sandboxes (e.g. macOS Seatbelt workspace-write) where
 * localhost bind or GUI WindowServer access is blocked, preventing `webkit.launch()`
 * from aborting in `_RegisterApplication`.
 */
export async function assertGuiHostReady() {
  if (process.platform === 'darwin') {
    let session = ''
    try {
      session = execFileSync('launchctl', ['managername'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      session = ''
    }
    if (session && session !== 'Aqua') {
      throw new Error(`Refusing GUI/WebKit browser launch outside macOS Aqua session (got "${session}").`)
    }
  }
  await new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', err => reject(new Error(`Localhost socket bind blocked (${err?.code || err?.message || err}); refusing browser launch inside sandbox.`)))
    srv.listen(0, '127.0.0.1', () => srv.close(() => resolve()))
  })
  const firstHold = !activeDisplayHold
  holdMacDisplayLink()
  if (firstHold && process.platform === 'darwin') {
    await new Promise(r => setTimeout(r, 600))
  }
}

let cachedPlaywright = null

export function resolvePlaywrightModule() {
  if (cachedPlaywright) return cachedPlaywright
  const req = createRequire(import.meta.url)
  const candidates = []
  if (process.env.PLAYWRIGHT_MODULE_PATH) {
    candidates.push(process.env.PLAYWRIGHT_MODULE_PATH)
  }
  candidates.push('playwright', 'playwright-core')

  // Walk ancestor node_modules and sibling ~/dev/*/*/node_modules dynamically (zero hardcoded user paths).
  let cur = process.cwd()
  for (let depth = 0; depth < 6; depth++) {
    candidates.push(path.join(cur, 'node_modules', 'playwright'))
    const parent = path.dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  const devRoot = path.join(os.homedir(), 'dev')
  if (fs.existsSync(devRoot)) {
    try {
      for (const org of fs.readdirSync(devRoot)) {
        const orgDir = path.join(devRoot, org)
        let st
        try { st = fs.statSync(orgDir) } catch { continue }
        if (!st.isDirectory()) continue
        const directPw = path.join(orgDir, 'node_modules', 'playwright')
        if (fs.existsSync(directPw)) candidates.push(directPw)
        for (const repo of fs.readdirSync(orgDir)) {
          const repoPw = path.join(orgDir, repo, 'node_modules', 'playwright')
          if (fs.existsSync(repoPw)) candidates.push(repoPw)
        }
      }
    } catch {}
  }

  for (const modPath of candidates) {
    try {
      const mod = req(modPath)
      if (
        mod?.webkit &&
        typeof mod.webkit.launch === 'function' &&
        (typeof mod.webkit.executablePath !== 'function' || fs.existsSync(mod.webkit.executablePath()))
      ) {
        cachedPlaywright = mod
        return mod
      }
    } catch {}
  }
  throw new Error(
    'Playwright WebKit engine is required to benchmark Safari / iOS Safari / iOS Chrome specs on Metal GPU. ' +
    'Set PLAYWRIGHT_MODULE_PATH or install playwright webkit.'
  )
}

export async function launchWebKitBrowser({ headless = true } = {}) {
  await assertGuiHostReady()
  const pw = resolvePlaywrightModule()
  return pw.webkit.launch({ headless })
}

export const WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT = `(() => {
  window.__gpuUncapturedErrors = [];
  window.__gpuZeroSizeBuffers = [];
  window.__gpuDeviceLost = null;
  if (typeof GPUDevice !== 'undefined' && GPUDevice.prototype && GPUDevice.prototype.createBuffer) {
    const origCreateBuffer = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer = function (desc) {
      if (!(desc && desc.size > 0)) window.__gpuZeroSizeBuffers.push(desc ? desc.usage : -1);
      return origCreateBuffer.call(this, desc);
    };
  }
  if (navigator.gpu && typeof GPUAdapter !== 'undefined' && GPUAdapter.prototype && GPUAdapter.prototype.requestDevice) {
    const orig = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const dev = await orig.apply(this, args);
      try {
        dev.addEventListener('uncapturederror', ev => {
          window.__gpuUncapturedErrors.push(String(ev?.error?.message || ev?.error || 'uncapturederror'));
        });
        dev.lost?.then(info => { window.__gpuDeviceLost = String(info?.reason || 'lost') + ': ' + String(info?.message || ''); });
      } catch {}
      return dev;
    };
  }
})();`

/**
 * Browser-side JS snippet that merges pre-injected GPUDevice hooks (`window.__gpu*`)
 * with engine-reported WebGPU counters (`window.__arenaEngine`, incl. Offscreen Worker).
 */
export const READ_GPU_HEALTH_EXPR = `(() => {
  const hookErrs = Array.isArray(window.__gpuUncapturedErrors) ? window.__gpuUncapturedErrors : [];
  const eng = window.__arenaEngine || null;
  const engErrs = Number(eng?.gpuErrors || 0);
  const hookZero = Array.isArray(window.__gpuZeroSizeBuffers) ? window.__gpuZeroSizeBuffers.length : 0;
  const engZero = Number(eng?.zeroSizeBuffers || 0);
  const lost = window.__gpuDeviceLost || eng?.gpuDeviceLost || null;
  return {
    uncapturedCount: Math.max(hookErrs.length, Number.isFinite(engErrs) ? engErrs : 0),
    sampleErrors: hookErrs.slice(0, 5).concat(eng?.lastGpuError && !hookErrs.length ? [String(eng.lastGpuError)] : []),
    zeroSizeBuffers: Math.max(hookZero, Number.isFinite(engZero) ? engZero : 0),
    deviceLost: lost ? String(lost) : null,
  };
})()`
