import { chunkById, gridForId } from './chunk-layout.mjs'
import { applyDamage, chunkDamage } from './destruction.mjs'
import {
  BOAT_HEIGHT, PEAK_TRAM_COUNT, PEAK_TRAM_HP,
  boatChunkId, boatHp, peakTramChunkId
} from './dynamic-destructibles.mjs'
import { hulls, lanes } from './boats-routes.mjs'
import { seaLevel } from './water-height.mjs'
import { tramBody, tramMotion } from './tram-motion.mjs'
import { PARKED_BUSES, getHeadlessTraffic, sampleRoadCarPose } from './road-vehicle-layout.mjs'
import { damageRow } from './impact-body.mjs'
import { displace } from './sim-flight.mjs'
import { respawnDelay } from './sim-constants.mjs'
import {
  buildingFootprint, cellStanding, collapseTilt, deterministicSeed
} from './rubble-mounds-field.mjs'

const TOWER_GRAVITY = 9.81
const MAX_ACTIVE_HAZARDS = 24
const MAX_DYNAMIC_WRECKS_PER_IMPACT = 24
const EVENT_LIMIT = 32
const CRUSH_WEAPON = 8

// WeakMap keyed by simulation state -> automatic GC on match reset, zero leaks,
// and invisible to structuredClone / wire snapshots.
const stateHazards = new WeakMap()

// Reusable scratch pose objects (zero GC during impact checks).
const boatPose = { x: 0, z: 0, dx: 0, dz: 1, speed: 0 }
const carPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, heading: 1, s: 0, phase: 0, length: 0 }
const tramMotionPose = {}
const tramBodyPose = {}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function pilotAlreadyHit(h, pilotId) {
  if (pilotId >= 0 && pilotId < 128) {
    return (h.hitMask[pilotId >>> 5] & (1 << (pilotId & 31))) !== 0
  }
  return h.hitExtra ? h.hitExtra.has(pilotId) : false
}

function markPilotHit(h, pilotId) {
  if (pilotId >= 0 && pilotId < 128) {
    h.hitMask[pilotId >>> 5] |= 1 << (pilotId & 31)
    return
  }
  if (!h.hitExtra) h.hitExtra = new Set()
  h.hitExtra.add(pilotId)
}

function insideImpactFootprint(h, px, py, pz, margin = 0) {
  if (py < h.ground - 3.5 - margin || py > h.impactCeiling + margin) return false
  const dx = px - h.x, dz = pz - h.z
  const along = dx * h.dirX + dz * h.dirZ
  if (along < -h.halfAlong - 2.0 - margin || along > h.halfAlong + h.reach + margin) return false
  const across = -dx * h.dirZ + dz * h.dirX
  return Math.abs(across) <= h.halfAcross + 2.2 + margin
}

// Compute a deterministic falling-building hazard envelope matching
// demolition-effects-tower.mjs tilt() direction & 1G hinged fall physics.
export function computeCollapseHazard(g, rawStart, rawEnd, damageChunks, now, attackerId = -1, cells = null) {
  if (!g || g.site.kind || g.ny < 2 || g.landmark?.key === 'wheel') return null

  let fullStart = -1, fullLayers = 0
  for (let j = rawStart; j <= rawEnd; j++) {
    const base = g.base + j * g.stride
    let standing = false
    for (let i = 0; i < g.stride; i++) {
      if (g.columns?.[i] === 0) continue
      if (cellStanding(g, base + i, damageChunks)) {
        standing = true
        break
      }
    }
    if (!standing) {
      if (fullStart < 0) fullStart = j
      fullLayers++
    } else if (fullStart >= 0) break
  }

  let startLayer, layers, x, z, width, depth, angle
  if (fullLayers > 0) {
    const fp = buildingFootprint(g)
    x = fp.x
    z = fp.z
    width = fp.width
    depth = fp.depth
    startLayer = fullStart
    layers = fullLayers
    angle = collapseTilt(g, fullStart, damageChunks, x, z)
  } else {
    // Partial wing / cantilever collapse matching demolition-effects-tower.mjs.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    let minL = Infinity, maxL = -Infinity, found = 0, unsupportedBase = false
    const visit = id => {
      if (id < g.base || id >= g.end) return
      const row = damageRow(damageChunks, id)
      if (!row || row[1] < g.hp || row[2]) return
      const k = id - g.base, layer = Math.floor(k / g.stride)
      if (layer < rawStart || layer > rawEnd) return
      const col = k % g.stride
      if (g.columns?.[col] === 0) return
      if (layer > 0 && !cellStanding(g, id - g.stride, damageChunks)) unsupportedBase = true
      const cx = col % g.nx, cz = Math.floor(col / g.nx)
      if (cx < minX) minX = cx
      if (cx > maxX) maxX = cx
      if (cz < minZ) minZ = cz
      if (cz > maxZ) maxZ = cz
      if (layer < minL) minL = layer
      if (layer > maxL) maxL = layer
      found++
    }
    if (cells?.length) {
      for (let i = 0; i < cells.length; i++) visit(cells[i])
    } else {
      for (let j = rawStart; j <= rawEnd; j++) {
        const base = g.base + j * g.stride
        for (let i = 0; i < g.stride; i++) visit(base + i)
      }
    }
    if (!found || (minL > 0 && !unsupportedBase && maxL === minL)) return null
    width = (maxX - minX + 1) * g.cw
    depth = (maxZ - minZ + 1) * g.cd
    x = g.left + (minX + maxX + 1) * 0.5 * g.cw
    z = g.back + (minZ + maxZ + 1) * 0.5 * g.cd
    let sx = 0, sz = 0, sc = 0
    const base = g.base + minL * g.stride
    for (let i = 0; i < g.stride; i++) {
      if (g.columns?.[i] === 0 || !cellStanding(g, base + i, damageChunks)) continue
      sx += g.left + (i % g.nx + 0.5) * g.cw
      sz += g.back + (Math.floor(i / g.nx) + 0.5) * g.cd
      sc++
    }
    const ux = sc ? x - sx / sc : 0, uz = sc ? z - sz / sc : 0
    angle = Math.hypot(ux, uz) > 0.02 ? Math.atan2(uz, ux) : collapseTilt(g, minL, damageChunks, x, z)
    startLayer = minL
    layers = maxL - minL + 1
  }

  const totalH = Math.max(g.ch, layers * g.ch)
  const baseY = g.ground + startLayer * g.ch
  const dirX = Math.cos(angle), dirZ = Math.sin(angle)
  const halfAlong = 0.5 * (Math.abs(dirX) * width + Math.abs(dirZ) * depth)
  const halfAcross = 0.5 * (Math.abs(dirZ) * width + Math.abs(dirX) * depth)
  const reach = Math.min(82, Math.max(4, totalH * 0.82))

  // Phase 1 hinge & Phase 2 1G fall time matching demolition-effects-tower/body.
  const tip = 0.13 + 0.075 * deterministicSeed(g.id + 46)
  const hinge = clamp(0.60 + 0.042 * Math.sqrt(totalH) + 0.05 * deterministicSeed(g.id + 47), 0.72, 1.02)
  const dropDist = Math.max(3, startLayer * g.ch + 0.35 * totalH)
  const fallTime = clamp(Math.sqrt(2 * dropDist / TOWER_GRAVITY), 0.65, 2.85)
  const startAt = Number.isFinite(now) ? now : 0
  const sweepAt = startAt + hinge
  const impactAt = sweepAt + fallTime
  const endAt = impactAt + Math.min(1.1, 0.45 + 0.008 * totalH)

  // World AABB enclosing the entire impact footprint for fast broad-phase culling.
  const backExt = halfAlong + 2.5
  const fwdExt = halfAlong + reach + 2.5
  const sideExt = halfAcross + 2.8
  const c0x = x - dirX * backExt, c0z = z - dirZ * backExt
  const c1x = x + dirX * fwdExt, c1z = z + dirZ * fwdExt
  const minX = Math.min(c0x, c1x) - Math.abs(dirZ) * sideExt
  const maxX = Math.max(c0x, c1x) + Math.abs(dirZ) * sideExt
  const minZ = Math.min(c0z, c1z) - Math.abs(dirX) * sideExt
  const maxZ = Math.max(c0z, c1z) + Math.abs(dirX) * sideExt

  return {
    buildingId: g.id,
    startLayer,
    layers,
    x,
    z,
    ground: g.ground,
    baseY,
    width,
    depth,
    totalH,
    angle,
    dirX,
    dirZ,
    halfAlong,
    halfAcross,
    reach,
    tip,
    hinge,
    startAt,
    sweepAt,
    impactAt,
    endAt,
    impactCeiling: g.ground + Math.max(8, Math.min(18, totalH * 0.28)),
    minX,
    maxX,
    minZ,
    maxZ,
    attackerId,
    impacted: false,
    hitMask: new Uint32Array(4),
    hitExtra: null
  }
}

function getQueue(state, create) {
  let q = stateHazards.get(state)
  if (!q && create) {
    q = { items: [], lastTime: state.time ?? 0 }
    stateHazards.set(state, q)
  }
  return q
}

// Register server-side falling-building hazard envelopes from cascaded
// secondary structural failures emitted by resolveStructures().
export function registerCollapseHazards(state, failures) {
  if (!state || !failures?.length || !state.damageChunks?.length) return 0
  const byBuilding = new Map()
  for (let i = 0; i < failures.length; i++) {
    const entry = failures[i]
    const id = typeof entry === 'number' ? entry : entry.id
    const g = gridForId(id)
    if (!g || g.site.kind || g.ny < 2 || g.landmark?.key === 'wheel') continue
    const layer = Math.floor((id - g.base) / g.stride)
    let span = byBuilding.get(g.id)
    if (!span) {
      span = { g, minLayer: layer, maxLayer: layer, attackerId: entry?.impact?.p?.id ?? -1, cells: [id] }
      byBuilding.set(g.id, span)
    } else {
      if (layer < span.minLayer) span.minLayer = layer
      if (layer > span.maxLayer) span.maxLayer = layer
      span.cells.push(id)
    }
  }
  if (!byBuilding.size) return 0

  const queue = getQueue(state, true)
  const now = state.time ?? 0
  queue.lastTime = now
  let added = 0
  for (const { g, minLayer, maxLayer, attackerId, cells } of byBuilding.values()) {
    const hazard = computeCollapseHazard(g, minLayer, maxLayer, state.damageChunks, now, attackerId, cells)
    if (!hazard) continue
    // Deduplicate active hazard for the same collapsing section.
    let duplicate = false
    for (let i = 0; i < queue.items.length; i++) {
      const ex = queue.items[i]
      if (ex.buildingId === hazard.buildingId && Math.abs(ex.startLayer - hazard.startLayer) <= 1) {
        duplicate = true
        break
      }
    }
    if (duplicate) continue
    if (queue.items.length >= MAX_ACTIVE_HAZARDS) {
      queue.items.shift()
    }
    queue.items.push(hazard)
    added++
  }
  return added
}

function wreckDynamic(state, h, id, hp, x, y, z) {
  if (chunkDamage(state.damageChunks, id) >= hp) return false
  const broken = applyDamage(state, id, hp, { weapon: CRUSH_WEAPON, pressure: true })
  if (!broken.length) return false
  if (state.events && state.events.length < EVENT_LIMIT) {
    state.events.push({
      type: 'fracture',
      id: h.attackerId >= 0 ? h.attackerId : 0,
      target: id,
      weapon: CRUSH_WEAPON,
      x,
      y,
      z,
      amount: hp,
      blocked: 0
    })
  }
  return true
}

function crushDynamicTraffic(state, h) {
  const tSim = Number.isFinite(state.time) ? state.time : 0
  let wrecked = 0

  // 1. Harbour vessels (ferries, junks, tugs, barges) near waterfront collapse.
  if (h.ground <= seaLevel + 9) {
    for (let i = 0; i < lanes.length && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; i++) {
      const lane = lanes[i]
      lane.sample(tSim, boatPose)
      const margin = (hulls[lane.type]?.length ?? 6) * 0.5
      if (boatPose.x + margin < h.minX || boatPose.x - margin > h.maxX ||
          boatPose.z + margin < h.minZ || boatPose.z - margin > h.maxZ) continue
      if (!insideImpactFootprint(h, boatPose.x, seaLevel, boatPose.z, margin)) continue
      const id = boatChunkId(i)
      const hp = boatHp(lane.type)
      const bh = BOAT_HEIGHT[lane.type] ?? 2.2
      if (wreckDynamic(state, h, id, hp, boatPose.x, seaLevel + bh * 0.5, boatPose.z)) wrecked++
    }
  }

  // 2. Road traffic, parked Central buses & Ding Ding Island Trams.
  if (h.ground <= 14 && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT) {
    for (let i = 0; i < PARKED_BUSES.length && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; i++) {
      const b = PARKED_BUSES[i]
      if (b.x + 1.5 < h.minX || b.x - 1.5 > h.maxX || b.z + 1.5 < h.minZ || b.z - 1.5 > h.maxZ) continue
      if (!insideImpactFootprint(h, b.x, b.y, b.z, 1.4)) continue
      if (wreckDynamic(state, h, b.chunkId, b.hp, b.x, b.y + 0.45, b.z)) wrecked++
    }

    const traffic = getHeadlessTraffic()
    const flows = (state.airspace && !state.airspace.clash) ? traffic.flightRoutes : traffic.baseRoutes
    const scanRoutes = (routes, isTram) => {
      for (let r = 0; r < routes.length && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; r++) {
        const route = routes[r]
        if (route.right + 2 < h.minX || route.left - 2 > h.maxX ||
            route.bottom + 2 < h.minZ || route.top - 2 > h.maxZ) continue
        const cars = route.cars
        for (let c = 0; c < cars.length && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; c++) {
          const car = cars[c]
          sampleRoadCarPose(route, car, tSim, carPose)
          if (isTram && Math.abs(carPose.x) > 613) continue
          if (carPose.x + 1.6 < h.minX || carPose.x - 1.6 > h.maxX ||
              carPose.z + 1.6 < h.minZ || carPose.z - 1.6 > h.maxZ) continue
          if (!insideImpactFootprint(h, carPose.x, carPose.y, carPose.z, isTram ? 1.2 : 1.0)) continue
          const hy = isTram ? 0.6 : car.bus ? 0.5 : 0.24
          if (wreckDynamic(state, h, car.chunkId, car.hp, carPose.x, carPose.y + hy, carPose.z)) wrecked++
        }
      }
    }
    scanRoutes(traffic.trams, true)
    scanRoutes(flows, false)
  }

  // 3. Peak Tram along Victoria Peak corridor.
  if (wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT &&
      h.maxX >= -355 && h.minX <= -95 && h.maxZ >= 140 && h.minZ <= 475) {
    for (let lane = 0; lane < 2 && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; lane++) {
      tramMotion(tSim, lane, tramMotionPose)
      for (let unit = 0; unit < 2 && wrecked < MAX_DYNAMIC_WRECKS_PER_IMPACT; unit++) {
        tramBody(lane, tramMotionPose.s, unit, tramBodyPose)
        if (!insideImpactFootprint(h, tramBodyPose.x, tramBodyPose.y, tramBodyPose.z, 1.8)) continue
        const id = peakTramChunkId(lane, unit)
        if (wreckDynamic(state, h, id, PEAK_TRAM_HP, tramBodyPose.x, tramBodyPose.y + 0.36, tramBodyPose.z)) wrecked++
      }
    }
  }

  return wrecked
}

function strikePilot(state, h, p) {
  markPilotHit(h, p.id)

  // Compute strong outward + downward knockback impulse away from collapse mass.
  const massScale = clamp(h.totalH / 35, 0.65, 1.55)
  const rx = p.x - h.x, rz = p.z - h.z
  const dist = Math.hypot(rx, rz)
  let outX, outZ
  if (dist > 0.4) {
    // Blend radial outward vector with the building's forward lean momentum.
    const bx = rx / dist + h.dirX * 0.55
    const bz = rz / dist + h.dirZ * 0.55
    const bl = Math.hypot(bx, bz)
    outX = bl > 1e-4 ? bx / bl : h.dirX
    outZ = bl > 1e-4 ? bz / bl : h.dirZ
  } else {
    outX = h.dirX
    outZ = h.dirZ
  }

  const outSpeed = 18 * massScale
  const downSpeed = 14 * massScale
  displace(p, outX * 2.2 * massScale, outZ * 2.2 * massScale, -1.2 * massScale, state.damageChunks, state.airspace)
  p.vx = (p.vx || 0) + outX * outSpeed
  p.vz = (p.vz || 0) + outZ * outSpeed
  p.vy = Math.max(-35, Math.min(p.vy || 0, 0) - downSpeed)

  // Peaceful Flight (state.flight && !state.pvp): non-lethal knockback only!
  const lethalMode = Boolean(state.pvp || !state.flight)
  if (!lethalMode || p.invuln > 0) return

  const baseDamage = Math.round(clamp(85 + h.totalH * 3.2, 110, 320))
  const scale = p.shield > 0 ? 0.6 : 1
  const amount = Math.min(p.hp, Math.max(1, Math.round(baseDamage * scale)))
  p.hp -= amount

  const attacker = h.attackerId >= 0 ? state.players?.[h.attackerId] : null
  const enemyAttacker = attacker && attacker !== p && !attacker.vacant && (state.pvp || attacker.team !== p.team)
    ? attacker : null
  const sourceId = enemyAttacker ? enemyAttacker.id : p.id
  if (enemyAttacker) enemyAttacker.damage = (enemyAttacker.damage || 0) + amount

  state.events?.push({
    type: 'hit',
    id: sourceId,
    target: p.id,
    x: p.x,
    y: p.y + 1.6,
    z: p.z,
    amount,
    weapon: CRUSH_WEAPON,
    combo: 0,
    blocked: p.shield > 0 ? 1 : 0
  })

  if (p.hp <= 0) {
    p.deaths = (p.deaths || 0) + 1
    if (enemyAttacker) {
      enemyAttacker.kills = (enemyAttacker.kills || 0) + 1
      if (state.clash && state.score) state.score[enemyAttacker.team]++
    }
    p.respawn = respawnDelay
    p.shield = 0
    p.guard = 0
    p.dashing = false
    p.vx = p.vy = p.vz = 0
    p.target = -1
    state.events?.push({
      type: 'kill',
      id: sourceId,
      target: p.id,
      x: p.x,
      y: p.y + 1.6,
      z: p.z,
      weapon: CRUSH_WEAPON,
      combo: 0
    })
  }
}

// Advance all active falling-building hazards on the authoritative sim tick.
export function stepCollapseHazards(state, dt) {
  if (!state) return
  const queue = stateHazards.get(state)
  if (!queue || !queue.items.length) return

  const now = Number.isFinite(state.time) ? state.time : 0
  if (!state.damageChunks?.length || now < queue.lastTime - 1e-6) {
    queue.items.length = 0
    queue.lastTime = now
    return
  }
  queue.lastTime = now

  const items = queue.items
  const players = state.players
  for (let i = items.length - 1; i >= 0; i--) {
    const h = items[i]
    if (now >= h.endAt) {
      items.splice(i, 1)
      continue
    }
    if (now < h.sweepAt) continue

    if (now < h.impactAt) {
      // Dynamic mid-fall 3D tilted sweep along the lean vector.
      if (!players?.length) continue
      const u = clamp((now - h.sweepAt) / Math.max(0.01, h.impactAt - h.sweepAt), 0, 1)
      const u2 = u * u
      const theta = h.tip + (1.15 - h.tip) * u2
      const sinT = Math.sin(theta), cosT = Math.cos(theta)
      const fallY = h.baseY + (h.ground - h.baseY) * u2
      const maxAlong = h.halfAlong + h.totalH * sinT + 1.4
      for (let k = 0; k < players.length; k++) {
        const p = players[k]
        if (!p || p.vacant || !(p.hp > 0) || pilotAlreadyHit(h, p.id)) continue
        const dx = p.x - h.x, dz = p.z - h.z
        const along = dx * h.dirX + dz * h.dirZ
        if (along < -h.halfAlong - 1.4 || along > maxAlong) continue
        const across = -dx * h.dirZ + dz * h.dirX
        if (Math.abs(across) > h.halfAcross + 1.2) continue
        const py = p.y + 1.6 - fallY
        const axial = along * sinT + py * cosT
        if (axial < -1.6 || axial > h.totalH + 1.6) continue
        const perp = along * cosT - py * sinT
        if (Math.abs(perp) <= h.halfAlong + 1.35) {
          strikePilot(state, h, p)
        }
      }
      continue
    }

    // Ground impact: crush dynamic traffic/boats once, then strike any pilots
    // caught directly inside the ground impact footprint.
    if (!h.impacted) {
      h.impacted = true
      crushDynamicTraffic(state, h)
    }
    if (players?.length) {
      for (let k = 0; k < players.length; k++) {
        const p = players[k]
        if (!p || p.vacant || !(p.hp > 0) || pilotAlreadyHit(h, p.id)) continue
        if (insideImpactFootprint(h, p.x, p.y, p.z, 0.92)) {
          strikePilot(state, h, p)
        }
      }
    }
  }
}

export function activeCollapseHazards(state) {
  return stateHazards.get(state)?.items ?? []
}

export function clearCollapseHazards(state) {
  const queue = stateHazards.get(state)
  if (queue) queue.items.length = 0
}
