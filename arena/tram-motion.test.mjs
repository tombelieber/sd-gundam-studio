import test from 'node:test';
import assert from 'node:assert/strict';
import { tramMotion, tramBody, tramLengths, railPose, journey, layover, period } from './tram-motion.mjs';
import { passingEnds } from './tram-tracks.mjs';

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const fields = ['x', 'y', 'z', 'tx', 'ty', 'tz', 'rx', 'rz', 'yaw', 'pitch', 's', 'speed', 'acceleration', 'doors'];
const corner = (p, fl, fr) => {
  const cp = Math.cos(p.pitch), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  return { x: p.x + fl * cp * sy + fr * cy, y: p.y - fl * Math.sin(p.pitch), z: p.z + fl * cp * cy - fr * sy };
};
const assertPose = (p) => {
  assert.ok(Math.abs(Math.hypot(p.tx, p.ty, p.tz) - 1) < 1e-4 && angDiff(p.yaw, Math.atan2(p.tx, p.tz)) < 1e-4);
  assert.ok(Math.abs(p.pitch - Math.atan2(-p.ty, Math.hypot(p.tx, p.tz))) < 1e-4 && p.pitch >= -1e-4 && p.pitch <= 0.5);
  if (p.rx !== undefined) assert.ok(Math.abs(Math.hypot(p.rx, p.rz) - 1) < 1e-4 && Math.abs(p.rx * p.tx + p.rz * p.tz) < 1e-4);
};
const loopBounds = (lane) => {
  const e = Array.isArray(passingEnds[lane]) ? passingEnds[lane] : passingEnds;
  const [a, b] = Array.isArray(e) ? e : [e.start ?? e.min, e.end ?? e.max];
  return typeof a === 'number' ? ['s', Math.min(a, b), Math.max(a, b)] : a.s != null ? ['s', Math.min(a.s, b.s), Math.max(a.s, b.s)] : ['y', Math.min(a.y, b.y), Math.max(a.y, b.y)];
};

test('constants, strokes, termini centers, and terminal corners', () => {
  assert.deepEqual([journey, layover, period, 2 * (journey + layover)], [360, 35, 790, 790]);
  assert.ok(tramLengths.length === 2 && tramLengths[1] > tramLengths[0] && Math.abs(tramLengths[1] - tramLengths[0] - 0.8) < 0.5);
  const m00 = tramMotion(0, 0), m01 = tramMotion(journey, 0), m10 = tramMotion(0, 1), m11 = tramMotion(journey, 1);
  assert.ok(Math.abs(m00.s - 3.43) < 1e-3 && m00.y > m01.y && m10.y < m11.y);
  const s0 = m01.s - m00.s, s1 = m10.s - m11.s;
  assert.ok(Math.abs(s0 - 255.6) < 0.5 && s1 > s0 && Math.abs(s1 - s0 - 0.8) < 0.5);
  assert.ok(dist3(m00, m11) <= 0.02 && dist3(m01, m10) <= 0.02);
  assert.ok(dist3(railPose(0, 0), railPose(1, 0)) <= 0.025 && dist3(railPose(0, tramLengths[0]), railPose(1, tramLengths[1])) <= 0.025);
  for (const [sa, sb] of [[m00.s, m11.s], [m01.s, m10.s]]) for (const idx of [0, 1]) {
    const b0 = tramBody(0, sa, idx), b1 = tramBody(1, sb, idx);
    for (const fl of [-1.11, 1.11]) for (const fr of [-0.5, 0.5]) assert.ok(dist3(corner(b0, fl, fr), corner(b1, fl, fr)) <= 0.025);
  }
});

test('railPose clamping and tramBody bogie-chord geometry', () => {
  for (const lane of [0, 1]) {
    assert.ok(dist3(railPose(lane, -5), railPose(lane, 0)) < 1e-9 && dist3(railPose(lane, tramLengths[lane] + 5), railPose(lane, tramLengths[lane])) < 1e-9);
    for (const s of [10, 80, 130, 180, 240]) {
      assertPose(railPose(lane, s));
      const b0 = tramBody(lane, s, 0), b1 = tramBody(lane, s, 1);
      assert.ok(b0.y > b1.y);
      for (const [idx, b] of [[0, b0], [1, b1]]) {
        const sc = s + (idx === 0 ? -1.65 : 1.65), u = railPose(lane, sc - 1.11), d = railPose(lane, sc + 1.11);
        assert.ok(dist3(b, { x: (u.x + d.x) / 2, y: (u.y + d.y) / 2, z: (u.z + d.z) / 2 }) < 1e-3);
        const dx = d.x - u.x, dy = d.y - u.y, dz = d.z - u.z;
        assert.ok(angDiff(b.yaw, Math.atan2(dx, dz)) < 1e-3 && Math.abs(b.pitch - Math.atan2(-dy, Math.hypot(dx, dz))) < 1e-3 && b.pitch >= -1e-4 && b.pitch <= 0.5);
      }
    }
  }
});

test('passing loop midpoints, separation, and non-rotating direction', () => {
  for (const t of [180, 575]) {
    const m0 = tramMotion(t, 0), m1 = tramMotion(t, 1);
    assert.ok(!m0.dwell && !m1.dwell && m0.doors === 0 && m1.doors === 0 && m0.speed * m1.speed < 0 && Math.hypot(m0.x - m1.x, m0.z - m1.z) > 0.70);
    for (const [lane, m] of [[0, m0], [1, m1]]) { const [k, lo, hi] = loopBounds(lane); assert.ok(Number.isFinite(lo) && hi > lo && m[k] > lo && m[k] < hi); }
  }
  for (const lane of [0, 1]) { const a = tramMotion(180, lane), b = tramMotion(575, lane); assert.ok(a.speed * b.speed < 0 && angDiff(a.yaw, b.yaw) < 0.02 && Math.abs(a.pitch - b.pitch) < 0.02); }
});

test('full 790s cycle sweep at 0.25s: smoothness, doors, limits, finite differences', () => {
  const dt = 0.25, h = 0.04, cur = {}, prev = {}, pm = {}, pp = {}, rp = {};
  for (const lane of [0, 1]) {
    for (let i = 0; i <= period / dt; i++) {
      const t = i * dt; tramMotion(t, lane, cur);
      assert.ok(typeof cur.dwell === 'boolean' && fields.every((k) => Number.isFinite(cur[k])));
      assertPose(cur);
      assert.ok(Math.abs(cur.speed) <= 1.2 && Math.abs(cur.acceleration) <= 0.2);
      assert.ok(cur.doors >= 0 && cur.doors <= 1 && (cur.dwell ? Math.abs(cur.speed) <= 1e-9 : cur.doors === 0));
      railPose(lane, cur.s, rp);
      assert.ok(cur.tx * rp.tx + cur.ty * rp.ty + cur.tz * rp.tz > 0.999 && angDiff(cur.yaw, rp.yaw) < 1e-3);
      tramMotion(t - h, lane, pm); tramMotion(t + h, lane, pp);
      assert.ok(Math.abs((pp.s - pm.s) / (2 * h) - cur.speed) <= 0.003 && Math.abs(dist3(pp, pm) / (2 * h) - Math.abs(cur.speed)) <= 0.003);
      assert.ok(Math.abs((pp.speed - pm.speed) / (2 * h) - cur.acceleration) <= 0.008 && Number.isFinite((pp.acceleration - pm.acceleration) / (2 * h)));
      if (i > 0) assert.ok(dist3(cur, prev) <= 1.2 * dt + 0.01 && Math.abs(cur.s - prev.s) <= 1.2 * dt + 0.01 && angDiff(cur.yaw, prev.yaw) <= 0.15);
      Object.assign(prev, cur);
    }
    for (const td of [journey + layover / 2, period - layover / 2]) assert.ok(tramMotion(td, lane).dwell && tramMotion(td, lane).doors > 0);
  }
});

test('negative times, wrap boundaries, reusable outputs, and input guards', () => {
  for (const lane of [0, 1]) {
    for (const t of [0, 180, 377.5, 575, 789.75]) {
      const base = tramMotion(t, lane);
      for (const k of [-2, -1, 1, 2]) { const w = tramMotion(t + k * period, lane); assert.ok(w.dwell === base.dwell && fields.every((f) => Math.abs(w[f] - base[f]) < 1e-6)); }
    }
    for (const tb of [-period, 0, journey, journey + layover, period - layover, period]) {
      const a = tramMotion(tb - 0.01, lane), b = tramMotion(tb + 0.01, lane);
      assert.ok(dist3(a, b) < 0.03 && Math.abs(a.s - b.s) < 0.03 && angDiff(a.yaw, b.yaw) < 0.02);
    }
  }
  const f1 = tramMotion(42, 0), f2 = tramMotion(42, 0), out = {}, rOut = {}, bOut = {};
  assert.notEqual(f1, f2); f1.x = 999; assert.notEqual(tramMotion(42, 0).x, 999);
  assert.equal(tramMotion(42, 0, out), out); assert.deepEqual(out, f2);
  assert.equal(tramMotion(500, 1, out), out); assert.deepEqual(out, tramMotion(500, 1));
  assert.equal(railPose(0, 50, rOut), rOut); assert.deepEqual(rOut, railPose(0, 50));
  assert.equal(tramBody(0, 50, 0, bOut), bOut); assert.deepEqual(bOut, tramBody(0, 50, 0));
  for (const bad of [-1, 2, 0.5, NaN]) { assert.throws(() => tramMotion(0, bad)); assert.throws(() => railPose(bad, 10)); assert.throws(() => tramBody(bad, 10, 0)); }
  for (const bad of [NaN, Infinity, -Infinity]) assert.throws(() => tramMotion(bad, 0));
});
