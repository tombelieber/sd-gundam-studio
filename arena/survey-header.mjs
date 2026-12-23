import { align4 } from './zero-copy.mjs'

const integer = (n, max) => Number.isInteger(n) && n > 0 && n <= max
export const checked = condition => {
  if (!condition) throw new Error('District package is incomplete')
}

export function readHeader(bytes, id, tier) {
  checked(bytes.length >= 16 && bytes.length <= 24 * 1024 * 1024)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  checked(view.getUint32(0) === 0x53564d31)
  const offset = 8 + view.getUint32(4, true)
  checked(offset <= 4096 && offset < bytes.length)
  const h = JSON.parse(new TextDecoder().decode(bytes.subarray(8, offset)))
  checked(h?.format === 1 && h.id === id && h.tier === tier)
  checked(Array.isArray(h.min) && h.min.length === 3 && h.min.every(Number.isFinite))
  checked(h.scale > 0 && h.scale < 1000 && Number.isFinite(h.scale))
  if (h.max) checked(Array.isArray(h.max) && h.max.length === 3 && h.max.every(
    (v, i) => Number.isFinite(v) && v > h.min[i] && v - h.min[i] <= h.scale + 1e-6))
  checked(integer(h.vertices, 2_000_000) && integer(h.count, 6_000_000) && h.count % 3 === 0)
  checked(Array.isArray(h.bytes) && h.bytes.length === 3 && h.bytes.every(n => integer(n, 24_000_000)))
  checked(integer(h.packed, bytes.length - offset - 12))
  checked([512, 1024, 2048, 4096].includes(h.resolution))
  const at = offset + h.packed
  checked(view.getUint32(at) === 0x52494646 && view.getUint32(at + 8) === 0x57454250)
  checked(view.getUint32(at + 4, true) + 8 === bytes.length - at)
  return { h, mesh: bytes.subarray(offset, at), atlas: bytes.subarray(at) }
}

/** Zero-copy gunzip into one exact-sized Uint8Array using a push stream over the subarray view. */
export async function unpackBytes(bytes, length) {
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    }
  })
  const stream = source.pipeThrough(new DecompressionStream('gzip'))
  const plain = new Uint8Array(length)
  const reader = stream.getReader()
  let offset = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      checked(offset + value.length <= length)
      plain.set(value, offset)
      offset += value.length
    }
    checked(offset === length)
    return plain
  } finally {
    reader.cancel().catch(() => {})
  }
}

/** Allocate one contiguous 4-byte-aligned Transferable slab holding pos + face + indices. */
export function allocateSurveySlab(vertices, count) {
  const posBytes = vertices * 12
  const faceBytes = vertices * 4
  const u32 = vertices > 65535
  const IndexType = u32 ? Uint32Array : Uint16Array
  const indexOffset = posBytes + faceBytes // 16 * vertices -> 16-byte aligned
  const indexBytes = align4(count * IndexType.BYTES_PER_ELEMENT)
  const slab = new ArrayBuffer(indexOffset + indexBytes)
  return {
    slab,
    posArray: new Uint16Array(slab, 0, vertices * 6),
    faceArray: new Int8Array(slab, posBytes, vertices * 4),
    indexArray: new IndexType(slab, indexOffset, count),
    posBytes,
    indexOffset,
    u32
  }
}

export function decodeMeshIntoSlab(decoder, h, raw) {
  const { vertices, count, bytes: [a, b] } = h
  const out = allocateSurveySlab(vertices, count)
  const { slab, posBytes, indexOffset, indexArray } = out
  decoder.decodeVertexBuffer(new Uint8Array(slab, 0, posBytes), vertices, 12, raw.subarray(0, a))
  decoder.decodeVertexBuffer(new Uint8Array(slab, posBytes, vertices * 4), vertices, 4, raw.subarray(a, a + b))
  decoder.decodeIndexBuffer(
    new Uint8Array(slab, indexOffset, count * indexArray.BYTES_PER_ELEMENT),
    count,
    indexArray.BYTES_PER_ELEMENT,
    raw.subarray(a + b)
  )
  return out
}

/**
 * Pack decoded survey streams into a single compact 24-byte/vertex 4-byte-aligned
 * WebGPU Transferable slab OFF-THREAD (zero Float32 expansion of position/uv/normal;
 * -40% vertex VRAM & bandwidth vs legacy 40 B/v Float32 expansion):
 * - Stream 0 (12 B/v, Uint16 stride 6): position unorm16x4 @0 (8B) + uv unorm16x2 @4 (4B)
 * - Stream 1 (4 B/v, Int8 stride 4):    normal snorm8x4 @0 (4B)
 * - Stream 2 (8 B/v, Float32 stride 2): exposureSeed f32 @0 (4B) + surfaceClass f32 @1 (4B)
 */
export function promoteSurveyWebGPUSlab(h, posArray, faceArray, indexArray) {
  const vertices = h.vertices
  const count = h.count
  const u32 = vertices > 65535
  const IndexType = u32 ? Uint32Array : Uint16Array
  const posUvBytes = vertices * 12 // 6 * Uint16 -> multiple of 4
  const normOffset = posUvBytes
  const normBytes = vertices * 4 // 4 * Int8 -> multiple of 4
  const metaOffset = normOffset + normBytes
  const metaBytes = vertices * 8 // 2 * Float32 -> multiple of 4
  const indexOffset = metaOffset + metaBytes
  const indexBytes = align4(count * IndexType.BYTES_PER_ELEMENT)
  const slab = new ArrayBuffer(indexOffset + indexBytes)
  const posUvArray = new Uint16Array(slab, 0, vertices * 6)
  const normArray = new Int8Array(slab, normOffset, vertices * 4)
  const metaArray = new Float32Array(slab, metaOffset, vertices * 2)
  const idxOut = new IndexType(slab, indexOffset, count)
  idxOut.set(indexArray)
  for (let i = 0, pOff = 0, fOff = 0, mOff = 0; i < vertices; i++, pOff += 6, fOff += 4, mOff += 2) {
    posUvArray[pOff] = posArray[pOff]
    posUvArray[pOff + 1] = posArray[pOff + 1]
    posUvArray[pOff + 2] = posArray[pOff + 2]
    posUvArray[pOff + 3] = 0
    posUvArray[pOff + 4] = posArray[pOff + 3]
    posUvArray[pOff + 5] = posArray[pOff + 4]
    normArray[fOff] = faceArray[fOff]
    normArray[fOff + 1] = faceArray[fOff + 1]
    normArray[fOff + 2] = faceArray[fOff + 2]
    normArray[fOff + 3] = 0
    metaArray[mOff] = posArray[pOff + 5]
    metaArray[mOff + 1] = faceArray[fOff + 3]
  }
  return {
    slab,
    posUvArray,
    normArray,
    metaArray,
    indexArray: idxOut,
    normOffset,
    metaOffset,
    indexOffset,
    u32,
    bytesPerVertex: 24
  }
}
