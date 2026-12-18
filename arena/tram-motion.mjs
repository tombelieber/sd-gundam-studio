import { tramTracks, passingEnds } from './tram-tracks.mjs';

const SUB = 5;
const DT = 1 / SUB;
const G0 = 0.5 - 0.5 / Math.sqrt(3);
const G1 = 0.5 + 0.5 / Math.sqrt(3);
const END_INSET = 3.43;
const RAMP = 11;
const MAX_SPEED = 1.2;
const UNIT_OFFSET = 1.65;
const BOGIE_HALF = 1.11;
const DOOR_DELAY = 2;
const DOOR_RAMP = 3;

export const journey = 360;
export const layover = 35;
export const period = 2 * (journey + layover);

// Quintic smoothstep, its derivative, and analytical integral on [0, 1].
const smooth5 = (x) => x * x * x * (x * (x * 6 - 15) + 10);
const dsmooth5 = (x) => 30 * x * x * (1 - x) * (1 - x);
const ismooth5 = (x) => x * x * x * x * (x * (x - 3) + 2.5);

// Populate unit tangent, horizontal right (T x +Y), and Three.js YXZ yaw/pitch (+Z nose, +pitch down).
function writeFrame(dx, dy, dz, fx, fy, fz, out) {
  const len = Math.hypot(dx, dy, dz);
  const tx = len > 1e-12 ? dx / len : fx;
  const ty = len > 1e-12 ? dy / len : fy;
  const tz = len > 1e-12 ? dz / len : fz;
  const h = Math.hypot(tx, tz);
  out.tx = tx;
  out.ty = ty;
  out.tz = tz;
  out.rx = h > 1e-12 ? -tz / h : -1;
  out.rz = h > 1e-12 ? tx / h : 0;
  out.yaw = Math.atan2(tx, tz);
  out.pitch = Math.atan2(-ty, h);
  return out;
}

function buildLane(pts, laneIndex) {
  if (!Array.isArray(pts) || pts.length < 2) {
    throw new TypeError(`tramTracks[${laneIndex}] must have at least 2 points`);
  }
  const n = pts.length;
  const spans = n - 1;
  const p = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const pt = pts[i];
    if (!Array.isArray(pt) || pt.length < 3 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1]) || !Number.isFinite(pt[2])) {
      throw new TypeError(`Malformed vertex at tramTracks[${laneIndex}][${i}]`);
    }
    p[i * 3] = pt[0];
    p[i * 3 + 1] = pt[1];
    p[i * 3 + 2] = pt[2];
  }
  const h = new Float64Array(spans);
  const sec = new Float64Array(spans * 3);
  for (let i = 0; i < spans; i++) {
    const a = i * 3;
    const b = a + 3;
    const dx = p[b] - p[a];
    const dy = p[b + 1] - p[a + 1];
    const dz = p[b + 2] - p[a + 2];
    const chord = Math.hypot(dx, dy, dz);
    if (!(chord > 1e-9)) throw new RangeError(`Zero-length span at tramTracks[${laneIndex}][${i}]`);
    h[i] = chord;
    sec[a] = dx / chord;
    sec[a + 1] = dy / chord;
    sec[a + 2] = dz / chord;
  }
  // Normalized centered tangents with Fritsch-Carlson monotone slope clamping.
  const m = new Float64Array(n * 3);
  for (let c = 0; c < 3; c++) {
    m[c] = sec[c];
    m[(n - 1) * 3 + c] = sec[(spans - 1) * 3 + c];
  }
  for (let i = 1; i < spans; i++) {
    const prev = (i - 1) * 3;
    const next = (i + 1) * 3;
    const dx = p[next] - p[prev];
    const dy = p[next + 1] - p[prev + 1];
    const dz = p[next + 2] - p[prev + 2];
    const len = Math.hypot(dx, dy, dz);
    const k = i * 3;
    if (len > 1e-12) {
      m[k] = dx / len;
      m[k + 1] = dy / len;
      m[k + 2] = dz / len;
    } else {
      m[k] = sec[k];
      m[k + 1] = sec[k + 1];
      m[k + 2] = sec[k + 2];
    }
  }
  for (let c = 0; c < 3; c++) {
    for (let i = 1; i < spans; i++) {
      if (sec[(i - 1) * 3 + c] * sec[i * 3 + c] <= 0) m[i * 3 + c] = 0;
    }
    for (let i = 0; i < spans; i++) {
      const k0 = i * 3 + c;
      const k1 = k0 + 3;
      const dc = sec[k0];
      if (dc === 0) {
        m[k0] = 0;
        m[k1] = 0;
        continue;
      }
      let a = m[k0] / dc;
      let b = m[k1] / dc;
      if (a < 0) { m[k0] = 0; a = 0; }
      if (b < 0) { m[k1] = 0; b = 0; }
      const r2 = a * a + b * b;
      if (r2 > 9) {
        const scale = 3 / Math.sqrt(r2);
        m[k0] *= scale;
        m[k1] *= scale;
      }
    }
  }
  // Precompute cumulative arc lengths over 5 Gauss-Legendre sub-intervals per span.
  const totalSub = spans * SUB;
  const cumArc = new Float64Array(totalSub + 1);
  const speedAt = (i, t) => {
    const k0 = i * 3;
    const k1 = k0 + 3;
    const t2 = t * t;
    const ds = 6 * (t - t2);
    const dm0 = 3 * t2 - 4 * t + 1;
    const dm1 = 3 * t2 - 2 * t;
    const dx = ds * sec[k0] + dm0 * m[k0] + dm1 * m[k1];
    const dy = ds * sec[k0 + 1] + dm0 * m[k0 + 1] + dm1 * m[k1 + 1];
    const dz = ds * sec[k0 + 2] + dm0 * m[k0 + 2] + dm1 * m[k1 + 2];
    return Math.hypot(dx, dy, dz);
  };
  let acc = 0;
  for (let i = 0; i < spans; i++) {
    const halfStep = 0.5 * h[i] * DT;
    for (let j = 0; j < SUB; j++) {
      const t0 = j * DT;
      acc += halfStep * (speedAt(i, t0 + G0 * DT) + speedAt(i, t0 + G1 * DT));
      cumArc[i * SUB + j + 1] = acc;
    }
  }
  return { p, h, m, sec, cumArc, totalSub, length: acc };
}

if (!Array.isArray(tramTracks) || tramTracks.length !== 2) {
  throw new TypeError('tramTracks must be an array of two track arrays');
}
const lanes = [buildLane(tramTracks[0], 0), buildLane(tramTracks[1], 1)];
export const tramLengths = Object.freeze([lanes[0].length, lanes[1].length]);

const stroke = Math.min(1278 / 5, Math.min(...tramLengths) - 2 * END_INSET);
if (!(stroke > 0)) throw new RangeError('Tracks are too short for 3.43u platform insets');
const cruiseSpeed = stroke / (journey - RAMP);
if (cruiseSpeed > MAX_SPEED) throw new RangeError(`Cruise speed ${cruiseSpeed} exceeds ${MAX_SPEED}u/s`);
const sMin = [END_INSET, END_INSET];
const sMax = [END_INSET + stroke, END_INSET + stroke];
const halfPeriod = journey + layover;

export function railPose(lane, s, out = {}) {
  if (lane !== 0 && lane !== 1) throw new RangeError('lane must be 0 or 1');
  if (!Number.isFinite(s)) throw new RangeError('s must be finite');
  const L = lanes[lane];
  const cs = s <= 0 ? 0 : s >= L.length ? L.length : s;
  const cum = L.cumArc;
  let lo = 0;
  let hi = L.totalSub - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= cs) lo = mid;
    else hi = mid - 1;
  }
  const span = (lo / SUB) | 0;
  const sub = lo - span * SUB;
  const seg = cum[lo + 1] - cum[lo];
  const t = (sub + (seg > 0 ? (cs - cum[lo]) / seg : 0)) * DT;
  const t2 = t * t;
  const t3 = t2 * t;
  const chord = L.h[span];
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = (t3 - 2 * t2 + t) * chord;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = (t3 - t2) * chord;
  const ds = 6 * (t - t2);
  const dm0 = 3 * t2 - 4 * t + 1;
  const dm1 = 3 * t2 - 2 * t;
  const k0 = span * 3;
  const k1 = k0 + 3;
  const { p, m, sec } = L;
  out.x = h00 * p[k0] + h10 * m[k0] + h01 * p[k1] + h11 * m[k1];
  out.y = h00 * p[k0 + 1] + h10 * m[k0 + 1] + h01 * p[k1 + 1] + h11 * m[k1 + 1];
  out.z = h00 * p[k0 + 2] + h10 * m[k0 + 2] + h01 * p[k1 + 2] + h11 * m[k1 + 2];
  const dx = ds * sec[k0] + dm0 * m[k0] + dm1 * m[k1];
  const dy = ds * sec[k0 + 1] + dm0 * m[k0 + 1] + dm1 * m[k1 + 1];
  const dz = ds * sec[k0 + 2] + dm0 * m[k0 + 2] + dm1 * m[k1 + 2];
  writeFrame(dx, dy, dz, sec[k0], sec[k0 + 1], sec[k0 + 2], out);
  out.s = cs;
  return out;
}


// Both platforms stay aligned: drift is 0 before the loop (h(0)=0) and constant
// delta after it (h(1)=1), absorbing the extra loop length so shared pre/post tracks match.
function beltArc(lane, s, v, a, out) {
  if (lane === 0) {
    out.s = s + 0;
    out.speed = v + 0;
    out.acceleration = a + 0;
    return out;
  }
  const r = passingEnds[0], p = passingEnds[lane];
  const s0 = r[0], e0 = r[1], span = e0 - s0;
  const delta = (p[1] - p[0]) - span;
  let pos = s, dp = 1, ddp = 0;
  if (s >= e0) {
    pos = s + delta;
  } else if (s > s0) {
    const u = (s - s0) / span, m = 1 - u, u2 = u * u;
    pos = s + delta * u2 * u * (u * (6 * u - 15) + 10);
    dp = 1 + (delta / span) * 30 * u2 * m * m;
    ddp = (delta / (span * span)) * 60 * u * m * (1 - 2 * u);
  }
  out.s = pos + 0;
  out.speed = dp * v + 0;
  out.acceleration = dp * a + ddp * v * v + 0;
  return out;
}

export function tramMotion(t, lane, out = {}) {
  if (lane !== 0 && lane !== 1) throw new RangeError('lane must be 0 or 1');
  if (!Number.isFinite(t)) throw new RangeError('t must be finite');
  const tau = ((t % period) + period) % period;
  const leg = tau < halfPeriod ? 0 : 1;
  const u = leg === 0 ? tau : tau - halfPeriod;
  const dir = (lane === 0 ? 1 : -1) * (leg === 0 ? 1 : -1);
  let dist = stroke;
  let speedMag = 0;
  let accelMag = 0;
  let doors = 0;
  const dwell = u >= journey;
  if (!dwell) {
    if (u < RAMP) {
      const x = u / RAMP;
      dist = cruiseSpeed * RAMP * ismooth5(x);
      speedMag = cruiseSpeed * smooth5(x);
      accelMag = (cruiseSpeed / RAMP) * dsmooth5(x);
    } else if (u <= journey - RAMP) {
      dist = cruiseSpeed * (u - 0.5 * RAMP);
      speedMag = cruiseSpeed;
    } else {
      const w = (journey - u) / RAMP;
      dist = stroke - cruiseSpeed * RAMP * ismooth5(w);
      speedMag = cruiseSpeed * smooth5(w);
      accelMag = -(cruiseSpeed / RAMP) * dsmooth5(w);
    }
  } else {
    const d = u - journey;
    if (d > DOOR_DELAY && d < layover - DOOR_DELAY) {
      if (d < DOOR_DELAY + DOOR_RAMP) doors = smooth5((d - DOOR_DELAY) / DOOR_RAMP);
      else if (d > layover - DOOR_DELAY - DOOR_RAMP) doors = smooth5((layover - DOOR_DELAY - d) / DOOR_RAMP);
      else doors = 1;
    }
  }
  beltArc(lane, dir > 0 ? sMin[lane] + dist : sMax[lane] - dist, dir * speedMag, dir * accelMag, out);
  railPose(lane, out.s, out);
  out.direction = dir;
  out.doors = doors;
  out.dwell = dwell;
  return out;
}

export function tramBody(lane, s, index, out = {}) {
  if (lane !== 0 && lane !== 1) throw new RangeError('lane must be 0 or 1');
  if (index !== 0 && index !== 1) throw new RangeError('index must be 0 or 1');
  if (!Number.isFinite(s)) throw new RangeError('s must be finite');
  const len = lanes[lane].length;
  const centerS = s + (index === 0 ? -UNIT_OFFSET : UNIT_OFFSET);
  // Reuse caller out as scratch to keep sampling stateless and allocation-free.
  railPose(lane, centerS - BOGIE_HALF, out);
  const ax = out.x, ay = out.y, az = out.z;
  railPose(lane, centerS + BOGIE_HALF, out);
  const bx = out.x, by = out.y, bz = out.z;
  out.x = 0.5 * (ax + bx);
  out.y = 0.5 * (ay + by);
  out.z = 0.5 * (az + bz);
  writeFrame(bx - ax, by - ay, bz - az, out.tx, out.ty, out.tz, out);
  out.s = centerS <= 0 ? 0 : centerS >= len ? len : centerS;
  return out;
}
