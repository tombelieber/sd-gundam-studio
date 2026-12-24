import { feedback, impactMark, damageNumber, direction, killConfirm, peripheral, reticleBloom, drawCallouts, punchScale, drawKillEdgeGlow } from './impact-feedback.mjs'
import { reticleResourceState, drawAceCrown } from './hud-tactical.mjs'
import { arsenal } from './arsenal.mjs'
import { relayAt } from './relay.mjs'
import { Vector3 } from 'three'
import { blocked } from './map.mjs'
import { center, range } from './sim-aim.mjs'
import { translate } from './locale-translate.mjs'
import { isZhLocale, normalizeLocale } from './locale.mjs'
import { SNIPER_SCOPED_RANGE, SNIPER_STEALTH_TAG_RANGE, isStealthSniping } from './sniper-scope.mjs'

const white = '#f4fcff', ally = '#5ff0ff', foe = '#ff655d', alert = '#ffcc62'
const ink = 'rgba(3,17,31,.88)'
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const tau = Math.PI * 2
const canvasSizes = new WeakMap()
function readCanvasSize(canvas) {
  let cached = canvasSizes.get(canvas)
  if (cached) return cached
  if (typeof ResizeObserver === 'function' && typeof canvas.nodeType === 'number') {
    const entry = { w: canvas.clientWidth || 0, h: canvas.clientHeight || 0 }
    try {
      const ro = new ResizeObserver(() => {
        entry.w = canvas.clientWidth || 0
        entry.h = canvas.clientHeight || 0
      })
      ro.observe(canvas)
      canvasSizes.set(canvas, entry)
      return entry
    } catch {}
  }
  return { w: canvas.clientWidth, h: canvas.clientHeight }
}
const world = new Vector3()
const point = { x: 0, y: 1, z: 0 }
const killerPosScratch = { x: 0, y: 0, z: 0 }

function line(ctx, color, width = 1.5) {
  ctx.strokeStyle = ink
  ctx.lineWidth = width + 1.8
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

const TARGET_FONT_CACHE = new Map()
const DEFAULT_TAG_FONT = '700 12px system-ui, sans-serif'
TARGET_FONT_CACHE.set(12, DEFAULT_TAG_FONT)
function text(ctx, str, x, y, size, color, width = 130) {
  let f = TARGET_FONT_CACHE.get(size)
  if (!f) {
    f = `700 ${size}px system-ui, sans-serif`
    TARGET_FONT_CACHE.set(size, f)
  }
  if (ctx.font !== f) ctx.font = f
  ctx.fillStyle = ink
  ctx.fillText(str, x + 1, y + 1, width)
  ctx.fillStyle = color
  ctx.fillText(str, x, y, width)
}

function ring(ctx, x, y, radius, color, width) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, tau)
  line(ctx, color, width)
}

// Project once per anchor. Keep behind-camera bearings for navigation only.
function projectInto(out, p, camera, w, h) {
  const v = world.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse)
  const depth = -v.z
  const f = h * camera.projectionMatrix.elements[5] / 2
  const k = f / Math.max(camera.near, Math.abs(depth))
  const x = w / 2 + k * v.x, y = h / 2 - k * v.y
  out.x = x; out.y = y; out.k = k; out.depth = depth
  out.inside = depth > camera.near && depth < camera.far && x >= 0 && x < w && y >= 0 && y < h
  return out
}

function project(p, camera, w, h) {
  return projectInto({ x: 0, y: 0, k: 1, depth: 0, inside: false }, p, camera, w, h)
}

function reticle(ctx, locked, inRange, feedback, me, t, simTime, reduced) {
  const { attack, impact, prime, lockBrokenAt } = feedback
  const r = (locked ? 8 : 11) + reticleBloom(attack, t, reduced)
  // Combat 2.0: Red-Lock when locked inside effective weapon range (tracking active);
  // Yellow-Lock when locked outside effective range (no tracking).
  const tone = locked ? (inRange ? foe : alert) : white
  const lockBreakAge = t - (lockBrokenAt ?? -Infinity)
  if (lockBreakAge >= 0 && lockBreakAge < .38 && !reduced) {
    const u = lockBreakAge / .38
    ctx.save()
    ctx.globalAlpha = 1 - u
    const br = 15 + u * 18
    ctx.beginPath()
    for (let i = 0; i < 4; i++) {
      ctx.moveTo(br - 4, br - 4)
      ctx.lineTo(br + 4, br + 4)
      ctx.rotate(Math.PI / 2)
    }
    line(ctx, ally, 2.2)
    ctx.restore()
  }
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(0, r - 3)
    ctx.lineTo(0, r + 5)
    if (!impact && !prime) {
      ctx.moveTo(Math.cos(.28) * r, Math.sin(.28) * r)
      ctx.arc(0, 0, r, .28, 1.29)
    }
    ctx.rotate(Math.PI / 2)
  }
  line(ctx, tone, 1.5)
  ring(ctx, 0, 0, .94, white, 2)
  if (prime) {
    const amount = clamp((t - prime.t) / prime.duration, .03, 1)
    ctx.beginPath()
    ctx.arc(0, 0, 21, -.5 * Math.PI, tau * (amount - .25))
    line(ctx, alert, 2.5)
  }
  const lowShield = Boolean(me.maxShieldHp > 0 && me.shieldHp / me.maxShieldHp < 0.35 && me.shieldHp > 0)
  if (me.guard || lowShield || me.shieldBroken) {
    for (const side of [1, 2]) {
      if (me.guard && !(me.guard & side)) continue
      const a = side === 1 ? Math.PI : 0
      const flicker = me.shieldBroken
        ? (reduced ? 0.72 : 0.35 + 0.65 * Math.abs(Math.sin(t * 22)))
        : lowShield && !me.guard
          ? (reduced ? 0.55 : 0.35 + 0.5 * Math.abs(Math.sin(t * 14)))
          : 1
      ctx.save()
      ctx.globalAlpha = flicker
      ctx.beginPath()
      ctx.arc(0, 0, me.guard ? 28 : 30, a - .49, a + .49)
      line(ctx, me.shieldBroken ? foe : (lowShield && !me.guard ? alert : ally), me.guard ? 3.2 : 2)
      ctx.restore()
    }
  }
  const res = reticleResourceState(me, arsenal, simTime)
  if (res.recharging || res.weaponOverheat) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, 23, Math.PI * 0.35, Math.PI * 0.65)
    ctx.strokeStyle = 'rgba(3,17,31,0.72)'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.beginPath()
    const frac = res.weaponOverheat ? clamp(1 - res.weaponOverheatRem / 1.4, 0, 1) : res.ammoFrac
    ctx.arc(0, 0, 23, Math.PI * 0.65 - Math.PI * 0.3 * frac, Math.PI * 0.65)
    ctx.strokeStyle = res.weaponOverheat ? foe : alert
    ctx.lineWidth = 2.4
    ctx.stroke()
    ctx.restore()
  }
  if ((res.lowBoost || res.boostOverheat) && me.hp > 0) {
    ctx.save()
    ctx.globalAlpha = res.boostOverheat ? (reduced ? 0.9 : 0.65 + 0.35 * Math.abs(Math.sin(t * 14))) : 0.72
    ctx.beginPath()
    ctx.arc(0, 0, 25, Math.PI * 0.74, Math.PI * 1.18)
    line(ctx, res.boostOverheat ? foe : alert, res.boostOverheat ? 2.6 : 2)
    ctx.restore()
  }
  impactMark(ctx, impact, t, reduced)
}

function brackets(ctx, size, acquisition, blocked, inRange = true, isAce = false) {
  const r = size + 10 * acquisition ** 2
  const edge = clamp(size * .33, 10, 24)
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(r - edge, r)
    ctx.lineTo(r - 5, r)
    ctx.lineTo(r, r - 5)
    ctx.lineTo(r, r - edge)
    ctx.rotate(Math.PI / 2)
  }
  line(ctx, isAce ? alert : blocked ? ally : inRange ? foe : alert, 2.15)
}

function ultDiamond(ctx, x, y, size, t, reduced) {
  const pulse = reduced ? 1 : 0.85 + 0.28 * Math.sin(t * 26)
  const r = size * pulse
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.PI / 4)
  ctx.beginPath()
  ctx.rect(-r, -r, r * 2, r * 2)
  line(ctx, alert, 2.2)
  ctx.beginPath()
  ctx.rect(-r * 0.56, -r * 0.56, r * 1.12, r * 1.12)
  ctx.strokeStyle = ally
  ctx.lineWidth = 1.4
  ctx.stroke()
  ctx.restore()
}

function tag(ctx, pin, taken, cy, scale, compact, acquire, weapon, damage, t = 0, reduced = false, code = 'en') {
  const { p, spot, enemy, locked, distance, ultLock } = pin
  const isAce = Boolean(enemy && (p.ace || p.bounty || (p.streak ?? 0) >= 3))
  const length = arsenal[weapon]?.range ?? 0
  const inRange = !length || distance <= length
  const color = !enemy ? ally : p.invuln > 0 ? '#bec8d6' : isAce ? alert : foe
  const radius = clamp(spot.k * 1.75 / scale, 23, cy * .48 / scale)
  ctx.save()
  ctx.translate(spot.x, spot.y)
  ctx.scale(scale, scale)
  if (ultLock) {
    ultDiamond(ctx, 0, 0, clamp(radius * 0.72, 16, 36), t, reduced)
  }
  if (locked) {
    brackets(ctx, radius, acquire, p.shield > 0, inRange, isAce)
    if (!compact && radius < cy * .36 / scale && spot.y < cy * 1.55) {
      const below = radius + 12
      text(ctx, Math.round(distance * 5) + ' m', 0, below, 11.5, distance > length ? alert : white)
      if (inRange && spot.y < cy * 1.50) {
        text(ctx, translate('LOCK', '鎖定', code), 0, below + 13, 9.5, foe, 64)
      }
    }
  }
  const width = locked ? 70 : enemy ? 48 : 38
  const lift = Math.max(spot.k * 2.1 / scale, locked ? radius + 5 : 12)
  const y = -lift - 12
  const headY = spot.y + y * scale
  const crowded = taken.some(([x0, y0]) =>
    Math.abs(spot.x - x0) < 78 * scale && Math.abs(headY - y0) < 24 * scale)
  const name = locked || (!crowded && (!compact || distance < 50) && distance < 82)
  ctx.globalAlpha = locked ? 1 : clamp(1.45 - distance / 115, .4, 1) * (enemy ? 1 : .86)
  if (headY > Math.min(66 * scale, cy * .29) && headY < cy * 2 - 48 * scale) {
    if (!crowded) taken.push([spot.x, headY])
    if (isAce && !crowded) drawAceCrown(ctx, 0, y - 28, locked ? 12 : 9.5, alert)
    if (name) text(ctx, p.name, 0, y - 14, locked ? 14 : 12, isAce ? alert : white, locked ? 108 : 76)
    if (!crowded && (enemy || p.hp < p.maxHp)) {
      // Overwatch-style Enemy Overhead Cyan Shield HP Bar stacked cleanly ABOVE HP bar.
      if (p.maxShieldHp > 0) {
        const sBroken = Boolean(p.shieldBroken) || (p.shieldHp ?? 0) <= 0
        const sLow = !sBroken && (p.shieldHp / p.maxShieldHp) < 0.35
        const sy = y - 5.5
        ctx.fillStyle = ink
        ctx.fillRect(-width / 2 - 1, sy, width + 2, 4.2)
        if (sBroken) {
          const flash = reduced ? 0.8 : 0.35 + 0.65 * Math.abs(Math.sin(t * 22))
          ctx.fillStyle = `rgba(255,98,85,${flash.toFixed(2)})`
          ctx.fillRect(-width / 2, sy + 0.8, width, 2.6)
        } else {
          const sFrac = clamp((p.shieldHp ?? p.maxShieldHp) / p.maxShieldHp, 0, 1)
          const sAlpha = sLow && !reduced ? 0.55 + 0.45 * Math.abs(Math.sin(t * 14)) : 1
          ctx.save()
          ctx.globalAlpha *= sAlpha
          ctx.fillStyle = p.shield > 0 || p.guard ? '#9efaff' : ally
          ctx.fillRect(-width / 2, sy + 0.8, width * sFrac, 2.6)
          ctx.restore()
        }
      }
      ctx.fillStyle = ink
      ctx.fillRect(-width / 2 - 1, y, width + 2, 5.8)
      if (damage > 0) {
        ctx.fillStyle = white
        ctx.fillRect(-width / 2, y + 1, width * clamp((p.hp + damage) / p.maxHp, 0, 1), 3.6)
      }
      ctx.fillStyle = color
      ctx.fillRect(-width / 2, y + 1, width * clamp(p.hp / p.maxHp, 0, 1), 3.6)
    }
    ctx.beginPath()
    ctx.moveTo(-5, y + 8)
    ctx.lineTo(0, y + 11.5)
    ctx.lineTo(5, y + 8)
    line(ctx, color, 2)
  }
  ctx.restore()
}

// Clamp navigation icons to an ellipse inside the menu, radar and touch zones.
function beacon(ctx, camera, w, h, scale, taken, destination, color, label, detail, pulse, quiet) {
  const s = project(destination, camera, w, h)
  const x = s.x - w / 2, y = s.y - h / 2
  // A location behind the camera belongs on the lower rim even when
  // flying nose down. The sign of its lateral offset tells us which way to turn.
  const angle = s.depth < 0 ? Math.atan2(h * .5, x) : Math.atan2(y, x)
  const edge = Math.hypot(x / (w * .405), y / (h * .31))
  const outside = s.depth < camera.near || edge > 1
  // The objective is still shown on the radar and clock while its marker
  // would cover the machine under the crosshair in a close lock.
  if (quiet && !outside && Math.abs(x) < 85 * scale && Math.abs(y) < 118 * scale) return
  let px = x, py = y
  if (outside) {
    const r = 1 / Math.hypot(Math.cos(angle) / (w * .405), Math.sin(angle) / (h * .31))
    px = r * Math.cos(angle)
    py = r * Math.sin(angle)
  } else {
    const limit = h * .31
    const held = () => taken.some(([tx, ty]) =>
      Math.abs(w / 2 + px - tx) < 60 * scale && Math.abs(h / 2 + py - ty) < 45 * scale)
    if (Math.abs(px) < 58 * scale && Math.abs(py) < 60 * scale) py = -64 * scale
    if (held()) {
      const y0 = py
      py = Math.max(-limit, y0 - 61 * scale)
      if (held()) {
        px += (px > 0 ? 1 : -1) * 60 * scale
        py = y0
      }
    }
    px = clamp(px, -w * .4, w * .4)
  }
  taken.push([w / 2 + px, h / 2 + py])
  ctx.save()
  ctx.translate(w / 2 + px, h / 2 + py)
  ctx.scale(scale, scale)
  if (quiet) ctx.globalAlpha = .64
  if (outside) {
    ctx.save()
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(18, -5)
    ctx.lineTo(22, 0)
    ctx.lineTo(18, 5)
    line(ctx, color, 2)
    ctx.restore()
  }
  if (pulse > 0) {
    ctx.save()
    const f = pulse * 2 % 1
    ctx.globalAlpha = f
    ring(ctx, 0, 0, 14 + 15 * (1 - f), color, 1.3)
    ctx.restore()
  }
  ctx.beginPath()
  ctx.moveTo(0, -13)
  ctx.lineTo(13, 0)
  ctx.lineTo(0, 13)
  ctx.lineTo(-13, 0)
  ctx.closePath()
  ctx.fillStyle = ink
  ctx.fill()
  line(ctx, color, 1.6)
  text(ctx, label, 0, 0, 12, white)
  if (detail && !quiet) text(ctx, detail, 0, outside && py > 0 ? -23 : 23, 11, white, 72)
  ctx.restore()
}

// Pulsing crimson world-space (or edge-clamped) Killer Marker shown during death cam.
function drawKillerMarker(ctx, camera, w, h, scale, loss, me, t, reduced, code) {
  if (!loss || !Number.isFinite(loss.x) || !Number.isFinite(loss.z)) return
  killerPosScratch.x = loss.x
  killerPosScratch.y = (Number.isFinite(loss.y) ? loss.y : 0) + 1.6
  killerPosScratch.z = loss.z
  const s = project(killerPosScratch, camera, w, h)
  const x = s.x - w / 2
  const y = s.y - h / 2
  const angle = s.depth < 0 ? Math.atan2(h * 0.5, x) : Math.atan2(y, x)
  const ex = w * 0.42
  const ey = h * 0.34
  const edge = Math.hypot(x / ex, y / ey)
  const outside = s.depth < camera.near || edge > 1
  let px = x, py = y
  if (outside) {
    const r = 1 / Math.hypot(Math.cos(angle) / ex, Math.sin(angle) / ey)
    px = r * Math.cos(angle)
    py = r * Math.sin(angle)
  } else {
    px = clamp(px, -ex, ex)
    py = clamp(py, -ey, ey)
  }
  const distM = Number.isFinite(loss.dist) && loss.dist > 0
    ? Math.round(loss.dist)
    : Math.round(Math.hypot(loss.x - (me?.x || 0), (loss.y || 0) - (me?.y || 0), loss.z - (me?.z || 0)) * 5)
  const pulse = reduced ? 0.85 : 0.65 + 0.35 * Math.sin(t * 7.5)
  const diam = 14 + (reduced ? 0 : 2.5 * pulse)

  ctx.save()
  ctx.translate(w / 2 + px, h / 2 + py)
  ctx.scale(scale, scale)

  if (outside) {
    ctx.save()
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(22, -7)
    ctx.lineTo(31, 0)
    ctx.lineTo(22, 7)
    line(ctx, '#ff4d45', 2.6)
    ctx.restore()
  }

  // Pulsing outer crimson beacon wave
  if (!reduced) {
    const wave = (t * 1.4) % 1
    ctx.save()
    ctx.globalAlpha = (1 - wave) * 0.72
    ctx.beginPath()
    ctx.arc(0, 0, diam + 18 * wave, 0, tau)
    ctx.strokeStyle = '#ff5448'
    ctx.lineWidth = 1.8
    ctx.stroke()
    ctx.restore()
  }

  // Pulsing crimson Killer Diamond
  ctx.beginPath()
  ctx.moveTo(0, -diam)
  ctx.lineTo(diam, 0)
  ctx.lineTo(0, diam)
  ctx.lineTo(-diam, 0)
  ctx.closePath()
  ctx.fillStyle = 'rgba(42,8,14,0.78)'
  ctx.fill()
  line(ctx, '#ff4d45', 2.4)

  // Inner sharp white-crimson diamond core
  ctx.beginPath()
  ctx.moveTo(0, -5.5)
  ctx.lineTo(5.5, 0)
  ctx.lineTo(0, 5.5)
  ctx.lineTo(-5.5, 0)
  ctx.closePath()
  ctx.fillStyle = '#ff8c80'
  ctx.fill()

  const labelAbove = outside && py > 0
  const tagY = labelAbove ? -diam - 30 : diam + 15
  const nameY = labelAbove ? -diam - 16 : diam + 29
  const distY = labelAbove ? -diam - 43 : diam + 42
  text(ctx, translate('KILLER', '擊破者', code), 0, tagY, 9.5, '#ff8d82', 88)
  if (loss.name) text(ctx, loss.name, 0, nameY, 13, white, 132)
  if (distM > 0) text(ctx, `${distM} m`, 0, distY, 10.5, alert, 72)
  ctx.restore()
}

export function targeting() {
  const pings = new Map(), losCache = new Map(), strikes = feedback()
  const rawPool = [], raw = [], pins = []
  const muzzleScratch = { x: 0, y: 0, z: 0 }
  let lockId = -1, acquisition = 0

  function clear() {
    pings.clear()
    losCache.clear()
    strikes.reset()
    acquisition = 0
    lockId = -1
  }

  function draw(ctx, state, me, camera, events, dt, t, lang, opts = {}) {
    const { w, h } = readCanvasSize(ctx.canvas)
    if (!w || !h || !me || !state) return
    const cx = w / 2, cy = h / 2
    const scale = clamp(Math.min(w / 920, h / 680), 0.78, 1.55)
    const compact = w < 760 || h < 520
    const code = normalizeLocale(lang) || 'en'
    const zh = isZhLocale(code), reduced = !!opts.reduced
    for (const e of events) {
      if (e.type === 'ping' && state.players[e.id]?.team === me.team) {
        // A ping marks the reported position. Do not track enemies behind cover.
        pings.set(e.id, { x: e.x, y: e.y, z: e.z, target: e.target, t })
      }
    }
    strikes.update(state.players, me, events, t)
    if (!me.hp) {
      // Do NOT wipe strikes.incoming on frame 0: let fatal directional chevrons linger (1.6s)
      // AND project the pulsing crimson Killer Diamond marker on screen or edge!
      pings.clear()
      acquisition = 0
      lockId = -1
      ctx.save()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.globalAlpha = 1
      peripheral(ctx, strikes.incoming, camera, w, h, t, reduced)
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(scale, scale)
      direction(ctx, strikes.incoming, camera, t, reduced, () => false, 1.6)
      ctx.restore()
      if (opts.loss) {
        drawKillerMarker(ctx, camera, w, h, scale, opts.loss, me, t, reduced, code)
      }
      ctx.restore()
      return
    }

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (ctx.font !== DEFAULT_TAG_FONT) ctx.font = DEFAULT_TAG_FONT
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 1
    const scoped = Boolean(opts.scope && opts.scope.open > 0.45)
    if (state.flight && !state.shared) {
      if (!scoped) {
        ctx.globalAlpha = .62
        ctx.translate(cx, cy)
        ctx.scale(scale, scale)
        reticle(ctx, false, true, strikes, me, t, state.time, reduced)
      }
      ctx.restore()
      return
    }

    peripheral(ctx, strikes.incoming, camera, w, h, t, reduced)
    const ultCharging = Boolean(me.ultWindup > 0 || (t - strikes.ultChargeAt >= 0 && t - strikes.ultChargeAt < 0.45))
    const meFwdX = Math.sin(me.yaw || 0), meFwdZ = -Math.cos(me.yaw || 0)
    raw.length = 0
    muzzleScratch.x = me.x; muzzleScratch.y = me.y + 1.6; muzzleScratch.z = me.z
    const muzzle = muzzleScratch
    const maxTagRange = scoped ? SNIPER_SCOPED_RANGE : 120
    for (const p of state.players) {
      if (!p || p.vacant || p.distant || p.id === me.id || p.hp <= 0) continue
      const enemy = p.team !== me.team
      const distance = range(p, me)
      if (distance > maxTagRange) continue
      // Stealth corner/mountain snipers stay concealed beyond 42u until they fire.
      if (enemy && isStealthSniping(p, state.time) && distance > SNIPER_STEALTH_TAG_RANGE) continue
      const rIdx = raw.length
      let slot = rawPool[rIdx]
      if (!slot) {
        slot = { p: null, distance: 0, enemy: false, spot: { x: 0, y: 0, k: 1, depth: 0, inside: false }, middle: { x: 0, y: 0, z: 0 }, locked: false, ultLock: false }
        rawPool[rIdx] = slot
      }
      slot.middle.x = p.x; slot.middle.y = p.y + 1.6; slot.middle.z = p.z
      projectInto(slot.spot, slot.middle, camera, w, h)
      if (!slot.spot.inside) continue
      const locked = enemy && p.id === me.target && !p.invuln
      let ultLock = false
      if (ultCharging && enemy && !p.invuln && distance <= 90) {
        const dx = p.x - me.x, dz = p.z - me.z
        const hd = Math.hypot(dx, dz) || 1
        // 68° forward cone => half-angle 34° => cos(34°) ≈ 0.829
        if ((dx * meFwdX + dz * meFwdZ) / hd >= 0.829) ultLock = true
      }
      slot.p = p; slot.distance = distance; slot.enemy = enemy; slot.locked = locked; slot.ultLock = ultLock
      raw.push(slot)
    }
    const priority = p => Math.hypot(p.spot.x - cx, p.spot.y - cy) + p.distance
    raw.sort((a, b) => b.locked - a.locked || b.enemy - a.enemy || priority(a) - priority(b))
    pins.length = 0
    const massivePvp = raw.length > 20
    const crowdedPvp = raw.length > 12
    const checkCap = Math.min(raw.length, massivePvp ? 10 : (crowdedPvp ? 16 : 24))
    const pinCap = massivePvp ? 6 : (crowdedPvp ? 10 : 14)
    const camPos = camera.position
    const dmgChunks = state.damageChunks
    const dmgLen = Array.isArray(dmgChunks) ? dmgChunks.length : 0
    const dmgTailHp = dmgLen > 0 ? (dmgChunks[dmgLen - 1]?.hp ?? -1) : 0
    for (let i = 0; i < checkCap && pins.length < pinCap; i++) {
      const item = raw[i]
      const pid = item.p.id
      const losSlack = i < 4 ? 0.35 : 1.8
      let losEntry = losCache.get(pid)
      let isOccluded
      if (
        !item.locked &&
        losEntry &&
        losEntry.dmgLen === dmgLen &&
        losEntry.dmgTailHp === dmgTailHp &&
        losEntry.airspace === state.airspace &&
        Math.abs(losEntry.cx - camPos.x) + Math.abs(losEntry.cy - camPos.y) + Math.abs(losEntry.cz - camPos.z) <= losSlack &&
        Math.abs(losEntry.mx - muzzle.x) + Math.abs(losEntry.my - muzzle.y) + Math.abs(losEntry.mz - muzzle.z) <= losSlack &&
        Math.abs(losEntry.tx - item.middle.x) + Math.abs(losEntry.ty - item.middle.y) + Math.abs(losEntry.tz - item.middle.z) <= losSlack
      ) {
        isOccluded = losEntry.blocked
      } else {
        isOccluded = blocked(camPos, item.middle, 0, dmgChunks, state.airspace) ||
          blocked(muzzle, item.middle, 0, dmgChunks, state.airspace)
        if (!losEntry) {
          losEntry = { cx: 0, cy: 0, cz: 0, mx: 0, my: 0, mz: 0, tx: 0, ty: 0, tz: 0, dmgLen: 0, dmgTailHp: 0, airspace: null, blocked: false }
          losCache.set(pid, losEntry)
        }
        losEntry.cx = camPos.x; losEntry.cy = camPos.y; losEntry.cz = camPos.z
        losEntry.mx = muzzle.x; losEntry.my = muzzle.y; losEntry.mz = muzzle.z
        losEntry.tx = item.middle.x; losEntry.ty = item.middle.y; losEntry.tz = item.middle.z
        losEntry.dmgLen = dmgLen; losEntry.dmgTailHp = dmgTailHp; losEntry.airspace = state.airspace
        losEntry.blocked = isOccluded
      }
      if (isOccluded) continue
      pins.push(item)
    }
    const locked = pins[0]?.locked
    const wepRange = arsenal[me.weapon]?.range ?? 0
    const lockedInRange = Boolean(locked && (me.lockState === 'red' || (me.lockState !== 'yellow' && (!wepRange || pins[0].distance <= wepRange))))
    const next = locked ? pins[0].p.id : -1
    acquisition = next === lockId ? Math.max(0, acquisition - dt * 6) : 1
    lockId = next

    const taken = []
    for (const pin of pins) {
      const n = strikes.numbers.get(pin.p.id)
      const tail = n && !reduced ? n.amount * clamp(1 - (t - n.t) * 3, 0, 1) : 0
      tag(ctx, pin, taken, cy, scale, compact, reduced ? 0 : acquisition, me.weapon, tail, t, reduced, code)
    }
    let pointPulse = 0
    for (const [id, ping] of pings) {
      const life = 3 - (t - ping.t)
      if (life <= 0) pings.delete(id)
      else if (ping.target < 0 && !state.clash) pointPulse = Math.max(pointPulse, life)
      else beacon(ctx, camera, w, h, scale, taken, ping, alert, '!', '', reduced ? 0 : life, false)
    }
    const relay = state.relay ? relayAt(state.time) : null
    const goal = relay?.zone ?? point
    const below = Math.hypot(me.x-goal.x,me.z-goal.z) <= (goal.r??11)
    const distance=range(center(me),goal)
    const away=relay ? distance>goal.r : !below || me.y>6
    if (!state.flight && !state.clash && (away || pointPulse)) {
      const color = state.contested || pointPulse ? alert : state.owner < 0 ? white : state.owner === me.team ? ally : foe
      const detail = below&&away ? me.y+1.6>goal.y ? translate('DESCEND','下降',code) : translate('CLIMB','上升',code) : Math.round(distance*5)+' m'
      beacon(ctx,camera,w,h,scale,taken,goal,color,'ABC'[relay?.index??0],detail,reduced?0:pointPulse,locked&&!pointPulse)
    }
    if(relay?.switchIn<=10){
      const sec = Math.ceil(relay.switchIn)
      beacon(ctx,camera,w,h,scale*.9,taken,relay.next,alert,'ABC'[relay.index+1],
        translate(`NEXT ${sec}s`, `下一站 ${sec}s`, code),0,false)
    }

    const labels = []
    for (const n of strikes.numbers.values()) {
      const healing = n.type === 'heal'
      const spot = project(n, camera, w, h)
      if (!healing && (!spot.inside || blocked(camera.position, n, 0, state.damageChunks, state.airspace))) continue
      // Anchor confirmation to the last actual contact rather than the live
      // target. Avoid stacking totals when a burst strikes several pilots.
      const rise = reduced ? 0 : 33 * Math.min(1, (t - n.t) * 1.6)
      const gap = clamp(spot.k * 1.96 + 23 * scale, 68 * scale, 117 * scale)
      const side = spot.x > w - gap - 45 * scale ? -1 : 1
      const x = clamp(healing ? cx - 64 * scale : spot.x + side * gap, 45 * scale, w - 45 * scale)
      let y = (healing ? cy : spot.y) - (18 + rise) * scale
      const occupied = () => labels.some(([lx, ly]) => Math.abs(lx - x) < 73 * scale && Math.abs(ly - y) < 29 * scale)
      for (let i = 0; i < 4 && occupied(); ++i) y -= 30 * scale
      if (y < 32 * scale || y > h - 40 * scale || occupied()) continue
      labels.push([x, y])
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(scale, scale)
      damageNumber(ctx, n, 0, 0, t, reduced)
      ctx.restore()
    }
    drawKillEdgeGlow(ctx, w, h, strikes.killGlowAt, t, reduced)
    ctx.translate(cx, cy)
    const pScale = scale * punchScale(strikes.punchAt, t, reduced, strikes.killPunchAt)
    ctx.scale(pScale, pScale)
    direction(ctx, strikes.incoming, camera, t, reduced, (x, y) => {
      const across = cx + x * scale, down = cy + y * scale
      const near = ([tx, ty]) => Math.abs(across - tx) < 54 * scale && Math.abs(down - ty) < 29 * scale
      return down < 68 || down > h - 72 || taken.some(near) || labels.some(near)
    })
    if (!scoped) reticle(ctx, locked, lockedInRange, strikes, me, t, state.time, reduced)
    else if (strikes.impact?.kill) impactMark(ctx, strikes.impact, t, reduced)
    drawCallouts(ctx, strikes.callouts, h < 510 ? -62 : -82, t, code, reduced)
    killConfirm(ctx, strikes.kills, h < 510 ? 56 : 104, t, code, reduced)
    ctx.restore()
  }
  return { draw, clear }
}
