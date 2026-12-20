import { arsenal } from './arsenal.mjs'
import { clashSite } from './clash-site.mjs'
import { createLagQuery, resolveTargetForHit } from './lag-comp.mjs'
import { blocked } from './map.mjs'
import { relayAt } from './relay.mjs'
import { aimPoint, center, face, impact, pickTarget, range, sector, trace, traceSniper } from './sim-aim.mjs'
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
import { mitigate, posture } from './sim-defense.mjs'
import { displace } from './sim-flight.mjs'
import { bodyBetween, contact, surfaceContact } from './sim-structures.mjs'

export const respawnDelay = 3.5
export const cooldowns = [7, 10, 8]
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
  const s = sniperStateOf(p, true)
  s.scoping = false
  s.charge = 0
  s.revealUntil = 0
  s.lastScopedAt = -1
  p[identity] ??= Symbol()
  p[gun] = {
    selected: p.weapon, hand: 1, cooldown: 0, combo: 0, chain: 0, reload: 0,
    pending: null, salvo: null, brokenUntil: 0, ping: false, nextPing: 0,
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
  }
  p.healing += total
  charge(p, total * .053)
  emit(state, 'heal', p, p, center(p), { amount: total })
}

function salvo(state, p, g, spec, lagCtx) {
  const remote = p.weapon === 6
  const targets = sector(state, p, spec.range, remote ? .68 : .93, lagCtx)
  targets.length = Math.min(remote ? 8 : 1, targets.length)
  const origin = center(p)
  if (!targets.length) {
    const at = impact(p, spec.range, state.damageChunks, state.airspace)
    const hit=surfaceContact(state,origin,at,state.time+spec.flight)
    emit(state, 'missile', p, null, hit ? {x:hit.x,y:hit.y,z:hit.z} : at, { weapon: p.weapon })
    g.salvo = { hits: [{ p, origin, at, weapon: p.weapon }], time: state.time + spec.flight }
    return
  }
  // Divide exactly eight beams among visible targets, nearest first.
  // Retain launch position and weapon even if the pilot moves or swaps.
  const hits = targets.map((q, i) => {
    const beams = Math.floor((8 + targets.length - 1 - i) / targets.length)
    const power = remote ? spec.power * beams / 8 : spec.power
    let at
    if (lagCtx && resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) {
      at = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
    } else {
      at = center(q)
    }
    const hit=bodyBetween(state,origin,at,state.time+spec.flight)
    emit(state, 'missile', p, hit ? null : q, hit ? {x:hit.x,y:hit.y,z:hit.z} : at, { weapon: p.weapon })
    return { p, q, power, weapon: p.weapon, origin }
  })
  g.salvo = { hits, time: state.time + spec.flight }
}

function skill(state, p, g, spec, lagCtx) {
  p.skill = cooldowns[p.role]
  if (p.role === 2) pulse(state, p)
  else if (p.role === 1) {
    p.shield = 4
    emit(state, 'shield', p, p, center(p))
  } else salvo(state, p, g, spec, lagCtx)
}

function saber(state, p, g, strikes, spec, combo, impacts, lagCtx) {
  const q = sector(state, p, spec.range, .38, lagCtx)[0]
  g.combo = combo
  g.chain = .75
  if (combo === 3) g.cooldown = .62
  let targetPose = null
  if (q) {
    if (lagCtx && resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) {
      targetPose = lagCtx.targetScratch
    }
    const aimAt = targetPose ?? q
    face(p, aimAt)
    const d = range(p, aimAt)
    if (d > 2.45 && p.boost >= 5) {
      p.boost -= 5
      const scale = (d - 2.45) / d
      displace(p, (aimAt.x - p.x) * scale, (aimAt.z - p.z) * scale, (aimAt.y - p.y) * scale, state.damageChunks, state.airspace)
    }
  }
  const hitCenter = q
    ? (targetPose ? { x: targetPose.x, y: targetPose.y + targetPose.centerY, z: targetPose.z } : center(q))
    : null
  let hit = q && range(p, targetPose ?? q) <= 4.6 && !blocked(center(p), hitCenter, 0, state.damageChunks, state.airspace) ? q : null
  let at = hit ? hitCenter : impact(p, 4, state.damageChunks, state.airspace)
  const stop=contact(state, impacts, p, 1, center(p), at, 1, combo, !!hit)
  if (stop) { at=stop; hit=null }
  emit(state, 'slash', p, hit, at, { weapon: 1, combo })
  if (hit) strikes.push({
    p, q: hit, weapon: 1, origin: center(p), power: [0, spec.power, 80, 114][combo], combo,
    push: combo === 3 ? 4 : 0
  })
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

function guns(state, p, g, strikes, spec, impacts, scoped = false, lagCtx = null) {
  const weapon = p.weapon
  const origin = center(p)
  const reach = scoped ? SNIPER_SCOPED_RANGE : spec.range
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
  // Encode scoped sniper shots with hand: 3 so legacy binary wire formats
  // (SGF3/SGF4) transmit the scoped flag to all remote observers without breaking protocol.
  const shotData = scoped
    ? { weapon, hand: 3, scoped: true, charge: Math.round(chargeLevel * 100), crit }
    : (hand ? { weapon, hand } : { weapon })
  emit(state, 'shot', p, q, at, shotData)
  if (q) strikes.push({ p, q, power, weapon, origin, push: weapon === 7 ? 5 : 0, crit })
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

function burst(state, p, strikes, spec, impacts, lagCtx) {
  p.sp = 0
  const targets = sector(state, p, spec.range, .48, lagCtx)
  if (targets.length > 12) targets.length = 12
  if (!targets.length) {
    const at = impact(p, spec.range, state.damageChunks, state.airspace)
    const end = contact(state, impacts, p, 4, center(p), at)
    emit(state, 'burst', p, null, end ?? at, { weapon: 4 })
  }
  for (const q of targets) {
    const origin=center(p)
    let at
    if (lagCtx) {
      if (!resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) continue
      at = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
    } else {
      at = center(q)
    }
    const stop=contact(state,impacts,p,4,origin,at,1,1,true)
    emit(state, 'burst', p, stop ? null : q, stop ?? at, { weapon: 4 })
    if (!stop) strikes.push({ p, q, power: spec.power, origin, weapon: 4 })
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
    return
  }
  p.shield = Math.max(0, p.shield - dt)
  p.invuln = Math.max(0, p.invuln - dt)
  charge(p, dt * (state.flight ? 15 : .9))
  g.cooldown -= dt
  g.chain -= dt
  if (p.ammo < 12) {
    g.reload += dt
    if (g.reload >= .5 - 1e-8) {
      p.ammo++
      g.reload -= .5
    }
  }
  p.yaw = input.yaw ?? p.yaw
  p.pitch = input.pitch ?? p.pitch
  const trigger = posture(state, p, input, g)
  const fireEdge = trigger && !g.lastFire
  g.lastFire = !!trigger
  g.fireBuffer = Math.max(0, (g.fireBuffer || 0) - dt)
  if (p.stow || p.guard === 3 || g.selected !== g.fireBufferWeapon) {
    g.fireBuffer = 0
  } else if (fireEdge && g.cooldown > 1e-8 && g.cooldown <= 0.10) {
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
  g.ready = wantsFire && g.cooldown <= 1e-8 && p.ammo >= arsenal[p.weapon].cost &&
    (p.weapon !== 3 || !p.skill) && (p.weapon !== 4 || p.sp >= 100)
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

export function updateWeapon(state, p, input, strikes, impacts = []) {
  const g = p[gun]
  if (!p.hp) return
  const s = sniperStateOf(p, true)
  const scoping = isSniperActive(p, input)
  s.scoping = scoping
  if (scoping) s.lastScopedAt = state.time
  p.target = input.lock && !scoping ? pickTarget(state, p, input) : -1
  if (p.target >= 0) face(p, state.players[p.target])
  if (!state.flight) ping(state, p, g, input.ping)
  const weapon = p.weapon, spec = arsenal[weapon]
  // Quick-scope grace (120ms): if the pilot just released RMB on the same/previous
  // frame as clicking LMB, keep the instant 0ms scoped discharge instead of falling
  // back into the 200ms hip-fire prime windup.
  const scopedShot = weapon === SNIPER_WEAPON && !p.stow && !p.guard &&
    (scoping || (state.time - (s.lastScopedAt ?? -1) <= 0.12 && state.time >= (s.lastScopedAt ?? -1)))
  if (!g.pending) {
    if (!g.ready) return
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
  g.cooldown = scopedShot ? SNIPER_SCOPED_RECOVERY : spec.recovery
  p.ammo -= spec.cost
  if (weapon !== 3 || p.role === 0) touchCombat(p, state.time)
  const lagCtx = state.lagComp && !p.bot
    ? createLagQuery(
        state.lagComp,
        p.id,
        input,
        Number.isFinite(state.lagCompNowMs) ? state.lagCompNowMs : state.time * 1000
      )
    : null
  switch (weapon) {
    case 1: saber(state, p, g, strikes, spec, combo, impacts, lagCtx); break
    case 3: skill(state, p, g, spec, lagCtx); break
    case 4: burst(state, p, strikes, spec, impacts, lagCtx); break
    case 6: salvo(state, p, g, spec, lagCtx); break
    default: guns(state, p, g, strikes, spec, impacts, scopedShot, lagCtx)
  }
}

function eliminate(state, p, q, weapon, combo) {
  q.deaths++
  p.kills++
  // Team totals outlive any pilot replacing a seat during a round.
  if (state.clash) state.score[p.team]++
  q.respawn = respawnDelay
  q.shield = 0
  q.guard = 0
  q.autoHealing = false
  q.dashing = false
  q.vx = q.vy = q.vz = 0
  q.target = -1
  for (const [id, record] of q[gun].contributors) {
    const pilot = state.players[id]
    if (pilot === p || pilot[identity] !== record.key || state.time - record.time > 7) continue
    pilot.assists++
    charge(pilot, 4)
  }
  emit(state, 'kill', p, q, center(q), { weapon, combo })
}

// Resolve damage after every pilot has fired. A lethal exchange in the
// same tick is a trade; lower numbered seats don't get a first-shot perk.
export function resolveHits(state, strikes) {
  for (const { p, q, power, weapon, origin, push, combo = 0, crit = false } of strikes) {
    if (!q.hp || q.invuln || (state.shared && !state.pvp) || ((state.shared || state.clash) && p.team === q.team)) continue
    const { scale, blocked } = mitigate(state, q, q[gun], power, origin)
    const amount = Math.min(q.hp, Math.max(1, Math.round(power * scale)))
    p.damage += amount
    q.hp -= amount
    touchCombat(p, state.time)
    touchCombat(q, state.time)
    if (weapon !== 4) charge(p, amount * .052)
    charge(q, amount * .018)
    q[gun].contributors.set(p.id, { key: p[identity], time: state.time })
    emit(state, 'hit', p, q, center(q), crit && !blocked ? { amount, weapon, combo, blocked, crit: true } : { amount, weapon, combo, blocked })
    if (!q.hp) eliminate(state, p, q, weapon, combo)
    else if (push) impulse(q, origin, center(q), push * scale, weapon === 1 && !blocked)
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
