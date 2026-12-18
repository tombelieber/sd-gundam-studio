const impulse = (t, w, z) => {
  if (t <= 0 || w <= 0) return 0
  const zw = z * w
  if (Math.abs(z - 1) < 1e-4) return w * t > 70 ? 0 : t * Math.exp(-w * t)
  if (z < 1) {
    if (zw * t > 70) return 0
    const wd = w * Math.sqrt(1 - z * z)
    return Math.exp(-zw * t) * Math.sin(wd * t) / wd
  }
  const wh = w * Math.sqrt(z * z - 1)
  const a = (zw - wh) * t, b = (zw + wh) * t
  return ((a > 70 ? 0 : Math.exp(-a)) - (b > 70 ? 0 : Math.exp(-b))) / (2 * wh)
}

const compile = (p) => {
  const s1 = Math.sqrt(p.m1), s2 = Math.sqrt(p.m2)
  const a = p.k1 / p.m1, d = (p.k1 + p.k2) / p.m2, b = -p.k1 / (s1 * s2)
  const tr = 0.5 * (a + d), delta = Math.hypot(0.5 * (a - d), b)
  const l1 = tr + delta, l2 = (p.k1 * p.k2) / (p.m1 * p.m2 * l1)
  const w1 = Math.sqrt(l1), w2 = Math.sqrt(l2), ang = 0.5 * Math.atan2(2 * b, a - d)
  return {
    ...p, s1, s2, w1, w2, c: Math.cos(ang), s: Math.sin(ang),
    z1: (p.alpha + p.beta * l1) / (2 * w1), z2: (p.alpha + p.beta * l2) / (2 * w2),
  }
}

const kick2 = (r, dt, j1, j2) => {
  if (dt <= 0) return [0, 0]
  const u1 = j1 / r.s1, u2 = j2 / r.s2
  const e1 = (r.c * u1 + r.s * u2) * impulse(dt, r.w1, r.z1)
  const e2 = (-r.s * u1 + r.c * u2) * impulse(dt, r.w2, r.z2)
  return [(r.c * e1 - r.s * e2) / r.s1, (r.s * e1 + r.c * e2) / r.s2]
}

const PROFILES = {
  heavy: compile({
    m1: 1.9, m2: 5.5, k1: 360, k2: 520, alpha: 6.2, beta: 0.036, j1: 5.0, j2: 0, jSh: 3.2,
    delay: 0.058, pMax: 0.105, wp: 9.2, zp: 0.52, pImp: 3.1, wt: 10.5, zt: 0.48, tImp: 1.85,
    wf: 48, zf: 0.55, fPitch: -0.65, fTwist: 0.35, fY: -0.14, lift: 0.11, lat: 0.09,
  }),
  rifle: compile({
    m1: 0.45, m2: 2.8, k1: 680, k2: 950, alpha: 20, beta: 0.022, j1: 2.0, j2: 0.25, jSh: 1.2,
    delay: 0.01, pMax: 0.055, wp: 19, zp: 0.72, pImp: 3.1, wt: 22, zt: 0.68, tImp: 1.6,
    wf: 56, zf: 0.65, fPitch: 0.45, fTwist: 0.25, fY: 0.04, lift: 0.09, lat: 0.08,
  }),
  railgun: compile({
    m1: 1.6, m2: 4.2, k1: 5400, k2: 1250, alpha: 30, beta: 0.0012, j1: 5.4, j2: 4.2, jSh: 0,
    delay: 0, pMax: 0.03, wp: 26, zp: 0.96, pImp: 1.85, wt: 34, zt: 0.95, tImp: 0.32,
    wf: 78, zf: 0.18, fPitch: 0.55, fTwist: 1.35, fY: 0.02, lift: 0.05, lat: 0.04,
  }),
}

export function recoilTrace(type, t) {
  if (!Number.isFinite(t) || t <= 0) return { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 }
  const r = PROFILES[type]??PROFILES.rifle, ts = t - r.delay, hf = impulse(t, r.wf, r.zf)
  const [b0, w0] = kick2(r, t, r.j1, r.j2)
  const [b1, w1] = r.jSh ? kick2(r, ts, 0, r.jSh) : [0, 0]
  const pitch = r.pImp * impulse(ts, r.wp, r.zp) + r.fPitch * hf
  const twist = r.tImp * impulse(ts, r.wt, r.zt) + r.fTwist * hf
  const barrelPiston = Math.max(0, Math.min(r.pMax, b0 + b1 - (w0 + w1)))
  return { wrist: { x: r.lat * twist, y: r.lift * pitch + r.fY * hf, z: w0 + w1 }, pitch, twist, barrelPiston }
}
