import { uploadRange } from './zero-copy.mjs'

export function plume(T,scene) {
  const pos = [], uv = [], layer = [], idx = [];
  const addShell = (segR, segY, id) => {
    const base = pos.length / 3, stride = segR + 1;
    for (let y = 0; y <= segY; y++) {
      const t = y / segY;
      for (let x = 0; x <= segR; x++) {
        const u = x / segR, a = u * Math.PI * 2;
        pos.push(Math.cos(a), t, Math.sin(a));
        uv.push(u, t);
        layer.push(id);
      }
    }
    for (let y = 0; y < segY; y++) {
      for (let x = 0; x < segR; x++) {
        const a = base + y * stride + x, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
  };
  addShell(20, 28, 0);
  addShell(14, 24, 1);

  const geo = new T.BufferGeometry();
  const jetData = new Float32Array(8), bendData = new Float32Array(6);
  const jetAttr = new T.InstancedBufferAttribute(jetData, 4);
  const bendAttr = new T.InstancedBufferAttribute(bendData, 3);
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aLayer', new T.Float32BufferAttribute(layer, 1));
  geo.setAttribute('aJet', jetAttr);
  geo.setAttribute('aBend', bendAttr);
  geo.setIndex(idx);

  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.FrontSide,
    blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aLayer;
      attribute vec4 aJet;
      attribute vec3 aBend;
      uniform float uTime;
      varying vec2 vUv, vCirc;
      varying vec3 vNormal, vWorld;
      varying float vLayer, vPower, vSeed;
      void main() {
        float t = uv.y, pwr = aJet.x, len = aJet.y, rad = aJet.z, seed = aJet.w;
        float swell = 1.0 + 0.16 * sin(min(t * 3.6, 1.0) * 3.14159);
        float taper = pow(max(1.0 - t, 0.001), 0.62);
        float pinch = mix(0.66, 1.0, pow(abs(cos(t * 15.70796)), 0.72));
        pinch = mix(pinch, 0.9, smoothstep(0.65, 1.0, t));
        float diamond = max(pow(abs(sin(t * 15.70796)), 0.85), exp(-t * 14.0));
        float shellR = aLayer < 0.5 ? pinch : 0.54 * mix(0.2, 1.0, diamond);
        float wave = sin(t * 26.0 - uTime * 34.0 + seed + position.x * 3.0) * 0.07 * t * t;
        float r = max(0.0, rad * (swell * taper * shellR + wave * (1.0 - 0.4 * t))) * smoothstep(0.0, 0.05, pwr);
        vec3 p = vec3(position.x * r, t * len, position.z * r);
        p.xz += aBend.xz * (t * t) * len * 0.45;
        vec4 lp = vec4(p, 1.0);
        vec3 n = normalize(vec3(position.x, 0.18, position.z));
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 wp = modelMatrix * lp;
        vUv = uv; vCirc = position.xz; vWorld = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * n);
        vLayer = aLayer; vPower = pwr; vSeed = seed;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv, vCirc;
      varying vec3 vNormal, vWorld;
      varying float vLayer, vPower, vSeed;
      float h3(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float n3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        const vec2 e = vec2(1.0, 0.0);
        float a = mix(mix(h3(i), h3(i + e.xyy), f.x), mix(h3(i + e.yxy), h3(i + e.xxy), f.x), f.y);
        float b = mix(mix(h3(i + e.yyx), h3(i + e.xyx), f.x), mix(h3(i + e.yxx), h3(i + e.xxx), f.x), f.y);
        return mix(a, b, f.z);
      }
      void main() {
        float t = vUv.y, flow = uTime * 11.0 + vSeed * 5.0;
        vec3 N = normalize(vNormal), V = normalize(cameraPosition - vWorld);
        float ndv = abs(dot(N, V));
        float f1 = n3(vec3(vCirc * 3.8, t * 4.5 - flow));
        float f2 = n3(vec3(vCirc * 8.2 + 3.7, t * 9.0 - flow * 1.55));
        float strands = smoothstep(0.24, 0.84, f1 * 0.65 + f2 * 0.35);
        float fres = pow(clamp(1.0 - ndv + (f2 - 0.5) * 0.22, 0.0, 1.0), 2.1);
        float throat = exp(-t * 9.0) * (0.9 + 0.1 * sin(uTime * 48.0 + vSeed));
        float nodes = pow(abs(sin(t * 15.70796)), 3.0) * (1.0 - t * 0.72);
        float tail = mix(1.0, strands * strands * 1.8, smoothstep(0.28, 0.92, t)) * (1.0 - smoothstep(0.58, 1.0, t));
        float rim = fres * (1.0 - vLayer) * (1.0 - smoothstep(0.12, 0.98, t)) * (0.55 + 0.45 * strands);
        float core = vLayer * (throat + nodes * (0.75 + 0.25 * f1)) * pow(ndv, 0.45) * (1.0 - smoothstep(0.45, 0.92, t));
        float body = (1.0 - vLayer) * (0.38 + 0.55 * throat + 0.42 * nodes) * pow(ndv, 0.35) * tail;
        vec3 blue = mix(vec3(0.025, 0.21, 1.0), vec3(0.16, 0.76, 1.0), clamp(nodes + f1 * 0.4, 0.0, 1.0));
        vec3 rimCol = mix(vec3(0.10, 0.72, 1.0), vec3(0.13, 0.42, 1.0), fres);
        vec3 hot = mix(vec3(0.21, 0.76, 1.0), vec3(.71,1.,1.), clamp(throat + nodes * 0.75, 0.0, 1.0));
        vec3 col = blue * body + rimCol * rim * .61 + hot * core * 1.5 + vec3(.19,.68,1.) * throat * (0.41 - 0.12 * vLayer) * pow(ndv, 0.3);
        float alpha = clamp((body * 0.68 + rim * 0.9 + core * 0.95 + throat * 0.5) * vPower, 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * (0.7 + 0.30 * vPower), alpha * smoothstep(.035,.30,ndv));
      }`
  });

  const mesh = new T.InstancedMesh(geo, mat, 2);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;

  mesh.name='Backpack nozzles'
  mat.forceSinglePass=true
  scene.add(mesh)
  return bindExhaust(T, scene, mesh, jetAttr, bendAttr)
}

function bindExhaust(T, scene, mesh, jets, bend) {
  const MAX = 2, UP = new T.Vector3(0, 1, 0), ONE = new T.Vector3(1, 1, 1);
  const pos = new T.Vector3(), dir = new T.Vector3(), tmp = new T.Vector3(), vel = new T.Vector3();
  const quat = new T.Quaternion(), invQ = new T.Quaternion(), mat = new T.Matrix4();
  const fin = (n, d = 0) => (Number.isFinite(n) ? n : d);
  let count = 0, disposed = false;
  mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
  if (T.DynamicDrawUsage !== undefined) [mesh.instanceMatrix, jets, bend].forEach((a) => a.setUsage?.(T.DynamicDrawUsage));
  return {
    reset(t) {
      if (disposed) return;
      count = mesh.count = 0; mesh.visible = false;
      if (mesh.material?.uniforms?.uTime) mesh.material.uniforms.uTime.value = fin(t);
    },
    emit(tip, axis, power, len, radius, id, side, vWorld, eye) {
      if (disposed || count >= MAX || !tip || !axis || !Number.isFinite(tip.x + tip.y + tip.z + axis.x + axis.y + axis.z)) return;
      const l = fin(len), r = fin(radius);
      let pwr = Math.min(1, Math.max(0, fin(power)));
      dir.set(axis.x, axis.y, axis.z);
      if (pwr <= 1e-4 || l <= 1e-4 || r <= 1e-4 || dir.lengthSq() <= 1e-8) return;
      dir.normalize(); pos.set(tip.x, tip.y, tip.z);
      if (eye && Number.isFinite(eye.x + eye.y + eye.z)) {
        tmp.set(eye.x - pos.x, eye.y - pos.y, eye.z - pos.z);
        const d = tmp.addScaledVector(dir, -Math.min(l, Math.max(0, tmp.dot(dir)))).length();
        const f = Math.min(1, Math.max(0, (d - Math.max(0.35, r * 1.5)) / 1.2));
        if ((pwr *= f * f * (3 - 2 * f)) <= 1e-4) return;
      }
      quat.setFromUnitVectors(UP, dir);
      vel.set(-fin(vWorld?.vx), -fin(vWorld?.vy), -fin(vWorld?.vz)).applyQuaternion(invQ.copy(quat).invert());
      const lat = Math.hypot(vel.x, vel.z), k = lat > 1e-4 ? Math.min(0.28, lat * 0.008) / lat : 0;
      mat.compose(pos, quat, ONE);
      mesh.setMatrixAt(count, mat);
      jets.setXYZW(count, pwr, l, r, Math.abs(fin(id) * 1.6180339 + (side < 0 ? 0.5 : 0)) % 1);
      bend.setXYZ(count, vel.x * k, Math.max(-0.1, Math.min(0.1, vel.y * 0.002)), vel.z * k);
      count++;
    },
    commit() {
      if (disposed) return;
      mesh.count = count; mesh.visible = count > 0;
      if (count > 0) {
        uploadRange(mesh.instanceMatrix, count * 16);
        uploadRange(jets, count * 4);
        uploadRange(bend, count * 3);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true; count = mesh.count = 0; mesh.visible = false;
      scene.remove(mesh); mesh.dispose(); mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

const TAU = Math.PI * 2;

const finite = (v) => (Number.isFinite(v) ? v : 0);
const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const smoothstep = (edge0, edge1, x) => {
  const u = clamp01((x - edge0) / (edge1 - edge0));
  return u * u * (3 - 2 * u);
};

export function liftPlume(vx, vy, vz, height, boost, t, side, seed, reducedMotion = false) {
  const alt = finite(height);
  if (alt < 0.1) return 0;

  const fx = finite(vx);
  const fy = finite(vy);
  const fz = finite(vz);
  const time = finite(t);
  const b = typeof boost === 'boolean' ? (boost ? 1 : 0) : clamp01(finite(boost));
  const seedUnit = (((finite(seed) * 0.61803398875) % 1) + 1) % 1;
  const phase = (finite(side) * 0.25 + seedUnit) * TAU;

  const groundGate = smoothstep(0.1, 0.6, alt);
  const moveSpeed = Math.hypot(fx, fz, fy > 0 ? fy : 0);
  const moveFade = 1 - smoothstep(1.5, 15, moveSpeed);
  const boostFade = 1 - smoothstep(0, 1, b);
  const motion = reducedMotion ? 0 : 1;

  const breath =
    motion *
    groundGate *
    (0.042 * Math.sin(time * 1.35 + phase) + 0.018 * Math.sin(time * 2.15 - phase * 0.5));
  const hover = (0.35 + breath) * moveFade * boostFade;

  const descent = fy < 0 ? -fy : 0;
  const descentFrac = smoothstep(1, 30, descent);
  const pumpGate = smoothstep(4, 16, descent) * (1 - 0.6 * smoothstep(24, 30, descent));
  const antiBrakePump = motion * pumpGate * (0.045 * Math.sin(time * 3.8 + phase) + 0.045);
  const descentBoost = clamp01((descentFrac + antiBrakePump * (1 - descentFrac)) * (1 - 0.5 * b));

  const power = hover + (1 - hover) * descentBoost;
  return clamp01(groundGate * power);
}
