import { DoubleSide, MeshStandardMaterial, Vector2, Vector4 } from 'three'
import { glazing } from './lm-glazing.mjs'
import { landmarks } from './landmarks.mjs'
import { neighbourMap, tenantMap, weatheringMap } from './lm-maps.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

// Finish assignments use the authored palettes, with a conservative default
// for small details such as mullions, beads and trim.
const brick = new Set([0x9e4a38,0xad5743,0x833a2c,0x6b2f24])
const roof = new Set([0xf0f5fa,0xe2eaf2,0xd0dce8,0xbdcbd9,0xa7b7c7])
const louvres = new Set([0x283847,0x152536,0x243444,0x263747,0x313b46,0x202832,0x1e2d3c])
const lobby = new Set([0x24384b,0x1a2a3a,0x162e47,0x1e3040,0x163248])
export function finishOf(key,tint,rgb,ny,area,light) {
  if (light) return -1
  if (key==='ifc' && (tint===0x7f919f || tint===0x394550)) return 0
  if (key==='clock' && brick.has(tint)) return 3
  if (key==='plaza' && tint===0x587a99) return 1
  if (key==='plaza' && tint===0xabc0cb) return 0
  if (key==='convention' && roof.has(tint)) return 4
  if (key==='museum' && (tint===0xf3eee4 || tint===0xe9e4da || tint===0xd2d5da)) return 5
  const {r,g,b} = rgb
  if (Math.abs(ny)<.48 && area>.105 && key!=='wheel' && key!=='clock') {
    if (louvres.has(tint)) return 6
    if (lobby.has(tint)) return 7
    if (key==='plaza' && tint===0xb8a679) return 1
    if (b>r*1.35 && b>.025 && r<.56 && g<b*1.08) return 1
  }
  if ((r>b && g>.08 && b>r*.61) || (key==='museum' && r>.12 && b<.68)) return 2
  return 0
}

const declarations = /* glsl */`
  uniform vec4 lmWeather;
  uniform float lmQuality;
  uniform vec2 lmRain;
  uniform sampler2D lmGrain;
  varying vec4 vLmPanel;
  varying vec3 vLmWorld;
  float lmHash(vec2 id) {
    vec3 p = fract(id.xyx * vec3(.1031,.1030,.0973));
    p += dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float lmLine(float edge, float width, float footprint) {
    float mask = 1.-smoothstep(width-footprint,width+footprint,edge);
    return mix(mask,width*2.,smoothstep(.12,.49,footprint));
  }
  ${glazing}
`

const facade = /* glsl */`
  float condition = floor(vLmPanel.z+.5);
  float wet = lmWeather.y;
  float night = lmWeather.x;
  float flash = lmWeather.z;
  vec3 outward = inverseTransformDirection(normal,viewMatrix);
  bool horizontal = abs(outward.y)>.72;
  vec3 axis = horizontal ? vec3(1.,0.,0.) : normalize(vec3(outward.z,0.,-outward.x));
  if (!horizontal) axis *= abs(outward.z)>abs(outward.x) ? sign(outward.z) : sign(outward.x);
  vec3 up = cross(outward,axis);
  if (horizontal) up *= sign(up.z);
  else up *= sign(up.y);
  vec2 uvLm = vLmPanel.xy;
  vec3 toCamera = vLmWorld-cameraPosition;
  float dist2 = dot(toCamera,toCamera);
  vec4 grain = vec4(.5);
  if (dist2<3100. && lmQuality>.5) {
    grain = mix(texture2D(lmGrain,uvLm*.63),grain,smoothstep(1500.,3100.,dist2));
  }
  vec2 relief = grain.ba-.5;
  float ao = mix(.65,1.,smoothstep(-1.,7.,vLmWorld.y));
  if (condition==1. || condition==7.) {
    lmGlass(diffuseColor.rgb,totalEmissiveRadiance,outward,roughnessFactor,metalnessFactor,axis,up,condition,grain);
  } else if (condition==-1.) {
    // Lamps use their housing colour in daylight. Lens output increases
    // gradually at dusk under the same weather clock as the office lights.
    roughnessFactor = .32;
    metalnessFactor = .23;
    totalEmissiveRadiance += diffuseColor.rgb*(.034+2.14*night+.36*lmWeather.w);
    diffuseColor.rgb *= .39;
  } else {
    bool masonry = condition==2. || condition==3.;
    bool sheet = condition==4. || condition==5.;
    bool vertical = condition==4.;
    vec2 tileSize = condition==3. ? vec2(.049,.017) :
      masonry ? vec2(.293,.138) : vertical ? vec2(.152,1.38) :
      sheet ? vec2(.26,.27) : vec2(.44,.84);
    vec2 grid = uvLm/tileSize;
    vec2 fm = max(fwidth(grid)*.51,vec2(.001));
    float visible = 1.-smoothstep(.21,.83,max(fm.x,fm.y));
    if (masonry) grid.x += .5*mod(floor(grid.y),2.);
    vec2 edge = .5-abs(fract(grid)-.5);
    vec2 w = condition==3. ? vec2(.028,.052) :
      masonry ? vec2(.009,.019) : vertical ? vec2(.034,.005) : vec2(.01,.006);
    float rib = lmLine(edge.x,w.x,fm.x);
    float seam = max(rib,lmLine(edge.y,w.y,fm.y));
    float variation = (lmHash(floor(grid))-.5)*visible;
    float runoff = dist2<17500. ? texture2D(lmGrain,uvLm*vec2(.198,.118)).g : .5;
    float stain = (.51-runoff)*.40+(.5-grain.r)*.26;
    if (masonry) {
      float red = condition==3. ? 1. : 0.;
      vec3 cement = mix(vec3(.12,.11,.097),vec3(.31,.235,.175),red);
      diffuseColor.rgb *= (.58+.18*red)*(1.-stain+(.22+.41*red)*variation);
      diffuseColor.rgb = mix(diffuseColor.rgb,cement,.66*seam);
      roughnessFactor = .81-.26*wet+.11*stain;
      metalnessFactor = .025;
      relief *= .238;
    } else if (sheet) {
      // Standing seams and shallow corrugation on the convention centre,
      // small ceramic cladding panels on the neighbouring hemispherical dome.
      float roll = (.5+.5*cos(grid.x*6.2831853))*visible;
      float shade = 1.-.32*seam+.046*roll+variation*.096;
      vec3 average = vertical ? vec3(.79,.80,.786) : vec3(.76,.72,.65);
      diffuseColor.rgb = mix(diffuseColor.rgb,average,.67)*(vertical?.54:.63)*shade*(1.-stain*.74);
      roughnessFactor = (vertical?.46:.71)-wet*.175+.11*stain+.15*seam;
      metalnessFactor = vertical?.47:.036;
      relief *= .043;
      relief.x += visible*(rib*.066+roll*.016)*sign(fract(grid.x)-.5);
    } else if (condition==6.) {
      float slat = uvLm.y*13.;
      float spacing = lmLine(abs(fract(slat)-.5),.15,max(.002,.5*fwidth(slat)));
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.071,.103,.135),.60)*(.55+1.14*spacing);
      totalEmissiveRadiance += vec3(.008,.014,.019)*(1.-night);
      roughnessFactor = .62-.14*wet;
      metalnessFactor = .39;
      relief = vec2(0.,.18*spacing*visible);
    } else {
      float pale = smoothstep(.064,.40,max(diffuseColor.r,diffuseColor.b));
      float brushed = dist2<1200. ? texture2D(lmGrain,uvLm*vec2(.18,2.35)).r : .5;
      diffuseColor.rgb *= (.75-.26*pale)*(1.+variation*.095-.47*stain-.37*seam);
      roughnessFactor = .53-.13*wet-.095*pale+.08*stain+.17*(brushed-.5);
      metalnessFactor = .32+.28*pale;
      relief = vec2(relief.x*.023,(brushed-.5)*.071);
      if (floor(vLmPanel.w+.5)==${landmarks.findIndex(l=>l.key==='ifc')}. && vLmWorld.y>75.) {
        float bounce = exp(-.27*(vLmWorld.y-75.));
        totalEmissiveRadiance += vec3(.39,.36,.31)*night*bounce*pale;
      }
    }
    outward = normalize(outward+axis*relief.x+up*relief.y);
  }
  normal = normalize(mat3(viewMatrix)*outward);
  diffuseColor.rgb *= ao;
  totalEmissiveRadiance += diffuseColor.rgb*(.028+.39*flash);
`

export function facadeMaterial(scene) {
  const turn = new Vector2(1,0)
  const weather = new Vector4(0,0,0,0)
  const grain = weatheringMap(), tenants = tenantMap(), neighbours = neighbourMap()
  const uniforms = {
    lmWeather:{value:weather},lmTurn:{value:turn},lmQuality:{value:2},lmRain:{value:new Vector2()},
    lmGrain:{value:grain},lmTenants:{value:tenants},lmNeighbours:{value:neighbours},
    lmHasSky:{value:false},lmSky:{value:null},
  }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uWeather = TSL.uniform(weather)
    const uTurn = TSL.uniform(turn)
    const uQuality = TSL.uniform(uniforms.lmQuality.value)
    uQuality.onUpdate(() => { uQuality.value = uniforms.lmQuality.value; return uQuality.value }, TSL.NodeUpdateType.OBJECT)
    const uRain = TSL.uniform(uniforms.lmRain.value)
    const uHasSky = TSL.uniform(uniforms.lmHasSky.value ? 1 : 0)
    uHasSky.onUpdate(() => { uHasSky.value = uniforms.lmHasSky.value ? 1 : 0; return uHasSky.value }, TSL.NodeUpdateType.OBJECT)
    const uGrain = TSL.texture(grain)
    const uTenants = TSL.texture(tenants)
    const uNeighbours = TSL.texture(neighbours)
    const uSky = TSL.texture(uniforms.lmSky.value ?? dummy)
    Object.defineProperty(uSky, '_value', {
      configurable: true,
      get() { return uniforms.lmSky.value ?? dummy },
      set() {},
    })

    const panelAttr = TSL.attribute('panel', 'vec4')
    const landmarkAttr = TSL.attribute('landmark', 'float')
    const vPanel = TSL.varyingProperty('vec4', 'vLmPanel')
    const vWorld = TSL.varyingProperty('vec3', 'vLmWorld')
    const vLmNorm = TSL.varyingProperty('vec3', 'vLmNorm')
    const ifcIdx = landmarks.findIndex(l => l.key === 'ifc')
    const plazaIdx = landmarks.findIndex(l => l.key === 'plaza')
    const iccIdx = landmarks.findIndex(l => l.key === 'icc')

    const hash2 = TSL.Fn(([id]) => {
      const p = TSL.fract(id.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
      p.addAssign(TSL.dot(p, p.yzx.add(33.33)))
      return TSL.fract(p.x.add(p.y).mul(p.z))
    }).setLayout({ name: 'lmHash2', type: 'float', inputs: [{ name: 'id', type: 'vec2' }] })
    const lineFn = TSL.Fn(([edge, w, fp]) => {
      const mask = TSL.float(1).sub(TSL.smoothstep(w.sub(fp), w.add(fp), edge))
      return TSL.mix(mask, w.mul(2.0), TSL.smoothstep(0.12, 0.49, fp))
    }).setLayout({ name: 'lmLineFn', type: 'float', inputs: [{ name: 'edge', type: 'float' }, { name: 'w', type: 'float' }, { name: 'fp', type: 'float' }] })

    const material = new WebGPU.MeshStandardNodeMaterial({ vertexColors: false, side: DoubleSide })
    material.name = 'Harbour glass, stone and steel'
    material.positionNode = TSL.Fn(() => {
      const p = TSL.positionLocal.toVar()
      const panelUV = panelAttr.xy.toVar()
      const nRot = TSL.normalGeometry.toVar()
      TSL.If(panelAttr.w.greaterThan(0.0), () => {
        const rx = uTurn.x.mul(panelAttr.x).sub(uTurn.y.mul(panelAttr.y))
        const ry = uTurn.y.mul(panelAttr.x).add(uTurn.x.mul(panelAttr.y))
        p.xy.addAssign(TSL.vec2(rx, ry).sub(panelAttr.xy))
        panelUV.assign(TSL.positionGeometry.xy)
      })
      TSL.If(panelAttr.w.equal(1.0), () => {
        const nrx = uTurn.x.mul(nRot.x).sub(uTurn.y.mul(nRot.y))
        const nry = uTurn.y.mul(nRot.x).add(uTurn.x.mul(nRot.y))
        nRot.xy.assign(TSL.vec2(nrx, nry))
      })
      vLmNorm.assign(nRot)
      vPanel.assign(TSL.vec4(panelUV, panelAttr.z, landmarkAttr))
      vWorld.assign(p)
      return p
    })()

    const evalLm = tslLocalFn(TSL, ([baseCol, panelV, worldV, nrmLocal, fwUvLm]) => {
      const cond = TSL.floor(panelV.z.add(0.5))
      const site = TSL.floor(panelV.w.add(0.5))
      const night = uWeather.x, wet = uWeather.y, flash = uWeather.z, cloud = uWeather.w
      const dark = TSL.smoothstep(0.72, 1.0, night)
      const dusk = TSL.smoothstep(0.065, 0.71, night)
      const rawOutward = TSL.modelWorldMatrix.mul(TSL.vec4(nrmLocal, 0.0)).xyz
      const outward = rawOutward.div(TSL.max(TSL.length(rawOutward), 1e-4)).toVar()
      const horiz = TSL.abs(outward.y).greaterThan(0.72)
      const hTan = TSL.vec3(outward.z, 0, outward.x.negate())
      const hTanUnit = hTan.div(TSL.max(TSL.length(hTan), 1e-4))
      const axis = TSL.select(horiz, TSL.vec3(1, 0, 0), hTanUnit.mul(TSL.select(TSL.abs(outward.z).greaterThan(TSL.abs(outward.x)), TSL.sign(outward.z), TSL.sign(outward.x))))
      const up0 = TSL.cross(outward, axis)
      const up = up0.mul(TSL.select(horiz, TSL.sign(up0.z), TSL.sign(up0.y)))
      const uvLm = panelV.xy
      const toCam = worldV.sub(TSL.cameraPosition)
      const dist2 = TSL.dot(toCam, toCam)
      const grainS = TSL.vec4(0.5).toVar()
      const grainClose = uGrain.sample(uvLm.mul(0.63)).level(0).toVar()
      const runoffPre = uGrain.sample(uvLm.mul(TSL.vec2(0.198, 0.118))).level(0).g.toVar()
      const brushedPre = uGrain.sample(uvLm.mul(TSL.vec2(0.18, 2.35))).level(0).r.toVar()
      TSL.If(dist2.lessThan(3100.0).and(uQuality.greaterThan(0.5)), () => {
        grainS.assign(TSL.mix(grainClose, TSL.vec4(0.5), TSL.smoothstep(1500.0, 3100.0, dist2)))
      })
      const ao = TSL.mix(0.65, 1.0, TSL.smoothstep(-1.0, 7.0, worldV.y))
      const col = baseCol.toVar()
      const em = TSL.vec3(0).toVar()
      const rgh = TSL.float(0.5).toVar()
      const met = TSL.float(0.1).toVar()

      TSL.If(cond.equal(1).or(cond.equal(7)), () => {
        const foyer = cond.equal(7)
        const silver = site.equal(ifcIdx)
        const golden = site.equal(plazaIdx)
        const hotel = site.equal(iccIdx)
        const modSz = TSL.select(foyer, TSL.vec2(0.37, 1.46), TSL.select(silver, TSL.vec2(0.294, 0.886), TSL.select(hotel, TSL.vec2(0.315, 0.815), TSL.vec2(0.322, 0.825))))
        const g = uvLm.div(modSz).add(TSL.vec2(0.5, 0))
        const f = TSL.max(fwUvLm.div(modSz).mul(0.51), TSL.vec2(0.001))
        const id = TSL.floor(g), pan = TSL.fract(g).sub(0.5), dist = TSL.vec2(0.5).sub(TSL.abs(pan))
        const detail = TSL.float(1).sub(TSL.smoothstep(0.14, 0.72, TSL.max(f.x, f.y)))
        const seed = hash2(id.add(site))
        const room = hash2(TSL.vec2(TSL.floor(id.x.mul(0.25)), id.y.add(site.mul(27))))
        const floorSeed = hash2(TSL.vec2(site.add(2), id.y))
        const power = TSL.step(0.52, room.mul(0.63).add(floorSeed.mul(0.29)).add(seed.mul(0.08)))
        const view = TSL.normalize(TSL.cameraPosition.sub(worldV))
        const eyeZ = TSL.clamp(TSL.dot(outward, view), 0, 1)
        const post = lineFn(dist.x, TSL.select(silver, TSL.float(0.029), TSL.float(0.022)), f.x)
        const rail = lineFn(dist.y, TSL.float(0.015), f.y)
        const frame = TSL.max(post, rail)
        const sill = lineFn(dist.y, TSL.select(foyer, TSL.float(0.042), TSL.float(0.113)), f.y)
        const darkSeal = TSL.max(lineFn(dist.x, TSL.float(0.056), f.x), lineFn(dist.y, TSL.float(0.034), f.y))
        const clear = TSL.float(1).sub(sill).mul(TSL.float(1).sub(darkSeal))
        const slope = pan.mul(TSL.vec2(0.014, 0.009)).mul(seed.add(0.47)).add(TSL.vec2(seed.sub(0.5), room.sub(0.5)).mul(0.009)).mul(detail)
        const n = TSL.normalize(outward.add(axis.mul(slope.x)).add(up.mul(slope.y)))
        const grazing = TSL.pow(TSL.float(1).sub(eyeZ), 4.0)
        const exposure = TSL.float(0.235).add(grazing.mul(0.52)).add(wet.mul(0.038)).mul(TSL.float(0.92).add(seed.mul(detail).mul(0.17)))
        const ray = TSL.reflect(view.negate(), n)
        const az = TSL.atan(ray.z, ray.x).mul(0.159154943).add(0.5)
        const ry = TSL.clamp(ray.y, 0, 0.995)
        const sky = TSL.select(
          uHasSky.greaterThan(0.5),
          uSky.sample(TSL.vec2(TSL.fract(az.add(0.308)), TSL.float(0.545).add(TSL.asin(ry).mul(0.30)))).level(0).rgb,
          TSL.mix(TSL.vec3(0.6, 0.75, 0.89), TSL.vec3(0.09, 0.34, 0.68), TSL.smoothstep(0, 0.65, ry))
        ).toVar()
        const lum = sky.g
        sky.assign(TSL.mix(sky.mul(TSL.vec3(1, 1.14, 1.22)), TSL.mix(TSL.vec3(0.94, 0.34, 0.12), TSL.vec3(0.145, 0.12, 0.3), TSL.smoothstep(0.01, 0.46, ry)).mul(lum.add(0.27)), dusk))
        sky.assign(TSL.mix(sky, TSL.vec3(0.032, 0.069, 0.143).mul(lum.add(0.19)), dark))
        sky.assign(TSL.mix(sky, TSL.vec3(0.135, 0.2, 0.26).mul(lum.add(0.22)), cloud.mul(0.94)))
        const water = TSL.mix(TSL.vec3(0.038, 0.098, 0.121), TSL.vec3(0.009, 0.021, 0.045), dark)
        const image = TSL.mix(water, sky, TSL.smoothstep(-0.26, 0.023, ray.y)).toVar()
        const grad = ray.y.div(TSL.max(0.05, TSL.length(ray.xz)))
        const spread = TSL.min(1, TSL.length(toCam).mul(0.0045))
        TSL.If(uQuality.greaterThan(0.5).and(spread.lessThan(1)).and(panelV.w.greaterThanEqual(0)), () => {
          const rows = landmarks.length * 3
          TSL.Loop({ start: 2, end: -1, type: 'int', condition: '>=' }, ({ i }) => {
            const row = TSL.floor(panelV.w.add(0.5)).mul(3).add(TSL.float(i)).add(0.5).div(rows)
            const hit = uNeighbours.sample(TSL.vec2(az, row)).level(0)
            const distXZ = hit.g.mul(510), h = worldV.y.add(distXZ.mul(grad)), top = hit.r.mul(127.5)
            const cover = TSL.smoothstep(-0.25, 0.35, top.sub(h)).mul(TSL.step(0.004, hit.g))
            const fins = TSL.float(0.5).add(TSL.cos(hit.b.mul(75)).mul(0.5))
            const band = TSL.float(0.5).add(TSL.cos(h.mul(7.5)).mul(0.5))
            const rim = TSL.smoothstep(0.012, 0.09, TSL.min(hit.b, TSL.float(1).sub(hit.b)))
            const sh = TSL.mix(0.62, 1.0, TSL.step(0.47, hit.b))
            const city = TSL.mix(TSL.vec3(0.043, 0.094, 0.13), TSL.vec3(0.31, 0.34, 0.355), hit.a)
              .mul(sh).mul(TSL.float(0.48).add(rim.mul(0.25)).add(fins.mul(0.13)).add(band.mul(0.14)))
              .mul(TSL.float(1).sub(dark.mul(0.72)).sub(dusk.mul(0.19)))
              .add(TSL.vec3(0.36, 0.26, 0.15).mul(dusk).mul(band).mul(fins).mul(hit.a))
            const haze = distXZ.mul(0.00094).add(0.08).add(spread.mul(0.14))
            image.assign(TSL.mix(image, TSL.mix(water.mul(0.64), city, TSL.smoothstep(-1, 3, h)), cover.mul(TSL.float(1).sub(haze)).mul(TSL.float(1).sub(TSL.smoothstep(0.69, 1.0, spread)))))
          })
        })
        const reflection = image.mul(exposure)
        const warmth = TSL.mix(TSL.vec3(1, 0.72, 0.46), TSL.vec3(0.71, 0.87, 1), TSL.smoothstep(0.31, 0.64, TSL.fract(floorSeed.add(room.mul(0.35)))))
        const occupied = TSL.float(0.09).add(dusk.mul(0.91)).add(cloud.mul(0.14)).mul(power)
        const amb = TSL.vec3(0.045, 0.056, 0.068).mul(TSL.float(1).sub(dark.mul(0.87)))
        const windows = TSL.mix(amb.mul(0.38).add(TSL.vec3(0.087, 0.071, 0.056).mul(dusk)), TSL.float(0.36).add(seed.mul(0.15)).mul(warmth.mul(occupied).mul(TSL.float(0.54).add(floorSeed.mul(0.29))).add(amb)).mul(TSL.float(1).sub(grazing.mul(0.74))), detail)
        const tint = TSL.select(golden, TSL.mix(TSL.vec3(0.68, 0.83, 0.90), TSL.vec3(1.2, 0.93, 0.56), TSL.step(col.b, col.r)), TSL.mix(TSL.vec3(0.55, 0.81, 0.98), TSL.vec3(0.79, 0.87, 0.91), TSL.smoothstep(0.04, 0.42, col.r))).toVar()
        TSL.If(hotel, () => { tint.mulAssign(TSL.vec3(0.57, 0.73, 0.86)) })
        const pearl = TSL.select(golden, TSL.vec3(0.225, 0.19, 0.14), TSL.vec3(0.26, 0.3, 0.347))
        const glassShade = col.r
        const base = TSL.mix(TSL.mix(TSL.vec3(0.012, 0.022, 0.034), pearl, TSL.select(silver, 0.22, 0.065)), col.mul(0.061), clear)
        col.assign(TSL.mix(base.mul(TSL.float(1).sub(darkSeal.mul(0.45))), pearl, frame))
        rgh.assign(TSL.mix(TSL.float(0.118).add(grainS.r.mul(0.04)).sub(wet.mul(0.04)), 0.36, frame))
        met.assign(TSL.mix(0.16, 0.65, frame))
        const mirror = TSL.float(1).sub(frame).mul(TSL.float(1).sub(darkSeal.mul(0.54))).mul(TSL.float(1).sub(sill.mul(0.48)))
        const balance = TSL.float(1).toVar()
        TSL.If(silver, () => {
          const upper = TSL.float(1).sub(TSL.smoothstep(0.5, 5.0, TSL.abs(g.y.sub(79.5))))
          const lower = TSL.float(1).sub(TSL.smoothstep(0.25, 5.0, TSL.abs(g.y.sub(67.5))))
          em.addAssign(upper.add(lower.mul(0.62)).mul(dusk).mul(frame.mul(1.6).add(0.014)).mul(TSL.vec3(0.65, 0.82, 1)))
          balance.assign(TSL.mix(0.67, 1.0, TSL.smoothstep(0.012, 0.086, glassShade)))
        })
        TSL.If(golden, () => {
          const wash = TSL.float(0.37).add(room.mul(0.45)).add(floorSeed.mul(0.22)).mul(TSL.float(0.77).add(TSL.cos(g.x.mul(0.20)).mul(0.23)))
          em.addAssign(dusk.mul(TSL.step(0.91, tint.r)).mul(TSL.vec3(0.21, 0.111, 0.032)).mul(wash).mul(TSL.float(0.47).add(clear.mul(0.53))))
        })
        em.addAssign(balance.mul(reflection.mul(tint).mul(mirror).add(clear.mul(windows))))
      }).ElseIf(cond.equal(-1), () => {
        rgh.assign(0.32); met.assign(0.23)
        em.addAssign(col.mul(TSL.float(0.034).add(night.mul(2.14)).add(cloud.mul(0.36))))
        col.mulAssign(0.39)
      }).Else(() => {
        const masonry = cond.equal(2).or(cond.equal(3))
        const sheet = cond.equal(4).or(cond.equal(5))
        const vert = cond.equal(4)
        const tileSz = TSL.select(cond.equal(3), TSL.vec2(0.049, 0.017), TSL.select(masonry, TSL.vec2(0.293, 0.138), TSL.select(vert, TSL.vec2(0.152, 1.38), TSL.select(sheet, TSL.vec2(0.26, 0.27), TSL.vec2(0.44, 0.84)))))
        const grid = uvLm.div(tileSz).toVar()
        const fm = TSL.max(fwUvLm.div(tileSz).mul(0.51), TSL.vec2(0.001))
        const vis = TSL.float(1).sub(TSL.smoothstep(0.21, 0.83, TSL.max(fm.x, fm.y)))
        TSL.If(masonry, () => { grid.x.addAssign(TSL.mod(TSL.floor(grid.y), 2).mul(0.5)) })
        const edge = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(grid).sub(0.5)))
        const w = TSL.select(cond.equal(3), TSL.vec2(0.028, 0.052), TSL.select(masonry, TSL.vec2(0.009, 0.019), TSL.select(vert, TSL.vec2(0.034, 0.005), TSL.vec2(0.01, 0.006))))
        const rib = lineFn(edge.x, w.x, fm.x)
        const seam = TSL.max(rib, lineFn(edge.y, w.y, fm.y))
        const variation = hash2(TSL.floor(grid)).sub(0.5).mul(vis)
        const runoff = TSL.select(dist2.lessThan(17500), runoffPre, TSL.float(0.5))
        const stain = TSL.float(0.51).sub(runoff).mul(0.40).add(TSL.float(0.5).sub(grainS.r).mul(0.26))
        TSL.If(masonry, () => {
          const red = TSL.select(cond.equal(3), 1.0, 0.0)
          const cement = TSL.mix(TSL.vec3(0.12, 0.11, 0.097), TSL.vec3(0.31, 0.235, 0.175), red)
          col.mulAssign(TSL.float(0.58).add(red.mul(0.18)).mul(TSL.float(1).sub(stain).add(TSL.float(0.22).add(red.mul(0.41)).mul(variation))))
          col.assign(TSL.mix(col, cement, seam.mul(0.66)))
          rgh.assign(TSL.float(0.81).sub(wet.mul(0.26)).add(stain.mul(0.11))); met.assign(0.025)
        }).ElseIf(sheet, () => {
          const roll = TSL.float(0.5).add(TSL.cos(grid.x.mul(6.2831853)).mul(0.5)).mul(vis)
          const sh = TSL.float(1).sub(seam.mul(0.32)).add(roll.mul(0.046)).add(variation.mul(0.096))
          const avg = TSL.select(vert, TSL.vec3(0.79, 0.80, 0.786), TSL.vec3(0.76, 0.72, 0.65))
          col.assign(TSL.mix(col, avg, 0.67).mul(TSL.select(vert, 0.54, 0.63)).mul(sh).mul(TSL.float(1).sub(stain.mul(0.74))))
          rgh.assign(TSL.select(vert, 0.46, 0.71).sub(wet.mul(0.175)).add(stain.mul(0.11)).add(seam.mul(0.15)))
          met.assign(TSL.select(vert, 0.47, 0.036))
        }).ElseIf(cond.equal(6), () => {
          const slat = uvLm.y.mul(13)
          const sp = lineFn(TSL.abs(TSL.fract(slat).sub(0.5)), TSL.float(0.15), TSL.max(0.002, fwUvLm.y.mul(6.5)))
          col.assign(TSL.mix(col, TSL.vec3(0.071, 0.103, 0.135), 0.60).mul(TSL.float(0.55).add(sp.mul(1.14))))
          em.addAssign(TSL.vec3(0.008, 0.014, 0.019).mul(TSL.float(1).sub(night)))
          rgh.assign(TSL.float(0.62).sub(wet.mul(0.14))); met.assign(0.39)
        }).Else(() => {
          const pale = TSL.smoothstep(0.064, 0.40, TSL.max(col.r, col.b))
          const brushed = TSL.select(dist2.lessThan(1200), brushedPre, TSL.float(0.5))
          col.mulAssign(TSL.float(0.75).sub(pale.mul(0.26)).mul(TSL.float(1).add(variation.mul(0.095)).sub(stain.mul(0.47)).sub(seam.mul(0.37))))
          rgh.assign(TSL.float(0.53).sub(wet.mul(0.13)).sub(pale.mul(0.095)).add(stain.mul(0.08)).add(brushed.sub(0.5).mul(0.17)))
          met.assign(TSL.float(0.32).add(pale.mul(0.28)))
          TSL.If(site.equal(ifcIdx).and(worldV.y.greaterThan(75)), () => {
            em.addAssign(TSL.vec3(0.39, 0.36, 0.31).mul(night).mul(TSL.exp(worldV.y.sub(75).mul(-0.27))).mul(pale))
          })
        })
      })
      col.mulAssign(ao)
      em.addAssign(col.mul(TSL.float(0.028).add(flash.mul(0.39))))
      return TSL.mat3(col, em, TSL.vec3(TSL.clamp(rgh, 0.05, 0.98), TSL.clamp(met, 0, 1), 0))
    }, {
      name: 'lmEval', type: 'mat3',
      inputs: [
        { name: 'baseCol', type: 'vec3' },
        { name: 'panelV', type: 'vec4' },
        { name: 'worldV', type: 'vec3' },
        { name: 'nrmLocal', type: 'vec3' },
        { name: 'fwUvLm', type: 'vec2' }
      ]
    })

    const res = evalLm(TSL.vertexColor().rgb, vPanel, vWorld, vLmNorm, TSL.fwidth(vPanel.xy)).toVar()
    material.colorNode = res.element(0)
    material.emissiveNode = res.element(1)
    material.roughnessNode = res.element(2).x
    material.metalnessNode = res.element(2).y
    material.userData.uniforms = uniforms

    return {
      material,
      setQuality(level) { uniforms.lmQuality.value = level },
      update(t, dt, camera, { night = 0, wet = 0, lightning = 0, cloud = 0, rain = 0 } = {}, wheelTime = t) {
        const phase = wheelTime * Math.PI / 150
        turn.set(Math.cos(phase), Math.sin(phase))
        weather.set(night, wet, lightning, cloud)
        uniforms.lmRain.value.set(t % 1024, rain)
        const sky = scene.environment
        uniforms.lmHasSky.value = !!sky?.isTexture && !sky.isCubeTexture
        uniforms.lmSky.value = uniforms.lmHasSky.value ? sky : null
      },
      dispose() { grain.dispose(); tenants.dispose(); neighbours.dispose(); material.dispose() },
    }
  }
  const material = new MeshStandardMaterial({vertexColors:true,side:DoubleSide})
  material.name = 'Harbour glass, stone and steel'
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader = /* glsl */ `
      attribute vec4 panel;
      attribute float landmark;
      varying vec4 vLmPanel;
      varying vec3 vLmWorld;
      uniform vec2 lmTurn;
    ` + shader.vertexShader.replace('#include <beginnormal_vertex>', /* glsl */ `
      #include <beginnormal_vertex>
      mat2 spin = mat2(lmTurn.x,lmTurn.y,-lmTurn.y,lmTurn.x);
      if (panel.w == 1.) objectNormal.xy = spin * objectNormal.xy;
    `).replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vLmPanel = vec4(panel.xyz,landmark);
      if (panel.w > 0.) {
        transformed.xy += spin * panel.xy - panel.xy;
        vLmPanel.xy = position.xy;
      }
      vLmWorld = transformed;
    `)
    shader.fragmentShader = declarations+shader.fragmentShader.replace('#include <emissivemap_fragment>',facade)
  }
  return {
    material,
    setQuality(level) {
      uniforms.lmQuality.value=level
    },
    update(t,dt,camera,{night=0,wet=0,lightning=0,cloud=0,rain=0} = {},wheelTime=t) {
      const phase = wheelTime * Math.PI / 150
      turn.set(Math.cos(phase), Math.sin(phase))
      weather.set(night,wet,lightning,cloud)
      uniforms.lmRain.value.set(t%1024,rain)
      const sky = scene.environment
      uniforms.lmHasSky.value = !!sky?.isTexture && !sky.isCubeTexture
      uniforms.lmSky.value = uniforms.lmHasSky.value ? sky : null
    },
    dispose() {
      grain.dispose()
      tenants.dispose()
      neighbours.dispose()
      material.dispose()
    },
  }
}
