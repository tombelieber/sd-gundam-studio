import { AMMO_SLOTS, ammoSlotOf, arsenal, maxAmmoFor } from './arsenal.mjs'
import { clashSite } from './clash-site.mjs'
import { createLagQuery, resolveTargetForHit } from './lag-comp.mjs'
import { blocked } from './map.mjs'
import { relayAt } from './relay.mjs'
import { aimPoint, center, face, impact, impactAlong, lockStateFor, pickAutoLockTarget, pickTarget, range, sector, trace, traceSniper } from './sim-aim.mjs'
import {
  SNIPER_CHARGE_DURATION,
  SNIPER_REVEAL_DURATION,
  SNIPER_SCOPED_RANGE,
  SNIPER_SCOPED_RECOVERY,
  SNIPER_WEAPON,
  isSniperActive,
  sniperDamage,
  sniperStateOf
} from './sniper-scope.mjs'
import { isBackAttack, mitigate, posture } from './sim-defense.mjs'
import { displace } from './sim-flight.mjs'
import {
  DRAGOON_SABER_HIT_RADIUS,
  DRAGOON_SWARM_ACTIVE_SEC,
  DRAGOON_SWARM_CD_SEC,
  PROJECTILE_WEAPONS,
  clearOwnerEntities,
  countOwnerSwarmPods,
  damagePodsAlongSegment,
  damagePodsInRadius,
  spawnDragoonFollow,
  spawnDragoonSwarm,
  spawnProjectile
} from './sim-projectiles.mjs'
import { bodyBetween, contact, surfaceContact } from './sim-structures.mjs'

export const WEAPON_OVERHEAT_DURATION = 1.4
export const RAIL_STAGGER_DURATION = 0.35
export const OVERDRIVE_DURATION = 5.0
export const OVERDRIVE_RATE_MULT = 1.25
export const ULT_WINDUP_DURATION = 0.40
export const ULT_WAVE_TIMES = Object.freeze([0.40, 0.58, 0.76])
export const ULT_WAVE_DAMAGE = 120
export const ULT_RANGE = 90
export const ULT_CONE_COS = Math.cos((34 * Math.PI) / 180)
export const HEAVY_SLASH_DAMAGE = 95
export const HEAVY_SLASH_COOLDOWN = 1.1
export const TWIN_SALVO_COST = 2
export const TWIN_SALVO_DAMAGE = 62
export const TWIN_SALVO_RECOVERY = 0.42
export const GLOBAL_CADENCE_CD = 0.12

export const respawnDelay = 3.5
export const cooldowns = [10, 10, 8]
export const autoHealDelay = 10
export const autoHealRate = 0.06
const gun = Symbol('weapons')
const identity = Symbol('identity')
const charge = (p, amount) => { p.sp = Math.min(100, p.sp + amount) }

const _fireAim = { yaw: 0, pitch: 0, x: NaN, y: NaN, z: NaN, hasPoint: false }

function resolveFireAim(p, input) {
  _fireAim.yaw = Number.isFinite(input?.aimYaw) ? input.aimYaw : (p.yaw || 0)
  _fireAim.pitch = Number.isFinite(input?.aimPitch) ? input.aimPitch : (p.pitch || 0)
  const hasPt = Number.isFinite(input?.aimX) && Number.isFinite(input?.aimY) && Number.isFinite(input?.aimZ)
  _fireAim.hasPoint = hasPt
  _fireAim.x = hasPt ? input.aimX : NaN
  _fireAim.y = hasPt ? input.aimY : NaN
  _fireAim.z = hasPt ? input.aimZ : NaN
  return _fireAim
}

function defaultWeaponAmmo() {
  return [0, 0, arsenal[2].maxAmmo, 0, 0, arsenal[5].maxAmmo, arsenal[6].maxAmmo, arsenal[7].maxAmmo, arsenal[8].maxAmmo, arsenal[2].maxAmmo, arsenal[2].maxAmmo]
}

function syncPublicWeaponSlots(p, g, now) {
  const wa = p.weaponAmmo
  wa[9] = wa[10] = wa[2]
  const wf = p.weaponReloadFrac
  wf[9] = wf[10] = wf[2]
  const wc = p.weaponCd
  wc[0] = 0
  wc[1] = g.heavySlashCd
  wc[2] = g.weaponCd[2]
  wc[3] = p.skill ?? 0
  wc[4] = 0
  wc[5] = g.weaponCd[5]
  wc[6] = Math.max(g.weaponCd[6], p.dragoonSwarmCd ?? 0)
  wc[7] = g.weaponCd[7]
  wc[8] = g.weaponCd[8]
  wc[9] = g.weaponCd[9]
  wc[10] = g.weaponCd[10]
  const slot = ammoSlotOf(p.weapon)
  p.ammo = wa[slot] ?? 0
  p.maxAmmo = arsenal[slot]?.maxAmmo || 12
  g.lastSyncedAmmo = p.ammo
  g.lastSyncedWeapon = p.weapon
  const ohUntil = g.weaponOverheatUntil[slot] ?? 0
  p.weaponOverheat = Math.max(0, ohUntil - now)
  p.weaponOverheated = p.weaponOverheat > 0
}

function touchCombat(p, now) {
  const g = p?.[gun]
  if (!g) return
  g.lastCombatAt = now
  g.outOfCombatSec = 0
  g.healDelayRemaining = autoHealDelay
  p.autoHealing = false
}

function emit(state, type, p, q, at, data) {
  state.events.push({ type, id: p.id, target: q?.id ?? -1, ...at, ...data })
}

export function arm(p, now = 0) {
  p.guard = 0
  p.stow = false
  p.autoHealing = false
  p.overdrive = 0
  p.ultWindup = 0
  p.ultWavesLeft = 0
  p.weaponAmmo = defaultWeaponAmmo()
  p.weaponCd = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  p.weaponReloadFrac = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  p.dragoonSwarmLeft = 0
  p.dragoonSwarmCd = 0
  p.dragoonSwarmCdMax = DRAGOON_SWARM_CD_SEC
  const s = sniperStateOf(p, true)
  s.scoping = false
  s.charge = 0
  s.revealUntil = 0
  s.lastScopedAt = -1
  p[identity] ??= Symbol()
  p[gun] = {
    selected: p.weapon, hand: 1, cooldown: 0, globalCd: 0, saberRecovery: 0,
    weaponCd: new Float64Array(11),
    reloadTimer: new Float64Array(11),
    reloadDelayLeft: new Float64Array(11),
    weaponOverheatUntil: new Float64Array(11),
    combo: 0, chain: 0,
    pending: null, salvo: null, brokenUntil: 0, guardRaisedAt: -100,
    ping: false, nextPing: 0,
    heavySlashCd: 0, ultActive: false, ultElapsed: 0, ultNextWave: 0,
    lastBoost: false,
    fireBuffer: 0, fireBufferWeapon: p.weapon, lastFire: false,
    lastSyncedAmmo: 0, lastSyncedWeapon: p.weapon,
    lastCombatAt: now, outOfCombatSec: 0, healDelayRemaining: autoHealDelay,
    contributors: new Map()
  }
  syncPublicWeaponSlots(p, p[gun], now)
  if (!Object.getOwnPropertyDescriptor(p, 'outOfCombatSec')) {
    Object.defineProperties(p, {
      outOfCombatSec: {
        configurable: true,
        enumerable: false,
        get() { return this[gun]?.outOfCombatSec ?? 0 }
      },
      healDelayRemaining: {
        configurable: true,
        enumerable: false,
        get() { return this[gun]?.healDelayRemaining ?? autoHealDelay }
      }
    })
  }
}

function pulse(state, p) {
  let total = 0
  for (const ally of state.players) {
    if (ally.team !== p.team || ally.hp <= 0 || range(p, ally) > 16) continue
    if (blocked(center(p), center(ally), 0, state.damageChunks, state.airspace)) continue
    const amount = Math.min(ally.maxHp - ally.hp, ally === p ? 115 : 165)
    ally.hp += amount
    total += amount
    const maxShd = ally.maxShieldHp ?? 180
    if (ally.shieldBroken || (ally.shieldCooldownUntil ?? 0) > state.time) {
      ally.shieldBroken = false
      ally.shieldCooldownUntil = 0
      ally.shieldCooldown = 0
    }
    ally.shieldHp = Math.min(maxShd, (ally.shieldHp ?? maxShd) + maxShd * 0.5)
  }
  p.healing += total
  charge(p, total * .053)
  emit(state, 'heal', p, p, center(p), { amount: total })
}

function findSwarmTarget(state, p, spec, lagCtx, fireAim) {
  const locked = state.players[p.target]
  if (locked && !locked.vacant && locked.team !== p.team && locked.hp > 0 && !locked.invuln &&
      range(p, locked) <= spec.range && !blocked(center(p), center(locked), 0, state.damageChunks, state.airspace)) {
    return locked
  }
  return sector(state, p, spec.range, .68, lagCtx, fireAim)[0] ?? null
}

function spendSlotAmmo(state, p, g, weapon, cost, triggerOverheat = true) {
  const slot = ammoSlotOf(weapon)
  const spec = arsenal[slot]
  if (!spec || spec.maxAmmo <= 0 || cost <= 0) return
  p.weaponAmmo[slot] = Math.max(0, p.weaponAmmo[slot] - cost)
  g.reloadDelayLeft[slot] = spec.reloadDelay
  g.reloadTimer[slot] = 0
  p.weaponReloadFrac[slot] = 0
  if (slot === 2) {
    p.weaponAmmo[9] = p.weaponAmmo[10] = p.weaponAmmo[2]
    p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = 0
  }
  if (triggerOverheat && p.weaponAmmo[slot] <= 0) {
    g.weaponOverheatUntil[slot] = state.time + WEAPON_OVERHEAT_DURATION
    emit(state, 'overheat', p, null, center(p), { weapon, combo: 1 })
  }
}

function salvo(state, p, g, spec, lagCtx, fireAim, rateMult, forceSwarm = false) {
  if ((p.dragoonSwarmCd ?? 0) > 1e-8) return false
  const mode = forceSwarm || p.dragoonMode === 1 ? 1 : 0
  if (mode === 1) {
    // Mode 1 — Swarm Deploy Ready: requires a valid target inside 64u with clear LOS.
    // Never silently falls through to Follow Fire; emits dryFire cue and preserves ammo.
    const target = findSwarmTarget(state, p, spec, lagCtx, fireAim)
    if (!target) {
      emit(state, 'dryFire', p, null, center(p), { weapon: 6, combo: 1 })
      g.weaponCd[6] = 0.25 / rateMult
      g.globalCd = GLOBAL_CADENCE_CD / rateMult
      return false
    }
    spawnDragoonSwarm(state, p, target)
    // Empty & CD lockout: w6 ammo -> 0, active flight 6.0s, total CD 10.0s (4.0s post-return recharge).
    p.weaponAmmo[6] = 0
    g.reloadTimer[6] = 0
    g.reloadDelayLeft[6] = 0
    p.weaponReloadFrac[6] = 0
    p.dragoonSwarmLeft = DRAGOON_SWARM_ACTIVE_SEC
    p.dragoonSwarmCd = DRAGOON_SWARM_CD_SEC
    p.dragoonSwarmCdMax = DRAGOON_SWARM_CD_SEC
    g.weaponCd[6] = DRAGOON_SWARM_CD_SEC
    g.globalCd = GLOBAL_CADENCE_CD / rateMult
    touchCombat(p, state.time)
    return true
  }
  // Mode 0 — Ready Above / Follow Fire: 4+4 pods fire straight beams along crosshair aim line.
  spendSlotAmmo(state, p, g, 6, spec.cost, true)
  g.weaponCd[6] = spec.recovery / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  const targets = sector(state, p, spec.range, .68, lagCtx, fireAim)
  targets.length = Math.min(8, targets.length)
  spawnDragoonFollow(state, p, targets, spec, fireAim)
  touchCombat(p, state.time)
  return true
}

function skill(state, p) {
  p.skill = cooldowns[p.role]
  if (p.role === 2) {
    pulse(state, p)
  } else if (p.role === 1) {
    p.shield = 4
    emit(state, 'shield', p, p, center(p))
  } else {
    // Duelist v1.20: SEED Overdrive (NO fake tracking missiles!).
    p.overdrive = OVERDRIVE_DURATION
    emit(state, 'overdrive', p, p, center(p), { amount: OVERDRIVE_DURATION, weapon: 3 })
  }
}

function saber(state, p, g, strikes, spec, combo, impacts, lagCtx, fireAim) {
  const isHeavy = combo === 4
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  const q = sector(state, p, spec.range, isHeavy ? .45 : .38, lagCtx, fireAim)[0]
  g.combo = isHeavy ? 0 : combo
  g.chain = isHeavy ? 0 : .75
  g.saberRecovery = (combo === 3 ? .62 : spec.recovery) / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  if (isHeavy) g.heavySlashCd = HEAVY_SLASH_COOLDOWN / rateMult
  let targetPose = null
  if (q) {
    if (lagCtx && resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) {
      targetPose = lagCtx.targetScratch
    }
    const aimAt = targetPose ?? q
    // OW/Marvel Rivals exception (a): close-range <12u melee lunge magnetism.
    face(p, aimAt)
    const d = range(p, aimAt)
    if (d > 2.45 && (isHeavy || p.boost >= 5)) {
      if (p.boost >= 5) p.boost -= 5
      const scale = (d - 2.45) / d
      displace(p, (aimAt.x - p.x) * scale, (aimAt.z - p.z) * scale, (aimAt.y - p.y) * scale, state.damageChunks, state.airspace)
    }
  } else if (isHeavy) {
    // Forward gap-closer dash up to ~8u even without a locked target.
    const cp = Math.cos(fireAim.pitch || 0)
    const dist = 7
    displace(p, Math.sin(fireAim.yaw || 0) * cp * dist, -Math.cos(fireAim.yaw || 0) * cp * dist, Math.sin(fireAim.pitch || 0) * dist, state.damageChunks, state.airspace)
  }
  const hitCenter = q
    ? (targetPose ? { x: targetPose.x, y: targetPose.y + targetPose.centerY, z: targetPose.z } : center(q))
    : null
  let hit = q && range(p, targetPose ?? q) <= 4.6 && !blocked(center(p), hitCenter, 0, state.damageChunks, state.airspace) ? q : null
  let at = hit ? hitCenter : impact(p, 4, state.damageChunks, state.airspace)
  const stop=contact(state, impacts, p, 1, center(p), at, 1, combo, !!hit)
  if (stop) { at=stop; hit=null }
  emit(state, 'slash', p, hit, at, { weapon: 1, combo })
  // Beam Saber sweeps can destroy orbiting enemy DRAGOON pods (28 HP each).
  const saberPower = [0, spec.power, 80, 115, HEAVY_SLASH_DAMAGE][combo] ?? spec.power
  damagePodsInRadius(state, p, center(p), DRAGOON_SABER_HIT_RADIUS, saberPower, 1)
  if (hit) strikes.push({
    p, q: hit, weapon: 1, origin: center(p), power: saberPower, combo,
    push: combo === 3 || isHeavy ? 4 : 0
  })
}

function twinSalvo(state, p, g, spec, input, fireAim) {
  const origin = center(p)
  const yaw = fireAim.yaw
  const pitch = fireAim.pitch
  const cp = Math.cos(pitch)
  const dir = {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp
  }
  // True WYSIWYG crosshair convergence: both ±0.55u muzzles converge directly onto
  // the crosshair world aimPoint (zero silent off-crosshair bullet bending!).
  let aimPt = null
  if (fireAim.hasPoint) {
    const along = (fireAim.x - origin.x) * dir.x + (fireAim.y - origin.y) * dir.y + (fireAim.z - origin.z) * dir.z
    if (along >= 4.5) aimPt = { x: fireAim.x, y: fireAim.y, z: fireAim.z }
  }
  if (!aimPt) {
    const onRay = trace(state, p, spec.range, null, fireAim)
    if (onRay) {
      const qc = center(onRay)
      const along = (qc.x - origin.x) * dir.x + (qc.y - origin.y) * dir.y + (qc.z - origin.z) * dir.z
      if (along >= 4.5) {
        aimPt = { x: origin.x + dir.x * along, y: origin.y + dir.y * along, z: origin.z + dir.z * along }
      }
    }
  }
  if (!aimPt) {
    aimPt = impactAlong(origin, dir, spec.range, state.damageChunks, state.airspace)
  }
  const rx = Math.cos(yaw) * 0.55
  const rz = Math.sin(yaw) * 0.55
  const perPower = TWIN_SALVO_DAMAGE / 2
  const at = impactAlong(origin, dir, spec.range, state.damageChunks, state.airspace)
  for (const [hand, sign] of [[1, -1], [2, 1]]) {
    const muzzle = { x: origin.x + rx * sign, y: origin.y, z: origin.z + rz * sign }
    const dx = aimPt.x - muzzle.x
    const dy = aimPt.y - muzzle.y
    const dz = aimPt.z - muzzle.z
    const len = Math.hypot(dx, dy, dz)
    const muzzleDir = len > 0.5 ? { x: dx / len, y: dy / len, z: dz / len } : dir
    spawnProjectile(state, p, 2, muzzleDir, {
      origin: muzzle,
      hand,
      power: perPower,
      push: 0,
      maxDist: spec.range,
      target: -1,
      tracking: false,
      aimAssist: !!input?.aimAssist
    })
    emit(state, 'shot', p, null, at, { weapon: 2, hand })
  }
  spendSlotAmmo(state, p, g, 2, TWIN_SALVO_COST, true)
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  g.weaponCd[2] = TWIN_SALVO_RECOVERY / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  touchCombat(p, state.time)
}

// Accumulate the recoil and incoming knockback for one pilot. Moving a
// body mid-volley would change a simultaneous hit's guard angle and contact.
function impulse(p, from, to, force, launch = false) {
  const d = force / Math.max(.1, range(from, to))
  const v = p[gun].impulse ??= { x: 0, y: 0, z: 0, launch: false }
  v.x += (to.x - from.x) * d
  v.y += (to.y - from.y) * d
  v.z += (to.z - from.z) * d
  v.launch ||= launch
}

function guns(state, p, g, strikes, spec, impacts, scoped = false, lagCtx = null, aimAssist = false, fireAim = _fireAim) {
  const weapon = p.weapon
  const origin = center(p)
  const reach = scoped ? SNIPER_SCOPED_RANGE : spec.range
  const yaw = fireAim.yaw
  const pitch = fireAim.pitch
  const cp = Math.cos(pitch)
  const dir = {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp
  }

  // High-speed visible 3D projectiles for Weapons 2, 5 (hip-fire), 7, 8, 9, 10.
  // WYSIWYG Law (#2): strictly straight along the true crosshair direction — ZERO off-crosshair
  // bullet bending, and `aimAssist` strictly mobile touch only (never on PC).
  // HARD INVARIANT: Scoped Weapon 5 NEVER enters this branch (stays 0ms instant hitscan)!
  if (!scoped && PROJECTILE_WEAPONS.has(weapon)) {
    const hand = weapon === 2 ? g.hand : weapon >= 9 ? weapon - 8 : 0
    if (weapon === 2) g.hand = 3 - g.hand
    const power = spec.power
    const proj = spawnProjectile(state, p, weapon, dir, {
      origin,
      hand,
      power,
      push: weapon === 7 ? 5 : 0,
      maxDist: reach,
      target: -1,
      tracking: false,
      aimAssist: Boolean(aimAssist)
    })
    const at = impactAlong(origin, dir, reach, state.damageChunks, state.airspace)
    emit(state, 'shot', p, null, at, hand ? { weapon, hand } : { weapon })
    if (weapon === 7 || weapon === 8) impulse(p, at, origin, weapon === 7 ? .65 : 1.2)
    return proj
  }

  if (lagCtx) lagCtx.hasHitPos = false
  let q = null
  let crit = false
  if (scoped) {
    const hit = traceSniper(state, p, reach, lagCtx, fireAim)
    q = hit?.target ?? null
    crit = Boolean(hit?.crit)
  } else {
    q = trace(state, p, reach, lagCtx, fireAim)
  }
  let at = q
    ? (lagCtx?.hasHitPos ? { x: lagCtx.hitX, y: lagCtx.hitY, z: lagCtx.hitZ } : aimPoint(state, p, q))
    : impactAlong(origin, dir, reach, state.damageChunks, state.airspace)
  const stop=contact(state, impacts, p, weapon, origin, at, 1, 1, !!q)
  if (stop) { at=stop; q=null; crit=false }
  const s = sniperStateOf(p, true)
  const chargeLevel = scoped ? Math.max(0, Math.min(1, s.charge || 0)) : 0
  const power = scoped
    ? sniperDamage(chargeLevel, crit)
    : (p.target < 0 ? spec.power : spec.lockPower)
  const hand = weapon === 2 ? g.hand : weapon >= 9 ? weapon - 8 : 0
  if (weapon === 2) g.hand = 3 - g.hand
  if (scoped) {
    s.charge = 0
    s.revealUntil = state.time + SNIPER_REVEAL_DURATION
  }
  // Hitscan shots (Weapon 5 scoped/unscoped) can also destroy enemy DRAGOON pods along the beam.
  damagePodsAlongSegment(state, p, origin, at, power, undefined, 0, false)
  // Encode scoped sniper shots with hand: 3 so legacy binary wire formats
  // (SGF3/SGF4) transmit the scoped flag to all remote observers without breaking protocol.
  const shotData = scoped
    ? { weapon, hand: 3, scoped: true, charge: Math.round(chargeLevel * 100), crit }
    : (hand ? { weapon, hand } : { weapon })
  emit(state, 'shot', p, q, at, shotData)
  if (q) strikes.push({ p, q, power, weapon, origin, push: weapon === 7 ? 5 : 0, crit, scoped })
  if (weapon === 8) {
    // Splash around the contact point. Require a clear path to the
    // shooter and impact, so the blast cannot cut through a corner.
    const near = { x: at.x + (origin.x - at.x) * .001, y: at.y + (origin.y - at.y) * .001,
      z: at.z + (origin.z - at.z) * .001 }
    for (const other of state.players) {
      if (other === q || other.team === p.team || !other.hp || other.invuln) continue
      let to
      if (lagCtx) {
        if (!resolveTargetForHit(lagCtx, other, lagCtx.targetScratch)) continue
        to = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
      } else {
        to = center(other)
      }
      const d = range(at, to)
      if (d >= 7 || blocked(origin, to, 0, state.damageChunks, state.airspace) || blocked(near, to, 0, state.damageChunks, state.airspace)) continue
      if (bodyBetween(state,origin,to)) continue
      strikes.push({ p, q: other, weapon, origin, power: Math.ceil(power * .7 * (1 - d / 7)) })
    }
  }
  if (weapon === 7 || weapon === 8) impulse(p, at, origin, weapon === 7 ? .65 : 1.2)
}

function startUlt(state, p, g) {
  p.sp = 0
  p.invuln = 0
  if (g.pending?.weapon === 1) g.pending = null
  g.ultActive = true
  g.ultElapsed = 0
  g.ultNextWave = 0
  p.ultWindup = ULT_WINDUP_DURATION
  p.ultWavesLeft = 3
  touchCombat(p, state.time)
  emit(state, 'ultCharge', p, null, center(p), { weapon: 4, combo: 0 })
}

function fireUltWave(state, p, waveIndex, strikes, impacts, lagCtx) {
  const targets = sector(state, p, ULT_RANGE, ULT_CONE_COS, lagCtx)
  if (targets.length > 12) targets.length = 12
  if (!targets.length) {
    const at = impact(p, ULT_RANGE, state.damageChunks, state.airspace)
    const end = contact(state, impacts, p, 4, center(p), at)
    emit(state, 'burst', p, null, end ?? at, { weapon: 4, combo: waveIndex, hand: 0 })
    return
  }
  for (let i = 0; i < targets.length; i++) {
    const q = targets[i]
    const origin = center(p)
    let at
    if (lagCtx) {
      if (!resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) continue
      at = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
    } else {
      at = center(q)
    }
    const stop = contact(state, impacts, p, 4, origin, at, 1, 1, true)
    emit(state, 'burst', p, stop ? null : q, stop ?? at, { weapon: 4, combo: waveIndex, hand: i % 13 })
    if (!stop) strikes.push({ p, q, power: ULT_WAVE_DAMAGE, origin, weapon: 4, combo: waveIndex })
  }
}

export function prepareWeapon(state, p, input, dt, strikes, impacts = []) {
  const g = p[gun]
  p.skill = Math.max(0, p.skill - dt)
  if (g.salvo && g.salvo.time <= state.time + 1e-8) {
    for (const hit of g.salvo.hits) {
      const { q, origin, weapon } = hit
      if (q && (q !== state.players[q.id] || !q.hp)) continue
      if (!q) contact(state, impacts, p, weapon, origin, hit.at)
      else if (blocked(origin, center(q), 0, state.damageChunks, state.airspace)) {
        contact(state, impacts, p, weapon, origin, center(q), hit.power / arsenal[weapon].power)
      } else if (!contact(state,impacts,p,weapon,origin,center(q),hit.power/arsenal[weapon].power,1,true)) {
        strikes.push(hit)
      }
    }
    g.salvo = null
  }
  const s = sniperStateOf(p, true)
  if (!p.hp) {
    s.scoping = false
    s.charge = 0
    g.ultActive = false
    g.ultElapsed = 0
    g.ultNextWave = 0
    p.ultWindup = 0
    p.ultWavesLeft = 0
    p.overdrive = 0
    p.dragoonSwarmLeft = 0
    p.dragoonSwarmCd = 0
    return
  }
  // Detect direct external `p.ammo` overrides (e.g. unit tests) BEFORE posture switches weapon.
  const externalAmmo = Number.isFinite(p.ammo) && p.ammo !== g.lastSyncedAmmo ? p.ammo : null
  p.shield = Math.max(0, p.shield - dt)
  p.invuln = Math.max(0, p.invuln - dt)
  p.overdrive = Math.max(0, (p.overdrive ?? 0) - dt)
  g.heavySlashCd = Math.max(0, (g.heavySlashCd ?? 0) - dt)
  g.saberRecovery = Math.max(0, (g.saberRecovery ?? 0) - dt)
  g.globalCd = Math.max(0, (g.globalCd ?? 0) - dt)
  for (let w = 1; w <= 10; w++) {
    if (g.weaponCd[w] > 0) g.weaponCd[w] = Math.max(0, g.weaponCd[w] - dt)
  }
  // PvP uses normal Ult SP charge (1.0/s passive), decoupled from sightseeing flight (15/s).
  charge(p, dt * (state.flight && !state.pvp ? 15 : 1.0))
  g.chain -= dt

  p.yaw = input.yaw ?? p.yaw
  p.pitch = input.pitch ?? p.pitch
  const boostEdge = !!input.boost && !g.lastBoost
  g.lastBoost = !!input.boost
  // Dual Blades combo-cancel via Shift dash.
  if (boostEdge && (g.pending?.weapon === 1 || g.selected === 1)) {
    if (g.pending?.weapon === 1) g.pending = null
    if (g.selected === 1) {
      g.saberRecovery = 0
      g.globalCd = 0
    }
  }
  const trigger = posture(state, p, input, g)
  // Dedicated dragoonMode bit never collides with w2 twinSalvoMode.
  if (input.dragoonMode === 0 || input.dragoonMode === 1) p.dragoonMode = input.dragoonMode

  // Apply external test `p.ammo` mutation to the active weapon's slot.
  const activeSlot = ammoSlotOf(p.weapon)
  const activeMax = maxAmmoFor(activeSlot)
  if (externalAmmo !== null && activeMax > 0) {
    const clamped = Math.max(0, Math.min(activeMax, Math.floor(externalAmmo)))
    p.weaponAmmo[activeSlot] = clamped
    if (clamped >= activeMax) {
      g.reloadTimer[activeSlot] = 0
      g.reloadDelayLeft[activeSlot] = 0
      p.weaponReloadFrac[activeSlot] = 0
      g.weaponOverheatUntil[activeSlot] = 0
    }
  }

  // Independent DRAGOON Swarm active timer & 10.0s total cooldown lockout.
  if ((p.dragoonSwarmCd ?? 0) > 0) {
    const prevCd = p.dragoonSwarmCd
    p.dragoonSwarmCd = Math.max(0, prevCd - dt)
    p.dragoonSwarmLeft = Math.max(0, (p.dragoonSwarmLeft ?? 0) - dt)
    if (p.dragoonSwarmLeft > 0 && prevCd < DRAGOON_SWARM_CD_SEC - 0.1 && countOwnerSwarmPods(state, p.id) === 0) {
      p.dragoonSwarmLeft = 0
    }
    if (p.dragoonSwarmCd <= 1e-8) {
      p.dragoonSwarmCd = 0
      p.dragoonSwarmLeft = 0
      p.weaponAmmo[6] = arsenal[6].maxAmmo
      g.weaponCd[6] = 0
      g.reloadTimer[6] = 0
      g.reloadDelayLeft[6] = 0
      p.weaponReloadFrac[6] = 0
    } else {
      // Keep w6 EMPTY throughout deployed flight + post-return cooldown.
      p.weaponAmmo[6] = 0
      g.reloadTimer[6] = 0
      g.reloadDelayLeft[6] = 0
      p.weaponReloadFrac[6] = 0
    }
  }

  // Independent per-weapon passive ammo reload (continues even while stowed or on inactive bank!).
  const rate = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  for (let i = 0; i < AMMO_SLOTS.length; i++) {
    const w = AMMO_SLOTS[i]
    if (w === 6 && (p.dragoonSwarmCd ?? 0) > 0) continue
    const spec = arsenal[w]
    if (g.weaponOverheatUntil[w] > 0 && state.time >= g.weaponOverheatUntil[w]) {
      g.weaponOverheatUntil[w] = 0
      const floor = Math.min(spec.maxAmmo, Math.max(2, Math.ceil(spec.maxAmmo * 0.42)))
      if (p.weaponAmmo[w] < floor) {
        p.weaponAmmo[w] = floor
        g.reloadTimer[w] = 0
        g.reloadDelayLeft[w] = 0
        p.weaponReloadFrac[w] = 0
        if (w === 2) {
          p.weaponAmmo[9] = p.weaponAmmo[10] = floor
          p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = 0
        }
      }
    }
    if (g.weaponOverheatUntil[w] > state.time) {
      p.weaponReloadFrac[w] = Math.max(0, Math.min(1, 1 - (g.weaponOverheatUntil[w] - state.time) / WEAPON_OVERHEAT_DURATION))
      if (w === 2) p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = p.weaponReloadFrac[w]
      continue
    }
    if (p.weaponAmmo[w] < spec.maxAmmo) {
      if (g.reloadDelayLeft[w] > 1e-8) {
        g.reloadDelayLeft[w] = Math.max(0, g.reloadDelayLeft[w] - dt)
        p.weaponReloadFrac[w] = 0
      } else {
        g.reloadTimer[w] += dt * rate
        while (g.reloadTimer[w] >= spec.reloadSec - 1e-8 && p.weaponAmmo[w] < spec.maxAmmo) {
          p.weaponAmmo[w]++
          g.reloadTimer[w] = Math.max(0, g.reloadTimer[w] - spec.reloadSec)
        }
        p.weaponReloadFrac[w] = p.weaponAmmo[w] < spec.maxAmmo
          ? Math.min(1, g.reloadTimer[w] / spec.reloadSec)
          : 0
      }
    } else {
      g.reloadTimer[w] = 0
      g.reloadDelayLeft[w] = 0
      p.weaponReloadFrac[w] = 0
    }
  }

  syncPublicWeaponSlots(p, g, state.time)

  const slotCd = p.weapon === 1
    ? g.saberRecovery
    : p.weapon === 6
      ? Math.max(g.weaponCd[6], p.dragoonSwarmCd ?? 0)
      : (g.weaponCd[p.weapon] ?? 0)
  g.cooldown = Math.max(g.globalCd, slotCd)

  const fireEdge = trigger && !g.lastFire
  g.lastFire = !!trigger
  g.fireBuffer = Math.max(0, (g.fireBuffer || 0) - dt)
  if (p.stow || p.guard === 3 || g.selected !== g.fireBufferWeapon) {
    g.fireBuffer = 0
  }
  if (!p.stow && p.guard !== 3 && fireEdge && g.cooldown > 1e-8 && g.cooldown <= 0.10) {
    g.fireBuffer = 0.10
    g.fireBufferWeapon = g.selected
  }
  const wantsFire = trigger || (g.fireBuffer > 0 && !p.stow && p.guard !== 3 && g.selected === g.fireBufferWeapon)
  const scoping = isSniperActive(p, input)
  s.scoping = scoping
  if (scoping) {
    s.lastScopedAt = state.time
    if (g.weaponCd[SNIPER_WEAPON] <= 0.25) {
      s.charge = Math.min(1, (s.charge || 0) + dt / SNIPER_CHARGE_DURATION)
    }
  } else if (
    p.weapon !== SNIPER_WEAPON || p.stow || p.guard ||
    state.time - (s.lastScopedAt ?? -1) > 0.12
  ) {
    s.charge = 0
  }
  const notStaggered = (p.staggerUntil ?? 0) <= state.time || (p.ultWindup ?? 0) > 0
  const weaponCost = p.weapon === 2 && input.twinSalvoMode ? TWIN_SALVO_COST : arsenal[p.weapon].cost
  const slotAmmo = p.weaponAmmo[activeSlot] ?? 0
  const dragoonSwarmLocked = p.weapon === 6 && (p.dragoonSwarmCd ?? 0) > 1e-8
  const ammoReady = weaponCost === 0 || (!p.weaponOverheated && !dragoonSwarmLocked && slotAmmo >= weaponCost)
  g.ready = wantsFire && notStaggered && !dragoonSwarmLocked && g.cooldown <= 1e-8 && ammoReady &&
    (p.weapon !== 3 || !p.skill) && (p.weapon !== 4 || (p.sp >= 100 && !g.ultActive))
  if (g.ready) p.invuln = 0
}

function ping(state, p, g, pressed, fireAim) {
  if (pressed && !g.ping && state.time >= g.nextPing) {
    const target = state.players[p.target] ?? trace(state, p, Math.max(76, arsenal[p.weapon].range), null, fireAim)
    const { x, y, z } = target ? center(target)
      : state.clash ? clashSite
      : state.relay ? relayAt(state.time).zone : { x: 0, y: 0, z: 0 }
    emit(state, 'ping', p, target, { x, y, z })
    g.nextPing = state.time + 2.5
  }
  g.ping = !!pressed
}

export function updateWeapon(state, p, input, strikes, impacts = [], dt = 1 / 60) {
  const g = p[gun]
  if (!p.hp) return
  const s = sniperStateOf(p, true)
  const scoping = isSniperActive(p, input)
  s.scoping = scoping
  if (scoping) s.lastScopedAt = state.time
  // SDGO Hold-RMB auto-aim lock acquisition:
  // Explicit `p.weapon === SNIPER_WEAPON` guard ensures dashing+RMB NEVER leaks auto-lock onto w5!
  const prevTarget = p.target
  if (scoping || p.stow || p.weapon === SNIPER_WEAPON) {
    p.target = -1
  } else if (input.lock && input.autoLock !== false) {
    p.target = pickAutoLockTarget(state, p, input)
  } else {
    p.target = -1
  }
  if (prevTarget >= 0 && p.target === -1) {
    const prevQ = state.players[prevTarget]
    if (prevQ && (prevQ.evadeUntil ?? 0) > state.time) {
      emit(state, 'evade', prevQ, p.id, center(prevQ))
    }
  }
  p.lockState = lockStateFor(state, p, p.target)
  const fireAim = resolveFireAim(p, input)
  if (!state.flight) ping(state, p, g, input.ping, fireAim)

  const lagCtx = state.lagComp && !p.bot
    ? createLagQuery(
        state.lagComp,
        p.id,
        input,
        Number.isFinite(state.lagCompNowMs) ? state.lagCompNowMs : state.time * 1000
      )
    : null

  // Instant-cast Role Skill (F/G) without overwriting equipped weapon!
  if (input.castSkill && !p.skill && (p.staggerUntil ?? 0) <= state.time) {
    if (g.pending?.weapon === 1) g.pending = null
    skill(state, p)
    if (p.role === 0) touchCombat(p, state.time)
  }

  // Instant-cast HiMAT Full Burst Ultimate (Q) without overwriting equipped weapon!
  if (input.castUlt && p.sp >= 100 && !g.ultActive) {
    startUlt(state, p, g)
  }

  // Progress active HiMAT Full Burst 0.40s windup & 3-wave barrage (0.40s / 0.58s / 0.76s).
  if (g.ultActive) {
    g.ultElapsed += dt
    p.ultWindup = Math.max(0, ULT_WINDUP_DURATION - g.ultElapsed)
    while (g.ultNextWave < ULT_WAVE_TIMES.length && g.ultElapsed >= ULT_WAVE_TIMES[g.ultNextWave] - 1e-8) {
      const waveIdx = g.ultNextWave++
      p.ultWavesLeft = ULT_WAVE_TIMES.length - g.ultNextWave
      fireUltWave(state, p, waveIdx, strikes, impacts, lagCtx)
    }
    if (g.ultNextWave >= ULT_WAVE_TIMES.length) {
      g.ultActive = false
      p.ultWindup = 0
      p.ultWavesLeft = 0
    }
  }

  const weapon = p.weapon, spec = arsenal[weapon]
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1

  // Quick-scope grace (120ms): if the pilot just released RMB on the same/previous
  // frame as clicking LMB, keep the instant 0ms scoped discharge instead of falling
  // back into the hip-fire projectile path.
  const scopedShot = weapon === SNIPER_WEAPON && !p.stow && !p.guard &&
    (scoping || (state.time - (s.lastScopedAt ?? -1) <= 0.12 && state.time >= (s.lastScopedAt ?? -1)))
  if (!g.pending) {
    if (!g.ready) {
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
    // Legacy weapon: 4 triggers the same 0.40s super-armor windup + 3-wave HiMAT Full Burst.
    if (weapon === 4) {
      startUlt(state, p, g)
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
    // Dual Blades (w1): Dash / Boost + LMB executes Dash Heavy Slash gap-closer (95 dmg, guard pierce).
    if (weapon === 1 && (p.dashing || input.boost) && g.heavySlashCd <= 1e-8) {
      p.invuln = 0
      g.fireBuffer = 0
      touchCombat(p, state.time)
      saber(state, p, g, strikes, spec, 4, impacts, lagCtx, fireAim)
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
    // Twin Rifles (w2): re-tap 2 toggles Twin Salvo mode; LMB fires 2 converged beams (cost 2, 62 dmg).
    if (weapon === 2 && input.twinSalvoMode) {
      p.invuln = 0
      g.fireBuffer = 0
      twinSalvo(state, p, g, spec, input, fireAim)
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
    // DRAGOON Swarm Mode 1: verify a valid target exists BEFORE committing prime windup!
    // If no target in 64u+LOS, emit dryFire immediately, preserve ammo, and never fall back to Follow Fire.
    if (weapon === 6 && p.dragoonMode === 1 && !findSwarmTarget(state, p, spec, lagCtx, fireAim)) {
      g.fireBuffer = 0
      emit(state, 'dryFire', p, null, center(p), { weapon: 6, combo: 1 })
      g.weaponCd[6] = 0.25 / rateMult
      g.globalCd = GLOBAL_CADENCE_CD / rateMult
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
    // Scoped Weapon 5 fires instant hitscan on LMB pull (already charged in optic).
    if (spec.windup && !scopedShot) {
      const combo = weapon === 1 ? (g.chain > 0 ? g.combo % 3 + 1 : 1) : 0
      g.pending = { weapon, combo, time: state.time + spec.windup }
      if (weapon !== 3 || p.role === 0) touchCombat(p, state.time)
      emit(state, 'prime', p, state.players[p.target], center(p), { weapon, combo })
      syncPublicWeaponSlots(p, g, state.time)
      return
    }
  } else if (g.pending.time > state.time + 1e-8) {
    syncPublicWeaponSlots(p, g, state.time)
    return
  }
  // A tap commits to a single attack. Aim continues to update until the
  // discharge tick. Guarding or stowing can cancel it before ammo is spent.
  const combo = g.pending?.combo
  g.pending = null
  g.fireBuffer = 0
  if (weapon === 6) {
    salvo(state, p, g, spec, lagCtx, fireAim, rateMult, false)
    syncPublicWeaponSlots(p, g, state.time)
    return
  }
  if (weapon === 1) {
    touchCombat(p, state.time)
    saber(state, p, g, strikes, spec, combo, impacts, lagCtx, fireAim)
    syncPublicWeaponSlots(p, g, state.time)
    return
  }
  if (weapon === 3) {
    g.weaponCd[3] = spec.recovery / rateMult
    g.globalCd = GLOBAL_CADENCE_CD / rateMult
    if (p.role === 0) touchCombat(p, state.time)
    skill(state, p)
    syncPublicWeaponSlots(p, g, state.time)
    return
  }
  g.weaponCd[weapon] = (scopedShot ? SNIPER_SCOPED_RECOVERY : spec.recovery) / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  spendSlotAmmo(state, p, g, weapon, spec.cost, true)
  touchCombat(p, state.time)
  guns(state, p, g, strikes, spec, impacts, scopedShot, lagCtx, !!input.aimAssist, fireAim)
  syncPublicWeaponSlots(p, g, state.time)
}

function eliminate(state, p, q, weapon, combo) {
  const wasAce = !!q.ace || (q.streak ?? 0) >= 3
  q.deaths++
  q.streak = 0
  q.ace = false
  p.kills++
  p.streak = (p.streak ?? 0) + 1
  if (p.streak >= 3) p.ace = true
  clearOwnerEntities(state, q.id)
  // Team totals outlive any pilot replacing a seat during a round.
  if (state.clash) state.score[p.team]++
  q.respawn = respawnDelay
  q.shield = 0
  q.guard = 0
  q.autoHealing = false
  q.dashing = false
  q.overdrive = 0
  q.ultWindup = 0
  q.ultWavesLeft = 0
  q.dragoonSwarmLeft = 0
  q.dragoonSwarmCd = 0
  if (q[gun]) {
    q[gun].ultActive = false
    q[gun].ultElapsed = 0
    q[gun].ultNextWave = 0
  }
  q.vx = q.vy = q.vz = 0
  q.target = -1
  q.lockState = 'none'
  for (const [id, record] of q[gun].contributors) {
    const pilot = state.players[id]
    if (pilot === p || pilot[identity] !== record.key || state.time - record.time > 7) continue
    pilot.assists++
    charge(pilot, 4)
  }
  // Emit 'kill' directly after 'hit' to preserve events[i-1] debrief contracts.
  emit(state, 'kill', p, q, center(q), { weapon, combo })
  // Kill Siphon: +25% Boost, +25% Shield HP (if unbroken), +15% Hull HP.
  if (p.hp > 0) {
    p.boost = Math.min(100, (p.boost ?? 0) + 25)
    if ((p.shieldCooldownUntil ?? 0) <= state.time && (p.shieldHp ?? 0) > 0) {
      p.shieldHp = Math.min(p.maxShieldHp ?? 180, p.shieldHp + (p.maxShieldHp ?? 180) * 0.25)
    }
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15)
    emit(state, 'siphon', p, q, center(p), { weapon })
  }
  // Ace Bounty (PvP): eliminating a 3+ streak pilot awards 2x score + full Shield & Boost refill.
  if (wasAce) {
    p.bountyScore = (p.bountyScore ?? 0) + 2
    if (p.hp > 0) {
      p.boost = 100
      p.boostOverheatUntil = 0
      p.boostOverheat = 0
      p.boostOverheated = false
      p.shieldHp = p.maxShieldHp ?? 180
      p.shieldCooldownUntil = 0
      p.shieldCooldown = 0
      p.shieldBroken = false
    }
    emit(state, 'bounty', p, q, center(q), { amount: 2, weapon })
  }
}

// Resolve damage after every pilot has fired. A lethal exchange in the
// same tick is a fair trade: apply all damage before Kill Siphon / Ace Bounty
// so lower-numbered seats never survive a simultaneous trade via siphon heal.
export function resolveHits(state, strikes) {
  const eliminations = []
  const deferredHitEmits = []
  for (const { p, q, power, weapon, origin, push, combo = 0, crit = false, scoped = false, nonFatal = false } of strikes) {
    if (!q.hp || q.invuln || (state.shared && !state.pvp) || ((state.shared || state.clash) && p.team === q.team)) continue
    const backCrit = isBackAttack(q, origin)
    const backMult = backCrit ? (weapon === 1 ? 1.45 : 1.35) : 1
    const adjustedPower = power * backMult
    const { scale, blocked, justGuard, shieldBroken } = mitigate(state, q, q[gun], adjustedPower, origin, weapon, { scoped, crit })
    if (shieldBroken) {
      emit(state, 'shieldBreak', q, p, center(q), { weapon })
    }
    if (justGuard) {
      emit(state, 'justGuard', q, p, center(q), { weapon })
      emit(state, 'hit', p, q, center(q), { amount: 0, weapon, combo, blocked: 2, justGuard: true })
      continue
    }
    let rawAmount = Math.max(1, Math.round(adjustedPower * scale))
    if (nonFatal && rawAmount >= q.hp) rawAmount = Math.max(0, q.hp - 1)
    const amount = Math.min(q.hp, rawAmount)
    p.damage += amount
    q.hp -= amount
    touchCombat(p, state.time)
    touchCombat(q, state.time)
    if (weapon !== 4) charge(p, amount * .052)
    charge(q, amount * .018)
    q[gun].contributors.set(p.id, { key: p[identity], time: state.time })
    const isCrit = (crit || backCrit) && blocked !== 1 && blocked !== 2 && blocked !== 3
    const evData = { amount, weapon, combo, blocked }
    if (isCrit) evData.crit = true
    if (backCrit && blocked !== 2) evData.backCrit = true
    const hitAt = center(q)
    if (!q.hp) {
      eliminations.push({ p, q, weapon, combo, hitAt, evData })
    } else {
      deferredHitEmits.push({ p, q, hitAt, evData, stagger: weapon === 7 && blocked !== 2 && !((q.ultWindup ?? 0) > 0), weapon })
      if (push) impulse(q, origin, hitAt, push * scale, weapon === 1 && !blocked)
    }
  }
  for (const h of deferredHitEmits) {
    emit(state, 'hit', h.p, h.q, h.hitAt, h.evData)
    if (h.stagger) {
      h.q.staggerUntil = Math.max(h.q.staggerUntil ?? 0, state.time + RAIL_STAGGER_DURATION)
      h.q.stagger = Math.max(0, h.q.staggerUntil - state.time)
      emit(state, 'stagger', h.p, h.q, h.hitAt, { weapon: h.weapon })
    }
  }
  for (const { p, q, weapon, combo, hitAt, evData } of eliminations) {
    emit(state, 'hit', p, q, hitAt, evData)
    eliminate(state, p, q, weapon, combo)
  }
  for (const p of state.players) {
    const v = p[gun].impulse
    if (!v) continue
    p[gun].impulse = null
    if (!p.hp) continue
    displace(p, v.x, v.z, v.y, state.damageChunks, state.airspace)
    if (v.launch) p.vy = 8
  }
}

export function stepAutoHeal(state, dt) {
  const now = state.time
  for (const p of state.players) {
    const g = p[gun]
    if (!g) continue
    if (p.vacant || p.hp <= 0) {
      p.autoHealing = false
      g.outOfCombatSec = 0
      g.healDelayRemaining = autoHealDelay
      continue
    }
    const outSec = Math.max(0, now - g.lastCombatAt)
    g.outOfCombatSec = outSec
    g.healDelayRemaining = Math.max(0, autoHealDelay - outSec)
    if (p.hp < p.maxHp && outSec >= autoHealDelay - 1e-8) {
      const nextHp = p.hp + p.maxHp * autoHealRate * dt
      if (nextHp >= p.maxHp - 1e-6) {
        p.hp = p.maxHp
        p.autoHealing = false
      } else {
        p.hp = nextHp
        p.autoHealing = true
      }
    } else {
      p.autoHealing = false
    }
  }
}
