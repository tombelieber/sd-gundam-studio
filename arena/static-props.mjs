import { BRIDGE_HP, BRIDGE_ID_BASE, bridgeSpans } from './roads-bridges.mjs'
import { OVERPASS_HP, OVERPASS_ID_BASE, overpassSpans } from './tram-decks.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadLines } from './roads-data.mjs'
import { publicWays, tramRoutes } from './roads-rail.mjs'
import { stopPlan } from './roads-stops.mjs'
import { berths } from './mooring-sites.mjs'
import { seaLevel } from './water-height.mjs'
import { hasDamageInRange } from './dynamic-destructibles.mjs'

export { BRIDGE_ID_BASE, BRIDGE_HP, OVERPASS_ID_BASE, OVERPASS_HP, hasDamageInRange }

// Phase 2 global chunk ID ranges (wire-safe within 1 .. 0x7fffffff).
export const STATIC_PROP_ID_MIN = 200_000
export const BRIDGE_ID_END = 210_000
export const FURNITURE_ID_BASE = 210_000
export const LAMP_ID_BASE = 210_000
export const GANTRY_ID_BASE = 220_000
export const TRANSIT_ID_BASE = 221_000
export const FURNITURE_ID_END = 250_000
export const MOORED_BOAT_ID_BASE = 250_000
export const MOORED_BOAT_ID_END = 260_000
export const STATIC_PROP_ID_MAX = 260_000

export const LAMP_HP = 35
export const GANTRY_HP = 90
export const SHELTER_HP = 60
export const SIGNAL_HP = 35

export const MOORED_BOAT_HP = Object.freeze({
  dinghy: 40,
  sampan: 40,
  speedboat: 60,
  launch: 60,
  sloop: 80,
  workboat: 80,
  yacht: 110,
  houseboat: 110,
  trawler: 110
})

export const MOORED_BOAT_HEIGHT = Object.freeze({
  dinghy: 0.7,
  sampan: 1.15,
  speedboat: 1.1,
  launch: 1.45,
  sloop: 2.6,
  workboat: 1.6,
  yacht: 2.2,
  houseboat: 1.75,
  trawler: 2.75
})

export const BRIDGE_RESPAWN_MS = 60_000
export const FURNITURE_RESPAWN_MS = 30_000
export const MOORED_BOAT_RESPAWN_MS = 25_000

export function isStaticPropId(id) {
  return Number.isSafeInteger(id) && id >= STATIC_PROP_ID_MIN && id < STATIC_PROP_ID_MAX
}

export function isBridgeId(id) {
  return Number.isSafeInteger(id) && id >= BRIDGE_ID_BASE && id < BRIDGE_ID_END
}

export function isFurnitureId(id) {
  return Number.isSafeInteger(id) && id >= FURNITURE_ID_BASE && id < FURNITURE_ID_END
}

export function isMooredBoatId(id) {
  return Number.isSafeInteger(id) && id >= MOORED_BOAT_ID_BASE && id < MOORED_BOAT_ID_END
}

export function mooredBoatChunkId(berthIndex) {
  return MOORED_BOAT_ID_BASE + berthIndex
}

export function mooredBoatHp(type) {
  return MOORED_BOAT_HP[type] ?? 80
}

export function staticPropRespawnMs(id) {
  if (id < BRIDGE_ID_END) return BRIDGE_RESPAWN_MS
  if (id < FURNITURE_ID_END) return FURNITURE_RESPAWN_MS
  return MOORED_BOAT_RESPAWN_MS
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

function lightingPlan({ path, length, elevated, lanes, speed }) {
  if (lanes < 2 || speed < 1 || length < 14) return null
  const interval = elevated ? 9 : 16
  const start = (path[0].z * 19 % 3) + 7
  return { interval, start, last: Math.floor((length - 1.5 - start) / interval) }
}

const CELL = 16
const cellKey = (cx, cz) => cx * 4096 + cz

let cachedProps = null

function buildStaticProps() {
  if (cachedProps) return cachedProps
  const byId = new Map()
  const grid = new Map()
  const moored = []

  function addGridBox(box) {
    byId.set(box.id, box)
    const x0 = Math.floor((box.x - box.w * 0.5) / CELL)
    const x1 = Math.floor((box.x + box.w * 0.5) / CELL)
    const z0 = Math.floor((box.z - box.d * 0.5) / CELL)
    const z1 = Math.floor((box.z + box.d * 0.5) / CELL)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = cellKey(cx, cz)
        let list = grid.get(k)
        if (!list) grid.set(k, list = [])
        list.push(box)
      }
    }
  }

  // 1. Elevated highway viaducts & Peak Tram overpasses (static GPU cutout)
  for (let i = 0; i < bridgeSpans.length; i++) addGridBox(bridgeSpans[i])
  for (let i = 0; i < overpassSpans.length; i++) addGridBox(overpassSpans[i])

  // 2. Street furniture: lamps, overhead gantries, transit shelters & signals
  const network = streetNetwork(roadLines)
  const paths = publicWays()
  const trams = tramRoutes(paths)
  const plan = stopPlan(network, trams)

  let lampId = LAMP_ID_BASE
  let gantryId = GANTRY_ID_BASE
  for (const road of network) {
    const lp = lightingPlan(road)
    if (!lp) continue
    const { path, length, width, elevated, speed } = road
    let next = lp.start
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1], b = path[i]
      const segLen = b.s - p.s
      const ux = (b.x - p.x) / segLen, uz = (b.z - p.z) / segLen
      for (; next <= b.s && next < length - 1.5; next += lp.interval) {
        const u = next - p.s
        const ax = p.x + ux * u, az = p.z + uz * u
        if (Math.abs(ax) > 505 || Math.abs(az) > 405) continue
        const ay = p.y + (b.y - p.y) * u / segLen
        const r = width * 0.5 + 0.036
        const lx = ax + r * uz, lz = az - r * ux
        addGridBox(Object.freeze({
          id: lampId++,
          building: 0,
          hp: LAMP_HP,
          glass: true,
          faces: 63,
          staticProp: true,
          kind: 'furniture',
          subkind: 'lamp',
          x: lx, y: ay + 0.9, z: lz,
          w: 0.72, h: 1.85, d: 0.72
        }))
        if (!elevated || next > 10 || length < 25 || speed < 2) continue
        const spanW = width + 0.3
        addGridBox(Object.freeze({
          id: gantryId++,
          building: 0,
          hp: GANTRY_HP,
          glass: false,
          faces: 63,
          staticProp: true,
          kind: 'furniture',
          subkind: 'gantry',
          x: ax, y: ay + 1.0, z: az,
          w: Math.max(0.8, Math.abs(uz) * spanW + 0.45),
          h: 2.0,
          d: Math.max(0.8, Math.abs(ux) * spanW + 0.45)
        }))
      }
    }
  }

  let transitId = TRANSIT_ID_BASE
  for (const s of plan.stops) {
    const sx = s.x + s.dz * s.offset
    const sz = s.z - s.dx * s.offset
    addGridBox(Object.freeze({
      id: transitId++,
      building: 0,
      hp: SHELTER_HP,
      glass: true,
      faces: 63,
      staticProp: true,
      kind: 'furniture',
      subkind: s.rail ? 'tram-shelter' : 'bus-shelter',
      x: sx, y: s.y + 0.45, z: sz,
      w: Math.max(0.9, Math.abs(s.dx) * 2.1 + 0.6),
      h: s.rail ? 1.35 : 0.9,
      d: Math.max(0.9, Math.abs(s.dz) * 2.1 + 0.6)
    }))
  }
  for (const s of plan.signals) {
    const sx = s.x + s.dz * s.offset
    const sz = s.z - s.dx * s.offset
    addGridBox(Object.freeze({
      id: transitId++,
      building: 0,
      hp: SIGNAL_HP,
      glass: true,
      faces: 63,
      staticProp: true,
      kind: 'furniture',
      subkind: 'signal',
      x: sx, y: s.y + 0.48, z: sz,
      w: 0.45, h: 1.0, d: 0.45
    }))
  }

  // 3. Typhoon Shelter moored boats (256 berths, animated via InstancedMesh -> dynamic: true)
  const fleet = berths()
  for (let i = 0; i < fleet.length; i++) {
    const p = fleet[i]
    const h = MOORED_BOAT_HEIGHT[p.type] ?? 1.5
    const meta = Object.freeze({
      id: MOORED_BOAT_ID_BASE + i,
      building: 0,
      hp: mooredBoatHp(p.type),
      glass: p.type === 'yacht' || p.type === 'houseboat' || p.type === 'launch',
      faces: 63,
      staticProp: true,
      dynamic: true, // skipped by breach-index.mjs; animated by mooring.mjs InstancedMesh
      kind: 'boat',
      subkind: p.type,
      x: p.x, y: seaLevel + h * 0.5, z: p.z,
      w: p.width * 2, h, d: p.length * 2,
      s: p.s, c: p.c
    })
    byId.set(meta.id, meta)
    moored.push(meta)
  }

  cachedProps = { byId, grid, moored }
  return cachedProps
}

export function staticPropById(id) {
  if (!isStaticPropId(id)) return null
  return buildStaticProps().byId.get(id) ?? null
}

function rayAabbEntry(ax, ay, az, dx, dy, dz, box) {
  const ox = ax - box.x, oy = ay - box.y, oz = az - box.z
  const hx = box.w * 0.5, hy = box.h * 0.5, hz = box.d * 0.5
  let enter = 0, exit = 1
  if (dx === 0) { if (Math.abs(ox) > hx) return Infinity }
  else {
    const s = dx > 0 ? hx : -hx
    enter = Math.max(enter, (-s - ox) / dx)
    exit = Math.min(exit, (s - ox) / dx)
    if (enter > exit) return Infinity
  }
  if (dz === 0) { if (Math.abs(oz) > hz) return Infinity }
  else {
    const s = dz > 0 ? hz : -hz
    enter = Math.max(enter, (-s - oz) / dz)
    exit = Math.min(exit, (s - oz) / dz)
    if (enter > exit) return Infinity
  }
  if (dy === 0) { if (Math.abs(oy) > hy) return Infinity }
  else {
    const s = dy > 0 ? hy : -hy
    enter = Math.max(enter, (-s - oy) / dy)
    exit = Math.min(exit, (s - oy) / dy)
  }
  return enter <= exit ? Math.min(1, enter) : Infinity
}

function rayObbEntry(ax, ay, az, dx, dy, dz, b) {
  const ox = ax - b.x, oy = ay - b.y, oz = az - b.z
  const fx = b.s, fz = b.c
  const lox = ox * fz - oz * fx
  const loz = ox * fx + oz * fz
  const ldx = dx * fz - dz * fx
  const ldz = dx * fx + dz * fz
  const hx = b.w * 0.5 + 0.12, hy = b.h * 0.5 + 0.12, hz = b.d * 0.5 + 0.12
  let enter = 0, exit = 1
  if (ldx === 0) { if (Math.abs(lox) > hx) return Infinity }
  else {
    const s = ldx > 0 ? hx : -hx
    enter = Math.max(enter, (-s - lox) / ldx)
    exit = Math.min(exit, (s - lox) / ldx)
    if (enter > exit) return Infinity
  }
  if (ldz === 0) { if (Math.abs(loz) > hz) return Infinity }
  else {
    const s = ldz > 0 ? hz : -hz
    enter = Math.max(enter, (-s - loz) / ldz)
    exit = Math.min(exit, (s - loz) / ldz)
    if (enter > exit) return Infinity
  }
  if (dy === 0) { if (Math.abs(oy) > hy) return Infinity }
  else {
    const s = dy > 0 ? hy : -hy
    enter = Math.max(enter, (-s - oy) / dy)
    exit = Math.min(exit, (s - oy) / dy)
  }
  return enter <= exit ? Math.min(1, enter) : Infinity
}

// Weapon-only raycast against Phase 2 bridges, overpasses, street furniture, and moored boats.
export function firstStaticProp(from, to, damageChunks) {
  const ax = from.x, ay = from.y, az = from.z
  const dx = to.x - ax, dy = to.y - ay, dz = to.z - az
  const minY = Math.min(ay, to.y), maxY = Math.max(ay, to.y)
  const minX = Math.min(ax, to.x), maxX = Math.max(ax, to.x)
  const minZ = Math.min(az, to.z), maxZ = Math.max(az, to.z)

  if (minY > 28) return null
  const { grid, moored } = buildStaticProps()

  let bestT = Infinity
  let best = null

  // 1. Spatial grid sweep for bridges, overpasses & street furniture
  const span = Math.max(Math.abs(dx), Math.abs(dz))
  const steps = Math.max(1, Math.ceil(span / CELL))
  for (let s = 0; s <= steps; s++) {
    const f = s / steps
    if (f > bestT) break
    const cx = Math.floor((ax + dx * f) / CELL)
    const cz = Math.floor((az + dz * f) / CELL)
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bin = grid.get(cellKey(cx + ox, cz + oz))
        if (!bin) continue
        for (let i = 0; i < bin.length; i++) {
          const box = bin[i]
          if (box.y + box.h * 0.5 < minY || box.y - box.h * 0.5 > maxY) continue
          if (lookupDamage(damageChunks, box.id) >= box.hp) continue
          const t = rayAabbEntry(ax, ay, az, dx, dy, dz, box)
          if (t < bestT) {
            bestT = t
            best = box
          }
        }
      }
    }
  }

  // 2. Broad-phase Typhoon Shelter check for moored boats (x in [315..480], z in [40..205])
  if (minY <= 4 && maxY >= seaLevel - 0.5 && maxX >= 315 && minX <= 480 && maxZ >= 40 && minZ <= 205) {
    for (let i = 0; i < moored.length; i++) {
      const b = moored[i]
      const rad = b.d * 0.55
      if (b.x + rad < minX || b.x - rad > maxX || b.z + rad < minZ || b.z - rad > maxZ) continue
      if (lookupDamage(damageChunks, b.id) >= b.hp) continue
      const t = rayObbEntry(ax, ay, az, dx, dy, dz, b)
      if (t < bestT) {
        bestT = t
        best = b
      }
    }
  }

  if (!best) return null
  return {
    id: best.id,
    t: bestT,
    x: ax + dx * bestT,
    y: ay + dy * bestT,
    z: az + dz * bestT,
    staticProp: true,
    dynamic: !!best.dynamic,
    kind: best.kind,
    subkind: best.subkind
  }
}
