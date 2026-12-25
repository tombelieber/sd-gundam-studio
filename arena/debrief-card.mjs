import { respawnDelay } from './sim-constants.mjs'
import { glass, hairBar, plate, type, fontStyle, blue, red, gold } from './instruments.mjs'
import { glyph, weaponMark } from './weapon-readout.mjs'
import { normalizeLocale, isZhLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'

const white = '#f5fdff'
const GLASS_FILL = 'rgba(8,22,36,0.78)'
const GLASS_RIM = 'rgba(255,120,108,0.34)'
const RULE = 'rgba(255,255,255,0.16)'
const TRACK = 'rgba(255,255,255,0.14)'
const MUTED = '#c3deec'
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const resolveDebriefLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

const ROLE_LABELS = [
  ['DUELIST', '強襲型'],
  ['VANGUARD', '重裝型'],
  ['STRATEGIST', '支援型']
]

const BEARING_LABELS = {
  FRONT: ['FRONT', '正面'],
  LEFT: ['LEFT', '左側'],
  RIGHT: ['RIGHT', '右側'],
  BEHIND: ['BEHIND', '背後'],
  ABOVE: ['ABOVE', '上方'],
  BELOW: ['BELOW', '下方']
}

export function formatBearingDistance(report, zh = false) {
  if (!report) return ''
  const code = resolveDebriefLang(zh)
  const dist = Number.isFinite(report.dist) && report.dist > 0 ? Math.round(report.dist) : null
  const dirPair = report.relBearing && BEARING_LABELS[report.relBearing]
  const dirLabel = dirPair ? translate(dirPair[0], dirPair[1], code) : ''
  if (dist !== null && dirLabel) {
    return isZhLocale(code) ? `${dirLabel} ${dist}m` : `${dist}m · ${dirLabel}`
  }
  if (dist !== null) return `${dist}m`
  return dirLabel
}

export function debriefRect(w, h, report, touch = false) {
  const pad = 10
  const compact = Boolean(touch || w < 620 || h < 420)
  const scale = compact ? 1 : clamp(Math.min(w / 1280, h / 740), 0.85, 1.55)
  const slant = compact ? 5 : Math.round(7 * scale)
  const hasAssists = Boolean(report?.contributors && report.contributors.length > 1)
  const wantW = report
    ? (compact ? 376 : Math.round(620 * scale))
    : (compact ? 188 : Math.round(236 * scale))
  const wantH = report
    ? (compact ? (hasAssists ? 132 : 108) : Math.round((hasAssists ? 136 : 106) * scale))
    : (compact ? 62 : Math.round(72 * scale))
  const bw = Math.max(120, Math.min(wantW, w - pad * 2 - slant))
  const bh = Math.max(48, Math.min(wantH, h - pad * 2))
  const x = Math.max(pad, Math.floor((w - bw - slant) / 2))
  const y = Math.max(pad, Math.min(h - bh - pad, Math.round(h * 0.65 - bh / 2)))
  return { x, y, w: bw, h: bh, compact, slant, scale }
}

function pilotSignature(g, pilotName, bot, x, y, w, color, compact) {
  const size = compact ? 17 : 24
  const gap = compact ? 5 : 7
  const pw = compact ? 20 : 24
  const ph = compact ? 13 : 16
  const k = compact ? 3 : 4
  const budget = Math.max(0, w - (bot ? gap + pw + k : 0))
  const chars = [...String(pilotName || 'Pilot')].slice(0, 16)
  let text = chars.join('')
  g.font = fontStyle(size, true)
  const natural = g.measureText ? g.measureText(text).width : text.length * size * 0.6
  let drawnW = Math.min(natural, budget)
  if (budget < natural * 0.9 && g.measureText) {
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

function drawEliminatedHeader(g, w, h, code, scale, deathAge, reduced) {
  if (h < 340) return
  const tr = (en, zhText) => translate(en, zhText, code)
  const label = tr('ELIMINATED', '擊墜')
  const cx = w / 2
  const headerH = Math.round(40 * scale)
  const headerW = Math.min(w - 28, Math.round(310 * scale))
  const y = Math.max(18, Math.round(h * 0.145))
  const pop = !reduced && deathAge >= 0 && deathAge < 0.25 ? (1 - deathAge / 0.25) * 10 : 0
  const x0 = cx - headerW / 2
  g.save()
  if (g.createLinearGradient) {
    const bg = g.createLinearGradient(x0, 0, x0 + headerW, 0)
    bg.addColorStop(0, 'rgba(64,10,16,0)')
    bg.addColorStop(0.22, 'rgba(72,12,18,0.74)')
    bg.addColorStop(0.78, 'rgba(72,12,18,0.74)')
    bg.addColorStop(1, 'rgba(64,10,16,0)')
    g.fillStyle = bg
    g.fillRect(x0, y - pop, headerW, headerH)
    const rim = g.createLinearGradient(x0, 0, x0 + headerW, 0)
    rim.addColorStop(0, 'rgba(255,86,74,0)')
    rim.addColorStop(0.3, 'rgba(255,98,85,0.92)')
    rim.addColorStop(0.7, 'rgba(255,98,85,0.92)')
    rim.addColorStop(1, 'rgba(255,86,74,0)')
    g.fillStyle = rim
    g.fillRect(x0, y - pop, headerW, 2)
    g.fillRect(x0, y - pop + headerH - 2, headerW, 2)
  }
  type(g, label, cx, y - pop + headerH / 2 + 1, Math.round(22 * scale), '#ff7d70', 'center', headerW - 24, true)
  g.restore()
}

export function drawDebrief(g, w, h, remaining, report, zh = false, touch = false, deathAge = -1, reduced = false) {
  const code = resolveDebriefLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const rect = debriefRect(w, h, report, touch)
  const { x, y, w: bw, h: bh, compact, scale } = rect
  const sec = Math.max(0, Number.isFinite(remaining) ? remaining : 0)
  const frac = Math.min(1, sec / respawnDelay)
  const timer = (Math.ceil(sec * 10 - 1e-7) / 10).toFixed(1)
  const redeploy = tr('REDEPLOY', '重新出擊')

  g.save()

  // Brief crimson death flash on newly killed frames.
  if (deathAge >= 0 && deathAge < 0.45 && g.createRadialGradient) {
    const u = 1 - deathAge / 0.45
    const flashAlpha = (reduced ? 0.16 : 0.34) * u * u
    const rad = Math.hypot(w, h) * 0.56
    const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.18, w / 2, h / 2, rad)
    grad.addColorStop(0, 'rgba(220,24,32,0)')
    grad.addColorStop(0.55, `rgba(220,24,32,${(flashAlpha * 0.45).toFixed(3)})`)
    grad.addColorStop(1, `rgba(235,28,36,${flashAlpha.toFixed(3)})`)
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
  }

  // Bold top-center crimson ELIMINATED / 擊墜 banner.
  drawEliminatedHeader(g, w, h, code, scale, deathAge, reduced)

  glass(g, x, y, bw, bh, compact ? 14 : Math.round(18 * scale), GLASS_FILL, report ? GLASS_RIM : 'rgba(154,228,255,0.28)', true)
  if (g.fillRect) {
    g.fillStyle = report ? red : blue
    g.fillRect(x + 2, y + 12, 3.5, Math.max(12, bh - 24))
  }

  if (!report) {
    const cx = x + bw / 2
    const s = compact ? 1 : scale
    g.translate(x, y)
    g.scale(s, s)
    const lw = bw / s, lh = bh / s
    type(g, redeploy, lw / 2, 20, 12, blue, 'center', lw - 24, true)
    type(g, timer, lw / 2, 44, compact ? 22 : 26, blue, 'center', lw - 24, true)
    drawBar(g, 16, lh - 10, lw - 32, frac)
    g.restore()
    return
  }

  const by = tr('ELIMINATED BY', '擊破者')
  const totalDmg = Number.isFinite(report.totalFromKiller) && report.totalFromKiller > 0
    ? Math.round(report.totalFromKiller)
    : (Number.isFinite(report.final) ? Math.max(0, Math.round(report.final)) : 0)
  const hits = Number.isFinite(report.hitsFromKiller) && report.hitsFromKiller > 0
    ? Math.round(report.hitsFromKiller)
    : (totalDmg > 0 ? 1 : 0)
  const dmgLine = totalDmg > 0
    ? (hits > 1
      ? (isZhLocale(code) ? `${totalDmg} 傷害 (${hits} 擊)` : `${totalDmg} DMG (${hits} HITS)`)
      : (isZhLocale(code) ? `${totalDmg} 傷害 (1 擊)` : `${totalDmg} DMG (1 HIT)`))
    : ''
  const wpn = weaponMark(report.weapon, report.role, code)
  const pilot = report.name
  const rolePair = ROLE_LABELS[report.role] || ROLE_LABELS[0]
  const roleLabel = translate(rolePair[0], rolePair[1], code)
  const whereText = formatBearingDistance(report, code)
  const critLabel = report.backCrit
    ? tr('BACK CRIT', '背後暴擊')
    : report.crit
      ? tr('CRIT', '暴擊')
      : ''
  const assists = Array.isArray(report.contributors)
    ? report.contributors.filter(c => c && c.id !== report.killerId).slice(0, 2)
    : []

  if (compact) {
    const sx = x + bw - 92
    const cx = sx + (x + bw - sx) / 2
    type(g, by, x + 14, y + 15, 10.5, '#ff897b', 'left', sx - x - 64, true)
    type(g, roleLabel, sx - 8, y + 15, 9.5, 'rgba(176,220,242,0.82)', 'right', 56)
    pilotSignature(g, pilot, report.bot, x + 14, y + 34, sx - x - 20, white, true)
    if (whereText) {
      const warnDir = report.relBearing === 'BEHIND' || report.relBearing === 'ABOVE'
      type(g, whereText, x + 14, y + 50, 10, warnDir ? '#ffb870' : '#9ee8ff', 'left', sx - x - 20, warnDir)
    }
    plate(g, sx, y + 10, 1.5, 44, RULE, 2)
    type(g, redeploy, cx, y + 16, 10.5, blue, 'center', 82, true)
    type(g, timer, cx, y + 38, 21, blue, 'center', 82, true)
    plate(g, x + 12, y + 60, bw - 22, 1, RULE, 0)
    glyph(g, wpn.icon, x + 22, y + 76, 18, white)
    type(g, wpn.name, x + 36, y + 76, 12.5, white, 'left', bw * 0.42, true)
    if (critLabel) {
      const badgeCol = report.backCrit ? gold : '#ff7b72'
      type(g, critLabel, x + bw - 12, y + 69, 9.5, badgeCol, 'right', 74, true)
      type(g, dmgLine, x + bw - 12, y + 83, 11, MUTED, 'right', bw * 0.44, false)
    } else {
      type(g, dmgLine, x + bw - 12, y + 76, 11.5, MUTED, 'right', bw * 0.44, false)
    }
    if (assists.length && bh >= 116) {
      plate(g, x + 12, y + 94, bw - 22, 1, RULE, 0)
      const assistSummary = assists.map(a => `${a.name} ${a.totalDmg}`).join('  ·  ')
      type(g, `${tr('ASSIST', '助攻')}: ${assistSummary}`, x + 14, y + 108, 10, 'rgba(202,226,242,0.82)', 'left', bw - 28)
    }
    drawBar(g, x + 12, y + bh - 9, bw - 24, frac)
  } else {
    // Draw in logical coordinates scaled proportionally by `scale`.
    g.translate(x, y)
    g.scale(scale, scale)
    const lw = bw / scale
    const lh = bh / scale
    const hasAssistRow = assists.length > 0 && lh >= 118
    const mainH = hasAssistRow ? lh - 30 : lh
    const s1 = Math.round(lw * 0.41)
    const s2 = lw - 124
    const cx = s2 + (lw - s2) / 2

    // Col 1: WHO + ROLE + FROM WHERE
    type(g, by, 18, 20, 11.5, '#ff897b', 'left', s1 - 88, true)
    glass(g, s1 - 74, 11, 62, 17, 8.5, 'rgba(93,232,255,0.14)', 'rgba(130,234,255,0.34)', false)
    type(g, roleLabel, s1 - 43, 20, 9.5, '#b8f2ff', 'center', 56, true)
    pilotSignature(g, pilot, report.bot, 18, 48, s1 - 28, white, false)
    if (whereText) {
      const warnDir = report.relBearing === 'BEHIND' || report.relBearing === 'ABOVE'
      glass(g, 18, 67, Math.min(s1 - 30, 146), 19, 9.5,
        warnDir ? 'rgba(255,112,72,0.22)' : 'rgba(93,232,255,0.14)',
        warnDir ? 'rgba(255,164,96,0.56)' : 'rgba(130,234,255,0.32)', false)
      type(g, whereText, 28, 77, 11, warnDir ? '#ffd092' : '#c6f3ff', 'left', Math.min(s1 - 46, 128), warnDir)
    }

    // Col 2: WHAT WEAPON + CRIT BADGE + MULTI-HIT DAMAGE BREAKDOWN
    plate(g, s1, 14, 1.5, mainH - 26, RULE, 3)
    glyph(g, wpn.icon, s1 + 24, 32, 25, white)
    type(g, wpn.name, s1 + 42, 32, 16, white, 'left', s2 - s1 - 52, true)
    if (critLabel) {
      const badgeW = isZhLocale(code) ? 62 : 76
      const isBack = Boolean(report.backCrit)
      glass(g, s1 + 16, 51, badgeW, 18, 9,
        isBack ? 'rgba(255,204,78,0.24)' : 'rgba(255,86,78,0.28)',
        isBack ? 'rgba(255,216,108,0.78)' : 'rgba(255,124,116,0.78)', false)
      type(g, critLabel, s1 + 16 + badgeW / 2, 60.5, 9.5, isBack ? '#ffe896' : '#ffb8b2', 'center', badgeW - 8, true)
      type(g, dmgLine, s1 + 24 + badgeW, 60.5, 13.5, white, 'left', s2 - s1 - badgeW - 32, true)
    } else {
      type(g, dmgLine, s1 + 18, 60.5, 14, white, 'left', s2 - s1 - 28, true)
    }
    if (report.final > 0 && totalDmg > report.final) {
      const subFinal = isZhLocale(code) ? `最後一擊 ${report.final}` : `FINAL HIT ${report.final}`
      type(g, subFinal, s1 + 18, 80, 11, MUTED, 'left', s2 - s1 - 28)
    }

    // Col 3: REDEPLOY TIMER
    plate(g, s2, 14, 1.5, mainH - 26, RULE, 3)
    type(g, redeploy, cx, 22, 12, blue, 'center', 108, true)
    type(g, timer, cx, 50, 28, blue, 'center', 108, true)
    drawBar(g, cx - 46, mainH - 16, 92, frac)

    // Bottom Contributor Strip when focus-fired by multiple attackers
    if (hasAssistRow) {
      const ay = mainH + 1
      plate(g, 16, ay, lw - 32, 1, RULE, 0)
      const label = tr('ALSO HIT BY', '同時受擊')
      type(g, label, 18, ay + 15, 10.5, 'rgba(186,214,232,0.78)', 'left', 84, true)
      let ax = 104
      for (const c of assists) {
        const cw = weaponMark(c.weapon, c.role, code)
        glyph(g, cw.icon, ax + 9, ay + 15, 15, '#d8f0ff')
        const txt = `${c.name}  ${c.totalDmg} (${c.hits})`
        type(g, txt, ax + 22, ay + 15.5, 11.5, '#e8f6ff', 'left', Math.max(90, (lw - 124) / assists.length - 26))
        ax += Math.max(150, (lw - 118) / assists.length)
      }
    }
  }
  g.restore()
}
