import { respawnDelay } from './sim-combat.mjs'
import { glass, hairBar, plate, type, fontStyle, blue, red } from './instruments.mjs'
import { glyph, weaponMark } from './weapon-readout.mjs'
import { normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'

const white = '#f5fdff'
const GLASS_FILL = 'rgba(8,22,36,0.72)'
const GLASS_RIM = 'rgba(154,228,255,0.28)'
const RULE = 'rgba(255,255,255,0.16)'
const TRACK = 'rgba(255,255,255,0.14)'
const MUTED = '#c3deec'
const resolveDebriefLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

export function debriefRect(w, h, report, touch = false) {
  const pad = 10
  const compact = Boolean(touch || w < 620 || h < 420)
  const slant = compact ? 5 : 7
  const wantW = report ? (compact ? 356 : 534) : (compact ? 188 : 220)
  const wantH = report ? (compact ? 98 : 78) : (compact ? 62 : 68)
  const bw = Math.max(120, Math.min(wantW, w - pad * 2 - slant))
  const bh = Math.max(48, Math.min(wantH, h - pad * 2))
  const x = Math.max(pad, Math.floor((w - bw - slant) / 2))
  const y = Math.max(pad, Math.min(h - bh - pad, Math.round(h * 0.64 - bh / 2)))
  return { x, y, w: bw, h: bh, compact, slant }
}

function pilotSignature(g, pilotName, bot, x, y, w, color, compact) {
  const size = compact ? 18 : 26
  const gap = compact ? 5 : 7
  const pw = compact ? 20 : 24
  const ph = compact ? 13 : 16
  const k = compact ? 3 : 4
  const budget = Math.max(0, w - (bot ? gap + pw + k : 0))
  const chars = [...pilotName].slice(0, 16)
  let text = chars.join('')
  g.font = fontStyle(size, true)
  const natural = g.measureText(text).width
  let drawnW = Math.min(natural, budget)
  if (budget < natural * 0.9) {
    let lo = 0
    let hi = chars.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      const mw = g.measureText(chars.slice(0, mid).join('') + '…').width
      if (mw <= budget) lo = mid
      else hi = mid - 1
    }
    text = chars.slice(0, lo).join('') + '…'
    drawnW = Math.min(g.measureText(text).width, budget)
  }
  if (text) type(g, text, x, y, size, color, 'left', budget, true)
  if (bot) {
    const px = x + (drawnW ? drawnW + gap : 0)
    plate(g, px, y - ph / 2, pw, ph, '#ffb4a2', k)
    type(g, 'AI', px + (pw + k) / 2, y, compact ? 9 : 10, '#0f1b33', 'center', pw - 2, false)
  }
}

function drawBar(g, x, y, w, frac) {
  hairBar(g, x, y, w, 4, frac, blue, TRACK, true)
}

export function drawDebrief(g, w, h, remaining, report, zh = false, touch = false) {
  const code = resolveDebriefLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const { x, y, w: bw, h: bh, compact } = debriefRect(w, h, report, touch)
  const sec = Math.max(0, Number.isFinite(remaining) ? remaining : 0)
  const frac = Math.min(1, sec / respawnDelay)
  const timer = (Math.ceil(sec * 10 - 1e-7) / 10).toFixed(1)
  const redeploy = tr('REDEPLOY', '重新出擊')

  g.save()
  glass(g, x, y, bw, bh, compact ? 14 : 18, GLASS_FILL, GLASS_RIM, true)
  if (g.fillRect) {
    g.fillStyle = report ? red : blue
    g.fillRect(x + 2, y + 12, 3, Math.max(12, bh - 24))
  }

  if (!report) {
    const cx = x + bw / 2
    type(g, redeploy, cx, y + 18, 12, blue, 'center', bw - 24, true)
    type(g, timer, cx, y + 41, compact ? 22 : 26, blue, 'center', bw - 24, true)
    drawBar(g, x + 16, y + bh - 10, bw - 32, frac)
    g.restore()
    return
  }

  const by = tr('ELIMINATED BY', '擊破者')
  const dmg = Number.isFinite(report.final) ? Math.max(0, Math.round(report.final)) : 0
  const hit = dmg ? `${tr('FINAL HIT', '最後一擊')}  ${dmg}` : ''
  const wpn = weaponMark(report.weapon, report.role, code)
  const pilot = report.name

  if (compact) {
    const sx = x + bw - 96
    const cx = sx + (x + bw - sx) / 2
    type(g, by, x + 14, y + 16, 11, '#ff897b', 'left', sx - x - 20, true)
    pilotSignature(g, pilot, report.bot, x + 14, y + 37, sx - x - 21, white, true)
    plate(g, sx, y + 10, 1.5, 36, RULE, 2)
    type(g, redeploy, cx, y + 16, 11, blue, 'center', 84, true)
    type(g, timer, cx, y + 37, 21, blue, 'center', 84, true)
    plate(g, x + 12, y + 54, bw - 22, 1, RULE, 0)
    glyph(g, wpn.icon, x + 22, y + 70, 19, white)
    type(g, wpn.name, x + 36, y + 70, 13, white, 'left', bw * 0.45, true)
    type(g, hit, x + bw - 12, y + 70, 12, MUTED, 'right', bw * 0.42, false)
    drawBar(g, x + 12, y + bh - 9, bw - 24, frac)
  } else {
    const s1 = x + Math.round(bw * 0.4)
    const s2 = x + bw - 128
    const cx = s2 + (x + bw - s2) / 2
    type(g, by, x + 18, y + 23, 12, '#ff897b', 'left', s1 - x - 28, true)
    pilotSignature(g, pilot, report.bot, x + 18, y + 51, s1 - x - 28, white, false)
    plate(g, s1, y + 14, 1.5, bh - 28, RULE, 3)
    glyph(g, wpn.icon, s1 + 22, y + 28, 24, white)
    type(g, wpn.name, s1 + 38, y + 28, 16, white, 'left', s2 - s1 - 48, true)
    type(g, hit, s1 + 14, y + 53, 13, MUTED, 'left', s2 - s1 - 24, false)
    plate(g, s2, y + 14, 1.5, bh - 28, RULE, 3)
    type(g, redeploy, cx, y + 19, 12, blue, 'center', 108, true)
    type(g, timer, cx, y + 44, 26, blue, 'center', 108, true)
    drawBar(g, cx - 46, y + bh - 12, 92, frac)
  }
  g.restore()
}
