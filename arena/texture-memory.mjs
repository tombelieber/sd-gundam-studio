// For single-upload textures only. Dynamic canvases keep their backing store.
export function releaseImageOnUpload(texture, onBeforeRelease) {
  const source = texture?.source
  const image = source?.data
  if (!image) return texture
  let released = false
  function release(uploaded) {
    if (released) return
    released = true
    if (uploaded && typeof onBeforeRelease === 'function') {
      try { onBeforeRelease(image) } catch { /* An optional preview must not block cleanup. */ }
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
