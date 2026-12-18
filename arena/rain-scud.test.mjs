import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { scud } from "./rain-scud.mjs";

const w = (o = {}) => ({ cloud: 0.04, rain: 0, night: 0, lightning: 0, sun: new THREE.Vector3(1, 1, 0), windX: 2, windZ: -1, ...o });
const meshes = (s) => { const a = []; s.traverse((o) => o.isMesh && a.push(o)); return a; };
const hidden = (s) => meshes(s).every((m) => !m.visible || m.geometry.instanceCount === 0);

test("horizon scud instanced gating, warmup, stability, and dispose", () => {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(60, 1.5, 0.1, 2000);
  const drift = new THREE.Vector2();
  const fx = scud(THREE, scene);
  const storm = w({ cloud: 0.95, rain: 0.85, night: 0.4, lightning: 0.6 });

  for (const [t, weather, q] of [[0, w(), 2], [5, w({ cloud: 0.9 }), 1], [8, w({ cloud: 0.9 }), 2], [10, storm, 0]]) {
    fx.update(t, weather, cam, q, drift);
    assert.equal(hidden(scene), true);
  }
  for (const q of [1, 2]) {
    fx.update(30, storm, cam, q, drift);
    const list = meshes(scene);
    assert.equal(list.length, 1);
    assert.ok(list[0].geometry.isInstancedBufferGeometry && list[0].visible);
    assert.ok(list[0].geometry.instanceCount > 0 && list[0].geometry.instanceCount <= 64);
  }
  const [mesh] = meshes(scene);
  const { geometry, material } = mesh;
  for (const t of [0, 8, 16, 30, 48, 72]) {
    cam.position.set(t * 2, 12, -t);
    fx.update(t, w({ cloud: 0.9, rain: 0.7, night: (t % 24) / 24, lightning: t === 48 ? 1 : 0 }), cam, 2, drift);
    assert.ok(mesh.geometry === geometry && mesh.material === material);
  }
  fx.update(80, storm, cam, 0, drift);
  assert.equal(hidden(scene), true);
  fx.dispose();
  assert.equal(meshes(scene).length, 0);
});
