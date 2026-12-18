import { northPointPiers } from './shore-north-point-data.mjs'
import { steel, iron, enamel, porcelain, lamp, shutter, window as glazing } from './shore-builder.mjs'
import { gateSigns } from './shore-north-point-signs.mjs'

const WEST_ID = 17761
const EAST_ID = 17989
const LINTEL_OUT = 0.056
const SIGN_OUT = LINTEL_OUT + 0.01

const C = {
  concrete: 0xc5bfb3,
  concreteDark: 0x9b9589,
  cream: 0xdfd8c8,
  navy: 0x263f5e,
  teal: 0x193c40,
  cyan: 0x5c9a9b,
  ochre: 0xb68b4c,
  green: 0x2f5448,
  shutter: 0x939b94,
  grille: 0x2b3239,
  dark: 0x13171c,
  corridor: 0x2b3036,
  shadow: 0x0d1014,
  warm: 0xedd394,
  warmSoft: 0x3c4850,
  yellow: 0xf4c962,
  glass: 0x2a393f,
  rail: 0x9aa3ab,
  pipe: 0x4b4e4c,
  tile: 0xb4b2aa,
  tileSeam: 0x7a7e7b,
  shelf: 0xd5d0c4,
  recess: 0x232b32,
  coolGlow: 0x89b3b8,
  coolLight: 0xdce6e8,
  worktop: 0xcbd5dc,
  safety: 0xa6996c,
  routeBlue: 0x36648b,
}

const PACK_COLS = [0x7ea08a, 0xb59568, 0xd6cfc0, 0xb57c72, 0x6f8fa6]
const CAP_COLS = [0x4b6a56, 0x86673f, 0x999282, 0x8a5149, 0x45637a]

function frontOf(id, endIdx) {
  const site = northPointPiers.find(s => s.id === id)
  if (!site) return null
  const [x0, z0] = site.outline[0]
  const [x1, z1] = site.outline[endIdx]
  const w = Math.hypot(x1 - x0, z1 - z0)
  const tx = (x1 - x0) / w
  const tz = (z1 - z0) / w
  return {
    site, x0, z0, x1, z1, w, tx, tz,
    nx: -tz, nz: tx,
    base: site.base, h: site.h,
    pt: (r, y, out) => [x0 + tx * r - tz * out, y, z0 + tz * r + tx * out],
  }
}

export function loadLayout() {
  const west = frontOf(WEST_ID, 1)
  const east = frontOf(EAST_ID, 2)
  const signs = []
  if (west) {
    signs.push({
      key: 'west', front: west, row: 0,
      r0: west.w * 0.015, r1: west.w * 0.68,
      y0: west.h - 0.26, y1: west.h - 0.043,
      lintelOut: LINTEL_OUT, meshOut: SIGN_OUT,
    })
  }
  if (east) {
    signs.push({
      key: 'east', front: east, row: 1,
      r0: east.w * 0.485, r1: east.w * 0.885,
      y0: east.h - 0.285, y1: east.h - 0.039,
      lintelOut: LINTEL_OUT, meshOut: SIGN_OUT,
    })
  }
  const fronts = [west, east].filter(Boolean)
  const midX = fronts.reduce((s, f) => s + (f.x0 + f.x1) * 0.5, 0) / (fronts.length || 1)
  const midZ = fronts.reduce((s, f) => s + (f.z0 + f.z1) * 0.5, 0) / (fronts.length || 1)
  const southZ = fronts.reduce((m, f) => Math.min(m, f.z0, f.z1), 0) - 2
  return { west, east, signs, midX, midZ, southZ }
}

function panel(b, f, r0, r1, y0, y1, out, col, fin, shade = 1) {
  b.quad(f.pt(r0, y0, out), f.pt(r1, y0, out), f.pt(r1, y1, out), f.pt(r0, y1, out), col, fin, shade)
}

function horiz(b, f, r0, r1, y, out0, out1, col, fin, shade = 1) {
  b.quad(f.pt(r0, y, out0), f.pt(r1, y, out0), f.pt(r1, y, out1), f.pt(r0, y, out1), col, fin, shade)
}

function side(b, f, r, y0, y1, out0, out1, col, fin, shade = 1) {
  b.quad(f.pt(r, y0, out0), f.pt(r, y0, out1), f.pt(r, y1, out1), f.pt(r, y1, out0), col, fin, shade)
}

function pier(b, f, r0, r1, y0, y1, out, col, leftReveal, rightReveal) {
  panel(b, f, r0, r1, y0, y1, out, col, porcelain, 0.86)
  if (leftReveal) side(b, f, r0, y0, y1, 0.012, out, C.concreteDark, porcelain, 0.8)
  if (rightReveal) side(b, f, r1, y0, y1, 0.012, out, C.concreteDark, porcelain, 0.8)
}

function canopy(b, f, topY, thick, out) {
  const botY = topY - thick
  horiz(b, f, 0, f.w, topY, 0.012, out, C.concrete, porcelain, 0.96)
  panel(b, f, 0, f.w, botY, topY, out, C.concrete, porcelain, 0.88)
  horiz(b, f, 0, f.w, botY, 0.048, out, C.concreteDark, porcelain, 0.72)
  side(b, f, 0, botY, topY, 0.012, out, C.concreteDark, porcelain, 0.82)
  side(b, f, f.w, botY, topY, 0.012, out, C.concreteDark, porcelain, 0.82)
  panel(b, f, 0, f.w, botY - 0.025, botY, 0.018, C.shadow, porcelain, 0.9)
}

function octLamp(b, f, r, y, out, rad) {
  const s = rad * 0.4142
  b.quad(f.pt(r - rad, y, out), f.pt(r + rad, y, out), f.pt(r + s, y, out - rad), f.pt(r - s, y, out - rad), C.warm, lamp, 1)
  b.quad(f.pt(r - s, y, out + rad), f.pt(r + s, y, out + rad), f.pt(r + rad, y, out), f.pt(r - rad, y, out), C.warm, lamp, 1)
}

function stockedBay(b, f, r0, r1, y0, y1, seed = 0) {
  const bw = r1 - r0
  const bh = y1 - y0
  if (bw < 0.3 || bh < 0.17) return
  const pad = 0.02
  const topTrim = 0.016
  const ir0 = r0 + pad + 0.006
  const ir1 = r1 - pad - 0.006
  const iw = ir1 - ir0
  const innerY0 = y0 + 0.01
  const innerY1 = y1 - topTrim - 0.024
  const uh = innerY1 - innerY0

  panel(b, f, r0, r1, y0, y1, 0.021, C.recess, porcelain, 0.78)
  panel(b, f, ir0, ir1, innerY0, y1 - topTrim - 0.01, 0.023, C.coolGlow, porcelain, 0.84)
  panel(b, f, ir0 + iw * 0.08, ir1 - iw * 0.08, y1 - topTrim - 0.016, y1 - topTrim - 0.009, 0.025, C.coolGlow, lamp, 0.68)

  const lGap = iw * 0.08
  const lSeg = (iw - lGap * 3) * 0.5
  for (let i = 0; i < 2; i++) {
    const lr0 = ir0 + lGap + i * (lSeg + lGap)
    panel(b, f, lr0, lr0 + lSeg, y1 - topTrim - 0.008, y1 - topTrim - 0.001, 0.031, C.warm, lamp, 0.9)
  }

  side(b, f, r0, y0, y1, 0.021, 0.048, C.dark, porcelain, 0.72)
  side(b, f, r1, y0, y1, 0.021, 0.048, C.dark, porcelain, 0.72)
  horiz(b, f, r0, r1, y1, 0.021, 0.048, C.dark, porcelain, 0.66)
  panel(b, f, r0, r0 + pad, y0, y1, 0.048, C.corridor, porcelain, 0.84)
  panel(b, f, r1 - pad, r1, y0, y1, 0.048, C.corridor, porcelain, 0.84)
  panel(b, f, r0 + pad, r1 - pad, y1 - topTrim, y1, 0.048, C.corridor, porcelain, 0.82)

  horiz(b, f, r0, r1, y0, 0.021, 0.058, C.worktop, enamel, 0.92)
  panel(b, f, r0, r1, y0 - 0.011, y0, 0.058, C.tileSeam, steel, 0.84)
  side(b, f, r0, y0 - 0.011, y0, 0.044, 0.058, C.tileSeam, steel, 0.76)
  side(b, f, r1, y0 - 0.011, y0, 0.044, 0.058, C.tileSeam, steel, 0.76)

  const nShelves = bh >= 0.34 ? 3 : 2
  const tierH = uh / nShelves
  const cols = bw >= 0.72 ? 5 : 4
  const slotW = iw / cols
  for (let s = 0; s < nShelves; s++) {
    const sy = innerY0 + s * tierH
    horiz(b, f, ir0, ir1, sy, 0.024, 0.044, C.shelf, porcelain, 0.94)
    panel(b, f, ir0, ir1, sy - 0.007, sy, 0.044, C.shelf, porcelain, 0.84)
    side(b, f, ir0, sy - 0.007, sy, 0.024, 0.044, C.concreteDark, porcelain, 0.76)
    side(b, f, ir1, sy - 0.007, sy, 0.024, 0.044, C.concreteDark, porcelain, 0.76)
    const shelfH = tierH - 0.014
    const basePackH = shelfH * (s === 0 ? 0.74 : s === 1 ? 0.66 : 0.58)
    for (let c = 0; c < cols; c++) {
      const g = (c + s * 2 + seed) % PACK_COLS.length
      const p0 = ir0 + c * slotW + slotW * 0.12
      const p1 = ir0 + (c + 1) * slotW - slotW * 0.12
      const hMul = 0.78 + ((c * 3 + s * 2 + seed) % 4) * 0.09
      const ph = Math.min(shelfH * 0.86, basePackH * hMul)
      const py0 = sy + 0.001
      const py1 = py0 + ph
      const capH = Math.max(0.005, ph * 0.2)
      const pOut = 0.036 + ((c + s) % 2) * 0.003
      panel(b, f, p0, p1, py0, py1 - capH, pOut, PACK_COLS[g], enamel, 0.9)
      panel(b, f, p0, p1, py1 - capH, py1, pOut, CAP_COLS[g], enamel, 0.86)
      horiz(b, f, p0, p1, py1, 0.026, pOut, CAP_COLS[g], enamel, 0.94)
    }
  }

  const gx0 = ir0 + iw * 0.08
  const gx1 = ir0 + iw * 0.44
  const gw = Math.max(0.014, iw * 0.045)
  const gy0 = y0 + 0.012
  const gy1 = y1 - topTrim - 0.01
  const skew = Math.min(0.055, iw * 0.12)
  for (const sx of [gx0, gx1]) {
    b.quad(
      f.pt(sx, gy0, 0.05),
      f.pt(sx + gw, gy0, 0.05),
      f.pt(sx + gw + skew, gy1, 0.05),
      f.pt(sx + skew, gy1, 0.05),
      C.worktop, glazing, 0.86,
    )
  }
  const mHalf = 0.004
  for (const t of [0.34, 0.68]) {
    const mr = ir0 + iw * t
    panel(b, f, mr - mHalf, mr + mHalf, y0 + 0.002, y1 - topTrim, 0.051, C.rail, steel, 0.84)
  }
}

function westCorridorAccents(b, f, l0, l1, i0, i1, iy0, iy1, lintelBot) {
  const { base } = f
  const wallPt = (rA, rB, t, v, out) => {
    const yb = base + (iy0 - base) * t
    const yt = lintelBot + (iy1 - lintelBot) * t
    return f.pt(rA + (rB - rA) * t, yb + (yt - yb) * v, out)
  }
  const tBands = [[0.06, 0.32], [0.35, 0.61], [0.64, 0.9]]
  const vBands = [[0.08, 0.47], [0.51, 0.88]]
  for (let ti = 0; ti < tBands.length; ti++) {
    const [t0, t1] = tBands[ti]
    const sh = 0.86 - ti * 0.06
    for (const [v0, v1] of vBands) {
      b.quad(
        wallPt(l0, i0, t0, v0, 0.019),
        wallPt(l0, i0, t1, v0, 0.019),
        wallPt(l0, i0, t1, v1, 0.019),
        wallPt(l0, i0, t0, v1, 0.019),
        C.tile, porcelain, sh,
      )
      b.quad(
        wallPt(l1, i1, t1, v0, 0.019),
        wallPt(l1, i1, t0, v0, 0.019),
        wallPt(l1, i1, t0, v1, 0.019),
        wallPt(l1, i1, t1, v1, 0.019),
        C.tile, porcelain, sh,
      )
    }
  }

  const ceilPt = (t, u, out) => {
    const a = l0 + (i0 - l0) * t
    const c = l1 + (i1 - l1) * t
    return f.pt(a + (c - a) * u, lintelBot + (iy1 - lintelBot) * t, out)
  }
  for (const [u0, u1] of [[0.16, 0.21], [0.79, 0.84]]) {
    b.quad(
      ceilPt(0.96, u0, 0.019), ceilPt(0.96, u1, 0.019),
      ceilPt(0.04, u1, 0.019), ceilPt(0.04, u0, 0.019),
      C.corridor, porcelain, 0.72,
    )
    const um = (u0 + u1) * 0.5
    b.quad(
      ceilPt(0.96, um - 0.01, 0.022), ceilPt(0.96, um + 0.01, 0.022),
      ceilPt(0.04, um + 0.01, 0.022), ceilPt(0.04, um - 0.01, 0.022),
      C.rail, steel, 0.86,
    )
  }

  const floorPt = (t, u, out) => {
    const a = l0 + (i0 - l0) * t
    const c = l1 + (i1 - l1) * t
    return f.pt(a + (c - a) * u, base + (iy0 - base) * t, out)
  }
  for (const [u0, u1] of [[0.24, 0.29], [0.71, 0.76]]) {
    b.quad(
      floorPt(0.14, u0, 0.019), floorPt(0.14, u1, 0.019),
      floorPt(0.94, u1, 0.019), floorPt(0.94, u0, 0.019),
      C.safety, porcelain, 0.88,
    )
  }

  const kr0 = l0 + 0.02
  const kw = Math.min(0.16, Math.max(0.08, (i0 - l0) * 0.42))
  const kr1 = kr0 + kw
  const ky0 = base + 0.255
  const ky1 = base + 0.425
  const oBack = 0.022
  const o0 = 0.054
  const o1 = 0.032
  const aQuad = (a0, a1, ya, yb, d, col, fin, sh) => {
    const ra = kr0 + kw * a0
    const rb = kr0 + kw * a1
    const oa = o0 + (o1 - o0) * a0 + d
    const ob = o0 + (o1 - o0) * a1 + d
    b.quad(f.pt(ra, ya, oa), f.pt(rb, ya, ob), f.pt(rb, yb, ob), f.pt(ra, yb, oa), col, fin, sh)
  }
  side(b, f, kr0, ky0, ky1, oBack, o0, C.concreteDark, porcelain, 0.78)
  b.quad(f.pt(kr0, ky1, oBack), f.pt(kr1, ky1, oBack), f.pt(kr1, ky1, o1), f.pt(kr0, ky1, o0), C.concreteDark, porcelain, 0.86)
  b.quad(f.pt(kr0, ky0, oBack), f.pt(kr1, ky0, oBack), f.pt(kr1, ky0, o1), f.pt(kr0, ky0, o0), C.concreteDark, porcelain, 0.7)
  aQuad(0, 1, ky0, ky1, 0, C.corridor, enamel, 0.82)
  aQuad(0.08, 0.92, ky0 + 0.014, ky1 - 0.014, 0.003, C.teal, enamel, 0.92)
  aQuad(0.12, 0.88, ky1 - 0.032, ky1 - 0.019, 0.006, C.coolLight, lamp, 0.72)
  for (let i = 0; i < 3; i++) {
    const sy0 = ky0 + 0.028 + i * 0.034
    aQuad(0.14, 0.86, sy0, sy0 + 0.016, 0.006, i === 1 ? C.cyan : C.routeBlue, enamel, 0.94)
  }

  horiz(b, f, l0, l1, base + 0.015, 0.018, 0.058, C.concrete, porcelain, 0.86)
  panel(b, f, l0, l1, base, base + 0.015, 0.058, C.tileSeam, steel, 0.82)
  side(b, f, l0, base, base + 0.015, 0.052, 0.058, C.tileSeam, steel, 0.74)
  side(b, f, l1, base, base + 0.015, 0.052, 0.058, C.tileSeam, steel, 0.74)
}

function buildWest(b, f, sign) {
  const { w, base, h } = f
  const lintelBot = h - 0.285
  canopy(b, f, h, 0.04, 0.125)
  panel(b, f, 0, w, lintelBot, h - 0.038, 0.052, C.concrete, porcelain, 0.9)
  horiz(b, f, 0, w, lintelBot, 0.014, 0.052, C.concreteDark, porcelain, 0.72)
  panel(b, f, 0, w, lintelBot - 0.03, lintelBot, 0.015, C.shadow, porcelain, 0.85)
  panel(b, f, sign.r0, sign.r1, sign.y0, sign.y1, sign.lintelOut, C.cream, porcelain, 0.96)
  for (let i = 0; i < 4; i++) {
    const r = w * (0.1 + i * 0.24)
    horiz(b, f, r, r + 0.24, h - 0.044, 0.082, 0.102, C.warm, lamp, 1)
  }
  pier(b, f, 0, w * 0.065, base, lintelBot, 0.052, C.concrete, false, true)
  pier(b, f, w * 0.475, w * 0.535, base, lintelBot, 0.052, C.cream, true, true)
  panel(b, f, w * 0.475, w * 0.535, base, base + 0.09, 0.055, C.concreteDark, porcelain, 0.85)
  pier(b, f, w * 0.935, w, base, lintelBot, 0.052, C.concrete, true, false)

  const l0 = w * 0.065
  const l1 = w * 0.475
  const i0 = w * 0.2
  const i1 = w * 0.34
  const iy0 = base + 0.14
  const iy1 = h - 0.56
  panel(b, f, i0, i1, iy0, iy1, 0.013, C.shadow, porcelain, 0.9)
  b.quad(f.pt(l0, base, 0.016), f.pt(i0, iy0, 0.016), f.pt(i0, iy1, 0.016), f.pt(l0, lintelBot, 0.016), C.corridor, porcelain, 0.72)
  b.quad(f.pt(i1, iy0, 0.016), f.pt(l1, base, 0.016), f.pt(l1, lintelBot, 0.016), f.pt(i1, iy1, 0.016), C.corridor, porcelain, 0.72)
  b.quad(f.pt(i0, iy1, 0.016), f.pt(i1, iy1, 0.016), f.pt(l1, lintelBot, 0.016), f.pt(l0, lintelBot, 0.016), C.dark, porcelain, 0.85)
  b.quad(f.pt(l0, base, 0.016), f.pt(l1, base, 0.016), f.pt(i1, iy0, 0.016), f.pt(i0, iy0, 0.016), C.corridor, porcelain, 0.62)
  for (const t of [0.22, 0.52, 0.78]) {
    const a = l0 + (i0 - l0) * t
    const c = l1 + (i1 - l1) * t
    const y = lintelBot + (iy1 - lintelBot) * t
    const hw = (c - a) * 0.22
    const rm = (a + c) * 0.5
    panel(b, f, rm - hw, rm + hw, y - 0.016, y, 0.02, C.coolLight, lamp, 0.9)
  }
  westCorridorAccents(b, f, l0, l1, i0, i1, iy0, iy1, lintelBot)
  panel(b, f, l0 + 0.03, l1 - 0.03, h - 0.39, h - 0.335, 0.026, C.cyan, enamel, 0.94)
  panel(b, f, l0 + 0.02, l0 + 0.16, base + 0.44, base + 0.49, 0.022, C.cyan, enamel, 0.9)
  const rRail0 = w * 0.09
  const rRail1 = w * 0.33
  b.beam(f.pt(rRail0, base + 0.22, 0.044), f.pt(rRail1, base + 0.22, 0.044), 0.014, 0.014, C.rail, steel, false)
  b.beam(f.pt(rRail0, base + 0.13, 0.044), f.pt(rRail1, base + 0.13, 0.044), 0.012, 0.012, C.rail, steel, false)
  for (const t of [0, 0.5, 1]) {
    const rp = rRail0 + (rRail1 - rRail0) * t
    b.beam(f.pt(rp, base, 0.044), f.pt(rp, base + 0.23, 0.044), 0.012, 0.012, C.rail, steel, false)
  }

  const k0 = w * 0.535
  const k1 = w * 0.935
  const km = w * 0.755
  const valBot = h - 0.45
  const ctrY = base + 0.35
  panel(b, f, k0, k1, base, lintelBot, 0.013, C.dark, porcelain, 0.85)
  panel(b, f, k0, k1, valBot, lintelBot, 0.038, C.green, enamel, 0.9)
  panel(b, f, k0 + 0.02, km, base, ctrY, 0.036, C.cream, porcelain, 0.88)
  panel(b, f, k0 + 0.02, km, base, base + 0.1, 0.04, C.green, enamel, 0.86)
  panel(b, f, k0 + 0.03, km - 0.02, ctrY, valBot, 0.018, C.warmSoft, enamel, 0.92)
  stockedBay(b, f, k0 + 0.03, km - 0.02, ctrY + 0.03, valBot - 0.13, 0)
  panel(b, f, k0 + 0.05, km - 0.04, valBot - 0.035, valBot - 0.008, 0.024, C.warm, lamp, 1)
  panel(b, f, k0 + 0.02, km, valBot - 0.12, valBot, 0.034, C.glass, glazing, 0.9)
  horiz(b, f, k0 + 0.01, km + 0.01, ctrY + 0.01, 0.032, 0.062, C.cream, enamel, 0.95)
  panel(b, f, k0 + 0.01, km + 0.01, ctrY - 0.025, ctrY + 0.01, 0.062, C.concrete, enamel, 0.86)
  panel(b, f, km, k1 - 0.02, base + 0.04, valBot, 0.038, C.shutter, shutter, 0.86)
  panel(b, f, km, k1 - 0.02, valBot - 0.05, valBot, 0.048, C.green, enamel, 0.88)

  const pr = w * 0.028
  b.beam(f.pt(pr, base, 0.062), f.pt(pr, h - 0.08, 0.062), 0.018, 0.018, C.pipe, iron, false)
  b.beam(f.pt(pr, h - 0.08, 0.062), f.pt(pr, h - 0.042, 0.095), 0.018, 0.018, C.pipe, iron, false)
  panel(b, f, pr - 0.02, pr + 0.02, base + 0.35, base + 0.38, 0.072, C.pipe, iron, 0.9)
  panel(b, f, pr - 0.02, pr + 0.02, h - 0.45, h - 0.42, 0.072, C.pipe, iron, 0.9)
}

function archBand(b, f, rc, yS, rx, ry, rIn, rOut, out, col, fin) {
  const segs = 10
  for (let k = 0; k < segs; k++) {
    const a0 = (Math.PI * k) / segs
    const a1 = (Math.PI * (k + 1)) / segs
    const c0 = Math.cos(a0)
    const s0 = Math.sin(a0)
    const c1 = Math.cos(a1)
    const s1 = Math.sin(a1)
    b.quad(
      f.pt(rc - rx * rIn * c0, yS + ry * rIn * s0, out),
      f.pt(rc - rx * rIn * c1, yS + ry * rIn * s1, out),
      f.pt(rc - rx * rOut * c1, yS + ry * rOut * s1, out),
      f.pt(rc - rx * rOut * c0, yS + ry * rOut * s0, out),
      col, fin, 0.96,
    )
  }
}

function buildPortal(b, f, rL, rR, idx) {
  const { base, h } = f
  const rc = (rL + rR) * 0.5
  const rx = (rR - rL) * 0.5
  const yS = h - 0.54
  const ry = 0.45
  const yVal = yS - 0.06
  const stripes = 13
  for (let i = 0; i < stripes; i++) {
    const s0 = rL + (rR - rL) * (i / stripes)
    const s1 = rL + (rR - rL) * ((i + 1) / stripes)
    const y0 = yS + ry * Math.sqrt(Math.max(0, 1 - ((s0 - rc) / rx) ** 2))
    const y1 = yS + ry * Math.sqrt(Math.max(0, 1 - ((s1 - rc) / rx) ** 2))
    b.quad(
      f.pt(s0, yVal, 0.052), f.pt(s1, yVal, 0.052),
      f.pt(s1, y1, 0.036), f.pt(s0, y0, 0.036),
      i % 2 === 0 ? C.navy : C.cream, enamel, 0.9,
    )
  }
  archBand(b, f, rc, yS, rx, ry, 1.0, 1.08, 0.056, C.cream, porcelain)
  archBand(b, f, rc, yS, rx, ry, 0.972, 1.0, 0.062, C.warm, lamp)
  panel(b, f, rL, rR, base, yVal, 0.013, C.dark, porcelain, 0.88)
  panel(b, f, rL, rR, yVal - 0.06, yVal, 0.022, C.shadow, porcelain, 0.9)
  panel(b, f, rL + 0.14, rR - 0.14, base + 0.16, yVal - 0.14, 0.016, C.warmSoft, enamel, 0.72)
  panel(b, f, rL + 0.22, rR - 0.22, yVal - 0.11, yVal - 0.08, 0.019, C.warm, lamp, 1)
  if (idx === 1) {
    panel(b, f, rL + 0.04, rR - 0.04, base + 0.04, base + 0.34, 0.028, C.grille, shutter, 0.85)
  } else {
    stockedBay(b, f, rL + 0.12, rR - 0.12, base + 0.13, yVal - 0.27, idx + 1)
    panel(b, f, rL + 0.08, rR - 0.08, yVal - 0.26, yVal - 0.08, 0.026, C.glass, glazing, 0.86)
  }
}

function buildEast(b, f, sign) {
  const { w, base, h } = f
  const topBot = h - 0.036
  canopy(b, f, h, 0.036, 0.12)
  for (let i = 0; i < 7; i++) {
    octLamp(b, f, w * (0.08 + i * 0.14), topBot - 0.003, 0.088, 0.022)
  }

  pier(b, f, 0, w * 0.02, base, topBot, 0.048, C.concrete, false, true)
  pier(b, f, w * 0.155, w * 0.175, base, topBot, 0.048, C.concrete, true, true)
  pier(b, f, w * 0.31, w * 0.33, base, topBot, 0.048, C.concrete, true, true)
  pier(b, f, w * 0.465, w * 0.485, base, topBot, 0.048, C.concrete, true, true)
  buildPortal(b, f, w * 0.02, w * 0.155, 0)
  buildPortal(b, f, w * 0.175, w * 0.31, 1)
  buildPortal(b, f, w * 0.33, w * 0.465, 2)

  const e0 = w * 0.485
  const e1 = w * 0.885
  const tTop = h - 0.295
  const tBot = h - 0.56
  panel(b, f, e0, e1, tTop, topBot, 0.052, C.concrete, porcelain, 0.92)
  horiz(b, f, e0, e1, tTop, 0.016, 0.052, C.concreteDark, porcelain, 0.74)
  panel(b, f, sign.r0 - 0.015, sign.r1 + 0.015, sign.y0 - 0.008, sign.y1 + 0.008, 0.054, C.navy, enamel, 0.9)
  panel(b, f, sign.r0, sign.r1, sign.y0, sign.y1, sign.lintelOut, C.cream, porcelain, 0.96)
  panel(b, f, e0, e1, tBot, tTop, 0.022, C.teal, glazing, 0.86)
  panel(b, f, e0, e1, tTop - 0.02, tTop, 0.042, C.teal, steel, 0.9)
  panel(b, f, e0, e1, tBot, tBot + 0.022, 0.042, C.teal, steel, 0.9)
  const diagN = 8
  for (let i = 0; i < diagN; i++) {
    const rA = e0 + (e1 - e0) * (i / diagN)
    const rB = e0 + (e1 - e0) * ((i + 1) / diagN)
    const yA = i % 2 === 0 ? tBot + 0.02 : tTop - 0.02
    const yB = i % 2 === 0 ? tTop - 0.02 : tBot + 0.02
    b.beam(f.pt(rA, yA, 0.038), f.pt(rB, yB, 0.038), 0.022, 0.022, C.ochre, steel, false)
  }
  const pL = w * 0.678
  const pR = w * 0.696
  panel(b, f, e0 + 0.04, pL - 0.03, tBot - 0.034, tBot - 0.004, 0.044, C.cyan, enamel, 0.92)
  pier(b, f, pL, pR, base, tBot, 0.046, C.concrete, true, true)
  panel(b, f, pL, pR, base, base + 0.1, 0.049, C.navy, enamel, 0.85)
  pier(b, f, e1, w * 0.902, base, topBot, 0.048, C.concrete, true, true)

  panel(b, f, e0, pL, base, tBot, 0.013, C.shadow, porcelain, 0.9)
  b.quad(f.pt(e0, base, 0.016), f.pt(e0 + 0.18, base + 0.12, 0.016), f.pt(e0 + 0.18, tBot - 0.14, 0.016), f.pt(e0, tBot, 0.016), C.corridor, porcelain, 0.72)
  b.quad(f.pt(pL - 0.18, base + 0.12, 0.016), f.pt(pL, base, 0.016), f.pt(pL, tBot, 0.016), f.pt(pL - 0.18, tBot - 0.14, 0.016), C.corridor, porcelain, 0.72)
  b.quad(f.pt(e0, base, 0.015), f.pt(pL, base, 0.015), f.pt(pL - 0.18, base + 0.12, 0.015), f.pt(e0 + 0.18, base + 0.12, 0.015), C.corridor, porcelain, 0.62)
  panel(b, f, e0 + 0.24, pL - 0.24, tBot - 0.09, tBot - 0.06, 0.019, C.warm, lamp, 1)
  panel(b, f, e0 + 0.34, pL - 0.34, tBot - 0.19, tBot - 0.165, 0.019, C.warm, lamp, 1)
  b.beam(f.pt(e0 + 0.05, base + 0.2, 0.042), f.pt(pL - 0.35, base + 0.2, 0.042), 0.014, 0.014, C.rail, steel, false)

  panel(b, f, pR, e1, base, tBot, 0.014, C.dark, porcelain, 0.9)
  panel(b, f, pR + 0.02, e1 - 0.02, base + 0.02, tBot - 0.04, 0.032, C.grille, shutter, 0.85)
  panel(b, f, pR, e1, tBot - 0.05, tBot, 0.042, C.grille, steel, 0.88)
  panel(b, f, pR, pR + 0.025, base, tBot, 0.038, C.grille, steel, 0.85)
  panel(b, f, e1 - 0.025, e1, base, tBot, 0.038, C.grille, steel, 0.85)
  panel(b, f, pR + 0.02, e1 - 0.02, base + 0.34, base + 0.37, 0.038, C.grille, steel, 0.88)

  const k0 = w * 0.902
  const k1 = w * 0.982
  const kCtr = base + 0.36
  const kTop = h - 0.36
  pier(b, f, k1, w, base, topBot, 0.048, C.concrete, true, false)
  panel(b, f, k0, k1, kTop, topBot, 0.044, C.concrete, porcelain, 0.9)
  panel(b, f, k0, k1, kTop, kTop + 0.035, 0.048, C.navy, enamel, 0.9)
  panel(b, f, k0, k1, base, kCtr, 0.04, C.cream, porcelain, 0.88)
  panel(b, f, k0, k1, base, base + 0.09, 0.043, C.concreteDark, porcelain, 0.84)
  horiz(b, f, k0, k1, kCtr + 0.015, 0.036, 0.062, C.cream, enamel, 0.94)
  panel(b, f, k0, k1, kCtr - 0.02, kCtr + 0.015, 0.062, C.concrete, enamel, 0.86)
  panel(b, f, k0, k1, kCtr, kTop, 0.016, C.warmSoft, enamel, 0.65)
  stockedBay(b, f, k0 + 0.02, k1 - 0.02, kCtr + 0.03, kTop - 0.15, 4)
  panel(b, f, k0 + 0.02, k1 - 0.02, kTop - 0.14, kTop, 0.034, C.glass, glazing, 0.88)
  const km = (k0 + k1) * 0.5
  panel(b, f, km - 0.055, km + 0.055, kTop - 0.05, kTop - 0.015, 0.048, C.dark, porcelain, 0.9)
  panel(b, f, km - 0.045, km + 0.045, kTop - 0.095, kTop - 0.045, 0.046, C.yellow, lamp, 1)
}

export function streetFacades(b) {
  const { west, east, signs } = loadLayout()
  const westSign = signs.find(s => s.key === 'west')
  const eastSign = signs.find(s => s.key === 'east')
  if (west && westSign) buildWest(b, west, westSign)
  if (east && eastSign) buildEast(b, east, eastSign)
}

export function streetGates(mesh) {
  return gateSigns(mesh, loadLayout())
}
