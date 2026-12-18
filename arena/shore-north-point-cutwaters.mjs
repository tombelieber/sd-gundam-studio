// North Point cutwaters follow the existing shafts. The 2025 orthophoto shows
// seaward noses projecting about 0.9u beyond the slab. Inshore dimensions are estimates.
import { northPointShafts } from './shore-north-point-bearings.mjs'
import { isLand } from './shore.mjs'
import { covers } from './pier-contact.mjs'
import { northPointPiers } from './shore-north-point-data.mjs'

const PIER_PAD = 0.03
const CLEAR_X = 694
const CLEAR_HALF = 1.13
const SHAFT_HALF = 0.155
const SCALES = [1, 0.86, 0.72, 0.6]
const STENCIL = [
  [-0.38, -0.48], [-0.485, -0.37],
  [-0.485, 0.74], [-0.18, 1.22],
  [0.18, 1.22], [0.485, 0.74],
  [0.485, -0.37], [0.38, -0.48]
]
const SHAFT_CORNERS = [
  [-SHAFT_HALF, -SHAFT_HALF], [SHAFT_HALF, -SHAFT_HALF],
  [SHAFT_HALF, SHAFT_HALF], [-SHAFT_HALF, SHAFT_HALF]
]

function isClear(x, z) {
  if (Math.abs(x - CLEAR_X) <= CLEAR_HALF || isLand(x, z)) return false
  return northPointPiers.every((p) => !covers(p.outline, x, z, PIER_PAD))
}

function contains(ring, x, z) {
  return ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length]
    return (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0
  })
}

function buildOutline(s, nx, nz, scale) {
  // Two apex variants: inshore (nz >= 0) keeps baseline; seaward (nz < 0) widens u by 1.17 and scales fwd > 0 by 1.64
  const seaward = nz < 0
  return STENCIL.map(([lat, fwd]) => {
    const u = seaward ? lat * scale * 1.17 : lat * scale
    const v = seaward && fwd > 0 ? fwd * scale * 1.64 : fwd * scale
    return [s.x + nz * u + nx * v, s.z - nx * u + nz * v]
  })
}

function fitsCutwater(s, ring) {
  let cx = 0
  let cz = 0
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]
    cx += a[0]
    cz += a[1]
    if (!isClear(a[0], a[1])) return false
    for (const t of [0.25, 0.5, 0.75]) {
      if (!isClear(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))) return false
    }
  }
  if (!isClear(cx / ring.length, cz / ring.length)) return false
  return SHAFT_CORNERS.every(([dx, dz]) => contains(ring, s.x + dx, s.z + dz))
}

export function northPointCutwaters() {
  const hulls = []
  for (const s of northPointShafts()) {
    if (!(s.x >= 642 && s.x < 730 && s.span > 1.9 && s.z <= -52)) continue
    const len = Math.hypot(s.nx, s.nz)
    if (!len || !isClear(s.x, s.z)) continue
    const nx = s.nx / len
    const nz = s.nz / len
    for (const scale of SCALES) {
      const outline = buildOutline(s, nx, nz, scale)
      if (!fitsCutwater(s, outline)) continue
      hulls.push({ x: s.x, z: s.z, base: -3.60, h: -2.57, outline })
      break
    }
  }
  return hulls
}
