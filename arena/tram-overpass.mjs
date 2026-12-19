import * as T from 'three';
import { gardenParapets } from './tram-garden.mjs';
import { roadTarget, deckLift } from './tram-decks.mjs';
import { terrainHeight } from './terrain-height.mjs';

const X0 = -210, X1 = -181, Z0 = 338, Z1 = 364, Y0 = 6, Y1 = 26;
const TOL = 8e-5, INV = 1e3, FASCIA = 0.185, RAIL_CLR = 1.6;
const C_CAP = [0.76, 0.74, 0.70], C_FASCIA = [0.66, 0.64, 0.60], C_JOIN = [0.38, 0.37, 0.36];
const C_SOFFIT = [0.24, 0.24, 0.25], C_ABUT = [0.54, 0.52, 0.48], C_ABUT_S = [0.38, 0.37, 0.35];
const C_RAIL_T = [0.54, 0.57, 0.60], C_RAIL_S = [0.32, 0.35, 0.38];

for (const palette of [C_CAP,C_FASCIA,C_JOIN,C_SOFFIT,C_ABUT,C_ABUT_S,C_RAIL_T,C_RAIL_S]) {
  for (let i=0;i<3;i++) palette[i] = Math.pow(palette[i], 2.2) * .59;
}

const cellKey = (ix, iz) => ix * 1048576 + iz;
const segDist2 = (px, pz, ax, az, bx, bz) => {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  const dx = px - (ax + t * vx), dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
};
const railDist = (x, z) => Math.sqrt(Math.min(
  segDist2(x, z, -201.05, 361.93, -188.27, 343.05),
  segDist2(x, z, -188.27, 343.05, -176.1, 324.85)
));
const groundAt = (x, z, fallback = 0) => {
  const g = terrainHeight(x, z);
  return Number.isFinite(g) ? g : fallback;
};

// Resolve both directions at OSM way joins before lifting only matched deck vertices.
function joinEdges(roadData, addExact) {
  const cos70 = Math.cos(70 * Math.PI / 180), factors = [1, 0.95];
  const groups = new Map(), resolved = new Map();
  for (const r of roadData) {
    const pts = r.pts, last = pts.length - 1;
    for (const i of last > 0 ? [0, last] : last === 0 ? [0] : []) {
      const p = pts[i], len = p.moved ? Math.hypot(p.dx, p.dz) : 0;
      if (len < 1e-9) continue;
      const key = `${Math.round(p.x * 1e3)},${Math.round(p.z * 1e3)}`;
      (groups.get(key) || groups.set(key, []).get(key)).push({ p, ux: p.dx / len, uz: p.dz / len, hw: p.hw || len, sgn: 1 });
    }
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    let sx = 0, sz = 0, maxHw = 0, bad = false;
    const { ux: ax, uz: az } = g[0];
    for (let i = 0; i < g.length && !bad; i++) {
      const it = g[i];
      it.sgn = it.ux * ax + it.uz * az < 0 ? -1 : 1;
      for (let j = 0; j < i; j++) if (Math.abs(it.ux * g[j].ux + it.uz * g[j].uz) < cos70) bad = true;
      sx += it.ux * it.sgn; sz += it.uz * it.sgn;
      if (it.hw > maxHw) maxHw = it.hw;
    }
    const ml = Math.hypot(sx, sz);
    if (bad || ml < 1e-9) continue;
    const mx = sx / ml, mz = sz / ml;
    const minDot = g.reduce((d, it) => Math.min(d, (it.ux * mx + it.uz * mz) * it.sgn), 1);
    const miterHw = maxHw * Math.min(1.18, 1 / Math.max(minDot, 1e-6));
    for (const it of g) resolved.set(it.p, [mx * miterHw * it.sgn, mz * miterHw * it.sgn, miterHw]);
  }
  for (const r of roadData) for (const p of r.pts) if (p.moved) {
    const m = resolved.get(p), ddx = m ? m[0] - p.dx : 0, ddz = m ? m[1] - p.dz : 0;
    for (const f of factors) {
      addExact(p.x + p.dx * f, p.z + p.dz * f, p.y, p.dy, ddx * f, ddz * f);
      addExact(p.x - p.dx * f, p.z - p.dz * f, p.y, p.dy, 0 - ddx * f, 0 - ddz * f);
    }
  }
  for (const [p, m] of resolved) [p.dx, p.dz, p.hw] = m;
}

export function roadPasses(network, asphalt, viaduct, furniture) {
  const roads = Array.isArray(network) ? network : [];
  const exactMap = new Map(), movedSegs = [], roadData = [];

  const addExact = (x, z, y, dy, sx, sz) => {
    const fx = Math.fround(x), fz = Math.fround(z);
    const k = cellKey(Math.floor(fx * INV), Math.floor(fz * INV));
    let b = exactMap.get(k);
    if (!b) exactMap.set(k, (b = []));
    b.push({ x: fx, z: fz, y, dy, sx, sz });
  };

  for (let ri = 0; ri < roads.length; ri++) {
    const road = roads[ri], path = road?.path;
    if (!Array.isArray(path) || path.length < 2) continue;
    if (!path.some(p=>p.x>=X0 && p.x<=X1 && p.z>=Z0 && p.z<=Z1)) continue;
    const pts = path.map((p) => {
      const inBox = p.x >= X0 && p.x <= X1 && p.z >= Z0 && p.z <= Z1;
      const ty = inBox ? roadTarget(p.x, p.z) : null;
      const dy = ty != null && Number.isFinite(ty) ? ty - p.y : 0;
      const moved = Math.abs(dy) > 1e-5;
      const dx = p.dx || 0, dz = p.dz || 0, hw = Math.hypot(dx, dz) || (road.width ? road.width * 0.5 : 1);
      return { x: p.x, z: p.z, y: p.y, ny: p.y + dy, dy, dx, dz, hw, moved, g: p.ground ?? groundAt(p.x, p.z, p.y) };
    });
    roadData.push({ elevated: Boolean(road.elevated), pts });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (Math.max(a.x, b.x) < X0 - 8 || Math.min(a.x, b.x) > X1 + 8 || Math.max(a.z, b.z) < Z0 - 8 || Math.min(a.z, b.z) > Z1 + 8) continue;
      const seg = { ax: a.x, az: a.z, ay: a.y, bx: b.x, bz: b.z, by: b.y, hw: Math.max(a.hw, b.hw) };
      if (a.moved || b.moved) movedSegs.push(seg);
    }
  }

  joinEdges(roadData, addExact);
  const findExact = (x, z, y, yLo, yHi) => {
    const x0 = Math.floor((x - TOL) * INV), x1 = Math.floor((x + TOL) * INV);
    const z0 = Math.floor((z - TOL) * INV), z1 = Math.floor((z + TOL) * INV);
    let best = null, bestD = Infinity;
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const b = exactMap.get(cellKey(ix, iz));
      if (!b) continue;
      for (let i = 0; i < b.length; i++) {
        const e = b[i];
        if (Math.abs(x - e.x) <= TOL && Math.abs(z - e.z) <= TOL && y >= e.y - yLo && y <= e.y + yHi) {
          const d = Math.abs(y - e.y);
          if (d < bestD) { bestD = d; best = e; }
        }
      }
    }
    return best;
  };

  const nearMovedDeck = (x, z, y, yLo, yHi, pad) => {
    for (let i = 0; i < movedSegs.length; i++) {
      const s = movedSegs[i], r = s.hw + pad;
      if (x < Math.min(s.ax, s.bx) - r || x > Math.max(s.ax, s.bx) + r || z < Math.min(s.az, s.bz) - r || z > Math.max(s.az, s.bz) + r) continue;
      const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / l2)) : 0;
      const dx = x - (s.ax + t * vx), dz = z - (s.az + t * vz);
      if (dx * dx + dz * dz <= r * r) {
        const dy = s.ay + t * (s.by - s.ay);
        if (y >= dy - yLo && y <= dy + yHi) return true;
      }
    }
    return false;
  };

  const buildPatch = (target, mode) => {
    const attr = target?.geometry?.attributes?.position, arr = attr?.array;
    if (!arr) return null;
    const idxList = [], origList = [], nextList = [];
    for (let i = 0; i < arr.length; i += 3) {
      const x = arr[i], y = arr[i + 1], z = arr[i + 2];
      if (x < X0 || x > X1 || z < Z0 || z > Z1 || y < Y0 || y > Y1) continue;
      const edge = mode === 2 ? null : findExact(x, z, y, mode === 1 ? 5 : 2.5, mode === 1 ? 3 : 2.5);
      let dy = edge?.dy ?? null;
      if (dy === null) {
        if (mode === 1) continue;
        if (nearMovedDeck(x, z, y, mode ? 1.2 : 1.5, mode ? 9 : 1.5, mode ? 6 : 3.5)) {
          const lift = deckLift(x, z);
          if (lift > 1e-5 && Number.isFinite(lift)) dy = lift;
        }
      }
      if (dy != null && Math.abs(dy) > 1e-5) {
        if (edge?.sx) { idxList.push(i); origList.push(x); nextList.push(x + edge.sx); }
        idxList.push(i + 1); origList.push(y); nextList.push(y + dy);
        if (edge?.sz) { idxList.push(i + 2); origList.push(z); nextList.push(z + edge.sz); }
      }
    }
    if (!idxList.length) return null;
    const ranges = [];
    for (let k = 0; k < idxList.length; k++) {
      const yIdx = idxList[k], n = ranges.length;
      if (!n || yIdx - (ranges[n - 2] + ranges[n - 1]) > 48) ranges.push(yIdx, 1);
      else ranges[n - 1] = yIdx - ranges[n - 2] + 1;
    }
    return { attr, idx: Uint32Array.from(idxList), orig: Float32Array.from(origList), next: Float32Array.from(nextList), ranges: Uint32Array.from(ranges) };
  };

  const patches = [buildPatch(asphalt, 0), buildPatch(viaduct, 1), buildPatch(furniture, 2)].filter(Boolean);
  const pos = [], col = [];

  const pushQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, c, ox, oy, oz) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const dot = (uy * vz - uz * vy) * ox + (uz * vx - ux * vz) * oy + (ux * vy - uy * vx) * oz;
    if (dot >= 0) pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
    else pos.push(ax, ay, az, cx, cy, cz, bx, by, bz, ax, ay, az, dx, dy, dz, cx, cy, cz);
    for (let i = 0; i < 6; i++) col.push(c[0], c[1], c[2]);
  };

  const pushRail = (ax, ay, az, bx, by, bz, n0x, n0z, n1x, n1z, rx, ry) => {
    const a0x = ax + n0x * rx, a0z = az + n0z * rx, b0x = bx + n1x * rx, b0z = bz + n1z * rx;
    const a1x = ax - n0x * rx, a1z = az - n0z * rx, b1x = bx - n1x * rx, b1z = bz - n1z * rx;
    pushQuad(a0x, ay + ry, a0z, b0x, by + ry, b0z, b1x, by + ry, b1z, a1x, ay + ry, a1z, C_RAIL_T, 0, 1, 0);
    pushQuad(a0x, ay + ry, a0z, b0x, by + ry, b0z, bx, by - ry, bz, ax, ay - ry, az, C_RAIL_S, n0x + n1x, -0.8, n0z + n1z);
    pushQuad(a1x, ay + ry, a1z, b1x, by + ry, b1z, bx, by - ry, bz, ax, ay - ry, az, C_RAIL_S, -(n0x + n1x), -0.8, -(n0z + n1z));
  };

  const pushPost = (x, z, y0, y1, nx, nz) => {
    const tx = -nz, tz = nx, r = 0.010;
    const p0x = x + (nx + tx) * r, p0z = z + (nz + tz) * r, p1x = x + (nx - tx) * r, p1z = z + (nz - tz) * r;
    const p2x = x + (-nx - tx) * r, p2z = z + (-nz - tz) * r, p3x = x + (-nx + tx) * r, p3z = z + (-nz + tz) * r;
    pushQuad(p0x, y0, p0z, p1x, y0, p1z, p1x, y1, p1z, p0x, y1, p0z, C_RAIL_T, nx, 0, nz);
    pushQuad(p1x, y0, p1z, p2x, y0, p2z, p2x, y1, p2z, p1x, y1, p1z, C_RAIL_S, -tx, 0, -tz);
    pushQuad(p2x, y0, p2z, p3x, y0, p3z, p3x, y1, p3z, p2x, y1, p2z, C_RAIL_S, -nx, 0, -nz);
    pushQuad(p3x, y0, p3z, p0x, y0, p0z, p0x, y1, p0z, p3x, y1, p3z, C_RAIL_T, tx, 0, tz);
  };

  const pushAbutment = (p, tx, tz) => {
    const yT = p.ny - FASCIA, h = Math.max(0.25, p.ny - p.g), lt = 0.26, lb = 0.52;
    const fS = 1 + Math.min(0.42, h * 0.25) / p.hw, ux = p.dx / p.hw, uz = p.dz / p.hw;
    const mk = (st, sw, l, sc) => [p.x + st * tx * l + sw * p.dx * sc, p.z + st * tz * l + sw * p.dz * sc];
    const tC = [mk(1, 1, lt, 1), mk(1, -1, lt, 1), mk(-1, -1, lt, 1), mk(-1, 1, lt, 1)];
    const bC = [mk(1, 1, lb, fS), mk(1, -1, lb, fS), mk(-1, -1, lb, fS), mk(-1, 1, lb, fS)];
    if (railDist(p.x, p.z) < RAIL_CLR || bC.some(([bx, bz]) => railDist(bx, bz) < RAIL_CLR)) return false;
    const bY = bC.map(([bx, bz]) => Math.min(yT - 0.12, groundAt(bx, bz, p.g) - 0.24));
    const ns = [[tx, tz, C_ABUT], [-ux, -uz, C_ABUT_S], [-tx, -tz, C_ABUT_S], [ux, uz, C_ABUT]];
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) & 3;
      pushQuad(tC[k][0], yT, tC[k][1], tC[n][0], yT, tC[n][1], bC[n][0], bY[n], bC[n][1], bC[k][0], bY[k], bC[k][1], ns[k][2], ns[k][0], 0.2, ns[k][1]);
    }
    return true;
  };

  for (const { elevated, pts } of roadData) {
    let i = 0;
    while (i < pts.length - 1) {
      if (!pts[i].moved && !pts[i + 1].moved) { i++; continue; }
      const rStart = i;
      let runLen = 0;
      while (i < pts.length - 1 && (pts[i].moved || pts[i + 1].moved)) {
        runLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
        i++;
      }
      const rEnd = i - 1;
      let accS = 0, lastSupS = -1e9;
      for (let j = rStart; j <= rEnd; j++) {
        const a = pts[j], b = pts[j + 1], segL = Math.hypot(b.x - a.x, b.z - a.z);
        if (segL < 1e-4) continue;
        const tx = (b.x - a.x) / segL, tz = (b.z - a.z) / segL;
        const rA = a.ny - a.g, rB = b.ny - b.g, rMid = 0.5 * (rA + rB);
        const hEdge = [];
        for (let si = 0; si < 2; si++) {
          const s = si ? 1 : -1;
          const aEx = a.x + s * a.dx, aEz = a.z + s * a.dz, bEx = b.x + s * b.dx, bEz = b.z + s * b.dz;
          const nAx = s * a.dx / a.hw, nAz = s * a.dz / a.hw, nBx = s * b.dx / b.hw, nBz = s * b.dz / b.hw;
          if (!elevated) {
            const aoX = aEx + nAx * 0.045, aoZ = aEz + nAz * 0.045, boX = bEx + nBx * 0.045, boZ = bEz + nBz * 0.045;
            const aiX = aEx - nAx * 0.08, aiZ = aEz - nAz * 0.08, biX = bEx - nBx * 0.08, biZ = bEz - nBz * 0.08;
            const ahX = aEx - nAx * 0.24, ahZ = aEz - nAz * 0.24, bhX = bEx - nBx * 0.24, bhZ = bEz - nBz * 0.24;
            hEdge.push([ahX, ahZ, bhX, bhZ]);
            pushQuad(aiX, a.ny + 0.055, aiZ, biX, b.ny + 0.055, biZ, boX, b.ny + 0.055, boZ, aoX, a.ny + 0.055, aoZ, C_CAP, 0, 1, 0);
            pushQuad(aiX, a.ny, aiZ, biX, b.ny, biZ, biX, b.ny + 0.055, biZ, aiX, a.ny + 0.055, aiZ, C_FASCIA, -(nAx + nBx), 0, -(nAz + nBz));
            pushQuad(aoX, a.ny + 0.055, aoZ, boX, b.ny + 0.055, boZ, boX, b.ny - 0.015, boZ, aoX, a.ny - 0.015, aoZ, C_CAP, nAx + nBx, 0, nAz + nBz);
            pushQuad(aoX, a.ny - 0.015, aoZ, boX, b.ny - 0.015, boZ, bEx, b.ny - 0.015, bEz, aEx, a.ny - 0.015, aEz, C_JOIN, 0, -1, 0);
            pushQuad(aEx, a.ny - 0.015, aEz, bEx, b.ny - 0.015, bEz, bEx, b.ny - FASCIA, bEz, aEx, a.ny - FASCIA, aEz, C_FASCIA, nAx + nBx, 0, nAz + nBz);
            pushQuad(aEx, a.ny - FASCIA, aEz, bEx, b.ny - FASCIA, bEz, bhX, b.ny - FASCIA - 0.06, bhZ, ahX, a.ny - FASCIA - 0.06, ahZ, C_JOIN, 0.3 * (nAx + nBx), -1, 0.3 * (nAz + nBz));
            if (rMid < 0.92 && Math.max(rA, rB) > 0.03) {
              const gA = groundAt(aEx, aEz, a.g), gB = groundAt(bEx, bEz, b.g);
              const fA = Math.min(0.45, Math.max(0.12, (a.ny - gA) * 0.32)), fB = Math.min(0.45, Math.max(0.12, (b.ny - gB) * 0.32));
              const faX = aEx + nAx * fA, faZ = aEz + nAz * fA, fbX = bEx + nBx * fB, fbZ = bEz + nBz * fB;
              if (railDist(faX, faZ) >= RAIL_CLR && railDist(fbX, fbZ) >= RAIL_CLR && railDist(0.5 * (faX + fbX), 0.5 * (faZ + fbZ)) >= RAIL_CLR) {
                pushQuad(aEx, a.ny - FASCIA, aEz, bEx, b.ny - FASCIA, bEz, fbX, Math.min(b.ny - FASCIA - 0.05, gB - 0.22), fbZ, faX, Math.min(a.ny - FASCIA - 0.05, gA - 0.22), faZ, C_ABUT, nAx + nBx, 0.25, nAz + nBz);
              }
            }
          }
          const rxA = aEx - nAx * 0.04, rzA = aEz - nAz * 0.04, rxB = bEx - nBx * 0.04, rzB = bEz - nBz * 0.04;

          pushRail(rxA, a.ny + .214, rzA, rxB, b.ny + .214, rzB, nAx, nAz, nBx, nBz, .012, .009);
          pushRail(rxA, a.ny + .119, rzA, rxB, b.ny + .119, rzB, nAx, nAz, nBx, nBz, .009, .007);
          const nP = Math.max(1, Math.round(segL / .65));
          for (let pi = j === rStart ? 0 : 1; pi <= nP; pi++) {
            const u = pi / nP, y = a.ny + (b.ny - a.ny) * u;
            pushPost(rxA + (rxB - rxA) * u, rzA + (rzB - rzA) * u, y, y + .214, nAx + (nBx - nAx) * u, nAz + (nBz - nAz) * u);
          }
        }
        if (!elevated) {
          pushQuad(hEdge[0][0], a.ny - FASCIA - 0.06, hEdge[0][1], hEdge[0][2], b.ny - FASCIA - 0.06, hEdge[0][3], hEdge[1][2], b.ny - FASCIA - 0.06, hEdge[1][3], hEdge[1][0], a.ny - FASCIA - 0.06, hEdge[1][1], C_SOFFIT, 0, -1, 0);
          if (rMid < 0.92) lastSupS = accS + segL;
          else if (runLen > 6 && (accS - lastSupS >= 6 || j === rStart || (j > rStart && (pts[j - 1].ny - pts[j - 1].g) < 0.92))) {
            if (pushAbutment(a, tx, tz)) lastSupS = accS;
          }
          if (j === rEnd && rB >= 0.92 && runLen > 6) pushAbutment(b, tx, tz);
        }
        accS += segL;
      }
    }
  }

  gardenParapets(roads, (a,b,c,d,color) => {
    pos.push(...a,...b,...c,...a,...c,...d);
    for (let i = 0; i < 6; i++) col.push(...color);
  });
  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geom.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  let breachField = asphalt?.parent?.userData?.breachField
    ?? viaduct?.parent?.userData?.breachField
    ?? furniture?.parent?.userData?.breachField;
  if (!breachField) {
    let root = asphalt ?? viaduct ?? furniture;
    while (root?.parent) root = root.parent;
    breachField = root?.userData?.breachField;
  }
  breachField?.patch(mat,undefined,false,true);
  const mesh = new T.Mesh(geom, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.name = 'Magazine Gap and MacDonnell Road crossings';
  mesh.userData.noReflection = true;

  let state = false;
  const switchTo = (active) => {
    const on = Boolean(active);
    if (on === state) return;
    state = on;
    mesh.visible = on;
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i], arr = p.attr.array, src = on ? p.next : p.orig, idx = p.idx;
      for (let k = 0; k < idx.length; k++) arr[idx[k]] = src[k];
      if (p.attr.clearUpdateRanges) {
        p.attr.clearUpdateRanges();
        for (let k = 0; k < p.ranges.length; k += 2) p.attr.addUpdateRange(p.ranges[k], p.ranges[k + 1]);
      }
      p.attr.needsUpdate = true;
    }
  };
  return { switchTo, mesh };
}
