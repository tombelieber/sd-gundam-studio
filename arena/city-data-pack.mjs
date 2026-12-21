import { gzipSync } from 'node:zlib'
import { CITY_MAGIC } from './city-data-codec.mjs'
import { align4, padJsonHeader } from './zero-copy.mjs'

/**
 * Pack the four static city datasets (`outlines`, `roadLines`, `promenades`,
 * `northernDistricts`) into one 4-byte-aligned CTY1 binary container.
 * Build-time / Node-only module (uses `node:zlib`).
 */
export function packCityData({ outlines, roadLines, promenades, northernDistricts }, { gzip = true } = {}) {
  const oRows = outlines.length
  const oOff = new Uint32Array(oRows + 1)
  let oValCount = 0
  for (let i = 0; i < oRows; i++) oValCount += outlines[i].length
  const oVals = new Int16Array(oValCount)
  let cursor = 0
  for (let i = 0; i < oRows; i++) {
    oOff[i] = cursor
    const row = outlines[i]
    for (let j = 0; j < row.length; j++) {
      const val = row[j]
      if (!Number.isInteger(val) || val < -32768 || val > 32767) {
        throw new RangeError(`Outline value out of Int16 range: ${val}`)
      }
      oVals[cursor++] = val
    }
  }
  oOff[oRows] = cursor

  const rRows = roadLines.length
  const rOff = new Uint32Array(rRows + 1)
  const rProf = new Uint16Array(rRows)
  let rCoordCount = 0
  for (let i = 0; i < rRows; i++) rCoordCount += roadLines[i].points.length * 2
  const rPts = new Int16Array(rCoordCount)
  cursor = 0
  for (let i = 0; i < rRows; i++) {
    const road = roadLines[i]
    rOff[i] = cursor
    rProf[i] = (road.lanes & 7)
      | ((road.layer & 3) << 3)
      | ((road.speed & 3) << 5)
      | (road.oneWay ? 128 : 0)
      | (road.fromGround ? 256 : 0)
      | (road.toGround ? 512 : 0)
    const pts = road.points
    for (let j = 0; j < pts.length; j++) {
      const qx = Math.round(pts[j][0] * 10)
      const qz = Math.round(pts[j][1] * 10)
      if (qx < -32768 || qx > 32767 || qz < -32768 || qz > 32767) {
        throw new RangeError(`Road coordinate out of Int16 decimetre range: ${pts[j]}`)
      }
      rPts[cursor++] = qx
      rPts[cursor++] = qz
    }
  }
  rOff[rRows] = cursor

  const pRows = promenades.length
  const pOff = new Uint32Array(pRows + 1)
  let pValCount = 0
  for (let i = 0; i < pRows; i++) pValCount += promenades[i].length
  const pVals = new Int32Array(pValCount)
  cursor = 0
  for (let i = 0; i < pRows; i++) {
    pOff[i] = cursor
    const row = promenades[i]
    if (row.length > 0) pVals[cursor++] = row[0]
    for (let j = 1; j < row.length; j++) pVals[cursor++] = Math.round(row[j] * 10)
  }
  pOff[pRows] = cursor

  const northClean = northernDistricts.replace(/\s+/g, '')
  const northBytes = Buffer.from(northClean, 'base64')

  let pos = 0
  const place = byteLen => {
    const off = pos
    pos = align4(pos + byteLen)
    return off
  }
  const oOffOffset = place(oOff.byteLength)
  const oValsOffset = place(oVals.byteLength)
  const rOffOffset = place(rOff.byteLength)
  const rProfOffset = place(rProf.byteLength)
  const rPtsOffset = place(rPts.byteLength)
  const pOffOffset = place(pOff.byteLength)
  const pValsOffset = place(pVals.byteLength)
  const nOffset = place(northBytes.byteLength)
  const rawBytes = pos

  const slab = new Uint8Array(rawBytes)
  slab.set(new Uint8Array(oOff.buffer), oOffOffset)
  slab.set(new Uint8Array(oVals.buffer), oValsOffset)
  slab.set(new Uint8Array(rOff.buffer), rOffOffset)
  slab.set(new Uint8Array(rProf.buffer), rProfOffset)
  slab.set(new Uint8Array(rPts.buffer), rPtsOffset)
  slab.set(new Uint8Array(pOff.buffer), pOffOffset)
  slab.set(new Uint8Array(pVals.buffer), pValsOffset)
  slab.set(northBytes, nOffset)

  const payload = gzip ? gzipSync(slab, { level: 9 }) : slab
  const header = {
    format: 1,
    compression: gzip ? 'gzip' : 'none',
    rawBytes,
    packedBytes: payload.byteLength,
    outlines: { rows: oRows, vals: oValCount, offOffset: oOffOffset, valsOffset: oValsOffset },
    roads: { rows: rRows, pts: rCoordCount >> 1, offOffset: rOffOffset, profOffset: rProfOffset, ptsOffset: rPtsOffset },
    promenades: { rows: pRows, vals: pValCount, offOffset: pOffOffset, valsOffset: pValsOffset },
    north: { byteLength: northBytes.byteLength, offset: nOffset }
  }
  const headerBytes = padJsonHeader(JSON.stringify(header))
  const out = new Uint8Array(8 + headerBytes.byteLength + payload.byteLength)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, CITY_MAGIC, false)
  dv.setUint32(4, headerBytes.byteLength, true)
  out.set(headerBytes, 8)
  out.set(payload, 8 + headerBytes.byteLength)
  return { bytes: out, header, rawBytes }
}

/** Convenience helper to load & pack the 4 repository city modules at build time. */
export async function buildCityDataAsset(options) {
  const [{ outlines }, { roadLines }, { promenades }, { northernDistricts }] = await Promise.all([
    import('./skyline-data.mjs'),
    import('./roads-data.mjs'),
    import('./roads-promenades.mjs'),
    import('./skyline-north.mjs')
  ])
  return packCityData({ outlines, roadLines, promenades, northernDistricts }, options)
}
