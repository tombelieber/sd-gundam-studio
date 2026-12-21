import { arsenal } from './arsenal.mjs'
import { normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'

const time = { attack: .16, rise: .018, hit: .22, finish: .34, direction: .72, number: .82, kill: 1.48, callout: 1.15, lockBreak: .38, punch: .038 }
const clamp = x => Math.max(0, Math.min(x, 1))
const attackKick = weapon => weapon >= 4 && weapon <= 8 ? 8 : 4
const light = '#f8ffff', dark = '#03131dee', red = '#ff5540', amber = '#ffca4e', cyan = '#70edff', gold = '#ffd464'
const tau = Math.PI * 2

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
  let attack, impact, prime, lockBrokenAt = -Infinity, punchAt = -Infinity, ultChargeAt = -Infinity, ultWaveAt = -Infinity

  function pushCallout(kind, t) {
    if (!CALLOUT_TEXT[kind]) return
    const existing = callouts.find(c => c.kind === kind && t - c.t < .35)
    if (existing) { existing.t = t; return }
    callouts.unshift({ kind, t })
    if (callouts.length > 3) callouts.pop()
  }

  function reset() {
    incoming.clear()
    numbers.clear()
    kills.length = 0
    callouts.length = 0
    attack = impact = prime = null
    lockBrokenAt = -Infinity
    punchAt = -Infinity
    ultChargeAt = -Infinity
    ultWaveAt = -Infinity
  }

  function update(players, me, events, t) {
    if (!me.hp || events.some(e => e.type === 'spawn' && e.id === me.id)) reset()
    if (!me.hp) return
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
      if (e.type === 'hit' && e.target === me.id && source && (e.amount > 0 || e.blocked === 2 || e.justGuard)) {
        const angle = Math.atan2(source.x - me.x, me.z - source.z)
        const justG = e.blocked === 2 || !!e.justGuard
        incoming.set(e.id, { angle, t, amount: e.amount, blocked: !!e.blocked, justGuard: justG })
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
        const victim = players[e.target]
        const isAce = Boolean(e.bounty || e.ace || victim?.ace || victim?.bounty || (victim?.streak ?? 0) >= 3)
        if (isAce) pushCallout('aceBounty', t)
        const chain = kills[0] && t - kills[0].t < time.kill ? kills[0].chain + 1 : 1
        kills.unshift({ t, chain, name: victim?.name || '', ace: isAce })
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
    get ultChargeAt() { return ultChargeAt },
    get ultWaveAt() { return ultWaveAt } }
}

function stroke(g, color, width) {
  g.strokeStyle = dark
  g.lineWidth = width + 2.1
  g.stroke()
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

// The white sight represents aim, the diagonal blades confirm armor damage.
// A blocked shot has open cyan corners. A lethal hit gets a red double strike.
export function impactMark(g, impact, t, reduced) {
  if (!impact) return
  const { kill, blocked, crit, amount, finisher } = impact
  const u = clamp((t - impact.t) / (kill ? time.finish : time.hit))
  const punch = reduced ? 0 : Math.max(0, 1 - u * 2) ** 2
  const heavy = crit || amount >= 80 || finisher
  const tone = kill ? red : blocked ? cyan : crit ? '#ff595e' : heavy ? amber : light
  const weight = kill ? 4.6 : crit ? 4.4 : heavy ? 4 : 3
  const d = (kill ? 8 : crit ? 9 : 10) + punch * (heavy ? 7 : 4)
  const reach = d + (kill ? 13 : crit ? 13 : heavy ? 11 : 8)
  g.save()
  g.globalAlpha = clamp((1 - u) * 2.25)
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
    if (kill || heavy && !blocked) {
      g.moveTo(reach + 2, reach + 2)
      g.lineTo(reach + 5, reach + 5)
    }
    g.rotate(Math.PI / 2)
  }
  stroke(g, tone, weight + punch)
  if (crit && !kill && !blocked) {
    g.font = '800 11px Drive, system-ui, sans-serif'
    g.textAlign = 'center'
    g.fillStyle = amber
    g.fillText('CRIT', 0, -reach - 8)
  }
  if ((kill || crit) && !reduced && u < .6) {
    g.globalAlpha = clamp(1 - u / .6) * (kill ? .78 : .56)
    g.strokeStyle = kill ? light : amber
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(0, 0, (kill ? 24 : 18) + (kill ? 56 : 36) * u, 0, tau)
    g.stroke()
  }
  g.restore()
}

// A brief light leak on the affected edge. The strongest source owns the
// rim while independent chevrons keep every attacker direction visible.
export function peripheral(g, incoming, camera, w, h, t, reduced) {
  if (reduced || !incoming.size) return
  let strength = 0, strike
  for (const row of incoming.values()) {
    const decay = clamp(1 - (t - row.t) / .37)
    const energy = decay * decay * (.18 + .28 * clamp(row.amount / 110))
    if (energy > strength) { strength = energy; strike = row }
  }
  if (strength < .01) return
  const basis = camera.matrixWorld.elements
  const a = strike.angle - Math.atan2(basis[2], basis[0])
  const dx = Math.sin(a), dy = -Math.cos(a)
  const r = .5 * Math.min(w / Math.abs(dx), h / Math.abs(dy))
  const tone = strike.blocked ? cyan : red
  g.save()
  g.globalAlpha = strength
  g.translate(w / 2 + dx * r, h / 2 + dy * r)
  g.rotate(a)
  g.scale(Math.min(w, h) * .64, Math.min(w, h) * .24)
  const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1)
  fade.addColorStop(0, tone)
  fade.addColorStop(.47, tone + '5a')
  fade.addColorStop(1, tone + '00')
  g.fillStyle = fade
  g.fillRect(-1, -1, 2, 2)
  g.restore()
}

export function direction(g, incoming, camera, t, reduced, obstructed) {
  const basis = camera.matrixWorld.elements
  const yaw = Math.atan2(basis[2], basis[0])
  for (const row of incoming.values()) {
    const life = clamp(1 - (t - row.t) / time.direction)
    const weight = clamp(row.amount / 110)
    const bearing = row.angle - yaw
    // Keep the source bearing, but step over names and confirmed damage.
    // Pin the selected radius for this strike to prevent aim-time jitter.
    row.radius ??= [93, 133, 65, 165].find(r => !obstructed(Math.sin(bearing) * r, -Math.cos(bearing) * r)) ?? 93
    const r = row.radius + (reduced ? 0 : life ** 5 * 7)
    const spread = .17 + weight * .19
    g.save()
    g.globalAlpha = clamp(life * 1.9)
    g.rotate(bearing)
    const color = row.blocked ? cyan : red
    g.beginPath()
    g.arc(0, 0, r, -Math.PI / 2 - spread, -Math.PI / 2 + spread)
    stroke(g, color, 3 + weight * 4)
    g.beginPath()
    g.moveTo(-7, 6 - r)
    g.lineTo(0, 14 - r)
    g.lineTo(7, 6 - r)
    stroke(g, row.blocked ? cyan : '#ff9682', 2.4)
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

export function killConfirm(g, kills, y, t, zh, reduced) {
  if (!kills.length) return
  g.save()
  // Sleek feathered scrim + coral glow underline (Overwatch 2 / Marvel Rivals style).
  const { t: start, name, chain } = kills[0]
  const age = t - start
  const top = y + (reduced ? 0 : 7 * clamp(1 - age * 8) ** 2)
  g.globalAlpha = clamp((time.kill - age) * 3.8)
  g.font = '700 16px Drive, "PingFang HK", sans-serif'
  const count = chain > 1 ? 26 : 0
  const textW = Math.min(130, cachedWidth(g, _killNameWidthCache, name, name.length * 8)) + 58 + count
  const half = textW / 2 + 26
  const left = -textW / 2
  const scrim = g.createLinearGradient(-half, 0, half, 0)
  scrim.addColorStop(0, 'rgba(6,16,26,0)')
  scrim.addColorStop(0.24, 'rgba(6,16,26,0.48)')
  scrim.addColorStop(0.76, 'rgba(6,16,26,0.48)')
  scrim.addColorStop(1, 'rgba(6,16,26,0)')
  g.fillStyle = scrim
  g.fillRect(-half, top - 14, half * 2, 28)

  const underline = g.createLinearGradient(-half * 0.72, 0, half * 0.72, 0)
  underline.addColorStop(0, 'rgba(255,85,64,0)')
  underline.addColorStop(0.5, 'rgba(255,98,85,0.88)')
  underline.addColorStop(1, 'rgba(255,85,64,0)')
  g.fillStyle = underline
  g.fillRect(-half * 0.72, top + 13, half * 1.44, 1.5)

  g.textAlign = 'left'
  const koCode = typeof zh === 'string' ? (normalizeLocale(zh) || 'en') : (zh ? 'zh-HK' : 'en')
  const koLabel = translate('KO', '擊破', koCode)
  g.fillStyle = 'rgba(2,10,20,0.82)'
  g.fillText(koLabel, left + 6, top + 1.5, 36)
  if (count) g.fillText('×' + chain, left + 46, top + 1.5, 22)
  g.fillText(name, left + 48 + count, top + 1.5, 130)
  g.fillStyle = '#ff9685'
  g.fillText(koLabel, left + 6, top + .5, 36)
  if (count) {
    g.fillStyle = amber
    g.fillText('×' + chain, left + 46, top + .5, 22)
  }
  g.fillStyle = light
  g.fillText(name, left + 48 + count, top + .5, 130)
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

export function punchScale(punchAt, t, reduced) {
  if (reduced || !Number.isFinite(punchAt)) return 1
  const age = t - punchAt
  if (age < 0 || age >= time.punch) return 1
  return 1 + 0.08 * Math.sin((1 - age / time.punch) * Math.PI * 0.5)
}
