import { northPointSpan } from './north-point-span.mjs'

const SHAFT_BASE = -3.6
const BEAM_BASE = Math.max(2.4, -1 + 3.4) // >= 3.40u clearance above Y = -1 pilot path
const BEAM_TOP = 2.592
const BEAM_DEPTH = 0.46
const DEDUP_EPS = 1e-4

const makeBeam = (x, z, w, angle) => ({ x, z, w, d: BEAM_DEPTH, base: BEAM_BASE, h: BEAM_TOP, angle })

// Plate outlines are mirrored strips: outline[i] (left edge) pairs with
// outline[len - 1 - i] (reversed right edge) for local deck footprint width and lateral normal.
function measurePlate(outline) {
  const sections = []
  const len = outline ? outline.length : 0
  for (let i = 0, half = len >> 1; i < half; i++) {
    const [lx, lz] = outline[i]
    const [rx, rz] = outline[len - 1 - i]
    const dx = rx - lx
    const dz = rz - lz
    const span = Math.hypot(dx, dz)
    if (span > 1e-6) {
      sections.push({ mx: (lx + rx) * 0.5, mz: (lz + rz) * 0.5, nx: dx / span, nz: dz / span, span })
    }
  }
  return sections
}

function closestSection(sections, x, z) {
  let best = { nx: 1, nz: 0, span: 0 }
  let bestD2 = Infinity
  for (const s of sections) {
    const d2 = (x - s.mx) ** 2 + (z - s.mz) ** 2
    if (d2 < bestD2) {
      bestD2 = d2
      best = s
    }
  }
  return best
}

function collectShafts() {
  const shafts = []
  let sections = []
  northPointSpan(
    (plate) => { sections = measurePlate(plate && plate.outline) },
    (x, z, w, d, _base, top, angle = 0) => {
      const { nx, nz, span } = closestSection(sections, x, z)
      const shaft = { x, z, w, d, base: SHAFT_BASE, h: top, angle, nx, nz, span }
      // Deduplicate coincident shafts by keeping the widest associated deck footprint.
      const dup = shafts.findIndex((s) => Math.hypot(s.x - x, s.z - z) < DEDUP_EPS)
      if (dup === -1) shafts.push(shaft)
      else if (span > shafts[dup].span) shafts[dup] = shaft
    }
  )
  return shafts
}

export function northPointShafts() {
  return collectShafts()
}

export function northPointBearings() {
  const shafts = collectShafts()
  const pairs = []
  // Pair aligned opposing full-carriageway shafts: |dot| >= 0.72 rejects widely staggered pairs,
  // while opposite signed dot products require opposing carriageway lateral normals.
  for (let i = 0; i < shafts.length; i++) {
    const a = shafts[i]
    if (a.span <= 1.9) continue
    for (let j = i + 1; j < shafts.length; j++) {
      const b = shafts[j]
      if (b.span <= 1.9) continue
      const dx = b.x - a.x
      const dz = b.z - a.z
      const dist = Math.hypot(dx, dz)
      if (dist <= 1.8 || dist >= 3.65) continue
      const dotA = (dx * a.nx + dz * a.nz) / dist
      const dotB = (dx * b.nx + dz * b.nz) / dist
      if (Math.abs(dotA) < 0.72 || Math.abs(dotB) < 0.72 || dotA * dotB >= 0) continue
      pairs.push({ i, j, dist, dx, dz })
    }
  }
  pairs.sort((p, q) => p.dist - q.dist || p.i - q.i || p.j - q.j)
  const used = new Uint8Array(shafts.length)
  const beams = []
  for (const { i, j, dist, dx, dz } of pairs) {
    if (used[i] || used[j]) continue
    used[i] = used[j] = 1
    const a = shafts[i]
    const b = shafts[j]
    beams.push(makeBeam((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, dist + 1.1, Math.atan2(dz, dx)))
  }
  for (let i = 0; i < shafts.length; i++) {
    if (used[i]) continue
    const s = shafts[i]
    const w = Math.min(2.05, Math.max(0.6, s.span * 0.85))
    beams.push(makeBeam(s.x, s.z, w, Math.atan2(s.nz, s.nx)))
  }
  return beams
}
