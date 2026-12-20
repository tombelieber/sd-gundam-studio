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
        image.toBlob(blob => resolveBlob(blob || null), 'image/webp', 0.9)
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
