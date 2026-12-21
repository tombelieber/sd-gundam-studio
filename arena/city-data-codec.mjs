import { unpackBytes } from './survey-header.mjs'
import { align4, viewTypedArray } from './zero-copy.mjs'

export const CITY_MAGIC = 0x43545931 // "CTY1"
const SPEED_WIDTHS = [0.58, 0.64, 0.68]

const checked = (cond, msg = 'Invalid city data package') => {
  if (!cond) throw new Error(msg)
}

/**
 * Parse a 4-byte-aligned CTY1 binary container header and return the header
 * metadata alongside a zero-copy payload subarray.
 */
export function parseCityContainer(bytes) {
  const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  checked(src.byteLength >= 12 && src.byteLength <= 16 * 1024 * 1024, 'City data size out of range')
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength)
  checked(view.getUint32(0, false) === CITY_MAGIC, 'Invalid city data magic')
  const headerLen = view.getUint32(4, true)
  const payloadStart = 8 + headerLen
  checked(headerLen > 0 && headerLen <= 4096 && payloadStart <= src.byteLength, 'Invalid city data header length')
  const header = JSON.parse(new TextDecoder().decode(src.subarray(8, payloadStart)))
  checked(header?.format === 1, 'Unsupported city data format')
  checked(header.compression === 'gzip' || header.compression === 'none', 'Unsupported city compression')
  checked(Number.isInteger(header.rawBytes) && header.rawBytes >= 0 && header.rawBytes % 4 === 0, 'Unaligned city slab')
  checked(Number.isInteger(header.packedBytes) && payloadStart + header.packedBytes === src.byteLength, 'Truncated city payload')
  return {
    header,
    payload: src.subarray(payloadStart, payloadStart + header.packedBytes)
  }
}

/**
 * Decode a CTY1 payload into one exact-sized 4-byte-aligned Transferable ArrayBuffer slab.
 */
export async function unpackCitySlab(header, payload) {
  if (header.compression === 'gzip') {
    const plain = await unpackBytes(payload, header.rawBytes)
    return plain.buffer
  }
  checked(payload.byteLength === header.rawBytes, 'Uncompressed city size mismatch')
  if (payload.byteOffset === 0 && payload.byteLength === payload.buffer.byteLength) {
    return payload.buffer
  }
  const copy = new Uint8Array(align4(header.rawBytes))
  copy.set(payload)
  return copy.buffer
}

/**
 * Return zero-copy TypedArray views directly over `slab` (preserving `.buffer === slab`
 * when 4-byte aligned, with safe fallback via `viewTypedArray` for legacy unaligned buffers).
 */
export function materializeCityViews(header, slab, baseOffset = 0) {
  const { outlines: o, roads: r, promenades: p, north: n } = header
  return {
    outlinesOff: viewTypedArray(Uint32Array, slab, baseOffset + o.offOffset, o.rows + 1),
    outlinesVals: viewTypedArray(Int16Array, slab, baseOffset + o.valsOffset, o.vals),
    roadsOff: viewTypedArray(Uint32Array, slab, baseOffset + r.offOffset, r.rows + 1),
    roadsProf: viewTypedArray(Uint16Array, slab, baseOffset + r.profOffset, r.rows),
    roadsPts: viewTypedArray(Int16Array, slab, baseOffset + r.ptsOffset, r.pts * 2),
    promOff: viewTypedArray(Uint32Array, slab, baseOffset + p.offOffset, p.rows + 1),
    promVals: viewTypedArray(Int32Array, slab, baseOffset + p.valsOffset, p.vals),
    northBytes: viewTypedArray(Uint8Array, slab, baseOffset + n.offset, n.byteLength)
  }
}

function uint8ToBase64(bytes) {
  if (typeof Buffer === 'function' && typeof Buffer.from === 'function') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * Materialize the exact JS structures exported by skyline-data, roads-data,
 * roads-promenades, and skyline-north from a decoded CTY1 slab.
 */
export function hydrateCityArrays(header, slab, baseOffset = 0) {
  const v = materializeCityViews(header, slab, baseOffset)
  const oRows = header.outlines.rows
  const outlines = new Array(oRows)
  for (let i = 0; i < oRows; i++) {
    const start = v.outlinesOff[i]
    const end = v.outlinesOff[i + 1]
    const len = end - start
    const row = new Array(len)
    for (let j = 0; j < len; j++) row[j] = v.outlinesVals[start + j]
    outlines[i] = row
  }

  const rRows = header.roads.rows
  const roadLines = new Array(rRows)
  for (let i = 0; i < rRows; i++) {
    const profile = v.roadsProf[i]
    const lanes = profile & 7
    const layer = (profile >> 3) & 3
    const speed = (profile >> 5) & 3
    const start = v.roadsOff[i]
    const end = v.roadsOff[i + 1]
    const ptCount = (end - start) >> 1
    const points = new Array(ptCount)
    for (let j = 0, k = start; j < ptCount; j++, k += 2) {
      points[j] = [v.roadsPts[k] / 10, v.roadsPts[k + 1] / 10]
    }
    roadLines[i] = {
      width: lanes * SPEED_WIDTHS[speed] + 0.16,
      lanes,
      points,
      elevated: layer > 0,
      layer,
      speed,
      oneWay: !!(profile & 128),
      fromGround: !!(profile & 256),
      toGround: !!(profile & 512)
    }
  }

  const pRows = header.promenades.rows
  const promenades = new Array(pRows)
  for (let i = 0; i < pRows; i++) {
    const start = v.promOff[i]
    const end = v.promOff[i + 1]
    const len = end - start
    const row = new Array(len)
    if (len > 0) row[0] = v.promVals[start]
    for (let j = 1; j < len; j++) row[j] = v.promVals[start + j] / 10
    promenades[i] = row
  }

  const northernDistricts = uint8ToBase64(v.northBytes)
  return { outlines, roadLines, promenades, northernDistricts }
}
