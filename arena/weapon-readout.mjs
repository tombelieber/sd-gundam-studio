import { arsenal } from './arsenal.mjs'
import { banks } from './input-state.mjs'
import { cooldowns } from './sim-combat.mjs'
import { blue, gold, ink, plate, red, type } from './instruments.mjs'

const white = '#faffff', frost = '#bcdaea'
const names = [null, ['DUAL BLADES', '雙刀'], ['TWIN RIFLES', '雙槍'], null, ['FULL BURST', '全彈發射'],
  ['LINKED RIFLE', '合體長槍'], ['DRAGOONS', '龍騎兵'], ['RAILGUNS', '腰部雙炮'],
  ['CORE CANNON', '胸炮'], ['RIGHT RIFLE', '右手步槍'], ['LEFT RIFLE', '左手步槍']]
const roles = [['WING SALVO', '追蹤齊射'], ['BARRIER FIELD', '護盾力場'], ['REPAIR PULSE', '修復脈衝']]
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

function slot(g, p, item, index, selected, zh, t = 0, reduced = false) {
  const id = item[index]
  const active = id === selected
  const level = id === 1 ? 1 : id === 3 ? 1 - p.skill / cooldowns[p.role] : id === 4 ? p.sp / 100 : p.ammo / 12
  const funded = id === 3 || id === 4 ? level >= 1 : p.ammo >= arsenal[id].cost
  const ultReady = id === 4 && p.sp >= 100
  const accent = id === 4 ? gold : blue
  const tint = !funded ? '#91aeba' : id === 4 ? gold : white
  const x = -264 + index * 66, y = -41
  if (ultReady) {
    const pulse = reduced ? 0.9 : 0.55 + 0.45 * Math.sin(t * 5)
    g.save()
    g.strokeStyle = gold
    g.lineWidth = 2
    g.globalAlpha = pulse
    g.beginPath()
    g.moveTo(x + 6, y - 1); g.lineTo(x + 69, y - 1); g.lineTo(x + 62, y + 42); g.lineTo(x - 1, y + 42)
    g.closePath()
    g.stroke()
    g.restore()
  }
  plate(g, x, y, 62, 41, active ? accent : ultReady ? '#3d3012f2' : ink, 7)
  const tone = active ? '#052333' : tint
  type(g, index + 1, x + 14, y + 12, 14, tone)
  glyph(g, id === 3 && p.role ? 10 + p.role : id, x + 42, y + 17, 26, tone)
  const resource = id === 3 && funded ? '✓' : id === 3 || id === 4 ? status(p, id, zh) :
    id === 1 ? '' : '×' + arsenal[id].cost
  if (resource) type(g, resource, x + 16, y + 28, 12, tone, 'center', 27)
  plate(g, x, -3, 62, 3, '#264457', .6)
  plate(g, x, -3, 62 * level, 3, active ? white : accent, .6)
}

export function weapons(g, p, zh, opts, t = 0) {
  const pick = selection(p, opts, zh)
  const { id, name, cost, icon, detail, available, bank } = pick
  const guarded = p.guard === 3
  const ammo = cost && !guarded
  const accent = p.guard || p.stow ? blue : id === 4 ? gold : available ? blue : '#ffab72'
  const x = -328
  const gradient = g.createLinearGradient(x, -75, 0, -75)
  gradient.addColorStop(0, '#092238c9')
  gradient.addColorStop(.42, '#061825eb')
  gradient.addColorStop(1, '#041321f5')
  plate(g, x + 9, -99, 316, 54, gradient, 9)
  plate(g, x + 9, -99, 3, 54, accent, 9)
  glyph(g, icon, x + 49, -72, 43, p.stow ? frost : white)
  type(g, name, x + 84, -80, 20, white, 'left', 139)
  type(g, detail, x + 83, -61, 13, accent, 'left', 93)
  if (bank === 1) {
    if (p.sp >= 100) {
      const pulse = opts?.reduced ? 0.95 : 0.72 + 0.28 * Math.sin(t * 5)
      g.save()
      g.globalAlpha = pulse
      plate(g, x + 161, -69, 60, 16, gold, 3)
      type(g, 'SP 100%', x + 193, -61, 11, '#1b1404', 'center', 54, true)
      g.restore()
    } else {
      type(g, 'SP ' + Math.floor(p.sp) + '%', x + 218, -61, 13, gold, 'right', 46)
    }
  }
  if (ammo) {
    type(g, p.ammo, -47, -71, 34, available ? white : '#ffab72', 'right', 53, true)
    type(g, '/ 12', -18, -68, 18, frost, 'right')
  } else {
    const reading = guarded ? Math.floor(p.boost) + '%' : status(p, id, zh)
    type(g, reading, -17, -71, 25, id === 4 ? gold : white, 'right', 86, true)
  }

  plate(g, x, -41, 60, 41, ink, 7)
  plate(g, x + 8, -35, 19, 18, '#315267', 2)
  type(g, 'Q', x + 19, -26, 15, blue)
  type(g, 'ABC'[bank], x + 41, -26, 17, white)
  for (let i = 0; i < 3; i++) plate(g, x + 10 + i * 14, -12, 11, 4, i === bank ? blue : '#507380', 1)
  for (let i = 0; i < 4; i++) slot(g, p, banks[bank], i, pick.selected, zh, t, !!opts?.reduced)
}

// Above touch controls, leave the control strip to show the four slot icons.
// The only changing numbers are HP, boost, the active resource and special.
export function compact(g, p, zh, flight, opts, stack = false) {
  const { id, name, available } = selection(p, opts, zh)
  const low = p.hp < .27 * p.maxHp
  const tone = low ? red : white
  if (stack) {
    plate(g, -146, 0, 146, 41, ink, 6)
    plate(g, -146, 43, 146, 41, ink, 6)
  } else plate(g, -146, 0, 286, 41, ink, 6)
  if (flight) {
    const speed = Math.round(Math.hypot(p.vx, p.vy, p.vz) * 18)
    type(g, speed + ' km/h', -130, 13, 16, white, 'left')
    type(g, (zh ? '高度 ' : 'ALT ') + Math.round(5 * (p.y + 3)) + ' m', -131, 29, 14, blue, 'left')
  } else {
    type(g, p.hp + ' HP', -133, 12, 15, tone, 'left', 48)
    plate(g, -83, 8, 68, 7, '#456578', 2)
    plate(g, -83, 8, 68 * p.hp / p.maxHp, 7, tone, 2)
    type(g, zh ? '推進' : 'BOOST', -134, 29, 13, blue, 'left')
    plate(g, -85, 26, 68, 6, '#37566b', 2)
    plate(g, -85, 26, .68 * p.boost, 6, blue, 2)
  }
  if (stack) g.translate(-136, 43)
  const label = p.guard === 3 ? Math.floor(p.boost) + '%' : status(p, id, zh)
  type(g, name, 0, 12, 15, white, 'left', 90)
  type(g, label, 131, 12, 15, available ? blue : gold, 'right', 38)
  type(g, zh ? '全彈發射' : 'FULL BURST', -2, 29, 12, gold, 'left', 54)
  type(g, Math.floor(p.sp) + '%', 132, 29, 12, gold, 'right', 36)
  plate(g, 56, 26, 36, 5, '#524832', 1)
  plate(g, 56, 26, .36 * p.sp, 5, gold, 1)
}
