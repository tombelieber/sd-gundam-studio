import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { swipeRibbon } from './saber-sweep.mjs';

const v = (x, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const near = (a, b) => Math.abs(a - b) < 1e-4;
const idxCount = (m) => {
  const g = m.geometry, n = g.index ? g.index.count : 0;
  return Number.isFinite(g.drawRange.count) ? Math.min(g.drawRange.count, n) : n;
};
const edgeEq = (p, i, g, t) =>
  near(p.getX(i), g.x) && near(p.getY(i), g.y) && near(p.getZ(i), g.z) &&
  near(p.getX(i + 1), t.x) && near(p.getY(i + 1), t.y) && near(p.getZ(i + 1), t.z);
const hasNewest = (m, g, t) => {
  const n = idxCount(m) / 6 + 1, p = m.geometry.getAttribute('position');
  return n >= 2 && (edgeEq(p, 0, g, t) || edgeEq(p, (n - 1) * 2, g, t));
};
const setup = () => { const s = new THREE.Scene(), r = swipeRibbon(THREE, s); return { r, m: s.children }; };

test('initial idle state has two invisible meshes sharing one material', () => {
  const { r, m } = setup();
  assert.equal(m.length, 2);
  for (const x of m) assert.ok(x instanceof THREE.Mesh && !x.visible && x.geometry instanceof THREE.BufferGeometry);
  assert.notEqual(m[0].geometry, m[1].geometry);
  assert.equal(m[0].material, m[1].material);
  r.dispose();
});

for (const hz of [30, 60, 120]) {
  test(`sweep visibility, newest edge, history and zero-intensity fade at ${hz}Hz`, () => {
    const { r, m: [m0] } = setup();
    let t = 0, g, tip;
    for (let i = 0; i <= Math.ceil(0.35 * hz); i++) {
      t = i / hz; g = v(i * 0.04, 0); tip = v(i * 0.04, 1);
      r.tick(0, g, tip, t, 1);
    }
    const c = idxCount(m0);
    assert.ok(m0.visible && c >= 6 && c % 6 === 0);
    assert.ok(c / 6 <= Math.ceil(0.115 * hz) + 2);
    assert.ok(hasNewest(m0, g, tip));
    for (let i = 1; i <= Math.ceil(0.2 * hz); i++) r.tick(0, g, tip, t + i / hz, 0);
    assert.equal(m0.visible, false);
    r.dispose();
  });
}

test('teleport >10x blade length resets without bridging in one frame', () => {
  const { r, m: [m0] } = setup();
  for (let i = 0; i < 4; i++) r.tick(0, v(i * 0.1, 0), v(i * 0.1, 1), i / 60, 1);
  assert.equal(m0.visible, true);
  r.tick(0, v(20, 0), v(20, 1), 4 / 60, 1);
  assert.equal(m0.visible, false);
  r.tick(0, v(20.1, 0), v(20.1, 1), 5 / 60, 1);
  assert.equal(m0.visible, true);
  const p = m0.geometry.getAttribute('position');
  for (let i = 0; i < (idxCount(m0) / 6 + 1) * 2; i++) assert.ok(p.getX(i) >= 19.9);
  r.dispose();
});

test('side independence, clear, backwards time reset, and dispose once', () => {
  const { r, m: [m0, m1] } = setup();
  for (let i = 0; i < 4; i++) r.tick(0, v(i * 0.1, 0), v(i * 0.1, 1), i / 60, 1);
  assert.deepEqual([m0.visible, m1.visible], [true, false]);
  for (let i = 0; i < 4; i++) r.tick(1, v(-i * 0.1, 0), v(-i * 0.1, 1), i / 60, 1);
  assert.equal(m1.visible, true);
  r.clear();
  assert.deepEqual([m0.visible, m1.visible], [false, false]);
  for (let i = 0; i < 4; i++) r.tick(0, v(i * 0.1, 0), v(i * 0.1, 1), 1 + i / 60, 1);
  r.tick(0, v(5, 0), v(5, 1), 0.5, 1);
  assert.equal(m0.visible, false);
  const hits = [0, 0, 0];
  [m0.geometry, m1.geometry, m0.material].forEach((o, k) => {
    const d = o.dispose.bind(o); o.dispose = () => { hits[k]++; d(); };
  });
  r.dispose();
  assert.deepEqual(hits, [1, 1, 1]);
});
