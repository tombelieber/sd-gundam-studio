import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4,
} from 'three'
import {clashSite} from './clash-site.mjs'
import {surf} from './water-surf.mjs'
import {rippleField} from './water-ripples.mjs'
import {pilotPressure, seaLevel, MAX_WAVE_RINGS, HARBOUR_WAVE_SPEED, HARBOUR_WAVE_MAX_AGE} from './water-height.mjs'
import {planarMirror} from './water-mirror.mjs'
import {vertexShader,fragmentShader} from './water-shader.mjs'
import {bubbles,capillaries,edgeDistance,shoreWidth,shoreDepth,shoreRadius} from './water-textures.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

const WATER_SPECTRUM = [
  [8.62, 0.36, 0.079, 0.13], [6.34, 3.94, 0.061, 3.52],
  [5.37, 2.12, 0.051, 4.32], [4.53, 5.44, 0.046, 1.72],
  [3.75, 1.08, 0.033, 5.86], [2.83, 2.89, 0.028, 2.51],
  [2.13, 4.81, 0.021, 0.65], [1.67, 6.14, 0.014, 3.95],
].map(([len, theta, amp, phase]) => {
  const k = 2 * Math.PI / len
  return { dx: Math.cos(theta), dz: Math.sin(theta), k, amp, phase, omega: Math.sqrt(9.81 / 5 * k) }
})

function mirrorRendererShim(renderer, rt) {
  if (!rt || renderer?.extensions?.has) return renderer
  return new Proxy(renderer, {
    get(target, prop) {
      if (prop === 'extensions') return { has: () => true }
      if (prop === 'state') return target.state ?? { buffers: { depth: { setMask() {} } } }
      const val = target[prop]
      return typeof val === 'function' ? val.bind(target) : val
    },
    set(target, prop, value) {
      target[prop] = value
      return true
    },
  })
}

function makeWaterNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, vec2, vec3, vec4, float, mat2, mat3,
    abs, clamp, cos, dFdx, dFdy, dot, exp, floor, fract,
    length, max, min, mix, modelWorldMatrix, normalize, pow,
    reflect, refract, sign, sin, smoothstep, sqrt,
    cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    equirectUV, positionGeometry, texture, varyingProperty,
  } = TSL

  const bindU = (holder, fallback = 0) => {
    const node = TSL.uniform(holder.value ?? fallback)
    if (holder && typeof holder === 'object' && 'value' in holder) {
      const prevDesc = Object.getOwnPropertyDescriptor(holder, 'value')
      if (!prevDesc || prevDesc.configurable) {
        let cur = holder.value
        Object.defineProperty(holder, 'value', {
          configurable: true,
          enumerable: true,
          get() { return prevDesc?.get ? prevDesc.get.call(holder) : cur },
          set(v) {
            cur = v
            if (prevDesc?.set) prevDesc.set.call(holder, v)
            node.value = v !== undefined && v !== null ? v : fallback
          },
        })
      }
    }
    return node
  }
  const bindBool = holder => {
    const node = TSL.uniform(holder.value ? 1.0 : 0.0)
    if (holder && typeof holder === 'object' && 'value' in holder) {
      const prevDesc = Object.getOwnPropertyDescriptor(holder, 'value')
      if (!prevDesc || prevDesc.configurable) {
        let cur = holder.value
        Object.defineProperty(holder, 'value', {
          configurable: true,
          enumerable: true,
          get() { return prevDesc?.get ? prevDesc.get.call(holder) : cur },
          set(v) {
            cur = v
            if (prevDesc?.set) prevDesc.set.call(holder, v)
            node.value = v ? 1.0 : 0.0
          },
        })
      }
    }
    return node
  }
  const fb = new DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1)
  fb.minFilter = LinearFilter
  fb.magFilter = LinearFilter
  fb.generateMipmaps = false
  fb.matrixAutoUpdate = false
  fb.needsUpdate = true
  // uSky is sampled with explicit mip level; use a filterable mipmapped
  // fallback so WGSLNodeBuilder emits textureSampleLevel + sampler.
  const fbSky = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  fbSky.minFilter = LinearMipmapLinearFilter
  fbSky.magFilter = LinearFilter
  fbSky.generateMipmaps = true
  fbSky.matrixAutoUpdate = false
  fbSky.needsUpdate = true
  // TextureNode clones (.sample/.level/.bias/.grad) set updateType = NONE in
  // setup(), so serve live uniform textures via a getter on the base _value.
  const bindTex = (holder, fallback = fb) => {
    const node = texture(holder.value || fallback)
    Object.defineProperty(node, '_value', {
      configurable: true,
      enumerable: true,
      get() { return holder.value || fallback },
      set() {},
    })
    return node
  }

  const uWind = bindU(uniforms.uWind, new Vector2())
  const uTime = bindU(uniforms.uTime, 0)
  const uRain = bindU(uniforms.uRain, 0)
  const uJet = bindU(uniforms.uJet, new Vector4())
  const uPatch = bindU(uniforms.uPatch, new Vector3())
  const uSun = bindU(uniforms.uSun, new Vector3(0, 1, 0))
  const uCloud = bindU(uniforms.uCloud, 0)
  const uNight = bindU(uniforms.uNight, 0)
  const uFlash = bindU(uniforms.uFlash, 0)
  const uStrike = bindU(uniforms.uStrike, new Vector3())
  const uDrift = bindU(uniforms.uDrift, new Vector2())
  const uMirrorMatrix = bindU(uniforms.uMirrorMatrix)
  const uDepthRow = bindU(uniforms.uDepthRow, new Vector4())
  const uDelta = bindU(uniforms.uDelta, new Vector4())
  const uReflected = bindBool(uniforms.uReflected)
  const uHasSky = bindBool(uniforms.uHasSky)

  // Single pre-allocated 8-ring StorageBufferAttribute (zero BindGroup churn,
  // zero shader recompiles, programsDelta === 0, zero enumerable NodeMaterial props).
  const waveRingStorage = uniforms._wgWaveRingStorage
  const uWaveRings = TSL.storage(waveRingStorage, 'vec4', MAX_WAVE_RINGS * 2).toReadOnly()

  const uField = bindTex(uniforms.uField)
  const uSlopes = bindTex(uniforms.uSlopes)
  const uBubbles = bindTex(uniforms.uBubbles)
  const uEdge = bindTex(uniforms.uEdge)
  const uMirror = bindTex(uniforms.uMirror)
  const uMirrorDepth = bindTex(uniforms.uMirrorDepth)
  const uSky = bindTex(uniforms.uSky, fbSky)

  const vWorld = varyingProperty('vec3', 'vWaterWorld')
  const vWake = varyingProperty('vec3', 'vWaterWake')

  const harbourFade = delta => float(1.0).sub(smoothstep(7.0, 34.0, length(delta)))
  const harbourJet = Fn(([wp, pressure, now]) => {
    const s = clamp(pressure.z, 0.0, 1.0)
    const out = vec4(0.0).toVar()
    If(s.greaterThan(0.0), () => {
      const R = 3.35
      const INV_R2 = 1.0 / (R * R)
      const d = wp.sub(pressure.xy)
      const r2 = dot(d, d)
      const u = r2.mul(INV_R2)
      If(u.lessThan(1.0), () => {
        const spd = clamp(pressure.w, 0.0, 1.0)
        const r = sqrt(r2)
        const m = float(1.0).sub(u)
        const m2 = m.mul(m)
        const baseAmp = float(0.205).mul(s).mul(float(1.0).sub(spd.mul(0.25)))
        const baseH = baseAmp.mul(m2).mul(m).mul(u.mul(5.0).sub(1.0))
        const baseGrad = baseAmp.mul(2.0 * INV_R2).mul(m2).mul(float(8.0).sub(u.mul(20.0)))
        const ripAmp = float(0.295).mul(s).mul(float(1.0).sub(spd.mul(0.30)))
        const phase = r.mul(4.0).sub(now.mul(8.0))
        const sn = sin(phase)
        const cs = cos(phase)
        const ripH = ripAmp.mul(u).mul(m2).mul(sn)
        const ripGrad = ripAmp.mul(INV_R2).mul(m).mul(float(2.0).mul(float(1.0).sub(u.mul(3.0))).mul(sn).add(r.mul(4.0).mul(m).mul(cs)))
        const core = m2.mul(m)
        const rim = u.mul(4.0).mul(m2)
        const crest = float(0.5).add(sn.mul(0.5))
        const jetFoam = s.mul(core.mul(0.06).add(float(0.37).add(spd.mul(0.1)).mul(rim).mul(float(0.65).add(crest.mul(0.35)))))
        out.assign(vec4(baseH.add(ripH), d.mul(baseGrad.add(ripGrad)), jetFoam))
      })
    })
    return out
  })
  const harbourSpectrum = Fn(([xz, t, wind, rain, footprint]) => {
    const speed = max(0.001, length(wind))
    const energy = float(0.47).add(min(1.0, speed.div(15.0)).mul(0.77)).add(rain.mul(0.32))
    const dir = wind.div(speed)
    const acc = vec4(0.0).toVar()
    for (const b of WATER_SPECTRUM) {
      const bDir = vec2(b.dx, b.dz)
      const fade = float(1.0).sub(smoothstep(1.15, 3.14, footprint.mul(b.k)))
      const travel = max(0.0, dot(bDir, dir))
      const amp = float(b.amp).mul(fade).mul(float(0.35).add(travel.mul(travel).mul(0.88)))
      const ang = dot(bDir, xz).mul(b.k).add(b.phase).sub(t.mul(b.omega))
      const s = sin(ang)
      const c = cos(ang)
      acc.addAssign(vec4(
        s.add(s.mul(s).mul(2.0).sub(1.0).mul(0.12)),
        bDir.mul(float(b.k).mul(c).mul(float(1.0).add(s.mul(0.48)))),
        s.mul(b.k),
      ).mul(amp))
    }
    return vec4(seaLevel, 0.0, 0.0, 0.0).add(acc.mul(energy))
  })
  const raindrop = Fn(([uv]) => {
    const cell = floor(uv)
    const h = fract(vec3(cell.x, cell.y, cell.x).mul(vec3(0.1074, 0.1137, 0.0981))).toVar()
    h.addAssign(dot(h, h.yzx.add(24.172)))
    const rnd = fract(h.xxy.add(h.yzz).mul(h.zyx))
    const delta = fract(uv).sub(0.5).add(rnd.xy.sub(0.5).mul(0.21))
    const age = fract(uTime.mul(1.63).add(rnd.z))
    const r = length(delta)
    const f = r.sub(age.mul(0.38)).mul(32.0)
    const env = max(0.0, float(1.0).sub(f.mul(f).mul(0.132))).mul(float(1.0).sub(age))
    return delta.div(max(0.002, r)).mul(env).mul(sin(f.mul(1.37)))
  })
  const skyLight = Fn(([ray]) => {
    const elevation = max(0.018, ray.y)
    const sky = mix(vec3(0.76, 0.86, 0.92), vec3(0.12, 0.4, 0.78), smoothstep(0.0, 0.65, elevation)).toVar()
    If(uHasSky.greaterThan(0.5), () => {
      const euv = equirectUV(ray)
      const ux = fract(euv.x.add(0.308).add(uDrift.x.mul(0.00067)))
      const uy = clamp(euv.y.sub(0.5).mul(0.94248).add(0.544), 0.545, 0.995)
      sky.assign(uSky.sample(vec2(ux, uy)).level(2.0).rgb)
    })
    const sunDot = max(0.0, dot(ray, uSun))
    const dusk = mix(vec3(0.7, 0.204, 0.092), vec3(0.12, 0.12, 0.24), smoothstep(0.02, 0.58, elevation))
      .add(vec3(1.0, 0.43, 0.185).mul(pow(sunDot, 13.0)))
    sky.assign(mix(sky.mul(vec3(0.73, 0.95, 1.04)), dusk, smoothstep(0.04, 0.7, uNight)))
    sky.assign(mix(sky, vec3(0.04, 0.075, 0.15), smoothstep(0.72, 1.0, uNight)))
    sky.assign(mix(sky, vec3(0.085, 0.132, 0.181), uCloud))
    return sky.mul(float(0.49).add(smoothstep(0.01, 0.33, elevation).mul(0.51))).add(vec3(0.14, 0.17, 0.25).mul(uFlash))
  })
  const reflections = Fn(([incoming, n, rough, variance]) => {
    const ray = reflect(incoming, n)
    const result = skyLight(ray).toVar()
    If(uReflected.greaterThan(0.5), () => {
      const p = uMirrorMatrix.mul(vec4(vWorld.x, -3.0, vWorld.z, 1.0)).toVar()
      If(p.w.greaterThanEqual(0.001), () => {
        If(dot(uDelta, uDelta).greaterThan(0.000001), () => {
          const at = p.xy.div(p.w)
          const depth = uMirrorDepth.sample(at).level(0).r
          const ratio = clamp(p.w.mul(dot(uDepthRow, vec4(at, depth, 1.0))), 0.0, 1.0)
          p.addAssign(uDelta.mul(float(1.0).sub(ratio)))
        })
        const shear = cameraViewMatrix.mul(vec4(n.x, 0.0, n.z, 0.0)).xy
        const face = dot(n.xz, incoming.xz)
        const bend = vec2(
          shear.x.negate().mul(float(0.024).sub(incoming.y.mul(0.113))),
          face.mul(0.232).add(shear.y.mul(0.132)),
        )
        const uvCoord = p.xy.div(max(0.001, p.w)).add(bend)
        const margin = min(uvCoord, vec2(1.0).sub(uvCoord))
        const coverage = smoothstep(0.0, 0.043, min(margin.x, margin.y))
        const lod = float(0.44).add(rough.mul(0.56)).add(min(1.39, variance.mul(14.0)))
        const mirror = uMirror.sample(uvCoord).level(lod).rgb.toVar()
        const diffuse = float(0.42).mul(smoothstep(0.16, 0.92, uNight))
        If(diffuse.greaterThan(0.001), () => {
          const blur = vec2(0.0, float(0.005).add(rough.mul(0.005)))
          const spill = uMirror.sample(uvCoord.add(blur)).level(lod.add(1.0)).rgb
            .add(uMirror.sample(uvCoord.sub(blur)).level(lod.add(1.0)).rgb)
          mirror.assign(mix(mirror, spill.mul(0.5), diffuse))
        })
        const radiance = dot(mirror, vec3(0.25, 0.62, 0.13))
        mirror.divAssign(float(1.0).add(max(0.0, radiance.sub(1.6)).mul(0.16)))
        result.assign(coverage.greaterThanEqual(0.999).select(mirror, mix(result, mirror, coverage)))
      })
    })
    return result
  })
  const filteredSun = Fn(([ndh, variance, rough, footprint]) => {
    const pixel = footprint.div(footprint.add(0.31))
    const spread = float(0.107).mul(min(0.19, variance)).add(pixel.mul(mix(0.00026, 0.0026, rough)))
    const a = vec2(float(0.012).add(rough.mul(rough).mul(0.021)), float(0.054).add(rough.mul(0.067)))
    const a2 = a.mul(a).add(spread)
    const h2 = min(1.0, ndh.mul(ndh))
    const d = vec2(1.0).sub(h2).add(a2.mul(h2))
    const halo = float(0.14).add(rough.mul(0.17))
    const core = float(1.0).sub(halo).div(float(1.0).add(variance.mul(2.8)).add(pixel.mul(0.55)))
    const weights = vec2(core, halo.add(float(0.3).mul(float(1.0).sub(halo).sub(core))))
    return float(0.318309886).mul(dot(weights, a2.div(d.mul(d))))
  })
  const transmission = Fn(([n, ray, crest, eddy, edge]) => {
    const incident = refract(uSun.negate(), n, 0.7502)
    const eye = refract(ray, n, 0.7502)
    const path = float(1.84).sub(crest.mul(1.36)).mul(float(1.0).div(max(0.43, incident.y.negate())).add(float(1.0).div(max(0.49, eye.y.negate()))))
    const trans = exp(vec3(-0.97, -0.53, -0.44).mul(path))
    const forward = pow(max(0.0, dot(uSun, ray)), 4.0)
    const scatter = mix(vec3(0.033, 0.084, 0.079), vec3(0.046, 0.122, 0.097), eddy.add(edge.mul(0.1)))
      .mul(float(0.56).add(max(0.0, dot(n, uSun)).mul(0.31)).add(crest.mul(0.49)))
      .add(trans.mul(vec3(0.049, 0.137, 0.164)).mul(float(0.36).add(forward.mul(1.86))))
    return scatter.mul(float(1.0).sub(uCloud.mul(0.61))).mul(float(1.0).sub(uNight.mul(0.78))).add(vec3(0.027, 0.034, 0.045).mul(uFlash))
  })
  const reflectedStrike = Fn(([worldPoint, normal, incoming]) => {
    const out = vec3(0.0).toVar()
    If(uFlash.greaterThan(0.005), () => {
      const N = normalize(normal)
      const I = normalize(incoming)
      const ndv = max(dot(N, I).negate(), 0.0)
      const R = reflect(I, N)
      const dRx = dFdx(R)
      const dRy = dFdy(R)
      const aa = clamp(dot(dRx, dRx).add(dot(dRy, dRy)), 0.0, 0.35)
      const toStrike = uStrike.xz.sub(worldPoint.xz)
      const dist2 = max(dot(toStrike, toStrike), 1.0)
      const distXZ = sqrt(dist2)
      const dirXZ = toStrike.div(distXZ)
      const rHoriz = max(length(R.xz), 1e-4)
      const azCos = dot(R.xz.div(rHoriz), dirXZ)
      const az2 = float(2.0).mul(max(float(1.0).sub(azCos), 0.0))
      const hitY = worldPoint.y.sub(uStrike.y).add(distXZ.mul(R.y.div(rHoriz)))
      const vSoft = max(8.0, distXZ.mul(sqrt(aa)))
      const vMask = smoothstep(vSoft.negate(), vSoft, hitY).mul(float(1.0).sub(smoothstep(float(190.0).sub(vSoft), float(190.0).add(vSoft), hitY)))
      const hT = clamp(hitY.div(190.0), 0.0, 1.0)
      const vProfile = mix(1.0, 0.32, hT.mul(hT))
      const v0 = float(0.00035).add(float(6.25).div(dist2))
      const e0 = v0.add(aa)
      const v1 = float(0.0045).add(float(196.0).div(dist2))
      const e1 = v1.add(aa)
      const v2 = float(0.045).add(float(1764.0).div(dist2))
      const e2 = v2.add(aa)
      const l0 = exp(az2.mul(-0.5).div(e0)).mul(sqrt(v0.div(e0)))
      const l1 = exp(az2.mul(-0.5).div(e1)).mul(sqrt(v1.div(e1)))
      const l2 = exp(az2.mul(-0.5).div(e2)).mul(sqrt(v2.div(e2)))
      const f = float(1.0).sub(min(ndv, 1.0))
      const f2 = f.mul(f)
      const fresnel = float(0.02).add(f2.mul(f2).mul(f).mul(0.98))
      const mask = smoothstep(0.0, 0.06, ndv).mul(smoothstep(0.0, 0.08, N.y)).mul(smoothstep(0.0, 0.02, R.y)).mul(smoothstep(0.0, 0.2, azCos))
      const spec = vec3(0.86, 0.80, 1.0).mul(l0.mul(0.55)).add(vec3(0.62, 0.50, 0.98).mul(l1.mul(0.28).add(l2.mul(0.08))))
      out.assign(spec.mul(fresnel.mul(vMask).mul(vProfile).mul(mask).mul(max(uFlash, 0.0)).div(float(1.0).add(dist2.mul(4.0e-6)))))
    })
    return out
  })
  const windCrest = Fn(([compression, slope, gale, band, grain, pixel]) => {
    const fine = float(1.0).div(float(1.0).add(pixel.mul(5.0)))
    const r = grain.sub(0.5).mul(fine)
    const b = band.sub(0.5)
    const lip = slope.add(0.055)
    const span = float(0.044).add(pixel.mul(0.115))
    const cVal = smoothstep(float(0.248).sub(span), float(0.248).add(span), compression.sub(lip.mul(lip).mul(4.45)).add(b.mul(0.19)).add(r.mul(0.081)))
    const crest = cVal.mul(cVal).mul(smoothstep(0.2, 0.62, band.add(r.mul(0.32)))).div(float(1.0).add(pixel.mul(2.2)))
    const streak = smoothstep(float(0.22).sub(pixel.mul(0.08)), float(0.78).add(pixel.mul(0.08)), band)
    const pores = mix(0.46, smoothstep(0.28, 0.74, grain), fine)
    const mid = float(0.32).sub(gale.mul(0.07))
    const width = float(0.14).add(pixel.mul(0.1))
    const sheet = smoothstep(mid.sub(width), mid.add(width), compression.add(slope.mul(0.8)).add(b.mul(0.16)).add(r.mul(0.08)))
      .mul(streak).mul(pores).mul(float(0.58).sub(crest.mul(0.32))).div(float(1.0).add(pixel.mul(0.5)))
    return vec2(crest, sheet).mul(smoothstep(0.29, 0.86, gale))
  })

  const material = new WebGPU.MeshBasicNodeMaterial({ fog: true })
  material.vertexNode = Fn(() => {
    const p = positionGeometry.add(modelWorldMatrix[3].xyz).toVar()
    const jet = harbourJet(p.xz, uJet, uTime)
    const impLift = float(0.0).toVar()
    const impSlope = vec2(0.0).toVar()
    const impFoam = float(0.0).toVar()
    TSL.Loop({ start: 0, end: MAX_WAVE_RINGS, type: 'int', condition: '<' }, ({ i }) => {
      const pos = uWaveRings.element(i.mul(2))
      const cfg = uWaveRings.element(i.mul(2).add(1))
      If(cfg.y.greaterThan(0.5).and(pos.z.greaterThanEqual(0.0)).and(pos.z.lessThan(HARBOUR_WAVE_MAX_AGE)), () => {
        const d = p.xz.sub(pos.xy)
        const r2 = dot(d, d)
        If(r2.lessThan(57600.0), () => {
          const r = sqrt(r2)
          const wl = max(2.0, cfg.x)
          const front = cfg.z.mul(pos.z)
          const u = r.sub(front).div(wl)
          If(abs(u).lessThan(2.0), () => {
            const hu = u.mul(0.5)
            const om = max(0.0, float(1.0).sub(hu.mul(hu)))
            const env = om.mul(om).div(float(1.0).add(pos.z.mul(0.45)))
            const phase = u.mul(3.14159265)
            const cs = cos(phase)
            const sn = sin(phase)
            const ae = pos.w.mul(env)
            impLift.addAssign(ae.mul(cs))
            impFoam.addAssign(ae.mul(max(0.0, cs.mul(0.8).add(abs(sn).mul(0.25)))))
            If(r.greaterThan(0.25), () => {
              const sMag = ae.negate().mul(float(3.14159265).div(wl)).mul(sn)
              impSlope.addAssign(d.div(r).mul(sMag))
            })
          })
        })
      })
    })
    const height = harbourSpectrum(p.xz, uTime, uWind, uRain, float(0.0)).x.add(jet.x).add(impLift).toVar()
    const wake = jet.yzw.add(vec3(impSlope, impFoam)).toVar()
    If(uPatch.z.greaterThan(0.0), () => {
      const fuv = p.xz.sub(uPatch.xy).mul(uPatch.z)
      const edge = min(fuv, vec2(1.0).sub(fuv))
      const weight = smoothstep(0.016, 0.11, min(edge.x, edge.y))
      const fld = uField.sample(fuv).level(0.0)
      height.addAssign(clamp(fld.a.sub(0.501961).mul(0.138), -0.024, 0.024).mul(weight))
      wake.addAssign(vec3(fld.rg.sub(0.501961).mul(0.5183), fld.b.mul(0.135)).mul(weight))
    })
    const fade = harbourFade(p.xz.sub(cameraPosition.xz))
    p.y.assign(mix(-3.0, height, fade))
    vWorld.assign(p)
    vWake.assign(wake.mul(fade))
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1.0))
  })()
  material.colorNode = Fn(() => {
    const xz = vWorld.xz
    const rawRay = vWorld.sub(cameraPosition)
    const dist = max(length(rawRay), 0.001)
    const ray = rawRay.div(dist)
    const dx = dFdx(xz)
    const dy = dFdy(xz)
    const footprint = max(length(dx), length(dy))
    const speed = max(length(uWind), 0.001)
    const wind = clamp(speed.div(15.0), 0.0, 1.0)
    const dir = uWind.div(speed)
    const rough = float(0.22).add(wind.mul(0.42)).add(uRain.mul(0.36))
    const swell = vWake.toVar()
    If(footprint.lessThan(4.4), () => {
      swell.addAssign(harbourSpectrum(xz, uTime, uWind, uRain, footprint).yzw)
    })
    const current = uSlopes.sample(xz.sub(uDrift.mul(0.83)).mul(0.0027)).bias(2.0)
    const low = uSlopes.sample(xz.sub(uDrift.mul(1.54)).mul(vec2(0.018, 0.011)).add(current.rg.sub(0.5).mul(0.145)))
    const windFrame = mat2(0.943, 0.333, -0.333, 0.943)
    const crossFrame = mat2(0.84, -0.543, 0.543, 0.84)
    const local = xz.add(low.rg.sub(0.5).mul(0.54)).add(current.rg.sub(0.5).mul(1.25))
    const train = uSlopes.sample(windFrame.mul(local.sub(uDrift.mul(0.84))).mul(vec2(0.044, 0.019))).bias(-0.44)
    const chop = uSlopes.sample(windFrame.mul(local.sub(uDrift)).mul(vec2(0.146, 0.058))).bias(-0.67)
    const cap = uSlopes.sample(crossFrame.mul(local.sub(uDrift.mul(0.57))).mul(vec2(0.32, 0.165))).bias(-0.58)
    const ripple = xz.add(train.rg.sub(0.5).mul(0.145))
    const lace = uSlopes.sample(crossFrame.mul(ripple.add(uDrift.mul(0.27))).mul(vec2(0.81, 0.29))).bias(-0.24)
    const fine = uSlopes.sample(windFrame.mul(ripple.sub(uDrift.mul(0.14))).mul(vec2(2.12, 0.89))).bias(0.15).rg.sub(0.5)
    const exposure = smoothstep(0.17, 0.84, current.a.mul(0.55).add(low.a.mul(0.45)))
    const slopeBase = windFrame.mul(train.rg.sub(0.5).mul(vec2(0.18, 0.087)).add(chop.rg.sub(0.5).mul(vec2(0.36, 0.196))))
      .add(current.rg.sub(0.5).mul(0.125).mul(smoothstep(0.21, 2.0, footprint)))
      .add(low.rg.sub(0.5).mul(0.165))
      .add(crossFrame.mul(cap.rg.sub(0.5)).mul(0.235))
    const glitter = crossFrame.mul(lace.rg.sub(0.5)).add(windFrame.mul(fine).mul(0.87))
    const slope = slopeBase.add(glitter.mul(0.153)).mul(float(0.78).add(exposure.mul(0.46))).toVar()
    If(uRain.greaterThan(0.01).and(dist.lessThan(24.0)), () => {
      const drip = raindrop(xz.mul(1.6)).add(raindrop(xz.mul(2.34).add(37.6)))
      slope.addAssign(drip.mul(uRain).mul(0.21).mul(float(1.0).sub(smoothstep(8.0, 24.0, dist))))
    })
    const edge = uEdge.sample(xz.div(vec2(shoreWidth, shoreDepth)).add(0.5)).bias(-0.5).r
    const wall = float(1.0).sub(edge).mul(shoreRadius)
    const rawGrad = dy.yx.mul(dFdx(wall)).sub(dx.yx.mul(dFdy(wall)))
    slope.assign(slope.mul(float(0.74).add(rough.mul(0.61))).add(swell.xy))
    const surge = float(0.0).toVar()
    If(edge.greaterThan(0.0), () => {
      const det = dx.x.mul(dy.y).sub(dx.y.mul(dy.x))
      const grad = rawGrad.mul(vec2(1.0, -1.0)).mul(sign(det)).div(max(0.000001, length(rawGrad)))
      const run = wall.mul(2.9).sub(uTime.mul(2.18)).add(low.a.mul(3.8)).add(swell.z.mul(2.4))
      const washAmt = edge.mul(edge).mul(float(0.56).add(abs(dot(grad, dir)).mul(0.44)))
      const impact = float(0.45).add(sin(run).mul(0.39)).add(sin(run.mul(0.71).add(chop.a.mul(4.0))).mul(0.27))
      surge.assign(washAmt.mul(float(0.39).add(rough.mul(0.34)).add(impact.mul(0.57))))
      slope.addAssign(grad.mul(washAmt).mul(cos(run)).mul(float(0.074).add(rough.mul(0.105))))
    })
    const n = normalize(vec3(slope.x.negate(), 1.0, slope.y.negate()))
    const nx = dFdx(n)
    const ny = dFdy(n)
    const variance = dot(nx, nx).add(dot(ny, ny))
    const viewDot = dot(ray.negate(), n)
    const facing = min(1.0, float(0.5).mul(viewDot.add(sqrt(viewDot.mul(viewDot).add(rough.mul(0.009))))))
    const fresnel = float(0.022).add(pow(float(1.0).sub(facing), 5.0).mul(0.88))
    const ridge = swell.z.add(train.a.sub(0.5).mul(0.158)).add(chop.a.sub(0.5).mul(0.198))
    const crest = smoothstep(-0.19, 0.28, ridge.add(cap.a.sub(0.5).mul(0.163)).add(lace.a.sub(0.5).mul(0.107)).sub(dot(dir, slope).mul(0.35)))
    const body = transmission(n, ray, crest, current.a, edge).toVar()
    const reflected = reflections(ray, n, rough, variance)
    const dusk = smoothstep(0.04, 0.7, uNight).mul(float(1.0).sub(smoothstep(0.72, 1.0, uNight)))
    body.mulAssign(mix(vec3(1.0), vec3(1.39, 0.85, 0.91), dusk))
    const reflMix = min(0.94, float(0.100).add(fresnel.mul(0.779)).add(uNight.mul(0.161)).sub(dusk.mul(0.18)))
    const col = mix(body, reflected.mul(float(0.98).add(uCloud.mul(0.20)).add(uNight.mul(0.30)).sub(dusk.mul(0.228))), reflMix).toVar()
    const rippled = ridge.mul(0.097).sub(dot(dir, glitter.mul(0.49).add(slope.mul(0.20))))
    const scatter = smoothstep(0.061, 0.48, rippled)
    const air = mix(vec3(0.084, 0.112, 0.114), vec3(0.078, 0.083, 0.091), uCloud)
    col.addAssign(air.mul(scatter).mul(float(1.0).sub(uNight.mul(0.96))).mul(float(0.74).add(fresnel.mul(0.26))))
    col.mulAssign(float(1.0).sub(edge.mul(edge).mul(0.32)))

    const hVec = normalize(uSun.sub(ray))
    const spec = filteredSun(max(0.0, dot(n, hVec)), variance, rough, footprint)
    const moon = smoothstep(0.72, 1.0, uNight)
    const warmth = mix(mix(vec3(1.0, 0.89, 0.69), vec3(1.0, 0.68, 0.45), uNight), vec3(0.57, 0.74, 1.0).mul(0.48), moon)
    const light = max(0.0, dot(n, uSun))
    const lit = smoothstep(0.012, 0.145, light).mul(float(1.0).sub(uCloud.mul(0.986))).mul(float(1.0).sub(uNight.mul(0.59))).toVar()
    const exposed = smoothstep(0.022, 0.31, dot(reflected, vec3(0.25, 0.62, 0.13)))
    lit.mulAssign(mix(1.0, float(0.066).add(exposed.mul(0.934)), smoothstep(0.44, 0.72, uNight)))
    col.addAssign(warmth.mul(spec).mul(float(0.009).add(fresnel.mul(0.073))).mul(lit))
    col.addAssign(reflectedStrike(vWorld, n, ray).mul(3.2))

    const flow = xz.sub(uDrift.mul(0.42)).add(cap.gr.sub(0.5).mul(0.23)).add(lace.rg.sub(0.5).mul(0.09)).add(swell.xy.mul(0.36))
    const dxFlow = dFdx(flow)
    const dyFlow = dFdy(flow)
    const grain = cap.a.sub(0.5).mul(0.5).add(lace.a.sub(0.5).mul(0.53))
    const seam = surge.add(edge.mul(ridge.mul(0.63).add(grain.mul(0.8)))).toVar()
    const front = dot(dir, swell.xy).add(train.r.sub(0.5).mul(0.18)).add(chop.r.sub(0.5).mul(0.093))
    const froth = windCrest(ridge, front, rough, exposure.mul(0.54).add(train.a.mul(0.46)), float(0.5).add(grain), min(1.0, footprint.mul(0.23)))
      .mul(float(1.0).sub(smoothstep(18.0, 158.0, dist)))
    If(dist.lessThan(590.0).and(froth.x.add(froth.y).greaterThan(0.0).or(seam.greaterThan(0.208))), () => {
      const cell = vec2(0.186, 0.128)
      const pockets = uBubbles.sample(windFrame.mul(flow).mul(cell)).grad(windFrame.mul(dxFlow).mul(cell).mul(0.801), windFrame.mul(dyFlow).mul(cell).mul(0.801))
      const pores = uBubbles.sample(crossFrame.mul(flow).mul(0.61)).grad(crossFrame.mul(dxFlow).mul(0.542), crossFrame.mul(dyFlow).mul(0.542))
      const noise = pockets.b.sub(0.5).mul(0.18)
      const bubblesV = pockets.r.mul(0.54).add(pores.r.mul(0.46))
      const density = clamp(float(0.14).add(bubblesV).add(grain.add(noise).mul(0.38)).add(pores.g.sub(0.46).mul(0.55)), 0.0, 1.0)
      seam.addAssign(noise.mul(0.8))
      const breaker = smoothstep(0.57, 1.01, seam)
      const film = smoothstep(0.28, 0.87, seam).mul(0.32).add(froth.y.mul(0.56))
      const foam = clamp(max(froth.x.mul(0.80), breaker).add(film).mul(density).mul(1.32), 0.0, 0.9).mul(float(1.0).sub(smoothstep(124.0, 590.0, dist)))
      const white = mix(vec3(0.57, 0.76, 0.83), warmth, lit.mul(0.38))
      const spark = bubblesV.mul(lit).mul(light).mul(float(0.15).add(min(1.0, spec.mul(0.031))))
      col.assign(mix(col, white.mul(max(0.085, float(0.86).sub(uCloud.mul(0.41)).sub(uNight.mul(0.64)).add(uFlash.mul(0.31)).add(spark))), foam))
    })
    return col
  })()
  material.userData.tslUniforms = uniforms
  return material
}

// A single grid covering the horizon with vertex density concentrated where
// displacements, wakes and rain rings are visible from a low chase camera.
const spacing = 3/16
function seaGrid(coarseMobile = false) {
  const segs = coarseMobile ? 80 : 160
  const half = segs / 2
  const scale = coarseMobile ? 2 : 1
  const geometry = new PlaneGeometry(2, 2, segs, segs)
  const pos = geometry.attributes.position
  // Integer stations lock close vertices to the sea floor during a pan.
  // Beyond 34 units the surface continues in the fragment shader alone.
  const expand = x => {
    const i = Math.round(Math.abs(x) * half) * scale
    const d = i<=48 ? i*spacing : i<=64 ? 9+(i-48)*.375 : i<=76 ? 15+(i-64)*.75 :
      i<=79 ? 24+(i-76)*3.5 : 3650
    return Math.sign(x)*d
  }
  for (let i=0; i<pos.count; i++) pos.setXYZ(i, expand(pos.getX(i)), 0, -expand(pos.getY(i)))
  geometry.deleteAttribute('normal')
  geometry.deleteAttribute('uv')
  return geometry
}

export function water(scene,renderer,pacer=null,options=null) {
  const coarseMobile = !!options?.coarseMobile
  const rt = tslRt()
  const mirrorRenderer = mirrorRendererShim(renderer, rt)
  const reflection = planarMirror(scene,mirrorRenderer,seaLevel,true,pacer,{coarseMobile,throttle:options?.mirrorThrottle??null})
  const field = rippleField()
  const drift = new Vector2(), wind = new Vector2()
  const waveRingPos = Array.from({ length: MAX_WAVE_RINGS }, () => new Vector4())
  const waveRingCfg = Array.from({ length: MAX_WAVE_RINGS }, () => new Vector4(8, 0, HARBOUR_WAVE_SPEED, 0))
  const waveRingFlat = new Float32Array(MAX_WAVE_RINGS * 8)
  const waveRingStorage = rt ? new rt.WebGPU.StorageBufferAttribute(waveRingFlat, 4) : null
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.fog),
    uSlopes:{value:capillaries()}, uBubbles:{value:bubbles()}, uEdge:{value:edgeDistance()},
    uMirror:{value:reflection.texture}, uMirrorMatrix:{value:reflection.matrix},
    uMirrorDepth:{value:reflection.depth}, uDepthRow:{value:reflection.depthRow},
    uDelta:{value:reflection.delta}, uReflected:{value:false}, uSky:{value:null}, uHasSky:{value:false},
    uField:{value:field.texture}, uPatch:{value:field.region},
    uJet:{value:new Vector4()}, uSun:{value:new Vector3()}, uTime:{value:0}, uRain:{value:0}, uCloud:{value:0},
    uStrike:{value:new Vector3()}, uFlash:{value:0}, uNight:{value:0}, uWind:{value:wind}, uDrift:{value:drift},
    uWaveRingPos:{value:waveRingPos}, uWaveRingCfg:{value:waveRingCfg},
    _wgWaveRingStorage: waveRingStorage,
  }
  const breakers = surf(scene,mirrorRenderer,uniforms)
  const material = rt ? makeWaterNodeMaterial(rt, uniforms) : new ShaderMaterial({uniforms,vertexShader,fragmentShader,fog:true})
  if (waveRingStorage) delete uniforms._wgWaveRingStorage

  function setWaveRings(rings, simTime = 0) {
    let dirty = false
    for (let i = 0; i < MAX_WAVE_RINGS; i++) {
      const r = rings && i < rings.length ? rings[i] : null
      const active = r && (r.active || (r.flags & 1)) ? 1 : 0
      const age = active
        ? (Number.isFinite(r.ageSec) ? r.ageSec
          : Number.isFinite(r.birthTime) ? (simTime - r.birthTime)
          : Number.isFinite(r.birthTick) ? (simTime - r.birthTick / 60)
          : -1)
        : -1
      const valid = active && age >= 0 && age < HARBOUR_WAVE_MAX_AGE ? 1 : 0
      const ox = valid ? (r.x || 0) : 0
      const oz = valid ? (r.z || 0) : 0
      const amp = valid ? (r.amplitude || 0) : 0
      const wl = valid ? Math.max(2, r.wavelength || 8) : 8
      const spd = valid ? (r.speed || HARBOUR_WAVE_SPEED) : HARBOUR_WAVE_SPEED
      const fl = valid ? (r.flags || 1) : 0
      const vp = waveRingPos[i], vc = waveRingCfg[i]
      if (vp.x !== ox || vp.y !== oz || vp.z !== (valid ? age : 0) || vp.w !== amp ||
          vc.x !== wl || vc.y !== valid || vc.z !== spd || vc.w !== fl) {
        vp.set(ox, oz, valid ? age : 0, amp)
        vc.set(wl, valid, spd, fl)
        const o = i * 8
        waveRingFlat[o] = ox
        waveRingFlat[o + 1] = oz
        waveRingFlat[o + 2] = valid ? age : 0
        waveRingFlat[o + 3] = amp
        waveRingFlat[o + 4] = wl
        waveRingFlat[o + 5] = valid
        waveRingFlat[o + 6] = spd
        waveRingFlat[o + 7] = fl
        dirty = true
      }
    }
    if (dirty && waveRingStorage) waveRingStorage.needsUpdate = true
  }
  const mesh = new Mesh(seaGrid(coarseMobile),material)
  mesh.name = 'Victoria Harbour • wave field'
  mesh.frustumCulled = false
  mesh.userData.noReflection = true
  mesh.renderOrder = 5
  scene.add(mesh)
  let quality = 2, last
  const previous = new Vector2()
  const mirrorQuality = q => (coarseMobile && q <= 1 ? 0 : q)

  function update(t,dt,camera,weather,state,me,pressure) {
    const p = camera.position
    const inInlandClash = Boolean(state?.clash && p.y < 48)
    if (state?.harbourWaves) setWaveRings(state.harbourWaves, Number.isFinite(state.time) ? state.time : t)
    if(pressure)uniforms.uJet.value.copy(pressure)
    else pilotPressure(uniforms.uJet.value, me)
    const auxBusy = Boolean(scene.userData?.shadowBusyFrame || scene.userData?.mirrorBusyFrame || scene.userData?.pacerBusyFrame)
    const crowdHeavy = (scene.userData?.crowdPilots ?? 0) > 18
    if (!inInlandClash && quality>0 && (!coarseMobile || quality>1 || p.y<12)) field.update(t,dt,state,me,camera,auxBusy,crowdHeavy)
    else field.clear()
    const {sun,rain,windX,windZ,lightning,night,cloud} = weather
    uniforms.uSun.value.copy(sun)
    uniforms.uTime.value = t
    uniforms.uRain.value = rain
    uniforms.uCloud.value = cloud
    uniforms.uFlash.value = lightning
    if(weather.strike)uniforms.uStrike.value.copy(weather.strike)
    uniforms.uNight.value = night
    wind.set(windX, windZ)
    // Integrate in game time. Rendering the same instant twice for a replay
    // must not scroll the capillaries over a frozen wave or move a foam edge.
    if (last === undefined || t<last) drift.copy(wind).multiplyScalar(t*.109)
    else {
      const step = (t-last)*.109*.5
      drift.addScaledVector(previous,step).addScaledVector(wind,step)
    }
    previous.copy(wind)
    last = t
    const sky = scene.environment
    uniforms.uHasSky.value = !!sky && !sky.isCubeTexture && !sky.isRenderTargetTexture
    uniforms.uSky.value = uniforms.uHasSky.value ? sky : null

    mesh.position.set(Math.round(p.x/spacing)*spacing,0,Math.round(p.z/spacing)*spacing)
    mesh.updateMatrixWorld()
    // In the centre of the deck or inside the inland Kowloon Clash canyon (below
    // rooftop skyline height), skip a second full-scene planar mirror pass for hidden sea.
    const onDeck = (Math.abs(p.x)<32 && Math.abs(p.z)<48 && p.y<8) || inInlandClash
    breakers.update(camera,onDeck ? 0 : quality)
    // Gate full-scene planar mirror off on coarse/mobile q<=1 GPUs; sky/env fallback remains active.
    reflection.update(t,camera,onDeck ? 0 : mirrorQuality(quality))
    uniforms.uReflected.value = reflection.active
  }

  return {
    update, reflection, mirrorQuality, impacts:field.impacts, clear:field.clear, setWaveRings,
    setQuality(q) { quality = q },
    dispose() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      uniforms.uEdge.value.dispose()
      uniforms.uBubbles.value.dispose()
      uniforms.uSlopes.value.dispose()
      breakers.dispose()
      field.dispose()
      reflection.dispose()
    },
  }
}
