import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  NormalBlending,
  OrthographicCamera,
  Scene,
  SRGBColorSpace
} from 'three'
import { createBackingCanvas, createGlyphAtlas } from './gpu-glyph-atlas.mjs'
import { getTslRuntime, isActiveWebGPU, isWebGPURenderer } from './renderer-backend.mjs'
import { MAX_GLASS_REGIONS } from './lens-tsl.mjs'

export const DEFAULT_MAX_QUADS = 256

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

function pushGlassTuple(out, rect, invW, invH, minDim, defaultTint) {
  if (!rect || out.length >= MAX_GLASS_REGIONS) return
  const isArr = Array.isArray(rect)
  const rx = Number(isArr ? rect[0] : (rect.x ?? rect.left))
  const ry = Number(isArr ? rect[1] : (rect.y ?? rect.top))
  const rw = Number(isArr ? rect[2] : (rect.w ?? rect.width ?? (Number.isFinite(rect.right) && Number.isFinite(rect.left) ? rect.right - rect.left : NaN)))
  const rh = Number(isArr ? rect[3] : (rect.h ?? rect.height ?? (Number.isFinite(rect.bottom) && Number.isFinite(rect.top) ? rect.bottom - rect.top : NaN)))
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rw) || !Number.isFinite(rh)) return
  if (rw <= 0.5 || rh <= 0.5) return

  const x = clamp01(rx * invW)
  const y = clamp01(ry * invH)
  const maxW = 1 - x
  const maxH = 1 - y
  const w = Math.min(maxW, Math.max(0, rw * invW))
  const h = Math.min(maxH, Math.max(0, rh * invH))
  if (w <= 0.0005 || h <= 0.0005) return

  const rawRad = Number(isArr ? rect[4] : rect.radius)
  const radius = Number.isFinite(rawRad)
    ? Math.max(0, Math.min(0.5, rawRad / minDim))
    : Math.min(0.5, Math.min(rw, rh) * 0.5 / minDim)
  const tintR = clamp01(Number.isFinite(Number(isArr ? rect[5] : rect.tintR)) ? Number(isArr ? rect[5] : rect.tintR) : defaultTint[0])
  const tintG = clamp01(Number.isFinite(Number(isArr ? rect[6] : rect.tintG)) ? Number(isArr ? rect[6] : rect.tintG) : defaultTint[1])
  const tintB = clamp01(Number.isFinite(Number(isArr ? rect[7] : rect.tintB)) ? Number(isArr ? rect[7] : rect.tintB) : defaultTint[2])
  const rawAlpha = Number(isArr ? rect[8] : rect.alpha)
  const alpha = clamp01(Number.isFinite(rawAlpha) ? rawAlpha : defaultTint[3])
  if (alpha <= 0.001) return

  out.push([x, y, w, h, radius, tintR, tintG, tintB, alpha])
}

const DEFAULT_PANEL_TINT = [0.04, 0.1, 0.17, 0.48]
const NAMED_GLASS_KEYS = [
  'topControls',
  'compass',
  'clock',
  'minimap',
  'miniRoster',
  'armor',
  'weapons',
  'shieldPill',
  'dragoonBadge',
  'hints'
]

/**
 * Normalize active HUD panel rectangles from CSS pixels into `[0..1]` UV capsule tuples
 * `[x, y, w, h, radius, tintR, tintG, tintB, alpha]` ready for `optics.setGlassRegions(rects)`.
 * Capped at `MAX_GLASS_REGIONS` (16) matching `lens-tsl.mjs`.
 */
export function extractGlassRegions(layout, width, height, out = null) {
  const result = Array.isArray(out) ? out : []
  result.length = 0
  if (!layout || !(width > 0) || !(height > 0)) return result

  const invW = 1 / width
  const invH = 1 / height
  const minDim = Math.max(1, Math.min(width, height))

  if (Array.isArray(layout)) {
    for (let i = 0; i < layout.length && result.length < MAX_GLASS_REGIONS; i++) {
      pushGlassTuple(result, layout[i], invW, invH, minDim, DEFAULT_PANEL_TINT)
    }
    return result
  }

  for (let i = 0; i < NAMED_GLASS_KEYS.length && result.length < MAX_GLASS_REGIONS; i++) {
    const key = NAMED_GLASS_KEYS[i]
    const entry = layout[key]
    if (entry) pushGlassTuple(result, entry, invW, invH, minDim, DEFAULT_PANEL_TINT)
  }

  if (Array.isArray(layout.extra)) {
    for (let i = 0; i < layout.extra.length && result.length < MAX_GLASS_REGIONS; i++) {
      pushGlassTuple(result, layout.extra[i], invW, invH, minDim, DEFAULT_PANEL_TINT)
    }
  }
  return result
}

function createSurfaceTexture(canvas, WebGPU) {
  const TexCtor = WebGPU?.CanvasTexture || CanvasTexture
  const tex = new TexCtor(canvas)
  tex.flipY = false
  tex.generateMipmaps = false
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  // Keep raw sRGB bytes (rgba8unorm) because lens-tsl blends HUD post-ACES/post-sRGB.
  tex.colorSpace = WebGPU?.NoColorSpace ?? ''
  tex.needsUpdate = true
  return tex
}

function buildFullscreenGeometry() {
  const geo = new BufferGeometry()
  // Top-left NDC (-1, 1) maps to UV (0, 0) so flipY=false Canvas2D surfaces render upright.
  const positions = new Float32Array([
    -1,  1, 0,
     1,  1, 0,
    -1, -1, 0,
     1, -1, 0
  ])
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    0, 1,
    1, 1
  ])
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  geo.setAttribute('uv', new BufferAttribute(uvs, 2))
  geo.setIndex([0, 2, 1, 1, 2, 3])
  return geo
}

function buildInstancedQuadGeometry(rectAttr, uvAttr, colorAttr) {
  const geo = new InstancedBufferGeometry()
  // Unit quad corners (0..1) with top-left origin.
  const positions = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    0, 1, 0,
    1, 1, 0
  ])
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    0, 1,
    1, 1
  ])
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  geo.setAttribute('uv', new BufferAttribute(uvs, 2))
  geo.setAttribute('iRect', rectAttr)
  geo.setAttribute('iUv', uvAttr)
  geo.setAttribute('iColor', colorAttr)
  geo.setIndex([0, 2, 1, 1, 2, 3])
  geo.instanceCount = 0
  return geo
}

function parseHexColor(hex, out) {
  if (typeof hex !== 'string' || !hex.startsWith('#')) {
    out[0] = 1; out[1] = 1; out[2] = 1; out[3] = 1
    return
  }
  const clean = hex.slice(1)
  if (clean.length === 3 || clean.length === 4) {
    out[0] = parseInt(clean[0] + clean[0], 16) / 255
    out[1] = parseInt(clean[1] + clean[1], 16) / 255
    out[2] = parseInt(clean[2] + clean[2], 16) / 255
    out[3] = clean.length === 4 ? parseInt(clean[3] + clean[3], 16) / 255 : 1
    return
  }
  if (clean.length === 6 || clean.length === 8) {
    out[0] = parseInt(clean.slice(0, 2), 16) / 255
    out[1] = parseInt(clean.slice(2, 4), 16) / 255
    out[2] = parseInt(clean.slice(4, 6), 16) / 255
    out[3] = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1
    return
  }
  out[0] = 1; out[1] = 1; out[2] = 1; out[3] = 1
}

/**
 * Single-layer WebGPU HUD compositor that runs identically on the Main Thread
 * and inside a Web Worker (`OffscreenCanvas`, zero DOM requirement).
 *
 * Composites:
 *  1. The `canvas2d` HUD surface (all `hud.mjs` Canvas2D drawing in sRGB, uploaded ONLY when dirty).
 *  2. An instanced GPU quad/sprite batch backed by `gpu-glyph-atlas.mjs`.
 *
 * Designed to be registered on `lensTSL` via `optics.setHudOverlay(gpuHud)` so it draws
 * AFTER ACES Filmic tonemapping onto the active framebuffer with zero per-frame allocations.
 */
export function createGpuHud(renderer = null, {
  atlas = null,
  width = 1280,
  height = 720,
  dpr = 1,
  maxQuads = DEFAULT_MAX_QUADS,
  canvas = null
} = {}) {
  const safeMaxQuads = Math.max(1, Math.floor(Number(maxQuads) || DEFAULT_MAX_QUADS))
  let viewW = Math.max(1, Math.round(Number(width) || 1280))
  let viewH = Math.max(1, Math.round(Number(height) || 720))
  let safeDpr = Math.max(0.5, Math.min(2, Number.isFinite(dpr) ? dpr : 1))
  let pixelW = Math.max(1, Math.round(viewW * safeDpr))
  let pixelH = Math.max(1, Math.round(viewH * safeDpr))

  const ownsAtlas = !atlas
  const glyphAtlas = atlas || createGlyphAtlas({ dpr: safeDpr })

  const canvas2d = canvas || createBackingCanvas(pixelW, pixelH)
  if (canvas2d.width !== pixelW) canvas2d.width = pixelW
  if (canvas2d.height !== pixelH) canvas2d.height = pixelH
  function syncLogicalCanvasSize() {
    if (typeof canvas2d.nodeType === 'number') return
    try {
      canvas2d.clientWidth = viewW
      canvas2d.clientHeight = viewH
    } catch {
      try {
        Object.defineProperty(canvas2d, 'clientWidth', { configurable: true, get: () => viewW })
        Object.defineProperty(canvas2d, 'clientHeight', { configurable: true, get: () => viewH })
      } catch {}
    }
  }
  syncLogicalCanvasSize()
  const ctx = canvas2d.getContext('2d')
  if (ctx) {
    if (!ctx.canvas) {
      try { ctx.canvas = canvas2d } catch {}
    }
    ctx.setTransform?.(safeDpr, 0, 0, safeDpr, 0, 0)
    ctx.textBaseline = 'middle'
  }

  // Pre-allocated typed-array pools for zero-allocation instanced quad batching.
  const quadRectData = new Float32Array(safeMaxQuads * 4)
  const quadUvData = new Float32Array(safeMaxQuads * 4)
  const quadColorData = new Float32Array(safeMaxQuads * 4)
  const colorScratch = new Float32Array(4)

  const rectAttr = new InstancedBufferAttribute(quadRectData, 4)
  const uvAttr = new InstancedBufferAttribute(quadUvData, 4)
  const colorAttr = new InstancedBufferAttribute(quadColorData, 4)

  let quadCount = 0
  let dirty = true
  let dirtyVersion = 1
  let uploads = 0
  let skippedUploads = 0
  let atlasUploads = 0
  let renders = 0
  let skippedRenders = 0
  let enabled = true
  let disposed = false

  // Optional GPU TSL composite pipeline (initialized only when WebGPU + TSL runtime are active).
  const rt = isActiveWebGPU() ? getTslRuntime() : null
  const useGpuPipeline = Boolean(rt && (!renderer || isWebGPURenderer(renderer)))

  let hudScene = null
  let hudCamera = null
  let surfaceTexture = null
  let surfaceGeo = null
  let surfaceMat = null
  let surfaceMesh = null
  let quadGeo = null
  let quadMat = null
  let quadMesh = null

  if (useGpuPipeline) {
    const { WebGPU, TSL } = rt
    const { attribute, positionLocal, texture, uv, vec2, vec3, vec4 } = TSL

    hudScene = new Scene()
    hudCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

    surfaceTexture = createSurfaceTexture(canvas2d, WebGPU)
    surfaceGeo = buildFullscreenGeometry()
    const MatCtor = WebGPU.MeshBasicNodeMaterial
    surfaceMat = new MatCtor({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: NormalBlending
    })
    const surfSample = texture(surfaceTexture, uv())
    surfaceMat.colorNode = surfSample.rgb
    surfaceMat.opacityNode = surfSample.a

    surfaceMesh = new Mesh(surfaceGeo, surfaceMat)
    surfaceMesh.name = 'GpuHudSurface'
    surfaceMesh.frustumCulled = false
    surfaceMesh.renderOrder = 1000
    hudScene.add(surfaceMesh)

    // Instanced sprite / glyph quad batch sourced from `glyphAtlas`.
    const atlasTex = glyphAtlas.texture
    if (atlasTex) {
      quadGeo = buildInstancedQuadGeometry(rectAttr, uvAttr, colorAttr)
      quadMat = new MatCtor({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: NormalBlending
      })
      const iRect = attribute('iRect', 'vec4')
      const iUv = attribute('iUv', 'vec4')
      const iColor = attribute('iColor', 'vec4')
      const corner = positionLocal.xy
      const screenPos = iRect.xy.add(corner.mul(iRect.zw))
      // Map normalized top-left [0..1] screen coords to NDC (-1..1, +Y up).
      const ndc = vec2(screenPos.x.mul(2).sub(1), screenPos.y.mul(-2).add(1))
      quadMat.vertexNode = vec4(ndc, 0, 1)
      const atlasUv = iUv.xy.add(corner.mul(iUv.zw.sub(iUv.xy)))
      const glyphSample = texture(atlasTex, atlasUv)
      quadMat.colorNode = glyphSample.rgb.mul(iColor.rgb)
      quadMat.opacityNode = glyphSample.a.mul(iColor.a)

      quadMesh = new Mesh(quadGeo, quadMat)
      quadMesh.name = 'GpuHudQuadBatch'
      quadMesh.frustumCulled = false
      quadMesh.renderOrder = 1001
      quadMesh.visible = false
      hudScene.add(quadMesh)
    }
  }

  function markDirty() {
    dirty = true
    dirtyVersion++
  }

  function clearDirty() {
    dirty = false
  }

  function setActive(value) {
    enabled = Boolean(value)
  }

  function setQuads(entries) {
    if (disposed || !Array.isArray(entries) || entries.length === 0) {
      quadCount = 0
      if (quadGeo) quadGeo.instanceCount = 0
      if (quadMesh) quadMesh.visible = false
      return 0
    }
    const invW = 1 / viewW
    const invH = 1 / viewH
    let count = 0
    for (let i = 0; i < entries.length && count < safeMaxQuads; i++) {
      const e = entries[i]
      if (!e) continue
      const gEntry = e.glyph || (e.text !== undefined ? glyphAtlas.getGlyph(e.text, e.font, e.color, e.locale) : null)
      const rawW = Number.isFinite(e.w) ? e.w : (gEntry ? gEntry.logicalW : 0)
      const rawH = Number.isFinite(e.h) ? e.h : (gEntry ? gEntry.logicalH : 0)
      if (!(rawW > 0) || !(rawH > 0)) continue

      const normalized = Boolean(e.normalized)
      const x = normalized ? (Number(e.x) || 0) : (Number(e.x) || 0) * invW
      const y = normalized ? (Number(e.y) || 0) : (Number(e.y) || 0) * invH
      const w = normalized ? rawW : rawW * invW
      const h = normalized ? rawH : rawH * invH

      const o = count * 4
      quadRectData[o] = x
      quadRectData[o + 1] = y
      quadRectData[o + 2] = w
      quadRectData[o + 3] = h

      quadUvData[o] = Number.isFinite(e.u0) ? e.u0 : (gEntry ? gEntry.u0 : 0)
      quadUvData[o + 1] = Number.isFinite(e.v0) ? e.v0 : (gEntry ? gEntry.v0 : 0)
      quadUvData[o + 2] = Number.isFinite(e.u1) ? e.u1 : (gEntry ? gEntry.u1 : 1)
      quadUvData[o + 3] = Number.isFinite(e.v1) ? e.v1 : (gEntry ? gEntry.v1 : 1)

      if (Number.isFinite(e.r) || Number.isFinite(e.g) || Number.isFinite(e.b)) {
        quadColorData[o] = Number.isFinite(e.r) ? e.r : 1
        quadColorData[o + 1] = Number.isFinite(e.g) ? e.g : 1
        quadColorData[o + 2] = Number.isFinite(e.b) ? e.b : 1
        quadColorData[o + 3] = Number.isFinite(e.a) ? e.a : 1
      } else if (typeof e.color === 'string') {
        parseHexColor(e.color, colorScratch)
        quadColorData[o] = colorScratch[0]
        quadColorData[o + 1] = colorScratch[1]
        quadColorData[o + 2] = colorScratch[2]
        quadColorData[o + 3] = Number.isFinite(e.a) ? e.a : colorScratch[3]
      } else {
        quadColorData[o] = 1
        quadColorData[o + 1] = 1
        quadColorData[o + 2] = 1
        quadColorData[o + 3] = Number.isFinite(e.a) ? e.a : 1
      }
      count++
    }
    quadCount = count
    if (quadGeo) quadGeo.instanceCount = count
    if (quadMesh) quadMesh.visible = count > 0
    if (count > 0) {
      rectAttr.needsUpdate = true
      uvAttr.needsUpdate = true
      colorAttr.needsUpdate = true
    }
    return count
  }

  function resize(nextWidth, nextHeight, nextDpr = safeDpr) {
    if (disposed) return
    const nw = Math.max(1, Math.round(Number(nextWidth) || viewW))
    const nh = Math.max(1, Math.round(Number(nextHeight) || viewH))
    const nd = Math.max(0.5, Math.min(2, Number.isFinite(nextDpr) ? nextDpr : safeDpr))
    const npw = Math.max(1, Math.round(nw * nd))
    const nph = Math.max(1, Math.round(nh * nd))
    const changed = nw !== viewW || nh !== viewH || npw !== pixelW || nph !== pixelH || nd !== safeDpr
    viewW = nw
    viewH = nh
    safeDpr = nd
    pixelW = npw
    pixelH = nph
    if (canvas2d.width !== npw) canvas2d.width = npw
    if (canvas2d.height !== nph) canvas2d.height = nph
    syncLogicalCanvasSize()
    if (ctx) {
      ctx.setTransform?.(nd, 0, 0, nd, 0, 0)
      ctx.textBaseline = 'middle'
    }
    if (changed) {
      glyphAtlas.setDpr?.(nd)
      markDirty()
    }
  }

  function syncTextures() {
    if (disposed || !enabled) return false
    if (dirty) {
      if (surfaceTexture) surfaceTexture.needsUpdate = true
      dirty = false
      uploads++
    } else {
      skippedUploads++
    }
    if (glyphAtlas.consumeDirty()) {
      atlasUploads++
    }
    return Boolean(surfaceTexture)
  }

  /**
   * Composite HUD layer onto the active framebuffer AFTER `lens-tsl.mjs` ACES tonemapping.
   * Zero per-frame allocations. Skips GPU texture re-upload when surface is clean.
   */
  function render(activeRenderer = renderer) {
    if (disposed || !enabled) {
      skippedRenders++
      return false
    }
    syncTextures()
    if (!useGpuPipeline || !activeRenderer || typeof activeRenderer.render !== 'function') {
      skippedRenders++
      return false
    }
    const prevAutoClear = activeRenderer.autoClear
    try {
      activeRenderer.autoClear = false
      activeRenderer.render(hudScene, hudCamera)
      renders++
      return true
    } finally {
      activeRenderer.autoClear = prevAutoClear
    }
  }

  function getStats() {
    return {
      width: viewW,
      height: viewH,
      dpr: safeDpr,
      pixelWidth: pixelW,
      pixelHeight: pixelH,
      dirty,
      dirtyVersion,
      quadCount,
      maxQuads: safeMaxQuads,
      uploads,
      skippedUploads,
      atlasUploads,
      renders,
      skippedRenders,
      active: Boolean(enabled && !disposed),
      hasGpuPipeline: useGpuPipeline,
      atlas: glyphAtlas.getStats()
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    enabled = false
    try { surfaceGeo?.dispose?.() } catch {}
    try { surfaceMat?.dispose?.() } catch {}
    try { surfaceTexture?.dispose?.() } catch {}
    try { quadGeo?.dispose?.() } catch {}
    try { quadMat?.dispose?.() } catch {}
    surfaceGeo = null
    surfaceMat = null
    surfaceTexture = null
    surfaceMesh = null
    quadGeo = null
    quadMat = null
    quadMesh = null
    hudScene = null
    hudCamera = null
    if (ownsAtlas) glyphAtlas.dispose?.()
  }

  return {
    canvas2d,
    ctx,
    atlas: glyphAtlas,
    markDirty,
    clearDirty,
    setActive,
    setQuads,
    resize,
    syncTextures,
    render,
    getStats,
    dispose,
    extractGlassRegions: (layout, w = viewW, h = viewH, out = null) => extractGlassRegions(layout, w, h, out),
    get width() { return viewW },
    get height() { return viewH },
    get dpr() { return safeDpr },
    get isDirty() { return dirty },
    get quadCount() { return quadCount },
    get active() { return Boolean(enabled && !disposed) },
    get hasGpuPipeline() { return useGpuPipeline },
    get quadBuffers() {
      return { rect: quadRectData, uv: quadUvData, color: quadColorData, rectAttr, uvAttr, colorAttr }
    },
    get surfaceTexture() { return surfaceTexture }
  }
}
