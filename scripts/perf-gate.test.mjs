import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { decodeReplayContainer } from '../arena/replay-format.mjs'
import { createReplayPlayer } from '../arena/replay-player.mjs'
import { BENCH_PROFILES, computeProfileDeltas, pctDelta } from './bench-5v5-vs-prod.mjs'
import { BENCH_120HZ_SPECS, evaluate120HzTarget, summarizeFrameIntervals } from './bench-120hz-target.mjs'
import { REQUIRED_BROWSER_ENGINES, REQUIRED_SPEC_CLASSES } from './perf-specs.mjs'
import {
  buildAuditRouteSgrep,
  evaluateBudgets,
  extractTruthfulFrameMetrics,
  extractTruthfulVram,
  isSoftwareRenderer,
  ratchetBudgets,
} from './perf-gate.mjs'
import {
  ORACLE_WAYPOINTS,
  buildWaypointSgrep,
  compareVisualOracle,
  encodePngRgba,
  evaluateCameraCadence,
  stitchSideBySidePng,
} from './verify-oracle.mjs'
import {
  analyzeRegionLuminance,
  auditDynamicHudBoxes,
  decodePngRgba,
  detectCenterVerticalCyanStreak,
} from './verify-preview-matrix.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUDGETS = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'perf-budgets.json'), 'utf8'))

const GOOD_METRICS = {
  coldLoad: {
    bootMs: 1680,
    mainJsBytes: 824,
    startupJsBytes: 3642947,
    cityBinBytes: 446082,
  },
  desktopDrill: {
    specClass: 'desktop',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 320,
    maxMs: 17.4,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    programsDelta: 0,
    callsWol: 113,
    trianglesWol: 1230000,
    jsP95Ms: 4.1,
    renderP95Ms: 1.4,
    hudMaxMs: 1.5,
    vramMb: 180,
  },
  desktop1440pDrill: {
    specClass: 'desktop',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 310,
    maxMs: 17.8,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    programsDelta: 0,
    callsWol: 112,
    trianglesWol: 1225000,
    jsP95Ms: 4.4,
    renderP95Ms: 1.8,
    hudMaxMs: 1.6,
    vramMb: 321,
  },
  desktopExplore: {
    specClass: 'desktop',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 150,
    maxMs: 17.0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    callsWol: 90,
    trianglesWol: 1450000,
  },
  desktopRoute: {
    specClass: 'desktop',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 390,
    maxMs: 17.2,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    jsP95Ms: 3.9,
    renderP95Ms: 1.6,
    hudMaxMs: 1.2,
    vramMb: 285,
  },
  laptopChromeDrill: {
    specClass: 'laptop',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 300,
    maxMs: 18.2,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    programsDelta: 0,
    callsWol: 112,
    trianglesWol: 1225000,
    jsP95Ms: 4.8,
    renderP95Ms: 1.9,
    hudMaxMs: 1.7,
    vramMb: 321,
  },
  laptopSafariDrill: {
    specClass: 'laptop',
    browserEngine: 'webkit',
    backend: 'webgpu',
    autoFitProfile: 'desktop-webgpu-main',
    frames: 180,
    maxMs: 24.0,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    programsDelta: 0,
    callsWol: 112,
    trianglesWol: 1225000,
    jsP95Ms: 8.2,
    renderP95Ms: 2.9,
    hudMaxMs: 2.0,
    vramMb: 321,
  },
  mobileIosSafariDrill: {
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    backend: 'webgpu',
    autoFitProfile: 'ios-safari-webgpu-adaptive',
    frames: 180,
    maxMs: 26.0,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    callsWol: 82,
    trianglesWol: 295000,
    hudMaxMs: 2.2,
    jsP95Ms: 7.4,
    renderP95Ms: 2.3,
    vramMb: 199,
  },
  mobileIosChromeDrill: {
    specClass: 'mobile-chrome',
    browserEngine: 'webkit',
    backend: 'webgpu',
    autoFitProfile: 'ios-safari-webgpu-adaptive',
    frames: 180,
    maxMs: 25.0,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    callsWol: 82,
    trianglesWol: 295000,
    hudMaxMs: 2.2,
    jsP95Ms: 7.8,
    renderP95Ms: 2.5,
    vramMb: 199,
  },
  mobilePeakRoute: {
    specClass: 'mobile-ios-safari',
    browserEngine: 'webkit',
    backend: 'webgpu',
    autoFitProfile: 'ios-safari-webgpu-adaptive',
    mode: 'replay-peak-route',
    frames: 1700,
    maxMs: 31.0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    peakReached: true,
    webgpuUncapturedErrors: 0,
    zeroSizeBuffers: 0,
  },
  mobileDrill4x: {
    specClass: 'mobile-chrome',
    browserEngine: 'chromium',
    backend: 'webgpu',
    autoFitProfile: 'android-webgpu-120',
    frames: 180,
    maxMs: 27.6,
    entryFreezes120: 0,
    hitches33: 0,
    hitches50: 0,
    gpuDriverStalls50: 0,
    freezes120: 0,
    callsWol: 100,
    trianglesWol: 355000,
    hudMaxMs: 2.4,
    jsP95Ms: 11.2,
    postGcHeapMb: 178,
    vramMb: 202,
  },
}

test('evaluateBudgets passes healthy v1.22 baseline metrics', () => {
  const res = evaluateBudgets(BUDGETS, GOOD_METRICS, [])
  assert.equal(res.ok, true, JSON.stringify(res.failures))
})

test('evaluateBudgets fails closed on freezes, shader compile deltas, draw call spikes, low frames, and runtime errors', () => {
  const bad = structuredClone(GOOD_METRICS)
  bad.coldLoad.bootMs = 5400
  bad.coldLoad.mainJsBytes = 5_674_143
  bad.desktopDrill.freezes120 = 1
  bad.desktopDrill.programsDelta = 2
  bad.desktopDrill.renderP95Ms = 3.2
  bad.desktopExplore.callsWol = 190
  bad.desktopRoute.hitches50 = 2
  bad.desktopRoute.jsP95Ms = 7.4
  bad.mobileDrill4x.hudMaxMs = 9.2
  bad.mobileDrill4x.trianglesWol = 980000
  bad.mobileDrill4x.postGcHeapMb = 320
  bad.mobileDrill4x.frames = 0

  const res = evaluateBudgets(BUDGETS, bad, ['[desktopDrill] exception: Boom'])
  assert.equal(res.ok, false)
  assert.ok(res.failures.some(f => f.metric === 'consoleError'))
  assert.ok(res.failures.some(f => f.scenario === 'coldLoad' && f.metric === 'bootMs'))
  assert.ok(res.failures.some(f => f.scenario === 'coldLoad' && f.metric === 'mainJsBytes'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'freezes120'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'programsDelta'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'renderP95Ms'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopExplore' && f.metric === 'callsWol'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopRoute' && f.metric === 'hitches50'))
  assert.ok(res.failures.some(f => f.scenario === 'desktopRoute' && f.metric === 'jsP95Ms'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'hudMaxMs'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'trianglesWol'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'postGcHeapMb'))
  assert.ok(res.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'frames'))
})

test('ratchetBudgets only tightens caps and never loosens existing budgets', () => {
  const next = ratchetBudgets(BUDGETS, GOOD_METRICS, 1.2)
  assert.ok(next.scenarios.desktopDrill.maxFrameMs <= BUDGETS.scenarios.desktopDrill.maxFrameMs)
  assert.ok(next.scenarios.desktopDrill.maxCallsWol <= BUDGETS.scenarios.desktopDrill.maxCallsWol)
  assert.ok(next.scenarios.mobileDrill4x.maxHudMaxMs < BUDGETS.scenarios.mobileDrill4x.maxHudMaxMs)

  const slower = structuredClone(GOOD_METRICS)
  slower.desktopDrill.maxMs = 23.5
  const nonLoosened = ratchetBudgets(BUDGETS, slower, 1.2)
  assert.equal(nonLoosened.scenarios.desktopDrill.maxFrameMs, BUDGETS.scenarios.desktopDrill.maxFrameMs)

  const routeBytes = buildAuditRouteSgrep()
  const decodedRoute = decodeReplayContainer(routeBytes)
  assert.equal(decodedRoute.frames.length, 321)
  assert.equal(decodedRoute.tickHz, 20)
  const routePlayer = createReplayPlayer(decodedRoute)
  const midSnap = routePlayer.sample(8.0)
  assert.ok(Number.isFinite(midSnap.me.x) && Number.isFinite(midSnap.me.yaw))
})

test('isSoftwareRenderer rejects SwiftShader/llvmpipe/Apple Software and allows Metal', () => {
  assert.equal(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))'), true)
  assert.equal(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)'), true)
  assert.equal(isSoftwareRenderer('Apple Software Renderer'), true)
  assert.equal(isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)'), false)
  assert.equal(isSoftwareRenderer('Apple GPU'), false)
})

test('evaluateBudgets & benchmark matrices enforce ALL specs (Desktop, Laptop, Mobile iOS Safari WebKit, Mobile Chrome CriOS/Android)', () => {
  // 1. Healthy all-spec metrics cover all 4 spec classes & both engines
  const okRes = evaluateBudgets(BUDGETS, GOOD_METRICS, [])
  assert.equal(okRes.ok, true, JSON.stringify(okRes.failures))
  for (const sc of REQUIRED_SPEC_CLASSES) assert.ok(okRes.specClassesCovered.includes(sc), `missing specClass ${sc}`)
  for (const eng of REQUIRED_BROWSER_ENGINES) assert.ok(okRes.browserEnginesCovered.includes(eng), `missing engine ${eng}`)

  // 2. Spoofing iOS Safari on Chromium instead of real WebKit fails closed
  const fakeSafariOnChrome = structuredClone(GOOD_METRICS)
  fakeSafariOnChrome.mobileIosSafariDrill.browserEngine = 'chromium'
  const fakeRes = evaluateBudgets(BUDGETS, fakeSafariOnChrome, [])
  assert.equal(fakeRes.ok, false)
  assert.ok(fakeRes.failures.some(f => f.scenario === 'mobileIosSafariDrill' && f.metric === 'browserEngine'))

  // 3. Wrong autoFitProfile (e.g. desktop-webgpu-worker instead of ios-safari-webgpu-adaptive or android-webgpu-120) fails closed
  const wrongProfile = structuredClone(GOOD_METRICS)
  wrongProfile.mobileDrill4x.autoFitProfile = 'desktop-webgpu-worker'
  const wrongProfRes = evaluateBudgets(BUDGETS, wrongProfile, [])
  assert.equal(wrongProfRes.ok, false)
  assert.ok(wrongProfRes.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'autoFitProfile'))

  // 4. Both bench-120hz-target and bench-5v5-vs-prod cover all 4 spec classes and both browser engines
  const hzSpecList = Object.values(BENCH_120HZ_SPECS)
  const b5SpecList = Object.values(BENCH_PROFILES)
  for (const sc of REQUIRED_SPEC_CLASSES) {
    assert.ok(hzSpecList.some(s => s.specClass === sc), `BENCH_120HZ_SPECS missing ${sc}`)
    assert.ok(b5SpecList.some(s => s.specClass === sc), `BENCH_PROFILES missing ${sc}`)
  }
  for (const eng of REQUIRED_BROWSER_ENGINES) {
    assert.ok(hzSpecList.some(s => s.browserEngine === eng), `BENCH_120HZ_SPECS missing ${eng}`)
    assert.ok(b5SpecList.some(s => s.browserEngine === eng), `BENCH_PROFILES missing ${eng}`)
  }
})

test('extractTruthfulFrameMetrics prefers presented worker intervals over idle Main-Thread rAF when Offscreen Worker is active', () => {
  const rep = {
    fpsAvg: 120,
    maxMs: 8.5,
    total: { p95: 8.4 },
    workerFps: 58.2,
    workerP95Ms: 18.7,
    workerMaxMs: 24.3,
    gpuDriverStalls50: 0,
    worst: [],
  }
  const res = extractTruthfulFrameMetrics(rep, { offscreenWorker: true })
  assert.equal(res.workerActive, true)
  assert.equal(res.fpsAvg, 58)
  assert.equal(res.frameP95Ms, 18.7)
  assert.equal(res.maxMs, 24.3)
  assert.equal(res.mainThreadFpsAvg, 120)
  assert.equal(res.gpuDriverStalls50, 0)

  // Main-thread WebGPU (e.g. iOS useWorker: false) uses direct main-thread render intervals
  const mt = extractTruthfulFrameMetrics({ fpsAvg: 118, maxMs: 12.1, total: { p95: 9.2 }, worst: [] }, { offscreenWorker: false })
  assert.equal(mt.workerActive, false)
  assert.equal(mt.fpsAvg, 118)
  assert.equal(mt.frameP95Ms, 9.2)
  assert.equal(mt.maxMs, 12.1)
})

test('evaluateBudgets fails closed on any >50ms gpu-driver-stall (explicit count or worst hitch)', () => {
  const badExplicit = structuredClone(GOOD_METRICS)
  badExplicit.desktopDrill.gpuDriverStalls50 = 1
  const res1 = evaluateBudgets(BUDGETS, badExplicit, [])
  assert.equal(res1.ok, false)
  assert.ok(res1.failures.some(f => f.scenario === 'desktopDrill' && f.metric === 'gpuDriverStalls50'))

  const badWorst = structuredClone(GOOD_METRICS)
  badWorst.mobileDrill4x.worst = [{ atMs: 4200, totalMs: 74.2, cause: 'gpu-driver-stall' }]
  const res2 = evaluateBudgets(BUDGETS, badWorst, [])
  assert.equal(res2.ok, false)
  assert.ok(res2.failures.some(f => f.scenario === 'mobileDrill4x' && f.metric === 'gpuDriverStalls50'))

  // A <=50ms hitch is not a >50ms gpu-driver-stall
  const okShort = structuredClone(GOOD_METRICS)
  okShort.desktopDrill.worst = [{ atMs: 1200, totalMs: 41.0, cause: 'gpu-driver-stall' }]
  const res3 = evaluateBudgets(BUDGETS, okShort, [])
  assert.equal(res3.ok, true)
})

test('extractTruthfulVram logs complete breakdown across surveyAtlas, RenderTargets, KTX2, and DataTextures', () => {
  const MB = 1048576
  const info = {
    vramMb: 86.5,
    vram: {
      totalMb: 86.5,
      compressedMb: 12.5,
      uncompressedMb: 74.0,
      count: 6,
      entries: [
        { label: 'District 2 base', category: 'survey-base', bytes: 8 * MB },
        { label: 'District 16 detail', category: 'survey-detail', bytes: 16 * MB },
        { label: 'DualBloom.near', category: 'render-target', bytes: 42 * MB },
        { label: 'sky.ktx2', category: 'ktx2', compressed: true, bytes: 12.5 * MB },
        { label: 'cloudField', category: 'data', bytes: 8 * MB },
      ],
    },
  }
  const out = extractTruthfulVram(info)
  assert.equal(out.vramMb, 86.5)
  assert.equal(out.vramBreakdown.surveyBaseMb, 8)
  assert.equal(out.vramBreakdown.surveyDetailMb, 16)
  assert.equal(out.vramBreakdown.surveyAtlasMb, 24)
  assert.equal(out.vramBreakdown.renderTargetsMb, 42)
  assert.equal(out.vramBreakdown.ktx2Mb, 12.5)
  assert.equal(out.vramBreakdown.dataTexturesMb, 8)
})

function encodeSyntheticRgbaPng(width, height, rgba) {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    crcTable[n] = c >>> 0
  }
  const crc32 = buf => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 4, 'ascii')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const raw = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y++) {
    const dst = y * (1 + width * 4)
    raw[dst] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, dst + 1)
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

test('detectCenterVerticalCyanStreak distinguishes clean blue ocean from a -80 deg vertical cyan streak', () => {
  const w = 200, h = 400
  const fillOcean = () => {
    const px = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = 28; px[i * 4 + 1] = 88; px[i * 4 + 2] = 148; px[i * 4 + 3] = 255
    }
    return px
  }
  // 1. Clean ocean dive -> no streak
  const cleanPng = encodeSyntheticRgbaPng(w, h, fillOcean())
  const decoded = decodePngRgba(cleanPng)
  assert.equal(decoded.width, w)
  assert.equal(decoded.height, h)
  const cleanRes = detectCenterVerticalCyanStreak(cleanPng)
  assert.equal(cleanRes.detected, false)

  // 2. Thin vertical cyan streak in top-center (x=100, y=40..150 = 111px > 16% of 400) -> detected!
  const badPx = fillOcean()
  for (let y = 40; y <= 150; y++) {
    for (let dx = -1; dx <= 1; dx++) {
      const o = (y * w + (100 + dx)) * 4
      badPx[o] = 110; badPx[o + 1] = 232; badPx[o + 2] = 255; badPx[o + 3] = 255
    }
  }
  const streakRes = detectCenterVerticalCyanStreak(encodeSyntheticRgbaPng(w, h, badPx))
  assert.equal(streakRes.detected, true)
  assert.ok(streakRes.bestRunPx >= 100)

  // 3. Short 20px HUD tick does not false-trigger
  const tickPx = fillOcean()
  for (let y = 80; y < 100; y++) {
    const o = (y * w + 100) * 4
    tickPx[o] = 110; tickPx[o + 1] = 232; tickPx[o + 2] = 255; tickPx[o + 3] = 255
  }
  assert.equal(detectCenterVerticalCyanStreak(encodeSyntheticRgbaPng(w, h, tickPx)).detected, false)
})

test('auditDynamicHudBoxes catches #notice/flightWarning overlaps, half-clipped chat lines, and center lane invasion', () => {
  const clean = auditDynamicHudBoxes({
    width: 402,
    height: 874,
    boxes: [
      { id: 'hud2d:stackedHpAmmo', left: 66, top: 86, right: 212, bottom: 174, w: 146, h: 88 },
      { id: 'notice', left: 80, top: 202, right: 322, bottom: 230, w: 242, h: 28 },
      { id: 'hud2d:flightWarning', left: 110, top: 240, right: 292, bottom: 270, w: 182, h: 30 },
      { id: 'hud2d:bearing', left: 120, top: 282, right: 282, bottom: 309, w: 162, h: 27 },
      { id: 'rchatLog', left: 18, top: 450, right: 164, bottom: 524, w: 146, h: 74 },
    ],
    rchatLog: { id: 'rchatLog', left: 18, top: 450, right: 164, bottom: 524, w: 146, h: 74 },
    chatLines: [
      { left: 18, top: 450, right: 164, bottom: 472, w: 146, h: 22 },
      { left: 18, top: 476, right: 164, bottom: 498, w: 146, h: 22 },
      { left: 18, top: 502, right: 164, bottom: 524, w: 146, h: 22 },
    ],
  })
  assert.equal(clean.overlaps.length, 0)
  assert.equal(clean.overflows.length, 0)
  assert.equal(clean.clippedChatLines.length, 0)
  assert.equal(clean.visibleChatLines, 3)
  assert.equal(clean.chatClearsCenter, true)

  const broken = auditDynamicHudBoxes({
    width: 402,
    height: 874,
    boxes: [
      { id: 'hud2d:stackedHpAmmo', left: 66, top: 85, right: 212, bottom: 185, w: 146, h: 100 },
      { id: 'notice', left: 80, top: 160, right: 322, bottom: 188, w: 242, h: 28 },
      { id: 'hud2d:flightWarning', left: 110, top: 250, right: 292, bottom: 280, w: 182, h: 30 },
      { id: 'hud2d:bearing', left: 120, top: 268, right: 282, bottom: 295, w: 162, h: 27 },
    ],
    rchatLog: { id: 'rchatLog', left: 10, top: 450, right: 220, bottom: 510, w: 210, h: 60 },
    chatLines: [
      { left: 12, top: 441, right: 216, bottom: 461, w: 204, h: 20 }, // half-clipped top line!
      { left: 12, top: 463, right: 216, bottom: 483, w: 204, h: 20 },
      { left: 12, top: 485, right: 216, bottom: 505, w: 204, h: 20 },
    ],
  })
  assert.ok(broken.overlaps.some(o => o.a === 'hud2d:stackedHpAmmo' && o.b === 'notice'))
  assert.ok(broken.overlaps.some(o => o.a === 'hud2d:flightWarning' && o.b === 'hud2d:bearing'))
  assert.equal(broken.clippedChatLines.length, 1)
  assert.equal(broken.clippedChatLines[0].topClipped, true)
  assert.equal(broken.chatClearsCenter, false)
})

test('analyzeRegionLuminance distinguishes lit daylight/night survey buildings from pitch-black broken towers', () => {
  const w = 120, h = 100
  const makeSolid = (r, g, b) => {
    const px = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255
    }
    return px
  }
  // 1. Healthy daylight concrete + glass towers -> high median/mean, 0% pitch-black
  const dayRes = analyzeRegionLuminance(encodeSyntheticRgbaPng(w, h, makeSolid(128, 142, 158)))
  assert.ok(dayRes.medianLuma >= 120 && dayRes.meanLuma >= 120 && dayRes.pitchBlackPct === 0)

  // 2. Pitch-black broken emissiveNode towers -> fails daytime check
  const blackRes = analyzeRegionLuminance(encodeSyntheticRgbaPng(w, h, makeSolid(5, 6, 8)))
  assert.ok(blackRes.medianLuma < 15 && blackRes.pitchBlackPct > 90)

  // 3. Nighttime Victoria Peak with lit tower windows over dark mountain -> passes night lit check
  const nightPx = makeSolid(12, 16, 26)
  for (let y = 35; y < 55; y++) {
    for (let x = 45; x < 75; x++) {
      const o = (y * w + x) * 4
      nightPx[o] = 220; nightPx[o + 1] = 195; nightPx[o + 2] = 130; nightPx[o + 3] = 255
    }
  }
  const nightRes = analyzeRegionLuminance(encodeSyntheticRgbaPng(w, h, nightPx))
  assert.ok(nightRes.p90Luma >= 100 && nightRes.litPixelPct >= 10)
})

test('bench-5v5-vs-prod covers Desktop Mac 2x + 1440p + iPhone 3x Portrait/Landscape + Mobile 4x and computes exact % deltas', () => {
  assert.equal(BENCH_PROFILES.desktopMac2x.width, 1728)
  assert.equal(BENCH_PROFILES.desktopMac2x.height, 1028)
  assert.equal(BENCH_PROFILES.desktopMac2x.dpr, 2)
  assert.equal(BENCH_PROFILES.desktop1440p.width, 2560)
  assert.equal(BENCH_PROFILES.desktop1440p.height, 1440)
  assert.equal(BENCH_PROFILES.iphonePortrait3x.width, 402)
  assert.equal(BENCH_PROFILES.iphonePortrait3x.height, 874)
  assert.equal(BENCH_PROFILES.iphonePortrait3x.dpr, 3)
  assert.equal(BENCH_PROFILES.iphoneLandscape3x.width, 874)
  assert.equal(BENCH_PROFILES.iphoneLandscape3x.height, 402)
  assert.equal(BENCH_PROFILES.iphoneLandscape3x.dpr, 3)
  assert.equal(pctDelta(100, 75), '-25.0%')
  const deltas = computeProfileDeltas(
    { coldBootMs: 2000, fpsAvg: 60, frameP95Ms: 16.0, maxMs: 40.0, vramMb: 120, gpuDriverStalls50: 3 },
    { coldBootMs: 1500, fpsAvg: 120, frameP95Ms: 8.0, maxMs: 16.0, vramMb: 90, gpuDriverStalls50: 0 },
  )
  assert.equal(deltas.coldBootMs, '-25.0%')
  assert.equal(deltas.fpsAvg, '+100.0%')
  assert.equal(deltas.frameP95Ms, '-50.0%')
  assert.equal(deltas.vramMb, '-25.0%')
  assert.equal(deltas.gpuDriverStalls50Diff, -3)
})

test('verify-oracle buildWaypointSgrep round-trips all 8 canonical waypoints through SGR1/SGF3 replay decoder', () => {
  assert.equal(ORACLE_WAYPOINTS.length, 8)
  for (const wp of ORACLE_WAYPOINTS) {
    const bytes = buildWaypointSgrep(wp)
    const decoded = decodeReplayContainer(bytes)
    assert.equal(decoded.frames.length, 2, `${wp.id} must have 2 frames`)
    const player = createReplayPlayer(decoded)
    const snap = player.sample(0)
    assert.equal(Boolean(snap.state.shared), Boolean(wp.shared), `${wp.id} shared flag mismatch`)
    assert.equal(Boolean(snap.state.clash), Boolean(wp.clash), `${wp.id} clash flag mismatch`)
    assert.ok(Math.abs(snap.me.x - wp.pose.x) < 0.05, `${wp.id} x mismatch`)
    assert.ok(Math.abs(snap.me.y - wp.pose.y) < 0.05, `${wp.id} y mismatch`)
    assert.ok(Math.abs(snap.me.z - wp.pose.z) < 0.05, `${wp.id} z mismatch`)
    if (wp.clash) {
      assert.equal(snap.activePlayers.length, 10, 'Kowloon 5v5 clash waypoint must spawn 10 pilots')
      assert.equal(snap.me.mobilityMode, 1)
      assert.notEqual(snap.me.passiveShield, false)
    }
  }
})

test('verify-oracle compareVisualOracle catches dark-collapse and missing-structure collapse while ignoring sky-only variance', () => {
  const w = 160, h = 120
  const makeCity = ({ buildingLuma = 135, flatHill = false, skyLuma = 190 } = {}) => {
    const px = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        if (y < 24) {
          // Row 0 sky band
          px[o] = skyLuma - 20; px[o + 1] = skyLuma; px[o + 2] = Math.min(255, skyLuma + 25); px[o + 3] = 255
        } else if (flatHill) {
          // Smooth flat hill with zero building facade contrast
          px[o] = 88; px[o + 1] = 104; px[o + 2] = 82; px[o + 3] = 255
        } else {
          // High-contrast architectural window grid on building facades
          const lit = ((x % 6) < 3) !== ((y % 6) < 3)
          const v = Math.max(0, Math.min(255, Math.round(buildingLuma + (lit ? 42 : -42))))
          px[o] = v; px[o + 1] = v; px[o + 2] = Math.min(255, v + 8); px[o + 3] = 255
        }
      }
    }
    return encodePngRgba(w, h, px)
  }

  const prodPng = makeCity({ buildingLuma: 135, skyLuma: 190 })
  // 1. Healthy Preview (even with noticeably dimmer sky) -> PASS
  const goodPrev = makeCity({ buildingLuma: 126, skyLuma: 110 })
  const goodRes = compareVisualOracle(goodPrev, prodPng)
  assert.equal(goodRes.ok, true, JSON.stringify(goodRes))

  // 2. Pitch-black building shader regression -> dark-collapse FAIL CLOSED
  const darkPrev = makeCity({ buildingLuma: 16, skyLuma: 190 })
  const darkRes = compareVisualOracle(darkPrev, prodPng)
  assert.equal(darkRes.ok, false)
  assert.ok(darkRes.reasons.some(r => r.includes('dark-collapse')))

  // 3. Vanished Victoria Peak buildings (smooth flat green hill replaces structured facades) -> structure-collapse FAIL CLOSED
  const vanishedPrev = makeCity({ flatHill: true, skyLuma: 190 })
  const vanishedRes = compareVisualOracle(vanishedPrev, prodPng)
  assert.equal(vanishedRes.ok, false)
  assert.ok(vanishedRes.reasons.some(r => r.includes('missing-structure')))

  // 4. Side-by-side PNG stitcher outputs valid decodable 2x-wide RGBA PNG
  const sbs = stitchSideBySidePng(prodPng, goodPrev, { scale: 0.5 })
  const dec = decodePngRgba(sbs)
  assert.equal(dec.width, (w / 2) * 2 + 2)
  assert.equal(dec.height, h / 2)
})

test('verify-oracle evaluateCameraCadence catches frozen-input frames, double-jump coalescing, and hidden >33ms frames', () => {
  const step = 0.0147
  const makeSmooth = () => {
    const out = []
    for (let i = 0; i <= 90; i++) {
      out.push({ dtMs: 8.33, camYaw: i * step, pilotYaw: i * step, drawSeq: i + 1 })
    }
    return out
  }

  // 1. Clean 120Hz lockstep rotation -> PASS
  const smoothRes = evaluateCameraCadence(makeSmooth())
  assert.equal(smoothRes.ok, true, JSON.stringify(smoothRes))
  assert.equal(smoothRes.frozenFrames, 0)
  assert.equal(smoothRes.doubleJumpFrames, 0)
  assert.ok(smoothRes.maxDtMs <= 9)

  // 2. Frozen-input frame (Worker stale camera / canSubFrame judder) + Frame-Ack double-jump -> FAIL CLOSED
  const judder = makeSmooth()
  judder[30].camYaw = judder[29].camYaw // frozen rendered yaw while pilotYaw moved!
  judder[31].camYaw = judder[31].pilotYaw // 2x double-jump catch-up on next frame!
  const judderRes = evaluateCameraCadence(judder)
  assert.equal(judderRes.ok, false)
  assert.equal(judderRes.frozenFrames, 1)
  assert.equal(judderRes.doubleJumpFrames, 1)

  // 3. Single hidden 48ms spike in steady flight -> FAIL CLOSED
  const spiky = makeSmooth()
  spiky[60].dtMs = 48.2
  const spikyRes = evaluateCameraCadence(spiky)
  assert.equal(spikyRes.ok, false)
  assert.ok(spikyRes.reasons.some(r => r.includes('maxDtMs=48.2ms > 33ms')))
})

test('bench-120hz-target enforces >=98% 120Hz frame pacing, Main P95 < 6ms, and 0 freezes/hitches', () => {
  const lockedIntervals = Array.from({ length: 960 }, (_, i) => (i === 100 ? 16.667 : 8.333))
  const summary = summarizeFrameIntervals(lockedIntervals)
  assert.equal(summary.n, 960)
  assert.ok(summary.le8334Pct >= 99.8)
  assert.equal(summary.over12Count, 1)

  const passEval = evaluate120HzTarget({
    raf: summary,
    jsP95Ms: 4.4,
    hitches50: 0,
    freezes120: 0,
    trace: { presentation: summary, mainP95Ms: 5.2, gpuP95Ms: 1.9 },
  }, BUDGETS.target120Hz)
  assert.equal(passEval.ok, true, JSON.stringify(passEval.failures))

  const droppedIntervals = Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? 16.667 : 8.333))
  const droppedSummary = summarizeFrameIntervals(droppedIntervals)
  const failEval = evaluate120HzTarget({
    raf: droppedSummary,
    jsP95Ms: 4.4,
    hitches50: 1,
    freezes120: 0,
    trace: { presentation: droppedSummary, mainP95Ms: 7.58, gpuP95Ms: 2.54 },
  }, BUDGETS.target120Hz)
  assert.equal(failEval.ok, false)
  assert.ok(failEval.failures.some(f => f.includes('120Hz paced')))
  assert.ok(failEval.failures.some(f => f.includes('Main P95')))
  assert.ok(failEval.failures.some(f => f.includes('hitches50')))

  // 1ms privacy-quantized steady 60Hz WebKit intervals ([15..19ms]) pass; 5% 33ms drops fail closed.
  const webkitSteady = summarizeFrameIntervals(Array.from({ length: 120 }, (_, i) => [17, 17, 15, 19][i % 4]))
  assert.equal(webkitSteady.integerQuantized, true)
  assert.equal(webkitSteady.le190Pct, 100)
  const webkitPass = evaluate120HzTarget({ raf: webkitSteady, jsP95Ms: 4, hitches50: 0, freezes120: 0 }, BUDGETS.target120Hz, { browserEngine: 'webkit', targetHz: 60 })
  assert.equal(webkitPass.ok, true, JSON.stringify(webkitPass.failures))

  const webkitDropped = summarizeFrameIntervals(Array.from({ length: 120 }, (_, i) => (i % 20 === 0 ? 33 : 17)))
  const webkitFail = evaluate120HzTarget({ raf: webkitDropped, jsP95Ms: 4, hitches50: 0, freezes120: 0 }, BUDGETS.target120Hz, { browserEngine: 'webkit', targetHz: 60 })
  assert.equal(webkitFail.ok, false)
})

test('mobile Peak route replays the v1.32 freeze trajectory into District 17 within replay interpolation limits', async () => {
  const { buildPeakRouteSgrep, PEAK_ROUTE_SECONDS } = await import('./perf-gate.mjs')
  const { decodeReplayContainer } = await import('../arena/replay-format.mjs')
  const replay = decodeReplayContainer(buildPeakRouteSgrep())
  assert.equal(replay.meta.mode, 'pvp')
  assert.equal(replay.frames.length, PEAK_ROUTE_SECONDS * 20 + 1)
  let maxStep = 0, nearFreeze = Infinity
  for (let i = 0; i < replay.frames.length; i++) {
    const f = replay.frames[i]
    assert.equal(f.flight, true)
    const p = f.players[0]
    nearFreeze = Math.min(nearFreeze, Math.hypot(p.x + 420, p.y - 113, p.z - 222))
    if (i) {
      const q = replay.frames[i - 1].players[0]
      maxStep = Math.max(maxStep, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))
    }
  }
  assert.ok(maxStep < 18, `per-tick step ${maxStep.toFixed(1)}m exceeds replay interpolation cap`)
  assert.ok(nearFreeze < 2, 'route must hover over the exact prod freeze point')
})

test('evaluateBudgets fails closed on WebGPU uncaptured errors, 0B buffers, device loss, black or frozen swapchain', () => {
  const clone = () => JSON.parse(JSON.stringify(GOOD_METRICS))

  const withErr = clone()
  withErr.mobilePeakRoute.webgpuUncapturedErrors = 1
  assert.ok(evaluateBudgets(BUDGETS, withErr, []).failures.some(f => f.metric === 'webgpuUncapturedErrors'))

  const withZero = clone()
  withZero.mobileIosSafariDrill.zeroSizeBuffers = 175
  assert.ok(evaluateBudgets(BUDGETS, withZero, []).failures.some(f => f.metric === 'zeroSizeBuffers'))

  const withLost = clone()
  withLost.desktop1440pDrill.deviceLost = 'unknown: gpu reset'
  assert.ok(evaluateBudgets(BUDGETS, withLost, []).failures.some(f => f.metric === 'deviceLost'))

  const withBlack = clone()
  withBlack.mobilePeakRoute.canvasBlack = true
  withBlack.mobilePeakRoute.swapchainLuma = 0.2
  assert.ok(evaluateBudgets(BUDGETS, withBlack, []).failures.some(f => f.metric === 'canvasBlack'))

  const withFrozen = clone()
  withFrozen.desktopRoute.canvasFrozen = true
  withFrozen.desktopRoute.swapchainDelta = 0
  assert.ok(evaluateBudgets(BUDGETS, withFrozen, []).failures.some(f => f.metric === 'canvasFrozen'))
})

test('compareSwapchainPngs distinguishes live animated frames from black or frozen frames', async () => {
  const zlib = await import('node:zlib')
  const { compareSwapchainPngs } = await import('./perf-gate.mjs')
  const crc32 = buf => {
    let c = ~0
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i]
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return (~c) >>> 0
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii')
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0)
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
    return Buffer.concat([len, t, data, crc])
  }
  const makePng = (r, g, b) => {
    const w = 16, h = 16
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6
    const raw = Buffer.alloc(h * (1 + w * 4))
    for (let y = 0; y < h; y++) {
      const row = y * (1 + w * 4)
      raw[row] = 0
      for (let x = 0; x < w; x++) {
        const o = row + 1 + x * 4
        raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255
      }
    }
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  }
  const black = makePng(0, 0, 0)
  const litA = makePng(40, 80, 120)
  const litB = makePng(120, 140, 160)
  assert.equal(compareSwapchainPngs(black, black).canvasBlack, true)
  assert.equal(compareSwapchainPngs(black, black).canvasFrozen, true)
  assert.equal(compareSwapchainPngs(litA, litA).canvasBlack, false)
  assert.equal(compareSwapchainPngs(litA, litA).canvasFrozen, true)
  assert.equal(compareSwapchainPngs(litA, litB).canvasBlack, false)
  assert.equal(compareSwapchainPngs(litA, litB).canvasFrozen, false)
})
