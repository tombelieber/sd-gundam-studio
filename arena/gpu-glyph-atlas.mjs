import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'
import { getTslRuntime, isActiveWebGPU } from './renderer-backend.mjs'
import { normalizeLocale } from './locale.mjs'

export const DEFAULT_ATLAS_SIZE = 2048
export const DEFAULT_ATLAS_MAX_ENTRIES = 2048
export const DEFAULT_ATLAS_PADDING = 2

export const LOCALE_FONT_FALLBACK = Object.freeze({
  en: 'Drive, "PingFang HK", "Hiragino Sans", "Apple SD Gothic Neo", "Thonburi", "Noto Sans", system-ui, sans-serif',
  'zh-HK': 'Drive, "PingFang HK", "PingFang TC", "Hiragino Sans CNS", "Noto Sans CJK TC", "Microsoft JhengHei", system-ui, sans-serif',
  'zh-TW': 'Drive, "PingFang TC", "PingFang HK", "Noto Sans CJK TC", "Microsoft JhengHei", system-ui, sans-serif',
  'zh-CN': 'Drive, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif',
  ja: 'Drive, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Yu Gothic", "Noto Sans CJK JP", "Meiryo", system-ui, sans-serif',
  ko: 'Drive, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "NanumGothic", system-ui, sans-serif',
  th: 'Drive, "Thonburi", "Sukhumvit Set", "Leelawadee UI", "Noto Sans Thai", system-ui, sans-serif'
})

const FULL_FALLBACK_CHAIN =
  '"PingFang HK", "PingFang TC", "PingFang SC", "Hiragino Sans", "Yu Gothic UI", "Apple SD Gothic Neo", "Malgun Gothic", "Thonburi", "Leelawadee UI", "Noto Sans CJK HK", "Noto Sans CJK JP", "Noto Sans CJK KR", "Noto Sans Thai", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

const FONT_SIZE_RE = /(\d+(?:\.\d+)?)px/i
const WIDE_GLYPH_RE = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF\u{1F300}-\u{1FAFF}]/u
const THAI_COMBINING_RE = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/

/**
 * Append CJK / Thai / Emoji fallback fonts for crisp rendering across all 7 locales
 * (`en`, `zh-HK`, `zh-TW`, `zh-CN`, `ja`, `ko`, `th`).
 */
export function buildAtlasFont(font, locale = null) {
  const code = locale ? (normalizeLocale(locale) || 'en') : null
  const base = typeof font === 'string' && font.trim()
    ? font.trim()
    : `700 14px ${code ? LOCALE_FONT_FALLBACK[code] : LOCALE_FONT_FALLBACK.en}`
  if (base.includes('Noto Sans Thai') && base.includes('Hiragino Sans')) return base
  if (code && LOCALE_FONT_FALLBACK[code]) {
    const prefixMatch = base.match(/^((?:italic|oblique|normal|\d{3}|bold|bolder|lighter|\s)*\d+(?:\.\d+)?px(?:\s*\/\s*[\d.]+(?:px|em|%)?)?\s+)/i)
    if (prefixMatch) {
      return `${prefixMatch[1]}${LOCALE_FONT_FALLBACK[code]}, ${FULL_FALLBACK_CHAIN}`
    }
  }
  return `${base}, ${FULL_FALLBACK_CHAIN}`
}

function parseFontPx(font) {
  if (typeof font !== 'string') return 14
  const m = FONT_SIZE_RE.exec(font)
  const px = m ? Number(m[1]) : 14
  return Number.isFinite(px) && px > 0 ? px : 14
}

/**
 * Deterministic glyph width/height estimator used in headless Node environments
 * where Canvas2D `measureText` is absent.
 */
export function estimateGlyphMetrics(text, font) {
  const s = String(text ?? '')
  const px = parseFontPx(font)
  let units = 0
  for (const ch of s) {
    if (THAI_COMBINING_RE.test(ch)) continue
    if (WIDE_GLYPH_RE.test(ch)) units += 1.0
    else if (ch === ' ') units += 0.32
    else if (/[ilI1.,:;|!'`·]/.test(ch)) units += 0.36
    else if (/[mwMW]/.test(ch)) units += 0.88
    else units += 0.62
  }
  const width = Math.max(1, Math.ceil(units * px))
  const height = Math.max(1, Math.ceil(px * 1.35))
  return { width, height, px }
}

function createHeadlessStubContext() {
  const grad = { addColorStop() {} }
  return {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    roundRect() {},
    arc() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    drawImage() {},
    setLineDash() {},
    setTransform() {},
    fillText() {},
    strokeText() {},
    createLinearGradient() { return grad },
    createRadialGradient() { return grad },
    measureText(text) {
      return { width: estimateGlyphMetrics(text, this.font).width }
    }
  }
}

export function createBackingCanvas(width, height) {
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  if (typeof OffscreenCanvas === 'function') {
    const c = new OffscreenCanvas(w, h)
    if (typeof c.getContext === 'function') return c
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  const stubCtx = createHeadlessStubContext()
  const canvas = {
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    isHeadlessStub: true,
    getContext(type) {
      return type === '2d' ? stubCtx : null
    }
  }
  stubCtx.canvas = canvas
  return canvas
}

function makeCanvasTexture(canvas) {
  if (!canvas || !(canvas.width > 0) || !(canvas.height > 0)) return null
  const rt = isActiveWebGPU() ? getTslRuntime() : null
  const TexCtor = rt?.WebGPU?.CanvasTexture || CanvasTexture
  const tex = new TexCtor(canvas)
  tex.flipY = false
  tex.generateMipmaps = false
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.colorSpace = rt?.WebGPU?.NoColorSpace ?? ''
  tex.needsUpdate = true
  return tex
}

/**
 * Dynamic 2048x2048 LRU glyph & sprite atlas with deterministic shelf packing,
 * 7-locale CJK/Thai font fallbacks, and zero-DOM OffscreenCanvas/Worker support.
 */
export function createGlyphAtlas({
  size = DEFAULT_ATLAS_SIZE,
  dpr = 1,
  maxEntries = DEFAULT_ATLAS_MAX_ENTRIES,
  padding = DEFAULT_ATLAS_PADDING
} = {}) {
  const atlasSize = Math.max(64, Math.floor(Number(size) || DEFAULT_ATLAS_SIZE))
  const safeMaxEntries = Math.max(1, Math.floor(Number(maxEntries) || DEFAULT_ATLAS_MAX_ENTRIES))
  const pad = Math.max(0, Math.floor(Number(padding) || DEFAULT_ATLAS_PADDING))
  let safeDpr = Math.max(0.5, Math.min(3, Number.isFinite(dpr) ? dpr : 1))

  const canvas = createBackingCanvas(atlasSize, atlasSize)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
  }

  // JS Map preserves insertion order: front = LRU, back = MRU.
  const entries = new Map()
  const shelves = []
  let nextY = 0
  let tick = 0
  let hits = 0
  let misses = 0
  let evictions = 0
  let repacks = 0
  let dirty = false
  let cachedTexture = null
  let disposed = false

  function rasterize(entry) {
    if (!ctx) return
    ctx.clearRect(entry.x, entry.y, entry.w, entry.h)
    ctx.save()
    ctx.font = entry.font
    ctx.fillStyle = entry.color
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    if (safeDpr !== 1) {
      ctx.setTransform(safeDpr, 0, 0, safeDpr, entry.x + pad, entry.y + entry.h / 2)
      ctx.fillText(entry.text, 0, 0)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
    } else {
      ctx.fillText(entry.text, entry.x + pad, entry.y + entry.h / 2)
    }
    ctx.restore()
  }

  function tryShelfPack(pw, ph) {
    // First-fit existing shelf whose height matches without wasting excess vertical space.
    for (let i = 0; i < shelves.length; i++) {
      const s = shelves[i]
      if (s.height >= ph && s.height <= ph * 2 + 8 && s.cursorX + pw <= atlasSize) {
        const x = s.cursorX
        s.cursorX += pw
        return { x, y: s.y }
      }
    }
    // Allocate a new shelf row if vertical capacity remains.
    if (nextY + ph <= atlasSize && pw <= atlasSize) {
      const shelf = { y: nextY, height: ph, cursorX: pw }
      shelves.push(shelf)
      nextY += ph
      return { x: 0, y: shelf.y }
    }
    // Fallback: relax height waste limit across existing shelves before evicting.
    for (let i = 0; i < shelves.length; i++) {
      const s = shelves[i]
      if (s.height >= ph && s.cursorX + pw <= atlasSize) {
        const x = s.cursorX
        s.cursorX += pw
        return { x, y: s.y }
      }
    }
    return null
  }

  function repackSurviving() {
    shelves.length = 0
    nextY = 0
    repacks++
    if (ctx) {
      ctx.setTransform?.(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, atlasSize, atlasSize)
    }
    const surviving = Array.from(entries.values())
    entries.clear()
    for (let i = 0; i < surviving.length; i++) {
      const item = surviving[i]
      const slot = tryShelfPack(item.w, item.h)
      if (!slot) {
        evictions++
        continue
      }
      item.x = slot.x
      item.y = slot.y
      item.u0 = slot.x / atlasSize
      item.v0 = slot.y / atlasSize
      item.u1 = (slot.x + item.w) / atlasSize
      item.v1 = (slot.y + item.h) / atlasSize
      entries.set(item.key, item)
      rasterize(item)
    }
    dirty = true
  }

  function evictOldest() {
    const firstKey = entries.keys().next().value
    if (firstKey === undefined) return false
    entries.delete(firstKey)
    evictions++
    return true
  }

  function makeKey(text, resolvedFont, color) {
    return `${text}\u0000${resolvedFont}\u0000${color}\u0000${safeDpr}`
  }

  function measure(text, resolvedFont) {
    const est = estimateGlyphMetrics(text, resolvedFont)
    let logicalW = est.width
    if (ctx && typeof ctx.measureText === 'function' && !canvas.isHeadlessStub) {
      ctx.font = resolvedFont
      const m = ctx.measureText(text)
      if (m && Number.isFinite(m.width) && m.width > 0) logicalW = m.width
    }
    const logicalH = est.height
    const pw = Math.min(atlasSize, Math.max(1, Math.ceil(logicalW * safeDpr) + pad * 2))
    const ph = Math.min(atlasSize, Math.max(1, Math.ceil(logicalH * safeDpr) + pad * 2))
    return { logicalW, logicalH, pw, ph }
  }

  function getGlyph(text, font = '', color = '#f6fdff', locale = null) {
    if (disposed) return null
    const str = String(text ?? '')
    const resolvedFont = buildAtlasFont(font, locale)
    const fill = typeof color === 'string' && color ? color : '#f6fdff'
    const key = makeKey(str, resolvedFont, fill)

    const existing = entries.get(key)
    if (existing) {
      hits++
      existing.lastUsed = ++tick
      // Promote to MRU tail.
      entries.delete(key)
      entries.set(key, existing)
      return existing
    }

    misses++
    const { logicalW, logicalH, pw, ph } = measure(str, resolvedFont)

    while (entries.size >= safeMaxEntries) {
      if (!evictOldest()) break
    }

    let slot = tryShelfPack(pw, ph)
    if (!slot) {
      // Deterministic LRU eviction + shelf repack until the new glyph fits cleanly.
      while (!slot) {
        if (!evictOldest()) {
          repackSurviving()
          slot = tryShelfPack(pw, ph) || { x: 0, y: 0 }
          break
        }
        repackSurviving()
        slot = tryShelfPack(pw, ph)
      }
    }

    const entry = {
      key,
      text: str,
      font: resolvedFont,
      color: fill,
      x: slot.x,
      y: slot.y,
      w: pw,
      h: ph,
      logicalW,
      logicalH,
      u0: slot.x / atlasSize,
      v0: slot.y / atlasSize,
      u1: (slot.x + pw) / atlasSize,
      v1: (slot.y + ph) / atlasSize,
      lastUsed: ++tick
    }
    entries.set(key, entry)
    rasterize(entry)
    dirty = true
    return entry
  }

  function hasGlyph(text, font = '', color = '#f6fdff', locale = null) {
    const str = String(text ?? '')
    const resolvedFont = buildAtlasFont(font, locale)
    const fill = typeof color === 'string' && color ? color : '#f6fdff'
    return entries.has(makeKey(str, resolvedFont, fill))
  }

  function consumeDirty() {
    if (!dirty) return false
    dirty = false
    if (cachedTexture) cachedTexture.needsUpdate = true
    return true
  }

  function setDpr(nextDpr) {
    const clamped = Math.max(0.5, Math.min(3, Number.isFinite(nextDpr) ? nextDpr : 1))
    if (Math.abs(clamped - safeDpr) < 0.01) return
    safeDpr = clamped
    clear()
  }

  function clear() {
    entries.clear()
    shelves.length = 0
    nextY = 0
    if (ctx) {
      ctx.setTransform?.(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, atlasSize, atlasSize)
    }
    dirty = true
  }

  function getStats() {
    return {
      size: atlasSize,
      dpr: safeDpr,
      maxEntries: safeMaxEntries,
      entryCount: entries.size,
      shelfCount: shelves.length,
      usedHeight: nextY,
      hits,
      misses,
      evictions,
      repacks,
      dirty,
      fillRatio: atlasSize > 0 ? Math.min(1, nextY / atlasSize) : 0
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    entries.clear()
    shelves.length = 0
    if (cachedTexture) {
      try { cachedTexture.dispose?.() } catch {}
      cachedTexture = null
    }
  }

  return {
    getGlyph,
    hasGlyph,
    getStats,
    consumeDirty,
    setDpr,
    clear,
    dispose,
    get canvas() { return canvas },
    get size() { return atlasSize },
    get dpr() { return safeDpr },
    get texture() {
      if (disposed) return null
      if (!cachedTexture) {
        cachedTexture = makeCanvasTexture(canvas)
        dirty = false
      }
      return cachedTexture
    }
  }
}
