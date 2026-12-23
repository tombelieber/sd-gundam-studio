// Registry of textures whose CPU backing store was freed after upload.
// Callers may supply an explicit recover() recipe; real browser canvases
// also retain a compact compressed Blob snapshot when supported.
const recoveryRegistry = new Map()

export function registerTextureRecovery(texture, recover) {
  if (!texture || typeof recover !== 'function') return texture
  const existing = recoveryRegistry.get(texture)
  if (existing) {
    existing.recover = recover
  } else {
    recoveryRegistry.set(texture, { recover, disposed: false })
    texture.addEventListener?.('dispose', () => {
      const entry = recoveryRegistry.get(texture)
      if (entry) entry.disposed = true
      recoveryRegistry.delete(texture)
    })
  }
  return texture
}

export function recoverRegisteredTextures(renderer) {
  let count = 0
  for (const [texture, entry] of recoveryRegistry) {
    if (entry.disposed) {
      recoveryRegistry.delete(texture)
      continue
    }
    try {
      const result = entry.recover(texture)
      if (result && typeof result.then === 'function') {
        result.then(image => {
          if (entry.disposed || !image) return
          texture.source.data = image
          texture.needsUpdate = true
          renderer?.initTexture?.(texture)
        }).catch(() => {})
      } else if (result) {
        texture.source.data = result
        texture.needsUpdate = true
        renderer?.initTexture?.(texture)
      }
      count++
    } catch { /* Individual texture recovery failure must not break context restore. */ }
  }
  return count
}

export function recoveryRegistrySize() {
  return recoveryRegistry.size
}

// Three.js WebGL/WebGPU texture format constants (kept literal so this module stays dependency-free).
const FMT_RGBA = 1023
const FMT_RGB_S3TC_DXT1 = 33776
const FMT_RGBA_S3TC_DXT1 = 33777
const FMT_RGBA_S3TC_DXT3 = 33778
const FMT_RGBA_S3TC_DXT5 = 33779
const FMT_RGB_PVRTC_4BPP = 35840
const FMT_RGB_PVRTC_2BPP = 35841
const FMT_RGBA_PVRTC_4BPP = 35842
const FMT_RGBA_PVRTC_2BPP = 35843
const FMT_RGB_ETC1 = 36196
const FMT_RGBA_BPTC = 36492
const FMT_RGB_BPTC_SIGNED = 36494
const FMT_RGB_BPTC_UNSIGNED = 36495
const FMT_RGB_ETC2 = 37492
const FMT_RGBA_ETC2_EAC = 37496
const FMT_RGBA_ASTC_4X4 = 37808
const FMT_RGBA_ASTC_5X4 = 37809
const FMT_RGBA_ASTC_5X5 = 37810
const FMT_RGBA_ASTC_6X5 = 37811
const FMT_RGBA_ASTC_6X6 = 37812
const FMT_RGBA_ASTC_8X5 = 37813
const FMT_RGBA_ASTC_8X6 = 37814
const FMT_RGBA_ASTC_8X8 = 37815
const TYPE_FLOAT = 1015
const TYPE_HALF_FLOAT = 1016

const COMPRESSED_BLOCK_SPECS = new Map([
  [FMT_RGBA_ASTC_4X4, [4, 4, 16]],
  [FMT_RGBA_ASTC_5X4, [5, 4, 16]],
  [FMT_RGBA_ASTC_5X5, [5, 5, 16]],
  [FMT_RGBA_ASTC_6X5, [6, 5, 16]],
  [FMT_RGBA_ASTC_6X6, [6, 6, 16]],
  [FMT_RGBA_ASTC_8X5, [8, 5, 16]],
  [FMT_RGBA_ASTC_8X6, [8, 6, 16]],
  [FMT_RGBA_ASTC_8X8, [8, 8, 16]],
  [FMT_RGBA_BPTC, [4, 4, 16]],
  [FMT_RGB_BPTC_SIGNED, [4, 4, 16]],
  [FMT_RGB_BPTC_UNSIGNED, [4, 4, 16]],
  [FMT_RGBA_ETC2_EAC, [4, 4, 16]],
  [FMT_RGBA_S3TC_DXT3, [4, 4, 16]],
  [FMT_RGBA_S3TC_DXT5, [4, 4, 16]],
  [FMT_RGB_ETC2, [4, 4, 8]],
  [FMT_RGB_ETC1, [4, 4, 8]],
  [FMT_RGB_S3TC_DXT1, [4, 4, 8]],
  [FMT_RGBA_S3TC_DXT1, [4, 4, 8]],
])

export function isCompressedFormat(format) {
  return COMPRESSED_BLOCK_SPECS.has(format) ||
    format === FMT_RGB_PVRTC_4BPP || format === FMT_RGBA_PVRTC_4BPP ||
    format === FMT_RGB_PVRTC_2BPP || format === FMT_RGBA_PVRTC_2BPP
}

export function estimateFormatVramBytes(width, height, format = FMT_RGBA, { mipmaps = true, type } = {}) {
  const w0 = Math.max(0, Math.floor(Number(width) || 0))
  const h0 = Math.max(0, Math.floor(Number(height) || 0))
  if (w0 === 0 || h0 === 0) return 0
  const blockSpec = COMPRESSED_BLOCK_SPECS.get(format)
  const isPvrtc4 = format === FMT_RGB_PVRTC_4BPP || format === FMT_RGBA_PVRTC_4BPP
  const isPvrtc2 = format === FMT_RGB_PVRTC_2BPP || format === FMT_RGBA_PVRTC_2BPP
  const bpp = type === TYPE_FLOAT ? 16 : type === TYPE_HALF_FLOAT ? 8 : 4
  let w = w0
  let h = h0
  let total = 0
  for (;;) {
    if (blockSpec) {
      total += Math.ceil(w / blockSpec[0]) * Math.ceil(h / blockSpec[1]) * blockSpec[2]
    } else if (isPvrtc4) {
      total += (Math.max(w, 8) * Math.max(h, 8)) / 2
    } else if (isPvrtc2) {
      total += (Math.max(w, 16) * Math.max(h, 8)) / 4
    } else {
      total += w * h * bpp
    }
    if (!mipmaps || (w === 1 && h === 1)) break
    w = Math.max(1, w >> 1)
    h = Math.max(1, h >> 1)
  }
  return total
}

function readTextureDimensions(tex) {
  const img = tex?.image ?? tex?.source?.data
  const w = img?.width || tex?.mipmaps?.[0]?.width || 0
  const h = img?.height || tex?.mipmaps?.[0]?.height || 0
  return { width: Number(w) || 0, height: Number(h) || 0 }
}

export function estimateTextureVramBytes(tex) {
  if (!tex) return 0
  const layers = Math.max(1, Number(tex.isCompressedArrayTexture ? tex.image?.depth : 1) || 1)
  const mipmaps = Array.isArray(tex.mipmaps) ? tex.mipmaps : null
  if (mipmaps && mipmaps.length > 0) {
    let mipBytes = 0
    for (let i = 0; i < mipmaps.length; i++) {
      const m = mipmaps[i]
      if (m?.data?.byteLength > 0) {
        mipBytes += m.data.byteLength
      } else if (m?.width > 0 && m?.height > 0) {
        mipBytes += estimateFormatVramBytes(m.width, m.height, tex.format, { mipmaps: false, type: tex.type })
      }
    }
    if (mipBytes > 0) return mipBytes
  }
  const { width, height } = readTextureDimensions(tex)
  if (!width || !height) return 0
  const hasMips = tex.generateMipmaps !== false || (tex.minFilter >= 1004 && tex.minFilter <= 1008)
  return estimateFormatVramBytes(width, height, tex.format, { mipmaps: hasMips, type: tex.type }) * layers
}

const vramRegistry = new Map()
const vramDisposeBound = new WeakSet()

export function recordTextureVram(texture, options = {}) {
  if (!texture || typeof texture !== 'object') return 0
  const { width, height } = readTextureDimensions(texture)
  const compressed = options.compressed ?? (!!texture.isCompressedTexture || isCompressedFormat(texture.format))
  const bytes = Number.isFinite(options.bytes)
    ? Math.max(0, options.bytes)
    : estimateTextureVramBytes(texture)
  const hasMips = options.mipmaps ?? (
    (Array.isArray(texture.mipmaps) && texture.mipmaps.length > 1) ||
    texture.generateMipmaps !== false
  )
  const baselineBytes = Number.isFinite(options.baselineBytes)
    ? Math.max(0, options.baselineBytes)
    : (width > 0 && height > 0
      ? estimateFormatVramBytes(width, height, FMT_RGBA, { mipmaps: hasMips })
      : bytes)
  const entry = {
    label: options.label || texture.name || '',
    compressed,
    width,
    height,
    format: texture.format ?? FMT_RGBA,
    bytes,
    baselineBytes: Math.max(baselineBytes, compressed ? baselineBytes : bytes),
    disposed: false
  }
  vramRegistry.set(texture, entry)
  if (!vramDisposeBound.has(texture) && typeof texture.addEventListener === 'function') {
    vramDisposeBound.add(texture)
    texture.addEventListener('dispose', () => {
      const saved = vramRegistry.get(texture)
      if (saved) saved.disposed = true
      vramRegistry.delete(texture)
    })
  }
  return bytes
}

export function vramBreakdown() {
  let compressedBytes = 0
  let uncompressedBytes = 0
  let baselineBytes = 0
  let compressedCount = 0
  let uncompressedCount = 0
  const entries = []
  for (const [texture, entry] of vramRegistry) {
    if (entry.disposed) {
      vramRegistry.delete(texture)
      continue
    }
    if (entry.compressed) {
      compressedBytes += entry.bytes
      compressedCount++
    } else {
      uncompressedBytes += entry.bytes
      uncompressedCount++
    }
    baselineBytes += entry.baselineBytes
    entries.push({
      label: entry.label,
      compressed: entry.compressed,
      width: entry.width,
      height: entry.height,
      format: entry.format,
      bytes: entry.bytes,
      mb: +(entry.bytes / 1048576).toFixed(3),
      baselineBytes: entry.baselineBytes
    })
  }
  const totalBytes = compressedBytes + uncompressedBytes
  const savedBytes = Math.max(0, baselineBytes - totalBytes)
  return {
    totalBytes,
    totalMb: +(totalBytes / 1048576).toFixed(3),
    compressedBytes,
    compressedMb: +(compressedBytes / 1048576).toFixed(3),
    uncompressedBytes,
    uncompressedMb: +(uncompressedBytes / 1048576).toFixed(3),
    baselineBytes,
    baselineMb: +(baselineBytes / 1048576).toFixed(3),
    savedBytes,
    savedMb: +(savedBytes / 1048576).toFixed(3),
    savedPct: baselineBytes > 0 ? +((savedBytes / baselineBytes) * 100).toFixed(1) : 0,
    count: compressedCount + uncompressedCount,
    compressedCount,
    uncompressedCount,
    entries
  }
}

export function totalTextureVramMb() {
  return vramBreakdown().totalMb
}

export function clearTextureVramRegistry() {
  vramRegistry.clear()
}

// Three.js r185 Catch-22:
// - `source.data = null` crashes WebGPURenderer.updateTexture (`image !== undefined` -> `null.complete`).
// - `source.data = undefined` crashes Source.getSize() (`data !== null` -> `undefined.width`).
// A frozen zero-pixel metadata stub frees 100% of CPU bitmap/canvas/TypedArray RAM while
// satisfying BOTH Source.getSize() (`width`/`height`/`depth`) and WebGPURenderer (`complete: false`).
export function releasedWebGpuImageStub(image) {
  const width = Number(image?.width || image?.videoWidth || image?.displayWidth) || 1
  const height = Number(image?.height || image?.videoHeight || image?.displayHeight) || 1
  const depth = Number(image?.depth) || 0
  return Object.freeze({ width, height, depth, complete: false, closed: true, _released: true })
}

// For single-upload textures only. Dynamic canvases keep their backing store.
export function releaseImageOnUpload(texture, onBeforeRelease, onRecover) {
  const source = texture?.source
  const image = source?.data
  if (!image || image._released) return texture
  let released = false
  let finalized = false
  let blobPromise = null
  const canSnapshotCanvas = !onRecover && typeof image.getContext === 'function' &&
    typeof image.toBlob === 'function' && image.width > 0 && image.height > 0 &&
    typeof globalThis.createImageBitmap === 'function'
  function finalizeRelease(uploaded = true) {
    if (finalized) return
    finalized = true
    const isWebGPU = Boolean(globalThis.__ARENA_WEBGPU_RUNTIME__)
    const stub = isWebGPU ? releasedWebGpuImageStub(image) : null
    if (typeof image.close === 'function') image.close()
    else if (typeof image.getContext === 'function' && typeof image.width === 'number') {
      image.width = image.height = 0
    }
    // A queued district may be disposed before the pacer reaches it.
    // Leave no closed bitmap for a later initTexture call; on WebGPU keep a frozen
    // zero-pixel stub so neither `Source.getSize()` (`undefined.width`) nor
    // `Textures.updateTexture()` (`null.complete`) can ever throw. If disposed BEFORE
    // upload (`!uploaded`), also reset `source.version = 0` so Three.js r185 enters
    // `backend.createDefaultTexture()` instead of skipping GPU texture creation and
    // crashing later on `textureData.texture.mipLevelCount`.
    if (source.data === image) {
      source.data = stub
      if (isWebGPU && !uploaded) {
        texture.version = 0
        source.version = 0
      }
    }
  }
  function release(uploaded) {
    if (released) return
    released = true
    if (uploaded) {
      if (!texture.userData) texture.userData = {}
      texture.userData._uploaded = true
    }
    if (uploaded && typeof onBeforeRelease === 'function') {
      try { onBeforeRelease(image) } catch { /* An optional preview must not block cleanup. */ }
    }
    if (uploaded && typeof onRecover === 'function') {
      registerTextureRecovery(texture, onRecover)
    } else if (uploaded && canSnapshotCanvas) {
      // HTML spec step 1 of toBlob captures a copy of the canvas bitmap synchronously
      // before we zero width/height below. Compressed PNG/WebP is tiny vs raw RGBA.
      let resolveBlob
      blobPromise = new Promise(r => { resolveBlob = r })
      try {
        image.toBlob(blob => resolveBlob(blob || null), 'image/png')
      } catch {
        resolveBlob(null)
      }
      registerTextureRecovery(texture, async () => {
        const blob = await blobPromise
        if (!blob) return null
        return globalThis.createImageBitmap(blob, {
          imageOrientation: texture.flipY ? 'flipY' : 'none',
          colorSpaceConversion: 'none',
          premultiplyAlpha: 'none'
        })
      })
    }
    // Three.js r185 WebGPURenderer calls `texture.onUpdate(texture)` BEFORE
    // `this.info.createTexture(texture)` (which reads `source.data.width`) and
    // BEFORE recording `textureData.version = texture.version`. Deferring the
    // backing-store clear to a microtask on WebGPU prevents `e.width` crashes
    // while still releasing CPU bitmap/canvas RAM immediately after upload.
    if (uploaded && globalThis.__ARENA_WEBGPU_RUNTIME__) queueMicrotask(() => finalizeRelease(true))
    else finalizeRelease(uploaded)
  }
  const prev = texture.onUpdate
  texture.onUpdate = tex => {
    texture.onUpdate = null
    prev?.(tex)
    release(true)
  }
  texture.addEventListener?.('dispose', () => {
    const wasUploaded = Boolean(texture.userData?._uploaded)
    release(false)
    // On WebGPU, disposing a texture destroys its GPU handle; ALWAYS reset
    // `texture.version = 0` & `source.version = 0` (even if already finalized after upload!)
    // so Three.js r185 enters `backend.createDefaultTexture()` instead of skipping
    // GPU texture creation on `{ complete: false }` and crashing on `u.texture.mipLevelCount`.
    if (globalThis.__ARENA_WEBGPU_RUNTIME__) {
      texture.version = 0
      if (source) source.version = 0
    }
    finalizeRelease(globalThis.__ARENA_WEBGPU_RUNTIME__ ? false : wasUploaded)
  })
  return texture
}

export function downsampleChartPreview(bitmap, maxWidth = 1024, doc = globalThis.document) {
  if (!bitmap?.width || !bitmap?.height || !doc?.createElement) return null
  const w = Math.min(maxWidth, bitmap.width)
  const h = Math.max(1, Math.round(bitmap.height * (w / bitmap.width)))
  const canvas = doc.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext?.('2d')
  if (!ctx) return null
  // Undo the terrain bitmap's WebGL flip while downsampling.
  ctx.translate(0, h)
  ctx.scale(1, -1)
  ctx.drawImage(bitmap, 0, 0, w, h)
  return canvas
}

const DYNAMIC_DRAW_USAGE = 35048
const STATIC_CPU_SKIP_PREFIXES = [
  'District ',
  'Close architecture',
  'First person ',
  'City roads',
  'Viaducts',
  'Street and park canopies',
  'Peak Tram',
  'Victoria Harbour • wave field',
  'Pilot light',
  'Remote pilot light',
  'Remote wing light',
  'Full burst wing light',
  'Combat ',
  'Vanguard ',
  'Backpack ',
  'Rose ',
  'Fractured ',
  'Exposed ',
  'Rubble ',
  'Masonry ',
  'Falling ',
  'Distant pilots',
  'Vessel wash',
  'Street light',
  'Air light',
  'Luminous spine',
  'Engraved light',
  'Colour ribbon',
  'Corona',
  'Light filaments',
  'Chalk',
  'Bloom',
  'Vapour',
  'Stardust',
  'Fragments',
  'Optical layer',
]
const STATIC_TEX_SKIP_NAMES = new Set(['breachIndex'])
const MAT_TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap']

function shouldSkipStaticCpuRelease(name) {
  if (!name) return false
  for (let i = 0; i < STATIC_CPU_SKIP_PREFIXES.length; i++) {
    if (name.startsWith(STATIC_CPU_SKIP_PREFIXES[i])) return true
  }
  return false
}

// Schedule a BufferAttribute or InterleavedBuffer to drop its CPU TypedArray
// immediately after Three.js completes gl.bufferData(). Preserves .count/.version.
export function releaseBufferCpuOnUpload(target) {
  if (!target || !target.array || target.array.length === 0) return false
  if (target.usage === DYNAMIC_DRAW_USAGE) return false
  if (target.isInstancedBufferAttribute || target.isInstancedInterleavedBuffer) return false
  if (target.userData?.cpuReleaseBound || target.__cpuReleaseBound) return false
  const prev = target.onUploadCallback
  const fn = function releaseOnUpload() {
    if (typeof prev === 'function') prev.call(this)
    if (this.array && this.array.length > 0) {
      this.array = new this.array.constructor(0)
    }
  }
  target.__cpuReleaseBound = true
  if (typeof target.onUpload === 'function') target.onUpload(fn)
  else target.onUploadCallback = fn
  return true
}

// Drop CPU pixel backing store for single-upload static DataTextures right after texImage2D.
export function releaseDataTextureOnUpload(texture) {
  // On WebGPU, Three.js r185 skips uploading DataTextures whose source.data is
  // replaced by a `{ complete: false }` stub (leaving textureData.texture
  // undefined -> `u.texture.mipLevelCount` crash when shared across pipelines
  // or shadow passes). Static DataTextures are tiny; keep their backing intact.
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) return false
  const source = texture?.source
  const data = source?.data
  if (!texture?.isDataTexture || !data || texture.isRenderTargetTexture) return false
  if (texture.type === 1015 /* FloatType */ || texture.type === 1016 /* HalfFloatType */) return false
  if (STATIC_TEX_SKIP_NAMES.has(texture.name) || recoveryRegistry.has(texture)) return false
  if (texture.__cpuDataReleaseBound) return false
  texture.__cpuDataReleaseBound = true
  const prev = texture.onUpdate
  let finalized = false
  const finalize = () => {
    if (finalized) return
    finalized = true
    const stub = globalThis.__ARENA_WEBGPU_RUNTIME__ ? releasedWebGpuImageStub(data) : null
    if (source.data === data) source.data = stub
  }
  texture.onUpdate = tex => {
    texture.onUpdate = null
    prev?.(tex)
    if (globalThis.__ARENA_WEBGPU_RUNTIME__) queueMicrotask(finalize)
    else finalize()
  }
  return true
}

// Release duplicate CPU staging buffers for static scene VBOs/IBOs and DataTextures
// on memory-constrained mobile GPUs right after boot preparation and before warmBoot.
export function releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic = false } = {}) {
  if (!scene?.traverse) return { buffersScheduled: 0, texturesScheduled: 0, hiddenReleased: 0 }
  const dynamicBuffers = new Set()
  const skippedBuffers = new Set()
  const candidateBuffers = new Set()
  const hiddenBuffers = new Set()
  const candidateTextures = new Set()

  scene.traverse(obj => {
    if (!obj.isMesh && !obj.isPoints && !obj.isLine) return
    const geo = obj.geometry
    if (!geo) return
    const isHiddenMobile = releaseHiddenStatic && !!obj.userData?.mobileOrigVis && !obj.visible
    const skipMesh = obj.isInstancedMesh ||
      obj.isSkinnedMesh ||
      shouldSkipStaticCpuRelease(obj.name) ||
      shouldSkipStaticCpuRelease(obj.parent?.name) ||
      !!geo.userData?.keepCpuArray || !!obj.userData?.keepCpuArray
    const keepIndex = obj.name === 'Harbour landmarks'
    const attrs = geo.attributes
    if (attrs) {
      for (const key in attrs) {
        const attr = attrs[key]
        const target = attr?.isInterleavedBufferAttribute ? attr.data : attr
        if (!target) continue
        if (target.usage === DYNAMIC_DRAW_USAGE || target.isInstancedBufferAttribute || target.isInstancedInterleavedBuffer) {
          dynamicBuffers.add(target)
        } else if (isHiddenMobile) hiddenBuffers.add(target)
        else if (skipMesh) skippedBuffers.add(target)
        else candidateBuffers.add(target)
      }
    }
    if (geo.index) {
      if (geo.index.usage === DYNAMIC_DRAW_USAGE) dynamicBuffers.add(geo.index)
      else if (isHiddenMobile) hiddenBuffers.add(geo.index)
      else if (skipMesh || keepIndex) skippedBuffers.add(geo.index)
      else candidateBuffers.add(geo.index)
    }
    if (isHiddenMobile) {
      obj.userData.mobileDisposed = true
      geo.setDrawRange?.(0, 0)
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i]
      if (!mat) continue
      for (let k = 0; k < MAT_TEX_KEYS.length; k++) {
        const tex = mat[MAT_TEX_KEYS[k]]
        if (tex?.isDataTexture) candidateTextures.add(tex)
      }
      if (mat.uniforms) {
        for (const key in mat.uniforms) {
          const val = mat.uniforms[key]?.value
          if (val?.isDataTexture) candidateTextures.add(val)
        }
      }
    }
  })

  // Pre-compute bounding spheres before releasing position arrays so Three.js
  // frustum culling never logs NaN sphere recomputations on zeroed buffers.
  scene.traverse(obj => {
    if (!obj.isMesh && !obj.isPoints && !obj.isLine) return
    const geo = obj.geometry
    if (!geo || geo.boundingSphere) return
    const pos = geo.attributes?.position
    const target = pos?.isInterleavedBufferAttribute ? pos.data : pos
    if (!target || (!candidateBuffers.has(target) && !hiddenBuffers.has(target))) return
    if (dynamicBuffers.has(target) || skippedBuffers.has(target)) return
    if (target.array && target.array.length > 0) {
      try { geo.computeBoundingSphere() } catch {}
    }
  })

  let hiddenReleased = 0
  for (const target of hiddenBuffers) {
    if (dynamicBuffers.has(target) || skippedBuffers.has(target) || candidateBuffers.has(target)) continue
    if (target.array && target.array.length > 0) {
      target.array = new target.array.constructor(0)
      hiddenReleased++
    }
  }
  let buffersScheduled = 0
  for (const target of candidateBuffers) {
    if (dynamicBuffers.has(target) || skippedBuffers.has(target)) continue
    if (releaseBufferCpuOnUpload(target)) buffersScheduled++
  }
  let texturesScheduled = 0
  for (const tex of candidateTextures) {
    if (releaseDataTextureOnUpload(tex)) texturesScheduled++
  }
  return { buffersScheduled, texturesScheduled, hiddenReleased }
}

const MOBILE_INSTANCED_CAPS = {
  'Hillside housing estates': 800,
  'Quay • fittings': 500,
  'Street and park canopies': 480,
}

const MOBILE_HIDDEN_NAMES = new Set([
  'Outlying arterial roads',
  'Jointed volcanic outcrops',
  'Tunnel portals · guide signs · streetlights',
  'Outlying islands and New Territories',
  'City roads · lane markings',
  'Viaducts · fascia and pier caps',
])

const MOBILE_SKYLINE_SHELL_RATIO = 0.28

// Trim distant sub-pixel background density on coarse mobile (q <= 1) while keeping
// hero/rival rigs, combat VFX, deck, water, Harbour terminal, landmarks, and
// tallest skyline towers intact (skyline-mesh sorts prominent towers first).
export function applyMobileSceneLod(scene, coarseMobile, quality) {
  if (!scene?.traverse) return 0
  const compact = !!coarseMobile && quality <= 1
  let touched = 0
  scene.traverse(obj => {
    if (!obj.isMesh) return
    const name = obj.name || ''
    if (obj.userData?.mobileDisposed) return
    if (MOBILE_HIDDEN_NAMES.has(name)) {
      if (compact) {
        if (!('mobileOrigVis' in obj.userData)) obj.userData.mobileOrigVis = obj.visible
        if (obj.visible) { obj.visible = false; touched++ }
      } else if ('mobileOrigVis' in obj.userData) {
        obj.visible = obj.userData.mobileOrigVis
        delete obj.userData.mobileOrigVis
        touched++
      }
      return
    }
    if (obj.parent?.name === 'Victoria Harbour buildings') {
      if (obj.userData?.noReflection) {
        if (compact) {
          if (!('mobileOrigVis' in obj.userData)) obj.userData.mobileOrigVis = obj.visible
          if (obj.visible) { obj.visible = false; touched++ }
        } else if ('mobileOrigVis' in obj.userData) {
          obj.visible = obj.userData.mobileOrigVis
          delete obj.userData.mobileOrigVis
          touched++
        }
        return
      }
      if (compact) {
        if (!('mobileOrigCastShadow' in obj.userData)) obj.userData.mobileOrigCastShadow = obj.castShadow
        if (obj.castShadow) { obj.castShadow = false; touched++ }
      } else if ('mobileOrigCastShadow' in obj.userData) {
        obj.castShadow = obj.userData.mobileOrigCastShadow
        delete obj.userData.mobileOrigCastShadow
        touched++
      }
      const geo = obj.geometry
      const idxCount = geo?.index?.count || 0
      if (idxCount >= 300) {
        if (!('mobileFullDrawCount' in obj.userData)) {
          obj.userData.mobileFullDrawCount = geo.drawRange?.count === Infinity ? idxCount : Math.min(idxCount, geo.drawRange?.count || idxCount)
        }
        const full = obj.userData.mobileFullDrawCount
        const next = compact ? Math.max(3, Math.floor((full * MOBILE_SKYLINE_SHELL_RATIO) / 3) * 3) : full
        if (geo.drawRange?.count !== next) {
          geo.setDrawRange(0, next)
          touched++
        }
      }
      return
    }
    if (obj.isInstancedMesh && Object.hasOwn(MOBILE_INSTANCED_CAPS, name)) {
      if (!('mobileFullCount' in obj.userData)) obj.userData.mobileFullCount = obj.count
      const full = obj.userData.mobileFullCount
      const next = compact ? Math.min(full, MOBILE_INSTANCED_CAPS[name]) : full
      if (obj.count !== next) { obj.count = next; touched++ }
    }
  })
  return touched
}
