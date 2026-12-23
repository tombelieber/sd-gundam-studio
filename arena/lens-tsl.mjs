import { requireTslRuntime } from './renderer-backend.mjs'
import { tslLuma, tslSdBox2 } from './tsl-helpers.mjs'
import { MAX_GLASS_REGIONS } from './hud-glass-regions.mjs'

export { MAX_GLASS_REGIONS }

/**
 * WebGPU TSL post-processing pipeline mirroring `arena/lens.mjs` plus a native
 * single-pass **Shader Liquid Glass** compositor for up to 16 HUD capsules.
 *
 * Glass region UV convention: normalized `[0..1]` with `(x, y)` at **top-left**
 * (matching CSS/DOM bounding rects). Tuple format:
 *   `[x, y, w, h, radius, tintR, tintG, tintB, alpha]`
 * Object format is also accepted:
 *   `{ x, y, w, h, radius, tintR, tintG, tintB, alpha, frost?, rim? }`
 */
export function lensTSL(renderer, options = null) {
  const rt = requireTslRuntime()
  const { WebGPU, TSL } = rt
  const {
    Fn, If, Loop, float, vec2, vec3, vec4, uniform, uniformArray,
    pass, passTexture, texture: tslTexture, uv: tslUv, screenUV, screenCoordinate,
    mix, clamp, smoothstep, step, abs, dot, length, max, min, pow, exp, fract,
    sqrt, inversesqrt, normalize, cross, acesFilmicToneMapping, sRGBTransferOETF,
    NodeUpdateType
  } = TSL

  const keepHdrOnDrop = Boolean(options?.keepHdrOnDrop)
  const coarseMobile = Boolean(options?.coarseMobile)
  const amber = new WebGPU.Color(1, 0.464, 0.181)
  const sunScreen = new WebGPU.Vector3()
  const emptyVec2 = new WebGPU.Vector2(1, 1)

  const uPixel = uniform(new WebGPU.Vector2(1 / 1280, 1 / 720))
  const uUvScale = uniform(new WebGPU.Vector2(1, 1))
  const uUvMax = uniform(new WebGPU.Vector2(1, 1))
  const uShadeUvScale = uniform(new WebGPU.Vector2(1, 1))
  const uShadeUvMax = uniform(new WebGPU.Vector2(1, 1))
  const uClipZ = uniform(new WebGPU.Vector2(0.14, 3500))
  const uTanHalfFov = uniform(new WebGPU.Vector2(0.5, 0.5))
  const uMomentum = uniform(new WebGPU.Vector3(0, 0, 0))
  const uSunUv = uniform(new WebGPU.Vector2(0.5, 0.5))
  const uSunTint = uniform(new WebGPU.Color(1, 0.94, 0.86))
  const uSunlight = uniform(0)
  const uFocus = uniform(0)
  const uNight = uniform(0)
  const uWithShade = uniform(0)
  const uWithBloom = uniform(1)
  const uBloomSingleBand = uniform(0)
  const uDistantAA = uniform(0)
  const uEdgeAA = uniform(0)
  const uRenderScale = uniform(1)
  const uExposure = uniform(renderer?.toneMappingExposure ?? 1.05)
  const uAspect = uniform(16 / 9)
  const uGlassCount = uniform(0, 'int')
  const uHudActive = uniform(0)
  const dummyHudTex = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  dummyHudTex.magFilter = dummyHudTex.minFilter = WebGPU.LinearFilter
  dummyHudTex.generateMipmaps = false
  dummyHudTex.colorSpace = WebGPU.NoColorSpace ?? ''
  dummyHudTex.needsUpdate = true
  const tHud = TSL.texture(dummyHudTex)

  const glassRectsData = Array.from({ length: MAX_GLASS_REGIONS }, () => new WebGPU.Vector4(0, 0, 0, 0))
  const glassStyleData = Array.from({ length: MAX_GLASS_REGIONS }, () => new WebGPU.Vector4(0, 0.06, 0.1, 0.16))
  const glassAlphaData = Array.from({ length: MAX_GLASS_REGIONS }, () => new WebGPU.Vector4(0, 0.65, 0.85, 0))
  const uGlassRects = uniformArray(glassRectsData, 'vec4')
  const uGlassStyle = uniformArray(glassStyleData, 'vec4')
  const uGlassAlpha = uniformArray(glassAlphaData, 'vec4')

  let level = -1
  let hdrActive = false
  let renderScale = 1
  let lastPassW = 0
  let lastPassH = 0
  let glassCount = 0
  let pipeline = null
  let scenePass = null
  let sceneColorTex = null
  let sceneDepthTex = null
  let bloomNode = null
  let shadeNode = null
  let activeScene = null
  let activeCamera = null
  let activeForeground = null
  let outputNode = null
  let hudOverlay = null

  // Exact 1:1 parity with arena/lens.mjs: 5 full-screen passes (1 bright extract
  // + 2 near separable blur + 2 far separable blur) using 4 dedicated fixed-texture
  // blur materials/quads so WebGPU BindGroups stay 100% static (zero per-frame churn).
  class DualBandBloomNode extends WebGPU.TempNode {
    static get type() { return 'DualBandBloomNode' }
    constructor(inputNode) {
      super('vec4')
      this.inputNode = inputNode
      const makeTarget = name => {
        const target = new WebGPU.RenderTarget(1, 1, { depthBuffer: false, type: WebGPU.HalfFloatType })
        target.texture.name = name
        target.texture.generateMipmaps = false
        return target
      }
      this._light = makeTarget('DualBloom.near')
      this._pass = makeTarget('DualBloom.nearScratch')
      this._wide = makeTarget('DualBloom.far')
      this._widePass = makeTarget('DualBloom.farScratch')
      this._brightMat = null
      this._blurNearHMat = null
      this._blurNearVMat = null
      this._blurFarHMat = null
      this._blurFarVMat = null
      this._brightQuad = new WebGPU.QuadMesh()
      this._brightQuad.name = 'DualBloom [ Bright ]'
      this._nearHQuad = new WebGPU.QuadMesh()
      this._nearHQuad.name = 'DualBloom [ Near H ]'
      this._nearVQuad = new WebGPU.QuadMesh()
      this._nearVQuad.name = 'DualBloom [ Near V ]'
      this._farHQuad = new WebGPU.QuadMesh()
      this._farHQuad.name = 'DualBloom [ Far H ]'
      this._farVQuad = new WebGPU.QuadMesh()
      this._farVQuad.name = 'DualBloom [ Far V ]'
      this._size = new WebGPU.Vector2()
      this._strideNearH = uniform(new WebGPU.Vector2(0.8, 0))
      this._strideNearV = uniform(new WebGPU.Vector2(0, 0.8))
      this._strideFarH = uniform(new WebGPU.Vector2(1.86, 0))
      this._strideFarV = uniform(new WebGPU.Vector2(0, 1.86))
      this._texNearH = tslTexture(this._light.texture)
      this._texNearV = tslTexture(this._pass.texture)
      this._texFarH = tslTexture(this._light.texture)
      this._texFarV = tslTexture(this._widePass.texture)
      this._nearOut = passTexture(this, this._light.texture)
      this._farOut = passTexture(this, this._wide.texture)
      this._rendererState = undefined
      this.updateBeforeType = NodeUpdateType.FRAME
    }
    getNearTextureNode() { return this._nearOut }
    getFarTextureNode() { return this._farOut }
    setSize(width, height) {
      const w4 = Math.max(1, Math.ceil(width / 4))
      const h4 = Math.max(1, Math.ceil(height / 4))
      if (this._light.width !== w4 || this._light.height !== h4) {
        this._light.setSize(w4, h4)
        this._pass.setSize(w4, h4)
        this._strideNearH.value.set(0.8 / w4, 0)
        this._strideNearV.value.set(0, 0.8 / h4)
      }
      if (uBloomSingleBand.value < 0.5) {
        const w8 = Math.max(1, Math.ceil(width / 8))
        const h8 = Math.max(1, Math.ceil(height / 8))
        if (this._wide.width !== w8 || this._wide.height !== h8) {
          this._wide.setSize(w8, h8)
          this._widePass.setSize(w8, h8)
          this._strideFarH.value.set(1.86 / w8, 0)
          this._strideFarV.value.set(0, 1.86 / h8)
        }
      }
    }
    setup(builder) {
      const sharedCtx = builder.getSharedContext()
      const uvNode = tslUv()
      const highlight = delta => {
        const p = clamp(uvNode.mul(uUvScale).add(uPixel.mul(delta)), vec2(0, 0), uUvMax)
        const c = clamp(this.inputNode.sample(p).rgb, vec3(0, 0, 0), vec3(18, 18, 18))
        const top = max(c.r, max(c.g, c.b))
        const knee = smoothstep(0.69, 1.89, top)
        return c.mul(knee).mul(max(0, float(1).sub(float(0.68).div(max(0.001, top)))))
      }
      const brightNode = Fn(() => {
        const sum = highlight(vec2(-1, -1))
          .add(highlight(vec2(1, -1)))
          .add(highlight(vec2(-1, 1)))
          .add(highlight(vec2(1, 1)))
        return vec4(sum.mul(0.25), 1)
      })
      this._brightMat = this._brightMat || new WebGPU.NodeMaterial()
      this._brightMat.fragmentNode = brightNode().context(sharedCtx)
      this._brightMat.name = 'DualBloom_bright'
      this._brightMat.needsUpdate = true
      this._brightQuad.material = this._brightMat

      const buildBlurMat = (existing, name, texNode, strideNode) => {
        const blurNode = Fn(() => {
          const a = strideNode.mul(1.384615)
          const b = strideNode.mul(3.230769)
          const c0 = texNode.sample(uvNode).rgb.mul(0.227027)
          const c1 = texNode.sample(uvNode.sub(a)).rgb.add(texNode.sample(uvNode.add(a)).rgb).mul(0.316216)
          const c2 = texNode.sample(uvNode.sub(b)).rgb.add(texNode.sample(uvNode.add(b)).rgb).mul(0.070270)
          return vec4(c0.add(c1).add(c2), 1)
        })
        const mat = existing || new WebGPU.NodeMaterial()
        mat.fragmentNode = blurNode().context(sharedCtx)
        mat.name = name
        mat.needsUpdate = true
        return mat
      }
      this._blurNearHMat = buildBlurMat(this._blurNearHMat, 'DualBloom_blurNearH', this._texNearH, this._strideNearH)
      this._blurNearVMat = buildBlurMat(this._blurNearVMat, 'DualBloom_blurNearV', this._texNearV, this._strideNearV)
      this._blurFarHMat = buildBlurMat(this._blurFarHMat, 'DualBloom_blurFarH', this._texFarH, this._strideFarH)
      this._blurFarVMat = buildBlurMat(this._blurFarVMat, 'DualBloom_blurFarV', this._texFarV, this._strideFarV)
      this._nearHQuad.material = this._blurNearHMat
      this._nearVQuad.material = this._blurNearVMat
      this._farHQuad.material = this._blurFarHMat
      this._farVQuad.material = this._blurFarVMat

      return this._nearOut
    }
    updateBefore(frame) {
      if (uWithBloom.value < 0.5) return
      const { renderer } = frame
      this._rendererState = WebGPU.RendererUtils.resetRendererState(renderer, this._rendererState)
      try {
        const size = renderer.getDrawingBufferSize(this._size)
        this.setSize(Math.max(1, size.width), Math.max(1, size.height))

        // 1. Bright extract (quarter-res)
        renderer.setRenderTarget(this._light)
        this._brightQuad.render(renderer)

        // 2. Near separable blur (quarter-res, fixed textures -> 0 BindGroup churn)
        renderer.setRenderTarget(this._pass)
        this._nearHQuad.render(renderer)

        renderer.setRenderTarget(this._light)
        this._nearVQuad.render(renderer)

        // Skip far-band passes on coarseMobile q<=1 (-40% bloom render passes on TBDR GPUs,
        // matching WebGL2 arena/lens.mjs mobileSingleBand parity).
        if (uBloomSingleBand.value > 0.5) return

        // 3. Far separable blur (eighth-res, fixed textures -> 0 BindGroup churn)
        renderer.setRenderTarget(this._widePass)
        this._farHQuad.render(renderer)

        renderer.setRenderTarget(this._wide)
        this._farVQuad.render(renderer)
      } finally {
        WebGPU.RendererUtils.restoreRendererState(renderer, this._rendererState)
      }
    }
    dispose() {
      this._light.dispose()
      this._pass.dispose()
      this._wide.dispose()
      this._widePass.dispose()
      this._brightMat?.dispose?.()
      this._blurNearHMat?.dispose?.()
      this._blurNearVMat?.dispose?.()
      this._blurFarHMat?.dispose?.()
      this._blurFarVMat?.dispose?.()
      this._brightMat = null
      this._blurNearHMat = null
      this._blurNearVMat = null
      this._blurFarHMat = null
      this._blurFarVMat = null
    }
  }

  // Exact 1:1 parity with Prod arena/lens.mjs: evaluate contact SSAO + horizon sun
  // glare at half resolution (1/4 pixel invocations vs full-res) on q===2, with a
  // single pre-allocated RenderTarget, zero per-frame BindGroup churn, and
  // zero-reallocation viewport DRS scaling. Completely skipped (0 passes) on q<=1.
  class HalfResShadeNode extends WebGPU.TempNode {
    static get type() { return 'HalfResShadeNode' }
    constructor(depthNode) {
      super('vec4')
      this.depthNode = depthNode
      const target = new WebGPU.RenderTarget(1, 1, { depthBuffer: false, type: WebGPU.HalfFloatType })
      target.texture.name = 'HalfResShade.indirect'
      target.texture.generateMipmaps = false
      target.texture.minFilter = WebGPU.LinearFilter
      target.texture.magFilter = WebGPU.LinearFilter
      this._target = target
      this._shadeMat = null
      this._shadeQuad = new WebGPU.QuadMesh()
      this._shadeQuad.name = 'HalfResShade [ SSAO + Sun ]'
      this._size = new WebGPU.Vector2()
      this._vpW = 1
      this._vpH = 1
      this._vpScaled = false
      this._out = passTexture(this, this._target.texture)
      this._rendererState = undefined
      this.updateBeforeType = NodeUpdateType.FRAME
    }
    getTextureNode() { return this._out }
    applyViewport(w2, h2, shw, shh, scaled) {
      this._vpW = shw
      this._vpH = shh
      this._vpScaled = scaled
      if (scaled) {
        this._target.viewport?.set?.(0, 0, shw, shh)
        this._target.scissor?.set?.(0, 0, shw, shh)
        this._target.scissorTest = true
      } else {
        this._target.viewport?.set?.(0, 0, w2, h2)
        this._target.scissor?.set?.(0, 0, w2, h2)
        this._target.scissorTest = false
      }
    }
    setSize(width, height) {
      const w2 = Math.max(1, Math.ceil(width / 2))
      const h2 = Math.max(1, Math.ceil(height / 2))
      if (this._target.width !== w2 || this._target.height !== h2) {
        this._target.setSize(w2, h2)
        if (this._vpScaled) {
          const vw = Math.max(1, Math.min(w2, this._vpW))
          const vh = Math.max(1, Math.min(h2, this._vpH))
          this._target.viewport?.set?.(0, 0, vw, vh)
          this._target.scissor?.set?.(0, 0, vw, vh)
          this._target.scissorTest = true
        } else {
          this._target.scissorTest = false
        }
      }
      return { w2, h2 }
    }
    setup(builder) {
      const sharedCtx = builder.getSharedContext()
      const uvNode = tslUv()
      const depthTex = this.depthNode
      const eyeDepth = (uvCoord) => {
        const q = clamp(uvCoord, vec2(0, 0), uUvMax)
        const d = depthTex.sample(q).level(0).r
        return uClipZ.x.mul(uClipZ.y).div(max(uClipZ.y.sub(d.mul(uClipZ.y.sub(uClipZ.x))), 1e-5))
      }
      const viewPosAt = (uvCoord, z) => vec3(
        uvCoord.div(max(uUvScale, vec2(1e-4, 1e-4))).mul(2).sub(1).mul(uTanHalfFov).mul(z),
        z.negate()
      )
      const contactShade = Fn(([p]) => {
        const dC = depthTex.sample(p).level(0).r
        const vis = float(1).toVar()
        If(dC.lessThan(0.9999), () => {
          const zC = eyeDepth(p)
          const pC = viewPosAt(p, zC)
          const dx = vec2(uPixel.x.mul(2), 0)
          const dy = vec2(0, uPixel.y.mul(2))
          const zR = eyeDepth(p.add(dx))
          const zL = eyeDepth(p.sub(dx))
          const zU = eyeDepth(p.add(dy))
          const zD = eyeDepth(p.sub(dy))
          const useR = step(abs(zR.sub(zC)), abs(zL.sub(zC)))
          const useU = step(abs(zU.sub(zC)), abs(zD.sub(zC)))
          const dX = mix(pC.sub(viewPosAt(p.sub(dx), zL)), viewPosAt(p.add(dx), zR).sub(pC), useR)
          const dY = mix(pC.sub(viewPosAt(p.sub(dy), zD)), viewPosAt(p.add(dy), zU).sub(pC), useU)
          const n = normalize(cross(dX, dY))
          const worldR = clamp(zC.mul(0.024).add(0.16), 0.16, 5.5)
          const mpp = zC.mul(2).mul(uTanHalfFov.y).mul(uPixel.y).div(max(uUvScale.y, 1e-4))
          const pxR = clamp(worldR.div(max(mpp, 1e-5)), 2.2, 12.0)
          const invMaxDist = float(1).div(max(pxR.mul(mpp).mul(1.6), 1e-4))
          const sinBias = clamp(zC.mul(2.5e-5).add(0.12), 0.12, 0.22)
          const occ = float(0).toVar()
          const taps = [
            [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5],
            [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]
          ]
          for (const [tx, ty] of taps) {
            const at = clamp(p.add(vec2(tx, ty).mul(pxR).mul(uPixel)), vec2(0, 0), uUvMax)
            const dS = depthTex.sample(at).level(0).r
            const v = viewPosAt(at, eyeDepth(at)).sub(pC)
            const d2 = dot(v, v)
            const invD = inversesqrt(max(d2, 1e-10))
            const rNorm = d2.mul(invD).mul(invMaxDist)
            const elev = max(0, dot(n, v).mul(invD).sub(sinBias)).div(float(1).sub(sinBias))
            const falloff = float(1).sub(rNorm.mul(rNorm))
            const valid = step(dS, 0.9999).mul(step(rNorm, 1))
            occ.addAssign(elev.mul(falloff).mul(falloff).mul(valid))
          }
          const farFade = float(1).sub(smoothstep(uClipZ.y.mul(0.5), uClipZ.y.mul(0.85), zC))
          vis.assign(float(1).sub(clamp(occ.mul(0.3).mul(farFade), 0, 1).mul(0.43)))
        })
        return vis
      })
      const horizonSun = Fn(([uvScreen]) => {
        const accum = vec3(0, 0, 0).toVar()
        If(uSunlight.greaterThan(0.001), () => {
          const sunOff = uSunUv.sub(0.5)
          const aspect = vec2(uAspect, 1)
          const ray = sunOff.sub(uvScreen.sub(0.5)).mul(aspect)
          const mie = float(1).div(float(1).add(dot(ray, ray).mul(1.8)))
          const frameFade = float(1).sub(smoothstep(0.48, 0.72, max(abs(sunOff.x), abs(sunOff.y))))
          const r = length(ray)
          const glow = exp(r.mul(-5.8)).mul(0.24).add(exp(r.mul(-22)).mul(0.45))
          const ghostPos = vec2(0.5, 0.5).sub(sunOff.mul(0.55))
          const gr = length(uvScreen.sub(ghostPos).mul(aspect))
          const ghost = exp(gr.mul(gr).mul(-120)).mul(0.08)
          accum.assign(uSunTint.mul(glow.mul(mie).add(ghost)).mul(uSunlight).mul(frameFade).mul(0.42))
        })
        return accum
      })
      const shadeFrag = Fn(() => {
        const p = clamp(uvNode.mul(uUvScale), vec2(0, 0), uUvMax)
        return vec4(horizonSun(uvNode), contactShade(p))
      })
      this._shadeMat = this._shadeMat || new WebGPU.NodeMaterial()
      this._shadeMat.fragmentNode = shadeFrag().context(sharedCtx)
      this._shadeMat.name = 'HalfResShade_ssaoSun'
      this._shadeMat.needsUpdate = true
      this._shadeQuad.material = this._shadeMat
      return this._out
    }
    updateBefore(frame) {
      if (uWithShade.value < 0.5) return
      const { renderer } = frame
      this._rendererState = WebGPU.RendererUtils.resetRendererState(renderer, this._rendererState)
      try {
        const size = renderer.getDrawingBufferSize(this._size)
        this.setSize(Math.max(1, size.width), Math.max(1, size.height))
        renderer.setRenderTarget(this._target)
        this._shadeQuad.render(renderer)
      } finally {
        WebGPU.RendererUtils.restoreRendererState(renderer, this._rendererState)
      }
    }
    dispose() {
      this._target.dispose()
      this._shadeMat?.dispose?.()
      this._shadeMat = null
    }
  }

  function syncHudOverlayState() {
    const gpuHudLive = Boolean(hudOverlay && hudOverlay.active !== false)
    const liveTex = gpuHudLive && hudOverlay?.surfaceTexture ? hudOverlay.surfaceTexture : dummyHudTex
    if (tHud.value !== liveTex) tHud.value = liveTex
    uGlassCount.value = gpuHudLive && glassCount > 0 ? glassCount : 0
    return gpuHudLive
  }

  function setHudOverlay(overlay) {
    hudOverlay = overlay || null
    syncHudOverlayState()
  }

  function setGlassRegions(rects) {
    const list = Array.isArray(rects) ? rects : []
    const count = Math.min(MAX_GLASS_REGIONS, list.length)
    glassCount = count
    uGlassCount.value = (hudOverlay && hudOverlay.active !== false) ? count : 0
    for (let i = 0; i < MAX_GLASS_REGIONS; i++) {
      if (i < count) {
        const r = list[i]
        const isArr = Array.isArray(r)
        const x = Number(isArr ? r[0] : r?.x) || 0
        const y = Number(isArr ? r[1] : r?.y) || 0
        const w = Math.max(0, Number(isArr ? r[2] : r?.w) || 0)
        const h = Math.max(0, Number(isArr ? r[3] : r?.h) || 0)
        const rad = Math.max(0, Number(isArr ? r[4] : r?.radius) || 0)
        const tintR = Number(isArr ? r[5] : r?.tintR) ?? 0.08
        const tintG = Number(isArr ? r[6] : r?.tintG) ?? 0.12
        const tintB = Number(isArr ? r[7] : r?.tintB) ?? 0.18
        const alpha = Math.max(0, Math.min(1, Number(isArr ? r[8] : r?.alpha) ?? 0.42))
        const frost = Math.max(0, Math.min(1, Number(isArr ? 0.65 : (r?.frost ?? 0.65))))
        const rim = Math.max(0, Math.min(2, Number(isArr ? 0.85 : (r?.rim ?? 0.85))))
        glassRectsData[i].set(x, y, w, h)
        glassStyleData[i].set(rad, Number.isFinite(tintR) ? tintR : 0.08, Number.isFinite(tintG) ? tintG : 0.12, Number.isFinite(tintB) ? tintB : 0.18)
        glassAlphaData[i].set(alpha, frost, rim, w > 0.0005 && h > 0.0005 && alpha > 0.001 ? 1 : 0)
      } else {
        glassRectsData[i].set(0, 0, 0, 0)
        glassAlphaData[i].set(0, 0, 0, 0)
      }
    }
    return count
  }

  // Match Prod arena/lens.mjs:203 MSAA policy: 4x MSAA on q===2 ("高") only;
  // 0x MSAA on q<=1 ("中"/"低") to save fillrate and ~80MB MSAA VRAM.
  function desiredSceneSamples(q = level) {
    if (q < 2) return 0
    return renderer?.userData?.sceneSamples ?? renderer?.samples ?? 0
  }

  function syncSceneTargetGpu() {
    if (scenePass?.renderTarget && renderer?._initialized !== false && typeof renderer?.initRenderTarget === 'function') {
      try { renderer.initRenderTarget(scenePass.renderTarget) } catch {}
    }
  }

  function applyScale() {
    const w = Math.max(1, renderer?.domElement?.width || 1280)
    const h = Math.max(1, renderer?.domElement?.height || 720)
    const isFull = renderScale >= 0.999
    const sw = isFull ? w : Math.max(1, Math.min(w, Math.round(w * renderScale)))
    const sh = isFull ? h : Math.max(1, Math.min(h, Math.round(h * renderScale)))
    const scaled = !isFull && (sw < w || sh < h)
    uRenderScale.value = renderScale
    let resizedTarget = false
    // Keep scenePass.renderTarget pinned to full drawing-buffer dimensions (resolutionScale = 1)
    // so DRS steps NEVER reallocate the RenderTarget or rotate RenderContext.id (preventing
    // mid-combat NodeBuilder.build() invalidation of Hangar-compiled WebGPU pipelines).
    if (scenePass && (w !== lastPassW || h !== lastPassH)) {
      lastPassW = w
      lastPassH = h
      scenePass.setResolutionScale?.(1)
      scenePass.setSize?.(w, h)
      syncSceneTargetGpu()
      resizedTarget = true
    }
    if (scenePass) {
      if (scaled) {
        scenePass.setViewport?.(0, 0, sw, sh)
        scenePass.setScissor?.(0, 0, sw, sh)
        scenePass.renderTarget?.viewport?.set?.(0, 0, sw, sh)
        scenePass.renderTarget?.scissor?.set?.(0, 0, sw, sh)
        if (scenePass.renderTarget) scenePass.renderTarget.scissorTest = true
      } else {
        scenePass.setViewport?.(null)
        scenePass.setScissor?.(null)
        scenePass.renderTarget?.viewport?.set?.(0, 0, w, h)
        scenePass.renderTarget?.scissor?.set?.(0, 0, w, h)
        if (scenePass.renderTarget) scenePass.renderTarget.scissorTest = false
      }
    }
    const w2 = Math.max(1, Math.ceil(w / 2))
    const h2 = Math.max(1, Math.ceil(h / 2))
    const shw = isFull ? w2 : Math.max(1, Math.min(w2, Math.ceil(sw / 2)))
    const shh = isFull ? h2 : Math.max(1, Math.min(h2, Math.ceil(sh / 2)))
    const shScaled = !isFull && (shw < w2 || shh < h2)
    if (shadeNode) {
      shadeNode.setSize(w, h)
      shadeNode.applyViewport(w2, h2, shw, shh, shScaled)
    }
    uShadeUvScale.value.set(shw / w2, shh / h2)
    uShadeUvMax.value.set((shw - 0.5) / w2, (shh - 0.5) / h2)
    uUvScale.value.set(sw / w, sh / h)
    uUvMax.value.set((sw - 0.5) / w, (sh - 0.5) / h)
    uPixel.value.set(1 / w, 1 / h)
    uAspect.value = w / h
    return resizedTarget
  }

  function setRenderScale(nextScale) {
    const clamped = Math.max(0.65, Math.min(1, Number.isFinite(nextScale) ? nextScale : 1))
    if (Math.abs(clamped - renderScale) < 0.005) return
    renderScale = clamped
    applyScale()
  }

  function buildCompositeNode(colorTex, depthTex, nearBloomTex, farBloomTex, shadeTex) {
    const eyeDepth = (uvCoord) => {
      const p = clamp(uvCoord, vec2(0, 0), uUvMax)
      const d = depthTex.sample(p).level(0).r
      return uClipZ.x.mul(uClipZ.y).div(max(uClipZ.y.sub(d.mul(uClipZ.y.sub(uClipZ.x))), 1e-5))
    }

    const edgeFilterAA = Fn(([p, baseCol]) => {
      const out = baseCol.toVar()
      const dx = vec2(uPixel.x, 0)
      const dy = vec2(0, uPixel.y)
      const w = colorTex.sample(clamp(p.sub(dx), vec2(0, 0), uUvMax)).level(0).rgb
      const e = colorTex.sample(clamp(p.add(dx), vec2(0, 0), uUvMax)).level(0).rgb
      const n = colorTex.sample(clamp(p.sub(dy), vec2(0, 0), uUvMax)).level(0).rgb
      const s = colorTex.sample(clamp(p.add(dy), vec2(0, 0), uUvMax)).level(0).rgb
      const y = max(0, tslLuma(baseCol))
      const lw = max(0, tslLuma(w))
      const le = max(0, tslLuma(e))
      const ln = max(0, tslLuma(n))
      const ls = max(0, tslLuma(s))
      If(uDistantAA.greaterThan(0.5), () => {
        const amount = smoothstep(18, 30, eyeDepth(p))
        If(amount.greaterThan(0.001), () => {
          const gw = float(0.055).add(y).div(float(0.055).add(y.mul(0.46)).add(lw.mul(0.54)))
          const ge = float(0.055).add(y).div(float(0.055).add(y.mul(0.46)).add(le.mul(0.54)))
          const gn = float(0.055).add(y).div(float(0.055).add(y.mul(0.46)).add(ln.mul(0.54)))
          const gs = float(0.055).add(y).div(float(0.055).add(y.mul(0.46)).add(ls.mul(0.54)))
          const delta = w.sub(baseCol).mul(gw).add(e.sub(baseCol).mul(ge)).add(n.sub(baseCol).mul(gn)).add(s.sub(baseCol).mul(gs))
          out.assign(baseCol.add(delta.mul(amount.mul(0.074))))
        })
      })
      // Lightweight 1-pass perceptual-contrast edge AA for 1x native high-DPR (sceneSamples === 0):
      // Reinhard-compressed luma + Karis neighbor weighting prevents HDR fireflies and leaves flat textures untouched.
      If(uEdgeAA.greaterThan(0.5), () => {
        const ry = y.div(float(1).add(y))
        const rw = lw.div(float(1).add(lw))
        const re = le.div(float(1).add(le))
        const rn = ln.div(float(1).add(ln))
        const rs = ls.div(float(1).add(ls))
        const rMin = min(ry, min(min(rw, re), min(rn, rs)))
        const rMax = max(ry, max(max(rw, re), max(rn, rs)))
        const rRange = rMax.sub(rMin)
        If(rRange.greaterThan(max(0.08, rMax.mul(0.14))), () => {
          const isHoriz = step(abs(rw.add(re).sub(ry.mul(2))), abs(rn.add(rs).sub(ry.mul(2))))
          const wA = float(1).div(float(1).add(mix(lw, ln, isHoriz)))
          const wB = float(1).div(float(1).add(mix(le, ls, isHoriz)))
          const colA = mix(w, n, isHoriz)
          const colB = mix(e, s, isHoriz)
          const edgeAvg = colA.mul(wA).add(colB.mul(wB)).div(wA.add(wB))
          const blend = clamp(rRange.sub(0.08).mul(0.65), 0, 0.26)
          out.assign(mix(out, edgeAvg, blend))
        })
      })
      return out
    })

    const portraitDOF = Fn(([baseCol, p]) => {
      const out = baseCol.toVar()
      const spread = smoothstep(uFocus.add(4), uFocus.add(48), eyeDepth(p))
      If(spread.greaterThan(0.01), () => {
        const total = baseCol.toVar()
        const sum = float(1).toVar()
        const dx = float(0).toVar()
        const dy = float(1).toVar()
        const aspect = uPixel.x.div(max(uPixel.y, 1e-6))
        Loop(16, ({ i }) => {
          const ndx = dx.mul(-0.7374).sub(dy.mul(0.67549)).toVar()
          const ndy = dx.mul(0.67549).add(dy.mul(-0.7374)).toVar()
          dx.assign(ndx)
          dy.assign(ndy)
          const rad = float(0.00148).mul(sqrt(float(i).add(0.5)))
          const off = vec2(dx.mul(rad).mul(aspect), dy.mul(rad)).mul(spread).mul(uUvScale)
          const at = clamp(p.add(off), vec2(0, 0), uUvMax)
          const fgPass = step(uFocus.add(4), eyeDepth(at))
          total.addAssign(colorTex.sample(at).level(0).rgb.mul(fgPass))
          sum.addAssign(fgPass)
        })
        out.assign(mix(baseCol, total.div(sum), spread))
      })
      return out
    })

    const velocityPass = Fn(([p, uvScreen, original]) => {
      const out = original.toVar()
      const safeAspect = vec2(uPixel.y.div(max(uPixel.x, 1e-6)), 1)
      const rel = uvScreen.sub(0.5).mul(safeAspect)
      const radius = length(rel)
      const edge = smoothstep(0.18, 0.56, radius)
      const dashAmt = clamp(uMomentum.z, 0, 1)
      const radial = rel.div(max(radius, 1e-4))
      const vel = uMomentum.xy.mul(uUvScale).add(radial.mul(dashAmt.mul(0.5)))
      const speed = length(vel)
      const drive = clamp(speed.add(dashAmt.mul(0.75)), 0, 1).mul(edge)
      If(drive.greaterThan(1e-4), () => {
        const dir = mix(radial, vel.div(max(speed, 1e-4)), step(1e-4, speed))
        const uvDir = dir.div(safeAspect)
        const normUvDir = uvDir.mul(inversesqrt(max(dot(uvDir, uvDir), 1e-6)))
        const stepUv = normUvDir.mul(min(0.01, drive.mul(0.01)).mul(0.5)).mul(uUvScale)
        const base = max(original, vec3(0, 0, 0))
        const baseLuma = tslLuma(base)
        const wSum = float(0.36).div(float(1).add(baseLuma)).toVar()
        const accum = base.mul(wSum).toVar()
        Loop({ start: 1, end: 3 }, ({ i }) => {
          const tapW = mix(float(0.1), float(0.22), step(float(i), 1.5))
          const off = stepUv.mul(float(i))
          const sPos = max(colorTex.sample(clamp(p.add(off), vec2(0, 0), uUvMax)).level(0).rgb, vec3(0, 0, 0))
          const sNeg = max(colorTex.sample(clamp(p.sub(off), vec2(0, 0), uUvMax)).level(0).rgb, vec3(0, 0, 0))
          const wPos = tapW.div(float(1).add(tslLuma(sPos)))
          const wNeg = tapW.div(float(1).add(tslLuma(sNeg)))
          accum.addAssign(sPos.mul(wPos).add(sNeg.mul(wNeg)))
          wSum.addAssign(wPos.add(wNeg))
        })
        const smeared = accum.div(max(wSum, 1e-4))
        out.assign(mix(original, smeared, clamp(drive.div(float(1).add(baseLuma.mul(0.35))), 0, 1)))
      })
      return out
    })

    // Single-pass Liquid Glass compositor: refracts & frost-blurs live HDR+Bloom
    // inside up to 16 SDF rounded-rect HUD capsules with specular Fresnel rims.
    const applyLiquidGlass = Fn(([uvScreen, hdrColor, bloomMix]) => {
      const out = hdrColor.toVar()
      const corr = vec2(uAspect, 1)
      Loop({ start: 0, end: MAX_GLASS_REGIONS }, ({ i }) => {
        If(i.lessThan(uGlassCount), () => {
          const rect = uGlassRects.element(i)
          const style = uGlassStyle.element(i)
          const props = uGlassAlpha.element(i)
          If(props.w.greaterThan(0.5), () => {
            const halfSize = rect.zw.mul(0.5).mul(corr)
            const center = rect.xy.add(rect.zw.mul(0.5))
            const rel = uvScreen.sub(center).mul(corr)
            const rad = min(style.x, min(halfSize.x, halfSize.y))
            const d = tslSdBox2(rel, halfSize, rad)
            const aa = max(uPixel.y.mul(1.25), 0.0008)
            const mask = float(1).sub(smoothstep(aa.negate(), aa, d))
            If(mask.greaterThan(0.002), () => {
              const eps = max(uPixel.y.mul(2), 0.002)
              const gx = tslSdBox2(rel.add(vec2(eps, 0)), halfSize, rad).sub(d)
              const gy = tslSdBox2(rel.add(vec2(0, eps)), halfSize, rad).sub(d)
              const grad = normalize(vec2(gx, gy).add(vec2(1e-5, 0)))
              const edgeBand = smoothstep(-0.022, 0, d)
              const refractOff = grad.mul(edgeBand.mul(0.009)).div(corr)
              const sampleP = clamp(uvScreen.add(refractOff).mul(uUvScale), vec2(0, 0), uUvMax)
              // 5-tap frosted HDR blur reusing live scene + bloom energy.
              const spread = uPixel.mul(props.y.mul(5.5).add(1.2))
              const s0 = colorTex.sample(sampleP).level(0).rgb
              const s1 = colorTex.sample(clamp(sampleP.add(vec2(spread.x, spread.y)), vec2(0, 0), uUvMax)).level(0).rgb
              const s2 = colorTex.sample(clamp(sampleP.add(vec2(spread.x.negate(), spread.y)), vec2(0, 0), uUvMax)).level(0).rgb
              const s3 = colorTex.sample(clamp(sampleP.add(vec2(spread.x, spread.y.negate())), vec2(0, 0), uUvMax)).level(0).rgb
              const s4 = colorTex.sample(clamp(sampleP.add(vec2(spread.x.negate(), spread.y.negate())), vec2(0, 0), uUvMax)).level(0).rgb
              const frost = s0.mul(0.28).add(s1.add(s2).add(s3).add(s4).mul(0.18)).add(bloomMix.mul(0.35))
              const tint = vec3(style.y, style.z, style.w)
              const rimMask = exp(abs(d).mul(-220)).mul(props.z)
              const topSheen = smoothstep(0.0, 0.75, grad.y.negate()).mul(0.55).add(0.45)
              const glassCol = mix(frost.mul(0.86), tint, props.x).add(vec3(0.72, 0.86, 1).mul(rimMask.mul(topSheen).mul(0.52)))
              out.assign(mix(out, glassCol, mask))
            })
          })
        })
      })
      return out
    })

    return Fn(() => {
      const uvScreen = screenUV
      const p = clamp(uvScreen.mul(uUvScale), vec2(0, 0), uUvMax)
      const c = colorTex.sample(p).level(0).rgb.toVar()
      If(uFocus.greaterThan(0.001), () => {
        c.assign(portraitDOF(c, p))
      }).ElseIf(uDistantAA.add(uEdgeAA).greaterThan(0.5), () => {
        c.assign(edgeFilterAA(p, c))
      })
      If(uMomentum.z.greaterThan(0.001), () => {
        c.assign(velocityPass(p, uvScreen, c))
      })
      If(uWithShade.greaterThan(0.5), () => {
        const shadeP = clamp(uvScreen.mul(uShadeUvScale), vec2(0, 0), uShadeUvMax)
        const indirect = shadeTex.sample(shadeP).level(0)
        const vis = mix(1, indirect.a, 0.86)
        c.assign(c.mul(vis).add(indirect.rgb))
      })
      const bloomMix = vec3(0, 0, 0).toVar()
      If(uWithBloom.greaterThan(0.5), () => {
        const nearB = nearBloomTex.sample(uvScreen).level(0).rgb
        const b = vec3(0, 0, 0).toVar()
        If(uBloomSingleBand.greaterThan(0.5), () => {
          b.assign(nearB.mul(0.34))
        }).Else(() => {
          b.assign(nearB.mul(0.166).add(farBloomTex.sample(uvScreen).level(0).rgb.mul(0.216)))
        })
        b.mulAssign(float(1).add(uNight.mul(0.26)))
        bloomMix.assign(b)
        c.addAssign(b)
      })
      If(uGlassCount.greaterThan(0), () => {
        c.assign(applyLiquidGlass(uvScreen, c, bloomMix))
      })
      const l = tslLuma(c)
      const radius = uvScreen.sub(0.5)
      c.assign(mix(vec3(l, l, l), c, 1.065))
      c.mulAssign(mix(vec3(0.945, 1, 1.051), vec3(1.027, 1.012, 0.982), smoothstep(0.04, 0.88, l)))
      c.mulAssign(float(1.028).sub(smoothstep(0.045, 0.49, dot(radius, radius)).mul(0.255)))
      const linearClamped = max(c, vec3(0, 0, 0))
      // Single-pass ACES Filmic tonemapping + sRGB encode + 8-bit sky dither.
      const mapped = sRGBTransferOETF(acesFilmicToneMapping(linearClamped, uExposure))
      const dither = fract(float(52.982).mul(fract(dot(screenCoordinate.xy, vec2(0.06711, 0.00584))))).sub(0.5).div(255)
      const baseSrgb = max(mapped.add(dither), vec3(0, 0, 0))
      const finalRgb = baseSrgb.toVar()
      If(uHudActive.greaterThan(0.5), () => {
        const h = tHud.sample(uvScreen).level(0)
        finalRgb.assign(mix(baseSrgb, h.rgb, h.a))
      })
      return vec4(finalRgb, 1)
    })()
  }

  function ensurePipeline(scene, camera, forceRebuild = false) {
    const targetSamples = desiredSceneSamples(level)
    const sampleMismatch = Boolean(scenePass?.renderTarget && scenePass.renderTarget.samples !== targetSamples)
    if (!forceRebuild && !sampleMismatch && pipeline && activeScene === scene && activeCamera === camera) return
    activeScene = scene
    activeCamera = camera
    const PostCtor = WebGPU.RenderPipeline || WebGPU.PostProcessing
    if ((forceRebuild || sampleMismatch) && pipeline) {
      try { pipeline.dispose?.() } catch {}
      pipeline = null
    }
    if (!pipeline) {
      pipeline = new PostCtor(renderer)
      pipeline.outputColorTransform = false
    }
    scenePass?.dispose?.()
    bloomNode?.dispose?.()
    shadeNode?.dispose?.()
    scenePass = pass(scene, camera, { samples: targetSamples })
    scenePass.renderTarget.samples = targetSamples
    if (typeof renderer?.getOutputBufferType === 'function') {
      scenePass.renderTarget.texture.type = renderer.getOutputBufferType()
    } else if (WebGPU.HalfFloatType !== undefined) {
      scenePass.renderTarget.texture.type = WebGPU.HalfFloatType
    }
    if (renderer?.reversedDepthBuffer === true && scenePass.renderTarget.depthTexture && WebGPU.FloatType !== undefined) {
      scenePass.renderTarget.depthTexture.type = WebGPU.FloatType
    }
    const initW = Math.max(1, renderer?.domElement?.width || 1280)
    const initH = Math.max(1, renderer?.domElement?.height || 720)
    scenePass.setResolutionScale?.(1)
    scenePass.setSize?.(initW, initH)
    lastPassW = initW
    lastPassH = initH
    syncSceneTargetGpu()
    // Mirror WebGL2 arena/lens.mjs: render 1P foreground (forearms + MX2200 beam shields)
    // directly into scenePass.renderTarget BEFORE HDR bloom + ACES tonemapping, so beam
    // shields receive full HDR bloom and never disturb the swapchain color/depth buffers.
    const origUpdateBefore = scenePass.updateBefore.bind(scenePass)
    scenePass.updateBefore = (frame) => {
      origUpdateBefore(frame)
      if (!activeForeground) return
      const r = frame.renderer
      const prevRT = r.getRenderTarget()
      const prevMRT = r.getMRT()
      const prevClear = r.autoClear
      try {
        r.setRenderTarget(scenePass.renderTarget)
        r.setMRT(scenePass._mrt)
        activeForeground(r, activeCamera)
      } finally {
        r.setRenderTarget(prevRT)
        r.setMRT(prevMRT)
        r.autoClear = prevClear
      }
    }
    sceneColorTex = scenePass.getTextureNode('output')
    sceneDepthTex = scenePass.getTextureNode('depth')
    // Half-resolution SSAO + horizon sun pass matching arena/lens.mjs (4x fewer pixels on q=2, 0 on q<=1).
    shadeNode = new HalfResShadeNode(sceneDepthTex)
    shadeNode.setSize(initW, initH)
    // 5-pass dual-band HDR bloom matching arena/lens.mjs (near 0.166 + far 0.216).
    bloomNode = new DualBandBloomNode(sceneColorTex)
    bloomNode.setSize(initW, initH)
    outputNode = buildCompositeNode(
      sceneColorTex,
      sceneDepthTex,
      bloomNode.getNearTextureNode(),
      bloomNode.getFarTextureNode(),
      shadeNode.getTextureNode()
    )
    pipeline.outputNode = outputNode
    pipeline.needsUpdate = true
    applyScale()
  }

  function resize(q) {
    const nextLevel = Math.max(0, Math.min(2, Math.round(Number(q) || 0)))
    const useHdr = nextLevel > 0 || (keepHdrOnDrop && hdrActive)
    level = nextLevel
    hdrActive = useHdr
    const nextSamples = desiredSceneSamples(nextLevel)
    const samplesChanged = Boolean(scenePass?.renderTarget && scenePass.renderTarget.samples !== nextSamples)
    if (samplesChanged && activeScene && activeCamera) {
      // Rebuild scenePass + HalfResShadeNode + DualBandBloomNode + RenderPipeline cleanly
      // whenever MSAA sampleCount changes (q=2 <-> q<=1) so WebGPU BindGroupLayouts never
      // mix multisampled: 1 depth expectations with sampleCount: 1 depth textures.
      ensurePipeline(activeScene, activeCamera, true)
      return
    }
    if (pipeline && renderer?.domElement) {
      const w = Math.max(1, renderer.domElement.width || 1280)
      const h = Math.max(1, renderer.domElement.height || 720)
      pipeline.setSize?.(w, h)
      syncSceneTargetGpu()
    }
    applyScale()
  }

  function render(scene, camera, focus = 0, weather = null, foreground = null, motion = null, high = false) {
    if (level < 0) resize(1)
    const gpuHudLive = syncHudOverlayState()
    const hasTexHud = Boolean(gpuHudLive && hudOverlay?.surfaceTexture)
    const activeGlass = gpuHudLive && glassCount > 0
    if (!hdrActive && level === 0 && !activeGlass && !hasTexHud) {
      renderer.render(scene, camera)
      foreground?.(renderer, camera)
      hudOverlay?.render?.(renderer)
      return
    }
    ensurePipeline(scene, camera)
    const useBloom = level > 0
    uDistantAA.value = level === 2 && high && !foreground && !focus ? 1 : 0
    uEdgeAA.value = desiredSceneSamples(level) === 0 && level >= 1 && !foreground && !focus ? 1 : 0
    uFocus.value = level > 0 ? (Number(focus) || 0) : 0
    if (level > 0 && motion) uMomentum.value.copy(motion)
    else uMomentum.value.set(0, 0, 0)
    uClipZ.value.set(camera.near || 0.14, camera.far || 3500)
    uNight.value = weather?.night || 0
    uWithShade.value = level === 2 ? 1 : 0
    uWithBloom.value = useBloom ? 1 : 0
    uBloomSingleBand.value = (coarseMobile && level <= 1) ? 1 : 0
    uExposure.value = Number.isFinite(renderer?.toneMappingExposure) ? renderer.toneMappingExposure : 1.05
    if (level === 2 && weather?.sun) {
      const lensProj = camera.projectionMatrix.elements
      uTanHalfFov.value.set(1 / (lensProj[0] || 1), 1 / (lensProj[5] || 1))
      sunScreen.copy(weather.sun).transformDirection(camera.matrixWorldInverse)
      const visible = !focus && !foreground && sunScreen.z < -0.05
      uSunlight.value = visible ? (1 - (weather.cloud || 0)) * (0.97 - 0.92 * (weather.night || 0) ** 6) : 0
      if (visible) {
        sunScreen.applyMatrix4(camera.projectionMatrix)
        uSunUv.value.set(0.5 + 0.5 * sunScreen.x, 0.5 - 0.5 * sunScreen.y)
        uSunTint.value.setRGB(1, 0.94, 0.86).lerp(amber, Math.min(1, (weather.night || 0) * 1.28))
      }
    } else {
      uSunlight.value = 0
    }
    if (hasTexHud) {
      hudOverlay.syncTextures?.()
      if (hudOverlay.surfaceTexture && tHud.value !== hudOverlay.surfaceTexture) {
        tHud.value = hudOverlay.surfaceTexture
      }
      uHudActive.value = 1
    } else {
      uHudActive.value = 0
    }
    activeForeground = foreground || null
    renderer.setRenderTarget?.(null)
    try {
      pipeline.render()
    } finally {
      activeForeground = null
    }
    if (hudOverlay && !hudOverlay.surfaceTexture) {
      hudOverlay.render?.(renderer)
    }
  }

  function recover() {
    dispose()
    level = -1
    hdrActive = false
    renderScale = 1
    lastPassW = 0
    lastPassH = 0
  }

  function dispose() {
    try { shadeNode?.dispose?.() } catch {}
    try { bloomNode?.dispose?.() } catch {}
    try { scenePass?.dispose?.() } catch {}
    try { pipeline?.dispose?.() } catch {}
    shadeNode = null
    bloomNode = null
    scenePass = null
    sceneColorTex = null
    sceneDepthTex = null
    pipeline = null
    activeScene = null
    activeCamera = null
    outputNode = null
  }

  return {
    prepare(scene, camera) {
      if (level < 0) resize(1)
      if (!hdrActive && level === 0) return
      ensurePipeline(scene, camera)
      if (pipeline && renderer?.domElement) {
        const w = Math.max(1, renderer.domElement.width || 1280)
        const h = Math.max(1, renderer.domElement.height || 720)
        pipeline.setSize?.(w, h)
      }
      applyScale()
    },
    resize,
    setRenderScale,
    setGlassRegions,
    setHudOverlay,
    render,
    recover,
    dispose,
    get gpuHud() { return Boolean(hudOverlay && hudOverlay.active !== false) },
    get frameBuffer() { return scenePass?.renderTarget ?? null },
    get mrt() { return scenePass?._mrt ?? null },
    get colorMap() { return scenePass?.getTextureNode?.('output')?.value ?? null },
    get renderScale() { return renderScale },
    get glassCount() { return glassCount },
    get activeGlassCount() { return uGlassCount.value },
    get bloomNode() { return bloomNode },
    get shadeNode() { return shadeNode },
    get glassRegions() {
      return {
        count: glassCount,
        maxRegions: MAX_GLASS_REGIONS,
        rects: glassRectsData.slice(0, glassCount),
        styles: glassStyleData.slice(0, glassCount),
        alphas: glassAlphaData.slice(0, glassCount),
        size: emptyVec2
      }
    },
    get postProcessing() { return pipeline },
    get outputNode() { return outputNode },
    get isTSL() { return true }
  }
}
