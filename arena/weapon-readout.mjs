import { arsenal } from './arsenal.mjs'
import { banks } from './input-state.mjs'
import { cooldowns } from './sim-combat.mjs'
import { blue, gold, glass, hairBar, type } from './instruments.mjs'

const white = '#faffff', frost = '#bcdaea'
const names = [null, ['DUAL BLADES', '雙刀'], ['TWIN RIFLES', '雙槍'], null, ['FULL BURST', '全彈發射'],
  ['LINKED RIFLE', '合體長槍'], ['DRAGOONS', '龍騎兵'], ['RAILGUNS', '腰部雙炮'],
  ['CORE CANNON', '胸炮'], ['RIGHT RIFLE', '右手步槍'], ['LEFT RIFLE', '左手步槍']]
const shortNames = [null, ['BLADES', '雙劍'], ['RIFLES', '步槍'], null, ['BURST', '全彈'],
  ['LINKED', '長槍'], ['DRAGOON', '龍騎兵'], ['RAILGUN', '腰砲'],
  ['CORE', '胸炮'], ['R-RIFLE', '右槍'], ['L-RIFLE', '左槍']]
const roles = [['WING SALVO', '追蹤齊射'], ['BARRIER FIELD', '護盾力場'], ['REPAIR PULSE', '修復脈衝']]
const shortRoles = [['SALVO', '追蹤'], ['BARRIER', '力場'], ['REPAIR', '修復']]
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
  'M14 1H22V8H29V16H22V23H14V16H7V8H14Z'
]
const paths = []
export function glyph(g, id, x, y, size, color) {
  paths[id] ??= new Path2D(shapes[id])
  g.save()
  g.translate(x - size / 2, y - size / 3)
  g.scale(size / 36, size / 36)
  g.fillStyle = color
  g.fill(paths[id], 'evenodd')
  g.restore()
}

export function weaponMark(id, role, zh) {
  const name = (id === 3 ? roles[role] : names[id])[+zh]
  return {name, icon: id === 3 && role ? 10 + role : id}
}

function shortLabel(id, role, zh) {
  return (id === 3 ? shortRoles[role] : shortNames[id])[+zh]
}

export function selection(p, opts, zh) {
  const selected = opts.weapon ?? p.weapon
  const index = banks[opts.bank]?.includes(selected) ? opts.bank : banks.findIndex(bank => bank.includes(selected))
  // Guard redirects fire to the free arm. Keep the four slots pointing to
  // their real keys so the selected loadout remains clear after release.
  const id = p.guard === 1 || p.guard === 2 ? 8 + p.guard : selected
  const cover = p.guard || opts.cover || 1
  const full = p.guard === 3
  const weapon = weaponMark(id, p.role, zh)
  const name = p.stow ? (zh ? '武裝收起' : 'STOWED') : full ? (zh ? '雙臂防守' : 'FULL GUARD') : weapon.name
  const cost = arsenal[id].cost
  const available = id === 3 ? !p.skill : id === 4 ? p.sp >= 100 : p.ammo >= cost
  const hand = hands[cover][+zh]
  const detail = p.stow ? (zh ? '攻擊拔槍' : 'FIRE TO DRAW') :
    full ? (zh ? '消耗推進能量' : 'DRAINS BOOST') :
    p.guard ? (zh ? hand + '臂防守' : hand + ' GUARD') :
    cost && !available ? (zh ? '充能中' : 'RECHARGING') :
    cost ? (zh ? '消耗 ' + cost + ' 格' : cost + (cost > 1 ? ' CELLS' : ' CELL')) :
    id === 1 ? (zh ? '三連擊' : '3-HIT COMBO') :
    id === 4 ? (zh ? '必殺技' : 'SPECIAL') : (zh ? '機體技能' : 'ROLE SKILL')
  return { id, selected, bank: index, name, available, detail, hand,
    icon: full ? 11 : weapon.icon, cost }
}

function status(p, id, zh) {
  if (id === 1) return zh ? '近戰' : 'MELEE'
  if (id === 3) return p.skill > 0 ? Math.ceil(p.skill) + 's' : zh ? '就緒' : 'READY'
  if (id === 4) return Math.floor(p.sp) + '%'
  return String(p.ammo)
}

function skewCard(g, x, y, w, h, slant, fill, stroke, lineWidth = 1.2, glow = null) {
  if (!g.beginPath) return
  g.save()
  g.beginPath()
  g.moveTo(x + slant, y)
  g.lineTo(x + w + slant, y)
  g.lineTo(x + w, y + h)
  g.lineTo(x, y + h)
  g.closePath()
  if (fill) {
    g.fillStyle = fill
    g.fill()
  }
  if (stroke) {
    if (glow) {
      g.shadowColor = glow
      g.shadowBlur = 12
    }
    g.strokeStyle = stroke
    g.lineWidth = lineWidth
    g.stroke()
  }
  g.restore()
}

function keyCap(g, cx, cy, label, active = false) {
  const w = label.length > 1 ? 24 : 18
  const h = 16
  glass(g, cx - w / 2, cy - h / 2, w, h, 3,
    active ? 'rgba(246,253,255,0.96)' : 'rgba(220,238,248,0.88)',
    active ? white : 'rgba(255,255,255,0.35)', false)
  type(g, label, cx, cy + 0.5, 10.5, '#0b1926', 'center', w - 2, true)
}

// Overwatch × Marvel Rivals merged bottom-center circular Ultimate Charge Ring.
export function ultRing(g, p, zh, t = 0, reduced = false) {
  if (!g.arc) return
  const pct = Math.max(0, Math.min(100, Math.floor(p.sp || 0)))
  const ready = pct >= 100
  const pulse = ready ? (reduced ? 0.92 : 0.72 + 0.28 * Math.sin(t * 5)) : 1
  const r = 34
  g.save()
  // Soft dark translucent core
  g.beginPath()
  g.arc(0, 0, r + 5, 0, Math.PI * 2)
  g.fillStyle = 'rgba(6,18,30,0.52)'
  g.fill()

  // Outer faint track ring
  g.beginPath()
  g.arc(0, 0, r + 4, 0, Math.PI * 2)
  g.strokeStyle = ready ? `rgba(93,232,255,${(0.35 + 0.35 * pulse).toFixed(3)})` : 'rgba(188,218,234,0.22)'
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
    g.save()
    if (ready) {
      g.shadowColor = blue
      g.shadowBlur = 14
    }
    g.beginPath()
    g.arc(0, 0, r - 2, start, end)
    g.strokeStyle = ready ? blue : 'rgba(93,232,255,0.82)'
    g.lineWidth = 5
    g.lineCap = 'round'
    g.stroke()
    g.restore()
  }

  // Inner gold accent ring when ready
  if (ready) {
    g.beginPath()
    g.arc(0, 0, r - 9, 0, Math.PI * 2)
    g.strokeStyle = `rgba(255,212,100,${(0.55 + 0.35 * pulse).toFixed(3)})`
    g.lineWidth = 2
    g.stroke()
  }

  // Center percentage + mini Full Burst glyph
  glyph(g, 4, 0, -14, 15, ready ? gold : 'rgba(188,218,234,0.7)')
  type(g, pct + '%', 0, 5, ready ? 19 : 18, white, 'center', 56, true)

  // Bottom [Q] Full Burst pill
  const label = zh ? '全彈發射' : 'FULL BURST'
  const pw = zh ? 84 : 96
  glass(g, -pw / 2, r + 9, pw, 20, 10,
    ready ? 'rgba(12,42,64,0.82)' : 'rgba(8,22,36,0.58)',
    ready ? 'rgba(93,232,255,0.72)' : 'rgba(255,255,255,0.2)', false)
  keyCap(g, -pw / 2 + 13, r + 19, 'Q', ready)
  type(g, label, -pw / 2 + 26, r + 19.5, 11, ready ? white : frost, 'left', pw - 30)
  g.restore()
}

function slot(g, p, item, index, selected, zh, t = 0, reduced = false) {
  const id = item[index]
  const active = id === selected
  const level = id === 1 ? 1 : id === 3 ? 1 - p.skill / cooldowns[p.role] : id === 4 ? p.sp / 100 : p.ammo / 12
  const funded = id === 3 || id === 4 ? level >= 1 : p.ammo >= arsenal[id].cost
  const ultReady = id === 4 && p.sp >= 100
  const accent = id === 4 ? gold : active ? gold : blue
  const tint = !funded ? 'rgba(182,208,224,0.55)' : id === 4 ? gold : white
  const x = -278 + index * 70, y = -62, w = 62, h = 44, slant = 10
  const pulse = ultReady ? (reduced ? 0.92 : 0.65 + 0.35 * Math.sin(t * 5)) : 1
  const fill = active
    ? (id === 4 ? 'rgba(255,212,100,0.34)' : 'rgba(255,212,100,0.22)')
    : ultReady
      ? `rgba(255,212,100,${(0.14 + 0.1 * pulse).toFixed(3)})`
      : 'rgba(8,22,36,0.56)'
  const rim = active
    ? 'rgba(255,222,126,0.95)'
    : ultReady
      ? `rgba(255,214,104,${(0.5 + 0.42 * pulse).toFixed(3)})`
      : 'rgba(255,255,255,0.24)'
  skewCard(g, x, y, w, h, slant, fill, rim, active ? 2 : 1.1, active ? gold : null)
  // Top keycap badge (1/2/3/4)
  keyCap(g, x + w / 2 + slant, y - 2, String(index + 1), active)
  // Weapon glyph inside card
  const tone = active ? white : tint
  glyph(g, id === 3 && p.role ? 10 + p.role : id, x + w / 2 + slant * 0.5, y + 20, 26, tone)
  // Slim progress hairBar along bottom inside edge
  hairBar(g, x + 6, y + h - 6, w - 10, 2.5, level, active ? gold : accent, 'rgba(255,255,255,0.16)', ultReady || active)
  // Clear readable weapon name directly underneath the card
  type(g, shortLabel(id, p.role, zh), x + w / 2, y + h + 11, 11.5, active ? white : 'rgba(220,238,248,0.84)', 'center', w + 6, active)
}

function shieldCard(g, p, opts, zh) {
  const brace = p.guard > 0
  const passive = (opts?.passiveShield || 0) > 0
  const active = brace || passive
  const side = p.guard || opts?.passiveShield || opts?.cover || 1
  const x = -72, y = -126, w = 64, h = 40, slant = 10
  const fill = brace ? 'rgba(93,232,255,0.36)' : passive ? 'rgba(93,232,255,0.22)' : 'rgba(8,22,36,0.56)'
  const rim = active ? 'rgba(140,243,255,0.95)' : 'rgba(255,255,255,0.24)'
  skewCard(g, x, y, w, h, slant, fill, rim, active ? 2 : 1.1, active ? blue : null)
  keyCap(g, x + w / 2 + slant, y - 2, brace ? 'E' : 'F', active)
  glyph(g, 11, x + w / 2 + slant * 0.5, y + 17, 21, active ? white : frost)
  type(g, brace ? (zh ? '正面擋' : 'BRACE') : (zh ? '光束盾' : 'SHIELD'), x + w / 2 + slant * 0.35, y + 32, 10, active ? white : frost, 'center', 54)
  const mode = side === 1 ? 'L' : side === 2 ? 'R' : 'BOTH'
  const sub = brace
    ? (zh ? '正面防禦 · ' + (side === 1 ? '左' : side === 2 ? '右' : '雙') : 'FRONT · ' + mode)
    : passive
      ? (zh ? (side === 1 ? '左盾 ON' : side === 2 ? '右盾 ON' : '雙盾 ON') + ' · E擋' : mode + ' ON · E')
      : (zh ? 'G ' + (side === 1 ? '左' : side === 2 ? '右' : '雙') + ' · E擋' : 'G ' + mode + ' · E')
  type(g, sub, x + w / 2, y + h + 9, 9.5, active ? blue : 'rgba(188,218,234,0.72)', 'center', 82)
}

export function weapons(g, p, zh, opts, t = 0) {
  const pick = selection(p, opts, zh)
  const { id, cost, available, bank } = pick
  const guarded = p.guard === 3
  const ammo = cost && !guarded
  const x = -346

  // Big floating Marvel Rivals / Overwatch ammo readout above the weapon cards
  if (ammo) {
    type(g, String(p.ammo), -134, -108, 36, available ? white : '#ffab72', 'right', 64, true)
    type(g, '/ 12', -98, -104, 16, 'rgba(220,238,248,0.8)', 'right', 36)
    // Segmented ammo cells under 12 / 12
    const cells = 6, filled = Math.ceil((p.ammo / 12) * cells)
    for (let i = 0; i < cells; i++) {
      skewCard(g, -188 + i * 15, -88, 11, 5, 3,
        i < filled ? (available ? white : '#ffab72') : 'rgba(255,255,255,0.18)', null, 0)
    }
  } else {
    const reading = guarded ? Math.floor(p.boost) + '%' : status(p, id, zh)
    type(g, reading, -98, -104, 26, id === 4 ? gold : white, 'right', 110, true)
  }

  // Dedicated [F] Shield Toggle card stacked cleanly above-right
  shieldCard(g, p, opts, zh)

  // Compact [R] Loadout Bank Switcher (換裝 A/B/C) on the left edge of the 4 cards
  const bx = x, by = -62, bw = 56, bh = 44, slant = 10
  skewCard(g, bx, by, bw, bh, slant, 'rgba(8,22,36,0.52)', 'rgba(93,232,255,0.34)', 1.1)
  keyCap(g, bx + bw / 2 + slant, by - 2, 'R', false)
  type(g, 'ABC'[bank], bx + bw / 2 + slant * 0.45, by + 20, 17, white, 'center', 36, true)
  for (let i = 0; i < 3; i++) {
    hairBar(g, bx + 9 + i * 13, by + bh - 8, 9, 2.5, 1, i === bank ? blue : 'rgba(255,255,255,0.22)', null, i === bank)
  }
  type(g, zh ? '換裝' : 'BANK', bx + bw / 2, by + bh + 11, 11, frost, 'center', 54)

  // 4 slanted weapon cards with icons & readable names underneath
  for (let i = 0; i < 4; i++) slot(g, p, banks[bank], i, pick.selected, zh, t, !!opts?.reduced)
}

// Above touch controls, leave the control strip to show the four slot icons.
// The only changing numbers are HP, boost, the active resource and special.
export function compact(g, p, zh, flight, opts, stack = false) {
  const { id, name, available } = selection(p, opts, zh)
  const low = p.hp < .27 * p.maxHp
  const tone = low ? '#ff6255' : white
  if (stack) {
    glass(g, -146, 0, 146, 42, 13)
    glass(g, -146, 46, 146, 42, 13)
  } else glass(g, -146, 0, 290, 42, 14)
  if (flight) {
    const speed = Math.round(Math.hypot(p.vx, p.vy, p.vz) * 18)
    type(g, speed + ' km/h', -131, 13, 15, white, 'left')
    type(g, (zh ? '高度 ' : 'ALT ') + Math.round(5 * (p.y + 3)) + ' m', -131, 29, 13, blue, 'left')
  } else {
    type(g, p.hp + ' HP', -132, 13, 14, tone, 'left', 48)
    hairBar(g, -82, 10, 68, 6, p.hp / p.maxHp, tone, 'rgba(255,255,255,0.16)', low)
    type(g, zh ? '推進' : 'BOOST', -132, 29, 12, blue, 'left')
    hairBar(g, -82, 26, 68, 5, p.boost / 100, p.boost < 20 ? gold : blue, 'rgba(255,255,255,0.16)', p.boost < 20)
  }
  if (stack) g.translate(-136, 46)
  const label = p.guard === 3 ? Math.floor(p.boost) + '%' : status(p, id, zh)
  type(g, name, 0, 13, 14, white, 'left', 90)
  type(g, label, 131, 13, 14, available ? blue : gold, 'right', 38)
  type(g, zh ? '全彈發射' : 'FULL BURST', -2, 29, 11.5, gold, 'left', 54)
  type(g, Math.floor(p.sp) + '%', 132, 29, 12, gold, 'right', 36)
  hairBar(g, 56, 26.5, 36, 5, p.sp / 100, gold, 'rgba(255,212,100,0.22)', p.sp >= 100)
}
