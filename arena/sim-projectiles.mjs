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
export const DRAGOON_SWARM_DURATION = 5.5
export const DRAGOON_SWARM_RADIUS = 3.8
export const DRAGOON_SWARM_POKE_INTERVAL = 0.9
export const DRAGOON_SWARM_POKE_DAMAGE = 9
export const DRAGOON_SWARM_MAX_CYCLE_DAMAGE = 180
export const DRAGOON_FOLLOW_DURATION = 0.55
export const DRAGOON_POD_HIT_RADIUS = 0.95
export const DRAGOON_SABER_HIT_RADIUS = 4.8

const PILOT_HIT_RADIUS = 1.55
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

function distToSegmentSq(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const lenSq = abx * abx + aby * aby + abz * abz
  let t = 0
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
  }
  const cx = ax + abx * t - px
  const cy = ay + aby * t - py
  const cz = az + abz * t - pz
  return { d2: cx * cx + cy * cy + cz * cz, t }
}

function normalize(x, y, z) {
  const len = Math.hypot(x, y, z)
  if (len < 1e-6) return { x: 0, y: 0, z: -1 }
  return { x: x / len, y: y / len, z: z / len }
}

export function spawnProjectile(state, p, weapon, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = PROJECTILE_SPEEDS[weapon] ?? 195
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
    splash: weapon === 8,
    maxDist,
    traveled: 0,
    life: 0,
    maxLife: (maxDist / speed) + 0.12
  }
  state[PROJ_SYM].push(proj)
  syncPublicArrays(state)
  return proj
}

function followOffset(owner, index) {
  const side = index < 4 ? -1 : 1
  const slot = index % 4
  const lateral = side * (2.2 + slot * 0.95)
  const up = 1.6 + (slot % 2) * 1.1 + (slot >= 2 ? 0.85 : 0)
  const back = 0.6 + slot * 0.45
  const sin = Math.sin(owner.yaw || 0)
  const cos = Math.cos(owner.yaw || 0)
  // Forward = (sin, 0, -cos), Right = (cos, 0, sin)
  return {
    x: owner.x + cos * lateral - sin * back,
    y: owner.y + up,
    z: owner.z + sin * lateral + cos * back
  }
}

export function spawnDragoonFollow(state, p, targets, spec) {
  ensureCombat2Containers(state)
  const pods = state[POD_SYM].filter(pod => !(pod.owner === p.id && pod.mode === 0))
  const list = Array.isArray(targets) ? targets : []
  const now = state.time
  const ownerOrigin = center(p)
  const beamsPerTarget = list.length ? list.map((_, i) => Math.floor((DRAGOON_COUNT + list.length - 1 - i) / list.length)) : []
  let assigned = 0
  let targetIdx = 0
  let remainForTarget = beamsPerTarget[0] ?? 0
  const fallbackAim = {
    x: ownerOrigin.x + Math.sin(p.yaw || 0) * Math.cos(p.pitch || 0) * spec.range,
    y: ownerOrigin.y + Math.sin(p.pitch || 0) * spec.range,
    z: ownerOrigin.z - Math.cos(p.yaw || 0) * Math.cos(p.pitch || 0) * spec.range
  }
  for (let i = 0; i < DRAGOON_COUNT; i++) {
    let q = null
    if (list.length) {
      while (targetIdx < list.length && remainForTarget <= 0) {
        targetIdx++
        remainForTarget = beamsPerTarget[targetIdx] ?? 0
      }
      q = list[targetIdx] ?? null
      remainForTarget--
    }
    const pos = followOffset(p, i)
    const pod = {
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: q?.id ?? -1,
      targetObj: q ?? null,
      targetDeaths: q?.deaths ?? 0,
      index: i,
      mode: 0,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      px: pos.x,
      py: pos.y,
      pz: pos.z,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + DRAGOON_FOLLOW_DURATION,
      nextFireAt: now + spec.flight,
      fired: false,
      power: spec.power / DRAGOON_COUNT,
      origin: { ...pos },
      aimAt: q ? center(q) : fallbackAim,
      angle: (i / DRAGOON_COUNT) * Math.PI * 2
    }
    pods.push(pod)
    emit(state, 'podFire', p, q?.id ?? -1, { x: pos.x, y: pos.y, z: pos.z }, { weapon: 6, hand: i, combo: 0 })
    assigned++
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emit(state, 'dragoon', p, list[0]?.id ?? -1, ownerOrigin, { weapon: 6, combo: 0 })
  return assigned
}

export function spawnDragoonSwarm(state, p, target) {
  ensureCombat2Containers(state)
  // Clear only prior active swarm pods from this owner so all 8 deploy cleanly.
  const pods = state[POD_SYM].filter(pod => !(pod.owner === p.id && pod.mode === 1))
  const now = state.time
  const tCenter = center(target)
  const ownerOrigin = center(p)
  const cycleToken = nextEntityId(state)
  const cycleTracker = { dealt: 0 }
  for (let i = 0; i < DRAGOON_COUNT; i++) {
    const angle = (i / DRAGOON_COUNT) * Math.PI * 2
    const x = tCenter.x + Math.cos(angle) * DRAGOON_SWARM_RADIUS
    const y = tCenter.y + Math.sin(angle * 2) * 1.1
    const z = tCenter.z + Math.sin(angle) * DRAGOON_SWARM_RADIUS
    const pod = {
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: target.id,
      targetObj: target,
      targetDeaths: target.deaths ?? 0,
      index: i,
      mode: 1,
      cycleToken,
      cycleTracker,
      x,
      y,
      z,
      px: x,
      py: y,
      pz: z,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + DRAGOON_SWARM_DURATION,
      // Stagger initial pokes evenly across the 8 pods (~0.9s cadence per pod).
      nextFireAt: now + 0.25 + (i / DRAGOON_COUNT) * DRAGOON_SWARM_POKE_INTERVAL,
      angle,
      orbitSpeed: 2.35 + (i % 2) * 0.25,
      elevPhase: i * 0.785
    }
    pods.push(pod)
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emit(state, 'dragoon', p, target.id, ownerOrigin, { weapon: 6, combo: 1 })
  return DRAGOON_COUNT
}

export function damagePodsAlongSegment(state, attacker, from, to, damage, radius = DRAGOON_POD_HIT_RADIUS, reasonCode = 0, singleHit = true) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  const keep = []
  let consumed = false
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (consumed || pod.team === attacker.team || pod.hp <= 0) {
      keep.push(pod)
      continue
    }
    const { d2 } = distToSegmentSq(pod.x, pod.y, pod.z, from.x, from.y, from.z, to.x, to.y, to.z)
    if (d2 > radius * radius) {
      keep.push(pod)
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
    keep.push(pod)
  }
  state[POD_SYM] = keep
  syncPublicArrays(state)
  return destroyed
}

export function damagePodsInRadius(state, attacker, origin, radius, damage, reasonCode = 1) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  const keep = []
  const r2 = radius * radius
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.team === attacker.team || pod.hp <= 0) {
      keep.push(pod)
      continue
    }
    const dx = pod.x - origin.x, dy = pod.y - origin.y, dz = pod.z - origin.z
    if (dx * dx + dy * dy + dz * dz > r2) {
      keep.push(pod)
      continue
    }
    pod.hp -= damage
    if (pod.hp <= 0) {
      destroyed++
      attacker.boost = Math.min(100, (attacker.boost ?? 0) + 8)
      emit(state, 'podBreak', attacker, pod.owner, { x: pod.x, y: pod.y, z: pod.z }, { weapon: 6, combo: reasonCode })
      continue
    }
    keep.push(pod)
  }
  state[POD_SYM] = keep
  syncPublicArrays(state)
  return destroyed
}

function addSplashStrikes(state, p, at, origin, weapon, power, excludeId, strikes) {
  const near = {
    x: at.x + (origin.x - at.x) * 0.001,
    y: at.y + (origin.y - at.y) * 0.001,
    z: at.z + (origin.z - at.z) * 0.001
  }
  for (const other of state.players) {
    if (!other || other.vacant || other.id === excludeId || other.team === p.team || !other.hp || other.invuln) continue
    const to = center(other)
    const d = range(at, to)
    if (d >= 7) continue
    if (obstruction(origin, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (obstruction(near, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (bodyBetween(state, origin, to)) continue
    strikes.push({ p, q: other, weapon, origin, power: Math.ceil(power * 0.7 * (1 - d / 7)) })
  }
}

export function stepProjectiles(state, dt, strikes, impacts) {
  const list = state[PROJ_SYM]
  if (!list?.length) return
  const next = []
  const now = state.time
  for (let i = 0; i < list.length; i++) {
    const proj = list[i]
    const owner = state.players[proj.owner]
    if (!owner || owner.vacant) continue
    proj.life += dt
    if (proj.life > proj.maxLife || proj.traveled >= proj.maxDist) continue

    // Homing update (only while Red-Lock tracking is active & target is not in Step-Cut).
    if (proj.tracking && proj.target >= 0) {
      const target = state.players[proj.target]
      if (!target || target.vacant || target.hp <= 0 || target.invuln || target.team === proj.team) {
        proj.tracking = false
        proj.target = -1
      } else if ((target.evadeUntil ?? 0) > now) {
        proj.tracking = false
        proj.target = -1
        emit(state, 'evade', target, proj.owner, center(target), { weapon: proj.weapon })
      } else {
        const tc = center(target)
        const desired = normalize(tc.x - proj.x, tc.y - proj.y, tc.z - proj.z)
        const cur = normalize(proj.vx, proj.vy, proj.vz)
        const blend = Math.min(1, TURN_RATE_HOMING * dt)
        const nd = normalize(
          cur.x + (desired.x - cur.x) * blend,
          cur.y + (desired.y - cur.y) * blend,
          cur.z + (desired.z - cur.z) * blend
        )
        proj.vx = nd.x * proj.speed
        proj.vy = nd.y * proj.speed
        proj.vz = nd.z * proj.speed
      }
    }

    const prev = { x: proj.x, y: proj.y, z: proj.z }
    proj.px = prev.x; proj.py = prev.y; proj.pz = prev.z
    const rawStepX = proj.vx * dt, rawStepY = proj.vy * dt, rawStepZ = proj.vz * dt
    const rawSegLen = Math.hypot(rawStepX, rawStepY, rawStepZ)
    const remain = proj.maxDist - proj.traveled
    if (remain <= 1e-4) continue
    const clip = rawSegLen > remain ? remain / rawSegLen : 1
    const stepX = rawStepX * clip, stepY = rawStepY * clip, stepZ = rawStepZ * clip
    const segLen = rawSegLen * clip
    const end = { x: prev.x + stepX, y: prev.y + stepY, z: prev.z + stepZ }

    // 1. World obstacle / structure / prop swept check.
    const obsT = obstruction(prev, end, 0, state.damageChunks, state.airspace)
    const bodyHit = bodyBetween(state, prev, end, now)
    let worldT = obsT < 1 ? obsT : Infinity
    if (bodyHit && bodyHit.t < worldT) worldT = bodyHit.t

    // 2. Check enemy pilot collision along swept segment (generous hurtbox magnetism).
    const hitRadius = proj.aimAssist ? AIM_ASSIST_HIT_RADIUS : PILOT_HIT_RADIUS
    const hitRadiusSq = hitRadius * hitRadius
    let hitPilot = null
    let bestPilotT = worldT
    for (const q of state.players) {
      if (!q || q.vacant || q.team === proj.team || q.hp <= 0 || q.invuln) continue
      const qc = center(q)
      const { d2, t } = distToSegmentSq(qc.x, qc.y, qc.z, prev.x, prev.y, prev.z, end.x, end.y, end.z)
      if (d2 <= hitRadiusSq && t < bestPilotT) {
        bestPilotT = t
        hitPilot = q
      }
    }

    // 3. Check enemy DRAGOON pod shoot-down before reaching target.
    if (state[POD_SYM]?.length) {
      const podHitEnd = hitPilot
        ? { x: prev.x + stepX * bestPilotT, y: prev.y + stepY * bestPilotT, z: prev.z + stepZ * bestPilotT }
        : worldT < 1
          ? { x: prev.x + stepX * worldT, y: prev.y + stepY * worldT, z: prev.z + stepZ * worldT }
          : end
      const broke = damagePodsAlongSegment(state, owner, prev, podHitEnd, proj.power, DRAGOON_POD_HIT_RADIUS, 0, true)
      if (broke > 0) continue
    }

    if (hitPilot) {
      const hitAt = {
        x: prev.x + stepX * bestPilotT,
        y: prev.y + stepY * bestPilotT,
        z: prev.z + stepZ * bestPilotT
      }
      strikes.push({
        p: owner,
        q: hitPilot,
        power: proj.power,
        weapon: proj.weapon,
        origin: proj.origin,
        push: proj.push
      })
      if (proj.splash) addSplashStrikes(state, owner, hitAt, proj.origin, proj.weapon, proj.power, hitPilot.id, strikes)
      continue
    }

    if (worldT < 1) {
      const hitAt = {
        x: prev.x + stepX * worldT,
        y: prev.y + stepY * worldT,
        z: prev.z + stepZ * worldT
      }
      contact(state, impacts, owner, proj.weapon, prev, end, 1, 1, false)
      if (proj.splash) addSplashStrikes(state, owner, hitAt, proj.origin, proj.weapon, proj.power, -1, strikes)
      continue
    }

    proj.x = end.x
    proj.y = end.y
    proj.z = end.z
    proj.traveled += segLen
    next.push(proj)
  }
  state[PROJ_SYM] = next
  syncPublicArrays(state)
}

export function stepDragoonPods(state, dt, strikes, impacts) {
  const pods = state[POD_SYM]
  if (!pods?.length) return
  const now = state.time
  const next = []
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.hp <= 0 || now >= pod.expiresAt) continue
    const owner = state.players[pod.owner]
    if (!owner || owner.vacant || owner.hp <= 0) continue

    if (pod.mode === 0) {
      // Mode 1: Follow Fire formation near owner.
      const desired = followOffset(owner, pod.index)
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.x = desired.x; pod.y = desired.y; pod.z = desired.z
      if (!pod.fired && now >= pod.nextFireAt - 1e-8) {
        pod.fired = true
        const q = pod.target >= 0 ? state.players[pod.target] : null
        const podOrigin = { x: pod.x, y: pod.y, z: pod.z }
        if (q && q === pod.targetObj && q.deaths === pod.targetDeaths && !q.vacant && q.hp > 0 && !q.invuln && q.team !== pod.team) {
          const qc = center(q)
          if (obstruction(podOrigin, qc, 0, state.damageChunks, state.airspace) >= 1) {
            if (!contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144, 1, true)) {
              strikes.push({ p: owner, q, power: pod.power, weapon: 6, origin: podOrigin })
            }
          } else {
            contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144)
          }
        } else if (pod.aimAt) {
          contact(state, impacts, owner, 6, podOrigin, pod.aimAt, pod.power / 144)
        }
      }
      next.push(pod)
      continue
    }

    // Mode 2: Lock-On Swarm ("蒼蠅模式") — orbit target at ~3.8u radius for 5.5s.
    const target = state.players[pod.target]
    if (!target || target !== pod.targetObj || target.deaths !== pod.targetDeaths || target.vacant || target.hp <= 0) continue

    const tc = center(target)
    const prev = { x: pod.x, y: pod.y, z: pod.z }
    pod.px = prev.x; pod.py = prev.y; pod.pz = prev.z
    pod.angle += pod.orbitSpeed * dt
    const nx = tc.x + Math.cos(pod.angle) * DRAGOON_SWARM_RADIUS
    const ny = tc.y + Math.sin(pod.angle * 1.7 + pod.elevPhase) * 1.15
    const nz = tc.z + Math.sin(pod.angle) * DRAGOON_SWARM_RADIUS
    const end = { x: nx, y: ny, z: nz }

    // MANDATORY: Building / structure / bridge self-destruct!
    const obs = obstruction(prev, end, 0.25, state.damageChunks, state.airspace)
    const surf = obs >= 1 ? surfaceContact(state, prev, end, now) : null
    const roofY = floorAt(nx, nz, 0.35, state.damageChunks, ny, 0.8, state.airspace)
    if (obs < 1 || surf || roofY > ny + 0.05) {
      const hitAt = surf ? { x: surf.x, y: surf.y, z: surf.z } : end
      pod.hp = 0
      emit(state, 'podBreak', owner, target.id, hitAt, { weapon: 6, combo: 2 })
      continue
    }

    pod.x = nx; pod.y = ny; pod.z = nz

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

    next.push(pod)
  }
  state[POD_SYM] = next
  syncPublicArrays(state)
}
