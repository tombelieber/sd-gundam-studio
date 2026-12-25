import { getSharedRoadPrimitives, releaseSharedRoadPrimitiveUser } from './road-vehicle-layout.mjs'
import { roadIndex } from './roads-index.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { isLand } from './shore.mjs'
import { DECK_X, DECK_Z } from './cover-layout.mjs'

// Phase 3 global chunk ID range (wire-safe within 300,000 .. 399,999).
export const ROAD_CRATER_ID_BASE = 300_000
export const CRATER_CELL = 5
export const CRATER_ORIGIN_X = -750
export const CRATER_ORIGIN_Z = -600
export const CRATER_GRID_W = 300
export const CRATER_GRID_D = 240
export const ROAD_CRATER_ID_END = ROAD_CRATER_ID_BASE + CRATER_GRID_W * CRATER_GRID_D // 372,000

export const ROAD_CRATER_HP = 60
export const ROAD_CRATER_RESPAWN_MS = 45_000
export const ROAD_CRATER_FADE_S = 0.6

export function craterRespawnScale(damageRow, simTime) {
  if (!damageRow || damageRow[1] >= ROAD_CRATER_HP) return 1
  if (!Number.isFinite(damageRow[3]) || !Number.isFinite(simTime)) return 1
  const elapsed = simTime - damageRow[3]
  if (elapsed < 0 || elapsed >= ROAD_CRATER_FADE_S) return 1
  const u = elapsed / ROAD_CRATER_FADE_S
  return Math.max(0.001, u * u * (3 - 2 * u))
}

export function isRoadCraterId(id) {
  return Number.isSafeInteger(id) && id >= ROAD_CRATER_ID_BASE && id < ROAD_CRATER_ID_END
}

export function roadCraterIdAt(x, z) {
  const gx = Math.floor((x - CRATER_ORIGIN_X) / CRATER_CELL)
  const gz = Math.floor((z - CRATER_ORIGIN_Z) / CRATER_CELL)
  if (gx < 0 || gx >= CRATER_GRID_W || gz < 0 || gz >= CRATER_GRID_D) return 0
  return ROAD_CRATER_ID_BASE + gz * CRATER_GRID_W + gx
}

export function roadCraterById(id) {
  if (!isRoadCraterId(id)) return null
  const idx = id - ROAD_CRATER_ID_BASE
  const gx = idx % CRATER_GRID_W
  const gz = (idx / CRATER_GRID_W) | 0
  const x = CRATER_ORIGIN_X + (gx + 0.5) * CRATER_CELL
  const z = CRATER_ORIGIN_Z + (gz + 0.5) * CRATER_CELL
  const y = terrainHeight(x, z)
  return {
    id,
    building: 0,
    hp: ROAD_CRATER_HP,
    glass: false,
    faces: 63,
    crater: true,
    kind: 'road',
    subkind: 'asphalt',
    x,
    y: Number.isFinite(y) ? y : -1,
    z,
    w: 4.6,
    h: 1.6,
    d: 4.6
  }
}

function lowerBound(rows, id) {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid][0] < id) lo = mid + 1
    else hi = mid
  }
  return lo
}

function lookupDamage(rows, id) {
  if (!rows?.length) return 0
  const row = rows[lowerBound(rows, id)]
  return row?.[0] === id ? row[1] : 0
}

let cachedGroundRoads = null
function getGroundRoads() {
  if (!cachedGroundRoads) {
    const groundOnly = getSharedRoadPrimitives().network.filter(r => !r.elevated)
    cachedGroundRoads = roadIndex(groundOnly, false)
    releaseSharedRoadPrimitiveUser(4)
  }
  return cachedGroundRoads
}

export function prewarmRoadCraters() {
  getGroundRoads()
}

// Reuses obstruction()'s exact ground impact point `to` (zero ray marching).
export function firstRoadCrater(_from, to, damageChunks) {
  if (!to || !Number.isFinite(to.x + to.y + to.z)) return null
  if (Math.abs(to.x) <= DECK_X && Math.abs(to.z) <= DECK_Z) return null
  if (!isLand(to.x, to.z)) return null
  const roadY = getGroundRoads()(to.x, to.z, 0.35)
  if (!Number.isFinite(roadY) || Math.abs(to.y - roadY) > 0.65) return null
  const id = roadCraterIdAt(to.x, to.z)
  if (!id || lookupDamage(damageChunks, id) >= ROAD_CRATER_HP) return null
  return {
    id,
    t: 1,
    x: to.x,
    y: roadY,
    z: to.z,
    crater: true,
    kind: 'road',
    subkind: 'asphalt'
  }
}
