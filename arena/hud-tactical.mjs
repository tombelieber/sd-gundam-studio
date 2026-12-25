import {glass, traceRoundRect, type, blue, red, gold} from './instruments.mjs'
import {glyph, weaponMark} from './weapon-readout.mjs'
import {buildMiniRoster} from './room-roster.mjs'
import {pingColor} from './country-flag.mjs'
import {translate} from './locale-translate.mjs'
import {normalizeLocale} from './locale.mjs'
import { SHIELD_BREAK_COOLDOWN } from './sim-constants.mjs'
import {isValidPlayableUnit, resolveUnitChassis} from './unit-kit-resolver.mjs'

const UNIT_BADGES = ['SF', 'DES', 'IJ', 'LEG']
function unitShortTag(uid) {
  return isValidPlayableUnit(uid) ? (resolveUnitChassis(uid)?.shortTag || UNIT_BADGES[uid] || 'SF') : 'SF'
}

const resolveHudLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

const white = '#f6fdff'
const emerald = '#5ef2a6'
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// 100% Overwatch-style 8-slice Communication & Action Wheel catalog (12:00 clockwise).
// Kept DOM/CSS-free here so HUD Canvas, Room Chat, and Comm Wheel share one source of truth.
export const COMM_ITEMS = Object.freeze([
  Object.freeze({
    id: 'hello',
    icon: '👋',
    angleDeg: 0,
    en: 'Hello',
    zh: '打招呼',
    chatEn: 'Hello!',
    chatZh: '哈囉！',
    bubbleEn: 'Hello!',
    bubbleZh: '哈囉！',
    tone: 'cyan',
    has3dPose: true
  }),
  Object.freeze({
    id: 'thanks',
    icon: '🙏',
    angleDeg: 45,
    en: 'Thanks',
    zh: '多謝',
    chatEn: 'Thanks!',
    chatZh: '多謝！',
    bubbleEn: 'Thanks!',
    bubbleZh: '多謝！',
    tone: 'cyan',
    has3dPose: true
  }),
  Object.freeze({
    id: 'understood',
    icon: '🫡',
    angleDeg: 90,
    en: 'Understood',
    zh: '收到',
    chatEn: 'Understood.',
    chatZh: '收到！',
    bubbleEn: 'Understood',
    bubbleZh: '收到！',
    tone: 'cyan',
    has3dPose: true
  }),
  Object.freeze({
    id: 'group',
    icon: '🤝',
    angleDeg: 135,
    en: 'Group Up',
    zh: '集合',
    chatEn: 'Group up with me!',
    chatZh: '跟我集合！',
    bubbleEn: 'Group Up!',
    bubbleZh: '集合！',
    tone: 'cyan',
    has3dPose: true
  }),
  Object.freeze({
    id: 'heal',
    icon: '💚',
    angleDeg: 180,
    en: 'Need Healing',
    zh: '需要治療',
    chatEn: 'I need healing!',
    chatZh: '我需要治療！',
    bubbleEn: 'Need Healing!',
    bubbleZh: '需要治療！',
    tone: 'emerald',
    has3dPose: false
  }),
  Object.freeze({
    id: 'ult',
    icon: '⚡',
    angleDeg: 225,
    en: 'Ultimate Status',
    zh: '大絕進度',
    chatEn: 'Ultimate status',
    chatZh: '大絕進度',
    bubbleEn: 'Ult',
    bubbleZh: '大絕',
    tone: 'gold',
    has3dPose: false
  }),
  Object.freeze({
    id: 'gg',
    icon: '🔥',
    angleDeg: 270,
    en: 'Good Game',
    zh: '打得好',
    chatEn: 'Good game!',
    chatZh: '打得好！',
    bubbleEn: 'Good Game!',
    bubbleZh: '打得好！',
    tone: 'gold',
    has3dPose: true
  }),
  Object.freeze({
    id: 'salute',
    icon: '✨',
    angleDeg: 315,
    en: 'Salute',
    zh: '敬禮動作',
    chatEn: 'Pilot salute!',
    chatZh: '機師敬禮！',
    bubbleEn: 'Salute!',
    bubbleZh: '敬禮！',
    tone: 'gold',
    has3dPose: true
  })
])

export const COMM_BY_ID = Object.freeze(
  Object.fromEntries(COMM_ITEMS.map(item => [item.id, item]))
)

export function getCommItem(emoteId) {
  if (typeof emoteId !== 'string') return null
  return Object.hasOwn(COMM_BY_ID, emoteId) ? COMM_BY_ID[emoteId] : null
}

/**
 * Resolve a cursor vector (dx, dy) from the wheel center into an 8-wedge index (0..7)
 * starting at 12:00 clockwise, or -1 if inside the center cancel deadzone.
 */
export function selectCommSlice(dx, dy, deadzone = 26) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return -1
  const dist = Math.hypot(dx, dy)
  if (dist < deadzone) return -1
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
  return Math.floor(((deg + 22.5) % 360) / 45)
}

function clampUltPct(ultPct) {
  if (!Number.isFinite(ultPct)) return 0
  return Math.max(0, Math.min(100, Math.round(ultPct)))
}

export function formatCommChatLine(emoteId, {lang = 'en', ultPct} = {}) {
  const item = getCommItem(emoteId)
  if (!item) return ''
  const code = resolveHudLang(lang)
  if (item.id === 'ult') {
    const pct = clampUltPct(ultPct)
    if (pct >= 100) {
      if (code === 'ja') return `${item.icon} フルバースト準備完了！(100%)`
      if (code === 'ko') return `${item.icon} 풀 버스트 준비 완료! (100%)`
      if (code === 'th') return `${item.icon} ฟูลเบิร์สต์พร้อมแล้ว! (100%)`
      return `${item.icon} ${translate('Ultimate is ready! (100%)', '大絕（全彈發射）已就緒！(100%)', code)}`
    }
    if (code === 'ja') return `${item.icon} 必殺ゲージ充電中 (${pct}%)`
    if (code === 'ko') return `${item.icon} 궁극기 충전 중 (${pct}%)`
    if (code === 'th') return `${item.icon} กำลังชาร์จอัลติ (${pct}%)`
    return `${item.icon} ${translate(`Ultimate charging (${pct}%)`, `大絕充能中 (${pct}%)`, code)}`
  }
  return `${item.icon} ${translate(item.chatEn, item.chatZh, code)}`
}

export function formatCommBubble(emoteId, {lang = 'en', ultPct} = {}) {
  const item = getCommItem(emoteId)
  if (!item) return ''
  const code = resolveHudLang(lang)
  if (item.id === 'ult') {
    const pct = clampUltPct(ultPct)
    if (pct >= 100) {
      if (code === 'ja') return `${item.icon} 必殺 100%!`
      if (code === 'ko') return `${item.icon} 궁극기 100%!`
      if (code === 'th') return `${item.icon} อัลติ 100%!`
      return `${item.icon} ${translate('ULT 100%!', '大絕就緒 100%', code)}`
    }
    if (code === 'ja') return `${item.icon} 必殺 ${pct}%`
    if (code === 'ko') return `${item.icon} 궁극기 ${pct}%`
    if (code === 'th') return `${item.icon} อัลติ ${pct}%`
    return `${item.icon} ${translate(`ULT ${pct}%`, `大絕 ${pct}%`, code)}`
  }
  return `${item.icon} ${translate(item.bubbleEn, item.bubbleZh, code)}`
}

function drawEmoji(g, emoji, x, y, size, align = 'left') {
  if (!emoji) return
  g.textAlign = align
  g.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
  g.fillStyle = white
  g.fillText(emoji, x, y)
}

export function headingDegrees(yaw) {
  if (!Number.isFinite(yaw)) return 0
  return ((Math.round((yaw * 180) / Math.PI) % 360) + 360) % 360
}

export function compassBearing(from, to) {
  if (!from || !to) return null
  const dx = to.x - from.x
  const dz = to.z - from.z
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4)) return null
  return ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360
}

export function compassCardinals(zh = false) {
  const code = resolveHudLang(zh)
  if (code === 'zh-HK' || code === 'zh-TW') return ['北', '東北', '東', '東南', '南', '西南', '西', '西北']
  if (code === 'zh-CN') return ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
  if (code === 'ja') return ['北', '北東', '東', '南東', '南', '南西', '西', '北西']
  if (code === 'ko') return ['북', '북동', '동', '남동', '남', '남서', '서', '북서']
  if (code === 'th') return ['น', 'ตน.', 'ตอ.', 'ตต.', 'ต', 'ตต.', 'ต', 'ตต.']
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
}

function wrapDeltaDeg(deg) {
  let d = ((deg + 540) % 360) - 180
  if (d < -180) d += 360
  return d
}

// Box-free floating heading compass tape (PUBG / Fortnite / Overwatch 2 style).
export function drawCompass(g, cx, top, width, yaw, zh = false, stop = null, me = null, scale = 1) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const lw = width / s
  if (!(lw >= 190)) return null
  const h = 28
  const x0 = -lw / 2
  const degPerPx = 110 / lw
  const heading = ((yaw * 180) / Math.PI % 360 + 360) % 360
  const degInt = headingDegrees(yaw)
  const labels = compassCardinals(zh)

  g.save()
  g.translate(cx, top)
  if (s !== 1) g.scale(s, s)
  g.save()
  g.beginPath()
  g.rect(x0 + 8, 0, lw - 16, h)
  g.clip()

  const startTick = Math.floor((heading - 60) / 15) * 15
  const endTick = Math.ceil((heading + 60) / 15) * 15
  for (let deg = startTick; deg <= endTick; deg += 15) {
    const delta = wrapDeltaDeg(deg - heading)
    const tx = delta / degPerPx
    if (tx < x0 + 6 || tx > x0 + lw - 6) continue
    const norm = ((deg % 360) + 360) % 360
    const fade = clamp(1 - Math.abs(delta) / 56, 0, 1)
    const cardinal = norm % 45 === 0
    const major = norm % 90 === 0
    g.globalAlpha = fade * (cardinal ? 1 : 0.62)
    g.fillStyle = major ? blue : 'rgba(240,250,255,0.88)'
    g.fillRect(tx - (cardinal ? 1 : 0.5), cardinal ? 2 : 5, cardinal ? 2 : 1, cardinal ? 6 : 4)
    if (cardinal && Math.abs(delta) > 10) {
      type(g, labels[norm / 45], tx, 19, major ? 12 : 11, major ? blue : white, 'center', 28)
    }
  }

  const targetBearing = compassBearing(me, stop)
  if (targetBearing !== null) {
    const rel = wrapDeltaDeg(targetBearing - heading)
    const bx = clamp(rel / degPerPx, x0 + 18, x0 + lw - 18)
    g.globalAlpha = 1
    g.fillStyle = gold
    g.beginPath()
    g.moveTo(bx, 1)
    g.lineTo(bx + 5, 6)
    g.lineTo(bx, 11)
    g.lineTo(bx - 5, 6)
    g.closePath()
    g.fill()
  }
  g.restore()

  // Center frosted Liquid Glass heading pill + cyan caret.
  glass(g, -23, 3, 46, 19, 9.5)
  type(g, String(degInt).padStart(3, '0') + '°', 0, 13, 12, white, 'center', 40, true)
  g.fillStyle = blue
  g.beginPath()
  g.moveTo(0, h + 1)
  g.lineTo(-3.5, h - 4)
  g.lineTo(3.5, h - 4)
  g.closePath()
  g.fill()
  g.restore()
  return {left: cx - width / 2, top, right: cx + width / 2, bottom: top + (h + 2) * s}
}

// Single unified iOS 26 Liquid Glass capsule grouping ESC Menu + TAB Room + M Map.
export function drawTopControls(g, x, y, opts, state, zh = false, compact = false, scale = 1) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const code = resolveHudLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const modePill = state.flight
    ? state.pvp
      ? {tag: compact ? '⚔ PVP' : tr('⚔ PVP FREE FLIGHT', '⚔ PVP 混戰'), fg: '#ffbe82', bg: 'rgba(255,98,64,0.28)', rim: 'rgba(255,148,96,0.58)'}
      : opts.online
        ? {tag: compact ? tr('🕊 PEACEFUL', '🕊 純和平') : tr('🕊 PEACEFUL ONLY', '🕊 遊覽飛行 · 純和平'), fg: '#9cf6ff', bg: 'rgba(64,218,255,0.20)', rim: 'rgba(110,236,255,0.52)'}
        : {tag: compact ? tr('🕊 SOLO', '🕊 單人') : tr('🕊 SOLO FLIGHT', '🕊 單人遊覽'), fg: '#c8ecff', bg: 'rgba(110,210,255,0.16)', rim: 'rgba(150,224,255,0.36)'}
    : null
  const items = [['ESC', tr('MENU', '選單')]]
  if (opts.online) {
    const pilots = state.flight
      ? (state.activeCount ?? state.players.filter(p => p && !p.vacant).length)
      : state.players.filter(p => p && !p.vacant && !p.bot).length
    const cap = opts.worldCap ?? state.players.length
    const roomWord = tr('ROOM', '房間')
    items.push([
      'TAB',
      state.flight ? `${roomWord} ${pilots}/${cap}` : roomWord
    ])
  }
  if (state.flight && state.airspace) {
    items.push(['M', tr('MAP', '地圖')])
  }
  items.push(['V', opts.cockpit ? tr('3P VIEW', '切第三身') : tr('1P VIEW', '切第一身')])
  if (opts.cockpit) {
    items.push(['Z', tr('FRAME', '機艙框')])
  }

  g.save()
  g.translate(x, y)
  if (s !== 1) g.scale(s, s)
  const h = 28
  let modeW = 0
  if (modePill) {
    g.font = '800 11px Drive, "PingFang HK", sans-serif'
    modeW = Math.ceil(g.measureText(modePill.tag).width) + 18
    glass(g, 0, 0, modeW, h, h / 2, modePill.bg, modePill.rim, true)
    type(g, modePill.tag, modeW / 2, 14.5, 11, modePill.fg, 'center', modeW - 10)
  }
  const gap = modePill ? 8 : 0
  const ctrlX = modeW + gap
  const measured = items.map(([key, label]) => {
    g.font = '700 10px Drive, "PingFang HK", sans-serif'
    const kw = Math.ceil(g.measureText(key).width) + 9
    g.font = '700 12px Drive, "PingFang HK", sans-serif'
    const lw = Math.ceil(g.measureText(label).width) + 8
    return {key, label, kw, lw, total: kw + lw + 6}
  })
  const sepW = 11
  const ctrlW = 12 + measured.reduce((s0, m) => s0 + m.total, 0) + sepW * (measured.length - 1)
  glass(g, ctrlX, 0, ctrlW, h, h / 2)

  let cur = ctrlX + 8
  for (let i = 0; i < measured.length; i++) {
    const m = measured[i]
    if (i > 0) {
      g.fillStyle = 'rgba(255,255,255,0.2)'
      g.fillRect(cur + 1, 8, 1, h - 16)
      cur += sepW
    }
    const isViewActive = m.key === 'V' && opts.cockpit
    glass(g, cur, 6, m.kw, 16, 5, isViewActive ? 'rgba(95,240,255,0.24)' : 'rgba(255,255,255,0.12)', isViewActive ? 'rgba(110,236,255,0.68)' : 'rgba(255,255,255,0.2)', false)
    type(g, m.key, cur + m.kw / 2, 14.5, 10, isViewActive ? '#e9fbff' : blue, 'center', m.kw - 2)
    type(g, m.label, cur + m.kw + 5, 14.5, 12, white, 'left', m.lw)
    cur += m.total
  }
  g.restore()
  return {width: (modeW + gap + ctrlW) * s, height: h * s}
}

export function drawActionChips(g, x, y, opts, state, zh = false) {
  return drawTopControls(g, x, y, opts, state, zh).height
}

export function killFeedColors(item, me, pvp = false) {
  const killerMe = item.killerId === me?.id
  const victimMe = item.victimId === me?.id
  if (pvp) {
    return {
      killerColor: killerMe ? blue : '#eef7fd',
      victimColor: victimMe ? red : '#ff998e',
      accent: killerMe ? blue : victimMe ? red : null
    }
  }
  const allyKill = item.team === me?.team
  return {
    killerColor: allyKill ? blue : red,
    victimColor: allyKill ? red : blue,
    accent: killerMe ? blue : victimMe ? red : null
  }
}

function clipFeedName(g, raw, maxW) {
  const s = String(raw || '')
  if (!g.measureText || g.measureText(s).width <= maxW) return s
  const chars = [...s]
  while (chars.length > 1 && g.measureText(chars.join('') + '…').width > maxW) chars.pop()
  return chars.join('') + '…'
}

// Floating borderless kill feed (Overwatch 2 / Marvel Rivals style); own events get a soft glass highlight + YOU tag.
export function drawKillFeed(g, feed, pad, feedY, me, state, t, zh = false, opts = {}) {
  if (!feed.length) return
  const code = resolveHudLang(zh)
  const compact = Boolean(opts?.compact)
  const s = Number.isFinite(opts?.scale) && opts.scale > 0 ? opts.scale : 1
  const maxRows = Number.isInteger(opts?.maxRows) ? opts.maxRows : (compact ? 2 : 4)
  const rowH = compact ? 22 : 24
  const rowGap = compact ? 24 : 26
  const w = Number.isFinite(opts?.maxWidth) ? opts.maxWidth : (compact ? 216 : 252)
  const youText = translate('YOU', '你', code)
  g.save()
  if (s !== 1) {
    g.translate(pad, feedY)
    g.scale(s, s)
  }
  const baseX = s !== 1 ? 0 : pad
  const baseY = s !== 1 ? 0 : feedY
  const rows = feed.slice(0, maxRows)
  for (const [i, item] of rows.entries()) {
    const elapsed = t - item.t
    const y = baseY + i * rowGap
    const {killerColor, victimColor, accent} = killFeedColors(item, me, !!state.pvp)
    const killerMe = item.killerId === me?.id
    const victimMe = item.victimId === me?.id
    g.globalAlpha = clamp((4.5 - elapsed) * 3, 0, 1)
    if (accent) {
      const tint = accent === blue ? 'rgba(93,232,255,0.18)' : 'rgba(255,98,85,0.20)'
      glass(g, baseX, y, w, rowH, rowH / 2, tint, accent === blue ? 'rgba(140,240,255,0.38)' : 'rgba(255,130,120,0.38)', false)
      traceRoundRect(g, baseX + 3, y + 4, 2.5, rowH - 8, 1.25)
      g.fillStyle = accent
      g.fill()
    } else {
      const fade = g.createLinearGradient(baseX, 0, baseX + w, 0)
      fade.addColorStop(0, 'rgba(6,18,30,0.40)')
      fade.addColorStop(0.78, 'rgba(6,18,30,0.18)')
      fade.addColorStop(1, 'rgba(6,18,30,0)')
      traceRoundRect(g, baseX, y, w, rowH, rowH / 2)
      g.fillStyle = fade
      g.fill()
    }
    const fontSize = compact ? 11.5 : 13
    const iconX = baseX + Math.round(w * 0.5)
    const kUnit = Number.isInteger(item.killerUnit) ? item.killerUnit : (state?.players?.[item.killerId]?.unit ?? 0)
    const vUnit = Number.isInteger(item.victimUnit) ? item.victimUnit : (state?.players?.[item.victimId]?.unit ?? 0)
    const showBadges = Boolean(opts?.showUnitBadges || kUnit > 0 || vUnit > 0)
    const badgeGap = showBadges ? (compact ? 22 : 26) : 0
    const nameBudget = Math.max(36, Math.round(w * 0.5) - 24 - badgeGap)
    g.font = `700 ${fontSize}px Drive, "PingFang HK", sans-serif`
    const kLabel = killerMe ? `${youText}` : clipFeedName(g, item.name, nameBudget)
    const vLabel = victimMe ? `${youText}` : clipFeedName(g, item.target, nameBudget)
    if (showBadges) {
      const kTag = unitShortTag(kUnit)
      const vTag = unitShortTag(vUnit)
      const bW = compact ? 20 : 23
      const bH = compact ? 13 : 14
      const by = y + (rowH - bH) / 2
      glass(g, iconX - 18 - bW, by, bW, bH, 4, kUnit === 1 ? 'rgba(255,112,86,0.22)' : kUnit === 2 ? 'rgba(244,98,154,0.22)' : 'rgba(70,196,255,0.20)', 'rgba(255,255,255,0.28)', false)
      type(g, kTag, iconX - 18 - bW / 2, y + rowH / 2 + 0.5, compact ? 8 : 8.5, '#eef9ff', 'center', bW - 2, true)
      glass(g, iconX + 18, by, bW, bH, 4, vUnit === 1 ? 'rgba(255,112,86,0.22)' : vUnit === 2 ? 'rgba(244,98,154,0.22)' : 'rgba(70,196,255,0.20)', 'rgba(255,255,255,0.28)', false)
      type(g, vTag, iconX + 18 + bW / 2, y + rowH / 2 + 0.5, compact ? 8 : 8.5, '#eef9ff', 'center', bW - 2, true)
    }
    type(g, kLabel, iconX - 18 - badgeGap, y + rowH / 2 + 0.5, fontSize, killerColor, 'right', nameBudget, killerMe)
    const mark = weaponMark(item.weapon || 2, item.killerRole ?? 0, code, kUnit, item.killerForm ?? 0, item.killerSlot ?? 1, item.killerAltMask ?? 0)
    glyph(g, mark.icon, iconX, y + rowH / 2, compact ? 18 : 21, accent || '#e6f4fc')
    type(g, vLabel, iconX + 18 + badgeGap, y + rowH / 2 + 0.5, fontSize, victimColor, 'left', nameBudget, victimMe)
  }
  g.restore()
}

export const DAMAGE_FLASH_DURATION = 0.38

export function damageFlashAlpha(flash, t, reduced = false) {
  if (!flash || !Number.isFinite(flash.at)) return 0
  const age = t - flash.at
  if (age < 0 || age >= DAMAGE_FLASH_DURATION) return 0
  const u = 1 - age / DAMAGE_FLASH_DURATION
  const decay = u * u
  const strength = clamp(Number.isFinite(flash.strength) ? flash.strength : 0.5, 0.14, 1)
  const peak = flash.kind === 'shieldBreak'
    ? 0.44
    : flash.kind === 'crit'
      ? 0.42
      : flash.kind === 'blocked'
        ? 0.28
        : 0.36
  return Math.min(0.48, peak * strength * decay * (reduced ? 0.65 : 1))
}

/**
 * Instant full-screen visceral hit-flash vignette that fires at ANY HP (not just <=25%),
 * scaled by damage severity: sharp crimson (hull), deeper crimson pulse (crit/backCrit),
 * crisp cyan (blocked), and electric shatter edge (shieldBreak). Decays over 0.38s.
 */
export function drawDamageFlash(g, w, h, flash, t, reduced = false) {
  const alpha = damageFlashAlpha(flash, t, reduced)
  if (!(alpha > 0.004) || !g.createRadialGradient) return false
  const kind = flash.kind || 'hull'
  const r = Math.hypot(w, h) * 0.56
  const inner = kind === 'crit' || kind === 'shieldBreak' ? Math.min(w, h) * 0.22 : Math.min(w, h) * 0.28
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, r)
  if (kind === 'blocked') {
    grad.addColorStop(0, 'rgba(82,232,255,0)')
    grad.addColorStop(0.58, 'rgba(82,232,255,0)')
    grad.addColorStop(0.86, `rgba(93,232,255,${(alpha * 0.52).toFixed(3)})`)
    grad.addColorStop(1, `rgba(116,245,255,${alpha.toFixed(3)})`)
  } else if (kind === 'shieldBreak') {
    grad.addColorStop(0, 'rgba(93,232,255,0)')
    grad.addColorStop(0.50, 'rgba(93,232,255,0)')
    grad.addColorStop(0.80, `rgba(93,232,255,${(alpha * 0.58).toFixed(3)})`)
    grad.addColorStop(1, `rgba(255,58,64,${alpha.toFixed(3)})`)
  } else if (kind === 'crit') {
    grad.addColorStop(0, 'rgba(220,16,32,0)')
    grad.addColorStop(0.46, 'rgba(220,16,32,0)')
    grad.addColorStop(0.78, `rgba(235,24,40,${(alpha * 0.56).toFixed(3)})`)
    grad.addColorStop(1, `rgba(255,22,44,${alpha.toFixed(3)})`)
  } else {
    grad.addColorStop(0, 'rgba(228,32,40,0)')
    grad.addColorStop(0.54, 'rgba(228,32,40,0)')
    grad.addColorStop(0.84, `rgba(232,34,42,${(alpha * 0.48).toFixed(3)})`)
    grad.addColorStop(1, `rgba(242,38,46,${alpha.toFixed(3)})`)
  }
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)

  // Electric corner fracture lines on shield shatter (zero shadowBlur).
  if (kind === 'shieldBreak' && !reduced && g.beginPath && g.stroke) {
    const edgeA = Math.min(0.85, alpha * 1.9)
    const span = Math.min(w, h) * 0.14
    g.strokeStyle = `rgba(140,248,255,${edgeA.toFixed(3)})`
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(0, span); g.lineTo(span * 0.48, span * 0.52); g.lineTo(span, 0)
    g.moveTo(w, span); g.lineTo(w - span * 0.48, span * 0.52); g.lineTo(w - span, 0)
    g.moveTo(0, h - span); g.lineTo(span * 0.48, h - span * 0.52); g.lineTo(span, h)
    g.moveTo(w, h - span); g.lineTo(w - span * 0.48, h - span * 0.52); g.lineTo(w - span, h)
    g.stroke()
  }
  g.restore()
  return true
}

export function lowHpAlpha(hp, maxHp, t, reduced = false) {
  if (!(hp > 0) || !(maxHp > 0)) return 0
  const frac = hp / maxHp
  if (frac > 0.25) return 0
  const severity = (0.25 - frac) / 0.25
  const pulse = reduced ? 0.78 : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * 5.2))
  return Math.min(0.26, (0.09 + 0.17 * severity) * pulse)
}

export function drawLowHpVignette(g, w, h, hp, maxHp, t, reduced = false) {
  const alpha = lowHpAlpha(hp, maxHp, t, reduced)
  if (!(alpha > 0.004)) return
  const r = Math.hypot(w, h) * 0.56
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, r)
  grad.addColorStop(0, 'rgba(218,28,36,0)')
  grad.addColorStop(0.54, 'rgba(218,28,36,0)')
  grad.addColorStop(1, `rgba(218,28,36,${alpha.toFixed(3)})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.restore()
}

// Luminous horizontal light-sweep callout (zero heavy dark trapezoid).
export function drawUltCallout(g, w, h, age, zh = false, reduced = false) {
  if (age < 0 || age >= 2.6) return
  const fadeIn = reduced ? 1 : clamp(0.55 + age / 0.2, 0, 1)
  const fadeOut = clamp((2.6 - age) / 0.45, 0, 1)
  const alpha = Math.min(fadeIn, fadeOut)
  if (alpha <= 0.01) return
  const slide = reduced ? 0 : (1 - fadeIn) * 8
  const code = resolveHudLang(zh)
  const label = translate('FULL BURST READY  ·  [Q]', '全彈齊射就緒  ·  [Q]', code)
  g.font = 'italic 900 15px Drive, "PingFang HK", sans-serif'
  const textW = Math.min(w - 84, g.measureText ? g.measureText(label).width : label.length * 9)
  const bw = Math.min(w - 24, Math.max(248, Math.ceil(textW) + 74))
  const bh = 36
  const cx = w / 2
  const y = Math.round(h * 0.22 - bh / 2 - slide)
  const x0 = cx - bw / 2
  g.save()
  g.globalAlpha = alpha
  const sweep = g.createLinearGradient(x0, 0, x0 + bw, 0)
  sweep.addColorStop(0, 'rgba(26,20,8,0)')
  sweep.addColorStop(0.22, 'rgba(26,20,8,0.48)')
  sweep.addColorStop(0.78, 'rgba(26,20,8,0.48)')
  sweep.addColorStop(1, 'rgba(26,20,8,0)')
  g.fillStyle = sweep
  g.fillRect(x0, y, bw, bh)

  const line = g.createLinearGradient(x0, 0, x0 + bw, 0)
  line.addColorStop(0, 'rgba(255,212,100,0)')
  line.addColorStop(0.3, 'rgba(255,212,100,0.85)')
  line.addColorStop(0.7, 'rgba(255,212,100,0.85)')
  line.addColorStop(1, 'rgba(255,212,100,0)')
  g.fillStyle = line
  g.fillRect(x0, y, bw, 1)
  g.fillRect(x0, y + bh - 1, bw, 1)

  const iconX = cx - textW / 2 - 6
  glyph(g, 4, iconX, y + bh / 2, 20, gold)
  type(
    g,
    label,
    cx + 12,
    y + bh / 2,
    15,
    gold,
    'center',
    bw - 52,
    true
  )
  g.restore()
}

export function reticleResourceState(me, arsenal, now = null) {
  const wid = me?.weapon
  const slotId = wid === 9 || wid === 10 ? 2 : wid
  const spec = arsenal?.[wid]
  const hasPerWeapon = Array.isArray(me?.weaponAmmo) && Number.isFinite(me.weaponAmmo[slotId])
  const cost = spec?.cost ?? 0
  const maxAmmo = hasPerWeapon
    ? (Number.isFinite(spec?.maxAmmo) ? spec.maxAmmo : ({8: 3, 5: 6, 6: 8, 1: 0, 2: 12, 7: 6, 9: 12, 10: 12}[slotId] ?? 12))
    : (Number.isFinite(spec?.maxAmmo) && spec.maxAmmo > 0 ? spec.maxAmmo : 12)
  const ammo = hasPerWeapon ? me.weaponAmmo[slotId] : (Number.isFinite(me?.ammo) ? me.ammo : maxAmmo)
  const boost = Number.isFinite(me?.boost) ? me.boost : 100
  const rawCd = Array.isArray(me?.weaponCd) && Number.isFinite(me.weaponCd[wid]) ? Math.max(0, me.weaponCd[wid]) : 0
  const swarmCd = wid === 6 && Number.isFinite(me?.dragoonSwarmCd) ? Math.max(0, me.dragoonSwarmCd) : 0
  const lockCd = (wid === 6 && swarmCd > 0.04) || rawCd > ((spec?.recovery ?? 0) + 0.05) ? Math.max(rawCd, swarmCd) : 0
  const effCost = hasPerWeapon ? (spec?.maxAmmo > 0 ? Math.min(maxAmmo, Math.max(1, cost || 1)) : (maxAmmo > 0 ? 1 : 0)) : cost
  const recharging = (effCost > 0 && ammo < effCost) || lockCd > 0
  const reloadFrac = Array.isArray(me?.weaponReloadFrac) && Number.isFinite(me.weaponReloadFrac[slotId])
    ? clamp(me.weaponReloadFrac[slotId], 0, 1)
    : null
  const ammoFrac = recharging
    ? (reloadFrac !== null ? reloadFrac : (effCost > 0 ? clamp(ammo / effCost, 0, 1) : 0))
    : (maxAmmo > 0 ? clamp(ammo / maxAmmo, 0, 1) : 1)
  const weaponCd = lockCd
  const lowBoost = boost < 20
  const boostFrac = clamp(boost / 100, 0, 1)
  const hasTime = Number.isFinite(now)
  const boostOverheatRem = Number.isFinite(me?.boostOverheat) && me.boostOverheat > 0
    ? me.boostOverheat
    : (hasTime && Number.isFinite(me?.boostOverheatUntil) ? Math.max(0, me.boostOverheatUntil - now) : 0)
  const weaponOverheatRem = Number.isFinite(me?.weaponOverheat) && me.weaponOverheat > 0
    ? me.weaponOverheat
    : (hasTime && Number.isFinite(me?.weaponOverheatUntil) ? Math.max(0, me.weaponOverheatUntil - now) : 0)
  const boostOverheat = Boolean(me?.boostOverheated || boostOverheatRem > 0)
  const weaponOverheat = Boolean(me?.weaponOverheated || weaponOverheatRem > 0)
  const maxShieldHp = Number.isFinite(me?.maxShieldHp) && me.maxShieldHp > 0 ? me.maxShieldHp : 0
  const shieldHp = Number.isFinite(me?.shieldHp) ? Math.max(0, Math.min(maxShieldHp || 999, me.shieldHp)) : maxShieldHp
  const shieldCooldownRem = Math.max(
    0,
    Number.isFinite(me?.shieldCooldown) ? me.shieldCooldown : 0,
    Number.isFinite(me?.shieldRegenCooldown) ? me.shieldRegenCooldown : 0,
    hasTime && Number.isFinite(me?.shieldBrokenUntil) ? me.shieldBrokenUntil - now : 0,
    hasTime && Number.isFinite(me?.shieldCooldownUntil) ? me.shieldCooldownUntil - now : 0
  )
  const shieldBroken = maxShieldHp > 0 && (Boolean(me?.shieldBroken) || shieldHp <= 0 || shieldCooldownRem > 0)
  const shieldFrac = maxShieldHp > 0 ? clamp(shieldHp / maxShieldHp, 0, 1) : 1
  return {
    recharging, ammoFrac, lowBoost, boostFrac, weaponCd,
    boostOverheat, boostOverheatRem,
    weaponOverheat, weaponOverheatRem,
    shieldHp, maxShieldHp, shieldFrac, shieldBroken, shieldCooldownRem
  }
}

export function drawAceCrown(g, x, y, size = 10, color = gold) {
  if (!g.beginPath || !g.moveTo || !g.lineTo || !g.fill) return
  const w = size
  const h = size * 0.72
  if (g.save) g.save()
  g.translate?.(x, y)
  g.beginPath()
  g.moveTo(-w * 0.5, h * 0.4)
  g.lineTo(-w * 0.55, -h * 0.35)
  g.lineTo(-w * 0.18, h * 0.05)
  g.lineTo(0, -h * 0.55)
  g.lineTo(w * 0.18, h * 0.05)
  g.lineTo(w * 0.55, -h * 0.35)
  g.lineTo(w * 0.5, h * 0.4)
  g.closePath()
  g.fillStyle = color
  g.fill()
  if (g.stroke) {
    g.strokeStyle = 'rgba(4,16,28,0.85)'
    g.lineWidth = 1.2
    g.stroke()
  }
  if (g.restore) g.restore()
}

export function drawShieldStatusPill(g, x, y, width, me, opts, zh = false, now = 0, reduced = false, scale = 1) {
  if (!me || !(me.maxShieldHp > 0)) return null
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const code = resolveHudLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const res = reticleResourceState(me, null, now)
  const passiveOn = opts?.passiveShield !== undefined ? Boolean(opts.passiveShield) : me.passiveShield !== false
  const compactPill = width < 168
  const h = 18
  const barX = compactPill ? 44 : 52
  const barW = Math.max(24, width - (compactPill ? 78 : 98))
  if (g.save) g.save()
  g.translate?.(x, y)
  if (s !== 1) g.scale?.(s, s)
  const fill = res.shieldBroken
    ? 'rgba(84,18,24,0.62)'
    : !passiveOn
      ? 'rgba(8,22,36,0.40)'
      : 'rgba(10,44,68,0.52)'
  const rim = res.shieldBroken
    ? 'rgba(255,108,96,0.68)'
    : !passiveOn
      ? 'rgba(160,192,214,0.28)'
      : 'rgba(110,234,255,0.56)'
  glass(g, 0, 0, width, h, h / 2, fill, rim, true)
  const barY = 6.5
  traceRoundRect(g, barX, barY, barW, 5, 2.5)
  g.fillStyle = 'rgba(255,255,255,0.14)'
  g.fill()
  if (res.shieldBroken) {
    const cdFrac = clamp(1 - res.shieldCooldownRem / SHIELD_BREAK_COOLDOWN, 0, 1)
    if (cdFrac > 0.02) {
      traceRoundRect(g, barX, barY, barW * cdFrac, 5, 2.5)
      g.fillStyle = reduced ? 'rgba(255,112,96,0.65)' : `rgba(255,112,96,${(0.45 + 0.35 * Math.abs(Math.sin(now * 5))).toFixed(2)})`
      g.fill()
    }
    type(g, tr('BROKEN', '破盾'), compactPill ? 7 : 10, 9.5, compactPill ? 8.5 : 9.5, '#ff988c', 'left', compactPill ? 34 : 40)
    type(g, `${Math.ceil(res.shieldCooldownRem)}s`, width - (compactPill ? 6 : 8), 9.5, compactPill ? 9 : 10, '#ffd2cc', 'right', 30, true)
  } else {
    if (res.shieldFrac > 0.01) {
      traceRoundRect(g, barX, barY, barW * res.shieldFrac, 5, 2.5)
      g.fillStyle = passiveOn ? blue : 'rgba(148,192,216,0.48)'
      g.fill()
    }
    type(g, passiveOn ? tr('SHIELD', '光束盾') : tr('OFF', '已關'), compactPill ? 7 : 10, 9.5, compactPill ? 8.5 : 9.5, passiveOn ? '#b8f4ff' : 'rgba(196,218,232,0.65)', 'left', compactPill ? 34 : 40)
    type(g, String(Math.round(res.shieldHp)), width - (compactPill ? 6 : 8), 9.5, compactPill ? 9 : 10, passiveOn ? white : 'rgba(196,218,232,0.68)', 'right', 30, true)
  }
  if (g.restore) g.restore()
  return { left: x, top: y, right: x + width * s, bottom: y + h * s }
}

export function drawWeaponModeBadge(g, x, y, keyLabel, label, highlight = false, active = true, compact = false, scale = 1, alignRight = false, tone = null) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const keyW = keyLabel.length > 3 ? 48 : keyLabel.length > 1 ? 26 : 18
  let textW = String(label || '').length * 7.2
  if (g.measureText) {
    g.font = '700 10px Drive, "PingFang HK", sans-serif'
    textW = g.measureText(String(label || '')).width
  }
  const w = compact ? Math.max(76, Math.ceil(textW) + 18) : Math.max(114, Math.ceil(keyW + textW + 22))
  const h = 21
  const drawX = alignRight ? x - w * s : x
  if (g.save) g.save()
  g.translate?.(drawX, y)
  if (s !== 1) g.scale?.(s, s)
  const isDanger = tone === 'cd'
  const fill = isDanger
    ? 'rgba(88,24,22,0.66)'
    : highlight
      ? 'rgba(92,62,14,0.66)'
      : 'rgba(10,38,58,0.58)'
  const rim = isDanger
    ? 'rgba(255,118,104,0.82)'
    : highlight
      ? 'rgba(255,212,100,0.84)'
      : active ? 'rgba(110,236,255,0.72)' : 'rgba(170,224,248,0.34)'
  glass(g, 0, 0, w, h, h / 2, fill, rim, true)
  const fg = isDanger ? '#ffd0c6' : highlight ? '#fff2c2' : '#d8f6ff'
  if (!compact) {
    glass(g, 5, 4, keyW, 13, 4, 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.28)', false)
    type(g, keyLabel, 5 + keyW / 2, 11, 8, isDanger ? '#ff9c8a' : highlight ? gold : blue, 'center', keyW - 2, true)
    type(g, label, 10 + keyW, 11, 9.5, fg, 'left', w - keyW - 14, highlight || isDanger)
  } else {
    type(g, label, w / 2, 11, 9.5, fg, 'center', w - 10, highlight || isDanger)
  }
  if (g.restore) g.restore()
  return { left: drawX, top: y, right: drawX + w * s, bottom: y + h * s }
}

export function drawDragoonModeBadge(g, x, y, mode = 0, zh = false, active = false, compact = false, opts = null) {
  const code = resolveHudLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const scale = typeof opts === 'number' ? opts : (Number.isFinite(opts?.scale) ? opts.scale : 1)
  const alignRight = Boolean(opts && typeof opts === 'object' && opts.alignRight)
  const swarmLeft = opts && typeof opts === 'object' && Number.isFinite(opts.swarmLeft) ? Math.max(0, opts.swarmLeft) : 0
  const swarmCd = opts && typeof opts === 'object' && Number.isFinite(opts.swarmCd) ? Math.max(0, opts.swarmCd) : 0
  if (swarmLeft > 0) {
    const label = compact ? `${swarmLeft.toFixed(1)}s` : `${tr('DEPLOYED', '展開中')} ${swarmLeft.toFixed(1)}s`
    return drawWeaponModeBadge(g, x, y, '3', label, true, active, compact, scale, alignRight, null)
  }
  if (swarmCd > 0) {
    const label = compact ? `CD ${swarmCd.toFixed(1)}s` : `${tr('RECALL CD', '回收冷卻')} ${swarmCd.toFixed(1)}s`
    return drawWeaponModeBadge(g, x, y, '3', label, false, active, compact, scale, alignRight, 'cd')
  }
  const swarm = Boolean(mode)
  const label = swarm
    ? tr('SWARM 4+4', '包圍 4+4')
    : tr('ABOVE 4+4', '空中 4+4')
  return drawWeaponModeBadge(g, x, y, '3', label, swarm, active, compact, scale, alignRight, null)
}

// Golden Liquid Glass full-screen Ultimate vignette during HiMAT windup & 3-wave barrage.
export function drawUltVignette(g, w, h, me, t, ultAge = -1, reduced = false) {
  const charging = Boolean(me?.ultWindup > 0)
  const firing = Boolean(me?.ultWavesLeft > 0)
  const active = charging || firing || (ultAge >= 0 && ultAge < 1.15)
  if (!active || !g.createRadialGradient) return false
  const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(t * (charging ? 18 : 10))
  const fade = (charging || firing) ? 1 : clamp(1 - Math.max(0, ultAge - 0.72) / 0.43, 0, 1)
  const alpha = (firing ? 0.34 : 0.26) * pulse * fade
  const r = Math.hypot(w, h) * 0.56
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, r)
  grad.addColorStop(0, 'rgba(255,212,100,0)')
  grad.addColorStop(0.55, 'rgba(255,196,72,0)')
  grad.addColorStop(0.84, `rgba(255,204,78,${(alpha * 0.55).toFixed(3)})`)
  grad.addColorStop(1, `rgba(255,178,42,${alpha.toFixed(3)})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.restore()
  return true
}

// Center-top cinematic banner while casting HiMAT Full Burst (Q).
export function drawUltBanner(g, w, h, age, zh = false, reduced = false) {
  if (age < 0 || age >= 1.25) return false
  const fadeIn = reduced ? 1 : clamp(age / 0.1, 0, 1)
  const fadeOut = clamp((1.25 - age) / 0.35, 0, 1)
  const alpha = Math.min(fadeIn, fadeOut)
  if (alpha <= 0.01) return false
  const code = resolveHudLang(zh)
  const label = translate('HiMAT FULL BURST', '全彈齊射', code)
  const sub = translate('13-BEAM BARRAGE', '13 門光束齊射', code)
  const cx = w / 2
  const y = Math.round(h * 0.16)
  const bw = Math.min(w - 24, 340)
  const bh = 46
  const x0 = cx - bw / 2
  const sweep = reduced ? 0 : (1 - fadeIn) * 14
  g.save()
  g.globalAlpha = alpha
  const bg = g.createLinearGradient(x0, 0, x0 + bw, 0)
  bg.addColorStop(0, 'rgba(32,20,6,0)')
  bg.addColorStop(0.22, 'rgba(38,24,8,0.68)')
  bg.addColorStop(0.78, 'rgba(38,24,8,0.68)')
  bg.addColorStop(1, 'rgba(32,20,6,0)')
  g.fillStyle = bg
  g.fillRect(x0, y - sweep, bw, bh)
  const rim = g.createLinearGradient(x0, 0, x0 + bw, 0)
  rim.addColorStop(0, 'rgba(255,212,100,0)')
  rim.addColorStop(0.3, 'rgba(255,222,126,0.96)')
  rim.addColorStop(0.5, 'rgba(93,232,255,0.96)')
  rim.addColorStop(0.7, 'rgba(255,222,126,0.96)')
  rim.addColorStop(1, 'rgba(255,212,100,0)')
  g.fillStyle = rim
  g.fillRect(x0, y - sweep, bw, 2)
  g.fillRect(x0, y - sweep + bh - 2, bw, 2)
  glyph(g, 4, cx - 108, y - sweep + bh / 2, 22, gold)
  type(g, label, cx + 10, y - sweep + 17, 18, '#fff4cf', 'center', bw - 60, true)
  type(g, sub, cx + 10, y - sweep + 34, 10, blue, 'center', bw - 60, true)
  g.restore()
  return true
}

// Subtle golden-cyan edge aura while Duelist SEED Overdrive (G) is active.
export function drawOverdriveVignette(g, w, h, me, t, reduced = false) {
  const rem = Number(me?.overdrive) || 0
  if (!(rem > 0) || !g.createRadialGradient) return false
  const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(t * 10)
  const alpha = Math.min(0.22, 0.14 * Math.min(1, rem / 0.8) * pulse)
  const r = Math.hypot(w, h) * 0.56
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, r)
  grad.addColorStop(0, 'rgba(93,232,255,0)')
  grad.addColorStop(0.62, 'rgba(93,232,255,0)')
  grad.addColorStop(0.88, `rgba(93,232,255,${(alpha * 0.7).toFixed(3)})`)
  grad.addColorStop(1, `rgba(255,212,100,${alpha.toFixed(3)})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.restore()
  return true
}

// Subtle crimson/cyan instability rim glow when Shield HP drops below 35% (or breaks).
export function drawShieldLowFlicker(g, w, h, me, t, reduced = false) {
  if (!me || !(me.maxShieldHp > 0) || !(me.hp > 0)) return false
  const broken = Boolean(me.shieldBroken) || (me.shieldHp ?? 0) <= 0
  const frac = (me.shieldHp ?? me.maxShieldHp) / me.maxShieldHp
  if (!broken && frac >= 0.35) return false
  if (!g.createRadialGradient) return false
  const flicker = reduced ? 0.75 : (broken ? 0.5 + 0.5 * Math.sin(t * 20) : 0.4 + 0.45 * Math.sin(t * 12))
  const alpha = (broken ? 0.18 : 0.11) * flicker
  const r = Math.hypot(w, h) * 0.56
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.36, w / 2, h / 2, r)
  grad.addColorStop(0, 'rgba(93,232,255,0)')
  grad.addColorStop(0.7, 'rgba(93,232,255,0)')
  grad.addColorStop(1, broken ? `rgba(255,78,68,${alpha.toFixed(3)})` : `rgba(93,232,255,${alpha.toFixed(3)})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.restore()
  return true
}

export function autoHealState(player, now = 0, reduced = false) {
  if (!player) return {active: false, pulse: 0, delayRemaining: 0}
  const hp = Number(player.hp)
  const maxHp = Number(player.maxHp) || 300
  const delayRemaining = Number.isFinite(player.healDelayRemaining)
    ? Math.max(0, player.healDelayRemaining)
    : 0
  const active = Boolean(player.autoHealing) && hp > 0 && hp < maxHp
  if (!active) return {active: false, pulse: 0, delayRemaining}
  const t = Number.isFinite(now) ? now : 0
  const pulse = reduced ? 0.85 : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * 5.4))
  return {active: true, pulse, delayRemaining: 0}
}

/**
 * Render a clean emerald Liquid Glass "+ AUTO-HEAL" pill near the bottom-left HP readout
 * when `player.autoHealing` is active (out-of-combat passive regeneration).
 */
export function drawAutoHealBadge(g, player, width, height, now = 0, zh = false, opts = {}) {
  const state = autoHealState(player, now, !!opts?.reduced)
  if (!state.active) return null

  const scale = Number.isFinite(opts?.scale)
    ? opts.scale
    : clamp(Math.min(width / 1220, height / 760), 0.76, 1.25)
  const pad = Math.round(clamp(Math.min(height, width) * 0.037, 12, 52))
  const compact = width < 550 || Boolean(opts?.touch)
  const label = translate('AUTO-HEAL', '自動修復中', resolveHudLang(zh))
  const pillW = compact ? 96 : 112
  const pillH = compact ? 22 : 24
  const safeBottom = Number.isFinite(opts?.safeBottom) ? opts.safeBottom : 0
  const x = Number.isFinite(opts?.x)
    ? opts.x
    : compact
      ? Math.round((width - pillW) / 2)
      : pad
  const y = Number.isFinite(opts?.y)
    ? opts.y
    : compact
      ? Math.max(44, height - safeBottom - 236)
      : Math.round(height - pad - 102 * scale)

  if (g.save) g.save()
  const rimAlpha = (0.42 + 0.36 * state.pulse).toFixed(2)
  const bgAlpha = (0.28 + 0.14 * state.pulse).toFixed(2)
  glass(
    g,
    x,
    y,
    pillW,
    pillH,
    pillH / 2,
    `rgba(16, 86, 58, ${bgAlpha})`,
    `rgba(94, 242, 166, ${rimAlpha})`,
    true
  )

  // Glowing medical cross icon inside left side of pill
  const cx = x + 13
  const cy = y + pillH / 2
  if (g.fillRect) {
    g.fillStyle = emerald
    g.fillRect(cx - 4.5, cy - 1.4, 9, 2.8)
    g.fillRect(cx - 1.4, cy - 4.5, 2.8, 9)
  }

  type(
    g,
    label,
    x + 24,
    cy + 0.5,
    compact ? 10.5 : 11.5,
    '#b6ffd8',
    'left',
    pillW - 32
  )

  if (g.restore) g.restore()
  return {left: x, top: y, right: x + pillW, bottom: y + pillH}
}

const EMOTE_TONE_STYLES = Object.freeze({
  cyan: {
    bg: 'rgba(10, 42, 62, 0.72)',
    rim: 'rgba(93, 232, 255, 0.78)',
    fg: '#e8fbff',
    accent: blue
  },
  emerald: {
    bg: 'rgba(12, 56, 42, 0.76)',
    rim: 'rgba(94, 242, 166, 0.82)',
    fg: '#d8ffeb',
    accent: emerald
  },
  gold: {
    bg: 'rgba(56, 40, 10, 0.76)',
    rim: 'rgba(255, 212, 100, 0.84)',
    fg: '#fff3c9',
    accent: gold
  }
})

/**
 * Project active player emotes (`player.emote` + `emoteElapsed` or `emoteUntil`) into screen coordinates
 * for `drawOverheadEmotes`. Compatible with Three.js cameras (matrixWorldInverse + projectionMatrix).
 */
export function collectOverheadEmotes(players, camera, width, height, nowMs = 0, {meId = -1, zh = false, durationMs = 2800} = {}) {
  if (!Array.isArray(players) || !camera?.matrixWorldInverse || !camera?.projectionMatrix) return []
  const m = camera.matrixWorldInverse.elements
  const f = (height * camera.projectionMatrix.elements[5]) / 2
  const near = camera.near ?? 0.1
  const far = camera.far ?? 5000
  const lang = resolveHudLang(zh)
  const out = []

  for (const p of players) {
    if (!p || p.vacant || !p.emote) continue
    const item = getCommItem(p.emote)
    if (!item) continue
    let elapsedSec = -1
    const durSec = durationMs / 1000
    if (Number.isFinite(p.emoteUntil) && p.emoteUntil > 0 && Number.isFinite(nowMs) && nowMs > 0) {
      const remMs = p.emoteUntil - nowMs
      if (remMs <= 0) continue
      elapsedSec = Math.max(0, (durationMs - remMs) / 1000)
    } else if (Number.isFinite(p.emoteElapsed) && p.emoteElapsed >= 0 && p.emoteElapsed < durSec) {
      elapsedSec = p.emoteElapsed
    } else {
      continue
    }

    const wx = p.x || 0
    const wy = (p.y || 0) + 2.8
    const wz = p.z || 0
    const vx = m[0] * wx + m[4] * wy + m[8] * wz + m[12]
    const vy = m[1] * wx + m[5] * wy + m[9] * wz + m[13]
    const vz = m[2] * wx + m[6] * wy + m[10] * wz + m[14]
    const depth = -vz
    if (!(depth > near && depth < far)) continue
    const k = f / depth
    const sx = width / 2 + k * vx
    const sy = height / 2 - k * vy
    if (sx < -80 || sx > width + 80 || sy < -60 || sy > height + 60) continue

    const progress = clamp(elapsedSec / durSec, 0, 1)
    const fadeIn = clamp(elapsedSec / 0.16, 0, 1)
    const fadeOut = clamp((durSec - elapsedSec) / 0.42, 0, 1)
    const ultPct = p.emoteExtra?.ultPct ?? p.sp ?? 0
    out.push({
      pilotId: p.id,
      x: clamp(sx, 72, Math.max(72, width - 72)),
      y: clamp(sy - 14 - Math.min(10, elapsedSec * 5), 34, Math.max(34, height - 44)),
      emoteId: item.id,
      icon: item.icon,
      text: formatCommBubble(item.id, {lang, ultPct}),
      tone: item.tone,
      progress,
      alpha: Math.min(fadeIn, fadeOut),
      scale: 0.84 + 0.16 * fadeIn,
      isMe: p.id === meId,
      depth
    })
  }
  out.sort((a, b) => b.depth - a.depth)
  return out
}

/**
 * Draw Overwatch-style floating speech/icon callout pills projected above pilots' heads.
 * Accepts either output of `collectOverheadEmotes` or lightweight `{x, y, emoteId, text, icon, tone, alpha, ultPct}` items.
 */
export function drawOverheadEmotes(g, emotes, width, height, now = 0, zh = false) {
  if (!Array.isArray(emotes) || emotes.length === 0) return 0
  const lang = resolveHudLang(zh)
  let count = 0

  for (const entry of emotes) {
    if (!entry || !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) continue
    const alpha = Number.isFinite(entry.alpha) ? clamp(entry.alpha, 0, 1) : 1
    if (alpha <= 0.02) continue

    const item = entry.emoteId ? getCommItem(entry.emoteId) : null
    const text = entry.text || (item ? formatCommBubble(item.id, {lang, ultPct: entry.ultPct}) : '')
    if (!text) continue

    const tone = entry.tone || item?.tone || 'cyan'
    const palette = EMOTE_TONE_STYLES[tone] || EMOTE_TONE_STYLES.cyan
    const popScale = Number.isFinite(entry.scale) ? entry.scale : 1

    if (g.save) g.save()
    g.globalAlpha = alpha
    g.font = '700 12px Drive, "PingFang HK", sans-serif'
    const measured = g.measureText ? g.measureText(text).width : text.length * 7.2
    const pillW = clamp(Math.ceil(measured) + 24, 72, Math.min(200, width - 24))
    const pillH = 26
    const cx = clamp(entry.x, pillW / 2 + 8, Math.max(pillW / 2 + 8, width - pillW / 2 - 8))
    const cy = clamp(entry.y, pillH + 8, Math.max(pillH + 8, height - 16))
    const x0 = cx - (pillW * popScale) / 2
    const y0 = cy - pillH * popScale

    glass(g, x0, y0, pillW * popScale, pillH * popScale, (pillH * popScale) / 2, palette.bg, palette.rim, true)

    // Small downward speech-bubble caret
    if (g.beginPath && g.moveTo && g.lineTo && g.fill) {
      g.beginPath()
      g.moveTo(cx - 5, cy - 0.5)
      g.lineTo(cx + 5, cy - 0.5)
      g.lineTo(cx, cy + 5.5)
      g.closePath()
      g.fillStyle = palette.rim
      g.fill()
    }

    type(g, text, cx, y0 + (pillH * popScale) / 2 + 0.5, 12, palette.fg, 'center', pillW - 14)
    if (g.restore) g.restore()
    count++
  }
  return count
}

export function miniRosterMaxRows(availableH, compact = false) {
  const headerH = 24
  const rowH = compact ? 18 : 20
  const padH = 6
  const footerReserve = 18
  if (!(availableH >= headerH)) return -1
  const cap = compact ? 3 : 4
  for (let n = cap; n >= 1; n--) {
    if (headerH + padH + n * rowH + footerReserve <= availableH) return n
    if (n === 1 && headerH + padH + rowH <= availableH) return 1
  }
  return 0
}

// Persistent 2026 iOS Liquid Glass "mini-tab" room roster below the radar.
// Shows each pilot's country flag to the LEFT of their name and color-coded live ping on the right.
let rosterCacheCanvas = null
let rosterCacheCtx = null
let rosterCacheAt = -Infinity
let rosterCacheKey = ''
let rosterCacheCardW = 0
let rosterCacheCardH = 0

export function drawMiniRoster(g, rightX, topY, maxBottom, viewW, state, me, opts, zh = false, touch = false, pulse = 0, scale = 1) {
  const s = touch ? 1 : (Number.isFinite(scale) && scale > 0 ? scale : 1)
  const compact = touch || viewW < 900
  const ultraNarrow = viewW < 360
  const cardW = ultraNarrow ? 124 : compact ? 158 : 218
  const availableH = (maxBottom - topY) / s
  let rowBudget = miniRosterMaxRows(availableH, compact)
  if (ultraNarrow && rowBudget > 2) rowBudget = 2
  if (rowBudget < 0) return null

  const canCache = typeof document !== 'undefined' && g?.canvas?.nodeType === 1 && typeof g.drawImage === 'function' && !(pulse > 0)
  const activeCount = state?.activeCount ?? state?.players?.length ?? 0
  const nowT = Number.isFinite(state?.time) ? state.time : 0
  const m = canCache ? g.getTransform?.() : null
  const dpr = m ? Math.max(1, Math.min(3, Math.round(Math.hypot(m.a, m.b) * 100) / 100)) : 1
  const cacheKey = `${cardW}:${availableH | 0}:${rowBudget}:${zh}:${touch}:${s.toFixed(2)}:${dpr}:${activeCount}:${me?.id ?? -1}:${me?.hp > 0 ? 1 : 0}`
  if (canCache && rosterCacheCanvas && rosterCacheKey === cacheKey && Math.abs(nowT - rosterCacheAt) < 0.11) {
    if (rosterCacheCardH <= 0) return null
    g.drawImage(rosterCacheCanvas, rightX - rosterCacheCardW * s - 2 * s, topY - 2 * s, (rosterCacheCardW + 4) * s, (rosterCacheCardH + 4) * s)
    return {left: rightX - rosterCacheCardW * s, top: topY, right: rightX, bottom: topY + rosterCacheCardH * s}
  }

  const data = buildMiniRoster(state, me, {
    online: !!opts?.online,
    maxRows: rowBudget,
    zh,
    touch,
    room: opts?.room || null
  })
  if (!data) {
    if (canCache) {
      rosterCacheKey = cacheKey
      rosterCacheAt = nowT
      rosterCacheCardW = cardW
      rosterCacheCardH = 0
    }
    return null
  }

  const rowH = compact ? 18 : 20
  const headerH = 24
  let showFooter = Boolean(data.footer) && rowBudget > 0
  let cardH = rowBudget === 0 ? headerH : headerH + 6 + data.rows.length * rowH + (showFooter ? 18 : 0)
  if (cardH > availableH && showFooter) {
    showFooter = false
    cardH = headerH + 6 + data.rows.length * rowH
  }
  if (cardH > availableH) {
    if (canCache) {
      rosterCacheKey = cacheKey
      rosterCacheAt = nowT
      rosterCacheCardW = cardW
      rosterCacheCardH = 0
    }
    return null
  }

  let target = g
  if (canCache) {
    if (!rosterCacheCanvas) {
      rosterCacheCanvas = document.createElement('canvas')
      rosterCacheCtx = rosterCacheCanvas.getContext('2d')
    }
    const cw = Math.ceil((cardW + 4) * s * dpr)
    const ch = Math.ceil((cardH + 4) * s * dpr)
    if (rosterCacheCtx) {
      if (rosterCacheCanvas.width !== cw || rosterCacheCanvas.height !== ch) {
        rosterCacheCanvas.width = cw
        rosterCacheCanvas.height = ch
      }
      rosterCacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      rosterCacheCtx.clearRect(0, 0, (cardW + 4) * s, (cardH + 4) * s)
      rosterCacheCtx.textBaseline = 'middle'
      target = rosterCacheCtx
    }
  }
  const useCachedCanvas = target !== g

  const x0 = -cardW
  const rim = pulse > 0
    ? `rgba(110,242,255,${(0.22 + 0.45 * pulse).toFixed(2)})`
    : 'rgba(255,255,255,0.18)'

  if (target.save) target.save()
  if (useCachedCanvas) target.translate?.((cardW + 2) * s, 2 * s)
  else target.translate?.(rightX, topY)
  if (s !== 1) target.scale?.(s, s)
  glass(target, x0, 0, cardW, cardH, rowBudget === 0 ? 12 : 13, null, rim, true)

  // Glowing live status beacon
  const beaconColor = data.pvp ? '#ffb156' : data.total > 1 ? '#6df5c8' : blue
  if (target.arc && target.beginPath && target.fill) {
    target.beginPath()
    target.arc(x0 + 11, 12.5, 5, 0, Math.PI * 2)
    target.fillStyle = data.pvp ? 'rgba(255,177,86,0.24)' : data.total > 1 ? 'rgba(109,245,200,0.24)' : 'rgba(93,232,255,0.24)'
    target.fill()
    target.beginPath()
    target.arc(x0 + 11, 12.5, 2.6, 0, Math.PI * 2)
    target.fillStyle = beaconColor
    target.fill()
  }

  type(target, data.header, x0 + 20, 12.5, compact ? 11 : 11.5, white, 'left', cardW - (touch ? 56 : 58))

  if (!touch) {
    glass(target, -33, 4.5, 26, 15, 4.5, 'rgba(255,255,255,0.11)', 'rgba(255,255,255,0.20)', false)
    type(target, 'TAB', -20, 12.5, 9.5, blue, 'center', 22)
  } else if (!ultraNarrow && Number.isFinite(state?.rtt) && state.rtt > 0) {
    type(target, Math.round(state.rtt) + 'ms', -8, 12.5, 10, state.rtt < 60 ? emerald : 'rgba(218,238,250,0.75)', 'right', 34)
  }

  if (rowBudget > 0 && data.rows.length > 0) {
    if (target.fillRect) {
      target.fillStyle = 'rgba(255,255,255,0.09)'
      target.fillRect(x0 + 8, headerH - 0.5, cardW - 16, 1)
    }
    const tagColors = {
      self: blue,
      gold,
      ko: red,
      near: '#7ef2b8',
      mid: 'rgba(218,238,250,0.82)',
      far: 'rgba(186,210,228,0.58)',
      rival: '#ff9ca3'
    }
    for (let i = 0; i < data.rows.length; i++) {
      const row = data.rows[i]
      const ry = headerH + 3 + i * rowH
      const midY = ry + rowH / 2 + 0.5
      if (row.isMe) {
        traceRoundRect(target, x0 + 4, ry + 1, cardW - 8, rowH - 2, 6)
        target.fillStyle = 'rgba(93,232,255,0.14)'
        target.fill()
        traceRoundRect(target, x0 + 5.5, ry + 4, 2, rowH - 8, 1)
        target.fillStyle = blue
        target.fill()
      }

      const showDot = !(ultraNarrow && row.flag)
      if (showDot && target.arc && target.beginPath && target.fill) {
        const dotColor = row.teamTone === 'rival'
          ? red
          : row.role === 2
            ? '#7ef2b8'
            : row.role === 1
              ? '#9be8ff'
              : row.teamTone === 'pvp' && !row.isMe
                ? '#ffb156'
                : blue
        target.beginPath()
        target.arc(x0 + (compact ? 9.5 : 11), ry + rowH / 2, 2.2, 0, Math.PI * 2)
        target.fillStyle = dotColor
        target.fill()
      }

      // Country/region flag directly to the LEFT of the pilot's name
      let nameX = x0 + (compact ? 16 : 18)
      if (row.flag) {
        const flagX = ultraNarrow ? x0 + 7 : compact ? x0 + 15 : x0 + 17
        drawEmoji(target, row.flag, flagX, midY, compact ? 10.5 : 11.5, 'left')
        nameX = flagX + (ultraNarrow ? 15 : 17)
      }

      const hasPing = Boolean(row.pingText)
      const rightEdge = -(ultraNarrow ? 6 : 7)

      if (!compact && hasPing) {
        // Desktop: compact tag + color-coded live ping on the right
        type(target, row.pingText, rightEdge, midY, 10.5, pingColor(row.pingTone), 'right', 36)
        type(target, row.tag, rightEdge - 39, midY, 10, tagColors[row.tagTone] || 'rgba(218,238,250,0.82)', 'right', 38)
        const nameMaxW = Math.max(36, rightEdge - 82 - nameX)
        type(target, row.name, nameX, midY, 11.5, row.muted ? 'rgba(205,224,238,0.62)' : white, 'left', nameMaxW)
      } else {
        // Compact / mobile / no-ping fallback: show color-coded ping (or KO if dead, or tag if ping unknown)
        const showPingPrimary = hasPing && row.tagTone !== 'ko'
        const rightText = showPingPrimary ? row.pingText : row.tag
        const rightCol = showPingPrimary
          ? pingColor(row.pingTone)
          : (tagColors[row.tagTone] || 'rgba(218,238,250,0.82)')
        const rightMaxW = ultraNarrow ? 32 : 42
        type(target, rightText, rightEdge, midY, compact ? 10 : 10.5, rightCol, 'right', rightMaxW)
        const nameMaxW = Math.max(28, rightEdge - rightMaxW - 4 - nameX)
        type(target, row.name, nameX, midY, compact ? 10.5 : 11.5, row.muted ? 'rgba(205,224,238,0.62)' : white, 'left', nameMaxW)
      }
    }
    if (showFooter) {
      const fy = headerH + 3 + data.rows.length * rowH + 9
      type(
        target,
        data.footer,
        x0 + 10,
        fy,
        compact ? 10 : 10.5,
        data.footerTone === 'more' ? '#8ce8ff' : 'rgba(196,222,238,0.68)',
        'left',
        cardW - 18
      )
    }
  }
  if (target.restore) target.restore()
  if (useCachedCanvas) {
    rosterCacheKey = cacheKey
    rosterCacheAt = nowT
    rosterCacheCardW = cardW
    rosterCacheCardH = cardH
    g.drawImage(rosterCacheCanvas, rightX - cardW * s - 2 * s, topY - 2 * s, (cardW + 4) * s, (cardH + 4) * s)
  }
  return {left: rightX - cardW * s, top: topY, right: rightX, bottom: topY + cardH * s}
}

// Crimson WARNING // MAP CANNON banner triggered by 'mapWarn' telegraph events.
export function drawMapCannonWarning(g, w, h, warn, t, zh = false, reduced = false) {
  if (!warn || !Number.isFinite(warn.at)) return false
  const dur = Math.max(0.5, Number(warn.duration) || 1.1)
  const age = t - warn.at
  if (age < 0 || age >= dur) return false
  const pulse = reduced ? 0.9 : 0.65 + 0.35 * Math.abs(Math.sin(t * 16))
  const alpha = Math.min(clamp(age / 0.08, 0, 1), clamp((dur - age) / 0.25, 0, 1))
  if (alpha <= 0.01) return false
  const code = resolveHudLang(zh)
  const label = translate('WARNING // MAP CANNON', '警告 // 地圖砲照射', code)
  const bw = Math.min(w - 28, 320)
  const bh = 36
  const x0 = w / 2 - bw / 2
  const y0 = Math.round(h * 0.24)
  g.save()
  g.globalAlpha = alpha
  glass(g, x0, y0, bw, bh, 18, `rgba(92,14,18,${(0.76 + 0.14 * pulse).toFixed(3)})`, `rgba(255,96,84,${(0.68 + 0.3 * pulse).toFixed(3)})`, true)
  type(g, label, w / 2, y0 + bh / 2 + 0.5, 13.5, '#ffe4e0', 'center', bw - 26, true)
  g.restore()
  return true
}

// Red directional warning chevron pointing toward an enemy Group Barrage ('ultThreat').
export function drawUltThreatChevron(g, w, h, threat, me, t, zh = false, reduced = false) {
  if (!threat || !me || !Number.isFinite(threat.at)) return false
  const dur = Math.max(0.5, Number(threat.duration) || 2.0)
  const age = t - threat.at
  if (age < 0 || age >= dur) return false
  const dx = (threat.x ?? me.x) - me.x
  const dz = (threat.z ?? me.z) - me.z
  const dist = Math.hypot(dx, dz)
  const worldAngle = dist > 0.5 ? Math.atan2(dx, -dz) : 0
  const rel = worldAngle - (me.yaw || 0)
  const r = Math.min(w, h) * 0.22
  const cx = w / 2 + Math.sin(rel) * r
  const cy = h / 2 - Math.cos(rel) * r
  const alpha = Math.min(clamp(age / 0.1, 0, 1), clamp((dur - age) / 0.35, 0, 1))
  const pulse = reduced ? 0.9 : 0.6 + 0.4 * Math.sin(t * 14)
  const code = resolveHudLang(zh)
  g.save()
  g.globalAlpha = alpha
  g.translate(cx, cy)
  g.rotate(rel)
  if (g.beginPath && g.moveTo && g.lineTo && g.fill) {
    g.beginPath()
    g.moveTo(0, -14)
    g.lineTo(12, 8)
    g.lineTo(0, 2)
    g.lineTo(-12, 8)
    g.closePath()
    g.fillStyle = `rgba(255,78,66,${(0.75 + 0.22 * pulse).toFixed(3)})`
    g.fill()
  }
  g.rotate(-rel)
  type(g, translate('EX INCOMING', '敵方必殺', code), 0, 22, 10, '#ffb4aa', 'center', 90, true)
  g.restore()
  return true
}

// Brief spark callout displayed when two opposing melee swings clash ('clash').
export function drawMeleeClashSpark(g, w, h, age, zh = false, reduced = false) {
  if (!(age >= 0 && age < 0.55)) return false
  const alpha = clamp(1 - age / 0.55, 0, 1)
  const scale = reduced ? 1 : 0.9 + 0.35 * clamp(1 - age / 0.14, 0, 1)
  const code = resolveHudLang(zh)
  const label = translate('CLASH!', '拼刀！', code)
  const cx = w / 2
  const cy = Math.round(h * 0.42)
  g.save()
  g.globalAlpha = alpha
  g.translate(cx, cy)
  g.scale(scale, scale)
  glass(g, -64, -18, 128, 36, 18, 'rgba(28,44,68,0.72)', 'rgba(255,222,126,0.92)', true)
  if (!reduced && g.beginPath && g.moveTo && g.lineTo && g.stroke) {
    g.strokeStyle = 'rgba(255,232,148,0.88)'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(-46, -12); g.lineTo(-30, 0); g.lineTo(-46, 12)
    g.moveTo(46, -12); g.lineTo(30, 0); g.lineTo(46, 12)
    g.stroke()
  }
  type(g, label, 0, 0.5, 16, '#fff4cf', 'center', 96, true)
  g.restore()
  return true
}

// Compact active Team-Up Synergy micro-pill (ETERNAL PAIR / ZAFT ACE).
export function drawTeamUpPill(g, x, y, teamUps, me, zh = false, scale = 1) {
  if (!teamUps || !me) return null
  const entry = teamUps.byPlayer?.[me.id] || teamUps.byTeam?.[String(me.team)] || null
  const list = entry?.teamUps
  if (!Array.isArray(list) || list.length === 0) return null
  const code = resolveHudLang(zh)
  const labels = list.map(tu => {
    const en = tu.label?.en || tu.id
    const zhTxt = tu.label?.zh || en
    return translate(en, zhTxt, code)
  })
  const text = `✦ ${labels.join(' · ')}`
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  g.font = '800 10.5px Drive, "PingFang HK", sans-serif'
  const w = Math.max(92, Math.ceil(g.measureText ? g.measureText(text).width : text.length * 7) + 20)
  const h = 21
  g.save()
  g.translate(x, y)
  if (s !== 1) g.scale(s, s)
  glass(g, 0, 0, w, h, h / 2, 'rgba(32,26,64,0.68)', 'rgba(255,214,104,0.78)', true)
  type(g, text, w / 2, h / 2 + 0.5, 10.5, '#ffeaa0', 'center', w - 12, true)
  g.restore()
  return { left: x, top: y, right: x + w * s, bottom: y + h * s }
}

const LIMB_TAGS = ['H', 'T', 'LA', 'RA', 'W']
const LIMB_MAX_HP = [60, 180, 90, 85, 90]
const LIMB_REPAIR_TICKS = 720

// Minimal Liquid Glass 5-part limb status indicator (H / T / LA / RA / W).
// Renders strictly when at least one limb is damaged or broken (zero clutter, zero layout reflow, zero shadowBlur).
export function drawLimbStatusIndicator(g, x, y, me, opts = null, zh = false, now = 0, reduced = false, scale = 1) {
  if (!me) return null
  const mask = (me.partBreakMask ?? 0) & 0x1f
  const hpArr = me.partHp
  const repArr = me.partRepairTicks
  let anyDamaged = mask !== 0
  if (!anyDamaged && hpArr) {
    for (let i = 0; i < 5; i++) {
      const hp = hpArr[i]
      if (Number.isFinite(hp) && hp < LIMB_MAX_HP[i]) { anyDamaged = true; break }
    }
  }
  if (!anyDamaged && repArr) {
    for (let i = 0; i < 5; i++) {
      if ((repArr[i] ?? 0) > 0) { anyDamaged = true; break }
    }
  }
  if (!anyDamaged) return null

  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const chipW = 28
  const gap = 3
  const padX = 6
  const totalW = padX * 2 + 5 * chipW + 4 * gap
  const totalH = 22
  const pulse = reduced ? 1 : (0.72 + 0.28 * Math.sin((now || 0) * 8))

  g.save()
  g.translate(x, y)
  if (s !== 1) g.scale(s, s)
  glass(g, 0, 0, totalW, totalH, 11, 'rgba(14,22,36,0.68)', 'rgba(255,255,255,0.22)', true)

  for (let i = 0; i < 5; i++) {
    const broken = (mask & (1 << i)) !== 0
    const maxHp = LIMB_MAX_HP[i]
    const hp = hpArr && Number.isFinite(hpArr[i]) ? clamp(hpArr[i], 0, maxHp) : (broken ? 0 : maxHp)
    const frac = hp / maxHp
    const repairTicks = repArr && Number.isFinite(repArr[i]) ? Math.max(0, repArr[i]) : 0
    const repairFrac = repairTicks > 0 ? clamp(1 - repairTicks / LIMB_REPAIR_TICKS, 0, 1) : 0
    const cx = padX + i * (chipW + gap)
    const cy = 3
    const ch = totalH - 6

    const fill = broken
      ? `rgba(255,78,94,${(0.42 * pulse).toFixed(3)})`
      : frac < 0.999
        ? 'rgba(255,196,86,0.28)'
        : 'rgba(94,242,166,0.16)'
    const stroke = broken
      ? 'rgba(255,112,126,0.92)'
      : frac < 0.999
        ? 'rgba(255,212,118,0.82)'
        : 'rgba(142,255,204,0.45)'
    const textCol = broken ? '#ffe6ea' : frac < 0.999 ? '#fff2cc' : '#d8ffec'

    traceRoundRect(g, cx, cy, chipW, ch, 5)
    g.fillStyle = fill
    g.fill()
    g.strokeStyle = stroke
    g.lineWidth = 1
    g.stroke()

    if (repairTicks > 0 && repairFrac > 0) {
      g.fillStyle = 'rgba(255,236,178,0.78)'
      g.fillRect(cx + 2, cy + ch - 2, Math.max(1, (chipW - 4) * repairFrac), 1.5)
    } else if (!broken && frac < 0.999) {
      g.fillStyle = 'rgba(255,212,118,0.85)'
      g.fillRect(cx + 2, cy + ch - 2, Math.max(1, (chipW - 4) * frac), 1.5)
    }

    type(g, LIMB_TAGS[i], cx + chipW / 2, cy + ch / 2 + 0.5, 9, textCol, 'center', chipW - 2, true)
  }

  g.restore()
  return { left: x, top: y, right: x + totalW * s, bottom: y + totalH * s, mask }
}
