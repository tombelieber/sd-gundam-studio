import * as T from 'three';
import { railPose, tramLengths } from './tram-motion.mjs';
import { passingEnds } from './tram-tracks.mjs';
import { peakGrade } from './peak-grade.mjs';

const STATIONS = [3.43, 37.18, 157.62, 209.09, 246.57, 259.03];

const rgb = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};

const nearSt = (s) => STATIONS.some((st) => Math.abs(s - st) <= 5);

const pt = (p, lr, lt, ly) => [
  p.x + p.rx * lr + p.tx * lt,
  p.y + p.ty * lt + ly,
  p.z + p.rz * lr + p.tz * lt,
];

function createBuilder() {
  const pos = [], col = [], idx = [];
  const quad = (a, b, c, d, ca, cb = ca) => {
    const i = pos.length / 3;
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    col.push(ca[0], ca[1], ca[2], ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cb[0], cb[1], cb[2]);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const box = (p, r0, r1, t0, t1, y0, y1, cTop, cSide, cDark = cSide) => {
    quad(pt(p, r0, t0, y1), pt(p, r1, t0, y1), pt(p, r1, t1, y1), pt(p, r0, t1, y1), cTop);
    quad(pt(p, r1, t0, y0), pt(p, r1, t1, y0), pt(p, r1, t1, y1), pt(p, r1, t0, y1), cDark, cSide);
    quad(pt(p, r0, t1, y0), pt(p, r0, t0, y0), pt(p, r0, t0, y1), pt(p, r0, t1, y1), cDark, cSide);
    quad(pt(p, r1, t1, y0), pt(p, r0, t1, y0), pt(p, r0, t1, y1), pt(p, r1, t1, y1), cDark, cSide);
    quad(pt(p, r0, t0, y0), pt(p, r1, t0, y0), pt(p, r1, t0, y1), pt(p, r0, t0, y1), cDark, cSide);
  };
  return { pos, col, idx, quad, box };
}

const isGuarded = (s, p) => {
  if (s < 9 || nearSt(s) || (s > 239.32 && s < 243.08)) return false;
  const elev = p.y - peakGrade(p.x, p.z);
  return elev > 0.52 || (s <= 32.18 && elev > -0.05);
};

const addPost = (B, p, side, C) => {
  const l = side * 0.364, hw = 0.006, y0 = -0.008, y1 = 0.2;
  B.quad(pt(p, l, -hw, y0), pt(p, l, hw, y0), pt(p, l, hw, y1), pt(p, l, -hw, y1), C.postDark, C.post);
  B.quad(pt(p, l - hw, 0, y0), pt(p, l + hw, 0, y0), pt(p, l + hw, 0, y1), pt(p, l - hw, 0, y1), C.postDark, C.post);
  B.quad(pt(p, l - 0.008, -0.008, y1), pt(p, l + 0.008, -0.008, y1), pt(p, l + 0.008, 0.008, y1), pt(p, l - 0.008, 0.008, y1), C.cap);
  const f = side * 0.32;
  B.quad(pt(p, f, 0, -0.048), pt(p, l, 0, -0.016), pt(p, l, 0, -0.004), pt(p, f, 0, -0.036), C.postDark, C.post);
};

const addRailSpan = (B, p0, p1, side, C) => {
  const l = side * 0.364, q0 = side > 0 ? p0 : p1, q1 = side > 0 ? p1 : p0;
  B.quad(pt(q0, l, 0, 0.079), pt(q1, l, 0, 0.079), pt(q1, l, 0, 0.091), pt(q0, l, 0, 0.091), C.railDark, C.rail);
  B.quad(pt(q0, l, 0, 0.182), pt(q1, l, 0, 0.182), pt(q1, l, 0, 0.194), pt(q0, l, 0, 0.194), C.rail, C.railHi);
  B.quad(pt(p0, l - 0.005, 0, 0.194), pt(p0, l + 0.005, 0, 0.194), pt(p1, l + 0.005, 0, 0.194), pt(p1, l - 0.005, 0, 0.194), C.spec);
};

const addGuardRun = (B, lane, side, s0, s1, C) => {
  const n = Math.max(1, Math.round((s1 - s0) / 0.96));
  const ds = (s1 - s0) / n;
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const s = s0 + i * ds, p = {};
    railPose(lane, s, p);
    if (!isGuarded(s, p)) { prev = null; continue; }
    if (!prev) {
      if (i === n) continue;
      const np = {};
      railPose(lane, s + ds, np);
      if (!isGuarded(s + ds, np)) continue;
      addPost(B, p, side, C);
    } else {
      addRailSpan(B, prev, p, side, C);
      addPost(B, p, side, C);
    }
    prev = p;
  }
};

const addCableGuide = (B, p, C) => {
  B.quad(pt(p, -0.084, -0.024, -0.016), pt(p, 0.084, -0.024, -0.016), pt(p, 0.084, 0.024, -0.016), pt(p, -0.084, 0.024, -0.016), C.postDark);
  for (const s of [-1, 1]) {
    B.quad(pt(p, s * 0.082, -0.022, -0.018), pt(p, s * 0.082, 0.022, -0.018), pt(p, s * 0.082, 0.022, 0.02), pt(p, s * 0.082, -0.022, 0.02), C.postDark, C.post);
  }
  B.box(p, -0.068, -0.022, -0.036, 0.036, -0.012, 0.032, C.turqHi, C.turq, C.turqDark);
  B.box(p, 0.022, 0.068, -0.036, 0.036, -0.012, 0.032, C.turqHi, C.turq, C.turqDark);
};

const addTrackside = (B, len0, p00, p01, out0, out1, C) => {
  const p = {};
  for (let s = 14, k = 0; s < len0 - 12; s += 17.5, k++) {
    if (nearSt(s)) continue;
    railPose(0, s, p);
    const elev = p.y - peakGrade(p.x, p.z);
    if (elev > 0.45 || elev < -0.55) continue;
    const side = s >= p00 && s <= p01 ? out0 : (k & 1 ? out0 : out1);
    const lat = side * 0.49;
    const gy = Math.min(p.y - 0.03, peakGrade(p.x + p.rx * lat, p.z + p.rz * lat) - 0.02) - p.y;
    if (gy < -0.65) continue;
    if ((k & 1) === 0) {
      B.box(p, lat - 0.052, lat + 0.052, -0.042, 0.042, 0.04, 0.24, C.rustHi, C.rust, C.rustDark);
      for (const dt of [-0.028, 0.028]) {
        B.quad(pt(p, lat - 0.036, dt, gy), pt(p, lat + 0.036, dt, gy), pt(p, lat + 0.036, dt, 0.045), pt(p, lat - 0.036, dt, 0.045), C.rustDark);
      }
    } else {
      B.quad(pt(p, lat, -0.009, gy), pt(p, lat, 0.009, gy), pt(p, lat, 0.009, 0.26), pt(p, lat, -0.009, 0.26), C.rustDark, C.rust);
      B.quad(pt(p, lat - 0.009, 0, gy), pt(p, lat + 0.009, 0, gy), pt(p, lat + 0.009, 0, 0.26), pt(p, lat - 0.009, 0, 0.26), C.rustDark, C.rust);
      B.quad(pt(p, lat + 0.028, 0.011, 0.2), pt(p, lat - 0.028, 0.011, 0.2), pt(p, lat - 0.028, 0.011, 0.255), pt(p, lat + 0.028, 0.011, 0.255), C.rust, C.marker);
    }
  }
};

export function tramHardware() {
  const C = {
    postDark: rgb(0x3a4149), post: rgb(0x525b65), cap: rgb(0x94a0ae),
    railDark: rgb(0x434b54), rail: rgb(0x59636e), railHi: rgb(0x6c7784), spec: rgb(0x8e9aa8),
    turqDark: rgb(0x217a76), turq: rgb(0x2fa8a2), turqHi: rgb(0x5ed0c9),
    rustDark: rgb(0x4a3127), rust: rgb(0x6b4434), rustHi: rgb(0x885a46), marker: rgb(0xa3744e),
  };
  const B = createBuilder();
  const [[p00, p01], [p10, p11]] = passingEnds;
  const len0 = tramLengths[0];
  const pA = {}, pB = {}, sMid = Math.min(100, (p00 + p01) * 0.5);
  railPose(0, sMid, pA);
  railPose(1, sMid, pB);
  const out0 = (pB.x - pA.x) * pA.rx + (pB.z - pA.z) * pA.rz >= 0 ? -1 : 1;
  const out1 = -out0;
  addGuardRun(B, 0, out0, 9, len0, C);
  addGuardRun(B, 0, out1, 9, p00, C);
  addGuardRun(B, 0, out1, p01, len0, C);
  addGuardRun(B, 1, out1, p10, p11, C);
  for (let s = 10.2; s < len0 - 4; s += 3.9) { if (!nearSt(s)) { railPose(0, s, pA); addCableGuide(B, pA, C); } }
  for (let s = p10 + 2.6; s <= p11 - 2.6; s += 3.9) { if (!nearSt(s)) { railPose(1, s, pA); addCableGuide(B, pA, C); } }
  addTrackside(B, len0, p00, p01, out0, out1, C);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(B.col, 3));
  geo.setIndex(B.idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const mesh = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
  mesh.name = 'Cable rollers and steel safety rails';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.noReflection = true;
  return mesh;
}
