import * as T from 'three'
import { stormShelf } from './storm-light.mjs'
import { movingSky } from './moving-sky.mjs'
import { climateAt,thunderAt } from './weather.mjs'

const vertexShader = `
 varying vec3 worldRay;
 void main(){
   worldRay=position;
   gl_Position=(projectionMatrix*viewMatrix*vec4(cameraPosition+position*1800.,1.)).xyww;
 }
`
const fragmentShader = `
 uniform sampler2D skyDay, bank0, bank1;
 uniform float frontBlend;
 uniform vec3 boltBase;
 uniform vec3 sun;
 uniform vec3 air;
 uniform vec4 climate;
 uniform float drift;
 varying vec3 worldRay;
 // Sample only over the waterline. Soft overlap at the equirectangular
 // meridian keeps a continuous sky for free yaw and mirror views.
 vec3 sky(vec3 dir){
   float u=fract(atan(dir.z,dir.x)*0.15915494+.808+drift);
   float v=clamp(asin(clamp(dir.y,0.,.999))*.30+.544,.545,.995);
   float f=1.-smoothstep(0.,.075,min(u,1.-u));
   vec3 base=texture2D(skyDay,vec2(u,v)).rgb;
   vec3 seam=texture2D(skyDay,vec2(.16+fract(u+.5)-.5,v)).rgb;
   return mix(base,seam,f);
 }
 float n2(vec2 p) {
   vec2 q=floor(p),u=fract(p); u=u*u*(3.-2.*u);
   vec4 v=vec4(q.x+q.y*113.)+vec4(0.,1.,113.,114.);
   vec4 h=fract(sin(mod(v,1431.))*43758.54);
   return mix(mix(h.x,h.y,u.x),mix(h.z,h.w,u.x),u.y);
 }
 ${stormShelf}
 void main(){
   vec3 d=normalize(worldRay);
   float y=max(0.,d.y);
   float cloud=climate.x, night=climate.y, flash=climate.z;
   float spec=max(0.,dot(d,sun));
   vec3 light=sky(d);
   float value=dot(light,vec3(.2126,.7152,.0722));
   vec3 day=mix(light*vec3(.75,1.,1.14),light, smoothstep(.16,.5,value))*1.27;
   // Behind the lower shell only the high cirrus remains. Let the
   // afternoon light saturate the tops, leaving open blue between towers.
   if(frontBlend>=0.){
     vec3 blueSky=mix(vec3(.56,.747,.964),vec3(.047,.186,.473),smoothstep(.058,.63,y));
     day=mix(blueSky,day,.54+.17*pow(spec,3.));
   }
   day+=vec3(1.,.76,.48)*(.64*pow(spec,24.)+2.2*pow(spec,440.)+14.*smoothstep(.99975,.99994,spec));
   vec3 pink=mix(vec3(1.2,.31,.105),vec3(.11,.115,.33),smoothstep(.02,.58,y));
   vec3 dusk=pink*(.29+.96*value)+vec3(1.,.31,.078)*(pow(spec,13.)+14.*pow(spec,2600.));
   float dark=smoothstep(.72,1.,night);
   vec3 color=mix(day,dusk,smoothstep(.04,.7,night));
   if(dark>.001){
     vec3 navy=mix(vec3(.047,.091,.175),vec3(.003,.009,.035),smoothstep(.01,.56,y));
     vec3 blue=navy*(.27+.91*value);
     // A crescent with a faint earth-lit portion and scattered moonlight.
     vec3 delta=d-sun;
     float disk=1.-smoothstep(.011,.0127,length(delta));
     float shade=1.-smoothstep(.010,.012,length(delta-vec3(.004,.005,.004)));
     float glow=pow(spec,97.)*.052+pow(spec,990.)*.092;
     blue+=vec3(.69,.83,1.)*(glow+disk*(.12+4.4*(1.-shade)));
     vec2 cell=d.xz/(y+.2)*93.;
     float bright=n2(floor(cell));
     float star=1.-smoothstep(.01,.13,length(fract(cell)-.5));
     blue+=vec3(.82,.91,1.)*star*step(.994,bright)*.68*smoothstep(.16,.5,y);
     color=mix(color,blue,dark);
   }
   if(cloud>.05){
     vec2 flow=d.xz/(y+.11)*1.65+vec2(drift*230.,drift*140.);
     float f=.58*n2(flow)+.29*n2(flow*2.27)+.13*n2(flow*4.99);
     vec3 grey=vec3(.14,.205,.262)*(.13+.43*value+f*f*1.35);
     color=mix(color,grey,smoothstep(.05,1.,cloud)*.99);
   }
   if(frontBlend>=0. && y>.0){
     vec2 sampleAt=vec2(atan(d.z,d.x)*.159154943+.5,sqrt(asin(min(y,1.))*.63661977));
     vec4 bank=mix(texture2D(bank0,sampleAt),texture2D(bank1,sampleAt),frontBlend);
     float cover=smoothstep(.062,.38,y)*mix(.61,.78,cloud);
     cover*=1.-.79*pow(spec,16.);
     float streak=clamp(value*.8+.56,.53,1.2);
     bank.rgb*=mix(streak,1.,.51);
     // Density is premultiplied in linear light. Preserve a small
     // forward-scattering halo where sunlight grazes the cloud edge.
     float halo=pow(spec,20.)*bank.a*(1.-dark);
     vec3 rim=mix(vec3(1.,.88,.70),vec3(1.,.39,.136),smoothstep(.1,.61,night));
     color=color*(1.-bank.a*cover)+bank.rgb*cover+rim*halo*.083*(1.-cloud);
   }
   color=shelf(d,cameraPosition,boltBase,flash,vec2(-1.,.38)*drift*2100.,color,cloud);
   color+=flash*vec3(.105,.12,.205)*(.18+value*.64);
   color=mix(air,color,smoothstep(-.015,.125,y));
   gl_FragColor=vec4(color,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }
`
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

function bindTextureNode(TSL, holder, fallback, is3D = false) {
  const node = is3D ? TSL.texture3D(holder?.value || fallback) : TSL.texture(holder?.value || fallback)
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
          const next = v || fallback
          if (node.value !== next) node.value = next
        },
      })
    }
  }
  return node
}

function makeDomeNodeMaterial(rt, u, fallback2D, fallback3D, fallbackBank0 = fallback2D, fallbackBank1 = fallback2D) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, vec2, vec3, vec4, float, mat2,
    dot, mix, clamp, smoothstep, step, mod, fract, floor, abs, min, max,
    sin, cos, asin, atan, pow, sqrt, exp, length, normalize,
    positionGeometry, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    varyingProperty,
  } = TSL
  const skyDayTex = bindTextureNode(TSL, u.skyDay, fallback2D, false)
  const bank0Tex = bindTextureNode(TSL, u.bank0, fallbackBank0, false)
  const bank1Tex = bindTextureNode(TSL, u.bank1, fallbackBank1, false)
  const cloudFieldTex = bindTextureNode(TSL, u.cloudField, fallback3D, true)

  const frontBlend = bindUniform(TSL, u.frontBlend, -1)
  const boltBase = bindUniform(TSL, u.boltBase, new T.Vector3())
  const sun = bindUniform(TSL, u.sun, new T.Vector3(0, 1, 0))
  const air = bindUniform(TSL, u.air, new T.Color(0xb7d1dc))
  const climate = bindUniform(TSL, u.climate, new T.Vector4())
  const drift = bindUniform(TSL, u.drift, 0)

  const vWorldRay = varyingProperty('vec3', 'vAtmoWorldRay')
  const n2 = Fn(([p]) => {
    const q = floor(p)
    const f = fract(p)
    const su = f.mul(f).mul(float(3.0).sub(f.mul(2.0)))
    const base = q.x.add(q.y.mul(113.0))
    const v = vec4(base, base.add(1.0), base.add(113.0), base.add(114.0))
    const vMod = v.sub(floor(v.div(1431.0)).mul(1431.0))
    const h = fract(sin(vMod).mul(43758.54))
    return mix(mix(h.x, h.y, su.x), mix(h.z, h.w, su.x), su.y)
  })
  const shelfFbm = Fn(([pIn]) => {
    const rot = mat2(0.8, 0.6, -0.6, 0.8)
    const p = pIn.toVar()
    const s = float(0.55).mul(n2(p)).toVar()
    p.assign(rot.mul(p).mul(2.07).add(vec2(13.7, 7.3)))
    s.addAssign(n2(p).mul(0.30))
    p.assign(rot.mul(p).mul(2.03).add(vec2(29.1, 19.4)))
    return s.add(n2(p).mul(0.15))
  })
  const sampleSky = Fn(([dir]) => {
    const uCoord = fract(atan(dir.z, dir.x).mul(0.15915494).add(0.808).add(drift))
    const vCoord = clamp(asin(clamp(dir.y, 0.0, 0.999)).mul(0.30).add(0.544), 0.545, 0.995)
    const f = float(1.0).sub(smoothstep(0.0, 0.075, min(uCoord, float(1.0).sub(uCoord))))
    const base = skyDayTex.sample(vec2(uCoord, vCoord)).rgb
    const seam = skyDayTex.sample(vec2(float(0.16).add(fract(uCoord.add(0.5))).sub(0.5), vCoord)).rgb
    return mix(base, seam, f)
  })
  const shelf = Fn(([d, cam, strikeBase, flash, driftV, oldColor, cloud]) => {
    const cov = smoothstep(0.08, 0.96, cloud)
    const hFade = smoothstep(0.0, 0.16, d.y)
    const outCol = oldColor.toVar()
    If(cov.greaterThan(0.001).and(hFade.greaterThan(0.001)), () => {
      const sy = max(d.y, 0.0)
      const denom = sqrt(sy.mul(sy).add(0.014))
      const dy1 = float(148.0).sub(cam.y)
      const dy2 = float(178.0).sub(cam.y)
      const t1 = float(0.5).mul(dy1.add(sqrt(dy1.mul(dy1).add(324.0)))).div(denom)
      const t2 = float(0.5).mul(dy2.add(sqrt(dy2.mul(dy2).add(400.0)))).div(denom)
      const hit1 = cam.xz.add(d.xz.mul(t1))
      const p1 = hit1.add(driftV)
      const p2 = cam.xz.add(d.xz.mul(t2)).add(driftV.mul(1.18))
      const baseN = shelfFbm(p1.mul(0.0022))
      const warp = vec2(baseN.sub(0.5), n2(p1.mul(0.0037).add(vec2(5.3, 11.1))).sub(0.5))
      const upperN = shelfFbm(p2.mul(0.0031).add(warp.mul(0.42)))
      const ridge = mix(baseN, upperN, 0.45).add(baseN.sub(0.5).mul(0.14)).toVar()
      const billow = float(0.0).toVar()
      If(frontBlend.greaterThanEqual(0.0), () => {
        const uvw = vec3(p1.mul(0.00246).add(warp.mul(0.42)), baseN.mul(0.66).add(driftV.x.mul(0.00036)))
        const lobes = cloudFieldTex.sample(uvw).level(0).rg.sub(vec2(0.48, 0.49))
        const erosion = cloudFieldTex.sample(uvw.yxz.mul(3.07).add(lobes.y.mul(0.21))).level(0).rg.sub(0.5)
        const wisps = cloudFieldTex.sample(uvw.mul(7.13).add(vec3(0.0, 0.15, baseN))).level(0).rg.sub(0.5)
        billow.assign(dot(lobes, vec2(0.39, 0.28)).add(dot(erosion, vec2(0.24, 0.12))).add(dot(wisps, vec2(0.10, 0.066))))
        ridge.addAssign(billow.mul(0.32))
      })
      const thresh = mix(0.85, 0.316, cov)
      const dens = smoothstep(thresh, thresh.add(0.34), ridge)
      const occ = smoothstep(0.16, 0.86, dens.mul(float(0.55).add(baseN.mul(0.65))).mul(float(1.0).sub(upperN.mul(0.35))))
      const edge = smoothstep(0.02, 0.28, dens)
        .mul(float(1.0).sub(smoothstep(0.26, 0.72, dens)))
        .mul(float(0.65).add(float(0.65).mul(float(1.0).sub(occ))))
        .mul(float(0.5).add(upperN.mul(0.5)))
      const backSky = mix(oldColor, vec3(0.071, 0.108, 0.154), cov.mul(hFade).mul(float(0.35).add(smoothstep(0.06, 0.55, sy).mul(0.45))))
      const stormCol = mix(vec3(0.085, 0.14, 0.19), vec3(0.029, 0.048, 0.077), occ).toVar()
      stormCol.assign(mix(stormCol, vec3(0.195, 0.264, 0.308), clamp(edge.mul(1.45), 0.0, 1.0)))
      const toStrike = hit1.sub(strikeBase.xz)
      const r2 = dot(toStrike, toStrike)
      const core = exp(r2.negate().div(15625.0))
      const pulse = core.add(exp(r2.negate().div(115600.0)).mul(0.42)).mul(max(flash, 0.0))
      const lav = mix(vec3(0.42, 0.36, 0.78), vec3(0.74, 0.64, 1.0), core)
      stormCol.addAssign(lav.mul(pulse).mul(dens).mul(float(0.32).add(upperN.mul(0.68))))
      const altFade = float(1.0).sub(smoothstep(134.0, 195.0, cam.y).mul(0.62))
      const alpha = clamp(dens.mul(hFade).mul(float(0.38).add(exp(t1.mul(-0.00042)).mul(0.62))).mul(altFade), 0.0, 1.0)
      const layer = mix(backSky, stormCol, alpha.mul(0.84)).mul(
        float(1.0).sub(clamp(billow.mul(1.06), -0.46, 0.38).mul(cov).mul(smoothstep(0.066, 0.32, d.y)).mul(altFade))
      )
      outCol.assign(layer.add(lav.mul(pulse).mul(float(0.09).add(edge.mul(0.065)))))
    })
    return outCol
  })
  const material = new WebGPU.MeshBasicNodeMaterial({
    side: T.BackSide, depthWrite: false, depthTest: true, fog: false,
  })
  material.vertexNode = Fn(() => {
    vWorldRay.assign(positionGeometry)
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(cameraPosition.add(positionGeometry.mul(1800.0)), 1.0))
    return vec4(clip.xy, clip.w, clip.w)
  })()
  material.colorNode = Fn(() => {
    const d = normalize(vWorldRay)
    const y = max(0.0, d.y)
    const cloud = climate.x
    const night = climate.y
    const flash = climate.z
    const spec = max(0.0, dot(d, sun))
    const light = sampleSky(d)
    const value = dot(light, vec3(0.2126, 0.7152, 0.0722))
    const day = mix(light.mul(vec3(0.75, 1.0, 1.14)), light, smoothstep(0.16, 0.5, value)).mul(1.27).toVar()
    If(frontBlend.greaterThanEqual(0.0), () => {
      const blueSky = mix(vec3(0.56, 0.747, 0.964), vec3(0.047, 0.186, 0.473), smoothstep(0.058, 0.63, y))
      day.assign(mix(blueSky, day, float(0.54).add(pow(spec, 3.0).mul(0.17))))
    })
    day.addAssign(vec3(1.0, 0.76, 0.48).mul(
      pow(spec, 24.0).mul(0.64).add(pow(spec, 440.0).mul(2.2)).add(smoothstep(0.99975, 0.99994, spec).mul(14.0))
    ))
    const pink = mix(vec3(1.2, 0.31, 0.105), vec3(0.11, 0.115, 0.33), smoothstep(0.02, 0.58, y))
    const dusk = pink.mul(float(0.29).add(value.mul(0.96))).add(vec3(1.0, 0.31, 0.078).mul(pow(spec, 13.0).add(pow(spec, 2600.0).mul(14.0))))
    const dark = smoothstep(0.72, 1.0, night)
    const col = mix(day, dusk, smoothstep(0.04, 0.7, night)).toVar()
    If(dark.greaterThan(0.001), () => {
      const navy = mix(vec3(0.047, 0.091, 0.175), vec3(0.003, 0.009, 0.035), smoothstep(0.01, 0.56, y))
      const blue = navy.mul(float(0.27).add(value.mul(0.91))).toVar()
      const delta = d.sub(sun)
      const disk = float(1.0).sub(smoothstep(0.011, 0.0127, length(delta)))
      const shade = float(1.0).sub(smoothstep(0.010, 0.012, length(delta.sub(vec3(0.004, 0.005, 0.004)))))
      const glow = pow(spec, 97.0).mul(0.052).add(pow(spec, 990.0).mul(0.092))
      blue.addAssign(vec3(0.69, 0.83, 1.0).mul(glow.add(disk.mul(float(0.12).add(float(1.0).sub(shade).mul(4.4))))))
      const cell = d.xz.div(y.add(0.2)).mul(93.0)
      const bright = n2(floor(cell))
      const star = float(1.0).sub(smoothstep(0.01, 0.13, length(fract(cell).sub(0.5))))
      blue.addAssign(vec3(0.82, 0.91, 1.0).mul(star).mul(step(0.994, bright)).mul(0.68).mul(smoothstep(0.16, 0.5, y)))
      col.assign(mix(col, blue, dark))
    })
    If(cloud.greaterThan(0.05), () => {
      const flow = d.xz.div(y.add(0.11)).mul(1.65).add(vec2(drift.mul(230.0), drift.mul(140.0)))
      const f = n2(flow).mul(0.58).add(n2(flow.mul(2.27)).mul(0.29)).add(n2(flow.mul(4.99)).mul(0.13))
      const grey = vec3(0.14, 0.205, 0.262).mul(float(0.13).add(value.mul(0.43)).add(f.mul(f).mul(1.35)))
      col.assign(mix(col, grey, smoothstep(0.05, 1.0, cloud).mul(0.99)))
    })
    If(frontBlend.greaterThanEqual(0.0).and(y.greaterThan(0.0)), () => {
      const sampleAt = vec2(atan(d.z, d.x).mul(0.159154943).add(0.5), sqrt(asin(min(y, 1.0)).mul(0.63661977)))
      const bank = mix(bank0Tex.sample(sampleAt).level(0), bank1Tex.sample(sampleAt).level(0), frontBlend)
      const cover = smoothstep(0.062, 0.38, y).mul(mix(0.61, 0.78, cloud)).mul(float(1.0).sub(pow(spec, 16.0).mul(0.79)))
      const streak = clamp(value.mul(0.8).add(0.56), 0.53, 1.2)
      const bankRgb = bank.rgb.mul(mix(streak, 1.0, 0.51))
      const halo = pow(spec, 20.0).mul(bank.a).mul(float(1.0).sub(dark))
      const rim = mix(vec3(1.0, 0.88, 0.70), vec3(1.0, 0.39, 0.136), smoothstep(0.1, 0.61, night))
      col.assign(col.mul(float(1.0).sub(bank.a.mul(cover))).add(bankRgb.mul(cover)).add(rim.mul(halo).mul(0.083).mul(float(1.0).sub(cloud))))
    })
    col.assign(shelf(d, cameraPosition, boltBase, flash, vec2(-1.0, 0.38).mul(drift.mul(2100.0)), col, cloud))
    col.addAssign(flash.mul(vec3(0.105, 0.12, 0.205)).mul(float(0.18).add(value.mul(0.64))))
    return mix(air, col, smoothstep(-0.015, 0.125, y))
  })()
  material.userData.tslUniforms = u
  return material
}

const { smoothstep,damp }=T.MathUtils
export function atmosphere(scene,texture,renderer,volume,options=null){
  const coarseMobile=!!options?.coarseMobile
  texture.colorSpace=T.SRGBColorSpace
  texture.mapping=T.EquirectangularReflectionMapping
  scene.environment=texture
  scene.fog=new T.FogExp2(0xb7d1dc,.001)
  const sun=new T.DirectionalLight(0xffedd2,3.1)
  const fill=new T.HemisphereLight(0xe5f3ff,0xb3bccf,1.48)
  const rim=new T.DirectionalLight(0xcdedff,1.2)
  rim.position.set(-40,26,22)
  const light= sun.shadow
  sun.castShadow=true
  light.mapSize.set(2048,2048)
  Object.assign(light.camera,{left:-47,right:47,top:47,bottom:-47,near:1,far:290})
  light.camera.updateProjectionMatrix()
  light.normalBias=.024
  light.bias=-.00028
  light.radius=2.4
  scene.add(sun,sun.target,fill,rim)
  const weather={strike:new T.Vector3(),sun:new T.Vector3(),rain:0,cloud:.07,windX:3,windZ:1,night:0,lightning:0,wet:.55}
  const u={boltBase:{value:weather.strike},sun:{value:weather.sun},skyDay:{value:texture},drift:{value:0},
    climate:{value:new T.Vector4()},air:{value:scene.fog.color}}
  const banks=movingSky(renderer,volume,u)
  const rt=tslRt()
  if(rt||renderer?.isWebGPURenderer)light.camera.layers.set(1)
  const domeMat=rt
    ? (()=>{
        const makeFb2=()=>{
          const t=new T.DataTexture(new Uint8Array([0,0,0,0]),1,1)
          t.wrapS=T.RepeatWrapping
          t.minFilter=t.magFilter=T.LinearFilter
          t.generateMipmaps=false
          t.needsUpdate=true
          return t
        }
        const fb2=makeFb2(),fbBank0=makeFb2(),fbBank1=makeFb2()
        const fb3=new T.Data3DTexture(new Uint8Array([0,0]),1,1,1)
        fb3.format=T.RGFormat
        fb3.wrapS=fb3.wrapT=fb3.wrapR=T.RepeatWrapping
        fb3.minFilter=fb3.magFilter=T.LinearFilter
        fb3.generateMipmaps=false
        fb3.needsUpdate=true
        return makeDomeNodeMaterial(rt,u,fb2,fb3,fbBank0,fbBank1)
      })()
    : new T.ShaderMaterial({
        uniforms:u,vertexShader,fragmentShader,side:T.BackSide,depthWrite:false,depthTest:true
      })
  const dome=new T.Mesh(new T.SphereGeometry(1,36,18),domeMat)
  dome.frustumCulled=false
  dome.renderOrder=500
  scene.add(dome)
  const gold=new T.Color(0xffa474),storm=new T.Color(0x547087),dusk=new T.Color(0xf6b597)
  const indigo=new T.Color(0x2d4967),silver=new T.Color(0x9ec4ff),cool=new T.Color(0x8ab5e2)
  const target=new T.Vector3()
  const climateSample=[0,0,0,0]
  let breeze=0,radius=47,ready=false,quality=2,shadowFrame=0,shadowMenu=null
  const lastShadowTarget=new T.Vector3(Infinity,Infinity,Infinity)
  const SHADOW_SIZES=[512,1024,2048]
  function setQuality(q){
    const next=Math.max(0,Math.min(2,Math.round(Number(q)||0)))
    quality=next
    const size=SHADOW_SIZES[next]
    if(light.mapSize.x!==size||light.mapSize.y!==size){
      light.mapSize.set(size,size)
      // WebGLShadowMap requires disposing light.map to allocate a new size, whereas
      // Three.js r185 WebGPU ShadowNode owns this.shadowMap and resizes it in-place via
      // shadowMap.setSize() without reassigning light.map (nulling light.map on WebGPU
      // permanently forces !light.map === true -> 120Hz every-frame shadow renders).
      if(light.map&&!renderer?.isWebGPURenderer){light.map.dispose();light.map=null}
      shadowFrame=0
      lastShadowTarget.set(Infinity,Infinity,Infinity)
    }
    if(renderer?.shadowMap){
      renderer.shadowMap.autoUpdate=false
      renderer.shadowMap.needsUpdate=true
    }
    light.autoUpdate=false
    light.needsUpdate=true
    banks.setQuality(next)
  }
  function update(t,dt,camera,mode,me,menu=false,reduced=false){
    const climate=climateAt(t,mode,climateSample)
    if(ready){
      weather.cloud=damp(weather.cloud,climate[0],1.6,dt)
      weather.rain=damp(weather.rain,climate[1],1.6,dt)
      weather.night=damp(weather.night,climate[2],1.6,dt)
      weather.wet=damp(weather.wet,climate[3],1.6,dt)
    }else{
      weather.cloud=climate[0]
      weather.rain=climate[1]
      weather.night=climate[2]
      weather.wet=climate[3]
    }
    ready=true
    const speed=2.7+8.6*weather.rain+Math.sin(t*.74)+.55*Math.cos(t*1.51)
    breeze+=speed*dt
    weather.windX=speed
    weather.windZ=-speed*(.36+.23*Math.sin(t*.61))
    weather.lightning=weather.rain**2*thunderAt(t)*(reduced?.15:1)
    const {sun:dir,cloud,night,lightning}=weather
    const duskAmount=smoothstep(night,.05,.70),dark=smoothstep(night,.72,1)
    // West is -X. Let the light rake across armour and the waterfront.
    dir.set(139-279*duskAmount,110-89*duskAmount+33*dark,-42+103*duskAmount).normalize()
    banks.update(camera.position,t,weather)
    u.drift.value=breeze*.000073
    u.climate.value.set(cloud,night,lightning,t)
    scene.fog.color.setHex(0xbfdae6).lerp(dusk,duskAmount).lerp(indigo,dark).lerp(storm,cloud).multiplyScalar(1+lightning*.26)
    scene.fog.density=.00089+cloud*.00124+night*.00015
    sun.color.setHex(0xffedce).lerp(gold,duskAmount).lerp(silver,dark)
    sun.intensity=(3.35-.92*duskAmount-1.80*dark)*(1-.86*cloud)+lightning*.94
    fill.color.setHex(0xe5f3ff).lerp(cool,dark)
    fill.intensity=1.26-.46*cloud-.52*duskAmount-.39*dark+lightning*.55
    rim.intensity=(menu?1.65:.98)-.23*cloud-.61*dark
    rim.position.set(-50+85*duskAmount,31,42-102*duskAmount)
    scene.environmentIntensity=1.01-.54*cloud-.34*duskAmount-.46*dark
    const width=menu?6:38
    if(width!==radius){
      radius=width
      Object.assign(light.camera,{left:-width,right:width,top:width,bottom:-width})
      light.camera.updateProjectionMatrix()
      light.normalBias=menu?.005:.018
      light.bias=menu?-.000047:-.00023
      light.radius=menu?3:1.95
    }
    target.set(me?.x??camera.position.x,(me?.y??camera.position.y)+1.5,me?.z??camera.position.z)
    sun.position.copy(target).addScaledVector(dir,142)
    sun.target.position.copy(target)
    sun.target.updateMatrixWorld()
    if(renderer?.shadowMap){
      light.autoUpdate=false
      shadowFrame++
      if(quality===0){
        // Render shadow map once in hangar / once on mode switch; skip continuous re-renders in q=0 flight.
        if(shadowMenu!==menu||!light.map){
          renderer.shadowMap.needsUpdate=true
          light.needsUpdate=true
          shadowMenu=menu
          lastShadowTarget.copy(target)
        }
      }else{
        const moveLimit=menu?2:quality===2?4:144
        const moved=target.distanceToSquared(lastShadowTarget)>moveLimit
        const cadence=menu?2:(coarseMobile&&quality<=1?12:6)
        if(shadowMenu!==menu||moved||!light.map||shadowFrame%cadence===0){
          renderer.shadowMap.needsUpdate=true
          light.needsUpdate=true
          shadowMenu=menu
          lastShadowTarget.copy(target)
        }
      }
    }
    return weather
  }
  function recover(){
    if(texture)texture.needsUpdate=true
    if(light.map&&!renderer?.isWebGPURenderer){light.map.dispose();light.map=null}
    shadowFrame=0
    shadowMenu=null
    lastShadowTarget.set(Infinity,Infinity,Infinity)
    if(renderer?.shadowMap)renderer.shadowMap.needsUpdate=true
    light.autoUpdate=false
    light.needsUpdate=true
    banks.recover?.()
  }
  return {update,weather,setQuality,recover}
}
