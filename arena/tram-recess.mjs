const OX = -340.106, OZ = 439.97874, TX = 0.99584, TZ = 0.09080, NX = -0.09080, NZ = 0.99584;
const T_MIN = -0.15, T_MAX = 8.55, R_MAX = 0.397, Y0 = 77.26, SLOPE = 0.095, TINT = 0.54;
const EPS = 1e-9, AREA_EPS = 1e-9, LEN2_EPS = 1e-10, DROP_EPS = 1e-5;
const INV = 1 / (TX * TX + TZ * TZ), PAD = 1e-4;
const X_MIN = OX + (T_MIN * TX - R_MAX * TZ) * INV - PAD, X_MAX = OX + (T_MAX * TX + R_MAX * TZ) * INV + PAD;
const Z_MIN = OZ + (T_MIN * TZ - R_MAX * TX) * INV - PAD, Z_MAX = OZ + (T_MAX * TZ + R_MAX * TX) * INV + PAD;

const mask = (t, r) =>
  (Math.abs(t - T_MIN) <= EPS ? 1 : 0) | (Math.abs(T_MAX - t) <= EPS ? 2 : 0) |
  (Math.abs(r + R_MAX) <= EPS ? 4 : 0) | (Math.abs(R_MAX - r) <= EPS ? 8 : 0);

const dist = (v, k) => {
  const d = k === 0 ? v.t - T_MIN : k === 1 ? T_MAX - v.t : k === 2 ? v.r + R_MAX : R_MAX - v.r;
  return Math.abs(d) <= EPS ? 0 : d;
};

const area2 = (a, b, c) => (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);

const pushV = (pos, col, hdg, x, y, z, cr, cg, cb, h0, h1) => {
  const i = pos.length / 3;
  pos.push(x, y, z);
  col.push(cr, cg, cb);
  hdg?.push(h0, h1);
  return i;
};

const lerpV = (u, v, du, dv, bit) => {
  if (du > dv) { const q = u; u = v; v = q; const d = du; du = dv; dv = d; }
  const f = du / (du - dv), t = u.t + f * (v.t - u.t), r = u.r + f * (v.r - u.r);
  return {
    idx: -1, x: u.x + f * (v.x - u.x), y: u.y + f * (v.y - u.y), z: u.z + f * (v.z - u.z), t, r,
    cr: u.cr + f * (v.cr - u.cr), cg: u.cg + f * (v.cg - u.cg), cb: u.cb + f * (v.cb - u.cb),
    h0: u.h0 + f * (v.h0 - u.h0), h1: u.h1 + f * (v.h1 - u.h1), m: mask(t, r) | bit,
  };
};

const makeV = (pos, col, hdg, idx, x, z, t, r) => {
  const i3 = idx * 3, i2 = idx * 2;
  return {
    idx, x, y: pos[i3 + 1], z, t, r,
    cr: col[i3], cg: col[i3 + 1], cb: col[i3 + 2], h0: hdg?.[i2] ?? 0, h1: hdg?.[i2 + 1] ?? 0, m: mask(t, r),
  };
};

export function trackSurface(x, z, y) {
  const dx = x - OX, dz = z - OZ, t = dx * TX + dz * TZ;
  if (t < T_MIN || t > T_MAX) return y;
  const r = dx * NX + dz * NZ;
  return r < -R_MAX || r > R_MAX ? y : Math.min(y, Y0 - SLOPE * t);
}

export function summitCut(indices, positions, colors, headings, a, b, c) {
  const ia = a * 3, ib = b * 3, ic = c * 3;
  const ax = positions[ia], az = positions[ia + 2], bx = positions[ib], bz = positions[ib + 2];
  const cx = positions[ic], cz = positions[ic + 2];
  if ((ax < X_MIN && bx < X_MIN && cx < X_MIN) || (ax > X_MAX && bx > X_MAX && cx > X_MAX) ||
      (az < Z_MIN && bz < Z_MIN && cz < Z_MIN) || (az > Z_MAX && bz > Z_MAX && cz > Z_MAX)) {
    indices.push(a, b, c);
    return;
  }
  const at = (ax - OX) * TX + (az - OZ) * TZ, ar = (ax - OX) * NX + (az - OZ) * NZ;
  const bt = (bx - OX) * TX + (bz - OZ) * TZ, br = (bx - OX) * NX + (bz - OZ) * NZ;
  const ct = (cx - OX) * TX + (cz - OZ) * TZ, cr = (cx - OX) * NX + (cz - OZ) * NZ;
  if ((at <= T_MIN && bt <= T_MIN && ct <= T_MIN) || (at >= T_MAX && bt >= T_MAX && ct >= T_MAX) ||
      (ar <= -R_MAX && br <= -R_MAX && cr <= -R_MAX) || (ar >= R_MAX && br >= R_MAX && cr >= R_MAX)) {
    indices.push(a, b, c);
    return;
  }
  let poly = [
    makeV(positions, colors, headings, a, ax, az, at, ar),
    makeV(positions, colors, headings, b, bx, bz, bt, br),
    makeV(positions, colors, headings, c, cx, cz, ct, cr),
  ];
  const outs = [];
  for (let k = 0; k < 4; k++) {
    const inside = [], outside = [], n = poly.length, bit = 1 << k;
    for (let i = 0; i < n; i++) {
      const u = poly[i], v = poly[(i + 1) % n], du = dist(u, k), dv = dist(v, k);
      if (du >= 0) inside.push(u);
      if (du <= 0) outside.push(u);
      if ((du > 0 && dv < 0) || (du < 0 && dv > 0)) {
        const p = lerpV(u, v, du, dv, bit);
        inside.push(p);
        outside.push(p);
      }
    }
    if (outside.length >= 3) outs.push(outside);
    poly = inside;
    if (poly.length < 3) { indices.push(a, b, c); return; }
  }
  let inArea = 0;
  for (let i = 1; i + 1 < poly.length; i++) inArea += area2(poly[0], poly[i], poly[i + 1]);
  if (inArea <= AREA_EPS) { indices.push(a, b, c); return; }
  const origIdx = (v) => v.idx < 0
    ? (v.idx = pushV(positions, colors, headings, v.x, v.y, v.z, v.cr, v.cg, v.cb, v.h0, v.h1))
    : v.idx;
  for (const out of outs) {
    for (let i = 1; i + 1 < out.length; i++) {
      if (area2(out[0], out[i], out[i + 1]) > AREA_EPS) {
        indices.push(origIdx(out[0]), origIdx(out[i]), origIdx(out[i + 1]));
      }
    }
  }
  // Paving is an overlay. Keep its exterior clipped to the same opening,
  // and let the terrain pass alone emit the recess walls and floor.
  if (!headings) return;
  const n = poly.length, lowY = new Array(n), inIdx = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = poly[i];
    lowY[i] = Math.min(v.y, Y0 - SLOPE * v.t);
    inIdx[i] = pushV(positions, colors, headings, v.x, lowY[i], v.z, v.cr * TINT, v.cg * TINT, v.cb * TINT, v.h0, v.h1);
  }
  for (let i = 1; i + 1 < n; i++) {
    if (area2(poly[0], poly[i], poly[i + 1]) > AREA_EPS) indices.push(inIdx[0], inIdx[i], inIdx[i + 1]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, u = poly[i], v = poly[j];
    if ((u.m & v.m) === 0) continue;
    const dx = v.x - u.x, dz = v.z - u.z, du = u.y - lowY[i], dv = v.y - lowY[j];
    if (dx * dx + dz * dz <= LEN2_EPS || (du <= DROP_EPS && dv <= DROP_EPS)) continue;
    const ut = pushV(positions, colors, headings, u.x, u.y, u.z, u.cr * TINT, u.cg * TINT, u.cb * TINT, u.h0, u.h1);
    const vt = pushV(positions, colors, headings, v.x, v.y, v.z, v.cr * TINT, v.cg * TINT, v.cb * TINT, v.h0, v.h1);
    const ub = du > DROP_EPS ? pushV(positions, colors, headings, u.x, lowY[i], u.z, u.cr * TINT, u.cg * TINT, u.cb * TINT, u.h0, u.h1) : ut;
    const vb = dv > DROP_EPS ? pushV(positions, colors, headings, v.x, lowY[j], v.z, v.cr * TINT, v.cg * TINT, v.cb * TINT, v.h0, v.h1) : vt;
    if (dv > DROP_EPS) indices.push(ut, vt, vb);
    if (du > DROP_EPS) indices.push(ut, vb, ub);
  }
}
