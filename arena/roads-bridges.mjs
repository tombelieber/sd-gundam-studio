import { bridgeLines } from './roads-flyovers.mjs'
import { eastCorridor } from './roads-east.mjs'
import { fortressRoads } from './roads-shelter.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { deckBounds, roadIndex } from './roads-index.mjs'

export const BRIDGE_ID_BASE = 200_000
export const BRIDGE_HP = 180
const SPAN_LEN = 8

// Build deterministic ~8u bridge spans shared by collision drop & static-props raycast.
// Wrap init-only networks and lookup maps in an IIFE so they are eligible for GC after init.
export const { bridgeSpans, bridgeRay, deckRay, roadBearing, deckDamage, missingDeck, bridgeAt } = (() => {
  const bridgeNetwork = streetNetwork(bridgeLines)
  const spanMap = new Map()
  const spanBoxes = []
  let nextSpanId = BRIDGE_ID_BASE

  function registerBridgeSpan(ri, bucket, a, b, width) {
    const key = ri * 4096 + bucket
    let entry = spanMap.get(key)
    const r = width * 0.5
    const minX = Math.min(a.x, b.x) - r, maxX = Math.max(a.x, b.x) + r
    const minZ = Math.min(a.z, b.z) - r, maxZ = Math.max(a.z, b.z) + r
    const loY = Math.min(a.y, b.y) - 0.55, hiY = Math.max(a.y, b.y) + 0.35
    if (!entry) {
      entry = { id: nextSpanId++, hp: BRIDGE_HP, minX, maxX, minZ, maxZ, loY, hiY }
      spanMap.set(key, entry)
      spanBoxes.push(entry)
    } else {
      if (minX < entry.minX) entry.minX = minX
      if (maxX > entry.maxX) entry.maxX = maxX
      if (minZ < entry.minZ) entry.minZ = minZ
      if (maxZ > entry.maxZ) entry.maxZ = maxZ
      if (loY < entry.loY) entry.loY = loY
      if (hiY > entry.hiY) entry.hiY = hiY
    }
    return entry
  }

  // Only the raised ways are needed in the authoritative simulation.
  const elevated = roadIndex(bridgeNetwork, true, (ri, _n, a, b, width) => {
    const bucket = Math.floor(((a.s + b.s) * 0.5) / SPAN_LEN)
    return registerBridgeSpan(ri, bucket, a, b, width)
  })

  // Append the covered approaches and eastern extension after all existing
  // IDs. Their survey shells still provide the precise soffit and portal
  // outlines, but each roadway now has a single owner for load and damage.
  const originalEnd = nextSpanId
  const { north, south, open, bend, slot } = fortressRoads()
  const continuation = eastCorridor().slice(0, 2).concat([north, south, open, bend, slot].map(path => ({ path })))
  const covered = roadIndex(continuation, false, (ri, _n, a, b, width) => {
    const bucket = Math.floor((a.s + b.s) * .5 / SPAN_LEN)
    return registerBridgeSpan(bridgeNetwork.length + ri, bucket, a, b, width)
  })

  const bridgeSpans = spanBoxes.map(s => s.box = Object.freeze({
    segments: s.segments,
    id: s.id,
    building: 0,
    hp: s.hp,
    glass: false,
    faces: 63,
    staticProp: true,
    kind: 'bridge',
    subkind: 'viaduct',
    flightOnly: s.id >= originalEnd,
    ...deckBounds(s, .9)
  }))

  const endSpanId = nextSpanId
  const bridgeRay = elevated.ray
  function deckRay(a, b, best, rows) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    return covered.ray(a, dx, dy, dz, bridgeRay(a, dx, dy, dz, best, rows), rows)
  }

  function roadBearing(x, z, pad, rows, below = Infinity) {
    const base = elevated(x, z, pad, below, rows)
    return x > 470 - pad ? Math.max(base, covered(x, z, pad, below, rows)) : base
  }

  function deckDamage(rows) {
    return rows?.length && rows[0][0] < endSpanId && rows.at(-1)[0] >= BRIDGE_ID_BASE
  }
  function missingDeck(b, x, z, pad, rows) {
    return b.deck && deckDamage(rows) &&
      roadBearing(x, z, pad, rows, b.h + .15) < b.h - .15 && roadBearing(x, z, pad, null, b.h + .15) >= b.h - .15
  }

  function bridgeAt(x, z, pad = 0, span, damageChunks = null) {
    if (Math.abs(x) + pad < 50 && Math.abs(z) + pad < 65) return -Infinity
    // In the explicitly modelled free-flight channel the upper deck has a
    // finite underside. Preserve any second level of ramps beneath it.
    const below = span && x >= span.west && x <= span.east && z >= span.north && z <= span.south ? span.deck : Infinity
    return elevated(x, z, pad, below, damageChunks)
  }

  return { bridgeSpans, bridgeRay, deckRay, roadBearing, deckDamage, missingDeck, bridgeAt }
})()
