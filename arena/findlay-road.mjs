export function bedTriangle(pos, col, idx, a, b, c, grade) {
  const X0 = -310, X1 = -296, Z0 = 444, Z1 = 456, EPS = 1e-10, AEPS = 1e-12;
  let ax = pos[a * 3], az = pos[a * 3 + 2], bx = pos[b * 3], bz = pos[b * 3 + 2], cx = pos[c * 3], cz = pos[c * 3 + 2];
  const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
  const minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
  if (maxX < X0 || minX > X1 || maxZ < Z0 || minZ > Z1) return false;
  const sep = (ux, uz, vx, vz, nx = vz - uz, nz = ux - vx) =>
    nx * (nx > 0 ? X1 : X0) + nz * (nz > 0 ? Z1 : Z0) < nx * ux + nz * uz;
  const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  if (Math.abs(ny) <= AEPS) {
    const e = [[ax, az, bx, bz], [bx, bz, cx, cz], [cx, cz, ax, az]]
      .reduce((p, q) => ((q[2] - q[0]) ** 2 + (q[3] - q[1]) ** 2 > (p[2] - p[0]) ** 2 + (p[3] - p[1]) ** 2 ? q : p));
    return !(sep(e[0], e[1], e[2], e[3]) || sep(e[2], e[3], e[0], e[1]));
  }
  if (ny < 0) { [b, c] = [c, b]; [bx, cx] = [cx, bx]; [bz, cz] = [cz, bz]; }
  if (sep(ax, az, bx, bz) || sep(bx, bz, cx, cz) || sep(cx, cz, ax, az)) return false;
  const make = (id, k = id * 3, x = pos[k], z = pos[k + 2]) =>
    ({ x, z, l: pos[k + 1] - grade(x, z), r: col[k], g: col[k + 1], b: col[k + 2], id });
  const cut = (u, v, du, dv, fx, fz, lim) => {
    if (du > dv) { [u, v] = [v, u]; [du, dv] = [dv, du]; }
    const t = -du / (dv - du);
    let x = fx && !fz ? lim : u.x + t * (v.x - u.x);
    let z = fz && !fx ? lim : u.z + t * (v.z - u.z);
    if (fx && fz) { if (u.x === v.x) z = lim - x; else if (u.z === v.z) x = lim - z; }
    return { x, z, l: u.l + t * (v.l - u.l), r: u.r + t * (v.r - u.r), g: u.g + t * (v.g - u.g), b: u.b + t * (v.b - u.b), id: -1 };
  };
  let polys = [[make(a), make(b), make(c)]];
  const split = (fx, fz, lim) => {
    const next = [];
    for (const p of polys) {
      const ds = p.map((v) => fx * v.x + fz * v.z - lim);
      const ss = ds.map((d) => (d < -EPS ? -1 : d > EPS ? 1 : 0));
      if (!ss.includes(-1) || !ss.includes(1)) { next.push(p); continue; }
      const neg = [], posP = [];
      for (let i = 0, n = p.length; i < n; i++) {
        const j = (i + 1) % n, su = ss[i], sv = ss[j];
        if (su <= 0) neg.push(p[i]);
        if (su >= 0) posP.push(p[i]);
        if (su * sv < 0) { const m = cut(p[i], p[j], ds[i], ds[j], fx, fz, lim); neg.push(m); posP.push(m); }
      }
      if (neg.length > 2) next.push(neg);
      if (posP.length > 2) next.push(posP);
    }
    polys = next;
  };
  const minD = Math.min(ax + az, bx + bz, cx + cz), maxD = Math.max(ax + az, bx + bz, cx + cz);
  for (const [fx, fz, lo, hi] of [[1, 0, minX, maxX], [0, 1, minZ, maxZ], [1, 1, minD, maxD]])
    for (let k = Math.floor(lo * 2) + 1, e = Math.ceil(hi * 2); k < e; k++) split(fx, fz, k * 0.5);
  const seen = new Map();
  const vid = (v) => {
    if (v.id >= 0) return v.id;
    const key = `${v.x},${v.z}`, hit = seen.get(key);
    if (hit !== undefined) return (v.id = hit);
    const id = (v.id = pos.length / 3);
    pos.push(v.x, grade(v.x, v.z) + v.l, v.z);
    col.push(v.r, v.g, v.b);
    seen.set(key, id);
    return id;
  };
  for (const p of polys)
    for (let i = 1; i + 1 < p.length; i++) {
      const u = p[0], v = p[i], w = p[i + 1];
      if ((v.z - u.z) * (w.x - u.x) - (v.x - u.x) * (w.z - u.z) > AEPS) idx.push(vid(u), vid(v), vid(w));
    }
  return true;
}
