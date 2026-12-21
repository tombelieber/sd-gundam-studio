import { DECK_X, DECK_Z, ceilingAt, floorAt } from './map.mjs'
import { matchLimits, easeBoundary, nearBoundary, southLimit } from './flight-limits.mjs'

const motor = Symbol('flight')
const radius = .92
const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
const approach = (a, b, force) => a + clamp(b - a, -force, force)

// Sweep both axes in small steps through the surviving wall cells so a
// cruising pilot can slide along a facade but never cross a narrow parapet.
function travel(p, dt, damageChunks, airspace, floor = floorAt(p.x, p.z, radius, damageChunks, p.y, 3.2, airspace)) {
  const {x:east,z:southEdge,y:ceiling,west=-east,north=-southEdge} = airspace ?? matchLimits
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(p.vx), Math.abs(p.vy), Math.abs(p.vz)) * dt / .7))
  const fall = p.vy
  for (let i = 0; i < n; i++) {
    const x = clamp(p.x + p.vx * dt / n, west, east)
    const oldX=p.x
    // Small grades on roads and the hillside should not behave like
    // vertical walls. Do not pull airborne pilots up onto nearby roofs.
    const step = p.y <= floor + .001 && p.vy <= 0 ? .24 : .001
    if (p.y + step >= floorAt(x, p.z, radius, damageChunks, p.y, 3.2, airspace)) p.x = x
    else p.vx = 0
    const south=airspace&&p.z>southEdge-1?southLimit(p.x,airspace):southEdge
    const z=clamp(p.z+p.vz*dt/n,north,south)
    if (p.y + step >= floorAt(p.x, z, radius, damageChunks, p.y, 3.2, airspace)) p.z = z
    else {
      // Never force a pilot through a wall where the bank narrows.
      if(p.z>south){p.x=oldX;p.vx=0}
      p.vz=0
    }
    if ((p.x===east && p.vx>0) || (p.x===west && p.vx<0)) p.vx=0
    if (p.z===north && p.vz<0) p.vz=0
    if (p.z===south && p.vz>0 && (!airspace||south===southEdge||p.vx===0)) p.vz=0
    floor = floorAt(p.x, p.z, radius, damageChunks, p.y, 3.2, airspace)
    // Check both elevated slabs and surviving floors above a breach.
    const top = p.vy > 0
      ? Math.min(ceiling, ceilingAt(p.x, p.z, radius, damageChunks, p.y, airspace) - 3.2)
      : ceiling
    p.y = Math.abs(p.y - floor) <= step && p.vy <= 0 ? floor : clamp(p.y + p.vy * dt / n, floor, top)
    if (p.y === floor || p.y === top) p.vy = 0
  }
  return fall < -9 && p.vy === 0
}

export function resetMotion(p) {
  delete p[motor]
}

export const IRON_MAN_STEP_COST = 18
export const IRON_MAN_STEP_EVADE_SEC = 0.25
export const IRON_MAN_SPRINT_DRAIN = 18
export const IRON_MAN_REGEN_RATE = 38
export const IRON_MAN_REGEN_DELAY = 0.5
export const BOOST_OVERHEAT_DURATION = 1.1

export function triggerBoostOverheat(p, now = 0) {
  const m = p?.[motor]
  const until = now + BOOST_OVERHEAT_DURATION
  if (m) m.overheatUntil = Math.max(m.overheatUntil ?? 0, until)
  p.boostOverheatUntil = Math.max(p.boostOverheatUntil ?? 0, until)
  p.boostOverheat = Math.max(0, p.boostOverheatUntil - now)
  p.boostOverheated = true
  p.dashing = false
  if (p.guard) p.guard = 0
}

// Shared by the authoritative step and the local input predictor. Transient
// button edges and cooldowns live on the pilot, outside the wire snapshot.
export function move(p, input, dt, flight = false, damageChunks, airspace, now = 0, pvp = false) {
  const m = p[motor] ??= {
    jump: false, boost: p.dashing, rest: 0, dash: 0, delay: 0, lift: 0, airJump: true,
    boostBuffer: 0, bufMx: 0, bufMz: 1, bufYaw: p.yaw, overheatUntil: 0, evadeUntil: 0
  }
  const ironMan = !!(pvp || airspace?.pvp)
  const relaxedFlight = flight && !ironMan
  const cruise = relaxedFlight || ironMan || airspace?.clash || Math.abs(p.x) > DECK_X || Math.abs(p.z) > DECK_Z || p.y > 20
  const floor = floorAt(p.x, p.z, radius, damageChunks, p.y, 3.2, airspace)
  const grounded = p.y <= floor + .001
  if (grounded) m.airJump = true
  m.rest = Math.max(0, m.rest - dt)
  m.dash = Math.max(0, m.dash - dt)
  m.delay = Math.max(0, m.delay - dt)
  m.boostBuffer = Math.max(0, (m.boostBuffer || 0) - dt)
  const clockNow = Number.isFinite(now) ? now : 0
  if ((p.boostOverheatUntil ?? 0) > (m.overheatUntil ?? 0)) m.overheatUntil = p.boostOverheatUntil
  const boostOverheated = ironMan && (m.overheatUntil > clockNow)
  const staggered = (p.staggerUntil ?? 0) > clockNow && !((p.ultWindup ?? 0) > 0)
  const wolSpeed = p.mobilityMode === 1 ? 1.18 : 1
  const wolRegen = (p.mobilityMode === 1 ? 1.2 : 1) * ((p.overdrive ?? 0) > 0 ? 2 : 1)
  const boostEdge = !!input.boost && !m.boost
  if (boostEdge && m.rest > 0 && m.rest <= 0.10 && !boostOverheated) {
    m.boostBuffer = 0.10
    m.bufMx = input.mx || 0
    m.bufMz = input.mz || (m.bufMx ? 0 : 1)
    m.bufYaw = input.yaw ?? p.yaw
  }
  const stepCost = ironMan ? IRON_MAN_STEP_COST : 20
  const legacyCruise = cruise && !ironMan
  const canStartBoost = !boostOverheated && !staggered && (relaxedFlight || legacyCruise || p.boost >= stepCost)
  const start = (boostEdge || m.boostBuffer > 0) && m.rest <= 0 && canStartBoost
  let overheatTriggered = false
  if (start) {
    const fromBuffer = !boostEdge && m.boostBuffer > 0
    m.boostBuffer = 0
    m.dash = .2
    m.rest = .32
    m.mx = fromBuffer ? m.bufMx : (input.mx || 0)
    m.mz = fromBuffer ? m.bufMz : (input.mz || (m.mx ? 0 : 1))
    m.yaw = fromBuffer ? m.bufYaw : (input.yaw ?? p.yaw)
    if (ironMan) {
      p.boost = Math.max(0, p.boost - IRON_MAN_STEP_COST)
      m.delay = IRON_MAN_REGEN_DELAY
      m.evadeUntil = clockNow + IRON_MAN_STEP_EVADE_SEC
      p.evadeUntil = m.evadeUntil
      if (p.boost <= 0) {
        triggerBoostOverheat(p, clockNow)
        overheatTriggered = true
      }
    } else if (!relaxedFlight && !legacyCruise) {
      p.boost -= 20
    }
  }
  const sprint = !boostOverheated && !staggered && !!input.boost &&
    (relaxedFlight || legacyCruise || (m.boost && p.dashing && p.boost > 0))
  p.dashing = start || m.dash > 0 || sprint
  const jumping = input.jump && !m.jump
  if (jumping && (grounded || m.airJump)) {
    if (!grounded) m.airJump = false
    p.vy = 17.5
    m.lift = .19
  }
  m.lift = Math.max(0, m.lift - dt)
  m.jump = !!input.jump
  m.boost = !!input.boost

  // A quick lateral double tap commits to its world-space heading even
  // after the key is released or an active lock swings the camera around.
  const committed = m.dash > 0 && !cruise
  const mx = committed ? m.mx : input.mx || 0
  const mz = committed ? m.mz : input.mz || (p.dashing && !mx ? 1 : 0)
  const yaw = committed ? m.yaw : input.yaw ?? p.yaw
  const pitch = cruise && p.dashing && !input.dive && !input.jump ? input.pitch || 0 : 0
  const distance = Math.max(1, Math.hypot(mx, mz))
  const staggerScale = staggered ? 0.45 : 1
  const speed = ((p.dashing ? cruise ? 70 : 28 : cruise ? 21 : 10.5) * staggerScale * wolSpeed) / distance
  const f = speed * mz * Math.cos(pitch)
  const r = speed * mx
  const force = dt * (cruise ? 120 : start ? 1200 : 146)
  const prior=airspace?p.vx*p.vx+p.vz*p.vz:0
  p.vx = approach(p.vx, Math.sin(yaw) * f + Math.cos(yaw) * r, force)
  p.vz = approach(p.vz, -Math.cos(yaw) * f + Math.sin(yaw) * r, force)
  if (input.dive) p.vy = approach(p.vy, (cruise ? -44 : -32) * staggerScale * wolSpeed, dt * 210)
  else if (input.jump) p.vy = approach(p.vy, (cruise ? 32 : p.boost > 0 ? 15 : 9) * staggerScale * wolSpeed, dt * 66)
  else if (cruise && m.lift <= 0) p.vy = approach(p.vy, speed * mz * Math.sin(pitch), dt * 115)
  else p.vy = Math.max(-35, p.vy - 35 * dt)

  if (airspace) easeBoundary(p, airspace, dt,Math.max(prior,f*f+r*r))
  if (relaxedFlight) {
    p.boost = 100
  } else if (ironMan) {
    // Marvel Rivals Iron Man open-map boost: free hover/cruising costs 0 boost.
    // Only Quick Step (edge above), Hyper-Velocity sprint hold, and Active Guard drain boost.
    const sprintDrain = p.dashing && m.dash <= 0 ? IRON_MAN_SPRINT_DRAIN * dt : 0
    if (sprintDrain > 0) {
      p.boost = Math.max(0, p.boost - sprintDrain)
      m.delay = IRON_MAN_REGEN_DELAY
      if (p.boost <= 0) {
        triggerBoostOverheat(p, clockNow)
        overheatTriggered = true
      }
    } else if (!m.delay && !p.dashing && !p.guard) {
      p.boost = Math.min(100, p.boost + IRON_MAN_REGEN_RATE * wolRegen * dt)
    }
    p.boostOverheatUntil = m.overheatUntil > clockNow ? m.overheatUntil : 0
    p.boostOverheat = Math.max(0, p.boostOverheatUntil - clockNow)
    p.boostOverheated = p.boostOverheat > 0
    p.evade = Math.max(0, (p.evadeUntil ?? 0) - clockNow)
  } else {
    const drain = (input.jump ? 26 : 0) + (p.dashing && m.dash <= 0 ? 27 : 0)
    if (drain && !cruise) {
      p.boost = Math.max(0, p.boost - drain * dt)
      m.delay = .45
    } else if (!m.delay && !p.dashing && !p.guard) p.boost = Math.min(100, p.boost + (grounded ? 34 : 18) * wolRegen * dt)
  }
  const landed = travel(p, dt, damageChunks, airspace, floor)
  // Holding boost at the stop must not leave a stationary suit in a sprint.
  if (airspace && p.dashing && nearBoundary(p,airspace,.6) &&
    Math.hypot(p.vx,p.vy,p.vz)<8) p.dashing = false
  return (start ? 1 : 0) | (landed ? 2 : 0) | (overheatTriggered ? 4 : 0)
}

// Displacements from a melee connect or knockback use the same collision
// path as regular movement. They don't add to the next frame's velocity.
export function displace(p, dx, dz, dy = 0, damageChunks, airspace) {
  const { vx, vy, vz } = p
  p.vx = dx
  p.vz = dz
  p.vy = dy
  travel(p, 1, damageChunks, airspace)
  Object.assign(p, { vx, vy, vz })
}

// Round body contacts taper off near the feet and helmet. Cap correction
// so a fast boost can slip past a crowded doorway without launching allies.
export function separate(players, damageChunks, airspace) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i]
    if (a.vacant || !a.hp) continue
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]
      if (b.vacant || !b.hp) continue
      const dy = Math.abs(a.y - b.y)
      if (dy >= 3) continue
      const dx = a.x - b.x, dz = a.z - b.z
      const gap = 2 * radius - Math.max(0, dy - 1.2)
      const square = dx * dx + dz * dz
      if (square >= gap * gap) continue
      const d = Math.sqrt(square)
      const push = Math.min(.4, (gap - d) / 2)
      const x = d ? push * dx / d : push
      const z = d ? push * dz / d : 0
      displace(a, x, z, 0, damageChunks, airspace)
      displace(b, -x, -z, 0, damageChunks, airspace)
    }
  }
}
