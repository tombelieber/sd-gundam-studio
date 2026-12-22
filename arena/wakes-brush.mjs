import {lace as foam} from './wake-lace.mjs'
import {airborne} from './wake-fountain.mjs'
import * as T from 'three'
import {waveGLSL} from './water-height.mjs'

// Each patch is a short length of the wake, or a whole ring for a pressure
// pulse. The front moves outward, then slows as entrained bubbles disperse.
// Follow the same waves as the harbour itself, including during a gust.
const surface = waveGLSL + `
  uniform vec4 jet;
  varying vec2 paper;
  void main() {
    float age = clock - birth.x;
    float u = age / birth.y;
    float pulse = launch.w;
    float side = position.x;
    float across = position.y;
    float drift = age/(1. + 1.4*age);
    float offset = launch.z * drift;
    float width = .58 + 1.5*drift;
    float r = origin.w + offset + across*width;
    vec2 dir = launch.xy;
    vec2 along = vec2(-dir.y,dir.x);
    vec2 p;
    if (pulse > 0.) {
      float arc = side * 3.14159265;
      p = vec2(sin(arc),cos(arc)) * max(.01,r+(.12*sin(7.*arc+birth.x)+.05*cos(16.*arc+clock))*width);
    } else {
      p = (r - .34*side*side*(.4+drift))*dir + side*(birth.w + .65*drift)*along;
    }
    p += origin.xz + wind*.057*age;
    vec4 wave = harbourWave(p,clock,wind,rain);
    float amount = birth.z * pow(max(0.,1.-u),1.45);
    float crest = exp(-13.*(across-.14)*(across-.14));
    float sea = wave.x + harbourJet(p,jet,clock).x;
    float y = mix(-3.,sea,harbourFade(p-cameraPosition.xz)) + .035 + amount * crest * (.29 + .11*sin(3.1*p.x + 4.8*p.y+birth.x));
    paper = p - drift*dir*1.7 - wind*.031*age;
    shape = vec4(side,across,pulse,wave.w);
    vec4 view = viewMatrix*vec4(p.x,y,p.y,1.);
    power = amount * (1.-smoothstep(65.,150.,-view.z));
    gl_Position = projectionMatrix*view;
  }`

const vapour = `
  varying float heightAtSheet;
  varying vec4 edgeControls;
  void main() {
    float r = dot(shape.xy,shape.xy);
    if(r>1.)discard;
    float alpha = (1.-smoothstep(.06,1.,r));
    if(shape.z>1.5){
      vec2 q=shape.xy*5. + shape.w*421.;
      q+=.31*sin(q.yx*1.15);
      vec2 cell=floor(q);
      vec3 seed=fract(cell.xyx*vec3(.1031,.11369,.13787));
      seed+=dot(seed,seed.yzx+19.19);
      seed=fract((seed.xxy+seed.yzz)*seed.zyx);
      vec2 delta=fract(q)-(.05+.9*seed.xy);
      float aa=min(.34,.5*fwidth(q.y));
      float radius=.011+.21*seed.z*seed.z;
      alpha*=smoothstep(.25,.7,seed.z)*(1.-smoothstep(radius-aa,radius+aa+.03,length(delta)));
    } else if(shape.z>.5){
      vec2 p = shape.xy*.14 + shape.w;
      float f = texture2D(grain,p).r + .33*texture2D(grain,3.*p+.04*clock).r;
      alpha *= smoothstep(.3,1.,f-.25*r);
    }
    float crossR2 = r;
    float crossHN = heightAtSheet * edgeControls.x;
    float crossDomeLift = edgeControls.y * min(crossR2, 1.5);
    float crossU = clamp(crossHN - crossDomeLift, 0.0, 1.0);
    float crossHermite = crossU * crossU * (3.0 - 2.0 * crossU);
    float crossFloor = mix(crossHermite, crossHermite * crossHermite, 0.45 * edgeControls.w);
    float crossNearWater = 1.0 - smoothstep(0.0, 1.65, crossHN);
    float crossEdgeMask = 1.0 - smoothstep(0.42, 1.0, crossR2);
    float crossAntiBox = mix(1.0, crossEdgeMask, edgeControls.z * crossNearWater);
    float crossMask = crossFloor * crossAntiBox;
    alpha *= crossMask;
    gl_FragColor = vec4(whitewater*mix(1.67,1.,shape.z==1.?1.:0.),alpha*power);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

// Periodic multi-scale turbulence shared by surface foam and airborne mist.
function turbulence() {
  const n=128, field=new Float32Array(n*n)
  let seed=7
  for(let size=4;size<=n;size*=2) {
    const layer=Float32Array.from({length:size*size},()=>
      ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5))
    const sample=(x,y)=>layer[(x%size)+(y%size)*size]
    const scale=size/n
    for(let y=0;y<n;y++)for(let x=0;x<n;x++) {
      const i=Math.floor(x*scale),j=Math.floor(y*scale)
      const u=x*scale-i,v=y*scale-j
      const a=sample(i,j)*(1-u)+sample(i+1,j)*u
      const b=sample(i,j+1)*(1-u)+sample(i+1,j+1)*u
      field[x+y*n]+=(a*(1-v)+b*v)*size**(-.27)
    }
  }
  const pixels=Uint8Array.from(field,k=>Math.min(255,Math.max(0,128+k*223)))
  const map=new T.DataTexture(pixels,n,n,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.needsUpdate=true
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  return map
}

const varyings=`
  varying vec4 shape;
  varying float power;
  uniform float clock;
`
const attributes=`
  attribute vec4 origin;
  attribute vec4 launch;
  attribute vec4 birth;
  uniform vec2 wind;
  uniform float rain;
`
const colors=`
  uniform sampler2D grain;
  uniform vec3 whitewater;
`

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

const WAKE_SPECTRUM = [
  [8.62, 0.36, 0.079, 0.13], [6.34, 3.94, 0.061, 3.52],
  [5.37, 2.12, 0.051, 4.32], [4.53, 5.44, 0.046, 1.72],
  [3.75, 1.08, 0.033, 5.86], [2.83, 2.89, 0.028, 2.51],
  [2.13, 4.81, 0.021, 0.65], [1.67, 6.14, 0.014, 3.95],
].map(([len, theta, amp, phase]) => {
  const k = 2 * Math.PI / len
  return { dx: Math.cos(theta), dz: Math.sin(theta), k, amp, phase, omega: Math.sqrt(9.81 / 5 * k) }
})

function makeWakeNodeMaterial(rt, uniforms, sea) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Loop, Discard, vec2, vec3, vec4, float, int, mat2,
    abs, clamp, cos, dFdx, dFdy, dot, exp, floor, fract, fwidth, inversesqrt,
    length, max, min, mix, mod, normalize, pow, sin, smoothstep, sqrt, step,
    attribute, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    positionGeometry, texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const clock = bindU(uniforms.clock, 0)
  const wind = bindU(uniforms.wind, new T.Vector2())
  const rain = bindU(uniforms.rain, 0)
  const jet = bindU(uniforms.jet, new T.Vector4())
  const whitewater = bindU(uniforms.whitewater, new T.Color())
  const fb = new T.DataTexture(new Uint8Array([128]), 1, 1, T.RedFormat)
  fb.needsUpdate = true
  const grain = texture(uniforms.grain?.value || fb)
  grain.onRenderUpdate(() => uniforms.grain?.value || fb)

  const vShape = varyingProperty('vec4', sea ? 'vFoamShape' : 'vMistShape')
  const vPower = varyingProperty('float', sea ? 'vFoamPower' : 'vMistPower')
  const vPaper = sea ? varyingProperty('vec2', 'vFoamPaper') : null
  const vHeightAtSheet = sea ? null : varyingProperty('float', 'vMistHeight')
  const vEdgeControls = sea ? null : varyingProperty('vec4', 'vMistEdge')

  const material = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false,
    side: sea ? T.DoubleSide : T.FrontSide, forceSinglePass: true, fog: false,
  })

  if (sea) {
    material.vertexNode = Fn(() => {
      const origin = attribute('origin', 'vec4')
      const launch = attribute('launch', 'vec4')
      const birth = attribute('birth', 'vec4')
      const pos = positionGeometry
      const age = clock.sub(birth.x)
      const u = age.div(birth.y)
      const pulse = launch.w
      const side = pos.x
      const across = pos.y
      const drift = age.div(float(1.0).add(age.mul(1.4)))
      const offset = launch.z.mul(drift)
      const width = float(0.58).add(drift.mul(1.5))
      const r = origin.w.add(offset).add(across.mul(width))
      const dir = launch.xy
      const along = vec2(dir.y.negate(), dir.x)
      const p = vec2(0.0).toVar()
      If(pulse.greaterThan(0.0), () => {
        const arc = side.mul(3.14159265)
        const rad = max(0.01, r.add(sin(arc.mul(7.0).add(birth.x)).mul(0.12).add(cos(arc.mul(16.0).add(clock)).mul(0.05)).mul(width)))
        p.assign(vec2(sin(arc), cos(arc)).mul(rad))
      }).Else(() => {
        p.assign(dir.mul(r.sub(side.mul(side).mul(0.34).mul(float(0.4).add(drift)))).add(along.mul(side.mul(birth.w.add(drift.mul(0.65))))))
      })
      p.addAssign(origin.xz.add(wind.mul(age.mul(0.057))))
      const speed = max(0.001, length(wind))
      const energy = float(0.47).add(min(1.0, speed.div(15.0)).mul(0.77)).add(rain.mul(0.32))
      const wDir = wind.div(speed)
      const waveH = float(0.0).toVar()
      const waveW = float(0.0).toVar()
      for (const b of WAKE_SPECTRUM) {
        const bDir = vec2(b.dx, b.dz)
        const travel = max(0.0, dot(bDir, wDir))
        const amp = float(b.amp).mul(float(0.35).add(travel.mul(travel).mul(0.88)))
        const ang = dot(bDir, p).mul(b.k).add(b.phase).sub(clock.mul(b.omega))
        const s = sin(ang)
        waveH.addAssign(amp.mul(s.add(s.mul(s).mul(2.0).sub(1.0).mul(0.12))))
        waveW.addAssign(amp.mul(b.k).mul(s))
      }
      const jetLift = float(0.0).toVar()
      const sJet = clamp(jet.z, 0.0, 1.0)
      If(sJet.greaterThan(0.0), () => {
        const dJ = p.sub(jet.xy)
        const r2J = dot(dJ, dJ)
        const uJ = r2J.mul(1.0 / (3.35 * 3.35))
        If(uJ.lessThan(1.0), () => {
          const spd = clamp(jet.w, 0.0, 1.0)
          const rJ = sqrt(r2J)
          const m = float(1.0).sub(uJ)
          const m2 = m.mul(m)
          const baseH = float(0.205).mul(sJet).mul(float(1.0).sub(spd.mul(0.25))).mul(m2).mul(m).mul(uJ.mul(5.0).sub(1.0))
          const ripH = float(0.295).mul(sJet).mul(float(1.0).sub(spd.mul(0.30))).mul(uJ).mul(m2).mul(sin(rJ.mul(4.0).sub(clock.mul(8.0))))
          jetLift.assign(baseH.add(ripH))
        })
      })
      const amount = birth.z.mul(pow(max(0.0, float(1.0).sub(u)), 1.45))
      const crest = exp(across.sub(0.14).mul(across.sub(0.14)).mul(-13.0))
      const seaY = float(-3.0).add(waveH.mul(energy)).add(jetLift)
      const fade = float(1.0).sub(smoothstep(7.0, 34.0, length(p.sub(cameraPosition.xz))))
      const y = mix(-3.0, seaY, fade).add(0.035).add(amount.mul(crest).mul(float(0.29).add(sin(p.x.mul(3.1).add(p.y.mul(4.8)).add(birth.x)).mul(0.11))))
      vPaper.assign(p.sub(dir.mul(drift.mul(1.7))).sub(wind.mul(age.mul(0.031))))
      vShape.assign(vec4(side, across, pulse, waveW.mul(energy)))
      const view = cameraViewMatrix.mul(vec4(p.x, y, p.y, 1.0))
      vPower.assign(amount.mul(float(1.0).sub(smoothstep(65.0, 150.0, view.z.negate()))))
      return cameraProjectionMatrix.mul(view)
    })()

    const out = Fn(() => {
      const pulse = clamp(vShape.z, 0.0, 1.0)
      const yDist = abs(vShape.y)
      const xDist = abs(vShape.x)
      const edgeY = float(1.0).sub(smoothstep(0.78, 1.0, yDist))
      const edgeX = mix(float(1.0).sub(smoothstep(0.68, 1.0, xDist)), 1.0, pulse)
      const hardMask = edgeY.mul(edgeX)
      const wLen = length(wind)
      const wDir = wLen.greaterThan(1e-4).select(wind.div(wLen), vec2(1.0, 0.0))
      const dpDx = dFdx(vPaper)
      const dpDy = dFdy(vPaper)
      const fwPaper = fwidth(vPaper)
      const pxPaper = max(max(fwPaper.x, fwPaper.y), 1e-6)
      const jx = dpDx.div(pxPaper)
      const jy = dpDy.div(pxPaper)
      const det = jx.x.mul(jy.y).sub(jx.y.mul(jy.x))
      const ja = dot(jx, jx)
      const jb = dot(jy, jy)
      const jc = dot(jx, jy)
      const jTr = ja.add(jb)
      const jDisc = sqrt(max(ja.sub(jb).mul(ja.sub(jb)).add(jc.mul(jc).mul(4.0)), 0.0))
      const pxCm = pxPaper.mul(sqrt(jTr.add(jDisc).mul(0.5))).mul(500.0)
      const dsy = vec2(dFdx(vShape.y), dFdy(vShape.y))
      const nsy = dsy.div(max(fwidth(vShape.y), 1e-6))
      const gradY = vec2(nsy.x.mul(jy.y).sub(nsy.y.mul(jx.y)), jx.x.mul(nsy.y).sub(jy.x.mul(nsy.x)))
      const acrossDir = abs(det).greaterThan(1e-4).and(dot(gradY, gradY).greaterThan(1e-6))
        .select(normalize(gradY.mul(det.greaterThan(0.0).select(1.0, -1.0))), wDir)
      const alongDir = vec2(acrossDir.y.negate(), acrossDir.x)
      const windAlong = dot(wDir, alongDir)
      const wake = clamp(float(0.55).sub(vShape.y.mul(0.55)), 0.0, 1.0)
      const crest = clamp(vShape.w.mul(2.5).add(0.5), 0.0, 1.0)
      const tSlow = fract(clock.mul(0.031)).mul(6.2831853)
      const tMed = fract(clock.mul(0.067)).mul(6.2831853)
      const tFast = fract(clock.mul(0.139)).mul(6.2831853)
      const g0 = grain.sample(vPaper.mul(0.62)).r.sub(0.5).mul(5.0)
      const g1 = grain.sample(mat2(0.766, -0.643, 0.643, 0.766).mul(vPaper).mul(1.13).add(vec2(0.37, 0.71))).r.sub(0.5).mul(5.0)
      const cS = cos(tSlow)
      const sS = sin(tSlow)
      const eddy = vec2(g0.mul(cS).sub(g1.mul(sS)), g0.mul(sS).add(g1.mul(cS)))
      const tearAmp = mix(0.028, 0.072, wake).mul(float(0.75).add(vPower.mul(0.25)))
      const pSwirl = vPaper
        .add(acrossDir.mul(eddy.x.mul(tearAmp).sub(abs(eddy.y).mul(0.022).mul(wake))))
        .add(alongDir.mul(eddy.y.add(eddy.x.mul(0.48).mul(windAlong.mul(0.6).add(g0.mul(0.4)))).mul(tearAmp).mul(0.85)))
      const g2 = grain.sample(mat2(0.866, -0.5, 0.5, 0.866).mul(pSwirl).mul(2.85)).r.sub(0.5).mul(5.0)
      const g3 = grain.sample(mat2(-0.342, -0.940, 0.940, -0.342).mul(pSwirl).mul(4.35).add(vec2(0.19, 0.63))).r.sub(0.5).mul(5.0)
      const cM = cos(tMed.add(g0.mul(0.85)))
      const sM = sin(tMed.add(g0.mul(0.85)))
      const fA = g2.mul(cM).sub(g3.mul(sM))
      const fB = g2.mul(sM).add(g3.mul(cM))
      const bias = g1.mul(0.22)
      const u0 = fA.add(bias)
      const u1 = fA.mul(-0.5).add(fB.mul(0.8660254)).sub(bias.mul(0.5))
      const u2 = fA.mul(-0.5).sub(fB.mul(0.8660254)).sub(bias.mul(0.5))
      const m1 = max(u0, max(u1, u2))
      const m2 = max(min(u0, u1), min(max(u0, u1), u2))
      const m3 = min(u0, min(u1, u2))
      const cellGap = m1.sub(m2)
      const nodeBoost = float(1.0).sub(smoothstep(0.05, 0.55, m1.sub(m3)))
      const pFine = pSwirl.add(vec2(fA, fB).mul(0.016))
      const g4 = grain.sample(mat2(0.574, -0.819, 0.819, 0.574).mul(pFine).mul(14.5).add(vec2(0.53, 0.29))).r.sub(0.5).mul(5.0)
      const leadFade = float(1.0).sub(smoothstep(0.25, 1.0, vShape.y))
      const trailFade = smoothstep(-1.0, 0.30, vShape.y)
      const coreBand = sqrt(leadFade).mul(trailFade).mul(sqrt(trailFade))
      const sideTaper = mix(float(1.0).sub(smoothstep(0.15, 1.0, xDist)), 1.0, pulse)
      const pinnate = eddy.x.mul(0.55).add(fA.mul(0.45)).mul(mix(0.32, 0.58, wake))
        .add(fB.mul(0.60).add(g4.mul(0.40)).mul(mix(0.20, 0.36, wake)))
      const curBoost = clamp(vShape.w.mul(2.2), -0.35, 0.45)
      const radial = length(vec2(xDist.mul(1.18), vShape.y.add(0.08).mul(1.06))).add(eddy.x.mul(0.26)).add(g1.mul(0.16))
      const organicMask = mix(float(1.0).sub(smoothstep(0.42, 0.90, radial)), 1.0, pulse).mul(float(1.0).sub(smoothstep(0.68, 1.0, yDist)))
      const budget = clamp(vPower.mul(float(1.16).add(curBoost.mul(0.36))).mul(coreBand).mul(sideTaper).add(pinnate.mul(vPower).mul(hardMask).mul(0.62)).mul(organicMask), 0.0, 1.0)
      const fineLod = float(1.0).sub(smoothstep(1.8, 7.5, pxCm))
      const wallWidth = mix(0.035, 0.24, budget).add(nodeBoost.mul(budget).mul(0.11))
      const aaCell = max(fwidth(cellGap).mul(1.15), 0.028)
      const energyKeep = wallWidth.div(max(wallWidth, aaCell))
      const primaryLace = float(1.0).sub(smoothstep(max(wallWidth.sub(aaCell), 0.0), wallWidth.add(aaCell), max(cellGap.sub(g4.mul(fineLod).mul(0.055)), 0.0)))
        .mul(mix(energyKeep, 1.0, 0.35))
      const subW = mix(0.05, 0.22, budget)
      const aaSub = max(fwidth(g4).mul(1.15), 0.05)
      const subWall = float(1.0).sub(smoothstep(max(subW.sub(aaSub), 0.0), subW.add(aaSub), abs(g4)))
        .mul(mix(subW.div(max(subW, aaSub)), 1.0, 0.25))
      const nearWall = float(1.0).sub(smoothstep(0.08, 0.62, cellGap))
      const subLace = subWall.mul(nearWall).mul(mix(0.35, 1.0, fineLod)).mul(smoothstep(0.08, 0.55, budget))
      const bubbleLod = float(1.0).sub(smoothstep(0.55, 2.2, pxCm))
      const bubbleMask = float(0.0).toVar()
      If(bubbleLod.greaterThan(0.001), () => {
        const qS = fract(pFine).mul(115.0).sub(0.5)
        const bBase = floor(qS)
        const bFrac = qS.sub(bBase)
        const bHit = float(0.0).toVar()
        const aaB = max(pxCm.mul(0.23), 0.025)
        Loop(int(4), ({ i }) => {
          const ox = float(i.bitAnd(1))
          const oy = float(i.shiftRight(1))
          const o = vec2(ox, oy)
          const cidU = bBase.add(o)
          const cid = cidU.sub(floor(cidU.div(115.0)).mul(115.0))
          const h3 = fract(cid.xyx.mul(vec3(0.1031, 0.1030, 0.0973))).toVar()
          h3.addAssign(dot(h3, h3.yzx.add(33.33)))
          const rnd = fract(h3.xxy.add(h3.yzz).mul(h3.zyx))
          const cPos = o.add(rnd.xy.sub(0.5).mul(0.44))
          const rad = float(0.16).add(rnd.z.mul(0.24)).mul(float(0.62).add(sin(tFast.add(rnd.z.mul(6.2831853))).mul(0.38)))
          const d = length(bFrac.sub(cPos))
          const cap = float(1.0).sub(smoothstep(rad.sub(aaB), rad.add(aaB), d))
          const rim = smoothstep(rad.mul(0.35), rad.mul(0.85), d).mul(cap)
          bHit.assign(max(bHit, cap.mul(float(0.65).add(rim.mul(0.35)))))
        })
        bubbleMask.assign(bHit)
      })
      const froth = mix(float(0.22).add(g4.mul(fineLod).mul(0.14)), bubbleMask, bubbleLod)
      const crestFroth = smoothstep(0.35, 0.95, crest).mul(smoothstep(-0.25, 0.45, vShape.y)).mul(smoothstep(0.35, 0.90, budget))
      const bubblePresence = clamp(primaryLace.mul(0.85).add(nodeBoost.mul(nearWall).mul(0.55)).add(subLace.mul(0.45)).add(crestFroth.mul(0.65)), 0.0, 1.0)
      const bubbles = froth.mul(bubblePresence).mul(smoothstep(0.06, 0.42, budget))
      const veil = smoothstep(0.05, 0.63, budget.add(g1.mul(0.10))).mul(float(0.17).add(nearWall.mul(0.14))).mul(float(0.65).add(crest.mul(0.35)))
      const troughShade = smoothstep(-0.26, 0.16, vShape.w)
      const underCrest = float(1.0).sub(smoothstep(-0.35, 0.45, vShape.y)).mul(float(1.0).sub(smoothstep(-0.22, 0.05, vShape.w)))
      const macroLight = mix(0.38, 1.0, troughShade).mul(float(1.0).sub(underCrest.mul(0.28)))
      const surfaceLift = clamp(budget.mul(0.82).add(primaryLace.mul(0.69)).add(subLace.mul(0.35)).add(bubbles.mul(0.85)).add(nodeBoost.mul(primaryLace).mul(0.25)), 0.0, 1.0)
      const foamTint = mix(mix(vec3(0.36, 0.52, 0.62), vec3(0.84, 0.90, 0.94), smoothstep(0.0, 0.65, surfaceLift)), vec3(1.04, 1.05, 1.06), smoothstep(0.25, 0.90, bubbles))
      const troughTint = mix(vec3(0.42, 0.56, 0.66), vec3(1.0), macroLight)
      const rgb = whitewater.mul(foamTint).mul(troughTint)
      const laceAlpha = clamp(primaryLace.mul(0.78).add(subLace.mul(0.48)).add(bubbles.mul(0.68)), 0.0, 0.92)
      const alpha = clamp(
        float(1.0).sub(float(1.0).sub(veil).mul(float(1.0).sub(laceAlpha)))
          .mul(smoothstep(0.0, 0.14, vPower)).mul(hardMask).mul(organicMask)
          .mul(smoothstep(0.011, 0.15, budget.add(primaryLace.mul(0.12)))),
        0.0, mix(0.76, 0.92, pulse),
      )
      return vec4(rgb, alpha)
    })()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  } else {
    material.vertexNode = Fn(() => {
      const origin = attribute('origin', 'vec4')
      const launch = attribute('launch', 'vec4')
      const birth = attribute('birth', 'vec4')
      const pos = positionGeometry
      const life = clamp(birth.y, 0.05, 2.0)
      const rawAge = clock.sub(birth.x)
      const t = clamp(rawAge, 0.0, life)
      const u = t.div(life)
      const energy = clamp(birth.z, 0.0, 1.0)
      const seed = fract(birth.w)
      const rainAmt = clamp(rain, 0.0, 1.0)
      const isMist = smoothstep(0.25, 0.75, launch.w).mul(float(1.0).sub(smoothstep(1.25, 1.75, launch.w)))
      const isCluster = smoothstep(1.25, 1.75, launch.w)
      const isDrop = max(float(1.0).sub(isMist).sub(isCluster), 0.0)
      const ay = abs(launch.y)
      const vyMag = min(ay, 4.0).mul(0.26).add(smoothstep(4.0, 16.0, ay).mul(3.2))
      const v0 = vec3(launch.x, launch.y.lessThan(0.0).select(vyMag.negate(), vyMag), launch.z)
      const dragBase = isDrop.mul(1.45).add(isCluster.mul(2.45)).add(isMist.mul(5.2))
      const drag = dragBase.mul(mix(0.88, 1.14, seed)).mul(float(1.0).add(rainAmt.mul(isMist).mul(0.14)))
      const vTerm = vec3(wind.x, 0.0, wind.y).mul(0.2).add(vec3(0.0, -1.962, 0.0).div(drag))
      const decay = exp(drag.negate().mul(t))
      const dv = v0.sub(vTerm)
      const disp = vTerm.mul(t).add(dv.mul(float(1.0).sub(decay).div(drag)))
      const worldPos = origin.xyz.add(disp)
      const worldVel = vTerm.add(dv.mul(decay))
      const centerView = cameraViewMatrix.mul(vec4(worldPos, 1.0)).xyz
      const viewVel = cameraViewMatrix.mul(vec4(worldVel, 0.0)).xyz
      const viewScale = max(length(cameraViewMatrix[0].xyz), 1e-4)
      const safeDepth = max(abs(centerView.z), viewScale.mul(0.45))
      const rawSlope = centerView.xy.div(safeDepth)
      const raySlope = rawSlope.div(float(1.0).add(length(rawSlope).mul(0.5)))
      const zSign = centerView.z.lessThanEqual(0.0).select(1.0, -1.0)
      const projVel = viewVel.xy.add(raySlope.mul(viewVel.z.mul(zSign)))
      const projSpeed = length(projVel)
      const streakDir = projSpeed.greaterThan(1e-4).select(projVel.div(projSpeed), vec2(0.0, 1.0))
      const streakPerp = vec2(streakDir.y, streakDir.x.negate())
      const baseHalf = max(origin.w, 1e-4).mul(viewScale)
      const growth = isDrop.mul(mix(0.95, 0.72, u))
        .add(isCluster.mul(mix(0.85, 1.45, u)))
        .add(isMist.mul(mix(0.75, 2.25, sqrt(u))).mul(mix(1.0, 1.25, rainAmt)))
      const halfW = baseHalf.mul(growth).mul(mix(0.85, 1.15, energy))
      const shutter = isDrop.mul(0.019).add(isCluster.mul(0.012)).add(isMist.mul(0.005))
      const maxStretch = halfW.mul(isDrop.mul(5.0).add(isCluster.mul(2.8)).add(isMist.mul(0.85)))
      const blurHalf = projSpeed.mul(shutter).mul(0.5)
      const stretch = blurHalf.mul(maxStretch).div(blurHalf.add(maxStretch).add(1e-4))
      const stretchRatio = stretch.div(max(halfW, 1e-4))
      const halfL = halfW.add(stretch)
      const effW = halfW.mul(mix(1.0, 0.78, clamp(stretchRatio.mul(0.25), 0.0, 1.0).mul(float(1.0).sub(isMist))))
      const cornerView = vec3(
        centerView.xy.add(streakPerp.mul(pos.x.mul(effW))).add(streakDir.mul(pos.y.mul(halfL))),
        centerView.z,
      )
      const crossUp = cameraViewMatrix[1].xyz
      const crossMist = clamp(isMist, 0.0, 1.0)
      vHeightAtSheet.assign(worldPos.y.sub(origin.y.sub(0.03)).add(dot(cornerView.sub(centerView), crossUp)))
      const crossRay = centerView.div(max(length(centerView), 1e-4))
      const crossElev = clamp(dot(crossRay, crossUp).negate(), 0.0, 1.0)
      const crossR0 = max(origin.w, 1e-4)
      const crossSpan = length(vec2(crossUp.x.mul(halfW), crossUp.y.mul(halfL)))
      const crossMistScale = max(crossR0, max(sqrt(max(halfW.mul(halfL), 1e-8)), crossSpan))
      const crossDropScale = min(crossR0, max(min(halfW, halfL), 1e-4))
      const crossBand = max(mix(crossDropScale.mul(0.22), crossMistScale.mul(mix(0.40, 0.95, crossElev.mul(crossElev))), crossMist), 1e-4)
      vEdgeControls.assign(vec4(float(1.0).div(crossBand), crossMist.mul(mix(0.45, 0.65, crossElev)), crossMist.mul(mix(0.75, 1.0, crossElev)), crossMist))
      const viewDir = centerView.div(max(length(centerView), 1e-4))
      const skyAxis = cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz
      const scatterAxis = normalize(vec3(0.0, 0.0, -1.0).add(skyAxis.div(max(length(skyAxis), 1e-4)).mul(0.35)))
      const cosTheta = clamp(dot(viewDir, scatterAxis), -1.0, 1.0)
      const g = mix(0.66, 0.52, isMist)
      const hgDenom = max(float(1.0).add(g.mul(g)).sub(g.mul(cosTheta).mul(2.0)), 0.05)
      const forwardScatter = clamp(float(1.0).sub(g.mul(g)).div(hgDenom.mul(sqrt(hgDenom))).div(float(1.0).add(g).div(float(1.0).sub(g).mul(float(1.0).sub(g)))), 0.0, 1.0)
      const glint = max(0.0, sin(seed.mul(6.2831853).add(t.mul(mix(10.0, 19.0, fract(seed.mul(7.31))))).add(dot(viewDir.xy, vec2(4.2, 3.6)))))
      const g2 = glint.mul(glint)
      const g4 = g2.mul(g2)
      const sparkle = g4.mul(g4).mul(g2).mul(smoothstep(0.35, 0.9, fract(seed.mul(13.37))))
        .mul(isDrop.add(isCluster.mul(0.55)).add(isMist.mul(0.04)))
        .mul(mix(0.35, 1.0, forwardScatter)).mul(mix(1.0, 0.55, rainAmt))
      const lifeFade = smoothstep(0.0, mix(0.06, 0.14, isMist), u)
        .mul(float(1.0).sub(smoothstep(mix(0.55, 0.28, isMist), 1.0, u)))
        .mul(step(0.0, rawAge)).mul(step(rawAge, life))
      const waveBand = max(0.22, max(origin.w, 1e-4).mul(2.5)).mul(mix(1.0, 1.4, isMist))
      const waveFade = smoothstep(waveBand.negate(), 0.02, disp.y)
      const nearFade = smoothstep(viewScale.mul(0.06), viewScale.mul(0.32), centerView.z.negate())
      const blurAtten = inversesqrt(max(halfL.div(max(effW, 1e-4)), 1.0))
      const baseAlpha = isDrop.mul(0.92).add(isCluster.mul(0.90)).add(isMist.mul(0.55).mul(mix(1.0, 1.32, rainAmt)))
      const scatterLift = mix(0.78, 1.32, forwardScatter).add(sparkle.mul(0.65))
      const energyVis = mix(energy, sqrt(energy), 0.4)
      vShape.assign(vec4(pos.xy, launch.w, birth.w))
      vPower.assign(clamp(baseAlpha.mul(scatterLift).mul(energyVis).mul(lifeFade).mul(waveFade).mul(nearFade).mul(blurAtten).mul(float(1.0).sub(smoothstep(42.0, 108.0, centerView.z.negate()))), 0.0, 1.0))
      return cameraProjectionMatrix.mul(vec4(cornerView, 1.0))
    })()
    const out = Fn(() => {
      const qPre = vShape.xy.mul(5.0).add(vShape.w.mul(421.0))
      const fwQy = fwidth(qPre.y.add(sin(qPre.x.mul(1.15)).mul(0.31))).toVar()
      const r = dot(vShape.xy, vShape.xy)
      If(r.greaterThan(1.0), () => { Discard() })
      const alpha = float(1.0).sub(smoothstep(0.06, 1.0, r)).toVar()
      If(vShape.z.greaterThan(1.5), () => {
        const q = qPre.toVar()
        q.addAssign(sin(q.yx.mul(1.15)).mul(0.31))
        const cell = floor(q)
        const s = fract(cell.xyx.mul(vec3(0.1031, 0.11369, 0.13787))).toVar()
        s.addAssign(dot(s, s.yzx.add(19.19)))
        s.assign(fract(s.xxy.add(s.yzz).mul(s.zyx)))
        const delta = fract(q).sub(vec2(0.05).add(s.xy.mul(0.9)))
        const aa = min(0.34, fwQy.mul(0.5))
        const radius = float(0.011).add(s.z.mul(s.z).mul(0.21))
        alpha.mulAssign(smoothstep(0.25, 0.7, s.z).mul(float(1.0).sub(smoothstep(radius.sub(aa), radius.add(aa).add(0.03), length(delta)))))
      }).ElseIf(vShape.z.greaterThan(0.5), () => {
        const p = vShape.xy.mul(0.14).add(vShape.w)
        const f = grain.sample(p).level(0).r.add(grain.sample(p.mul(3.0).add(clock.mul(0.04))).level(0).r.mul(0.33))
        alpha.mulAssign(smoothstep(0.3, 1.0, f.sub(r.mul(0.25))))
      })
      const crossHN = vHeightAtSheet.mul(vEdgeControls.x)
      const crossU = clamp(crossHN.sub(vEdgeControls.y.mul(min(r, 1.5))), 0.0, 1.0)
      const crossHermite = crossU.mul(crossU).mul(float(3.0).sub(crossU.mul(2.0)))
      const crossFloor = mix(crossHermite, crossHermite.mul(crossHermite), vEdgeControls.w.mul(0.45))
      const crossAntiBox = mix(1.0, float(1.0).sub(smoothstep(0.42, 1.0, r)), vEdgeControls.z.mul(float(1.0).sub(smoothstep(0.0, 1.65, crossHN))))
      alpha.mulAssign(crossFloor.mul(crossAntiBox))
      const gain = vShape.z.equal(1.0).select(1.0, 1.67)
      return vec4(whitewater.mul(gain), alpha.mul(vPower))
    })().toVar()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  }
  material.userData.tslUniforms = uniforms
  return material
}

function batch(scene,name,capacity,uniforms,sea) {
  const geometry=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(2,2,sea?16:1,sea?5:1)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position',quad.attributes.position)
  const data=new Float32Array(capacity*12)
  const buffer=new T.InstancedInterleavedBuffer(data,12).setUsage(T.DynamicDrawUsage)
  for(const [i,key] of ['origin','launch','birth'].entries())
    geometry.setAttribute(key,new T.InterleavedBufferAttribute(buffer,4,i*4))
  const rt=tslRt()
  const material=rt
    ? makeWakeNodeMaterial(rt,uniforms,sea)
    : new T.ShaderMaterial({
        uniforms,
        transparent:true, depthWrite:false,
        side:sea?T.DoubleSide:T.FrontSide, forceSinglePass:true,
        vertexShader:varyings+attributes+(sea?surface:airborne),
        fragmentShader:varyings+colors+(sea?foam:vapour),
      })
  const mesh=new T.Mesh(geometry,material)
  mesh.visible=false
  mesh.frustumCulled=false
  mesh.userData.noReflection=true
  mesh.name=name
  mesh.renderOrder=sea?5:6
  scene.add(mesh)
  let count=0
  function add(x,y,z,w,vx,vy,vz,style,t,life,opacity,extra) {
    if(count>=capacity)return
    let i=count++*12
    data[i++]=x; data[i++]=y; data[i++]=z; data[i++]=w
    data[i++]=vx; data[i++]=vy; data[i++]=vz; data[i++]=style
    data[i++]=t; data[i++]=life; data[i++]=opacity; data[i]=extra
  }
  function draw(t) {
    for(let i=count-1;i>=0;i--){
      const k=i*12+8
      if(t-data[k]<data[k+1])continue
      count--
      if(i!==count)data.copyWithin(i*12,count*12,count*12+12)
    }
    mesh.visible=count>0
    geometry.instanceCount=count
    if(!count)return
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0,count*12)
    buffer.needsUpdate=true
  }
  function clear(){
    count=geometry.instanceCount=0
    mesh.visible=false
  }
  function dispose(){
    mesh.removeFromParent()
    material.dispose()
    geometry.dispose()
  }
  return {add,draw,clear,dispose}
}

export function wakeBrush(scene) {
  const grain=turbulence()
  const whitewater=new T.Color()
  const uniforms={
    grain:{value:grain},whitewater:{value:whitewater},
    jet:{value:new T.Vector4()},wind:{value:new T.Vector2()},clock:{value:0},rain:{value:0},
  }
  const foam=batch(scene,'Entrained foam',640,uniforms,true)
  const mist=batch(scene,'Thruster spray',1900,uniforms,false)
  function draw(t,weather) {
    uniforms.wind.value.set(weather.windX,weather.windZ)
    uniforms.rain.value=weather.rain
    uniforms.clock.value=t
    const gain=1.24-.54*weather.cloud-.4*weather.night+weather.lightning
    whitewater.setRGB(gain*.81,gain*.94,gain)
    foam.draw(t)
    mist.draw(t)
  }
  function clear(){foam.clear();mist.clear()}
  function dispose(){foam.dispose();mist.dispose();grain.dispose()}
  return {foam:foam.add,spray:mist.add,jet:uniforms.jet.value,draw,clear,dispose}
}
