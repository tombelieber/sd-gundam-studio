import {plate, type, blue, red, gold, ink} from './instruments.mjs'
import {glyph, weaponMark} from './weapon-readout.mjs'

const white = '#f6fdff'
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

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
  return zh
    ? ['北', '東北', '東', '東南', '南', '西南', '西', '西北']
    : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
}

function wrapDeltaDeg(deg) {
  let d = ((deg + 540) % 360) - 180
  if (d < -180) d += 360
  return d
}

// Top heading compass tape for open-world free flight (PUBG / Fortnite / Overwatch style).
export function drawCompass(g, cx, top, width, yaw, zh = false, stop = null, me = null) {
  if (!(width >= 190)) return null
  const h = 28
  const x0 = cx - width / 2
  const half = width / 2
  const degPerPx = 110 / width
  const heading = ((yaw * 180) / Math.PI % 360 + 360) % 360
  const degInt = headingDegrees(yaw)
  const labels = compassCardinals(zh)

  g.save()
  const bg = g.createLinearGradient(x0, 0, x0 + width, 0)
  bg.addColorStop(0, 'rgba(4,21,33,0)')
  bg.addColorStop(0.14, 'rgba(4,21,33,0.78)')
  bg.addColorStop(0.86, 'rgba(4,21,33,0.78)')
  bg.addColorStop(1, 'rgba(4,21,33,0)')
  g.fillStyle = bg
  g.fillRect(x0, top, width, h)

  g.strokeStyle = 'rgba(139,231,255,0.22)'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(x0 + width * 0.12, top + h - 0.5)
  g.lineTo(x0 + width * 0.88, top + h - 0.5)
  g.stroke()

  g.save()
  g.beginPath()
  g.rect(x0 + 8, top, width - 16, h)
  g.clip()

  const startTick = Math.floor((heading - 60) / 15) * 15
  const endTick = Math.ceil((heading + 60) / 15) * 15
  for (let deg = startTick; deg <= endTick; deg += 15) {
    const delta = wrapDeltaDeg(deg - heading)
    const tx = cx + delta / degPerPx
    if (tx < x0 + 6 || tx > x0 + width - 6) continue
    const norm = ((deg % 360) + 360) % 360
    const fade = clamp(1 - Math.abs(delta) / 56, 0, 1)
    const cardinal = norm % 45 === 0
    const major = norm % 90 === 0
    g.globalAlpha = fade * (cardinal ? 1 : 0.65)
    g.fillStyle = major ? blue : '#cde6f5'
    g.fillRect(tx - (cardinal ? 1 : 0.5), top + (cardinal ? 2 : 5), cardinal ? 2 : 1, cardinal ? 6 : 4)
    if (cardinal && Math.abs(delta) > 9) {
      type(g, labels[norm / 45], tx, top + 18, major ? 12 : 11, major ? blue : white, 'center', 28)
    }
  }

  const targetBearing = compassBearing(me, stop)
  if (targetBearing !== null) {
    const rel = wrapDeltaDeg(targetBearing - heading)
    const bx = clamp(cx + rel / degPerPx, x0 + 18, x0 + width - 18)
    g.globalAlpha = 1
    g.fillStyle = gold
    g.beginPath()
    g.moveTo(bx, top + 2)
    g.lineTo(bx + 5, top + 7)
    g.lineTo(bx, top + 12)
    g.lineTo(bx - 5, top + 7)
    g.closePath()
    g.fill()
  }
  g.restore()

  // Center caret + crisp numeric heading readout.
  g.fillStyle = blue
  g.beginPath()
  g.moveTo(cx, top + h + 2)
  g.lineTo(cx - 4, top + h - 3)
  g.lineTo(cx + 4, top + h - 3)
  g.closePath()
  g.fill()
  plate(g, cx - 23, top + 4, 42, 18, 'rgba(3,17,31,0.92)', 4)
  type(g, String(degInt).padStart(3, '0') + '°', cx, top + 13, 12, white, 'center', 38, true)
  g.restore()
  return {left: x0, top, right: x0 + width, bottom: top + h + 3}
}

// Persistent compact desktop shortcut chips so TAB Room / M Map stay discoverable after 14s hints fade.
export function drawActionChips(g, x, y, opts, state, zh = false) {
  const chips = []
  if (opts.online) {
    const pilots = state.flight
      ? (state.activeCount ?? state.players.filter(p => p && !p.vacant).length)
      : state.players.filter(p => p && !p.vacant && !p.bot).length
    const cap = opts.worldCap ?? state.players.length
    chips.push([
      'TAB',
      state.flight ? `${zh ? '房間' : 'ROOM'} ${pilots}/${cap}` : (zh ? '房間' : 'ROOM')
    ])
  }
  if (state.flight && state.airspace) {
    chips.push(['M', zh ? '地圖' : 'MAP'])
  }
  if (!chips.length) return 0

  g.save()
  let cur = x
  for (const [key, label] of chips) {
    g.font = '700 11px Drive, "PingFang HK", sans-serif'
    const kw = Math.ceil(g.measureText(key).width) + 10
    g.font = '700 12px Drive, "PingFang HK", sans-serif'
    const lw = Math.ceil(g.measureText(label).width) + 12
    const total = kw + lw + 3
    plate(g, cur, y, total, 22, ink, 4)
    plate(g, cur + 3, y + 3, kw - 2, 16, '#27485d', 2)
    type(g, key, cur + 4 + kw / 2, y + 11, 11, blue, 'center', kw - 2)
    type(g, label, cur + kw + 8, y + 11, 12, white, 'left', lw)
    cur += total + 7
  }
  g.restore()
  return 26
}

export function killFeedColors(item, me, pvp = false) {
  const killerMe = item.killerId === me?.id
  const victimMe = item.victimId === me?.id
  if (pvp) {
    return {
      killerColor: killerMe ? blue : '#e8f4fc',
      victimColor: victimMe ? red : '#ff9085',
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

export function drawKillFeed(g, feed, pad, feedY, me, state, t, zh = false) {
  if (!feed.length) return
  g.save()
  for (const [i, item] of feed.entries()) {
    const elapsed = t - item.t
    const y = feedY + i * 28
    const {killerColor, victimColor, accent} = killFeedColors(item, me, !!state.pvp)
    const w = 236
    g.globalAlpha = clamp((4.5 - elapsed) * 3, 0, 1)
    plate(g, pad, y, w, 25, accent ? 'rgba(6,24,40,0.92)' : ink, 4)
    if (accent) plate(g, pad + 1, y, 3, 25, accent, 4)
    type(g, item.name, pad + 98, y + 13, 13, killerColor, 'right', 86)
    const mark = weaponMark(item.weapon || 2, item.killerRole ?? 0, zh)
    glyph(g, mark.icon, pad + 119, y + 12.5, 22, accent || '#dceef7')
    type(g, item.target, pad + 140, y + 13, 13, victimColor, 'left', 86)
  }
  g.restore()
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

export function drawUltCallout(g, w, h, age, zh = false, reduced = false) {
  if (age < 0 || age >= 2.6) return
  const fadeIn = reduced ? 1 : clamp(0.55 + age / 0.2, 0, 1)
  const fadeOut = clamp((2.6 - age) / 0.45, 0, 1)
  const alpha = Math.min(fadeIn, fadeOut)
  if (alpha <= 0.01) return
  const slide = reduced ? 0 : (1 - fadeIn) * 8
  const bw = Math.min(w - 28, zh ? 238 : 264)
  const bh = 34
  const cx = w / 2
  const y = Math.round(h * 0.22 - bh / 2 - slide)
  g.save()
  g.globalAlpha = alpha
  plate(g, cx - bw / 2 - 4, y, bw, bh, 'rgba(18,14,6,0.9)', 8)
  plate(g, cx - bw / 2 - 3, y, 4, bh, gold, 8)
  plate(g, cx - bw / 2 - 2, y + bh - 2, bw, 2, gold, 0)
  glyph(g, 4, cx - bw / 2 + 24, y + 17, 20, gold)
  type(
    g,
    zh ? '全彈發射就緒  ·  [4]' : 'FULL BURST READY  ·  [4]',
    cx + 12,
    y + 17,
    14,
    gold,
    'center',
    bw - 52,
    true
  )
  g.restore()
}

export function reticleResourceState(me, arsenal) {
  const spec = arsenal?.[me?.weapon]
  const cost = spec?.cost ?? 0
  const maxAmmo = 12
  const ammo = Number.isFinite(me?.ammo) ? me.ammo : maxAmmo
  const boost = Number.isFinite(me?.boost) ? me.boost : 100
  const recharging = cost > 0 && ammo < cost
  const ammoFrac = recharging ? clamp(ammo / cost, 0, 1) : clamp(ammo / maxAmmo, 0, 1)
  const lowBoost = boost < 20
  const boostFrac = clamp(boost / 100, 0, 1)
  return {recharging, ammoFrac, lowBoost, boostFrac}
}
