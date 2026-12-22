import { arsenal } from './arsenal.mjs'
import { normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'
import { glass, traceRoundRect } from './instruments.mjs'
import { glyph, weaponMark } from './weapon-readout.mjs'

const time = {
  attack: .16,
  rise: .018,
  hit: .22,
  finish: .44,
  direction: .72,
  deathDirection: 1.6,
  number: .82,
  kill: 1.68,
  killChain: 4.5,
  killGlow: .42,
  callout: 1.15,
  lockBreak: .38,
  punch: .038,
  killPunch: .14
}
const clamp = x => Math.max(0, Math.min(x, 1))
const attackKick = weapon => weapon >= 4 && weapon <= 8 ? 8 : 4
const light = '#f8ffff', dark = '#03131dee', red = '#ff4b40', amber = '#ffca4e', cyan = '#70edff', gold = '#ffd464'
const tau = Math.PI * 2
const ELEV_THRESHOLD = (18 * Math.PI) / 180

const CALLOUT_TEXT = {
  evade: ['JUST EVADE', '極限迴避', cyan],
  justGuard: ['JUST GUARD', '精準格擋', gold],
  guardBreak: ['GUARD BREAK', '破盾暈眩', red],
  backCrit: ['BACK CRIT', '會心一擊', gold],
  stagger: ['STAGGER', '硬直震撼', amber],
  aceBounty: ['ACE BOUNTY', '王牌懸賞', '#ffe072'],
  overdrive: ['SEED OVERDRIVE', 'SEED 覺醒', cyan],
  modeShift: ['WINGS OF LIGHT', '光之翼啟動', cyan]
}

// Smooth rapid-fire reticle kick and C2 recovery within the authoritative 160 ms beat.
export function reticleBloom(attack, t, reduced) {
  if (!attack || reduced) return 0
  const age = t - attack.t
  if (!Number.isFinite(age) || age < 0 || age >= time.attack - 1e-9) return 0
  const peak = attack.peak ?? attackKick(attack.weapon)
  const from = Math.max(0, attack.from ?? 0)
  if (age < time.rise) {
    const start = Math.max(from, peak * .6)
    const u = age / time.rise
    return start + (peak - start) * u * (2 - u)
  }
  const s = (age - time.rise) / (time.attack - time.rise)
  return peak * (1 - s * s) ** 3
}

// Read confirmed simulation events only. A ray, a wind-up or a predicted shot
// is never a hit. Refresh one damage total per target during a short salvo.
export function feedback() {
  const incoming = new Map(), numbers = new Map(), kills = [], callouts = []
  let attack, impact, prime
  let lockBrokenAt = -Infinity, punchAt = -Infinity, killPunchAt = -Infinity, killGlowAt = -Infinity
  let ultChargeAt = -Infinity, ultWaveAt = -Infinity
  let lastKillAt = -Infinity, killStreakChain = 0
  let wasDead = false

  function pushCallout(kind, t) {
    if (!CALLOUT_TEXT[kind]) return
    const existing = callouts.find(c => c.kind === kind && t - c.t < .35)
    if (existing) { existing.t = t; return }
    callouts.unshift({ kind, t })
    if (callouts.length > 3) callouts.pop()
  }

  function recordIncomingHit(players, me, e, t) {
    const source = players[e.id]
    const hasSrcPos = Boolean(source && Number.isFinite(source.x) && Number.isFinite(source.z))
    const hasEvPos = Number.isFinite(e.x) && Number.isFinite(e.z)
    if (!hasSrcPos && !hasEvPos) return false
    const sx = hasSrcPos ? source.x : e.x
    const sy = hasSrcPos && Number.isFinite(source.y) ? source.y : (Number.isFinite(e.y) ? e.y : (me.y || 0))
    const sz = hasSrcPos ? source.z : e.z
    const dx = sx - (me.x || 0)
    const dy = sy - (me.y || 0)
    const dz = sz - (me.z || 0)
    const angle = Math.atan2(dx, -dz)
    const elev = Math.atan2(dy, Math.max(0.01, Math.hypot(dx, dz)))
    const justG = e.blocked === 2 || !!e.justGuard
    const isCrit = Boolean((e.crit || e.backCrit) && !e.blocked)
    const isHeavy = Boolean(isCrit || (e.amount ?? 0) >= 75)
    const key = e.id ?? 'env'
    incoming.set(key, {
      angle,
      elev,
      t,
      amount: e.amount || 0,
      blocked: !!e.blocked,
      justGuard: justG,
      crit: isCrit,
      heavy: isHeavy
    })
    return justG
  }

  function reset() {
    incoming.clear()
    numbers.clear()
    kills.length = 0
    callouts.length = 0
    attack = impact = prime = null
    lockBrokenAt = -Infinity
    punchAt = -Infinity
    killPunchAt = -Infinity
    killGlowAt = -Infinity
    ultChargeAt = -Infinity
    ultWaveAt = -Infinity
    lastKillAt = -Infinity
    killStreakChain = 0
    wasDead = false
  }

  function update(players, me, events, t) {
    const spawned = events.some(e => e.type === 'spawn' && e.id === me.id)
    if (spawned || (wasDead && me.hp > 0)) reset()
    if (!me.hp) {
      // On death, preserve fatal incoming directional chevrons for 1.6s instead of wiping on frame 0!
      wasDead = true
      numbers.clear()
      kills.length = 0
      callouts.length = 0
      attack = impact = prime = null
      for (const e of events) {
        if (e.type === 'hit' && e.target === me.id && (e.amount > 0 || e.blocked === 2 || e.justGuard)) {
          recordIncomingHit(players, me, e, t)
        }
      }
      for (const [id, row] of incoming) {
        if (t - row.t >= time.deathDirection) incoming.delete(id)
      }
      return
    }
    for (const e of events) {
      const source = players[e.id]
      if (e.type === 'evade' || e.type === 'stepCut') {
        if (e.id === me.id || e.target === me.id) {
          pushCallout('evade', t)
        }
        if (e.id === me.target && e.id !== me.id) {
          lockBrokenAt = t
        }
      }
      if (e.type === 'justGuard' && (e.id === me.id || e.target === me.id)) {
        pushCallout('justGuard', t)
        punchAt = t
      }
      if (e.type === 'stagger' && e.id === me.id) {
        pushCallout('stagger', t)
      }
      if (e.type === 'bounty' && e.id === me.id) {
        pushCallout('aceBounty', t)
        punchAt = t
      }
      if (e.type === 'ultCharge' && e.id === me.id) {
        ultChargeAt = t
        punchAt = t
      }
      if (e.type === 'overdrive' && e.id === me.id) {
        pushCallout('overdrive', t)
        punchAt = t
      }
      if (e.type === 'burst' && e.id === me.id) {
        ultWaveAt = t
        punchAt = t
      }
      if (e.type === 'shieldBreak' || e.type === 'guardBreak') {
        if (e.id === me.id || e.target === me.id) {
          pushCallout('guardBreak', t)
          punchAt = t
        }
      }
      if (e.type === 'hit' && e.target === me.id && (e.amount > 0 || e.blocked === 2 || e.justGuard)) {
        const justG = recordIncomingHit(players, me, e, t)
        if (justG) {
          pushCallout('justGuard', t)
          punchAt = t
        }
      }
      if (e.id !== me.id) continue
      if (e.type === 'prime' && arsenal[e.weapon]?.windup) {
        prime = { t, weapon: e.weapon, duration: arsenal[e.weapon].windup }
      }
      if (['shot', 'slash', 'missile', 'burst'].includes(e.type)) {
        const weapon = e.weapon ?? me.weapon
        const base = attackKick(weapon)
        if (attack?.t === t) {
          const peak = Math.min(10, Math.max(attack.peak, attack.from + base * .35, base))
          if (peak > attack.peak) attack = { ...attack, weapon, peak }
        } else {
          const from = reticleBloom(attack, t, false)
          const peak = Math.min(10, Math.max(base, from + base * .35))
          attack = { t, weapon, from, peak }
        }
        prime = null
      }
      if ((e.type === 'hit' || e.type === 'heal') && e.amount > 0) {
        const key = e.target
        const previous = numbers.get(key)
        const accumulate = previous && t - previous.t <= .46 && previous.type === e.type &&
          !!e.blocked === !!previous.blocked && t - previous.start < 1.15
        const isBackCrit = Boolean(e.backCrit && !e.blocked)
        const number = { ...e, t, start: accumulate ? previous.start : t,
          crit: Boolean(e.crit || isBackCrit || (accumulate && previous.crit)),
          backCrit: Boolean(isBackCrit || (accumulate && previous.backCrit)),
          amount: e.amount + (accumulate ? previous.amount : 0),
          count: accumulate ? previous.count + 1 : 1 }
        numbers.set(key, number)
        if (e.type === 'hit' && !e.blocked) {
          if (isBackCrit) {
            pushCallout('backCrit', t)
            punchAt = t
          }
          if (e.stagger) pushCallout('stagger', t)
          if (e.shieldBreak) {
            pushCallout('guardBreak', t)
            punchAt = t
          }
        }
        // Hold the initial lethal strike across adjacent network snapshots.
        // Later hits still register above their own contact immediately.
        const lethal = impact?.kill && t - impact.t < .145
        if (e.type === 'hit' && !lethal && (!impact || impact.t !== t ||
          (!e.blocked && impact.blocked) || (!!e.blocked === impact.blocked && (e.crit && !impact.crit || e.amount > impact.amount)))) {
          impact = { t, blocked: !!e.blocked, crit: Boolean(e.crit || isBackCrit), backCrit: isBackCrit, amount: e.amount, finisher: e.combo === 3 }
        }
      }
      if (e.type === 'kill') {
        impact = { t, kill: true }
        punchAt = t
        killPunchAt = t
        killGlowAt = t
        const victim = players[e.target]
        const isAce = Boolean(e.bounty || e.ace || victim?.ace || victim?.bounty || (victim?.streak ?? 0) >= 3)
        if (isAce) pushCallout('aceBounty', t)
        killStreakChain = (t - lastKillAt >= 0 && t - lastKillAt < time.killChain) ? killStreakChain + 1 : 1
        lastKillAt = t
        const weapon = Number.isInteger(e.weapon) && e.weapon >= 1 && e.weapon <= 10 ? e.weapon : (me.weapon || 2)
        kills.unshift({ t, chain: killStreakChain, name: victim?.name || '', ace: isAce, weapon, role: me.role ?? 0 })
        if (kills.length > 3) kills.pop()
      }
    }
    if (impact && t - impact.t >= (impact.kill ? time.finish : time.hit)) impact = null
    if (attack && t - attack.t >= time.attack - 1e-9) attack = null
    if (prime && (t - prime.t >= prime.duration || me.stow || me.guard || prime.weapon !== me.weapon)) prime = null
    for (const [id, row] of incoming) if (t - row.t >= time.direction) incoming.delete(id)
    for (const [id, row] of numbers) if (t - row.t >= time.number) numbers.delete(id)
    while (kills.length && t - kills.at(-1).t >= time.kill) kills.pop()
    while (callouts.length && t - callouts.at(-1).t >= time.callout) callouts.pop()
  }

  return { update, reset, incoming, numbers, kills, callouts,
    get attack() { return attack },
    get impact() { return impact },
    get prime() { return prime },
    get lockBrokenAt() { return lockBrokenAt },
    get punchAt() { return punchAt },
    get killPunchAt() { return killPunchAt },
    get killGlowAt() { return killGlowAt },
    get ultChargeAt() { return ultChargeAt },
    get ultWaveAt() { return ultWaveAt } }
}

function stroke(g, color, width) {
  g.strokeStyle = dark
  g.lineWidth = width + 2.2
  g.stroke()
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

// The white sight represents aim, the diagonal blades confirm armor damage.
// A blocked shot has open cyan corners. A lethal hit gets an unmistakable bold
// crimson double-X + expanding shock rings!
export function impactMark(g, impact, t, reduced) {
  if (!impact) return
  const { kill, blocked, crit, amount, finisher } = impact
  const u = clamp((t - impact.t) / (kill ? time.finish : time.hit))
  const punch = reduced ? 0 : Math.max(0, 1 - u * 2.1) ** 2
  const heavy = crit || amount >= 80 || finisher
  const tone = kill ? red : blocked ? cyan : crit ? '#ff595e' : heavy ? amber : light
  const weight = kill ? 5.4 : crit ? 4.4 : heavy ? 4 : 3
  const d = (kill ? 7 : crit ? 9 : 10) + punch * (kill ? 9 : heavy ? 7 : 4)
  const reach = d + (kill ? 18 : crit ? 13 : heavy ? 11 : 8)
  g.save()
  g.globalAlpha = clamp((1 - u) * 2.4)
  g.lineCap = 'butt'
  g.beginPath()
  for (let i = 0; i < 4; i++) {
    if (blocked) {
      g.moveTo(d - 3, d + 5)
      g.lineTo(d + 5, d + 5)
      g.lineTo(d + 5, d - 3)
    } else {
      g.moveTo(d, d)
      g.lineTo(reach, reach)
    }
    if (kill) {
      // Bold second outer crimson-gold double-X wing!
      g.moveTo(reach + 3, reach + 3)
      g.lineTo(reach + 10, reach + 10)
    } else if (heavy && !blocked) {
      g.moveTo(reach + 2, reach + 2)
      g.lineTo(reach + 5, reach + 5)
    }
    g.rotate(Math.PI / 2)
  }
  stroke(g, tone, weight + punch * (kill ? 1.8 : 1))

  // Hot white-gold inner core flash on Kill double-X during initial punch
  if (kill && u < 0.35) {
    g.save()
    g.globalAlpha = clamp((1 - u / 0.35) * 0.92)
    g.beginPath()
    for (let i = 0; i < 4; i++) {
      g.moveTo(d + 1, d + 1)
      g.lineTo(reach - 2, reach - 2)
      g.rotate(Math.PI / 2)
    }
    g.strokeStyle = '#fff2c4'
    g.lineWidth = 2.2
    g.stroke()
    g.restore()
  }

  if (crit && !kill && !blocked) {
    g.font = '800 11px Drive, system-ui, sans-serif'
    g.textAlign = 'center'
    g.fillStyle = amber
    g.fillText('CRIT', 0, -reach - 8)
  }
  if (kill && !reduced && u < 0.72) {
    // Expanding double shock ring (outer crimson wave + inner bright white-gold ring)
    const ringU = u / 0.72
    g.globalAlpha = clamp(1 - ringU) * 0.85
    g.strokeStyle = red
    g.lineWidth = 2.6 * (1 - ringU) + 0.8
    g.beginPath()
    g.arc(0, 0, 18 + 64 * ringU, 0, tau)
    g.stroke()
    if (u < 0.45) {
      const innerU = u / 0.45
      g.globalAlpha = clamp(1 - innerU) * 0.9
      g.strokeStyle = '#fff4d4'
      g.lineWidth = 1.6
      g.beginPath()
      g.arc(0, 0, 12 + 38 * innerU, 0, tau)
      g.stroke()
    }
  } else if (crit && !reduced && u < .6) {
    g.globalAlpha = clamp(1 - u / .6) * .56
    g.strokeStyle = amber
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(0, 0, 18 + 36 * u, 0, tau)
    g.stroke()
  }
  g.restore()
}

// Subtle crimson-gold screen-edge kill glow on confirmed elimination (zero shadowBlur).
export function drawKillEdgeGlow(g, w, h, killGlowAt, t, reduced = false) {
  if (!Number.isFinite(killGlowAt) || !g.createRadialGradient) return false
  const age = t - killGlowAt
  if (age < 0 || age >= time.killGlow) return false
  const u = 1 - age / time.killGlow
  const alpha = (reduced ? 0.10 : 0.18) * u * u
  if (alpha <= 0.004) return false
  const r = Math.hypot(w, h) * 0.56
  g.save()
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, r)
  grad.addColorStop(0, 'rgba(255,80,64,0)')
  grad.addColorStop(0.64, 'rgba(255,80,64,0)')
  grad.addColorStop(0.88, `rgba(255,96,74,${(alpha * 0.58).toFixed(3)})`)
  grad.addColorStop(1, `rgba(255,198,88,${alpha.toFixed(3)})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.restore()
  return true
}

// A brief light leak on the affected edge. The strongest source owns the
// rim while independent chevrons keep every attacker direction visible.
export function peripheral(g, incoming, camera, w, h, t, reduced) {
  if (reduced || !incoming.size) return
  let strength = 0, strike
  for (const row of incoming.values()) {
    const decay = clamp(1 - (t - row.t) / .42)
    const mult = row.crit ? 1.35 : row.heavy ? 1.18 : 1
    const energy = Math.min(0.62, decay * decay * (.22 + .32 * clamp(row.amount / 110)) * mult)
    if (energy > strength) { strength = energy; strike = row }
  }
  if (strength < .01) return
  const basis = camera.matrixWorld.elements
  const a = strike.angle - Math.atan2(basis[2], basis[0])
  const dx = Math.sin(a), dy = -Math.cos(a)
  const r = .5 * Math.min(w / Math.abs(dx || 1e-4), h / Math.abs(dy || 1e-4))
  const tone = strike.blocked ? cyan : red
  g.save()
  g.globalAlpha = strength
  g.translate(w / 2 + dx * r, h / 2 + dy * r)
  g.rotate(a)
  g.scale(Math.min(w, h) * .64, Math.min(w, h) * .26)
  const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1)
  fade.addColorStop(0, tone)
  fade.addColorStop(.47, tone + '66')
  fade.addColorStop(1, tone + '00')
  g.fillStyle = fade
  g.fillRect(-1, -1, 2, 2)
  g.restore()
}

export function direction(g, incoming, camera, t, reduced, obstructed, maxAge = time.direction) {
  const basis = camera.matrixWorld.elements
  const yaw = Math.atan2(basis[2], basis[0])
  for (const row of incoming.values()) {
    const life = clamp(1 - (t - row.t) / maxAge)
    if (life <= 0.01) continue
    const weight = clamp(row.amount / 110)
    const heavy = Boolean(row.heavy || row.crit || weight >= 0.65)
    const bearing = row.angle - yaw
    // Keep the source bearing, but step over names and confirmed damage.
    // Pin the selected radius for this strike to prevent aim-time jitter.
    row.radius ??= [93, 133, 65, 165].find(r => !obstructed(Math.sin(bearing) * r, -Math.cos(bearing) * r)) ?? 93
    const r = row.radius + (reduced ? 0 : life ** 5 * (heavy ? 11 : 7))
    const spread = (heavy ? .21 : .17) + weight * .20
    g.save()
    g.globalAlpha = clamp(life * 2.0)
    g.rotate(bearing)
    const color = row.blocked ? cyan : row.crit ? '#ff2d38' : red
    // Outer soft crimson/cyan glow arc for heavy hits & crits (zero shadowBlur)
    if (heavy && !row.blocked) {
      const prevA = g.globalAlpha
      g.globalAlpha = prevA * 0.34
      g.beginPath()
      g.arc(0, 0, r + 2, -Math.PI / 2 - spread - 0.04, -Math.PI / 2 + spread + 0.04)
      g.strokeStyle = row.crit ? gold : red
      g.lineWidth = 10 + weight * 4
      g.stroke()
      g.globalAlpha = prevA
    }
    g.beginPath()
    g.arc(0, 0, r, -Math.PI / 2 - spread, -Math.PI / 2 + spread)
    stroke(g, color, (heavy ? 4.4 : 3.2) + weight * 4.2)
    // Primary directional pointer chevron
    const chev = heavy ? 9.5 : 7
    g.beginPath()
    g.moveTo(-chev, 6 - r)
    g.lineTo(0, (heavy ? 17 : 14) - r)
    g.lineTo(chev, 6 - r)
    stroke(g, row.blocked ? cyan : row.crit ? '#ffd464' : '#ff9682', heavy ? 3.0 : 2.4)

    // Vertical up/down elevation cue when attacker is >18° above or below.
    if (Number.isFinite(row.elev) && Math.abs(row.elev) > ELEV_THRESHOLD) {
      const above = row.elev > 0
      const ey = above ? -r - 13 : -r + 22
      const dir = above ? -1 : 1
      g.beginPath()
      g.moveTo(-5, ey - dir * 3)
      g.lineTo(0, ey + dir * 3)
      g.lineTo(5, ey - dir * 3)
      stroke(g, row.blocked ? cyan : '#ffd876', 2.0)
    }
    g.restore()
  }
}

export function damageNumber(g, row, x, y, t, reduced) {
  const age = Math.max(0, t - row.t)
  const healing = row.type === 'heal'
  const crit = Boolean(row.crit && !healing && !row.blocked)
  const heavy = !healing && !row.blocked && (crit || row.amount >= 80)
  const pop = reduced ? 0 : Math.max(0, 1 - age * 8) ** 2
  const color = healing ? '#76ffd6' : row.blocked ? cyan : crit ? '#ffd166' : heavy ? amber : light
  const size = (crit ? 32 : heavy ? 29 : 24) + pop * 6
  const label = (healing ? '+' : '') + row.amount
  g.save()
  g.globalAlpha = clamp((time.number - age) * 4.6)
  g.translate(x, y)
  if (crit) {
    g.font = '800 10.5px Drive, system-ui, sans-serif'
    g.lineWidth = 2.8
    g.strokeStyle = dark
    g.fillStyle = row.backCrit ? '#ffd166' : '#ff6b6b'
    const tagText = row.backCrit ? 'BACK' : 'CRIT'
    g.strokeText(tagText, 0, -size * 0.68)
    g.fillText(tagText, 0, -size * 0.68)
  }
  g.font = 'italic 900 ' + size + 'px Drive, sans-serif'
  g.lineWidth = 3.8
  g.strokeStyle = dark
  g.fillStyle = color
  g.strokeText(label, 0, 0)
  g.fillText(label, 0, 0)
  if (row.blocked || row.count > 1) {
    const dx = Math.ceil(g.measureText(label).width / 2) + 11
    if (row.blocked) {
      g.beginPath()
      g.moveTo(dx, -7)
      g.lineTo(dx + 5, -5)
      g.lineTo(dx + 4, 1)
      g.lineTo(dx, 5)
      g.lineTo(dx - 4, 1)
      g.lineTo(dx - 5, -5)
      g.closePath()
      stroke(g, cyan, 1.75)
    } else {
      g.font = '700 13px Drive, sans-serif'
      g.strokeText('×' + row.count, dx + 2, 4)
      g.fillText('×' + row.count, dx + 2, 4)
    }
  }
  g.restore()
}

const _calloutWidthCache = new Map()
const _killNameWidthCache = new Map()
function cachedWidth(g, cache, key, fallback) {
  let w = cache.get(key)
  if (w === undefined) {
    w = g.measureText ? g.measureText(key).width : fallback
    if (cache.size >= 64) cache.clear()
    cache.set(key, w)
  }
  return w
}

// Crisp vector skull / elimination emblem (zero emoji/font inconsistency, zero shadowBlur).
function drawSkullEmblem(g, cx, cy, size, color) {
  if (!g.beginPath || !g.arc) return
  const r = size * 0.42
  g.save()
  g.translate(cx, cy)
  // Cranium
  g.beginPath()
  g.arc(0, -r * 0.18, r, Math.PI * 0.85, Math.PI * 2.15)
  g.lineTo(r * 0.56, r * 0.82)
  g.lineTo(-r * 0.56, r * 0.82)
  g.closePath()
  g.fillStyle = color
  g.fill()
  // Eye sockets
  g.fillStyle = '#1b070a'
  g.beginPath()
  g.arc(-r * 0.36, -r * 0.14, r * 0.24, 0, tau)
  g.arc(r * 0.36, -r * 0.14, r * 0.24, 0, tau)
  g.fill()
  // Jaw notch lines
  if (g.fillRect) {
    g.fillRect(-r * 0.22, r * 0.38, r * 0.14, r * 0.44)
    g.fillRect(r * 0.08, r * 0.38, r * 0.14, r * 0.44)
  }
  g.restore()
}

export function multiKillLabel(chain, code) {
  if (!(chain >= 2)) return ''
  if (chain === 2) return translate('DOUBLE KILL', '雙殺', code)
  if (chain === 3) return translate('TRIPLE KILL', '三殺', code)
  if (chain === 4) return translate('QUAD KILL', '四殺', code)
  return `${translate('MULTI-KILL', '連殺', code)} ×${chain}`
}

export function killConfirm(g, kills, y, t, zh, reduced) {
  if (!kills.length) return
  const { t: start, name, chain, weapon, role, ace } = kills[0]
  const age = t - start
  if (age < 0 || age >= time.kill) return
  const koCode = typeof zh === 'string' ? (normalizeLocale(zh) || 'en') : (zh ? 'zh-HK' : 'en')
  const koLabel = translate('ELIMINATED', '擊破', koCode)
  const mkLabel = multiKillLabel(chain, koCode)

  g.save()
  const enter = reduced ? 1 : clamp(age / 0.09)
  const popScale = reduced ? 1 : (1 + 0.14 * (1 - enter) ** 2)
  const top = y + (reduced ? 0 : 8 * (1 - enter) ** 2)
  g.globalAlpha = clamp(Math.min(enter * 2.5, (time.kill - age) * 3.6))
  g.translate(0, top)
  if (popScale !== 1) g.scale(popScale, popScale)

  g.font = 'italic 900 13px Drive, "PingFang HK", sans-serif'
  const koW = Math.min(92, cachedWidth(g, _killNameWidthCache, koLabel, koLabel.length * 8))
  g.font = '700 15.5px Drive, "PingFang HK", sans-serif'
  const nameW = Math.min(140, cachedWidth(g, _killNameWidthCache, name || '', (name || '').length * 8.5))
  const badgeW = Math.max(198, 28 + 24 + koW + 10 + nameW + 26)
  const badgeH = 34
  const x0 = -badgeW / 2

  // Bold crimson/gold Liquid Glass kill badge
  const fill = ace || chain >= 2 ? 'rgba(66,22,12,0.82)' : 'rgba(56,12,18,0.80)'
  const rim = ace || chain >= 2 ? 'rgba(255,214,104,0.92)' : 'rgba(255,98,85,0.90)'
  glass(g, x0, -badgeH / 2, badgeW, badgeH, badgeH / 2, fill, rim, true)

  // Left crimson/gold accent glow bar
  traceRoundRect(g, x0 + 4, -badgeH / 2 + 5, 3, badgeH - 10, 1.5)
  g.fillStyle = ace || chain >= 2 ? gold : red
  g.fill()

  // Skull / elimination emblem + weapon icon
  drawSkullEmblem(g, x0 + 20, 0, 16, ace || chain >= 2 ? gold : '#ff7b70')
  const mark = weaponMark(weapon || 2, role ?? 0, koCode)
  glyph(g, mark.icon, x0 + 42, 0, 19, '#f6fdff')

  // ELIMINATED + victim name
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = 'italic 900 12.5px Drive, "PingFang HK", sans-serif'
  g.fillStyle = 'rgba(2,10,20,0.85)'
  g.fillText(koLabel, x0 + 57, 1, 92)
  g.fillStyle = ace || chain >= 2 ? gold : '#ff9486'
  g.fillText(koLabel, x0 + 56, 0, 92)

  g.font = '700 15.5px Drive, "PingFang HK", sans-serif'
  g.fillStyle = 'rgba(2,10,20,0.85)'
  g.fillText(name, x0 + 64 + koW, 1, 140)
  g.fillStyle = light
  g.fillText(name, x0 + 63 + koW, 0, 140)

  // Multi-kill callout pill stacked directly above the kill badge (DOUBLE / TRIPLE / MULTI-KILL)
  if (mkLabel) {
    g.font = 'italic 900 12px Drive, "PingFang HK", sans-serif'
    const mw = Math.max(106, cachedWidth(g, _calloutWidthCache, mkLabel, mkLabel.length * 8) + 26)
    glass(g, -mw / 2, -badgeH / 2 - 24, mw, 20, 10, 'rgba(72,44,8,0.86)', 'rgba(255,216,104,0.92)', true)
    g.textAlign = 'center'
    g.fillStyle = 'rgba(4,10,18,0.85)'
    g.fillText(mkLabel, 0, -badgeH / 2 - 13, mw - 12)
    g.fillStyle = '#ffe994'
    g.fillText(mkLabel, 0, -badgeH / 2 - 14, mw - 12)
  }
  g.restore()
}

export function drawCallouts(g, callouts, y, t, lang, reduced) {
  if (!callouts?.length) return
  const code = typeof lang === 'string' ? (normalizeLocale(lang) || 'en') : (lang ? 'zh-HK' : 'en')
  const { kind, t: start } = callouts[0]
  const spec = CALLOUT_TEXT[kind]
  if (!spec) return
  const age = t - start
  if (age < 0 || age >= time.callout) return
  const fadeIn = reduced ? 1 : clamp(age / 0.08)
  const fadeOut = clamp((time.callout - age) / 0.28)
  const alpha = Math.min(fadeIn, fadeOut)
  if (alpha <= 0.01) return
  const slide = reduced ? 0 : (1 - fadeIn) * 6
  const [en, zhText, color] = spec
  const label = translate(en, zhText, code)
  g.save()
  g.globalAlpha = alpha
  g.translate(0, y - slide)
  g.font = 'italic 900 13.5px Drive, "PingFang HK", sans-serif'
  const w = Math.max(108, cachedWidth(g, _calloutWidthCache, label, label.length * 8) + 34)
  const half = w / 2
  const scrim = g.createLinearGradient(-half, 0, half, 0)
  scrim.addColorStop(0, 'rgba(6,16,26,0)')
  scrim.addColorStop(0.24, 'rgba(6,18,30,0.52)')
  scrim.addColorStop(0.76, 'rgba(6,18,30,0.52)')
  scrim.addColorStop(1, 'rgba(6,16,26,0)')
  g.fillStyle = scrim
  g.fillRect(-half, -12, w, 24)
  const lineGrad = g.createLinearGradient(-half * 0.7, 0, half * 0.7, 0)
  lineGrad.addColorStop(0, 'rgba(255,255,255,0)')
  lineGrad.addColorStop(0.5, color)
  lineGrad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = lineGrad
  g.fillRect(-half * 0.7, 11, w * 0.7, 1.4)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(2,10,20,0.85)'
  g.fillText(label, 0, 1, w - 16)
  g.fillStyle = color
  g.fillText(label, 0, 0, w - 16)
  g.restore()
}

export function punchScale(punchAt, t, reduced, killPunchAt = -Infinity) {
  if (reduced) return 1
  if (Number.isFinite(killPunchAt)) {
    const kAge = t - killPunchAt
    if (kAge >= 0 && kAge < time.killPunch) {
      return 1 + 0.28 * Math.sin((1 - kAge / time.killPunch) * Math.PI * 0.5)
    }
  }
  if (!Number.isFinite(punchAt)) return 1
  const age = t - punchAt
  if (age < 0 || age >= time.punch) return 1
  return 1 + 0.08 * Math.sin((1 - age / time.punch) * Math.PI * 0.5)
}
