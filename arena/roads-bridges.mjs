import { bridgeLines } from './roads-flyovers.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadIndex } from './roads-index.mjs'

export const BRIDGE_ID_BASE = 200_000
export const BRIDGE_HP = 180
const SPAN_LEN = 8

// Build deterministic ~8u bridge spans shared by collision drop & static-props raycast.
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

export const bridgeSpans = spanBoxes.map(s => Object.freeze({
  id: s.id,
  building: 0,
  hp: s.hp,
  glass: false,
  faces: 63,
  staticProp: true,
  kind: 'bridge',
  subkind: 'viaduct',
  x: (s.minX + s.maxX) * 0.5,
  y: (s.loY + s.hiY) * 0.5,
  z: (s.minZ + s.maxZ) * 0.5,
  w: Math.max(1.2, s.maxX - s.minX),
  h: Math.max(0.9, s.hiY - s.loY),
  d: Math.max(1.2, s.maxZ - s.minZ)
}))

export function bridgeAt(x, z, pad = 0, span, damageChunks = null) {
  if (Math.abs(x) + pad < 50 && Math.abs(z) + pad < 65) return -Infinity
  // In the explicitly modelled free-flight channel the upper deck has a
  // finite underside. Preserve any second level of ramps beneath it.
  const below = span && x >= span.west && x <= span.east && z >= span.north && z <= span.south ? span.deck : Infinity
  return elevated(x, z, pad, below, damageChunks)
}
