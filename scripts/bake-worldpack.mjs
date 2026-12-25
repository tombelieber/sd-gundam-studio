#!/usr/bin/env node
// Build-time baker producing read-only WorldPack v1 (WPK1) binary from real HK city modules.
// Zero game-specific symbols: encodes real-world scale (metersPerUnit = 5.0),
// 53,441 slab SoA AABBs, 12,407 destructible ChunkGrids, and 12u 2D CSR spatial index.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildings } from '../arena/skyline-collision.mjs'
import { gridOf } from '../arena/chunk-layout.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const defaultOut = path.join(repoRoot, 'output', 'hk-victoria-harbour.worldpack')
const outArg = process.argv.indexOf('--out')
const outPath = outArg >= 0 && process.argv[outArg + 1]
  ? path.resolve(process.argv[outArg + 1])
  : defaultOut

const CELL_SIZE = 12.0
const METERS_PER_UNIT = 5.0
const slabCount = buildings.length
if (slabCount < 53000) {
  throw new Error(`Expected >= 53000 HK buildings, got ${slabCount}`)
}

const grids = []
const gridIdByRef = new Map()
let maxChunkId = 1
let minCX = Infinity
let maxCX = -Infinity
let minCZ = Infinity
let maxCZ = -Infinity

const slabGridIdx = new Uint16Array(slabCount)
for (let i = 0; i < slabCount; i++) {
  const b = buildings[i]
  const hw = b.w * 0.5
  const hd = b.d * 0.5
  const c0x = Math.floor((b.x - hw) / CELL_SIZE)
  const c1x = Math.floor((b.x + hw) / CELL_SIZE)
  const c0z = Math.floor((b.z - hd) / CELL_SIZE)
  const c1z = Math.floor((b.z + hd) / CELL_SIZE)
  if (c0x < minCX) minCX = c0x
  if (c1x > maxCX) maxCX = c1x
  if (c0z < minCZ) minCZ = c0z
  if (c1z > maxCZ) maxCZ = c1z

  const g = gridOf(b)
  if (g) {
    let gid = gridIdByRef.get(g)
    if (gid === undefined) {
      gid = grids.length + 1
      gridIdByRef.set(g, gid)
      grids.push(g)
      if (g.end > maxChunkId) maxChunkId = g.end
    }
    slabGridIdx[i] = gid
  }
}

const gridW = maxCX - minCX + 1
const gridH = maxCZ - minCZ + 1
const cellCount = gridW * gridH
const counts = new Uint32Array(cellCount)

for (let i = 0; i < slabCount; i++) {
  const b = buildings[i]
  const hw = b.w * 0.5
  const hd = b.d * 0.5
  const c0x = Math.floor((b.x - hw) / CELL_SIZE)
  const c1x = Math.floor((b.x + hw) / CELL_SIZE)
  const c0z = Math.floor((b.z - hd) / CELL_SIZE)
  const c1z = Math.floor((b.z + hd) / CELL_SIZE)
  for (let cz = c0z; cz <= c1z; cz++) {
    const row = (cz - minCZ) * gridW
    for (let cx = c0x; cx <= c1x; cx++) {
      counts[row + (cx - minCX)]++
    }
  }
}

const offsets = new Uint32Array(cellCount + 1)
let totalEntries = 0
for (let c = 0; c < cellCount; c++) {
  offsets[c] = totalEntries
  totalEntries += counts[c]
}
offsets[cellCount] = totalEntries

const cursor = new Uint32Array(offsets.subarray(0, cellCount))
const cellSlabs = new Uint32Array(totalEntries)
for (let i = 0; i < slabCount; i++) {
  const b = buildings[i]
  const hw = b.w * 0.5
  const hd = b.d * 0.5
  const c0x = Math.floor((b.x - hw) / CELL_SIZE)
  const c1x = Math.floor((b.x + hw) / CELL_SIZE)
  const c0z = Math.floor((b.z - hd) / CELL_SIZE)
  const c1z = Math.floor((b.z + hd) / CELL_SIZE)
  for (let cz = c0z; cz <= c1z; cz++) {
    const row = (cz - minCZ) * gridW
    for (let cx = c0x; cx <= c1x; cx++) {
      cellSlabs[cursor[row + (cx - minCX)]++] = i
    }
  }
}

const align4 = n => (n + 3) & ~3
const slabsOff = 64
const gridsOff = align4(slabsOff + slabCount * 28)
const csrOff = align4(gridsOff + grids.length * 40)
const csrIdxOff = align4(csrOff + (cellCount + 1) * 4)
const totalBytes = align4(csrIdxOff + totalEntries * 4)

const buf = new ArrayBuffer(totalBytes)
const dv = new DataView(buf)
dv.setUint32(0, 0x314b5057, true) // 'WPK1'
dv.setUint32(4, 1, true)
dv.setUint32(8, slabCount, true)
dv.setUint32(12, grids.length, true)
dv.setInt32(16, gridW, true)
dv.setInt32(20, gridH, true)
dv.setInt32(24, minCX, true)
dv.setInt32(28, minCZ, true)
dv.setFloat32(32, CELL_SIZE, true)
dv.setUint32(36, totalEntries, true)
dv.setUint32(40, maxChunkId, true)
dv.setUint32(44, slabsOff, true)
dv.setUint32(48, gridsOff, true)
dv.setUint32(52, csrOff, true)
dv.setUint32(56, csrIdxOff, true)
dv.setFloat32(60, METERS_PER_UNIT, true)

for (let i = 0; i < slabCount; i++) {
  const b = buildings[i]
  const o = slabsOff + i * 28
  dv.setFloat32(o, b.x, true)
  dv.setFloat32(o + 4, b.z, true)
  dv.setFloat32(o + 8, b.w * 0.5, true)
  dv.setFloat32(o + 12, b.d * 0.5, true)
  dv.setFloat32(o + 16, b.base ?? -1, true)
  dv.setFloat32(o + 20, b.h, true)
  dv.setUint16(o + 24, slabGridIdx[i], true)
  dv.setUint16(o + 26, 0, true)
}

for (let i = 0; i < grids.length; i++) {
  const g = grids[i]
  const o = gridsOff + i * 40
  dv.setUint32(o, g.base, true)
  dv.setUint32(o + 4, g.end, true)
  dv.setFloat32(o + 8, g.left, true)
  dv.setFloat32(o + 12, g.back, true)
  dv.setFloat32(o + 16, g.ground, true)
  dv.setFloat32(o + 20, g.cw, true)
  dv.setFloat32(o + 24, g.ch, true)
  dv.setFloat32(o + 28, g.cd, true)
  dv.setUint16(o + 32, g.nx, true)
  dv.setUint16(o + 34, g.ny, true)
  dv.setUint16(o + 36, g.nz, true)
  dv.setUint16(o + 38, g.hp, true)
}

new Uint32Array(buf, csrOff, cellCount + 1).set(offsets)
new Uint32Array(buf, csrIdxOff, totalEntries).set(cellSlabs)

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, new Uint8Array(buf))
console.log(JSON.stringify({
  outPath: path.relative(repoRoot, outPath),
  slabCount,
  gridCount: grids.length,
  cellCount,
  totalEntries,
  maxChunkId,
  bytes: totalBytes,
}))
