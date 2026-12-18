import { railPose, tramLengths } from './tram-motion.mjs';

const CELL = 4, INV = 0.25, STEP = 0.72;
const key = (cx, cz) => ((cx & 0x7fff) << 15) | (cz & 0x7fff);
let grid, segs;

function build() {
  const raw = [], tmp = { x: 0, y: 0, z: 0 }; grid = new Map();
  for (const [lane, s0, s1] of [[0, 0, tramLengths[0] || 0], [1, 50, Math.min(tramLengths[1] || 0, 150)]]) {
    if (s1 <= s0) continue;
    const n = Math.max(1, Math.ceil((s1 - s0) / STEP)), ds = (s1 - s0) / n;
    railPose(lane, s0, tmp);
    let ax = tmp.x, az = tmp.z;
    for (let i = 1; i <= n; i++, ax = tmp.x, az = tmp.z) {
      railPose(lane, i === n ? s1 : s0 + i * ds, tmp);
      const bx = tmp.x, bz = tmp.z, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, off = raw.length;
      raw.push(ax, az, dx, dz, l2 > 0 ? 1 / l2 : 0);
      for (let cx = Math.floor((ax < bx ? ax : bx) * INV), ex = Math.floor((ax < bx ? bx : ax) * INV); cx <= ex; cx++)
        for (let cz = Math.floor((az < bz ? az : bz) * INV), ez = Math.floor((az < bz ? bz : az) * INV); cz <= ez; cz++) {
          const k = key(cx, cz); let b = grid.get(k);
          if (!b) { grid.set(k, (b = [])); for (let o = 0; o < 9; o++) { const nk = key(cx + (o % 3) - 1, cz + ((o / 3) | 0) - 1); if (!grid.has(nk)) grid.set(nk, null); } }
          b.push(off);
        }
    }
  }
  segs = new Float64Array(raw);
}

function hitCell(cx, cz, x, z, d2, b = grid.get(key(cx, cz))) {
  if (!b) return false;
  const bx = cx * CELL, bz = cz * CELL, dx = x < bx ? bx - x : x > bx + CELL ? x - bx - CELL : 0, dz = z < bz ? bz - z : z > bz + CELL ? z - bz - CELL : 0;
  if (dx * dx + dz * dz > d2) return false;
  for (let i = 0; i < b.length; i++) {
    const o = b[i], px = x - segs[o], pz = z - segs[o + 1], sx = segs[o + 2], sz = segs[o + 3];
    const u = (px * sx + pz * sz) * segs[o + 4], t = u < 0 ? 0 : u > 1 ? 1 : u;
    const rx = px - t * sx, rz = pz - t * sz; if (rx * rx + rz * rz <= d2) return true;
  }
  return false;
}

export function nearCableRail(x, z, r = 0) {
  if (!(x >= -346 && x <= -154 && z >= 296 && z <= 454)) return false;
  const d = 0.59 + 1.19 * r; if (!(d >= 0)) return false;
  if (!grid) build();
  const cx = Math.floor(x * INV), cz = Math.floor(z * INV), d2 = d * d, c = grid.get(key(cx, cz));
  if (c === undefined && d < CELL) return false;
  if (c && hitCell(cx, cz, x, z, d2, c)) return true;
  const x0 = Math.floor((x - d) * INV), x1 = Math.floor((x + d) * INV), z0 = Math.floor((z - d) * INV), z1 = Math.floor((z + d) * INV);
  for (let k = 1, maxR = Math.max(cx - x0, x1 - cx, cz - z0, z1 - cz); k <= maxR; k++) {
    const ix0 = x0 > cx - k ? x0 : cx - k, ix1 = x1 < cx + k ? x1 : cx + k;
    if (cz - k >= z0) for (let ix = ix0; ix <= ix1; ix++) if (hitCell(ix, cz - k, x, z, d2)) return true;
    if (cz + k <= z1) for (let ix = ix0; ix <= ix1; ix++) if (hitCell(ix, cz + k, x, z, d2)) return true;
    const iz0 = z0 > cz - k + 1 ? z0 : cz - k + 1, iz1 = z1 < cz + k - 1 ? z1 : cz + k - 1;
    if (cx - k >= x0) for (let iz = iz0; iz <= iz1; iz++) if (hitCell(cx - k, iz, x, z, d2)) return true;
    if (cx + k <= x1) for (let iz = iz0; iz <= iz1; iz++) if (hitCell(cx + k, iz, x, z, d2)) return true;
  }
  return false;
}
