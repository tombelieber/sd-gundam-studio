import { arsenal } from './arsenal.mjs'
import { banks } from './input-state.mjs'
import { cooldowns } from './sim-constants.mjs'
import { blue, gold, red, glass, hairBar, traceRoundRect, type } from './instruments.mjs'
import { isZhLocale, normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'
import {
  isValidPlayableUnit,
  resolveActiveUltSpec,
  resolveActiveWeaponSpec,
  resolveDefenseSpec,
  resolveFormSpec
} from './unit-kit-resolver.mjs'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const resolveWeaponLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

const FALLBACK_MAX_AMMO = Object.freeze([0, 0, 12, 0, 0, 6, 8, 6, 3, 12, 12])
const FALLBACK_RELOAD_SEC = Object.freeze([1.5, 1.1, 0.75, 10, 1.5, 1.9, 1.5, 1.6, 3.0, 1.5, 1.5])
const SWARM_ACTIVE_MAX = 6.0

export function weaponMaxAmmo(id) {
  const spec = arsenal[id]
  if (Number.isFinite(spec?.maxAmmo)) return spec.maxAmmo
  return FALLBACK_MAX_AMMO[id] ?? 12
}

export function weaponReloadSec(id) {
  const spec = arsenal[id]
  if (Number.isFinite(spec?.reloadSec)) return spec.reloadSec
  return FALLBACK_RELOAD_SEC[id] ?? 1.5
}

/**
 * Zero-allocation unified reader for per-weapon independent ammo, reload progress,
 * weapon cooldowns, and DRAGOON Swarm deployment timers — with safe fallbacks to
 * legacy shared `p.ammo` so HUD works identically before and after Stream C merges.
 */
export function readWeaponState(p, id, opts = null, out = null) {
  const dst = out || {}
  const slotId = id === 9 || id === 10 ? 2 : id
  const maxAmmo = weaponMaxAmmo(slotId)
  const reloadSec = weaponReloadSec(slotId)
  const hasPerWeapon = Array.isArray(p?.weaponAmmo) && Number.isFinite(p.weaponAmmo[slotId])
  const spec = arsenal[id]
  const specCost = id === 2 && opts?.twinSalvoMode ? 2 : (spec?.cost ?? 0)
  const swarmLeft = id === 6 && Number.isFinite(p?.dragoonSwarmLeft) ? Math.max(0, p.dragoonSwarmLeft) : 0
  const swarmCd = id === 6 && Number.isFinite(p?.dragoonSwarmCd) ? Math.max(0, p.dragoonSwarmCd) : 0
  const swarmCdMax = id === 6 && Number.isFinite(p?.dragoonSwarmCdMax) && p.dragoonSwarmCdMax > 0 ? p.dragoonSwarmCdMax : 10.0
  const rawCd = Array.isArray(p?.weaponCd) && Number.isFinite(p.weaponCd[id]) ? Math.max(0, p.weaponCd[id]) : 0
  const extraCd = id === 1 && Number.isFinite(p?.heavySlashCd)
    ? Math.max(0, p.heavySlashCd)
    : (id === 3 ? Math.max(0, Number(p?.skill) || 0) : 0)
  const totalCd = Math.max(rawCd, extraCd, swarmCd)
  // Separate true weapon cooldown/lockout (Swarm CD, Heavy Slash CD, Role Skill CD, or >recovery CD)
  // from normal per-shot firing recovery so rapid fire never flashes a dark CD overlay on every bullet.
  const recoveryFloor = (id === 1 || id === 3) ? 0.04 : ((spec?.recovery ?? 0) + 0.05)
  const isLockCd = (id === 6 && swarmCd > 0.04) || totalCd > recoveryFloor
  const cd = isLockCd ? totalCd : 0
  const cdMax = id === 6 && swarmCd > 0
    ? swarmCdMax
    : id === 1
      ? (spec?.heavySlashCd || 1.1)
      : id === 3
        ? (cooldowns[p?.role] || 10)
        : Math.max(reloadSec, cd || 1)

  const hasReloadFrac = Array.isArray(p?.weaponReloadFrac) && Number.isFinite(p.weaponReloadFrac[slotId])
  let ammo = 0
  let cost = specCost
  let reloadFrac = 0
  let available = true
  let shotsLeft = 99

  if (maxAmmo <= 0) {
    ammo = 0
    cost = 0
    reloadFrac = cd > 0 && cdMax > 0 ? clamp(1 - cd / cdMax, 0, 1) : 1
    available = id === 3 ? !(cd > 0) : id === 4 ? (p?.sp ?? 0) >= 100 : true
    shotsLeft = available ? 1 : 0
  } else if (hasPerWeapon) {
    ammo = clamp(Math.floor(p.weaponAmmo[slotId]), 0, maxAmmo)
    cost = arsenal[slotId]?.maxAmmo > 0
      ? Math.min(maxAmmo, Math.max(1, specCost || 1))
      : (id === 2 && opts?.twinSalvoMode ? 2 : 1)
    reloadFrac = hasReloadFrac ? clamp(p.weaponReloadFrac[slotId], 0, 1) : 0
    available = ammo >= cost && cd <= 0 && !(p?.weaponOverheated && (p?.weapon === id || slotId === (p?.weapon === 9 || p?.weapon === 10 ? 2 : p?.weapon)))
    shotsLeft = Math.floor(ammo / Math.max(1, cost))
  } else {
    const rawAmmo = Number.isFinite(p?.ammo) ? Math.max(0, p.ammo) : maxAmmo
    cost = specCost
    available = rawAmmo >= cost && cd <= 0 && !p?.weaponOverheated
    if (arsenal[slotId]?.maxAmmo > 0) {
      // Stream C: p.ammo is already in per-weapon [0..maxAmmo] units.
      ammo = clamp(Math.floor(rawAmmo + 1e-6), 0, maxAmmo)
      reloadFrac = hasReloadFrac ? clamp(p.weaponReloadFrac[slotId], 0, 1) : 0
    } else if (id === 6) {
      const scaled = (clamp(rawAmmo, 0, 12) / 12) * maxAmmo
      ammo = clamp(Math.floor(scaled + 1e-6), 0, maxAmmo)
      reloadFrac = hasReloadFrac ? clamp(p.weaponReloadFrac[slotId], 0, 1) : (ammo < maxAmmo ? clamp(scaled - ammo, 0, 1) : 0)
    } else if (specCost > 0) {
      const divisor = Math.max(1, 12 / maxAmmo)
      ammo = clamp(Math.floor(clamp(rawAmmo, 0, 12) / divisor + 1e-6), 0, maxAmmo)
      reloadFrac = hasReloadFrac
        ? clamp(p.weaponReloadFrac[slotId], 0, 1)
        : (ammo < maxAmmo ? clamp((clamp(rawAmmo, 0, 12) - ammo * divisor) / divisor, 0, 1) : 0)
    } else {
      ammo = clamp(Math.floor(rawAmmo), 0, maxAmmo)
      reloadFrac = 0
    }
    shotsLeft = cost > 0 ? Math.floor(ammo / cost) : ammo
  }

  const level = id === 1
    ? (cd > 0 ? clamp(1 - cd / cdMax, 0, 1) : 1)
    : id === 3
      ? clamp(1 - cd / cdMax, 0, 1)
      : id === 4
        ? clamp((p?.sp || 0) / 100, 0, 1)
        : maxAmmo > 0
          ? clamp((ammo + (ammo < maxAmmo ? reloadFrac : 0)) / maxAmmo, 0, 1)
          : 1

  dst.id = id
  dst.ammo = ammo
  dst.maxAmmo = maxAmmo
  dst.cost = cost
  dst.reloadSec = reloadSec
  dst.reloadFrac = reloadFrac
  dst.cd = cd
  dst.rawCd = totalCd
  dst.cdMax = cdMax
  dst.swarmLeft = swarmLeft
  dst.swarmCd = swarmCd
  dst.swarmCdMax = swarmCdMax
  dst.available = available
  dst.hasPerWeapon = hasPerWeapon
  dst.shotsLeft = shotsLeft
  dst.low = maxAmmo > 0 && available && shotsLeft <= 1
  dst.empty = maxAmmo > 0 && !available
  dst.level = level
  return dst
}

const slotScratch = {}
const activeScratch = {}
const offBankScratch = {}
const selectScratch = {}

const white = '#faffff', frost = '#bcdaea'
const names = [null, ['DUAL BLADES', '雙刀'], ['TWIN RIFLES', '雙槍'], null, ['FULL BURST', '全彈發射'],
  ['LINKED RIFLE', '合體長槍'], ['DRAGOONS', '龍騎兵'], ['RAILGUNS', '腰部雙炮'],
  ['CORE CANNON', '胸炮'], ['RIGHT RIFLE', '右手步槍'], ['LEFT RIFLE', '左手步槍']]
const shortNames = [null, ['BLADES', '雙劍'], ['RIFLES', '步槍'], null, ['BURST', '全彈'],
  ['LINKED', '長槍'], ['DRAGOON', '龍騎兵'], ['RAILGUN', '腰砲'],
  ['CORE', '胸炮'], ['R-RIFLE', '右槍'], ['L-RIFLE', '左槍']]
const roles = [['SEED OVERDRIVE', 'SEED 覺醒'], ['BARRIER FIELD', '護盾力場'], ['REPAIR PULSE', '修復脈衝']]
const shortRoles = [['OVERDRIVE', '覺醒'], ['BARRIER', '力場'], ['REPAIR', '修復']]
const hands = [null, ['LEFT', '左'], ['RIGHT', '右'], ['BOTH', '雙臂']]
const shapes = [
  '',
  'M2 21 9 15 8 11 11 12 28 0 15 15 16 18 13 17 6 24ZM15 21 20 17 19 14 22 14 36 4 25 17 26 20 23 19 18 24Z',
  'M1 5H7L8 2H16L18 5H25V7H36V10H9V13H6L5 10H1ZM1 15H8L10 12H17L19 15H25V17H34V20H11L9 24H6L5 20H1Z',
  'M0 16 6 11 8 12 20 1 26 1 24 7 11 16 12 19 6 21 7 17ZM15 20 19 17 21 18 29 10 35 10 34 15 24 21 23 24 18 24 19 21Z',
  'M18 3 20 11 33 1 25 12 36 12 26 15 32 23 18 17 4 23 10 15 0 12 11 12 3 1 16 11Z',
  'M0 8H6L8 5H12L14 8H21L23 10H36V13H23L21 15H14L12 17H8L6 15H0ZM5 16H10L8 20H4ZM20 7H26L25 9H20Z',
  'M0 2 12 6 17 13 3 8ZM4 11 15 15 17 19 8 17ZM36 2 24 6 19 13 33 8ZM32 11 21 15 19 19 28 17ZM16 21H20L18 24Z',
  'M2 3H9L12 6H35V9H2ZM2 21H9L12 18H35V15H2ZM4 10H11V14H4Z',
  'M4 3 14 5 12 8 7 7 10 14 14 19 6 15ZM32 3 22 5 24 8 29 7 26 14 22 19 30 15ZM18 3 23 8 20 17 18 22 16 17 13 8Z',
  'M1 7H7L9 4H16L18 7H24V10H35V13H19L14 16H11L9 21H4L6 14H1Z',
  'M35 7H29L27 4H20L18 7H12V10H1V13H17L22 16H25L27 21H32L30 14H35Z',
  'M18 0 31 5 28 17 18 24 8 17 5 5ZM18 3 8 7 11 15 18 20 25 15 28 7ZM18 6 24 9 22 14 18 17 14 14 12 9Z',
  'M14 1H22V8H29V16H22V23H14V16H7V8H14Z',
  'M3 16C7 6 19 2 31 4L27 9C19 8 11 11 8 18ZM27 9 34 15 29 19 23 13Z',
  'M18 2A4 4 0 1 1 17.9 2ZM16 8H20V17H26L21 23H15L10 17H16ZM8 13H13V15H8ZM23 13H28V15H23Z'
]
const GLYPH_ID_MAP = {
  rifle: 2, salvo: 2, vulcan: 2,
  sniper: 5, cannon: 5,
  rail: 7,
  dragoon: 6, swarm: 6, spike: 6,
  saber: 1, greatsword: 1, staff: 1, kick: 1,
  chest: 8, palm: 8,
  boomerang: 13, anchor: 14
}
function localizeLabel(label, code) {
  if (!label) return ''
  if (typeof label === 'string') return label
  const en = label.en || ''
  const zh = label['zh-HK'] || label.zh || en
  return translate(en, zh, code)
}
function unitIconFor(spec, fallback = 2) {
  if (!spec) return fallback
  return GLYPH_ID_MAP[spec.glyphId] ?? fallback
}
const paths = []
export function glyph(g, id, x, y, size, color) {
  if (typeof Path2D === 'undefined' || !shapes[id]) return
  paths[id] ??= new Path2D(shapes[id])
  g.save()
  g.translate(x - size / 2, y - size / 3)
  g.scale(size / 36, size / 36)
  g.fillStyle = color
  g.fill(paths[id], 'evenodd')
  g.restore()
}

export function weaponMark(id, role, zh, unit = 0, formIdx = 0, slotIdx = 0, altMask = 0) {
  const code = resolveWeaponLang(zh)
  if (isValidPlayableUnit(unit) && unit > 0) {
    if (id === 3) {
      const pair = roles[role]
      return pair ? { name: translate(pair[0], pair[1], code), icon: role ? 10 + role : 3 } : { name: '', icon: 3 }
    }
    if (id === 4) {
      const ult = resolveActiveUltSpec(unit, formIdx, false)
      return { name: localizeLabel(ult?.label, code) || translate('FULL BURST', '全彈發射', code), icon: 4 }
    }
    const resolvedSlot = slotIdx >= 1 && slotIdx <= 3 ? slotIdx : 1
    const spec = resolveActiveWeaponSpec(unit, formIdx, resolvedSlot, altMask)
    if (spec) return { name: localizeLabel(spec.label, code), icon: unitIconFor(spec, id) }
  }
  const pair = id === 3 ? roles[role] : names[id]
  if (!pair) return { name: '', icon: 2 }
  const name = translate(pair[0], pair[1], code)
  return {name, icon: id === 3 && role ? 10 + role : id}
}

function shortLabel(id, role, zh) {
  const pair = id === 3 ? shortRoles[role] : shortNames[id]
  return translate(pair[0], pair[1], resolveWeaponLang(zh))
}

export function selection(p, opts, zh) {
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const unit = isValidPlayableUnit(opts?.unit ?? p?.unit) ? (opts?.unit ?? p?.unit) : 0
  const selected = opts.weapon ?? p.weapon
  const index = unit > 0
    ? ((opts.bank === 1 || opts.bank === 0) ? opts.bank : (p?.mobilityMode === 1 ? 1 : 0))
    : (banks[opts.bank]?.includes(selected) ? opts.bank : banks.findIndex(bank => bank.includes(selected)))
  // Guard redirects fire to the free arm. Keep the four slots pointing to
  // their real keys so the selected loadout remains clear after release.
  const id = p.guard === 1 || p.guard === 2 ? 8 + p.guard : selected
  const cover = p.guard || opts.cover || 1
  const full = p.guard === 3
  const slotIdx = opts?.slotIdx >= 1 && opts.slotIdx <= 3 ? opts.slotIdx : Math.max(1, (banks[index]?.indexOf(selected) ?? 0) + 1)
  const weapon = weaponMark(id, p.role, code, unit, index, slotIdx, opts?.altMask ?? p?.altMask ?? 0)
  const name = p.stow ? tr('STOWED', '武裝收起') : full ? tr('FULL GUARD', '雙臂防守') : weapon.name
  const ws = readWeaponState(p, id, opts, selectScratch)
  const cost = id === 2 && opts?.twinSalvoMode ? 2 : arsenal[id].cost
  const available = ws.available
  const hand = tr(hands[cover][0], hands[cover][1])
  const detail = p.stow ? tr('FIRE TO DRAW', '攻擊拔槍') :
    full ? tr('DRAINS BOOST', '消耗推進能量') :
    p.guard ? (code === 'en' ? hand + ' GUARD' : isZhLocale(code) ? hand + '臂防守' : hand + ' ' + tr('Guard', '防守')) :
    ws.swarmLeft > 0 ? `${tr('DEPLOYED', '展開中')} ${ws.swarmLeft.toFixed(1)}s` :
    ws.cd > 0 ? `CD ${ws.cd.toFixed(1)}s` :
    cost && !available ? tr('RECHARGING', '充能中') :
    cost ? (code === 'en' ? cost + (cost > 1 ? ' CELLS' : ' CELL') : tr('CELLS', '消耗') + ' ' + cost) :
    id === 1 ? tr('3-HIT COMBO', '三連擊') :
    id === 4 ? tr('SPECIAL', '必殺技') : tr('ROLE SKILL', '機體技能')
  return { id, selected, bank: index, name, available, detail, hand,
    icon: full ? 11 : weapon.icon, cost }
}

function status(p, id, zh, opts = null) {
  const code = resolveWeaponLang(zh)
  const ws = readWeaponState(p, id, opts, selectScratch)
  if (id === 1) return ws.cd > 0 ? `${ws.cd.toFixed(1)}s` : translate('MELEE', '近戰', code)
  if (id === 3) return ws.cd > 0 ? Math.ceil(ws.cd) + 's' : translate('READY', '就緒', code)
  if (id === 4) return Math.floor(p.sp) + '%'
  if (id === 6 && ws.swarmLeft > 0) return `${ws.swarmLeft.toFixed(1)}s`
  if (ws.cd > 0) return `CD ${ws.cd.toFixed(1)}s`
  return `${ws.ammo}/${ws.maxAmmo}`
}

// Modernized translucent Liquid Glass weapon capsule (zero shadowBlur for 120 Hz).
function skewCard(g, x, y, w, h, _slant, fill, stroke, lineWidth = 1.2, glow = null) {
  if (!g.beginPath) return
  glass(g, x, y, w, h, 11, fill || null, stroke || 'rgba(255,255,255,0.22)', true)
  if (glow && g.stroke) {
    const prevAlpha = g.globalAlpha
    g.globalAlpha = prevAlpha * 0.28
    g.strokeStyle = glow
    g.lineWidth = 4
    g.stroke()
    g.globalAlpha = prevAlpha
  }
  if (stroke && lineWidth > 1.4 && g.stroke) {
    g.strokeStyle = stroke
    g.lineWidth = lineWidth - 0.5
    g.stroke()
  }
}

function keyCap(g, cx, cy, label, active = false) {
  const w = label.length > 1 ? 24 : 18
  const h = 16
  glass(g, cx - w / 2, cy - h / 2, w, h, 3,
    active ? 'rgba(246,253,255,0.96)' : 'rgba(220,238,248,0.88)',
    active ? white : 'rgba(255,255,255,0.35)', false)
  type(g, label, cx, cy + 0.5, 10.5, '#0b1926', 'center', w - 2, true)
}

// Draw a crisp 4px segmented shot bar (for maxAmmo <= 8) or smooth fill bar with reload sweep.
function drawAmmoBar(g, x, y, w, h, ws, color, active) {
  if (ws.maxAmmo > 0 && ws.maxAmmo <= 8) {
    const segs = ws.maxAmmo
    const gap = segs >= 6 ? 2 : 3
    const segW = Math.max(3, (w - gap * (segs - 1)) / segs)
    for (let i = 0; i < segs; i++) {
      const sx = x + i * (segW + gap)
      traceRoundRect(g, sx, y, segW, h, h / 2)
      g.fillStyle = 'rgba(255,255,255,0.16)'
      g.fill()
      if (i < ws.ammo) {
        traceRoundRect(g, sx, y, segW, h, h / 2)
        g.fillStyle = color
        g.fill()
      } else if (i === ws.ammo && ws.reloadFrac > 0.02) {
        const pw = Math.max(h * 0.7, segW * ws.reloadFrac)
        traceRoundRect(g, sx, y, Math.min(segW, pw), h, h / 2)
        g.fillStyle = 'rgba(255,204,98,0.82)'
        g.fill()
      }
    }
    return
  }
  hairBar(g, x, y, w, h, ws.level, color, 'rgba(255,255,255,0.16)', active)
}

// Overwatch × Marvel Rivals merged bottom-center circular Ultimate Charge Ring.
export function ultRing(g, p, zh, t = 0, reduced = false, opts = null) {
  if (!g.arc) return
  const pct = Math.max(0, Math.min(100, Math.floor(p.sp || 0)))
  const ready = pct >= 100
  const pulse = ready ? (reduced ? 0.92 : 0.72 + 0.28 * Math.sin(t * 5)) : 1
  const r = 34
  const unit = isValidPlayableUnit(opts?.unit ?? p?.unit) ? (opts?.unit ?? p?.unit) : 0
  const formIdx = (opts?.bank ?? p?.mobilityMode ?? 0) | 0
  const ultSpec = unit > 0 ? resolveActiveUltSpec(unit, formIdx, Boolean(opts?.fullEx)) : null
  const isMap = ultSpec?.category === 'map-cannon'
  const isCombo = ultSpec?.category === 'single-combo'
  const ringCol = isMap ? '#ff6a58' : isCombo ? '#5de8ff' : blue
  const ringGlow = isMap ? '255,106,88' : isCombo ? '93,232,255' : '93,232,255'
  g.save()
  // Soft dark translucent core
  g.beginPath()
  g.arc(0, 0, r + 5, 0, Math.PI * 2)
  g.fillStyle = 'rgba(6,18,30,0.52)'
  g.fill()

  // Outer faint track ring
  g.beginPath()
  g.arc(0, 0, r + 4, 0, Math.PI * 2)
  g.strokeStyle = ready ? `rgba(${ringGlow},${(0.35 + 0.35 * pulse).toFixed(3)})` : 'rgba(188,218,234,0.22)'
  g.lineWidth = 1.5
  g.stroke()

  // Main progress arc
  const start = -Math.PI / 2
  const end = start + Math.PI * 2 * (pct / 100)
  g.beginPath()
  g.arc(0, 0, r - 2, 0, Math.PI * 2)
  g.strokeStyle = 'rgba(255,255,255,0.14)'
  g.lineWidth = 5
  g.stroke()

  if (pct > 0) {
    g.beginPath()
    g.arc(0, 0, r - 2, start, end)
    g.lineCap = 'round'
    if (ready) {
      const prevAlpha = g.globalAlpha
      g.globalAlpha = prevAlpha * 0.26
      g.strokeStyle = ringCol
      g.lineWidth = 10
      g.stroke()
      g.globalAlpha = prevAlpha
    }
    g.strokeStyle = ready ? ringCol : `rgba(${ringGlow},0.82)`
    g.lineWidth = 5
    g.stroke()
  }

  // Inner gold accent ring when ready
  if (ready) {
    g.beginPath()
    g.arc(0, 0, r - 9, 0, Math.PI * 2)
    g.strokeStyle = isMap
      ? `rgba(255,140,118,${(0.55 + 0.35 * pulse).toFixed(3)})`
      : `rgba(255,212,100,${(0.55 + 0.35 * pulse).toFixed(3)})`
    g.lineWidth = 2
    g.stroke()
  }

  // Center percentage + mini Full Burst glyph
  glyph(g, isMap ? 5 : isCombo ? 1 : 4, 0, -14, 15, ready ? (isMap ? '#ff9c8a' : gold) : 'rgba(188,218,234,0.7)')
  type(g, pct + '%', 0, 5, ready ? 19 : 18, white, 'center', 56, true)

  // Bottom [Q] Full Burst / dynamic Dual-Form EX pill
  const code = resolveWeaponLang(zh)
  const label = ultSpec
    ? localizeLabel(ultSpec.shortLabel || ultSpec.label, code)
    : translate('HiMAT FULL BURST', '全彈齊射', code)
  const pw = code !== 'en' ? 98 : (ultSpec ? 118 : 114)
  glass(g, -pw / 2, r + 9, pw, 20, 10,
    ready ? (isMap ? 'rgba(68,18,18,0.88)' : 'rgba(12,42,64,0.86)') : 'rgba(8,22,36,0.58)',
    ready ? (isMap ? 'rgba(255,122,104,0.9)' : 'rgba(255,216,108,0.88)') : 'rgba(255,255,255,0.2)', false)
  keyCap(g, -pw / 2 + 13, r + 19, 'Q', ready)
  type(g, label, -pw / 2 + 26, r + 19.5, 10.5, ready ? (isMap ? '#ffd9d2' : '#fff4cc') : frost, 'left', pw - 30, ready)
  g.restore()
}

function slot(g, p, item, index, selected, zh, t = 0, reduced = false, opts = null, unitSpecOverride = null) {
  const id = item[index]
  const active = unitSpecOverride ? (opts?.slotIdx ? opts.slotIdx === index + 1 : id === selected) : id === selected
  const ws = readWeaponState(p, id, opts, slotScratch)
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const isSpec = Boolean(unitSpecOverride)
  const effMaxAmmo = isSpec ? (unitSpecOverride.maxAmmo ?? 0) : ws.maxAmmo
  const swarmActive = !isSpec && id === 6 && ws.swarmLeft > 0
  const cooling = ws.cd > 0 && !swarmActive
  const funded = ws.available
  const ultReady = !isSpec && id === 4 && p.sp >= 100
  const accent = swarmActive ? gold : cooling || ws.empty ? '#ff7d6b' : ws.low ? '#ffb95c' : (!isSpec && id === 4) ? gold : active ? gold : blue
  const tint = !funded || cooling ? 'rgba(182,208,224,0.48)' : (!isSpec && id === 4) ? gold : white
  const x = -234 + index * 78, y = -66, w = 72, h = 48, slant = 10
  const pulse = (ultReady || swarmActive) ? (reduced ? 0.92 : 0.65 + 0.35 * Math.sin(t * 5.5)) : 1
  const fill = swarmActive
    ? `rgba(255,196,68,${(0.22 + 0.1 * pulse).toFixed(3)})`
    : active
      ? ((!isSpec && id === 4) ? 'rgba(255,212,100,0.34)' : 'rgba(255,212,100,0.22)')
      : ultReady
        ? `rgba(255,212,100,${(0.14 + 0.1 * pulse).toFixed(3)})`
        : cooling || ws.empty
          ? 'rgba(38,14,18,0.62)'
          : 'rgba(8,22,36,0.58)'
  const rim = swarmActive
    ? `rgba(255,218,108,${(0.65 + 0.3 * pulse).toFixed(3)})`
    : active
      ? 'rgba(255,222,126,0.95)'
      : cooling
        ? 'rgba(255,122,104,0.62)'
        : ultReady
          ? `rgba(255,214,104,${(0.5 + 0.42 * pulse).toFixed(3)})`
          : 'rgba(255,255,255,0.24)'
  skewCard(g, x, y, w, h, slant, fill, rim, active || swarmActive ? 2 : 1.1, swarmActive ? gold : active ? gold : null)

  // Independent cooldown / Swarm deployment sweep overlay inside the card
  if (swarmActive && g.fillRect) {
    const swFrac = clamp(ws.swarmLeft / SWARM_ACTIVE_MAX, 0, 1)
    const sh = Math.round((h - 10) * swFrac)
    g.save()
    traceRoundRect(g, x + 2, y + h - 8 - sh, w - 4, Math.max(2, sh), 6)
    g.fillStyle = 'rgba(255,210,88,0.20)'
    g.fill()
    g.restore()
  } else if (cooling && ws.cdMax > 0 && g.fillRect) {
    const cdFrac = clamp(ws.cd / ws.cdMax, 0, 1)
    const ch = Math.round((h - 8) * cdFrac)
    g.save()
    traceRoundRect(g, x + 2, y + 2, w - 4, Math.max(2, ch), 7)
    g.fillStyle = 'rgba(4,12,22,0.58)'
    g.fill()
    g.restore()
  }

  // Top keycap badge (1/2/3)
  keyCap(g, x + 15, y - 2, String(index + 1), active)

  // Top-right per-weapon numeric ammo count (e.g. 3/3, 6/6, 8/8, 12/12) or melee mark
  if (effMaxAmmo > 0 && !swarmActive && !cooling) {
    const ammoVal = isSpec ? Math.min(effMaxAmmo, ws.ammo) : ws.ammo
    const ammoCol = ws.empty ? '#ff8b7a' : ws.low ? '#ffca66' : active ? '#ffffff' : '#cde8f6'
    type(g, `${ammoVal}/${effMaxAmmo}`, x + w - 6, y + 9.5, 9.5, ammoCol, 'right', 38, active || ws.low || ws.empty)
  } else if ((isSpec ? unitSpecOverride.behavior === 'melee-combo' : id === 1) && !cooling) {
    type(g, '∞', x + w - 7, y + 9.5, 11, active ? '#9ef5ff' : 'rgba(186,220,238,0.72)', 'right', 20, true)
  }

  // Sniper optic micro-badge (top-left of card below keycap)
  if (isSpec ? Boolean(unitSpecOverride.scope) : id === 5) {
    glass(g, x + 4, y + 8, 22, 12, 4, 'rgba(93,232,255,0.22)', 'rgba(93,232,255,0.68)', false)
    type(g, '16×', x + 15, y + 14.5, 8, '#e8fbff', 'center', 20, true)
  } else if (isSpec && unitSpecOverride.isAlt) {
    glass(g, x + 4, y + 8, 22, 12, 4, 'rgba(255,212,100,0.24)', 'rgba(255,212,100,0.72)', false)
    type(g, 'ALT', x + 15, y + 14.5, 7.5, '#fff0b2', 'center', 20, true)
  }

  // Weapon glyph inside card (dimmed while cooling down so timer pops)
  const tone = cooling ? 'rgba(160,192,212,0.34)' : active ? white : tint
  const iconId = isSpec ? unitIconFor(unitSpecOverride, id) : (id === 3 && p.role ? 10 + p.role : id)
  glyph(g, iconId, x + w / 2, y + 23, 24, tone)

  // Independent countdown timer overlay for Swarm active or weapon CD (w1 Heavy Slash / w6 Swarm CD / reload lock)
  if (swarmActive) {
    type(g, `${ws.swarmLeft.toFixed(1)}s`, x + w / 2, y + 22, 13.5, '#fff0b2', 'center', w - 8, true)
    type(g, tr('DEPLOYED', '展開中'), x + w / 2, y + 34, 8, gold, 'center', w - 8, true)
  } else if (cooling) {
    const label = id === 6 ? `CD ${ws.cd.toFixed(1)}s` : `${ws.cd.toFixed(1)}s`
    type(g, label, x + w / 2, y + 24, 13, '#ffb8a8', 'center', w - 8, true)
  }

  // Crisp 4px segmented/fill ammo or CD bar along bottom inside edge
  const barColor = swarmActive ? gold : cooling ? '#ff8b7a' : active ? gold : accent
  if (swarmActive) {
    hairBar(g, x + 6, y + h - 7, w - 12, 4, clamp(ws.swarmLeft / SWARM_ACTIVE_MAX, 0, 1), gold, 'rgba(255,255,255,0.16)', true)
  } else if (cooling) {
    hairBar(g, x + 6, y + h - 7, w - 12, 4, clamp(1 - ws.cd / Math.max(0.1, ws.cdMax), 0, 1), '#ff927a', 'rgba(255,255,255,0.16)', false)
  } else {
    drawAmmoBar(g, x + 6, y + h - 7, w - 12, 4, ws, barColor, active)
  }

  // Clear readable weapon name directly underneath the card
  const slotCaption = isSpec ? localizeLabel(unitSpecOverride.shortLabel || unitSpecOverride.label, code) : shortLabel(id, p.role, zh)
  type(g, slotCaption, x + w / 2, y + h + 11, 11.5, active ? white : 'rgba(220,238,248,0.84)', 'center', w + 4, active)
}

// Compact secondary-bank mini-indicator above [R] showing off-bank weapon CDs/ammo recharging.
function drawOffBankIndicator(g, p, bank, opts, zh, unit = 0) {
  const otherBank = bank === 0 ? 1 : 0
  const items = banks[otherBank]
  if (!items || !g.beginPath) return
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const x = -312, y = -94, w = 70, h = 22
  glass(g, x, y, w, h, 7, 'rgba(6,18,30,0.52)', 'rgba(148,218,245,0.26)', false)
  const otherForm = unit > 0 ? resolveFormSpec(unit, otherBank) : null
  const otherLabel = otherForm
    ? localizeLabel(otherForm.shortLabel || otherForm.label, code)
    : (otherBank === 1 ? tr('WOL', '光之翼') : tr('HVY', '遠程'))
  type(g, otherLabel, x + w / 2, y + 6.5, 7.5, 'rgba(182,216,236,0.78)', 'center', w - 6, true)
  const slotW = 18, gap = 4, startX = x + 5
  for (let i = 0; i < 3; i++) {
    const id = items[i]
    const ws = readWeaponState(p, id, opts, offBankScratch)
    const sx = startX + i * (slotW + gap)
    const isSwarm = id === 6 && ws.swarmLeft > 0
    const isCd = ws.cd > 0 && !isSwarm
    const fillFrac = isSwarm
      ? clamp(ws.swarmLeft / SWARM_ACTIVE_MAX, 0, 1)
      : isCd
        ? clamp(1 - ws.cd / Math.max(0.1, ws.cdMax), 0, 1)
        : ws.level
    const col = isSwarm ? gold : isCd || ws.empty ? '#ff7d6b' : ws.low ? '#ffc864' : blue
    hairBar(g, sx, y + 13.5, slotW, 4, fillFrac, col, 'rgba(255,255,255,0.16)', isSwarm)
  }
}

function shieldCard(g, p, opts, zh, hidePassive = false) {
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const brace = p.guard > 0
  const passive = !hidePassive && (opts?.passiveShield || 0) > 0
  const active = brace || passive
  const x = -74, y = -138, w = 68, h = 42, slant = 10
  const fill = brace ? 'rgba(93,232,255,0.34)' : passive ? 'rgba(93,232,255,0.20)' : 'rgba(8,22,36,0.48)'
  const rim = active ? 'rgba(140,243,255,0.92)' : 'rgba(255,255,255,0.24)'
  skewCard(g, x, y, w, h, slant, fill, rim, active ? 2 : 1.1, active ? blue : null)
  keyCap(g, x + w / 2, y - 2, 'E', active)
  glyph(g, 11, x + w / 2, y + 17, 21, active ? white : frost)
  type(g, brace ? tr('BLOCK', '正面格擋') : tr('GUARD', '開關舉盾'), x + w / 2, y + 33, 10, active ? white : frost, 'center', 58)
  if (!hidePassive) {
    const sub = brace
      ? tr('E OFF · G SIDE', 'E 收盾 · G 側盾')
      : passive
        ? tr('G SIDE ON', 'G 側盾開')
        : tr('G SIDE OFF', 'G 側盾關')
    type(g, sub, x + w / 2, y + h + 9, 9.5, active ? blue : 'rgba(188,218,234,0.72)', 'center', 86)
  }
}

function roleSkillCard(g, p, zh, t = 0, reduced = false) {
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const cd = Math.max(0, Number(p.skill) || 0)
  const maxCd = cooldowns[p.role] || 10
  const od = Math.max(0, Number(p.overdrive) || 0) > 0
  const ready = cd <= 0
  const x = -152, y = -138, w = 70, h = 42
  const fill = od
    ? 'rgba(24,126,158,0.44)'
    : ready
      ? 'rgba(12,56,82,0.42)'
      : 'rgba(8,22,36,0.52)'
  const pulse = od ? (reduced ? 0.9 : 0.65 + 0.35 * Math.sin(t * 9)) : 1
  const rim = od
    ? `rgba(255,216,108,${(0.65 + 0.3 * pulse).toFixed(2)})`
    : ready
      ? 'rgba(110,238,255,0.82)'
      : 'rgba(255,255,255,0.2)'
  skewCard(g, x, y, w, h, 10, fill, rim, od || ready ? 1.8 : 1.1, od ? gold : ready ? blue : null)
  keyCap(g, x + w / 2, y - 2, 'F', ready || od)
  glyph(g, p.role ? 10 + p.role : 3, x + w / 2, y + 17, 20, od ? gold : ready ? white : frost)
  const label = od ? tr('ACTIVE', '啟動中') : ready ? shortLabel(3, p.role, code) : Math.ceil(cd) + 's'
  type(g, label, x + w / 2, y + 33, 9.5, od ? '#fff2be' : ready ? '#d4f7ff' : frost, 'center', 60, od)
  hairBar(g, x + 6, y + h - 5, w - 12, 2.5, od ? Math.min(1, p.overdrive / 5) : 1 - cd / maxCd, od ? gold : blue, 'rgba(255,255,255,0.14)', od)
}

function altHintBadge(g, hasScope, zh, t = 0, reduced = false, autoLock = true) {
  if (!g.beginPath) return
  if (!hasScope && !autoLock) return
  const pair = hasScope
    ? ['SNIPE · 16×', '狙擊鏡 16×']
    : ['SOFT AIM', '按住輔助自瞄']
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const pulse = reduced ? 0.7 : 0.55 + 0.45 * Math.sin(t * 3.8)
  const w = code !== 'en' ? 148 : 142
  const h = 28
  const x = -434
  const y = -122
  g.save()
  glass(g, x, y, w, h, 14, 'rgba(8,24,42,0.72)', `rgba(95,240,255,${(0.45 + 0.35 * pulse).toFixed(3)})`, false)
  // Miniature mouse icon with glowing right-click button
  const mx = x + 15, my = y + 6.5
  g.beginPath()
  g.roundRect(mx - 6, my, 12, 15, 5)
  g.strokeStyle = 'rgba(210,242,255,0.85)'
  g.lineWidth = 1.2
  g.stroke()
  g.beginPath()
  g.roundRect(mx + 0.5, my + 0.8, 5, 6.5, [0, 4, 0, 0])
  g.fillStyle = '#5ff0ff'
  g.fill()
  g.beginPath()
  g.moveTo(mx, my + 1)
  g.lineTo(mx, my + 7.5)
  g.moveTo(mx - 5.5, my + 7.5)
  g.lineTo(mx + 5.5, my + 7.5)
  g.strokeStyle = 'rgba(210,242,255,0.55)'
  g.lineWidth = 0.9
  g.stroke()
  keyCap(g, x + 41, y + 14, tr('RMB', '右鍵'), true)
  type(g, tr(pair[0], pair[1]), x + 60, y + 14.5, 10.5, '#f4fcff', 'left', w - 64, true)
  g.restore()
}

export function weapons(g, p, zh, opts, t = 0) {
  const pick = selection(p, opts, zh)
  const { id, bank } = pick
  const ws = readWeaponState(p, id, opts, activeScratch)
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const guarded = p.guard === 3
  const hasAmmo = ws.maxAmmo > 0 && !guarded

  const unit = isValidPlayableUnit(opts?.unit ?? p?.unit) ? (opts?.unit ?? p?.unit) : 0
  const defSpec = resolveDefenseSpec(unit)
  const altMask = opts?.altMask ?? p?.altMask ?? 0
  const activeSlotIdx = Math.max(1, banks[bank]?.indexOf(pick.selected) + 1 || 1)
  const activeUnitSpec = unit > 0 ? resolveActiveWeaponSpec(unit, bank, activeSlotIdx, altMask) : null
  const hasScope = unit > 0
    ? Boolean(activeUnitSpec?.scope || activeUnitSpec?.behavior === 'hitscan-sniper')
    : pick.selected === 5

  // Contextual Liquid Glass RMB indicator (W5/M2000 16x Scope / all other weapons Hold-RMB Soft Auto-Aim)
  if (!p.stow && !p.guard && !(opts?.scope?.open > 0.35)) {
    altHintBadge(g, hasScope, zh, t, !!opts?.reduced, opts?.autoLock !== false)
  }

  // Big floating Marvel Rivals / Overwatch active-weapon readout cleanly aligned above Card 1
  // (x = -234..-160 -> 8px gutter clear of drawOffBankIndicator [-312..-242] and [F] Role Skill [-152..-82]).
  if (id === 6 && ws.swarmLeft > 0) {
    type(g, `${tr('SWARM', '包圍')} ${ws.swarmLeft.toFixed(1)}s`, -160, -112, 20, gold, 'right', 84, true)
    hairBar(g, -234, -92, 74, 5, clamp(ws.swarmLeft / SWARM_ACTIVE_MAX, 0, 1), gold, 'rgba(255,255,255,0.16)', true)
  } else if (ws.cd > 0 && hasAmmo) {
    type(g, `CD ${ws.cd.toFixed(1)}s`, -160, -112, 22, '#ff9c8a', 'right', 84, true)
    hairBar(g, -234, -92, 74, 5, clamp(1 - ws.cd / Math.max(0.1, ws.cdMax), 0, 1), '#ff8e78', 'rgba(255,255,255,0.16)', false)
  } else if (hasAmmo) {
    const numCol = ws.empty ? '#ff7d6b' : ws.low ? '#ffc864' : white
    type(g, String(ws.ammo), -194, -112, 32, numCol, 'right', 46, true)
    type(g, `/ ${ws.maxAmmo}`, -160, -108, 14, 'rgba(220,238,248,0.82)', 'right', 34)
    const cells = Math.min(ws.maxAmmo, 12)
    const totalW = 74
    const gap = cells >= 8 ? 2 : 4
    const cellW = Math.max(3, (totalW - gap * (cells - 1)) / cells)
    const x0 = -234
    for (let i = 0; i < cells; i++) {
      const cx = x0 + i * (cellW + gap)
      traceRoundRect(g, cx, -92, cellW, 5.5, 2.5)
      g.fillStyle = 'rgba(255,255,255,0.16)'
      g.fill()
      if (i < ws.ammo) {
        traceRoundRect(g, cx, -92, cellW, 5.5, 2.5)
        g.fillStyle = numCol
        g.fill()
      } else if (i === ws.ammo && ws.reloadFrac > 0.02) {
        traceRoundRect(g, cx, -92, Math.max(3, cellW * ws.reloadFrac), 5.5, 2.5)
        g.fillStyle = '#ffcc62'
        g.fill()
      }
    }
  } else {
    const reading = guarded ? Math.round(p.shieldHp ?? 0) + '/' + (p.maxShieldHp ?? 180) : status(p, id, zh, opts)
    const color = guarded ? (p.shieldBroken ? '#ff988c' : '#8ef2ff') : (id === 4 ? gold : ws.cd > 0 ? '#ffb870' : white)
    type(g, reading, -160, -108, 22, color, 'right', 84, true)
  }

  // Dedicated [F] Role Skill card + [E] Shield Toggle card stacked cleanly above-right
  roleSkillCard(g, p, zh, t, !!opts?.reduced)
  shieldCard(g, p, opts, zh, Boolean(defSpec?.hidePassiveSlot))

  // Compact secondary-bank mini-indicator right above [R]
  drawOffBankIndicator(g, p, bank, opts, zh, unit)

  // Compact [R] Dual-Mode Switcher (Bank 0 Heavy / Bank 1 光之翼 / Griffon / DRAGOON)
  const wol = bank === 1
  const formSpec = unit > 0 ? resolveFormSpec(unit, bank) : null
  const formLabel = formSpec
    ? localizeLabel(formSpec.shortLabel || formSpec.label, code)
    : (wol ? tr('WOL', '光之翼') : tr('HEAVY', '遠程'))
  const bx = -312, by = -66, bw = 70, bh = 48, slant = 10
  skewCard(g, bx, by, bw, bh, slant,
    wol ? 'rgba(18,128,210,0.48)' : 'rgba(8,22,36,0.48)',
    wol ? 'rgba(98,236,255,0.94)' : 'rgba(93,232,255,0.34)',
    wol ? 1.9 : 1.1,
    wol ? blue : null)
  keyCap(g, bx + bw / 2, by - 2, 'R', wol)
  type(g, formLabel, bx + bw / 2, by + 22, wol ? 12 : 12.5, wol ? '#e8fbff' : white, 'center', 58, true)
  for (let i = 0; i < 2; i++) {
    hairBar(g, bx + 17 + i * 20, by + bh - 8, 14, 2.5, 1, i === bank ? blue : 'rgba(255,255,255,0.22)', null, i === bank)
  }
  type(g, wol ? tr('SPD +18%', '機動 +18%') : tr('MODE', '型態'), bx + bw / 2, by + bh + 11, 10, wol ? '#9ff2ff' : frost, 'center', 66)

  // 3 independent per-weapon cards for the active bank
  for (let i = 0; i < 3; i++) {
    const unitSpec = unit > 0 ? resolveActiveWeaponSpec(unit, bank, i + 1, altMask) : null
    slot(g, p, banks[bank], i, pick.selected, zh, t, !!opts?.reduced, opts, unitSpec)
  }
}

// Above touch controls, leave the control strip to show the four slot icons.
// The only changing numbers are HP, boost, the active resource and special.
export function compact(g, p, zh, flight, opts, stack = false, hitFx = null) {
  const code = resolveWeaponLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const { id, name, available } = selection(p, opts, code)
  const low = p.hp < .27 * p.maxHp
  const healing = Boolean(p.autoHealing) && p.hp > 0 && p.hp < p.maxHp
  const hitFlash = hitFx && hitFx.hitFlash > 0.02 ? hitFx.hitFlash : 0
  const shakeX = hitFx && hitFx.shakeX ? hitFx.shakeX * 0.7 : 0
  const trailFrac = hitFx && Number.isFinite(hitFx.trailFrac) ? hitFx.trailFrac : (p.hp / Math.max(1, p.maxHp))
  const holding = Boolean(hitFx && hitFx.holding)
  const tone = hitFlash > 0.3 ? '#ff8b7d' : low ? '#ff6255' : healing ? '#5ef2a6' : white
  const rim = hitFlash > 0.05 ? `rgba(255,92,82,${(0.32 + 0.58 * hitFlash).toFixed(2)})` : 'rgba(255,255,255,0.18)'
  const bg = hitFlash > 0.05 ? `rgba(${Math.round(7 + 58 * hitFlash)},18,28,0.62)` : null
  if (stack) {
    glass(g, -146 + shakeX, 0, 146, 42, 13, bg, rim, true)
    glass(g, -146, 46, 146, 42, 13)
  } else glass(g, -146 + shakeX, 0, 290, 42, 14, bg, rim, true)
  if (flight) {
    const speed = Math.round(Math.hypot(p.vx, p.vy, p.vz) * 18)
    type(g, speed + ' km/h', -131, 13, 15, white, 'left')
    type(g, tr('ALT ', '高度 ') + Math.round(5 * (p.y + 3)) + ' m', -131, 29, 13, blue, 'left')
  } else {
    type(g, Math.round(p.hp) + (healing ? ' +' : ' HP'), -132 + shakeX, 13, 14, tone, 'left', 48)
    if (trailFrac > p.hp / Math.max(1, p.maxHp) + 0.004) {
      hairBar(g, -82 + shakeX, 10, 68, 6, trailFrac, holding ? 'rgba(255,255,255,0.92)' : 'rgba(255,168,128,0.75)', 'rgba(255,255,255,0.16)', false)
      hairBar(g, -82 + shakeX, 10, 68, 6, p.hp / Math.max(1, p.maxHp), tone, null, low || healing || hitFlash > 0.2)
    } else {
      hairBar(g, -82 + shakeX, 10, 68, 6, p.hp / Math.max(1, p.maxHp), tone, 'rgba(255,255,255,0.16)', low || healing)
    }
    if (hitFx && hitFx.lastDmg > 0 && hitFx.hitAge >= 0 && hitFx.hitAge < 0.72) {
      const a = clamp(1 - hitFx.hitAge / 0.72, 0, 1)
      const rise = opts?.reduced ? 0 : hitFx.hitAge * 12
      if (g.save) { g.save(); g.globalAlpha = a }
      type(g, `-${hitFx.lastDmg}`, -16 + shakeX, -6 - rise, 11.5, '#ff8e80', 'right', 42, true)
      if (g.restore) g.restore()
    }
    type(g, tr('BOOST', '推進'), -132 + shakeX, 29, 12, blue, 'left')
    hairBar(g, -82 + shakeX, 26, 68, 5, p.boost / 100, p.boost < 20 ? gold : blue, 'rgba(255,255,255,0.16)', p.boost < 20)
  }
  if (stack) g.translate(-136, 46)
  const label = p.guard === 3 ? String(Math.round(p.shieldHp ?? 0)) : status(p, id, code, opts)
  type(g, name, 0, 13, 14, white, 'left', 90)
  type(g, label, 131, 13, 14, available ? blue : gold, 'right', 44)
  type(g, tr('FULL BURST', '全彈發射'), -2, 29, 11.5, gold, 'left', 54)
  type(g, Math.floor(p.sp) + '%', 132, 29, 12, gold, 'right', 36)
  hairBar(g, 56, 26.5, 36, 5, p.sp / 100, gold, 'rgba(255,212,100,0.22)', p.sp >= 100)
}
