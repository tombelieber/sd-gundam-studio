import { bodyRay, bodyContact, damageRow } from './impact-body.mjs'
import { STEM_BASE, STEM_END, stemById } from './shore-stems.mjs'
import { roadPiers, pierKey, PIER_BASE } from './road-piers.mjs'
import { BRIDGE_HP, BRIDGE_ID_BASE, bridgeSpans, roadBearing } from './roads-bridges.mjs'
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
  let top=-Infinity

  function addGridBox(box) {
    byId.set(box.id, box)
    top=Math.max(top,box.y+box.h*.5)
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
  const piers=new Map()
  for(const post of roadPiers(network,paths,bridgeSpans)) {
    addGridBox(post)
    piers.set(pierKey(post.x,post.z),post)
  }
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
        const mount=elevated ? {x:ax+width*.45*uz,y:ay,z:az-width*.45*ux} : undefined
        addGridBox(Object.freeze({
          id: lampId++,
          building: 0,
          hp: LAMP_HP,
          glass: true,
          faces: 63,
          staticProp: true,
          kind: 'furniture',
          subkind: 'lamp',
          axisX:uz, axisZ:-ux,
          mount,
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
          axisX:uz, axisZ:-ux, span:width,
          mount,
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
      axisX:s.dx, axisZ:s.dz,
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
      axisX:s.dz, axisZ:-s.dx,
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
      dynamic: true, // Pose and local damage follow the moored instance.
      kind: 'boat',
      subkind: p.type,
      x: p.x, y: seaLevel + h * 0.5, z: p.z,
      w: p.width * 2, h, d: p.length * 2,
      s: p.s, c: p.c
    })
    byId.set(meta.id, meta)
    moored.push(meta)
  }

  cachedProps = { byId, grid, moored, piers, top }
  return cachedProps
}

export function prewarmStaticProps() {
  buildStaticProps()
}

export function staticPropById(id) {
  if (!isStaticPropId(id)) return null
  if(id>=STEM_BASE && id<STEM_END) return stemById(id)
  return buildStaticProps().byId.get(id) ?? null
}

// A few offshore shafts also have surveyed pilot collision shells.
// Consult the same owner instead of leaving an invisible second column.
export function missingPier(b,rows) {
  if(!b.post || !rows?.length || rows.at(-1)[0]<PIER_BASE || rows[0][0]>=OVERPASS_ID_BASE) return false
  const post=buildStaticProps().piers.get(pierKey(b.x,b.z))
  return !!post && damageRow(rows,post.id)?.[1]>=post.hp
}

// A roadside fixture mounted on a missing slab is gone for the lifetime
// of that gap. Derive this from the same ledger for shots, daylight, lights
// and repair. No secondary network rows or independent respawn clocks.
const fixtureCache=new WeakMap()
export function fixtureDamage(rows) {
  if (!rows?.length || rows.at(-1)[0]<BRIDGE_ID_BASE || rows[0][0]>=FURNITURE_ID_END) return
  if (fixtureCache.has(rows)) return fixtureCache.get(rows)
  const gone=new Set(), fallen=[], byDeck=new Map()
  for (const [id,damage] of rows) {
    if (id<BRIDGE_ID_BASE) continue
    if (id>=STEM_BASE) break
    const c=staticPropById(id)
    if (!c || !damage) continue
    if (c.kind==='furniture') {
      if (damage>=c.hp) gone.add(id)
      continue
    }
    if (!c.segments || c.subkind!=='viaduct') continue
    const cx=Math.floor(c.x/CELL),cz=Math.floor(c.z/CELL)
    for (let i=cx-1;i<=cx+1;i++) for (let j=cz-1;j<=cz+1;j++) {
      const bin=cachedProps.grid.get(cellKey(i,j))
      if (!bin) continue
      for (const item of bin) {
        const p=item.mount
        if (!p || gone.has(item.id) || Math.abs(p.x-c.x)>c.w*.5 ||
            Math.abs(p.z-c.z)>c.d*.5 || Math.abs(p.y-c.y)>c.h*.5) continue
        if (roadBearing(p.x,p.z,.025,rows,p.y+.2)>=p.y-.16 ||
            roadBearing(p.x,p.z,.025,null,p.y+.2)<p.y-.16) continue
        gone.add(item.id)
        if(damageRow(rows,item.id)?.[1]>=item.hp) continue
        let attachments=byDeck.get(id)
        if(!attachments) byDeck.set(id,attachments=[])
        attachments.push(item)
        fallen.push([item.id,item.hp])
      }
    }
  }
  const result=gone.size ? {gone,byDeck,display:fallen.length?rows.concat(fallen):rows} : null
  fixtureCache.set(rows,result)
  return result
}

// Weapon-only raycast against Phase 2 bridges, overpasses, street furniture, and moored boats.
export function firstStaticProp(from, to, damageChunks, airspace) {
  const ax = from.x, ay = from.y, az = from.z
  const dx = to.x - ax, dy = to.y - ay, dz = to.z - az
  const minY = Math.min(ay, to.y), maxY = Math.max(ay, to.y)
  const minX = Math.min(ax, to.x), maxX = Math.max(ax, to.x)
  const minZ = Math.min(az, to.z), maxZ = Math.max(az, to.z)

  const { grid, moored, top } = buildStaticProps()
  if (minY>top) return null
  const gone=fixtureDamage(damageChunks)?.gone

  const out = {t:Infinity}

  // 1. Spatial grid sweep for bridges, overpasses & street furniture
  const span = Math.max(Math.abs(dx), Math.abs(dz))
  const steps = Math.max(1, Math.ceil(span / CELL))
  for (let s = 0; s <= steps; s++) {
    const f = s / steps
    if (f > out.t) break
    const cx = Math.floor((ax + dx * f) / CELL)
    const cz = Math.floor((az + dz * f) / CELL)
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bin = grid.get(cellKey(cx + ox, cz + oz))
        if (!bin) continue
        for (let i = 0; i < bin.length; i++) {
          const box = bin[i]
          if (box.flightOnly && !airspace?.span) continue
          if (box.mount && gone?.has(box.id)) continue
          if (box.y + box.h * 0.5 < minY || box.y - box.h * 0.5 > maxY) continue
          bodyRay(out,damageChunks,box,from,dx,dy,dz,box.x,box.y,box.z,0,1,box.w*.5,box.h*.5,box.d*.5)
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
      bodyRay(out,damageChunks,b,from,dx,dy,dz,b.x,b.y,b.z,b.s,b.c,b.w*.5+.12,b.h*.5+.12,b.d*.5+.12)
    }
  }
  return bodyContact(out,from,dx,dy,dz)
}
