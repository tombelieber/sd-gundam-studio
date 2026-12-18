import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {roads} from './roads.mjs'
import {peakWays} from './peak-ways.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {overpassAt} from './tram-decks.mjs'
import {floorAt} from './map.mjs'
import {surveyDistricts} from './survey-districts.mjs'
import {tramLine} from './tram-line.mjs'
import {tramBody, tramMotion} from './tram-motion.mjs'
const flight = freeAirspace()
const snap = m => new Float32Array(m.geometry.attributes.position.array)
const bits = a => new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4)
test('roads surveyPeak, floorAt, overpassAt and raycast', () => {
  const scene = new T.Scene(), pavement = new T.Texture(), streets = roads(scene, pavement)
  const ms = ['City roads · lane markings', 'Viaducts · fascia and pier caps', 'Tunnel portals · guide signs · streetlights'].map(n => scene.getObjectByName(n))
  const base = ms.map(m => (assert.ok(m?.geometry?.attributes?.position), snap(m))), count = scene.children.length
  const eq = ref => ms.forEach((m, i) => assert.deepEqual(bits(snap(m)), bits(ref[i])))
  streets.surveyPeak(false), assert.equal(scene.children.length, count), eq(base)
  streets.surveyPeak(true), assert.equal(scene.children.length, count)
  const peak = ms.map(snap)
  for (let k = 0; k < 2; k++) {
    let n = 0
    for (let i = 0; i < base[k].length; i += 3) if (base[k][i] !== peak[k][i] || base[k][i + 1] !== peak[k][i + 1] || base[k][i + 2] !== peak[k][i + 2]) n++, assert.ok(peak[k][i] >= -211 && peak[k][i] <= -181 && peak[k][i + 2] >= 338 && peak[k][i + 2] <= 365)
    assert.ok(n > 0)
  }
  assert.deepEqual(bits(peak[2]), bits(base[2])), streets.surveyPeak(true), eq(peak)
  ms[0].geometry.computeBoundingSphere(), scene.updateMatrixWorld(true)
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0), f = (x, z, o) => floorAt(x, z, 0, undefined, Infinity, 3.2, { ...flight, ...o })
  for (const [x, z] of [[-200.15, 362.1], [-188, 343.2]]) {
    const f0 = f(x, z, {}), f1 = f(x, z, {peak: true})
    assert.ok(f1 > f0 && overpassAt(x, z))
    const [hit] = (ray.set(new T.Vector3(x, f1 + 5, z), down), ray.intersectObject(ms[0], false))
    assert.ok(hit && Math.abs(hit.point.y - f1) <= .02)
  }
  const uo = overpassAt(-176.1, 324.85)
  assert.equal(uo, -Infinity)
  const top=f(-176.1,324.85,{peak:true})
  assert.ok(top > 10.34 && top < 10.44 && f(-176.1,324.85,{}) < 9)
  streets.surveyPeak(false), eq(base), streets.dispose(), pavement.dispose()
})
test('surveyDistricts crossing deferral and leave', async () => {
  const scene = new T.Scene(), events = [], state = {airspace: {}}, safe = new T.Vector3(-328, 85, 385), near = new T.Vector3(-200.15, 22, 362.1)
  const d = surveyDistricts(scene, {survey: [{id: 17, base: 'a'}]}, (id, vis) => events.push([id, vis]), null, async () => ({geometry: new T.BufferGeometry(), map: new T.Texture(), scale: 1, min: [0, 0, 0]}))
  await d.ready
  let t = 0
  d.update(t += .04, .04, {position: safe}, null, state, safe)
  await new Promise(r => setImmediate(r))
  for (const [e, p] of [[near, safe], [safe, near]]) d.update(t += .04, .04, {position: e}, null, state, p), assert.ok(!events.length && !state.airspace.peak)
  const exposed = new T.Vector3(-252.252,57,439.914)
  const footway = new T.Vector3(-310.751,74.11,447.875)
  const junction = new T.Vector3(-300.597,74.86,450.947)
  for (const [e,p] of [[exposed,safe],[safe,exposed],[footway,safe],[safe,footway],[junction,safe],[safe,junction]]) {
    d.update(t += .04, .04,{position:e},null,state,p)
    assert.ok(!events.length && !state.airspace.peak)
  }
  d.update(t += .04, .04, {position: safe}, null, state, safe)
  assert.deepEqual(events, [[17, true]]), assert.equal(state.airspace.peak, true)
  d.update(t += .04, .04, {position: safe}, null, {}, safe)
  assert.deepEqual(events, [[17, true], [17, false]]), assert.doesNotThrow(() => d.dispose())
})
test('tramLine budgets and passing separation', () => {
  const mesh = tramLine()
  const faces = o => {
    let n = 0
    o.traverse(c => c.isMesh && (assert.equal(c.castShadow, false), n += (c.geometry.index ? c.geometry.index.count : c.geometry.attributes.position.count) / 3))
    return n
  }
  assert.ok(mesh.isMesh && !mesh.children.length && faces(mesh) > 0 && faces(mesh) < 31000)
  const [hw] = (mesh.userData.setQuality(2), mesh.children)
  assert.ok(mesh.children.length === 1 && hw.visible && faces(hw) > 0 && faces(hw) < 7600)
  mesh.userData.setQuality(0), assert.equal(hw.visible, false)
  for (let t = 175; t <= 185; t += .25) {
    const lanes = [0, 1].map(lane => {
      const {s} = tramMotion(t, lane, {})
      assert.ok(Number.isFinite(s))
      return [0, 1].map(i => {
        const p = tramBody(lane,s,i,{})
        return assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)), p
      })
    })
    const sep = Math.min(...lanes[0].flatMap(a => lanes[1].map(b => Math.hypot(a.x - b.x, a.z - b.z))))
    assert.ok(sep > .57 && (t !== 180 || sep > .8))
  }
})

test('peakWays tramBody clearance', () => {
  const g = peakWays().geometry;
  const pos = g.getAttribute('position'), idx = g.getIndex();
  assert.ok(pos && idx, 'expected indexed geometry');
  const tris = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(pos, idx.getX(i));
    const b = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 1));
    const c = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 2));
    if (Math.max(a.x, b.x, c.x) < -342 || Math.min(a.x, b.x, c.x) > -327 || Math.max(a.z, b.z, c.z) < 438 || Math.min(a.z, b.z, c.z) > 444) continue;
    tris.push(new T.Triangle(a, b, c));
  }
  assert.ok(tris.length >= 40, `expected >=40 exterior plaza-range tris, got ${tris.length}`);
  const box = new T.Box3(new T.Vector3(-0.285, 0.1, -1.65), new T.Vector3(0.285, 0.68, 1.65));
  const inv = new T.Matrix4(), e = new T.Euler(0, 0, 0, 'YXZ'), lt = new T.Triangle();
  for (const s of [3.43, 5.02, 6.51, 8.43])
    for (const k of [0, 1]) {
      const pose = tramBody(0, s, k, {}), p = pose;
      e.set(pose.pitch, pose.yaw, 0, 'YXZ');
      inv.makeRotationFromEuler(e).setPosition(p.x, p.y, p.z).invert();
      for (const tr of tris) {
        lt.a.copy(tr.a).applyMatrix4(inv); lt.b.copy(tr.b).applyMatrix4(inv); lt.c.copy(tr.c).applyMatrix4(inv);
        assert.equal(box.intersectsTriangle(lt), false, `hit at s=${s}, k=${k}`);
      }
    }
});
