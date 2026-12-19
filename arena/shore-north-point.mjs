import { ShapeUtils, Vector2 } from 'three'
import { fabrication, steel, iron, enamel, lamp, porcelain, window as glazing } from './shore-builder.mjs'
import { northPointPiers } from './shore-north-point-data.mjs'
import { pierRoofs } from './shore-north-point-roofs.mjs'
import { crossheads } from './shore-north-point-crossheads.mjs'
import { coast } from './shore-data.mjs'
import { streetGates, streetFacades } from './shore-north-point-gates.mjs'

const PILES_BOTTOM = -3.25
const PILES_TOP = -1.045
const SLAB_TOP = -0.88
const PARAPET_RISE = 0.064
const CAP_RISE = 0.082
const CAP_DEPTH = -0.055
const FENDER_BOTTOM = -2.68
const FENDER_TOP = -0.88
const MIN_TRI_CROSS_SQ = 1e-15

const PALETTES = {
  west: {
    roof: 0x726e67,
    piles: 0x323436,
    slab: 0xc8c3b8,
    lowerOpen: 0x222528,
    waist: 0xb5b7b9,
    waistFinish: porcelain,
    shadowStrip: 0x2b2f33,
    upperCharcoal: 0x25282c,
    upperGlaze: 0x272d33,
    eaves: 0xd6d1c6,
    parapet: 0xdcd6c8,
    capEdge: 0x55534e,
    capTop: 0x6c6861,
    rib: 0xd8d3c8,
    ribSide: 0xc1bcb1,
    rail: 0xdad5ca,
    lintel: 0xd6d1c5,
    entryBack: 0x1e2124,
    downpipe: 0x6e2924,
    marker: 0xd4851f,
    eaveLamp: 0xcfa66b,
    fender: 0x1e2023,
    fenderSide: 0x25282c,
    shutter: 0x191c1f,
  },
  east: {
    roof: 0x858380,
    piles: 0x2f3439,
    slab: 0xc7cacd,
    lowerOpen: 0x1f242a,
    waist: 0x8a99a6,
    waistFinish: enamel,
    shadowStrip: 0x282e35,
    upperCharcoal: 0x232930,
    upperGlaze: 0x242d36,
    eaves: 0xd6d9db,
    parapet: 0xdadcd8,
    capEdge: 0x52575d,
    capTop: 0x727578,
    rib: 0xd8dbdc,
    ribSide: 0xbfc4c8,
    rail: 0xd8dde0,
    lintel: 0xd5d2c9,
    entryBack: 0x1d2126,
    downpipe: 0x6a2824,
    marker: 0xd6a024,
    eaveLamp: 0xd2ac72,
    fender: 0x1d2023,
    fenderSide: 0x24282d,
    shutter: 0x181c21,
  },
}

const okTri = (a, b, c) => {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const uz = b[2] - a[2]
  const vx = c[0] - a[0]
  const vy = c[1] - a[1]
  const vz = c[2] - a[2]
  const cx = uy * vz - uz * vy
  const cy = uz * vx - ux * vz
  const cz = ux * vy - uy * vx
  return cx * cx + cy * cy + cz * cz > MIN_TRI_CROSS_SQ
}

const safeQuad = (b, p0, p1, p2, p3, color, finish = porcelain, shade = 1) => {
  if (p2 === p3) {
    if (okTri(p0, p1, p2)) b.quad(p0, p1, p2, p2, color, finish, shade)
    return
  }
  if (okTri(p0, p1, p2) && okTri(p0, p2, p3)) {
    b.quad(p0, p1, p2, p3, color, finish, shade)
  }
}

const makeEdgeFrame = (a, bPt) => {
  const dx = bPt[0] - a[0]
  const dz = bPt[1] - a[1]
  const len = Math.hypot(dx, dz)
  if (len <= 1e-9) return null
  const tx = dx / len
  const tz = dz / len
  const nx = -tz
  const nz = tx
  const pt = (d, y, out = 0) => [a[0] + tx * d + nx * out, y, a[1] + tz * d + nz * out]
  return { ax: a[0], az: a[1], bx: bPt[0], bz: bPt[1], len, pt }
}

// Emits a vertical wall quad flush on the ring edge with optional top-edge AO shading.
const addWallBand = (b, e, y0, y1, color, finish = porcelain, shade = 1, topShade = false) => {
  const p0 = [e.ax, y0, e.az]
  const p1 = [e.bx, y0, e.bz]
  const p2 = [e.bx, y1, e.bz]
  const p3 = [e.ax, y1, e.az]
  if (topShade) safeQuad(b, p2, p3, p0, p1, color, finish, shade)
  else safeQuad(b, p0, p1, p2, p3, color, finish, shade)
}

const addStrip = (b, e, u0, u1, y0, y1, out, color, finish = porcelain, shade = 1, topShade = false) => {
  const p0 = e.pt(u0, y0, out)
  const p1 = e.pt(u1, y0, out)
  const p2 = e.pt(u1, y1, out)
  const p3 = e.pt(u0, y1, out)
  if (topShade) safeQuad(b, p2, p3, p0, p1, color, finish, shade)
  else safeQuad(b, p0, p1, p2, p3, color, finish, shade)
}

// Single-sided L-fold return for grazing-angle parallax on select columns and fenders.
const addSideReturn = (b, e, u, y0, y1, out0, out1, forward, color, finish, shade) => {
  const near0 = e.pt(u, y0, out0)
  const far0 = e.pt(u, y0, out1)
  const far1 = e.pt(u, y1, out1)
  const near1 = e.pt(u, y1, out0)
  if (forward) safeQuad(b, far0, near0, near1, far1, color, finish, shade)
  else safeQuad(b, near0, far0, far1, near1, color, finish, shade)
}

const addParapetTop = (b, e, yCap, pal) => {
  const outA = [e.ax, yCap, e.az]
  const outB = [e.bx, yCap, e.bz]
  const inB = e.pt(e.len, yCap, CAP_DEPTH)
  const inA = e.pt(0, yCap, CAP_DEPTH)
  safeQuad(b, inB, inA, outA, outB, pal.capTop, porcelain, 0.9)
}

const addRoofFill = (b, outline, h, roofColor) => {
  const contour = outline.map(([x, z]) => new Vector2(x, -z))
  const verts = outline.map(([x, z]) => [x, h, z])
  const tris = ShapeUtils.triangulateShape(contour, [])
  for (let i = 0; i < tris.length; i++) {
    const tri = tris[i]
    const v2 = verts[tri[2]]
    safeQuad(b, verts[tri[0]], verts[tri[1]], v2, v2, roofColor, porcelain, 1)
  }
}

// Street facade stays flush at depth 0 so streetGates can build in front at 0.02..0.09.
const addStreetEdge = (b, e, pier, pal) => {
  const { base, h } = pier
  const yLintel = h - 0.16
  const yParapet = h + PARAPET_RISE
  const yCap = h + CAP_RISE
  addWallBand(b, e, PILES_BOTTOM, PILES_TOP, pal.piles, porcelain, 0.55)
  addWallBand(b, e, PILES_TOP, base, pal.slab, porcelain, 0.82)
  addWallBand(b, e, base, yLintel, pal.entryBack, porcelain, 0.72, true)
  addWallBand(b, e, yLintel, h, pal.lintel, porcelain, 0.88)
  addWallBand(b, e, h, yParapet, pal.parapet, porcelain, 0.9)
  addWallBand(b, e, yParapet, yCap, pal.capEdge, iron, 0.82)
  addParapetTop(b, e, yCap, pal)
}

const addFacadeStrata = (b, e, levels, pal, useGlazing) => {
  const { yWaist0, yWaist1, yUpper0, yEaves0, h, yParapet, yCap } = levels
  addWallBand(b, e, PILES_BOTTOM, PILES_TOP, pal.piles, porcelain, 0.55)
  addWallBand(b, e, PILES_TOP, SLAB_TOP, pal.slab, porcelain, 0.8)
  addWallBand(b, e, SLAB_TOP, yWaist0, pal.lowerOpen, porcelain, 0.7, true)
  addWallBand(b, e, yWaist0, yWaist1, pal.waist, pal.waistFinish, 0.86)
  addWallBand(b, e, yWaist1, yUpper0, pal.shadowStrip, porcelain, 0.78, true)
  if (useGlazing) {
    addWallBand(b, e, yUpper0, yEaves0, pal.upperGlaze, glazing, 0.84, true)
  } else {
    addWallBand(b, e, yUpper0, yEaves0, pal.upperCharcoal, porcelain, 0.75, true)
  }
  addWallBand(b, e, yEaves0, h, pal.eaves, porcelain, 0.86)
  addWallBand(b, e, h, yParapet, pal.parapet, porcelain, 0.9)
  addWallBand(b, e, yParapet, yCap, pal.capEdge, iron, 0.82)
  addParapetTop(b, e, yCap, pal)
}

const addArticulation = (b, e, levels, pal, state, useGlazing) => {
  const { len } = e
  if (len < 0.2) return
  const { yWaist0, yUpper0, yEaves0, h } = levels

  // Hint of second-storey off-white guard rail running across the upper gallery band.
  if (len >= 0.45) {
    addStrip(b, e, 0.04, len - 0.04, yUpper0 + 0.075, yUpper0 + 0.104, 0.018, pal.rail, steel, 0.92)
  }

  const ribCount = Math.max(1, Math.round(len))
  const pitch = len / ribCount
  const ribHalf = Math.min(0.042, len * 0.22)

  for (let k = 0; k < ribCount; k++) {
    const idx = state.bay++
    const u = (k + 0.5) * pitch
    const u0 = u - ribHalf
    const u1 = u + ribHalf

    addStrip(b, e, u0, u1, SLAB_TOP, h, 0.028, pal.rib, porcelain, 0.82)
    if (len >= 0.85 && idx % 2 === 0) {
      const forward = idx % 4 === 0
      addSideReturn(b, e, forward ? u1 : u0, SLAB_TOP, h, 0.002, 0.028, forward, pal.ribSide, porcelain, 0.78)
    }

    // Occasional dark red downpipe tucked beside a column, paired with a small safety marker.
    if (len >= 1.15 && idx % 3 === 1 && u1 + 0.06 < len - 0.06) {
      const pu = u1 + 0.026
      addStrip(b, e, pu - 0.014, pu + 0.014, SLAB_TOP, yEaves0, 0.036, pal.downpipe, enamel, 0.74)
      if (idx % 6 === 1 && pu + 0.045 < len - 0.04) {
        addStrip(b, e, pu - 0.034, pu + 0.034, SLAB_TOP + 0.03, SLAB_TOP + 0.14, 0.042, pal.marker, enamel, 0.88)
      }
    }

    // Subtle intermittent warm bar tucked beneath the eaves and dark lower bay variation.
    if (len >= 1.2 && k < ribCount - 1) {
      const bayCenter = (k + 1) * pitch
      const lampHalf = Math.min(0.21, pitch * 0.24)
      if (idx % 3 === 1 && bayCenter - lampHalf > 0.08 && bayCenter + lampHalf < len - 0.08) {
        addStrip(b, e, bayCenter - lampHalf, bayCenter + lampHalf, yEaves0 - 0.03, yEaves0, 0.018, pal.eaveLamp, lamp, 0.86)
      }
      if (!useGlazing && idx % 4 === 2 && bayCenter - 0.22 > 0.08 && bayCenter + 0.22 < len - 0.08) {
        addStrip(b, e, bayCenter - 0.2, bayCenter + 0.2, SLAB_TOP + 0.02, yWaist0 - 0.03, 0.015, pal.shutter, iron, 0.7, true)
      }
    }
  }
}

// Closely spaced charcoal vertical fenders with 3-on / 1-gap alternation and select L-folds.
const addFenders = (b, e, pal) => {
  const { len } = e
  if (len < 0.65) return
  const margin = 0.11
  const usable = len - margin * 2
  if (usable <= 0.1) return
  const slots = Math.max(2, Math.floor(usable / 0.33) + 1)
  const step = usable / (slots - 1)
  const halfW = 0.048

  for (let i = 0; i < slots; i++) {
    if (i % 4 === 3) continue
    const u = margin + i * step
    const u0 = u - halfW
    const u1 = u + halfW
    addStrip(b, e, u0, u1, FENDER_BOTTOM, FENDER_TOP, 0.052, pal.fender, porcelain, 0.58)
    const phase = i % 4
    if (phase === 0 || phase === 2) {
      const forward = phase === 2
      addSideReturn(b, e, forward ? u1 : u0, FENDER_BOTTOM, FENDER_TOP, 0.002, 0.052, forward, pal.fenderSide, iron, 0.55)
    }
  }
}

const buildPier = (b, pier) => {
  const isEast = pier.id === 17989
  const pal = isEast ? PALETTES.east : PALETTES.west
  const { outline, h } = pier
  const yEaves0 = h - 0.15
  const yUpper0 = yEaves0 - (isEast ? 0.28 : 0.32)
  const yWaist1 = yUpper0 - 0.065
  const yWaist0 = yWaist1 - 0.27
  const levels = {
    yWaist0,
    yWaist1,
    yUpper0,
    yEaves0,
    h,
    yParapet: h + PARAPET_RISE,
    yCap: h + CAP_RISE,
  }

  addRoofFill(b, outline, h, pal.roof)

  const state = { bay: 0 }
  const count = outline.length
  for (let i = 0; i < count; i++) {
    const edge = makeEdgeFrame(outline[i], outline[(i + 1) % count])
    if (!edge) continue
    const isStreet = i === 0 || (isEast && i === 1)
    if (isStreet) {
      addStreetEdge(b, edge, pier, pal)
      continue
    }
    const useGlazing = edge.len >= 1.1 && (i % 2 === 1 || edge.len >= 3.1)
    addFacadeStrata(b, edge, levels, pal, useGlazing)
    addArticulation(b, edge, levels, pal, state, useGlazing)
    addFenders(b, edge, pal)
  }
}

function apronFenders(b) {
  const zone = (x, z) => (x >= 6810 && x <= 6910 && z >= -780 && z <= -600 ? 1 : x >= 7020 && x <= 7120 && z >= -860 && z <= -680 ? 2 : 0)
  const rings = typeof coast[0] === 'number' ? [coast] : coast
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const z0 = zone(ring[i], ring[i + 1])
      const j = i + 2 < ring.length ? i + 2 : 0
      if (!z0 || zone(ring[j], ring[j + 1]) !== z0) continue
      const e = makeEdgeFrame([ring[i] * 0.1, ring[i + 1] * 0.1], [ring[j] * 0.1, ring[j + 1] * 0.1])
      if (!e || e.len < 0.55) continue
      addStrip(b, e, 0, e.len, -2.94, -1.06, 0.024, 0x3e4846, porcelain, 0.58)
      addStrip(b, e, 0, e.len, -1.16, -1.0, 0.029, 0xa8a49a, porcelain, 0.82)
      const n = Math.max(1, Math.floor((e.len - 0.24) / 0.32))
      const start = (e.len - (n - 1) * 0.32) * 0.5
      for (let k = 0; k < n; k++) {
        const c = start + k * 0.32
        const u0 = c - 0.0645
        const u1 = c + 0.0645
        addStrip(b, e, u0, u1, -2.95, -0.975, 0.067, 0x292725, porcelain, 0.86)
        if (k % 2 === 1) addSideReturn(b, e, k % 4 === 1 ? u1 : u0, -2.95, -0.975, 0.024, 0.067, k % 4 === 1, 0x292725, porcelain, 0.62)
        if (k % 5 === 2) addStrip(b, e, u0, u1, -1.31, -1.21, 0.073, 0x6f767b, steel, 0.78)
      }
    }
  }
}

export function northPoint(fittings) {
  const b = fabrication()
  for (let i = 0; i < northPointPiers.length; i++) {
    buildPier(b, northPointPiers[i])
  }
  apronFenders(b)
  pierRoofs(b)
  streetFacades(b)

  const mesh = fittings.mount('North Point Ferry Piers • 東西碼頭', b, 860, true, 'district')
  const updateGates = streetGates(mesh)
  const support = fabrication()
  crossheads(support)
  const trestles = fittings.mount('North Point • viaduct bearings', support, 540, true, 'district')
  return (state, camera, weather) => {
    if (!state?.airspace || state.clash) {
      mesh.visible = false
      trestles.visible = false
    }
    updateGates(camera, weather)
  }
}
