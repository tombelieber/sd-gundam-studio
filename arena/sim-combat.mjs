import { arsenal } from './arsenal.mjs'
import { clashSite } from './clash-site.mjs'
import { createLagQuery, resolveTargetForHit } from './lag-comp.mjs'
import { blocked } from './map.mjs'
import { relayAt } from './relay.mjs'
import { aimConvergeDir, aimPoint, center, face, impact, impactAlong, lockStateFor, pickAutoLockTarget, pickTarget, range, sector, trace, traceSniper } from './sim-aim.mjs'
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
  PROJECTILE_SPEEDS,
  PROJECTILE_WEAPONS,
  clearOwnerEntities,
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

export const respawnDelay = 3.5
export const cooldowns = [10, 10, 8]
export const autoHealDelay = 10
export const autoHealRate = 0.06
const gun = Symbol('weapons')
const identity = Symbol('identity')
const charge = (p, amount) => { p.sp = Math.min(100, p.sp + amount) }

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
  const s = sniperStateOf(p, true)
  s.scoping = false
  s.charge = 0
  s.revealUntil = 0
  s.lastScopedAt = -1
  p[identity] ??= Symbol()
  p[gun] = {
    selected: p.weapon, hand: 1, cooldown: 0, combo: 0, chain: 0, reload: 0,
    pending: null, salvo: null, brokenUntil: 0, guardRaisedAt: -100,
    weaponOverheatUntil: 0, ping: false, nextPing: 0,
    heavySlashCd: 0, ultActive: false, ultElapsed: 0, ultNextWave: 0,
    lastBoost: false,
    fireBuffer: 0, fireBufferWeapon: p.weapon, lastFire: false,
    lastCombatAt: now, outOfCombatSec: 0, healDelayRemaining: autoHealDelay,
    contributors: new Map()
  }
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

function salvo(state, p, g, spec, lagCtx, forceSwarm = false) {
  const mode = forceSwarm || p.dragoonMode === 1 ? 1 : 0
  if (mode === 1) {
    // Mode 2 — Lock-On Swarm 8x: tag crosshair enemy inside 64u without snapping camera.
    const locked = state.players[p.target]
    const target = (locked && !locked.vacant && locked.team !== p.team && locked.hp > 0 && !locked.invuln &&
      range(p, locked) <= spec.range && !blocked(center(p), center(locked), 0, state.damageChunks, state.airspace))
      ? locked
      : sector(state, p, spec.range, .68, lagCtx)[0]
    if (target) {
      spawnDragoonSwarm(state, p, target)
      return true
    }
    if (forceSwarm) return false
  }
  // Mode 1 — Follow Fire: all 8 pods flank owner & emit straight volumetric beams along aim line.
  const targets = sector(state, p, spec.range, .68, lagCtx)
  targets.length = Math.min(8, targets.length)
  spawnDragoonFollow(state, p, targets, spec)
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

function saber(state, p, g, strikes, spec, combo, impacts, lagCtx) {
  const isHeavy = combo === 4
  const q = sector(state, p, spec.range, isHeavy ? .45 : .38, lagCtx)[0]
  g.combo = isHeavy ? 0 : combo
  g.chain = isHeavy ? 0 : .75
  if (combo === 3) g.cooldown = .62 / ((p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1)
  if (isHeavy) g.heavySlashCd = HEAVY_SLASH_COOLDOWN / ((p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1)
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
    const cp = Math.cos(p.pitch || 0)
    const dist = 7
    displace(p, Math.sin(p.yaw || 0) * cp * dist, -Math.cos(p.yaw || 0) * cp * dist, Math.sin(p.pitch || 0) * dist, state.damageChunks, state.airspace)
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

function twinSalvo(state, p, g, spec, input) {
  const origin = center(p)
  const cp = Math.cos(p.pitch || 0)
  const yaw = p.yaw || 0
  const lockedQ = p.target >= 0 && p.lockState === 'red' && (input?.autoLock || input?.lock) ? state.players[p.target] : null
  const converged = lockedQ && !lockedQ.vacant && lockedQ.hp > 0 && lockedQ.team !== p.team
    ? aimConvergeDir(state, p, lockedQ, PROJECTILE_SPEEDS[2] ?? 200)
    : null
  const dir = converged ?? {
    x: Math.sin(yaw) * cp,
    y: Math.sin(p.pitch || 0),
    z: -Math.cos(yaw) * cp
  }
  const rx = Math.cos(yaw) * 0.55
  const rz = Math.sin(yaw) * 0.55
  const perPower = TWIN_SALVO_DAMAGE / 2
  const at = impactAlong(origin, dir, spec.range, state.damageChunks, state.airspace)
  for (const [hand, sign] of [[1, -1], [2, 1]]) {
    const muzzle = { x: origin.x + rx * sign, y: origin.y, z: origin.z + rz * sign }
    spawnProjectile(state, p, 2, dir, {
      origin: muzzle,
      hand,
      power: perPower,
      push: 0,
      maxDist: spec.range,
      target: -1,
      tracking: false,
      aimAssist: !!input?.aimAssist || Boolean(converged)
    })
    emit(state, 'shot', p, converged ? lockedQ : null, at, { weapon: 2, hand })
  }
  p.ammo = Math.max(0, p.ammo - TWIN_SALVO_COST)
  if (p.ammo <= 0) {
    g.weaponOverheatUntil = state.time + WEAPON_OVERHEAT_DURATION
    p.weaponOverheat = WEAPON_OVERHEAT_DURATION
    p.weaponOverheated = true
    emit(state, 'overheat', p, null, origin, { weapon: 2, combo: 1 })
  }
  g.cooldown = TWIN_SALVO_RECOVERY / ((p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1)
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

function guns(state, p, g, strikes, spec, impacts, scoped = false, lagCtx = null, aimAssist = false, useAutoLock = false) {
  const weapon = p.weapon
  const origin = center(p)
  const reach = scoped ? SNIPER_SCOPED_RANGE : spec.range

  // v1.20/v1.26: High-speed visible 3D projectiles for Weapons 2, 5 (hip-fire), 7, 8, 9, 10.
  // HARD INVARIANT: Scoped Weapon 5 NEVER enters this branch (stays 0ms instant hitscan)!
  if (!scoped && PROJECTILE_WEAPONS.has(weapon)) {
    const hand = weapon === 2 ? g.hand : weapon >= 9 ? weapon - 8 : 0
    if (weapon === 2) g.hand = 3 - g.hand
    const lockedQ = p.target >= 0 && p.lockState === 'red' && useAutoLock ? state.players[p.target] : null
    const converged = lockedQ && !lockedQ.vacant && lockedQ.hp > 0 && lockedQ.team !== p.team
      ? aimConvergeDir(state, p, lockedQ, PROJECTILE_SPEEDS[weapon] ?? 200)
      : null
    const cp = Math.cos(p.pitch || 0)
    const dir = converged ?? {
      x: Math.sin(p.yaw || 0) * cp,
      y: Math.sin(p.pitch || 0),
      z: -Math.cos(p.yaw || 0) * cp
    }
    const power = spec.power
    const proj = spawnProjectile(state, p, weapon, dir, {
      origin,
      hand,
      power,
      push: weapon === 7 ? 5 : 0,
      maxDist: reach,
      target: -1,
      tracking: false,
      aimAssist: aimAssist || Boolean(converged)
    })
    const at = impactAlong(origin, dir, reach, state.damageChunks, state.airspace)
    emit(state, 'shot', p, converged ? lockedQ : null, at, hand ? { weapon, hand } : { weapon })
    if (weapon === 7 || weapon === 8) impulse(p, at, origin, weapon === 7 ? .65 : 1.2)
    return proj
  }

  if (lagCtx) lagCtx.hasHitPos = false
  let q = null
  let crit = false
  if (scoped) {
    const hit = traceSniper(state, p, reach, lagCtx)
    q = hit?.target ?? null
    crit = Boolean(hit?.crit)
  } else {
    q = trace(state, p, reach, lagCtx)
  }
  let at = q
    ? (lagCtx?.hasHitPos ? { x: lagCtx.hitX, y: lagCtx.hitY, z: lagCtx.hitZ } : aimPoint(state, p, q))
    : impact(p, reach, state.damageChunks, state.airspace)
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
    return
  }
  p.shield = Math.max(0, p.shield - dt)
  p.invuln = Math.max(0, p.invuln - dt)
  p.overdrive = Math.max(0, (p.overdrive ?? 0) - dt)
  g.heavySlashCd = Math.max(0, (g.heavySlashCd ?? 0) - dt)
  // PvP uses normal Ult SP charge (1.0/s passive), decoupled from sightseeing flight (15/s).
  charge(p, dt * (state.flight && !state.pvp ? 15 : 1.0))
  g.cooldown -= dt
  g.chain -= dt
  if (p.ammo < 12) {
    const rate = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
    g.reload += dt * rate
    if (g.reload >= .5 - 1e-8) {
      p.ammo++
      g.reload -= .5
    }
  }
  p.weaponOverheat = Math.max(0, (g.weaponOverheatUntil ?? 0) - state.time)
  p.weaponOverheated = p.weaponOverheat > 0
  p.yaw = input.yaw ?? p.yaw
  p.pitch = input.pitch ?? p.pitch
  const boostEdge = !!input.boost && !g.lastBoost
  g.lastBoost = !!input.boost
  // Dual Blades combo-cancel via Shift dash.
  if (boostEdge && (g.pending?.weapon === 1 || g.selected === 1)) {
    if (g.pending?.weapon === 1) g.pending = null
    if (g.selected === 1 && g.cooldown > 0) g.cooldown = 0
  }
  const trigger = posture(state, p, input, g)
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
    if (g.cooldown <= 0.25) {
      s.charge = Math.min(1, (s.charge || 0) + dt / SNIPER_CHARGE_DURATION)
    }
  } else if (
    p.weapon !== SNIPER_WEAPON || p.stow || p.guard ||
    state.time - (s.lastScopedAt ?? -1) > 0.12
  ) {
    s.charge = 0
  }
  const notStaggered = (p.staggerUntil ?? 0) <= state.time || (p.ultWindup ?? 0) > 0
  const weaponCost = arsenal[p.weapon].cost
  const ammoReady = weaponCost === 0 || (!p.weaponOverheated && p.ammo >= weaponCost)
  g.ready = wantsFire && notStaggered && g.cooldown <= 1e-8 && ammoReady &&
    (p.weapon !== 3 || !p.skill) && (p.weapon !== 4 || (p.sp >= 100 && !g.ultActive))
  if (g.ready) p.invuln = 0
}

function ping(state, p, g, pressed) {
  if (pressed && !g.ping && state.time >= g.nextPing) {
    const target = state.players[p.target] ?? trace(state, p, Math.max(76, arsenal[p.weapon].range))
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
  // SDGO-style assistive forward-cone auto-lock (default ON via input.autoLock, toggleable with L).
  // Explicit RMB still handles w5 scope / w6 Swarm / non-scope pickTarget; ZERO 360° camera snap.
  const prevTarget = p.target
  if (scoping || p.stow) {
    p.target = -1
  } else if (input.lock) {
    p.target = pickTarget(state, p, input)
  } else if (input.autoLock) {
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
  if (!state.flight) ping(state, p, g, input.ping)

  const lagCtx = state.lagComp && !p.bot
    ? createLagQuery(
        state.lagComp,
        p.id,
        input,
        Number.isFinite(state.lagCompNowMs) ? state.lagCompNowMs : state.time * 1000
      )
    : null

  // Instant-cast Role Skill (G) without overwriting equipped weapon!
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
  const notStaggered = (p.staggerUntil ?? 0) <= state.time || (p.ultWindup ?? 0) > 0

  // Dual RMB / ALT secondary weapon modes (w1 Dash Heavy Slash, w2 Twin Salvo, w6 Swarm 8x).
  if (input.lock && !p.stow && !p.guard && notStaggered && !g.pending) {
    if (weapon === 1 && g.heavySlashCd <= 1e-8 && g.cooldown <= 1e-8) {
      p.invuln = 0
      touchCombat(p, state.time)
      saber(state, p, g, strikes, spec, 4, impacts, lagCtx)
      return
    }
    if (weapon === 2 && !p.weaponOverheated && p.ammo >= TWIN_SALVO_COST && g.cooldown <= 1e-8) {
      p.invuln = 0
      twinSalvo(state, p, g, spec, input)
      return
    }
    if (weapon === 6 && !p.weaponOverheated && p.ammo >= spec.cost && g.cooldown <= 1e-8) {
      if (salvo(state, p, g, spec, lagCtx, true)) {
        p.invuln = 0
        g.cooldown = spec.recovery / rateMult
        p.ammo = Math.max(0, p.ammo - spec.cost)
        if (p.ammo <= 0) {
          g.weaponOverheatUntil = state.time + WEAPON_OVERHEAT_DURATION
          p.weaponOverheat = WEAPON_OVERHEAT_DURATION
          p.weaponOverheated = true
          emit(state, 'overheat', p, null, center(p), { weapon: 6, combo: 1 })
        }
        touchCombat(p, state.time)
        return
      }
    }
  }

  // Quick-scope grace (120ms): if the pilot just released RMB on the same/previous
  // frame as clicking LMB, keep the instant 0ms scoped discharge instead of falling
  // back into the hip-fire projectile path.
  const scopedShot = weapon === SNIPER_WEAPON && !p.stow && !p.guard &&
    (scoping || (state.time - (s.lastScopedAt ?? -1) <= 0.12 && state.time >= (s.lastScopedAt ?? -1)))
  if (!g.pending) {
    if (!g.ready) return
    // Legacy weapon: 4 triggers the same 0.40s super-armor windup + 3-wave HiMAT Full Burst.
    if (weapon === 4) {
      startUlt(state, p, g)
      return
    }
    // Scoped Weapon 5 fires instant hitscan on LMB pull (already charged in optic).
    if (spec.windup && !scopedShot) {
      const combo = weapon === 1 ? (g.chain > 0 ? g.combo % 3 + 1 : 1) : 0
      g.pending = { weapon, combo, time: state.time + spec.windup }
      if (weapon !== 3 || p.role === 0) touchCombat(p, state.time)
      emit(state, 'prime', p, state.players[p.target], center(p), { weapon, combo })
      return
    }
  } else if (g.pending.time > state.time + 1e-8) return
  // A tap commits to a single attack. Aim continues to update until the
  // discharge tick. Guarding or stowing can cancel it before ammo is spent.
  const combo = g.pending?.combo
  g.pending = null
  g.fireBuffer = 0
  g.cooldown = (scopedShot ? SNIPER_SCOPED_RECOVERY : spec.recovery) / rateMult
  p.ammo = Math.max(0, p.ammo - spec.cost)
  if (spec.cost > 0 && p.ammo <= 0) {
    g.weaponOverheatUntil = state.time + WEAPON_OVERHEAT_DURATION
    p.weaponOverheat = WEAPON_OVERHEAT_DURATION
    p.weaponOverheated = true
    emit(state, 'overheat', p, null, center(p), { weapon, combo: 1 })
  }
  if (weapon !== 3 || p.role === 0) touchCombat(p, state.time)
  switch (weapon) {
    case 1: saber(state, p, g, strikes, spec, combo, impacts, lagCtx); break
    case 3: skill(state, p); break
    case 6: salvo(state, p, g, spec, lagCtx, false); break
    default: guns(state, p, g, strikes, spec, impacts, scopedShot, lagCtx, !!input.aimAssist, Boolean(input.autoLock || input.lock))
  }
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
