export const MAX_GLASS_REGIONS = 16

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
