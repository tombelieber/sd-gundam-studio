import { treadAt } from './findlay-grade.mjs'
import { railDeck, railSoffit, railRay } from './tram-plinth.mjs'
import { overpassAt, overpassRay } from './tram-decks.mjs'
import { junctionGrade } from './findlay-junction.mjs'
import { localBuildings, estateFloor, estateCeiling, estateHit, estateHasAbove } from './estate-contact.mjs'
import { isLand } from './shore.mjs'
import { bridgeAt, bridgeRay } from './roads-bridges.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { contactMargin, nearBuildings } from './skyline-collision.mjs'
import { austinGrade } from './austin-grade.mjs'
import { boxes,DECK_X,DECK_Z } from './cover-layout.mjs'
import { appendSolids, entry, envelopeRoof, traceStructures, surfaceAt } from './destruction.mjs'
import { rubbleFloorAt, rubbleRay } from './rubble-mounds-field.mjs'
export { boxes,DECK_X,DECK_Z }

function ridgeGrade(x, z, peak, homes) {
  if (homes && x >= -430 && x <= -400 && z >= 400 && z <= 428) return Math.max(austinGrade(x, z), terrainHeight(x, z))
  return peak ? Math.max(junctionGrade(x, z),treadAt(x,z)) : terrainHeight(x, z)
}

function onDeck(x, z, pad) {
  return Math.abs(x) <= DECK_X + pad && Math.abs(z) <= DECK_Z + pad
}

function covers(box, x, z, pad) {
  return Math.abs(x - box.x) <= box.w/2 + pad + contactMargin &&
    Math.abs(z - box.z) <= box.d/2 + pad + contactMargin
}

export function nearby(x, z, radius = 5, damageChunks, airspace) {
  const out = boxes.filter(box => covers(box, x, z, radius))
  if (!onDeck(x, z, -radius)) {
    for (const box of nearBuildings(x, z, radius)) {
      if (airspace?.peak && box.peakProxy) continue
      if (airspace?.peakHomes && box.peakHomesProxy) continue
      if (covers(box, x, z, radius)) out.push(box)
    }
  }
  if (airspace?.shells) localBuildings(airspace,x,z,radius,out)
  if (!damageChunks?.length && !out.some(box=>box.landmark)) return out
  const solids = []
  for (const box of out) appendSolids(solids,box,x,z,radius,damageChunks)
  return solids
}

// Official Dec 2026 Kai Tak Sports Park Main Stadium elliptical roof & promenade collider.
// Active strictly in Open-World / Kai Tak 5v5 Clash (airspace.east > 600); Kowloon 5v5 Clash untouched.
export const KAI_TAK_STADIUM = Object.freeze({
  cx: 635.88,
  cz: -691.64,
  rx: 23.0,
  rz: 28.0,
  rimHeight: 8.6,
  domePeak: 10.8
})

export function kaiTakSurfaceAt(x, z, pad = 0) {
  const rx = KAI_TAK_STADIUM.rx + pad
  const rz = KAI_TAK_STADIUM.rz + pad
  const nx = (x - KAI_TAK_STADIUM.cx) / rx
  const nz = (z - KAI_TAK_STADIUM.cz) / rz
  const r2 = nx * nx + nz * nz
  if (r2 <= 1.0) {
    const dome = Math.sqrt(Math.max(0, 1 - r2))
    return KAI_TAK_STADIUM.rimHeight + dome * (KAI_TAK_STADIUM.domePeak - KAI_TAK_STADIUM.rimHeight)
  }
  // Kai Tak Sports Park plaza & Cruise Terminal runway deck
  if (x >= 520 && x <= 960 && z >= -820 && z <= -340) return 0.35
  return -Infinity
}

export function groundAt(x, z, pad = 0, airspace) {
  if (onDeck(x, z, pad)) return 0
  let h = isLand(x, z) ? Math.max(-1, ridgeGrade(x, z, airspace?.peak, airspace?.peakHomes)) : -2.6
  if (airspace && airspace.east > 600) {
    const kt = kaiTakSurfaceAt(x, z, pad)
    if (kt > h) h = kt
  }
  return h
}

const floorScratch = [], ceilingScratch = [], probeScratch = []

export function hasNearbyAbove(x, z, radius, low, airspace) {
  for (let i = 0; i < boxes.length; ++i) {
    const box = boxes[i]
    if (box.h > low && covers(box, x, z, radius)) return true
  }
  if (!onDeck(x, z, -radius)) {
    const list = nearBuildings(x, z, radius, probeScratch)
    for (let i = 0; i < list.length; ++i) {
      const box = list[i]
      if (airspace?.peak && box.peakProxy) continue
      if (airspace?.peakHomes && box.peakHomesProxy) continue
      if (box.h > low && covers(box, x, z, radius) && envelopeRoof(box,x,z,radius)>low) return true
    }
  }
  return airspace?.shells ? estateHasAbove(airspace, x, z, radius, low) : false
}

// Pad expands solid volumes with a square horizontal footprint. Keep the
// common on-deck movement query allocation-free, including the approach lanes.
export function floorAt(x, z, pad = 0, damageChunks, feetY=Infinity, bodyHeight=3.2, airspace, ignoreRubble = false) {
  let top = groundAt(x, z, pad, airspace)
  if (onDeck(x, z, pad)) {
    for (let i = 0; i < boxes.length; ++i) {
      const box = boxes[i]
      if (box.h > top && covers(box, x, z, pad)) {
        const roof = damageChunks?.length || bodyHeight===0 ? surfaceAt(box,x,z,pad,damageChunks,feetY,bodyHeight) : box.h
        top = Math.max(top,roof)
      }
    }
  }
  if (!onDeck(x, z, -pad)) {
    const street = bridgeAt(x, z, pad, airspace?.span, damageChunks)
    const deck = airspace?.peak ? Math.max(street, overpassAt(x,z,pad,damageChunks)) : street
    if (bodyHeight!==0 || deck<=feetY+1e-6) top = Math.max(top, deck)
    if (airspace?.peak) {
      const rail = railDeck(x,z,pad,feetY,bodyHeight)
      if (bodyHeight!==0 || rail<=feetY+1e-6) top=Math.max(top,rail)
    }
    const list = nearBuildings(x, z, pad, floorScratch)
    for (let i = 0; i < list.length; ++i) {
      const box = list[i]
      if (airspace?.peak && box.peakProxy) continue
      if (airspace?.peakHomes && box.peakHomesProxy) continue
      if (box.h > top && covers(box, x, z, pad)) {
        const roof = damageChunks?.length || bodyHeight===0 || box.ground!=null || box.landmark
          ? surfaceAt(box,x,z,pad,damageChunks,feetY,bodyHeight) : box.h
        top = Math.max(top,roof)
      }
    }
    if (!ignoreRubble && damageChunks?.length) {
      const rubble = rubbleFloorAt(x, z, damageChunks, feetY, bodyHeight)
      if (rubble > top) top = rubble
    }
  }
  return airspace?.shells ? estateFloor(airspace,x,z,pad,feetY,bodyHeight,top,damageChunks) : top
}

export function ceilingAt(x,z,pad=0,damageChunks,feetY=0,airspace) {
  const damaged = damageChunks?.length
  if(!damaged && onDeck(x,z,-pad)) return Infinity
  let limit = airspace?.peak ? railSoffit(x,z,pad,feetY) : Infinity
  if (damaged) {
    for (let i = 0; i < boxes.length; ++i) {
      const box = boxes[i]
      if (box.h > feetY && covers(box, x, z, pad)) {
        limit = Math.min(limit, surfaceAt(box, x, z, pad, damageChunks, feetY, 0, true))
      }
    }
  }
  if (!onDeck(x, z, -pad)) {
    const list = nearBuildings(x, z, pad, ceilingScratch)
    for (let i = 0; i < list.length; ++i) {
      const box = list[i]
      if (airspace?.peak && box.peakProxy) continue
      if (airspace?.peakHomes && box.peakHomesProxy) continue
      if(!damaged && box.ground==null) continue
      if(damaged && !covers(box, x, z, pad)) continue
      if (box.h>feetY) limit = Math.min(limit,surfaceAt(box,x,z,pad,damageChunks,feetY,0,true))
    }
  }
  return airspace?.shells ? estateCeiling(airspace,x,z,pad,feetY,limit,damageChunks) : limit
}

const platform = {x:0, z:0, w:DECK_X*2, d:DECK_Z*2, h:0}

function terrainTouches(a, dx, dy, dz, t, pad, span, peak, homes, damageChunks) {
  const x = a.x + t*dx, z = a.z + t*dz
  if (onDeck(x, z, 0)) return false
  const y = a.y + t*dy - pad
  return y <= -3 || (y <= ridgeGrade(x, z, peak, homes) && isLand(x, z)) ||
    (pad>0 && (y<=bridgeAt(x,z,pad,span,damageChunks) || (peak && y<=overpassAt(x,z,pad,damageChunks))))
}

// Sample the terrain and raised roads more finely than the narrowest
// viaduct. Refine the first crossing so the chase camera moves smoothly.
function terrainHit(a, dx, dy, dz, length, end, pad,span, peak = false, homes = false, damageChunks = null) {
  const count = Math.max(1, Math.ceil(length*end / .5))
  for (let i = 0; i <= count; i++) {
    let hi = end*i/count
    if (!terrainTouches(a, dx, dy, dz, hi, pad, span, peak, homes, damageChunks)) continue
    if (i === 0) return 0
    let lo = end*(i-1)/count
    for (let j = 0; j < 7; j++) {
      const mid = (lo + hi)/2
      if (terrainTouches(a, dx, dy, dz, mid, pad, span, peak, homes, damageChunks)) hi = mid
      else lo = mid
    }
    return hi
  }
  return Infinity
}

function firstHit(a, b, pad, damageChunks,airspace) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
  let best = Infinity
  const low = Math.min(a.y, b.y) - pad
  if (Math.min(a.y, b.y) < 0) best = entry(a, dx, dy, dz, platform, -3, pad)
  best = traceStructures(a, b, damageChunks, pad, best, null, airspace)
  if (onDeck(a.x, a.z, -pad) && onDeck(b.x, b.z, -pad)) return best
  if (damageChunks?.length && best > 0) {
    best = rubbleRay(a, dx, dy, dz, best, damageChunks, pad)
  }
  const length = Math.hypot(dx,dz)
  if (best > 0 && low <= 125) {
    if (!pad && low<=28) {
      best=bridgeRay(a,dx,dy,dz,best,damageChunks,airspace?.span)
      if (airspace?.peak) best=overpassRay(a,dx,dy,dz,best,damageChunks)
    }
    best = Math.min(best, terrainHit(a, dx, dy, dz, length, Math.min(1, best), pad,airspace?.span, airspace?.peak, airspace?.peakHomes, damageChunks))
    if (airspace?.peak && best>0) best=Math.min(best,railRay(a,dx,dy,dz,Math.min(1,best),pad))
  }
  return best
}

export function obstruction(a, b, pad = 0, damageChunks, airspace) {
  const hit = Math.min(1, firstHit(a, b, pad, damageChunks,airspace))
  return airspace?.shells ? estateHit(airspace,a,b,pad,hit,damageChunks) : hit
}

export function blocked(a, b, pad = 0, damageChunks, airspace) {
  const hit = firstHit(a, b, pad, damageChunks, airspace)
  return Number.isFinite(hit) || !!airspace?.shells && estateHit(airspace, a, b, pad, 1,damageChunks) < 1
}
