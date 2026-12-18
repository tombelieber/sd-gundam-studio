export function findlayWay(b, rows, ground) {
  const n = rows ? rows.length : 0;
  if (n < 2) return;
  const { pos, col, idx } = b;
  let vn = pos.length / 3;
  const lin = c => (c < 0 ? 0 : c > 1 ? 1 : c) ** 2.2;
  const addV = (x, y, z, r, g, bl) => {
    pos.push(x, y, z);
    col.push(lin(r), lin(g), lin(bl));
    return vn++;
  };
  const quad = (a, b0, c, d) => idx.push(a, b0, c, a, c, d);
  const sm = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  let kind = 0;
  const start = vn, uv = [];
  const pt = (r, u, y, cr, cg, cb) => {
    uv.push(r.s,kind === 2 ? u : r.y + .106 - y,kind);
    return addV(r.x + r.rx * u, y, r.z + r.rz * u, cr, cg, cb);
  };

  const s0 = rows[0].s, s1 = rows[n - 1].s, span = s1 - s0 || 1;
  const meta = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = rows[i], s = r.s;
    const taper = sm((s - s0) / 1.2) * sm((s1 - s - .70) / .52);
    const copeH = 0.106 * taper, bev = Math.min(0.007, copeH * 0.3);
    const gL = ground(r.x - r.rx * 0.21, r.z - r.rz * 0.21);
    const gR = ground(r.x + r.rx * 0.21, r.z + r.rz * 0.21);
    const botL = Math.min(r.y - 0.12, gL - 0.10), botR = Math.min(r.y - 0.12, gR - 0.10);
    const hL = r.y - botL;
    const w1 = Math.sin(s * 0.29 + 0.6) * 0.012 + Math.sin(s * 0.71 + 2.1) * 0.007;
    const w2 = Math.sin(s * 0.37 + 1.8) * 0.011 + Math.sin(s * 0.83 + 0.4) * 0.006;
    const mossL = 0.5 + 0.5 * Math.sin(s * 0.53 + 0.9) * Math.cos(s * 0.19);
    const mossR = 0.5 + 0.5 * Math.sin(s * 0.61 + 2.5) * Math.cos(s * 0.23 + 1.1);
    meta[i] = {
      copeTop: r.y + copeH, bev, gL, botL, botR, w1, w2, mossL, mossR,
      aoTop: botL + Math.min(0.032, hL * 0.25),
      fndTop: botL + Math.min(0.10, hL * 0.65),
    };
  }

  const strip = (tone,k,emit) => {
    kind = tone;
    const base = vn;
    for (let i = 0; i < n; i++) emit(rows[i], meta[i]);
    for (let i = 0; i < n - 1; i++) {
      const r0 = base + i * k, r1 = r0 + k;
      for (let j = 0; j < k - 1; j++) quad(r0 + j, r0 + j + 1, r1 + j + 1, r1 + j);
    }
  };

  strip(1,4, (r, m) => {
    const st = m.w1 * 0.9 - m.mossL * 0.025;
    pt(r, -0.210, m.botL, 0.095, 0.098, 0.088);
    pt(r, -0.210, m.aoTop, 0.220 + st, 0.222 + st, 0.204 + st);
    pt(r, -0.210, m.fndTop, 0.268 + st, 0.266 + st, 0.242 + st);
    pt(r, -0.210, m.copeTop - m.bev, 0.360 + st, 0.356 + st * 0.7, 0.320 + st);
  });
  strip(3,2, (r, m) => {
    const ms = m.mossL * 0.024, d = m.w2 * 0.6;
    pt(r, -0.210, m.copeTop - m.bev, 0.545 + d - ms, 0.542 + d - ms * 0.3, 0.495 + d - ms * 1.2);
    pt(r, -0.210 + m.bev, m.copeTop, 0.585 + d - ms, 0.580 + d - ms * 0.3, 0.532 + d - ms * 1.2);
  });
  strip(3,2, (r, m) => {
    const ms = m.mossL * 0.028, d = m.w1 * 0.7;
    pt(r, -0.210 + m.bev, m.copeTop, 0.630 + d - ms, 0.624 + d - ms * 0.3, 0.574 + d - ms * 1.3);
    pt(r, -0.174 - m.bev, m.copeTop, 0.620 + d - ms * 0.8, 0.614 + d - ms * 0.2, 0.566 + d - ms);
  });
  strip(3,2, (r, m) => {
    const ms = m.mossL * 0.02, d = m.w2 * 0.5;
    pt(r, -0.174 - m.bev, m.copeTop, 0.560 + d - ms, 0.556 + d - ms * 0.3, 0.510 + d - ms);
    pt(r, -0.174, m.copeTop - m.bev, 0.520 + d - ms, 0.516 + d - ms * 0.3, 0.474 + d - ms);
  });
  strip(3,2, (r, m) => {
    const ms = m.mossL * 0.024, d = m.w1 * 0.6;
    pt(r, -0.174, m.copeTop - m.bev, 0.505 + d - ms, 0.502 + d - ms * 0.3, 0.460 + d - ms);
    pt(r, -0.174, r.y, 0.325 + d - ms, 0.336 + d, 0.295 + d - ms);
  });
  strip(2,4, (r, m) => {
    const gL = m.mossL * 0.024, gR = m.mossR * 0.024;
    pt(r, -0.174, r.y, 0.168 + m.w1 * 0.5 - gL * 0.4, 0.178 + m.w1 * 0.5 + gL, 0.156 + m.w1 * 0.4 - gL * 0.5);
    pt(r, -0.136, r.y, 0.256 + m.w1, 0.252 + m.w1 * 0.9 + gL * 0.2, 0.242 + m.w1 * 0.8);
    pt(r, 0.118, r.y, 0.260 + m.w2, 0.255 + m.w2 * 0.9 + gR * 0.2, 0.244 + m.w2 * 0.8);
    pt(r, 0.154, r.y, 0.165 + m.w2 * 0.5 - gR * 0.4, 0.176 + m.w2 * 0.5 + gR, 0.154 + m.w2 * 0.4 - gR * 0.5);
  });
  strip(3,2, (r, m) => {
    const gR = m.mossR * 0.015;
    pt(r, 0.154, r.y, 0.190 - gR * 0.3, 0.194 + gR * 0.6, 0.178 - gR * 0.4);
    pt(r, 0.163, r.y - 0.011, 0.138, 0.144 + gR * 0.5, 0.130);
  });
  strip(3,2, (r, m) => {
    const d = m.w2 * 0.7;
    pt(r, 0.163, r.y - 0.011, 0.185 + d, 0.188 + d, 0.174 + d);
    pt(r, 0.171, r.y + 0.004, 0.445 + d, 0.442 + d, 0.418 + d);
  });
  strip(3,2, (r, m) => {
    const d = m.w1 * 0.8, ms = m.mossR * 0.022;
    pt(r, 0.171, r.y + 0.004, 0.482 + d - ms * 0.4, 0.478 + d - ms * 0.1, 0.452 + d - ms * 0.7);
    pt(r, 0.210, r.y + 0.001, 0.425 + d - ms * 0.8, 0.424 + d - ms * 0.2, 0.398 + d - ms);
  });
  strip(1,2, (r, m) => {
    const d = m.w2 * 0.6;
    pt(r, 0.210, r.y + 0.001, 0.320 + d, 0.318 + d, 0.294 + d);
    pt(r, 0.210, m.botR, 0.105, 0.108, 0.096);
  });

  kind=0;
  for (const e of [0, n - 1]) {
    const r = rows[e], m = meta[e];
    const lb = pt(r, -0.210, m.botL, 0.15, 0.15, 0.14), rb = pt(r, 0.210, m.botR, 0.15, 0.15, 0.14);
    const rt = pt(r, 0.210, r.y + 0.001, 0.26, 0.26, 0.24), lt = pt(r, -0.210, r.y, 0.26, 0.26, 0.24);
    if (e === 0) quad(lb, rb, rt, lt); else quad(lb, lt, rt, rb);
  }

  const sampleAt = s => {
    let lo = 0, hi = n - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (rows[mid].s <= s) lo = mid; else hi = mid - 1; }
    const a = rows[lo], c = rows[lo + 1], t = Math.min(1, Math.max(0, (s - a.s) / (c.s - a.s || 1)));
    const rx = a.rx + (c.rx - a.rx) * t, rz = a.rz + (c.rz - a.rz) * t, rl = Math.hypot(rx, rz) || 1;
    return {
      x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, z: a.z + (c.z - a.z) * t,
      s, rx, rz, tx: rz / rl, tz: -rx / rl,
    };
  };

  const jProf = [[-0.0055, -0.210], [-0.0045, -0.2116], [0.0045, -0.2116], [0.0055, -0.210]];
  for (let s = s0 + 2.0; s < s1 - 0.5; s += 2.0) {
    const p = sampleAt(s), taper = sm((s - s0) / 1.2) * sm((s1 - s - .70) / .52);
    const copeH = 0.106 * taper, jt = p.y + copeH - Math.min(0.007, copeH * 0.3);
    const gL = ground(p.x - p.rx * 0.21, p.z - p.rz * 0.21);
    if (jt - gL < 0.15) continue;
    const jb = Math.max(Math.min(p.y - 0.12, gL - 0.10) + 0.01, gL - 0.04);
    for (let j = 0; j < 3; j++) {
      const [t0, u0] = jProf[j], [t1, u1] = jProf[j + 1];
      const sh = j === 1 ? 0.168 : 0.145;
      const a0 = addV(p.x + p.rx * u0 + p.tx * t0, jb, p.z + p.rz * u0 + p.tz * t0, sh * 0.72, sh * 0.73, sh * 0.67);
      const a1 = addV(p.x + p.rx * u0 + p.tx * t0, jt, p.z + p.rz * u0 + p.tz * t0, sh, sh, sh * 0.92);
      const b1 = addV(p.x + p.rx * u1 + p.tx * t1, jt, p.z + p.rz * u1 + p.tz * t1, sh, sh, sh * 0.92);
      const b0 = addV(p.x + p.rx * u1 + p.tx * t1, jb, p.z + p.rz * u1 + p.tz * t1, sh * 0.72, sh * 0.73, sh * 0.67);
      quad(a0, a1, b1, b0);
    }
  }

  const fLit = [1.14, 1.03, 0.90, 0.82, 0.94, 1.08], gLit = [1.06, 1.01, 0.94, 0.89, 0.96, 1.03];
  const hx = Array.from({ length: 6 }, (_, k) => [Math.cos(k * Math.PI / 3 + 0.3), Math.sin(k * Math.PI / 3 + 0.3)]);
  const bands = [
    [0.000, 0.042, 0.0145, 0.0135, 0.155, 0.172, 0.160, 0],
    [0.042, 0.054, 0.0135, 0.0105, 0.172, 0.190, 0.178, 0],
    [0.054, 0.365, 0.0105, 0.0085, 0.132, 0.148, 0.138, 0],
    [0.365, 0.374, 0.0085, 0.0112, 0.168, 0.186, 0.174, 0],
    [0.374, 0.384, 0.0112, 0.0078, 0.174, 0.192, 0.180, 0],
    [0.384, 0.628, 0.0078, 0.0056, 0.135, 0.152, 0.142, 0],
    [0.628, 0.644, 0.0056, 0.0108, 0.165, 0.182, 0.170, 0],
    [0.644, 0.678, 0.0108, 0.0185, 0.930, 0.870, 0.720, 1],
    [0.678, 0.715, 0.0185, 0.0155, 0.865, 0.805, 0.665, 1],
    [0.715, 0.723, 0.0155, 0.0235, 0.118, 0.205, 0.148, 0],
  ];
  for (const frac of [0.14, 0.29, 0.45, 0.60, 0.73, 0.87]) {
    const p = sampleAt(s0 + frac * span);
    const cx = p.x + p.rx * 0.184, cy = p.y, cz = p.z + p.rz * 0.184;
    for (const [y0, y1, r0, r1, cr, cg, cb, isG] of bands) {
      const lit = isG ? gLit : fLit;
      for (let k = 0; k < 6; k++) {
        const [c0, sA] = hx[k], [c1, sB] = hx[(k + 1) % 6], l = lit[k];
        const a0 = addV(cx + c0 * r0, cy + y0, cz + sA * r0, cr * l, cg * l, cb * l);
        const a1 = addV(cx + c0 * r1, cy + y1, cz + sA * r1, cr * l, cg * l, cb * l);
        const b1 = addV(cx + c1 * r1, cy + y1, cz + sB * r1, cr * l, cg * l, cb * l);
        const b0 = addV(cx + c1 * r0, cy + y0, cz + sB * r0, cr * l, cg * l, cb * l);
        quad(a0, a1, b1, b0);
      }
    }
    for (let k = 0; k < 6; k++) {
      const [c0, sA] = hx[k], [c1, sB] = hx[(k + 1) % 6], l = fLit[k];
      const a0 = addV(cx + c0 * 0.0235, cy + 0.723, cz + sA * 0.0235, 0.125 * l, 0.218 * l, 0.156 * l);
      const ap = addV(cx, cy + 0.750, cz, 0.138 * l, 0.236 * l, 0.170 * l);
      const b0 = addV(cx + c1 * 0.0235, cy + 0.723, cz + sB * 0.0235, 0.125 * l, 0.218 * l, 0.156 * l);
      idx.push(a0, ap, b0);
    }
  }
  findlayFerns(rows, ground, addV, quad)
  return {start,uv};
}

function findlayFerns(rows, ground, addV, quad) {
  const n = rows ? rows.length : 0; if (n < 2) return;
  let seed = 0x5f3759df, qc = 0;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), rng = (a, b) => a + (b - a) * rnd(), cl = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ds = (rows[n - 1].s - rows[0].s) / (n - 1) || 0.215, sgn = (rows[1].x - rows[0].x) * rows[0].rz - (rows[1].z - rows[0].z) * rows[0].rx < 0 ? -1 : 1;
  const at = s => {
    let i = cl(((s - rows[0].s) / ds) | 0, 0, n - 2); while (i < n - 2 && rows[i + 1].s < s) i++; while (i > 0 && rows[i].s > s) i--;
    const a = rows[i], b = rows[i + 1], t = cl((s - a.s) / (b.s - a.s || 1), 0, 1), rx = a.rx + (b.rx - a.rx) * t, rz = a.rz + (b.rz - a.rz) * t, rl = Math.hypot(rx, rz) || 1;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, rx: rx / rl, rz: rz / rl };
  };
  const col = (r, g, b, v, h) => [cl((r + h) * v, 0, 1), cl(g * v, 0, 1), cl((b - h * 0.5) * v, 0, 1)];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const putQ = (p0, c0, p1, c1, p2, c2, p3, c3, fx, fy, fz) => {
    if (qc >= 700) return;
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const a = addV(p0[0], p0[1], p0[2], c0[0], c0[1], c0[2]), b = addV(p1[0], p1[1], p1[2], c1[0], c1[1], c1[2]), c = addV(p2[0], p2[1], p2[2], c2[0], c2[1], c2[2]), d = addV(p3[0], p3[1], p3[2], c3[0], c3[1], c3[2]);
    qc++; ((uy * vz - uz * vy) * fx + (uz * vx - ux * vz) * fy + (ux * vy - uy * vx) * fz < 0) ? quad(a, d, c, b) : quad(a, b, c, d);
  };
  const bPt = (s0, r, y0, wx, wy, wz, raw) => {
    const q = at(s0 + ((wx - r.x) * r.rz - (wz - r.z) * r.rx) * sgn), u = (wx - q.x) * q.rx + (wz - q.z) * q.rz, p = u < 0.232 ? 0.232 - u : 0;
    wx += q.rx * p; wz += q.rz * p; return [wx, cl(raw ? wy : Math.max(wy, ground(wx, wz) + 0.012), y0 - 0.24, y0 + 0.285), wz];
  };
  const ivyFade = [0.042, 0.068, 0.052], sMin = rows[0].s, sMax = rows[n - 1].s;
  for (const baseS of [3.7, 8.1, 12.6, 17.2, 21.5, 25.9, 30.2]) {
    const sc = cl(baseS + rng(-0.55, 0.55), sMin, sMax), v = rng(0.88, 1.12), h = rng(-0.015, 0.018);
    for (let j = 0; j < 3; j++) {
      const ss = cl(sc + (j - 1) * rng(0.055, 0.095), sMin, sMax), uB = -rng(0.226, 0.246), yT = at(ss).y + 0.1 + rng(0.002, 0.012);
      const drop = j === 1 ? rng(0.18, 0.26) : rng(0.09, 0.17), cnt = j === 1 ? 5 : 4;
      for (let k = 0; k < cnt; k++) {
        const f = k / (cnt - 1), rl = at(cl(ss + Math.sin(k * 1.9 + j) * 0.018, sMin, sMax)), tx = rl.rz * sgn, tz = -rl.rx * sgn;
        const u0 = cl(uB - 0.004 - 0.016 * f, -0.268, -0.224), y0 = yT - f * drop, ln = rng(0.044, 0.064) * (1 - 0.52 * f), hw = ln * 0.52, tw = rng(-0.36, 0.36), ct = Math.cos(tw), st = Math.sin(tw), fd = 0.74 * f * f;
        const ip = (u, dt, y) => { u = Math.min(u, -0.222); return [rl.x + rl.rx * u + tx * dt, y, rl.z + rl.rz * u + tz * dt]; };
        const cT = mix(col(0.075, 0.195, 0.125, v, h), ivyFade, fd), cH = mix(col(0.165, 0.345, 0.19, v, h), ivyFade, fd), cS = mix(col(0.085, 0.225, 0.145, v, h), ivyFade, fd), cB = mix(col(0.215, 0.365, 0.175, v, h), ivyFade, Math.min(1, fd + 0.16 * f));
        putQ(ip(u0, 0, y0), cT, ip(u0 - ln * (0.09 + 0.12 * st), hw * ct, y0 - ln * 0.44), cH, ip(u0 - ln * 0.3, st * ln * 0.22, y0 - ln), cB, ip(u0 - ln * (0.09 - 0.12 * st), -hw * ct, y0 - ln * 0.44), cS, -rl.rx, 0.32, -rl.rz);
      }
    }
  }
  for (let s = Math.max(4.45, sMin) + rnd() * 0.4; s <= Math.min(28.95, sMax) && qc < 692; s += 0.38 + Math.pow(rnd(), 1.25) * 2.01) {
    const r = at(s), tx = r.rz * sgn, tz = -r.rx * sgn, u0 = rng(0.30, 0.55), v = rng(0.72, 0.99), h = rng(-0.024, 0.028);
    const ears = rnd() < 0.72 ? (rnd() < 0.48 ? 3 : 2) : (rnd() < 0.4 ? 1 : 0), ferns = ears >= 3 ? (rnd() < 0.5 ? 4 : 3) : 4 + ((rnd() * 3) | 0);
    const cDk = col(0.06, 0.165, 0.11, v, h), cMd = col(0.115, 0.285, 0.165, v, h), cHi = col(0.236, 0.345, 0.225, v, h), cSh = col(0.085, 0.23, 0.155, v, h), cTp = col(0.305, 0.404, 0.210, v, h);
    for (let k = 0; k < ears; k++) {
      const uE = cl(u0 + rng(-0.03, 0.04), 0.34, 0.72), dsE = rng(-0.06, 0.06), ex = r.x + r.rx * uE + tx * dsE, ez = r.z + r.rz * uE + tz * dsE, ey = ground(ex, ez);
      const ang = cl(((k + 0.5) / ears - 0.5) * 1.55 + rng(-0.22, 0.22), -1.05, 1.05), ca = Math.cos(ang), sa = Math.sin(ang), dx = -r.rx * ca + tx * sa, dz = -r.rz * ca + tz * sa, sx = -dz, sz = dx;
      const rm = Math.max(0.08, (uE - 0.235) / ca), bl = Math.min(rng(0.11, 0.18), rm * 0.72), bw = bl * rng(0.5, 0.62), sh = Math.min(rng(0.1, 0.21), 0.275 - bl * 0.28), so = Math.min(rng(0.045, 0.105), Math.max(0.025, rm - bl * 0.85));
      const tilt = rng(0.52, 0.95), ct = Math.cos(tilt), st = Math.sin(tilt), px = ex + dx * so, py = ey + sh, pz = ez + dz * so, nx = dx * st, ny = ct, nz = dz * st;
      const ep = (f, w, z) => bPt(s, r, ey, px + dx * (f * ct + z * st) + sx * w, py - f * st + z * ct, pz + dz * (f * ct + z * st) + sz * w, 0);
      const m0 = ep(0, 0, -0.012 * bl), m1 = ep(0.48 * bl, 0, -0.008 * bl), m2 = ep(bl, 0, -0.024 * bl), l0 = ep(-0.26 * bl, 0.56 * bw, 0.022 * bl), l1 = ep(0.32 * bl, bw, 0.018 * bl), l2 = ep(0.72 * bl, 0.52 * bw, -0.004 * bl), r0 = ep(-0.26 * bl, -0.56 * bw, 0.022 * bl), r1 = ep(0.32 * bl, -bw, 0.018 * bl), r2 = ep(0.72 * bl, -0.52 * bw, -0.004 * bl);
      const eH = col(0.185, 0.385, 0.225, v, h - 0.01), eS = col(0.075, 0.215, 0.15, v, h - 0.01), eT = mix(cMd, cTp, 0.72);
      putQ(bPt(s, r, ey, ex + tx * 0.007, ey - 0.005, ez + tz * 0.007, 1), cDk, bPt(s, r, ey, ex - tx * 0.007, ey - 0.005, ez - tz * 0.007, 1), cDk, bPt(s, r, ey, px - tx * 0.004, py, pz - tz * 0.004, 0), cMd, bPt(s, r, ey, px + tx * 0.004, py, pz + tz * 0.004, 0), cMd, -r.rx, 0.3, -r.rz);
      putQ(m0, cDk, l0, eH, l1, eH, m1, cMd, nx, ny, nz); putQ(m1, cMd, l1, eH, l2, mix(eH, eT, 0.55), m2, eT, nx, ny, nz); putQ(m0, cDk, m1, cMd, r1, eS, r0, eS, nx, ny, nz); putQ(m1, cMd, m2, eT, r2, mix(eS, eT, 0.55), r1, eS, nx, ny, nz);
    }
    for (let k = 0; k < ferns; k++) {
      const uF = cl(u0 + rng(-0.04, 0.04), 0.34, 0.72), dsF = rng(-0.06, 0.06), fx0 = r.x + r.rx * uF + tx * dsF, fz0 = r.z + r.rz * uF + tz * dsF, fy0 = ground(fx0, fz0);
      const ang = cl(((k + 0.5) / ferns - 0.5) * 2.25 + rng(-0.18, 0.18), -1.22, 1.22), ca = Math.cos(ang), sa = Math.sin(ang), dx = -r.rx * ca + tx * sa, dz = -r.rz * ca + tz * sa, sx = -dz, sz = dx, upS = sx * r.rx + sz * r.rz;
      const L = Math.min(rng(0.15, 0.31), Math.max(0.09, (uF - 0.235) / ca)), tr = k % 3, h0 = tr === 0 ? rng(0.02, 0.05) : tr === 1 ? rng(0.06, 0.11) : rng(0.1, 0.17), h1 = h0 + (tr === 0 ? rng(-0.01, 0.012) : rng(0.005, 0.025)), h2 = h1 - rng(0.06, 0.14);
      const w0 = 0.012 + 0.014 * L, w1 = 0.03 + 0.085 * L, fd = 0.01 + 0.024 * L, fp = (d, w, y) => bPt(s, r, fy0, fx0 + dx * d + sx * w, fy0 + y + upS * 0.35 * w, fz0 + dz * d + sz * w, 0);
      const m0 = fp(0.005, 0, h0), m1 = fp(0.48 * L, 0, h1), m2 = fp(L, 0, h2), l0 = fp(0.005, w0, h0 - fd * 0.35), l1 = fp(0.48 * L, w1, h1 - fd), l2 = fp(0.86 * L, w1 * 0.34, h2 + (h1 - h2) * 0.24 - fd * 0.3), r0 = fp(0.005, -w0, h0 - fd * 0.35), r1 = fp(0.48 * L, -w1, h1 - fd), r2 = fp(0.86 * L, -w1 * 0.34, h2 + (h1 - h2) * 0.24 - fd * 0.3);
      const cL = upS >= 0 ? cHi : cSh, cR = upS >= 0 ? cSh : cHi, fnx = -r.rx * 0.65, fny = 0.76, fnz = -r.rz * 0.65;
      putQ(m0, cDk, l0, cDk, l1, cL, m1, cMd, fnx, fny, fnz); putQ(m1, cMd, l1, cL, l2, mix(cL, cTp, 0.65), m2, cTp, fnx, fny, fnz); putQ(m0, cDk, m1, cMd, r1, cR, r0, cDk, fnx, fny, fnz); putQ(m1, cMd, m2, cTp, r2, mix(cR, cTp, 0.65), r1, cR, fnx, fny, fnz);
    }
  }
}
