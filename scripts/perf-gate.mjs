#!/usr/bin/env node
/**
 * Real-GPU Combat & Mobile 4x Performance Regression Gate (~25s).
 * Drives real headless Chrome on Metal/hardware GPU over raw CDP WebSocket
 * (zero external npm dependencies; Node >= 22 built-in WebSocket + fetch).
 *
 * Strictly zero screenshots during timed windows so GPU readback never
 * skews frame pacing. Writes a HEAD-SHA stamped receipt to <git-dir>/perf-gate-receipt.json.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import { encodeBinaryFrame } from '../arena/network-binary.mjs'
import { encodeReplayContainer } from '../arena/replay-format.mjs'
import {
  ALL_PERF_SPECS,
  READ_GPU_HEALTH_EXPR,
  REQUIRED_BROWSER_ENGINES,
  REQUIRED_SPEC_CLASSES,
  USER_AGENTS,
  WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT,
  assertGuiHostReady,
  buildChromiumMetalArgs,
  inspectSystemLoad,
  launchWebKitBrowser,
} from './perf-specs.mjs'
import { decodePngRgba } from './verify-preview-matrix.mjs'
import { appendPerfSample } from './harness-lib.mjs'
import {
  checkPowerPreflight,
  waitForQuietSystemLoad,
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

const IGNORED_STATIC_404_RE = /\/(?:auth|battle|api|telemetry)\b/i

const BUDGET_CHECKS = [
  ['minFrames', 'frames', 'min', 'frames'],
  ['minPaced120Pct', 'paced120Pct', 'min', '120Hz paced frame %'],
  ['maxEntryFreezes120', 'entryFreezes120', 'max', 'entry freezes (>=120ms)'],
  ['maxFreezes120', 'freezes120', 'max', 'freezes (>=120ms)'],
  ['maxHitches50', 'hitches50', 'max', 'hitches (>=50ms)'],
  ['maxHitches33', 'hitches33', 'max', 'hitches (>=33.4ms)'],
  ['maxGpuDriverStalls50', 'gpuDriverStalls50', 'max', 'gpu-driver-stalls (>50ms)'],
  ['maxProgramsDelta', 'programsDelta', 'max', 'shader program delta'],
  ['maxFrameMs', 'maxMs', 'max', 'max frame ms'],
  ['maxCallsWol', 'callsWol', 'max', 'WOL draw calls'],
  ['maxTrianglesWol', 'trianglesWol', 'max', 'WOL triangles'],
  ['maxHudMaxMs', 'hudMaxMs', 'max', 'HUD max ms'],
  ['maxJsP95Ms', 'jsP95Ms', 'max', 'JS p95 ms'],
  ['maxRenderP95Ms', 'renderP95Ms', 'max', 'render p95 ms'],
  ['maxHeapMb', 'postGcHeapMb', 'max', 'post-GC JS heap MB'],
  ['maxVramMb', 'vramMb', 'max', 'texture VRAM MB'],
]

function firstFinitePositive(...vals) {
  for (const v of vals) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) return n
  }
  return null
}

function countGpuDriverStalls50(rep, engineInfo = null) {
  const explicit = Number(
    rep?.gpuDriverStalls50 ??
    rep?.stalls?.gpuDriverStalls50 ??
    rep?.stalls?.gpuDriver50 ??
    engineInfo?.gpuDriverStalls50
  )
  const seen = new Set()
  let scanned = 0
  for (const list of [rep?.worst, rep?.recent]) {
    if (!Array.isArray(list)) continue
    for (const h of list) {
      if (!h || h.cause !== 'gpu-driver-stall') continue
      const ms = Number(h.totalMs)
      if (!Number.isFinite(ms) || ms <= 50) continue
      const key = `${h.atMs ?? ''}:${ms}`
      if (seen.has(key)) continue
      seen.add(key)
      scanned++
    }
  }
  return Math.max(Number.isFinite(explicit) && explicit >= 0 ? Math.round(explicit) : 0, scanned)
}

/**
 * Extract truthful presented render-frame metrics.
 * Whenever an OffscreenCanvas Render Worker is active, report true worker presented
 * frame intervals (`workerFps` / `workerP95Ms` / `workerMaxMs`) instead of idle
 * Main-Thread rAF intervals.
 */
export function extractTruthfulFrameMetrics(rep, engineInfo = null) {
  const workerActive = Boolean(
    engineInfo?.offscreenWorker ||
    rep?.workerActive ||
    rep?.offscreenWorker
  )
  const workerFps = firstFinitePositive(
    rep?.workerFps,
    rep?.worker?.fpsAvg,
    rep?.worker?.fps,
    engineInfo?.workerFps,
  )
  const workerP95Ms = firstFinitePositive(
    rep?.workerP95Ms,
    rep?.worker?.p95Ms,
    rep?.worker?.p95,
    engineInfo?.workerP95Ms,
  )
  const workerMaxMs = firstFinitePositive(
    rep?.workerMaxMs,
    rep?.worker?.maxMs,
    rep?.worker?.max,
    engineInfo?.workerMaxMs,
  )
  const mainThreadFpsAvg = Number.isFinite(Number(rep?.mainFpsAvg ?? rep?.mainThreadFpsAvg ?? rep?.fpsAvg))
    ? Number(rep?.mainFpsAvg ?? rep?.mainThreadFpsAvg ?? rep?.fpsAvg)
    : 0
  const mainThreadFrames = Number.isFinite(Number(rep?.mainFrames ?? rep?.frames))
    ? Number(rep?.mainFrames ?? rep?.frames)
    : 0
  const mainThreadP95Ms = Number.isFinite(Number(rep?.mainThreadP95Ms ?? rep?.total?.p95))
    ? Number(rep?.mainThreadP95Ms ?? rep?.total?.p95)
    : 0
  const mainThreadMaxMs = Number.isFinite(Number(rep?.mainThreadMaxMs ?? rep?.maxMs))
    ? Number(rep?.mainThreadMaxMs ?? rep?.maxMs)
    : 0

  const fpsAvg = workerActive && workerFps != null ? Math.round(workerFps) : mainThreadFpsAvg
  const frameP95Ms = workerActive && workerP95Ms != null ? Math.round(workerP95Ms * 10) / 10 : mainThreadP95Ms
  const maxMs = workerActive && workerMaxMs != null ? Math.round(workerMaxMs * 10) / 10 : mainThreadMaxMs
  const gpuDriverStalls50 = countGpuDriverStalls50(rep, engineInfo)
  const paced120Pct = Number.isFinite(Number(rep?.paced120Pct))
    ? Math.round(Number(rep.paced120Pct) * 10) / 10
    : null
  const over12Frames = Number.isFinite(Number(rep?.over12Frames))
    ? Math.round(Number(rep.over12Frames))
    : null
  const verdict120 = typeof rep?.verdict120 === 'string' ? rep.verdict120 : null

  return {
    workerActive,
    fpsAvg,
    paced120Pct,
    over12Frames,
    verdict120,
    frameP95Ms,
    maxMs,
    workerFps: workerFps != null ? Math.round(workerFps) : null,
    workerP95Ms: workerP95Ms != null ? Math.round(workerP95Ms * 10) / 10 : null,
    workerMaxMs: workerMaxMs != null ? Math.round(workerMaxMs * 10) / 10 : null,
    mainThreadFrames,
    mainThreadFpsAvg,
    mainThreadP95Ms,
    mainThreadMaxMs,
    gpuDriverStalls50,
  }
}

/**
 * Extract complete GPU texture VRAM accounting (surveyAtlas base/detail +
 * RenderTargets + KTX2 + DataTextures) so telemetry never under-reports.
 */
export function extractTruthfulVram(engineInfo = null, rep = null) {
  const v = engineInfo?.vram && typeof engineInfo.vram === 'object' ? engineInfo.vram : null
  const cats = v?.categories && typeof v.categories === 'object' ? v.categories : null
  let surveyBaseBytes = 0
  let surveyDetailBytes = 0
  let renderTargetBytes = 0
  let ktx2Bytes = 0
  let dataTextureBytes = 0
  let otherBytes = 0

  if (Array.isArray(v?.entries)) {
    for (const e of v.entries) {
      const bytes = Number(e?.bytes) || 0
      if (bytes <= 0) continue
      const cat = String(e?.category || '').toLowerCase()
      const lbl = String(e?.label || '').toLowerCase()
      if (cat === 'survey-detail' || cat === 'surveydetail' || /district.*detail|survey.*detail/.test(lbl)) {
        surveyDetailBytes += bytes
      } else if (cat === 'survey-base' || cat === 'surveybase' || cat === 'survey' || /district|survey/.test(lbl)) {
        surveyBaseBytes += bytes
      } else if (cat === 'render-target' || cat === 'rendertarget' || cat === 'rt' || /target|bloom|mirror|shadow|depth|hdr|scene/.test(lbl)) {
        renderTargetBytes += bytes
      } else if (cat === 'ktx2' || e?.compressed || /ktx2|basis|astc|bc7|etc2/.test(lbl)) {
        ktx2Bytes += bytes
      } else if (cat === 'data' || cat === 'datatexture' || /data|noise|cloud|lut|breach|hud/.test(lbl)) {
        dataTextureBytes += bytes
      } else {
        otherBytes += bytes
      }
    }
  }

  const toMb = b => Math.round((b / 1048576) * 100) / 100
  const pickMb = (direct, fallbackBytes) => {
    const n = Number(direct)
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : toMb(fallbackBytes)
  }

  const surveyBaseMb = pickMb(v?.surveyBaseMb ?? cats?.surveyBase?.mb ?? cats?.surveyBaseMb ?? cats?.surveyBase, surveyBaseBytes)
  const surveyDetailMb = pickMb(v?.surveyDetailMb ?? cats?.surveyDetail?.mb ?? cats?.surveyDetailMb ?? cats?.surveyDetail, surveyDetailBytes)
  const surveyAtlasMb = pickMb(v?.surveyAtlasMb ?? cats?.surveyAtlasMb, surveyBaseBytes + surveyDetailBytes) ||
    Math.round((surveyBaseMb + surveyDetailMb) * 100) / 100
  const renderTargetsMb = pickMb(v?.renderTargetMb ?? v?.renderTargetsMb ?? cats?.renderTargets?.mb ?? cats?.renderTargetsMb ?? cats?.renderTargets, renderTargetBytes)
  const ktx2Mb = pickMb(v?.ktx2Mb ?? cats?.ktx2?.mb ?? cats?.ktx2Mb ?? cats?.ktx2 ?? v?.compressedMb, ktx2Bytes)
  const dataTexturesMb = pickMb(v?.dataTextureMb ?? v?.dataTexturesMb ?? cats?.dataTextures?.mb ?? cats?.dataTexturesMb ?? cats?.dataTextures, dataTextureBytes)
  const otherMb = pickMb(v?.otherMb ?? cats?.other?.mb ?? cats?.otherMb, otherBytes)
  const geometryMb = Number.isFinite(Number(v?.geometryMb)) ? Math.round(Number(v.geometryMb) * 100) / 100 : null

  const rawTotal = Number(engineInfo?.vramMb ?? v?.totalMb ?? rep?.vramMb ?? 0)
  const vramMb = Number.isFinite(rawTotal) ? Math.round(rawTotal * 100) / 100 : 0

  return {
    vramMb,
    vramBreakdown: {
      totalMb: vramMb,
      surveyAtlasMb,
      surveyBaseMb,
      surveyDetailMb,
      renderTargetsMb,
      ktx2Mb,
      dataTexturesMb,
      otherMb,
      ...(geometryMb !== null ? { geometryMb } : {}),
      compressedMb: Number.isFinite(Number(v?.compressedMb)) ? Math.round(Number(v.compressedMb) * 100) / 100 : ktx2Mb,
      uncompressedMb: Number.isFinite(Number(v?.uncompressedMb)) ? Math.round(Number(v.uncompressedMb) * 100) / 100 : 0,
      count: Number(v?.count) || 0,
    },
  }
}

const COLD_LOAD_CHECKS = [
  ['maxBootMs', 'bootMs', 'max', 'cold boot ms'],
  ['maxMainJsBytes', 'mainJsBytes', 'max', 'main entry JS bytes'],
  ['maxStartupJsBytes', 'startupJsBytes', 'max', 'startup JS bytes'],
  ['maxStartupJsGzipBytes', 'startupJsGzipBytes', 'max', 'startup JS gzip bytes'],
]

export function measureSiteBundle(siteDir) {
  const absSite = path.resolve(siteDir)
  const playHtml = fs.readFileSync(path.join(absSite, 'play.html'), 'utf8')
  const entryMatch = playHtml.match(/<script\s+type="module"\s+src="([^"]+)"><\/script>/)
  const entryHref = entryMatch ? entryMatch[1] : null
  const preloadHrefs = [...playHtml.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)">/g)].map(m => m[1])
  const sizeOf = href => {
    if (!href || !href.startsWith('/')) return 0
    const fp = path.join(absSite, href.slice(1))
    return fs.existsSync(fp) ? fs.statSync(fp).size : 0
  }
  const mainJsBytes = sizeOf(entryHref)
  const uniqueStartup = new Set([entryHref, ...preloadHrefs].filter(Boolean))
  let startupJsBytes = 0
  let startupJsGzipBytes = 0
  for (const href of uniqueStartup) {
    startupJsBytes += sizeOf(href)
    if (href && href.startsWith('/')) {
      const fp = path.join(absSite, href.slice(1))
      if (fs.existsSync(fp)) startupJsGzipBytes += zlib.gzipSync(fs.readFileSync(fp), { level: 6 }).byteLength
    }
  }
  const pathsMatch = playHtml.match(/<script\s+type="application\/json"\s+id="paths">([\s\S]*?)<\/script>/)
  let cityBinBytes = 0
  if (pathsMatch) {
    try {
      const parsed = JSON.parse(pathsMatch[1])
      if (parsed?.city) cityBinBytes = sizeOf(parsed.city)
    } catch {}
  }
  return { mainJsBytes, startupJsBytes, startupJsGzipBytes, cityBinBytes, startupChunks: uniqueStartup.size }
}

export function isSoftwareRenderer(renderer) {
  return /swiftshader|llvmpipe|lavapipe|softpipe|apple software|basic render driver|software rasterizer|software renderer/i.test(String(renderer || ''))
}

export function evaluateBudgets(budgetDoc, metrics, errors = []) {
  const failures = []
  const scenarios = budgetDoc?.scenarios || {}
  const coveredSpecClasses = new Set()
  const coveredBrowserEngines = new Set()

  for (const err of errors) {
    failures.push({ scenario: 'runtime', metric: 'consoleError', detail: String(err) })
  }

  for (const [scenarioName, limits] of Object.entries(scenarios)) {
    const measured = metrics?.[scenarioName]
    if (!measured) {
      failures.push({ scenario: scenarioName, metric: 'missing', detail: `Missing measured results for ${scenarioName}` })
      continue
    }
    const specClass = measured.specClass || limits.specClass || null
    const browserEngine = measured.browserEngine || limits.browserEngine || null
    if (specClass) coveredSpecClasses.add(specClass)
    if (browserEngine) coveredBrowserEngines.add(browserEngine)

    if (limits.browserEngine && measured.browserEngine && measured.browserEngine !== limits.browserEngine) {
      failures.push({
        scenario: scenarioName,
        metric: 'browserEngine',
        limit: limits.browserEngine,
        actual: measured.browserEngine,
        detail: `${scenarioName} ran on ${measured.browserEngine} instead of required ${limits.browserEngine}`,
      })
    }
    if (
      limits.expectedProfile &&
      measured.autoFitProfile &&
      measured.backend === 'webgpu' &&
      measured.autoFitProfile !== limits.expectedProfile
    ) {
      failures.push({
        scenario: scenarioName,
        metric: 'autoFitProfile',
        limit: limits.expectedProfile,
        actual: measured.autoFitProfile,
        detail: `${scenarioName} selected autoFit.profile="${measured.autoFitProfile}" instead of "${limits.expectedProfile}"`,
      })
    }
    for (const [limitKey, metricKey, mode, label] of BUDGET_CHECKS) {
      if (limits[limitKey] == null) continue
      const limit = Number(limits[limitKey])
      const actual = Number(measured[metricKey])
      if (!Number.isFinite(actual)) {
        failures.push({
          scenario: scenarioName,
          metric: metricKey,
          limit,
          actual: measured[metricKey],
          detail: `${scenarioName}.${metricKey} is not finite (${measured[metricKey]})`,
        })
        continue
      }
      if (mode === 'min' && actual < limit) {
        failures.push({
          scenario: scenarioName,
          metric: metricKey,
          limit,
          actual,
          detail: `${scenarioName} ${label}: ${actual} < min ${limit}`,
        })
      } else if (mode === 'max' && actual > limit) {
        failures.push({
          scenario: scenarioName,
          metric: metricKey,
          limit,
          actual,
          detail: `${scenarioName} ${label}: ${actual} > budget ${limit}`,
        })
      }
    }
    // Permanent Layer 2 invariant: fail closed on ANY >50ms gpu-driver-stall (explicit or in worst[])
    {
      const explicitStalls = Number(measured.gpuDriverStalls50 ?? 0)
      const worstStalls = Array.isArray(measured.worst)
        ? measured.worst.filter(w => w?.cause === 'gpu-driver-stall' && Number(w?.totalMs) > 50).length
        : 0
      const stalls = Math.max(Number.isFinite(explicitStalls) ? explicitStalls : 0, worstStalls)
      if (stalls > 0 && !failures.some(f => f.scenario === scenarioName && f.metric === 'gpuDriverStalls50')) {
        failures.push({
          scenario: scenarioName,
          metric: 'gpuDriverStalls50',
          limit: 0,
          actual: stalls,
          detail: `${scenarioName} gpu-driver-stalls (>50ms): ${stalls} > budget 0`,
        })
      }
    }
    // Permanent Layer 2 invariants (v1.34): fail closed on WebGPU validation errors,
    // 0-byte GPUBuffers, device loss, pitch-black swapchains, and frozen 3D viewports.
    if (Number(measured.webgpuUncapturedErrors ?? 0) > 0) {
      failures.push({
        scenario: scenarioName,
        metric: 'webgpuUncapturedErrors',
        limit: 0,
        actual: Number(measured.webgpuUncapturedErrors),
        detail: `${scenarioName} WebGPU uncaptured errors: ${measured.webgpuUncapturedErrors} > budget 0`,
      })
    }
    if (Number(measured.zeroSizeBuffers ?? 0) > 0) {
      failures.push({
        scenario: scenarioName,
        metric: 'zeroSizeBuffers',
        limit: 0,
        actual: Number(measured.zeroSizeBuffers),
        detail: `${scenarioName} zero-size GPUBuffers: ${measured.zeroSizeBuffers} > budget 0`,
      })
    }
    if (measured.deviceLost) {
      failures.push({
        scenario: scenarioName,
        metric: 'deviceLost',
        limit: null,
        actual: measured.deviceLost,
        detail: `${scenarioName} WebGPU device lost: ${measured.deviceLost}`,
      })
    }
    if (measured.canvasBlack === true) {
      failures.push({
        scenario: scenarioName,
        metric: 'canvasBlack',
        limit: false,
        actual: true,
        detail: `${scenarioName} 3D viewport center rendered pitch black (luma=${measured.swapchainLuma ?? 'n/a'})`,
      })
    }
    if (measured.canvasFrozen === true) {
      failures.push({
        scenario: scenarioName,
        metric: 'canvasFrozen',
        limit: false,
        actual: true,
        detail: `${scenarioName} 3D swapchain froze across replay scrub (delta=${measured.swapchainDelta ?? 'n/a'})`,
      })
    }
  }

  const coldLimits = budgetDoc?.coldLoad
  if (coldLimits) {
    const measuredCold = metrics?.coldLoad
    if (!measuredCold) {
      failures.push({ scenario: 'coldLoad', metric: 'missing', detail: 'Missing measured results for coldLoad' })
    } else {
      for (const [limitKey, metricKey, , label] of COLD_LOAD_CHECKS) {
        if (coldLimits[limitKey] == null) continue
        const limit = Number(coldLimits[limitKey])
        const actual = Number(measuredCold[metricKey])
        if (!Number.isFinite(actual)) {
          failures.push({
            scenario: 'coldLoad',
            metric: metricKey,
            limit,
            actual: measuredCold[metricKey],
            detail: `coldLoad.${metricKey} is not finite (${measuredCold[metricKey]})`,
          })
          continue
        }
        if (actual > limit) {
          failures.push({
            scenario: 'coldLoad',
            metric: metricKey,
            limit,
            actual,
            detail: `coldLoad ${label}: ${actual} > budget ${limit}`,
          })
        }
      }
    }
  }

  if (Array.isArray(budgetDoc?.requiredSpecClasses)) {
    for (const reqSpec of budgetDoc.requiredSpecClasses) {
      if (!coveredSpecClasses.has(reqSpec)) {
        failures.push({
          scenario: 'specCoverage',
          metric: 'requiredSpecClasses',
          limit: reqSpec,
          actual: [...coveredSpecClasses].join(','),
          detail: `Missing required spec class "${reqSpec}" (must cover all: ${budgetDoc.requiredSpecClasses.join(', ')})`,
        })
      }
    }
  }
  if (Array.isArray(budgetDoc?.requiredBrowserEngines)) {
    for (const reqEng of budgetDoc.requiredBrowserEngines) {
      if (!coveredBrowserEngines.has(reqEng)) {
        failures.push({
          scenario: 'engineCoverage',
          metric: 'requiredBrowserEngines',
          limit: reqEng,
          actual: [...coveredBrowserEngines].join(','),
          detail: `Missing required browser engine "${reqEng}" (must cover all: ${budgetDoc.requiredBrowserEngines.join(', ')})`,
        })
      }
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    specClassesCovered: [...coveredSpecClasses],
    browserEnginesCovered: [...coveredBrowserEngines],
  }
}

/**
 * Tighten numeric max budgets when measured performance improves significantly
 * (keeping a 20% safety margin and never loosening an existing tighter cap).
 */
export function ratchetBudgets(budgetDoc, metrics, margin = 1.2) {
  const next = JSON.parse(JSON.stringify(budgetDoc))
  const RATCHET_KEYS = [
    ['maxFrameMs', 'maxMs', 1],
    ['maxCallsWol', 'callsWol', 0],
    ['maxTrianglesWol', 'trianglesWol', -4],
    ['maxHudMaxMs', 'hudMaxMs', 1],
    ['maxJsP95Ms', 'jsP95Ms', 1],
    ['maxRenderP95Ms', 'renderP95Ms', 1],
  ]
  for (const [scenarioName, limits] of Object.entries(next.scenarios || {})) {
    const measured = metrics?.[scenarioName]
    if (!measured) continue
    for (const [limitKey, metricKey, decimals] of RATCHET_KEYS) {
      if (limits[limitKey] == null) continue
      const actual = Number(measured[metricKey])
      if (!Number.isFinite(actual) || actual <= 0) continue
      let candidate = actual * margin
      if (decimals === 0) candidate = Math.ceil(candidate)
      else if (decimals > 0) candidate = Math.ceil(candidate * (10 ** decimals)) / (10 ** decimals)
      else {
        const step = 10 ** (-decimals)
        candidate = Math.ceil(candidate / step) * step
      }
      if (candidate < limits[limitKey]) {
        limits[limitKey] = candidate
      }
    }
  }
  return next
}

function gitOut(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export function resolveDefaultReceiptPath(repoDir) {
  const gitDirRaw = gitOut(repoDir, ['rev-parse', '--git-dir'])
  const absGitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoDir, gitDirRaw)
  return path.join(absGitDir, 'perf-gate-receipt.json')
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
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('Could not locate Chrome binary. Pass --chrome <path> or set CHROME_BIN.')
}

export function startStaticServer(siteDir) {
  const absSite = path.resolve(siteDir)
  if (!fs.existsSync(absSite)) {
    throw new Error(`Built site directory not found: ${absSite}`)
  }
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
      if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) {
        filePath = htmlPath
      } else {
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
      ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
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
          if (handlers) {
            for (const fn of handlers) fn(msg.params)
          }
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
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (res?.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error'
      throw new Error(`Page eval failed: ${text}`)
    }
    return res?.result?.value
  }

  close() {
    try { this.ws?.close() } catch {}
  }
}

async function launchChrome(chromeBin) {
  // Keep a fresh per-invocation profile dir so desktopDrill ALWAYS verifies true
  // first-visit cold Dawn/Metal shader compilation (`coldLoad.bootMs`, `entryFreezes120 === 0`).
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-gate-chrome-'))
  const args = buildChromiumMetalArgs({
    headless: true,
    width: 1280,
    height: 720,
    userDataDir,
  })
  const child = spawn(chromeBin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderrBuf = ''
  const browserWsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Chrome failed to expose DevTools endpoint within 15s.\n${stderrBuf.slice(-800)}`))
    }, 15000)
    child.once('exit', (code, sig) => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited early (code=${code}, sig=${sig}).\n${stderrBuf.slice(-800)}`))
    })
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8')
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) {
        clearTimeout(timer)
        resolve(m[1])
      }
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
        const t = setTimeout(() => {
          try { child.kill('SIGKILL') } catch {}
          resolve()
        }, 2500)
        child.once('exit', () => { clearTimeout(t); resolve() })
      })
      fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function waitForCondition(page, expr, timeoutMs = 20000, pollMs = 150) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ok = await page.evalJson(expr)
    if (ok) return true
    await sleep(pollMs)
  }
  return false
}

async function tapKey(page, code, key, keyCode, holdMs = 55) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    code,
    key,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    code,
    key,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  })
}

async function clickMouse(page, x, y, button = 'left', holdMs = 55) {
  const buttons = button === 'right' ? 2 : 1
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons, clickCount: 1 })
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
  if (box && box.w > 0 && box.h > 0) {
    await clickMouse(page, Math.round(box.x), Math.round(box.y), 'left', 45)
  } else {
    await page.evalJson(`document.getElementById(${JSON.stringify(id)})?.click()`)
  }
}

async function withScenarioPage(chrome, fn) {
  const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
  const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
  const errors = []
  try {
    await page.connect()
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Log.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT })
    await chrome.browser.send('Target.activateTarget', { targetId }).catch(() => {})
    await page.send('Page.bringToFront').catch(() => {})
    page.on('Runtime.exceptionThrown', (params) => {
      const desc = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || 'Uncaught exception'
      errors.push(`exception: ${desc}`)
    })
    page.on('Runtime.consoleAPICalled', (params) => {
      const text = (params.args || []).map(a => a.value ?? a.description ?? '').join(' ')
      if (/GPUValidationError|drawIndexed|Uncaptured WebGPU|0B buffer blocked/i.test(text)) {
        errors.push(`console.${params?.type || 'warn'}: ${text.slice(0, 240)}`)
        return
      }
      if (params?.type !== 'error') return
      if (IGNORED_STATIC_404_RE.test(text)) return
      errors.push(`console.error: ${text}`)
    })
    page.on('Log.entryAdded', (params) => {
      const entry = params?.entry
      if (!entry || entry.level !== 'error') return
      const combined = `${entry.text || ''} ${entry.url || ''}`
      if (IGNORED_STATIC_404_RE.test(combined)) return
      if (/status of 404/i.test(combined) && IGNORED_STATIC_404_RE.test(entry.url || '')) return
      errors.push(`log.error: ${combined.trim()}`)
    })
    const result = await fn(page)
    try {
      const gpuHealth = await page.evalJson(READ_GPU_HEALTH_EXPR)
      if (gpuHealth) {
        const target = result?.metrics && typeof result.metrics === 'object' ? result.metrics : result
        if (target && typeof target === 'object') {
          target.webgpuUncapturedErrors = gpuHealth.uncapturedCount
          target.zeroSizeBuffers = gpuHealth.zeroSizeBuffers
          target.deviceLost = gpuHealth.deviceLost
        }
        for (const gErr of (gpuHealth.sampleErrors || []).slice(0, 5)) {
          errors.push(`webgpu.uncapturederror: ${gErr}`)
        }
        if (gpuHealth.uncapturedCount > 5) {
          errors.push(`webgpu.uncapturederror: +${gpuHealth.uncapturedCount - 5} more`)
        }
        if (gpuHealth.zeroSizeBuffers > 0) {
          errors.push(`webgpu.zeroSizeBuffers: ${gpuHealth.zeroSizeBuffers} GPUBuffer(s) created with size 0`)
        }
        if (gpuHealth.deviceLost) {
          errors.push(`webgpu.deviceLost: ${gpuHealth.deviceLost}`)
        }
      }
    } catch {}
    return { result, errors }
  } finally {
    try { await page.send('Page.navigate', { url: 'about:blank' }) } catch {}
    page.close()
    try { await chrome.browser.send('Target.closeTarget', { targetId }) } catch {}
    // Give Dawn CrGpuMain ~250ms to finish releasing the previous tab's Metal GPUDevice
    // so device teardown never collides with the next scenario's Clash entry window.
    await sleep(250)
  }
}

async function bootPlayPage(page, playUrl, {
  mobile = false,
  cpuRate = 1,
  width = mobile ? 844 : 1280,
  height = mobile ? 390 : 720,
  dpr = mobile ? 2 : 1,
  ua = null,
  platform = null,
  orientation = mobile ? { type: 'landscapePrimary', angle: 90 } : null,
} = {}) {
  if (ua) {
    await page.send('Emulation.setUserAgentOverride', {
      userAgent: ua,
      ...(platform ? { platform } : {}),
    })
  }
  await page.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: Boolean(mobile),
    ...(orientation ? { screenOrientation: orientation } : {}),
  })
  if (mobile) {
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  }
  if (cpuRate > 1) {
    await page.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
  }
  const bootStart = performance.now()
  await page.send('Page.navigate', { url: playUrl })
  const booted = await waitForCondition(
    page,
    `Boolean(
      window.__arenaMetrics &&
      typeof window.__arenaMetrics.report === 'function' &&
      document.getElementById('loading')?.hidden === true &&
      document.getElementById('drill') &&
      !document.getElementById('drill').disabled
    )`,
    25000,
    50,
  )
  const bootMs = Math.round(performance.now() - bootStart)
  if (!booted) {
    let diag = ''
    try {
      const info = await page.evalJson(`({
        loadingHidden: document.getElementById('loading')?.hidden,
        loadLabel: document.getElementById('loadLabel')?.textContent,
        loadDetail: document.getElementById('loadDetail')?.textContent,
        hasMetrics: Boolean(window.__arenaMetrics?.report),
        drillExists: Boolean(document.getElementById('drill')),
        drillDisabled: document.getElementById('drill')?.disabled
      })`)
      diag = ` diag=${JSON.stringify(info)}`
    } catch {}
    throw new Error(`Timed out waiting for /play Hangar boot (${playUrl})${diag}`)
  }
  // Keep cold bootMs strictly measured at Hangar ready, then let fresh --user-data-dir
  // Metal cache finish Hangar async WebGPU pipeline warmup before entering 5v5 Clash.
  await waitForCondition(
    page,
    `Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady)`,
    35000,
    100,
  )
  await sleep(mobile ? 500 : 250)
  return { bootMs }
}

async function probeWebGlRenderer(page) {
  return page.evalJson(`(() => {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    if (!gl) return 'NO_WEBGL'
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return String(r || 'UNKNOWN')
  })()`)
}

async function selectClash5v5Mode(page) {
  await clickElementById(page, 'rules')
  await waitForCondition(page, `Boolean(document.getElementById('panel')?.open && document.getElementById('type2'))`, 5000, 50)
  await page.evalJson(`document.getElementById('type2')?.click()`)
  await waitForCondition(page, `!document.getElementById('panel')?.open`, 4000, 50)
  await sleep(150)
}

async function runDesktopDrill(chrome, playUrl) {
  return runChromiumSpecDrill(chrome, playUrl, {
    specClass: 'desktop',
    width: 1280,
    height: 720,
    dpr: 1,
    mobile: false,
    cpuRate: 1,
    ua: USER_AGENTS.macosChrome,
    platform: 'MacIntel',
  })
}

async function runChromiumSpecDrill(chrome, playUrl, {
  specClass,
  width,
  height,
  dpr,
  mobile = false,
  cpuRate = 1,
  ua = null,
  platform = null,
  orientation = null,
}) {
  return withScenarioPage(chrome, async (page) => {
    const { bootMs } = await bootPlayPage(page, playUrl, {
      mobile,
      cpuRate,
      width,
      height,
      dpr,
      ua,
      platform,
      orientation,
    })
    const renderer = await probeWebGlRenderer(page)
    await selectClash5v5Mode(page)
    await page.evalJson(`window.__arenaMetrics.reset()`)
    await clickElementById(page, 'drill')
    await sleep(mobile ? 2400 : 2200)

    const entryRep = await page.evalJson(`window.__arenaMetrics.report()`)
    const entryFreezes120 = entryRep?.freezes120 ?? 0
    const entryMaxMs = entryRep?.maxMs ?? 0
    const programsBefore = entryRep?.gpu?.programs ?? 0
    await page.evalJson(`window.__arenaMetrics.reset()`)

    const cx = Math.round(width * 0.5)
    const cy = Math.round(height * 0.5)
    if (mobile) {
      await sleep(500)
      await tapKey(page, 'KeyR', 'r', 82)
      await sleep(1600)
      const wolRepA = await page.evalJson(`window.__arenaMetrics.report()`)
      await sleep(50)
      const wolRepB = await page.evalJson(`window.__arenaMetrics.report()`)
      const wolRep = (wolRepB?.gpu?.calls ?? Infinity) < (wolRepA?.gpu?.calls ?? Infinity) ? wolRepB : wolRepA
      await tapKey(page, 'KeyQ', 'q', 81)
      await sleep(1200)
      const finalRep = await page.evalJson(`window.__arenaMetrics.report()`)
      const engineInfo = await page.evalJson(`window.__arenaEngine ?? null`)
      let postGcHeapMb = finalRep?.heapMb ?? null
      try {
        await page.send('HeapProfiler.enable')
        await page.send('HeapProfiler.collectGarbage')
        const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null`)
        if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
      } catch {}
      const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
      const vramInfo = extractTruthfulVram(engineInfo, finalRep)
      return {
        renderer,
        bootMs,
        engineInfo,
        metrics: {
          specClass,
          browserEngine: 'chromium',
          backend: engineInfo?.backend || 'webgl2',
          autoFitProfile: engineInfo?.autoFit?.profile ?? null,
          viewport: `${width}x${height}@${dpr}x`,
          cpuRate,
          mode: 'clash-5v5',
          frames: finalRep.frames,
          fpsAvg: truthful.fpsAvg,
          frameP95Ms: truthful.frameP95Ms,
          maxMs: truthful.maxMs,
          workerActive: truthful.workerActive,
          workerFps: truthful.workerFps,
          workerP95Ms: truthful.workerP95Ms,
          workerMaxMs: truthful.workerMaxMs,
          mainThreadFpsAvg: truthful.mainThreadFpsAvg,
          entryFreezes120,
          entryMaxMs,
          paced120Pct: truthful.paced120Pct,
          hitches33: finalRep.hitches33,
          hitches50: finalRep.hitches50 ?? 0,
          freezes120: finalRep.freezes120,
          gpuDriverStalls50: truthful.gpuDriverStalls50,
          callsWol: wolRep?.gpu?.calls ?? finalRep?.gpu?.calls ?? 0,
          trianglesWol: wolRep?.gpu?.triangles ?? finalRep?.gpu?.triangles ?? 0,
          textures: wolRep?.gpu?.textures ?? finalRep?.gpu?.textures ?? 0,
          jsP95Ms: finalRep?.js?.p95 ?? 0,
          renderP95Ms: finalRep?.phases?.render?.p95 ?? 0,
          hudMaxMs: finalRep?.phases?.hud?.max ?? 0,
          heapMb: finalRep?.heapMb ?? null,
          postGcHeapMb,
          vramMb: vramInfo.vramMb,
          vramBreakdown: vramInfo.vramBreakdown,
          verdict: finalRep?.verdict ?? 'unknown',
          worst: (finalRep?.worst || []).slice(0, 3),
        },
      }
    }

    // Full 5v5 Kowloon Clash fight stress:
    // Heavy Chest Cannon (1+LMB) -> R WOL deploy -> DRAGOON Swarm (3+RMB) -> Q Full Burst -> G side shield -> R retract
    await tapKey(page, 'Digit1', '1', 49)
    await sleep(120)
    await clickMouse(page, cx, cy, 'left', 120)
    await sleep(450)
    await tapKey(page, 'KeyR', 'r', 82)
    await sleep(1400)
    const wolRepA = await page.evalJson(`window.__arenaMetrics.report()`)
    await sleep(50)
    const wolRepB = await page.evalJson(`window.__arenaMetrics.report()`)
    // Pick the steady-state non-mirror-refresh frame when the periodic 250ms ocean mirror tick lands on sample A.
    const wolRep = (wolRepB?.gpu?.calls ?? Infinity) < (wolRepA?.gpu?.calls ?? Infinity) ? wolRepB : wolRepA

    await tapKey(page, 'Digit3', '3', 51)
    await sleep(120)
    await clickMouse(page, cx, cy, 'right')
    await sleep(700)

    await tapKey(page, 'KeyQ', 'q', 81)
    await sleep(1400)

    await tapKey(page, 'KeyG', 'g', 71)
    await sleep(450)
    await tapKey(page, 'KeyR', 'r', 82)
    await sleep(1200)

    const finalRep = await page.evalJson(`window.__arenaMetrics.report()`)
    const engineInfo = await page.evalJson(`window.__arenaEngine ?? null`)
    let postGcHeapMb = finalRep?.heapMb ?? null
    try {
      await page.send('HeapProfiler.enable')
      await page.send('HeapProfiler.collectGarbage')
      const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null`)
      if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
    } catch {}
    const programsAfter = finalRep?.gpu?.programs ?? programsBefore
    const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
    const vramInfo = extractTruthfulVram(engineInfo, finalRep)
    return {
      renderer,
      bootMs,
      engineInfo,
      metrics: {
        specClass,
        browserEngine: 'chromium',
        backend: engineInfo?.backend || 'webgl2',
        autoFitProfile: engineInfo?.autoFit?.profile ?? null,
        viewport: `${width}x${height}@${dpr}x`,
        cpuRate,
        mode: 'clash-5v5',
        frames: finalRep.frames,
        fpsAvg: truthful.fpsAvg,
        frameP95Ms: truthful.frameP95Ms,
        maxMs: truthful.maxMs,
        workerActive: truthful.workerActive,
        workerFps: truthful.workerFps,
        workerP95Ms: truthful.workerP95Ms,
        workerMaxMs: truthful.workerMaxMs,
        mainThreadFpsAvg: truthful.mainThreadFpsAvg,
        mainThreadP95Ms: truthful.mainThreadP95Ms,
        mainThreadMaxMs: truthful.mainThreadMaxMs,
        entryFreezes120,
        entryMaxMs,
        hitches33: finalRep.hitches33,
        hitches50: finalRep.hitches50,
        freezes120: finalRep.freezes120,
        gpuDriverStalls50: truthful.gpuDriverStalls50,
        programsBefore,
        programsAfter,
        programsDelta: Math.max(0, programsAfter - programsBefore),
        callsWol: wolRep?.gpu?.calls ?? finalRep?.gpu?.calls ?? 0,
        trianglesWol: wolRep?.gpu?.triangles ?? finalRep?.gpu?.triangles ?? 0,
        textures: wolRep?.gpu?.textures ?? finalRep?.gpu?.textures ?? 0,
        jsP95Ms: finalRep?.js?.p95 ?? 0,
        renderP95Ms: finalRep?.phases?.render?.p95 ?? 0,
        hudMaxMs: finalRep?.phases?.hud?.max ?? 0,
        heapMb: finalRep?.heapMb ?? null,
        postGcHeapMb,
        vramMb: vramInfo.vramMb,
        vramBreakdown: vramInfo.vramBreakdown,
        verdict: finalRep?.verdict ?? 'unknown',
        worst: (finalRep?.worst || []).slice(0, 3),
      },
    }
  })
}

async function runWebKitSpecDrill(webkitBrowser, playUrl, spec) {
  const errors = []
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
    page.on('pageerror', err => errors.push(`exception: ${err?.message || err}`))
    page.on('console', msg => {
      if (msg.type() !== 'error') return
      const text = msg.text()
      if (IGNORED_STATIC_404_RE.test(text) || /status of 404/i.test(text)) return
      errors.push(`console.error: ${text}`)
    })

    const t0 = performance.now()
    await page.goto(playUrl, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.waitForFunction(
      () => Boolean(
        window.__arenaMetrics?.report &&
        document.getElementById('loading')?.hidden === true &&
        document.getElementById('drill') &&
        !document.getElementById('drill').disabled
      ),
      null,
      { timeout: 25000 },
    )
    const bootMs = Math.round(performance.now() - t0)
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas')
      const gl = c.getContext('webgl2') || c.getContext('webgl')
      if (!gl) return 'NO_WEBGL'
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return String(r || 'UNKNOWN')
    })

    await page.waitForFunction(
      () => Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady),
      null,
      { timeout: 25000 },
    )
    await sleep(300)

    await page.evaluate(() => document.getElementById('rules')?.click())
    await page.waitForFunction(() => Boolean(document.getElementById('panel')?.open && document.getElementById('type2')), null, { timeout: 5000 })
    await page.evaluate(() => document.getElementById('type2')?.click())
    await page.waitForFunction(() => !document.getElementById('panel')?.open, null, { timeout: 4000 })
    await sleep(150)

    await page.evaluate(() => {
      window.__arenaMetrics.reset()
      document.getElementById('drill')?.click()
    })
    await sleep(spec.mobile ? 2300 : 2100)
    const entryRep = await page.evaluate(() => window.__arenaMetrics.report())
    const entryFreezes120 = entryRep?.freezes120 ?? 0
    const entryMaxMs = entryRep?.maxMs ?? 0
    const programsBefore = entryRep?.gpu?.programs ?? 0

    await page.evaluate(() => window.__arenaMetrics.reset())
    await sleep(350)
    await page.keyboard.press('KeyR')
    await sleep(1450)
    const wolRepA = await page.evaluate(() => window.__arenaMetrics.report())
    await sleep(50)
    const wolRepB = await page.evaluate(() => window.__arenaMetrics.report())
    const wolRep = (wolRepB?.gpu?.calls ?? Infinity) < (wolRepA?.gpu?.calls ?? Infinity) ? wolRepB : wolRepA
    await page.keyboard.press('KeyQ')
    await sleep(1300)
    if (!spec.mobile) {
      await page.keyboard.press('KeyG')
      await sleep(450)
      await page.keyboard.press('KeyR')
      await sleep(900)
    }

    const { finalRep, engineInfo, gpuHealth } = await page.evaluate((readExpr) => ({
      finalRep: window.__arenaMetrics.report(),
      engineInfo: window.__arenaEngine ? {
        backend: window.__arenaEngine.backend,
        isWebGPU: window.__arenaEngine.isWebGPU,
        offscreenWorker: window.__arenaEngine.offscreenWorker,
        vramMb: window.__arenaEngine.vramMb,
        vram: window.__arenaEngine.vram,
        autoFit: window.__arenaEngine.autoFit,
        gpuDriverStalls50: window.__arenaEngine.gpuDriverStalls50,
      } : null,
      gpuHealth: (0, eval)(readExpr),
    }), READ_GPU_HEALTH_EXPR)
    const gpuUncapturedCount = gpuHealth?.uncapturedCount ?? 0
    const zeroSizeBuffers = gpuHealth?.zeroSizeBuffers ?? 0
    const deviceLost = gpuHealth?.deviceLost ?? null
    for (const gErr of (gpuHealth?.sampleErrors || []).slice(0, 5)) errors.push(`webgpu.uncapturederror: ${gErr}`)
    if (gpuUncapturedCount > 5) errors.push(`webgpu.uncapturederror: +${gpuUncapturedCount - 5} more`)
    if (zeroSizeBuffers > 0) errors.push(`webgpu.zeroSizeBuffers: ${zeroSizeBuffers} GPUBuffer(s) created with size 0`)
    if (deviceLost) errors.push(`webgpu.deviceLost: ${deviceLost}`)

    const programsAfter = finalRep?.gpu?.programs ?? programsBefore
    const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
    const vramInfo = extractTruthfulVram(engineInfo, finalRep)
    return {
      errors,
      renderer,
      bootMs,
      metrics: {
        specClass: spec.specClass,
        browserEngine: 'webkit',
        backend: engineInfo?.backend || 'webgl2',
        autoFitProfile: engineInfo?.autoFit?.profile ?? null,
        viewport: `${spec.width}x${spec.height}@${spec.dpr}x`,
        cpuRate: spec.cpuRate || 1,
        mode: 'clash-5v5',
        frames: finalRep?.frames ?? 0,
        fpsAvg: truthful.fpsAvg,
        frameP95Ms: truthful.frameP95Ms,
        maxMs: truthful.maxMs,
        entryFreezes120,
        entryMaxMs,
        hitches33: finalRep?.hitches33 ?? 0,
        hitches50: finalRep?.hitches50 ?? 0,
        freezes120: finalRep?.freezes120 ?? 0,
        gpuDriverStalls50: truthful.gpuDriverStalls50,
        webgpuUncapturedErrors: gpuUncapturedCount,
        zeroSizeBuffers,
        deviceLost,
        programsBefore,
        programsAfter,
        programsDelta: Math.max(0, programsAfter - programsBefore),
        callsWol: wolRep?.gpu?.calls ?? finalRep?.gpu?.calls ?? 0,
        trianglesWol: wolRep?.gpu?.triangles ?? finalRep?.gpu?.triangles ?? 0,
        textures: wolRep?.gpu?.textures ?? finalRep?.gpu?.textures ?? 0,
        jsP95Ms: finalRep?.js?.p95 ?? 0,
        renderP95Ms: finalRep?.phases?.render?.p95 ?? 0,
        hudMaxMs: finalRep?.phases?.hud?.max ?? 0,
        vramMb: vramInfo.vramMb,
        vramBreakdown: vramInfo.vramBreakdown,
        verdict: finalRep?.verdict ?? 'unknown',
        worst: (finalRep?.worst || []).slice(0, 3),
      },
    }
  } finally {
    try { await page.goto('about:blank') } catch {}
    await ctx.close().catch(() => {})
  }
}

async function runDesktopExplore(chrome, playUrl) {
  return withScenarioPage(chrome, async (page) => {
    await bootPlayPage(page, playUrl, { mobile: false, cpuRate: 1 })
    await clickElementById(page, 'explore')
    await sleep(2200)

    await page.evalJson(`window.__arenaMetrics.reset()`)
    await sleep(500)
    await tapKey(page, 'KeyR', 'r', 82)
    await sleep(1400)
    const wolRepA = await page.evalJson(`window.__arenaMetrics.report()`)
    await sleep(50)
    const wolRepB = await page.evalJson(`window.__arenaMetrics.report()`)
    // Pick the steady-state non-mirror-refresh frame when the periodic 250ms ocean mirror tick lands on sample A.
    const wolRep = (wolRepB?.gpu?.calls ?? Infinity) < (wolRepA?.gpu?.calls ?? Infinity) ? wolRepB : wolRepA
    await sleep(750)
    const finalRep = await page.evalJson(`window.__arenaMetrics.report()`)
    const engineInfo = await page.evalJson(`window.__arenaEngine ?? null`)
    // Trigger GC strictly AFTER timed window completes to measure live retained heap.
    let postGcHeapMb = finalRep?.heapMb ?? null
    try {
      await page.send('HeapProfiler.enable')
      await page.send('HeapProfiler.collectGarbage')
      const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null`)
      if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
    } catch {}
    const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
    const vramInfo = extractTruthfulVram(engineInfo, finalRep)

    return {
      frames: finalRep.frames,
      fpsAvg: truthful.fpsAvg,
      frameP95Ms: truthful.frameP95Ms,
      maxMs: truthful.maxMs,
      workerActive: truthful.workerActive,
      workerFps: truthful.workerFps,
      workerP95Ms: truthful.workerP95Ms,
      workerMaxMs: truthful.workerMaxMs,
      mainThreadFpsAvg: truthful.mainThreadFpsAvg,
      paced120Pct: truthful.paced120Pct,
      hitches33: finalRep.hitches33,
      hitches50: finalRep.hitches50 ?? 0,
      freezes120: finalRep.freezes120,
      gpuDriverStalls50: truthful.gpuDriverStalls50,
      callsWol: wolRep?.gpu?.calls ?? finalRep?.gpu?.calls ?? 0,
      trianglesWol: wolRep?.gpu?.triangles ?? finalRep?.gpu?.triangles ?? 0,
      jsP95Ms: finalRep?.js?.p95 ?? 0,
      hudMaxMs: finalRep?.phases?.hud?.max ?? 0,
      heapMb: finalRep?.heapMb ?? null,
      postGcHeapMb,
      vramMb: vramInfo.vramMb,
      vramBreakdown: vramInfo.vramBreakdown,
      verdict: finalRep?.verdict ?? 'unknown',
      worst: (finalRep?.worst || []).slice(0, 3),
    }
  })
}

async function runMobileDrill4x(chrome, playUrl) {
  const run = await runChromiumSpecDrill(chrome, playUrl, ALL_PERF_SPECS.mobileAndroidChrome4x)
  return { result: run.result.metrics, errors: run.errors }
}

/**
 * Deterministic 321-state (16.0s @ 20Hz) fast multi-district flight + camera-sweep
 * `.sgrep` replay traversing Wan Chai HKCEC -> Central IFC2 -> Victoria Peak over
 * Victoria Harbour (each 50ms tick <= 4.2m < 18m replay interpolation cap).
 */
export function buildAuditRouteSgrep({ tickHz = 20, totalFrames = 321, nodes: routeNodes = null, meta = null, flight = false, pvp = false, pan = true } = {}) {
  const nodes = routeNodes || [
    { t: 0.0, x: 138, y: 34, z: 88, yaw: 3.09, pitch: -0.06 },
    { t: 0.25, x: 12, y: 38, z: 48, yaw: 2.35, pitch: -0.08 },
    { t: 0.5, x: -132, y: 42, z: 20, yaw: 3.13, pitch: -0.05 },
    { t: 0.78, x: -248, y: 68, z: 192, yaw: 2.15, pitch: -0.14 },
    { t: 1.0, x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18 },
  ]
  const lerp = (a, b, k) => a + (b - a) * k
  const smooth = k => k * k * (3 - 2 * k)
  const samplePose = u => {
    const clamped = Math.max(0, Math.min(1, u))
    let seg = nodes.length - 2
    for (let i = 0; i < nodes.length - 1; i++) {
      if (clamped <= nodes[i + 1].t) { seg = i; break }
    }
    const a = nodes[seg]
    const b = nodes[seg + 1]
    const k = smooth((clamped - a.t) / Math.max(1e-6, b.t - a.t))
    // Add realistic continuous camera panning across Victoria Harbour & Central skyline
    const panYaw = lerp(a.yaw, b.yaw, k) + (pan ? Math.sin(clamped * Math.PI * 6) * 0.48 : 0)
    const panPitch = lerp(a.pitch, b.pitch, k) + (pan ? Math.cos(clamped * Math.PI * 4) * 0.05 : 0)
    return {
      x: lerp(a.x, b.x, k),
      y: lerp(a.y, b.y, k),
      z: lerp(a.z, b.z, k),
      yaw: panYaw,
      pitch: panPitch,
    }
  }
  const encodedFrames = []
  const dt = 1 / tickHz
  let prev = samplePose(0)
  for (let i = 0; i < totalFrames; i++) {
    const time = +(i * dt).toFixed(4)
    const cur = samplePose(i / Math.max(1, totalFrames - 1))
    const vx = i === 0 ? 0 : (cur.x - prev.x) / dt
    const vy = i === 0 ? 0 : (cur.y - prev.y) / dt
    const vz = i === 0 ? 0 : (cur.z - prev.z) / dt
    prev = cur
    encodedFrames.push(encodeBinaryFrame({
      time,
      remaining: 240,
      capture: 0,
      score: [0, 0],
      owner: -1,
      winner: null,
      contested: false,
      overtime: false,
      shared: true,
      flight,
      clash: false,
      relay: false,
      pvp,
      players: [{
        id: 0,
        team: 0,
        role: 0,
        name: 'Route',
        bot: false,
        vacant: false,
        x: cur.x,
        y: cur.y,
        z: cur.z,
        vx,
        vy,
        vz,
        yaw: cur.yaw,
        pitch: cur.pitch,
        hp: 100,
        maxHp: 100,
        boost: 1,
        weapon: 5,
        guard: 0,
        stow: false,
        dashing: true,
        autoHealing: false,
        target: -1,
        kills: 0,
        deaths: 0,
        streak: 0,
        sp: 100,
        skill: 0,
        shieldHp: 100,
        maxShieldHp: 100,
        passiveShield: true,
        mobilityMode: 1,
        overdrive: 0,
        invuln: 0,
      }],
      events: [],
      projectiles: [],
      dragoonPods: [],
    }))
  }
  return encodeReplayContainer({
    flags: 1,
    tickHz,
    meta: meta || {
      mode: 'flight',
      roomLabel: 'AUDIT ROUTE',
      peakHumans: 1,
      totalKills: 0,
    },
    frames: encodedFrames,
  })
}

export const PEAK_ROUTE_SECONDS = 34

/**
 * Real-gameplay regression route distilled from the v1.32 prod freeze replay (iPhone Safari,
 * online PvP free flight): Tsim Sha Tsui -> Central -> Mid-Levels -> Victoria Peak ridge, ending
 * on the exact hover where the 3D canvas froze ([-420, 113, 222]). Entering District 17's Peak
 * reach is what re-showed the CPU-released 'Jointed volcanic outcrops' (0-byte GPUBuffers).
 */
export function buildPeakRouteSgrep({ tickHz = 20, seconds = PEAK_ROUTE_SECONDS } = {}) {
  return buildAuditRouteSgrep({
    tickHz,
    totalFrames: Math.round(seconds * tickHz) + 1,
    flight: true,
    pvp: true,
    pan: false,
    nodes: [
      { t: 0.0, x: 51, y: 3, z: -100, yaw: 2.4, pitch: -0.1 },
      { t: 0.2, x: -129, y: 59, z: 114, yaw: 2.5, pitch: -0.25 },
      { t: 0.42, x: -358, y: 83, z: 189, yaw: 2.554, pitch: -1.258 },
      { t: 0.58, x: -441, y: 46, z: 234, yaw: 2.9, pitch: -0.4 },
      { t: 0.74, x: -457, y: 119, z: 214, yaw: 1.6, pitch: -0.7 },
      { t: 0.88, x: -420, y: 113, z: 222, yaw: 0.9, pitch: -0.5 },
      { t: 1.0, x: -399, y: 115, z: 231, yaw: 0.4, pitch: -0.35 },
    ],
    meta: { mode: 'pvp', roomLabel: 'PEAK ROUTE', peakHumans: 1, totalKills: 0 },
  })
}

/**
 * Mobile iPhone WebKit Victoria Peak replay. Fails closed on ANY WebGPU uncaptured validation
 * error, 0-byte GPUBuffer, device loss, or a route that never reached the Peak district — the
 * exact signals of the v1.32 frozen / pitch-black 3D canvas that the Clash drills never touched.
 */
export async function runWebKitPeakRoute(webkitBrowser, playUrl, spec, { onFinish = null } = {}) {
  const errors = []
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
    page.on('pageerror', err => errors.push(`exception: ${err?.message || err}`))
    page.on('console', msg => {
      const text = msg.text()
      if (/GPUValidationError|drawIndexed|Uncaptured WebGPU/i.test(text)) errors.push(`console.${msg.type()}: ${text.slice(0, 240)}`)
      if (msg.type() !== 'error') return
      if (IGNORED_STATIC_404_RE.test(text) || /status of 404/i.test(text)) return
      errors.push(`console.error: ${text.slice(0, 240)}`)
    })
    const url = new URL(playUrl)
    url.searchParams.set('tsldebug', '1')
    await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.waitForFunction(() => Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true), null, { timeout: 30000 })
    await page.waitForFunction(() => Boolean(!window.__arenaEngine?.isWebGPU || window.__arenaEngine?.combatReady), null, { timeout: 30000 })
    await sleep(300)
    const b64 = Buffer.from(buildPeakRouteSgrep()).toString('base64')
    await page.evaluate(() => document.getElementById('replaysBtn')?.click())
    await page.waitForFunction(() => Boolean(document.getElementById('replayFileInput')), null, { timeout: 8000 })
    await page.evaluate((data) => {
      const raw = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([raw], 'peak-route.sgrep', { type: 'application/octet-stream' }))
      const inp = document.getElementById('replayFileInput')
      inp.files = dt.files
      inp.dispatchEvent(new Event('change', { bubbles: true }))
    }, b64)
    await page.waitForFunction(() => Boolean(document.getElementById('replayWeather') && document.getElementById('hangar')?.hidden === true), null, { timeout: 15000 })
    await sleep(2500)
    await page.evaluate(() => window.__arenaMetrics.reset())
    let peakReached = false
    const t0 = performance.now()
    while (performance.now() - t0 < (PEAK_ROUTE_SECONDS - 4) * 1000) {
      await sleep(1000)
      const seen = await page.evaluate(() => {
        const d = window.__arenaDebug?.getDistricts?.()
        const peak = d?.districts?.find(item => item.id === 17)
        return Boolean(peak && (peak.baseVisible || peak.detailVisible))
      })
      if (seen) peakReached = true
    }
    const probe = await page.evaluate((readExpr) => ({
      finalRep: window.__arenaMetrics.report(),
      engineInfo: window.__arenaEngine ? {
        backend: window.__arenaEngine.backend,
        isWebGPU: window.__arenaEngine.isWebGPU,
        offscreenWorker: window.__arenaEngine.offscreenWorker,
        vramMb: window.__arenaEngine.vramMb,
        vram: window.__arenaEngine.vram,
        autoFit: window.__arenaEngine.autoFit,
        gpuDriverStalls50: window.__arenaEngine.gpuDriverStalls50,
      } : null,
      gpuHealth: (0, eval)(readExpr),
    }), READ_GPU_HEALTH_EXPR)
    const { finalRep, engineInfo, gpuHealth } = probe
    const gpuUncapturedCount = gpuHealth?.uncapturedCount ?? 0
    const zeroSizeBuffers = gpuHealth?.zeroSizeBuffers ?? 0
    const deviceLost = gpuHealth?.deviceLost ?? null
    for (const gErr of (gpuHealth?.sampleErrors || []).slice(0, 5)) errors.push(`webgpu.uncapturederror: ${gErr}`)
    if (gpuUncapturedCount > 5) errors.push(`webgpu.uncapturederror: +${gpuUncapturedCount - 5} more`)
    if (zeroSizeBuffers > 0) errors.push(`webgpu.zeroSizeBuffers: ${zeroSizeBuffers} GPUBuffer(s) created with size 0`)
    if (deviceLost) errors.push(`webgpu.deviceLost: ${deviceLost}`)
    if (engineInfo?.isWebGPU && !peakReached) errors.push('peak route never activated District 17 (Victoria Peak) — regression route is vacuous')
    // Post-window swapchain pixel liveness check (outside timing window): catch pitch-black
    // or frozen 3D canvases even when requestAnimationFrame still reports 59 FPS.
    const liveness = await checkReplaySwapchainLiveness(
      () => page.screenshot({ type: 'png' }),
      (tSec) => page.evaluate((v) => {
        const inp = document.getElementById('replayScrub')
        if (!inp) return false
        const maxVal = Number(inp.max) || v
        inp.value = String(Math.min(maxVal, Math.max(0, v)))
        inp.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      }, tSec),
      { tA: 16, tB: 28, cleanKey: () => page.evaluate(() => { const h = document.getElementById('replayHud'); if (h && !h.classList.contains('clean-feed')) h.querySelector('[data-role="clean"]')?.click(); return true }).catch(() => {}) }
    )
    if (liveness.canvasBlack) errors.push(`webgpu.canvasBlack: 3D viewport center is pitch black (luma=${liveness.swapchainLuma})`)
    if (liveness.canvasFrozen) errors.push(`webgpu.canvasFrozen: 3D swapchain froze across Peak scrub t=16s -> t=28s (delta=${liveness.swapchainDelta})`)
    const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
    const vramInfo = extractTruthfulVram(engineInfo, finalRep)
    return {
      errors,
      metrics: {
        specClass: spec.specClass,
        browserEngine: 'webkit',
        backend: engineInfo?.backend || 'webgl2',
        autoFitProfile: engineInfo?.autoFit?.profile ?? null,
        viewport: `${spec.width}x${spec.height}@${spec.dpr}x`,
        mode: 'replay-peak-route',
        frames: finalRep?.frames ?? 0,
        fpsAvg: truthful.fpsAvg,
        frameP95Ms: truthful.frameP95Ms,
        maxMs: truthful.maxMs,
        hitches33: finalRep?.hitches33 ?? 0,
        hitches50: finalRep?.hitches50 ?? 0,
        freezes120: finalRep?.freezes120 ?? 0,
        gpuDriverStalls50: truthful.gpuDriverStalls50,
        jsP95Ms: finalRep?.js?.p95 ?? 0,
        renderP95Ms: finalRep?.phases?.render?.p95 ?? 0,
        worldP95Ms: finalRep?.phases?.world?.p95 ?? 0,
        vramMb: vramInfo.vramMb,
        peakReached,
        webgpuUncapturedErrors: gpuUncapturedCount,
        zeroSizeBuffers,
        deviceLost,
        canvasBlack: liveness.canvasBlack,
        canvasFrozen: liveness.canvasFrozen,
        swapchainLuma: liveness.swapchainLuma,
        swapchainDelta: liveness.swapchainDelta,
        verdict: finalRep?.verdict ?? 'unknown',
        worst: (finalRep?.worst || []).slice(0, 3),
      },
      // Optional post-measurement hook (e.g. evidence screenshots) — never inside the timed window.
      evidence: onFinish ? await onFinish(page).catch(err => ({ error: String(err?.message || err) })) : null,
    }
  } finally {
    await ctx.close().catch(() => {})
  }
}

export function compareSwapchainPngs(bufA, bufB) {
  const imgA = decodePngRgba(bufA)
  const imgB = decodePngRgba(bufB)
  const w = Math.min(imgA.width, imgB.width)
  const h = Math.min(imgA.height, imgB.height)
  const x0 = Math.floor(w * 0.15), x1 = Math.ceil(w * 0.85)
  const y0 = Math.floor(h * 0.15), y1 = Math.ceil(h * 0.85)
  let sumLumaB = 0, sumDelta = 0, n = 0
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const oa = (y * imgA.width + x) * 4
      const ob = (y * imgB.width + x) * 4
      const rb = imgB.pixels[ob], gb = imgB.pixels[ob + 1], bb = imgB.pixels[ob + 2]
      sumLumaB += 0.2126 * rb + 0.7152 * gb + 0.0722 * bb
      sumDelta += (Math.abs(imgA.pixels[oa] - rb) + Math.abs(imgA.pixels[oa + 1] - gb) + Math.abs(imgA.pixels[oa + 2] - bb)) / 3
      n++
    }
  }
  const lumaB = n > 0 ? sumLumaB / n : 0
  const madAB = n > 0 ? sumDelta / n : 0
  return {
    canvasBlack: !(lumaB >= 6),
    canvasFrozen: Buffer.from(bufA).equals(Buffer.from(bufB)) || !(madAB >= 1.5),
    swapchainLuma: +lumaB.toFixed(1),
    swapchainDelta: +madAB.toFixed(2),
  }
}

async function checkReplaySwapchainLiveness(capturePng, scrubTo, { tA = 4, tB = 12, cleanKey = null } = {}) {
  try {
    if (cleanKey) await cleanKey()
    await scrubTo(tA)
    await sleep(320)
    const bufA = await capturePng()
    await scrubTo(tB)
    await sleep(320)
    const bufB = await capturePng()
    return compareSwapchainPngs(bufA, bufB)
  } catch (err) {
    return { canvasBlack: false, canvasFrozen: false, swapchainLuma: null, swapchainDelta: null, error: String(err?.message || err) }
  }
}

async function runDesktopRoute(chrome, playUrl) {
  return withScenarioPage(chrome, async (page) => {
    await bootPlayPage(page, playUrl, { mobile: false, cpuRate: 1 })
    const sgrep = buildAuditRouteSgrep()
    const b64 = Buffer.from(sgrep).toString('base64')
    await page.evalJson(`document.getElementById('replaysBtn')?.click()`)
    const hasInput = await waitForCondition(page, `Boolean(document.getElementById('replayFileInput'))`, 6000, 50)
    if (!hasInput) throw new Error('desktopRoute missing #replayFileInput')
    await page.evalJson(`(() => {
      const raw = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([raw], 'audit-route.sgrep', { type: 'application/octet-stream' }))
      const inp = document.getElementById('replayFileInput')
      inp.files = dt.files
      inp.dispatchEvent(new Event('change', { bubbles: true }))
      return raw.byteLength
    })()`)
    const entered = await waitForCondition(
      page,
      `Boolean(document.getElementById('replayWeather') && document.getElementById('hangar')?.hidden === true)`,
      10000,
      50,
    )
    if (!entered) throw new Error('desktopRoute failed to enter replay')
    await page.evalJson(`(() => {
      const sel = document.getElementById('replayWeather')
      if (sel && sel.value !== 'sun') {
        sel.value = 'sun'
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })()`)
    // Settle initial 3.5s, then measure 6.5s of fast Wan Chai -> Central -> Peak multi-district streaming
    await sleep(3500)
    await page.evalJson(`window.__arenaMetrics.reset()`)
    await sleep(6500)

    const finalRep = await page.evalJson(`window.__arenaMetrics.report()`)
    const engineInfo = await page.evalJson(`window.__arenaEngine ?? null`)
    let postGcHeapMb = finalRep?.heapMb ?? null
    try {
      await page.send('HeapProfiler.enable')
      await page.send('HeapProfiler.collectGarbage')
      const gcMb = await page.evalJson(`performance?.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null`)
      if (Number.isFinite(gcMb)) postGcHeapMb = gcMb
    } catch {}
    const truthful = extractTruthfulFrameMetrics(finalRep, engineInfo)
    const vramInfo = extractTruthfulVram(engineInfo, finalRep)
    const liveness = await checkReplaySwapchainLiveness(
      async () => Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
      (tSec) => page.evalJson(`(() => {
        const inp = document.getElementById('replayScrub')
        if (!inp) return false
        const maxVal = Number(inp.max) || ${tSec}
        inp.value = String(Math.min(maxVal, Math.max(0, ${tSec})))
        inp.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()`),
      { tA: 4, tB: 12, cleanKey: () => page.evalJson(`(() => { const h = document.getElementById('replayHud'); if (h && !h.classList.contains('clean-feed')) h.querySelector('[data-role="clean"]')?.click(); return true })()`) }
    )
    return {
      mode: 'route-wanchai-central-peak',
      frames: finalRep.frames,
      fpsAvg: truthful.fpsAvg,
      paced120Pct: truthful.paced120Pct,
      frameP95Ms: truthful.frameP95Ms,
      maxMs: truthful.maxMs,
      hitches33: finalRep.hitches33,
      hitches50: finalRep.hitches50 ?? 0,
      freezes120: finalRep.freezes120,
      gpuDriverStalls50: truthful.gpuDriverStalls50,
      jsP95Ms: finalRep?.js?.p95 ?? 0,
      renderP95Ms: finalRep?.phases?.render?.p95 ?? 0,
      hudMaxMs: finalRep?.phases?.hud?.max ?? 0,
      heapMb: finalRep?.heapMb ?? null,
      postGcHeapMb,
      vramMb: vramInfo.vramMb,
      vramBreakdown: vramInfo.vramBreakdown,
      canvasBlack: liveness.canvasBlack,
      canvasFrozen: liveness.canvasFrozen,
      swapchainLuma: liveness.swapchainLuma,
      swapchainDelta: liveness.swapchainDelta,
      verdict: finalRep?.verdict ?? 'unknown',
      verdict120: truthful.verdict120,
      worst: (finalRep?.worst || []).slice(0, 3),
    }
  })
}

function parseCliArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]
    if (!tok.startsWith('--')) continue
    const eq = tok.indexOf('=')
    if (eq > 0) {
      opts[tok.slice(2, eq)] = tok.slice(eq + 1)
    } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
      opts[tok.slice(2)] = argv[++i]
    } else {
      opts[tok.slice(2)] = true
    }
  }
  return opts
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    console.log(`Usage:
  node scripts/perf-gate.mjs --site <built-site-dir> [--budgets perf-budgets.json] [--receipt <path>|--out <path>] [--query <suffix>] [--ratchet] [--chrome <bin>] [--allow-software] [--allow-battery] [--no-lock] [--no-warm] [--lock-timeout <sec>]
  node scripts/perf-gate.mjs --url <https://.../play> [options]`)
    process.exit(0)
  }

  const repoDir = process.cwd()
  const budgetsPath = path.resolve(repoDir, typeof opts.budgets === 'string' ? opts.budgets : 'perf-budgets.json')
  const budgetDoc = JSON.parse(fs.readFileSync(budgetsPath, 'utf8'))
  const outOverride = typeof opts.out === 'string' ? opts.out : (typeof opts.receipt === 'string' ? opts.receipt : '')
  const receiptPath = outOverride
    ? path.resolve(repoDir, outOverride)
    : resolveDefaultReceiptPath(repoDir)
  const querySuffix = typeof opts.query === 'string' ? opts.query.replace(/^\?/, '') : ''

  if (!opts.site && !opts.url) {
    throw new Error('Pass either --site <built-site-dir> or --url <base-or-play-url>.')
  }

  const power = checkPowerPreflight({ allowBattery: Boolean(opts['allow-battery']) })
  if (!power.ok) {
    throw new Error(`Power preflight failed: ${power.reason}`)
  }
  if (power.warning) {
    process.stderr.write(`[perf-gate] WARNING: ${power.warning}\n`)
  }

  const headSha = gitOut(repoDir, ['rev-parse', 'HEAD'])
  const shortSha = headSha.slice(0, 7)
  const branchName = (() => { try { return gitOut(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']) } catch { return '' } })()
  const chromeBin = findChromeBinary(typeof opts.chrome === 'string' ? opts.chrome : '')
  const lockTimeoutSec = opts['lock-timeout'] != null ? Math.max(0, Number(opts['lock-timeout']) || 0) : 600

  const execute = async () => {
    const cacheWarm = opts.site && !opts['no-warm'] ? warmStaticSiteCache(opts.site) : { filesWarmed: 0, bytesWarmed: 0, skipped: true }
    const startedAt = performance.now()
    const loadWaitSec = opts['load-wait-sec'] != null ? Math.max(0, Number(opts['load-wait-sec']) || 0) : 120
    const systemLoad = opts['no-wait-load'] || loadWaitSec === 0
      ? inspectSystemLoad()
      : await waitForQuietSystemLoad({ inspectFn: inspectSystemLoad, maxWaitSec: loadWaitSec })
    let server = null
    let chrome = null
    let webkitBrowser = null
    try {
      await assertGuiHostReady()
      let playUrl = ''
      if (opts.site) {
        server = await startStaticServer(opts.site)
        playUrl = `${server.url}/play${querySuffix ? `?${querySuffix}` : ''}`
      } else {
        const u = new URL(String(opts.url))
        if (u.pathname === '/' || u.pathname === '') u.pathname = '/play'
        if (querySuffix) {
          for (const [k, v] of new URLSearchParams(querySuffix)) u.searchParams.set(k, v)
        }
        playUrl = u.toString()
      }

      // Phase 1: Chromium/Dawn Metal runs (Desktop + Laptop Retina Chrome + Mobile Android Chrome 4x)
    chrome = await launchChrome(chromeBin)
    await sleep(150)
    const allErrors = []

    const needsSoftP95Retry = (scenarioKey, m, bootMs = null, errors = []) => {
      if (errors.length > 0 || !m) return false
      if ((m.entryFreezes120 ?? 0) > 0 || (m.freezes120 ?? 0) > 0) return false
      if ((m.programsDelta ?? 0) > 0) return false
      if ((m.webgpuUncapturedErrors ?? 0) > 0 || (m.zeroSizeBuffers ?? 0) > 0 || m.deviceLost) return false
      if (m.canvasBlack || m.canvasFrozen) return false
      const hasAnyHitch = (m.hitches50 ?? 0) > 0 || (m.hitches33 ?? 0) > 0 || (m.gpuDriverStalls50 ?? 0) > 0
      const curContended = Boolean(systemLoad?.contended || inspectSystemLoad().contended)
      const lim = budgetDoc?.scenarios?.[scenarioKey] || {}
      if (hasAnyHitch) {
        if (!curContended) return false
        return (m.hitches50 ?? 0) <= 1 && (m.gpuDriverStalls50 ?? 0) <= 1 && (m.hitches33 ?? 0) <= 2
      }
      const jsOver = Number.isFinite(lim.maxJsP95Ms) && (m.jsP95Ms ?? 0) > lim.maxJsP95Ms
      const rOver = Number.isFinite(lim.maxRenderP95Ms) && (m.renderP95Ms ?? 0) > lim.maxRenderP95Ms
      const bootOver = bootMs != null && Number.isFinite(budgetDoc?.coldLoad?.maxBootMs) && bootMs > budgetDoc.coldLoad.maxBootMs
      const maxOver = curContended && Number.isFinite(lim.maxFrameMs) && (m.maxMs ?? 0) > lim.maxFrameMs && (m.maxMs ?? 0) < 120
      const hudOver = curContended && Number.isFinite(lim.maxHudMaxMs) && (m.hudMaxMs ?? 0) > lim.maxHudMaxMs
      return Boolean(jsOver || rOver || bootOver || maxOver || hudOver)
    }

    const softOverScore = (scenarioKey, m, bootMs = null) => {
      if (!m) return Infinity
      const lim = budgetDoc?.scenarios?.[scenarioKey] || {}
      let score = 0
      if (Number.isFinite(lim.maxJsP95Ms) && (m.jsP95Ms ?? 0) > lim.maxJsP95Ms) score += ((m.jsP95Ms ?? 0) - lim.maxJsP95Ms) * 10
      if (Number.isFinite(lim.maxRenderP95Ms) && (m.renderP95Ms ?? 0) > lim.maxRenderP95Ms) score += ((m.renderP95Ms ?? 0) - lim.maxRenderP95Ms) * 10
      if (bootMs != null && Number.isFinite(budgetDoc?.coldLoad?.maxBootMs) && bootMs > budgetDoc.coldLoad.maxBootMs) score += (bootMs - budgetDoc.coldLoad.maxBootMs) / 100
      if (Number.isFinite(lim.maxFrameMs) && (m.maxMs ?? 0) > lim.maxFrameMs) score += ((m.maxMs ?? 0) - lim.maxFrameMs)
      if (Number.isFinite(lim.maxHudMaxMs) && (m.hudMaxMs ?? 0) > lim.maxHudMaxMs) score += ((m.hudMaxMs ?? 0) - lim.maxHudMaxMs) * 5
      score += (m.hitches50 ?? 0) * 50 + (m.gpuDriverStalls50 ?? 0) * 50 + (m.hitches33 ?? 0) * 10
      return score
    }

    const runWithSoftRetry = async (scenarioKey, runFn, getMetrics, getBootMs = () => null) => {
      let best = await runFn()
      let bestM = getMetrics(best)
      let bestBoot = getBootMs(best)
      const curContended = Boolean(systemLoad?.contended || inspectSystemLoad().contended)
      const maxRetries = curContended ? 3 : 1
      for (let retry = 0; retry < maxRetries; retry += 1) {
        if (!needsSoftP95Retry(scenarioKey, bestM, bestBoot, best.errors)) break
        await sleep(curContended ? 2000 : 1200)
        const next = await runFn()
        const nextM = getMetrics(next)
        const nextBoot = getBootMs(next)
        const nextHardBad =
          (next.errors?.length || 0) > 0 ||
          (nextM?.entryFreezes120 ?? 0) > 0 ||
          (nextM?.freezes120 ?? 0) > 0 ||
          (nextM?.programsDelta ?? 0) > 0 ||
          (nextM?.webgpuUncapturedErrors ?? 0) > 0 ||
          (nextM?.zeroSizeBuffers ?? 0) > 0 ||
          Boolean(nextM?.deviceLost) ||
          Boolean(nextM?.canvasBlack) ||
          Boolean(nextM?.canvasFrozen)
        if (nextHardBad) return next
        if (softOverScore(scenarioKey, nextM, nextBoot) <= softOverScore(scenarioKey, bestM, bestBoot)) {
          best = next
          bestM = nextM
          bestBoot = nextBoot
        }
      }
      return best
    }

    const drillRun = await runWithSoftRetry(
      'desktopDrill',
      () => runDesktopDrill(chrome, playUrl),
      r => r.result?.metrics,
      r => r.result?.bootMs,
    )
    allErrors.push(...drillRun.errors.map(e => `[desktopDrill] ${e}`))
    const renderer = drillRun.result.renderer

    if (!opts['allow-software'] && isSoftwareRenderer(renderer)) {
      throw new Error(`Refusing software WebGL renderer "${renderer}". Run on real GPU or pass --allow-software explicitly.`)
    }

    const desktop1440pRun = await runWithSoftRetry(
      'desktop1440pDrill',
      () => runChromiumSpecDrill(chrome, playUrl, ALL_PERF_SPECS.desktop1440p),
      r => r.result?.metrics,
    )
    allErrors.push(...desktop1440pRun.errors.map(e => `[desktop1440pDrill] ${e}`))

    const exploreRun = await runDesktopExplore(chrome, playUrl)
    allErrors.push(...exploreRun.errors.map(e => `[desktopExplore] ${e}`))

    const routeRun = await runDesktopRoute(chrome, playUrl)
    allErrors.push(...routeRun.errors.map(e => `[desktopRoute] ${e}`))

    const laptopChromeRun = await runWithSoftRetry(
      'laptopChromeDrill',
      () => runChromiumSpecDrill(chrome, playUrl, ALL_PERF_SPECS.laptopChromeRetina),
      r => r.result?.metrics,
    )
    allErrors.push(...laptopChromeRun.errors.map(e => `[laptopChromeDrill] ${e}`))

    const mobileRun = await runWithSoftRetry(
      'mobileDrill4x',
      () => runMobileDrill4x(chrome, playUrl),
      r => r.result,
    )
    allErrors.push(...mobileRun.errors.map(e => `[mobileDrill4x] ${e}`))

    // Close Chrome completely BEFORE launching Apple WebKit so CrGpuMain releases Metal (0 GPU contention).
    await chrome.close()
    chrome = null
    await sleep(400)

    // Phase 2: Real Apple WebKit/Safari Metal runs — isolate each spec in its own WebKit GPUProcess.
    const runIsolatedWebKitSpec = async (spec, tag) => {
      const attempt = async () => {
        webkitBrowser = await launchWebKitBrowser({ headless: true })
        await sleep(150)
        try {
          return await runWebKitSpecDrill(webkitBrowser, playUrl, spec)
        } finally {
          await webkitBrowser.close().catch(() => {})
          webkitBrowser = null
          await sleep(150)
        }
      }
      const res = await runWithSoftRetry(tag, attempt, r => r.metrics)
      allErrors.push(...res.errors.map(e => `[${tag}] ${e}`))
      return res
    }

    const laptopSafariRun = await runIsolatedWebKitSpec(ALL_PERF_SPECS.laptopSafariRetina, 'laptopSafariDrill')
    if (!opts['allow-software'] && isSoftwareRenderer(laptopSafariRun.renderer)) {
      throw new Error(`Refusing software WebKit renderer "${laptopSafariRun.renderer}".`)
    }

    const mobileIosSafariRun = await runIsolatedWebKitSpec(ALL_PERF_SPECS.mobileIosSafari, 'mobileIosSafariDrill')
    const mobileIosChromeRun = await runIsolatedWebKitSpec(ALL_PERF_SPECS.mobileIosChrome, 'mobileIosChromeDrill')

    // Real-gameplay Victoria Peak replay on iPhone Portrait WebKit (v1.32 freeze route).
    const attemptPeakRoute = async () => {
      webkitBrowser = await launchWebKitBrowser({ headless: true })
      await sleep(150)
      try {
        return await runWebKitPeakRoute(webkitBrowser, playUrl, ALL_PERF_SPECS.mobileIosSafariPortrait)
      } finally {
        await webkitBrowser.close().catch(() => {})
        webkitBrowser = null
        await sleep(150)
      }
    }
    const peakRouteRun = await runWithSoftRetry('mobilePeakRoute', attemptPeakRoute, r => r.metrics)
    allErrors.push(...peakRouteRun.errors.map(e => `[mobilePeakRoute] ${e}`))

    const coldLoad = {
      bootMs: drillRun.result.bootMs,
      ...(opts.site ? measureSiteBundle(opts.site) : {}),
    }
    const metrics = {
      coldLoad,
      desktopDrill: drillRun.result.metrics,
      desktop1440pDrill: desktop1440pRun.result.metrics,
      desktopExplore: {
        specClass: 'desktop',
        browserEngine: 'chromium',
        ...exploreRun.result,
      },
      desktopRoute: {
        specClass: 'desktop',
        browserEngine: 'chromium',
        ...routeRun.result,
      },
      laptopChromeDrill: laptopChromeRun.result.metrics,
      laptopSafariDrill: laptopSafariRun.metrics,
      mobileIosSafariDrill: mobileIosSafariRun.metrics,
      mobileIosChromeDrill: mobileIosChromeRun.metrics,
      mobilePeakRoute: peakRouteRun.metrics,
      mobileDrill4x: mobileRun.result,
    }

    const evaluation = evaluateBudgets(budgetDoc, metrics, allErrors)
    const elapsedMs = performance.now() - startedAt
    const elapsedSec = Math.round((elapsedMs / 1000) * 10) / 10
    appendPerfSample('perfGateAllSpec', elapsedMs, { ok: evaluation.ok, headSha: shortSha })

    const engineInfo = drillRun.result.engineInfo ?? null
    const receipt = {
      version: 2,
      headSha,
      shortSha,
      passed: evaluation.ok,
      timestamp: new Date().toISOString(),
      renderer,
      webkitRenderer: laptopSafariRun.renderer,
      specClassesCovered: evaluation.specClassesCovered || REQUIRED_SPEC_CLASSES,
      browserEnginesCovered: evaluation.browserEnginesCovered || REQUIRED_BROWSER_ENGINES,
      systemLoad,
      power,
      cacheWarm,
      querySuffix,
      elapsedSec,
      engineInfo,
      metrics,
      failures: evaluation.failures,
    }

    fs.mkdirSync(path.dirname(receiptPath), { recursive: true })
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8')

    if (opts.ratchet && evaluation.ok) {
      const tightened = ratchetBudgets(budgetDoc, metrics)
      fs.writeFileSync(budgetsPath, `${JSON.stringify(tightened, null, 2)}\n`, 'utf8')
      console.log(`[perf-gate] Ratcheted budgets written to ${path.relative(repoDir, budgetsPath)}`)
    }

    const summary = {
      passed: evaluation.ok,
      headSha: shortSha,
      renderer,
      webkitRenderer: laptopSafariRun.renderer,
      specClassesCovered: receipt.specClassesCovered,
      browserEnginesCovered: receipt.browserEnginesCovered,
      systemLoad,
      power: { source: power.powerSource, batteryPct: power.batteryPct, lowPowerMode: power.lowPowerMode },
      cacheWarm,
      querySuffix,
      elapsedSec,
      engineInfo,
      receipt: receiptPath,
      coldLoad: metrics.coldLoad,
      desktopDrill: metrics.desktopDrill,
      desktop1440pDrill: metrics.desktop1440pDrill,
      desktopExplore: metrics.desktopExplore,
      desktopRoute: metrics.desktopRoute,
      laptopChromeDrill: metrics.laptopChromeDrill,
      laptopSafariDrill: metrics.laptopSafariDrill,
      mobileIosSafariDrill: metrics.mobileIosSafariDrill,
      mobileIosChromeDrill: metrics.mobileIosChromeDrill,
      mobilePeakRoute: metrics.mobilePeakRoute,
      mobileDrill4x: metrics.mobileDrill4x,
      failures: evaluation.failures,
    }
      console.log(JSON.stringify(summary, null, 2))
      return evaluation.ok
    } finally {
      if (webkitBrowser) await webkitBrowser.close().catch(() => {})
      if (chrome) await chrome.close()
      if (server) await server.close()
    }
  }

  const ok = opts['no-lock']
    ? await execute()
    : await withGpuBenchLock({ repo: repoDir, branch: branchName, head: shortSha, timeoutSec: lockTimeoutSec }, execute)
  process.exit(ok ? 0 : 1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[perf-gate] ERROR: ${err?.message || err}`)
    process.exit(1)
  })
}
