import { uploadRange } from './zero-copy.mjs'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { createNodeMaterial } from './tsl-helpers.mjs'

// The two edge pairs live in camera space. Translating the aircraft at 350 m/s
// or turning the camera must not drag a previous cockpit pose across the city.
export function swipeRibbon(THREE, scene) {
  const LIFE = 0.115;
  const MAX_S = 64;
  const smooth = (a, b, x) => {
    const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
    return t * t * (3 - 2 * t);
  };

  const mat = isActiveWebGPU()
    ? (() => {
        const { WebGPU, TSL } = requireTslRuntime();
        const {
          Fn, float, vec3, vec4, attribute, varying,
          mix, clamp, smoothstep, max, pow, sin,
          positionLocal, cameraProjectionMatrix
        } = TSL;
        const m = createNodeMaterial('base', {
          transparent: true, depthTest: false, depthWrite: false,
          side: WebGPU.DoubleSide, blending: WebGPU.AdditiveBlending,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
          toneMapped: false
        });
        const aMeta = attribute('aMeta', 'vec4');
        const vMeta = varying(vec4(0, 0, 0, 0), 'vSweepMeta');
        m.vertexNode = Fn(() => {
          vMeta.assign(aMeta);
          return cameraProjectionMatrix.mul(vec4(positionLocal, 1));
        })();
        m.fragmentNode = Fn(() => {
          const age = clamp(vMeta.x, 0, 1);
          const v = vMeta.y;
          const w = vMeta.z.mul(0.38);
          const arc = vMeta.w;
          const glove = smoothstep(0.10, 0.38, v);
          const tipCap = float(1).sub(smoothstep(0.68, 1.0, v));
          const lead = smoothstep(0.0, 0.14, age);
          const life = pow(max(0, float(1).sub(age)), 2.1).mul(lead);
          const p = arc.mul(2.5).sub(age.mul(3.4));
          const warp = sin(p.mul(1.7).add(v.mul(6))).mul(0.34).add(sin(p.mul(3.1).sub(v.mul(9.5))).mul(0.18));
          const r1 = float(0.5).add(sin(v.mul(13).add(warp.mul(2.4)).add(sin(p.mul(2.1)).mul(1.1))).mul(0.5));
          const r2 = float(0.5).add(sin(v.mul(23).sub(warp.mul(3)).sub(p.mul(1.4))).mul(0.5));
          const riv = pow(max(r1.mul(0.65).add(r2.mul(0.35)), 0), 1.4);
          const body = smoothstep(age.mul(0.82).sub(0.10), age.mul(0.82).add(0.30), riv.mul(0.85).add(float(1).sub(age).mul(0.42)));
          const core = pow(max(0, float(1).sub(age.mul(1.45))), 2).mul(smoothstep(0.24, 0.85, v)).mul(float(0.65).add(riv.mul(0.35)));
          let col = mix(vec3(0.65, 0.04, 0.58), vec3(0.96, 0.16, 0.74), smoothstep(0, 0.75, riv.mul(float(1).sub(age.mul(0.5)))));
          col = mix(col, vec3(1, 0.94, 0.99), clamp(core.mul(0.95), 0, 1));
          const a = clamp(glove.mul(tipCap).mul(life).mul(body).mul(w), 0, 0.72);
          return vec4(col.mul(float(1).add(core.mul(0.32))).mul(smoothstep(0.002, 0.01, a)), a);
        })();
        return m;
      })()
    : new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      attribute vec4 aMeta;
      varying vec4 vMeta;
      void main() {
        vMeta = aMeta;
        gl_Position = projectionMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec4 vMeta;
      void main() {
        float age = clamp(vMeta.x, 0.0, 1.0);
        float v = vMeta.y;
        float w = vMeta.z * 0.38;
        float arc = vMeta.w;
        float glove = smoothstep(0.10, 0.38, v);
        float tipCap = 1.0 - smoothstep(0.68, 1.0, v);
        float lead = smoothstep(0.0, 0.14, age);
        float life = pow(max(0.0, 1.0 - age), 2.1) * lead;
        float p = arc * 2.5 - age * 3.4;
        float warp = sin(p * 1.7 + v * 6.0) * 0.34 + sin(p * 3.1 - v * 9.5) * 0.18;
        float r1 = 0.5 + 0.5 * sin(v * 13.0 + warp * 2.4 + sin(p * 2.1) * 1.1);
        float r2 = 0.5 + 0.5 * sin(v * 23.0 - warp * 3.0 - p * 1.4);
        float riv = pow(max(r1 * 0.65 + r2 * 0.35, 0.), 1.4);
        float body = smoothstep(age * 0.82 - 0.10, age * 0.82 + 0.30, riv * 0.85 + (1.0 - age) * 0.42);
        float core = pow(max(0.0, 1.0 - age * 1.45), 2.0) * smoothstep(0.24, 0.85, v) * (0.65 + 0.35 * riv);
        vec3 col = mix(vec3(0.65, 0.04, 0.58), vec3(0.96, 0.16, 0.74), smoothstep(0.0, 0.75, riv * (1.0 - age * 0.5)));
        col = mix(col, vec3(1.0, 0.94, 0.99), clamp(core * 0.95, 0.0, 1.0));
        float a = clamp(glove * tipCap * life * body * w, 0.0, 0.72);
        if (a < 0.002) discard;
        gl_FragColor = vec4(col * (1.0 + core * 0.32), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });

  mat.forceSinglePass = true;
  const makeSide = () => {
    const pos = new Float32Array(MAX_S * 6);
    const meta = new Float32Array(MAX_S * 8);
    const idx = new Uint16Array((MAX_S - 1) * 6);
    for (let i = 0, o = 0; i < MAX_S - 1; i++, o += 6) {
      const a = i * 2, b = a + 2;
      idx[o] = a; idx[o + 1] = a + 1; idx[o + 2] = b;
      idx[o + 3] = a + 1; idx[o + 4] = b + 1; idx[o + 5] = b;
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    const metaAttr = new THREE.BufferAttribute(meta, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aMeta', metaAttr);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'Rose afterglow';
    mesh.userData.noReflection = true;
    mesh.visible = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
    return {
      geo, mesh, pos, meta, posAttr, metaAttr,
      gx: new Float32Array(MAX_S), gy: new Float32Array(MAX_S), gz: new Float32Array(MAX_S),
      dx: new Float32Array(MAX_S), dy: new Float32Array(MAX_S), dz: new Float32Array(MAX_S),
      bl: new Float32Array(MAX_S), tm: new Float32Array(MAX_S), wt: new Float32Array(MAX_S),
      arc: new Float32Array(MAX_S), head: 0, count: 0, lastT: 0, init: false
    };
  };

  const sides = [makeSide(), makeSide()];

  const push = (s, gx, gy, gz, dx, dy, dz, bl, tm, wt, arc) => {
    const i = s.head;
    s.gx[i] = gx; s.gy[i] = gy; s.gz[i] = gz;
    s.dx[i] = dx; s.dy[i] = dy; s.dz[i] = dz;
    s.bl[i] = bl; s.tm[i] = tm; s.wt[i] = wt; s.arc[i] = arc;
    s.head = (i + 1) % MAX_S;
    if (s.count < MAX_S) s.count++;
  };

  const anchor = (s, gx, gy, gz, dx, dy, dz, len, t) => {
    s.head = 0; s.count = 0; s.init = true; s.lastT = t; s.frozenAt = -1;
    push(s, gx, gy, gz, dx, dy, dz, len, t, 0, 0);
    s.mesh.visible = false;
    s.geo.setDrawRange(0, 0);
  };

  const tick = (side, g, t, timeSeconds, intensity, reset = false, frozen = false) => {
    const s = sides[side];
    if (!s || !g || !t) return;
    if (frozen && s.init && s.count >= 2 && !reset) {
      if (s.frozenAt < 0) s.frozenAt = timeSeconds;
      s.mesh.visible = true;
      return;
    }
    if (!frozen && s.frozenAt >= 0) {
      const pause = Math.max(0, timeSeconds - s.frozenAt);
      for (let k = 0; k < s.count; k++) {
        const idx = (s.head - s.count + MAX_S + k) % MAX_S;
        s.tm[idx] += pause;
      }
      s.lastT += pause;
      s.frozenAt = -1;
    }
    const gx = g.x, gy = g.y, gz = g.z, tx = t.x, ty = t.y, tz = t.z;
    if (!Number.isFinite(gx + gy + gz + tx + ty + tz + timeSeconds)) return;
    const vx = tx - gx, vy = ty - gy, vz = tz - gz;
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-4) { s.count = 0; s.mesh.visible = false; s.geo.setDrawRange(0, 0); return; }
    const dx = vx / len, dy = vy / len, dz = vz / len;
    if (reset || !s.init || s.count === 0 || timeSeconds < s.lastT - 1e-5) {
      anchor(s, gx, gy, gz, dx, dy, dz, len, timeSeconds);
      return;
    }
    const dt = timeSeconds - s.lastT;
    if (dt <= 1e-5) return;
    if (dt > LIFE) { anchor(s, gx, gy, gz, dx, dy, dz, len, timeSeconds); return; }

    const p = (s.head - 1 + MAX_S) % MAX_S;
    const pgx = s.gx[p], pgy = s.gy[p], pgz = s.gz[p];
    const pdx = s.dx[p], pdy = s.dy[p], pdz = s.dz[p];
    const pl = s.bl[p], pt = s.tm[p], pw = s.wt[p], pa = s.arc[p];
    const dg = Math.hypot(gx - pgx, gy - pgy, gz - pgz);
    const dTip = Math.hypot(tx - (pgx + pdx * pl), ty - (pgy + pdy * pl), tz - (pgz + pdz * pl));
    const lr = len / (pl || len);
    const dot = Math.max(-1, Math.min(1, pdx * dx + pdy * dy + pdz * dz));
    const ang = Math.acos(dot);
    if ((dg > Math.max(len * 1.6, 1.2) && dg / dt > len * 32) || dg > Math.max(len * 2.8, 2.2) || lr > 2.2 || lr < 0.45 || ang > 1.75 || (ang > 1.05 && dt < 0.025 && ang / dt > 55)) {
      anchor(s, gx, gy, gz, dx, dy, dz, len, timeSeconds);
      return;
    }
    const inten = Number.isFinite(intensity) ? (intensity < 0 ? 0 : intensity > 1 ? 1 : intensity) : 1;
    const mot = Math.max(dTip / (dt * Math.max(len, 0.01)), (ang / dt) * 0.9);
    const wt = inten * smooth(0.6, 3.2, mot);
    const dArc = dTip / Math.max(len, 0.01);
    const steps = wt > 1e-3 || pw > 1e-3 ? Math.min(16, Math.max(1, Math.ceil(Math.max(ang / 0.08, dArc / 0.18)))) : 1;
    const sinA = Math.sin(ang);
    let ux = 0, uy = 0, uz = 0;
    if (dot < -0.9995) {
      if (Math.abs(pdx) < 0.9) { uy = pdz; uz = -pdy; } else { ux = -pdz; uz = pdx; }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
    }

    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      let nx, ny, nz;
      if (dot > 0.9995) {
        nx = pdx + (dx - pdx) * f; ny = pdy + (dy - pdy) * f; nz = pdz + (dz - pdz) * f;
      } else if (dot < -0.9995) {
        const ca = Math.cos(Math.PI * f), sa = Math.sin(Math.PI * f);
        nx = pdx * ca + ux * sa; ny = pdy * ca + uy * sa; nz = pdz * ca + uz * sa;
      } else {
        const w0 = Math.sin((1 - f) * ang) / sinA, w1 = Math.sin(f * ang) / sinA;
        nx = pdx * w0 + dx * w1; ny = pdy * w0 + dy * w1; nz = pdz * w0 + dz * w1;
      }
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      push(s, pgx + (gx - pgx) * f, pgy + (gy - pgy) * f, pgz + (gz - pgz) * f,
        nx * inv, ny * inv, nz * inv, pl + (len - pl) * f, pt + dt * f, pw + (wt - pw) * f, pa + dArc * f);
    }
    s.lastT = timeSeconds;

    while (s.count > 1 && timeSeconds - s.tm[(s.head - s.count + MAX_S) % MAX_S] > LIFE) s.count--;
    if (s.count < 2) { s.mesh.visible = false; s.geo.setDrawRange(0, 0); return; }

    let maxW = 0;
    const start = (s.head - s.count + MAX_S) % MAX_S;
    for (let k = 0; k < s.count; k++) {
      const i = (start + k) % MAX_S;
      const age = Math.min(1, Math.max(0, (timeSeconds - s.tm[i]) / LIFE));
      const w = s.wt[i];
      if (w > maxW) maxW = w;
      const gx0 = s.gx[i], gy0 = s.gy[i], gz0 = s.gz[i], l = s.bl[i], a = s.arc[i];
      const po = k * 6, mo = k * 8;
      s.pos[po] = gx0; s.pos[po + 1] = gy0; s.pos[po + 2] = gz0;
      s.pos[po + 3] = gx0 + s.dx[i] * l; s.pos[po + 4] = gy0 + s.dy[i] * l; s.pos[po + 5] = gz0 + s.dz[i] * l;
      s.meta[mo] = age; s.meta[mo + 1] = 0; s.meta[mo + 2] = w; s.meta[mo + 3] = a;
      s.meta[mo + 4] = age; s.meta[mo + 5] = 1; s.meta[mo + 6] = w; s.meta[mo + 7] = a;
    }
    if (maxW < 1e-3) { s.mesh.visible = false; s.geo.setDrawRange(0, 0); return; }
    uploadRange(s.posAttr, s.count * 6);
    uploadRange(s.metaAttr, s.count * 8);
    s.geo.setDrawRange(0, (s.count - 1) * 6);
    s.mesh.visible = true;
  };

  const dispose = () => {
    for (let i = 0; i < 2; i++) {
      scene.remove(sides[i].mesh);
      sides[i].geo.dispose();
    }
    mat.dispose();
  };

  const clear = () => {
    for (const s of sides) {
      s.init = s.mesh.visible = false;
      s.count = s.head = 0;
      s.geo.setDrawRange(0, 0);
    }
  };
  return { tick, dispose, clear };
}
