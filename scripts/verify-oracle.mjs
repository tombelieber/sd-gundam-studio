#!/usr/bin/env node
/**
 * Autonomous Class-Level Verification Oracles (`npm run verify:oracle -- --site <dir> [--prod <url>] [--shots-dir <dir>]`)
 *
 * Catches ENTIRE BUG CLASSES before deploy without whacking edge cases one by one:
 *
 * 1. Oracle 1 — Prod-vs-Preview 8-Waypoint Visual Oracle:
 *    Loads BOTH Preview WebGPU (`--site <dir>`) and Prod v1.31 (`--prod`, default
 *    https://sd-gundam-studio.tomtang3.ai/play; or `--prod webgl2` for offline local WebGL2)
 *    in real Metal Chrome at identical 1440x900 @ 1x viewport using identical synthetic `.sgrep`
 *    replays (exact world pos/yaw/pitch/weather + Clean Feed) across 8 canonical city/combat viewpoints:
 *      1. Wan Chai / HKCEC + Central Plaza (Day)
 *      2. Central / IFC2 + Bank of China (Day)
 *      3. Victoria Peak / Peak Tower & Galleria (Day)
 *      4. Victoria Peak / Peak Tower looking North over Harbour (Night)
 *      5. Sheung Wan / UBS + Shun Tak (Day)
 *      6. West Kowloon / ICC + Tsim Sha Tsui Skyline (Day)
 *      7. Steep -80 deg Ocean Dive (Day) + center vertical cyan streak check
 *      8. Kowloon 5v5 Clash mid-combat with WOL + Shields (Day)
 *    Compares an 8x6 tile grid (luminance + local std + edge energy) between Preview and Prod,
 *    failing closed on dark-collapse tiles (`previewLuma / prodLuma < 0.45` across >10% non-sky tiles),
 *    missing-structure collapse (e.g. vanished Victoria Peak districts), or >0 GPUValidationError /
 *    console.error / THREE.TSL warnings, and stitches side-by-side comparison PNGs.
 *
 * 2. Oracle 2 — Full State-Transition & Streaming Fuzz Sweep (Real Metal Chrome, 0 screenshots during timing):
 *    In ONE continuous live Desktop session with a pre-injected WebGPU `uncapturederror` interceptor,
 *    cycles quality (`q=2 -> q=1 -> q=0 -> q=2 -> auto`), weather (`sun -> night -> storm -> sunset -> sun`),
 *    views/modes/weapons (`3P -> 1P -> 3P`, `Heavy -> WOL -> Heavy`, all 6 weapons `1/2/3 + R`, `G`, `E`, `Q`),
 *    and a 4-quadrant Free Flight streaming tour (Kowloon -> Wan Chai -> Central -> Sheung Wan -> Victoria Peak).
 *    Fails closed on >0 GPUValidationError, console/TSL errors, freezes120, gpuDriverStalls50 (>50ms),
 *    missing District 17, or unexpected quality lockout.
 *
 * 3. Oracle 3 — Continuous Input-to-Photon Camera Cadence & Smoothness Oracle:
 *    Injects smooth continuous mouse-look deltas across 25 warmup + 90 measured consecutive frames while
 *    recording `(dtMs, renderedYawDelta, pilotYawDelta, drawSeq)` directly from `window.__arenaDebug.getCameraYaw()`.
 *    Fails closed on frozen-input frames (`renderedYawDelta ~ 0` while input > 0), double-jump/coalescing
 *    frames (`renderedYawDelta > expectedYawDelta * 1.75`), or session-wide worst frame `maxDtMs > 33ms`.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import { encodeBinaryFrame } from '../arena/network-binary.mjs'
import { encodeReplayContainer } from '../arena/replay-format.mjs'
import { isSoftwareRenderer } from './perf-gate.mjs'
import { buildChromiumMetalArgs } from './perf-specs.mjs'
import { appendPerfSample, fetchRemoteGameRevision, resolvePersistentCacheDir } from './harness-lib.mjs'
import { decodePngRgba, detectCenterVerticalCyanStreak } from './verify-preview-matrix.mjs'

const DEFAULT_PROD_URL = 'https://sd-gundam-studio.tomtang3.ai/play'
const IGNORED_NET_ERR_RE = /\/(?:auth|battle|api|telemetry|replays)\b|Failed to load resource: the server responded with a status of 404/i
const sleep = ms => new Promise(r => setTimeout(r, ms))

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

// Pre-injected on Preview pages before any app script runs so every WebGPU
// GPUValidationError / GPUOutOfMemoryError / GPUInternalError is captured synchronously.
const WEBGPU_ERROR_HOOK_SCRIPT = `(() => {
  const errs = [];
  window.__oracleGpuErrors = errs;
  try {
    if (typeof GPUDevice !== 'undefined' && GPUDevice.prototype && GPUDevice.prototype.createBuffer) {
      const origCreateBuffer = GPUDevice.prototype.createBuffer;
      GPUDevice.prototype.createBuffer = function (desc) {
        if (!(desc && desc.size > 0)) {
          errs.push({ type: 'ZeroSizeGPUBuffer', message: 'GPUBuffer created with size 0', ts: performance.now() });
        }
        return origCreateBuffer.call(this, desc);
      };
    }
    if (navigator.gpu && typeof GPUAdapter !== 'undefined' && GPUAdapter.prototype && GPUAdapter.prototype.requestDevice) {
      const orig = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const dev = await orig.apply(this, args);
        try {
          dev.addEventListener('uncapturederror', (ev) => {
            const err = ev && ev.error;
            errs.push({
              type: (err && err.constructor && err.constructor.name) || 'GPUError',
              message: (err && err.message) || String(err || 'uncapturederror'),
              ts: performance.now(),
            });
          });
        } catch {}
        return dev;
      };
    }
  } catch {}
})();`

export const ORACLE_WAYPOINTS = Object.freeze([
  Object.freeze({
    index: 1,
    id: 'wanchai-hkcec-day',
    label: 'Wan Chai / HKCEC + Central Plaza (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    settleMs: 2400,
    pose: { x: 138, y: 34, z: 88, yaw: 3.09, pitch: -0.06, weapon: 5 },
  }),
  Object.freeze({
    index: 2,
    id: 'central-ifc2-day',
    label: 'Central / IFC2 + Bank of China (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    settleMs: 2000,
    pose: { x: -132, y: 42, z: 20, yaw: 3.13, pitch: -0.04, weapon: 5 },
  }),
  Object.freeze({
    index: 3,
    id: 'victoria-peak-day',
    label: 'Victoria Peak / Peak Tower & Galleria (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    settleMs: 2800,
    pose: { x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18, weapon: 5 },
  }),
  Object.freeze({
    index: 4,
    id: 'victoria-peak-harbour-night',
    label: 'Victoria Peak looking North over Harbour (Night)',
    weather: 'night',
    isNight: true,
    shared: true,
    clash: false,
    settleMs: 2800,
    pose: { x: -340, y: 98, z: 425, yaw: 0.12, pitch: -0.22, weapon: 5 },
  }),
  Object.freeze({
    index: 5,
    id: 'sheung-wan-ubs-day',
    label: 'Sheung Wan / UBS + Shun Tak (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    settleMs: 2000,
    pose: { x: -302, y: 22, z: 14, yaw: Math.PI, pitch: -0.06, weapon: 5 },
  }),
  Object.freeze({
    index: 6,
    id: 'west-kowloon-icc-tst-day',
    label: 'West Kowloon / ICC + Tsim Sha Tsui Skyline (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    settleMs: 2000,
    pose: { x: -74, y: 70, z: -154, yaw: -0.431257, pitch: -0.157426, weapon: 5 },
  }),
  Object.freeze({
    index: 7,
    id: 'ocean-dive-80deg-day',
    label: 'Steep -80 deg Ocean Dive (Day)',
    weather: 'sun',
    shared: true,
    clash: false,
    skipSky: false,
    checkCyanStreak: true,
    settleMs: 2000,
    pose: { x: 0, y: 54, z: 0, yaw: 0, pitch: -1.396, vx: 12, vy: -10, vz: -16, weapon: 5, passiveShield: true },
  }),
  Object.freeze({
    index: 8,
    id: 'kowloon-5v5-clash-wol-shields',
    label: 'Kowloon 5v5 Clash mid-combat with WOL + Shields (Day)',
    weather: 'sun',
    shared: false,
    clash: true,
    settleMs: 2000,
    pose: { x: 0, y: 26, z: 28, yaw: 0, pitch: -0.08, weapon: 2, mobilityMode: 1, passiveShield: true, overdrive: 1.0 },
  }),
])

function makeReplayPilot(id, team, role, name, overrides = {}) {
  return {
    id,
    team,
    role,
    name,
    bot: id !== 0,
    vacant: false,
    x: 0,
    y: 26,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    hp: 100,
    maxHp: 100,
    boost: 1,
    weapon: 2,
    guard: 0,
    stow: false,
    dashing: false,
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
    mobilityMode: 0,
    overdrive: 0,
    ...overrides,
  }
}

/**
 * Synthesize a deterministic 2-frame SGR1/SGF3 `.sgrep` binary replay that teleports
 * BOTH Prod v1.31 and Preview WebGPU to the exact same `(pos, yaw, pitch, mode)` pose.
 */
export function buildWaypointSgrep(waypoint) {
  const p = waypoint.pose || {}
  const players = []
  if (waypoint.clash) {
    players.push(makeReplayPilot(0, 0, 0, 'ORACLE-0', {
      bot: false,
      x: p.x ?? 0,
      y: p.y ?? 26,
      z: p.z ?? 28,
      vx: p.vx ?? 0,
      vy: p.vy ?? 0,
      vz: p.vz ?? 0,
      yaw: p.yaw ?? 0,
      pitch: p.pitch ?? -0.08,
      weapon: p.weapon ?? 2,
      mobilityMode: p.mobilityMode ?? 1,
      passiveShield: p.passiveShield !== false,
      overdrive: p.overdrive ?? 1,
      guard: 1,
    }))
    const squad = [
      [1, 0, 1, 'COBALT-1', -18, 28, 8, 0.15, -0.05, 1, true],
      [2, 0, 2, 'COBALT-2', 18, 30, 6, -0.18, -0.06, 1, true],
      [3, 0, 0, 'COBALT-3', -32, 34, -4, 0.25, -0.08, 0, true],
      [4, 0, 1, 'COBALT-4', 32, 24, -6, -0.22, -0.04, 1, true],
      [5, 1, 0, 'CRIMSON-1', 0, 30, -28, Math.PI, -0.04, 1, true],
      [6, 1, 1, 'CRIMSON-2', -20, 26, -34, Math.PI - 0.16, -0.05, 1, true],
      [7, 1, 2, 'CRIMSON-3', 22, 32, -32, Math.PI + 0.18, -0.06, 1, true],
      [8, 1, 0, 'CRIMSON-4', -36, 36, -42, Math.PI - 0.22, -0.08, 0, true],
      [9, 1, 1, 'CRIMSON-5', 36, 28, -40, Math.PI + 0.24, -0.05, 1, true],
    ]
    for (const [id, team, role, name, x, y, z, yaw, pitch, mob, psh] of squad) {
      players.push(makeReplayPilot(id, team, role, name, {
        x, y, z, yaw, pitch, weapon: 2, mobilityMode: mob, passiveShield: psh, overdrive: mob ? 1 : 0,
      }))
    }
  } else {
    players.push(makeReplayPilot(0, 0, 0, 'ORACLE-0', {
      bot: false,
      x: p.x ?? 0,
      y: p.y ?? 30,
      z: p.z ?? 0,
      vx: p.vx ?? 0,
      vy: p.vy ?? 0,
      vz: p.vz ?? 0,
      yaw: p.yaw ?? 0,
      pitch: p.pitch ?? -0.06,
      weapon: p.weapon ?? 5,
      mobilityMode: p.mobilityMode ?? 0,
      passiveShield: p.passiveShield !== false,
      overdrive: p.overdrive ?? 0,
    }))
  }

  const makeState = time => ({
    time,
    remaining: 240,
    capture: 0,
    score: [0, 0],
    owner: -1,
    winner: null,
    contested: false,
    overtime: false,
    shared: Boolean(waypoint.shared),
    clash: Boolean(waypoint.clash),
    relay: false,
    pvp: false,
    players,
    events: [],
    projectiles: [],
    dragoonPods: [],
  })

  const f0 = encodeBinaryFrame(makeState(0))
  const f1 = encodeBinaryFrame(makeState(60))
  return encodeReplayContainer({
    flags: waypoint.shared ? 1 : 0,
    tickHz: 20,
    meta: {
      mode: waypoint.shared ? 'flight' : 'clash',
      roomLabel: waypoint.id,
      peakHumans: 1,
      totalKills: 0,
    },
    frames: [f0, f1],
  })
}

// Pure-Node zero-dependency 8-bit RGBA PNG encoder (for side-by-side Prod | Preview artifacts).
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[i] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

export function encodePngRgba(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1)
    raw[dst] = 0 // filter None
    const src = y * stride
    for (let i = 0; i < stride; i++) raw[dst + 1 + i] = rgba[src + i]
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 8-bit
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const idat = zlib.deflateSync(raw, { level: 6 })
  return Buffer.concat([sig, makePngChunk('IHDR', ihdr), makePngChunk('IDAT', idat), makePngChunk('IEND', Buffer.alloc(0))])
}

/**
 * Stitch Prod (left) and Preview (right) PNG buffers side-by-side at 0.5x scale
 * separated by a 2px bright divider for instant human/agent visual comparison.
 */
export function stitchSideBySidePng(prodPngBuf, previewPngBuf, { scale = 0.5 } = {}) {
  const a = decodePngRgba(prodPngBuf)
  const b = decodePngRgba(previewPngBuf)
  const step = Math.max(1, Math.round(1 / Math.max(0.1, scale)))
  const wA = Math.max(1, Math.floor(a.width / step))
  const hA = Math.max(1, Math.floor(a.height / step))
  const wB = Math.max(1, Math.floor(b.width / step))
  const hB = Math.max(1, Math.floor(b.height / step))
  const gap = 2
  const outW = wA + gap + wB
  const outH = Math.max(hA, hB)
  const out = new Uint8Array(outW * outH * 4)

  const blit = (img, dstX, outTileW, outTileH) => {
    for (let y = 0; y < outTileH; y++) {
      const sy = Math.min(img.height - 1, y * step)
      for (let x = 0; x < outTileW; x++) {
        const sx = Math.min(img.width - 1, x * step)
        const si = (sy * img.width + sx) * 4
        const di = (y * outW + dstX + x) * 4
        out[di] = img.pixels[si]
        out[di + 1] = img.pixels[si + 1]
        out[di + 2] = img.pixels[si + 2]
        out[di + 3] = 255
      }
    }
  }
  blit(a, 0, wA, hA)
  for (let y = 0; y < outH; y++) {
    for (let gx = 0; gx < gap; gx++) {
      const di = (y * outW + wA + gx) * 4
      out[di] = 240; out[di + 1] = 246; out[di + 2] = 255; out[di + 3] = 255
    }
  }
  blit(b, wA + gap, wB, hB)
  return encodePngRgba(outW, outH, out)
}

/**
 * Oracle 1 pure-Node 8x6 block-grid visual comparator between Preview and Prod PNGs.
 * Detects:
 *  - Dark-collapse tiles (`previewMeanLuma / prodMeanLuma < 0.45` across >10% of non-sky scene tiles)
 *  - Missing-structure collapse (high-contrast Prod buildings vanishing into smooth flat Preview tiles)
 */
export function compareVisualOracle(previewPngBuf, prodPngBuf, {
  cols = 8,
  rows = 6,
  isNight = false,
  skipSky = true,
  darkRatioThreshold = 0.45,
  maxDarkCollapsePct = 10,
  maxStructureCollapsePct = 25,
} = {}) {
  const prev = decodePngRgba(previewPngBuf)
  const prod = decodePngRgba(prodPngBuf)
  const width = Math.min(prev.width, prod.width)
  const height = Math.min(prev.height, prod.height)
  const minProdLuma = isNight ? 22 : 32

  const tiles = []
  let nonSkyCount = 0
  let eligibleDarkTiles = 0
  let darkCollapseCount = 0
  let structuredProdTiles = 0
  let structureCollapseCount = 0
  let prodNonSkyLumaSum = 0
  let prevNonSkyLumaSum = 0

  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * height) / rows)
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * height) / rows))
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * width) / cols)
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * width) / cols))
      let n = 0
      let pSum = 0, pSq = 0, pEdge = 0
      let qSum = 0, qSq = 0, qEdge = 0
      let edgeN = 0

      // Sample every 2nd pixel inside each tile for fast deterministic stats (<6ms per pair)
      const step = width >= 640 ? 2 : 1
      for (let y = y0; y < y1; y += step) {
        const pyRow = Math.min(prod.height - 1, Math.round((y / height) * prod.height))
        const qyRow = Math.min(prev.height - 1, Math.round((y / height) * prev.height))
        const pyNext = Math.min(prod.height - 1, pyRow + step)
        const qyNext = Math.min(prev.height - 1, qyRow + step)
        for (let x = x0; x < x1; x += step) {
          const pxCol = Math.min(prod.width - 1, Math.round((x / width) * prod.width))
          const qxCol = Math.min(prev.width - 1, Math.round((x / width) * prev.width))
          const pi = (pyRow * prod.width + pxCol) * 4
          const qi = (qyRow * prev.width + qxCol) * 4
          const pY = 0.2126 * prod.pixels[pi] + 0.7152 * prod.pixels[pi + 1] + 0.0722 * prod.pixels[pi + 2]
          const qY = 0.2126 * prev.pixels[qi] + 0.7152 * prev.pixels[qi + 1] + 0.0722 * prev.pixels[qi + 2]
          pSum += pY; pSq += pY * pY
          qSum += qY; qSq += qY * qY
          n++

          if (x + step < x1 && y + step < y1) {
            const pxR = Math.min(prod.width - 1, pxCol + step)
            const qxR = Math.min(prev.width - 1, qxCol + step)
            const piR = (pyRow * prod.width + pxR) * 4
            const piD = (pyNext * prod.width + pxCol) * 4
            const qiR = (qyRow * prev.width + qxR) * 4
            const qiD = (qyNext * prev.width + qxCol) * 4
            const pYR = 0.2126 * prod.pixels[piR] + 0.7152 * prod.pixels[piR + 1] + 0.0722 * prod.pixels[piR + 2]
            const pYD = 0.2126 * prod.pixels[piD] + 0.7152 * prod.pixels[piD + 1] + 0.0722 * prod.pixels[piD + 2]
            const qYR = 0.2126 * prev.pixels[qiR] + 0.7152 * prev.pixels[qiR + 1] + 0.0722 * prev.pixels[qiR + 2]
            const qYD = 0.2126 * prev.pixels[qiD] + 0.7152 * prev.pixels[qiD + 1] + 0.0722 * prev.pixels[qiD + 2]
            pEdge += Math.abs(pYR - pY) + Math.abs(pYD - pY)
            qEdge += Math.abs(qYR - qY) + Math.abs(qYD - qY)
            edgeN++
          }
        }
      }

      const prodMean = pSum / Math.max(1, n)
      const prevMean = qSum / Math.max(1, n)
      const prodStd = Math.sqrt(Math.max(0, pSq / Math.max(1, n) - prodMean * prodMean))
      const prevStd = Math.sqrt(Math.max(0, qSq / Math.max(1, n) - prevMean * prevMean))
      const prodEdge = pEdge / Math.max(1, edgeN)
      const prevEdge = qEdge / Math.max(1, edgeN)

      const isSky = skipSky && (r === 0 || (r === 1 && prodEdge < 2.2 && prodStd < 8.5))
      const lumaRatio = prodMean > 1e-3 ? prevMean / prodMean : 1
      const edgeRatio = prodEdge > 1e-3 ? prevEdge / prodEdge : 1
      const stdRatio = prodStd > 1e-3 ? prevStd / prodStd : 1

      let darkCollapse = false
      let structureCollapse = false
      if (!isSky) {
        nonSkyCount++
        prodNonSkyLumaSum += prodMean
        prevNonSkyLumaSum += prevMean
        if (prodMean >= minProdLuma) {
          eligibleDarkTiles++
          if (lumaRatio < darkRatioThreshold) {
            darkCollapse = true
            darkCollapseCount++
          }
        }
        if (prodEdge >= 6.0 && prodStd >= 14.0) {
          structuredProdTiles++
          if (edgeRatio < 0.35 && stdRatio < 0.42) {
            structureCollapse = true
            structureCollapseCount++
          }
        }
      }

      tiles.push({
        col: c,
        row: r,
        isSky,
        prodMean: +prodMean.toFixed(1),
        prevMean: +prevMean.toFixed(1),
        lumaRatio: +lumaRatio.toFixed(3),
        prodStd: +prodStd.toFixed(1),
        prevStd: +prevStd.toFixed(1),
        prodEdge: +prodEdge.toFixed(2),
        prevEdge: +prevEdge.toFixed(2),
        darkCollapse,
        structureCollapse,
      })
    }
  }

  const darkCollapsePct = +(100 * darkCollapseCount / Math.max(1, nonSkyCount)).toFixed(1)
  const structureCollapsePct = structuredProdTiles > 0
    ? +(100 * structureCollapseCount / structuredProdTiles).toFixed(1)
    : 0
  const prodSceneMean = +(prodNonSkyLumaSum / Math.max(1, nonSkyCount)).toFixed(1)
  const prevSceneMean = +(prevNonSkyLumaSum / Math.max(1, nonSkyCount)).toFixed(1)

  const reasons = []
  if (eligibleDarkTiles > 0 && darkCollapsePct > maxDarkCollapsePct) {
    reasons.push(`dark-collapse ${darkCollapseCount}/${nonSkyCount} non-sky tiles (${darkCollapsePct}% > ${maxDarkCollapsePct}%, preview/prod < ${darkRatioThreshold})`)
  }
  if (structuredProdTiles >= 4 && structureCollapsePct > maxStructureCollapsePct) {
    reasons.push(`missing-structure collapse ${structureCollapseCount}/${structuredProdTiles} structured tiles (${structureCollapsePct}% > ${maxStructureCollapsePct}%)`)
  }

  return {
    ok: reasons.length === 0,
    reasons,
    grid: `${cols}x${rows}`,
    nonSkyCount,
    eligibleDarkTiles,
    darkCollapseCount,
    darkCollapsePct,
    structuredProdTiles,
    structureCollapseCount,
    structureCollapsePct,
    prodSceneMean,
    prevSceneMean,
    worstDarkTiles: tiles
      .filter(t => t.darkCollapse)
      .sort((a, b) => a.lumaRatio - b.lumaRatio)
      .slice(0, 6),
    worstStructureTiles: tiles
      .filter(t => t.structureCollapse)
      .sort((a, b) => a.prevEdge / Math.max(0.1, a.prodEdge) - b.prevEdge / Math.max(0.1, b.prodEdge))
      .slice(0, 6),
  }
}

function wrapAngleRad(delta) {
  let d = delta
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * Oracle 3 pure evaluator for continuous 90-frame input-to-photon camera cadence.
 * Expects per-frame records `{ dtMs, camYaw, pilotYaw, drawSeq }` collected during steady look input.
 */
export function evaluateCameraCadence(samples, {
  minExpectedYawRad = 0.004,
  frozenRatio = 0.15,
  doubleJumpRatio = 1.75,
  maxFrameMs = 33,
} = {}) {
  if (!Array.isArray(samples) || samples.length < 10) {
    return {
      ok: false,
      reasons: [`insufficient camera cadence samples (${samples?.length ?? 0} < 10)`],
      frames: samples?.length ?? 0,
      expectedYawDelta: 0,
      frozenFrames: 0,
      doubleJumpFrames: 0,
      maxDtMs: 0,
    }
  }
  const deltas = []
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1]
    const cur = samples[i]
    const dtMs = Number(cur.dtMs) || 0
    const pilotDelta = Math.abs(wrapAngleRad((cur.pilotYaw ?? 0) - (prev.pilotYaw ?? 0)))
    const camDelta = Math.abs(wrapAngleRad((cur.camYaw ?? 0) - (prev.camYaw ?? 0)))
    const drawSeqDelta = (Number.isFinite(cur.drawSeq) && Number.isFinite(prev.drawSeq))
      ? (cur.drawSeq - prev.drawSeq)
      : 1
    deltas.push({ i, dtMs, pilotDelta, camDelta, drawSeqDelta })
  }
  const sortedPilot = deltas.map(d => d.pilotDelta).sort((a, b) => a - b)
  const expectedYawDelta = sortedPilot[Math.floor(sortedPilot.length / 2)] || 0
  const sortedCam = deltas.map(d => d.camDelta).sort((a, b) => a - b)
  const medianCamDelta = sortedCam[Math.floor(sortedCam.length / 2)] || 0
  const maxDtMs = +Math.max(...deltas.map(d => d.dtMs)).toFixed(2)
  const dtSorted = deltas.map(d => d.dtMs).sort((a, b) => a - b)
  const p95DtMs = +dtSorted[Math.min(dtSorted.length - 1, Math.floor(dtSorted.length * 0.95))].toFixed(2)

  const frozenSamples = []
  const doubleJumpSamples = []
  const baseline = expectedYawDelta > 0 ? expectedYawDelta : medianCamDelta

  for (const d of deltas) {
    if (baseline >= minExpectedYawRad) {
      if (d.camDelta <= baseline * frozenRatio || d.drawSeqDelta <= 0) {
        frozenSamples.push({ frame: d.i, dtMs: +d.dtMs.toFixed(2), camDelta: +d.camDelta.toFixed(5), pilotDelta: +d.pilotDelta.toFixed(5), drawSeqDelta: d.drawSeqDelta })
      }
      if (d.camDelta > baseline * doubleJumpRatio) {
        doubleJumpSamples.push({ frame: d.i, dtMs: +d.dtMs.toFixed(2), camDelta: +d.camDelta.toFixed(5), ratio: +(d.camDelta / baseline).toFixed(2) })
      }
    }
  }

  const reasons = []
  if (expectedYawDelta < minExpectedYawRad) {
    reasons.push(`injected mouse look did not advance pilot yaw (median pilotDelta=${expectedYawDelta.toFixed(5)} < ${minExpectedYawRad})`)
  }
  if (frozenSamples.length > 0) {
    reasons.push(`${frozenSamples.length} frozen-input frame(s) where renderedYawDelta ~ 0 during active look (first: ${JSON.stringify(frozenSamples[0])})`)
  }
  if (doubleJumpSamples.length > 0) {
    reasons.push(`${doubleJumpSamples.length} double-jump/coalescing frame(s) > ${doubleJumpRatio}x expected yaw delta (first: ${JSON.stringify(doubleJumpSamples[0])})`)
  }
  if (maxDtMs > maxFrameMs) {
    reasons.push(`session-wide worst steady frame maxDtMs=${maxDtMs}ms > ${maxFrameMs}ms`)
  }

  return {
    ok: reasons.length === 0,
    reasons,
    frames: deltas.length,
    expectedYawDelta: +expectedYawDelta.toFixed(5),
    medianCamDelta: +medianCamDelta.toFixed(5),
    p95DtMs,
    maxDtMs,
    frozenFrames: frozenSamples.length,
    doubleJumpFrames: doubleJumpSamples.length,
    worstFrozen: frozenSamples.slice(0, 5),
    worstDoubleJump: doubleJumpSamples.slice(0, 5),
  }
}

function findChromeBinary(explicit) {
  const candidates = [
    explicit,
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ].filter(Boolean)
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  throw new Error('Could not locate Chrome binary; pass --chrome <path> or set CHROME_PATH')
}

function startStaticServer(siteDir) {
  const root = path.resolve(siteDir)
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0]
      let rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath)
      let filePath = path.join(root, rel)
      if (!filePath.startsWith(root)) { res.writeHead(403); res.end(); return }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        const htmlAlt = filePath + '.html'
        const idxAlt = path.join(filePath, 'index.html')
        if (fs.existsSync(htmlAlt)) filePath = htmlAlt
        else if (fs.existsSync(idxAlt)) filePath = idxAlt
        else { res.writeHead(404); res.end('Not found'); return }
      }
      const ext = path.extname(filePath).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' })
      fs.createReadStream(filePath).pipe(res)
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({ origin: `http://127.0.0.1:${port}`, close: () => new Promise(r => server.close(r)) })
    })
  })
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 1
    this.pending = new Map()
    this.handlers = new Map()
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl)
      this.ws = ws
      ws.addEventListener('open', () => resolve())
      ws.addEventListener('error', err => reject(err))
      ws.addEventListener('message', ev => {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'))
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id)
          this.pending.delete(msg.id)
          if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`))
          else res(msg.result)
        } else if (msg.method) {
          const list = this.handlers.get(msg.method)
          if (list) for (const fn of list) fn(msg.params || {}, msg.sessionId)
        }
      })
    })
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, [])
    this.handlers.get(method).push(fn)
  }
  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params }
      this.ws.send(JSON.stringify(payload))
    })
  }
  async evalJson(expression, { awaitPromise = false } = {}) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })
    if (r?.exceptionDetails) {
      throw new Error(`Page eval error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`)
    }
    return r?.result?.value
  }
  close() { try { this.ws?.close() } catch {} }
}

async function launchMetalChrome(chromeBin, { coldCache = false } = {}) {
  const persistentCache = !coldCache
  const userDataDir = persistentCache
    ? resolvePersistentCacheDir('sdg-chrome-shader-cache')
    : fs.mkdtempSync(path.join(os.tmpdir(), 'sd-gundam-oracle-chrome-'))
  const child = spawn(chromeBin, buildChromiumMetalArgs({
    headless: true,
    width: 1440,
    height: 900,
    userDataDir,
  }), { stdio: ['ignore', 'pipe', 'pipe'] })

  let stderr = ''
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome failed to start:\n${stderr}`)), 15000)
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8')
      const m = stderr.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) { clearTimeout(timer); resolve(m[1]) }
    })
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited ${code}:\n${stderr}`)) })
  })
  const port = Number(new URL(wsUrl).port)
  const browser = new CdpClient(wsUrl)
  await browser.connect()
  return {
    port,
    browser,
    close: async () => {
      try { await browser.send('Browser.close') } catch {}
      browser.close()
      try { child.kill('SIGKILL') } catch {}
      await sleep(150)
      if (!persistentCache) fs.rmSync(userDataDir, { recursive: true, force: true })
    },
  }
}

async function waitCond(page, expr, timeoutMs = 30000, stepMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await page.evalJson(`Boolean(${expr})`)) return true
    } catch {}
    await sleep(stepMs)
  }
  return false
}

async function tapKey(page, code, key, keyCode, holdMs = 70) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
  await sleep(holdMs)
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
}

function findDistrictState(districtsPayload, id) {
  if (!districtsPayload) return null
  const list = Array.isArray(districtsPayload)
    ? districtsPayload
    : Array.isArray(districtsPayload.districts)
      ? districtsPayload.districts
      : null
  if (list) return list.find(d => Number(d?.id) === Number(id)) || null
  return districtsPayload[id] || districtsPayload[String(id)] || null
}

async function openTrackedTab(chrome, { injectGpuHook = false } = {}) {
  const { targetId } = await chrome.browser.send('Target.createTarget', { url: 'about:blank' })
  const page = new CdpClient(`ws://127.0.0.1:${chrome.port}/devtools/page/${targetId}`)
  await page.connect()
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  if (injectGpuHook) {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: WEBGPU_ERROR_HOOK_SCRIPT })
  }
  const consoleErrors = []
  const tslErrors = []
  const gpuConsoleErrors = []
  page.on('Target.attachedToTarget', p => {
    page.send('Runtime.enable', {}, p.sessionId).catch(() => {})
    page.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {})
  })
  page.on('Runtime.consoleAPICalled', p => {
    const txt = (p.args || []).map(a => a.value ?? a.description ?? '').join(' ')
    if (/GPUValidationError|GPUOutOfMemoryError|GPUInternalError/i.test(txt)) gpuConsoleErrors.push(txt)
    if (txt.includes('THREE.TSL') && (p.type === 'error' || p.type === 'warning')) tslErrors.push(txt)
    if (p.type === 'error' && !IGNORED_NET_ERR_RE.test(txt)) consoleErrors.push(txt)
  })
  page.on('Runtime.exceptionThrown', p => {
    const desc = p?.exceptionDetails?.exception?.description || p?.exceptionDetails?.text || 'pageerror'
    if (/GPUValidationError/i.test(desc)) gpuConsoleErrors.push(desc)
    consoleErrors.push(desc)
  })
  const closeTab = async () => {
    page.close()
    await chrome.browser.send('Target.closeTarget', { targetId }).catch(() => {})
  }
  return { page, consoleErrors, tslErrors, gpuConsoleErrors, closeTab }
}

async function captureReplayWaypoints(chrome, url, { label, isPreview, waypoints }) {
  const tab = await openTrackedTab(chrome, { injectGpuHook: isPreview })
  const { page } = tab
  const shots = new Map()
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await page.send('Page.navigate', { url })
    const booted = await waitCond(page, `Boolean(document.getElementById('loading')?.hidden === true && document.getElementById('replaysBtn') && !document.getElementById('replaysBtn').disabled)`, 35000)
    if (!booted) throw new Error(`${label} failed to boot Hangar (${url})`)

    const gpuRenderer = await page.evalJson(`(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    })()`)
    if (isSoftwareRenderer(gpuRenderer)) {
      throw new Error(`Refusing software renderer on ${label}: ${gpuRenderer}`)
    }
    if (isPreview) {
      const ready = await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 45000)
      if (!ready) throw new Error(`${label} combatReady timed out (>45s)`)
    } else {
      await sleep(1200)
    }

    const backend = await page.evalJson(`window.__arenaEngine?.backend || 'webgl2'`)

    for (const wp of waypoints) {
      const sgrep = buildWaypointSgrep(wp)
      const b64 = Buffer.from(sgrep).toString('base64')
      // Open Replays drawer from Hangar -> inject synthetic .sgrep into #replayFileInput
      await page.evalJson(`document.getElementById('replaysBtn')?.click()`)
      const hasInput = await waitCond(page, `Boolean(document.getElementById('replayFileInput'))`, 6000)
      if (!hasInput) throw new Error(`${label} missing #replayFileInput for waypoint ${wp.id}`)
      await page.evalJson(`(() => {
        const raw = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([raw], ${JSON.stringify(wp.id + '.sgrep')}, { type: 'application/octet-stream' }))
        const inp = document.getElementById('replayFileInput')
        inp.files = dt.files
        inp.dispatchEvent(new Event('change', { bubbles: true }))
        return raw.byteLength
      })()`)

      const entered = await waitCond(page, `Boolean(document.getElementById('replayWeather') && document.getElementById('hangar')?.hidden === true)`, 10000)
      if (!entered) throw new Error(`${label} failed to enter replay for waypoint ${wp.id}`)

      // Lock exact weather & enable Clean Feed (zero HUD clutter in 8x6 luminance oracle)
      await page.evalJson(`(() => {
        const sel = document.getElementById('replayWeather')
        if (sel) {
          sel.value = ${JSON.stringify(wp.weather)}
          sel.dispatchEvent(new Event('change', { bubbles: true }))
        }
        const btns = Array.from(document.querySelectorAll('#replayHud button'))
        const cleanBtn = btns.find(b => /Clean Feed|純淨畫面/i.test(b.textContent || ''))
        if (cleanBtn) cleanBtn.click()
        return true
      })()`)

      await sleep(wp.settleMs || 1800)
      if (isPreview) await page.evalJson(`window.__arenaDebug?.notifyExternalPause?.() ?? false`).catch(() => {})
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      if (isPreview) await page.evalJson(`window.__arenaDebug?.notifyExternalPause?.() ?? false`).catch(() => {})
      shots.set(wp.id, Buffer.from(data, 'base64'))

      // Return cleanly to Hangar for the next waypoint
      await page.evalJson(`(() => {
        const back = document.querySelector('#replayHud button.rh-btn')
        if (back) back.click()
        return Boolean(back)
      })()`)
      const left = await waitCond(page, `document.getElementById('hangar')?.hidden === false`, 8000)
      if (!left) {
        await tapKey(page, 'Escape', 'Escape', 27)
        await waitCond(page, `document.getElementById('hangar')?.hidden === false`, 5000)
      }
      await sleep(160)
    }

    const gpuHookErrors = isPreview ? ((await page.evalJson(`window.__oracleGpuErrors || []`)) || []) : []
    return {
      label,
      url,
      gpuRenderer,
      backend,
      shots,
      gpuErrors: [...gpuHookErrors.map(e => `${e.type}: ${e.message}`), ...tab.gpuConsoleErrors],
      consoleErrors: tab.consoleErrors,
      tslErrors: tab.tslErrors,
    }
  } finally {
    await tab.closeTab()
  }
}

async function setQualityHelper(page, mode) {
  const direct = await page.evalJson(`(() => {
    if (typeof window.__arenaDebug?.setQuality === 'function') {
      const r = window.__arenaDebug.setQuality(${JSON.stringify(String(mode))})
      return r !== false
    }
    return false
  })()`)
  if (direct) return true
  await tapKey(page, 'Escape', 'Escape', 27)
  await sleep(220)
  await page.evalJson(`document.getElementById('settings')?.click()`)
  await waitCond(page, `Boolean(document.getElementById('quality'))`, 4000)
  await page.evalJson(`(() => {
    const sel = document.getElementById('quality')
    if (!sel) return false
    sel.value = ${JSON.stringify(String(mode))}
    sel.dispatchEvent(new Event('input', { bubbles: true }))
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  await sleep(100)
  await page.evalJson(`document.getElementById('done')?.click()`)
  await sleep(150)
  await page.evalJson(`document.getElementById('resume')?.click()`)
  await sleep(180)
  return true
}

async function readQualityInt(page) {
  return page.evalJson(`(() => {
    const dq = window.__arenaDebug?.getQuality?.() ?? null
    if (typeof dq === 'number') return dq
    if (dq && typeof dq.q === 'number') return dq.q
    if (typeof window.__arenaEngine?.quality === 'number') return window.__arenaEngine.quality
    return window.__arenaMetrics?.report?.()?.quality ?? null
  })()`)
}

/**
 * Runs Oracle 2 (State-Transition & Streaming Fuzz Sweep) + Oracle 3 (90-Frame Camera Cadence)
 * in ONE continuous live Metal Chrome session with ZERO screenshots during timing windows.
 */
async function runOracle2And3(chrome, previewPlayUrl, { runOracle2 = true, runOracle3 = true } = {}) {
  const tab = await openTrackedTab(chrome, { injectGpuHook: true })
  const { page } = tab
  const oracle2Failures = []
  const oracle3Failures = []
  let oracle2Summary = null
  let oracle3Summary = null

  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await page.send('Page.navigate', { url: `${previewPlayUrl}?tsldebug=1` })
    const booted = await waitCond(page, `Boolean(window.__arenaMetrics?.report && document.getElementById('loading')?.hidden === true && !document.getElementById('explore')?.disabled)`, 35000)
    if (!booted) throw new Error('Oracle 2/3 Desktop WebGPU failed to boot Hangar')

    const combatReady = await waitCond(page, `Boolean(window.__arenaEngine?.combatReady)`, 45000)
    if (!combatReady) oracle2Failures.push('combatReady timed out (>45s)')

    await page.evalJson(`window.__arenaDebug?.setWeather?.('sun')`)
    await page.evalJson(`document.getElementById('explore').click()`)
    await waitCond(page, `((window.__arenaMetrics?.report?.()?.frames || 0) >= 6)`, 10000)
    await sleep(1000) // Warmup complete before zero-screenshot fuzz sweep

    if (runOracle2) {
      await page.evalJson(`window.__arenaMetrics?.reset?.()`)
      await page.evalJson(`window.__oracleGpuErrors.length = 0`)
      const startRep = await page.evalJson(`window.__arenaMetrics?.report?.() ?? null`)
      const startPrograms = Number(startRep?.gpu?.programs ?? 0)

      // 2A. Quality transitions: q=2 -> q=1 -> q=0 -> q=2 -> auto
      const qualityTrace = []
      for (const target of ['1', '0', '2', 'auto']) {
        await setQualityHelper(page, target)
        await sleep(480)
        const qNow = await readQualityInt(page)
        const gpuErrsNow = await page.evalJson(`window.__oracleGpuErrors.length`)
        qualityTrace.push({ target, appliedQ: qNow, gpuErrors: gpuErrsNow })
        if (target !== 'auto' && qNow !== Number(target)) {
          oracle2Failures.push(`quality transition to '${target}' did not apply (got q=${qNow})`)
        }
      }

      // 2B. Weather transitions: sun -> night -> storm -> sunset -> sun
      const weatherTrace = []
      for (const mode of ['sun', 'night', 'storm', 'sunset', 'sun']) {
        const applied = await page.evalJson(`window.__arenaDebug?.setWeather?.(${JSON.stringify(mode)}) ?? false`)
        await sleep(340)
        weatherTrace.push({ mode, applied })
      }

      // 2C. View/Mode & all 6 weapons + G shield + E guard + Q Full Burst
      await tapKey(page, 'KeyV', 'v', 86); await sleep(260) // 3P -> 1P
      await tapKey(page, 'KeyV', 'v', 86); await sleep(260) // 1P -> 3P
      await tapKey(page, 'Digit1', '1', 49); await sleep(180)
      await tapKey(page, 'Digit2', '2', 50); await sleep(180)
      await tapKey(page, 'Digit3', '3', 51); await sleep(180)
      await tapKey(page, 'KeyR', 'r', 82); await sleep(520) // Heavy -> WOL
      await tapKey(page, 'Digit1', '1', 49); await sleep(180)
      await tapKey(page, 'Digit2', '2', 50); await sleep(180)
      await tapKey(page, 'Digit3', '3', 51); await sleep(180)
      await tapKey(page, 'KeyR', 'r', 82); await sleep(520) // WOL -> Heavy
      await tapKey(page, 'KeyG', 'g', 71); await sleep(180) // Passive shield toggle
      await tapKey(page, 'KeyG', 'g', 71); await sleep(180)
      await tapKey(page, 'KeyE', 'e', 69, 220); await sleep(160) // Active Guard hold
      await tapKey(page, 'KeyQ', 'q', 81); await sleep(360) // Full Burst

      // 2D. 4-Quadrant Free Flight streaming tour (Kowloon -> Wan Chai -> Central -> Sheung Wan -> Victoria Peak)
      const tourLegs = [
        { name: 'kowloon-icc', x: -74, y: 70, z: -154, yaw: -0.431, pitch: -0.15, vx: 0, vy: 0, vz: -8 },
        { name: 'wanchai-hkcec', x: 138, y: 34, z: 88, yaw: 3.09, pitch: -0.06, vx: 0, vy: 0, vz: 8 },
        { name: 'central-ifc2', x: -132, y: 42, z: 20, yaw: 3.13, pitch: -0.04, vx: -6, vy: 0, vz: 8 },
        { name: 'sheung-wan-ubs', x: -302, y: 24, z: 14, yaw: Math.PI, pitch: -0.06, vx: 0, vy: 0, vz: 6 },
        { name: 'victoria-peak', x: -340, y: 94, z: 365, yaw: Math.PI, pitch: -0.18, vx: 0, vy: 0, vz: 4 },
      ]
      for (const leg of tourLegs) {
        await page.evalJson(`window.__arenaDebug?.setPilotPose?.(${JSON.stringify({ ...leg, weapon: 5, passiveShield: 0 })})`)
        await sleep(1100)
      }

      // Confirm Victoria Peak District 17 (+ District 19 if present) loaded
      let d17 = null
      let d19 = null
      const dDeadline = Date.now() + 5000
      while (Date.now() < dDeadline) {
        const distPayload = await page.evalJson(`window.__arenaDebug?.getDistricts?.() ?? window.__arenaEngine?.districts ?? null`)
        d17 = findDistrictState(distPayload, 17)
        d19 = findDistrictState(distPayload, 19)
        if (d17 && d17.hasBase && d17.baseReady && d17.tier !== 'none') break
        await sleep(200)
      }

      const endRep = await page.evalJson(`window.__arenaMetrics?.report?.() ?? null`)
      const finalQ = await readQualityInt(page)
      const eng = await page.evalJson(`({ backend: window.__arenaEngine?.backend, offscreenWorker: Boolean(window.__arenaEngine?.offscreenWorker), autoFitProfile: window.__arenaEngine?.autoFit?.profile || '', fallbackReason: window.__arenaEngine?.autoFit?.fallbackReason || '' })`)
      const gpuHookErrors = (await page.evalJson(`window.__oracleGpuErrors || []`)) || []
      const gpuValidationErrors = [
        ...gpuHookErrors.map(e => `${e.type}: ${e.message}`),
        ...tab.gpuConsoleErrors,
      ]
      const endPrograms = Number(endRep?.gpu?.programs ?? 0)
      const programsDelta = endPrograms - startPrograms

      oracle2Summary = {
        ...eng,
        finalQuality: finalQ,
        qualityTrace,
        weatherTrace,
        district17: d17,
        district19: d19,
        frames: endRep?.frames ?? 0,
        fpsAvg: endRep?.fpsAvg ?? null,
        p95Ms: endRep?.frame?.p95 ?? null,
        maxMs: endRep?.maxMs ?? null,
        freezes120: endRep?.freezes120 ?? 0,
        gpuDriverStalls50: endRep?.gpuDriverStalls50 ?? 0,
        programsDelta,
        gpuValidationErrors,
        consoleErrors: [...tab.consoleErrors],
        tslErrors: [...tab.tslErrors],
      }

      if (eng.backend !== 'webgpu') oracle2Failures.push(`expected webgpu backend, got ${eng.backend}`)
      if (gpuValidationErrors.length > 0) oracle2Failures.push(`GPUValidationError (${gpuValidationErrors.length}): ${gpuValidationErrors[0]}`)
      if (tab.consoleErrors.length > 0) oracle2Failures.push(`console.error (${tab.consoleErrors.length}): ${tab.consoleErrors[0]}`)
      if (tab.tslErrors.length > 0) oracle2Failures.push(`THREE.TSL error/warning (${tab.tslErrors.length}): ${tab.tslErrors[0]}`)
      if (Number(endRep?.freezes120 ?? 0) > 0) oracle2Failures.push(`Oracle 2 fuzz sweep recorded ${endRep.freezes120} freeze(s) >= 120ms (maxMs=${endRep.maxMs})`)
      if (Number(endRep?.gpuDriverStalls50 ?? 0) > 0) oracle2Failures.push(`Oracle 2 fuzz sweep recorded ${endRep.gpuDriverStalls50} >50ms gpu-driver-stall(s) (maxMs=${endRep.maxMs})`)
      if (finalQ !== 2) oracle2Failures.push(`unexpected quality lockout after fuzz sweep: q=${finalQ} (fallback=${eng.fallbackReason})`)
      if (!d17 || !d17.hasBase || !d17.baseReady || d17.tier === 'none') {
        oracle2Failures.push(`District 17 (Victoria Peak) failed to load during 4-quadrant streaming tour: ${JSON.stringify(d17)}`)
      }
    }

    if (runOracle3) {
      await page.send('Page.bringToFront').catch(() => {})
      await page.evalJson(`window.__arenaDebug?.setWeather?.('sun')`)
      await page.evalJson(`window.__arenaDebug?.setPilotPose?.({ x: 0, y: 50, z: 0, yaw: 0, pitch: -0.08, vx: 0, vy: 0, vz: 0, weapon: 1, passiveShield: 0 })`)
      await sleep(450)

      const rawCadence = await page.evalJson(`(async () => {
        if (typeof window.__arenaDebug?.getCameraYaw !== 'function') {
          return { supported: false, reason: 'window.__arenaDebug.getCameraYaw missing' }
        }
        const canvas = document.getElementById('space')
        if (!canvas) return { supported: false, reason: '#space canvas missing' }

        const makeMoveEvent = (dx) => {
          const ev = new PointerEvent('pointermove', {
            bubbles: true, cancelable: false, pointerType: 'mouse',
            buttons: 2, movementX: dx, movementY: 0, clientX: 720, clientY: 450,
          })
          if (ev.movementX !== dx) {
            try { Object.defineProperty(ev, 'movementX', { value: dx }) } catch {}
          }
          return ev
        }

        // Engage drag-look with RMB on weapon 1 (Dual Blades: zero scope, zero fire kick, zero enemies)
        canvas.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 720, clientY: 450,
        }))

        const WARMUP = 25
        const MEASURE = 90
        const samples = []
        let prevT = performance.now()
        let step = 0

        await new Promise((resolve) => {
          const tick = () => {
            const now = performance.now()
            const dtMs = now - prevT
            prevT = now
            const cam = window.__arenaDebug.getCameraYaw()
            if (step >= WARMUP && cam) {
              samples.push({
                dtMs,
                camYaw: cam.camYaw,
                pilotYaw: cam.pilotYaw,
                drawSeq: cam.drawSeq,
              })
            }
            step++
            if (step >= WARMUP + MEASURE + 1) {
              window.dispatchEvent(new MouseEvent('mouseup', {
                bubbles: true, cancelable: true, button: 2, buttons: 0, clientX: 720, clientY: 450,
              }))
              resolve()
              return
            }
            document.dispatchEvent(makeMoveEvent(6))
            requestAnimationFrame(tick)
          }
          document.dispatchEvent(makeMoveEvent(6))
          requestAnimationFrame(tick)
        })
        return { supported: true, samples }
      })()`, { awaitPromise: true })

      if (!rawCadence?.supported) {
        oracle3Failures.push(`Oracle 3 cannot run: ${rawCadence?.reason || 'unknown'}`)
        oracle3Summary = { ok: false, reason: rawCadence?.reason || 'unsupported' }
      } else {
        const evalRes = evaluateCameraCadence(rawCadence.samples)
        oracle3Summary = evalRes
        if (!evalRes.ok) {
          for (const r of evalRes.reasons) oracle3Failures.push(r)
        }
      }
    }

    return {
      oracle2: { ok: oracle2Failures.length === 0, failures: oracle2Failures, summary: oracle2Summary },
      oracle3: { ok: oracle3Failures.length === 0, failures: oracle3Failures, summary: oracle3Summary },
    }
  } finally {
    await tab.closeTab()
  }
}

function parseArgs(argv) {
  const out = {
    site: '',
    previewUrl: '',
    prod: DEFAULT_PROD_URL,
    shotsDir: '',
    chrome: '',
    only: '',
  }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--site') out.site = argv[++i]
    else if (a === '--preview' || a === '--url') out.previewUrl = argv[++i]
    else if (a === '--prod') out.prod = argv[++i]
    else if (a === '--shots-dir') out.shotsDir = argv[++i]
    else if (a === '--chrome') out.chrome = argv[++i]
    else if (a === '--only') out.only = argv[++i]
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.site && !args.previewUrl) {
    throw new Error('Usage: node scripts/verify-oracle.mjs --site <built-site-dir> [--prod <url|webgl2>] [--shots-dir <dir>] [--only oracle1|oracle2|oracle3]')
  }
  const runO1 = !args.only || args.only === 'oracle1'
  const runO2 = !args.only || args.only === 'oracle2'
  const runO3 = !args.only || args.only === 'oracle3'

  const chromeBin = findChromeBinary(args.chrome)
  const server = args.site ? await startStaticServer(args.site) : null
  const previewOrigin = args.previewUrl ? args.previewUrl.replace(/\/play.*$/, '') : server.origin
  const previewPlayUrl = `${previewOrigin}/play`
  const prodPlayUrl = args.prod === 'webgl2' ? `${previewPlayUrl}?engine=webgl2` : args.prod

  const noProdCache = process.argv.includes('--no-prod-cache')
  const coldCache = process.argv.includes('--cold-cache')
  const chrome = await launchMetalChrome(chromeBin, { coldCache })
  const started = performance.now()
  const failures = []
  const report = {
    oracle1: null,
    oracle2: null,
    oracle3: null,
    elapsedSec: 0,
  }

  try {
    if (runO1) {
      if (args.shotsDir) fs.mkdirSync(args.shotsDir, { recursive: true })
      const prodRev = (!noProdCache && args.prod !== 'webgl2') ? await fetchRemoteGameRevision(prodPlayUrl) : null
      let prodRun = null
      let prodCacheHit = false
      const oracleCacheDir = prodRev
        ? path.join(resolvePersistentCacheDir('sdg-bench-cache'), `oracle1-prod-${prodRev.replace(/[^a-zA-Z0-9_-]/g, '_')}`)
        : null
      if (oracleCacheDir && fs.existsSync(path.join(oracleCacheDir, 'meta.json'))) {
        try {
          const meta = JSON.parse(fs.readFileSync(path.join(oracleCacheDir, 'meta.json'), 'utf8'))
          const shots = new Map()
          let complete = meta?.prodUrl === prodPlayUrl && meta?.prodRev === prodRev
          for (const wp of ORACLE_WAYPOINTS) {
            const fp = path.join(oracleCacheDir, `${wp.id}.png`)
            if (!fs.existsSync(fp)) { complete = false; break }
            shots.set(wp.id, fs.readFileSync(fp))
          }
          if (complete) {
            prodRun = { backend: meta.backend || 'webgpu', shots }
            prodCacheHit = true
          }
        } catch {}
      }
      if (!prodRun) {
        prodRun = await captureReplayWaypoints(chrome, prodPlayUrl, {
          label: 'Prod',
          isPreview: false,
          waypoints: ORACLE_WAYPOINTS,
        })
        if (oracleCacheDir) {
          fs.mkdirSync(oracleCacheDir, { recursive: true })
          for (const wp of ORACLE_WAYPOINTS) {
            const png = prodRun.shots.get(wp.id)
            if (png) fs.writeFileSync(path.join(oracleCacheDir, `${wp.id}.png`), png)
          }
          fs.writeFileSync(path.join(oracleCacheDir, 'meta.json'), JSON.stringify({
            prodUrl: prodPlayUrl,
            prodRev,
            backend: prodRun.backend,
            cachedAt: new Date().toISOString(),
          }, null, 2))
        }
      }
      const previewRun = await captureReplayWaypoints(chrome, `${previewPlayUrl}?tsldebug=1`, {
        label: 'Preview',
        isPreview: true,
        waypoints: ORACLE_WAYPOINTS,
      })

      const o1Failures = []
      const waypointResults = []
      for (const wp of ORACLE_WAYPOINTS) {
        const prodPng = prodRun.shots.get(wp.id)
        const prevPng = previewRun.shots.get(wp.id)
        const cmp = compareVisualOracle(prevPng, prodPng, {
          isNight: Boolean(wp.isNight),
          skipSky: wp.skipSky !== false,
        })
        let cyanStreak = null
        if (wp.checkCyanStreak) {
          cyanStreak = detectCenterVerticalCyanStreak(prevPng)
          if (cyanStreak.detected) {
            o1Failures.push(`[${wp.id}] -80 deg ocean dive center vertical cyan streak detected (run=${cyanStreak.bestRunPx}px)`)
          }
        }
        let sideBySidePath = null
        if (args.shotsDir) {
          sideBySidePath = path.join(args.shotsDir, `oracle-${String(wp.index).padStart(2, '0')}-${wp.id}-sidebyside.png`)
          fs.writeFileSync(sideBySidePath, stitchSideBySidePng(prodPng, prevPng))
        }
        if (!cmp.ok) {
          for (const r of cmp.reasons) o1Failures.push(`[${wp.id}] ${r}`)
        }
        waypointResults.push({
          id: wp.id,
          label: wp.label,
          weather: wp.weather,
          ...cmp,
          cyanStreak,
          sideBySidePath,
        })
      }

      if (previewRun.backend !== 'webgpu') o1Failures.push(`Preview Oracle 1 expected webgpu, got ${previewRun.backend}`)
      if (previewRun.gpuErrors.length > 0) o1Failures.push(`Preview Oracle 1 GPUValidationError (${previewRun.gpuErrors.length}): ${previewRun.gpuErrors[0]}`)
      if (previewRun.consoleErrors.length > 0) o1Failures.push(`Preview Oracle 1 console.error (${previewRun.consoleErrors.length}): ${previewRun.consoleErrors[0]}`)
      if (previewRun.tslErrors.length > 0) o1Failures.push(`Preview Oracle 1 THREE.TSL error/warning (${previewRun.tslErrors.length}): ${previewRun.tslErrors[0]}`)

      report.oracle1 = {
        ok: o1Failures.length === 0,
        prodUrl: prodPlayUrl,
        prodRev,
        prodCacheHit,
        previewUrl: `${previewPlayUrl}?tsldebug=1`,
        prodBackend: prodRun.backend,
        previewBackend: previewRun.backend,
        gpuRenderer: previewRun.gpuRenderer,
        failures: o1Failures,
        waypoints: waypointResults,
      }
      failures.push(...o1Failures.map(f => `[Oracle1] ${f}`))
    }

    if (runO2 || runO3) {
      const o23 = await runOracle2And3(chrome, previewPlayUrl, { runOracle2: runO2, runOracle3: runO3 })
      if (runO2) {
        report.oracle2 = o23.oracle2
        failures.push(...o23.oracle2.failures.map(f => `[Oracle2] ${f}`))
      }
      if (runO3) {
        report.oracle3 = o23.oracle3
        failures.push(...o23.oracle3.failures.map(f => `[Oracle3] ${f}`))
      }
    }

    const elapsedMs = performance.now() - started
    report.elapsedSec = +(elapsedMs / 1000).toFixed(1)
    appendPerfSample('verifyOracleCachedProd', elapsedMs, { ok: failures.length === 0, only: args.only || 'all' })
    console.log(JSON.stringify({ ok: failures.length === 0, failures, report }, null, 2))
    if (failures.length > 0) process.exitCode = 1
  } finally {
    await chrome.close()
    if (server) await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(err => {
    console.error('[verify-oracle] FAIL:', err)
    process.exit(1)
  })
}
