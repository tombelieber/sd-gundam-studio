import * as T from 'three'
import { sprayMap } from './terrain-sprig.mjs'

const R3 = [0, 1, 2]
const R2 = [0, 1]
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
const norm3 = (x, y, z) => {
  const l = Math.hypot(x, y, z) || 1
  return [x / l, y / l, z / l]
}

const boughDefs = [
  [0.20, 0.48, 0.15, 0.04, 1.03, 6, 0.40],
  [1.46, 0.48, 0.01, -0.10, 0.99, 5, -0.45],
  [2.44, 0.46, 0.25, 0.12, 1.02, 5, 0.55],
  [3.70, 0.41, 0.05, -0.05, 0.84, 4, -0.65],
  [5.14, 0.45, 0.30, 0.18, 0.96, 5, 0.25]
]

const outerSlots = [
  [0.05, 0.24, 0.14, 0.60, 0.47, 0.15, 0.12, 0.05, 0.01],
  [-0.36, 0.66, -0.26, 0.53, 0.45, 0.16, 0.06, -0.04, 0.08],
  [0.60, 0.34, 0.40, 0.51, 0.44, 0.14, 0.09, 0.01, 0.04],
  [-0.62, 0.18, -0.36, 0.49, 0.42, 0.13, 0.10, 0.02, -0.02],
  [0.24, 0.82, 0.22, 0.49, 0.44, 0.15, 0.04, -0.05, 0.11],
  [-0.28, 0.06, -0.20, 0.48, 0.42, 0.11, 0.11, 0.04, -0.05]
]

const leaderSpecs = [
  [-0.14, 0.48, -0.10, 0.46, 1.15, 0.16, 0.58, 0.46, 0.13, 0.02, 5.0],
  [-0.17, 0.45, -0.12, 3.56, 0.78, -0.32, 0.53, 0.45, 0.14, 0.06, 5.0],
  [-0.11, 0.46, -0.15, 5.42, 0.86, 0.28, 0.51, 0.44, 0.14, 0.05, 5.0],
  [-0.18, 0.43, -0.04, 2.12, 0.72, -0.22, 0.49, 0.43, 0.13, 0.06, 5.0],
  [0.16, 0.46, 0.13, 4.18, 1.06, -0.18, 0.54, 0.45, 0.13, 0.03, 5.8],
  [0.20, 0.43, 0.16, 0.82, 0.72, 0.34, 0.51, 0.44, 0.14, 0.06, 5.8]
]

function buildGeometry() {
  const [pos, nrm, uv, col, bough, idx] = [[], [], [], [], [], []]
  let vBase = 0
  let sIdx = 0

  const addSpray = (rx, ry, rz, lx, ly, lz, az, pitch, roll, len, wid, arch, droop, bid, bTint) => {
    const [h0, h1, h2, h3] = [hash(sIdx * 7 + 1), hash(sIdx * 7 + 2), hash(sIdx * 7 + 3), hash(sIdx * 7 + 4)]
    const [cp, sp, ca, sa, cr, sr] = [Math.cos(pitch), Math.sin(pitch), Math.cos(az), Math.sin(az), Math.cos(roll), Math.sin(roll)]
    const [fx, fy, fz] = [ca * cp, sp, sa * cp]
    const [u0x, u0y, u0z] = [-ca * sp, cp, -sa * sp]
    const [sx, sy, sz] = [sa * cr + u0x * sr, u0y * sr, -ca * cr + u0z * sr]
    const [ux, uy, uz] = [u0x * cr - sa * sr, u0y * cr, u0z * cr + ca * sr]
    const tile = (sIdx + (h0 > 0.5 ? 1 : 0)) & 3
    const [tCol, tRow, flipU] = [tile & 1, tile >> 1, (sIdx & 1) === 1]
    const [twist, sweep, sprayStep] = [(h1 - 0.5) * 0.14, (h2 - 0.5) * 0.14, 0.84 + h3 * 0.32]
    const [coolShift, phase] = [bTint * 0.06 + (h0 - 0.5) * 0.14, h2 * 6.2832]

    for (const j of R3) {
      const t = j * 0.5
      const taper = j === 0 ? 0.62 : j === 1 ? 1.04 : 0.72
      const vLocal = 0.015 + t * 0.97
      const dCurv = arch * Math.PI * Math.cos(t * Math.PI) - 2 * droop * t
      for (const i of R3) {
        const s = i - 1
        const lat = s * wid * 0.5 * taper + sweep * t * t * wid
        const fwd = t * len
        const curv = arch * len * Math.sin(t * Math.PI) - droop * len * t * t - (0.14 + 0.05 * t) * wid * s * s + twist * s * t * wid
        const [px, py, pz] = [rx + fx * fwd + sx * lat + ux * curv, ry + fy * fwd + sy * lat + uy * curv, rz + fz * fwd + sz * lat + uz * curv]
        const pn = norm3(ux - fx * dCurv * 0.55 - sx * s * 0.34, uy - fy * dCurv * 0.55 - sy * s * 0.34, uz - fz * dCurv * 0.55 - sz * s * 0.34)
        const dl = norm3(px - lx, py - ly, pz - lz)
        const dc = norm3(px, py + 0.12, pz)
        const bn = norm3(dl[0] * 0.54 + dc[0] * 0.24 + pn[0] * 0.30, dl[1] * 0.54 + dc[1] * 0.24 + pn[1] * 0.30 + 0.48 + 0.18 * t, dl[2] * 0.54 + dc[2] * 0.24 + pn[2] * 0.30)
        const hN = Math.max(0, Math.min(1, (py + 0.14) / 1.22))
        const rN = Math.max(0, Math.min(1, (Math.hypot(px, py, pz) - 0.48) / 0.62))
        const ao = Math.max(0.14, Math.min(1, 0.18 + 0.36 * t + 0.24 * hN + 0.28 * rN))
        const sh = 1 - ao
        const v = (0.44 + 0.68 * ao) * sprayStep
        const uLocal = 0.015 + (flipU ? 1 - i * 0.5 : i * 0.5) * 0.97
        pos.push(px, py, pz)
        nrm.push(bn[0], bn[1], bn[2])
        uv.push((tCol + uLocal) * 0.5, (tRow + vLocal) * 0.5)
        col.push(v * (0.83 - 0.18 * sh - coolShift), v * (0.97 - 0.06 * sh + coolShift * 0.4), v * (1.16 + 0.36 * sh + coolShift * 1.4))
        bough.push(bid, t, ao, phase)
      }
    }

    for (const j of R2) {
      for (const i of R2) {
        const a = vBase + j * 3 + i
        if (i === 0) idx.push(a, a + 3, a + 4, a, a + 4, a + 1)
        else idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
      }
    }
    vBase += 9
    sIdx += 1
  }

  boughDefs.forEach(([baz, rad, by, pBias, rScale, cnt, bTint], b) => {
    const [bx, bz] = [Math.cos(baz) * rad, Math.sin(baz) * rad]
    const [lx, ly, lz] = [bx * 0.65, by - 0.14, bz * 0.65]
    outerSlots.slice(0, cnt).forEach(([dAz, pitch, roll, len, wid, arch, droop, offR, offY], k) => {
      const [h0, h1, h2] = [hash(b * 19 + k * 5 + 3), hash(b * 19 + k * 5 + 7), hash(b * 19 + k * 5 + 11)]
      const az = baz + dAz + (h0 - 0.5) * 0.22
      const p = Math.max(0.05, pitch + pBias + (h1 - 0.5) * 0.14)
      const [r, l, w] = [roll + (h2 - 0.5) * 0.24, len * rScale * (0.93 + h0 * 0.12), wid * (0.93 + h1 * 0.14)]
      addSpray(bx + Math.cos(az) * offR, by + offY + (h2 - 0.5) * 0.04, bz + Math.sin(az) * offR, lx, ly, lz, az, p, r, l, w, arch, droop, b, bTint)
    })
  })

  for (const [rx, ry, rz, az, pitch, roll, len, wid, arch, droop, bid] of leaderSpecs) {
    addSpray(rx, ry, rz, rx * 0.4, ry - 0.22, rz * 0.4, az, pitch, roll, len, wid, arch, droop, bid, 0.75)
  }

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  geo.setAttribute('aBough', new T.Float32BufferAttribute(bough, 4))
  geo.setIndex(idx)
  return geo
}

const VERT_HEAD = `attribute vec4 aBough; uniform vec4 uBreeze, uSun; varying vec2 vLeaf; varying vec3 vSunV;`
const VERT_BODY = `vec3 instPos = vec3(0.0);
#ifdef USE_INSTANCING
  instPos = instanceMatrix[3].xyz;
#endif
float tp = dot(instPos, vec3(0.37, 0.71, 0.53));
float bp = tp + aBough.x * 2.17;
vec3 jit = vec3(sin(bp), sin(bp * 1.43 + 1.1) * 0.72, cos(bp * 0.89 + 2.3));
transformed += jit * (0.04 + 0.065 * aBough.y) * smoothstep(0.22, 0.95, length(transformed));
vec3 wDir = vec3(uBreeze.x, 0.0, uBreeze.y);
#ifdef USE_INSTANCING
  float invS = 1.0 / max(length(instanceMatrix[0].xyz), 0.001);
  vec3 bLoc = vec3(dot(instanceMatrix[0].xyz, wDir), dot(instanceMatrix[1].xyz, wDir), dot(instanceMatrix[2].xyz, wDir)) * invS;
#else
  vec3 bLoc = wDir;
#endif
float tip = aBough.y * aBough.y;
float wMag = length(uBreeze.xy);
float wPh = uBreeze.z * (1.65 + wMag * 8.5) + tp * 1.9 + aBough.x * 1.35 + aBough.w;
float gust = 0.65 + 0.42 * sin(uBreeze.z * 0.85 + tp + aBough.x) + 0.28 * sin(wPh * 1.73);
transformed += bLoc * (gust * (0.30 + 1.45 * tip));
transformed.y += (sin(wPh * 2.55 + position.x * 3.1) * (0.008 + wMag * 0.45) - wMag * 0.32) * tip;
vLeaf = aBough.yz;
vSunV = normalize((viewMatrix * vec4(uSun.xyz, 0.0)).xyz);`

const FRAG_HEAD = `uniform vec4 uSun; varying vec2 vLeaf; varying vec3 vSunV;`
const FRAG_BODY = `normal = normalize(vNormal);
float lum = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
float leafHi = clamp((lum - 0.64) * 2.8, -1.0, 1.0);
vec2 gL = clamp(vec2(dFdx(lum), dFdy(lum)) * 3.4, -0.30, 0.30);
vec3 refU = abs(normal.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
normal = normalize(normal + vec3(gL.x, gL.y, 0.0) * 0.75 + normalize(cross(refU, normal)) * (leafHi * 0.24));
float ndl = dot(normal, vSunV);
float side = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
float ctr = mix(0.68, 1.32, smoothstep(0.46, 0.80, lum));
diffuseColor.rgb *= mix(vec3(0.84, 0.95, 1.18), vec3(1.04, 1.03, 0.97), side * (0.35 + 0.65 * vLeaf.y)) * ctr;
vec3 viewV = normalize(vViewPosition);
float glint = pow(max(dot(normal, normalize(vSunV + viewV)), 0.0001), 14.0) * smoothstep(0.18, 0.82, ndl) * smoothstep(0.38, 1.0, vLeaf.x) * smoothstep(0.58, 0.82, lum);
float back = (pow(max(dot(viewV, -vSunV), 0.0001), 2.5) * 0.75 + max(-ndl, 0.0) * 0.25) * (0.30 + 0.70 * vLeaf.x) * smoothstep(0.45, 0.80, lum);
totalEmissiveRadiance += (diffuseColor.rgb * vec3(1.12, 1.36, 0.72) * (back * 0.38) + (diffuseColor.rgb * 0.65 + vec3(0.016, 0.022, 0.018)) * (glint * 0.75)) * uSun.w;`

export function boughs(max, breeze, sunlight) {
  const map = sprayMap()
  const uB = breeze || { value: new T.Vector4() }
  const uS = sunlight || { value: new T.Vector4(0.4, 0.85, 0.34, 1) }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let mat
  if (rt) {
    const { TSL, WebGPU } = rt
    const uBreeze = TSL.uniform(uB.value)
    uBreeze.onUpdate(() => { uBreeze.value = uB.value; return uBreeze.value }, TSL.NodeUpdateType.OBJECT)
    const uSun = TSL.uniform(uS.value)
    uSun.onUpdate(() => { uSun.value = uS.value; return uSun.value }, TSL.NodeUpdateType.OBJECT)
    const aBough = TSL.attribute('aBough', 'vec4')
    const vLeaf = aBough.yz.toVarying('vBoughLeaf')
    const vSunV = TSL.normalize(TSL.cameraViewMatrix.mul(TSL.vec4(uSun.xyz, 0.0)).xyz).toVarying('vBoughSunV')
    mat = new WebGPU.MeshLambertNodeMaterial({ map, side: T.DoubleSide, vertexColors: false, alphaTest: 0.48, depthWrite: true })
    mat.customProgramCacheKey = () => 'upland-boughs-v1'
    mat.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const p = TSL.positionGeometry.toVar()
      const instPos = TSL.vec3(0.0).toVar()
      const wDir = TSL.vec3(uBreeze.x, 0.0, uBreeze.y)
      const bLoc = wDir.toVar()
      let im = null
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const c0 = im.element(0).xyz, c1 = im.element(1).xyz, c2 = im.element(2).xyz, c3 = im.element(3).xyz
        instPos.assign(c3)
        const invS = TSL.float(1.0).div(TSL.max(TSL.length(c0), 0.001))
        bLoc.assign(TSL.vec3(TSL.dot(c0, wDir), TSL.dot(c1, wDir), TSL.dot(c2, wDir)).mul(invS))
      }
      const tp = TSL.dot(instPos, TSL.vec3(0.37, 0.71, 0.53))
      const bp = tp.add(aBough.x.mul(2.17))
      const jit = TSL.vec3(TSL.sin(bp), TSL.sin(bp.mul(1.43).add(1.1)).mul(0.72), TSL.cos(bp.mul(0.89).add(2.3)))
      p.addAssign(jit.mul(TSL.float(0.04).add(aBough.y.mul(0.065))).mul(TSL.smoothstep(0.22, 0.95, TSL.length(p))))
      const tip = aBough.y.mul(aBough.y)
      const wMag = TSL.length(uBreeze.xy)
      const wPh = uBreeze.z.mul(TSL.float(1.65).add(wMag.mul(8.5))).add(tp.mul(1.9)).add(aBough.x.mul(1.35)).add(aBough.w)
      const gust = TSL.float(0.65).add(TSL.sin(uBreeze.z.mul(0.85).add(tp).add(aBough.x)).mul(0.42)).add(TSL.sin(wPh.mul(1.73)).mul(0.28))
      p.addAssign(bLoc.mul(gust.mul(TSL.float(0.30).add(tip.mul(1.45)))))
      p.y.addAssign(TSL.sin(wPh.mul(2.55).add(TSL.positionGeometry.x.mul(3.1))).mul(TSL.float(0.008).add(wMag.mul(0.45))).sub(wMag.mul(0.32)).mul(tip))
      return im ? im.mul(TSL.vec4(p, 1.0)).xyz : p
    })()
    const samp = TSL.texture(map, TSL.uv())
    const lum = TSL.dot(samp.rgb, TSL.vec3(0.299, 0.587, 0.114))
    const ndl = TSL.dot(TSL.normalView, vSunV)
    const side = TSL.clamp(ndl.mul(0.5).add(0.5), 0.0, 1.0)
    const ctr = TSL.mix(0.68, 1.32, TSL.smoothstep(0.46, 0.80, lum))
    const tinted = samp.rgb.mul(TSL.vertexColor().rgb).mul(TSL.mix(TSL.vec3(0.84, 0.95, 1.18), TSL.vec3(1.04, 1.03, 0.97), side.mul(TSL.float(0.35).add(vLeaf.y.mul(0.65))))).mul(ctr)
    mat.colorNode = TSL.vec4(tinted, samp.a)
    const viewV = TSL.normalize(TSL.positionView.negate())
    const glint = TSL.pow(TSL.max(TSL.dot(TSL.normalView, TSL.normalize(vSunV.add(viewV))), 0.0001), 14.0)
      .mul(TSL.smoothstep(0.18, 0.82, ndl)).mul(TSL.smoothstep(0.38, 1.0, vLeaf.x)).mul(TSL.smoothstep(0.58, 0.82, lum))
    const back = TSL.pow(TSL.max(TSL.dot(viewV, vSunV.negate()), 0.0001), 2.5).mul(0.75).add(TSL.max(ndl.negate(), 0.0).mul(0.25))
      .mul(TSL.float(0.30).add(vLeaf.x.mul(0.70))).mul(TSL.smoothstep(0.45, 0.80, lum))
    mat.emissiveNode = tinted.mul(TSL.vec3(1.12, 1.36, 0.72)).mul(back.mul(0.38)).add(tinted.mul(0.65).add(TSL.vec3(0.016, 0.022, 0.018)).mul(glint.mul(0.75))).mul(uSun.w)
    mat.userData.uniforms = { uBreeze: uB, uSun: uS }
  } else {
    mat = new T.MeshLambertMaterial({ map, side: T.DoubleSide, vertexColors: true, alphaTest: 0.48, depthWrite: true })
    mat.customProgramCacheKey = () => 'upland-boughs-v1'
    mat.onBeforeCompile = (s) => {
      s.uniforms.uBreeze = uB
      s.uniforms.uSun = uS
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + FRAG_BODY)
    }
  }
  mat.addEventListener('dispose', () => map.dispose())
  const mesh = new T.InstancedMesh(buildGeometry(), mat, max)
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.name = 'Upland branches'
  mesh.userData.noReflection = true
  return mesh
}
