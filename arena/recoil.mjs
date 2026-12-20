const MAX_SHOTS = 10
const MAX_AGE = 1.5

const softCap = (v, knee, cap) => {
  const a = Math.abs(v)
  if (a <= knee) return v
  const span = cap - knee
  return Math.sign(v) * (knee + span * Math.tanh((a - knee) / span))
}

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
    m1: 1.9, m2: 5.5, k1: 580, k2: 1220, alpha: 19, beta: 0.024, j1: 7.4, j2: 5.2, jSh: 0,
    delay: 0, pMax: 0.105, wp: 14.5, zp: 0.88, pImp: 5.5, wt: 16, zt: 0.86, tImp: 3.3,
    wf: 52, zf: 0.68, fPitch: 0.28, fTwist: 0.3, fY: 0.03, lift: 0.11, lat: 0.09,
  }),
  rifle: compile({
    m1: 0.45, m2: 2.8, k1: 860, k2: 1450, alpha: 32, beta: 0.016, j1: 2.4, j2: 2.4, jSh: 0,
    delay: 0, pMax: 0.055, wp: 24, zp: 0.9, pImp: 4.1, wt: 27, zt: 0.88, tImp: 2.15,
    wf: 62, zf: 0.72, fPitch: 0.42, fTwist: 0.24, fY: 0.035, lift: 0.09, lat: 0.08,
  }),
  railgun: compile({
    m1: 1.6, m2: 4.2, k1: 5400, k2: 1250, alpha: 30, beta: 0.0012, j1: 5.4, j2: 4.2, jSh: 0,
    delay: 0, pMax: 0.03, wp: 26, zp: 0.96, pImp: 1.85, wt: 34, zt: 0.95, tImp: 0.32,
    wf: 78, zf: 0.28, fPitch: 0.55, fTwist: 1.35, fY: 0.02, lift: 0.05, lat: 0.04,
  }),
}

const zero = () => ({ wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })

export function recoilTrace(type, t) {
  if (!Number.isFinite(t) || t <= 0) return zero()
  const r = PROFILES[type] ?? PROFILES.rifle, ts = t - r.delay, hf = impulse(t, r.wf, r.zf)
  const [b0, w0] = kick2(r, t, r.j1, r.j2)
  const [b1, w1] = r.jSh ? kick2(r, ts, 0, r.jSh) : [0, 0]
  const pitch = r.pImp * impulse(ts, r.wp, r.zp) + r.fPitch * hf
  const twist = r.tImp * impulse(ts, r.wt, r.zt) + r.fTwist * hf
  const barrelPiston = Math.max(0, Math.min(r.pMax, b0 + b1 - (w0 + w1)))
  return { wrist: { x: r.lat * twist, y: r.lift * pitch + r.fY * hf, z: w0 + w1 }, pitch, twist, barrelPiston }
}

// Superpose overlapping shots analytically so rapid fire never resets active
// recovery to zero, stays frame-rate invariant across 30-240 Hz, and remains bounded.
export function recoilChannel() {
  const shots = []
  let cadence = 0

  function reset() {
    shots.length = 0
    cadence = 0
  }

  function trigger(weight = 1, profile = 'rifle') {
    const w = Number.isFinite(weight) && weight > 0 ? weight : 0
    if (!w) return
    const type = PROFILES[profile] ? profile : 'rifle'
    const brace = 1 - 0.2 * Math.min(1, cadence)
    cadence = Math.min(1, cadence + 0.52)
    shots.push({ profile: type, age: 0, weight: w * brace })
    if (shots.length > MAX_SHOTS) shots.shift()
  }

  function sample() {
    if (!shots.length) return zero()
    let wx = 0, wy = 0, wz = 0, pitch = 0, twist = 0, piston = 0
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]
      if (s.age <= 0) continue
      const r = recoilTrace(s.profile, s.age)
      const w = s.weight
      wx += r.wrist.x * w
      wy += r.wrist.y * w
      wz += r.wrist.z * w
      pitch += r.pitch * w
      twist += r.twist * w
      piston += r.barrelPiston * w
    }
    return {
      wrist: {
        x: softCap(wx, 0.014, 0.024),
        y: softCap(wy, 0.024, 0.038),
        z: softCap(wz, 0.068, 0.098),
      },
      pitch: softCap(pitch, 0.19, 0.28),
      twist: softCap(twist, 0.11, 0.17),
      barrelPiston: softCap(piston, 0.085, 0.105),
    }
  }

  function advance(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return sample()
    cadence *= Math.exp(-Math.min(dt, 10) * 2.6)
    let write = 0
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]
      s.age += dt
      if (s.age < MAX_AGE) shots[write++] = s
    }
    shots.length = write
    return sample()
  }

  return { reset, trigger, advance, sample }
}

export function recoilRig() {
  const hands = { L: recoilChannel(), R: recoilChannel() }

  function reset() {
    hands.L.reset()
    hands.R.reset()
  }

  function update(events, pilotId, dt) {
    let seen = 0
    if (events) for (const e of events) {
      if (e.id !== pilotId) continue
      if (e.type === 'spawn') {
        reset()
        seen = 0
        continue
      }
      if (e.type === 'shot' && (e.weapon === 2 || e.weapon === 9 || e.weapon === 10)) {
        hands[e.hand === 2 || e.weapon === 10 ? 'L' : 'R'].trigger(1, 'rifle')
      } else if (e.type === 'shot' || e.type === 'burst' || e.type === 'missile') {
        const w = e.weapon || 0
        if (e.type === 'burst' || e.type === 'missile') {
          const slot = (e.type === 'burst' ? 12 : 0) + Math.min(11, Math.max(0, w | 0))
          const bit = 1 << slot
          if (seen & bit) continue
          seen |= bit
        }
        const weight = w === 5 ? 0.71 : w === 8 ? 0.78 : w === 7 ? 0.68 : w === 4 ? 0.59 : w === 3 ? 0.42 : w === 6 ? 0.29 : 0.64
        const profile = w === 7 ? 'railgun' : 'heavy'
        hands.R.trigger(weight, profile)
        hands.L.trigger(weight, profile)
      }
    }
    return { L: hands.L.advance(dt), R: hands.R.advance(dt) }
  }

  return { reset, update }
}
