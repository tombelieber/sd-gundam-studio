import { recordTextureVram, releaseImageOnUpload } from './texture-memory.mjs'
import { getSharedKtx2Manager } from './ktx2-loader.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import * as T from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { checked, decodeMeshIntoSlab, readHeader, unpackBytes } from './survey-header.mjs'
import { decodeSurveyInWorker } from './survey-worker.mjs'
import { surveyPages } from './survey-pages.mjs'

export { readHeader }

// Two interleaved streams remain packed on the GPU: 16 bytes per vertex.
// The mesh uses a uniform world scale so the original normals need no correction.
const decoder = MeshoptDecoder.ready?.then(() => true, () => false)

function geometryFromSlab(h, posArray, faceArray, indexArray, pages) {
  const pos = new T.InterleavedBuffer(posArray, 6)
  const face = new T.InterleavedBuffer(faceArray, 4)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.InterleavedBufferAttribute(pos, 3, 0, true))
  g.setAttribute('uv', new T.InterleavedBufferAttribute(pos, 2, 3, true))
  g.setAttribute('exposureSeed', new T.InterleavedBufferAttribute(pos, 1, 5))
  g.setAttribute('normal', new T.InterleavedBufferAttribute(face, 3, 0, true))
  g.setAttribute('surfaceClass', new T.InterleavedBufferAttribute(face, 1, 3))
  g.setIndex(new T.BufferAttribute(indexArray, 1))
  if (pages) g.userData.surveyPages=pages
  // Precomputed local extents avoid a per-vertex bounding pass on arrival.
  const top = h.max ? new T.Vector3().fromArray(h.max)
    .sub(new T.Vector3().fromArray(h.min)).multiplyScalar(1 / h.scale) : new T.Vector3(1, 1, 1)
  g.boundingBox = new T.Box3(new T.Vector3(), top)
  g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere())
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) upgradeGeometryForWebGPU(g)
  return g
}

export async function surveyGeometry(h, bytes) {
  checked(await decoder)
  const { vertices, count, bytes: [a, b, c] } = h
  const raw = await unpackBytes(bytes, a + b + c)
  const { posArray, faceArray, indexArray } = decodeMeshIntoSlab(MeshoptDecoder, h, raw)
  return geometryFromSlab(h, posArray, faceArray, indexArray, surveyPages(posArray,indexArray))
}

export function surveyAtlas(bitmap, options) {
  const mobileAniso = Boolean(globalThis.matchMedia?.('(pointer: coarse)')?.matches) ? 1 : 4
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) {
    // WebGPU has no VideoFrameTexture/SRGB8_ALPHA8 internalFormat path. Use a
    // standard sRGB Texture so WebGPURenderer uploads RGBA8 sRGB with mipmaps.
    const map = new T.Texture(bitmap)
    map.colorSpace = T.SRGBColorSpace
    map.generateMipmaps = true
    map.minFilter = T.LinearMipmapLinearFilter
    map.flipY = false
    map.anisotropy = mobileAniso
    map.needsUpdate = true
    return releaseImageOnUpload(map, options?.onBeforeRelease)
  }
  // Upload one still frame through texImage2D. The immutable sRGB subimage
  // path can stall a flight for >100 ms on Metal at 4K. Keep sRGB in the
  // actual storage so mips filter in linear light. Do not decode it twice.
  const map = new T.VideoFrameTexture()
  map.internalFormat = 'SRGB8_ALPHA8'
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.flipY = false
  map.anisotropy = mobileAniso
  map.setFrame(bitmap)
  return releaseImageOnUpload(map, options?.onBeforeRelease)
}

async function decodedOrthophoto(image, decode, options) {
  // WebGL2 VideoFrameTexture ignores UNPACK_FLIP_Y_WEBGL, so decode pre-flipped
  // there. WebGPU copyExternalImageToTexture honors map.flipY directly, so keep
  // imageOrientation:'none' with map.flipY=true to avoid a double flip while
  // keeping south at V=0 / north at V=1 for terrain-ortho, terrain-surface,
  // shore-masonry, and skyline-lighting.
  const isWebGPU = !!globalThis.__ARENA_WEBGPU_RUNTIME__
  const bitmap = await decode.call(globalThis, image, {
    imageOrientation: isWebGPU ? 'none' : 'flipY',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none'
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
  if (options?.ktx2Url) {
    const ktx2Manager = options.ktx2Manager ??
      (options.renderer ? getSharedKtx2Manager(options.renderer, options.transcoderPath || '/sortie/') : null)
    if (ktx2Manager?.isSupported) {
      try {
        const ktx2Tex = await ktx2Manager.loadKtx2Texture(options.ktx2Url, {
          // Baked with -y_flip so row 0 is south/bottom, matching WebP imageOrientation:'flipY'
          // and keeping terrain-ortho.mjs, terrain-stream.mjs, and skyline-lighting.mjs aligned.
          flipY: options.flipY ?? true,
          colorSpace: T.SRGBColorSpace,
          anisotropy: options.anisotropy ?? 4,
          signal: options.signal,
          name: options.name || options.ktx2Url,
          recordVram: options.recordVram
        })
        if (ktx2Tex) return ktx2Tex
      } catch (err) {
        if (options.signal?.aborted || err?.name === 'AbortError') throw err
        // Fall through transparently to WebP on any KTX2 decode or network failure.
      }
    }
  }
  if (typeof decode !== 'function' || typeof request !== 'function') {
    const tex = await orthophotoTexture(await loader.loadAsync(url), decode, options)
    if (tex && options?.recordVram !== false) recordTextureVram(tex, { label: options?.name || url, compressed: false })
    return tex
  }
  // Passing a large HTMLImageElement to createImageBitmap can force a
  // synchronous decode. Both compressed photos can decode concurrently.
  const response = await request(url, { mode: 'same-origin' })
  if (!response.ok) return null
  const bytes = await response.blob()
  try {
    const tex = await decodedOrthophoto(bytes, decode, options)
    if (tex && options?.recordVram !== false) recordTextureVram(tex, { label: options?.name || url, compressed: false })
    return tex
  }
  catch {
    // A browser may accept an image but reject the same WebP as a Blob.
    // Reuse the downloaded bytes and keep the original image fallback.
    const local = URL.createObjectURL(bytes)
    try {
      const tex = await orthophotoTexture(await loader.loadAsync(local), decode, options)
      if (tex && options?.recordVram !== false) recordTextureVram(tex, { label: options?.name || url, compressed: false })
      return tex
    }
    finally { URL.revokeObjectURL(local) }
  }
}

export async function fetchSurvey(url, id, tier, signal) {
  signal?.throwIfAborted?.()
  const workerJob = decodeSurveyInWorker(url, id, tier, signal)
  if (workerJob) {
    try {
      const { h, slab, posBytes, indexOffset, u32, bitmap, pages } = await workerJob
      const IndexType = u32 ? Uint32Array : Uint16Array
      const posArray = new Uint16Array(slab, 0, h.vertices * 6)
      const faceArray = new Int8Array(slab, posBytes, h.vertices * 4)
      const indexArray = new IndexType(slab, indexOffset, h.count)
      const geometry = geometryFromSlab(h, posArray, faceArray, indexArray, pages)
      const map = surveyAtlas(bitmap)
      return { geometry, map, scale: h.scale, min: h.min, resolution: h.resolution }
    } catch (error) {
      if (!error?.workerUnavailable) throw error
    }
  }
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('District package is unavailable')
  const data = new Uint8Array(await response.arrayBuffer())
  const { h, mesh, atlas } = readHeader(data, id, tier)
  const atlasBlob = new Blob([atlas], { type: 'image/webp' })
  let geometry, bitmap
  try {
    const [geoRes, bmpRes] = await Promise.allSettled([
      surveyGeometry(h, mesh),
      createImageBitmap(atlasBlob, {
        colorSpaceConversion: 'none', premultiplyAlpha: 'none'
      })
    ])
    geometry = geoRes.status === 'fulfilled' ? geoRes.value : null
    bitmap = bmpRes.status === 'fulfilled' ? bmpRes.value : null
    if (geoRes.status === 'rejected') throw geoRes.reason
    if (bmpRes.status === 'rejected') throw bmpRes.reason
    signal?.throwIfAborted?.()
    checked(bitmap.width === h.resolution && bitmap.height === h.resolution)
    const map = surveyAtlas(bitmap)
    return { geometry, map, scale: h.scale, min: h.min, resolution: h.resolution }
  } catch (error) {
    geometry?.dispose()
    bitmap?.close()
    throw error
  }
}
