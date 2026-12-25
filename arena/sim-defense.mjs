import { blocked } from './map.mjs'
import { center, range } from './sim-aim.mjs'
import { resolveDefenseSpec, resolveUnitCapabilities } from './unit-kit-resolver.mjs'

export const SHIELD_HP_BY_ROLE = Object.freeze([180, 260, 150])
export const SHIELD_REGEN_DELAY = 5.0
export const SHIELD_REGEN_RATE = 0.12
export const SHIELD_BREAK_COOLDOWN = 20.0
export const SHIELD_BREAK_REBOOT_FRAC = 0.25
export const SHIELD_BREAK_STAGGER = 0.8
export const JUST_GUARD_WINDOW = 0.22
export const PARRY_JUST_GUARD_WINDOW = 0.30
export const JUST_GUARD_BOOST_RESTORE = 25
export const GUARD_COUNTER_WINDOW = 2.0

export function resolveDefenseType(q) {
  return resolveDefenseSpec(q?.unit ?? 0)?.type ?? 'beam'
}

// cos(65°) = 130° total front arc for Active Front Guard (E).
const ACTIVE_FRONT_COS = Math.cos((65 * Math.PI) / 180)
// cos(37.5°) = 75° total arc around the shield-mounted left-front axis (~20° left).
const PASSIVE_HALF_COS = Math.cos((37.5 * Math.PI) / 180)
const PASSIVE_AXIS_SIN = Math.sin((20 * Math.PI) / 180)
const PASSIVE_AXIS_COS = Math.cos((20 * Math.PI) / 180)

export function maxShieldForRole(role = 0) {
  return SHIELD_HP_BY_ROLE[role] ?? SHIELD_HP_BY_ROLE[0]
}

export function resetShield(p) {
  const max = maxShieldForRole(p.role)
  p.maxShieldHp = max
  p.shieldHp = max
  p.shieldCooldownUntil = 0
  p.shieldCooldown = 0
  p.shieldBroken = false
  p.lastShieldHitAt = -100
  p.guardCounterUntil = 0
  if (p.passiveShield === undefined) p.passiveShield = true
}

export function stepShield(p, now, dt) {
  if (!p || p.vacant || p.hp <= 0) return
  if (!Number.isFinite(p.maxShieldHp) || p.maxShieldHp <= 0) resetShield(p)
  const cdUntil = p.shieldCooldownUntil ?? 0
  if (cdUntil > now) {
    p.shieldBroken = true
    p.shieldCooldown = Math.max(0, cdUntil - now)
    return
  }
  if (p.shieldBroken) {
    // Shield reboot complete after 20s cooldown: restore 25% immediately, then charge smoothly to 100%.
    p.shieldBroken = false
    p.shieldCooldown = 0
    p.shieldCooldownUntil = 0
    p.shieldHp = Math.max(p.shieldHp || 0, Math.round(p.maxShieldHp * SHIELD_BREAK_REBOOT_FRAC))
    p.lastShieldHitAt = now - SHIELD_REGEN_DELAY
  }
  p.shieldCooldown = 0
  if (!p.guard && p.shieldHp < p.maxShieldHp && now - (p.lastShieldHitAt ?? -100) >= SHIELD_REGEN_DELAY - 1e-8) {
    p.shieldHp = Math.min(p.maxShieldHp, p.shieldHp + p.maxShieldHp * SHIELD_REGEN_RATE * dt)
  }
}

// A depleted guard or broken shield needs a recharge. A held two-arm guard must
// never turn a click into an unintended attack when the meter runs out.
export function posture(state, p, input, g) {
  if (typeof input.passiveShield === 'boolean') p.passiveShield = input.passiveShield
  if (input.weapon !== 2 && (input.dragoonMode === 0 || input.dragoonMode === 1)) p.dragoonMode = input.dragoonMode
  if (input.mobilityMode === 0 || input.mobilityMode === 1) p.mobilityMode = input.mobilityMode
  if (Number.isInteger(input.altMask) && input.altMask >= 0) p.altMask = input.altMask
  const now = state.time
  const defSpec = resolveDefenseSpec(p.unit ?? 0)
  const isParryEvade = defSpec?.type === 'parry-evade'
  const shieldReady = isParryEvade || ((p.shieldCooldownUntil ?? 0) <= now && (p.shieldHp ?? maxShieldForRole(p.role)) > 0)
  const notStaggered = (p.staggerUntil ?? 0) <= now || (p.ultWindup ?? 0) > 0
  const requested = Number.isInteger(input.guard) && input.guard >= 1 && input.guard <= 3 ? input.guard : 0
  const last = p.guard
  p.guard = now >= g.brokenUntil && shieldReady && notStaggered ? requested : 0
  p.stow = !!input.stow && !input.fire && !requested
  if (p.guard && p.guard !== last) {
    g.guardRaisedAt = now
    state.events.push({ type: 'guard', id: p.id, target: -1, ...center(p), guard: p.guard })
  }
  if (!p.guard && last) g.guardRaisedAt = -100
  if (requested || p.stow) g.pending = null
  if (Number.isInteger(input.weapon) && input.weapon >= 1 && input.weapon <= 10) g.selected = input.weapon
  const counter = input.fire && (p.guard === 1 || p.guard === 2)
  p.weapon = counter ? p.guard + 8 : g.pending?.weapon ?? g.selected
  return input.fire && (!requested || counter)
}

function facingActive(q, origin) {
  const dx = origin.x - q.x, dy = origin.y - (q.y + 1.6), dz = origin.z - q.z
  const az = Math.sin(q.yaw), cz = Math.cos(q.yaw)
  const distance = Math.hypot(dx, dy, dz)
  if (distance < 1e-4) return true
  const front = (dx * az - dz * cz) * Math.cos(q.pitch) + dy * Math.sin(q.pitch)
  return front >= ACTIVE_FRONT_COS * distance
}

function facingPassive(q, origin) {
  const dx = origin.x - q.x, dy = origin.y - (q.y + 1.6), dz = origin.z - q.z
  const distance = Math.hypot(dx, dy, dz)
  if (distance < 1e-4) return true
  // Shield-mounted left-front axis (~20° left of pilot forward).
  const ax = Math.sin(q.yaw) * PASSIVE_AXIS_COS - Math.cos(q.yaw) * PASSIVE_AXIS_SIN
  const az = -Math.cos(q.yaw) * PASSIVE_AXIS_COS - Math.sin(q.yaw) * PASSIVE_AXIS_SIN
  const cp = Math.cos(q.pitch)
  const dot = (dx * (ax * cp) + dy * Math.sin(q.pitch) + dz * (az * cp)) / distance
  return dot >= PASSIVE_HALF_COS
}

export function isBackAttack(q, origin) {
  if (!q || !origin) return false
  const dx = origin.x - q.x, dy = origin.y - (q.y + 1.6), dz = origin.z - q.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 1e-4) return false
  const cp = Math.cos(q.pitch || 0)
  const fx = Math.sin(q.yaw || 0) * cp
  const fy = Math.sin(q.pitch || 0)
  const fz = -Math.cos(q.yaw || 0) * cp
  return (dx * fx + dy * fy + dz * fz) / dist < -0.5
}

// blocked codes: 0 = none, 1 = active guard, 2 = Just Guard (0 dmg + +25 boost), 3 = passive shield
// Supports 5 Contract v1 defense types: beam, hybrid, physical, remote-barrier, parry-evade.
export function mitigate(state, q, g, power, origin, weapon = 2, opts = null) {
  const now = state.time
  if (!Number.isFinite(q.maxShieldHp) || q.maxShieldHp <= 0) resetShield(q)
  const defSpec = resolveDefenseSpec(q.unit ?? 0)
  const defenseType = opts?.defenseType ?? defSpec?.type ?? 'beam'
  const barrier = state.players.some(ally => ally && !ally.vacant && ally.team === q.team && ally.shield > 0 &&
    range(ally, q) <= 8 && !blocked(center(q), center(ally), 0, state.damageChunks, state.airspace))
  // Permanent 0.6x dash DR removed in Combat 2.0 (rely on 0.25s Step-Cut evade instead).
  let scale = barrier ? .3 : 1
  const superArmor = (q.ultWindup ?? 0) > 0
  if (superArmor) scale *= 0.6
  let blockKind = barrier ? 1 : 0
  let shieldBrokenNow = false
  const isParryEvade = defenseType === 'parry-evade'
  const isRemoteBarrier = defenseType === 'remote-barrier'
  const isHybrid = defenseType === 'hybrid'
  const isPhysical = defenseType === 'physical'
  const isPhysicalIncoming = opts?.damageKind === 'physical' || weapon === 7
  const shieldIntact = isParryEvade || ((q.shieldCooldownUntil ?? 0) <= now && (q.shieldHp ?? 0) > 0)
  const isSaber = weapon === 1 || opts?.damageKind === 'melee'
  const baseBreakMult = (weapon === 1 || weapon === 4 || weapon === 7 || weapon === 8) ? 1.5 : 1
  const incomingBreakMult = Number.isFinite(opts?.shieldBreakMult) && opts.shieldBreakMult > 0 ? opts.shieldBreakMult : 1
  // Hybrid/Physical shields resist physical rounds more efficiently; remote-barrier absorbs both.
  const defTypeDrainMult = isPhysical && isPhysicalIncoming ? 0.75
    : isHybrid && isPhysicalIncoming ? 0.85
      : 1
  const shieldMult = baseBreakMult * incomingBreakMult * defTypeDrainMult
  let shieldDrained = 0
  let counterReady = false

  const applyShieldDrain = dmg => {
    const before = q.shieldHp ?? 0
    const drain = dmg * shieldMult
    q.shieldHp = Math.max(0, before - drain)
    shieldDrained = before - q.shieldHp
    q.lastShieldHitAt = now
    if (q.shieldHp <= 0) {
      q.shieldHp = 0
      q.shieldBroken = true
      q.shieldCooldownUntil = now + SHIELD_BREAK_COOLDOWN
      q.shieldCooldown = SHIELD_BREAK_COOLDOWN
      if (!superArmor) {
        g.brokenUntil = Math.max(g.brokenUntil ?? 0, now + SHIELD_BREAK_STAGGER)
        q.staggerUntil = Math.max(q.staggerUntil ?? 0, now + SHIELD_BREAK_STAGGER)
      }
      q.guard = 0
      shieldBrokenNow = true
    }
  }

  const grantCounterIfSupported = () => {
    const passiveCounter = Boolean(resolveUnitCapabilities(q.unit ?? 0)?.passiveCounter)
    if (defSpec?.hasCounter && (passiveCounter || isParryEvade)) {
      q.guardCounterUntil = now + GUARD_COUNTER_WINDOW
      counterReady = true
    }
  }

  // 1. Active Front Guard (E): 130° arc (360° for remote-barrier), Just Guard parry window.
  const activeFacingOk = isRemoteBarrier || facingActive(q, origin)
  if (q.guard && shieldIntact && activeFacingOk) {
    const jgWindow = isParryEvade ? PARRY_JUST_GUARD_WINDOW : JUST_GUARD_WINDOW
    const justGuard = now - (g.guardRaisedAt ?? -100) <= jgWindow
    if (justGuard) {
      q.boost = Math.min(100, (q.boost ?? 0) + JUST_GUARD_BOOST_RESTORE)
      grantCounterIfSupported()
      return { scale: 0, blocked: 2, justGuard: true, shieldBroken: false, shieldDrained: 0, counterReady, defenseType }
    }
    if (isParryEvade) {
      // Timed evade stance outside parry window offers brief partial mitigation without shield HP drain.
      return { scale: Math.min(scale, 0.55 * (superArmor ? 0.6 : 1)), blocked: 1, justGuard: false, shieldBroken: false, shieldDrained: 0, counterReady: false, defenseType }
    }
    applyShieldDrain(power)
    if (!shieldBrokenNow) grantCounterIfSupported()
    // Beam Saber pierces active guard hull DR while still dealing 1.5x shield break damage.
    if (isSaber) {
      return { scale: superArmor ? (barrier ? .3 : 1) * 0.6 : (barrier ? .3 : 1), blocked: 0, justGuard: false, shieldBroken: shieldBrokenNow, pierced: true, shieldDrained, counterReady, defenseType }
    }
    const activeDr = isRemoteBarrier ? 0.35 : isHybrid && isPhysicalIncoming ? 0.20 : 0.25
    return { scale: Math.min(scale, activeDr * (superArmor ? 0.6 : 1)), blocked: 1, justGuard: false, shieldBroken: shieldBrokenNow, shieldDrained, counterReady, defenseType }
  }

  // 2. SDGO Passive Shield (Default ON, toggleable): left-front ~75° arc (360° for remote-barrier).
  // Precision Scoped Sniper Head/Camera crits bypass passive side-shield auto-block
  // (Active Front Guard E / Just Guard can still block/parry).
  const bypassPassive = !!(opts?.scoped && opts?.crit) || isParryEvade || Boolean(defSpec?.hidePassiveSlot)
  const passiveFacingOk = isRemoteBarrier || facingPassive(q, origin)
  if (!bypassPassive && q.passiveShield !== false && !q.guard && shieldIntact && passiveFacingOk) {
    applyShieldDrain(power)
    if (!shieldBrokenNow && Boolean(resolveUnitCapabilities(q.unit ?? 0)?.passiveCounter) && defSpec?.hasCounter) grantCounterIfSupported()
    // Beam Saber pierces passive guard hull DR while still dealing 1.5x shield break damage.
    if (isSaber) {
      return { scale: superArmor ? (barrier ? .3 : 1) * 0.6 : (barrier ? .3 : 1), blocked: 0, justGuard: false, shieldBroken: shieldBrokenNow, pierced: true, shieldDrained, counterReady, defenseType }
    }
    const passiveDr = isRemoteBarrier ? 0.60 : isPhysical && isPhysicalIncoming ? 0.42 : 0.50
    return { scale: Math.min(scale, passiveDr * (superArmor ? 0.6 : 1)), blocked: 3, justGuard: false, shieldBroken: shieldBrokenNow, shieldDrained, counterReady, defenseType }
  }

  return { scale, blocked: blockKind, justGuard: false, shieldBroken: false, shieldDrained: 0, counterReady: false, defenseType }
}
