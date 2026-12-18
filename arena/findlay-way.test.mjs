import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findlayRows as getRows, treadAt, nearTread} from './findlay-grade.mjs';
import {findlayWay} from './findlay-way.mjs';
import { junctionGrade } from './findlay-junction.mjs';
import {groundAt} from './map.mjs';
import * as T from 'three';
const findlayRows = getRows();

test('findlayRows grade, span, and monotonicity', () => {
  assert.ok(findlayRows.length > 60);
  assert.ok(Math.abs(findlayRows[0].s) <= 1e-6 && Math.abs(findlayRows.at(-1).s - 35.09) <= 0.1);
  for (let i = 1; i < findlayRows.length; i++) {
    const a = findlayRows[i - 1], b = findlayRows[i], ds = b.s - a.s;
    assert.ok(ds > 0 && ds <= 0.24 && Math.hypot(b.x - a.x, b.z - a.z) <= 0.24);
    assert.ok(Math.abs(b.y - a.y) / ds <= 0.291);
  }
});

test('treadAt, groundAt, and nearTread integration', () => {
  for (const r of findlayRows) {
    for (const f of [-0.1, 0, 0.1]) {
      const x = r.x + r.rx * f, z = r.z + r.rz * f;
      const t = treadAt(x, z), g = groundAt(x, z, 0, {peak: true}), p = junctionGrade(x, z);
      assert.ok(Math.abs(t - r.y) <= 0.003 && t >= p && Math.abs(g - r.y) <= 0.003 && g >= p);
      assert.equal(groundAt(x, z, 0), groundAt(x, z, 0, {peak: false}));
    }
  }
  const m = findlayRows[Math.floor(findlayRows.length / 2)];
  assert.equal(nearTread({x: m.x, y: m.y, z: m.z}), true);
  assert.deepEqual([nearTread({x: m.x, y: m.y - 5, z: m.z}), nearTread({x: m.x, y: m.y + 5, z: m.z}), nearTread({x: 10, y: m.y, z: 100})], [true, false, false]);
  assert.equal(treadAt(-298, 443), -Infinity);
  assert.equal(groundAt(-298, 443, 0, {peak: true}), junctionGrade(-298, 443));
  assert.equal(groundAt(-298, 443, 0), groundAt(-298, 443, 0, {peak: false}));
});

test('findlayWay mesh validity and tread raycast', () => {
  const b = {pos: [], col: [], idx: []};
  findlayWay(b, findlayRows, junctionGrade);
  const vCount = b.pos.length / 3, tris = b.idx.length / 3;
  assert.ok(b.pos.length % 3 === 0 && b.col.length === b.pos.length && b.idx.length % 3 === 0);
  assert.ok(tris >= 800 && tris <= 10000 && b.pos.every(Number.isFinite) && b.col.every(Number.isFinite));
  assert.ok(b.idx.every((i) => Number.isInteger(i) && i >= 0 && i < vCount));
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3));
  geo.setIndex(b.idx);
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({side: T.FrontSide}));
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
  for (let i = 2; i < findlayRows.length; i += 15) {
    const {x, y, z} = findlayRows[i];
    ray.set(new T.Vector3(x, y + 0.15, z), down);
    const [hit] = ray.intersectObject(mesh, false);
    assert.ok(hit && Math.abs(hit.point.y - y) <= 0.008);
  }
});
