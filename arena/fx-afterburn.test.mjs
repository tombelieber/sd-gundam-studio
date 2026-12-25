import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import * as WebGPU from 'three/webgpu';
import * as TSL from 'three/tsl';
import { setTslRuntime } from './renderer-backend.mjs';
import { plume, liftPlume } from './fx-afterburn.mjs';
import { flight } from './fx-flight.mjs';
import { contact } from './contact.mjs';

const EPS = 1e-4;

function createRig() {
  const scene = new T.Scene();
  const fx = plume(T, scene);
  const mesh = scene.children[0];
  return { scene, fx, mesh };
}

function assertFiniteInstance(mesh, index) {
  const m = new T.Matrix4();
  mesh.getMatrixAt(index, m);
  for (const v of m.elements) {
    assert.ok(Number.isFinite(v), `matrix element not finite at instance ${index}`);
  }

  const aJet = mesh.geometry.getAttribute('aJet');
  const aBend = mesh.geometry.getAttribute('aBend');
  const jet = [aJet.getX(index), aJet.getY(index), aJet.getZ(index), aJet.getW(index)];
  const bend = [aBend.getX(index), aBend.getY(index), aBend.getZ(index)];

  for (const v of jet) {
    assert.ok(Number.isFinite(v), `aJet component not finite at instance ${index}`);
  }
  for (const v of bend) {
    assert.ok(Number.isFinite(v), `aBend component not finite at instance ${index}`);
  }

  return { matrix: m, jet, bend };
}

function assertBasis(mesh, index, expectedTip, expectedAxis) {
  const { matrix } = assertFiniteInstance(mesh, index);
  const pos = new T.Vector3().setFromMatrixPosition(matrix);
  assert.ok(pos.distanceTo(expectedTip) < EPS, `tip mismatch at instance ${index}`);

  const bx = new T.Vector3();
  const by = new T.Vector3();
  const bz = new T.Vector3();
  matrix.extractBasis(bx, by, bz);

  assert.ok(bx.length() > 1e-6, `zero X basis at instance ${index}`);
  assert.ok(by.length() > 1e-6, `zero Y basis at instance ${index}`);
  assert.ok(bz.length() > 1e-6, `zero Z basis at instance ${index}`);

  bx.normalize();
  by.normalize();
  bz.normalize();

  const dir = expectedAxis.clone().normalize();
  assert.ok(by.distanceTo(dir) < EPS, `local +Y does not map to axis at instance ${index}`);
  assert.ok(Math.abs(bx.dot(by)) < EPS, `X and Y not orthogonal at instance ${index}`);
  assert.ok(Math.abs(by.dot(bz)) < EPS, `Y and Z not orthogonal at instance ${index}`);
  assert.ok(Math.abs(bz.dot(bx)) < EPS, `Z and X not orthogonal at instance ${index}`);
  assert.ok(
    Math.abs(bx.clone().cross(by).dot(bz)) > 1 - EPS,
    `degenerate basis at instance ${index}`
  );
}

test('creates InstancedMesh with aJet vec4, aBend vec3, 2 count, and visibility', () => {
  const { fx, mesh } = createRig();
  try {
    assert.equal(typeof fx.reset, 'function');
    assert.equal(typeof fx.emit, 'function');
    assert.equal(typeof fx.commit, 'function');
    assert.equal(typeof fx.dispose, 'function');

    assert.ok(mesh instanceof T.InstancedMesh);

    const aJet = mesh.geometry.getAttribute('aJet');
    const aBend = mesh.geometry.getAttribute('aBend');
    assert.ok(aJet, 'missing aJet attribute');
    assert.equal(aJet.itemSize, 4);
    assert.ok(aBend, 'missing aBend attribute');
    assert.equal(aBend.itemSize, 3);

    fx.reset(0);
    fx.commit();
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);

    const eye = new T.Vector3(0, 2, 10);
    fx.reset(0.016);
    fx.emit(new T.Vector3(-0.5, 0, 0), new T.Vector3(0, 0, -1), 1, 2, 0.16, 0, -1, { vx: 0, vy: 0, vz: 0 }, eye);
    fx.emit(new T.Vector3(0.5, 0, 0), new T.Vector3(0, 0, -1), 1, 2, 0.16, 0, 1, { vx: 0, vy: 0, vz: 0 }, eye);
    fx.commit();

    assert.equal(mesh.count, 2);
    assert.equal(mesh.visible, true);
  } finally {
    fx.dispose();
  }
});

test('maps local +Y to exact jet direction and orthonormal bases for opposite axes', () => {
  const { fx, mesh } = createRig();
  try {
    const eye = new T.Vector3(4, 3, 12);
    const pairs = [
      [new T.Vector3(0, 1, 0), new T.Vector3(0, -1, 0)],
      [new T.Vector3(0, 0, 1), new T.Vector3(0, 0, -1)],
      [new T.Vector3(1, 2, -3).normalize(), new T.Vector3(-1, -2, 3).normalize()],
    ];

    for (let i = 0; i < pairs.length; i++) {
      const [axisA, axisB] = pairs[i];
      const tipA = new T.Vector3(-1, i, 0.5);
      const tipB = new T.Vector3(1, -i, -0.5);

      fx.reset(i * 0.1);
      fx.emit(tipA, axisA, 1, 2, 0.16, 0, -1, { vx: 0, vy: 0, vz: 0 }, eye);
      fx.emit(tipB, axisB, 1, 2, 0.16, 0, 1, { vx: 0, vy: 0, vz: 0 }, eye);
      fx.commit();

      assert.equal(mesh.count, 2);
      assert.equal(mesh.visible, true);
      assertBasis(mesh, 0, tipA, axisA);
      assertBasis(mesh, 1, tipB, axisB);
    }
  } finally {
    fx.dispose();
  }
});

test('stationary jet with positive throttle emits valid active plume', () => {
  const { fx, mesh } = createRig();
  try {
    const tip = new T.Vector3(1, 2, 3);
    const axis = new T.Vector3(0, 0, -1);
    const eye = new T.Vector3(0, 2, 10);

    fx.reset(0.25);
    fx.emit(tip, axis, 1, 2, 0.16, 0, -1, { vx: 0, vy: 0, vz: 0 }, eye);
    fx.commit();

    assert.equal(mesh.count, 1);
    assert.equal(mesh.visible, true);
    assertBasis(mesh, 0, tip, axis);

    const { jet } = assertFiniteInstance(mesh, 0);
    assert.ok(jet.some((v) => v > 0), 'expected positive throttle signal in aJet');
  } finally {
    fx.dispose();
  }
});

test('remains finite at high speed and handles coinciding or near camera safely', () => {
  const { fx, mesh } = createRig();
  try {
    const tipA = new T.Vector3(-0.6, 0.2, 0);
    const tipB = new T.Vector3(0.6, 0.2, 0);
    const axis = new T.Vector3(0, 0, -1);
    const highVel = { vx: 450, vy: -300, vz: 1200 };

    fx.reset(1.0);
    fx.emit(tipA, axis, 1, 2, 0.16, 0, -1, highVel, new T.Vector3(2, 5, 14));
    fx.emit(tipB, axis, 1, 2, 0.16, 0, 1, highVel, tipB.clone());
    fx.commit();

    assert.ok(mesh.count >= 1 && mesh.count <= 2);
    assert.equal(mesh.visible, mesh.count > 0);
    for (let i = 0; i < mesh.count; i++) {
      assertFiniteInstance(mesh, i);
    }

    fx.reset(1.016);
    fx.emit(tipA, axis, 1, 2, 0.16, 0, -1, highVel, tipA.clone());
    fx.emit(
      tipB,
      axis,
      1,
      2,
      0.16,
      0,
      1,
      highVel,
      tipB.clone().add(new T.Vector3(1e-7, -1e-7, 1e-7))
    );
    fx.commit();

    assert.ok(mesh.count >= 0 && mesh.count <= 2);
    assert.equal(mesh.visible, mesh.count > 0);
    for (let i = 0; i < mesh.count; i++) {
      assertFiniteInstance(mesh, i);
    }

    fx.reset(1.032);
    fx.emit(tipA, axis, 0, 2, 0.16, 0, -1, { vx: 0, vy: 0, vz: 0 }, new T.Vector3(0, 0, 10));
    fx.commit();
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);
  } finally {
    fx.dispose();
  }
});

test('prevents stale instances with reset and commit between frames', () => {
  const { fx, mesh } = createRig();
  try {
    const eye = new T.Vector3(0, 3, 12);
    const vel = { vx: 10, vy: 0, vz: -20 };

    fx.reset(0);
    fx.emit(new T.Vector3(-1, 0, 0), new T.Vector3(0, 0, -1), 1, 2, 0.16, 0, -1, vel, eye);
    fx.emit(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, -1), 1, 2, 0.16, 0, 1, vel, eye);
    fx.commit();
    assert.equal(mesh.count, 2);
    assert.equal(mesh.visible, true);

    const nextTip = new T.Vector3(0, 4, -2);
    const nextAxis = new T.Vector3(1, 0, 0);
    fx.reset(0.016);
    fx.emit(nextTip, nextAxis, 1, 2, 0.16, 0, 1, vel, eye);
    fx.commit();
    assert.equal(mesh.count, 1);
    assert.equal(mesh.visible, true);
    assertBasis(mesh, 0, nextTip, nextAxis);

    fx.reset(0.032);
    fx.commit();
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);
  } finally {
    fx.dispose();
  }
});

test('reuses backing arrays across frames and disposes resources safely without leaks', () => {
  const { scene, fx, mesh } = createRig();
  const matrixArray = mesh.instanceMatrix.array;
  const jetArray = mesh.geometry.getAttribute('aJet').array;
  const bendArray = mesh.geometry.getAttribute('aBend').array;
  const geometry = mesh.geometry;
  const material = mesh.material;

  const eye = new T.Vector3(0, 2, 9);
  for (let frame = 0; frame < 8; frame++) {
    fx.reset(frame * 0.016);
    fx.emit(
      new T.Vector3(-0.5, frame * 0.1, 0),
      new T.Vector3(0, 0, -1),
      1,
      2,
      0.16,
      0,
      -1,
      { vx: frame, vy: 0, vz: -frame * 2 },
      eye
    );
    fx.emit(
      new T.Vector3(0.5, frame * 0.1, 0),
      new T.Vector3(0, 0, -1),
      1,
      2,
      0.16,
      0,
      1,
      { vx: frame, vy: 0, vz: -frame * 2 },
      eye
    );
    fx.commit();
  }

  assert.strictEqual(scene.children[0], mesh);
  assert.strictEqual(mesh.geometry, geometry);
  assert.strictEqual(mesh.material, material);
  assert.strictEqual(mesh.instanceMatrix.array, matrixArray);
  assert.strictEqual(mesh.geometry.getAttribute('aJet').array, jetArray);
  assert.strictEqual(mesh.geometry.getAttribute('aBend').array, bendArray);

  let geometryDisposed = 0;
  let materialDisposed = 0;
  const origGeoDispose = geometry.dispose.bind(geometry);
  geometry.dispose = () => {
    geometryDisposed++;
    origGeoDispose();
  };

  const materials = Array.isArray(material) ? material : [material];
  for (const mat of materials) {
    const origMatDispose = mat.dispose.bind(mat);
    mat.dispose = () => {
      materialDisposed++;
      origMatDispose();
    };
  }

  fx.dispose();
  assert.ok(geometryDisposed >= 1, 'geometry.dispose() was not called');
  assert.ok(materialDisposed >= materials.length, 'material.dispose() was not called');
  assert.equal(scene.children.includes(mesh), false);
  assert.equal(scene.children.length, 0);

  assert.doesNotThrow(() => fx.dispose());
});

test('stationary idle near ground outputs 0', () => {
  for (const height of [0, 0.099]) {
    for (const side of [-1, 1]) {
      assert.equal(liftPlume(0, 0, 0, height, 0, 1.5, side, 7), 0);
    }
  }
});

test('unboosted hover at height 20 fluctuates around 0.35 with distinct side phase', () => {
  const left = [];
  const right = [];
  let maxSideDiff = 0;

  for (let i = 0; i <= 50; i += 1) {
    const t = i * 0.1;
    const l = liftPlume(0, 0, 0, 20, 0, t, -1, 3);
    const r = liftPlume(0, 0, 0, 20, 0, t, 1, 3);
    left.push(l);
    right.push(r);
    maxSideDiff = Math.max(maxSideDiff, Math.abs(l - r));
  }

  for (const samples of [left, right]) {
    const min = Math.min(...samples);
    const max = Math.max(...samples);
    const mean = samples.reduce((sum, v) => sum + v, 0) / samples.length;
    assert.ok(min >= 0.28, `expected min >= 0.28, got ${min}`);
    assert.ok(Math.abs(mean - 0.35) < 0.012 && max < 0.42, `expected average lift within .012 of 0.35, got ${mean}`);
    assert.ok(max > min, 'expected slight fluctuation over 0..5s');
  }

  assert.ok(maxSideDiff > 1e-4, 'expected side -1 and +1 phases to differ');
});

test('ascent and horizontal speeds above 15 smoothly attenuate to 0', () => {
  const hover = liftPlume(0, 0, 0, 20, 0, 1, 1, 5, true);
  const midAscent = liftPlume(0, 5, 0, 20, 0, 1, 1, 5, true);
  const fastAscent = liftPlume(0, 16, 0, 20, 0, 1, 1, 5, true);

  assert.ok(hover > midAscent && midAscent >= 0);
  assert.equal(fastAscent, 0);

  const midHoriz = liftPlume(8, 0, 0, 20, 0, 1, 1, 5, true);
  const fastHoriz = liftPlume(16, 0, 0, 20, 0, 1, 1, 5, true);
  const fastDiag = liftPlume(11, 0, 11, 20, 0, 1, 1, 5, true);

  assert.ok(hover > midHoriz && midHoriz >= 0);
  assert.equal(fastHoriz, 0);
  assert.equal(fastDiag, 0);
});

test('reducedMotion holds hover output constant across time', () => {
  for (const side of [-1, 1]) {
    const baseline = liftPlume(0, 0, 0, 20, 0, 0, side, 9, true);
    assert.ok(baseline > 0);
    for (const t of [0.25, 1.1, 2.75, 5]) {
      assert.equal(liftPlume(0, 0, 0, 20, 0, t, side, 9, true), baseline);
    }
  }
});

test('falling at -20 is stronger than hover and never exceeds 1 on either side', () => {
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 20; i += 1) {
      const t = i * 0.25;
      const hover = liftPlume(0, 0, 0, 20, 0, t, side, 2);
      const fall = liftPlume(0, -20, 0, 20, 0, t, side, 2);
      assert.ok(fall > hover, `expected fall (${fall}) > hover (${hover}) at t=${t}`);
      assert.ok(fall <= 1, `expected fall (${fall}) <= 1 at t=${t}`);
    }
  }
});

test('outputs stay deterministic and clamped within [0, 1] under extreme dive or boost', () => {
  const cases = [
    [0, -80, 0, 40, 0, 2.3, -1, 11],
    [0, -80, 0, 40, 1, 2.3, 1, 11],
    [3, -12, -4, 10, 1, 4.1, -1, 42],
  ];

  for (const args of cases) {
    const a = liftPlume(...args);
    const b = liftPlume(...args);
    assert.equal(a, b);
    assert.ok(Number.isFinite(a) && a >= 0 && a <= 1, `out of bounds: ${a}`);
  }
});

test('WebGPU NodeMaterial vertexNodes for Backpack nozzles, Vanguard fields, and Pilot contact shade read positionGeometry (zero instanceMatrix double-transform at far world coords)', () => {
  const restore = setTslRuntime({ WebGPU, TSL }, true);
  const backend = {
    isWebGPUBackend: true,
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
    utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
    capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
    getUniformBufferLimit: () => 65536,
    getMaxAnisotropy: () => 4,
    hasFeature: () => true,
  };
  const mockRenderer = {
    autoClear: true,
    xr: { enabled: false },
    shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false, type: T.PCFSoftShadowMap },
    backend,
    library: { fromMaterial: (m) => m, fromLight: () => null, getOutputStructNode: () => null },
    lighting: { enabled: false },
    contextNode: TSL.context({}),
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.NoToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getDrawingBufferSize: (v) => v.set(1280, 720),
    getPixelRatio: () => 1,
    hasFeature: () => true,
    getContext: () => ({}),
    nodes: { hasFog: () => false },
    getRenderTarget: () => null,
    getOutputRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => null,
    setRenderTarget() {},
    render() {},
    initRenderTarget() {},
  };

  const scene = new T.Scene();
  const afterburn = plume(T, scene);
  const nozzlesMesh = scene.getObjectByName('Backpack nozzles');
  scene.remove(nozzlesMesh);

  const fl = flight(scene, { line() {}, sprite() {} }, () => null);
  const barriersMesh = scene.getObjectByName('Vanguard fields');
  const contactShade = contact(scene);
  const contactMesh = scene.getObjectByName('Pilot contact shade');
  scene.add(nozzlesMesh);

  try {
    const farWorld = new T.Vector3(-305, 25, 42);
    const cam = new T.PerspectiveCamera(60, 16 / 9, 0.1, 3500);
    cam.position.set(farWorld.x, farWorld.y + 6, farWorld.z + 18);
    cam.updateMatrixWorld();

    // 1. Sync Backpack nozzles at far world coordinates (-305, 25, 42)
    afterburn.reset(1.5);
    afterburn.emit(farWorld, new T.Vector3(0, 0, -1), 1, 2.4, 0.16, 0, 1, { vx: 0, vy: 0, vz: 0 }, cam.position);
    afterburn.commit();
    assert.ok(nozzlesMesh.userData._wgInstStorage, 'Backpack nozzles must keep _wgInstStorage synced on commit()');
    assert.strictEqual(nozzlesMesh.userData._wgInstStorage.array, nozzlesMesh.instanceMatrix.array);
    assert.deepEqual(nozzlesMesh.userData._wgInstStorage.updateRanges, [{ start: 0, count: 16 }]);
    assert.equal(nozzlesMesh.userData._wgInstStorage.array[12], -305);
    assert.equal(nozzlesMesh.userData._wgInstStorage.array[13], 25);
    assert.equal(nozzlesMesh.userData._wgInstStorage.array[14], 42);

    // 2. Sync Vanguard fields at far world coordinates (-305, 25, 42)
    const pilotFar = {
      id: 0, team: 0, hp: 420, shield: 0.85,
      x: farWorld.x, y: farWorld.y, z: farWorld.z,
      vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, dashing: true,
    };
    fl.update({ players: [pilotFar], damageChunks: [] }, pilotFar, 1.5, cam);
    assert.equal(barriersMesh.count, 1);
    assert.equal(barriersMesh.instanceMatrix.array[12], -305);
    assert.equal(barriersMesh.instanceMatrix.array[14], 42);

    // 3. Position Pilot contact shade at far world coordinates (-305, 25, 42) (and verify deck update syncs storage)
    const pilotDeck = { ...pilotFar, x: -120, y: 1.5, z: 42 };
    contactShade.update(1.5, 1 / 60, cam, { night: 0.5 }, { players: [pilotDeck] }, pilotDeck);
    contactMesh.setMatrixAt(0, new T.Matrix4().makeTranslation(farWorld.x, farWorld.y, farWorld.z));
    contactMesh.count = 1;
    contactMesh.visible = true;

    for (const [label, mesh] of [
      ['Backpack nozzles', nozzlesMesh],
      ['Vanguard fields', barriersMesh],
      ['Pilot contact shade', contactMesh],
    ]) {
      assert.ok(mesh.material?.isNodeMaterial, `${label} must compile as WebGPU NodeMaterial`);
      const builder = new WebGPU.WGSLNodeBuilder(mesh, mockRenderer);
      builder.scene = scene;
      builder.camera = cam;
      builder.build();
      const vs = builder.vertexShader || '';
      assert.ok(vs.length > 0, `${label}: empty vertex WGSL`);

      // Must bind the read-only mat4x4 storage buffer (_wgInstStorage)
      const matStorageStruct = vs.match(/struct\s+((?:NodeBuffer_\d+|nodeUniform\d+))Struct\s*\{\s*value\s*:\s*array<\s*mat4x4<f32>\s*>\s*\}/);
      assert.ok(matStorageStruct, `${label}: missing mat4x4<f32> _wgInstStorage struct in vertex WGSL`);
      const storageVar = matStorageStruct[1];
      assert.ok(
        new RegExp(`var<storage,\\s*read>\\s+${storageVar}\\s*:`).test(vs),
        `${label}: ${storageVar} must be bound as var<storage, read>`
      );
      assert.ok(
        vs.includes(`${storageVar}.value[ instanceIndex ]`),
        `${label}: vertex WGSL must index ${storageVar} by instanceIndex`
      );

      // Extract everything after Three.js r185 setupPosition()'s instancedMesh() prologue write to positionLocal.
      // Any downstream reference to `positionLocal` means `instanceMatrix` was applied BEFORE `_wgInstStorage` (double-transform!).
      const mainIdx = vs.indexOf('@vertex');
      assert.ok(mainIdx >= 0, `${label}: missing @vertex entry point`);
      const mainBody = vs.slice(mainIdx);
      const nonPrologueRefs = [...mainBody.matchAll(/\bpositionLocal\b/g)].filter((m) => {
        const lineStart = mainBody.lastIndexOf('\n', m.index) + 1;
        const lineEnd = mainBody.indexOf('\n', m.index);
        const line = mainBody.slice(lineStart, lineEnd < 0 ? mainBody.length : lineEnd).trim();
        return !line.startsWith('positionLocal = position;') &&
          !/^positionLocal\s*=\s*\(\s*(?:NodeBuffer_\d+|nodeUniform\d+)\.value\[\s*instanceIndex\s*\]\s*\*\s*vec4<f32>\(\s*positionLocal,\s*1\.0\s*\)\s*\)\.xyz;$/.test(line);
      });
      assert.equal(
        nonPrologueRefs.length,
        0,
        `${label}: vertexNode must read raw @location(0) position (positionGeometry), never pre-instanced positionLocal (found ${nonPrologueRefs.length} double-transform reference(s))`
      );
      assert.ok(
        /\bposition\.(?:x|xz)\b|\bvec4<f32>\(\s*position,\s*1\.0\s*\)|\bvaryings\.vBarRadial\s*=\s*position;/.test(mainBody),
        `${label}: vertex WGSL must read raw @location(0) position attribute directly`
      );
    }
  } finally {
    afterburn.dispose();
    fl.dispose();
    restore();
  }
});
