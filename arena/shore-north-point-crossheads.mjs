import { northPointShafts, northPointBearings } from './shore-north-point-bearings.mjs'
import { northPointCutwaters } from './shore-north-point-cutwaters.mjs'
import { steel, iron, enamel, porcelain, stone } from './shore-builder.mjs'

// 1u = 5m, XZY with Y upward. Sea ~ -2.50, existing shafts y = -1..2.628,
// crossbeams y = 2.40..2.592, deck bottom y = 2.598 (pads embed +0.002 to 2.600)
const EXISTING_SHAFT_BASE = -1
const TIDE_TOP = -2.36
const FOOTING_TOP = -1.92
const BAND_BOT = -1.38
const BAND_MID = -1.35
const BAND_TOP = -1.32
const BAND_RECESS = 0.007
const GASKET_H = 0.032
const GASKET_FLARE = 0.004
const BEAM_DRAFT = 0.004
const DECK_EMBED_Y = 2.600
const PAIRED_MIN_W = 1.0

// Muted HK marine concrete tones aligned to road linear (0.16, 0.18, 0.20) ~ 0x72787e sRGB
const C_ALGAE = 0x2f3a31
const C_FOOTING = 0x686459
const C_CONCRETE = 0x72787e
const C_PAINT_LO = 0x8c703b
const C_PAINT_HI = 0x6d572e
const C_GASKET = 0x45484a
const C_SOFFIT = 0x555a60
const C_BEAM_LO = 0x767b7f
const C_BEAM_HI = 0x90938f
const C_BEAM_TOP = 0x898d8a
const C_PAD = 0x1c1f22

function pt(x, z, ca, sa, u, v, y) {
  return [x + ca * u - sa * v, y, z + sa * u + ca * v]
}

// Four-sided vertical or tapered ring with bottom edge (y0) shaded by shade
function ring(b, x, z, ca, sa, hw0, hd0, y0, hw1, hd1, y1, col, fin, shade) {
  const a0 = pt(x, z, ca, sa, -hw0, hd0, y0)
  const b0 = pt(x, z, ca, sa, hw0, hd0, y0)
  const c0 = pt(x, z, ca, sa, hw0, -hd0, y0)
  const d0 = pt(x, z, ca, sa, -hw0, -hd0, y0)
  const a1 = pt(x, z, ca, sa, -hw1, hd1, y1)
  const b1 = pt(x, z, ca, sa, hw1, hd1, y1)
  const c1 = pt(x, z, ca, sa, hw1, -hd1, y1)
  const d1 = pt(x, z, ca, sa, -hw1, -hd1, y1)
  b.quad(a0, b0, b1, a1, col, fin, shade)
  b.quad(b0, c0, c1, b1, col, fin, shade)
  b.quad(c0, d0, d1, c1, col, fin, shade)
  b.quad(d0, a0, a1, d1, col, fin, shade)
}

// Match shaft to its overhead crossbeam so the head gasket lands cleanly inside the soffit
function findHostBearing(s, bearings, hw, hd) {
  const padU = hw + GASKET_FLARE
  const padV = hd + GASKET_FLARE
  for (const m of bearings) {
    const ca = Math.cos(m.angle)
    const sa = Math.sin(m.angle)
    const dx = s.x - m.x
    const dz = s.z - m.z
    const u = ca * dx + sa * dz
    const v = -sa * dx + ca * dz
    const da = m.angle - s.angle
    const cda = Math.abs(Math.cos(da))
    const sda = Math.abs(Math.sin(da))
    const eu = cda * padU + sda * padV
    const ev = sda * padU + cda * padV
    if (Math.abs(u) + eu <= m.w * 0.5 - BEAM_DRAFT && Math.abs(v) + ev <= m.d * 0.5 - BEAM_DRAFT) {
      return m
    }
  }
  return null
}

function addShaft(b, s, bearings) {
  const ca = Math.cos(s.angle)
  const sa = Math.sin(s.angle)
  const hw = s.w * 0.5
  const hd = s.d * 0.5
  const rw = hw - BAND_RECESS
  const rd = hd - BAND_RECESS

  // Exact-footprint continuation from s.base (-3.60) up to existing shaft start at y = -1
  ring(b, s.x, s.z, ca, sa, hw, hd, s.base, hw, hd, TIDE_TOP, C_ALGAE, porcelain, 0.70)
  ring(b, s.x, s.z, ca, sa, hw, hd, TIDE_TOP, hw, hd, FOOTING_TOP, C_FOOTING, porcelain, 0.80)
  ring(b, s.x, s.z, ca, sa, hw, hd, FOOTING_TOP, hw, hd, BAND_BOT, C_CONCRETE, porcelain, 0.88)
  // Recessed HK marine maintenance paint groove around y = -1.35 (non-coplanar, inside footprint)
  ring(b, s.x, s.z, ca, sa, hw, hd, BAND_BOT, rw, rd, BAND_MID, C_PAINT_LO, enamel, 0.84)
  ring(b, s.x, s.z, ca, sa, rw, rd, BAND_MID, hw, hd, BAND_TOP, C_PAINT_HI, enamel, 0.72)
  ring(b, s.x, s.z, ca, sa, hw, hd, BAND_TOP, hw, hd, EXISTING_SHAFT_BASE, C_CONCRETE, porcelain, 0.94)

  // Flush shaft-head gasket flaring +0.004u into crossbeam bottom (no overlap with y = -1..2.628)
  const host = findHostBearing(s, bearings, hw, hd)
  if (host) {
    ring(b, s.x, s.z, ca, sa, hw, hd, host.base - GASKET_H, hw + GASKET_FLARE, hd + GASKET_FLARE, host.base, C_GASKET, iron, 0.80)
  }
}

function addBearing(b, m) {
  const ca = Math.cos(m.angle)
  const sa = Math.sin(m.angle)
  const hw = m.w * 0.5
  const hd = m.d * 0.5
  const bw = hw - BEAM_DRAFT
  const bd = hd - BEAM_DRAFT
  const revealY = m.base + (m.h - m.base) * 0.71

  // Fully closed horizontal crosshead retaining exact w, d, base..h with layered concrete reveal
  const b0 = pt(m.x, m.z, ca, sa, -bw, -bd, m.base)
  const b1 = pt(m.x, m.z, ca, sa, bw, -bd, m.base)
  const b2 = pt(m.x, m.z, ca, sa, bw, bd, m.base)
  const b3 = pt(m.x, m.z, ca, sa, -bw, bd, m.base)
  b.quad(b0, b1, b2, b3, C_SOFFIT, porcelain, 0.88)

  ring(b, m.x, m.z, ca, sa, bw, bd, m.base, hw, hd, revealY, C_BEAM_LO, porcelain, 0.74)
  ring(b, m.x, m.z, ca, sa, hw, hd, revealY, hw, hd, m.h, C_BEAM_HI, porcelain, 0.80)

  const t0 = pt(m.x, m.z, ca, sa, -hw, hd, m.h)
  const t1 = pt(m.x, m.z, ca, sa, hw, hd, m.h)
  const t2 = pt(m.x, m.z, ca, sa, hw, -hd, m.h)
  const t3 = pt(m.x, m.z, ca, sa, -hw, -hd, m.h)
  b.quad(t0, t1, t2, t3, C_BEAM_TOP, porcelain, 0.92)

  // Elastomer/steel pads spanning m.h (2.592) to 2.600 (+0.002 flush into deck soffit 2.598)
  const padD = Math.min(0.36, m.d - 0.08) * 0.5
  if (m.w >= PAIRED_MIN_W) {
    const padW = 0.17
    const off = hw - padW - 0.08
    for (const sgn of [-1, 1]) {
      ring(b, m.x + ca * sgn * off, m.z + sa * sgn * off, ca, sa, padW, padD, m.h, padW, padD, DECK_EMBED_Y, C_PAD, steel, 0.72)
    }
  } else {
    const padW = Math.min(0.36, m.w - 0.08) * 0.5
    ring(b, m.x, m.z, ca, sa, padW, padD, m.h, padW, padD, DECK_EMBED_Y, C_PAD, steel, 0.72)
  }
}

function addCutwater(b, foot) {
  const { x, z, base, h, outline } = foot
  const n = outline.length
  const top = outline.map(([vx, vz]) => [vx, h, vz])
  const bot = outline.map(([vx, vz]) => [vx, base, vz])
  const center = [x, h, z]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    b.quad(bot[i], bot[j], top[j], top[i], 0x9fa4aa, porcelain, .30)
    b.quad(center, top[i], top[j], top[j], i >= 2 && i <= 4 ? 0xd5d5d1 : 0xc5c6c4, stone, .96)
  }
  for (let i = 1; i < n - 1; i++) {
    b.quad(bot[0], bot[i + 1], bot[i], bot[i], 0x555759, stone, .90)
  }
}

export function crossheads(b) {
  const shafts = northPointShafts()
  const bearings = northPointBearings()
  for (const s of shafts) addShaft(b, s, bearings)
  for (const m of bearings) addBearing(b, m)
  for (const foot of northPointCutwaters()) addCutwater(b, foot)
}
