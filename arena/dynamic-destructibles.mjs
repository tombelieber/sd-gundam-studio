import { bodyRay, bodyContact } from './impact-body.mjs'
import { fallingPose, roadFalls } from './impact-traffic.mjs'
import { hulls, lanes } from './boats-routes.mjs'
import { seaLevel } from './water-height.mjs'
import { tramBody, tramMotion } from './tram-motion.mjs'
import {
  BUS_HP,
  DING_TRAM_HP,
  DING_TRAM_ID_BASE,
  PARKED_BUSES,
  TAXI_HP,
  VEHICLE_ID_BASE,
  getHeadlessTraffic,
  sampleRoadCarPose
} from './road-vehicle-layout.mjs'

export { DING_TRAM_ID_BASE, VEHICLE_ID_BASE, DING_TRAM_HP, BUS_HP, TAXI_HP }

// Phase 1 global chunk ID ranges (wire-safe within 1 .. 0x7fffffff).
export const DYNAMIC_ID_MIN = 100_000
export const BOAT_ID_BASE = 100_000
export const BOAT_ID_END = 101_000
export const PEAK_TRAM_ID_BASE = 101_000
export const PEAK_TRAM_ID_END = 101_100
export const DING_TRAM_ID_END = 102_000
export const VEHICLE_ID_END = 120_000
export const DYNAMIC_ID_MAX = 120_000

export const BOAT_HP = Object.freeze({
  junk: 90,
  tug: 110,
  ferry: 140,
  barge: 220
})
export const BOAT_HEIGHT = Object.freeze({
  junk: 2.6,
  tug: 1.8,
  ferry: 2.2,
  barge: 2.4
})
export const PEAK_TRAM_HP = 120

// Auto-respawn cooldowns (ms) for open-world & solo flight.
export const BOAT_RESPAWN_MS = 25_000
export const VEHICLE_RESPAWN_MS = 15_000

export const PEAK_TRAM_COUNT = 4

export function isDynamicId(id) {
  return Number.isSafeInteger(id) && id >= DYNAMIC_ID_MIN && id < DYNAMIC_ID_MAX
}

export function boatChunkId(laneIndex) {
  return BOAT_ID_BASE + laneIndex
}

export function peakTramChunkId(lane, unit) {
  return PEAK_TRAM_ID_BASE + lane * 2 + unit
}

export function boatHp(type) {
  return BOAT_HP[type] ?? 110
}

export function dynamicRespawnMs(id) {
  return id >= BOAT_ID_BASE && id < BOAT_ID_END ? BOAT_RESPAWN_MS : VEHICLE_RESPAWN_MS
}

function lowerBound(rows, id) {
  let low = 0, high = rows.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (rows[mid][0] < id) low = mid + 1
    else high = mid
  }
  return low
}

// O(log K) range check so renderers skip per-instance damage lookups when undamaged.
export function hasDamageInRange(rows, lo, hi) {
  if (!rows?.length || rows[0][0] >= hi || rows[rows.length - 1][0] < lo) return false
  for (let i = lowerBound(rows, lo); i < rows.length && rows[i][0] < hi; i++) {
    if (rows[i][1] > 0) return true
  }
  return false
}

const boatMeta = lanes.map((lane, i) => {
  const hull = hulls[lane.type]
  const h = BOAT_HEIGHT[lane.type] ?? 2.2
  return Object.freeze({
    id: BOAT_ID_BASE + i,
    building: 0,
    hp: boatHp(lane.type),
    glass: lane.type === 'ferry',
    faces: 63,
    dynamic: true,
    kind: 'boat',
    subkind: lane.type,
    x: 0, y: seaLevel + h * 0.5, z: 0,
    w: hull.beam, h, d: hull.length
  })
})

const peakTramMeta = Array.from({ length: PEAK_TRAM_COUNT }, (_, i) => Object.freeze({
  id: PEAK_TRAM_ID_BASE + i,
  building: 0,
  hp: PEAK_TRAM_HP,
  glass: true,
  faces: 63,
  dynamic: true,
  kind: 'peak-tram',
  subkind: 'peak-tram',
  x: 0, y: 0, z: 0,
  w: 0.62, h: 0.72, d: 3.3
}))

export function prewarmDynamicDestructibles(opts = undefined) {
  const traffic = getHeadlessTraffic()
  if (opts === true || opts?.includeFlight) void traffic.flightRoutes
}

export function dynamicChunkById(id) {
  if (!isDynamicId(id)) return null
  if (id < BOAT_ID_END) return boatMeta[id - BOAT_ID_BASE] ?? null
  if (id < PEAK_TRAM_ID_END) return peakTramMeta[id - PEAK_TRAM_ID_BASE] ?? null
  return getHeadlessTraffic().metaById.get(id) ?? null
}

const boatPose = { x: 0, z: 0, dx: 0, dz: 1, speed: 0 }
const mPose = {}
const bPose = {}
const carPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, heading: 1, s: 0, phase: 0, length: 0 }

// Weapon-only dynamic raycast against active Phase 1 targets at deterministic sim time.
export function firstDynamic(from, to, time, damageChunks, airspace) {
  const tSim = Number.isFinite(time) ? time : 0
  const ax = from.x, ay = from.y, az = from.z
  const dx = to.x - ax, dy = to.y - ay, dz = to.z - az
  const minY = Math.min(ay, to.y)
  const maxY = Math.max(ay, to.y)
  const minX = Math.min(ax, to.x)
  const maxX = Math.max(ax, to.x)
  const minZ = Math.min(az, to.z)
  const maxZ = Math.max(az, to.z)

  const peak=maxY >= 1.5 && minY <= 85 && maxX >= -355 && minX <= -95 && maxZ >= 140 && minZ <= 475
  if (minY>9.5 && !peak) return null
  const out = {t:Infinity}

  // 1. Active Harbour Boats (14 lanes — cheap OBB test when ray descends near sea level)
  if (minY <= 2.5 && maxY >= seaLevel - 0.5) {
    for (let i = 0; i < lanes.length; i++) {
      const meta = boatMeta[i]
      lanes[i].sample(tSim, boatPose)
      const rad = meta.d * 0.55
      if (boatPose.x + rad < minX || boatPose.x - rad > maxX ||
          boatPose.z + rad < minZ || boatPose.z - rad > maxZ) continue
      bodyRay(out, damageChunks, meta, from, dx, dy, dz,
        boatPose.x, seaLevel + meta.h * 0.5, boatPose.z,
        boatPose.dx, boatPose.dz,
        meta.w * 0.5 + 0.15, meta.h * 0.5 + 0.15, meta.d * 0.5 + 0.15
      )
    }
  }

  // 2. Peak Tram (4 coupled half-units on Victoria Peak corridor)
  if (peak) {
    for (let lane = 0; lane < 2; lane++) {
      tramMotion(tSim, lane, mPose)
      for (let unit = 0; unit < 2; unit++) {
        const meta = peakTramMeta[lane * 2 + unit]
        tramBody(lane, mPose.s, unit, bPose)
        const fx = Math.sin(bPose.yaw), fz = Math.cos(bPose.yaw)
        bodyRay(out, damageChunks, meta, from, dx, dy, dz,
          bPose.x, bPose.y + 0.36, bPose.z,
          unit ? fx : -fx, unit ? fz : -fz,
          meta.w * 0.5 + 0.12, meta.h * 0.5 + 0.12, meta.d * 0.5 + 0.12, unit ? bPose.pitch : -bPose.pitch
        )
      }
    }
  }

  // 3. Road Vehicles & Ding Ding Island Trams (broad-phase Y + route AABB culling)
  if (minY <= 9.5 && maxY >= -3.4) {
    const padX0 = minX - 2.6, padX1 = maxX + 2.6
    const padZ0 = minZ - 2.6, padZ1 = maxZ + 2.6

    // Parked layover buses at Central piers
    for (let i = 0; i < PARKED_BUSES.length; i++) {
      const b = PARKED_BUSES[i]
      if (b.x < padX0 || b.x > padX1 || b.z < padZ0 || b.z > padZ1) continue
      bodyRay(out, damageChunks, getHeadlessTraffic().metaById.get(b.chunkId), from, dx, dy, dz,
        b.x, b.y + 0.45, b.z,
        Math.sin(b.yaw), Math.cos(b.yaw),
        0.35, 0.5, 1.25
      )
    }

    const traffic = getHeadlessTraffic()
    const flows = (airspace && !airspace.clash) ? traffic.flightRoutes : traffic.baseRoutes
    const falls=roadFalls(damageChunks,flows,tSim)
    const checkRoutes = (list, isTram) => {
      for (let r = 0; r < list.length; r++) {
        const route = list[r]
        if (route.right < padX0 || route.left > padX1 || route.bottom < padZ0 || route.top > padZ1) continue
        const cars = route.cars
        for (let c = 0; c < cars.length; c++) {
          const car = cars[c]
          const falling=!isTram && fallingPose(falls?.get(car.chunkId),tSim,carPose)
          if(!falling) sampleRoadCarPose(route, car, tSim, carPose)
          if(falling && carPose.y< -5) continue
          if (isTram && Math.abs(carPose.x) > 613) continue
          if (carPose.x < padX0 || carPose.x > padX1 || carPose.z < padZ0 || carPose.z > padZ1) continue
          const hx = isTram ? 0.3 : car.bus ? 0.35 : 0.28
          const hy = isTram ? 0.6 : car.bus ? 0.5 : 0.24
          const hz = isTram ? 0.96 : car.bus ? 1.25 : 0.56
          bodyRay(out, damageChunks, traffic.metaById.get(car.chunkId), from, dx, dy, dz,
            carPose.x, carPose.y + hy, carPose.z,
            Math.sin(carPose.yaw), Math.cos(carPose.yaw),
            hx, hy, hz, carPose.pitch,falling?carPose.roll:0
          )
        }
      }
    }

    checkRoutes(traffic.trams, true)
    checkRoutes(flows, false)
  }

  return bodyContact(out,from,dx,dy,dz)
}
