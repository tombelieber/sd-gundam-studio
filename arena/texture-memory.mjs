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

// For single-upload textures only. Dynamic canvases keep their backing store.
export function releaseImageOnUpload(texture, onBeforeRelease, onRecover) {
  const source = texture?.source
  const image = source?.data
  if (!image) return texture
  let released = false
  let blobPromise = null
  const canSnapshotCanvas = !onRecover && typeof image.getContext === 'function' &&
    typeof image.toBlob === 'function' && image.width > 0 && image.height > 0 &&
    typeof globalThis.createImageBitmap === 'function'
  function release(uploaded) {
    if (released) return
    released = true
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
    if (typeof image.close === 'function') image.close()
    else if (typeof image.getContext === 'function' && typeof image.width === 'number') {
      image.width = image.height = 0
    }
    // A queued district may be disposed before the pacer reaches it.
    // Leave no closed bitmap for a later initTexture call.
    if (source.data === image) source.data = null
  }
  const prev = texture.onUpdate
  texture.onUpdate = tex => {
    texture.onUpdate = null
    prev?.(tex)
    release(true)
  }
  texture.addEventListener?.('dispose', () => release(false))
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
  const source = texture?.source
  const data = source?.data
  if (!texture?.isDataTexture || !data || texture.isRenderTargetTexture) return false
  if (texture.type === 1015 /* FloatType */ || texture.type === 1016 /* HalfFloatType */) return false
  if (STATIC_TEX_SKIP_NAMES.has(texture.name) || recoveryRegistry.has(texture)) return false
  if (texture.__cpuDataReleaseBound) return false
  texture.__cpuDataReleaseBound = true
  const prev = texture.onUpdate
  texture.onUpdate = tex => {
    texture.onUpdate = null
    prev?.(tex)
    if (source.data === data) source.data = null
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
  'Kowloon and outlying ridges',
  'City roads · lane markings',
  'Viaducts · fascia and pier caps',
])

const MOBILE_SKYLINE_SHELL_RATIO = 0.36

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
