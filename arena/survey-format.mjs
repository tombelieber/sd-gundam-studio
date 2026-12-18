import { releaseImageOnUpload } from './texture-memory.mjs'
import * as T from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

// Two interleaved streams remain packed on the GPU: 16 bytes per vertex.
// The mesh uses a uniform world scale so the original normals need no correction.
const decoder = MeshoptDecoder.ready?.then(() => true, () => false)
const integer = (n, max) => Number.isInteger(n) && n > 0 && n <= max
const checked = condition => {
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
    (v,i) => Number.isFinite(v) && v > h.min[i] && v - h.min[i] <= h.scale + 1e-6))
  checked(integer(h.vertices, 2_000_000) && integer(h.count, 6_000_000) && h.count % 3 === 0)
  checked(Array.isArray(h.bytes) && h.bytes.length === 3 && h.bytes.every(n => integer(n, 24_000_000)))
  checked(integer(h.packed, bytes.length - offset - 12))
  checked([512, 1024, 2048, 4096].includes(h.resolution))
  const at = offset + h.packed
  checked(view.getUint32(at) === 0x52494646 && view.getUint32(at + 8) === 0x57454250)
  checked(view.getUint32(at + 4, true) + 8 === bytes.length - at)
  return { h, mesh: bytes.subarray(offset, at), atlas: bytes.subarray(at) }
}

async function unpack(bytes, length) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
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
  } finally { reader.cancel().catch(() => {}) }
}

export async function surveyGeometry(h, bytes) {
  checked(await decoder)
  const { vertices, count, bytes: [a, b, c] } = h
  const raw = await unpack(bytes, a + b + c)
  const pos = new T.InterleavedBuffer(new Uint16Array(vertices * 6), 6)
  const face = new T.InterleavedBuffer(new Int8Array(vertices * 4), 4)
  const index = vertices <= 65535 ? new Uint16Array(count) : new Uint32Array(count)
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(pos.array.buffer), vertices, 12, raw.subarray(0, a))
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(face.array.buffer), vertices, 4, raw.subarray(a, a + b))
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), count, index.BYTES_PER_ELEMENT, raw.subarray(a + b))
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.InterleavedBufferAttribute(pos, 3, 0, true))
  g.setAttribute('uv', new T.InterleavedBufferAttribute(pos, 2, 3, true))
  g.setAttribute('exposureSeed', new T.InterleavedBufferAttribute(pos, 1, 5))
  g.setAttribute('normal', new T.InterleavedBufferAttribute(face, 3, 0, true))
  g.setAttribute('surfaceClass', new T.InterleavedBufferAttribute(face, 1, 3))
  g.setIndex(new T.BufferAttribute(index, 1))
  // Precomputed local extents avoid a per-vertex bounding pass on arrival.
  const top = h.max ? new T.Vector3().fromArray(h.max)
    .sub(new T.Vector3().fromArray(h.min)).multiplyScalar(1 / h.scale) : new T.Vector3(1,1,1)
  g.boundingBox = new T.Box3(new T.Vector3(), top)
  g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere())
  return g
}

export function surveyAtlas(bitmap, options) {
  // Upload one still frame through texImage2D. The immutable sRGB subimage
  // path can stall a flight for >100 ms on Metal at 4K. Keep sRGB in the
  // actual storage so mips filter in linear light. Do not decode it twice.
  const map = new T.VideoFrameTexture()
  map.internalFormat = 'SRGB8_ALPHA8'
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.flipY = false
  map.anisotropy = 4
  map.setFrame(bitmap)
  return releaseImageOnUpload(map, options?.onBeforeRelease)
}

async function decodedOrthophoto(image, decode, options) {
  // ImageBitmap ignores UNPACK_FLIP_Y_WEBGL. Keep north at V=1 through
  // the decode and retain the corresponding world-space registration.
  const bitmap = await decode.call(globalThis, image, {
    imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none'
  })
  const map = surveyAtlas(bitmap, options)
  map.flipY = true
  return map
}

export async function orthophotoTexture(texture, decode = globalThis.createImageBitmap, options) {
  if (typeof decode === 'function') {
    try { return await decodedOrthophoto(texture.image, decode, options) }
    catch { /* Use the original image when bitmap options are unsupported. */ }
  }
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  texture.flipY = true
  return texture
}

export async function loadOrthophoto(url, loader, decode = globalThis.createImageBitmap, request = globalThis.fetch, options) {
  if (typeof decode !== 'function' || typeof request !== 'function') {
    return orthophotoTexture(await loader.loadAsync(url), decode, options)
  }
  // Passing a large HTMLImageElement to createImageBitmap can force a
  // synchronous decode. Both compressed photos can decode concurrently.
  const response = await request(url, { mode: 'same-origin' })
  if (!response.ok) return null
  const bytes = await response.blob()
  try { return await decodedOrthophoto(bytes, decode, options) }
  catch {
    // A browser may accept an image but reject the same WebP as a Blob.
    // Reuse the downloaded bytes and keep the original image fallback.
    const local = URL.createObjectURL(bytes)
    try { return await orthophotoTexture(await loader.loadAsync(local), decode, options) }
    finally { URL.revokeObjectURL(local) }
  }
}

export async function fetchSurvey(url, id, tier, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('District package is unavailable')
  const data = new Uint8Array(await response.arrayBuffer())
  const { h, mesh, atlas } = readHeader(data, id, tier)
  const meshBytes = mesh.slice()
  const atlasBlob = new Blob([atlas], { type: 'image/webp' })
  const geometry = await surveyGeometry(h, meshBytes)
  let bitmap
  try {
    signal.throwIfAborted()
    bitmap = await createImageBitmap(atlasBlob, {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none'
    })
    signal.throwIfAborted()
    checked(bitmap.width === h.resolution && bitmap.height === h.resolution)
    const map = surveyAtlas(bitmap)
    return { geometry, map, scale: h.scale, min: h.min, resolution: h.resolution }
  } catch (error) {
    geometry.dispose()
    bitmap?.close()
    throw error
  }
}
