// The jet reaches the sea after the pilot has travelled on.
// Retain a short history instead of smearing a turn along the current
// velocity vector. The ring fits .7s at up to 240 frames per second.
const CAP = 256,
  MASK = CAP - 1,
  KEEP = 0.7,
  MAX_D = 0.6,
  MAX_DT = 0.12,
  MAX_V = 80.5,
  MAX_OFF = 14,
  fin = Number.isFinite
export function makePath() {
  return {
    ts: new Float64Array(CAP),
    xs: new Float64Array(CAP),
    zs: new Float64Array(CAP),
    wet: new Uint8Array(CAP),
    last: -1,
    len: 0,
    ok: 0,
    ot: 0,
    ox: 0,
    oz: 0,
  }
}
function reset(path, out, x, z, t, w) {
  path.last = 0
  path.len = 1
  path.ok = w
  path.ot = t
  path.ox = x
  path.oz = z
  path.ts[0] = t
  path.xs[0] = x
  path.zs[0] = z
  path.wet[0] = w
  out.x = x
  out.z = z
  out.continuous = false
  return out
}
export function samplePath(path, out, p, t, delay, overWater) {
  const x0 = p ? p.x : NaN,
    z0 = p ? p.z : NaN,
    vx = p && p.vx !== undefined ? p.vx : 0,
    vz = p && p.vz !== undefined ? p.vz : 0
  if (!path || !fin(x0) || !fin(z0) || !fin(vx) || !fin(vz) || !fin(t) || !fin(delay)) {
    if (path) {
      path.last = -1
      path.len = 0
      path.ok = 0
    }
    out.x = fin(x0) ? x0 : 0
    out.z = fin(z0) ? z0 : 0
    out.continuous = false
    return out
  }
  const { ts, xs, zs, wet } = path,
    w = !overWater || overWater(x0, z0) ? 1 : 0
  if (path.last < 0 || path.len <= 0) return reset(path, out, x0, z0, t, w)
  const dt = t - ts[path.last],
    step = Math.hypot(x0 - xs[path.last], z0 - zs[path.last])
  if (dt < 0 || dt > MAX_DT || step > MAX_V * dt + 1e-4) return reset(path, out, x0, z0, t, w)
  if (dt === 0) {
    xs[path.last] = x0
    zs[path.last] = z0
    wet[path.last] = w
  } else {
    const n = (path.last + 1) & MASK
    path.last = n
    if (path.len < CAP) path.len++
    ts[n] = t
    xs[n] = x0
    zs[n] = z0
    wet[n] = w
    while (path.len > 1 && t - ts[(n - path.len + 1) & MASK] > KEEP) path.len--
  }
  const d = delay <= 0 ? 0 : delay >= MAX_D ? MAX_D : delay,
    old = (path.last - path.len + 1) & MASK,
    target = t - d
  let x, z, st
  if (path.len === 1 || target <= ts[old]) {
    x = xs[old]
    z = zs[old]
    st = ts[old]
  } else if (target >= t) {
    x = x0
    z = z0
    st = t
  } else {
    let lo = 0,
      hi = path.len - 1
    while (lo + 1 < hi) {
      const m = (lo + hi) >> 1
      if (ts[(old + m) & MASK] <= target) lo = m
      else hi = m
    }
    const a = (old + lo) & MASK,
      b = (old + hi) & MASK,
      u = (target - ts[a]) / (ts[b] - ts[a])
    x = xs[a] + (xs[b] - xs[a]) * u
    z = zs[a] + (zs[b] - zs[a]) * u
    st = target
  }
  const dx = x - x0,
    dz = z - z0,
    dist = Math.hypot(dx, dz)
  if (dist > MAX_OFF) {
    const s = (MAX_OFF - 1e-9) / dist
    x = x0 + dx * s
    z = z0 + dz * s
  }
  if (overWater && !overWater(x, z)) {
    path.ok = 0
    out.x = x0
    out.z = z0
    out.continuous = false
    return out
  }
  let cont = path.ok === 1
  if (cont) {
    const tLo = path.ot < st ? path.ot : st,
      tHi = path.ot < st ? st : path.ot
    for (let k = 0; k < path.len; k++) {
      const i = (old + k) & MASK,
        tk = ts[i]
      if (tk > tLo && tk < tHi && !wet[i]) {
        cont = false
        break
      }
    }
    if (cont && overWater && !overWater((path.ox + x) * 0.5, (path.oz + z) * 0.5)) cont = false
  }
  path.ok = 1
  path.ot = st
  path.ox = x
  path.oz = z
  out.x = x
  out.z = z
  out.continuous = cont
  return out
}
