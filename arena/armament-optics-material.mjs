import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import {
  bindUniformProxy,
  createNodeMaterial,
  tslBand,
  tslHash11,
  tslMask,
  tslSmoothNoise1
} from './tsl-helpers.mjs'

// A gallery beam leaves the frame. A playable beam may reach a wall 600 m
// away. Keep its original nozzle profile, then collimate the fan and carry
// the centreline to the finite hit instead of fading out a quarter early.
function focus(source){
  return source
    .replace('.138*x+', '.138*x/(1.+.224*x*scale)+')
    .replace('.051*x+', '.051*x/(1.+.105*x*scale)+')
    .replace('float front=1.-smoothstep(.53,1.,u);',
      'float front=1.-smoothstep(.993,1.,u);')
    .replace('smoothstep(.764,.995,u)', 'smoothstep(.994,1.,u)')
}

function mirrorUniform(src, fallback = 0, type) {
  const { WebGPU, TSL } = requireTslRuntime()
  const raw = src && typeof src === 'object' && 'value' in src ? src.value : fallback
  const node = type ? TSL.uniform(raw, type) : TSL.uniform(raw)
  const isObj = raw && typeof raw === 'object' && (
    raw.isVector2 || raw.isVector3 || raw.isVector4 || raw.isColor ||
    raw.isMatrix3 || raw.isMatrix4 || raw.isTexture || Array.isArray(raw)
  )
  if (!isObj && src && typeof src === 'object' && 'value' in src) {
    const desc = Object.getOwnPropertyDescriptor(src, 'value')
    if (!desc || desc.configurable) {
      let cur = src.value
      Object.defineProperty(src, 'value', {
        configurable: true,
        enumerable: true,
        get() { return node.value },
        set(v) { cur = v; node.value = v }
      })
      node.value = cur
    }
  }
  void WebGPU
  return node
}

function applyStudioExposure(rgbNode, alphaNode, uRadiance) {
  const { TSL } = requireTslRuntime()
  const { vec3, max, clamp, smoothstep, float } = TSL
  const rgb = max(vec3(0, 0, 0), rgbNode)
  const peak = max(rgb.r, max(rgb.g, rgb.b))
  const dye = rgb.div(max(0.0001, peak))
  const hueBase = dye.mul(float(0.13).add(dye.mul(0.87)))
  const jade = clamp(dye.g.sub(max(dye.b, dye.r)).mul(1.46), 0, 1)
  const hue = vec3(
    hueBase.r.mul(float(1).sub(jade.mul(0.19))),
    hueBase.g,
    hueBase.b.add(jade.mul(0.238))
  )
  const light = peak.mul(float(0.46).add(smoothstep(0, 0.87, peak).mul(0.54))).div(float(1).add(peak.mul(0.166)))
  return TSL.vec4(hue.mul(light).mul(uRadiance), clamp(alphaNode, 0, 1))
}

export function copyBlendProps(srcMat, dstMat) {
  const { WebGPU } = requireTslRuntime()
  let usedConstantAlpha = false
  const remapFactor = (v) => {
    if (v === 213 || v === T.ConstantAlphaFactor) {
      usedConstantAlpha = true
      // Three.js r185 WebGPURenderer maps ConstantColorFactor to `'constant'` without
      // invoking passEncoder.setBlendConstant(), so constant alpha evaluates as 0.0.
      // Use OneFactor so alpha coverage accumulates cleanly on WebGPU.
      return WebGPU.OneFactor
    }
    if (v === 214 || v === T.OneMinusConstantAlphaFactor) {
      usedConstantAlpha = true
      return WebGPU.OneMinusSrcAlphaFactor
    }
    return v
  }
  for (const k of ['transparent', 'depthWrite', 'depthTest', 'side', 'blending', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'forceSinglePass']) {
    if (k in srcMat && srcMat[k] !== undefined && srcMat[k] !== null) {
      dstMat[k] = (k === 'blendSrc' || k === 'blendDst' || k === 'blendSrcAlpha' || k === 'blendDstAlpha')
        ? remapFactor(srcMat[k])
        : srcMat[k]
    }
  }
  if (usedConstantAlpha) {
    const a = Number.isFinite(srcMat.blendAlpha) ? srcMat.blendAlpha : 1
    dstMat.blendColor = new WebGPU.Color(a, a, a)
    let alphaVal = a
    Object.defineProperty(dstMat, 'blendAlpha', {
      configurable: true,
      enumerable: true,
      get() { return dstMat.blendColor ? dstMat.blendColor.r : alphaVal },
      set(next) {
        const v = Number.isFinite(next) ? next : 1
        alphaVal = v
        if (dstMat.blendColor?.setRGB) dstMat.blendColor.setRGB(v, v, v)
        else dstMat.blendColor = new WebGPU.Color(v, v, v)
      }
    })
  } else {
    if (srcMat.blendColor?.isColor) {
      dstMat.blendColor = dstMat.blendColor?.copy
        ? dstMat.blendColor.copy(srcMat.blendColor)
        : new WebGPU.Color(srcMat.blendColor.r, srcMat.blendColor.g, srcMat.blendColor.b)
    }
    if (srcMat.blendAlpha !== undefined && srcMat.blendAlpha !== null) {
      dstMat.blendAlpha = srcMat.blendAlpha
    }
  }
  if (dstMat.blending === WebGPU.CustomBlending) {
    if (dstMat.blendSrcAlpha === null || dstMat.blendSrcAlpha === undefined) dstMat.blendSrcAlpha = dstMat.blendSrc ?? WebGPU.OneFactor
    if (dstMat.blendDstAlpha === null || dstMat.blendDstAlpha === undefined) dstMat.blendDstAlpha = dstMat.blendDst ?? WebGPU.OneMinusSrcAlphaFactor
  }
  dstMat.toneMapped = false
}

function attachSightMask(mat, clipNode, mesh = null) {
  const { WebGPU, TSL } = requireTslRuntime()
  const vec = new WebGPU.Vector2(1, 0)
  const uFanSight = TSL.uniform(vec)
  const applyFade = (rgba) => {
    const ray = clipNode.xy.mul(TSL.vec2(TSL.max(1, uFanSight.x), 1)).div(TSL.max(clipNode.z, 0.0001))
    const centre = TSL.float(1).sub(TSL.smoothstep(0.085 * 0.085, 0.285 * 0.285, TSL.dot(ray, ray)))
    return rgba.mul(TSL.float(1).sub(centre.mul(uFanSight.y).mul(0.922)))
  }
  // WebGPURenderer invokes object.onBeforeRender (NOT material.onBeforeRender).
  const sync = () => {
    const fs = mat.uniforms?.fanSight?.value
    if (fs) {
      uFanSight.value.set(Number(fs.x) || 1, Number(fs.y) || 0)
    }
  }
  const prevMatHook = mat.userData?._wgBeforeRender
  if (!mat.userData) mat.userData = {}
  mat.userData._wgBeforeRender = () => {
    prevMatHook?.()
    sync()
  }
  if (mesh) {
    const prevMesh = mesh.onBeforeRender
    mesh.onBeforeRender = (...args) => {
      sync()
      prevMesh?.(...args)
    }
  }
  return applyFade
}

function upgradeMeshMaterialToTSL(mesh, uRadiance) {
  const old = mesh.material
  if (!old) return
  if (old.isNodeMaterial) {
    // Allow legacy string-patchers (e.g. sightMask.attach) to read/write without throwing.
    if (old.vertexShader === undefined) old.vertexShader = ''
    if (old.fragmentShader === undefined) old.fragmentShader = ''
    // Keep photons.js / pre-built TSL NodeMaterials synced with rig.gain & _wgBeforeRender hooks.
    const rad = old.uniforms?.radiance
    const matHook = old.userData?._wgBeforeRender
    if ((rad && rad.isUniformNode) || typeof matHook === 'function') {
      const prev = mesh.onBeforeRender
      mesh.onBeforeRender = (...args) => {
        if (rad && rad.isUniformNode) rad.value = uRadiance.value
        old.userData?._wgBeforeRender?.()
        prev?.(...args)
      }
    }
    return
  }
  const { WebGPU, TSL } = requireTslRuntime()
  const {
    Fn, If, Discard, float, vec2, vec3, vec4, attribute, varying, uniform, uv,
    mix, clamp, smoothstep, step, abs, sign, floor, fract, mod,
    min, max, pow, sqrt, exp, sin, cos, atan, dot, cross, normalize, length, fwidth,
    cameraViewMatrix, cameraProjectionMatrix, modelViewMatrix, modelNormalMatrix,
    positionLocal, select
  } = TSL

  const oldU = old.uniforms || {}
  const mat = createNodeMaterial('base')
  copyBlendProps(old, mat)
  const proxyExtras = { radiance: uRadiance }

  const name = mesh.name || ''
  if (name === 'Colour ribbon') {
    const uOrigin = mirrorUniform(oldU.origin, new WebGPU.Vector3())
    const uAxis = mirrorUniform(oldU.axis, new WebGPU.Vector3(0, 0, 1))
    const uSpan = mirrorUniform(oldU.span, new WebGPU.Vector2(1, 1))
    const uEdge = mirrorUniform(oldU.edge, new WebGPU.Vector3(0.2, 1, 0.7))
    const uTint = mirrorUniform(oldU.tint, new WebGPU.Vector3(0.7, 1, 0.9))
    const uAir = mirrorUniform(oldU.air, new WebGPU.Vector4())
    const uLight = mirrorUniform(oldU.light, new WebGPU.Vector4())
    const uPhase = mirrorUniform(oldU.phase, new WebGPU.Vector4())
    const uSeed = mirrorUniform(oldU.seed, 0)
    const uScale = mirrorUniform(oldU.scale, 1)
    const uAperture = mirrorUniform(oldU.aperture, 1)
    const vPaper = varying(vec2(0, 0), 'vRibbonPaper')

    mat.vertexNode = Fn(() => {
      const base = cameraViewMatrix.mul(vec4(uOrigin, 1)).xyz
      const fwd = cameraViewMatrix.mul(vec4(uAxis, 0)).xyz
      const rawSide = cross(fwd, base.negate())
      const side = normalize(select(dot(rawSide, rawSide).greaterThan(1e-7), rawSide, vec3(0, 1, 0)))
      const p = vec2(uv().x, uv().y.mul(2).sub(1))
      vPaper.assign(p)
      const pt = base.add(fwd.mul(uSpan.x.mul(p.x))).add(side.mul(uSpan.y.mul(p.y).mul(uAperture)))
      return cameraProjectionMatrix.mul(vec4(pt, 1))
    })()

    mat.fragmentNode = Fn(() => {
      const u = vPaper.x
      const x = u.mul(uSpan.x).div(max(uScale, 1e-4))
      const y = vPaper.y.mul(uSpan.y).div(max(uScale, 1e-4))
      const tick = uAir.x
      const rush = uAir.z
      const strength = uLight.x
      const heat = uLight.y
      const tail = uLight.z
      const pulse = uPhase.x
      const ruby = uPhase.y
      const rose = uPhase.z
      const veil = uPhase.w
      const t = tick.mul(27).add(uSeed)
      const k = float(1).sub(smoothstep(0, 0.097, x))
      const speed = x.mul(4.1).sub(t)
      const group = sin(speed.add(sin(speed.mul(0.85).add(2)).mul(0.63))).add(sin(speed.mul(1.82)).mul(0.45))
      const wave = sin(x.mul(18).sub(t.mul(3.2)).add(sign(y))).mul(sin(x.mul(8.1).sub(t.mul(0.6))))
      const aura = exp(x.mul(-0.93))
      const wid = float(0.036).add(heat.mul(0.008)).add(rush.mul(0.058)).add(aura.mul(0.017)).mul(float(0.71).add(heat.mul(0.29)))
      // Collimated arena focus: carry centreline to the hit plane instead of fading 25% early.
      const front = float(1).sub(smoothstep(0.993, 1, u))
      const surge = sin(x.mul(3.7).sub(tick.mul(25)).add(sign(y).mul(2)))
      const shear = abs(fract(x.mul(0.432).sub(tick.mul(2.73)).add(sign(y).mul(0.177))).sub(0.5)).mul(4).sub(1)
      const swellArg = tick.sub(0.537).sub(x.mul(0.015)).div(0.169)
      const swell = exp(swellArg.mul(swellArg).negate()).mul(0.773)
      const drift = float(0.648).add(surge.mul(0.202)).add(shear.mul(0.15))
      const fanW = float(0.068).add(x.mul(0.138).div(float(1).add(x.mul(0.224).mul(uScale)))).add(float(1).sub(k).mul(0.071)).mul(float(0.223).add(rush.mul(0.91)).add(swell))
      const longShape = float(0.037).add(fanW.mul(float(0.74).add(drift.mul(0.28))))
      let r = mix(wid, longShape, veil)
      r = mix(r, float(0.089).add(x.mul(0.051).div(float(1).add(x.mul(0.105).mul(uScale)))).add(float(1).sub(k).mul(0.057)), ruby)
      const blade = sqrt(max(0, float(1).sub(u))).mul(float(1).sub(smoothstep(0.53, 1, u)))
      r = mix(r, float(0.162).add(rush.mul(0.122)).mul(blade), rose)
      r = r.mul(mix(0.078, 1, heat)).mul(pulse)
      r = r.mul(float(1).add(group.mul(0.006)).add(wave.mul(0.003)).add(float(0.054).add(group.mul(0.022)).mul(aura)))
      r = max(r.mul(mix(1, front, float(1).sub(rose))), 0.0001)
      const d = y.sub(group.mul(0.0028).mul(float(1).sub(k)).mul(heat).mul(float(1).sub(rose)))
      const q = abs(d).div(max(0.006, r))
      const body = tslBand(d, r, 0.009)
      const centre = tslBand(d, r.mul(float(0.431).add(wave.mul(0.022))), 0.006)
      const haze = exp(q.mul(q).mul(-0.66)).mul(0.52).add(exp(q.mul(q).mul(-0.94)).mul(0.37))
      const filament = pow(max(0, sin(q.mul(12.2).add(x.mul(6.43)).sub(t.mul(3)).add(sign(y)))), 7)
      const stream = smoothstep(-0.45, 0.94, sin(x.mul(4.57).sub(t.mul(1.28)).add(q.mul(6.3)).add(sign(y).mul(3.7))))
      const rim = tslBand(q.sub(1.18).sub(group.mul(0.044)), float(0.029), 0.056)
      const color = mix(uEdge, uTint, float(0.18).add(stream.mul(0.21)).add(veil.mul(0.31)))
      const baseBrush = mix(color, vec3(1, 1, 1), centre).mul(body)
        .add(uEdge.mul(haze.mul(0.51).add(rim.mul(0.24))))
        .add(uTint.mul(float(0.23).add(veil.mul(0.56))).mul(filament).mul(stream).mul(tslBand(q.sub(0.92), float(0.56), 0.12)))
        .add(vec3(0.55, 1, 0.83).mul(centre.mul(0.34)))
      // Veil variant
      const moving = strength.mul(tslBand(d, r.mul(float(1.28).add(surge.mul(0.076))), 0.029)).mul(pow(max(0, drift), 2))
      const slice = abs(d).sub(float(0.866).add(shear.mul(0.165)).mul(r))
      const wide = tslBand(d, r.mul(float(0.67).add(wave.mul(0.065))), 0.006)
      const sharp = tslBand(slice, float(0.027), 0.009)
      const lon = tslBand(d, float(0.019).add(r.mul(0.321)), 0.009)
      const veilBrush = float(0.588).add(rush.mul(0.291)).add(drift.mul(0.117)).mul(body).mul(mix(uEdge, uTint, wide.mul(0.741).add(0.094)))
        .add(uTint.mul(haze.mul(0.194).add(filament.mul(stream).mul(body).mul(0.175)).add(sharp.mul(0.36))))
        .add(vec3(0.365, 1, 0.537).mul(moving.mul(0.17).add(rim.mul(0.29))))
        .add(vec3(0.67, 0.75, 0.565).mul(lon))
      const veilOpacity = max(body.mul(float(0.68).add(rush.mul(0.3))), lon)
      // Rose variant
      const roseBrush = mix(vec3(1, 0.09, 0.53), vec3(1, 0.96, 1), tslBand(d, r.mul(0.64), 0.013)).mul(body)
        .add(uEdge.mul(haze.mul(0.78).add(filament.mul(stream).mul(body).mul(0.23)))).add(uTint.mul(centre.mul(0.24)))
      // Ruby variant
      const inner = float(0.012).add(r.mul(float(0.241).add(wave.mul(0.006)).add(group.mul(0.004))).mul(heat))
      const cut = tslBand(d, inner, 0.004)
      const pale = tslBand(d, r.mul(0.71), 0.038)
      const mantle = mix(vec3(0.342, 0.746, 0.956), vec3(1.03, 1.08, 1.1), pale)
      const rubyRaw = mantle.mul(body).add(vec3(0.187, 0.487, 0.861).mul(haze.mul(0.48).add(rim.mul(0.234))))
        .add(vec3(0.72, 0.923, 1).mul(filament).mul(stream).mul(tslBand(q.sub(0.983), float(0.4), 0.11)).mul(0.48))
      const rubyHot = mix(rubyRaw, vec3(1, 0.019, 0.064).add(vec3(0.19, 0.051, 0.047).mul(stream)), cut)
      const after = tslBand(d, front.mul(0.011), 0.006).mul(0.72)
      const rubyHeat = smoothstep(0, 0.53, heat)
      const rubyBrush = mix(vec3(1, 0.035, 0.112).mul(after), rubyHot, rubyHeat)
      const rubyOpacity = mix(after, max(body.mul(0.96), cut), rubyHeat)

      let brushCol = select(veil.greaterThan(0.5), veilBrush, baseBrush)
      let opacity = select(veil.greaterThan(0.5), veilOpacity, body.mul(0.96))
      brushCol = select(rose.greaterThan(0.5), roseBrush, brushCol)
      brushCol = select(ruby.greaterThan(0.5), rubyBrush, brushCol)
      opacity = select(ruby.greaterThan(0.5), rubyOpacity, opacity)

      let power = tail.mul(float(1).sub(smoothstep(0.96, 1, abs(vPaper.y))))
      const isPlain = ruby.add(rose).add(veil).lessThan(0.5)
      power = power.mul(select(isPlain, float(0.488).add(heat.mul(0.512)), float(1)))
      const edgeFade = select(rose.greaterThan(0.5), float(1).sub(smoothstep(0.87, 1, u)), float(1).sub(smoothstep(0.994, 1, u)).mul(smoothstep(0.001, 0.036, front)))
      power = power.mul(edgeFade).mul(smoothstep(-0.019, 0.012, x))
      return applyStudioExposure(brushCol.mul(power), opacity.mul(power), uRadiance)
    })()

    bindUniformProxy(mat, {
      origin: uOrigin, axis: uAxis, span: uSpan, edge: uEdge, tint: uTint,
      air: uAir, light: uLight, phase: uPhase, seed: uSeed, scale: uScale, aperture: uAperture,
      ...proxyExtras
    })
  } else if (name === 'Corona') {
    const uOrigin = mirrorUniform(oldU.origin, new WebGPU.Vector3())
    const uSpan = mirrorUniform(oldU.span, new WebGPU.Vector2(1, 1))
    const uEdge = mirrorUniform(oldU.edge, new WebGPU.Vector3(1, 1, 1))
    const uTint = mirrorUniform(oldU.tint, new WebGPU.Vector3(1, 1, 1))
    const uAir = mirrorUniform(oldU.air, new WebGPU.Vector4())
    const uLight = mirrorUniform(oldU.light, new WebGPU.Vector4())
    const uPhase = mirrorUniform(oldU.phase, new WebGPU.Vector4())
    const uSeed = mirrorUniform(oldU.seed, 0)
    const vPaper = varying(vec2(0, 0), 'vCoronaPaper')
    const glint = (p, limit, thin) => {
      const v = abs(p)
      const h = float(1).sub(smoothstep(0, limit, v.x))
      return h.mul(tslBand(v.y, float(0.0006).add(thin.mul(h).mul(h).mul(h)), 0.0017))
    }
    mat.vertexNode = Fn(() => {
      const pos = cameraViewMatrix.mul(vec4(uOrigin, 1)).toVar()
      const p = uv().mul(2).sub(1)
      vPaper.assign(p)
      const lift = max(0.77, float(1).sub(min(0.24, uSpan.x.mul(0.46)).div(max(0.3, pos.z.negate()))))
      pos.xyz.mulAssign(lift)
      pos.xy.addAssign(p.mul(uSpan))
      return cameraProjectionMatrix.mul(pos)
    })()
    mat.fragmentNode = Fn(() => {
      const p = vPaper
      const d = length(p)
      const a = atan(p.y, p.x).add(uSeed)
      const tick = uAir.x, rush = uAir.z, ball = uAir.w
      const strength = uLight.x, heat = uLight.y, charge = uLight.w
      const ruby = uPhase.y
      const fog = exp(d.mul(d).mul(-13.3)).mul(0.417).add(exp(d.mul(-7.4)).mul(0.54)).mul(float(0.25).add(strength.mul(0.65)))
      const s = sin(a.mul(5).add(tick.mul(4))).mul(0.052).add(sin(a.mul(13).sub(tick.mul(15))).mul(0.036))
      const r = float(0.02).add(charge.mul(0.031)).add(heat.mul(0.061)).add(ball.mul(0.148)).mul(float(1).add(s.mul(float(1).sub(ruby.mul(0.75)))))
      const ray = float(1).sub(smoothstep(0.05, 0.73, d))
      const crown = pow(max(0, cos(a.mul(11).add(sin(a.mul(3)).mul(0.6)))), 15).mul(0.86)
        .add(pow(max(0, sin(a.mul(17))), 27).mul(0.637)).mul(ray).mul(ray)
      const orb = tslBand(d, r, 0.022)
      const phi = float(0.761).add(sin(tick.mul(6).add(uSeed)).mul(0.098))
      const cPhi = cos(phi), sPhi = sin(phi)
      const b = vec2(p.x.mul(cPhi).add(p.y.mul(sPhi)), p.x.mul(sPhi.negate()).add(p.y.mul(cPhi)))
      const spoke = glint(p, float(0.69).add(ball.mul(0.25)), float(0.016))
        .add(glint(p.yx, float(0.61).add(charge.mul(0.177)), float(0.014)))
        .add(glint(b, float(0.51), float(0.008)).add(glint(b.yx, float(0.39), float(0.008))).mul(0.64))
      const pin = exp(d.mul(-23))
      let col = uEdge.mul(fog.add(pin.mul(0.26))).add(uTint.mul(fog.mul(0.19).add(pin.mul(0.553))))
      col = col.add(mix(uTint, vec3(1, 1, 1), 0.44).mul(spoke).mul(heat.mul(0.26).add(charge.mul(1.29)).add(ball.mul(0.78)).add(rush.mul(0.33))))
      col = col.add(orb.mul(uTint.mul(0.42).add(vec3(0.921, 0.94, 0.981))))
      col = col.add(mix(uEdge, uTint, 0.574).mul(crown).mul(ball).mul(2.82))
      const pearl = tslBand(d.sub(r), float(0.019), 0.014)
      const disc = tslBand(d, r.sub(0.026), 0.014).mul(smoothstep(0.05, 0.75, ball))
      const rays = glint(b, float(0.78), float(0.023)).add(glint(b.yx, float(0.77), float(0.024)))
      let dawn = vec3(1, 0.056, 0.39).mul(fog).add(vec3(1, 0.45, 0.916).mul(spoke.mul(0.43).add(rays.mul(0.92)).add(pin.mul(0.81))))
      dawn = dawn.add(vec3(1, 0.769, 1).mul(pearl.mul(1.88).add(exp(abs(d.sub(r)).mul(-28)).mul(0.68))).mul(ball))
      dawn = mix(dawn, vec3(1, 0.051, 0.166).add(vec3(0, 0.173, 0.202).mul(pin)), disc)
      dawn = dawn.add(vec3(0.98, 0.844, 1).mul(rays).mul(1.1).mul(smoothstep(r.mul(0.55), r.mul(0.97), d)).mul(ball))
      const rubyCol = mix(dawn, vec3(0.578, 0.812, 1).mul(fog.mul(0.74).add(pin)).add(orb.mul(vec3(1.4, 0.98, 1.1))), heat)
      const finalCol = select(ruby.greaterThan(0.5), rubyCol, col)
      const cover = select(ruby.greaterThan(0.5), max(disc, orb.mul(heat)), orb.mul(0.94))
      const fadeOut = clamp(strength, 0, 1).mul(float(1).sub(smoothstep(0.78, 1, d)))
      return applyStudioExposure(finalCol.mul(fadeOut), cover.mul(fadeOut), uRadiance)
    })()
    bindUniformProxy(mat, {
      origin: uOrigin, span: uSpan, edge: uEdge, tint: uTint,
      air: uAir, light: uLight, phase: uPhase, seed: uSeed, ...proxyExtras
    })
  } else if (name === 'Light filaments') {
    const aTangent = attribute('tangentWidth', 'vec4')
    const aDye = attribute('dye', 'vec4')
    const vColor = varying(vec4(0, 0, 0, 0), 'vFilCol')
    const vAcross = varying(float(0), 'vFilAcross')
    mat.vertexNode = Fn(() => {
      const p = cameraViewMatrix.mul(vec4(positionLocal, 1)).xyz
      const tang = cameraViewMatrix.mul(vec4(aTangent.xyz, 0)).xyz
      const rawSide = cross(tang, p.negate())
      const side = normalize(select(dot(rawSide, rawSide).greaterThan(1e-12), rawSide, vec3(1, 0, 0)))
      vAcross.assign(sign(aTangent.w))
      vColor.assign(aDye)
      return cameraProjectionMatrix.mul(vec4(p.add(side.mul(aTangent.w)), 1))
    })()
    mat.fragmentNode = Fn(() => {
      const y = abs(vAcross)
      const aa = clamp(fwidth(vAcross).mul(0.57), 0.032, 0.68)
      const hot = float(1).sub(smoothstep(float(0.186).sub(aa), float(0.31).add(aa), y))
      const soft = exp(y.mul(y).mul(-3.9)).mul(float(1).sub(smoothstep(0.72, 1, y)))
      const lobe = float(1).sub(smoothstep(float(0.39).sub(aa), float(0.49).add(aa), y))
      const rgb = vColor.rgb.mul(lobe.add(soft.mul(0.375))).add(mix(vColor.rgb, vec3(1, 1, 1), 0.58).mul(hot.mul(0.321)))
      return applyStudioExposure(rgb.mul(vColor.a), lobe.mul(0.88).mul(vColor.a), uRadiance)
    })()
    bindUniformProxy(mat, proxyExtras)
  } else if (name === 'Air light') {
    const uTime = mirrorUniform(oldU.time, 0)
    const uPaper = mirrorUniform(oldU.paper, 0)
    const uShock = mirrorUniform(oldU.shock, 0)
    const aSpan = attribute('aSpan', 'float')
    const aFlank = attribute('aFlank', 'float')
    const aSeed = attribute('aSeed', 'float')
    const aLevel = attribute('aLevel', 'float')
    const vLocal = varying(vec2(0, 0), 'vAirLocal')
    const vMeta = varying(vec3(0, 0, 0), 'vAirMeta')
    const vClip = varying(vec3(0, 0, 1), 'vAirClip')
    const applySight = attachSightMask(mat, vClip, mesh)
    const hash2 = (p) => {
      const q0 = fract(vec3(p.x, p.y, p.x).mul(vec3(0.123, 0.137, 0.106)))
      const q = q0.add(dot(q0, vec3(q0.y, q0.z, q0.x).add(28.73)))
      return fract(q.x.add(q.y).mul(q.z))
    }
    const field = (p) => {
      const i = floor(p), f = fract(p)
      const sm = f.mul(f).mul(vec2(3, 3).sub(f.mul(2)))
      return mix(mix(hash2(i), hash2(i.add(vec2(1, 0))), sm.x), mix(hash2(i.add(vec2(0, 1))), hash2(i.add(vec2(1, 1))), sm.x), sm.y)
    }
    const gau = (v) => exp(v.mul(v).negate())
    const line = (p, a0, b0, width, aa) => {
      const v = b0.sub(a0)
      const lt = clamp(dot(p.sub(a0), v).div(max(dot(v, v), 1e-8)), 0, 1)
      return gau(length(p.sub(a0).sub(v.mul(lt))).div(aa.add(float(width).mul(float(1).sub(lt.mul(0.93))))))
    }
    mat.vertexNode = Fn(() => {
      const u = uv().y.mul(1.144).sub(0.081)
      const x = uv().x.mul(3.12).sub(0.81)
      vLocal.assign(vec2(x, u))
      vMeta.assign(vec3(aSpan, aSeed, aLevel))
      const clip = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(aFlank.mul(x), aSpan.mul(u), 0, 1)))
      vClip.assign(clip.xyw)
      return clip
    })()
    mat.fragmentNode = Fn(() => {
      const x = vLocal.x, u = vLocal.y
      const span = vMeta.x, seed = vMeta.y, level = vMeta.z
      const t = clamp(u, 0, 1), tail = float(1).sub(t)
      const aa = clamp(fwidth(x).mul(0.49).add(fwidth(u).mul(0.85)), 0.002, 0.055)
      const tt = seed.mul(27.27).add(uTime.mul(1.69))
      const sw = sin(t.mul(3.14159))
      const ridge = x.add(t.mul(0.67)).sub(sin(t.mul(3.1416).add(0.29)).mul(0.31))
      const flow = vec2(ridge.mul(5.71).add(tt.mul(0.067)), u.mul(6.18).sub(tt))
      const broad = field(flow.mul(0.537)).sub(0.5)
      const fine = field(flow.mul(2.36)).sub(0.5)
      const band = field(flow.mul(vec2(7.31, 2.22))).sub(0.5)
      const filament = field(vec2(ridge.mul(71).add(fine.mul(0.36)), u.mul(3.6).sub(tt.mul(1.784))))
      const ripple = broad.mul(0.105).add(fine.mul(0.088)).add(band.mul(0.047))
      const a = float(-0.107).add(t.mul(0.296))
      const w = tail.mul(0.046).add(float(1.569).mul(float(1).sub(exp(t.mul(-9.51)))).mul(pow(max(tail, 0), 1.17)))
        .add(uShock.mul(0.167).add(sin(tt.add(t.mul(7.43))).mul(0.017)).add(broad.mul(0.045)).mul(sw))
      const origin = exp(abs(min(u, 0)).mul(-39))
      const end = float(1).sub(smoothstep(float(0.997).sub(aa.mul(0.21)), float(1.001).add(aa.mul(0.21)), u))
      const d = x.sub(a.add(w.mul(0.455))).add(ripple.mul(tail))
      const spread = abs(d).div(w.mul(0.494).add(0.006).add(aa.mul(0.68)))
      const fieldMask = float(1).sub(smoothstep(0.665, 1.119, spread))
      const fog = gau(spread.mul(0.781)).mul(float(0.93).add(fine.mul(0.34)).add(broad.mul(0.286)))
      const nucleus = gau(t.sub(0.114).div(0.115)).mul(gau(d.add(0.21).mul(2.61))).mul(fieldMask)
      const tint = smoothstep(0.077, 0.312, t.add(broad.mul(0.143)).add(fine.mul(0.059)).sub(d.mul(0.077)))
      const indigo = mix(vec3(0.535, 0.247, 0.889), vec3(0.154, 0.215, 0.915), smoothstep(0.305, 0.621, t))
      let core = mix(vec3(0.176, 0.771, 0.955), indigo, tint)
      core = mix(core, vec3(0.856, 0.903, 1), smoothstep(0.579, 0.96, t))
      core = mix(core, vec3(0.463, 0.783, 0.953), smoothstep(0.164, 0.926, spread).mul(0.704))
      let c = core.mul(fieldMask).mul(float(0.875).add(broad.mul(0.196)).add(fine.mul(0.172)).add(band.mul(0.101)))
      c = c.add(vec3(0.065, 0.097, 0.141).mul(fog).mul(float(0.52).add(filament.mul(0.57))))
      c = c.add(vec3(0.473, 0.205, 0.172).mul(nucleus))
      c = c.add(vec3(0.078, 0.197, 0.204).mul(uShock).mul(fog))
      const fringe = field(vec2(x.mul(8.4), u.mul(48).sub(tt.mul(0.7)))).sub(0.5)
      const eddy = field(vec2(x.mul(15.9).add(fine.mul(0.51)), t.mul(93).add(broad.mul(0.87)).sub(tt.mul(0.492)))).sub(0.5)
      const rim = x.sub(a.add(w)).add(broad.mul(0.151).add(fine.mul(0.132)).add(fringe.mul(0.098)).add(eddy.mul(0.07)).mul(sw))
      const billow = broad.mul(0.165).add(fine.mul(0.093)).add(fringe.mul(0.066)).add(eddy.mul(0.077))
      const halo = sw.mul(0.525).mul(float(1).sub(t.mul(0.63))).add(0.018).add(aa)
      const folds = float(1).sub(smoothstep(0.38, 1.06, rim.div(halo)))
      const vapour = folds.mul(smoothstep(0.09, 0.403, sw)).mul(smoothstep(sw.mul(-0.34).sub(0.03), sw.mul(-0.054), rim)).mul(float(0.617).add(billow)).mul(float(1).sub(fieldMask.mul(0.57)))
      const edge = gau(x.sub(a).add(fine.mul(tail).mul(0.023)).div(float(0.014).add(aa).add(tail.mul(0.021))))
      const tip = gau(d.add(tail.mul(0.03)).div(float(0.012).add(aa.mul(0.64)))).mul(smoothstep(0.69, 1, t))
      c = c.add(vec3(0.398, 0.584, 0.657).mul(vapour)).add(vec3(0.536, 0.661, 0.807).mul(edge.mul(0.31).mul(smoothstep(0.093, 0.316, t)).add(tip.mul(0.42))))
      const p = vec2(x, t.mul(span))
      const start = vec2(0.518, span.mul(0.084))
      const point = vec2(1.417, span.mul(0.437))
      const primary = line(p, start, point, 0.224, aa)
      const feather = line(p, start, point, 0.499, aa).mul(float(0.839).add(fine.mul(0.326)).add(band.mul(0.214)))
      const thin = line(p, vec2(0.683, span.mul(0.134)), vec2(1.443, span.mul(0.394)), 0.099, aa)
      const glint = primary.mul(0.485).add(thin.mul(0.122)).mul(float(0.871).add(fine.mul(0.289))).mul(float(1).sub(fieldMask.mul(0.76)))
      c = c.add(vec3(0.098, 0.187, 0.221).mul(feather)).add(vec3(0.845, 0.968, 1).mul(glint))
      const fork = field(vec2(ridge.mul(4.84).add(fine.mul(0.57)).add(fringe.mul(0.23)), t.mul(14.1).add(tt.mul(0.26)).add(broad.mul(2.35)))).sub(0.5)
      const vein = gau(fork.div(float(0.013).add(fwidth(fork).mul(0.127)))).mul(fieldMask).mul(sw).mul(smoothstep(-0.33, 0.14, broad))
      const spark = pow(max(0, filament), 5).mul(float(0.238).add(abs(band).mul(0.72)))
      c = c.add(vec3(0.215, 0.187, 0.207).mul(vein)).add(vec3(0.092, 0.223, 0.321).mul(spark).mul(fog.add(feather.mul(0.653))))
      const lane = d.div(float(0.044).add(w.mul(0.49)))
      const phase = t.mul(16.8).sub(uTime.mul(9.1)).add(seed.mul(22.07))
      const crest = pow(max(0, float(0.5).add(cos(phase.add(lane.mul(1.19)).add(fine.mul(0.49))).mul(0.5))), 5)
      const edgeFlow = float(0.51).add(sin(t.mul(12.7).sub(uTime.mul(6.84)).add(seed.mul(11)).sub(lane.mul(1.72))).mul(0.49))
      const thread = field(vec2(lane.mul(9).add(fine.mul(0.49)).add(sin(phase.mul(0.47)).mul(0.27)), t.mul(4.36).sub(uTime.mul(3.57))))
      const strand = smoothstep(0.43, 0.89, thread).mul(float(0.37).add(edgeFlow.mul(0.63)))
      const wash = fieldMask.mul(float(0.215).add(sw.mul(0.785))).mul(float(0.89).add(band.mul(0.11)))
      const glimmer = mix(vec3(0.027, 0.383, 0.62), vec3(0.207, 0.087, 0.458), smoothstep(0.17, 0.404, t))
      let energy = glimmer.mul(float(0.16).add(strand.mul(1.07)).add(crest.mul(0.54))).mul(wash)
      energy = energy.add(vec3(0.39, 0.716, 1).mul(float(0.098).add(crest.mul(0.828))).mul(strand).mul(wash))
      energy = energy.add(vec3(0.14, 0.42, 0.71).mul(edge).mul(float(0.17).add(edgeFlow.mul(0.79))).mul(smoothstep(0.02, 0.32, t)))
      energy = energy.add(vec3(0.055, 0.056, 0.32).mul(gau(spread.mul(0.673))).mul(sw).mul(float(0.48).add(crest.mul(0.64))))
      energy = energy.add(vec3(0.075, 0.277, 0.485).mul(vapour).mul(float(0.6).add(edgeFlow)))
      energy = energy.add(vec3(0.167, 0.256, 0.387).mul(glint).mul(float(0.32).add(edgeFlow.mul(0.68))))
      c = c.add(energy.mul(float(1).sub(uPaper.mul(0.65))))
      const inflow = smoothstep(-0.033, 0.087, u)
      const power = level.mul(end).mul(origin).mul(inflow).mul(float(0.955).sub(sw.mul(0.014)))
      const opacity = min(0.948, fieldMask.mul(0.684).add(fog.mul(0.25)).add(primary.mul(0.38)).add(feather.mul(0.386)).add(vapour.mul(0.57)))
      return applySight(applyStudioExposure(c.mul(power), min(0.991, opacity.mul(power).mul(1.128)), uRadiance))
    })()
    bindUniformProxy(mat, { time: uTime, paper: uPaper, shock: uShock, ...proxyExtras })
  } else if (name === 'Luminous spine') {
    const uTime = mirrorUniform(oldU.time, 0)
    const uPaper = mirrorUniform(oldU.paper, 0)
    const uShock = mirrorUniform(oldU.shock, 0)
    const aSpan = attribute('aSpan', 'float')
    const aFlank = attribute('aFlank', 'float')
    const aLevel = attribute('aLevel', 'float')
    const vSt = varying(vec2(0, 0), 'vSpineSt')
    const vEdge = varying(float(0), 'vSpineEdge')
    const vLevel = varying(float(0), 'vSpineLevel')
    const vClip = varying(vec3(0, 0, 1), 'vSpineClip')
    const applySight = attachSightMask(mat, vClip, mesh)
    mat.vertexNode = Fn(() => {
      const t = uv().y, z = uv().x.mul(2).sub(1)
      vSt.assign(vec2(z, t))
      vLevel.assign(aLevel)
      const p = vec3(aFlank.mul(0.186), t.mul(aSpan), z.mul(float(0.18).mul(float(1).sub(t)).add(0.006)))
      const view = modelViewMatrix.mul(vec4(p, 1))
      const n = normalize(modelNormalMatrix.mul(vec3(0, 0, 1)))
      vEdge.assign(float(1).sub(smoothstep(0.035, 0.43, abs(dot(n, normalize(view.xyz))))))
      const clip = cameraProjectionMatrix.mul(view)
      vClip.assign(clip.xyw)
      return clip
    })()
    mat.fragmentNode = Fn(() => {
      const t = vSt.y, z = abs(vSt.x)
      const wave = float(0.79).add(cos(t.mul(24).sub(uTime.mul(10))).mul(0.21))
      const power = vEdge.mul(vLevel).mul(smoothstep(0.012, 0.173, t)).mul(float(1).sub(smoothstep(0.952, 1, t)))
      let tint = mix(vec3(0.155, 0.752, 1), vec3(0.381, 0.247, 0.978), smoothstep(0.16, 0.63, t))
      tint = mix(tint, vec3(0.46, 0.846, 1), smoothstep(0.58, 0.91, t))
      const band = exp(z.mul(z).mul(-3.54)).mul(float(0.81).add(uShock.mul(0.13))).mul(wave)
      const rgb = tint.mul(band).add(vec3(0.49, 0.744, 0.912).mul(exp(z.mul(z).mul(-38)).mul(0.5))).mul(power).mul(float(1).sub(uPaper.mul(0.4)))
      return applySight(applyStudioExposure(rgb, 0, uRadiance))
    })()
    bindUniformProxy(mat, { time: uTime, paper: uPaper, shock: uShock, ...proxyExtras })
  } else if (name === 'Stardust') {
    const uTime = mirrorUniform(oldU.time, 0)
    const uShock = mirrorUniform(oldU.shock, 0)
    const wingMatsSrc = oldU.uWingMats?.value || []
    const levelsSrc = oldU.uLevels?.value || []
    const aSpan = attribute('aSpan', 'float')
    const aFlank = attribute('aFlank', 'float')
    const aWingIdx = attribute('aWingIdx', 'float')
    const vStrength = varying(float(0), 'vDustStr')
    const vClip = varying(vec3(0, 0, 1), 'vDustClip')
    const uLevels = TSL.uniformArray(levelsSrc.length ? Array.from(levelsSrc) : [0, 0, 0, 0, 0, 0, 0, 0], 'float')
    const uMats = TSL.uniformArray(wingMatsSrc.length ? wingMatsSrc : Array.from({ length: 8 }, () => new WebGPU.Matrix4()), 'mat4')
    const ptsMat = createNodeMaterial('points')
    copyBlendProps(old, ptsMat)
    const applySight = attachSightMask(ptsMat, vClip, mesh)
    const prevDust = mesh.onBeforeRender
    mesh.onBeforeRender = (...args) => {
      prevDust?.(...args)
      if (levelsSrc.length && uLevels.array) {
        for (let i = 0; i < Math.min(levelsSrc.length, uLevels.array.length); i++) uLevels.array[i] = levelsSrc[i]
      }
    }
    ptsMat.vertexNode = Fn(() => {
      const wi = TSL.int(aWingIdx.add(0.5))
      const lvl = uLevels.element(wi)
      const u = fract(positionLocal.y.add(uTime.mul(float(0.179).add(positionLocal.x.mul(0.274)))))
      const x = float(0.183).add(positionLocal.x.mul(0.78).add(positionLocal.z.mul(0.396)).sub(0.254).mul(float(1).sub(u)))
      const p = vec3(x.mul(aFlank), aSpan.mul(u), positionLocal.z.sub(0.5).mul(0.31).mul(float(1).sub(u.mul(0.76))))
      const pos = modelViewMatrix.mul(uMats.element(wi)).mul(vec4(p, 1))
      const clip = select(lvl.greaterThan(0.001), cameraProjectionMatrix.mul(pos), vec4(2, 2, 2, 1))
      vClip.assign(clip.xyw)
      vStrength.assign(lvl.mul(1.08).mul(sin(u.mul(3.141593))).mul(smoothstep(0.691, 0.945, positionLocal.z)).mul(float(0.522).add(uShock).add(sin(u.mul(31).add(positionLocal.y.mul(13))).mul(0.463))))
      return clip
    })()
    ptsMat.fragmentNode = Fn(() => {
      const q = abs(uv().mul(2).sub(1))
      const d = length(q)
      const tint = exp(d.mul(d).mul(-12.5)).add(exp(d.mul(-3.8).sub(min(q.x, q.y).mul(13))).mul(0.75))
      return applySight(applyStudioExposure(vec3(0.894, 1, 1.26).mul(tint).mul(vStrength), 0, uRadiance))
    })()
    bindUniformProxy(ptsMat, { time: uTime, shock: uShock, uWingMats: oldU.uWingMats, uLevels: oldU.uLevels, ...proxyExtras })
    mesh.material = ptsMat
    old.dispose?.()
    return
  } else if (name === 'Fragments') {
    const uTime = mirrorUniform(oldU.time, 0)
    const uShock = mirrorUniform(oldU.shock, 0)
    const wingMatsSrc = oldU.uWingMats?.value || []
    const levelsSrc = oldU.uLevels?.value || []
    const aRand = attribute('rand', 'vec4')
    const aWingIdx = attribute('aWingIdx', 'float')
    const vCol = varying(vec3(0, 0, 0), 'vFragCol')
    const vClip = varying(vec3(0, 0, 1), 'vFragClip')
    const applySight = attachSightMask(mat, vClip, mesh)
    const uLevels = TSL.uniformArray(levelsSrc.length ? Array.from(levelsSrc) : [0, 0, 0, 0, 0, 0, 0, 0], 'float')
    const uMats = TSL.uniformArray(wingMatsSrc.length ? wingMatsSrc : Array.from({ length: 8 }, () => new WebGPU.Matrix4()), 'mat4')
    const prevFrag = mesh.onBeforeRender
    mesh.onBeforeRender = (...args) => {
      prevFrag?.(...args)
      if (levelsSrc.length && uLevels.array) {
        for (let i = 0; i < Math.min(levelsSrc.length, uLevels.array.length); i++) uLevels.array[i] = levelsSrc[i]
      }
    }
    mat.vertexNode = Fn(() => {
      const wi = TSL.int(aWingIdx.add(0.5))
      const lvl = uLevels.element(wi)
      const phase = fract(aRand.y.add(uTime.mul(float(0.32).add(aRand.w.mul(0.446)))))
      const a = aRand.x.mul(6.283).add(phase.mul(0.73))
      const travel = float(1).sub(exp(phase.mul(-1.7)))
      const size = float(0.007).add(aRand.z.mul(aRand.z).mul(0.021)).mul(float(0.77).add(uShock.mul(0.84)))
      const lateral = float(0.11).add(travel.mul(float(0.57).add(aRand.w.mul(0.79))))
      const vel = vec3(cos(a).mul(lateral), float(1.82).add(aRand.y.mul(4.37)).mul(travel).add(0.015), sin(a).mul(float(0.035).add(travel.mul(0.157))))
      const wm = modelViewMatrix.mul(uMats.element(wi))
      const p = wm.mul(vec4(vel, 1)).toVar()
      const d = normalize(wm.mul(vec4(vel, 0)).xy.add(vec2(0.001, 0.001)))
      const r = vec2(d.y.negate(), d.x)
      p.xy.addAssign(d.mul(positionLocal.y.mul(float(1.37).add(aRand.z.mul(2.66)).add(uShock.mul(5.75)))).add(r.mul(positionLocal.x.mul(float(0.42).add(cos(phase.mul(19)).mul(0.46))))).mul(size))
      const clip = select(lvl.greaterThan(0.001), cameraProjectionMatrix.mul(p), vec4(2, 2, 2, 1))
      vClip.assign(clip.xyw)
      const shine = sin(phase.mul(3.141593)).mul(smoothstep(0.011, 0.19, phase)).mul(float(0.198).add(aRand.w.mul(0.82)))
      vCol.assign(mix(vec3(0.01, 0.489, 1), vec3(0.514, 1, 1), aRand.x).mul(shine).mul(float(0.58).add(uShock)).mul(lvl))
      return clip
    })()
    mat.fragmentNode = Fn(() => applySight(applyStudioExposure(vCol, 0, uRadiance)))()
    bindUniformProxy(mat, { time: uTime, shock: uShock, uWingMats: oldU.uWingMats, uLevels: oldU.uLevels, ...proxyExtras })
  } else if (name === 'Optical layer' && mesh.geometry?.getAttribute?.('aSt')) {
    const withSeed = Boolean(mesh.geometry.getAttribute('aSeed'))
    const aSt = attribute('aSt', 'vec2')
    const aTint = attribute('aTint', 'vec3')
    const aStrength = attribute('aStrength', 'float')
    const aClock = attribute('aClock', 'float')
    const aSeed = withSeed ? attribute('aSeed', 'float') : null
    const vSt = varying(vec2(0, 0), 'vOptSt')
    const vTint = varying(vec3(1, 1, 1), 'vOptTint')
    const vStr = varying(float(0), 'vOptStr')
    const vClk = varying(float(0), 'vOptClk')
    const vSeed = withSeed ? varying(float(0), 'vOptSeed') : null
    mat.vertexNode = Fn(() => {
      vSt.assign(aSt); vTint.assign(aTint); vStr.assign(aStrength); vClk.assign(aClock)
      if (withSeed) vSeed.assign(aSeed)
      return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1)))
    })()
    mat.fragmentNode = Fn(() => {
      if (!withSeed) {
        const p = vSt.mul(2).sub(1)
        const r = length(p)
        const col = exp(r.mul(r).mul(-7.82)).mul(0.372).add(exp(r.mul(-8)).mul(0.42))
        const hor = exp(abs(p.y).mul(-109).sub(abs(p.x).mul(2.41)))
        const ver = exp(abs(p.x.add(p.y.mul(0.11))).mul(-88).sub(abs(p.y).mul(4.95)))
        const star = pow(float(1).sub(smoothstep(0.05, 0.28, r)), 4)
        const f = vTint.mul(col.add(hor.mul(0.774)).add(ver.mul(0.54))).add(mix(vTint, vec3(1, 1, 1), 0.61).mul(star.mul(1.74)))
        return applyStudioExposure(f.mul(float(1).sub(smoothstep(0.77, 1, r))).mul(vStr), 0, uRadiance)
      }
      const x = vSt.x, y = vSt.y.mul(2).sub(1)
      const speed = vClk.mul(8.441).add(vSeed)
      const z = smoothstep(-0.01, 0.036, x).mul(float(1).sub(smoothstep(0.78, 1, x)))
      const fluct = sin(speed.mul(4.312).add(x.mul(34))).mul(0.067).add(sin(speed.mul(1.85).add(x.mul(11))).mul(0.022))
      const m = abs(y).div(float(1).add(fluct).add(sin(speed.add(x.mul(12))).mul(0.05)))
      const band = exp(m.mul(m).mul(-9.5)).mul(0.56).add(exp(m.mul(-4.16)).mul(0.4))
      const outerArg = abs(m.sub(0.36).add(sin(speed.add(x.mul(37))).mul(0.043))).mul(31)
      const outer = exp(outerArg.mul(outerArg).negate()).mul(0.17)
      const w = float(0.081).add(sin(x.mul(13).sub(speed)).mul(0.021))
      const core = float(1).sub(smoothstep(w, w.add(0.057), m))
      const wave = smoothstep(0.66, 1, sin(x.mul(24).sub(speed.mul(1.28)).add(vSeed).add(abs(y).mul(1.3))))
      const spec = wave.mul(pow(max(0, float(1).sub(m)), 3)).mul(0.43)
      const c = vTint.mul(band.add(outer).add(spec)).add(mix(vec3(1, 1, 1), vTint, 0.35).mul(core))
      return applyStudioExposure(c.mul(vStr).mul(z), 0, uRadiance)
    })()
    bindUniformProxy(mat, proxyExtras)
  } else if (name === 'Chalk' || name === 'Bloom' || name === 'Vapour') {
    const uTint = mirrorUniform(oldU.tint, new WebGPU.Vector3(1, 1, 1))
    const uStrength = mirrorUniform(oldU.strength, 0)
    const uClock = mirrorUniform(oldU.clock, 0)
    const uSeed = mirrorUniform(oldU.seed, 0)
    const uExtent = mirrorUniform(oldU.extent, new WebGPU.Vector2(1, 1))
    const vSt = varying(vec2(0, 0), 'vPulseSt')
    mat.vertexNode = Fn(() => {
      vSt.assign(uv())
      return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1)))
    })()
    const sq = (v) => v.mul(v)
    const peak = (x, s) => exp(sq(x.div(s)).negate())
    const honey = vec3(0.99, 0.557, 0.132)
    const lemon = vec3(1, 0.913, 0.37)
    const white = vec3(1, 1, 0.922)
    const rand1 = (x) => fract(sin(x.mul(437.34).add(uSeed.mul(13.01))).mul(4183.45))
    const brushN = (x) => {
      const i = floor(x), f = fract(x)
      return mix(rand1(i), rand1(i.add(1)), smoothstep(0, 1, f))
    }
    const curl = (pt, center, radius, phase) => {
      const d = pt.sub(center)
      const angle = phase.mul(exp(dot(d, d).negate().div(max(sq(radius), 1e-6))))
      const s = sin(angle), c = cos(angle)
      // GLSL mat2(c, s, -s, c) * d = vec2(c*d.x - s*d.y, s*d.x + c*d.y)
      return center.add(vec2(c.mul(d.x).sub(s.mul(d.y)), s.mul(d.x).add(c.mul(d.y))))
    }
    mat.fragmentNode = Fn(() => {
      if (name === 'Bloom') {
        const p = vSt.mul(2).sub(1)
        const d = length(p)
        const a = atan(p.y, p.x.add(1e-7))
        const flare = exp(abs(p.y).mul(-169).sub(sq(p.x.div(0.328)))).add(exp(abs(p.x).mul(-184).sub(sq(p.y.div(0.286)))).mul(0.7))
        const spikes = tslMask(abs(p.x.mul(p.y)).add(d.mul(0.011)), float(0.003), float(0.0025)).mul(tslMask(d, float(0.47), float(0.33)))
        const centre = peak(d, float(0.067))
        const corona = exp(d.mul(-7.12)).mul(0.38).add(peak(d, float(0.215)).mul(0.295))
        const flarelets = pow(max(cos(a.mul(7).add(uSeed)), 0), 24).mul(peak(d, float(0.145)))
        const k = spikes.add(flare.mul(0.979)).add(flarelets.mul(0.397))
        const c = honey.mul(corona).add(lemon.mul(k)).add(white.mul(centre.mul(1.54)))
        const m = uStrength.mul(tslMask(d, float(0.8), float(0.195)))
        return applyStudioExposure(c.mul(m), min(1, k.mul(0.63).add(centre)).mul(m), uRadiance)
      }
      if (name === 'Chalk') {
        // 1:1 faithful TSL port of stage/pulse-shaders.js `lance` (zero pow(negative, 2) WGSL NaNs).
        const p = vec2(vSt.x.mul(uExtent.x), vSt.y.mul(2).sub(1).mul(uExtent.y))
        const x = p.x, y = p.y, t = uClock, age = max(t, 0)
        const front = float(0.065).add(age.mul(20)).add(max(0, age.sub(0.027)).mul(137))
        const tailBase = max(0, age.sub(0.149))
        const tail = sq(tailBase).mul(764)
        const alive = float(1).sub(smoothstep(0.09, 0.24, age))
        const line = mix(0.195, 0.021, smoothstep(0.077, 0.205, age))
        const aa = clamp(fwidth(y).mul(0.79), 0.001, 0.058)
        const u = x.sub(age.mul(40))
        const n = brushN(u.mul(1.67).add(uSeed))
        const top = step(0, y)
        const phase = uSeed.add(top.mul(12))
        const v = abs(y.add(n.mul(2).sub(1).mul(0.0027)))
        If(abs(y).greaterThan(0.947).or(x.greaterThan(front.add(1.72))).or(x.lessThan(tail.sub(0.17))), () => { Discard() })
        let r = mix(0.063, line, smoothstep(0.012, 0.484, x))
          .add(min(x, 7.5).mul(0.0076).mul(alive))
          .add(peak(x.sub(0.82), float(0.75)).mul(0.179).mul(alive).mul(smoothstep(0, 0.38, x)))
        r = r.mul(float(0.975).add(n.mul(0.031)).add(brushN(u.mul(13).add(phase)).mul(0.012)))
        const leave = smoothstep(tail.sub(0.059), tail.add(0.035).add(tail.mul(0.12)), x)
        const join = tslMask(x, front, float(0.08).add(front.mul(0.069)))
        const head = length(vec2(x.sub(front).mul(0.698), y))
        const bloom = float(0.087).add(smoothstep(0, 0.02, t).mul(0.24)).mul(float(1).sub(smoothstep(0.025, 0.069, t)))
        const phaseAngle = atan(y, x.sub(front).add(1e-7))
        const sun = float(1).sub(smoothstep(0.048, 0.07, t))
        const haloRadius = bloom.mul(float(1).add(cos(phaseAngle.mul(7).add(uSeed).add(t.mul(123))).mul(0.038)))
        const rim = tslMask(head, haloRadius.mul(1.29), float(0.052)).mul(sun)
        const orb = tslMask(head, haloRadius, float(0.035)).mul(sun)
        const whisker = pow(max(0, abs(sin(phaseAngle.mul(4).add(uSeed.mul(0.51)).add(t.mul(21))))), 22)
        const spray = whisker.mul(tslMask(head, haloRadius.mul(1.82), float(0.17))).mul(sun)
        const body = join.mul(leave)
        const band = tslMask(v, r, aa)
        const core = tslMask(v, r.mul(float(0.668).add(brushN(u.mul(1.92)).mul(0.062))), aa)
        const glintVal = float(0.775).add(brushN(u.mul(1.632).add(phase)).mul(0.224)).add(peak(y, float(0.077)).mul(0.121))
        const wire = tslMask(v, r.mul(0.417), aa)
        const aaStroke = min(aa, 0.013)
        // Hooked accents (6 unrolled matching stage/pulse-shaders.js).
        const fan = float(0).toVar()
        If(x.lessThan(3.17), () => {
          for (let i = 0; i < 6; i++) {
            const k = float(i)
            const rough = rand1(k.add(phase))
            const root = float(0.02).add(rough.mul(0.247)).add(k.mul(0.16))
            const rise = float(0.36).add(rand1(phase.add(3 + i)).mul(0.239)).add(float((i % 2) * 0.067))
            const len = float(0.489).add(rand1(phase.add(7 + i)).mul(0.904)).add(alive.mul(0.47))
            const a = clamp(x.sub(root).div(max(len, 1e-4)), 0, 1)
            const curve = mix(0.05, rise, a).add(sin(a.mul(3.14159)).mul(0.089)).add(a.mul(i * 0.04))
            const w = float(0.065).add(rough.mul(0.154)).mul(pow(max(0, float(1).sub(a)), 1.14)).mul(smoothstep(0, 0.18, a))
            const brushEdge = tslMask(abs(v.sub(curve)), w, aaStroke)
            fan.assign(max(fan, brushEdge.mul(tslMask(a, float(0.917), float(0.081))).mul(smoothstep(0, 0.12, a))))
          }
        })
        let slashes = float(0)
        for (let i = 0; i < 3; i++) {
          const s = rand1(phase.add(17 + i))
          const z = clamp(x.sub(t.mul(float(2).add(s.mul(6)))).sub(s.mul(1.35)).div(float(1.1).add(s.mul(1.95))), 0, 1)
          const w = sin(z.mul(3.14159)).mul(0.035).mul(float(0.34).add(s.mul(0.53)))
          const offset = float(0.141 + 0.018 * i).add(s.mul(z).mul(0.183))
          const cut = tslMask(abs(v.sub(offset)), max(0.001, w), aaStroke)
          slashes = max(slashes, cut.mul(tslMask(abs(z.sub(0.5)), float(0.4), float(0.099))))
        }
        const rays = max(fan, slashes.mul(0.84)).mul(body).mul(alive)
        const outer = max(max(band.mul(body), rays), max(rim.mul(0.84), orb))
        let cream = max(max(core.mul(body), rays.mul(0.144)), orb.mul(0.88))
        const bright = max(orb, max(wire.mul(body), cream.mul(0.78)))
        const light = peak(y, r.mul(1.66).add(0.079)).mul(body).mul(0.269).add(peak(head, float(0.484)).mul(0.19)).add(spray.mul(0.83))
        const soft = tslMask(v, r.mul(float(0.84).add(brushN(u.mul(2.173)).mul(0.214))).add(0.067), float(0.17))
        const wash = soft.mul(body).mul(0.411).add(peak(y, float(0.46)).mul(peak(x.sub(0.95), float(0.945))).mul(0.131).mul(alive).mul(body))
        const halo = peak(abs(v.sub(r.mul(0.98))), float(0.16)).mul(body)
        cream = max(cream, rays.mul(float(0.29).add(peak(x.sub(0.42), float(0.78)).mul(0.39))))
        let color = mix(honey, lemon, float(0.14).add(cream.mul(0.86)))
        color = mix(color, white, bright)
        color = color.mul(outer).add(lemon.mul(light).mul(0.693)).add(honey.mul(wash))
        const colB = mix(color.b, min(0.881, color.b.mul(float(0.86).add(n.mul(0.12)))), body.mul(0.82))
        const colG = mix(color.g, mix(0.772, 1, core.mul(0.82).add(wire.mul(0.18))).mul(glintVal), band.mul(body).mul(0.61))
        const edgeSub = smoothstep(r.mul(0.48), r.mul(0.92), v).mul(band).mul(body)
        const colFinal = vec3(
          color.r.sub(edgeSub.mul(0.036)),
          colG,
          colB.sub(edgeSub.mul(0.044))
        ).add(vec3(0.063, 0.039, 0.02).mul(halo)).sub(vec3(0, 0.05, 0.09).mul(rim).mul(float(1).sub(orb)))
        const clip = tslMask(abs(vSt.y.mul(2).sub(1)), float(0.739), float(0.241))
          .mul(smoothstep(0, 0.058, x))
          .mul(tslMask(x.sub(front), float(1.15), float(0.49)))
          .mul(tslMask(vSt.x, float(0.899), float(0.1)))
          .mul(smoothstep(tail.sub(0.141), tail.add(0.012), x))
        return applyStudioExposure(colFinal.mul(uStrength).mul(clip), outer.mul(uStrength).mul(clip), uRadiance)
      }
      // Vapour — 1:1 faithful TSL port of stage/pulse-shaders.js `vapour` (6 vortex curls + 6 cloud/chalk puffs).
      const t = uClock
      const p0 = vec2(vSt.x.mul(uExtent.x), vSt.y.mul(2).sub(1).mul(uExtent.y))
      const x = p0.x, k = uSeed.mul(1.564)
      const grow = smoothstep(0.05, 0.48, t)
      const v = x.sub(t.mul(float(1.18).add(sin(k).mul(0.57))))
      const w = smoothstep(0, 2.1, x)
      const amp = float(0.081).add(grow.mul(0.16)).add(min(x, 3).mul(0.074)).mul(float(0.44).add(w.mul(0.56)))
      If(abs(vSt.y.mul(2).sub(1)).greaterThan(0.996).or(x.greaterThan(float(1.66).add(t.mul(14)))), () => { Discard() })
      const py0 = p0.y.sub(grow.mul(0.236).add(sin(v.mul(2.897).add(k)).mul(0.164).mul(w)).add(sin(v.mul(4.144).add(k).add(t.mul(0.83))).mul(0.091).mul(w)))
      const raw = vec2(p0.x, py0)
      let p = raw
      for (let i = 0; i < 6; i++) {
        const m = float(i)
        const side = float((i % 2) * 2 - 1)
        const pivot = vec2(float(0.24 + 0.834 * i).add(t.mul(0.851)).add(rand1(m).mul(0.237)), side.mul(float(0.13).add(grow.mul(0.19))))
        const radius = float(0.205).add(w.mul(0.29)).add(grow.mul(0.204)).mul(float(0.7).add(rand1(float(i + 10)).mul(0.73)))
        p = curl(p, pivot, radius, side.mul(float(1.81).add(grow.mul(1.21)).add(sin(k.add(i)).mul(0.68))))
      }
      const u = p.x.sub(t.mul(1.36))
      const flow = sin(u.mul(4.14).add(k)).add(sin(u.mul(6.18).add(k).add(t)).mul(0.43)).add(sin(u.mul(14.07).sub(t.mul(3)).add(k)).mul(0.16))
      const r = p.y.sub(flow.mul(amp).mul(0.328))
      const noise = float(0.68).add(brushN(u.mul(4.2).add(k)).mul(0.49)).add(brushN(u.mul(9).sub(p.y)).mul(0.211))
      const den = r.div(max(amp.mul(noise), 1e-4))
      const body = tslMask(abs(den), float(1), float(0.21))
      const curlEdge = tslMask(abs(den.sub(0.52)), float(0.32), float(0.23))
      const gaps = brushN(u.mul(2.38).add(k).add(den.mul(0.16)))
      const outer = tslMask(abs(den.add(1.46)), float(0.28), float(0.14)).mul(smoothstep(0.16, 0.69, gaps))
      let cloud = float(0), chalk = float(0)
      const mixP = mix(p, raw, 0.817)
      for (let j = 0; j < 6; j++) {
        const id = float(j)
        const cx = float(0.52 + j * 0.872).add(t.mul(float(0.71).add(rand1(id).mul(0.16))))
        const cy = rand1(float(j + 1.4)).sub(0.5).mul(float(0.123).add(w.mul(0.95))).add(cos(float(j).add(t.mul(4))).mul(0.227))
        const q = float(0.132).add(w.mul(0.475)).add(t.mul(0.186)).mul(float(0.646).add(rand1(float(j + 14)).mul(0.58)))
        const pt = mixP.sub(vec2(cx, cy)).div(max(q, 1e-4))
        const ang = atan(pt.y, pt.x.add(1e-7))
        const l = length(pt).sub(cos(ang.mul(4).add(j).add(t.mul(9))).mul(0.143)).sub(sin(ang.mul(7).add(j)).mul(0.047))
        cloud = max(cloud, tslMask(l, float(0.94), float(0.272)))
        chalk = max(chalk, tslMask(abs(l.sub(0.884)), float(0.144), float(0.229)).mul(smoothstep(0.02, 0.66, pt.y)).mul(tslMask(l, float(1.44), float(0.11))))
      }
      const breakup = float(1).sub(smoothstep(0.34, 0.78, t).mul(float(1).sub(gaps)))
      const drift = smoothstep(t.mul(0.72), t.mul(0.72).add(0.174), x).mul(tslMask(x, t.mul(14).add(1), float(0.66)))
      const a = body.mul(0.139).add(curlEdge.mul(0.125)).add(outer.mul(0.088)).add(cloud.mul(0.486)).add(chalk.mul(0.153))
        .mul(breakup).mul(drift)
        .mul(tslMask(abs(vSt.y.mul(2).sub(1)), float(0.813), float(0.18)))
        .mul(tslMask(vSt.x, float(0.84), float(0.14)))
      const col = mix(vec3(0.253, 0.292, 0.35), vec3(0.609, 0.665, 0.764), min(1, float(0.22).add(curlEdge.mul(0.513)).add(outer.mul(0.34)).add(chalk.mul(0.472)).add(cloud.mul(0.271))))
      return applyStudioExposure(col.mul(a).mul(uStrength), a.mul(uStrength), uRadiance)
    })()
    bindUniformProxy(mat, { tint: uTint, strength: uStrength, clock: uClock, seed: uSeed, extent: uExtent, ...proxyExtras })
  } else if (name === 'Engraved light') {
    const aShade = attribute('shade', 'vec4')
    const aEdge = attribute('edge', 'float')
    const vBrush = varying(vec4(0, 0, 0, 0), 'vEngBrush')
    const vAcross = varying(float(0), 'vEngAcross')
    mat.vertexNode = Fn(() => {
      vBrush.assign(aShade); vAcross.assign(aEdge)
      return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1)))
    })()
    mat.fragmentNode = Fn(() => {
      const f = abs(vAcross)
      const aa = clamp(fwidth(vAcross), 0.012, 0.88)
      const opacity = float(1).sub(smoothstep(float(0.32).sub(aa), float(0.428).add(aa), f))
      const k = exp(f.mul(f).mul(-5.8))
      const rgb = mix(vBrush.rgb, vec3(1, 0.97, 0.796), k.mul(0.39))
      return applyStudioExposure(rgb.mul(opacity.add(k.mul(0.4)).add(float(1).sub(f).mul(0.125))).mul(vBrush.a), opacity.mul(0.83).mul(vBrush.a), uRadiance)
    })()
    bindUniformProxy(mat, proxyExtras)
  } else {
    // Generic ribbon/optical layer fallback (e.g. stage/ribbons.js trails)
    const uTint = mirrorUniform(oldU.tint, new WebGPU.Vector3(1, 1, 1))
    const uStrength = mirrorUniform(oldU.strength, 0)
    const uClock = mirrorUniform(oldU.clock, 0)
    const uSeed = mirrorUniform(oldU.seed, 0)
    const vSt = varying(vec2(0, 0), 'vGenSt')
    mat.vertexNode = Fn(() => {
      vSt.assign(uv())
      return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1)))
    })()
    mat.fragmentNode = Fn(() => {
      const fade = pow(max(0, float(1).sub(vSt.y)), 1.73)
      const stripe = exp(abs(vSt.x.sub(0.934)).mul(-57)).add(exp(abs(vSt.x.sub(0.77)).mul(-87)).mul(0.24))
      const wave = float(0.35).add(smoothstep(-0.94, 1, sin(vSt.x.mul(67).sub(uClock.mul(27)).add(vSt.y.mul(11)))).mul(0.65))
      const base = vSt.x.mul(0.22).add(pow(max(vSt.x, 0), 3.7).mul(float(0.489).add(wave.mul(0.27))))
      const s = base.add(stripe.mul(0.894)).mul(fade)
      const c = uTint.mul(s).add(vec3(0.89, 0.86, 1).mul(stripe).mul(fade).mul(0.36))
      void tslHash11; void tslSmoothNoise1; void mod
      return applyStudioExposure(c.mul(uStrength), 0, uRadiance)
    })()
    bindUniformProxy(mat, { tint: uTint, strength: uStrength, clock: uClock, seed: uSeed, ...proxyExtras })
  }

  // Keep sightMask.attach() safe on NodeMaterial if called after connect().
  if (mat.vertexShader === undefined) mat.vertexShader = ''
  if (mat.fragmentShader === undefined) mat.fragmentShader = ''
  mesh.material = mat
  old.dispose?.()
}

// Studio renders light in its own linear compositor. The arena draws in the
// depth-tested scene. Apply the output transform on direct-to-screen GPUs,
// leaving HDR in scene space for the lens pass.
export function lightRig(scene,name='Pilot light'){
  const group=new T.Group()
  group.name=name
  group.userData.noReflection=true
  scene.add(group)
  const useTSL=isActiveWebGPU()
  const gain={value:1}
  const uGain=useTSL?mirrorUniform(gain,1):null
  let linked=0
  function connect(){
    for(;linked<group.children.length;linked++){
      const mesh=group.children[linked]
      mesh.layers.set(0)
      mesh.userData.noReflection=true
      if(useTSL){
        upgradeMeshMaterialToTSL(mesh,uGain)
        continue
      }
      const material=mesh.material
      material.uniforms.radiance=gain
      if(mesh.name==='Colour ribbon'){
        material.uniforms.aperture={value:1}
        material.vertexShader='uniform float aperture;\n'+material.vertexShader
          .replace('span.y*paper.y','span.y*paper.y*aperture')
      }
      const shader=mesh.name==='Colour ribbon'?focus(material.fragmentShader):material.fragmentShader
      material.fragmentShader='#define main paint\n'+shader+`
        #undef main
        uniform float radiance;
        void main(){
          paint();
          // The Studio paints display RGB into an 8-bit target. Restore
          // channel contrast before the wider HDR exposure and ACES film
          // shoulder, retaining the bright pin and partially covered edge.
          vec3 rgb=max(vec3(0.),gl_FragColor.rgb);
          float peak=max(rgb.r,max(rgb.g,rgb.b));
          vec3 dye=rgb/max(.0001,peak);
          vec3 hue=dye*(.13+.87*dye);
          // Preserve the cyan-green separation of a mint edge from the
          // white filament after the display gamut transform.
          float jade=clamp(1.46*(dye.g-max(dye.b,dye.r)),0.,1.);
          hue.b+=jade*.238;
          hue.r*=1.-jade*.19;
          float light=peak*(.46+.54*smoothstep(.0,.87,peak))/(1.+.166*peak);
          gl_FragColor.rgb=hue*light*radiance;
          gl_FragColor.a=clamp(gl_FragColor.a,0.,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }
  }
  function dispose(){
    const geometries=new Set()
    for(const mesh of group.children){
      geometries.add(mesh.geometry)
      mesh.material.dispose()
    }
    for(const g of geometries)g.dispose()
    group.removeFromParent()
  }
  return {group,gain,connect,dispose}
}
