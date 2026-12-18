import { elevatedStation, spanPier } from './tram-spans.mjs';
import { peakGrade } from './peak-grade.mjs';
import { trackSurface } from './tram-recess.mjs';
import { railPose, tramLengths } from './tram-motion.mjs';
import { passingEnds } from './tram-tracks.mjs';

const X_MIN = -341, X_MAX = -162, Z_MIN = 304, Z_MAX = 451, INV_PITCH = 0.25;
const NEAR_PAD = 1.85, NEAR_HEAD = 3.5;
const BARY_EPS = 1e-9, DIST_EPS = 1e-12;
const cellX = x => Math.floor((x - X_MIN) * INV_PITCH), cellZ = z => Math.floor((z - Z_MIN) * INV_PITCH);
const cellKey = (cx, cz) => ((cx + 1024) << 11) | (cz + 1024);
const ground = (x,z) => trackSurface(x,z,peakGrade(x,z));
let cache = null; // One-time lazily populated static spatial index

function pierGrid(make) {
  const cells = new Map(), cell = v => Math.floor(v / 3);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  make((x, z, rx, rz, hw, hd, yTop) => {
    const ex = Math.abs(rx) * hw + Math.abs(rz) * hd, ez = Math.abs(rz) * hw + Math.abs(rx) * hd;
    const x0 = x - ex, x1 = x + ex, z0 = z - ez, z1 = z + ez;
    if (x0 < minX) minX = x0; if (x1 > maxX) maxX = x1;
    if (z0 < minZ) minZ = z0; if (z1 > maxZ) maxZ = z1;
    const pier = { x, z, rx, rz, hw, hd, y: yTop };
    for (let cx = cell(x0), cx1 = cell(x1); cx <= cx1; cx++)
      for (let cz = cell(z0), cz1 = cell(z1); cz <= cz1; cz++) {
        const k = cx * 8192 + cz, b = cells.get(k);
        if (b) b.push(pier); else cells.set(k, [pier]);
      }
  });
  const minCx = cell(minX), maxCx = cell(maxX), minCz = cell(minZ), maxCz = cell(maxZ);
  return function pierAt(x, z, pad = 0) {
    const p = pad > 0 ? pad : 0;
    if (minX > maxX || !(x + p >= minX && x - p <= maxX && z + p >= minZ && z - p <= maxZ)) return -Infinity;
    const cx0 = Math.max(minCx, cell(x - p)), cx1 = Math.min(maxCx, cell(x + p));
    const cz0 = Math.max(minCz, cell(z - p)), cz1 = Math.min(maxCz, cell(z + p));
    let best = -Infinity, p2 = p * p;
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const b = cells.get(cx * 8192 + cz);
        if (b) for (let i = 0; i < b.length; i++) {
          const o = b[i]; if (o.y <= best) continue;
          const dx = x - o.x, dz = z - o.z;
          const du = Math.abs(dx * o.rx + dz * o.rz) - o.hw;
          const dv = Math.abs(dz * o.rx - dx * o.rz) - o.hd;
          if (du <= p && dv <= p && (du <= 0 || dv <= 0 || du * du + dv * dv <= p2)) best = o.y;
        }
      }
    return best;
  };
}

// Signed barycentric XZ hit test; returns interpolated y or -Infinity outside.
function triY(px, pz, x0, z0, y0, x1, z1, y1, x2, z2, y2) {
  const v0x = x1 - x0, v0z = z1 - z0, v1x = x2 - x0, v1z = z2 - z0;
  const den = v0x * v1z - v0z * v1x;
  if (den > -1e-12 && den < 1e-12) return -Infinity;
  const v2x = px - x0, v2z = pz - z0, inv = 1 / den;
  const u = (v2x * v1z - v2z * v1x) * inv, v = (v0x * v2z - v0z * v2x) * inv;
  if (u < -BARY_EPS || v < -BARY_EPS || u + v > 1 + BARY_EPS) return -Infinity;
  return y0 + u * (y1 - y0) + v * (y2 - y0);
}

// Sample a lane into consecutive quad sections [aL, aR, bR, bL, ay, by, lane].
function addLane(lane, s0, s1, segLen, stride, raw, buckets, bnd, put, halfWidth=.33, drop=.003) {
  const len = s1 - s0;
  if (!(len > 0)) return;
  const n = Math.ceil(len / segLen), p = { x: 0, y: 0, z: 0, rx: 0, rz: 0 };
  const points = [];
  let prev = false, aLx = 0, aLz = 0, aRx = 0, aRz = 0, ay = 0;
  for (let i = 0; ; i += stride) {
    const k = i < n ? i : n;
    const s = k === n ? s1 : s0 + k * (len / n);
    railPose(lane === 2 ? 0 : lane, s, p);
    const {x,y,z,rx,rz} = p, d = Math.min(s-s0,s1-s);
    const dy = lane === 1 && d < 4 ? -.004 * (1 - d / 4) : 0;
    const elev = lane === 2 || elevatedStation(s,y-.042+dy,ground(x-.33*rx,z-.33*rz),ground(x,z),ground(x+.33*rx,z+.33*rz));
    const raised = elev || points[points.length-1]?.elev;
    points.push({x,y,z,s,dy,rx,rz,elev});
    const dx = halfWidth * p.rx, dz = halfWidth * p.rz;
    const bLx = p.x - dx, bLz = p.z - dz, bRx = p.x + dx, bRz = p.z + dz, by = p.y - drop + dy;
    if (prev) {
      const off = raw.length;
      raw.push(aLx, aLz, aRx, aRz, bRx, bRz, bLx, bLz, ay, by, lane, raised ? (lane === 2 ? .135 : .279) : Infinity);
      const cx0 = cellX(Math.min(aLx, aRx, bRx, bLx)), cx1 = cellX(Math.max(aLx, aRx, bRx, bLx));
      const cz0 = cellZ(Math.min(aLz, aRz, bRz, bLz)), cz1 = cellZ(Math.max(aLz, aRz, bRz, bLz));
      if (cx0 < bnd[0]) bnd[0] = cx0; if (cx1 > bnd[1]) bnd[1] = cx1;
      if (cz0 < bnd[2]) bnd[2] = cz0; if (cz1 > bnd[3]) bnd[3] = cz1;
      for (let cx = cx0; cx <= cx1; cx++)
        for (let cz = cz0; cz <= cz1; cz++) {
          const key = cellKey(cx, cz), b = buckets.get(key);
          if (b) b.push(off); else buckets.set(key, [off]);
        }
    }
    aLx = bLx; aLz = bLz; aRx = bRx; aRz = bRz; ay = by; prev = true;
    if (k === n) break;
  }
  if (lane === 2) return;
  let last = -99;
  for (let k=0;k<points.length;k++) {
    const o=points[k], code=spanPier(o.s,points[k-1]?.elev,o.elev,points[k+1]?.elev,last);
    if (!code) continue;
    const abut=code===2;
    put(o.x,o.z,o.rx,o.rz,abut ? .38:.28,abut ? .23:.16,o.y-(abut ? .046:.16)+o.dy);
    last=o.s;
  }
}

function getCache() {
  if (cache) return cache;
  const raw = [], buckets = new Map(), bnd = [Infinity, -Infinity, Infinity, -Infinity];
  const pierAt = pierGrid(put => {
    addLane(0, 0, tramLengths[0], 0.39, 2, raw, buckets, bnd, put);
    if (passingEnds[1]) addLane(1, passingEnds[1][0] + 2.3, passingEnds[1][1] - 2.3, 0.78, 1, raw, buckets, bnd, put);
    // Measured Kennedy Road outriggers surround the narrower rail bed.
    addLane(2, 239.44962, 242.96787, .44, 1, raw, buckets, bnd, put, .54884, .078);
  });
  return (cache = { pierAt, Q: new Float64Array(raw), buckets, bnd });
}

// Highest deck y under circular footprint (x, z, pad), or -Infinity outside.
function sampleDeck(x, z, pad, y, height, mode) {
  const absent = mode===1 ? Infinity : -Infinity;
  const p = pad > 0 ? pad : 0;
  if (!(x >= X_MIN - p && x <= X_MAX + p && z >= Z_MIN - p && z <= Z_MAX + p)) return absent;
  const c = getCache(), Q = c.Q, buckets = c.buckets, bnd = c.bnd, p2 = p * p;
  const cx0 = Math.max(bnd[0], cellX(x - p)), cx1 = Math.min(bnd[1], cellX(x + p));
  const cz0 = Math.max(bnd[2], cellZ(z - p)), cz1 = Math.min(bnd[3], cellZ(z + p));
  let d0 = Infinity, y0 = -Infinity, h0 = 0, d1 = Infinity, y1 = -Infinity, h1 = 0;
  for (let cx = cx0; cx <= cx1; cx++)
    for (let cz = cz0; cz <= cz1; cz++) {
      const bucket = buckets.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (let j = 0; j < bucket.length; j++) {
        const o = bucket[j], lane = Q[o + 10], ay = Q[o + 8], by = Q[o + 9];
        let bestD = lane ? d1 : d0, bestY = lane ? y1 : y0;
        let hit = triY(x, z, Q[o], Q[o + 1], ay, Q[o + 2], Q[o + 3], ay, Q[o + 4], Q[o + 5], by);
        if (hit === -Infinity) hit = triY(x, z, Q[o], Q[o + 1], ay, Q[o + 4], Q[o + 5], by, Q[o + 6], Q[o + 7], by);
        if (hit > -Infinity) {
          if (bestD > 0 || hit > bestY) { bestD = 0; bestY = hit; }
        } else if (p > 0 && bestD > 0) {
          // Near miss: clamp to nearest quad edge and interpolate by projected fraction.
          for (let e = 0; e < 4; e++) {
            const i0 = o + (e << 1), i1 = o + (((e + 1) & 3) << 1);
            const ax = Q[i0], az = Q[i0 + 1], ex = Q[i1] - ax, ez = Q[i1 + 1] - az, l2 = ex * ex + ez * ez;
            let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const dx = x - (ax + t * ex), dz = z - (az + t * ez), d2 = dx * dx + dz * dz;
            if (d2 > p2) continue;
            const ya = e < 2 ? ay : by, ey = ya + t * ((((e + 1) & 3) < 2 ? ay : by) - ya);
            if (d2 < bestD - DIST_EPS) { bestD = d2; bestY = ey; }
            else if (d2 <= bestD + DIST_EPS && ey > bestY) bestY = ey;
          }
        }
        if (lane) {
          if (d1 !== bestD || y1 !== bestY) h1 = Q[o+11];
          d1 = bestD; y1 = bestY;
        } else {
          if (d0 !== bestD || y0 !== bestY) h0 = Q[o+11];
          d0 = bestD; y0 = bestY;
        }
      }
    }
  const base0 = y0 - h0, base1 = y1 - h1;
  // The trestles are open where the spacing permits a full-height body.
  if (mode === 1) return Math.min(base0 >= y+3.2-1e-6 ? base0 : Infinity, base1 >= y+3.2-1e-6 ? base1 : Infinity);
  // A padded foot can touch the uphill side of a pier while directly above
  // the graded track. Cap support at the projected rail in that case.
  const rail = Math.max(y0,y1);
  const pier = Math.min(rail === -Infinity ? Infinity : rail, c.pierAt(x,z,p));
  if (mode === 2) return Math.max(pier, y+2*p>=base0 ? y0 : -Infinity, y+2*p>=base1 ? y1 : -Infinity);
  if (!height) return Math.max(y0<=y+1e-6 ? y0 : -Infinity,y1<=y+1e-6 ? y1 : -Infinity,pier<=y+1e-6 ? pier : -Infinity);
  return Math.max(pier,y+height>base0+1e-6 ? y0 : -Infinity,y+height>base1+1e-6 ? y1 : -Infinity);
}

export function railDeck(x,z,pad=0,y=Infinity,height=3.2) {
  return sampleDeck(x,z,pad,y,height,0);
}
export function railSoffit(x,z,pad,y) {
  return sampleDeck(x,z,pad,y,3.2,1);
}
export function railTouches(x,z,pad,y) {
  return y<=sampleDeck(x,z,pad,y,0,2);
}

// The ordinary terrain sampler is too coarse vertically for a 0.13u slab.
// Restrict the finer samples to shots crossing the three-dimensional rail bounds.
export function railRay(a, dx, dy, dz, end, pad = 0) {
  if (!(end >= 0) || !Number.isFinite(dx+dy+dz+end+pad)) return Infinity;
  const p = pad > 0 ? pad : 0;
  let t0 = 0, t1 = end;
  if (dx === 0) { if (a.x < X_MIN - p || a.x > X_MAX + p) return Infinity; }
  else { const u = (X_MIN - p - a.x) / dx, v = (X_MAX + p - a.x) / dx; t0 = Math.max(t0, dx > 0 ? u : v); t1 = Math.min(t1, dx > 0 ? v : u); }
  if (dy === 0) { if (a.y < 3 - p || a.y > 78 + p) return Infinity; }
  else { const u = (3 - p - a.y) / dy, v = (78 + p - a.y) / dy; t0 = Math.max(t0, dy > 0 ? u : v); t1 = Math.min(t1, dy > 0 ? v : u); }
  if (dz === 0) { if (a.z < Z_MIN - p || a.z > Z_MAX + p) return Infinity; }
  else { const u = (Z_MIN - p - a.z) / dz, v = (Z_MAX + p - a.z) / dz; t0 = Math.max(t0, dz > 0 ? u : v); t1 = Math.min(t1, dz > 0 ? v : u); }
  if (!(t0 <= t1)) return Infinity;
  const { buckets,bnd } = getCache();
  if (!buckets || !buckets.size) return Infinity;
  const span = t1 - t0, hLen = Math.hypot(dx, dz), reach = p + 0.5 + 1e-6;
  const fineRate = Math.abs(dy) + 0.55 * hLen;
  const cSteps = hLen > 0 ? Math.max(1, Math.ceil((hLen * span) / 3.8)) : 1;
  let ta = t0, prevT = t0, testedTa = false;
  for (let i = 0; i < cSteps; i++) {
    const tb = i === cSteps - 1 ? t1 : t0 + ((i + 1) * span) / cSteps;
    const xA = a.x + ta * dx, xB = a.x + tb * dx, zA = a.z + ta * dz, zB = a.z + tb * dz;
    const ix0 = cellX((xA < xB ? xA : xB) - reach), ix1 = cellX((xA > xB ? xA : xB) + reach);
    const iz0 = cellZ((zA < zB ? zA : zB) - reach), iz1 = cellZ((zA > zB ? zA : zB) + reach);
    let active = false;
    for (let ix = Math.max(ix0,bnd[0]); ix <= Math.min(ix1,bnd[1]) && !active; ix++)
      for (let iz = Math.max(iz0,bnd[2]); iz <= Math.min(iz1,bnd[3]); iz++)
        if (buckets.has(cellKey(ix, iz))) { active = true; break; }
    if (active) {
      const dt = tb - ta, fSteps = fineRate > 0 ? Math.ceil((fineRate * dt) / 0.12) : 0;
      for (let k = testedTa ? 1 : 0; k <= fSteps; k++) {
        const t = k === 0 ? ta : k === fSteps ? tb : ta + (k * dt) / fSteps;
        if (railTouches(a.x + t * dx, a.z + t * dz, p, a.y + t * dy - p)) {
          if (k === 0) return t;
          let lo = prevT, hi = t;
          for (let r = 0; r < 7; r++) {
            const m = 0.5 * (lo + hi);
            if (railTouches(a.x + m * dx, a.z + m * dz, p, a.y + m * dy - p)) hi = m; else lo = m;
          }
          return hi;
        }
        prevT = t;
      }
      testedTa = true;
    } else testedTa = false;
    ta = tb;
  }
  return Infinity;
}

// Safe-handoff guard: x/z within 1.85u of rail deck and y below rail top + 3.5u.
export function nearRailDeck(p) {
  if (!p) return false;
  const top = railDeck(p.x, p.z, NEAR_PAD);
  return top > -Infinity && (!Number.isFinite(p.y) || p.y < top + NEAR_HEAD);
}
