import { floorAt, obstruction } from './map.mjs'
import { center, range } from './sim-aim.mjs'
import { bodyBetween, contact, surfaceContact } from './sim-structures.mjs'

export const PROJECTILE_WEAPONS = Object.freeze(new Set([2, 5, 7, 8, 9, 10]))
export const PROJECTILE_SPEEDS = Object.freeze({
  2: 200,
  5: 250,
  7: 220,
  8: 165,
  9: 195,
  10: 195
})

export const DRAGOON_COUNT = 8
export const DRAGOON_POD_HP = 28
export const DRAGOON_PHASE_LAUNCH = 0
export const DRAGOON_PHASE_ORBIT = 1
export const DRAGOON_PHASE_RECALL = 2
export const DRAGOON_SWARM_LAUNCH_SEC = 0.50
export const DRAGOON_SWARM_DURATION = 5.5
export const DRAGOON_SWARM_RECALL_SEC = 0.55
export const DRAGOON_SWARM_ACTIVE_SEC = 6.0
export const DRAGOON_SWARM_CD_SEC = 10.0
export const DRAGOON_SWARM_RADIUS = 4.4
export const DRAGOON_SWARM_POKE_INTERVAL = 0.9
export const DRAGOON_SWARM_POKE_DAMAGE = 9
export const DRAGOON_SWARM_MAX_CYCLE_DAMAGE = 180
export const DRAGOON_FOLLOW_DURATION = 0.55
export const DRAGOON_POD_HIT_RADIUS = 0.95
export const DRAGOON_SABER_HIT_RADIUS = 5.2

export const PILOT_HIT_RADIUS = 1.55
const AIM_ASSIST_HIT_RADIUS = 1.95
const TURN_RATE_HOMING = 3.6
const PROJ_SYM = Symbol('combat2Projectiles')
const POD_SYM = Symbol('combat2DragoonPods')
const ID_SYM = Symbol('combat2EntityId')

function nextEntityId(state) {
  const id = (state[ID_SYM] ?? 0) + 1
  state[ID_SYM] = id
  return id
}

function emit(state, type, p, targetId, at, data) {
  state.events.push({ type, id: p?.id ?? -1, target: targetId ?? -1, ...at, ...data })
}

export function getProjectiles(state) {
  if (!state) return []
  return state[PROJ_SYM] ?? (Array.isArray(state.projectiles) ? state.projectiles : [])
}

export function getDragoonPods(state) {
  if (!state) return []
  return state[POD_SYM] ?? (Array.isArray(state.dragoonPods) ? state.dragoonPods : [])
}

function syncPublicArrays(state) {
  state.projectiles = state[PROJ_SYM] ?? []
  state.dragoonPods = state[POD_SYM] ?? []
}

export function ensureCombat2Containers(state) {
  if (!state[PROJ_SYM]) state[PROJ_SYM] = []
  if (!state[POD_SYM]) state[POD_SYM] = []
  syncPublicArrays(state)
}

export function clearOwnerEntities(state, ownerId) {
  const pods = state[POD_SYM]
  if (pods?.length) {
    state[POD_SYM] = pods.filter(pod => pod.owner !== ownerId)
  }
  syncPublicArrays(state)
}

export function countOwnerSwarmPods(state, ownerId) {
  const pods = state?.[POD_SYM]
  if (!pods?.length) return 0
  let n = 0
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.owner === ownerId && pod.mode === 1 && pod.hp > 0) n++
  }
  return n
}

const _prev = { x: 0, y: 0, z: 0 }
const _end = { x: 0, y: 0, z: 0 }
const _podHitEnd = { x: 0, y: 0, z: 0 }
const _hitAt = { x: 0, y: 0, z: 0 }
const _podOrigin = { x: 0, y: 0, z: 0 }
const _tc = { x: 0, y: 0, z: 0 }
const _qc = { x: 0, y: 0, z: 0 }
const _near = { x: 0, y: 0, z: 0 }
const _dock = { x: 0, y: 0, z: 0 }
let _segT = 0

function centerInto(out, p) {
  out.x = p.x
  out.y = p.y + 1.6
  out.z = p.z
  return out
}

function attachHiddenPodMeta(pod, targetObj, cycleTracker = null) {
  Object.defineProperty(pod, 'targetObj', {
    value: targetObj, writable: true, enumerable: false, configurable: true
  })
  if (cycleTracker) {
    Object.defineProperty(pod, 'cycleTracker', {
      value: cycleTracker, writable: true, enumerable: false, configurable: true
    })
  }
  return pod
}

function distToSegmentSqFast(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const lenSq = abx * abx + aby * aby + abz * abz
  let t = 0
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
  }
  _segT = t
  const cx = ax + abx * t - px
  const cy = ay + aby * t - py
  const cz = az + abz * t - pz
  return cx * cx + cy * cy + cz * cz
}

function normalize(x, y, z) {
  const len = Math.hypot(x, y, z)
  if (len < 1e-6) return { x: 0, y: 0, z: -1 }
  return { x: x / len, y: y / len, z: z / len }
}

export function spawnProjectile(state, p, weapon, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? PROJECTILE_SPEEDS[weapon] ?? 195
  const d = normalize(dir.x, dir.y, dir.z)
  const origin = opts.origin ? { x: opts.origin.x, y: opts.origin.y, z: opts.origin.z } : center(p)
  const maxDist = opts.maxDist ?? 80
  const tracking = Boolean(opts.tracking && opts.target >= 0)
  const proj = {
    id: nextEntityId(state),
    owner: p.id,
    team: p.team,
    weapon,
    hand: opts.hand ?? 0,
    x: origin.x + d.x * 1.1,
    y: origin.y + d.y * 1.1,
    z: origin.z + d.z * 1.1,
    px: origin.x,
    py: origin.y,
    pz: origin.z,
    vx: d.x * speed,
    vy: d.y * speed,
    vz: d.z * speed,
    speed,
    origin,
    target: tracking ? opts.target : -1,
    tracking,
    aimAssist: Boolean(opts.aimAssist),
    power: opts.power ?? 34,
    push: opts.push ?? 0,
    downValue: opts.downValue ?? 0,
    staggerSec: opts.staggerSec ?? 0,
    shieldBreakMult: opts.shieldBreakMult ?? 1,
    damageKind: opts.damageKind ?? 'beam',
    splash: weapon === 8 || Boolean(opts.splashRadius > 0),
    splashRadius: opts.splashRadius ?? (weapon === 8 ? 7 : 0),
    maxDist,
    traveled: 0,
    life: 0,
    maxLife: opts.maxLife ?? ((maxDist / speed) + 0.12),
    kind: opts.kind ?? 'bolt'
  }
  state[PROJ_SYM].push(proj)
  syncPublicArrays(state)
  return proj
}

/**
 * Spawn a returning beam boomerang (Flash Edge 2 / Shining Edge):
 * outbound curved arc followed by homing return toward owner, scoring up to 2 hits.
 */
export function spawnBoomerang(state, p, spec, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 92
  const maxDist = opts.maxDist ?? spec?.range ?? 48
  const returnAt = opts.returnAt ?? (spec?.flight ? spec.flight * 0.55 : maxDist * 0.55 / speed)
  const proj = spawnProjectile(state, p, opts.weapon ?? 2, dir, {
    ...opts,
    speed,
    maxDist: maxDist * 2.2,
    maxLife: Math.max(1.6, returnAt * 2.6 + 0.4),
    power: opts.power ?? spec?.power ?? 50,
    push: opts.push ?? spec?.knockback ?? 4.0,
    downValue: opts.downValue ?? spec?.downValue ?? 26,
    staggerSec: opts.staggerSec ?? spec?.staggerSec ?? 0.28,
    shieldBreakMult: opts.shieldBreakMult ?? spec?.shieldBreakMult ?? 1.15,
    damageKind: opts.damageKind ?? spec?.damageKind ?? 'beam',
    kind: 'boomerang'
  })
  proj.returning = false
  proj.returnAt = returnAt
  proj.arcSide = opts.arcSide ?? 1
  proj.curveRate = opts.curveRate ?? 1.4
  proj.hitIds = new Set()
  proj.returnHitIds = new Set()
  emit(state, 'boomerang', p, opts.target ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

/**
 * Spawn a tethered wire anchor (Grapple Stinger):
 * pulls hit target toward the attacker and applies stagger.
 */
export function spawnTethered(state, p, spec, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 125
  const maxDist = opts.maxDist ?? spec?.range ?? 34
  const proj = spawnProjectile(state, p, opts.weapon ?? 7, dir, {
    ...opts,
    speed,
    maxDist,
    maxLife: (maxDist / speed) + 0.25,
    power: opts.power ?? spec?.power ?? 58,
    push: opts.push ?? spec?.knockback ?? -6.0,
    downValue: opts.downValue ?? spec?.downValue ?? 35,
    staggerSec: opts.staggerSec ?? spec?.staggerSec ?? 0.45,
    shieldBreakMult: opts.shieldBreakMult ?? spec?.shieldBreakMult ?? 1.35,
    damageKind: opts.damageKind ?? spec?.damageKind ?? 'physical',
    kind: 'tethered'
  })
  proj.tether = true
  emit(state, 'tether', p, opts.target ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

/**
 * Spawn a Fatum-01 high-speed sub-flight strike pass through target line.
 */
export function spawnFatumPass(state, p, spec, target, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 145
  const maxDist = opts.maxDist ?? spec?.range ?? 64
  const proj = spawnProjectile(state, p, opts.weapon ?? 7, dir, {
    ...opts,
    speed,
    maxDist: maxDist * 1.8,
    maxLife: (maxDist * 1.8 / speed) + 0.3,
    power: opts.power ?? Math.round((spec?.power ?? 120) * 0.5),
    push: opts.push ?? 7.5,
    downValue: opts.downValue ?? 25,
    staggerSec: opts.staggerSec ?? 0.3,
    shieldBreakMult: opts.shieldBreakMult ?? 1.35,
    damageKind: 'physical',
    target: target?.id ?? -1,
    tracking: Boolean(target),
    kind: 'fatum-pass'
  })
  proj.returning = false
  proj.returnAt = Math.min(0.65, maxDist / speed)
  proj.hitIds = new Set()
  proj.returnHitIds = new Set()
  emit(state, 'fatumPass', p, target?.id ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

// Mode 0 (Ready Above): stacked arc above/behind owner's shoulders (scales cleanly to 8 or 10 pods).
function followOffset(owner, index, podCount = DRAGOON_COUNT) {
  const half = Math.max(1, Math.ceil(podCount / 2))
  const side = index < half ? -1 : 1
  const slot = index % half
  const lateral = side * (0.68 + slot * 0.28)
  const up = 2.05 + (half - 1 - slot) * 0.32
  const back = 0.35 + slot * 0.14
  const sin = Math.sin(owner.yaw || 0)
  const cos = Math.cos(owner.yaw || 0)
  // Forward = (sin, 0, -cos), Right = (cos, 0, sin)
  return {
    x: owner.x + cos * lateral - sin * back,
    y: owner.y + up,
    z: owner.z + sin * lateral + cos * back
  }
}

// Mode 1 (Swarm Ready): wide horizontal flanking spread left & right of owner's wings.
function swarmWingOffsetInto(out, owner, index, podCount = DRAGOON_COUNT) {
  const half = Math.max(1, Math.ceil(podCount / 2))
  const side = index < half ? -1 : 1
  const slot = index % half
  const lateral = side * (1.72 + slot * 0.48)
  const up = 1.15 + (half - 1 - slot) * 0.12
  const forward = 0.55 + slot * 0.14
  const sin = Math.sin(owner.yaw || 0)
  const cos = Math.cos(owner.yaw || 0)
  out.x = owner.x + cos * lateral + sin * forward
  out.y = owner.y + up
  out.z = owner.z + sin * lateral - cos * forward
  return out
}

export function spawnDragoonFollow(state, p, targets, spec, fireAim = null, podCount = DRAGOON_COUNT) {
  ensureCombat2Containers(state)
  const count = Math.max(1, Math.min(16, podCount | 0 || DRAGOON_COUNT))
  const pods = state[POD_SYM].filter(pod => !(pod.owner === p.id && pod.mode === 0))
  const list = Array.isArray(targets) ? targets : []
  const now = state.time
  const ownerOrigin = center(p)
  const aimYaw = fireAim?.yaw ?? p.yaw ?? 0
  const aimPitch = fireAim?.pitch ?? p.pitch ?? 0
  const beamsPerTarget = list.length ? list.map((_, i) => Math.floor((count + list.length - 1 - i) / list.length)) : []
  let assigned = 0
  let targetIdx = 0
  let remainForTarget = beamsPerTarget[0] ?? 0
  let fallbackAim = null
  if (!list.length) {
    if (fireAim && Number.isFinite(fireAim.x) && Number.isFinite(fireAim.y) && Number.isFinite(fireAim.z)) {
      fallbackAim = { x: fireAim.x, y: fireAim.y, z: fireAim.z }
    } else {
      const cp = Math.cos(aimPitch)
      const aimEnd = {
        x: ownerOrigin.x + Math.sin(aimYaw) * cp * spec.range,
        y: ownerOrigin.y + Math.sin(aimPitch) * spec.range,
        z: ownerOrigin.z - Math.cos(aimYaw) * cp * spec.range
      }
      const hitFrac = obstruction(ownerOrigin, aimEnd, 0, state.damageChunks, state.airspace)
      fallbackAim = hitFrac < 1 ? {
        x: ownerOrigin.x + (aimEnd.x - ownerOrigin.x) * hitFrac,
        y: ownerOrigin.y + (aimEnd.y - ownerOrigin.y) * hitFrac,
        z: ownerOrigin.z + (aimEnd.z - ownerOrigin.z) * hitFrac
      } : aimEnd
    }
  }
  for (let i = 0; i < count; i++) {
    let q = null
    if (list.length) {
      while (targetIdx < list.length && remainForTarget <= 0) {
        targetIdx++
        remainForTarget = beamsPerTarget[targetIdx] ?? 0
      }
      q = list[targetIdx] ?? null
      remainForTarget--
    }
    const pos = followOffset(p, i, count)
    const pod = attachHiddenPodMeta({
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: q?.id ?? -1,
      targetDeaths: q?.deaths ?? 0,
      index: i,
      podCount: count,
      mode: 0,
      phase: DRAGOON_PHASE_ORBIT,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      px: pos.x,
      py: pos.y,
      pz: pos.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: aimYaw,
      pitch: aimPitch,
      age: 0,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + DRAGOON_FOLLOW_DURATION,
      nextFireAt: now + (spec.flight ?? 0.38),
      fired: false,
      power: spec.power / count,
      downValue: spec.downValue ? spec.downValue / count : 0,
      origin: { ...pos },
      aimAt: q ? center(q) : fallbackAim,
      angle: (i / count) * Math.PI * 2
    }, q ?? null)
    pods.push(pod)
    emit(state, 'podFire', p, q?.id ?? -1, { x: pos.x, y: pos.y, z: pos.z }, { weapon: 6, hand: i, combo: 0 })
    assigned++
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emit(state, 'dragoon', p, list[0]?.id ?? -1, ownerOrigin, { weapon: 6, combo: 0 })
  return assigned
}

export function spawnDragoonSwarm(state, p, target, podCount = DRAGOON_COUNT) {
  ensureCombat2Containers(state)
  const count = Math.max(1, Math.min(16, podCount | 0 || DRAGOON_COUNT))
  // Clear only prior active swarm pods from this owner so all pods deploy cleanly.
  const pods = state[POD_SYM].filter(pod => !(pod.owner === p.id && pod.mode === 1))
  const now = state.time
  const ownerOrigin = center(p)
  const cycleToken = nextEntityId(state)
  const cycleTracker = { dealt: 0 }
  const half = Math.max(1, Math.ceil(count / 2))
  const totalLife = DRAGOON_SWARM_LAUNCH_SEC + DRAGOON_SWARM_DURATION + DRAGOON_SWARM_RECALL_SEC + 0.6
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    const start = swarmWingOffsetInto({ x: 0, y: 0, z: 0 }, p, i, count)
    const pod = attachHiddenPodMeta({
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: target.id,
      targetDeaths: target.deaths ?? 0,
      index: i,
      podCount: count,
      mode: 1,
      phase: DRAGOON_PHASE_LAUNCH,
      phaseAge: 0,
      phaseDur: DRAGOON_SWARM_LAUNCH_SEC,
      startX: start.x,
      startY: start.y,
      startZ: start.z,
      arcSide: i < half ? -1 : 1,
      arcLift: 2.0 + (i % half) * 0.55,
      cycleToken,
      x: start.x,
      y: start.y,
      z: start.z,
      px: start.x,
      py: start.y,
      pz: start.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: p.yaw || 0,
      pitch: p.pitch || 0,
      age: 0,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + totalLife,
      // Stagger initial pokes evenly once pods arrive in orbit (~0.9s cadence per pod).
      nextFireAt: now + DRAGOON_SWARM_LAUNCH_SEC + 0.12 + (i / count) * DRAGOON_SWARM_POKE_INTERVAL,
      angle,
      orbitSpeed: 2.35 + (i % 2) * 0.25,
      elevPhase: i * ((Math.PI * 2) / count)
    }, target, cycleTracker)
    pods.push(pod)
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emit(state, 'dragoon', p, target.id, ownerOrigin, { weapon: 6, combo: 1 })
  return count
}

export function damagePodsAlongSegment(state, attacker, from, to, damage, radius = DRAGOON_POD_HIT_RADIUS, reasonCode = 0, singleHit = true) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  let w = 0
  let consumed = false
  const r2 = radius * radius
  const minX = Math.min(from.x, to.x) - radius, maxX = Math.max(from.x, to.x) + radius
  const minY = Math.min(from.y, to.y) - radius, maxY = Math.max(from.y, to.y) + radius
  const minZ = Math.min(from.z, to.z) - radius, maxZ = Math.max(from.z, to.z) + radius
  const atkTeam = attacker.team
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (consumed || pod.team === atkTeam || pod.hp <= 0 ||
        pod.x < minX || pod.x > maxX || pod.y < minY || pod.y > maxY || pod.z < minZ || pod.z > maxZ) {
      pods[w++] = pod
      continue
    }
    const d2 = distToSegmentSqFast(pod.x, pod.y, pod.z, from.x, from.y, from.z, to.x, to.y, to.z)
    if (d2 > r2) {
      pods[w++] = pod
      continue
    }
    pod.hp -= damage
    if (singleHit) consumed = true
    if (pod.hp <= 0) {
      destroyed++
      attacker.boost = Math.min(100, (attacker.boost ?? 0) + 8)
      emit(state, 'podBreak', attacker, pod.owner, { x: pod.x, y: pod.y, z: pod.z }, { weapon: 6, combo: reasonCode })
      continue
    }
    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
  return destroyed
}

export function damagePodsInRadius(state, attacker, origin, radius, damage, reasonCode = 1) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  let w = 0
  const r2 = radius * radius
  const atkTeam = attacker.team
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.team === atkTeam || pod.hp <= 0) {
      pods[w++] = pod
      continue
    }
    const dx = pod.x - origin.x, dy = pod.y - origin.y, dz = pod.z - origin.z
    if (dx * dx + dy * dy + dz * dz > r2) {
      pods[w++] = pod
      continue
    }
    pod.hp -= damage
    if (pod.hp <= 0) {
      destroyed++
      attacker.boost = Math.min(100, (attacker.boost ?? 0) + 8)
      emit(state, 'podBreak', attacker, pod.owner, { x: pod.x, y: pod.y, z: pod.z }, { weapon: 6, combo: reasonCode })
      continue
    }
    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
  return destroyed
}

function addSplashStrikes(state, p, at, origin, weapon, power, excludeId, strikes) {
  _near.x = at.x + (origin.x - at.x) * 0.001
  _near.y = at.y + (origin.y - at.y) * 0.001
  _near.z = at.z + (origin.z - at.z) * 0.001
  const players = state.players
  for (let i = 0; i < players.length; i++) {
    const other = players[i]
    if (!other || other.vacant || other.id === excludeId || other.team === p.team || !other.hp || other.invuln) continue
    const to = centerInto(_qc, other)
    const d = range(at, to)
    if (d >= 7) continue
    if (obstruction(origin, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (obstruction(_near, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (bodyBetween(state, origin, to)) continue
    strikes.push({ p, q: other, weapon, origin, power: Math.ceil(power * 0.7 * (1 - d / 7)) })
  }
}

export function stepProjectiles(state, dt, strikes, impacts) {
  const list = state[PROJ_SYM]
  if (!list?.length) return
  let w = 0
  const now = state.time
  const players = state.players
  const pods = state[POD_SYM]
  const hasPods = Boolean(pods?.length)
  for (let i = 0; i < list.length; i++) {
    const proj = list[i]
    const owner = players[proj.owner]
    if (!owner || owner.vacant) continue
    proj.life += dt
    if (proj.life > proj.maxLife || proj.traveled >= proj.maxDist) continue

    // Special flight kinematics for returning boomerangs (Flash Edge 2 / Shining Edge) and Fatum-01 pass.
    const isBoomerang = proj.kind === 'boomerang'
    const isFatumPass = proj.kind === 'fatum-pass'
    if (isBoomerang || isFatumPass) {
      if (!proj.returning && proj.life >= proj.returnAt) {
        proj.returning = true
      }
      if (!proj.returning && isBoomerang) {
        // Gentle outbound curve before snapping back to owner.
        const curve = (proj.curveRate || 1.4) * (proj.arcSide || 1) * dt
        const cs = Math.cos(curve), sn = Math.sin(curve)
        const nvx = proj.vx * cs - proj.vz * sn
        const nvz = proj.vx * sn + proj.vz * cs
        proj.vx = nvx; proj.vz = nvz
      } else if (proj.returning) {
        const oc = centerInto(_tc, owner)
        const dx = oc.x - proj.x, dy = oc.y - proj.y, dz = oc.z - proj.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist <= 2.4) continue // Caught cleanly back by owner!
        const blend = Math.min(1, 9.0 * dt)
        const cl = Math.hypot(proj.vx, proj.vy, proj.vz) || proj.speed
        let nx = proj.vx / cl + (dx / dist - proj.vx / cl) * blend
        let ny = proj.vy / cl + (dy / dist - proj.vy / cl) * blend
        let nz = proj.vz / cl + (dz / dist - proj.vz / cl) * blend
        const nl = Math.hypot(nx, ny, nz) || 1
        proj.vx = (nx / nl) * proj.speed
        proj.vy = (ny / nl) * proj.speed
        proj.vz = (nz / nl) * proj.speed
      }
    }

    // Homing update (only while Red-Lock tracking is active & target is not in Step-Cut).
    if (!isBoomerang && !isFatumPass && proj.tracking && proj.target >= 0) {
      const target = players[proj.target]
      if (!target || target.vacant || target.hp <= 0 || target.invuln || target.team === proj.team) {
        proj.tracking = false
        proj.target = -1
      } else if ((target.evadeUntil ?? 0) > now) {
        proj.tracking = false
        proj.target = -1
        emit(state, 'evade', target, proj.owner, centerInto(_tc, target), { weapon: proj.weapon })
      } else {
        const tc = centerInto(_tc, target)
        let dx = tc.x - proj.x, dy = tc.y - proj.y, dz = tc.z - proj.z
        const dl = Math.hypot(dx, dy, dz)
        if (dl < 1e-6) { dx = 0; dy = 0; dz = -1 } else { dx /= dl; dy /= dl; dz /= dl }
        let cx = proj.vx, cy = proj.vy, cz = proj.vz
        const cl = Math.hypot(cx, cy, cz)
        if (cl < 1e-6) { cx = 0; cy = 0; cz = -1 } else { cx /= cl; cy /= cl; cz /= cl }
        const blend = Math.min(1, TURN_RATE_HOMING * dt)
        let nx = cx + (dx - cx) * blend, ny = cy + (dy - cy) * blend, nz = cz + (dz - cz) * blend
        const nl = Math.hypot(nx, ny, nz)
        if (nl < 1e-6) { nx = 0; ny = 0; nz = -1 } else { nx /= nl; ny /= nl; nz /= nl }
        proj.vx = nx * proj.speed
        proj.vy = ny * proj.speed
        proj.vz = nz * proj.speed
      }
    }

    _prev.x = proj.x; _prev.y = proj.y; _prev.z = proj.z
    proj.px = _prev.x; proj.py = _prev.y; proj.pz = _prev.z
    const rawStepX = proj.vx * dt, rawStepY = proj.vy * dt, rawStepZ = proj.vz * dt
    const rawSegLen = Math.hypot(rawStepX, rawStepY, rawStepZ)
    const remain = proj.maxDist - proj.traveled
    if (remain <= 1e-4) continue
    const clip = rawSegLen > remain ? remain / rawSegLen : 1
    const stepX = rawStepX * clip, stepY = rawStepY * clip, stepZ = rawStepZ * clip
    const segLen = rawSegLen * clip
    _end.x = _prev.x + stepX; _end.y = _prev.y + stepY; _end.z = _prev.z + stepZ

    // 1. World obstacle / structure / prop swept check.
    const obsT = obstruction(_prev, _end, 0, state.damageChunks, state.airspace)
    const bodyHit = bodyBetween(state, _prev, _end, now)
    let worldT = obsT < 1 ? obsT : Infinity
    if (bodyHit && bodyHit.t < worldT) worldT = bodyHit.t

    // 2. Check enemy pilot collision along swept segment with AABB pre-filter.
    const hitRadius = proj.aimAssist ? AIM_ASSIST_HIT_RADIUS : PILOT_HIT_RADIUS
    const hitRadiusSq = hitRadius * hitRadius
    const minX = Math.min(_prev.x, _end.x) - hitRadius, maxX = Math.max(_prev.x, _end.x) + hitRadius
    const minY = Math.min(_prev.y, _end.y) - hitRadius, maxY = Math.max(_prev.y, _end.y) + hitRadius
    const minZ = Math.min(_prev.z, _end.z) - hitRadius, maxZ = Math.max(_prev.z, _end.z) + hitRadius
    let hitPilot = null
    let bestPilotT = worldT
    const projTeam = proj.team
    const hitSet = (isBoomerang || isFatumPass) ? (proj.returning ? proj.returnHitIds : proj.hitIds) : null
    for (let j = 0; j < players.length; j++) {
      const q = players[j]
      if (!q || q.vacant || q.team === projTeam || q.hp <= 0 || q.invuln) continue
      if (hitSet && hitSet.has(q.id)) continue
      const qy = q.y + 1.6
      if (q.x < minX || q.x > maxX || qy < minY || qy > maxY || q.z < minZ || q.z > maxZ) continue
      const d2 = distToSegmentSqFast(q.x, qy, q.z, _prev.x, _prev.y, _prev.z, _end.x, _end.y, _end.z)
      if (d2 <= hitRadiusSq && _segT < bestPilotT) {
        bestPilotT = _segT
        hitPilot = q
      }
    }

    // 3. Check enemy DRAGOON pod shoot-down before reaching target.
    if (hasPods && state[POD_SYM].length) {
      let podTargetEnd = _end
      if (hitPilot) {
        _podHitEnd.x = _prev.x + stepX * bestPilotT
        _podHitEnd.y = _prev.y + stepY * bestPilotT
        _podHitEnd.z = _prev.z + stepZ * bestPilotT
        podTargetEnd = _podHitEnd
      } else if (worldT < 1) {
        _podHitEnd.x = _prev.x + stepX * worldT
        _podHitEnd.y = _prev.y + stepY * worldT
        _podHitEnd.z = _prev.z + stepZ * worldT
        podTargetEnd = _podHitEnd
      }
      const broke = damagePodsAlongSegment(state, owner, _prev, podTargetEnd, proj.power, DRAGOON_POD_HIT_RADIUS, 0, true)
      if (broke > 0) continue
    }

    if (hitPilot) {
      const isTether = Boolean(proj.tether || proj.kind === 'tethered')
      strikes.push({
        p: owner,
        q: hitPilot,
        power: proj.power,
        weapon: proj.weapon,
        origin: proj.origin,
        push: proj.push,
        pull: isTether,
        downValue: proj.downValue || undefined,
        staggerSec: proj.staggerSec || undefined,
        shieldBreakMult: proj.shieldBreakMult !== 1 ? proj.shieldBreakMult : undefined,
        damageKind: proj.damageKind
      })
      if (isTether) {
        emit(state, 'tetherHit', owner, hitPilot.id, centerInto(_hitAt, hitPilot), { weapon: proj.weapon })
      }
      if (proj.splash) {
        _hitAt.x = _prev.x + stepX * bestPilotT
        _hitAt.y = _prev.y + stepY * bestPilotT
        _hitAt.z = _prev.z + stepZ * bestPilotT
        addSplashStrikes(state, owner, _hitAt, proj.origin, proj.weapon, proj.power, hitPilot.id, strikes)
      }
      if (hitSet) {
        hitSet.add(hitPilot.id)
        if (!proj.returning) {
          proj.returning = true // Bounce straight into return arc after outbound hit!
        }
        proj.x = _end.x
        proj.y = _end.y
        proj.z = _end.z
        proj.traveled += segLen
        list[w++] = proj
        continue
      }
      continue
    }

    if (worldT < 1) {
      contact(state, impacts, owner, proj.weapon,
        { x: _prev.x, y: _prev.y, z: _prev.z },
        { x: _end.x, y: _end.y, z: _end.z },
        1, 1, false)
      if (proj.splash) {
        _hitAt.x = _prev.x + stepX * worldT
        _hitAt.y = _prev.y + stepY * worldT
        _hitAt.z = _prev.z + stepZ * worldT
        addSplashStrikes(state, owner, _hitAt, proj.origin, proj.weapon, proj.power, -1, strikes)
      }
      continue
    }

    proj.x = _end.x
    proj.y = _end.y
    proj.z = _end.z
    proj.traveled += segLen
    list[w++] = proj
  }
  if (w !== list.length) {
    list.length = w
    syncPublicArrays(state)
  }
}

export function stepDragoonPods(state, dt, strikes, impacts) {
  const pods = state[POD_SYM]
  if (!pods?.length) return
  let w = 0
  const now = state.time
  const players = state.players
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.hp <= 0 || now >= pod.expiresAt) continue
    const owner = players[pod.owner]
    if (!owner || owner.vacant || owner.hp <= 0) continue

    if (pod.mode === 0) {
      // Mode 1: Follow Fire formation near owner.
      pod.age = (pod.age || 0) + dt
      const desired = followOffset(owner, pod.index, pod.podCount || DRAGOON_COUNT)
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.x = desired.x; pod.y = desired.y; pod.z = desired.z
      if (!pod.fired && now >= pod.nextFireAt - 1e-8) {
        pod.fired = true
        const q = pod.target >= 0 ? players[pod.target] : null
        const podOrigin = { x: pod.x, y: pod.y, z: pod.z }
        if (q && q === pod.targetObj && q.deaths === pod.targetDeaths && !q.vacant && q.hp > 0 && !q.invuln && q.team !== pod.team) {
          const qc = { x: q.x, y: q.y + 1.6, z: q.z }
          if (obstruction(podOrigin, qc, 0, state.damageChunks, state.airspace) >= 1) {
            if (!contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144, 1, true)) {
              strikes.push({ p: owner, q, power: pod.power, weapon: 6, origin: podOrigin, downValue: pod.downValue || undefined })
            }
          } else {
            contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144)
          }
        } else if (pod.aimAt) {
          contact(state, impacts, owner, 6, podOrigin, pod.aimAt, pod.power / 144)
        }
      }
      pods[w++] = pod
      continue
    }

    // Mode 2: Real 3-phase Swarm Lifecycle:
    //   Phase 0 (LAUNCH_TRANSIT, 0.50s): streak outward from owner's wings to orbital slots around target
    //   Phase 1 (ORBIT_ATTACK,   5.50s): vivid 3D surround ring (radius 4.4u) firing autonomous beams
    //   Phase 2 (RECALL_TRANSIT, 0.55s): physically fly back across the sky to owner's wings before docking
    pod.age = (pod.age || 0) + dt
    pod.phaseAge = (pod.phaseAge || 0) + dt
    const invDt = dt > 1e-5 ? 1 / dt : 60
    const target = pod.target >= 0 ? players[pod.target] : null
    const targetAlive = Boolean(
      target && target === pod.targetObj && target.deaths === pod.targetDeaths && !target.vacant && target.hp > 0
    )

    // Phase 0: LAUNCH_TRANSIT
    if (pod.phase === DRAGOON_PHASE_LAUNCH) {
      if (!targetAlive) {
        pod.phase = DRAGOON_PHASE_RECALL
        pod.phaseAge = 0
        pod.phaseDur = DRAGOON_SWARM_RECALL_SEC
        pod.startX = pod.x; pod.startY = pod.y; pod.startZ = pod.z
        pods[w++] = pod
        continue
      }
      const tc = centerInto(_tc, target)
      const u = Math.min(1, pod.phaseAge / Math.max(1e-4, pod.phaseDur || DRAGOON_SWARM_LAUNCH_SEC))
      const ease = 1 - Math.pow(1 - u, 2.2)
      const bow = Math.sin(u * Math.PI)
      const destX = tc.x + Math.cos(pod.angle) * DRAGOON_SWARM_RADIUS
      const destY = tc.y + Math.sin(pod.angle * 1.7 + pod.elevPhase) * 1.3
      const destZ = tc.z + Math.sin(pod.angle) * DRAGOON_SWARM_RADIUS
      const flx = destX - pod.startX
      const flz = destZ - pod.startZ
      const fLen = Math.hypot(flx, flz) || 1
      const perpX = (-flz / fLen) * (pod.arcSide || 1)
      const perpZ = (flx / fLen) * (pod.arcSide || 1)
      const bowSpread = Math.min(6.0, 2.2 + fLen * 0.10) * (0.75 + (pod.index % 4) * 0.14)
      const nx = pod.startX + (destX - pod.startX) * ease + perpX * bowSpread * bow
      const ny = pod.startY + (destY - pod.startY) * ease + (pod.arcLift || 2.4) * bow
      const nz = pod.startZ + (destZ - pod.startZ) * ease + perpZ * bowSpread * bow
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.vx = (nx - pod.x) * invDt
      pod.vy = (ny - pod.y) * invDt
      pod.vz = (nz - pod.z) * invDt
      pod.yaw = Math.atan2(pod.vx, -pod.vz)
      pod.pitch = Math.atan2(pod.vy, Math.max(1e-4, Math.hypot(pod.vx, pod.vz)))
      pod.x = nx; pod.y = ny; pod.z = nz
      if (u >= 1 - 1e-6) {
        pod.phase = DRAGOON_PHASE_ORBIT
        pod.phaseAge = 0
        pod.phaseDur = DRAGOON_SWARM_DURATION
        pod.nextFireAt = Math.min(pod.nextFireAt, now + 0.12 + (pod.index / (pod.podCount || DRAGOON_COUNT)) * DRAGOON_SWARM_POKE_INTERVAL)
      }
      pods[w++] = pod
      continue
    }

    // Phase 2: RECALL_TRANSIT (fly back to owner's wings before docking)
    if (pod.phase === DRAGOON_PHASE_RECALL) {
      const u = Math.min(1, pod.phaseAge / Math.max(1e-4, pod.phaseDur || DRAGOON_SWARM_RECALL_SEC))
      if (u >= 1 - 1e-6) continue // Docked cleanly back into owner's wings!
      const ease = u * u * (3 - 2 * u)
      const bow = Math.sin(u * Math.PI)
      const dock = swarmWingOffsetInto(_dock, owner, pod.index, pod.podCount || DRAGOON_COUNT)
      const nx = pod.startX + (dock.x - pod.startX) * ease
      const ny = pod.startY + (dock.y - pod.startY) * ease + 1.8 * bow
      const nz = pod.startZ + (dock.z - pod.startZ) * ease
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.vx = (nx - pod.x) * invDt
      pod.vy = (ny - pod.y) * invDt
      pod.vz = (nz - pod.z) * invDt
      pod.yaw = Math.atan2(pod.vx, -pod.vz)
      pod.pitch = Math.atan2(pod.vy, Math.max(1e-4, Math.hypot(pod.vx, pod.vz)))
      pod.x = nx; pod.y = ny; pod.z = nz
      pods[w++] = pod
      continue
    }

    // Phase 1: ORBIT_ATTACK — surround target at 4.4u radius for 5.5s, then enter RECALL_TRANSIT.
    if (!targetAlive || pod.phaseAge >= (pod.phaseDur || DRAGOON_SWARM_DURATION) - 1e-8) {
      pod.phase = DRAGOON_PHASE_RECALL
      pod.phaseAge = 0
      pod.phaseDur = DRAGOON_SWARM_RECALL_SEC
      pod.startX = pod.x; pod.startY = pod.y; pod.startZ = pod.z
      pods[w++] = pod
      continue
    }

    const tc = centerInto(_tc, target)
    _prev.x = pod.x; _prev.y = pod.y; _prev.z = pod.z
    pod.px = _prev.x; pod.py = _prev.y; pod.pz = _prev.z
    pod.angle += pod.orbitSpeed * dt
    const nx = tc.x + Math.cos(pod.angle) * DRAGOON_SWARM_RADIUS
    const ny = tc.y + Math.sin(pod.angle * 1.7 + pod.elevPhase) * 1.3
    const nz = tc.z + Math.sin(pod.angle) * DRAGOON_SWARM_RADIUS
    _end.x = nx; _end.y = ny; _end.z = nz

    // MANDATORY: Building / structure / bridge self-destruct!
    // Short-circuit before surfaceContact / floorAt and pass knownObs to eliminate
    // the redundant second obstruction() raycast inside surfaceContact().
    const obs = obstruction(_prev, _end, 0.25, state.damageChunks, state.airspace)
    if (obs < 1) {
      pod.hp = 0
      emit(state, 'podBreak', owner, target.id, { x: nx, y: ny, z: nz }, { weapon: 6, combo: 2 })
      continue
    }
    const surf = surfaceContact(state, _prev, _end, now, obs)
    if (surf) {
      pod.hp = 0
      emit(state, 'podBreak', owner, target.id, { x: surf.x, y: surf.y, z: surf.z }, { weapon: 6, combo: 2 })
      continue
    }
    const roofY = floorAt(nx, nz, 0.35, state.damageChunks, ny, 0.8, state.airspace)
    if (roofY > ny + 0.05) {
      pod.hp = 0
      emit(state, 'podBreak', owner, target.id, { x: nx, y: ny, z: nz }, { weapon: 6, combo: 2 })
      continue
    }

    pod.vx = (nx - _prev.x) * invDt
    pod.vy = (ny - _prev.y) * invDt
    pod.vz = (nz - _prev.z) * invDt
    pod.x = nx; pod.y = ny; pod.z = nz
    pod.yaw = Math.atan2(tc.x - nx, -(tc.z - nz))
    pod.pitch = Math.atan2(tc.y - ny, Math.max(1e-4, Math.hypot(tc.x - nx, tc.z - nz)))

    // Low non-fatal chip pokes (~9 dmg/hit every ~0.9s, capped per cycle & non-lethal).
    if (now >= pod.nextFireAt - 1e-8) {
      pod.nextFireAt += DRAGOON_SWARM_POKE_INTERVAL
      if (!target.invuln && pod.cycleTracker.dealt < DRAGOON_SWARM_MAX_CYCLE_DAMAGE) {
        const podOrigin = { x: pod.x, y: pod.y, z: pod.z }
        emit(state, 'podFire', owner, target.id, podOrigin, { weapon: 6, hand: pod.index, combo: 1 })
        if (obstruction(podOrigin, tc, 0, state.damageChunks, state.airspace) >= 1) {
          pod.cycleTracker.dealt += DRAGOON_SWARM_POKE_DAMAGE
          strikes.push({
            p: owner,
            q: target,
            power: DRAGOON_SWARM_POKE_DAMAGE,
            weapon: 6,
            origin: podOrigin,
            nonFatal: true
          })
        }
      }
    }

    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
}
