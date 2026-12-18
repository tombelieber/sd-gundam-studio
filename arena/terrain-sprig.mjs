import * as T from 'three'
export function sprayMap() {
  const S = 320,
    d = new Uint8Array(S * S * 4),
    { sin, cos, floor, ceil, min, max, abs, hypot, atan2, round, pow, PI } = Math
  for (let i = 0; i < d.length; i += 4) ((d[i] = 112), (d[i + 1] = 118), (d[i + 2] = 92))
  const seeds = [13579, 48291, 91733, 62417],
    tints = [
      [0.98, 1.02, 0.96],
      [1.06, 0.98, 0.88],
      [0.96, 1.08, 0.9],
      [0.9, 1.04, 1.02],
    ]
  const bz = (a, b, c, q) => (1 - q) * (1 - q) * a + 2 * (1 - q) * q * b + q * q * c,
    cl = (v, a, b) => (v < a ? a : v > b ? b : v)
  let ox = 0,
    oy = 0,
    br = 0,
    bg = 0,
    bb = 0,
    sr = 0,
    sg = 0,
    sb = 0
  const seg = (x0, y0, x1, y1, r0, r1, lum) => {
    const rm = (r0 > r1 ? r0 : r1) + 0.5,
      dx = x1 - x0,
      dy = y1 - y0,
      l2 = dx * dx + dy * dy || 1e-6
    const ix0 = max(2, floor(min(x0, x1) - rm)),
      ix1 = min(157, ceil(max(x0, x1) + rm))
    const iy0 = max(2, floor(min(y0, y1) - rm)),
      iy1 = min(157, ceil(max(y0, y1) + rm))
    for (let py = iy0; py <= iy1; py++) {
      const row = (oy + py) * S + ox
      for (let px = ix0; px <= ix1; px++) {
        const t = cl(((px - x0) * dx + (py - y0) * dy) / l2, 0, 1),
          ex = px - x0 - dx * t,
          ey = py - y0 - dy * t,
          rad = r0 + (r1 - r0) * t
        if (ex * ex + ey * ey <= rad * rad) {
          const o = (row + px) << 2,
            k = lum * (0.86 + 0.14 * t),
            r = (sr * k) | 0,
            g = (sg * k) | 0,
            b = (sb * k) | 0
          d[o] = r > 255 ? 255 : r
          d[o + 1] = g > 255 ? 255 : g
          d[o + 2] = b > 255 ? 255 : b
          d[o + 3] = 255
        }
      }
    }
  }
  const leaf = (cx, cy, ang, hl, hw, lum, ph) => {
    const ca = cos(ang),
      sa = sin(ang),
      ihl = 1 / hl,
      ihw = 1 / hw
    const rx = hypot(hl * ca, hw * 1.12 * sa) + 2,
      ry = hypot(hl * sa, hw * 1.12 * ca) + 2
    const ix0 = max(2, floor(cx - rx)),
      ix1 = min(157, ceil(cx + rx)),
      iy0 = max(2, floor(cy - ry)),
      iy1 = min(157, ceil(cy + ry))
    const shu = (1.3 * ca + 1.5 * sa) * ihl,
      shv = (-1.3 * sa + 1.5 * ca) * ihw
    for (let py = iy0; py <= iy1; py++) {
      const dy = py - cy,
        row = (oy + py) * S + ox
      for (let px = ix0; px <= ix1; px++) {
        const dx = px - cx,
          u = (dx * ca + dy * sa) * ihl,
          v = (-dx * sa + dy * ca) * ihw
        if (u < -1.25 || u > 1.25 || v < -1.35 || v > 1.35) continue
        const tap = u > 0 ? 1 - 0.52 * u : 1 - 0.22 * u,
          vt = v / tap,
          z = u * 4.5 + ph,
          fz = z - floor(z)
        const ser = 0.92 + 0.26 * (fz < 0.5 ? fz : 1 - fz),
          e = u * u + vt * vt,
          o = (row + px) << 2
        if (e <= ser) {
          const av = v < 0 ? -v : v,
            mr = u < 0.85 ? 1 - av * hw * 1.1 : 0,
            vz = u * 3.2 - av * 1.5 + 8,
            lv = 1 - abs(vz - (vz | 0) - 0.5) * 2
          const vn = (mr > 0 ? mr * (0.18 - 0.09 * u) : 0) + lv * lv * lv * (1 - e * 0.7) * 0.08,
            k = lum * (0.94 + 0.16 * u + 0.05 * v) + vn
          const r = (br * k + vn * 26) | 0,
            g = (bg * k + vn * 32) | 0,
            b = (bb * k + vn * 10) | 0
          d[o] = r > 255 ? 255 : r
          d[o + 1] = g > 255 ? 255 : g
          d[o + 2] = b > 255 ? 255 : b
          d[o + 3] = 255
        } else if (d[o + 3]) {
          const us = u + shu,
            vs = (v + shv) / tap
          if (us * us + vs * vs <= 1.08)
            ((d[o] = (d[o] * 0.74) | 0), (d[o + 1] = (d[o + 1] * 0.75) | 0), (d[o + 2] = (d[o + 2] * 0.77) | 0))
        }
      }
    }
  }
  for (let ti = 0; ti < 4; ti++) {
    let seed = seeds[ti]
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
      [tr, tg, tb] = tints[ti]
    ox = (ti & 1) * 160
    oy = (ti >> 1) * 160
    br = 170.85 * tr
    bg = 178.5 * tg
    bb = 137.7 * tb
    sr = 102 * tr
    sg = 99.45 * tg
    sb = 66.3 * tb
    const b1 = (rnd() - 0.5) * 14,
      b2 = (rnd() - 0.5) * 7
    const stX = (u) => 80 - 4.8 * u + b1 * sin(u * PI) + b2 * sin(u * 2 * PI),
      stY = (u) => 2.4 + 148 * u
    for (let k = 0; k < 16; k++) {
      const u0 = k / 16,
        u1 = (k + 1) / 16
      seg(stX(u0), stY(u0), stX(u1), stY(u1), 2.1 - 1.4 * u0, 2.1 - 1.4 * u1, 0.72 + 0.25 * u0)
    }
    const nT = 14 + ((rnd() * 4) | 0),
      s0 = ti & 1 ? 1 : -1
    for (let i = 0; i < nT; i++) {
      const us = cl(0.06 + (i / (nT - 1)) * 0.85 + (rnd() - 0.5) * 0.025, 0.06, 0.91),
        sx = stX(us),
        sy = stY(us),
        dir = i & 1 ? -s0 : s0
      const ba = 0.14 + 0.68 * us + (rnd() - 0.5) * 0.26,
        ang = dir > 0 ? ba : PI - ba,
        ca = cos(ang),
        sa = sin(ang)
      const mxL = ca > 0.05 ? (149 - sx) / ca : ca < -0.05 ? (sx - 11) / -ca : 99,
        myL = sa > 0.05 ? (149 - sy) / sa : sa < -0.05 ? (sy - 11) / -sa : 99
      const tLen = min(mxL, myL, 80) * (0.74 + 0.26 * sin(pow(us, 0.8) * PI)) * (0.82 + 0.17 * rnd()),
        drp = (rnd() - 0.48) * 0.34
      const mx = sx + cos(ang + drp) * tLen * 0.55,
        my = sy + sin(ang + drp) * tLen * 0.55,
        ex = sx + ca * tLen,
        ey = sy + sa * tLen
      for (let k = 0; k < 4; k++) {
        const q0 = k * 0.25,
          q1 = q0 + 0.25
        seg(
          bz(sx, mx, ex, q0),
          bz(sy, my, ey, q0),
          bz(sx, mx, ex, q1),
          bz(sy, my, ey, q1),
          0.95 - 0.5 * q0,
          0.95 - 0.5 * q1,
          0.78 + 0.22 * us,
        )
      }
      const pairs = cl(round(tLen / 7), 3, 9)
      for (let j = 0; j < pairs; j++) {
        const q = 0.08 + (j / (pairs - 1)) * 0.84
        for (let sd = -1; sd <= 1; sd += 2) {
          const qs = cl(q + (sd > 0 ? 0.03 : -0.02) + (rnd() - 0.5) * 0.035, 0.04, 0.96),
            iq = 1 - qs
          const bx = bz(sx, mx, ex, qs),
            by = bz(sy, my, ey, qs)
          const la =
            atan2(2 * iq * (my - sy) + 2 * qs * (ey - my), 2 * iq * (mx - sx) + 2 * qs * (ex - mx)) +
            sd * (0.76 + 0.42 * rnd() - 0.16 * qs)
          const tp = 0.8 + 0.26 * sin(qs * 2.6 + 0.3),
            hl = cl((4.4 + 2 * rnd()) * tp, 3.1, 6.4),
            hw = cl((3.7 + 1.8 * rnd()) * tp, 2.2, 5.4)
          leaf(
            bx + cos(la) * hl * 1.02,
            by + sin(la) * hl * 1.02,
            la,
            hl,
            hw,
            0.75 + 0.18 * us + 0.16 * qs + (rnd() - 0.5) * 0.14,
            rnd() * 6,
          )
        }
      }
      const ta = atan2(ey - my, ex - mx),
        thl = 4.3 + 1.8 * rnd(),
        thw = 3.2 + 1.5 * rnd()
      leaf(
        ex + cos(ta) * thl * 0.85,
        ey + sin(ta) * thl * 0.85,
        ta + (rnd() - 0.5) * 0.24,
        thl,
        thw,
        0.95 + 0.16 * us + rnd() * 0.07,
        rnd() * 6,
      )
    }
    for (let k = 0; k < 10; k++) {
      const u = 0.8 + k * 0.018,
        sx = stX(u),
        sy = stY(u),
        sd = k & 1 ? 1 : -1
      const la = 1.57 + (k === 9 ? (rnd() - 0.5) * 0.2 : sd * (0.32 + 0.52 * rnd())),
        hl = 3.8 + 1.9 * rnd(),
        hw = 2.9 + 1.6 * rnd()
      leaf(sx + cos(la) * hl * 0.85, sy + sin(la) * hl * 0.85, la, hl, hw, 0.96 + 0.16 * (k / 9), rnd() * 6)
    }
  }
  const tex = new T.DataTexture(d, S, S, T.RGBAFormat, T.UnsignedByteType)
  tex.flipY = false
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = 2
  tex.needsUpdate = true
  return tex
}
