import {normalizeLocale} from './locale.mjs'

const HANDLE = '@tomtang3.ai'

/**
 * Resolve concise, strictly non-commercial creator attribution text
 * for gameplay screenshots and recordings across all 7 locales.
 * Uses public builder brand @tomtang3.ai only (never personal accounts).
 */
export function creatorAttributionText(lang, {compact = false} = {}) {
  if (compact) return HANDLE
  const code = typeof lang === 'string' ? (normalizeLocale(lang) || 'en') : (lang ? 'zh-HK' : 'en')
  if (code === 'zh-HK' || code === 'zh-TW') return `個人非商業作品 · ${HANDLE}`
  if (code === 'zh-CN') return `个人非商业作品 · ${HANDLE}`
  if (code === 'ja') return `非商用ファンデモ · ${HANDLE}`
  if (code === 'ko') return `비영리 팬 데모 · ${HANDLE}`
  if (code === 'th') return `เดโมแฟนเมดไม่แสวงหากำไร · ${HANDLE}`
  return `Fan Demo · ${HANDLE}`
}

/**
 * Compute bottom-rim watermark coordinates clear of touch weapon bars and desktop gauges.
 */
export function creatorWatermarkLayout(w, h, {touch = false, safeBottom = 0, keysBottom = 0} = {}) {
  const width = Math.max(1, Number(w) || 1)
  const height = Math.max(1, Number(h) || 1)
  const sb = Math.max(0, Number(safeBottom) || 0)
  const compact = width < 440
  const fontSize = width < 560 ? 9.5 : 10.5
  let y = height - Math.max(7, sb + 6)
  if (touch && Number.isFinite(keysBottom) && keysBottom > 0) {
    const belowKeys = keysBottom + 8
    y = Math.min(height - 5, Math.max(belowKeys, height - Math.max(6, sb * 0.45 + 5)))
  }
  return {
    x: width / 2,
    y: Math.max(fontSize, Math.min(height - 4, y)),
    fontSize,
    compact,
    maxWidth: Math.max(120, width - 24)
  }
}

/**
 * Draw a borderless, softly shadowed creator credit along the bottom rim of the HUD canvas.
 * Stays unobtrusive during flight/combat while making organic screenshots self-attributing.
 */
export function drawCreatorWatermark(g, w, h, lang, {touch = false, clean = false, safeBottom = 0, keysBottom = 0} = {}) {
  if (!g || !(w >= 240) || !(h >= 200)) return null
  const layout = creatorWatermarkLayout(w, h, {touch, safeBottom, keysBottom})
  const text = creatorAttributionText(lang, {compact: layout.compact})
  if (g.save) g.save()
  g.font = `700 ${layout.fontSize}px Drive, "PingFang HK", system-ui, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = clean ? 'rgba(226, 244, 255, 0.42)' : 'rgba(226, 244, 255, 0.58)'
  g.shadowColor = 'rgba(2, 10, 20, 0.78)'
  g.shadowBlur = 4
  g.shadowOffsetX = 0
  g.shadowOffsetY = 1
  g.fillText(text, layout.x, layout.y, layout.maxWidth)
  if (g.restore) g.restore()
  return {text, ...layout}
}
