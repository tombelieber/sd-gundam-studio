/*! Road geometry © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
 * Local clearances are design approximations for the in-game terrain. */
// Immutable piecewise-linear (Hermite-free) overpass deck profiles above the railway.
// Each row is [x, z, originalY, newY, width] in absolute world coordinates.
// Width transitions and branch junctions are split into adjacent constant-width spans
// sharing their exact boundary sample.


const freezeSpan = (width, samples) =>
  Object.freeze(
    samples.map(([x, z, originalY, newY]) =>
      Object.freeze([x, z, originalY, newY, width]),
    ),
  );

// Bridge 1: Magazine Gap Road (constant width 1.44)
const MAGAZINE_SPAN = freezeSpan(1.44, [
  [-209.9, 357.1, 21.061, 21.061],
  [-208.2, 358.5, 20.91, 21.24],
  [-207, 359.25, 20.954, 21.64],
  [-205.8, 360, 21.048, 22.12],
  [-204, 360.8, 21.248, 22.81],
  [-202.2, 361.6, 21.448, 23.47],
  [-200.15, 362.1, 21.826, 23.87],
  [-198.1, 362.6, 21.648, 23.45],
  [-196.3, 362.8, 22.223, 23.03],
  [-194.5, 363, 22.298, 22.59],
  [-192.13333333, 362.9, 22.223, 22.223],
]);

// Bridge 2: MacDonnell Road (0.8 -> 1.44 at x=-189.1 -> 0.8 at x=-185.3)
const MACDONNELL_WEST_SPAN = freezeSpan(0.8, [
  [-197.66, 339.06, 14.988, 14.988],
  [-195.52, 339.92, 15.468, 15.75],
  [-193.38, 340.78, 15.513, 16.22],
  [-191.24, 341.64, 15.568, 16.74],
  [-189.1, 342.5, 15.448, 17.19],
]);

const MACDONNELL_DECK_SPAN = freezeSpan(1.44, [
  [-189.1, 342.5, 15.448, 17.19],
  [-188, 343.2, 15.503, 17.34],
  [-187.2, 344.2, 15.323, 17.24],
  [-186.25, 345.85, 15.586, 17.07],
  [-185.3, 347.5, 16.123, 16.76],
]);

const MACDONNELL_EAST_SPAN = freezeSpan(0.8, [
  [-185.3, 347.5, 16.123, 16.76],
  [-184.2, 348.6, 16.273, 16.53],
  [-182, 349.5, 16.36, 16.36],
]);

export const deckProfiles = Object.freeze([
  MAGAZINE_SPAN,
  MACDONNELL_WEST_SPAN,
  MACDONNELL_DECK_SPAN,
  MACDONNELL_EAST_SPAN,
]);

import { roadIndex } from './roads-index.mjs'
export const OVERPASS_ID_BASE = 209_000
export const OVERPASS_HP = 140
const OVERPASS_SPAN_LEN = 6

const overpassMap = new Map()
const overpassBoxes = []
let nextOverpassId = OVERPASS_ID_BASE

const deckNetwork = deckProfiles.map(s => {
  let acc = 0
  const path = s.map((p, i) => {
    if (i > 0) acc += Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1])
    return { x: p[0], z: p[1], y: p[3], s: acc }
  })
  return { width: s[0][4], path }
})

const queryDeck = roadIndex(deckNetwork, false, (ri, _n, a, b, width) => {
  const bucket = Math.floor(((a.s + b.s) * 0.5) / OVERPASS_SPAN_LEN)
  const key = ri * 64 + bucket
  let entry = overpassMap.get(key)
  const r = width * 0.5
  const minX = Math.min(a.x, b.x) - r, maxX = Math.max(a.x, b.x) + r
  const minZ = Math.min(a.z, b.z) - r, maxZ = Math.max(a.z, b.z) + r
  const loY = Math.min(a.y, b.y) - 0.5, hiY = Math.max(a.y, b.y) + 0.35
  if (!entry) {
    entry = { id: nextOverpassId++, hp: OVERPASS_HP, minX, maxX, minZ, maxZ, loY, hiY }
    overpassMap.set(key, entry)
    overpassBoxes.push(entry)
  } else {
    if (minX < entry.minX) entry.minX = minX
    if (maxX > entry.maxX) entry.maxX = maxX
    if (minZ < entry.minZ) entry.minZ = minZ
    if (maxZ > entry.maxZ) entry.maxZ = maxZ
    if (loY < entry.loY) entry.loY = loY
    if (hiY > entry.hiY) entry.hiY = hiY
  }
  return entry
})

export const overpassSpans = overpassBoxes.map(s => Object.freeze({
  id: s.id,
  building: 0,
  hp: s.hp,
  glass: false,
  faces: 63,
  staticProp: true,
  kind: 'bridge',
  subkind: 'overpass',
  x: (s.minX + s.maxX) * 0.5,
  y: (s.loY + s.hiY) * 0.5,
  z: (s.minZ + s.maxZ) * 0.5,
  w: Math.max(1.2, s.maxX - s.minX),
  h: Math.max(0.85, s.hiY - s.loY),
  d: Math.max(1.2, s.maxZ - s.minZ)
}))

export function overpassAt(x, z, pad = 0, damageChunks = null) {
  return x >= -211 - pad && x <= -181 + pad && z >= 338 - pad && z <= 365 + pad ? queryDeck(x, z, pad, Infinity, damageChunks) : -Infinity
}
export function roadTarget(x, z) {
  for (let i = 0; i < deckProfiles.length; i++) {
    const s = deckProfiles[i]
    for (let j = 0; j < s.length; j++) {
      const p = s[j]
      if (p[3] !== p[2] && Math.abs(x - p[0]) <= 0.006 && Math.abs(z - p[1]) <= 0.006) return p[3]
    }
  }
  return null
}
export function deckLift(x, z) {
  let bestD2 = Infinity, lift = 0
  for (let i = 0; i < deckProfiles.length; i++) {
    const s = deckProfiles[i]
    for (let j = 0; j < s.length - 1; j++) {
      const a = s[j], b = s[j + 1]
      const dx = b[0] - a[0], dz = b[1] - a[1], lenSq = dx * dx + dz * dz
      let t = lenSq > 0 ? ((x - a[0]) * dx + (z - a[1]) * dz) / lenSq : 0
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const ex = x - (a[0] + dx * t), ez = z - (a[1] + dz * t), d2 = ex * ex + ez * ez
      if (d2 <= 1.44 && d2 < bestD2) {
        bestD2 = d2
        const da = a[3] - a[2]
        lift = da + (b[3] - b[2] - da) * t
      }
    }
  }
  return lift
}
export function onOverpass(p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return false
  const deck = overpassAt(p.x, p.z, 2.5)
  return deck > -Infinity && (p.y == null || (Number.isFinite(p.y) && p.y < deck + 5))
}
