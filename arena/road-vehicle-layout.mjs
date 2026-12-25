import { throughTraffic, shelteredTraffic } from './roads-through.mjs'
import { lanePlanner } from './roads-lanes.mjs'
import { arteries, service } from './roads-arteries.mjs'
import { queuePhase, stopPlan } from './roads-stops.mjs'
import { publicWays, tramRoutes, tramDistance } from './roads-rail.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadLines } from './roads-data.mjs'
import { eastCorridor } from './roads-east.mjs'

export const DING_TRAM_ID_BASE = 101_100
export const VEHICLE_ID_BASE = 102_000
export const PARKED_BUS_COUNT = 3
export const DING_TRAM_HP = 80
export const BUS_HP = 70
export const TAXI_HP = 40

// Layover bays beside the Central ferry piers, clear of the moving lanes.
export const PARKED_BUSES = Object.freeze([
  { chunkId: VEHICLE_ID_BASE + 0, x: -140.255, y: -0.952, z: 103.394, yaw: 0.993, colorHex: 0xdf3123, bus: true, tram: false, hp: BUS_HP },
  { chunkId: VEHICLE_ID_BASE + 1, x: -135.467, y: -0.952, z: 110.975, yaw: 0.973, colorHex: 0xe3bc77, bus: true, tram: false, hp: BUS_HP },
  { chunkId: VEHICLE_ID_BASE + 2, x: -133.29, y: -0.952, z: 105.445, yaw: 1.051, colorHex: 0xe6ba22, bus: true, tram: false, hp: BUS_HP }
])

export function assignTramIds(trams) {
  let idx = 0
  for (const route of trams) {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    for (let i = 0; i < route.path.length; ++i) {
      const p = route.path[i]
      if (p.x < left) left = p.x
      if (p.x > right) right = p.x
      if (p.z < top) top = p.z
      if (p.z > bottom) bottom = p.z
    }
    route.left = left
    route.right = right
    route.top = top
    route.bottom = bottom
    for (const car of route.cars) {
      car.chunkId = DING_TRAM_ID_BASE + idx++
      car.hp = DING_TRAM_HP
    }
  }
  return idx
}

export function buildRoadRoutes(network, trams, controllers, extension) {
  const cabs = [0xd32a21, 0xc71b1b, 0xc72125, 0x8a969c, 0x20262d, 0xd8d9d7, 0x414c55, 0x253340, 0x162837]
  const buses = [0xb43124, 0xa49873, 0xdfac38, 0xd8d2c3, 0x42827d, 0x95404a]
  let seed = 1998
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296)
  const paths = []
  const merges = new Set()
  const reserve = lanePlanner(trams)
  for (const { points, lanes } of network) {
    if (lanes >= 3) for (const [x, z] of points) merges.add(Math.round(10 * x) * 20000 + Math.round(10 * z))
  }
  const priority = arteries(network, controllers)
  for (const road of priority) {
    const { path, length, elevated, lanes, speed, oneWay } = road
    const signal = road.signal
    if (!speed || length < (lanes >= 2 ? 22 : 33)) continue
    // Don't send independent traffic through an occupied merging lane.
    if (lanes === 1 && path.some(p => merges.has(Math.round(p.x * 10) * 20000 + Math.round(p.z * 10)))) continue
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, ok = true
    for (let i = 0; i < path.length; ++i) {
      const { x, z, y, s } = path[i]
      if (y > 7 || (i && Math.abs(y - path[i - 1].y) > (s - path[i - 1].s) * .26)) { ok = false; break }
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, z); bottom = Math.max(bottom, z)
    }
    if (!ok) continue
    const cars = []
    for (let lane = 0; lane < lanes; ++lane) {
      const forward = oneWay || lane < lanes / 2
      const side = 1 - (2 * lane + 1) / lanes
      const corridor = reserve(road, side)
      if (!corridor) continue
      const spacing = service(path, lanes, elevated)
      const express = spacing < 4
      const n = Math.max(2, Math.floor(corridor.length / (spacing * (.98 + .09 * random()))))
      const velocity = (forward ? 1 : -1) * ((express ? 1.04 : 1.45) + speed * .46 + random() * .43 + (elevated ? .8 : 0))
      const offset = random()
      const braking = signal ? signal.along - signal.direction * (1.45 + random() * .54) - corridor.start : -1
      const control = signal?.direction === Math.sign(velocity) && braking >= -.45 &&
        braking <= corridor.length + .45 ? signal : null
      const hold = Math.min(corridor.length - .14, Math.max(.14, braking))
      for (let j = 0; j < n; ++j) {
        const scheduled = corridor.bus && corridor.length > 28 && (lane === 0 || (!oneWay && lane === lanes - 1)) && (express ? ((j + 1) % 4 === 0 || random() < .09) : random() < .245)
        const bus = scheduled && corridor.clearance >= 1.18
        const colors = bus ? buses : cabs
        const colorHex = colors[Math.floor(random() * colors.length)]
        const stagger = (random() - .5) * (bus ? .15 : .28)
        const start = (j + offset + stagger) / n
        const stop = control ? hold / corridor.length + (j + stagger * .67) / n : start
        cars.push({ side, velocity, offset: stop, bus, colorHex, control, n, corridor, hold })
      }
    }
    if (cars.length) paths.push({ left, right, top, bottom, cars, path, length })
  }
  if (extension) throughTraffic(paths, extension)
  let nextVehicleId = VEHICLE_ID_BASE + PARKED_BUS_COUNT
  for (const route of paths) {
    for (const car of route.cars) {
      car.chunkId = nextVehicleId++
      car.hp = car.bus ? BUS_HP : TAXI_HP
    }
  }
  assignTramIds(trams)
  return { routes: paths, nextVehicleId }
}

export function buildShelteredRoutes(baseRoutes, nextVehicleId) {
  const flows = shelteredTraffic(baseRoutes)
  let next = nextVehicleId
  for (const route of flows) {
    for (const car of route.cars) {
      if (car.chunkId == null) {
        car.chunkId = next++
        car.hp = car.bus ? BUS_HP : TAXI_HP
      }
    }
  }
  return flows
}

// Allocation-free deterministic pose sampler shared between server raycasts and client rendering.
export function sampleRoadCarPose(route, car, t, out) {
  const { path } = route
  const length = car.corridor?.length ?? route.length
  const phase = car.control ? queuePhase(car, t) : car.offset + t * car.velocity / length
  const s = car.tram ? tramDistance(route, t + car.offset * route.duration) : car.corridor.start + (phase - Math.floor(phase)) * length
  let lo = 0, hi = path.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (s >= path[mid].s) lo = mid
    else hi = mid
  }
  const a = path[lo], b = path[hi], d = b.s - a.s, u = (s - a.s) / d
  const side = car.side
  const ax = a.x + a.dx * side, az = a.z + a.dz * side
  const dx = b.x + b.dx * side - ax, dz = b.z + b.dz * side - az
  const x = ax + u * dx, z = az + u * dz, y = a.y + u * (b.y - a.y)
  const heading = Math.sign(car.velocity)
  const wheelbase = car.bus ? .93 : car.tram ? .69 : .4
  const fa = Math.max(0, 1 - u * d / wheelbase), fb = Math.max(0, 1 - (1 - u) * d / wheelbase)
  const norm = Math.max(1, fa + fb)
  const tx = (1 - fa / norm - fb / norm) * dx / d - (fa * a.dz + fb * b.dz) / norm
  const tz = (1 - fa / norm - fb / norm) * dz / d + (fa * a.dx + fb * b.dx) / norm
  out.x = x
  out.y = y
  out.z = z
  out.yaw = Math.atan2(tx * heading, tz * heading)
  out.pitch = -heading * Math.atan2(b.y - a.y, d)
  out.heading = heading
  out.s = s
  out.phase = phase
  out.length = length
  return out
}

let cachedRoadPrimitives = null
let roadPrimitiveUsers = 0
export function getSharedRoadPrimitives() {
  if (cachedRoadPrimitives) return cachedRoadPrimitives
  const network = streetNetwork(roadLines)
  const paths = publicWays()
  const trams = tramRoutes(paths)
  const plan = stopPlan(network, trams, { includeRails: false })
  cachedRoadPrimitives = { network, paths, trams, plan }
  return cachedRoadPrimitives
}

export function releaseSharedRoadPrimitives() {
  cachedRoadPrimitives = null
}

export function releaseSharedRoadPrimitiveUser(bit) {
  roadPrimitiveUsers |= bit
  if ((roadPrimitiveUsers & 7) === 7) cachedRoadPrimitives = null
}

let cachedTraffic = null
const VEHICLE_KIND_BUS = 1
const VEHICLE_KIND_TAXI = 2
const VEHICLE_KIND_TRAM = 3
function makeVehicleMeta(id, kind) {
  if (kind === VEHICLE_KIND_TRAM) {
    return {
      id, building: 0, hp: DING_TRAM_HP, glass: true, faces: 63, dynamic: true,
      kind: 'ding-tram', subkind: 'tram', x: 0, y: 0, z: 0, w: 0.55, h: 1.15, d: 1.85
    }
  }
  const bus = kind === VEHICLE_KIND_BUS
  return {
    id, building: 0, hp: bus ? BUS_HP : TAXI_HP, glass: true, faces: 63, dynamic: true,
    kind: 'vehicle', subkind: bus ? 'bus' : 'taxi', x: 0, y: 0, z: 0,
    w: bus ? 0.65 : 0.55, h: bus ? 0.95 : 0.45, d: bus ? 2.45 : 1.1
  }
}

export function getHeadlessTraffic() {
  if (cachedTraffic) return cachedTraffic
  const { network, trams, plan } = getSharedRoadPrimitives()
  const extension = eastCorridor()
  const { routes: baseRoutes, nextVehicleId } = buildRoadRoutes(network, trams, plan.controllers, extension)
  const parkedById = new Map()
  for (const b of PARKED_BUSES) {
    parkedById.set(b.chunkId, {
      id: b.chunkId, building: 0, hp: BUS_HP, glass: true, faces: 63, dynamic: true,
      kind: 'vehicle', subkind: 'bus', x: b.x, y: b.y + 0.45, z: b.z, w: 0.65, h: 0.95, d: 2.45
    })
  }
  let tramCount = 0
  for (const route of trams) tramCount += route.cars.length
  const vehicleBase = VEHICLE_ID_BASE + PARKED_BUS_COUNT
  let baseMaxVehicleId = vehicleBase
  const scanMax = (list, cur) => {
    for (const route of list) {
      for (const car of route.cars) {
        if (car.chunkId >= cur) cur = car.chunkId + 1
      }
    }
    return cur
  }
  baseMaxVehicleId = scanMax(baseRoutes, baseMaxVehicleId)
  let vehicleSpan = Math.max(0, baseMaxVehicleId - vehicleBase)
  let vehicleKinds = new Uint8Array(vehicleSpan)
  let totalMeta = parkedById.size + tramCount
  const markCars = list => {
    for (const route of list) {
      for (const car of route.cars) {
        const idx = car.chunkId - vehicleBase
        if (idx < 0 || idx >= vehicleSpan || vehicleKinds[idx] !== 0) continue
        vehicleKinds[idx] = car.bus ? VEHICLE_KIND_BUS : VEHICLE_KIND_TAXI
        totalMeta++
      }
    }
  }
  markCars(baseRoutes)

  // Lazily materialize sheltered flightRoutes only when airspace !== undefined
  // (BattleRoom never sets airspace, saving half the traffic heap on the server).
  let flightRoutes = null
  function ensureFlightRoutes() {
    if (flightRoutes) return flightRoutes
    flightRoutes = buildShelteredRoutes(baseRoutes, nextVehicleId)
    const flightMaxId = scanMax(flightRoutes, vehicleBase + vehicleSpan)
    const nextSpan = Math.max(vehicleSpan, flightMaxId - vehicleBase)
    if (nextSpan > vehicleSpan) {
      const expanded = new Uint8Array(nextSpan)
      expanded.set(vehicleKinds)
      vehicleKinds = expanded
      vehicleSpan = nextSpan
    }
    markCars(flightRoutes)
    return flightRoutes
  }

  // Materialize metadata objects lazily on first hit/query so idle rooms never
  // retain 6,000+ boxed vehicle descriptors in the 128 MB Durable Object heap.
  const metaCache = new Map()
  const lookupMeta = id => {
    const parked = parkedById.get(id)
    if (parked) return parked
    if (id >= DING_TRAM_ID_BASE && id < DING_TRAM_ID_BASE + tramCount) {
      let cached = metaCache.get(id)
      if (!cached) {
        cached = makeVehicleMeta(id, VEHICLE_KIND_TRAM)
        if (metaCache.size >= 512) metaCache.delete(metaCache.keys().next().value)
        metaCache.set(id, cached)
      }
      return cached
    }
    if (id >= baseMaxVehicleId && !flightRoutes) ensureFlightRoutes()
    const idx = id - vehicleBase
    if (idx < 0 || idx >= vehicleSpan) return undefined
    const kind = vehicleKinds[idx]
    if (!kind) return undefined
    let cached = metaCache.get(id)
    if (!cached) {
      cached = makeVehicleMeta(id, kind)
      if (metaCache.size >= 512) metaCache.delete(metaCache.keys().next().value)
      metaCache.set(id, cached)
    }
    return cached
  }
  const hasMeta = id => {
    if (parkedById.has(id)) return true
    if (id >= DING_TRAM_ID_BASE && id < DING_TRAM_ID_BASE + tramCount) return true
    if (id >= baseMaxVehicleId && !flightRoutes) ensureFlightRoutes()
    const idx = id - vehicleBase
    return idx >= 0 && idx < vehicleSpan && vehicleKinds[idx] !== 0
  }
  const metaById = {
    get: lookupMeta,
    has: hasMeta,
    get size() { return totalMeta }
  }
  cachedTraffic = {
    baseRoutes,
    get flightRoutes() { return ensureFlightRoutes() },
    trams,
    metaById
  }
  releaseSharedRoadPrimitiveUser(1)
  return cachedTraffic
}
