#!/usr/bin/env node
// Seeds local hk3d-cache (and optionally Cloudflare R2 bucket `sd-gundam-hk3d`)
// from official Dec 2026 HKSAR LandsD 3D-PHOTO 3D Tiles 1.1 (3dtiles/f2).
// Strips b3dm headers and patches KHR_texture_basisu once offline so both
// Browser WebGPU and Native Rust wgpu consume identical KTX2 `.bin` payloads.
// Zero hardcoded user paths or API keys; pass HKSAR_CSDI_KEY via env.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { patchB3dmToKtx2Binary } from '../arena/hk3d-proxy.mjs'

const UPSTREAM = 'https://data.map.gov.hk/api/3d-data/3dtiles/f2/'
const KEY = process.env.HKSAR_CSDI_KEY || ''
const OUT_DIR =
  process.env.SDG_HK3D_CACHE ||
  path.join(os.homedir(), 'dev', '@vicky-ai', 'sd-gundam', 'references', 'arena', 'analysis', 'hk3d-cache')
const UPLOAD_R2 = process.argv.includes('--upload-r2')
const BUCKET = process.env.HK3D_R2_BUCKET || 'sd-gundam-hk3d'

if (!KEY) {
  console.error('[hk3d-seed] Set HKSAR_CSDI_KEY env var before seeding.')
  process.exit(2)
}

function toEcef(lonDeg, latDeg, h = 25) {
  const a = 6378137.0, e2 = 0.00669437999014
  const lon = (lonDeg * Math.PI) / 180, lat = (latDeg * Math.PI) / 180
  const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
  return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * (1 - e2) + h) * Math.sin(lat)]
}
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
function mulPoint(m, p) {
  return [m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12], m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13], m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]]
}
function mulDir(m, d) {
  return [m[0]*d[0]+m[4]*d[1]+m[8]*d[2], m[1]*d[0]+m[5]*d[1]+m[9]*d[2], m[2]*d[0]+m[6]*d[1]+m[10]*d[2]]
}
function mulMat4(a, b) {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]
  return o
}
function boxSphere(box, m) {
  const c = mulPoint(m, [box[0], box[1], box[2]])
  const ax = mulDir(m, [box[3], box[4], box[5]])
  const ay = mulDir(m, [box[6], box[7], box[8]])
  const az = mulDir(m, [box[9], box[10], box[11]])
  return { c, rad: Math.hypot(ax[0], ax[1], ax[2]) + Math.hypot(ay[0], ay[1], ay[2]) + Math.hypot(az[0], az[1], az[2]) }
}

// Target Hero Zones across Dec 2026 HK Metro (Kai Tak Sports Park, AIRSIDE, Cruise Runway, Central/Henderson, West Kowloon M+)
const ZONES = [
  { name: 'Kai Tak Sports Park', ecef: toEcef(114.1973, 22.3230, 25), radiusM: 520, minGe: 2.5 },
  { name: 'AIRSIDE & Kai Tak Station', ecef: toEcef(114.1994, 22.3306, 30), radiusM: 380, minGe: 4.0 },
  { name: 'Kai Tak Cruise Terminal', ecef: toEcef(114.2100, 22.3091, 20), radiusM: 550, minGe: 4.5 },
  { name: 'Central IFC & The Henderson', ecef: toEcef(114.1605, 22.2820, 40), radiusM: 500, minGe: 6.0 },
  { name: 'West Kowloon M+ & ICC', ecef: toEcef(114.1588, 22.3015, 30), radiusM: 460, minGe: 6.0 }
]

const seenJson = new Set()
const binTasks = new Map() // relBin -> { upstreamRel, mat, ge }

async function fetchAndSaveJson(rel) {
  if (seenJson.has(rel)) {
    return JSON.parse(fs.readFileSync(path.join(OUT_DIR, rel), 'utf8'))
  }
  seenJson.add(rel)
  const dst = path.join(OUT_DIR, rel)
  let raw
  if (fs.existsSync(dst)) {
    raw = fs.readFileSync(dst, 'utf8')
  } else {
    const r = await fetch(`${UPSTREAM}${rel}?key=${encodeURIComponent(KEY)}`)
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${rel}`)
    raw = (await r.text()).replace(/\.b3dm\b/g, '.bin')
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.writeFileSync(dst, raw)
  }
  return JSON.parse(raw)
}

function zoneTargetGe(c, rad) {
  let best = Infinity
  for (const z of ZONES) {
    const d = Math.hypot(c[0] - z.ecef[0], c[1] - z.ecef[1], c[2] - z.ecef[2])
    if (d <= rad + z.radiusM && z.minGe < best) best = z.minGe
  }
  return best
}

async function walk(node, baseRel, parentMat) {
  const mat = node.transform ? mulMat4(parentMat, node.transform) : parentMat
  let minGe = 25 // Always keep coarse horizon tiles (ge >= 25m) across Region 11!
  if (node.boundingVolume?.box) {
    const { c, rad } = boxSphere(node.boundingVolume.box, mat)
    const zGe = zoneTargetGe(c, rad)
    if (zGe < minGe) minGe = zGe
  }
  const uri = node.content?.uri || ''
  const resolveRel = rel => path.posix.normalize(path.posix.join(path.posix.dirname(baseRel), rel))
  if (uri.endsWith('.json')) {
    const nextRel = resolveRel(uri)
    const sub = await fetchAndSaveJson(nextRel)
    await walk(sub.root, nextRel, mat)
    return
  }
  const ge = node.geometricError ?? 999
  if (uri.endsWith('.bin')) {
    const relBin = resolveRel(uri)
    if (!binTasks.has(relBin)) {
      binTasks.set(relBin, { upstreamRel: relBin.slice(0, -4) + '.b3dm', mat, ge })
    }
  }
  if (ge > minGe && Array.isArray(node.children)) {
    for (const ch of node.children) await walk(ch, baseRel, mat)
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  await fetchAndSaveJson('tileset.json')
  const reg11 = await fetchAndSaveJson('11/tileset.json')
  await walk(reg11.root, '11/tileset.json', ID)

  const list = [...binTasks.entries()]
  console.log(`[hk3d-seed] Discovered ${seenJson.size} tileset JSONs + ${list.length} hero KTX2 tiles`)

  let downloaded = 0, cached = 0, totalBytes = 0
  const CONC = 12
  for (let i = 0; i < list.length; i += CONC) {
    const batch = list.slice(i, i + CONC)
    await Promise.all(batch.map(async ([relBin, info]) => {
      const dst = path.join(OUT_DIR, relBin)
      if (fs.existsSync(dst)) {
        cached++
        totalBytes += fs.statSync(dst).size
        return
      }
      const r = await fetch(`${UPSTREAM}${info.upstreamRel}?key=${encodeURIComponent(KEY)}`)
      if (!r.ok) return
      const patched = patchB3dmToKtx2Binary(await r.arrayBuffer())
      fs.mkdirSync(path.dirname(dst), { recursive: true })
      fs.writeFileSync(dst, patched)
      downloaded++
      totalBytes += patched.byteLength
    }))
  }

  // Write a compact local index for native-client offline rendering
  const nativeIndex = list
    .filter(([relBin]) => fs.existsSync(path.join(OUT_DIR, relBin)))
    .map(([relBin, info]) => ({ rel: relBin, ge: info.ge, mat: info.mat }))
  fs.writeFileSync(path.join(OUT_DIR, 'native-index.json'), JSON.stringify({ tiles: nativeIndex }))

  console.log(`[hk3d-seed] Local cache ready: ${downloaded} new, ${cached} cached, ${(totalBytes / 1048576).toFixed(1)} MB at ${OUT_DIR}`)

  if (UPLOAD_R2) {
    const allFiles = [...seenJson, ...nativeIndex.map(x => x.rel)]
    console.log(`[hk3d-seed] Uploading ${allFiles.length} objects to R2 bucket ${BUCKET}...`)
    let ok = 0
    for (const rel of allFiles) {
      const fp = path.join(OUT_DIR, rel)
      const ct = rel.endsWith('.bin') ? 'application/octet-stream' : 'application/json'
      execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `${BUCKET}/f2/${rel}`, '--file', fp, '--content-type', ct, '--remote'], {
        stdio: 'ignore'
      })
      ok++
      if (ok % 50 === 0 || ok === allFiles.length) console.log(`[hk3d-seed] R2 uploaded ${ok}/${allFiles.length}`)
    }
  }
}

main().catch(err => {
  console.error('[hk3d-seed] fatal:', err)
  process.exit(1)
})
