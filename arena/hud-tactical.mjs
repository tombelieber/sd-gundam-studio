import {glass, traceRoundRect, type, blue, red, gold} from './instruments.mjs'
import {glyph, weaponMark} from './weapon-readout.mjs'
import {buildMiniRoster} from './room-roster.mjs'
import {translate} from './locale-translate.mjs'
import {normalizeLocale} from './locale.mjs'

const resolveHudLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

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

// Box-free floating heading compass tape (PUBG / Fortnite / Overwatch 2 style).
export function drawCompass(g, cx, top, width, yaw, zh = false, stop = null, me = null) {
  if (!(width >= 190)) return null
  const h = 28
  const x0 = cx - width / 2
  const degPerPx = 110 / width
  const heading = ((yaw * 180) / Math.PI % 360 + 360) % 360
  const degInt = headingDegrees(yaw)
  const labels = compassCardinals(zh)

  g.save()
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
    g.globalAlpha = fade * (cardinal ? 1 : 0.62)
    g.fillStyle = major ? blue : 'rgba(240,250,255,0.88)'
    g.fillRect(tx - (cardinal ? 1 : 0.5), top + (cardinal ? 2 : 5), cardinal ? 2 : 1, cardinal ? 6 : 4)
    if (cardinal && Math.abs(delta) > 10) {
      type(g, labels[norm / 45], tx, top + 19, major ? 12 : 11, major ? blue : white, 'center', 28)
    }
  }

  const targetBearing = compassBearing(me, stop)
  if (targetBearing !== null) {
    const rel = wrapDeltaDeg(targetBearing - heading)
    const bx = clamp(cx + rel / degPerPx, x0 + 18, x0 + width - 18)
    g.globalAlpha = 1
    g.fillStyle = gold
    g.beginPath()
    g.moveTo(bx, top + 1)
    g.lineTo(bx + 5, top + 6)
    g.lineTo(bx, top + 11)
    g.lineTo(bx - 5, top + 6)
    g.closePath()
    g.fill()
  }
  g.restore()

  // Center frosted Liquid Glass heading pill + cyan caret.
  glass(g, cx - 23, top + 3, 46, 19, 9.5)
  type(g, String(degInt).padStart(3, '0') + '°', cx, top + 13, 12, white, 'center', 40, true)
  g.fillStyle = blue
  g.beginPath()
  g.moveTo(cx, top + h + 1)
  g.lineTo(cx - 3.5, top + h - 4)
  g.lineTo(cx + 3.5, top + h - 4)
  g.closePath()
  g.fill()
  g.restore()
  return {left: x0, top, right: x0 + width, bottom: top + h + 2}
}

// Single unified iOS 26 Liquid Glass capsule grouping ESC Menu + TAB Room + M Map.
export function drawTopControls(g, x, y, opts, state, zh = false, compact = false) {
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
  if (opts.cockpit) {
    items.push(['Z', tr('COCKPIT', '駕駛艙')])
  }

  g.save()
  const h = 28
  let modeW = 0
  if (modePill) {
    g.font = '800 11px Drive, "PingFang HK", sans-serif'
    modeW = Math.ceil(g.measureText(modePill.tag).width) + 18
    glass(g, x, y, modeW, h, h / 2, modePill.bg, modePill.rim, true)
    type(g, modePill.tag, x + modeW / 2, y + 14.5, 11, modePill.fg, 'center', modeW - 10)
  }
  const gap = modePill ? 8 : 0
  const ctrlX = x + modeW + gap
  const measured = items.map(([key, label]) => {
    g.font = '700 10px Drive, "PingFang HK", sans-serif'
    const kw = Math.ceil(g.measureText(key).width) + 9
    g.font = '700 12px Drive, "PingFang HK", sans-serif'
    const lw = Math.ceil(g.measureText(label).width) + 8
    return {key, label, kw, lw, total: kw + lw + 6}
  })
  const sepW = 11
  const ctrlW = 12 + measured.reduce((s, m) => s + m.total, 0) + sepW * (measured.length - 1)
  glass(g, ctrlX, y, ctrlW, h, h / 2)

  let cur = ctrlX + 8
  for (let i = 0; i < measured.length; i++) {
    const m = measured[i]
    if (i > 0) {
      g.fillStyle = 'rgba(255,255,255,0.2)'
      g.fillRect(cur + 1, y + 8, 1, h - 16)
      cur += sepW
    }
    glass(g, cur, y + 6, m.kw, 16, 5, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.2)', false)
    type(g, m.key, cur + m.kw / 2, y + 14.5, 10, blue, 'center', m.kw - 2)
    type(g, m.label, cur + m.kw + 5, y + 14.5, 12, white, 'left', m.lw)
    cur += m.total
  }
  g.restore()
  return {width: modeW + gap + ctrlW, height: h}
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

// Floating borderless kill feed (Overwatch 2 / Marvel Rivals style); own events get a soft glass highlight.
export function drawKillFeed(g, feed, pad, feedY, me, state, t, zh = false) {
  if (!feed.length) return
  g.save()
  for (const [i, item] of feed.entries()) {
    const elapsed = t - item.t
    const y = feedY + i * 26
    const {killerColor, victimColor, accent} = killFeedColors(item, me, !!state.pvp)
    const w = 238
    g.globalAlpha = clamp((4.5 - elapsed) * 3, 0, 1)
    if (accent) {
      const tint = accent === blue ? 'rgba(93,232,255,0.16)' : 'rgba(255,98,85,0.18)'
      glass(g, pad, y, w, 24, 12, tint, accent === blue ? 'rgba(140,240,255,0.34)' : 'rgba(255,130,120,0.34)', false)
      traceRoundRect(g, pad + 3, y + 5, 2.5, 14, 1.25)
      g.fillStyle = accent
      g.fill()
    } else {
      const fade = g.createLinearGradient(pad, 0, pad + w, 0)
      fade.addColorStop(0, 'rgba(6,18,30,0.34)')
      fade.addColorStop(0.75, 'rgba(6,18,30,0.16)')
      fade.addColorStop(1, 'rgba(6,18,30,0)')
      traceRoundRect(g, pad, y, w, 24, 12)
      g.fillStyle = fade
      g.fill()
    }
    type(g, item.name, pad + 98, y + 12.5, 13, killerColor, 'right', 86)
    const mark = weaponMark(item.weapon || 2, item.killerRole ?? 0, zh)
    glyph(g, mark.icon, pad + 119, y + 12, 21, accent || '#e6f4fc')
    type(g, item.target, pad + 140, y + 12.5, 13, victimColor, 'left', 86)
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

// Luminous horizontal light-sweep callout (zero heavy dark trapezoid).
export function drawUltCallout(g, w, h, age, zh = false, reduced = false) {
  if (age < 0 || age >= 2.6) return
  const fadeIn = reduced ? 1 : clamp(0.55 + age / 0.2, 0, 1)
  const fadeOut = clamp((2.6 - age) / 0.45, 0, 1)
  const alpha = Math.min(fadeIn, fadeOut)
  if (alpha <= 0.01) return
  const slide = reduced ? 0 : (1 - fadeIn) * 8
  const bw = Math.min(w - 28, zh ? 290 : 320)
  const bh = 36
  const cx = w / 2
  const y = Math.round(h * 0.22 - bh / 2 - slide)
  const x0 = cx - bw / 2
  g.save()
  g.globalAlpha = alpha
  const sweep = g.createLinearGradient(x0, 0, x0 + bw, 0)
  sweep.addColorStop(0, 'rgba(26,20,8,0)')
  sweep.addColorStop(0.22, 'rgba(26,20,8,0.44)')
  sweep.addColorStop(0.78, 'rgba(26,20,8,0.44)')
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

  const code = resolveHudLang(zh)
  glyph(g, 4, cx - (code !== 'en' ? 84 : 104), y + bh / 2, 20, gold)
  type(
    g,
    translate('FULL BURST READY  ·  [4]', '全彈發射就緒  ·  [4]', code),
    cx + 12,
    y + bh / 2,
    15,
    gold,
    'center',
    bw - 48,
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
export function drawMiniRoster(g, rightX, topY, maxBottom, viewW, state, me, opts, zh = false, touch = false, pulse = 0) {
  const compact = touch || viewW < 900
  const ultraNarrow = viewW < 360
  const cardW = ultraNarrow ? 124 : compact ? 158 : 194
  const availableH = maxBottom - topY
  let rowBudget = miniRosterMaxRows(availableH, compact)
  if (ultraNarrow && rowBudget > 2) rowBudget = 2
  if (rowBudget < 0) return null

  const data = buildMiniRoster(state, me, {online: !!opts?.online, maxRows: rowBudget, zh, touch})
  if (!data) return null

  const rowH = compact ? 18 : 20
  const headerH = 24
  let showFooter = Boolean(data.footer) && rowBudget > 0
  let cardH = rowBudget === 0 ? headerH : headerH + 6 + data.rows.length * rowH + (showFooter ? 18 : 0)
  if (topY + cardH > maxBottom && showFooter) {
    showFooter = false
    cardH = headerH + 6 + data.rows.length * rowH
  }
  if (topY + cardH > maxBottom) return null

  const x0 = rightX - cardW
  const rim = pulse > 0
    ? `rgba(110,242,255,${(0.22 + 0.45 * pulse).toFixed(2)})`
    : 'rgba(255,255,255,0.18)'

  if (g.save) g.save()
  glass(g, x0, topY, cardW, cardH, rowBudget === 0 ? 12 : 13, null, rim, true)

  // Glowing live status beacon
  const beaconColor = data.pvp ? '#ffb156' : data.total > 1 ? '#6df5c8' : blue
  if (g.arc && g.beginPath && g.fill) {
    g.beginPath()
    g.arc(x0 + 11, topY + 12.5, 5, 0, Math.PI * 2)
    g.fillStyle = data.pvp ? 'rgba(255,177,86,0.24)' : data.total > 1 ? 'rgba(109,245,200,0.24)' : 'rgba(93,232,255,0.24)'
    g.fill()
    g.beginPath()
    g.arc(x0 + 11, topY + 12.5, 2.6, 0, Math.PI * 2)
    g.fillStyle = beaconColor
    g.fill()
  }

  type(g, data.header, x0 + 20, topY + 12.5, compact ? 11 : 11.5, white, 'left', cardW - (touch ? 56 : 58))

  if (!touch) {
    glass(g, rightX - 33, topY + 4.5, 26, 15, 4.5, 'rgba(255,255,255,0.11)', 'rgba(255,255,255,0.20)', false)
    type(g, 'TAB', rightX - 20, topY + 12.5, 9.5, blue, 'center', 22)
  } else if (!ultraNarrow && Number.isFinite(state?.rtt) && state.rtt > 0) {
    type(g, Math.round(state.rtt) + 'ms', rightX - 8, topY + 12.5, 10, state.rtt < 60 ? '#7ef2b8' : 'rgba(218,238,250,0.75)', 'right', 34)
  }

  if (rowBudget > 0 && data.rows.length > 0) {
    if (g.fillRect) {
      g.fillStyle = 'rgba(255,255,255,0.09)'
      g.fillRect(x0 + 8, topY + headerH - 0.5, cardW - 16, 1)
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
      const ry = topY + headerH + 3 + i * rowH
      if (row.isMe) {
        traceRoundRect(g, x0 + 4, ry + 1, cardW - 8, rowH - 2, 6)
        g.fillStyle = 'rgba(93,232,255,0.14)'
        g.fill()
        traceRoundRect(g, x0 + 5.5, ry + 4, 2, rowH - 8, 1)
        g.fillStyle = blue
        g.fill()
      }
      if (g.arc && g.beginPath && g.fill) {
        const dotColor = row.teamTone === 'rival'
          ? red
          : row.role === 2
            ? '#7ef2b8'
            : row.role === 1
              ? '#9be8ff'
              : row.teamTone === 'pvp' && !row.isMe
                ? '#ffb156'
                : blue
        g.beginPath()
        g.arc(x0 + 12.5, ry + rowH / 2, 2.3, 0, Math.PI * 2)
        g.fillStyle = dotColor
        g.fill()
      }
      type(
        g,
        row.name,
        x0 + 19,
        ry + rowH / 2 + 0.5,
        compact ? 11 : 12,
        row.muted ? 'rgba(205,224,238,0.62)' : white,
        'left',
        cardW - (ultraNarrow ? 58 : 74)
      )
      type(
        g,
        row.tag,
        rightX - 8,
        ry + rowH / 2 + 0.5,
        compact ? 10 : 11,
        tagColors[row.tagTone] || 'rgba(218,238,250,0.82)',
        'right',
        ultraNarrow ? 34 : 48
      )
    }
    if (showFooter) {
      const fy = topY + headerH + 3 + data.rows.length * rowH + 9
      type(
        g,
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
  if (g.restore) g.restore()
  return {left: x0, top: topY, right: rightX, bottom: topY + cardH}
}
