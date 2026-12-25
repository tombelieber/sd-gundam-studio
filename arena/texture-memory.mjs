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

// Three.js WebGL/WebGPU texture format & type constants (kept literal so this module stays dependency-free).
const FMT_ALPHA = 1021
const FMT_RGB = 1022
const FMT_RGBA = 1023
const FMT_DEPTH = 1026
const FMT_DEPTH_STENCIL = 1027
const FMT_RED = 1028
const FMT_RED_INT = 1029
const FMT_RG = 1030
const FMT_RG_INT = 1031
const FMT_RGBA_INT = 1033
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
const TYPE_SHORT = 1011
const TYPE_USHORT = 1012
const TYPE_INT = 1013
const TYPE_UINT = 1014
const TYPE_FLOAT = 1015
const TYPE_HALF_FLOAT = 1016
const TYPE_UINT_24_8 = 1020
const FILTER_LINEAR = 1006
const isMipmappedFilter = f => f === 1004 || f === 1005 || f === 1007 || f === 1008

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

function uncompressedBytesPerPixel(format, type) {
  if (format === FMT_DEPTH || format === FMT_DEPTH_STENCIL) {
    return type === TYPE_USHORT ? 2 : 4
  }
  if (type === TYPE_UINT_24_8) return 4
  const channels = (format === FMT_ALPHA || format === FMT_RED || format === FMT_RED_INT) ? 1
    : (format === FMT_RG || format === FMT_RG_INT) ? 2
      : (format === FMT_RGB || format === FMT_RGBA || format === FMT_RGBA_INT) ? 4
        : 4
  const bpc = (type === TYPE_FLOAT || type === TYPE_INT || type === TYPE_UINT) ? 4
    : (type === TYPE_HALF_FLOAT || type === TYPE_SHORT || type === TYPE_USHORT) ? 2
      : 1
  return channels * bpc
}

export function estimateFormatVramBytes(width, height, format = FMT_RGBA, { mipmaps = true, type } = {}) {
  const w0 = Math.max(0, Math.floor(Number(width) || 0))
  const h0 = Math.max(0, Math.floor(Number(height) || 0))
  if (w0 === 0 || h0 === 0) return 0
  const blockSpec = COMPRESSED_BLOCK_SPECS.get(format)
  const isPvrtc4 = format === FMT_RGB_PVRTC_4BPP || format === FMT_RGBA_PVRTC_4BPP
  const isPvrtc2 = format === FMT_RGB_PVRTC_2BPP || format === FMT_RGBA_PVRTC_2BPP
  const bpp = uncompressedBytesPerPixel(format, type)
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
  if (Array.isArray(img) && img.length > 0) {
    const face = img[0]
    const w = face?.width || tex?.mipmaps?.[0]?.width || 0
    const h = face?.height || tex?.mipmaps?.[0]?.height || 0
    return { width: Number(w) || 0, height: Number(h) || 0 }
  }
  const w = img?.width || img?.videoWidth || img?.displayWidth || tex?.mipmaps?.[0]?.width || tex?.renderTarget?.width || tex?._renderTarget?.width || 0
  const h = img?.height || img?.videoHeight || img?.displayHeight || tex?.mipmaps?.[0]?.height || tex?.renderTarget?.height || tex?._renderTarget?.height || 0
  return { width: Number(w) || 0, height: Number(h) || 0 }
}

export function estimateTextureVramBytes(tex, { samples = 1 } = {}) {
  if (!tex) return 0
  const layers = tex.isCubeTexture
    ? 6
    : Math.max(1, Number((tex.isCompressedArrayTexture || tex.isDataArrayTexture || tex.isData3DTexture) ? tex.image?.depth : 1) || 1)
  const mipmaps = Array.isArray(tex.mipmaps) ? tex.mipmaps : null
  if (mipmaps && mipmaps.length > 0 && !tex.isRenderTargetTexture && !tex.isDepthTexture) {
    let mipBytes = 0
    for (let i = 0; i < mipmaps.length; i++) {
      const m = mipmaps[i]
      if (m?.data?.byteLength > 0) {
        mipBytes += m.data.byteLength
      } else if (m?.width > 0 && m?.height > 0) {
        mipBytes += estimateFormatVramBytes(m.width, m.height, tex.format, { mipmaps: false, type: tex.type })
      }
    }
    if (mipBytes > 0) return mipBytes * (tex.isCubeTexture ? 6 : 1)
  }
  const { width, height } = readTextureDimensions(tex)
  if (!width || !height) return 0
  const isRt = Boolean(tex.isRenderTargetTexture || tex.isDepthTexture)
  const hasMips = isRt
    ? Boolean(tex.generateMipmaps === true && !tex.isDepthTexture)
    : Boolean(tex.generateMipmaps !== false || (tex.minFilter !== FILTER_LINEAR && isMipmappedFilter(tex.minFilter)))
  const baseBytes = estimateFormatVramBytes(width, height, tex.format ?? (tex.isDepthTexture ? FMT_DEPTH : FMT_RGBA), { mipmaps: hasMips, type: tex.type }) * layers
  const msaa = Math.max(1, Number(samples || tex.userData?._vramSamples || tex.renderTarget?.samples || tex._renderTarget?.samples || 1) || 1)
  // MSAA render targets allocate both the multisample surface and (for color) the resolved target.
  if (isRt && msaa > 1) return tex.isDepthTexture ? baseBytes * msaa : baseBytes * (msaa + 1)
  return baseBytes
}

const vramRegistry = new Map()
const vramDisposeBound = new WeakSet()
const vramRenderTargets = new Map()
const vramRtDisposeBound = new WeakSet()
const vramContext = { scene: null, renderer: null, renderTargets: new Set() }

function inferTextureCategory(texture, label = '', explicit = '') {
  if (explicit === 'surveyBase' || explicit === 'surveyDetail' || explicit === 'renderTargets' ||
      explicit === 'ktx2' || explicit === 'dataTextures' || explicit === 'other') {
    return explicit
  }
  if (explicit === 'surveyAtlas') {
    const low = String(label || texture?.name || '').toLowerCase()
    if (low.includes('detail')) return 'surveyDetail'
    return 'surveyBase'
  }
  if (texture?.isRenderTargetTexture || texture?.isDepthTexture) return 'renderTargets'
  if (texture?.isCompressedTexture || isCompressedFormat(texture?.format)) return 'ktx2'
  const low = String(label || texture?.name || '').toLowerCase()
  if (low.includes('district ') && low.includes('detail')) return 'surveyDetail'
  if (low.includes('district ') && low.includes('base')) return 'surveyBase'
  if (low.includes('surveyatlas') || low.includes('survey ')) return 'surveyBase'
  if (texture?.isDataTexture || texture?.isDataArrayTexture || texture?.isData3DTexture) return 'dataTextures'
  return 'other'
}

export function setVramTrackingContext({ scene, renderer, renderTargets } = {}) {
  if (scene !== undefined) vramContext.scene = scene || null
  if (renderer !== undefined) vramContext.renderer = renderer || null
  if (Array.isArray(renderTargets)) {
    for (let i = 0; i < renderTargets.length; i++) {
      if (renderTargets[i]) recordRenderTargetVram(renderTargets[i])
    }
  }
}

export function recordRenderTargetVram(target, options = {}) {
  if (!target || typeof target !== 'object') return 0
  const label = options.label || target.name || 'RenderTarget'
  vramRenderTargets.set(target, { label, disposed: false })
  vramContext.renderTargets.add(target)
  if (!vramRtDisposeBound.has(target) && typeof target.addEventListener === 'function') {
    vramRtDisposeBound.add(target)
    target.addEventListener('dispose', () => {
      const saved = vramRenderTargets.get(target)
      if (saved) saved.disposed = true
      vramRenderTargets.delete(target)
      vramContext.renderTargets.delete(target)
    })
  }
  let total = 0
  const colorTexes = Array.isArray(target.textures) && target.textures.length > 0
    ? target.textures
    : target.texture ? [target.texture] : []
  for (let i = 0; i < colorTexes.length; i++) {
    const t = colorTexes[i]
    if (!t) continue
    total += estimateTextureVramBytes(t, { samples: target.samples || 1 })
  }
  if (target.depthTexture) {
    total += estimateTextureVramBytes(target.depthTexture, { samples: target.samples || 1 })
  } else if (target.depthBuffer !== false && target.width > 0 && target.height > 0) {
    const msaa = Math.max(1, Number(target.samples) || 1)
    total += target.width * target.height * 4 * msaa
  }
  return total
}

export function recordTextureVram(texture, options = {}) {
  if (!texture || typeof texture !== 'object') return 0
  const dims = readTextureDimensions(texture)
  const width = Number(options.width) || dims.width
  const height = Number(options.height) || dims.height
  const compressed = options.compressed ?? (!!texture.isCompressedTexture || isCompressedFormat(texture.format))
  const hasMips = options.mipmaps ?? (
    (Array.isArray(texture.mipmaps) && texture.mipmaps.length > 1) ||
    texture.generateMipmaps !== false
  )
  const bytes = Number.isFinite(options.bytes)
    ? Math.max(0, options.bytes)
    : (dims.width > 0 && dims.height > 0
      ? estimateTextureVramBytes(texture)
      : (width > 0 && height > 0
        ? estimateFormatVramBytes(width, height, texture.format ?? FMT_RGBA, { mipmaps: hasMips, type: texture.type })
        : 0))
  const baselineBytes = Number.isFinite(options.baselineBytes)
    ? Math.max(0, options.baselineBytes)
    : (width > 0 && height > 0
      ? estimateFormatVramBytes(width, height, FMT_RGBA, { mipmaps: hasMips })
      : bytes)
  const label = options.label || texture.name || ''
  const category = inferTextureCategory(texture, label, options.category)
  const entry = {
    label,
    category,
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
  const seen = new Set()
  const categories = {
    surveyBase: { bytes: 0, mb: 0, count: 0 },
    surveyDetail: { bytes: 0, mb: 0, count: 0 },
    renderTargets: { bytes: 0, mb: 0, count: 0 },
    ktx2: { bytes: 0, mb: 0, count: 0 },
    dataTextures: { bytes: 0, mb: 0, count: 0 },
    other: { bytes: 0, mb: 0, count: 0 },
  }
  const trackedSources = { explicitRegistry: 0, rendererMemoryMap: 0, sceneScan: 0 }
  const texManager = vramContext.renderer?._textures
  const backend = vramContext.renderer?.backend
  const texKey = tex => (tex && tex.source) ? tex.source : tex
  const isDefaultTex = tex => {
    if (!tex) return false
    if (texManager?.get?.(tex)?.isDefaultTexture === true) return true
    if (backend?.get?.(tex)?.isDefaultTexture === true) return true
    const bData = backend?.get?.(tex)
    if (bData && bData.texture && bData.initialized !== true &&
        bData.texture.width === 1 && bData.texture.height === 1 &&
        !tex.isRenderTargetTexture && !tex.isDepthTexture) {
      return true
    }
    return false
  }

  const pushEntry = (tex, info, sourceKey) => {
    const key = texKey(tex)
    if (key && seen.has(key)) return
    if (key) seen.add(key)
    const bytes = Math.max(0, Number(info.bytes) || 0)
    if (bytes <= 0 && !info.keepZero) return
    const base = Math.max(bytes, Number(info.baselineBytes) || bytes)
    const cat = categories[info.category] ? info.category : 'other'
    if (info.compressed) {
      compressedBytes += bytes
      compressedCount++
    } else {
      uncompressedBytes += bytes
      uncompressedCount++
    }
    baselineBytes += base
    categories[cat].bytes += bytes
    categories[cat].count++
    trackedSources[sourceKey]++
    entries.push({
      label: info.label || '',
      category: cat,
      compressed: !!info.compressed,
      width: info.width || 0,
      height: info.height || 0,
      format: info.format ?? FMT_RGBA,
      bytes,
      mb: +(bytes / 1048576).toFixed(3),
      baselineBytes: base
    })
  }

  // 1. Explicit registry (KTX2, surveyAtlas base/detail, orthophotos)
  for (const [texture, entry] of vramRegistry) {
    if (entry.disposed) {
      vramRegistry.delete(texture)
      continue
    }
    pushEntry(texture, { ...entry, keepZero: true }, 'explicitRegistry')
  }

  // 2. Explicit RenderTargets (both color attachments & implicit/explicit depth buffers)
  const implicitDepthTargets = []
  for (const [rt, meta] of vramRenderTargets) {
    if (meta.disposed) {
      vramRenderTargets.delete(rt)
      vramContext.renderTargets.delete(rt)
      continue
    }
    const colorTexes = Array.isArray(rt.textures) && rt.textures.length > 0
      ? rt.textures
      : rt.texture ? [rt.texture] : []
    for (let i = 0; i < colorTexes.length; i++) {
      const t = colorTexes[i]
      if (!t || seen.has(texKey(t))) continue
      const dims = readTextureDimensions(t)
      const w = dims.width || rt.width || 0
      const h = dims.height || rt.height || 0
      const bytes = estimateTextureVramBytes(t, { samples: rt.samples || 1 }) ||
        (w > 0 && h > 0 ? estimateFormatVramBytes(w, h, t.format ?? FMT_RGBA, { mipmaps: t.generateMipmaps === true, type: t.type }) : 0)
      pushEntry(t, {
        label: meta.label + (colorTexes.length > 1 ? `[${i}]` : ''),
        category: 'renderTargets',
        compressed: false,
        width: w,
        height: h,
        format: t.format ?? FMT_RGBA,
        bytes,
        baselineBytes: bytes
      }, 'explicitRegistry')
    }
    const depthTex = rt.depthTexture || texManager?.get?.(rt)?.depthTexture || null
    if (depthTex && !seen.has(texKey(depthTex))) {
      const dims = readTextureDimensions(depthTex)
      const w = dims.width || rt.width || 0
      const h = dims.height || rt.height || 0
      const bytes = estimateTextureVramBytes(depthTex, { samples: rt.samples || 1 }) ||
        (w > 0 && h > 0 ? w * h * 4 * Math.max(1, Number(rt.samples) || 1) : 0)
      pushEntry(depthTex, {
        label: meta.label + ':depth',
        category: 'renderTargets',
        compressed: false,
        width: w,
        height: h,
        format: depthTex.format ?? FMT_DEPTH,
        bytes,
        baselineBytes: bytes
      }, 'explicitRegistry')
    } else if (!depthTex && rt.depthBuffer !== false && rt.width > 0 && rt.height > 0) {
      implicitDepthTargets.push({ label: meta.label + ':depth', width: rt.width, height: rt.height, samples: rt.samples || 1 })
    }
  }
  for (let i = 0; i < implicitDepthTargets.length; i++) {
    const dt = implicitDepthTargets[i]
    const bytes = dt.width * dt.height * 4 * Math.max(1, Number(dt.samples) || 1)
    pushEntry(null, {
      label: dt.label,
      category: 'renderTargets',
      compressed: false,
      width: dt.width,
      height: dt.height,
      format: FMT_DEPTH,
      bytes,
      baselineBytes: bytes
    }, 'explicitRegistry')
  }

  // 3. Live WebGPU renderer.info.memoryMap (captures EVERY allocated GPU Texture, RenderTarget,
  //    DepthTexture, bloom mip target, shadow map, DataTexture, and PMREM environment map).
  //    Deduplicated by `tex.source || tex` (cloned textures share one GPUTexture) and skipping
  //    1x1 fallback default textures (`renderer._textures.get(tex).isDefaultTexture === true`).
  const memMap = vramContext.renderer?.info?.memoryMap
  let geometryBytes = 0
  let countedGeomFromMap = false
  const seenGeomBufs = new Set()
  if (memMap && typeof memMap.forEach === 'function') {
    memMap.forEach((reportedValue, resource) => {
      if (!resource) return
      if (reportedValue && typeof reportedValue === 'object' &&
          (reportedValue.type === 'attributes' || reportedValue.type === 'indexAttributes' ||
           reportedValue.type === 'storageAttributes' || reportedValue.type === 'indirectStorageAttributes')) {
        const bufAttr = resource.isInterleavedBufferAttribute ? resource.data : resource
        const gpuBuf = bufAttr ? backend?.get?.(bufAttr)?.buffer : null
        const bufKey = gpuBuf || bufAttr
        if (bufKey && !seenGeomBufs.has(bufKey)) {
          seenGeomBufs.add(bufKey)
          const sz = Number(gpuBuf?.size) || Number(reportedValue.size) || 0
          if (sz > 0) {
            geometryBytes += sz
            countedGeomFromMap = true
          }
        }
        return
      }
      if (!resource.isTexture || seen.has(texKey(resource))) return
      if (isDefaultTex(resource)) return
      const dims = readTextureDimensions(resource)
      const compressed = Boolean(resource.isCompressedTexture || isCompressedFormat(resource.format))
      const msaaSamples = backend?.get?.(resource)?.msaaTexture?.sampleCount || resource.renderTarget?.samples || resource._renderTarget?.samples || 1
      const estBytes = estimateTextureVramBytes(resource, { samples: msaaSamples })
      const bytes = estBytes > 0 ? estBytes : (Number(reportedValue) > 1 ? Number(reportedValue) : 0)
      if (bytes <= 0) return
      const hasMips = Boolean(!resource.isRenderTargetTexture && !resource.isDepthTexture &&
        (resource.generateMipmaps !== false || (resource.minFilter !== FILTER_LINEAR && isMipmappedFilter(resource.minFilter))))
      const baseline = compressed && dims.width > 0 && dims.height > 0
        ? estimateFormatVramBytes(dims.width, dims.height, FMT_RGBA, { mipmaps: hasMips })
        : bytes
      const label = resource.name || (resource.isDepthTexture ? 'DepthAttachment' : resource.isRenderTargetTexture ? 'RenderTarget' : resource.isDataTexture ? 'DataTexture' : 'Texture')
      pushEntry(resource, {
        label,
        category: inferTextureCategory(resource, label),
        compressed,
        width: dims.width,
        height: dims.height,
        format: resource.format ?? FMT_RGBA,
        bytes,
        baselineBytes: Math.max(bytes, baseline)
      }, 'rendererMemoryMap')
    })
  }

  // 4. Scene traversal fallback (catches DataTextures, shadow maps, env maps & WebGL2 textures
  //    not registered via recordTextureVram or renderer.info.memoryMap).
  const scanTex = (tex, fallbackLabel = '') => {
    if (!tex || !tex.isTexture || seen.has(texKey(tex))) return
    if (isDefaultTex(tex)) return
    const dims = readTextureDimensions(tex)
    const bytes = estimateTextureVramBytes(tex)
    if (bytes <= 0) return
    const compressed = Boolean(tex.isCompressedTexture || isCompressedFormat(tex.format))
    const label = tex.name || fallbackLabel
    const hasMips = Boolean(!tex.isRenderTargetTexture && !tex.isDepthTexture &&
      (tex.generateMipmaps !== false || (tex.minFilter !== FILTER_LINEAR && isMipmappedFilter(tex.minFilter))))
    const baseline = compressed && dims.width > 0 && dims.height > 0
      ? estimateFormatVramBytes(dims.width, dims.height, FMT_RGBA, { mipmaps: hasMips })
      : bytes
    pushEntry(tex, {
      label,
      category: inferTextureCategory(tex, label),
      compressed,
      width: dims.width,
      height: dims.height,
      format: tex.format ?? FMT_RGBA,
      bytes,
      baselineBytes: Math.max(bytes, baseline)
    }, 'sceneScan')
  }
  const scene = vramContext.scene
  if (scene?.traverse) {
    if (scene.environment?.isTexture) scanTex(scene.environment, 'scene.environment')
    if (scene.background?.isTexture) scanTex(scene.background, 'scene.background')
    scene.traverse(obj => {
      if (obj.isLight && obj.shadow?.map) {
        const sm = obj.shadow.map
        if (sm.texture) scanTex(sm.texture, (obj.name || 'light') + ':shadowMap')
        if (sm.depthTexture) scanTex(sm.depthTexture, (obj.name || 'light') + ':shadowDepth')
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i]
        if (!mat) continue
        for (let k = 0; k < MAT_TEX_KEYS.length; k++) {
          const tex = mat[MAT_TEX_KEYS[k]]
          if (tex?.isTexture) scanTex(tex, (obj.name || mat.name || 'mat') + '.' + MAT_TEX_KEYS[k])
        }
        if (mat.envMap?.isTexture) scanTex(mat.envMap, (obj.name || 'mat') + '.envMap')
        if (mat.uniforms) {
          for (const key in mat.uniforms) {
            const val = mat.uniforms[key]?.value
            if (val?.isTexture) scanTex(val, key)
          }
        }
      }
    })
  }

  for (const key of Object.keys(categories)) {
    categories[key].mb = +(categories[key].bytes / 1048576).toFixed(3)
  }
  const totalBytes = compressedBytes + uncompressedBytes
  const savedBytes = Math.max(0, baselineBytes - totalBytes)
  if (!countedGeomFromMap) {
    const mem = vramContext.renderer?.info?.memory
    geometryBytes = mem
      ? (Number(mem.attributesSize) || 0) + (Number(mem.indexAttributesSize) || 0) + (Number(mem.storageAttributesSize) || 0)
      : 0
  }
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
    renderTargetMb: categories.renderTargets.mb,
    surveyAtlasMb: +((categories.surveyBase.bytes + categories.surveyDetail.bytes) / 1048576).toFixed(3),
    ktx2Mb: categories.ktx2.mb,
    dataTextureMb: categories.dataTextures.mb,
    geometryMb: +(geometryBytes / 1048576).toFixed(3),
    unifiedGpuBytes: totalBytes + geometryBytes,
    unifiedGpuMb: +((totalBytes + geometryBytes) / 1048576).toFixed(3),
    categories,
    trackedSources,
    entries
  }
}

export function totalTextureVramMb() {
  return vramBreakdown().totalMb
}

export function clearTextureVramRegistry() {
  vramRegistry.clear()
  vramRenderTargets.clear()
  vramContext.renderTargets.clear()
  vramContext.scene = null
  vramContext.renderer = null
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

const webgpuPendingReleaseByUtils = new WeakMap()

function bindWebGpuAttributeReleaseHook(renderer, target) {
  const backend = renderer?.backend
  const utils = backend?.attributeUtils
  if (!backend || !utils || typeof utils.createAttribute !== 'function') return false
  let pending = webgpuPendingReleaseByUtils.get(utils)
  if (!pending) {
    pending = new WeakSet()
    webgpuPendingReleaseByUtils.set(utils, pending)
    const origCreate = utils.createAttribute.bind(utils)
    utils.createAttribute = function createAttributeWithCpuRelease(attribute, usage) {
      origCreate(attribute, usage)
      const bufAttr = attribute?.isInterleavedBufferAttribute ? attribute.data : attribute
      if (!bufAttr || !pending.has(bufAttr)) return
      pending.delete(bufAttr)
      // Defer to microtask so Three.js r185's `this.info.createAttribute(attribute)`
      // (called immediately after `backend.createAttribute`) reads real byteLength
      // before we release the CPU backing TypedArray while preserving .count/.itemSize/.stride.
      queueMicrotask(() => {
        if (bufAttr.array && bufAttr.array.length > 0 && backend.get?.(bufAttr)?.buffer) {
          bufAttr.array = new bufAttr.array.constructor(0)
        }
      })
    }
  }
  pending.add(target)
  return true
}

// Schedule a BufferAttribute or InterleavedBuffer to drop its CPU TypedArray
// immediately after GPU upload (gl.bufferData on WebGL2, GPUBuffer creation on WebGPU).
// Preserves .count/.itemSize/.stride/.version/.array.constructor/.array.BYTES_PER_ELEMENT.
export function releaseBufferCpuOnUpload(target, renderer = null) {
  if (!target || !target.array || target.array.length === 0) return false
  if (target.usage === DYNAMIC_DRAW_USAGE) return false
  if (target.isInstancedBufferAttribute || target.isInstancedInterleavedBuffer) return false
  if (target.isStorageBufferAttribute || target.isStorageInstancedBufferAttribute) return false
  const isWebGPU = Boolean(renderer?.isWebGPURenderer || renderer?.backend?.isWebGPUBackend || globalThis.__ARENA_WEBGPU_RUNTIME__)
  if (isWebGPU) {
    // If GPUBuffer already exists on WebGPU backend, release CPU backing store immediately.
    if (renderer?.backend?.get?.(target)?.buffer) {
      target.array = new target.array.constructor(0)
      target.__cpuReleaseBound = true
      return true
    }
    const hooked = bindWebGpuAttributeReleaseHook(renderer, target)
    if (hooked) {
      target.__cpuReleaseBound = true
      return true
    }
  }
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

// A hidden coarse-mobile mesh whose CPU arrays are dropped BEFORE any GPU upload can never
// be drawn again: a later compile or reveal would create 0-byte GPUBuffers and every
// drawIndexed would fail WebGPU validation, invalidating the whole frame forever (v1.32
// Victoria Peak freeze: terrain.setQuality() re-showed 'Jointed volcanic outcrops' and
// surveyPeak() widened its drawRange to 120,231 indices over a 0-byte index buffer).
// Seal it: visibility becomes a read-only false so no quality, district or prewarm path
// (terrain, skyline, roads, prepareHiddenSceneForCompile, compileAsync) can resurrect it.
export function sealDisposedMesh(obj) {
  if (!obj) return false
  obj.userData.mobileDisposed = true
  obj.geometry?.setDrawRange?.(0, 0)
  if (obj.userData.disposedSealed) return true
  obj.userData.disposedSealed = true
  Object.defineProperty(obj, 'visible', {
    configurable: true,
    enumerable: true,
    get() { return false },
    set() {},
  })
  return true
}

// Release duplicate CPU staging buffers for static scene VBOs/IBOs and DataTextures
// on both WebGL2 and WebGPU (safe before or after initial GPU buffer upload while
// keeping .count/.itemSize/.stride/boundingSphere intact).
export function releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic = false, renderer = null } = {}) {
  if (!scene?.traverse) return { buffersScheduled: 0, buffersReleased: 0, texturesScheduled: 0, hiddenReleased: 0 }
  vramContext.scene = scene
  if (renderer) vramContext.renderer = renderer
  const activeRenderer = renderer || vramContext.renderer
  const isWebGPU = Boolean(activeRenderer?.isWebGPURenderer || activeRenderer?.backend?.isWebGPUBackend || globalThis.__ARENA_WEBGPU_RUNTIME__)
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
    // On WebGPU, SkinnedMesh GPU-only static attributes (normal, studioPoint, panelPosition,
    // packed u8 color/finish/cavity/studioFinish/skinWeight) can release CPU RAM after upload
    // while keeping position, skinIndex, and index intact for localPaint / silhouette baking.
    const isWebGpuSkinned = isWebGPU && !!obj.isSkinnedMesh &&
      !obj.isInstancedMesh &&
      !shouldSkipStaticCpuRelease(obj.name) &&
      !shouldSkipStaticCpuRelease(obj.parent?.name) &&
      !geo.userData?.keepCpuArray && !obj.userData?.keepCpuArray
    const skipMesh = obj.isInstancedMesh ||
      (obj.isSkinnedMesh && !isWebGpuSkinned) ||
      shouldSkipStaticCpuRelease(obj.name) ||
      shouldSkipStaticCpuRelease(obj.parent?.name) ||
      !!geo.userData?.keepCpuArray || !!obj.userData?.keepCpuArray
    const keepIndex = obj.name === 'Harbour landmarks' || isWebGpuSkinned
    const attrs = geo.attributes
    if (attrs) {
      for (const key in attrs) {
        const attr = attrs[key]
        const target = attr?.isInterleavedBufferAttribute ? attr.data : attr
        if (!target) continue
        if (target.usage === DYNAMIC_DRAW_USAGE || target.isInstancedBufferAttribute || target.isInstancedInterleavedBuffer ||
            target.isStorageBufferAttribute || target.isStorageInstancedBufferAttribute) {
          dynamicBuffers.add(target)
        } else if (isHiddenMobile) hiddenBuffers.add(target)
        else if (skipMesh || (isWebGpuSkinned && (key === 'position' || key === 'skinIndex'))) skippedBuffers.add(target)
        else candidateBuffers.add(target)
      }
    }
    if (geo.index) {
      if (geo.index.usage === DYNAMIC_DRAW_USAGE || geo.index.isStorageBufferAttribute) dynamicBuffers.add(geo.index)
      else if (isHiddenMobile) hiddenBuffers.add(geo.index)
      else if (skipMesh || keepIndex) skippedBuffers.add(geo.index)
      else candidateBuffers.add(geo.index)
    }
    if (isHiddenMobile) sealDisposedMesh(obj)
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
  let buffersReleased = 0
  for (const target of candidateBuffers) {
    if (dynamicBuffers.has(target) || skippedBuffers.has(target)) continue
    const hadLen = target.array?.length || 0
    if (releaseBufferCpuOnUpload(target, activeRenderer)) {
      buffersScheduled++
      if (hadLen > 0 && target.array?.length === 0) buffersReleased++
    }
  }
  let texturesScheduled = 0
  for (const tex of candidateTextures) {
    if (releaseDataTextureOnUpload(tex)) texturesScheduled++
  }
  return { buffersScheduled, buffersReleased, texturesScheduled, hiddenReleased }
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

export const MOBILE_SKYLINE_SHELL_RATIO = 0.68

// Trim distant sub-pixel background density on coarse mobile (q <= 1) while keeping
// hero/rival rigs, combat VFX, deck, water, Harbour terminal, landmarks, and
// 68% Hong Kong / West Kowloon skyline towers intact (skyline-mesh sorts prominent towers first).
export function applyMobileSceneLod(scene, coarseMobile, quality) {
  if (!scene?.traverse) return 0
  vramContext.scene = scene
  const compact = !!coarseMobile && quality <= 1
  let touched = 0
  scene.traverse(obj => {
    if (!obj.isMesh) return
    const name = obj.name || ''
    if (obj.userData?.mobileDisposed) {
      sealDisposedMesh(obj)
      return
    }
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
