import { recordTextureVram, releaseImageOnUpload } from './texture-memory.mjs'
import { getSharedKtx2Manager } from './ktx2-loader.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import * as T from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { checked, decodeMeshIntoSlab, promoteSurveyWebGPUSlab, readHeader, unpackBytes } from './survey-header.mjs'
import { decodeSurveyInWorker } from './survey-worker.mjs'
import { surveyPages } from './survey-pages.mjs'

export { readHeader }

// Two interleaved streams remain packed on the GPU: 16 bytes per vertex.
// The mesh uses a uniform world scale so the original normals need no correction.
const decoder = MeshoptDecoder.ready?.then(() => true, () => false)

function finalizeSurveyBounds(g, h, pages) {
  if (pages) g.userData.surveyPages = pages
  const top = h.max ? new T.Vector3().fromArray(h.max)
    .sub(new T.Vector3().fromArray(h.min)).multiplyScalar(1 / h.scale) : new T.Vector3(1, 1, 1)
  g.boundingBox = new T.Box3(new T.Vector3(), top)
  g.boundingSphere = g.boundingBox.getBoundingSphere(new T.Sphere())
  return g
}

function geometryFromWebGPUSlab(h, posUvArray, normArray, metaArray, indexArray, pages) {
  const posUv = new T.InterleavedBuffer(posUvArray, 6)
  const norm = new T.InterleavedBuffer(normArray, 4)
  const meta = new T.InterleavedBuffer(metaArray, 2)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.InterleavedBufferAttribute(posUv, 4, 0, true))
  g.setAttribute('uv', new T.InterleavedBufferAttribute(posUv, 2, 4, true))
  g.setAttribute('normal', new T.InterleavedBufferAttribute(norm, 4, 0, true))
  g.setAttribute('exposureSeed', new T.InterleavedBufferAttribute(meta, 1, 0, false))
  g.setAttribute('surfaceClass', new T.InterleavedBufferAttribute(meta, 1, 1, false))
  g.setIndex(new T.BufferAttribute(indexArray, 1))
  finalizeSurveyBounds(g, h, pages)
  g.userData._wgUpgraded = true
  g.userData._wgUpgradedSig = 'position,uv,normal,exposureSeed,surfaceClass:3'
  return g
}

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
  finalizeSurveyBounds(g, h, pages)
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) upgradeGeometryForWebGPU(g)
  return g
}

export async function surveyGeometry(h, bytes) {
  checked(await decoder)
  const { bytes: [a, b, c] } = h
  const raw = await unpackBytes(bytes, a + b + c)
  const { posArray, faceArray, indexArray } = decodeMeshIntoSlab(MeshoptDecoder, h, raw)
  const pages = surveyPages(posArray, indexArray)
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) {
    const wg = promoteSurveyWebGPUSlab(h, posArray, faceArray, indexArray)
    return geometryFromWebGPUSlab(h, wg.posUvArray, wg.normArray, wg.metaArray, wg.indexArray, pages)
  }
  return geometryFromSlab(h, posArray, faceArray, indexArray, pages)
}

export function surveyAtlas(bitmap, options) {
  const isCoarse = Boolean(globalThis.matchMedia?.('(pointer: coarse)')?.matches)
  const mobileAniso = isCoarse ? 1 : 4
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) {
    // WebGPU has no native gl.generateMipmap(); Three.js runs 11-12 full render passes
    // synchronously inside WebGPUTextureUtils._generateMipmaps. On coarse mobile, skip
    // dynamic runtime mipmap passes (0ms upload stall, -33% VRAM) while keeping desktop mips.
    const useMips = !(options?.noMipmaps || isCoarse)
    const map = new T.Texture(bitmap)
    map.colorSpace = T.SRGBColorSpace
    map.generateMipmaps = useMips
    map.minFilter = useMips ? T.LinearMipmapLinearFilter : T.LinearFilter
    map.magFilter = T.LinearFilter
    map.flipY = false
    map.anisotropy = mobileAniso
    map.needsUpdate = true
    if (options?.recordVram !== false && bitmap?.width > 0 && bitmap?.height > 0) {
      recordTextureVram(map, {
        label: options?.label || 'surveyAtlas',
        category: options?.category || 'surveyAtlas',
        compressed: false,
        width: bitmap.width,
        height: bitmap.height,
        mipmaps: useMips
      })
    }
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
  if (options?.recordVram !== false && bitmap?.width > 0 && bitmap?.height > 0) {
    recordTextureVram(map, {
      label: options?.label || 'surveyAtlas',
      category: options?.category || 'surveyAtlas',
      compressed: false,
      width: bitmap.width,
      height: bitmap.height,
      mipmaps: true
    })
  }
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

export async function fetchSurvey(url, id, tier, signal, options = null) {
  signal?.throwIfAborted?.()
  const isWebGPU = Boolean(globalThis.__ARENA_WEBGPU_RUNTIME__)
  const maxResolution = Number.isInteger(options?.maxResolution) && options.maxResolution > 0 ? options.maxResolution : 0
  const workerOpts = (isWebGPU || maxResolution > 0) ? { webgpu: isWebGPU, maxResolution } : null
  const workerJob = decodeSurveyInWorker(url, id, tier, signal, workerOpts)
  if (workerJob) {
    try {
      const { h, slab, posBytes, normOffset, metaOffset, indexOffset, u32, bitmap, pages, webgpuCompact } = await workerJob
      const IndexType = u32 ? Uint32Array : Uint16Array
      const indexArray = new IndexType(slab, indexOffset, h.count)
      const geometry = webgpuCompact
        ? geometryFromWebGPUSlab(
            h,
            new Uint16Array(slab, 0, h.vertices * 6),
            new Int8Array(slab, normOffset, h.vertices * 4),
            new Float32Array(slab, metaOffset, h.vertices * 2),
            indexArray,
            pages
          )
        : geometryFromSlab(
            h,
            new Uint16Array(slab, 0, h.vertices * 6),
            new Int8Array(slab, posBytes, h.vertices * 4),
            indexArray,
            pages
          )
      const map = surveyAtlas(bitmap, options)
      return { geometry, map, scale: h.scale, min: h.min, resolution: bitmap.width || h.resolution }
    } catch (error) {
      if (!error?.workerUnavailable) throw error
    }
  }
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('District package is unavailable')
  const data = new Uint8Array(await response.arrayBuffer())
  const { h, mesh, atlas } = readHeader(data, id, tier)
  const targetRes = (maxResolution > 0 && h.resolution > maxResolution) ? maxResolution : h.resolution
  const atlasBlob = new Blob([atlas], { type: 'image/webp' })
  const decodeAtlas = async () => {
    if (targetRes < h.resolution) {
      try {
        return await createImageBitmap(atlasBlob, {
          resizeWidth: targetRes,
          resizeHeight: targetRes,
          resizeQuality: 'medium',
          colorSpaceConversion: 'none',
          premultiplyAlpha: 'none'
        })
      } catch {}
    }
    return createImageBitmap(atlasBlob, {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none'
    })
  }
  let geometry, bitmap
  try {
    const [geoRes, bmpRes] = await Promise.allSettled([
      surveyGeometry(h, mesh),
      decodeAtlas()
    ])
    geometry = geoRes.status === 'fulfilled' ? geoRes.value : null
    bitmap = bmpRes.status === 'fulfilled' ? bmpRes.value : null
    if (geoRes.status === 'rejected') throw geoRes.reason
    if (bmpRes.status === 'rejected') throw bmpRes.reason
    signal?.throwIfAborted?.()
    checked(
      (bitmap.width === h.resolution && bitmap.height === h.resolution) ||
      (bitmap.width === targetRes && bitmap.height === targetRes)
    )
    const map = surveyAtlas(bitmap, options)
    return { geometry, map, scale: h.scale, min: h.min, resolution: bitmap.width || h.resolution }
  } catch (error) {
    geometry?.dispose()
    bitmap?.close()
    throw error
  }
}
