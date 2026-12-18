import test from 'node:test';
import assert from 'node:assert/strict';
import { mapView, nextMarker } from './chart-view.mjs';
import { stops } from './flight-stops.mjs';

const VIEWPORTS = [[310, 320], [316, 168], [552, 188], [767, 650], [768, 640], [1310, 718], [1790, 945]];
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const [EPS, TOUCH_R, MIN_GAP, PILOT_R] = [1e-2, 22, 43.9, 24];
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= EPS, msg ?? `${a} != ${b}`);
const xz = (s) => ({ x: s.x, z: s.z });

test('projection honors north = -z, isotropic scale, roundtrip and purity', () => {
  assert.ok(Array.isArray(stops) && stops.length >= 2);
  for (const s of stops) {
    assert.ok(typeof s.id === 'string' && [s.x, s.y, s.z].every(Number.isFinite));
    assert.ok(Array.isArray(s.name) && s.name.length === 2);
  }
  const snap = structuredClone(stops);
  const pilot = { x: 185, z: 24 };
  for (const [w, h] of VIEWPORTS) {
    const v = mapView(w, h, stops, pilot);
    assert.ok([v.scale, v.ox, v.oy].every(Number.isFinite) && v.scale > 0);
    const nw = v.project({ x: -710, z: -440 });
    const se = v.project({ x: 710, z: 510 });
    near(se.x - nw.x, 1420 * v.scale, `${w}x${h} x scale`);
    near(se.y - nw.y, 950 * v.scale, `${w}x${h} north = -z`);
    assert.ok(nw.x < se.x && nw.y < se.y, `${w}x${h} orientation`);
    for (const pt of [{ x: -710, z: -440 }, { x: 710, z: 510 }, { x: 0, z: 0 }, pilot, stops[0], stops.at(-1)]) {
      const sp = v.project(pt);
      const u = v.unproject(sp.x, sp.y);
      near(u.x, pt.x); near(u.z, pt.z);
    }
    const mid = v.project(v.unproject(w / 2, h / 2));
    near(mid.x, w / 2); near(mid.y, h / 2);
  }
  assert.deepEqual(stops, snap);
  assert.deepEqual(mapView(768, 640, stops, pilot).markers, mapView(768, 640, stops, pilot).markers);
});

test('viewport and pilot combos: anchors, 44px markers in bounds, pilot space, BFS', () => {
  const pilots = [{ x: 185, z: 24 }, xz(stops[0]), xz(stops[stops.length >> 1]), xz(stops.at(-1)), { x: 0, z: 0 }];
  for (const [w, h] of VIEWPORTS) for (const pilot of pilots) {
    const tag = `${w}x${h} pilot(${pilot.x},${pilot.z})`;
    const v = mapView(w, h, stops, pilot);
    const byId = new Map(v.markers.map((m) => [m.id, m]));
    assert.equal(v.markers.length, stops.length, `${tag} count`);
    assert.equal(byId.size, stops.length, `${tag} unique ids`);
    const p0 = v.project(stops[0]);
    const pp = v.project(pilot);
    for (const s of stops) {
      const m = byId.get(s.id);
      assert.ok(m, `${tag} missing ${s.id}`);
      const a = v.project(s);
      near(m.px, a.x, `${tag} ${s.id} px`);
      near(m.py, a.y, `${tag} ${s.id} py`);
      near(m.px - p0.x, (s.x - stops[0].x) * v.scale, `${tag} ${s.id} anchor dx`);
      near(m.py - p0.y, (s.z - stops[0].z) * v.scale, `${tag} ${s.id} anchor dy`);
      assert.ok(m.px >= -EPS && m.px <= w + EPS && m.py >= -EPS && m.py <= h + EPS, `${tag} ${s.id} anchor`);
      assert.ok(m.x >= TOUCH_R - EPS && m.x <= w - TOUCH_R + EPS && m.y >= TOUCH_R - EPS && m.y <= h - TOUCH_R + EPS, `${tag} ${s.id} bounds`);
      assert.ok(Math.hypot(m.x - pp.x, m.y - pp.y) >= PILOT_R, `${tag} ${s.id} pilot space`);
    }
    for (let i = 0; i < v.markers.length; i++)
      for (let j = i + 1; j < v.markers.length; j++) {
        const d = Math.hypot(v.markers[i].x - v.markers[j].x, v.markers[i].y - v.markers[j].y);
        assert.ok(d >= MIN_GAP, `${tag} ${v.markers[i].id}/${v.markers[j].id} dist ${d}`);
      }
    for (const start of v.markers) {
      const seen = new Set([start.id]);
      for (const id of seen)
        for (const arrow of ARROWS) {
          const nxt = nextMarker(v.markers, id, arrow);
          assert.ok(typeof nxt === 'string' && byId.has(nxt), `${tag} ${id} ${arrow}`);
          seen.add(nxt);
        }
      assert.equal(seen.size, v.markers.length, `${tag} BFS from ${start.id}`);
    }
  }
});

test('nextMarker spatial directions and single marker', () => {
  const mk = (id, x, y) => ({ id, px: x, py: y, x, y });
  const cross = [mk('c', 200, 200), mk('l', 100, 200), mk('r', 300, 200), mk('u', 200, 100), mk('d', 200, 300)];
  const cases = [
    ['c', 'ArrowLeft', 'l'], ['c', 'ArrowRight', 'r'], ['c', 'ArrowUp', 'u'], ['c', 'ArrowDown', 'd'],
    ['l', 'ArrowRight', 'c'], ['r', 'ArrowLeft', 'c'], ['u', 'ArrowDown', 'c'], ['d', 'ArrowUp', 'c'],
  ];
  for (const [from, arrow, to] of cases) assert.equal(nextMarker(cross, from, arrow), to);
  const diag = [mk('a', 100, 100), mk('b', 200, 130)];
  assert.equal(nextMarker(diag, 'a', 'ArrowRight'), 'b');
  assert.equal(nextMarker(diag, 'b', 'ArrowLeft'), 'a');
  for (const arrow of ARROWS) assert.equal(nextMarker([mk('only', 50, 50)], 'only', arrow), 'only');
});
