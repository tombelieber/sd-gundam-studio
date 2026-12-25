import { planClash, flyClash } from './bots-clash.mjs'
import { botInputOpenWorld } from './bots-openworld.mjs'
import { blocked, floorAt } from './map.mjs'
import { center, range } from './sim-aim.mjs'
import { assignment, intercept } from './sim-intercept.mjs'
import { flyRelay, relayAnchor, relayDistance } from './bots-relay.mjs'
import { relayAt } from './relay.mjs'
import { tactics, underFire, engage } from './bots-tactics.mjs'
import { resolveUnitSpec } from './unit-kit-resolver.mjs'

// The pilot has only the ordinary control inputs. Keep perception and reaction
// timers on this seat, off the wire, and forget them on every respawn.
const pilot = Symbol('pilot')
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const radius = p => Math.hypot(p.x, p.z)
const alive = p => p.hp > 0 && !p.respawn
const inZone = (p, zone) => zone ? relayDistance(p, zone) <= zone.r : radius(p) < 11 && p.y <= 6
const nearZone = (p, zone) => zone ? relayDistance(p, zone) < 26 : radius(p) < 21

function newPilot(state, p) {
  const phase = (p.id + p.deaths * 3) * 2.39996 + (state.seed ?? 0) * 6.28
  const stagger = 0.5 + Math.cos(phase) * 0.5
  return {
    deaths: p.deaths, phase, stagger, focus: null, think: 0,
    tactics: tactics(state.time, p, stagger),
    dash: 0, fly: 0, retreat: 0, dodge: state.time + 0.1 + stagger * 0.5,
    yaw: p.yaw, pitch: 0, ready: 0, hp: p.hp,
  }
}

// Scan at human intervals. Once a shot is lined up, a fast strafe or a
// direction change can make it miss, even without breaking line of sight.
function scan(state, p, brain) {
  let score = Infinity
  let enemy = null
  let missing = 0
  let anchored = false
  let covered = false
  let rally = null
  let medic = null
  const from = center(p)
  const zone = brain.zone
  if (zone) brain.anchor = relayAnchor(state, p, zone)
  const crossing = zone && relayDistance(p, zone) > 48
  brain.route = state.clash || zone ? null : assignment(state, p)
  for (const other of state.players) {
    if (!alive(other)) continue
    const d = range(p, other)
    if (other.team === p.team) {
      if (other !== p && inZone(other, zone)) anchored = true
      if (other !== p && other.role === 2 && nearZone(other, zone) && other.skill < 3) medic = other
      if (d < 8 && other.shield > 0.4 && !blocked(from, center(other), 0, state.damageChunks)) covered = true
      if (p.role === 2 && other !== p && other.hp < other.maxHp * 0.65 &&
        nearZone(other, zone) && (!rally || other.hp < rally.hp)) rally = other
      if (d < 16 && other.hp < other.maxHp && !blocked(from, center(other), 0, state.damageChunks)) {
        missing += other.maxHp - other.hp
      }
      continue
    }
    if (crossing || (brain.route && brain.route.id !== other.id)) continue
    if (d > 65 || other.invuln > 0) continue
    const forward = (other.x - p.x) * Math.sin(brain.yaw) - (other.z - p.z) * Math.cos(brain.yaw)
    if (d > 18 && forward < -0.15 * d && p.hp >= brain.hp) continue
    // Keep a duel until a materially better shot presents itself.
    const ally = state.players[other.target]
    const protecting = ally && ally !== p && ally.team === p.team && alive(ally) &&
      (ally.role === 2 || ally.hp < ally.maxHp * .4) && range(ally, p) < 18
    const cost = d + 10 * other.hp / other.maxHp + (other.shield > 0 ? 9 : 0)
      + (other.guard === 3 ? 8 : 0) - (other.id === brain.focus?.id ? 8 : 0)
      - (inZone(other, zone) ? 5 : 0) - (protecting ? 6 : 0)
    if (cost >= score || blocked(from, center(other), 0, state.damageChunks)) continue
    score = cost
    enemy = other
  }
  if (brain.focus?.id !== enemy?.id) brain.ready = state.time + 0.24 + brain.stagger * 0.23
  brain.focus = enemy && { id: enemy.id, x: enemy.x, y: enemy.y, z: enemy.z, guard: enemy.guard }
  brain.missing = missing
  brain.anchored = anchored
  brain.covered = covered
  brain.rallyOffset = rally ? (zone ? rally.z - zone.z : rally.x) : 0
  brain.medicX = medic?.x ?? 0
  if (p.hp < brain.hp && p.hp < p.maxHp * 0.32) brain.retreat = state.time + 2.4
  if (p.hp > p.maxHp * 0.45) brain.retreat = 0
  underFire(state.time, p, brain)
  brain.hp = p.hp
  brain.think = state.time + 0.15 + brain.stagger * 0.1
}

function formation(state, p, brain, distance) {
  const home = p.team === 0 ? 1 : -1
  const slot = p.id % 5
  const side = (slot === 1 || slot === 3 ? -1 : 1) * home
  const wave = Math.sin(state.time * 0.93 + brain.phase)
  const urgent = state.overtime || state.score[1 - p.team] >= 93 ||
    (state.remaining < 18 && state.owner !== p.team)
  // Vanguards hold the ring. A striker can float out to either flank while
  // a teammate holds it. The medic stays within pulse range of the point.
  let x = side * 4 + wave * 2.8
  let z = home * (distance < 6 ? -2 : 2)
  if (p.role === 0) {
    const wide = !urgent && (brain.anchored || radius(p) > 21 || (p.skill < 2 && distance < 32))
    x = side * (wide ? 16 : 7) + 2.9 * wave
    z = home * (wide ? 5.5 + 1.8 * wave : 2 + 4 * Math.cos(state.time * 0.61 + brain.phase))
  } else if (p.role === 2) {
    x = 4.5 * wave + clamp(brain.rallyOffset * 0.49, -6, 6)
    z = home * (brain.anchored && !urgent ? (distance < 13 ? 14 : 10) : 7)
  }

  // Fall back close to a support pulse after a bad trade. A vulnerable
  // solo defender commits to the last contest instead of abandoning it.
  if (!urgent && !brain.covered && state.time < brain.retreat && distance > 4) {
    x = side * 7 + brain.medicX * 0.4
    z = home * 14
  }

  let dx = x - p.x
  let dz = z - p.z
  // Sidestep incoming fire, and leave room for nearby teammates to turn.
  if (distance < 26 && radius(p) < 18) {
    const sway = 4.4 * Math.sin(state.time * 2.5 + brain.phase) / Math.max(1, distance)
    dx += (brain.focus.z - p.z) * sway
    dz -= (brain.focus.x - p.x) * sway
  }
  for (const q of state.players) {
    if (q === p || q.team !== p.team || !alive(q)) continue
    const d = range(p, q)
    if (d >= 4) continue
    const repel = (4 - d) * 1.8 / Math.max(d, 0.1)
    dx += (p.x - q.x) * repel
    dz += (p.z - q.z) * repel
  }
  const length = Math.max(2, Math.hypot(dx, dz))
  return { x: dx / length, z: dz / length }
}

function maneuver(t, p, brain, move, distance, damageChunks) {
  const reach = p.dashing ? 9 : radius(p) > 21 ? 5 : 2
  const top = floorAt(p.x + move.x * reach, p.z + move.z * reach, 1.2, damageChunks, p.y)
  const vault = top > p.y + 0.01 || p.y < 0
  const travel = radius(p) > 27
  if (t >= brain.dodge && p.boost > 42 && !vault) {
    if (travel) {
      brain.dash = t + 0.65
    } else if (distance < 44) {
      if (Math.sin(t + brain.phase) < 0.15) brain.fly = t + 0.34 + brain.stagger * 0.32
      else brain.dash = t + 0.13
    }
    brain.dodge = t + 1.8 + brain.stagger * 1.4
  }
  const jump = p.y < 16 && (vault || (p.boost > 0 && t < brain.fly))
  return {
    jump,
    boost: !jump && t < brain.dash && p.boost > 0,
    dive: !jump && (p.y > 15 || (radius(p) < 10 && p.y > 6 && !brain.anchored)),
  }
}

function aim(t, dt, p, brain, move) {
  const q = brain.focus
  const dx = q ? q.x - p.x : move.x
  const dz = q ? q.z - p.z : move.z
  const wobble = t * 4.7 + brain.phase
  const drift = brain.route ? 1 + Math.min(.22, Math.hypot(p.vx, p.vz) * .01) : 1
  const yaw = Math.atan2(dx, -dz) + (q ? 0.094 * drift * Math.sin(wobble) : 0)
  const pitch = q ? Math.atan2(q.y - p.y, Math.hypot(dx, dz)) + 0.065 * drift * Math.cos(wobble * 0.74) : 0
  const turn = yaw - brain.yaw
  const delta = Math.atan2(Math.sin(turn), Math.cos(turn))
  brain.yaw += clamp(delta, -dt * 4.1, dt * 4.1)
  brain.pitch += clamp(pitch - brain.pitch, -dt * 3.3, dt * 3.3)
  return Math.abs(delta) < 0.19 && Math.abs(brain.pitch - pitch) < 0.16
}

function trigger(t, p, brain, linedUp, d) {
  if (p.skill <= 0) {
    if (p.role === 2 && brain.missing > 112) return 3
    if (p.role === 1 && !brain.covered && d < 30 && (brain.missing > 45 || inZone(p, brain.zone))) return 3
  }
  if (!linedUp || t < brain.ready || d > 76) return 0
  if (p.sp >= 100 && d < 48) return 4
  if (p.skill <= 0 && p.role === 0 && d < 53) return 3
  if (d < (p.role === 1 ? 7.5 : 5.4)) return 1
  // Leave a window to peek between bursts, even with a full magazine.
  const rifleAmmo = Array.isArray(p.weaponAmmo) ? (p.weaponAmmo[2] ?? 0) : p.ammo
  return rifleAmmo >= 1 && Math.sin(t * 3.3 + brain.phase) < 0.48 ? 2 : 0
}

export function pickBotUnit(id) {
  return ((id | 0) % 4 + 4) % 4
}

/**
 * Distribute AI seats across playable units [0, 1, 2, 3] in non-open-world modes.
 * Leaves Open World PvP / Flight (state.shared) completely untouched.
 */
export function assignBotUnits(state) {
  if (!state || state.shared || state.flight || !Array.isArray(state.players)) return state
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]
    if (p && p.bot && !p.vacant) p.unit = pickBotUnit(p.id)
  }
  return state
}

export function botInput(state, p, dt) {
  if (state.shared) return botInputOpenWorld(state, p, dt)
  if (!p[pilot] || p[pilot].deaths !== p.deaths) {
    Object.defineProperty(p, pilot, { value: newPilot(state, p), configurable: true })
  }
  const brain = p[pilot]
  const t = state.time
  const relay = state.relay ? relayAt(t) : null
  if (t >= brain.think || relay?.zone !== brain.zone) {
    brain.zone = relay?.zone
    scan(state, p, brain)
    if (state.clash) planClash(state, p, brain)
  }
  const d = brain.focus ? range(p, brain.focus) : Infinity
  const air = state.clash ? flyClash(state, p, brain)
    : relay ? flyRelay(state, p, brain, relay)
    : brain.route && intercept(state, p, brain)
  const move = air?.move ?? formation(state, p, brain, d)
  const linedUp = aim(t, dt, p, brain, move)
  const shot = trigger(t, p, brain, linedUp, d)
  const { yaw, pitch } = brain
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const out = {
    yaw, pitch,
    mx: move.x * cos + move.z * sin,
    mz: move.x * sin - move.z * cos,
    ...(air?.buttons ?? maneuver(t, p, brain, move, d, state.damageChunks)),
    ...engage(t, p, brain, shot, linedUp, d),
  }
  // Data-driven multi-unit bot slot & mode selection (zero hardcoded unit IDs).
  if ((p.unit ?? 0) > 0) {
    const unitSpec = resolveUnitSpec(p.unit)
    const hasPods = (unitSpec?.rigCaps?.pods ?? 0) > 0
    if (hasPods) {
      out.mobilityMode = d > 18 ? 1 : 0
      out.slot = shot === 2 ? 1 : shot === 1 ? 3 : undefined
    } else {
      out.mobilityMode = d < 16 ? 1 : 0
      if (shot === 2) out.slot = 1
      else if (shot === 1) { out.mobilityMode = 1; out.slot = 1 }
    }
    if (shot === 4) out.castUlt = true
  }
  return out
}
