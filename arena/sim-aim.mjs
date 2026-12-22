import {
  BODY_CENTER_Y,
  HEAD_CENTER_Y,
  HIT_RAY_BASE_TOL,
  HIT_RAY_DIST_TOL,
  SNIPER_BODY_BASE_TOL,
  SNIPER_BODY_DIST_TOL,
  SNIPER_CRIT_BASE_TOL,
  SNIPER_CRIT_DIST_TOL,
  resolveTargetForHit
} from './lag-comp.mjs'
import { blocked, obstruction } from './map.mjs'
import { arsenal } from './arsenal.mjs'
import { SNIPER_STEALTH_TAG_RANGE, isStealthSniping } from './sniper-scope.mjs'

export const center = p => ({ x: p.x, y: p.y + BODY_CENTER_Y, z: p.z })
export const range = (p, q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)

const HISTORY_CAP = 18 // 300ms @ 60 Hz, 600ms @ 30 Hz
const MAX_REWIND_MS = 180
const historySym = Symbol('poseHistory')
const lagSym = Symbol('pilotLagMs')
const rewindScratch = { x: 0, y: 0, z: 0 }
const lockDirScratch = { x: 0, y: 0, z: 0 }
const lockOriginScratch = { x: 0, y: 0, z: 0 }
const lockBodyScratch = { x: 0, y: 0, z: 0 }

export function setPilotLag(state, id, rttMs, interpDelayMs = state?.shared ? 25 : 33) {
  const p = state?.players?.[id]
  if (!p) return
  const rtt = Number.isFinite(rttMs) && rttMs > 0 ? rttMs : 0
  p[lagSym] = rtt > 0 ? Math.max(0, Math.min(MAX_REWIND_MS, rtt / 2 + interpDelayMs)) : 0
}

export function getPilotLag(p) {
  return p?.[lagSym] ?? 0
}

export function recordHistory(state) {
  const players = state?.players
  if (!players?.length) return
  const count = players.length
  let h = state[historySym]
  if (!h || h.cap !== count) {
    h = state[historySym] = {
      cap: count,
      head: 0,
      len: 0,
      times: new Float64Array(HISTORY_CAP),
      slots: Array.from({ length: HISTORY_CAP }, () => ({
        x: new Float64Array(count),
        y: new Float64Array(count),
        z: new Float64Array(count),
        alive: new Uint8Array(count),
        deaths: new Uint32Array(count)
      }))
    }
  }
  const idx = h.head
  h.head = (idx + 1) % HISTORY_CAP
  if (h.len < HISTORY_CAP) h.len++
  h.times[idx] = state.time
  const slot = h.slots[idx]
  for (let i = 0; i < count; i++) {
    const p = players[i]
    if (!p || p.vacant || p.hp <= 0) {
      slot.alive[i] = 0
      continue
    }
    slot.alive[i] = 1
    slot.x[i] = p.x
    slot.y[i] = p.y
    slot.z[i] = p.z
    slot.deaths[i] = p.deaths | 0
  }
}

export function rewindPos(state, shooter, target, out = { x: 0, y: 0, z: 0 }) {
  out.x = target.x
  out.y = target.y
  out.z = target.z
  const lagMs = shooter?.[lagSym] ?? 0
  if (lagMs <= 0) return out
  const h = state?.[historySym]
  if (!h || h.len < 2 || target.id < 0 || target.id >= h.cap) return out
  const want = state.time - Math.min(MAX_REWIND_MS / 1000, lagMs / 1000)
  if (want >= state.time) return out
  const id = target.id
  const curDeaths = target.deaths | 0
  let newerIdx = (h.head - 1 + HISTORY_CAP) % HISTORY_CAP
  let newerT = h.times[newerIdx]
  if (want >= newerT) return out
  let found = false
  for (let step = 1; step < h.len; step++) {
    const olderIdx = (h.head - 1 - step + HISTORY_CAP * 2) % HISTORY_CAP
    const olderT = h.times[olderIdx]
    if (olderT <= want && want <= newerT) {
      const a = h.slots[olderIdx]
      const b = h.slots[newerIdx]
      if (a.alive[id] && b.alive[id] && a.deaths[id] === curDeaths && b.deaths[id] === curDeaths) {
        const dx = b.x[id] - a.x[id], dy = b.y[id] - a.y[id], dz = b.z[id] - a.z[id]
        if (dx * dx + dy * dy + dz * dz <= 256) {
          const k = newerT > olderT ? (want - olderT) / (newerT - olderT) : 1
          out.x = a.x[id] + dx * k
          out.y = a.y[id] + dy * k
          out.z = a.z[id] + dz * k
        }
      }
      found = true
      break
    }
    newerIdx = olderIdx
    newerT = olderT
  }
  if (!found && want < newerT && state.time - newerT <= 0.28) {
    const oldest = h.slots[newerIdx]
    if (oldest.alive[id] && oldest.deaths[id] === curDeaths) {
      out.x = oldest.x[id]
      out.y = oldest.y[id]
      out.z = oldest.z[id]
    }
  }
  return out
}

export function aimPoint(state, shooter, target) {
  const rq = rewindPos(state, shooter, target, rewindScratch)
  return { x: rq.x, y: rq.y + 1.6, z: rq.z }
}

function direction(yaw, pitch) {
  const horizontal = Math.cos(pitch)
  return {
    x: Math.sin(yaw) * horizontal,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * horizontal
  }
}

function writeDirection(yaw, pitch, out) {
  const horizontal = Math.cos(pitch)
  out.x = Math.sin(yaw) * horizontal
  out.y = Math.sin(pitch)
  out.z = -Math.cos(yaw) * horizontal
  return out
}

export function impactAlong(origin, dir, reach, damageChunks, airspace) {
  const dx = dir.x * reach, dy = dir.y * reach, dz = dir.z * reach
  const end = { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz }
  const t = obstruction(origin, end, 0, damageChunks, airspace)
  return { x: origin.x + t * dx, y: origin.y + t * dy, z: origin.z + t * dz }
}

// A miss still needs to end at the visible surface, even when a player is
// dashing over a roof or aiming down from high above the battlefield.
export function impact(p, reach, damageChunks, airspace) {
  return impactAlong(center(p), direction(p.yaw, p.pitch), reach, damageChunks, airspace)
}

export function face(p, q) {
  const x = q.x - p.x, z = q.z - p.z
  p.yaw = Math.atan2(x, -z)
  p.pitch = Math.atan2(q.y - p.y, Math.hypot(x, z))
}

export function effectiveRange(weapon) {
  return arsenal[weapon]?.range ?? 64
}

export const SOFT_LOCK_MAX_RANGE = 96
export const AUTO_LOCK_ACQUIRE_COS = 0.88
export const AUTO_LOCK_HOLD_COS = 0.80
export const AUTO_LOCK_MAX_CONVERGE_COS = 0.9981
export const SOFT_AIM_MAX_YAW_RATE = 5.2
export const SOFT_AIM_MAX_PITCH_RATE = 3.8
export const SOFT_AIM_OMEGA_REF = 1.45
export const SOFT_AIM_CONVERGE_MAX_OMEGA = 0.35
const SOFT_LOCK_TURN_RATE = 2.8

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

// Compute target's angular velocity perpendicular to the line of sight (rad/s).
export function targetLateralOmega(me, target) {
  if (!me || !target) return 0
  const dx = target.x - me.x
  const dy = (target.y + BODY_CENTER_Y) - (me.y + BODY_CENTER_Y)
  const dz = target.z - me.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 0.001) return 0
  const invD = 1 / dist
  const ux = dx * invD, uy = dy * invD, uz = dz * invD
  const tvx = target.vx || 0, tvy = target.vy || 0, tvz = target.vz || 0
  const radial = tvx * ux + tvy * uy + tvz * uz
  const lx = tvx - radial * ux, ly = tvy - radial * uy, lz = tvz - radial * uz
  return Math.hypot(lx, ly, lz) / Math.max(4, dist)
}

// SDGO-style Hold-RMB continuous auto-aim step: crisply tracks the locked enemy
// center with bounded turn rate (~5.2 rad/s) and zero velocity lead/aimbot.
// Normal & strafing targets stay locked cleanly on the 3P crosshair, while
// extreme point-blank high-G dashes can still out-turn it visibly. Slight mouse
// hand tremor blends gently instead of breaking lock; deliberate hard opposing
// flicks still override immediately.
export function computeSoftAutoAimStep({ me, target, yaw, pitch, dt, lastUserLook = null, nowMs = 0, camPos = null } = {}) {
  if (!me || !target || !(dt > 0)) return null
  const ox = camPos ? camPos.x : me.x
  const oy = camPos ? camPos.y : (me.y + BODY_CENTER_Y)
  const oz = camPos ? camPos.z : me.z
  const dx = target.x - ox
  const dy = (target.y + BODY_CENTER_Y) - oy
  const dz = target.z - oz
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 0.5) return null
  const wantYaw = Math.atan2(dx, -dz)
  const wantPitch = Math.atan2(dy, Math.hypot(dx, dz))
  const errYaw = wrapAngle(wantYaw - yaw)
  const errPitch = wantPitch - pitch
  const errMag = Math.hypot(errYaw, errPitch)
  if (errMag <= 0.002 || errMag >= 0.72) return null

  let userScale = 1
  if (lastUserLook && nowMs - lastUserLook.at < 140) {
    const ldx = lastUserLook.dx || 0
    const ldy = lastUserLook.dy || 0
    const moveMag = Math.hypot(ldx, ldy)
    if ((moveMag > 18 && ldx * errYaw < -4) || moveMag > 40) {
      return null
    }
    // Gently blend slight mouse tremor/micro-drift so holding RMB stays locked like SDGO.
    userScale = Math.max(0.42, 1 - Math.min(1, moveMag / 20) * 0.58)
  }

  const omega = targetLateralOmega(me, target)
  const speedFactor = 1 / (1 + Math.pow(omega / SOFT_AIM_OMEGA_REF, 1.8))
  const maxYaw = SOFT_AIM_MAX_YAW_RATE * speedFactor * userScale * dt
  const maxPitch = SOFT_AIM_MAX_PITCH_RATE * speedFactor * userScale * dt
  const k = Math.min(1, 14.0 * dt) * speedFactor * userScale
  const dyaw = Math.max(-maxYaw, Math.min(maxYaw, errYaw * k))
  const dpitch = Math.max(-maxPitch, Math.min(maxPitch, errPitch * k))
  return { dyaw, dpitch, omega, speedFactor }
}

// Finite-rate soft lock assist with light velocity lead. Never snaps instantly
// and never tracks during Yellow-Lock or target Step-Cut evade.
export function softFace(p, q, dt = 1 / 60, projSpeed = 200, maxTurnRate = SOFT_LOCK_TURN_RATE) {
  if (!p || !q) return false
  const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z
  const dist = Math.hypot(dx, dy, dz)
  const leadT = projSpeed > 0 ? Math.min(0.35, (dist / projSpeed) * 0.45) : 0
  const tx = q.x + (q.vx || 0) * leadT - p.x
  const ty = q.y + (q.vy || 0) * leadT - p.y
  const tz = q.z + (q.vz || 0) * leadT - p.z
  const wantYaw = Math.atan2(tx, -tz)
  const wantPitch = Math.atan2(ty, Math.hypot(tx, tz))
  const maxStep = Math.max(0, maxTurnRate * dt)
  p.yaw += Math.max(-maxStep, Math.min(maxStep, wrapAngle(wantYaw - p.yaw)))
  p.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2,
    p.pitch + Math.max(-maxStep, Math.min(maxStep, wantPitch - p.pitch))))
  return true
}

function visible(state, p, q) {
  const now = state?.time ?? 0
  return q && !q.vacant && q.team !== p.team && q.hp > 0 && !q.invuln &&
    (q.evadeUntil ?? 0) <= now &&
    !blocked(center(p), center(q), 0, state.damageChunks, state.airspace)
}

function candidates(state, p, look, reach, minCosine, ray, lagCtx) {
  const useLag = !!(lagCtx && lagCtx.history && lagCtx.rewindMs > 0)
  const v = useLag
    ? writeDirection(look.yaw ?? p.yaw, look.pitch ?? p.pitch, lagCtx.dirScratch)
    : direction(look.yaw ?? p.yaw, look.pitch ?? p.pitch)
  const origin = useLag ? lagCtx.originScratch : null
  const body = useLag ? lagCtx.bodyScratch : null
  const targetOut = useLag ? lagCtx.targetScratch : null
  if (useLag) {
    origin.x = p.x
    origin.y = p.y + BODY_CENTER_Y
    origin.z = p.z
  }
  if (ray && useLag) {
    lagCtx.hasHitPos = false
    let bestQ = null
    let bestD = Infinity
    let bestX = 0
    let bestY = 0
    let bestZ = 0
    for (let i = 0; i < state.players.length; i++) {
      const q = state.players[i]
      if (!q || q.team === p.team || q.hp <= 0 || q.invuln) continue
      if (!resolveTargetForHit(lagCtx, q, targetOut)) continue
      const dx = targetOut.x - p.x
      const dy = targetOut.y - p.y
      const dz = targetOut.z - p.z
      const d = Math.hypot(dx, dy, dz)
      if (d > reach || d >= bestD) continue
      const along = dx * v.x + dy * v.y + dz * v.z
      const cosine = d > .001 ? along / d : 1
      if (cosine < minCosine) continue
      // Manual fire rewards placing the reticle on a body, with a small
      // distance-dependent allowance for the shoulder-mounted camera.
      const tol = HIT_RAY_BASE_TOL + d * HIT_RAY_DIST_TOL
      if (d * d - along * along > tol * tol) continue
      body.x = targetOut.x
      body.y = targetOut.y + targetOut.centerY
      body.z = targetOut.z
      if (blocked(origin, body, 0, state.damageChunks, state.airspace)) continue
      bestQ = q
      bestD = d
      bestX = body.x
      bestY = body.y
      bestZ = body.z
    }
    if (bestQ) {
      lagCtx.hasHitPos = true
      lagCtx.hitX = bestX
      lagCtx.hitY = bestY
      lagCtx.hitZ = bestZ
      return [bestQ]
    }
    return []
  }
  const hits = []
  for (const q of state.players) {
    if (q.team === p.team || q.hp <= 0 || q.invuln) continue
    let tx = q.x, ty = q.y, tz = q.z, tcy = BODY_CENTER_Y
    if (useLag) {
      if (!resolveTargetForHit(lagCtx, q, targetOut)) continue
      tx = targetOut.x; ty = targetOut.y; tz = targetOut.z; tcy = targetOut.centerY
    }
    const dx = tx - p.x, dy = ty - p.y, dz = tz - p.z
    const d = Math.hypot(dx, dy, dz)
    if (d > reach) continue
    const along = dx * v.x + dy * v.y + dz * v.z
    const cosine = d > .001 ? along / d : 1
    if (cosine < minCosine) continue
    // Manual fire rewards placing the reticle on a body, with a small
    // distance-dependent allowance for the shoulder-mounted camera.
    const tol = HIT_RAY_BASE_TOL + d * HIT_RAY_DIST_TOL
    if (ray && d * d - along * along > tol * tol) continue
    if (useLag) {
      body.x = tx; body.y = ty + tcy; body.z = tz
      if (blocked(origin, body, 0, state.damageChunks, state.airspace)) continue
    } else if (blocked(center(p), center(q), 0, state.damageChunks, state.airspace)) continue
    hits.push({ q, rank: ray ? d : d + (1 - cosine) * 105 })
  }
  return hits.sort((a, b) => a.rank - b.rank).map(hit => hit.q)
}

// Lock is deliberately sticky through a close fly-by. A wall, a hard range
// break, or target Step-Cut evade severs it. A new target must be in the cone.
export function pickTarget(state, p, input = p) {
  const now = state?.time ?? 0
  const held = state.players[p.target]
  if (held && range(p, held) <= SOFT_LOCK_MAX_RANGE && visible(state, p, held)) return held.id
  return candidates(state, p, input, SOFT_LOCK_MAX_RANGE, .848, false)
    .find(q => (q.evadeUntil ?? 0) <= now)?.id ?? -1
}

// Passive SDGO-style forward-cone target acquisition with hold hysteresis.
// Never spins 360° behind the pilot and respects Step-Cut evade and sniper stealth.
export function pickAutoLockTarget(state, p, input = p) {
  if ((state.flight && !state.pvp) || p.stow || (input?.weapon ?? p.weapon) === 5) return -1
  const now = state?.time ?? 0
  const v = writeDirection(input.yaw ?? p.yaw, input.pitch ?? p.pitch, lockDirScratch)
  lockOriginScratch.x = p.x
  lockOriginScratch.y = p.y + BODY_CENTER_Y
  lockOriginScratch.z = p.z
  const held = state.players[p.target]
  if (held && !held.vacant && held.team !== p.team && held.hp > 0 && !held.invuln && (held.evadeUntil ?? 0) <= now) {
    lockBodyScratch.x = held.x
    lockBodyScratch.y = held.y + BODY_CENTER_Y
    lockBodyScratch.z = held.z
    const hdx = lockBodyScratch.x - lockOriginScratch.x
    const hdy = lockBodyScratch.y - lockOriginScratch.y
    const hdz = lockBodyScratch.z - lockOriginScratch.z
    const hd = Math.hypot(hdx, hdy, hdz)
    if (hd <= SOFT_LOCK_MAX_RANGE && !(isStealthSniping(held, now) && hd > SNIPER_STEALTH_TAG_RANGE)) {
      const hcos = hd > .001 ? (hdx * v.x + hdy * v.y + hdz * v.z) / hd : 1
      if (hcos >= AUTO_LOCK_HOLD_COS && !blocked(lockOriginScratch, lockBodyScratch, 0, state.damageChunks, state.airspace)) {
        return held.id
      }
    }
  }
  let bestId = -1
  let bestRank = Infinity
  for (let i = 0; i < state.players.length; i++) {
    const q = state.players[i]
    if (!q || q.vacant || q.team === p.team || q.hp <= 0 || q.invuln || (q.evadeUntil ?? 0) > now) continue
    lockBodyScratch.x = q.x
    lockBodyScratch.y = q.y + BODY_CENTER_Y
    lockBodyScratch.z = q.z
    const dx = lockBodyScratch.x - lockOriginScratch.x
    const dy = lockBodyScratch.y - lockOriginScratch.y
    const dz = lockBodyScratch.z - lockOriginScratch.z
    const d = Math.hypot(dx, dy, dz)
    if (d > SOFT_LOCK_MAX_RANGE || (isStealthSniping(q, now) && d > SNIPER_STEALTH_TAG_RANGE)) continue
    const cosine = d > .001 ? (dx * v.x + dy * v.y + dz * v.z) / d : 1
    if (cosine < AUTO_LOCK_ACQUIRE_COS) continue
    if (blocked(lockOriginScratch, lockBodyScratch, 0, state.damageChunks, state.airspace)) continue
    const rank = (1 - cosine) * 260 + d * 0.45
    if (rank < bestRank) {
      bestRank = rank
      bestId = q.id
    }
  }
  return bestId
}

// Subtle shoulder-parallax convergence for Hold-RMB soft auto-aim on slow/paused targets only.
// Zero velocity lead, tight 3.5° cone, and ZERO assist against fast lateral movers (omega >= 0.35 rad/s).
// Projectiles stay strictly straight (tracking: false); never bends mid-air.
export function aimConvergeDir(state, p, q, _speed, maxCos = AUTO_LOCK_MAX_CONVERGE_COS) {
  if (!p || !q || q.vacant || q.hp <= 0) return null
  if (targetLateralOmega(p, q) >= SOFT_AIM_CONVERGE_MAX_OMEGA) return null
  const raw = direction(p.yaw || 0, p.pitch || 0)
  const origin = center(p)
  const pt = center(q)
  if (blocked(origin, pt, 0, state.damageChunks, state.airspace)) return null
  const dx = pt.x - origin.x, dy = pt.y - origin.y, dz = pt.z - origin.z
  const len = Math.hypot(dx, dy, dz)
  if (len <= 0.001) return null
  const dir = { x: dx / len, y: dy / len, z: dz / len }
  if (dir.x * raw.x + dir.y * raw.y + dir.z * raw.z < maxCos) return null
  return dir
}

export function lockStateFor(state, p, targetId) {
  if (targetId < 0) return 'none'
  const now = state?.time ?? 0
  const q = state.players[targetId]
  if (!q || q.vacant || q.hp <= 0 || q.invuln || (q.evadeUntil ?? 0) > now) return 'none'
  return range(p, q) <= effectiveRange(p.weapon) ? 'red' : 'yellow'
}

export function sector(state, p, reach, cosine, lagCtx, look = p) {
  return candidates(state, p, look ?? p, reach, cosine, false, lagCtx)
}

export function trace(state, p, reach, lagCtx, look = p) {
  return candidates(state, p, look ?? p, reach, 0, true, lagCtx)[0]
}

// Precision optical raycast for scoped Weapon 5 sniping.
// Tighter angular tolerance than shoulder hip-fire, plus head/upper-core crit zone.
export function traceSniper(state, p, reach, lagCtx, look = p) {
  const useLag = !!(lagCtx && lagCtx.history && lagCtx.rewindMs > 0)
  const origin = useLag ? lagCtx.originScratch : center(p)
  const targetOut = useLag ? lagCtx.targetScratch : null
  const bodyScratch = useLag ? lagCtx.bodyScratch : null
  if (useLag) {
    origin.x = p.x
    origin.y = p.y + BODY_CENTER_Y
    origin.z = p.z
    lagCtx.hasHitPos = false
  }
  const aimYaw = look?.yaw ?? p.yaw
  const aimPitch = look?.pitch ?? p.pitch
  const v = useLag
    ? writeDirection(aimYaw, aimPitch, lagCtx.dirScratch)
    : direction(aimYaw, aimPitch)
  let best = null
  let bestX = 0
  let bestY = 0
  let bestZ = 0
  for (const q of state.players) {
    if (!q || q.vacant || q.team === p.team || q.hp <= 0 || q.invuln) continue
    let ty = q.y, thy = HEAD_CENTER_Y
    let body
    if (useLag) {
      if (!resolveTargetForHit(lagCtx, q, targetOut)) continue
      ty = targetOut.y
      thy = targetOut.headY
      bodyScratch.x = targetOut.x
      bodyScratch.y = targetOut.y + targetOut.centerY
      bodyScratch.z = targetOut.z
      body = bodyScratch
    } else {
      body = center(q)
    }
    const dx = body.x - origin.x
    const dy = body.y - origin.y
    const dz = body.z - origin.z
    const along = dx * v.x + dy * v.y + dz * v.z
    if (along <= 0 || along > reach) continue
    const d = Math.hypot(dx, dy, dz)
    if (d > reach) continue
    const perp2 = d * d - along * along
    const bodyTol = SNIPER_BODY_BASE_TOL + d * SNIPER_BODY_DIST_TOL
    if (perp2 > bodyTol * bodyTol) continue
    if (blocked(origin, body, 0, state.damageChunks, state.airspace)) continue
    // Check head / upper-torso crit center (y + 2.25 vs body y + 1.6)
    const headDy = (ty + thy) - origin.y
    const headAlong = dx * v.x + headDy * v.y + dz * v.z
    const headD2 = dx * dx + headDy * headDy + dz * dz
    const headPerp2 = Math.max(0, headD2 - headAlong * headAlong)
    const critTol = SNIPER_CRIT_BASE_TOL + d * SNIPER_CRIT_DIST_TOL
    const crit = headAlong > 0 && headPerp2 <= critTol * critTol
    if (!best || d < best.distance) {
      best = { target: q, distance: d, crit }
      if (useLag) {
        bestX = body.x
        bestY = body.y
        bestZ = body.z
      }
    }
  }
  if (useLag && best) {
    lagCtx.hasHitPos = true
    lagCtx.hitX = bestX
    lagCtx.hitY = bestY
    lagCtx.hitZ = bestZ
  }
  return best
}
