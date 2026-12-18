import { northPointPiers, northPointRooms } from './shore-north-point-data.mjs'
import { steel, iron, enamel, porcelain, shutter, window as glazing, lamp } from './shore-builder.mjs'

const WEST_U = [-1.33, 0.06, 1.49]
const WEST_V = [-11.86, -10.70, -9.56, -8.40, -5.03, -3.88, -2.72, -1.57, -0.41, 0.76]
const EAST_U = [-1.36, 0.05, 1.41]
const EAST_V = [-13.52, -12.37, -11.21, -10.06, -6.72, -5.56, -4.40, -3.25, -2.09, -0.93]

const frame = (obj) => {
  const yaw = -obj.angle
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return (u, v, y) => [obj.x + u * c + v * s, y, obj.z - u * s + v * c]
}

const flat = (b, p, u0, v0, u1, v1, y, col, mat, sh = 1) =>
  b.quad(p(u0, v0, y), p(u0, v1, y), p(u1, v1, y), p(u1, v0, y), col, mat, sh)

const wall = (b, p, u0, v0, u1, v1, y0, y1, col, mat, sh = 0.88) =>
  b.quad(p(u0, v0, y0), p(u1, v1, y0), p(u1, v1, y1), p(u0, v0, y1), col, mat, sh)

const walls4 = (b, p, u0, v0, u1, v1, y0, y1, col, mat, sh = 0.85) => {
  wall(b, p, u0, v0, u1, v0, y0, y1, col, mat, sh)
  wall(b, p, u1, v1, u0, v1, y0, y1, col, mat, sh)
  wall(b, p, u0, v1, u0, v0, y0, y1, col, mat, sh)
  wall(b, p, u1, v0, u1, v1, y0, y1, col, mat, sh)
}

const box = (b, p, u0, v0, u1, v1, y0, y1, sideCol, topCol, sideMat, topMat = sideMat, sh = 0.85) => {
  walls4(b, p, u0, v0, u1, v1, y0, y1, sideCol, sideMat, sh)
  flat(b, p, u0, v0, u1, v1, y1, topCol, topMat, 0.96)
}

const bumpPlusV = (b, p, u0, u1, v0, depth, y0, y1, col, mat) => {
  const v1 = v0 + depth
  wall(b, p, u1, v1, u0, v1, y0, y1, col, mat, 0.86)
  wall(b, p, u0, v1, u0, v0, y0, y1, col, mat, 0.82)
  wall(b, p, u1, v0, u1, v1, y0, y1, col, mat, 0.82)
  flat(b, p, u0, v0, u1, v1, y1, col, mat, 0.96)
  flat(b, p, u0, v0, u1, v1, y0, col, mat, 0.72)
}

const opening = (b, p, u0, u1, vWall, dir, y0, y1, col, mat, sh = 0.84) => {
  const [a0, a1] = dir > 0 ? [u1, u0] : [u0, u1]
  const [f0, f1] = dir > 0 ? [u1 + 0.018, u0 - 0.018] : [u0 - 0.018, u1 + 0.018]
  wall(b, p, f0, vWall + dir * 0.008, f1, vWall + dir * 0.008, y0 - 0.014, y1 + 0.014, 0x45494b, steel, 0.86)
  wall(b, p, a0, vWall + dir * 0.015, a1, vWall + dir * 0.015, y0, y1, col, mat, sh)
}

const serviceDoor = (b, p, u0, u1, vWall, dir, base) => {
  opening(b, p, u0, u1, vWall, dir, base + 0.01, base + 0.43, 0x676b6a, enamel, 0.85)
  const um = (u0 + u1) * 0.5
  const [l0, l1] = dir > 0 ? [um + 0.032, um - 0.032] : [um - 0.032, um + 0.032]
  wall(b, p, l0, vWall + dir * 0.022, l1, vWall + dir * 0.022, base + 0.455, base + 0.482, 0xf2cfa0, lamp, 0.95)
}

const seaWindows = (b, p, hw, hd, base, h) => {
  const y0 = base + 0.22
  const y1 = h - 0.09
  const span = hw - 0.26
  const step = (span * 2) / 6
  wall(b, p, -span - 0.02, -hd - 0.008, span + 0.02, -hd - 0.008, y0 - 0.012, y1 + 0.014, 0x3b3f42, steel, 0.88)
  for (let i = 0; i < 6; i++) {
    const u0 = -span + i * step + 0.032
    const u1 = -span + (i + 1) * step - 0.032
    wall(b, p, u0, -hd - 0.015, u1, -hd - 0.015, y0, y1, 0x222c33, glazing, 0.78)
  }
  flat(b, p, -span - 0.03, -hd - 0.032, span + 0.03, -hd, y0 - 0.012, 0x9c9990, porcelain, 0.95)
  wall(b, p, -span - 0.03, -hd - 0.032, span + 0.03, -hd - 0.032, y0 - 0.03, y0 - 0.012, 0x827f77, porcelain, 0.82)
}

const flashing = (b, p, hw, hd, h, col) => {
  const uo = hw + 0.014
  const vo = hd + 0.014
  const ui = hw - 0.032
  const vi = hd - 0.032
  const y1 = h + 0.022
  walls4(b, p, -uo, -vo, uo, vo, h - 0.028, y1, col, steel, 0.88)
  flat(b, p, -uo, -vo, uo, -vi, y1, col, steel, 0.97)
  flat(b, p, -uo, vi, uo, vo, y1, col, steel, 0.97)
  flat(b, p, -uo, -vi, -ui, vi, y1, col, steel, 0.97)
  flat(b, p, ui, -vi, uo, vi, y1, col, steel, 0.97)
}

const addVents = (b, p, h, cols, rows, skipCol, skipV) => {
  const yb = h + 0.009
  const yt = h + 0.087
  for (let ci = 0; ci < cols.length; ci++) {
    const u = cols[ci]
    for (let ri = 0; ri < rows.length; ri++) {
      const v = rows[ri]
      if (ci === skipCol && v === skipV) continue
      flat(b, p, u - 0.07, v - 0.07, u + 0.07, v + 0.07, yb, 0x3b3d3c, iron, 0.92)
      wall(b, p, u - 0.04, v, u + 0.04, v, yb, yt, 0x4c4f4e, iron, 0.72)
      wall(b, p, u, v - 0.04, u, v + 0.04, yb, yt, 0x4c4f4e, iron, 0.72)
      flat(b, p, u - 0.068, v - 0.068, u + 0.068, v + 0.068, yt, 0xc9c6be, enamel, 0.93)
    }
  }
}

const addRoofDetails = (b, p, h, channels, seams, drains) => {
  for (const [v0, v1] of channels) {
    flat(b, p, -1.96, v0, -1.80, v1, h + 0.0055, 0x616360, porcelain, 0.92)
    flat(b, p, 1.80, v0, 1.96, v1, h + 0.0055, 0x616360, porcelain, 0.92)
  }
  for (const v of seams) {
    flat(b, p, -1.78, v - 0.022, 1.78, v + 0.022, h + 0.0065, 0x6b6d6a, porcelain, 0.95)
  }
  for (const [u, v] of drains) {
    flat(b, p, u - 0.045, v - 0.045, u + 0.045, v + 0.045, h + 0.0075, 0x393c3d, iron, 0.9)
  }
}

const buildRoom = (b, r) => {
  const p = frame(r)
  const hw = r.w * 0.5
  const hd = r.d * 0.5
  const isWest = r.id === 17761
  const isEastLand = r.id === 17989 && r.z > -70
  const wallCol = isEastLand ? 0xd8d5cd : isWest ? 0xbcb8ae : 0x8e8c85
  const roofCol = isEastLand ? 0xa7aaa8 : isWest ? 0x767876 : 0x636665
  box(b, p, -hw, -hd, hw, hd, r.base, r.h, wallCol, roofCol, porcelain, porcelain, 0.84)
  flashing(b, p, hw, hd, r.h, isEastLand ? 0xbec1be : 0xb3b5b2)
  if (isEastLand) {
    opening(b, p, -1.45, -1.17, -hd, -1, r.base + 0.27, r.base + 0.43, 0x222b32, glazing, 0.8)
    opening(b, p, -0.22, 0.06, -hd, -1, r.base + 0.27, r.base + 0.43, 0x222b32, glazing, 0.8)
    serviceDoor(b, p, 1.32, 1.54, -hd, -1, r.base)
    opening(b, p, -0.88, -0.60, hd, 1, r.base + 0.27, r.base + 0.43, 0x222b32, glazing, 0.8)
    opening(b, p, 0.72, 1.08, hd, 1, r.base + 0.34, r.base + 0.46, 0x454948, shutter, 0.84)
    return
  }
  seaWindows(b, p, hw, hd, r.base, r.h)
  if (isWest) {
    for (const u of [-1.78, -1.50, -1.22, -0.94]) {
      for (const y0 of [r.base + 0.14, r.base + 0.30]) {
        bumpPlusV(b, p, u - 0.085, u + 0.085, hd, 0.045, y0, y0 + 0.11, 0xd7d5cd, enamel)
        wall(b, p, u + 0.045, hd + 0.048, u - 0.045, hd + 0.048, y0 + 0.016, y0 + 0.094, 0x2a2d2e, shutter, 0.84)
      }
    }
    b.beam(p(-2.04, hd + 0.022, r.base), p(-2.04, hd + 0.022, r.h + 0.015), 0.026, 0.026, 0x484b4d, iron, false)
    bumpPlusV(b, p, -0.66, -0.44, hd, 0.036, r.base + 0.16, r.base + 0.38, 0x5c6062, steel)
    b.beam(p(-1.90, hd + 0.018, r.base + 0.275), p(-0.44, hd + 0.018, r.base + 0.275), 0.016, 0.016, 0x4d5153, iron, false)
    opening(b, p, -0.08, 0.44, hd, 1, r.base + 0.01, r.base + 0.44, 0x484c4b, shutter, 0.82)
    opening(b, p, 0.64, 0.94, hd, 1, r.base + 0.35, r.base + 0.47, 0x3e4243, shutter, 0.84)
    opening(b, p, 1.02, 1.24, hd, 1, r.base + 0.35, r.base + 0.47, 0x3e4243, shutter, 0.84)
    serviceDoor(b, p, 1.44, 1.66, hd, 1, r.base)
  } else {
    walls4(b, p, -0.38, -0.38, 0.38, 0.38, r.h, r.h + 0.052, 0x6f716e, porcelain, 0.84)
    box(b, p, -0.41, -0.41, 0.41, 0.41, r.h + 0.052, r.h + 0.072, 0xa5a8a6, 0x7b7e7c, steel, porcelain, 0.9)
    b.beam(p(-2.02, hd + 0.022, r.base), p(-2.02, hd + 0.022, r.h + 0.015), 0.026, 0.026, 0x484b4d, iron, false)
    opening(b, p, -1.66, -1.04, hd, 1, r.base + 0.01, r.base + 0.44, 0x464a49, shutter, 0.82)
    opening(b, p, -0.82, -0.46, hd, 1, r.base + 0.35, r.base + 0.47, 0x3c4041, shutter, 0.84)
    opening(b, p, -0.24, 0.34, hd, 1, r.base + 0.01, r.base + 0.44, 0x464a49, shutter, 0.82)
    opening(b, p, 0.56, 0.92, hd, 1, r.base + 0.35, r.base + 0.47, 0x3c4041, shutter, 0.84)
    serviceDoor(b, p, 1.38, 1.60, hd, 1, r.base)
  }
}

export function pierRoofs(b) {
  const piers = Array.isArray(northPointPiers) ? northPointPiers : Object.values(northPointPiers)
  const west = piers.find((s) => s.id === 17761)
  const east = piers.find((s) => s.id === 17989)
  if (west) {
    const wp = frame(west)
    flat(b, wp, -1.92, 1.45, 1.92, 3.85, west.h + 0.003, 0xa5a29a, porcelain, 0.96)
    addVents(b, wp, west.h, WEST_U, WEST_V, 2, -3.88)
    addRoofDetails(b, wp, west.h, [[-12.35, -7.45], [-5.85, 1.40]], [-10.13, -8.98, -4.46, -2.15, 0.18], [[-1.88, -11.30], [1.88, -8.90], [-1.88, -3.30], [1.88, 0.20]])
  }
  if (east) {
    const ep = frame(east)
    flat(b, ep, -2.03, -14.11, 2.04, -9.02, east.h + 0.003, 0x444646, porcelain, 0.95)
    flat(b, ep, -2.12, 1.45, 2.00, 4.06, east.h + 0.003, 0x5c5e5c, porcelain, 0.96)
    addVents(b, ep, east.h, EAST_U, EAST_V, 1, -5.56)
    addRoofDetails(b, ep, east.h, [[-13.95, -9.15], [-7.60, 1.35], [1.55, 3.98]], [-12.95, -10.64, -6.14, -3.83, -1.51, 0.25], [[-1.88, -12.90], [1.88, -10.60], [-1.88, -4.95], [1.88, -1.50]])
  }
  for (const r of northPointRooms) buildRoom(b, r)
}
