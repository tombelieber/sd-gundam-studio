import { obstruction } from './map.mjs'
import { center, traceSniper } from './sim-aim.mjs'
import { normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'
import { isValidPlayableUnit, resolveActiveWeaponSpec } from './unit-kit-resolver.mjs'

const resolveScopeLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

export const SNIPER_WEAPON = 5
export const SNIPER_ZOOMS = Object.freeze([2, 4, 8, 16])
export const SNIPER_FOVS = Object.freeze([26, 13, 6.5, 3.2])
export const SNIPER_BASE_FOV = 54
export const SNIPER_CHARGE_DURATION = 1.0
export const SNIPER_SCOPED_RANGE = 850
export const SNIPER_SCOPED_RECOVERY = 0.85
export const SNIPER_BEAM_LIFE = 2.8
export const SNIPER_REVEAL_DURATION = 4.5
export const SNIPER_STEALTH_TAG_RANGE = 42
export const SNIPER_STEALTH_SPEED = 6
export const SNIPER_INTEREST_RANGE = 900

// Simulator-only sniper state stored on a Symbol so network keyframes stay pure.
const SNIPER_STATE = Symbol('sniper')

export function sniperStateOf(pilot, create = false) {
  if (!pilot) return null
  let s = pilot[SNIPER_STATE]
  if (!s && create) {
    s = { scoping: false, charge: 0, revealUntil: 0 }
    pilot[SNIPER_STATE] = s
  }
  return s || null
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const lerp = (a, b, t) => a + (b - a) * t
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * Math.max(0, dt)))

export function pilotHasSniperScope(pilot, curWeapon = pilot?.weapon) {
  if (!pilot || curWeapon !== SNIPER_WEAPON) return false
  if (!isValidPlayableUnit(pilot.unit) || pilot.unit === 0) return true
  const spec = resolveActiveWeaponSpec(pilot.unit, pilot.mobilityMode ? 1 : 0, 2, pilot.altMask || 0)
  return Boolean(spec?.scope || spec?.behavior === 'hitscan-sniper')
}

export function isSniperActive(pilot, input) {
  return Boolean(
    pilot &&
    pilot.hp > 0 &&
    pilotHasSniperScope(pilot) &&
    !pilot.stow &&
    !pilot.guard &&
    !pilot.dashing &&
    input?.lock
  )
}

export function clampZoomIndex(index) {
  const n = Number.isFinite(index) ? Math.round(index) : 0
  return clamp(n, 0, SNIPER_ZOOMS.length - 1)
}

export function sniperZoomForIndex(index) {
  return SNIPER_ZOOMS[clampZoomIndex(index)]
}

export function sniperFovForIndex(index) {
  return SNIPER_FOVS[clampZoomIndex(index)]
}

export function sniperSensitivityScale(fov, baseFov = SNIPER_BASE_FOV) {
  if (!Number.isFinite(fov) || !Number.isFinite(baseFov) || fov <= 0 || baseFov <= 0) return 1
  const ratio = Math.tan((fov * Math.PI) / 360) / Math.tan((baseFov * Math.PI) / 360)
  return clamp(ratio, 0.04, 1)
}

export function sniperPhase(charge) {
  const c = clamp(charge || 0, 0, 1)
  if (c >= 0.995) return 2
  if (c >= 0.4) return 1
  return 0
}

export function sniperDamage(charge, crit = false) {
  const c = clamp(charge || 0, 0, 1)
  const body = Math.round(95 + 115 * c)
  // Full-charge crit deals 340 (leaves a full 420 HP pilot on a sliver of 80 HP).
  return crit ? Math.round(body * 1.619) : body
}

export function isStealthSniping(pilot, now = 0) {
  if (!pilot || pilot.hp <= 0) return false
  const s = sniperStateOf(pilot)
  const scoping = s ? s.scoping : Boolean(pilot.scoping)
  if (!scoping) return false
  const revealUntil = s ? s.revealUntil : (pilot.sniperRevealUntil ?? 0)
  if (revealUntil > now) return false
  const speed = Math.hypot(pilot.vx || 0, pilot.vy || 0, pilot.vz || 0)
  return speed <= SNIPER_STEALTH_SPEED
}

export function inSniperCone(observer, target, minCos = 0.84) {
  if (!observer || !target) return false
  const dx = target.x - observer.x
  const dy = target.y - observer.y
  const dz = target.z - observer.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 1e-4) return true
  const cp = Math.cos(observer.pitch || 0)
  const fx = Math.sin(observer.yaw || 0) * cp
  const fy = Math.sin(observer.pitch || 0)
  const fz = -Math.cos(observer.yaw || 0) * cp
  return (dx * fx + dy * fy + dz * fz) / dist >= minCos
}

export function sniperRangefinder(state, me, maxRange = SNIPER_SCOPED_RANGE) {
  if (!state || !me) return { distance: maxRange, target: null, crit: false, inRange: true }
  const hit = traceSniper(state, me, maxRange)
  if (hit?.target) {
    return {
      distance: hit.distance,
      target: hit.target,
      crit: hit.crit,
      inRange: hit.distance <= maxRange
    }
  }
  const origin = center(me)
  const cp = Math.cos(me.pitch || 0)
  const vx = Math.sin(me.yaw || 0) * cp
  const vy = Math.sin(me.pitch || 0)
  const vz = -Math.cos(me.yaw || 0) * cp
  const end = {
    x: origin.x + vx * maxRange,
    y: origin.y + vy * maxRange,
    z: origin.z + vz * maxRange
  }
  const t = obstruction(origin, end, 0, state.damageChunks, state.airspace)
  const distance = t * maxRange
  return { distance, target: null, crit: false, inRange: distance <= maxRange }
}

export function createSniperOptics() {
  let active = false
  let open = 0
  let zoomIndex = 0
  let zoomDisplay = 0
  let charge = 0
  let readyPulse = 0
  let critPulse = 0
  let blockedPulse = 0
  let killPulse = 0
  let shotFlash = 0
  let hitFlash = 0
  let recoilCooldown = 0
  let pendingZoomDelta = 0
  let lastRevealUntil = 0

  function reset() {
    active = false
    open = 0
    zoomIndex = 0
    zoomDisplay = 0
    charge = 0
    readyPulse = 0
    critPulse = 0
    blockedPulse = 0
    killPulse = 0
    shotFlash = 0
    hitFlash = 0
    recoilCooldown = 0
    pendingZoomDelta = 0
    lastRevealUntil = 0
  }

  function stepZoom(delta) {
    if (!delta) return false
    const next = clampZoomIndex(zoomIndex + (delta > 0 ? 1 : -1))
    if (next === zoomIndex) return false
    zoomIndex = next
    pendingZoomDelta = delta > 0 ? 1 : -1
    return true
  }

  function setZoom(index) {
    const next = clampZoomIndex(index)
    if (next === zoomIndex) return false
    pendingZoomDelta = next > zoomIndex ? 1 : -1
    zoomIndex = next
    return true
  }

  function cycleZoom() {
    zoomIndex = (zoomIndex + 1) % SNIPER_ZOOMS.length
    pendingZoomDelta = 1
    return SNIPER_ZOOMS[zoomIndex]
  }

  function update(me, input, events, dt, now, state, reduced = false) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60
    const nextActive = isSniperActive(me, input)
    const scopeIn = nextActive && !active
    const scopeOut = !nextActive && active
    active = nextActive

    const targetOpen = active ? 1 : 0
    open = reduced ? targetOpen : damp(open, targetOpen, active ? 18 : 20, step)
    if (Math.abs(open - targetOpen) < 0.004) open = targetOpen
    zoomDisplay = reduced ? zoomIndex : damp(zoomDisplay, zoomIndex, 16, step)

    let firedScoped = false
    let critHit = false
    if (events?.length && me) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]
        if (e.id !== me.id) continue
        if (e.type === 'shot' && e.weapon === SNIPER_WEAPON && (e.scoped || e.hand === 3 || active)) {
          firedScoped = true
          shotFlash = 1
          lastRevealUntil = Math.max(lastRevealUntil, (now || 0) + SNIPER_REVEAL_DURATION)
        }
        if (e.type === 'hit' && e.weapon === SNIPER_WEAPON) {
          hitFlash = 1
          if (e.blocked) {
            blockedPulse = 1
          } else if (e.crit || (e.amount ?? 0) >= 280) {
            critHit = true
            critPulse = 1
          }
        }
        if (e.type === 'kill' && e.weapon === SNIPER_WEAPON) {
          killPulse = 1
        }
      }
    }

    if (firedScoped) {
      charge = 0
      // Align client charge delay with server sim-combat.mjs SNIPER_SCOPED_RECOVERY - 0.25 (0.60s).
      recoilCooldown = 0.60
      readyPulse = 0
    }

    recoilCooldown = Math.max(0, recoilCooldown - step)
    readyPulse = Math.max(0, readyPulse - step * 2.2)
    critPulse = Math.max(0, critPulse - step * 2.4)
    blockedPulse = Math.max(0, blockedPulse - step * 2.6)
    killPulse = Math.max(0, killPulse - step * 2.0)
    shotFlash = Math.max(0, shotFlash - step * 6.5)
    hitFlash = Math.max(0, hitFlash - step * 3.8)

    const prevCharge = charge
    const auth = sniperStateOf(me)
    if (active && recoilCooldown <= 0) {
      if (auth && Number.isFinite(auth.charge) && auth.charge >= 0) {
        // Blend smoothly with authoritative server charge when available.
        charge = Math.max(auth.charge, Math.min(1, charge + step / SNIPER_CHARGE_DURATION))
        if (Math.abs(charge - auth.charge) > 0.28) charge = auth.charge
      } else {
        charge = Math.min(1, charge + step / SNIPER_CHARGE_DURATION)
      }
    } else if (!active) {
      charge = 0
    }

    const tick50 = active && prevCharge < 0.5 && charge >= 0.5
    const tick75 = active && prevCharge < 0.75 && charge >= 0.75
    const ready100 = active && prevCharge < 0.995 && charge >= 0.995
    if (ready100) readyPulse = 1

    const zoomChanged = pendingZoomDelta !== 0
    const zoomPitch = 0.92 + zoomIndex * 0.14
    pendingZoomDelta = 0

    const revealLeft = Math.max(0, Math.max(auth?.revealUntil ?? 0, lastRevealUntil) - (now || 0))
    const stealth = active && revealLeft <= 0 &&
      Math.hypot(me?.vx || 0, me?.vy || 0, me?.vz || 0) <= SNIPER_STEALTH_SPEED

    const rangeInfo = active && open > 0.35 && state && me
      ? sniperRangefinder(state, me, SNIPER_SCOPED_RANGE)
      : null

    return {
      active,
      open,
      zoomIndex,
      zoomDisplay,
      zoom: SNIPER_ZOOMS[zoomIndex],
      fov: SNIPER_FOVS[zoomIndex],
      sensitivityScale: active ? sniperSensitivityScale(SNIPER_FOVS[zoomIndex]) : 1,
      charge,
      phase: sniperPhase(charge),
      readyPulse,
      critPulse,
      blockedPulse,
      killPulse,
      shotFlash,
      hitFlash,
      stealth,
      revealLeft,
      rangeInfo,
      cues: {
        active,
        charge,
        scopeIn,
        scopeOut,
        zoomChanged,
        zoomPitch,
        tick50,
        tick75,
        ready100,
        critHit
      }
    }
  }

  return {
    reset,
    stepZoom,
    setZoom,
    cycleZoom,
    update,
    get active() { return active },
    get open() { return open },
    get zoomIndex() { return zoomIndex },
    get zoom() { return SNIPER_ZOOMS[zoomIndex] },
    get fov() { return SNIPER_FOVS[zoomIndex] },
    get charge() { return charge }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function drawInkLine(ctx, x1, y1, x2, y2, color, width = 1.2) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.strokeStyle = 'rgba(3, 12, 24, 0.84)'
  ctx.lineWidth = width + 2
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

export function drawSniperScope(ctx, w, h, scope, me, t = 0, zh = false, reduced = false, touch = false, layout = null) {
  if (!scope || !(scope.open > 0.02)) return
  const code = resolveScopeLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const alpha = clamp(scope.open, 0, 1)
  const cx = w / 2
  const cy = h / 2
  const minDim = Math.min(w, h)
  const aperture = minDim * (0.44 + (1 - alpha) * 0.14)
  const compact = w < 720 || h < 480
  const portrait = h > w
  const shortLandscape = compact && !portrait && h < 450
  const charge = clamp(scope.charge || 0, 0, 1)
  const phase = scope.phase ?? sniperPhase(charge)
  const chargeColor = phase === 2 ? '#ffd166' : phase === 1 ? '#5ff0ff' : '#e6f6ff'
  const readyGlow = phase === 2 ? (reduced ? 0.55 : 0.45 + 0.3 * Math.sin(t * 9)) : 0
  const targetLocked = Boolean(scope.rangeInfo?.target)
  const critAligned = Boolean(scope.rangeInfo?.crit)
  const arcR = shortLandscape ? 32 : compact ? 40 : 54

  ctx.save()
  ctx.globalAlpha = alpha

  // 1. Deep sapphire optical vignette — preserves faint peripheral motion while focusing the lens.
  const vig = ctx.createRadialGradient(cx, cy, aperture * 0.78, cx, cy, Math.hypot(cx, cy) * 1.05)
  vig.addColorStop(0, 'rgba(4, 12, 24, 0)')
  vig.addColorStop(0.56, 'rgba(4, 13, 27, 0.22)')
  vig.addColorStop(0.76, 'rgba(3, 10, 22, 0.82)')
  vig.addColorStop(1, 'rgba(2, 7, 16, 0.94)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)

  // 2. Frosted Liquid Glass circular optical aperture + top-left specular Fresnel rim.
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, aperture, 0, Math.PI * 2)
  ctx.strokeStyle = phase === 2 ? 'rgba(255, 209, 102, 0.34)' : 'rgba(135, 226, 255, 0.24)'
  ctx.lineWidth = 1.6
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(cx, cy, aperture + 4, -Math.PI * 0.88, -Math.PI * 0.18)
  ctx.strokeStyle = 'rgba(224, 248, 255, 0.26)'
  ctx.lineWidth = 1.4
  ctx.stroke()

  // Subtle Gundam SEED OS perimeter degree ticks (12 radial ticks around bezel).
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    const major = i % 3 === 0
    const r0 = aperture - (major ? 12 : 6)
    const r1 = aperture - 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
    ctx.strokeStyle = major ? 'rgba(170, 238, 255, 0.48)' : 'rgba(140, 212, 245, 0.22)'
    ctx.lineWidth = major ? 1.5 : 1
    ctx.stroke()
  }
  ctx.restore()

  // 3. Precision hairline crosshair + mil-dot stadia marks.
  const gap = 8 + (1 - charge) * 6
  const rawInnerSpan = Math.min(aperture * 0.82, 240)
  // On phone landscape touch screens, keep horizontal reticle ticks clear of the
  // right-side .pilot-scope-zoom rail (which sits just left of .pilot-actions).
  const innerSpan = shortLandscape && touch
    ? Math.min(
        rawInnerSpan,
        layout?.fire?.left > cx + 110
          ? Math.max(58, layout.fire.left - cx - 58)
          : Math.min(aperture * 0.44, 72)
      )
    : rawInnerSpan
  const hairColor = critAligned ? '#ff6f61' : targetLocked ? '#ffd166' : 'rgba(232, 250, 255, 0.9)'

  // Horizontal & vertical primary hairlines (break bottom vertical hairline before charge arc / % readout / rangefinder)
  const topY = shortLandscape && touch
    ? Math.max(82, cy - aperture + 42)
    : Math.max(92, cy - aperture + (compact ? 22 : 28))
  const topHairEnd = Math.max(gap + 8, Math.min(innerSpan * 0.72, cy - (topY + 36)))
  const botHairBreak = Math.min(innerSpan * 0.72, arcR - 6)
  drawInkLine(ctx, cx - innerSpan, cy, cx - gap, cy, 'rgba(190, 238, 255, 0.55)', 1)
  drawInkLine(ctx, cx + gap, cy, cx + innerSpan, cy, 'rgba(190, 238, 255, 0.55)', 1)
  drawInkLine(ctx, cx, cy - topHairEnd, cx, cy - gap, 'rgba(190, 238, 255, 0.55)', 1)
  if (botHairBreak > gap + 4) {
    drawInkLine(ctx, cx, cy + gap, cx, cy + botHairBreak, 'rgba(190, 238, 255, 0.55)', 1)
  }

  // Inner sharp ticks along horizontal/vertical axes (mil-dots; skip vertical ticks inside charge text gap)
  for (let i = 1; i <= 4; i++) {
    const step = i * 24
    if (step >= innerSpan - 12) break
    const tick = i % 2 === 0 ? 5 : 3
    drawInkLine(ctx, cx - step, cy - tick, cx - step, cy + tick, 'rgba(160, 232, 255, 0.48)', 1)
    drawInkLine(ctx, cx + step, cy - tick, cx + step, cy + tick, 'rgba(160, 232, 255, 0.48)', 1)
    if (i <= 2 && step < botHairBreak - 4) {
      drawInkLine(ctx, cx - tick, cy + step, cx + tick, cy + step, 'rgba(160, 232, 255, 0.48)', 1)
    }
  }

  // Dynamic Widowmaker focusing chevrons (contract smoothly as charge -> 100%)
  const chevDist = 26 + (1 - charge) * 32
  const chevSize = 7
  for (const sign of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(cx + sign * (chevDist + chevSize), cy - chevSize)
    ctx.lineTo(cx + sign * chevDist, cy)
    ctx.lineTo(cx + sign * (chevDist + chevSize), cy + chevSize)
    ctx.strokeStyle = 'rgba(3, 12, 24, 0.8)'
    ctx.lineWidth = 3.2
    ctx.stroke()
    ctx.strokeStyle = chargeColor
    ctx.lineWidth = 1.6
    ctx.stroke()
  }

  // Center luminous aim dot
  ctx.beginPath()
  ctx.arc(cx, cy, critAligned ? 2.5 : 1.8, 0, Math.PI * 2)
  ctx.fillStyle = hairColor
  ctx.fill()
  if (critAligned || phase === 2) {
    ctx.beginPath()
    ctx.arc(cx, cy, critAligned ? 8 : 5 + readyGlow * 2, 0, Math.PI * 2)
    ctx.strokeStyle = critAligned ? 'rgba(255, 101, 93, 0.85)' : `rgba(255, 209, 102, ${0.45 + readyGlow * 0.4})`
    ctx.lineWidth = 1.4
    ctx.stroke()
  }

  // Ready pulse expanding ring on hitting 100%
  if (!reduced && scope.readyPulse > 0.01) {
    const pr = 18 + (1 - scope.readyPulse) * 44
    ctx.beginPath()
    ctx.arc(cx, cy, pr, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(255, 209, 102, ${scope.readyPulse * 0.8})`
    ctx.lineWidth = 2.2
    ctx.stroke()
  }

  // Discharge optical lens recoil bloom + impact confirmation flash (SDGO heavy punch!)
  if (!reduced && scope.shotFlash > 0.01) {
    const sf = scope.shotFlash
    const bloom = ctx.createRadialGradient(cx, cy, 4, cx, cy, aperture * 0.95)
    bloom.addColorStop(0, `rgba(220, 255, 245, ${(sf * 0.34).toFixed(3)})`)
    bloom.addColorStop(0.35, `rgba(95, 240, 255, ${(sf * 0.14).toFixed(3)})`)
    bloom.addColorStop(1, 'rgba(95, 240, 255, 0)')
    ctx.fillStyle = bloom
    ctx.fillRect(0, 0, w, h)
    // Crisp expanding discharge ring around crosshair
    ctx.beginPath()
    ctx.arc(cx, cy, 14 + (1 - sf) * 68, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(180, 255, 240, ${(sf * 0.72).toFixed(3)})`
    ctx.lineWidth = 2.6 * sf + 0.8
    ctx.stroke()
  }

  // Body hit crisp white-cyan X hitmarker flash inside scope
  if (scope.hitFlash > 0.01 && !(scope.critPulse > 0.01) && !(scope.blockedPulse > 0.01) && !(scope.killPulse > 0.01)) {
    const s = 12 + (1 - scope.hitFlash) * 8
    ctx.save()
    ctx.globalAlpha = alpha * scope.hitFlash
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      drawInkLine(ctx, cx + sx * 5, cy + sy * 5, cx + sx * s, cy + sy * s, '#f4fcff', 2.2)
    }
    ctx.restore()
  }

  // Blocked shot feedback (open cyan shield corners + BLOCKED label)
  if (scope.blockedPulse > 0.01) {
    const bp = scope.blockedPulse
    const d = 10 + (1 - bp) * 6
    ctx.save()
    ctx.globalAlpha = alpha * bp
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      drawInkLine(ctx, cx + sx * (d - 3), cy + sy * (d + 5), cx + sx * (d + 5), cy + sy * (d + 5), '#5de8ff', 2.2)
      drawInkLine(ctx, cx + sx * (d + 5), cy + sy * (d + 5), cx + sx * (d + 5), cy + sy * (d - 3), '#5de8ff', 2.2)
    }
    ctx.font = '800 11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#8ef5ff'
    ctx.fillText(tr('BLOCKED', '格擋'), cx, cy - 28)
    ctx.restore()
  }

  // Crit confirmation X flash (bold crimson-gold double-chevron burst)
  if (scope.critPulse > 0.01) {
    const s = 17 + (1 - scope.critPulse) * 14
    ctx.save()
    ctx.globalAlpha = alpha * scope.critPulse
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      drawInkLine(ctx, cx + sx * 6, cy + sy * 6, cx + sx * s, cy + sy * s, '#ff595e', 3.0)
      drawInkLine(ctx, cx + sx * (s + 3), cy + sy * (s + 3), cx + sx * (s + 7), cy + sy * (s + 7), '#ffd166', 2.2)
    }
    ctx.beginPath()
    ctx.arc(cx, cy, 12 + (1 - scope.critPulse) * 34, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(255, 209, 102, ${(scope.critPulse * 0.85).toFixed(3)})`
    ctx.lineWidth = 2.2
    ctx.stroke()
    ctx.font = '800 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffd166'
    ctx.fillText(tr('CRIT', '暴擊 CRIT'), cx, cy - 28)
    ctx.restore()
  }

  // Kill confirmation burst inside scope (crimson double-strike + KO tag)
  if (scope.killPulse > 0.01) {
    const kp = scope.killPulse
    const s = 15 + (1 - kp) * 16
    ctx.save()
    ctx.globalAlpha = alpha * kp
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      drawInkLine(ctx, cx + sx * 6, cy + sy * 6, cx + sx * s, cy + sy * s, '#ff4d45', 3.4)
      drawInkLine(ctx, cx + sx * (s + 3), cy + sy * (s + 3), cx + sx * (s + 8), cy + sy * (s + 8), '#ff9c8a', 2.4)
    }
    ctx.font = '900 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ff7b70'
    ctx.fillText(tr('KO', '擊破'), cx, cy - (scope.critPulse > 0.01 ? 46 : 28))
    ctx.restore()
  }

  // 4. OW Widowmaker 3-Phase Curved Charge Arc (bottom inner arc — zero eye travel)
  const startA = Math.PI * 0.24
  const endA = Math.PI * 0.76
  const sweep = endA - startA
  // Background glass track
  ctx.beginPath()
  ctx.arc(cx, cy, arcR, startA, endA)
  ctx.strokeStyle = 'rgba(6, 18, 34, 0.72)'
  ctx.lineWidth = 6.5
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, arcR, startA, endA)
  ctx.strokeStyle = 'rgba(180, 232, 255, 0.22)'
  ctx.lineWidth = 2.2
  ctx.stroke()
  // Active charge fill (left -> right across bottom arc, i.e., endA -> startA)
  if (charge > 0.01) {
    const fillFrom = endA - sweep * charge
    ctx.beginPath()
    ctx.arc(cx, cy, arcR, fillFrom, endA)
    ctx.strokeStyle = chargeColor
    ctx.lineWidth = phase === 2 ? 4.2 : 3.2
    ctx.stroke()
  }
  // Phase milestone notches (40% and 75%)
  for (const mark of [0.4, 0.75]) {
    const a = endA - sweep * mark
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * (arcR - 4.5), cy + Math.sin(a) * (arcR - 4.5))
    ctx.lineTo(cx + Math.cos(a) * (arcR + 4.5), cy + Math.sin(a) * (arcR + 4.5))
    ctx.strokeStyle = charge >= mark ? chargeColor : 'rgba(200, 235, 255, 0.45)'
    ctx.lineWidth = 1.4
    ctx.stroke()
  }
  // Charge % numeric readout right beside bottom arc
  const pct = Math.round(charge * 100)
  ctx.font = `800 ${shortLandscape ? 11.5 : compact ? 12 : 14}px ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (shortLandscape) {
    const label = phase === 2 ? `${pct}% · ${tr('MAX', '滿蓄')}` : `${pct}%`
    ctx.fillStyle = 'rgba(3, 12, 24, 0.85)'
    ctx.fillText(label, cx + 1, cy + arcR + 15)
    ctx.fillStyle = chargeColor
    ctx.fillText(label, cx, cy + arcR + 14)
  } else {
    ctx.fillStyle = 'rgba(3, 12, 24, 0.85)'
    ctx.fillText(`${pct}%`, cx + 1, cy + arcR + 17)
    ctx.fillStyle = chargeColor
    ctx.fillText(`${pct}%`, cx, cy + arcR + 16)
    if (phase === 2) {
      ctx.font = `700 ${compact ? 9.5 : 10.5}px system-ui, sans-serif`
      ctx.fillStyle = '#ffd166'
      ctx.fillText(tr('MAX CHARGE', '滿蓄 · 破甲暴擊'), cx, cy + arcR + 30)
    }
  }

  // 5. Right-Side Vertical Liquid Glass Magnification Rail (2x / 4x / 8x / 16x)
  // On touch devices, interactive DOM buttons replace this static canvas rail so players can tap/drag.
  if (!touch) {
  const railW = compact ? 44 : 52
  const railH = compact ? 128 : 168
  const railX = portrait
    ? w - railW - 12
    : Math.min(w - railW - 14, cx + aperture + (compact ? 6 : 18))
  const railY = portrait
    ? Math.max(92, cy - aperture - 10)
    : cy - railH / 2
  ctx.save()
  roundRect(ctx, railX, railY, railW, railH, 14)
  ctx.fillStyle = 'rgba(7, 18, 34, 0.56)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(175, 232, 255, 0.28)'
  ctx.lineWidth = 1
  ctx.stroke()

  // Sliding frosted highlight pill
  const slotPad = 14
  const usableH = railH - slotPad * 2
  const activeRatio = 1 - clamp(scope.zoomDisplay ?? scope.zoomIndex ?? 0, 0, SNIPER_ZOOMS.length - 1) / (SNIPER_ZOOMS.length - 1)
  const pillY = railY + slotPad + activeRatio * usableH
  roundRect(ctx, railX + 5, pillY - 12, railW - 10, 24, 9)
  ctx.fillStyle = 'rgba(95, 240, 255, 0.22)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(95, 240, 255, 0.72)'
  ctx.lineWidth = 1.2
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < SNIPER_ZOOMS.length; i++) {
    const rev = SNIPER_ZOOMS.length - 1 - i
    const y = railY + slotPad + (rev / (SNIPER_ZOOMS.length - 1)) * usableH
    const selected = i === scope.zoomIndex
    ctx.font = `${selected ? '800' : '600'} ${selected ? 12 : 10}px ui-monospace, SFMono-Regular, Menlo, monospace`
    ctx.fillStyle = selected ? '#f4fcff' : 'rgba(182, 214, 236, 0.62)'
    ctx.fillText(`${SNIPER_ZOOMS[i]}×`, railX + railW / 2, y)
  }
  ctx.font = '600 9px system-ui, sans-serif'
  ctx.fillStyle = 'rgba(175, 220, 245, 0.68)'
  ctx.fillText(portrait ? tr('ZOOM', '縮放') : tr('SCROLL', '滾輪縮放'), railX + railW / 2, railY + railH + 12)
  ctx.restore()
  }

  // 6. Upper-Aperture Minimal Optic Header + Capacitor Energy Pips (clear of top scoreboard/compass)
  const headText = tr('LONG-RANGE OPTIC', '長距離光學狙擊鏡')
  ctx.save()
  ctx.font = `700 ${compact ? 10 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const headW = Math.max(178, ctx.measureText(headText).width + 26)
  roundRect(ctx, cx - headW / 2, topY - 12, headW, 24, 12)
  ctx.fillStyle = 'rgba(7, 18, 34, 0.58)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(175, 232, 255, 0.28)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = 'rgba(226, 248, 255, 0.94)'
  ctx.fillText(headText, cx, topY)

  // 6 shot-capacity pips matching w5 maxAmmo (6 rounds; independent weaponAmmo[5] with direct p.ammo fallback)
  const hasPerWeapon = Array.isArray(me?.weaponAmmo) && Number.isFinite(me.weaponAmmo[SNIPER_WEAPON])
  const maxPips = 6
  const rawAmmo = Number.isFinite(me?.ammo) ? Math.max(0, me.ammo) : maxPips
  const w5Ammo = hasPerWeapon
    ? clamp(Math.floor(me.weaponAmmo[SNIPER_WEAPON]), 0, maxPips)
    : clamp(Math.floor(rawAmmo + 1e-6), 0, maxPips)
  const w5ReloadFrac = Array.isArray(me?.weaponReloadFrac) && Number.isFinite(me.weaponReloadFrac[SNIPER_WEAPON])
    ? clamp(me.weaponReloadFrac[SNIPER_WEAPON], 0, 1)
    : 0
  const pipW = 18
  const pipGap = 5
  const pipsTotal = maxPips * pipW + (maxPips - 1) * pipGap
  const pipX0 = cx - pipsTotal / 2
  const pipY = topY + 18
  for (let i = 0; i < maxPips; i++) {
    const fill = i < w5Ammo ? 1 : (i === w5Ammo ? w5ReloadFrac : 0)
    const px = pipX0 + i * (pipW + pipGap)
    roundRect(ctx, px, pipY, pipW, 4, 2)
    ctx.fillStyle = 'rgba(140, 200, 235, 0.22)'
    ctx.fill()
    if (fill > 0.01) {
      roundRect(ctx, px, pipY, pipW * fill, 4, 2)
      ctx.fillStyle = fill >= 0.995 ? (w5Ammo <= 1 ? '#ff9f5a' : '#5ff0ff') : '#ffcc62'
      ctx.fill()
    }
  }
  ctx.restore()

  // 7. Lower-Aperture Live Laser Rangefinder + Stealth / Exposure Pill (clear of bottom Ult ring & touch bar)
  const keysTop = touch && layout?.keys?.top > 0 ? layout.keys.top : h - (touch ? 88 : 118)
  const rawBotY = shortLandscape && touch
    ? Math.min(keysTop - 22, h - 102)
    : Math.min(h - 118, cy + aperture - (compact ? 26 : 34))
  const minBotY = cy + arcR + (shortLandscape ? 32 : phase === 2 ? 48 : 34)
  const botY = Math.max(minBotY, rawBotY)
  const distM = Math.round((scope.rangeInfo?.distance ?? SNIPER_SCOPED_RANGE) * 5)
  const zoomLabel = Number.isFinite(scope.zoom) && scope.zoom > 0
    ? scope.zoom
    : (SNIPER_ZOOMS[scope.zoomIndex ?? 0] ?? SNIPER_ZOOMS[0])
  const leftText = `${distM.toLocaleString('en-US')} m  ·  ${zoomLabel}×`
  const statusLabel = scope.revealLeft > 0
    ? tr('EXPOSED', '光束暴露') + ` ${scope.revealLeft.toFixed(1)}s`
    : scope.stealth
      ? tr('STEALTH', '潛行伏擊')
      : tr('OPTIC', '光學直瞄')
  const statusColor = scope.revealLeft > 0 ? '#ff8a5b' : scope.stealth ? '#5ef2b6' : '#9edbff'
  const showHp = Boolean(touch && me)
  const hpVal = showHp ? Math.max(0, Math.round(me.hp || 0)) : 0
  const maxHp = showHp ? Math.max(1, me.maxHp || 1) : 1
  const hpHealing = showHp && Boolean(me.autoHealing) && me.hp < me.maxHp
  const hpText = showHp ? `${hpVal}${hpHealing ? '+' : ''} HP` : ''
  const hpColor = hpVal < 0.27 * maxHp ? '#ff6255' : hpHealing ? '#5ef2a6' : '#f2fbff'

  ctx.save()
  ctx.font = `700 ${compact ? 11 : 12}px ui-monospace, SFMono-Regular, Menlo, monospace`
  ctx.textBaseline = 'middle'
  const dividerGap = showHp ? 16 : 18
  const hpW = showHp ? ctx.measureText(hpText).width : 0
  const leftW = ctx.measureText(leftText).width
  const rightW = ctx.measureText(statusLabel).width
  const totalContentW = (showHp ? hpW + dividerGap : 0) + leftW + dividerGap + rightW
  const pillW = Math.max(showHp ? 248 : 204, totalContentW + 30)
  const pillScale = pillW > w - 24 ? Math.max(0.7, (w - 24) / pillW) : 1
  if (pillScale < 1) {
    ctx.translate(cx, botY)
    ctx.scale(pillScale, pillScale)
    ctx.translate(-cx, -botY)
  }
  const pillX = cx - pillW / 2
  roundRect(ctx, pillX, botY - 14, pillW, 28, 14)
  ctx.fillStyle = showHp ? 'rgba(7, 18, 34, 0.88)' : 'rgba(7, 18, 34, 0.68)'
  ctx.fill()
  ctx.strokeStyle = critAligned ? 'rgba(255, 101, 93, 0.72)' : 'rgba(175, 232, 255, 0.3)'
  ctx.lineWidth = 1.1
  ctx.stroke()

  let cursorX = cx - totalContentW / 2
  ctx.textAlign = 'left'
  if (showHp) {
    ctx.fillStyle = hpColor
    ctx.fillText(hpText, cursorX, botY)
    ctx.fillStyle = 'rgba(175, 220, 245, 0.35)'
    ctx.fillRect(cursorX + hpW + dividerGap / 2 - 0.5, botY - 6, 1, 12)
    cursorX += hpW + dividerGap
  }
  ctx.fillStyle = '#f2fbff'
  ctx.fillText(leftText, cursorX, botY)
  ctx.fillStyle = 'rgba(175, 220, 245, 0.35)'
  ctx.fillRect(cursorX + leftW + dividerGap / 2 - 0.5, botY - 6, 1, 12)
  ctx.fillStyle = statusColor
  ctx.fillText(statusLabel, cursorX + leftW + dividerGap, botY)
  ctx.restore()

  ctx.restore()
}

// Clean eye-level Liquid Glass micro-prompt shown briefly beneath the center reticle
// when equipping Weapon 5 so players immediately discover Hold RMB -> 2x-16x Sniper Scope.
export function drawSniperPrompt(ctx, w, h, alpha, zh = false, touch = false, reduced = false, t = 0, avoidTopY = 0) {
  if (!(alpha > 0.02) || !w || !h) return
  const code = resolveScopeLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const cx = w / 2
  const arcR = Math.round(clamp(Math.min(w, h) * 0.145, 92, 188))
  let cy
  if (touch) {
    if (w > h) {
      // Landscape phones: sit cleanly in the upper sky lane above the center reticle,
      // clear of both the 3P Gundam wings and lower weapon/HP cards.
      cy = Math.max(96, Math.round(h / 2 - 52))
    } else {
      const rawCy = Math.min(h - 68, h / 2 + 56)
      if (avoidTopY > 0 && rawCy + 16 > avoidTopY) {
        cy = avoidTopY - 20 >= h / 2 + 30 ? avoidTopY - 20 : Math.max(88, h / 2 - 50)
      } else {
        cy = rawCy
      }
    }
  } else {
    // Sit cleanly below the lower tips of both peripheral reticle arcs (arcR * sin(0.56) + 32px clearance).
    cy = Math.round(h / 2 + Math.max(102, arcR * Math.sin(0.56) + 32))
  }
  const pulse = reduced ? 0.75 : 0.6 + 0.4 * Math.sin(t * 4.2)
  const keyText = touch ? tr('LOCK', '準星鍵') : tr('HOLD RMB', '按住右鍵')
  const actionText = touch
    ? tr('SCOPE · PINCH / TAP 2×–16×', '開狙擊鏡 · 雙指／點按 2×–16×')
    : tr('SNIPER SCOPE · 2×–16×', '開狙擊鏡 · 2×–16×')

  ctx.save()
  ctx.globalAlpha = clamp(alpha, 0, 1)
  ctx.textBaseline = 'middle'
  ctx.font = '800 11px system-ui, "PingFang HK", sans-serif'
  const keyW = ctx.measureText(keyText).width + 14
  ctx.font = '700 11.5px system-ui, "PingFang HK", sans-serif'
  const actW = ctx.measureText(actionText).width
  const iconW = touch ? 0 : 18
  const padX = 12
  const gap = 8
  const pillW = padX * 2 + iconW + (iconW ? 4 : 0) + keyW + gap + actW
  const pillH = 28
  const fitScale = pillW > w - 20 ? Math.max(0.68, (w - 20) / pillW) : 1
  if (fitScale < 1) {
    ctx.translate(cx, cy)
    ctx.scale(fitScale, fitScale)
    ctx.translate(-cx, -cy)
  }
  const px = cx - pillW / 2
  const py = cy - pillH / 2

  roundRect(ctx, px, py, pillW, pillH, 14)
  ctx.fillStyle = 'rgba(7, 20, 36, 0.72)'
  ctx.fill()
  ctx.strokeStyle = `rgba(95, 240, 255, ${(0.42 + 0.34 * pulse).toFixed(3)})`
  ctx.lineWidth = 1.25
  ctx.stroke()

  let cursor = px + padX
  if (!touch) {
    const mx = cursor + 6
    const my = cy - 7.5
    ctx.beginPath()
    ctx.roundRect(mx - 6, my, 12, 15, 5)
    ctx.strokeStyle = 'rgba(218, 245, 255, 0.9)'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(mx + 0.5, my + 0.8, 5, 6.5, [0, 4, 0, 0])
    ctx.fillStyle = '#5ff0ff'
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(mx, my + 1)
    ctx.lineTo(mx, my + 7.5)
    ctx.moveTo(mx - 5.5, my + 7.5)
    ctx.lineTo(mx + 5.5, my + 7.5)
    ctx.strokeStyle = 'rgba(218, 245, 255, 0.5)'
    ctx.lineWidth = 0.9
    ctx.stroke()
    cursor += iconW + 4
  }

  // Highlighted key pill
  roundRect(ctx, cursor, cy - 9, keyW, 18, 6)
  ctx.fillStyle = 'rgba(95, 240, 255, 0.22)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(95, 240, 255, 0.72)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.font = '800 10.5px system-ui, "PingFang HK", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#e8fbff'
  ctx.fillText(keyText, cursor + keyW / 2, cy + 0.5)

  cursor += keyW + gap
  ctx.font = '700 11.5px system-ui, "PingFang HK", sans-serif'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#f4fcff'
  ctx.fillText(actionText, cursor, cy + 0.5)
  ctx.restore()
}
