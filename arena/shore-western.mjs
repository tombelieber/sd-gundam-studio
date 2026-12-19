/*! Building data © Government of the Hong Kong Special Administrative Region, Lands Department and relevant organisations, via CSDI. https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158 */
import { ShapeUtils, Vector2 } from 'three'
import { fabrication, steel, iron, enamel, lamp, shutter, window as glazing, porcelain } from './shore-builder.mjs'

// Horizontal coordinates use tenths of a simulation unit (one unit = 5 m).
// The surveyed 3.7 m HKPD podium base aligns with the quay at world Y = -1.
const PODIUM = [
  -5881, 428, -6096, 486, -6132, 348, -6225, 372, -6188, 510, -6430, 576,
  -6455, 480, -6465, 471, -6461, 457, -6467, 435, -6513, 447, -6522, 414,
  -5713, 194, -5670, 351, -5793, 384, -5825, 263, -5918, 288
]
const EAST = [-5947, 283, -5913, 413, -6075, 457, -6109, 327]
const WEST = [-6390, 542, -6425, 411, -6275, 372, -6240, 501]

const SHEDS = [
  {
    ring: EAST,
    base: .68, top: 2.46, roof: 0x6f6964, low: 0x7c858c, high: 0xaeb6bc,
  },
  {
    ring: WEST,
    base: .68, top: 2.44, roof: 0x494745, low: 0x6e777e, high: 0x969fa6,
  }
]

const SHUTTER_TONES = [0x68727a, 0x757f87, 0x5d676f]

function shell(b, ring, base, top, roof, low, high) {
  const n = ring.length / 2
  const outline = []
  const pts = []
  for (let i = 0; i < n; i++) {
    const x = ring[i * 2] / 10
    const z = ring[i * 2 + 1] / 10
    outline.push(new Vector2(x, -z))
    pts.push([x, top, z])
  }
  for (const [i, j, k] of ShapeUtils.triangulateShape(outline, [])) {
    const c = pts[k]
    b.quad(pts[i], pts[j], c, c, roof, porcelain)
  }
  const h = top - base
  const skirt = h > .4 ? base + Math.min(.28, h * .18) : base
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = ring[i * 2] / 10, az = ring[i * 2 + 1] / 10
    const bx = ring[j * 2] / 10, bz = ring[j * 2 + 1] / 10
    if (Math.hypot(bx - ax, bz - az) < 1e-4) continue
    if (skirt > base) {
      b.quad([bx, base, bz], [ax, base, az], [ax, skirt, az], [bx, skirt, bz], low, porcelain, .58)
      b.quad([bx, skirt, bz], [ax, skirt, az], [ax, top, az], [bx, top, bz], high, porcelain, .63)
    } else {
      b.quad([bx, base, bz], [ax, base, az], [ax, top, az], [bx, top, bz], high, porcelain, .63)
    }
  }
}

const OX = -609.3822
const OZ = 39.1643
const OC = Math.cos(.265384)
const OS = Math.sin(.265384)
const grid = (u, v, y) => [OX + u * OC + v * OS, y, OZ - u * OS + v * OC]
const plate = (b, u0, u1, v0, v1, y, col, fin, sh = 1) =>
  b.quad(grid(u0, v0, y), grid(u1, v0, y), grid(u1, v1, y), grid(u0, v1, y), col, fin, sh)
const cover = (b, u, v, hw, hd, y, baseCol, topCol, ribCol) => {
  plate(b, u - hw, u + hw, v - hd, v + hd, y + .021, baseCol, iron, .78)
  plate(b, u - hw * .78, u + hw * .78, v - hd * .74, v + hd * .74, y + .045, topCol, porcelain, .92)
  plate(b, u - hw * .68, u + hw * .68, v - .028, v + .028, y + .052, ribCol, iron, .84)
}

function shedDetails(b, s) {
  const east = s.ring === EAST
  const y = s.top
  const u0 = east ? .18 : -32.45
  const u1 = east ? 16.88 : -17.02
  const v0 = east ? -6.56 : -6.62
  const v1 = east ? 6.74 : 6.68
  const ru0 = east ? .36 : -32.42
  const ru1 = east ? 16.70 : -17.07
  const rimCol = east ? 0xcad1d6 : 0x8f98a0
  const capCol = east ? 0xe5dfd0 : 0xc2bdaf
  const sheetCol = east ? 0x857d71 : 0x514e49
  const gutCol = east ? 0x454e56 : 0x343c43
  const covTop = east ? 0x95877a : 0x625c51
  const covBase = east ? 0x4c555d : 0x353d44

  b.beam(grid(u0 + .06, v0 + .06, y + .055), grid(u1 - .06, v0 + .06, y + .055), .12, .11, rimCol, porcelain, false)
  b.beam(grid(u0 + .06, v1 - .06, y + .055), grid(u1 - .06, v1 - .06, y + .055), .12, .11, rimCol, porcelain, false)
  b.beam(grid(u0 + .06, v0 + .06, y + .055), grid(u0 + .06, v1 - .06, y + .055), .12, .11, rimCol, porcelain, false)
  b.beam(grid(u1 - .06, v0 + .06, y + .055), grid(u1 - .06, v1 - .06, y + .055), .12, .11, rimCol, porcelain, false)

  for (const t of [.25, .5, .75]) {
    const us = u0 + (u1 - u0) * t
    plate(b, us - .03, us + .03, v0 + .16, v1 - .16, y + .008, gutCol, iron, .82)
  }

  // Measured ridge center/width pairs from independent calibrated 25 cm plate
  // Use measured east and west ridge widths directly without shrinking
  const eastPairs = [[-4.206, .364], [-.600, .377], [2.998, .370], [6.604, .397]]
  const westPairs = [[-4.277, .372], [-.682, .377], [2.924, .370], [6.521, .367]]
  for (const [vc, bw] of (east ? eastPairs : westPairs)) {
    const hw = bw * .5
    b.beam(grid(ru0, vc, y + .11), grid(ru1, vc, y + .11), bw, .028, capCol, enamel)
    b.quad(grid(ru0, vc + hw - .02, y + .012), grid(ru1, vc + hw - .02, y + .012), grid(ru1, vc + hw - .02, y + .098), grid(ru0, vc + hw - .02, y + .098), 0x202a33, glazing, .76)
    b.quad(grid(ru1, vc - hw + .02, y + .012), grid(ru0, vc - hw + .02, y + .012), grid(ru0, vc - hw + .02, y + .098), grid(ru1, vc - hw + .02, y + .098), 0x202a33, glazing, .76)
    const sv0 = vc - hw
    const sv1 = sv0 - .92
    b.quad(grid(ru0, sv0, y + .092), grid(ru1, sv0, y + .092), grid(ru1, sv1, y + .022), grid(ru0, sv1, y + .022), sheetCol, porcelain, .82)
    const a0 = grid(ru0, sv0, y + .014)
    b.quad(grid(ru0, sv1, y + .014), grid(ru0, sv0, y + .092), a0, a0, 0x262e35, iron, .74)
    const a1 = grid(ru1, sv0, y + .014)
    b.quad(grid(ru1, sv0, y + .092), grid(ru1, sv1, y + .014), a1, a1, 0x262e35, iron, .74)
    plate(b, ru0, ru1, vc - 1.34, vc - 1.20, y + .012, gutCol, iron, .76)
    if (vc <= 5) plate(b, ru0, ru1, vc + .20, vc + .57, y + .009, east ? 0x433d39 : 0x282728, porcelain, .75)
  }

  if (east) {
    for (const vr of [-1.8, 1.8]) {
      for (let i = 0; i < 20; i++) cover(b, 2.84 + i * .601, vr, .18, .45, y, covBase, covTop, gutCol)
    }
  } else {
    const groups = [[-31.1, 4], [-26.2, 5], [-20.4, 4]]
    for (const vr of [-1.9, 1.7]) {
      for (const [start, count] of groups) {
        for (let i = 0; i < count; i++) cover(b, start + i * .62, vr, .17, .45, y, covBase, covTop, gutCol)
      }
      b.beam(grid(-28.2, vr + .02, y + .044), grid(-26.8, vr + .02, y + .044), .24, .068, 0x3b434a, iron, false)
      b.beam(grid(-22.8, vr - .02, y + .044), grid(-21.1, vr - .02, y + .044), .22, .068, 0x454e56, steel, false)
    }
  }

  const ventN = east ? 6 : 5
  for (let i = 0; i < ventN; i++) {
    const vu = ru0 + 1.4 + (ru1 - ru0 - 2.8) * (i / (ventN - 1))
    cover(b, vu, -5.85, .28, .16, y, 0x3b4249, east ? 0x8d959c : 0x525a62, 0x2d343b)
  }

  const ring = s.ring
  const wy0 = s.base + .68
  const wy1 = s.base + 1.20
  const trimCol = east ? 0x59636c : 0x475058
  const wallPanel = (pt, a, c, out, y0, y1, col, fin, sh = 1) =>
    b.quad(pt(c, out, y0), pt(a, out, y0), pt(a, out, y1), pt(c, out, y1), col, fin, sh)

  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    const ax = ring[i * 2] / 10
    const az = ring[i * 2 + 1] / 10
    const dx = ring[j * 2] / 10 - ax
    const dz = ring[j * 2 + 1] / 10 - az
    const len = Math.hypot(dx, dz)
    const tx = dx / len
    const tz = dz / len
    const nx = dz / len
    const nz = -dx / len
    const pt = (d, out, h) => [ax + tx * d + nx * out, h, az + tz * d + nz * out]
    const pad = .42
    wallPanel(pt, pad, len - pad, .026, wy0, wy1, 0x1d242b, iron, .76)
    wallPanel(pt, pad, len - pad, .030, wy0 - .09, wy0, 0x242c33, iron, .70)
    wallPanel(pt, .2, len - .2, .032, s.base + .54, s.base + .60, trimCol, steel, .86)
    wallPanel(pt, pad - .06, len - pad + .06, .056, wy0 - .02, wy0 + .025, trimCol, steel, .88)
    wallPanel(pt, pad - .08, len - pad + .08, .064, wy1, wy1 + .07, trimCol, steel, .90)
    const bays = Math.max(4, Math.round((len - pad * 2) / 2.2))
    const step = (len - pad * 2) / bays
    for (let k = 0; k <= bays; k++) {
      const m = pad + k * step
      wallPanel(pt, m - .055, m + .055, .052, wy0 - .01, wy1 + .02, trimCol, steel, .86)
      if (k < bays) {
        wallPanel(pt, m + .07, m + step - .07, .038, wy0 + .04, wy1 - .04, 0x222f3b, glazing, .78)
        if ((i + k) % 3 === 1) {
          const lc = m + step * .5
          wallPanel(pt, lc - .18, lc + .18, .062, wy0 - .14, wy0 - .08, 0xe4b266, lamp, 1)
        }
      }
    }
  }
}

function operationalApron(b) {
  const bays = [[-12.08, -2.78, -5.15, 8.95], [19.82, 29.12, -5.24, 7.06]]
  for (const [u0, u1, v0, v1] of bays) {
    const um = (u0 + u1) * .5
    plate(b, u0 + .04, u0 + .16, v0 + .12, v1 - .12, -.972, 0x5c6368, porcelain, .78)
    plate(b, u1 - .16, u1 - .04, v0 + .12, v1 - .12, -.972, 0x5c6368, porcelain, .78)
    plate(b, u0 + .22, u0 + .27, v0 + .25, v1 - .25, -.968, 0xa8a59b, porcelain, .84)
    plate(b, u1 - .27, u1 - .22, v0 + .25, v1 - .25, -.968, 0xa8a59b, porcelain, .84)
    for (let v = v0 + 1.4; v < v1 - .7; v += .86) {
      b.quad(grid(u0 + .30, v, -.965), grid(u0 + 1.78, v + .18, -.965), grid(u0 + 1.78, v + .235, -.965), grid(u0 + .30, v + .055, -.965), 0x9c9a90, porcelain, .86)
      b.quad(grid(u1 - 1.78, v + .18, -.965), grid(u1 - .30, v, -.965), grid(u1 - .30, v + .055, -.965), grid(u1 - 1.78, v + .235, -.965), 0x9c9a90, porcelain, .86)
    }
    for (let k = 0; k < 3; k++) {
      const vg = v0 + .28 + k * .32
      b.quad(grid(um - 3.55, vg, -.960), grid(um - 2.05, vg + .22, -.960), grid(um - 2.05, vg + .32, -.960), grid(um - 3.55, vg + .10, -.960), 0xc49c42, enamel, .88)
      b.quad(grid(um + 2.05, vg + .22, -.960), grid(um + 3.55, vg, -.960), grid(um + 3.55, vg + .10, -.960), grid(um + 2.05, vg + .32, -.960), 0xc49c42, enamel, .88)
    }
  }

  const n = PODIUM.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = PODIUM[i * 2] / 10
    const az = PODIUM[i * 2 + 1] / 10
    const bx = PODIUM[j * 2] / 10
    const bz = PODIUM[j * 2 + 1] / 10
    const dx = bx - ax
    const dz = bz - az
    const len = Math.hypot(dx, dz)
    if (len < .4) continue
    const tx = dx / len
    const tz = dz / len
    const inx = -dz / len
    const inz = dx / len
    const pt = (d, ins, h) => [ax + tx * d + inx * ins, h, az + tz * d + inz * ins]
    b.beam(pt(.06, .10, .830), pt(len - .06, .10, .830), .16, .048, 0x89929a, porcelain, false)
    b.quad(pt(.08, .18, .808), pt(len - .08, .18, .808), pt(len - .08, .24, .808), pt(.08, .24, .808), 0x343b42, iron, .80)
  }
}

function courtDoors(b, ring, base, top) {
  const n = ring.length / 2
  const panel = (pt, s0, s1, out, y0, y1, col, finish, shade = 1) =>
    b.quad(pt(s1, out, y0), pt(s0, out, y0), pt(s0, out, y1), pt(s1, out, y1), col, finish, shade)

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = ring[i * 2] / 10, az = ring[i * 2 + 1] / 10
    const dx = ring[j * 2] / 10 - ax, dz = ring[j * 2 + 1] / 10 - az
    const len = Math.hypot(dx, dz)
    if (len < 9) continue
    const tx = dx / len, tz = dz / len, nx = dz / len, nz = -dx / len
    const pt = (s, out, y) => [ax + tx * s + nx * out, y, az + tz * s + nz * out]
    const bays = Math.max(2, Math.floor((len - 1.4) / 3.8))
    const step = (len - 1.2) / bays

    for (let k = 0; k <= bays; k++) {
      const c = .6 + k * step
      panel(pt, c - .16, c + .16, .08, base + .02, top - .04, 0x485159, iron, .86)
      panel(pt, c + .16, c + .25, .04, base + .02, top - .06, 0x252b30, iron, .8)
    }

    for (let k = 0; k < bays; k++) {
      const s0 = .6 + k * step + .26, s1 = .6 + (k + 1) * step - .22
      if (s1 - s0 < 1.2) continue
      const open = ((i * 5 + k * 3) % 4) === 0
      const tone = SHUTTER_TONES[(i + k) % SHUTTER_TONES.length]
      if (open) {
        panel(pt, s0, s1, .02, base + .04, .14, 0x1a1f24, iron, .75)
        panel(pt, s0, s1, .045, .14, .46, tone, shutter, .9)
      } else {
        panel(pt, s0, s1, .04, base + .04, .46, tone, shutter, .86)
      }
      panel(pt, s0 - .05, s1 + .05, .09, .46, .58, 0x2f373f, steel, .92)
      panel(pt, s0, s1, .05, .42, .46, 0x1e242a, iron, .8)
      if ((i + k) % 2 === 0) {
        const m = (s0 + s1) * .5, hl = (s1 - s0) * .22
        panel(pt, m - hl, m + hl, .095, .58, .63, 0xe8c488, lamp, 1)
      }
      if ((i + k) % 3 === 0) {
        const bs = s0 - .14
        b.beam(pt(bs, .28, base + .02), pt(bs, .28, base + .52), .11, .11, 0xd8a828, enamel)
        b.beam(pt(bs, .28, base + .52), pt(bs, .28, base + .7), .11, .11, 0x22262a, iron)
      }
    }
  }
}

export function westernMarket(fittings) {
  const b = fabrication()
  shell(b, PODIUM, -1, .78, 0x383738, 0x4c555d, 0x6e7880)
  for (const s of SHEDS) shell(b, s.ring, s.base, s.top, s.roof, s.low, s.high)
  for (const s of SHEDS) shedDetails(b, s)
  courtDoors(b, PODIUM, -1, .78)
  operationalApron(b)
  return fittings.mount('Western Wholesale Food Market • clerestories', b, 860, true, 'district')
}
