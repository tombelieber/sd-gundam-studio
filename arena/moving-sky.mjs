import * as T from 'three'
import {bankVertex,bankFragment} from './cumulus.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function bindUniform(TSL, holder, fallback = 0) {
  if (!holder) return TSL.uniform(fallback)
  if (holder.isUniformNode) return holder
  const node = TSL.uniform(holder.value ?? fallback)
  if (typeof holder === 'object' && 'value' in holder) {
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

function makeFallback3D() {
  const tex = new T.Data3DTexture(new Uint8Array([0, 0]), 1, 1, 1)
  tex.format = T.RGFormat
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

function makeBankNodeMaterial(rt, uniforms, fallbackField) {
  const { TSL, WebGPU } = rt
  const {
    Fn, Loop, If, Break, vec2, vec3, vec4, float, int,
    dot, mix, clamp, smoothstep, sqrt, exp, sin, cos, max, min,
    uv, positionGeometry, texture3D,
  } = TSL
  const uEye = bindUniform(TSL, uniforms.uEye, new T.Vector3())
  const uSun = bindUniform(TSL, uniforms.uSun, new T.Vector3(0, 1, 0))
  const uCloud = bindUniform(TSL, uniforms.uCloud, 0)
  const uNight = bindUniform(TSL, uniforms.uNight, 0)
  const uTime = bindUniform(TSL, uniforms.uTime, 0)
  const fieldTex = texture3D(uniforms.field?.value || fallbackField)
  if (uniforms.field && typeof uniforms.field === 'object' && 'value' in uniforms.field) {
    const prevDesc = Object.getOwnPropertyDescriptor(uniforms.field, 'value')
    if (!prevDesc || prevDesc.configurable) {
      let cur = uniforms.field.value
      Object.defineProperty(uniforms.field, 'value', {
        configurable: true,
        enumerable: true,
        get() { return prevDesc?.get ? prevDesc.get.call(uniforms.field) : cur },
        set(v) {
          cur = v
          if (prevDesc?.set) prevDesc.set.call(uniforms.field, v)
          const next = v || fallbackField
          if (fieldTex.value !== next) fieldTex.value = next
        },
      })
    }
  }
  const vPolar = TSL.varyingProperty('vec2', 'vSkyBankPolar')
  const VAPOUR_Y0 = 222.0
  const VAPOUR_Y1 = 435.0
  const vapourHg = Fn(([c, g]) => {
    const g2 = g.mul(g)
    const d = max(float(1.0).add(g2).sub(float(2.0).mul(g).mul(c)), 1e-4)
    return float(1.0).sub(g2).div(float(12.5663706).mul(d).mul(sqrt(d)))
  })
  const vapourBaseH = Fn(([p, eye, t, ov]) => {
    const dXZ = p.xz.sub(eye.xz)
    const alt = p.y.add(dot(dXZ, dXZ).div(2548400.0))
    const hOut = alt.sub(VAPOUR_Y0).div(VAPOUR_Y1 - VAPOUR_Y0)
    const inside = hOut.greaterThan(0.0).and(hOut.lessThan(1.0))
    const res = float(0.0).toVar()
    If(inside, () => {
      const wind = vec3(-1.4, 0.04, 0.78).mul(t)
      const n0 = fieldTex.sample(p.add(wind).mul(vec3(0.00078, 0.00109, 0.00068))).level(0).rg
      const mass = mix(n0.r, float(0.5).mul(n0.r.add(n0.g)), 0.35)
      const topCap = mix(0.46, 0.98, clamp(ov.mul(0.45).add(n0.r.mul(0.65)), 0.0, 1.0))
      const prof = smoothstep(0.0, 0.12, hOut).mul(float(1.0).sub(smoothstep(topCap.mul(0.62), topCap, hOut)))
      const cov = mix(0.57, 0.19, ov)
      res.assign(clamp(mass.mul(prof).sub(cov).div(max(float(1.0).sub(cov), 0.05)), 0.0, 1.0))
    })
    return vec2(res, hOut)
  })
  const distanceToHeight = Fn(([altitude, dy]) => {
    const b = float(1274200.0).add(uEye.y).mul(dy)
    const c = altitude.sub(uEye.y).mul(float(2548400.0).add(uEye.y).add(altitude))
    return c.div(b.add(sqrt(b.mul(b).add(c))))
  })
  const material = new WebGPU.MeshBasicNodeMaterial({
    depthWrite: false, depthTest: false, toneMapped: false,
  })
  material.vertexNode = Fn(() => {
    // WebGPU RenderTarget clip y=+1 maps to texel row 0 (v=0), whereas
    // atmosphere.mjs samples sampleAt.y=1 at zenith. Flip uv.y on write so
    // v=0 stores horizon and v=1 stores zenith (preventing zenith pinwheel streaks).
    vPolar.assign(vec2(uv().x, float(1.0).sub(uv().y)))
    return vec4(positionGeometry.xy, 0.0, 1.0)
  })()
  material.fragmentNode = Fn(() => {
    const a = vPolar.x.sub(0.5).mul(6.2831853)
    const hAngle = vPolar.y.mul(vPolar.y).mul(1.5707963)
    const ch = cos(hAngle)
    const rd = vec3(cos(a).mul(ch), sin(hAngle), sin(a).mul(ch))
    const t0 = distanceToHeight(float(VAPOUR_Y0), rd.y)
    const span = min(distanceToHeight(float(VAPOUR_Y1), rd.y).sub(t0), 3800.0)
    const stretch = smoothstep(500.0, 2600.0, span).mul(0.52)
    const dark = smoothstep(0.72, 1.0, uNight)
    const gold = smoothstep(0.10, 0.67, uNight)
    const directCol = mix(mix(vec3(0.748, 0.677, 0.579), vec3(1.23, 0.492, 0.189), gold), vec3(0.065, 0.103, 0.164), dark).mul(float(1.0).sub(uCloud.mul(0.81)))
    const skyAmb = mix(mix(vec3(0.562, 0.72, 1.04), vec3(0.69, 0.36, 0.35), gold), vec3(0.04, 0.065, 0.145), dark).mul(float(1.0).sub(uCloud.mul(0.48)))
    const gndAmb = mix(mix(vec3(0.115, 0.16, 0.237), vec3(0.14, 0.076, 0.103), gold), vec3(0.008, 0.016, 0.037), dark).mul(float(1.0).sub(uCloud.mul(0.45)))
    const cosT = dot(rd, uSun)
    const phases = vec3(
      mix(vapourHg(cosT, 0.72), vapourHg(cosT, -0.22), 0.28),
      mix(vapourHg(cosT, 0.36), vapourHg(cosT, -0.11), 0.28),
      mix(vapourHg(cosT, 0.18), vapourHg(cosT, -0.05), 0.28),
    ).mul(12.5663706)
    const powderBias = float(0.64).mul(float(1.0).sub(clamp(cosT, 0.0, 1.0)))
    const sigmaE = mix(0.055, 0.12, uCloud)
    const accum = vec3(0.0).toVar()
    const trans = float(1.0).toVar()
    const wDist = float(0.0).toVar()
    const wSum = float(0.0).toVar()
    Loop(int(16), ({ i }) => {
      const f0 = float(i).div(16.0)
      const f1 = float(i).add(1.0).div(16.0)
      const d0 = t0.add(span.mul(mix(f0, f0.mul(f0), stretch)))
      const d1 = t0.add(span.mul(mix(f1, f1.mul(f1), stretch)))
      const ds = d1.sub(d0)
      const dist = mix(d0, d1, 0.49)
      const p = uEye.add(rd.mul(dist))
      const bh = vapourBaseH(p, uEye, uTime, uCloud)
      const base = bh.x
      const h = bh.y
      If(base.greaterThan(0.001), () => {
        const shear = vec3(-1.48, 0.08, 0.82).mul(uTime).add(vec3(16.0, 0.0, 8.0).mul(h))
        const n1 = fieldTex.sample(p.add(shear).mul(vec3(0.0022, 0.0029, 0.0024))).level(0).rg
        const detail = mix(n1.r, n1.g, mix(0.35, 0.78, h))
        const erode = detail.mul(mix(0.35, 0.17, uCloud)).mul(float(1.0).sub(base))
        const d = clamp(base.sub(erode).div(max(float(1.0).sub(erode), 0.05)), 0.0, 1.0)
        const dens = d.mul(mix(0.68, 1.18, smoothstep(0.06, 0.55, h)))
        If(dens.greaterThan(0.001), () => {
          const tau = dens.mul(6.0).mul(sigmaE).toVar()
          const sDist = float(12.0).toVar()
          const sStep = float(18.0).toVar()
          Loop(int(4), () => {
            const sh = vapourBaseH(p.add(uSun.mul(sDist)), uEye, uTime, uCloud).x
            tau.addAssign(sh.mul(sStep).mul(sigmaE).mul(0.78))
            sDist.addAssign(sStep)
            sStep.mulAssign(1.85)
          })
          const ms = exp(tau.negate().mul(vec3(1.0, 0.45, 0.20))).mul(vec3(1.0, 0.50, 0.25))
          const scatter = dot(ms, phases).mul(float(1.0).sub(powderBias.mul(exp(tau.mul(-1.8)))))
          const skyAO = mix(0.28, 1.0, smoothstep(0.0, 0.85, h)).mul(mix(1.0, 0.55, uCloud))
          const amb = mix(gndAmb, skyAmb, clamp(h.mul(1.15), 0.0, 1.0)).mul(mix(0.45, 1.0, skyAO)).mul(exp(dens.mul(-0.35)))
          const li = directCol.mul(scatter).add(amb)
          const stepTrans = exp(dens.negate().mul(sigmaE).mul(ds))
          const contrib = trans.mul(float(1.0).sub(stepTrans))
          accum.addAssign(li.mul(contrib))
          wDist.addAssign(contrib.mul(dist))
          wSum.addAssign(contrib)
          trans.mulAssign(stepTrans)
          If(trans.lessThan(0.015), () => {
            trans.assign(0.0)
            Break()
          })
        })
      })
    })
    const alpha = clamp(float(1.0).sub(trans), 0.0, 1.0)
    const avgDist = wDist.div(max(wSum, 0.0001))
    const veil = float(1.0).sub(exp(avgDist.negate().mul(mix(0.00029, 0.00053, uCloud))))
    const haze = skyAmb.mul(0.59).add(directCol.mul(0.22))
    const finalRgb = mix(accum, haze.mul(alpha), veil.mul(0.86))
    const fade = float(1.0).sub(smoothstep(3400.0, 9800.0, avgDist))
    return vec4(finalRgb, alpha).mul(fade).mul(alpha.greaterThan(1e-4).select(1.0, 0.0))
  })()
  material.userData.tslUniforms = uniforms
  return material
}

// Integrate in spherical coordinates once for the direct, water, and deck
// cameras. No view-dependent history follows a turn or a weapon sight.
export function movingSky(renderer,volume,dome){
  dome.cloudField={value:null}
  dome.bank0={value:null}
  dome.bank1={value:null}
  dome.frontBlend={value:-1}
  const rt=tslRt()
  const supportsFloat=rt ? true : !!renderer?.extensions?.has('EXT_color_buffer_float')
  if(volume?.byteLength!==48**3*2||!supportsFloat){
    return {update(){},setQuality(){}}
  }
  const field=new T.Data3DTexture(new Uint8Array(volume),48,48,48)
  field.format=T.RGFormat
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping
  field.magFilter=field.minFilter=T.LinearFilter
  field.unpackAlignment=1
  field.needsUpdate=true
  dome.cloudField.value=field
  const uniforms={field:dome.cloudField,uSun:{value:new T.Vector3()},uEye:{value:new T.Vector3()},
    uTime:{value:0},uCloud:{value:0},uNight:{value:0}}
  const fallbackField=rt ? makeFallback3D() : null
  const material=rt
    ? makeBankNodeMaterial(rt,uniforms,fallbackField)
    : new T.ShaderMaterial({uniforms,vertexShader:bankVertex,fragmentShader:bankFragment,
        depthWrite:false,depthTest:false,toneMapped:false})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const RT=rt ? rt.WebGPU.RenderTarget : T.WebGLRenderTarget
  const targets=[0,1].map(()=>new RT(1,1,{
    type:T.HalfFloatType,depthBuffer:false,wrapS:T.RepeatWrapping,
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false
  }))
  let index=0,q=-1,last=-10
  function setQuality(quality){
    if(q===quality)return
    q=quality
    const w=[0,512,1344][q]
    dome.frontBlend.value=-1
    last=-10
    for(const target of targets)target.setSize(w||1,w/4||1)
  }
  function update(eye,t,{cloud,sun,night}){
    if(!q)return
    const elapsed=t-last
    const period=q===2?1/12:1/4
    const reset=elapsed<0||elapsed>.35||uniforms.uEye.value.distanceToSquared(eye)>1024||
      Math.abs(cloud-uniforms.uCloud.value)>.22||Math.abs(night-uniforms.uNight.value)>.15
    if(reset||elapsed>=period-1e-6){
      index=1-index
      const old=renderer.getRenderTarget()
      const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
      const clear=renderer.autoClear
      try{
        uniforms.uEye.value.copy(eye)
        uniforms.uSun.value.copy(sun)
        uniforms.uTime.value=t
        uniforms.uCloud.value=cloud
        uniforms.uNight.value=night
        renderer.autoClear=false
        renderer.setRenderTarget(targets[index])
        renderer.render(quad,camera)
      }finally{
        renderer.autoClear=clear
        renderer.setRenderTarget(old,face,mip)
      }
      dome.bank0.value=targets[reset?index:1-index].texture
      dome.bank1.value=targets[index].texture
      last=t
    }
    dome.frontBlend.value=Math.min(1,(t-last)/period)
  }
  function recover(){
    field.needsUpdate=true
    dome.frontBlend.value=-1
    last=-10
    const prev=q
    q=-1
    for(const target of targets)target.dispose()
    if(prev>=0)setQuality(prev)
  }
  return {setQuality,update,recover}
}
