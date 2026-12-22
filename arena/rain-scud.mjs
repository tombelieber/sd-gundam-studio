const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeScudNodeMaterial(THREE, rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, Loop, If, Discard, vec2, vec3, vec4, float, int,
    dot, floor, fract, length, max, min, mix, mod, normalize, pow, smoothstep,
    attribute, cameraViewMatrix, cameraProjectionMatrix, positionGeometry, uv,
    uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const uTime = bindU(uniforms.uTime, 0)
  const uStorm = bindU(uniforms.uStorm, 0)
  const uCloud = bindU(uniforms.uCloud, 0)
  const uRain = bindU(uniforms.uRain, 0)
  const uNight = bindU(uniforms.uNight, 0)
  const uLightning = bindU(uniforms.uLightning, 0)
  const uSun = bindU(uniforms.uSun, new THREE.Vector3(0.4, 0.7, 0.5).normalize())
  const uWind = bindU(uniforms.uWind, new THREE.Vector2(1, 0.3))
  const uCam = bindU(uniforms.uCam, new THREE.Vector3())

  const vUv = varyingProperty('vec2', 'vScudUv')
  const vWorld = varyingProperty('vec3', 'vScudWorld')
  const vSeed = varyingProperty('vec4', 'vScudSeed')
  const vDepth = varyingProperty('float', 'vScudDepth')
  const vRing = varyingProperty('float', 'vScudRing')

  const hashScud = Fn(([pIn]) => {
    const p = fract(pIn.mul(0.1031)).toVar()
    p.addAssign(dot(p, p.yzx.add(33.33)))
    return fract(p.x.add(p.y).mul(p.z))
  })
  const scudNoise = Fn(([p]) => {
    const i = floor(p)
    const f0 = fract(p)
    const f = f0.mul(f0).mul(float(3.0).sub(f0.mul(2.0)))
    const a = mix(hashScud(i), hashScud(i.add(vec3(1, 0, 0))), f.x)
    const b = mix(hashScud(i.add(vec3(0, 1, 0))), hashScud(i.add(vec3(1, 1, 0))), f.x)
    const c = mix(hashScud(i.add(vec3(0, 0, 1))), hashScud(i.add(vec3(1, 0, 1))), f.x)
    const d = mix(hashScud(i.add(vec3(0, 1, 1))), hashScud(i.add(vec3(1, 1, 1))), f.x)
    return mix(mix(a, b, f.y), mix(c, d, f.y), f.z)
  })
  const fbm = Fn(([pIn]) => {
    const p = pIn.toVar()
    const v = float(0.0).toVar()
    const amp = float(0.5).toVar()
    Loop(int(4), () => {
      v.addAssign(amp.mul(scudNoise(p)))
      p.assign(p.mul(2.03).add(vec3(17.1, 31.7, 11.3)))
      amp.mulAssign(0.5)
    })
    return v
  })

  const mat = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    forceSinglePass: true, fog: false,
  })
  mat.vertexNode = Fn(() => {
    const aPos = attribute('aPos', 'vec3')
    const aSize = attribute('aSize', 'vec2')
    const aSeed = attribute('aSeed', 'vec4')
    const pos = positionGeometry
    const driftU = aPos.xz.add(uWind.mul(aSeed.y.mul(0.16))).add(720.0)
    const drift = driftU.sub(floor(driftU.div(1440.0)).mul(1440.0)).sub(720.0)
    const r = length(drift)
    vRing.assign(smoothstep(220.0, 275.0, r).mul(float(1.0).sub(smoothstep(655.0, 720.0, r))))
    const center = vec3(drift.x, aPos.y, drift.y)
    const right = vec3(cameraViewMatrix[0].x, cameraViewMatrix[1].x, cameraViewMatrix[2].x)
    const up = normalize(mix(vec3(cameraViewMatrix[0].y, cameraViewMatrix[1].y, cameraViewMatrix[2].y), vec3(0.0, 1.0, 0.0), 0.35))
    const world = center.add(right.mul(pos.x.mul(aSize.x))).add(up.mul(pos.y.mul(aSize.y)))
    const mv = cameraViewMatrix.mul(vec4(world, 1.0))
    vWorld.assign(world)
    vDepth.assign(mv.z.negate())
    vUv.assign(uv())
    vSeed.assign(aSeed)
    return cameraProjectionMatrix.mul(mv)
  })()
  const out = Fn(() => {
    const q = vUv.mul(2.0).sub(1.0)
    const env = float(1.0).sub(smoothstep(0.12, 1.0, length(vec2(q.x, q.y.mul(1.15).sub(0.1)))))
    If(env.mul(vRing).lessThanEqual(0.001).or(vDepth.lessThan(35.0)), () => { Discard() })
    const wp = vWorld.mul(0.017).sub(vec3(uWind.x, 0.0, uWind.y).mul(0.0027)).add(vec3(vSeed.x, 0.0, vSeed.x.mul(0.7)))
    const n = fbm(wp)
    const n2 = fbm(wp.mul(2.15).add(vec3(0.0, uTime.mul(-0.025), 0.0)))
    const cut = mix(0.56, 0.25, uCloud)
    const dens = smoothstep(cut, cut.add(0.38), n.mul(0.74).add(n2.mul(0.26)).add(env.mul(0.45)).sub(0.24)).mul(env).mul(vSeed.z)
    const baseFade = smoothstep(2.0, 18.0, vWorld.y).mul(smoothstep(0.0, 0.22, vUv.y))
    const soft = baseFade.mul(smoothstep(35.0, 125.0, vDepth)).mul(vRing)
    const alpha = dens.mul(soft).mul(uStorm).mul(0.665)
    If(alpha.lessThan(0.005), () => { Discard() })
    const vDir = normalize(vWorld.sub(uCam))
    const ground = mix(0.24, 1.0, smoothstep(0.05, 0.72, vUv.y))
    const wetBase = mix(vec3(0.09, 0.11, 0.15), vec3(0.025, 0.035, 0.055), max(uRain, uNight))
    const topCol = mix(mix(vec3(0.58, 0.62, 0.68), vec3(0.16, 0.2, 0.27), uRain.mul(0.72)), vec3(0.05, 0.08, 0.13), uNight)
    const col = mix(wetBase, topCol, ground.mul(float(0.52).add(n.mul(0.48)))).toVar()
    const sunAlign = max(dot(vDir, uSun), 0.0)
    const silver = pow(sunAlign, 6.0).mul(0.9).add(pow(sunAlign, 2.0).mul(0.18)).mul(float(1.0).sub(dens.mul(0.72))).mul(float(1.0).sub(uNight))
    col.addAssign(vec3(1.0, 0.96, 0.88).mul(silver).mul(float(1.15).sub(uRain.mul(0.45))))
    col.assign(mix(col, vec3(0.092, 0.141, 0.188), smoothstep(140.0, 570.0, vDepth).mul(0.69)))
    col.addAssign(vec3(0.38, 0.35, 0.52).mul(uLightning).mul(float(0.18).add(n.mul(0.21))))
    return vec4(col, min(alpha, 0.92))
  })()
  mat.colorNode = out.rgb
  mat.opacityNode = out.a
  mat.userData.tslUniforms = uniforms
  return mat
}

export function scud(THREE, scene) {
  const N = 46;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const aPos = new Float32Array(N * 3), aSize = new Float32Array(N * 2), aSeed = new Float32Array(N * 4);
  let s = 1337;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < N; i++) {
    const t = (i + rnd()) / N;
    const ang = i * 2.3999632 + (rnd() - 0.5) * 0.35;
    const dist = 220 + Math.pow(t, 0.88) * 500;
    const harbourBias = 0.85 + 0.15 * Math.abs(Math.sin(ang));
    const r = Math.min(720, Math.max(220, dist * harbourBias));
    aPos.set([Math.cos(ang) * r, 24 + rnd() * 55, Math.sin(ang) * r], i * 3);
    aSize.set([105 + rnd() * 122, 41 + rnd() * 61], i * 2);
    aSeed.set([rnd() * 6.2832, 0.7 + rnd() * 0.6, 0.75 + rnd() * 0.5, rnd()], i * 4);
  }
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(aPos, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(aSize, 2));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 4));
  geo.instanceCount = N;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 45, 0), 920);
  const uniforms = {
    uTime: { value: 0 }, uStorm: { value: 0 }, uCloud: { value: 0 }, uRain: { value: 0 },
    uNight: { value: 0 }, uLightning: { value: 0 },
    uSun: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
    uWind: { value: new THREE.Vector2(1, 0.3) }, uCam: { value: new THREE.Vector3() }
  };
  const vertexShader = `
    in vec3 aPos; in vec2 aSize; in vec4 aSeed;
    uniform float uTime; uniform vec2 uWind;
    out vec2 vUv; out vec3 vWorld; out vec4 vSeed; out float vDepth; out float vRing;
    void main() {
      vec2 drift = aPos.xz + uWind * aSeed.y * 0.16;
      drift = mod(drift + 720.0, 1440.0) - 720.0;
      float r = length(drift);
      vRing = smoothstep(220.0, 275.0, r) * (1.0 - smoothstep(655.0, 720.0, r));
      vec3 center = vec3(drift.x, aPos.y, drift.y);
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = normalize(mix(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), vec3(0.0, 1.0, 0.0), 0.35));
      vWorld = center + right * (position.x * aSize.x) + up * (position.y * aSize.y);
      vec4 mv = viewMatrix * vec4(vWorld, 1.0);
      vDepth = -mv.z; vUv = uv; vSeed = aSeed;
      gl_Position = projectionMatrix * mv;
    }`;
  const fragmentShader = `
    precision highp float;
    uniform float uTime, uStorm, uCloud, uRain, uNight, uLightning;
    uniform vec3 uSun, uCam; uniform vec2 uWind;
    in vec2 vUv; in vec3 vWorld; in vec4 vSeed; in float vDepth; in float vRing;
    out vec4 fragColor;
    float hashScud(vec3 p) {
      p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float scudNoise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hashScud(i), hashScud(i + vec3(1,0,0)), f.x), mix(hashScud(i + vec3(0,1,0)), hashScud(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hashScud(i + vec3(0,0,1)), hashScud(i + vec3(1,0,1)), f.x), mix(hashScud(i + vec3(0,1,1)), hashScud(i + vec3(1,1,1)), f.x), f.y),
        f.z);
    }
    float fbm(vec3 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) { v += a * scudNoise(p); p = p * 2.03 + vec3(17.1, 31.7, 11.3); a *= 0.5; }
      return v;
    }
    void main() {
      vec2 q = vUv * 2.0 - 1.0;
      float env = 1.0-smoothstep(0.12, 1.0, length(vec2(q.x, q.y * 1.15 - 0.1)));
      if (env*vRing<=.001 || vDepth<35.) discard;
      vec3 wp = vWorld * 0.017 - vec3(uWind.x, 0.0, uWind.y) * 0.0027 + vec3(vSeed.x, 0.0, vSeed.x * 0.7);
      float n = fbm(wp), n2 = fbm(wp * 2.15 + vec3(0.0, -uTime * 0.025, 0.0));
      float cut = mix(0.56, 0.25, uCloud);
      float dens = smoothstep(cut, cut + 0.38, n * 0.74 + n2 * 0.26 + env * 0.45 - 0.24) * env * vSeed.z;
      float baseFade = smoothstep(2.0, 18.0, vWorld.y) * smoothstep(0.0, 0.22, vUv.y);
      float soft = baseFade * smoothstep(35.0, 125.0, vDepth) * vRing;
      float alpha = dens * soft * uStorm * 0.665;
      if (alpha < 0.005) discard;
      vec3 vDir = normalize(vWorld - uCam);
      float ground = mix(0.24, 1.0, smoothstep(0.05, 0.72, vUv.y));
      vec3 wetBase = mix(vec3(0.09, 0.11, 0.15), vec3(0.025, 0.035, 0.055), max(uRain, uNight));
      vec3 topCol = mix(mix(vec3(0.58, 0.62, 0.68), vec3(0.16, 0.2, 0.27), uRain * 0.72), vec3(0.05, 0.08, 0.13), uNight);
      vec3 col = mix(wetBase, topCol, ground * (0.52 + 0.48 * n));
      float sunAlign = max(dot(vDir, uSun), 0.0);
      float silver = (pow(sunAlign, 6.0) * 0.9 + pow(sunAlign, 2.0) * 0.18) * (1.0 - dens * 0.72) * (1.0 - uNight);
      col += vec3(1.0, 0.96, 0.88) * silver * (1.15 - uRain * 0.45);
      // Distant banks take on the background air before blending over the towers.
      col = mix(col, vec3(.092,.141,.188), .69 * smoothstep(140., 570.,vDepth));
      col += vec3(.38,.35,.52) * uLightning * (.18 + .21*n);
      fragColor = vec4(col, min(alpha, 0.92));
    }`;
  const rt = tslRt();
  const mat = rt ? makeScudNodeMaterial(THREE, rt, uniforms) : new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Harbour scud';
  mesh.renderOrder = 25;
  mat.forceSinglePass = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  return {
    update(t, w, camera, quality, drift) {
      const cloud = w?.cloud ?? 0, rain = w?.rain ?? 0;
      const storm = Math.min(1, Math.max(0, (cloud - 0.18) * 1.1 + rain * 0.65));
      mesh.visible = quality > 0 && rain > .02 && storm > 0.001;
      if (!mesh.visible) return;
      uniforms.uTime.value = t;
      uniforms.uStorm.value = storm * Math.min(1, rain*3.2);
      uniforms.uCloud.value = cloud;
      uniforms.uRain.value = rain;
      uniforms.uNight.value = w?.night ?? 0;
      uniforms.uLightning.value = w?.lightning ?? 0;
      uniforms.uWind.value.copy(drift);
      if (w?.sun) uniforms.uSun.value.copy(w.sun).normalize();
      if (camera?.position) uniforms.uCam.value.copy(camera.position);
    },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); }
  };
}
