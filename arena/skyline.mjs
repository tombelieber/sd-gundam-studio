import { DoubleSide, Frustum, Group, Matrix4, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three'
import { reflectionAtlas } from './skyline-reflections.mjs'
import { tenantAtlas } from './skyline-panes.mjs'
import { roomAtlas } from './skyline-rooms.mjs'
import { bindOverlay, heightAtlas } from './skyline-lighting.mjs'
import { finishAtlas } from './skyline-materials.mjs'
import { streetShadows } from './skyline-shade.mjs'
import { districts, outerKowloon } from './skyline-mesh.mjs'
import { vertexShader, fragmentShader } from './skyline-glass.mjs'
import { setRoofRange } from './skyline-service.mjs'
import { closeStructures } from './skyline-structure.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

export function skyline(scene, options = null) {
  const group = new Group()
  group.name = 'Victoria Harbour buildings'
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.fog),
    district: { value: reflectionAtlas() },
    tenants: { value: tenantAtlas() },
    rooms: { value: roomAtlas() },
    lots: { value: heightAtlas() },
    patina: { value: finishAtlas() },
    aerial: { value: null }, aerialArea: { value: new Vector4(0,0,0,0) },
    outskirts: { value: null }, outskirtsArea: { value: new Vector4(0,0,0,0) },
    neon: { value: null }, neonArea: { value: new Vector4(0,0,0,0) },
    drift: { value: 0 }, programmeTime: { value: 0 },
    detailLevel: { value: 2 },
    mobileCompact: { value: 0 },
    sun: { value: new Vector3(100,53,-130).normalize() },
    climate: { value: new Vector4(0,0,0,0) },
    sky: { value: null }, useSky: { value: false }
  }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const makeDummy = () => {
      const d = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
      d.magFilter = d.minFilter = WebGPU.LinearFilter
      d.needsUpdate = true
      return d
    }
    const uMirror = (box, fb, transform = null) => {
      const init = box?.value !== undefined && box?.value !== null ? box.value : fb
      const n = TSL.uniform(transform ? transform(init) : init)
      if (box && typeof box === 'object' && 'value' in box) {
        const prevDesc = Object.getOwnPropertyDescriptor(box, 'value')
        if (!prevDesc || prevDesc.configurable) {
          let cur = box.value
          Object.defineProperty(box, 'value', {
            configurable: true,
            enumerable: true,
            get() { return prevDesc?.get ? prevDesc.get.call(box) : cur },
            set(v) {
              cur = v
              if (prevDesc?.set) prevDesc.set.call(box, v)
              const next = v !== undefined && v !== null ? v : fb
              n.value = transform ? transform(next) : next
            },
          })
        }
      }
      return n
    }
    const texSync = (box) => {
      const fb = makeDummy()
      const n = TSL.texture(box?.value ?? fb)
      if (box) {
        Object.defineProperty(n, '_value', {
          configurable: true,
          get() { return box.value ?? fb },
          set() {},
        })
      }
      return n
    }
    const uSun = uMirror(uniforms.sun, new Vector3(100, 53, -130).normalize())
    const uClimate = uMirror(uniforms.climate, new Vector4())
    const uTime = uMirror(uniforms.programmeTime, 0)
    const uDrift = uMirror(uniforms.drift, 0)
    const uDetail = uMirror(uniforms.detailLevel, 2)
    const uMobileCompact = uMirror(uniforms.mobileCompact, 0)
    const uUseSky = uMirror(uniforms.useSky, false, v => (v ? 1 : 0))
    const uSky = texSync(uniforms.sky)
    const uNeon = texSync(uniforms.neon)
    const uNeonArea = uMirror(uniforms.neonArea, new Vector4())
    const uAerial = texSync(uniforms.aerial)
    const uAerialArea = uMirror(uniforms.aerialArea, new Vector4())
    const uOutskirts = texSync(uniforms.outskirts)
    const uOutskirtsArea = uMirror(uniforms.outskirtsArea, new Vector4())
    const uDistrict = texSync(uniforms.district)
    const uTenants = texSync(uniforms.tenants)
    const uRooms = texSync(uniforms.rooms)
    const uLots = texSync(uniforms.lots)
    const uPatina = texSync(uniforms.patina)

    const wallAttr = TSL.attribute('wall', 'vec4')
    const finishAttr = TSL.attribute('finish', 'vec3')
    const vWall = wallAttr.toVarying('vSkWall')
    const vFinish = finishAttr.toVarying('vSkFinish')
    const vFace = TSL.normalGeometry.toVarying('vSkFace')
    const vPoint = TSL.positionGeometry.toVarying('vSkPoint')
    const midXZ = TSL.positionGeometry.xz.add(TSL.vec2(TSL.normalGeometry.z.negate(), TSL.normalGeometry.x).mul(wallAttr.z.mul(0.5).sub(wallAttr.x)))
    const probeV = TSL.clamp(TSL.floor(midXZ.div(120).add(TSL.vec2(5, 4))), TSL.vec2(0), TSL.vec2(9, 7))
    const vDistrict = probeV.x.add(probeV.y.mul(10)).add(0.5).div(80).toVarying('vSkDistrict')
    const RECIPROCAL_PI2 = 0.159154943
    const LOT_SPAN_X = 2048 * 0.625
    const LOT_SPAN_Z = 1536 * 0.625
    const SOURCE_VIEWS = [
      [6, 80.5], [8, 81.5], [9, 82.5], [10, 83.5], [11, 84.5],
      [13, 85.5], [14, 86.5], [16, 87.5], [17, 88.5], [18, 89.5],
      [19, 90.5], [20, 91.5], [21, 92.5]
    ]
    const hash21 = tslLocalFn(TSL, ([p]) => {
      const p3 = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
      p3.addAssign(TSL.dot(p3, p3.yzx.add(33.33)))
      return TSL.fract(p3.x.add(p3.y).mul(p3.z))
    }, { name: 'skHash21', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    const lineFn = tslLocalFn(TSL, ([ud, h, fp]) => {
      return TSL.float(1).sub(TSL.smoothstep(h.sub(fp), h.add(fp), ud))
    }, {
      name: 'skLineFn', type: 'float',
      inputs: [{ name: 'ud', type: 'float' }, { name: 'h', type: 'float' }, { name: 'fp', type: 'float' }]
    })
    const profileFn = tslLocalFn(TSL, ([x, rad, pixel]) => {
      const px = TSL.max(0.0005, pixel)
      return TSL.clamp(rad.add(px).sub(TSL.abs(x)).mul(TSL.float(0.5).div(px)), 0, TSL.min(1, rad.div(px)))
    }, {
      name: 'skProfileFn', type: 'float',
      inputs: [{ name: 'x', type: 'float' }, { name: 'rad', type: 'float' }, { name: 'pixel', type: 'float' }]
    })
    const nfLine = tslLocalFn(TSL, ([d, rad, px]) => {
      const span = TSL.max(0.002, px)
      return TSL.clamp(rad.add(span.mul(0.5)).sub(TSL.abs(d)).div(span), 0, TSL.min(1, rad.mul(2).div(span)))
    }, {
      name: 'skNfLine', type: 'float',
      inputs: [{ name: 'd', type: 'float' }, { name: 'rad', type: 'float' }, { name: 'px', type: 'float' }]
    })
    const blueHour = () => TSL.smoothstep(0.71, 1.0, uClimate.y)
    const ortho = tslLocalFn(TSL, ([point, base, strength]) => {
      const uv = point.sub(uAerialArea.xy).div(TSL.max(uAerialArea.zw, TSL.vec2(0.001)))
      const gap = TSL.float(0.5).sub(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))))
      const ok = uAerialArea.z.greaterThan(0).and(strength.greaterThan(0.005)).and(gap.greaterThan(0))
      const survey = TSL.clamp(uAerial.sample(TSL.vec2(uv.x, TSL.float(1).sub(uv.y))).level(0).rgb.mul(TSL.vec3(1.31, 1.17, 1.04)), TSL.vec3(0.021), TSL.vec3(0.62))
      return TSL.select(ok, TSL.mix(base, survey, strength.mul(TSL.smoothstep(0, 0.015, gap))), base)
    }, {
      name: 'skOrtho', type: 'vec3',
      inputs: [{ name: 'point', type: 'vec2' }, { name: 'base', type: 'vec3' }, { name: 'strength', type: 'float' }]
    })
    const sampleLot = tslLocalFn(TSL, ([p]) => {
      const uv = p.div(TSL.vec2(LOT_SPAN_X, LOT_SPAN_Z)).add(0.5)
      const at = TSL.ivec2(TSL.floor(TSL.clamp(uv, TSL.vec2(0), TSL.vec2(0.99999)).mul(TSL.vec2(2048, 1536))))
      const cell = TSL.textureLoad(uLots, at, 0).rg
      const inside = TSL.step(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))), 0.5)
      return TSL.vec2(cell.x.mul(127.5).mul(inside).sub(3.0), TSL.select(cell.x.greaterThan(0), cell.y, 0.0))
    }, { name: 'skSampleLot', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] })
    const roofHeight = tslLocalFn(TSL, ([p]) => {
      const uv = p.div(TSL.vec2(LOT_SPAN_X, LOT_SPAN_Z)).add(0.5)
      const inside = TSL.step(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))), 0.5)
      return uLots.sample(uv).level(0).r.mul(127.5).mul(inside).sub(3.0)
    }, { name: 'skRoofHeight', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    const directLight = tslLocalFn(TSL, ([fallback, range, ptV, faceV]) => {
      const out = TSL.float(fallback).toVar()
      TSL.If(uDetail.greaterThanEqual(1.5).and(range.lessThanEqual(160)).and(TSL.dot(uSun, faceV).greaterThan(0)), () => {
        const p = ptV.add(faceV.mul(0.54))
        const t = TSL.float(0.8).toVar()
        const lit = TSL.float(1.0).toVar()
        TSL.Loop(11, () => {
          const pt = p.add(uSun.mul(t))
          const elev = roofHeight(pt.xz)
          const spread = TSL.float(0.24).add(t.mul(0.095))
          const pass = TSL.smoothstep(spread.negate(), spread.mul(0.63), pt.y.sub(elev)).toVar()
          TSL.If(faceV.y.greaterThan(0.5).and(t.greaterThan(1.7)).and(range.lessThan(83)), () => {
            const dx = TSL.vec2(uSun.z, uSun.x.negate()).mul(TSL.float(0.39).add(t.mul(0.034)))
            const sA = TSL.smoothstep(spread.negate(), spread.mul(0.63), pt.y.sub(roofHeight(pt.xz.add(dx))))
            const sB = TSL.smoothstep(spread.negate(), spread.mul(0.63), pt.y.sub(roofHeight(pt.xz.sub(dx))))
            pass.assign(pass.mul(0.46).add(sA.add(sB).mul(0.27)))
          })
          lit.assign(TSL.min(lit, pass))
          TSL.If(lit.lessThan(0.01).or(pt.y.greaterThan(104)), () => { TSL.Break() })
          t.mulAssign(1.56)
        })
        out.assign(TSL.mix(lit, fallback, TSL.smoothstep(100, 160, range)))
      })
      return out
    }, {
      name: 'skDirectLight', type: 'float',
      inputs: [
        { name: 'fallback', type: 'float' }, { name: 'range', type: 'float' },
        { name: 'ptV', type: 'vec3' }, { name: 'faceV', type: 'vec3' }
      ]
    })
    const skyVisibility = tslLocalFn(TSL, ([range, ptV, faceV]) => {
      const out = TSL.float(1.0).toVar()
      const reach = TSL.select(uMobileCompact.greaterThan(0.5), 56.0, 120.0)
      const fadeStart = TSL.select(uMobileCompact.greaterThan(0.5), 34.0, 75.0)
      TSL.If(uDetail.greaterThanEqual(0.5).and(range.lessThanEqual(reach)).and(TSL.abs(faceV.y).lessThanEqual(0.5)), () => {
        const a = faceV.xz.mul(5.0)
        const b = TSL.vec2(a.y.negate(), a.x).mul(0.78)
        const left = roofHeight(ptV.xz.add(a).add(b)).sub(ptV.y)
        const right = roofHeight(ptV.xz.add(a).sub(b)).sub(ptV.y)
        const front = roofHeight(ptV.xz.add(a.mul(2.6))).sub(ptV.y)
        const cov = TSL.dot(TSL.vec3(
          TSL.smoothstep(-2, 14, left),
          TSL.smoothstep(-2, 14, right),
          TSL.smoothstep(-2, 26, front)
        ), TSL.vec3(0.15, 0.15, 0.21))
        out.assign(TSL.float(1).sub(cov.mul(TSL.float(1).sub(TSL.smoothstep(fadeStart, reach, range)))))
      })
      return out
    }, {
      name: 'skSkyVis', type: 'float',
      inputs: [{ name: 'range', type: 'float' }, { name: 'ptV', type: 'vec3' }, { name: 'faceV', type: 'vec3' }]
    })
    const daylightProbe = tslLocalFn(TSL, ([skyCol, ray, solar]) => {
      const y = TSL.max(0, ray.y)
      const cloud = uClimate.x
      const sunset = TSL.smoothstep(0.04, 0.7, uClimate.y)
      const noon = TSL.max(0, TSL.dot(ray, solar))
      const val = TSL.dot(skyCol, TSL.vec3(0.2126, 0.7152, 0.0722))
      const day = TSL.mix(TSL.mix(TSL.vec3(0.56, 0.747, 0.964), TSL.vec3(0.047, 0.186, 0.473), TSL.smoothstep(0.05, 0.56, y)), TSL.mix(skyCol.mul(TSL.vec3(0.75, 1, 1.14)), skyCol, TSL.smoothstep(0.16, 0.5, val)).mul(1.27), noon.mul(0.13).add(0.58))
      const eve = TSL.mix(TSL.vec3(1.20, 0.35, 0.14), TSL.vec3(0.115, 0.135, 0.324), TSL.smoothstep(0.02, 0.57, y))
      const amb = TSL.mix(day, eve.mul(val.mul(0.96).add(0.29)), sunset)
      const ambC = TSL.mix(amb, TSL.vec3(0.14, 0.205, 0.262).mul(val.mul(0.54).add(0.54)), TSL.smoothstep(0.06, 1, cloud))
      const gnd = TSL.mix(TSL.vec3(0.101, 0.134, 0.155), TSL.vec3(0.148, 0.089, 0.062), sunset)
      const sp = noon.mul(noon)
      const sp4 = sp.mul(sp)
      const glow = TSL.mix(TSL.vec3(0.39, 0.30, 0.22), TSL.vec3(0.81, 0.29, 0.075), sunset).mul(sp4.mul(sp4).mul(sp4)).mul(TSL.float(1).sub(cloud))
      return TSL.mix(gnd, ambC.add(glow), TSL.smoothstep(-0.16, 0.024, ray.y))
    }, {
      name: 'skDaylightProbe', type: 'vec3',
      inputs: [{ name: 'skyCol', type: 'vec3' }, { name: 'ray', type: 'vec3' }, { name: 'solar', type: 'vec3' }]
    })
    const surfaceBounce = tslLocalFn(TSL, ([ray, image, direction, ptV]) => {
      const out = TSL.vec3(image).toVar()
      TSL.If(ray.y.lessThanEqual(-0.015).and(uClimate.y.lessThan(0.95)), () => {
        const travel = ptV.y.add(2.6).div(ray.y.negate())
        TSL.If(travel.greaterThanEqual(0).and(travel.lessThanEqual(712)), () => {
          const pt = ptV.xz.add(ray.xz.mul(travel))
          const pos = pt.div(TSL.vec2(LOT_SPAN_X, LOT_SPAN_Z)).add(0.5)
          TSL.If(TSL.max(TSL.abs(pos.x.sub(0.5)), TSL.abs(pos.y.sub(0.5))).lessThanEqual(0.49999), () => {
            const data = uLots.sample(pos).level(0).rg
            const mask = data.g.mul(TSL.float(1).sub(TSL.smoothstep(0.001, 0.023, data.r)))
            const grazing = TSL.smoothstep(-0.49, -0.025, ray.y)
            const lit = TSL.max(0, TSL.dot(TSL.vec3(ray.x, ray.y.negate(), ray.z), direction))
            const sea0 = TSL.mix(TSL.vec3(0.018, 0.093, 0.123), TSL.vec3(0.177, 0.372, 0.409), grazing)
            const sunset = TSL.smoothstep(0.19, 0.70, uClimate.y)
            const sea1 = TSL.mix(sea0, TSL.mix(TSL.vec3(0.054, 0.062, 0.093), TSL.vec3(0.39, 0.137, 0.071), grazing), sunset)
            const sunlit = TSL.mix(TSL.vec3(1, 0.89, 0.69), TSL.vec3(1, 0.44, 0.21), sunset)
            const sea2 = sea1.add(sunlit.mul(TSL.pow(lit, 26)).mul(0.52).mul(TSL.float(1).sub(uClimate.x)))
            const sea = TSL.mix(sea2, TSL.vec3(0.043, 0.082, 0.11), uClimate.x.mul(0.83))
            const vis = TSL.float(1).sub(TSL.smoothstep(475, 705, travel)).mul(TSL.float(1).sub(TSL.smoothstep(0.72, 0.95, uClimate.y)))
            out.assign(TSL.mix(image, sea, mask.mul(vis)))
          })
        })
      })
      return out
    }, {
      name: 'skSurfaceBounce', type: 'vec3',
      inputs: [
        { name: 'ray', type: 'vec3' }, { name: 'image', type: 'vec3' },
        { name: 'direction', type: 'vec3' }, { name: 'ptV', type: 'vec3' }
      ]
    })
    const districtSample = tslLocalFn(TSL, ([hit, ray, skyColor, night, ptY]) => {
      const distXZ = hit.g.mul(510)
      const intercept = ptY.add(distXZ.mul(ray.y).div(TSL.max(0.1, TSL.length(ray.xz))))
      const roofline = hit.r.mul(127.5)
      const cover = TSL.smoothstep(-1, 1, roofline.sub(intercept)).mul(TSL.step(0.01, hit.g))
      const rim = TSL.smoothstep(0.02, 0.15, TSL.min(hit.b, TSL.float(1).sub(hit.b)))
      const strip = TSL.float(0.5).add(TSL.cos(hit.b.mul(37)).mul(0.5))
      const band = TSL.float(0.5).add(TSL.cos(intercept.mul(4.3)).mul(0.5))
      const refl = TSL.vec3(skyColor).toVar()
      TSL.If(night.greaterThan(0.58), () => {
        const cladding = TSL.mix(TSL.vec3(0.046, 0.097, 0.136), TSL.vec3(0.28, 0.31, 0.36), hit.a)
          .mul(TSL.float(0.43).add(rim.mul(0.19)).add(strip.mul(0.09)).add(band.mul(0.12)))
          .mul(TSL.float(1).sub(night.mul(0.84)))
          .add(TSL.vec3(0.22, 0.14, 0.09).mul(night.mul(strip).mul(band).mul(hit.a)))
        const air = TSL.float(0.069).add(distXZ.mul(0.0012))
        const below = TSL.mix(TSL.vec3(0.028, 0.067, 0.091), cladding, TSL.smoothstep(-1, 2, intercept))
        refl.assign(TSL.mix(skyColor, below, cover.mul(TSL.float(1).sub(air))))
      })
      TSL.If(night.lessThan(0.95), () => {
        const sill = TSL.max(0, intercept).div(TSL.max(0.5, roofline))
        const relief = TSL.smoothstep(0.12, 0.98, sill)
        const overcast = TSL.smoothstep(0.13, 0.93, uClimate.x)
        const late = TSL.smoothstep(0.14, 0.72, night)
        const downdraft = TSL.float(1).sub(TSL.abs(hit.b.sub(0.5)).mul(0.86))
        const stone = TSL.mix(TSL.vec3(0.132, 0.182, 0.201), TSL.vec3(0.088, 0.115, 0.169), hit.a)
        const ceiling = TSL.mix(TSL.vec3(0.312, 0.401, 0.462), TSL.vec3(0.39, 0.251, 0.152), late)
        const body = TSL.mix(stone.mul(0.42), ceiling, relief.mul(hit.a.mul(0.32).add(0.60)))
          .mul(TSL.float(0.83).add(rim.mul(0.19)).add(strip.mul(0.061)).add(band.mul(0.027))).mul(downdraft)
        const bodyC = TSL.mix(body, TSL.vec3(0.13, 0.169, 0.19), overcast.mul(0.47))
        const upright = TSL.smoothstep(-2.59, 0.3, intercept)
        const blur = TSL.clamp(TSL.float(0.037).add(distXZ.mul(0.00087)), 0, 0.48)
        const day = TSL.mix(skyColor, bodyC, cover.mul(upright).mul(TSL.float(1).sub(blur)))
        refl.assign(TSL.mix(day, refl, TSL.smoothstep(0.58, 0.95, night)))
      })
      return refl
    }, {
      name: 'skDistrictSample', type: 'vec3',
      inputs: [
        { name: 'hit', type: 'vec4' }, { name: 'ray', type: 'vec3' },
        { name: 'skyColor', type: 'vec3' }, { name: 'night', type: 'float' }, { name: 'ptY', type: 'float' }
      ]
    })
    const reflectedCity = tslLocalFn(TSL, ([ray, skyColor, azimuth, night, distV, ptY]) => {
      const row = distV.mul(80)
      const hit = uDistrict.sample(TSL.vec2(azimuth, row.div(93))).level(0)
      const col = districtSample(hit, ray, skyColor, night, ptY).toVar()
      TSL.If(uDetail.lessThan(0.5), () => { col.assign(TSL.mix(col, skyColor, TSL.smoothstep(0.28, 0.81, night))) })
      return col
    }, {
      name: 'skReflectedCity', type: 'vec3',
      inputs: [
        { name: 'ray', type: 'vec3' }, { name: 'skyColor', type: 'vec3' }, { name: 'azimuth', type: 'float' },
        { name: 'night', type: 'float' }, { name: 'distV', type: 'float' }, { name: 'ptY', type: 'float' }
      ]
    })
    const nearbyReflection = tslLocalFn(TSL, ([ray, distant, range, ptV, faceV, finY]) => {
      const reach = TSL.select(uDetail.greaterThan(1.5), 116.0, TSL.select(uMobileCompact.greaterThan(0.5), 18.0, 43.0))
      const maxRayStep = TSL.select(uMobileCompact.greaterThan(0.5), 10.5, 999.0)
      const out = TSL.vec3(distant).toVar()
      TSL.If(range.lessThan(reach).and(uDetail.greaterThanEqual(0.5)), () => {
        const strength = TSL.float(1).sub(TSL.smoothstep(reach.mul(0.56), reach, range))
        const stepLen = TSL.float(0.74).toVar()
        const start = ptV.add(faceV.mul(0.56))
        const hit = TSL.vec2(0).toVar()
        const found = TSL.float(0).toVar()
        const loc = start.toVar()
        TSL.Loop(12, () => {
          loc.assign(start.add(ray.mul(stepLen)))
          hit.assign(sampleLot(loc.xz))
          TSL.If(hit.x.greaterThan(loc.y).and(hit.x.greaterThan(-0.5)).and(TSL.abs(hit.y.sub(finY)).greaterThan(0.004)), () => {
            found.assign(1.0); TSL.Break()
          })
          TSL.If(loc.y.lessThan(-0.1).or(loc.y.greaterThan(106)).or(stepLen.greaterThan(maxRayStep)), () => { TSL.Break() })
          stepLen.mulAssign(1.55)
        })
        const night = uClimate.y
        const gnd = TSL.mix(TSL.vec3(0.13, 0.15, 0.16), TSL.vec3(0.22, 0.21, 0.18), TSL.float(0.5).add(TSL.cos(loc.x.mul(0.73)).mul(0.5))).toVar()
        TSL.If(found.lessThan(0.5).and(ray.y.lessThan(-0.115)), () => {
          const xz = ptV.xz.add(ray.xz.mul(ptV.y.add(1).div(ray.y.negate())))
          gnd.assign(ortho(xz, gnd, TSL.float(0.8)))
        })
        gnd.mulAssign(TSL.float(1).sub(night.mul(0.91)).mul(TSL.float(0.49).add(TSL.smoothstep(0, 16, ptV.y).mul(0.58))))
        TSL.If(found.lessThan(0.5), () => {
          out.assign(TSL.mix(distant, gnd, strength.mul(TSL.mix(0.23, 0.62, TSL.smoothstep(0.69, 0.96, night))).mul(TSL.float(1).sub(TSL.smoothstep(-0.85, -0.11, ray.y)))))
        }).Else(() => {
          const a = stepLen.div(1.55).toVar(), b = stepLen.toVar()
          TSL.Loop(3, () => {
            const tm = a.add(b).mul(0.5)
            const q = start.add(ray.mul(tm))
            const other = sampleLot(q.xz)
            TSL.If(other.x.greaterThan(q.y).and(TSL.abs(other.y.sub(hit.y)).lessThan(0.002)), () => { b.assign(tm) }).Else(() => { a.assign(tm) })
          })
          loc.assign(start.add(ray.mul(b)))
          const coord = TSL.vec2(loc.x.sub(loc.z.mul(0.57)).mul(1.78), hit.x.sub(loc.y).mul(1.38))
          const p = TSL.abs(TSL.fract(coord).sub(0.5))
          const grid = TSL.smoothstep(0.27, 0.46, TSL.max(p.x, p.y))
          const id = hit.y
          const cladding = TSL.mix(TSL.mix(TSL.vec3(0.043, 0.078, 0.096), TSL.vec3(0.159, 0.22, 0.23), id), TSL.mix(TSL.vec3(0.14, 0.16, 0.17), TSL.vec3(0.56, 0.49, 0.39), id), grid).toVar()
          const lit = hash21(TSL.vec2(TSL.floor(coord.x.div(3)), TSL.floor(coord.y).add(id)))
          cladding.mulAssign(TSL.float(1).sub(night.mul(0.90)).mul(TSL.float(1).sub(uClimate.x.mul(0.67))))
          cladding.addAssign(TSL.vec3(0.73, 0.6, 0.42).mul(night).mul(TSL.float(1).sub(grid)).mul(TSL.smoothstep(0.72, 0.94, lit)))
          cladding.mulAssign(TSL.float(0.48).add(TSL.smoothstep(0, 19, loc.y).mul(0.52)))
          TSL.If(night.greaterThan(0.24).and(loc.y.lessThan(6)).and(uNeonArea.z.greaterThan(0)), () => {
            const st = loc.xz.sub(ray.xz.mul(0.82)).sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
            TSL.If(TSL.max(TSL.abs(st.x.sub(0.5)), TSL.abs(st.y.sub(0.5))).lessThan(0.5), () => {
              cladding.addAssign(uNeon.sample(st).level(0).rgb.mul(night).mul(TSL.float(1).sub(TSL.smoothstep(1.5, 6, loc.y))).mul(TSL.float(0.27).add(grid.mul(0.65))))
            })
          })
          TSL.If(night.lessThan(0.95), () => {
            const up = TSL.smoothstep(-0.9, TSL.max(1, hit.x), loc.y)
            const litSide = TSL.max(0, TSL.dot(ray.xz, uSun.xz).negate())
            const sky = TSL.mix(TSL.vec3(0.106, 0.168, 0.213), TSL.vec3(0.223, 0.169, 0.132), TSL.smoothstep(0.15, 0.70, night))
            const mirror = TSL.mix(cladding, sky.mul(TSL.float(0.73).add(up.mul(0.58)).add(litSide.mul(0.67))), TSL.float(0.36).add(up.mul(0.30)))
            cladding.assign(TSL.mix(cladding, mirror, TSL.float(1).sub(TSL.smoothstep(0.42, 0.95, night))))
          })
          out.assign(TSL.mix(distant, cladding, TSL.float(1).sub(TSL.smoothstep(23, 88, b)).mul(strength).mul(0.91)))
        })
      })
      return out
    }, {
      name: 'skNearbyRefl', type: 'vec3',
      inputs: [
        { name: 'ray', type: 'vec3' }, { name: 'distant', type: 'vec3' }, { name: 'range', type: 'float' },
        { name: 'ptV', type: 'vec3' }, { name: 'faceV', type: 'vec3' }, { name: 'finY', type: 'float' }
      ]
    })
    const reflectedSky = tslLocalFn(TSL, ([ray, range, ptV, faceV, finY, distV]) => {
      const az = TSL.atan(ray.z, ray.x).mul(RECIPROCAL_PI2).add(0.5)
      const y = TSL.clamp(ray.y, 0, 0.995)
      const clouds = TSL.select(
        uUseSky.greaterThan(0.5),
        uSky.sample(TSL.vec2(TSL.fract(az.add(0.308).add(uDrift)), TSL.float(0.544).add(TSL.asin(y).mul(0.30)))).level(0).rgb,
        TSL.mix(TSL.vec3(0.66, 0.81, 0.89), TSL.vec3(0.11, 0.36, 0.65), TSL.smoothstep(0.02, 0.62, y))
      )
      const daylight = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, uClimate.y))
      const image = TSL.vec3(clouds).toVar()
      TSL.If(daylight.lessThan(1), () => {
        const sunset = TSL.mix(TSL.vec3(1.23, 0.39, 0.14), TSL.vec3(0.168, 0.15, 0.33), TSL.smoothstep(0.01, 0.43, y))
        image.assign(TSL.mix(clouds.mul(1.31), sunset.mul(clouds.g.add(0.27)), TSL.smoothstep(0.06, 0.70, uClimate.y)))
        image.assign(TSL.mix(image, TSL.vec3(0.041, 0.08, 0.16).mul(clouds.g.add(0.36)), blueHour()))
        image.assign(TSL.mix(image, TSL.vec3(0.13, 0.174, 0.235).mul(clouds.g.add(0.27)), uClimate.x.mul(0.97)))
        image.assign(TSL.mix(TSL.vec3(0.065, 0.106, 0.14).mul(TSL.float(1).sub(uClimate.y.mul(0.81))), image, TSL.smoothstep(-0.26, 0.018, ray.y)))
      })
      TSL.If(daylight.greaterThan(0), () => {
        const ext = surfaceBounce(ray, daylightProbe(clouds, ray, uSun), uSun, ptV)
        image.assign(TSL.mix(image, ext, daylight))
      })
      TSL.If(uDetail.greaterThan(0.5).or(daylight.greaterThan(0)), () => {
        image.assign(reflectedCity(ray, image, az, uClimate.y, distV, ptV.y))
      })
      return nearbyReflection(ray, image, range, ptV, faceV, finY)
    }, {
      name: 'skReflectedSky', type: 'vec3',
      inputs: [
        { name: 'ray', type: 'vec3' }, { name: 'range', type: 'float' }, { name: 'ptV', type: 'vec3' },
        { name: 'faceV', type: 'vec3' }, { name: 'finY', type: 'float' }, { name: 'distV', type: 'float' }
      ]
    })
    const limestone = tslLocalFn(TSL, ([seed, resF]) => {
      const id = TSL.fract(seed.mul(157.56))
      const base = TSL.mix(TSL.vec3(0.225, 0.245, 0.252), TSL.vec3(0.64, 0.626, 0.59), TSL.fract(seed.mul(3.46)))
      return base.mul(TSL.select(id.lessThan(0.19), TSL.vec3(1, 0.78, 0.56),
        TSL.select(id.lessThan(0.29), TSL.vec3(0.43, 0.66, 0.59),
          TSL.select(id.lessThan(0.39), TSL.vec3(0.82, 0.42, 0.31),
            TSL.select(id.lessThan(0.51), TSL.vec3(0.68, 0.75, 0.84),
              TSL.select(id.lessThan(0.64).and(resF.lessThan(0.5)), TSL.vec3(0.21, 0.22, 0.25), TSL.vec3(1)))))))
    }, { name: 'skLimestone', type: 'vec3', inputs: [{ name: 'seed', type: 'float' }, { name: 'resF', type: 'float' }] })
    const paneTint = tslLocalFn(TSL, ([seed, hue]) => {
      const base = TSL.mix(TSL.vec3(0.36, 0.57, 0.76), TSL.vec3(0.91, 0.94, 0.96), TSL.fract(seed.mul(5.4)))
      return TSL.select(hue.lessThan(0.12), TSL.vec3(0.225, 0.54, 0.427),
        TSL.select(hue.lessThan(0.23), TSL.vec3(0.27, 0.42, 0.55),
          TSL.select(hue.lessThan(0.31), base.mul(0.39),
            TSL.select(hue.greaterThan(0.88), TSL.vec3(0.84, 0.64, 0.47), base))))
    }, { name: 'skPaneTint', type: 'vec3', inputs: [{ name: 'seed', type: 'float' }, { name: 'hue', type: 'float' }] })
    const groutAA = tslLocalFn(TSL, ([uv, period, fwWallXY]) => {
      const p = uv.div(period)
      const dw = TSL.max(fwWallXY.div(period).mul(0.48), TSL.vec2(0.001))
      const edge = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(p).sub(0.5)))
      const m = TSL.vec2(1).sub(TSL.smoothstep(TSL.vec2(0.016).sub(dw), TSL.vec2(0.016).add(dw), edge)).mul(TSL.vec2(1).sub(TSL.smoothstep(0.07, 0.39, dw)))
      return TSL.max(m.x, m.y)
    }, {
      name: 'skGroutAA', type: 'float',
      inputs: [{ name: 'uv', type: 'vec2' }, { name: 'period', type: 'vec2' }, { name: 'fwWallXY', type: 'vec2' }]
    })
    const silverFn = tslLocalFn(TSL, ([p, halfSz, pixel]) => {
      const seam = TSL.abs(p.sub(halfSz))
      const lip = TSL.vec2(1).sub(TSL.smoothstep(TSL.vec2(0.006).sub(pixel), TSL.vec2(0.006).add(pixel), seam))
      const clear = TSL.vec2(1).sub(TSL.smoothstep(0.06, 0.23, pixel))
      return TSL.dot(lip.mul(clear), TSL.vec2(0.65))
    }, {
      name: 'skSilverFn', type: 'float',
      inputs: [{ name: 'p', type: 'vec2' }, { name: 'halfSz', type: 'vec2' }, { name: 'pixel', type: 'vec2' }]
    })
    const panelKey = (seed, ptY, wallV) => {
      const lvl = ptY.add(wallV.y).add(wallV.z.mul(0.53))
      return TSL.vec3(0.5).add(TSL.cos(TSL.vec3(4.19, 8.65, 6.81).mul(lvl).add(TSL.vec3(23, 18, 11).mul(seed))).mul(0.5))
    }
    const roofSurface = tslLocalFn(TSL, ([light, seed, point, fwPointXZ, ptV]) => {
      const u = point.add(seed.mul(17))
      const p = u.mul(TSL.vec2(4, 5))
      const edge = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(p).sub(0.5)))
      const px = TSL.max(TSL.vec2(0.002), fwPointXZ.mul(TSL.vec2(4, 5)).mul(0.45))
      const lod = TSL.float(1).sub(TSL.smoothstep(0.24, 0.75, TSL.max(px.x, px.y)))
      const seams = TSL.max(lineFn(edge.x, TSL.float(0.014), px.x), lineFn(edge.y, TSL.float(0.018), px.y)).mul(lod)
      const cuts = groutAA(u, TSL.vec2(1.25, 1.2), fwPointXZ)
      const tone = TSL.float(0.105).add(seed.mul(0.19)).add(hash21(TSL.floor(p)).sub(0.5).mul(0.092).mul(lod))
      const tile = TSL.mix(TSL.vec3(0.71, 0.82, 0.88), TSL.vec3(0.96, 0.87, 0.75), seed).mul(tone).toVar()
      TSL.If(TSL.fract(seed.mul(36)).greaterThan(0.83), () => { tile.mulAssign(TSL.vec3(0.48, 0.87, 0.81)) })
      TSL.If(uDetail.greaterThan(0.5), () => {
        const speck = uPatina.sample(u.mul(0.46)).level(0)
        const dirt = uPatina.sample(u.mul(0.051)).level(0)
        const spill = uPatina.sample(u.mul(0.007)).level(0)
        tile.mulAssign(TSL.float(0.42).add(speck.g.mul(0.44)).add(dirt.r.mul(0.34)).add(spill.b.mul(0.38)))
        const view = TSL.normalize(TSL.cameraPosition.sub(ptV))
        const shine = TSL.pow(TSL.float(1).sub(TSL.max(0, view.y)), 3.0)
        const pool = TSL.smoothstep(0.53, 0.78, spill.r.mul(0.71).add(dirt.g.mul(0.29)))
        const rain = TSL.smoothstep(0.48, 0.94, uClimate.w).mul(pool)
        tile.assign(TSL.mix(tile, tile.mul(0.51).add(TSL.vec3(0.158, 0.206, 0.27).mul(shine)), rain))
      })
      const rng = TSL.distance(TSL.cameraPosition, ptV)
      tile.assign(ortho(point, tile, TSL.smoothstep(12, 57, rng).mul(0.68)))
      return TSL.float(1).sub(seams.mul(0.37)).sub(cuts.mul(0.35)).mul(tile).mul(light)
    }, {
      name: 'skRoofSurface', type: 'vec3',
      inputs: [
        { name: 'light', type: 'vec3' }, { name: 'seed', type: 'float' }, { name: 'point', type: 'vec2' },
        { name: 'fwPointXZ', type: 'vec2' }, { name: 'ptV', type: 'vec3' }
      ]
    })
    const enclosedBay = tslLocalFn(TSL, ([refl, light, st, ext, pixel, seed, wallV, ptY]) => {
      const key = panelKey(seed, ptY, wallV)
      const px = pixel.mul(0.84)
      const detail = TSL.float(1).sub(TSL.smoothstep(0.007, 0.029, TSL.max(pixel.x, pixel.y)))
      const cnt = TSL.max(2, TSL.floor(ext.x.div(0.18).add(0.5)))
      const bar = profileFn(TSL.fract(st.x.mul(cnt).add(0.5)).sub(0.5).mul(ext.x.div(cnt)), TSL.float(0.0055), px.x)
      const crossbar = profileFn(st.y.sub(0.23).mul(ext.y), TSL.float(0.005), px.y).mul(key.z)
      const d = TSL.min(st, TSL.vec2(1).sub(st)).mul(ext)
      const rim = TSL.max(profileFn(d.x, TSL.float(0.011), px.x), profileFn(d.y, TSL.float(0.012), px.y))
      const top = TSL.float(1).sub(TSL.smoothstep(0, 0.19, st.y))
      const linen = TSL.float(1).sub(TSL.smoothstep(key.z.sub(0.018).sub(px.y), key.z.add(0.018).add(px.y), st.y))
      const stripe = TSL.float(0.5).add(TSL.cos(wallV.x.mul(TSL.float(70).add(key.y.mul(29)))).mul(0.5))
      const gauze = TSL.float(0.67).add(TSL.mix(0.5, stripe, detail).mul(0.33))
      const blind = TSL.mix(TSL.vec3(0.37, 0.31, 0.24), TSL.vec3(0.44, 0.515, 0.53), key.y)
      const occ = TSL.smoothstep(0.58, 0.78, key.x).mul(uClimate.y)
      const interior = blind.mul(light.mul(gauze).add(TSL.vec3(0.76, 0.47, 0.25).mul(occ))).mul(TSL.float(0.19).add(linen.mul(0.64)))
      const glass = refl.mul(TSL.mix(TSL.vec3(0.56, 0.92, 0.86), TSL.vec3(1.12, 0.94, 0.77), key.y)).add(interior.mul(0.72)).mul(TSL.float(1).sub(top.mul(0.54)))
      const frame = TSL.max(rim, TSL.max(bar, crossbar).mul(detail))
      const metal = light.mul(TSL.mix(TSL.vec3(0.102, 0.117, 0.128), TSL.vec3(0.62, 0.60, 0.55), TSL.step(0.38, key.y)))
      return TSL.mix(glass, metal, frame)
    }, {
      name: 'skEnclosedBay', type: 'vec3',
      inputs: [
        { name: 'refl', type: 'vec3' }, { name: 'light', type: 'vec3' }, { name: 'st', type: 'vec2' },
        { name: 'ext', type: 'vec2' }, { name: 'pixel', type: 'vec2' }, { name: 'seed', type: 'float' },
        { name: 'wallV', type: 'vec4' }, { name: 'ptY', type: 'float' }
      ]
    })
    const roomUV = (point, tile) => {
      const st = TSL.clamp(point, TSL.vec2(0), TSL.vec2(1)).mul(0.96).add(0.02)
      return TSL.vec2(tile.x.add(1).sub(st.x).mul(0.25), TSL.float(1).sub(tile.y.add(st.y).mul(0.125)))
    }
    const insideRoom = tslLocalFn(TSL, ([p, tile, ray, lamp, stock, activity, lod, fwUvY]) => {
      const orig = TSL.vec3(p, 0)
      const travel = TSL.vec3(0.5).sub(TSL.sign(ray).mul(orig.sub(0.5))).div(TSL.max(TSL.abs(ray), TSL.vec3(1e-5)))
      const reach = TSL.min(travel.z, TSL.min(travel.x, travel.y))
      const pt = TSL.clamp(orig.add(ray.mul(reach)), TSL.vec3(0), TSL.vec3(1))
      const wall = TSL.min(TSL.min(pt.x, TSL.float(1).sub(pt.x)), TSL.min(pt.y, TSL.float(1).sub(pt.y)))
      const paint = TSL.vec3(0.19, 0.17, 0.16).toVar()
      const intensity = TSL.float(0).toVar()
      TSL.If(reach.greaterThanEqual(travel.z.sub(0.0001)), () => {
        paint.assign(uRooms.sample(roomUV(pt.xy, tile)).level(lod).rgb)
        intensity.assign(TSL.smoothstep(0.66, 0.99, paint.r))
      }).ElseIf(reach.greaterThanEqual(travel.y.sub(0.0001)), () => {
        TSL.If(pt.y.greaterThan(0.5), () => {
          paint.assign(TSL.vec3(0.097, 0.083, 0.077).mul(TSL.float(0.57).add(pt.z.mul(0.43))))
        }).Else(() => {
          const panel = TSL.abs(TSL.fract(pt.xz.mul(TSL.vec2(4, 3))).sub(0.5))
          const edge = TSL.max(TSL.vec2(fwUvY.mul(6)), TSL.vec2(0.012))
          const lx = TSL.float(1).sub(TSL.smoothstep(TSL.float(0.26).sub(edge.x), TSL.float(0.26).add(edge.x), panel.x))
          const lz = TSL.float(1).sub(TSL.smoothstep(TSL.float(0.065).sub(edge.y), TSL.float(0.065).add(edge.y), panel.y))
          intensity.assign(lx.mul(lz))
          paint.assign(TSL.vec3(TSL.float(0.24).add(intensity.mul(0.63))))
        })
      }).Else(() => {
        paint.mulAssign(TSL.float(0.67).add(pt.z.mul(0.53)))
        paint.mulAssign(TSL.float(1).sub(TSL.step(0.91, pt.y).add(1).sub(TSL.step(0.08, pt.y)).mul(0.66)))
      })
      const chair = p.add(ray.xy.mul(0.42).div(TSL.max(ray.z, 1e-5)))
      const obj = uRooms.sample(roomUV(chair, tile.add(TSL.vec2(0, 4)))).level(lod)
      const solid = obj.a.mul(TSL.smoothstep(0.415, 0.435, reach.mul(ray.z)))
      paint.mulAssign(TSL.float(0.62).add(TSL.smoothstep(0, 0.19, wall).mul(0.38)))
      paint.assign(TSL.mix(paint, obj.rgb, solid))
      intensity.assign(TSL.mix(intensity, TSL.smoothstep(0.66, 0.98, obj.r), solid))
      return paint.mul(stock).add(lamp.mul(activity).mul(paint.mul(1.28).add(intensity.mul(2.6))))
    }, {
      name: 'skInsideRoom', type: 'vec3',
      inputs: [
        { name: 'p', type: 'vec2' }, { name: 'tile', type: 'vec2' }, { name: 'ray', type: 'vec3' },
        { name: 'lamp', type: 'vec3' }, { name: 'stock', type: 'float' }, { name: 'activity', type: 'float' },
        { name: 'lod', type: 'float' }, { name: 'fwUvY', type: 'float' }
      ]
    })
    const roomLight = tslLocalFn(TSL, ([uv, pitch, gaze, seed, variation, aptF, lobF, shpF, detail, range, fwUv]) => {
      const apartment = aptF.greaterThan(0.5)
      const lobby = lobF.greaterThan(0.5)
      const shop = shpF.greaterThan(0.5)
      const span = TSL.select(apartment.or(shop), 1.0, TSL.select(lobby, 2.0, 4.0))
      const grid = TSL.vec2(uv.x.div(span), uv.y)
      const section = TSL.floor(grid)
      const zone = TSL.floor(section.y.mul(0.33)).add(TSL.floor(seed.mul(321)))
      const suite = hash21(TSL.vec2(section.x, zone))
      const floorId = section.y.add(TSL.floor(seed.mul(843)))
      const unit = hash21(TSL.vec2(section.x, floorId))
      const office = hash21(TSL.vec2(floorId, seed))
      const schedule = TSL.select(apartment, unit, office.mul(0.55).add(unit.mul(0.45)))
      const thresh = TSL.select(apartment, 0.695, 0.53)
      const occupied = TSL.select(lobby.or(shop), TSL.max(TSL.smoothstep(thresh.sub(0.065), thresh.add(0.10), schedule), unit.mul(0.4).add(0.49)), TSL.smoothstep(thresh.sub(0.065), thresh.add(0.10), schedule))
      const flatTemp = TSL.fract(unit.mul(41.73).add(variation.mul(0.37)))
      const tvGlow = TSL.select(apartment, TSL.step(0.90, flatTemp), 0.0)
      const bright = TSL.select(apartment, TSL.mix(TSL.float(0.38).add(TSL.fract(unit.mul(33.47)).mul(0.94)), TSL.float(0.32).add(variation.mul(0.28)), tvGlow), TSL.float(0.55).add(TSL.fract(unit.mul(33.47)).mul(0.68)))
      const dark = TSL.smoothstep(0.57, 1.0, uClimate.y)
      const activity = occupied.mul(bright).mul(TSL.float(0.024).add(uClimate.x.mul(0.12)).add(uClimate.y.mul(0.24)).add(dark.mul(0.42)))
      const lamp = TSL.mix(TSL.vec3(1, 0.47, 0.17), TSL.vec3(0.68, 0.85, 1), TSL.smoothstep(0.22, 0.71, suite)).toVar()
      TSL.If(apartment, () => {
        lamp.assign(TSL.select(flatTemp.lessThan(0.36), TSL.mix(TSL.vec3(0.78, 0.90, 1), TSL.vec3(0.94, 0.97, 1), flatTemp.div(0.36)),
          TSL.select(flatTemp.lessThan(0.76), TSL.mix(TSL.vec3(1, 0.64, 0.30), TSL.vec3(1, 0.50, 0.20), flatTemp.sub(0.36).div(0.40)),
            TSL.select(flatTemp.lessThan(0.90), TSL.vec3(0.98, 0.87, 0.70), TSL.vec3(0.36, 0.64, 0.98)))))
      })
      TSL.If(shop.or(lobby), () => { lamp.assign(TSL.mix(lamp, TSL.vec3(1, 0.68, 0.39), 0.41)) })
      const stock = TSL.float(0.068).add(unit.mul(0.131)).mul(TSL.float(1).sub(uClimate.y.mul(0.92)))
      const bg = TSL.float(0.006).add(uClimate.x.mul(0.019)).add(uClimate.y.mul(0.11))
      const color = lamp.mul(TSL.mix(bg, activity, detail)).mul(TSL.float(0.39).add(variation.mul(0.61))).add(TSL.vec3(0.31, 0.34, 0.36).mul(stock)).toVar()
      const extent = TSL.select(uDetail.greaterThan(1.5), 60.0, TSL.select(uMobileCompact.greaterThan(0.5), 14.0, 27.0))
      const lod = TSL.clamp(TSL.log2(TSL.max(0.012, fwUv.y).mul(127)), 0, 4.9)
      TSL.If(uDetail.greaterThan(0.5).and(range.lessThan(extent)).and(detail.greaterThan(0.06)), () => {
        const kind = TSL.select(shop, 2.0, TSL.select(lobby, 3.0, TSL.select(apartment, 1.0, 0.0)))
        const tile = TSL.vec2(TSL.floor(TSL.fract(unit.mul(19)).mul(4)), kind)
        const ray = TSL.vec3(gaze.x.negate().div(pitch.x.mul(span)), gaze.y.div(pitch.y), gaze.z.div(pitch.y.mul(1.63)))
        const rm = insideRoom(TSL.fract(grid), tile, ray, lamp, stock, activity, lod, fwUv.y)
        color.assign(TSL.mix(color, rm, TSL.float(1).sub(TSL.smoothstep(extent.mul(0.42), extent, range)).mul(TSL.smoothstep(0.06, 0.41, detail))))
      })
      TSL.If(shop.not().and(lobby.not()), () => {
        const blind = TSL.fract(uv).add(TSL.vec2(gaze.x.negate(), gaze.y).mul(0.05).div(TSL.max(0.15, gaze.z)))
        const panel = TSL.smoothstep(0.47, 0.72, variation)
        const screen = TSL.float(1).sub(TSL.smoothstep(0.38, 0.41, blind.y.add(unit.sub(0.6).mul(0.53)))).mul(panel).toVar()
        const rib = TSL.cos(blind.y.mul(105)).mul(TSL.float(1).sub(TSL.smoothstep(0.013, 0.08, fwUv.y)))
        const linen = TSL.vec3(1, 0.93, 0.82).mul(stock).mul(TSL.float(0.71).add(rib.mul(0.15))).toVar()
        const trans = TSL.float(0.47).toVar()
        TSL.If(apartment, () => {
          const closed = TSL.smoothstep(0.41, 0.81, unit)
          const open = TSL.abs(blind.x.sub(0.48).sub(variation.sub(0.5).mul(0.13)))
          const edge = TSL.mix(TSL.float(0.21).add(variation.mul(0.09)), -0.022, closed)
          screen.assign(TSL.max(screen, TSL.smoothstep(edge, edge.add(0.03), open).mul(TSL.smoothstep(0.23, 0.51, unit))))
          const folds = TSL.float(0.77).add(TSL.cos(blind.x.mul(69)).mul(TSL.float(1).sub(TSL.smoothstep(0.022, 0.091, fwUv.x))).mul(0.18))
          const dye = TSL.mix(TSL.vec3(0.34, 0.50, 0.58), TSL.vec3(0.96, 0.89, 0.76), TSL.fract(variation.mul(2.31).add(unit.mul(0.47))))
          trans.assign(folds.mul(TSL.float(0.89).sub(TSL.smoothstep(0, 0.74, TSL.distance(blind, TSL.vec2(TSL.float(0.27).add(variation.mul(0.41)), 0.39))).mul(0.67))))
          linen.assign(dye.mul(folds).mul(stock).mul(TSL.float(0.58).add(TSL.fract(unit.mul(16.31)).mul(1.78))))
        })
        color.assign(TSL.mix(color, linen.add(activity.mul(lamp).mul(trans)), screen.mul(detail)))
      })
      return color
    }, {
      name: 'skRoomLight', type: 'vec3',
      inputs: [
        { name: 'uv', type: 'vec2' }, { name: 'pitch', type: 'vec2' }, { name: 'gaze', type: 'vec3' },
        { name: 'seed', type: 'float' }, { name: 'variation', type: 'float' },
        { name: 'aptF', type: 'float' }, { name: 'lobF', type: 'float' }, { name: 'shpF', type: 'float' },
        { name: 'detail', type: 'float' }, { name: 'range', type: 'float' }, { name: 'fwUv', type: 'vec2' }
      ]
    })
    const sunGlass = tslLocalFn(TSL, ([ext, interior, coating, uv, fw, ray, nv, ndl, seed, pane, litSun, wet]) => {
      const out = TSL.vec3(0).toVar()
      TSL.If(uDetail.lessThan(0.5).or(fw.y.greaterThan(0.29)), () => {
        const ang = TSL.float(1).sub(nv)
        const fr = ang.mul(ang).mul(ang)
        const film = TSL.mix(coating.mul(TSL.float(0.28).add(seed.mul(0.13))), TSL.vec3(0.89), fr)
        out.assign(ext.mul(film).add(TSL.mix(interior, TSL.vec3(TSL.float(0.043).add(ndl.mul(litSun).mul(0.072))), 0.35).mul(TSL.float(0.32).sub(fr.mul(0.25)))))
      }).Else(() => {
        const floorVis = TSL.float(1).sub(TSL.smoothstep(0.06, 0.36, fw.y))
        const paneVis = TSL.float(1).sub(TSL.smoothstep(0.035, 0.22, TSL.max(fw.x, fw.y)))
        const sunlight = ndl.mul(litSun)
        const lvl = TSL.floor(uv.y)
        const story = hash21(TSL.vec2(lvl.add(13.7), seed.mul(53.1).add(7.3))).sub(0.5)
        const zone = hash21(TSL.vec2(TSL.floor(lvl.mul(0.25)).add(3.1), seed.mul(29.7).add(19.3))).sub(0.5)
        const shift = TSL.mix(story, zone, 0.45).mul(floorVis)
        const choice = pane.sub(0.5).mul(paneVis)
        const tilt = story.mul(0.045).mul(floorVis).add(choice.mul(0.065))
        const cosine = TSL.clamp(nv.add(tilt), 0.03, 1.0)
        const rough = TSL.clamp(TSL.mix(0.042, 0.125, TSL.fract(seed.mul(7.31))).add(shift.mul(0.055)).add(choice.mul(0.045)).mul(TSL.float(1).sub(wet.mul(0.58))), 0.018, 0.22)
        const x = TSL.float(1).sub(cosine), x3 = x.mul(x).mul(x)
        const outer = TSL.mix(TSL.mix(0.045, 0.024, wet), TSL.float(0.95).sub(rough.mul(0.85)), TSL.mix(x3.mul(x).mul(x), x3, 0.22))
        const lum = TSL.dot(coating, TSL.vec3(0.2126, 0.7152, 0.0722))
        const tint = TSL.clamp(coating.div(TSL.max(lum, 0.25)), TSL.vec3(0.57), TSL.vec3(1.37))
        const tier = TSL.clamp(lum.sub(0.5).mul(0.65).add(seed.mul(0.55)), 0, 1)
        const factor = TSL.mix(TSL.mix(0.162, 0.311, tier), 0.70, x3.mul(0.65))
        const film = TSL.mix(TSL.vec3(1), TSL.vec3(0.91, 1.015, 1.07), cosine.mul(x).mul(2.6))
        const inner = TSL.min(tint.mul(film).mul(factor).mul(TSL.float(1).add(shift.mul(0.083)).add(choice.mul(0.093))), TSL.vec3(0.75))
        const total = outer.add(TSL.float(1).sub(outer).mul(TSL.float(1).sub(outer)).mul(inner).div(TSL.vec3(1).sub(inner.mul(outer))))
        const horizon = TSL.float(1).div(TSL.float(1).add(ray.y.mul(ray.y).mul(7)))
        const reflected = ext.mul(total).mul(TSL.float(1).add(tilt.mul(TSL.float(1.1).add(horizon.mul(1.9))))).mul(TSL.float(1).sub(rough.mul(0.38)))
        const drop = TSL.clamp(TSL.mix(0.23, 0.53, TSL.fract(seed.mul(3.71))).add(sunlight.mul(0.14)).add(shift.mul(0.38)).add(choice.mul(0.72)), 0, 0.87)
        const aa = TSL.max(fw.y.mul(1.35), 0.021)
        const lowered = TSL.mix(drop, TSL.float(1).sub(TSL.smoothstep(drop.sub(aa), drop.add(aa), TSL.fract(uv.y))), floorVis)
        const slat = TSL.abs(TSL.fract(uv.y.mul(9)).mul(2).sub(1)).sub(0.5).mul(0.42).mul(TSL.float(1).sub(TSL.smoothstep(0.004, 0.031, fw.y)))
        const rm = TSL.mix(TSL.vec3(TSL.float(0.026).add(litSun.mul(0.015))), interior, TSL.mix(0.21, 1.0, paneVis))
        const blind = TSL.vec3(0.025, 0.028, 0.032).add(TSL.vec3(0.137, 0.123, 0.097).mul(sunlight)).add(rm.mul(0.22)).mul(TSL.float(1).add(slat)).mul(TSL.float(1).add(zone.mul(0.21).mul(floorVis)))
        const trans = TSL.mix(TSL.vec3(0.92, 1, 0.96), tint, 0.25).mul(TSL.mix(0.47, 0.32, tier).mul(TSL.float(0.76).add(cosine.mul(0.24))))
        out.assign(reflected.add(TSL.mix(rm, blind, lowered).mul(TSL.vec3(1).sub(total)).mul(trans)))
      })
      return out
    }, {
      name: 'skSunGlass', type: 'vec3',
      inputs: [
        { name: 'ext', type: 'vec3' }, { name: 'interior', type: 'vec3' }, { name: 'coating', type: 'vec3' },
        { name: 'uv', type: 'vec2' }, { name: 'fw', type: 'vec2' }, { name: 'ray', type: 'vec3' },
        { name: 'nv', type: 'float' }, { name: 'ndl', type: 'float' }, { name: 'seed', type: 'float' },
        { name: 'pane', type: 'float' }, { name: 'litSun', type: 'float' }, { name: 'wet', type: 'float' }
      ]
    })
    const sunFins = tslLocalFn(TSL, ([glass, metal, uv, fw, modules, flank, seed, shadow, visibility]) => {
      const fam = TSL.fract(seed.mul(4.83))
      const cnt = TSL.select(fam.lessThan(0.33), 1.0, TSL.select(fam.lessThan(0.67), 2.0, 3.0))
      const side = TSL.select(flank.lessThan(0), -1.0, 1.0), inc = TSL.abs(flank)
      const halfFin = TSL.select(fam.lessThan(0.33), 0.012, TSL.select(fam.lessThan(0.67), 0.051, 0.029))
      const shade = TSL.float(0.11).add(cnt.mul(0.075)).mul(inc).div(cnt)
      const spand = TSL.select(fam.lessThan(0.33), 0.24, TSL.select(fam.lessThan(0.67), 0.05, 0.135))
      const x = side.negate().mul(uv.x).div(cnt)
      const phase = TSL.vec4(x.add(halfFin), x, x.sub(halfFin), uv.y.add(spand.mul(0.5)))
      const width = TSL.vec4(halfFin, halfFin, shade, spand)
      const stepSz = TSL.vec4(fw.x.div(cnt), fw.x.div(cnt), fw.x.div(cnt), fw.y)
      const a = phase.sub(stepSz), b = phase.add(stepSz)
      const area = TSL.floor(b).sub(TSL.floor(a)).mul(width).add(TSL.min(TSL.fract(b), width)).sub(TSL.min(TSL.fract(a), width))
      const cov = TSL.mix(TSL.clamp(area.div(stepSz.mul(2)), TSL.vec4(0), TSL.vec4(1)), width, TSL.smoothstep(0.25, 0.5, stepSz))
      const shine = TSL.float(0.61).add(TSL.fract(seed.mul(3.73)).mul(0.39))
      const alloy = TSL.select(fam.lessThan(0.33), TSL.vec3(0.37, 0.41, 0.445), TSL.select(fam.lessThan(0.67), TSL.vec3(0.418, 0.391, 0.34), TSL.vec3(0.178, 0.198, 0.216)))
      const anodised = TSL.mix(metal, alloy.mul(TSL.float(0.21).add(visibility.mul(shadow).mul(0.72))), 0.45).mul(shine)
      const power = TSL.smoothstep(0.02, 0.32, visibility).mul(shadow)
      const spCol = TSL.select(fam.lessThan(0.33), glass.mul(0.32).add(anodised.mul(0.27)), glass.mul(0.62).add(anodised.mul(0.09)))
      const res0 = TSL.mix(glass, spCol, cov.w)
      const shArea = TSL.max(0, TSL.min(cov.z, TSL.float(1).sub(cov.x).sub(cov.y)))
      const res1 = res0.mul(TSL.float(1).sub(shArea.mul(power).mul(0.38)))
      const res2 = TSL.mix(res1, anodised.mul(TSL.float(1).add(inc.mul(power).mul(0.47))), cov.x)
      const res3 = TSL.mix(res2, anodised.mul(0.66), cov.y)
      const trim = TSL.smoothstep(0.37, 0.84, uv.y).mul(TSL.smoothstep(0.21, 0.64, modules.y.sub(uv.y)))
      return TSL.mix(glass, res3, trim)
    }, {
      name: 'skSunFins', type: 'vec3',
      inputs: [
        { name: 'glass', type: 'vec3' }, { name: 'metal', type: 'vec3' }, { name: 'uv', type: 'vec2' },
        { name: 'fw', type: 'vec2' }, { name: 'modules', type: 'vec2' }, { name: 'flank', type: 'float' },
        { name: 'seed', type: 'float' }, { name: 'shadow', type: 'float' }, { name: 'visibility', type: 'float' }
      ]
    })
    const nfSkyline = tslLocalFn(TSL, ([ray, height, seed]) => {
      const above = TSL.smoothstep(-0.19, 0.32, ray.y)
      const warm = TSL.smoothstep(-0.71, 0.63, ray.x.mul(0.69).sub(ray.z.mul(0.74)).add(seed.sub(0.5).mul(0.35)))
      const lower = TSL.mix(TSL.vec3(0.009, 0.035, 0.061), TSL.vec3(0.037, 0.022, 0.021), warm)
      const upper = TSL.mix(TSL.vec3(0.011, 0.035, 0.069), TSL.vec3(0.042, 0.062, 0.084), warm)
      const hor = TSL.max(0, TSL.float(1).sub(TSL.abs(ray.y.add(0.041)).mul(4.71)))
      const haze = TSL.mix(TSL.vec3(0.008, 0.021, 0.044), TSL.vec3(0.044, 0.021, 0.022), warm)
      return TSL.mix(lower, upper, above).mul(TSL.float(0.17).add(TSL.smoothstep(-0.9, 29, height).mul(0.32))).add(haze.mul(hor).mul(hor).mul(0.59))
    }, {
      name: 'skNfSkyline', type: 'vec3',
      inputs: [{ name: 'ray', type: 'vec3' }, { name: 'height', type: 'float' }, { name: 'seed', type: 'float' }]
    })
    const nearStructure = tslLocalFn(TSL, ([light, detail, seed, fwWallXY, fwPointXZ, eye, ray, range, wallV, finV, faceV, ptV, distV]) => {
      const style = finV.x
      const ext = TSL.max(TSL.vec2(0.001), wallV.zw)
      const st = wallV.xy.div(ext)
      const d = TSL.min(st, TSL.vec2(1).sub(st)).mul(ext)
      const px = TSL.max(TSL.vec2(0.0001), fwWallXY)
      const lip = TSL.smoothstep(0.002, px.y.add(0.011), TSL.min(d.x, d.y))
      const pale = TSL.mix(TSL.vec3(0.185, 0.235, 0.275), TSL.vec3(0.49, 0.405, 0.31), seed)
      const tint = pale.toVar()
      const shine = TSL.float(0).toVar()
      const out = TSL.vec3(0).toVar()
      const early = TSL.float(0).toVar()
      TSL.If(style.lessThan(13.5), () => {
        TSL.If(style.greaterThan(11.5), () => {
          tint.assign(TSL.select(style.lessThan(12.5), TSL.vec3(0.197, 0.242, 0.257), TSL.vec3(0.063, 0.083, 0.103)).mul(TSL.float(0.73).add(seed.mul(0.62))))
          shine.assign(0.19)
        }).Else(() => {
          const joint = TSL.abs(TSL.fract(wallV.xy.mul(2.4)).sub(0.5))
          tint.mulAssign(TSL.float(1).sub(TSL.smoothstep(0.44, 0.49, TSL.max(joint.x, joint.y)).mul(detail).mul(0.28)))
        })
      }).ElseIf(style.lessThan(14.5), () => {
        const slat = TSL.float(0.5).add(TSL.cos(wallV.y.mul(94)).mul(0.5))
        const filtY = TSL.float(1).sub(TSL.smoothstep(0.018, 0.075, px.y))
        tint.assign(TSL.vec3(0.19, 0.23, 0.255).mul(TSL.float(0.43).add(TSL.mix(0.5, slat, filtY).mul(0.67))).add(TSL.float(1).sub(lip).mul(0.092)))
      }).ElseIf(style.lessThan(15.5).or(style.greaterThan(20.5).and(style.lessThan(21.5))), () => {
        const domestic = style.greaterThan(20.5)
        const key = TSL.select(domestic, panelKey(seed, ptV.y, wallV), TSL.vec3(0.5))
        const q = st.sub(0.5).mul(ext).div(TSL.min(ext.x, ext.y)).toVar()
        TSL.If(domestic, () => { q.x.addAssign(0.116) })
        const r = TSL.length(q)
        const ring = TSL.smoothstep(0.342, 0.383, r)
        const frame = TSL.smoothstep(0.395, 0.44, r)
        const guard = TSL.float(0.5).add(TSL.cos(r.mul(167)).mul(0.5))
        const blades = TSL.float(0.5).add(TSL.cos(TSL.atan(q.y, q.x).mul(9).add(r.mul(5))).mul(0.5))
        const grille = TSL.float(1).sub(TSL.smoothstep(0.052, 0.19, TSL.length(px.div(TSL.min(ext.x, ext.y)))))
        const interior = TSL.vec3(0.073, 0.089, 0.094).mul(TSL.float(0.64).add(grille.mul(blades.mul(1.22).add(guard.mul(0.89))))).add(TSL.float(1).sub(TSL.smoothstep(0.068, 0.09, r)).mul(0.16))
        tint.assign(TSL.mix(TSL.mix(interior, TSL.vec3(0.48), ring), pale.mul(0.58), frame))
        TSL.If(domestic, () => {
          const enamel = TSL.mix(TSL.vec3(0.31, 0.29, 0.24), TSL.vec3(0.63, 0.67, 0.64), key.y).toVar()
          const divider = profileFn(st.x.sub(0.796), TSL.float(0.009), px.x.div(ext.x))
          const slot = profileFn(st.x.sub(0.89), TSL.float(0.066), px.x.div(ext.x))
          const vents = slot.mul(profileFn(TSL.fract(st.y.mul(6)).sub(0.5).div(6), TSL.float(0.036), px.y.div(ext.y)))
          const rust = TSL.float(1).sub(TSL.smoothstep(0, 0.31, TSL.float(1).sub(st.y))).mul(key.x)
          enamel.mulAssign(TSL.vec3(1).sub(divider.mul(0.59)).sub(vents.mul(0.4)).sub(TSL.vec3(0.19, 0.35, 0.44).mul(rust)))
          const slat = TSL.float(0.34).add(TSL.mix(0.5, TSL.float(0.5).add(TSL.cos(st.y.mul(47)).mul(0.5)), grille).mul(0.5))
          const cover = TSL.mix(tint, enamel.mul(slat), TSL.smoothstep(0.51, 0.8, key.x).mul(0.68).mul(TSL.float(1).sub(ring)))
          out.assign(TSL.mix(cover, enamel, frame).mul(light).mul(TSL.float(0.76).add(lip.mul(0.24))))
          early.assign(1)
        })
      }).ElseIf(style.lessThan(16.5), () => {
        const fr = TSL.pow(TSL.float(1).sub(TSL.clamp(TSL.dot(eye, faceV), 0, 1)), 4.0)
        const gl = reflectedSky(ray, range, ptV, faceV, finV.y, distV).mul(TSL.float(0.16).add(fr.mul(0.37))).mul(TSL.mix(TSL.vec3(0.69, 0.78, 0.87), TSL.vec3(0.92, 0.88, 0.81), seed)).add(TSL.vec3(0.006, 0.012, 0.018)).toVar()
        TSL.If(ext.y.greaterThan(0.25).and(ext.y.lessThan(0.46)), () => {
          out.assign(enclosedBay(gl.mul(TSL.vec3(0.61).add(light.mul(0.46))), light, st, ext, px, seed, wallV, ptV.y))
        }).ElseIf(ext.y.lessThan(0.24).and(ext.x.greaterThan(0.4)), () => {
          const key = panelKey(seed, ptV.y, wallV)
          const cnt = TSL.max(2, TSL.floor(ext.x.div(0.32).add(0.5)))
          const bar = profileFn(TSL.fract(st.x.mul(cnt).add(0.5)).sub(0.5).mul(ext.x.div(cnt)), TSL.float(0.006), px.x)
          const sill = profileFn(d.y, TSL.float(0.013), px.y)
          gl.mulAssign(TSL.mix(TSL.vec3(0.57, 0.81, 0.81), TSL.vec3(0.96, 0.81, 0.67), key.y))
          gl.addAssign(light.mul(TSL.vec3(0.11, 0.131, 0.129)).mul(TSL.float(0.33).add(key.x.mul(0.67))).mul(TSL.float(1).sub(st.y)))
          out.assign(TSL.mix(gl, light.mul(TSL.vec3(0.29, 0.319, 0.31)), TSL.max(bar, sill)))
        }).Else(() => {
          const rib = TSL.smoothstep(0.415, 0.49, TSL.abs(TSL.fract(wallV.x.mul(2.8)).sub(0.5)))
          const mullion = rib.mul(TSL.float(1).sub(TSL.smoothstep(0.09, 0.32, px.x)))
          out.assign(TSL.mix(gl.mul(TSL.vec3(0.61).add(light.mul(0.46))), light.mul(pale), mullion.mul(0.61)))
        })
        early.assign(1)
      }).ElseIf(style.lessThan(17.5), () => {
        out.assign(TSL.vec3(1, 0.62, 0.29).mul(TSL.float(0.18).add(uClimate.y.mul(0.93))).add(light.mul(0.1)))
        early.assign(1)
      }).ElseIf(style.lessThan(18.5), () => {
        out.assign(TSL.vec3(0.149, 0.165, 0.172).mul(light).mul(TSL.float(0.86).sub(TSL.smoothstep(0, 0.091, TSL.min(d.x, d.y)).mul(0.46))))
        early.assign(1)
      }).ElseIf(style.lessThan(19.5), () => {
        tint.assign(TSL.mix(TSL.vec3(0.027, 0.074, 0.033), TSL.vec3(0.157, 0.233, 0.064), seed))
      }).ElseIf(style.lessThan(20.5), () => {
        tint.assign(TSL.vec3(0.041, 0.056, 0.063))
      }).ElseIf(style.lessThan(22.5), () => {
        tint.assign(TSL.vec3(0.365, 0.421, 0.435)); shine.assign(0.22)
      }).ElseIf(style.lessThan(23.5), () => {
        const modP = TSL.abs(TSL.fract(wallV.xy.mul(TSL.vec2(8, 5))).sub(0.5))
        tint.assign(TSL.mix(TSL.vec3(0.02, 0.05, 0.105), TSL.vec3(0.39, 0.46, 0.52), TSL.smoothstep(0.43, 0.49, TSL.max(modP.x, modP.y)).mul(detail).mul(0.46)))
        shine.assign(0.36)
      }).ElseIf(style.lessThan(24.5), () => {
        const corr = TSL.float(0.5).add(TSL.cos(wallV.y.mul(185)).mul(0.5))
        tint.assign(TSL.mix(TSL.vec3(0.106, 0.183, 0.177), TSL.vec3(0.37, 0.335, 0.264), seed).mul(TSL.float(0.77).add(corr.mul(0.35))))
        shine.assign(0.42)
      }).ElseIf(style.greaterThan(25.5), () => {
        out.assign(roofSurface(light, seed, ptV.xz, fwPointXZ, ptV).mul(TSL.float(1).sub(TSL.smoothstep(0, 0.155, TSL.min(d.x, d.y)).mul(0.71))))
        early.assign(1)
      }).Else(() => {
        tint.assign(TSL.vec3(0.314, 0.169, 0.076)); shine.assign(0.33)
      })
      TSL.If(early.lessThan(0.5), () => {
        const grain = hash21(TSL.floor(wallV.xy.add(ptV.xz.mul(0.213)).mul(91)))
        const relief = TSL.float(1).sub(TSL.smoothstep(0.008, 0.036, TSL.length(px)))
        const stain = hash21(TSL.vec2(TSL.floor(wallV.x.add(seed.mul(17)).mul(17)), TSL.floor(wallV.y.add(ptV.y).mul(0.78))))
        const streak = TSL.smoothstep(0.44, 0.96, stain).mul(TSL.float(1).sub(TSL.smoothstep(0.008, 0.058, px.x)))
        tint.mulAssign(TSL.float(0.985).add(grain.sub(0.5).mul(0.26).mul(relief)).sub(streak.mul(TSL.float(0.056).add(TSL.float(1).sub(TSL.smoothstep(0, 0.24, d.y)).mul(0.21)))))
        const ao = TSL.float(0.55).add(TSL.smoothstep(0, 0.137, d.y).mul(0.45))
        const glint = TSL.max(0, TSL.dot(ray, uSun))
        const spec = shine.mul(TSL.pow(glint, 32)).mul(TSL.float(1).sub(uClimate.x)).mul(TSL.float(1).sub(uClimate.y))
        out.assign(tint.mul(light).mul(ao).mul(TSL.float(0.65).add(lip.mul(0.35))).add(spec))
      })
      return out
    }, {
      name: 'skNearStruct', type: 'vec3',
      inputs: [
        { name: 'light', type: 'vec3' }, { name: 'detail', type: 'float' }, { name: 'seed', type: 'float' },
        { name: 'fwWallXY', type: 'vec2' }, { name: 'fwPointXZ', type: 'vec2' },
        { name: 'eye', type: 'vec3' }, { name: 'ray', type: 'vec3' }, { name: 'range', type: 'float' },
        { name: 'wallV', type: 'vec4' }, { name: 'finV', type: 'vec3' }, { name: 'faceV', type: 'vec3' },
        { name: 'ptV', type: 'vec3' }, { name: 'distV', type: 'float' }
      ]
    })
    const equipmentFn = tslLocalFn(TSL, ([light, detail, seed, k, wallY]) => {
      const grooves = lineFn(TSL.abs(TSL.fract(wallY.mul(8)).sub(0.5)), TSL.float(0.18), TSL.float(0.1)).mul(detail)
      const alloy = TSL.mix(TSL.vec3(0.23, 0.265, 0.29), TSL.vec3(0.43, 0.41, 0.36), seed)
      const beacon = TSL.float(1).sub(TSL.smoothstep(0.055, 0.13, wallY))
      const trim = TSL.select(seed.greaterThan(0.59), TSL.vec3(0.23, 0.44, 0.86), TSL.vec3(0.91, 0.45, 0.12))
      return TSL.select(k.greaterThan(9.5), alloy.mul(light).mul(0.42).add(TSL.vec3(1.65, 0.035, 0.018).mul(beacon).mul(TSL.float(0.17).add(uClimate.y))),
        TSL.select(k.greaterThan(8.5), alloy.mul(light).mul(1.42),
          TSL.select(k.greaterThan(7.5), alloy.mul(light).add(trim.mul(TSL.smoothstep(0.38, 1.0, uClimate.y)).mul(0.15)),
            alloy.mul(light).mul(TSL.float(0.46).add(grooves.mul(0.37))))))
    }, {
      name: 'skEquip', type: 'vec3',
      inputs: [
        { name: 'light', type: 'vec3' }, { name: 'detail', type: 'float' }, { name: 'seed', type: 'float' },
        { name: 'k', type: 'float' }, { name: 'wallY', type: 'float' }
      ]
    })
    const roofFn = tslLocalFn(TSL, ([light, seed, fwPointXZ, fwWallXY, finX, wallXY, ptV]) => {
      const out = TSL.vec3(0).toVar()
      TSL.If(finX.lessThanEqual(5.5), () => {
        out.assign(roofSurface(light, seed, ptV.xz, fwPointXZ, ptV))
      }).Else(() => {
        const q = wallXY.sub(0.5)
        const edge = TSL.max(TSL.abs(q.x), TSL.abs(q.y))
        const c = TSL.vec3(0.34, 0.39, 0.45).mul(TSL.float(0.7).add(seed.mul(0.45))).mul(TSL.float(0.68).add(TSL.smoothstep(0.36, 0.41, edge).mul(0.32))).toVar()
        TSL.If(finX.lessThan(6.5), () => {
          const r = TSL.length(q)
          const spokes = TSL.cos(TSL.atan(q.y, q.x).mul(15))
          const coil = TSL.smoothstep(0.27, 0.31, r).mul(TSL.float(1).sub(TSL.smoothstep(0.33, 0.36, r)))
          c.mulAssign(TSL.float(0.82).sub(TSL.smoothstep(0.10, 0.15, r).mul(TSL.float(1).sub(TSL.smoothstep(0.27, 0.33, r))).mul(0.65)))
          c.addAssign(TSL.vec3(0.28).mul(coil).add(spokes.mul(0.045).mul(TSL.float(1).sub(TSL.smoothstep(0.3, 1.0, TSL.length(fwWallXY))))))
        })
        out.assign(TSL.max(c, TSL.vec3(0.01)).mul(light))
      })
      return out
    }, {
      name: 'skRoofFn', type: 'vec3',
      inputs: [
        { name: 'light', type: 'vec3' }, { name: 'seed', type: 'float' }, { name: 'fwPointXZ', type: 'vec2' },
        { name: 'fwWallXY', type: 'vec2' }, { name: 'finX', type: 'float' }, { name: 'wallXY', type: 'vec2' },
        { name: 'ptV', type: 'vec3' }
      ]
    })
    const outerRoof = tslLocalFn(TSL, ([original, light, range, outskirtsPre, ptXZ]) => {
      const oUV = ptXZ.sub(uOutskirtsArea.xy).div(TSL.max(uOutskirtsArea.zw, TSL.vec2(0.001)))
      const rim = TSL.min(oUV, TSL.vec2(1).sub(oUV))
      const cov = TSL.smoothstep(0, 0.012, TSL.min(rim.x, rim.y))
      const albedo = TSL.clamp(outskirtsPre.rgb.mul(TSL.vec3(1.27, 1.23, 1.24)), TSL.vec3(0.023), TSL.vec3(0.61))
      const strength = TSL.mix(0.14, 0.86, TSL.smoothstep(74, 236, range))
      return TSL.select(uOutskirtsArea.z.greaterThan(0).and(cov.greaterThan(0)), TSL.mix(original, albedo.mul(light), strength.mul(cov).mul(outskirtsPre.a)), original)
    }, {
      name: 'skOuterRoof', type: 'vec3',
      inputs: [
        { name: 'original', type: 'vec3' }, { name: 'light', type: 'vec3' }, { name: 'range', type: 'float' },
        { name: 'outskirtsPre', type: 'vec4' }, { name: 'ptXZ', type: 'vec2' }
      ]
    })
    const nfTenants = tslLocalFn(TSL, ([uv, fw, seed, clockTime, hotel, variation]) => {
      const zone = TSL.mix(TSL.vec2(12, 4), TSL.vec2(7, 3), hotel)
      const cov = TSL.clamp(TSL.vec2(1).sub(fw.div(zone).mul(1.42)), 0, 1)
      const wz = cov.x.mul(cov.y)
      const hz = hash21(TSL.floor(uv.div(zone)).add(TSL.vec2(seed.mul(37.3), hotel.mul(11.7))))
      const occ = TSL.mix(1.0, TSL.float(0.59).add(hz.mul(0.82)), wz)
      const tint = TSL.clamp(TSL.mix(0.28, 0.79, hotel).add(TSL.fract(seed.mul(31.3)).sub(0.5).mul(0.51)).add(TSL.fract(hz.mul(7.13)).sub(0.5).mul(0.53).mul(wz)), 0, 1)
      const cool = TSL.vec3(0.49, 0.79, 1.23), warm = TSL.vec3(1.36, 0.57, 0.17)
      const mean = TSL.mix(0.105, 0.088, hotel)
      const resY = TSL.float(1).sub(TSL.smoothstep(0.11, 0.67, fw.y))
      const floorID = TSL.floor(uv.y), fy = TSL.fract(uv.y)
      const fH = hash21(TSL.vec2(floorID, seed.mul(71.3).add(hotel.mul(19.1))))
      const pwr = occ.mul(TSL.mix(1.0, TSL.select(fH.lessThan(0.21), 0.071, TSL.float(0.54).add(fH.mul(0.87))), resY))
      const suiteW = TSL.mix(4.0, 1.0, hotel)
      const suites = TSL.clamp(TSL.float(1).sub(fw.x.mul(1.54).div(suiteW)), 0, 1).mul(resY)
      const glass = nfLine(fy.sub(0.46), TSL.float(0.38), fw.y.mul(1.84))
      const grad = TSL.mix(1.0, glass.mul(TSL.float(1.81).sub(fy.mul(1.23))), TSL.float(1).sub(TSL.smoothstep(0.12, 0.46, fw.y)))
      const id = TSL.vec2(TSL.floor(uv.x.add(TSL.floor(TSL.fract(fH.mul(17.3)).mul(suiteW))).div(suiteW)), floorID)
      const hr = hash21(id.add(TSL.vec2(seed.mul(53.7), hotel.mul(29.3))))
      const blind = hash21(id.add(TSL.vec2(seed.mul(91.1).add(17.3), 41.7)))
      const drop = TSL.float(0.08).add(TSL.max(0, blind.sub(0.32)).mul(0.74 / 0.68))
      const band = TSL.smoothstep(drop.sub(fw.y), drop.add(fw.y), fy)
      const prof = TSL.mix(TSL.float(1).sub(drop.mul(0.70)), grad.mul(TSL.mix(TSL.mix(0.23, 0.14, hotel), 1.0, band)), TSL.float(1).sub(TSL.smoothstep(0.07, 0.42, fw.y)))
      const troffer = nfLine(fy.sub(0.207), TSL.float(0.044), fw.y.mul(1.84)).mul(TSL.smoothstep(0.05, 0.35, band))
      const emit = TSL.float(0.35).add(TSL.fract(hr.mul(11.37)).mul(0.32)).mul(prof).add(troffer.mul(0.5))
      const lit = pwr.mul(0.377), pas = pwr.mul(0.48)
      const a = TSL.select(hr.lessThan(lit), emit, TSL.select(hr.lessThan(pas), grad.mul(0.115), 0.003))
      const openNext = TSL.fract(hr.add(0.5))
      const b = TSL.select(openNext.lessThan(lit), emit, TSL.select(openNext.lessThan(pas), grad.mul(0.115), 0.003))
      const trig = TSL.abs(TSL.fract(clockTime.div(234).add(blind.mul(47.19))).sub(0.5))
      const lights = TSL.mix(a, b, TSL.select(TSL.fract(blind.mul(13.73)).lessThan(0.16), TSL.smoothstep(0.22, 0.262, trig), 0))
        .mul(TSL.mix(1.0, TSL.float(0.71).add(variation.mul(0.58)), TSL.float(1).sub(TSL.smoothstep(0.11, 0.67, fw.x)).mul(resY)))
      return TSL.mix(cool, warm, TSL.clamp(tint.add(TSL.fract(hr.mul(31.17)).sub(0.5).mul(TSL.mix(0.81, 0.46, hotel)).mul(suites)), 0, 1))
        .mul(TSL.mix(pwr.mul(mean).mul(grad), lights, suites))
    }, {
      name: 'skNfTenants', type: 'vec3',
      inputs: [
        { name: 'uv', type: 'vec2' }, { name: 'fw', type: 'vec2' }, { name: 'seed', type: 'float' },
        { name: 'clockTime', type: 'float' }, { name: 'hotel', type: 'float' }, { name: 'variation', type: 'float' }
      ]
    })

    const evalSkyline = tslLocalFn(TSL, ([wallV, finV, faceV, ptV, distV, fwWallXY, fwPointXZ, fwStSheets, fwSigUvY, footPre, fwLobby, frontF]) => {
      const range = TSL.distance(TSL.cameraPosition, ptV)
      const diffuse = TSL.max(0.0, TSL.dot(faceV, uSun))
      const vis = TSL.smoothstep(-1, 0.6, ptV.y.sub(finV.z))
      const night = blueHour()
      const day = TSL.float(1).sub(uClimate.y.mul(0.76))
      const sunny = directLight(vis, range, ptV, faceV).mul(TSL.float(1).sub(uClimate.x.mul(0.89))).mul(TSL.float(1).sub(night))
      const skyReach = TSL.float(0.42).add(TSL.smoothstep(-1, 25, ptV.y).mul(0.58)).mul(skyVisibility(range, ptV, faceV))
      const amb = TSL.mix(TSL.vec3(0.203, 0.285, 0.375), TSL.vec3(0.215, 0.301, 0.361), uClimate.x).add(TSL.vec3(0.054, 0.064, 0.073).mul(night))
      const key = TSL.mix(TSL.vec3(1.48, 1.198, 0.83), TSL.vec3(2.36, 1.09, 0.53), uClimate.y)
      const light = amb.mul(skyReach).add(key.mul(diffuse).mul(sunny)).mul(day)
        .mul(TSL.mix(TSL.vec3(1), TSL.vec3(0.42, 0.61, 1.14), night))
        .add(TSL.vec3(0.38, 0.5, 0.83).mul(uClimate.z)).toVar()
      const nUV = ptV.xz.sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
      const nIn = TSL.step(0, uNeonArea.z.sub(0.01)).mul(TSL.step(TSL.max(TSL.abs(nUV.x.sub(0.5)), TSL.abs(nUV.y.sub(0.5))), 0.5)).mul(TSL.float(1).sub(TSL.step(7.0, ptV.y))).mul(TSL.float(1).sub(TSL.step(190.0, range)))
      const glow = uNeon.sample(nUV).level(0).rgb.mul(nIn).mul(TSL.mix(0.063, 0.40, uClimate.y)).mul(TSL.float(1).sub(TSL.smoothstep(1.45, 7, ptV.y))).mul(TSL.float(1).sub(TSL.smoothstep(115, 190, range)))
      light.addAssign(glow)
      const style = finV.x, seed = finV.y
      const out = TSL.vec3(0).toVar()
      const eyePre = TSL.normalize(TSL.cameraPosition.sub(ptV))
      const rayPre = TSL.reflect(eyePre.negate(), faceV)
      const fwWallX = fwWallXY.x
      const fwWallY = fwWallXY.y
      const pSt = ptV.xz.sub(TSL.vec2(635.88, -691.64)).div(TSL.vec2(22.88, 28))
      const stUnit = TSL.atan(pSt.y, pSt.x).mul(RECIPROCAL_PI2)
      const stSheets = TSL.vec2(stUnit.mul(76).add(ptV.y.mul(0.68)), stUnit.mul(76).sub(ptV.y.mul(0.68)))
      const sigW = TSL.max(0.01, TSL.min(wallV.z.mul(0.74), 4.25))
      const sigUvY = TSL.float(1.0).sub(wallV.y.div(sigW.mul(0.135)))
      const cellPre = TSL.select(style.lessThan(1.5), TSL.vec2(TSL.float(0.28).add(seed.mul(0.19)), 0.78), TSL.select(style.greaterThan(1.5).and(style.lessThan(2.5)), TSL.vec2(TSL.float(0.62).add(seed.mul(0.24)), 0.61), TSL.select(style.greaterThan(4.5), TSL.vec2(1.36, 1.0), TSL.vec2(TSL.float(0.53).add(seed.mul(0.21)), 0.71))))
      const modPre = TSL.max(TSL.vec2(1), TSL.floor(wallV.zw.div(cellPre).add(0.5)))
      const pitchPre = wallV.zw.div(modPre)
      const uvPre = wallV.xy.div(pitchPre)
      const lobbyPitchX = wallV.z.div(TSL.max(1, TSL.floor(wallV.z.div(1.24).add(0.5))))
      const lobbyUV = TSL.vec2(wallV.x.div(lobbyPitchX), TSL.float(1.04).sub(ptV.y).div(1.02))
      const outskirtsPre = uOutskirts.sample(TSL.vec2(
        ptV.xz.x.sub(uOutskirtsArea.x).div(TSL.max(uOutskirtsArea.z, 0.001)),
        TSL.float(1).sub(ptV.xz.y.sub(uOutskirtsArea.y).div(TSL.max(uOutskirtsArea.w, 0.001)))
      )).level(0).toVar()
      TSL.If(frontF.lessThan(0.5), () => {
        const floorF = TSL.fract(ptV.y.div(0.88))
        const slab = TSL.float(1).sub(TSL.smoothstep(0, 0.11, TSL.abs(floorF.sub(0.5))))
        const bay = TSL.float(1).sub(TSL.smoothstep(0, 0.09, TSL.abs(TSL.fract(ptV.x.add(ptV.z).mul(0.52)).sub(0.5))))
        const grime = hash21(TSL.floor(TSL.vec2(ptV.x.add(ptV.z), ptV.y).mul(3.5)))
        const soot = hash21(TSL.floor(TSL.vec2(ptV.x.mul(1.3).sub(ptV.z), ptV.y.mul(1.7)).mul(1.4)))
        const frame = TSL.max(slab, bay.mul(0.78))
        const nightFade = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, uClimate.y).mul(0.68))
        const cavity = TSL.vec3(0.018, 0.020, 0.024).mul(TSL.float(0.75).add(soot.mul(0.45)))
        const concrete = TSL.vec3(0.048, 0.045, 0.042).mul(TSL.float(0.68).add(grime.mul(0.52)))
        out.assign(TSL.mix(cavity, concrete, frame).mul(nightFade))
      }).ElseIf(style.greaterThan(26.5), () => {
        TSL.If(style.greaterThan(27.5), () => {
          out.assign(outerRoof(light.mul(TSL.vec3(0.49, 0.5, 0.52)), light, range, outskirtsPre, ptV.xz))
        }).Else(() => {
          const rim = TSL.float(1).sub(TSL.clamp(TSL.dot(eyePre, faceV), 0, 1))
          const glint = TSL.max(0, TSL.dot(rayPre, uSun))
          const det = TSL.float(1).sub(TSL.smoothstep(0.45, 1.0, TSL.max(fwStSheets.x, fwStSheets.y)))
          const g = TSL.fract(stSheets), gap = TSL.min(g, TSL.vec2(1).sub(g))
          const seam = TSL.float(1).sub(TSL.smoothstep(0.012, fwStSheets.x.mul(0.36).add(0.03), TSL.min(gap.x, gap.y)))
          const pan = hash21(TSL.floor(stSheets))
          const lip = TSL.max(0, faceV.y)
          const hue = TSL.float(0.5).add(TSL.cos(stUnit.mul(18.85).add(ptV.y.mul(0.78))).mul(0.5))
          const prism = TSL.mix(TSL.vec3(0.094, 0.212, 0.344), TSL.vec3(0.345, 0.143, 0.214), hue.mul(0.62).add(rim.mul(0.38)))
          const event = TSL.mix(TSL.vec3(0.02, 0.048, 0.26), TSL.vec3(0.34, 0.059, 0.145), hue)
          const dusk = TSL.smoothstep(0.38, 0.99, uClimate.y)
          const body = TSL.mix(prism.mul(light).add(TSL.mix(TSL.vec3(0.028, 0.046, 0.087), TSL.vec3(0.18, 0.2, 0.24), lip)), event.mul(TSL.float(0.44).add(lip.mul(0.69))), dusk)
            .add(TSL.vec3(0.72, 0.72, 0.84).mul(TSL.pow(glint, 21)).mul(TSL.float(1).sub(uClimate.x)).mul(TSL.float(1).sub(dusk)))
          out.assign(body.mul(TSL.float(1).add(det.mul(pan.sub(0.5).mul(0.36).sub(seam.mul(0.21))))))
        })
      }).ElseIf(style.greaterThan(10.5), () => {
        out.assign(nearStructure(light, TSL.float(1).sub(TSL.smoothstep(45, 130, range)), seed, fwWallXY, fwPointXZ, eyePre, rayPre, range, wallV, finV, faceV, ptV, distV))
      }).ElseIf(faceV.y.greaterThan(0.5), () => {
        out.assign(roofFn(light, seed, fwPointXZ, fwWallXY, style, wallV.xy, ptV))
      }).ElseIf(style.greaterThan(5.5), () => {
        out.assign(equipmentFn(light, TSL.float(1).sub(TSL.smoothstep(45, 130, range)), seed, style, wallV.y))
      }).Else(() => {
        const tower = style.lessThan(1.5)
        const apt = style.greaterThan(1.5).and(style.lessThan(2.5))
        const hTrim = style.greaterThan(2.5).and(style.lessThan(3.5))
        const pod = style.greaterThan(4.5)
        const lobby = ptV.y.lessThan(1.04).and(ptV.y.greaterThanEqual(-1.1))
        const shop = lobby.and(pod.or(apt).or(seed.greaterThan(0.57)))
        const pitch = TSL.select(lobby, TSL.vec2(lobbyPitchX, 1.02), pitchPre)
        const uv = TSL.select(lobby, lobbyUV, uvPre)
        const foot = TSL.select(lobby, fwLobby, footPre)
        const detail = TSL.float(1).sub(TSL.smoothstep(0.28, 0.89, TSL.max(foot.x, foot.y)))
        const idx = TSL.floor(uv), p = TSL.fract(uv)
        const edge = TSL.vec2(0.5).sub(TSL.abs(p.sub(0.5)))
        const variation = hash21(idx.add(TSL.floor(seed.mul(111))))
        const border = TSL.min(wallV.x, wallV.z.sub(wallV.x))
        const depth = wallV.y
        const hue = TSL.fract(seed.mul(75.7)), banding = TSL.fract(seed.mul(29.32))
        const sillBase = TSL.select(lobby, 0.042, TSL.select(tower, TSL.float(0.035).add(banding.mul(0.071)), TSL.select(apt, 0.141, TSL.select(pod, 0.134, TSL.float(0.1).add(banding.mul(0.061))))))
          .add(TSL.select(lobby.not().and(style.greaterThan(0.5)).and(style.lessThan(1.5)), 0.057, 0))
          .add(TSL.select(lobby.not().and(hTrim), 0.051, 0))
        const trimBase = TSL.select(lobby, 0.041, TSL.select(tower, TSL.float(0.018).add(hue.mul(0.03)), TSL.select(apt, TSL.float(0.09).add(seed.mul(0.044)), TSL.select(pod, 0.035, TSL.float(0.057).add(hue.mul(0.064))))))
        const occ = TSL.select(tower.or(pod).or(lobby), 0.0, TSL.float(1).sub(TSL.smoothstep(54, 93, range)).mul(TSL.float(1).sub(TSL.smoothstep(0.068, 0.24, TSL.max(foot.x, foot.y))))).toVar()
        const resident = TSL.vec3(0).toVar()
        const trim = trimBase.toVar(), sill = sillBase.toVar()
        TSL.If(occ.greaterThan(0), () => {
          const wallId = TSL.floor(TSL.vec2(seed.mul(157), TSL.dot(faceV.xz, TSL.vec2(7, 13))).add(0.47))
          const span = TSL.select(apt, TSL.float(2).add(TSL.step(0.45, TSL.fract(wallId.x.mul(0.361)))), 4.0)
          const upg = hash21(TSL.vec2(TSL.floor(idx.x.add(wallId.x).div(span)), idx.y).add(wallId))
          resident.assign(TSL.vec3(upg, TSL.fract(upg.mul(17.32)), variation))
          const fit = upg.sub(0.5).mul(occ)
          trim.mulAssign(TSL.float(1).add(TSL.select(apt, 0.8, 0.48).mul(fit)))
          sill.mulAssign(TSL.float(1).add(TSL.select(apt, 0.45, 0.24).mul(fit)))
        })
        const frame = TSL.max(lineFn(edge.x, trim, foot.x), lineFn(edge.y, sill, foot.y))
        const glass = TSL.mix(TSL.float(1).sub(trim.mul(2)).mul(TSL.float(1).sub(sill.mul(2))), TSL.float(1).sub(frame), detail).toVar()
        const bays = TSL.select(tower, TSL.float(4).add(TSL.floor(banding.mul(4))), TSL.float(2).add(TSL.floor(banding.mul(2))))
        const split = TSL.abs(TSL.fract(uv.x.add(TSL.floor(seed.mul(4))).div(bays).add(0.5)).sub(0.5))
        const rib = lineFn(split, TSL.select(tower, 0.068, 0.141).div(bays), foot.x.div(bays)).mul(TSL.float(1).sub(TSL.smoothstep(0.22, 0.88, foot.x.div(bays)))).mul(TSL.select(hTrim, 0.44, 1.0))
        glass.mulAssign(TSL.float(1).sub(rib))
        // Service core shaft
        const shaft = TSL.select(tower, 0.72, 1.64)
        const flank = TSL.mix(TSL.dot(faceV.xz, TSL.vec2(0.51, 0.859)), TSL.dot(faceV.xz, TSL.vec2(-0.51, -0.859)), TSL.step(0.5, seed))
        const variant = TSL.fract(seed.mul(49.53))
        const sxRaw = wallV.x.add(TSL.float(0.5).sub(p.x).mul(pitch.x))
        const sx = TSL.select(variant.greaterThan(0.51), wallV.z.sub(sxRaw), sxRaw)
        const sw = TSL.max(0.009, fwWallX.mul(0.35))
        const coreWall = TSL.select(lobby.or(wallV.z.lessThan(0.15)), 0.0,
          TSL.select(flank.greaterThan(0.41).and(variant.greaterThan(0.31)),
            TSL.select(wallV.z.lessThan(shaft.mul(1.55)), 1.0, lineFn(sx, shaft.mul(TSL.float(0.76).add(seed.mul(0.36))), sw)),
            TSL.select(wallV.z.greaterThan(4.53).and(variant.greaterThan(0.79)), lineFn(TSL.abs(sx.sub(wallV.z.mul(0.5))), shaft.mul(0.4), sw), 0.0)))
        const core = coreWall.mul(TSL.float(1).sub(lineFn(TSL.abs(p.x.sub(0.5)), TSL.float(0.067), TSL.float(0.012)).mul(lineFn(TSL.abs(p.y.sub(0.55)), TSL.float(0.181), TSL.float(0.011))).mul(detail).mul(0.84)))
        glass.mulAssign(TSL.float(1).sub(core))
        const frameMetal = TSL.mix(TSL.vec3(0.077, 0.086, 0.101), TSL.vec3(0.53, 0.51, 0.46), TSL.fract(seed.mul(17.37)))
        const stoneBase = limestone(seed, TSL.select(apt, TSL.float(1), TSL.float(0))).toVar()
        const panelCol = TSL.select(tower, TSL.mix(TSL.vec3(0.052, 0.065, 0.079), frameMetal, 0.49), stoneBase)
        TSL.If(tower.or(lobby), () => {
          stoneBase.assign(frameMetal.mul(TSL.float(0.55).add(seed.mul(0.4))))
          TSL.If(lobby.not().and(style.lessThan(0.5)), () => { stoneBase.mulAssign(TSL.vec3(0.65, 0.76, 0.88)) })
          TSL.If(banding.greaterThan(0.75).and(lobby.not()), () => { stoneBase.mulAssign(0.28) })
        }).ElseIf(apt, () => {
          const tiles = TSL.mix(TSL.vec3(0.55, 0.64, 0.65), TSL.vec3(0.68, 0.57, 0.49), hue)
          stoneBase.mulAssign(TSL.float(0.76).add(TSL.fract(TSL.floor(uv.x.mul(0.5)).mul(0.61)).mul(0.27)))
          stoneBase.assign(TSL.mix(stoneBase, tiles, TSL.step(0.62, hue).mul(rib).mul(0.83)))
          stoneBase.mulAssign(TSL.float(1).sub(groutAA(wallV.xy, TSL.vec2(0.054, 0.023), fwWallXY).mul(0.42)))
        }).Else(() => {
          stoneBase.mulAssign(TSL.float(1).sub(groutAA(wallV.xy, TSL.vec2(0.42, 0.148), fwWallXY).mul(0.46)))
        })
        stoneBase.assign(TSL.mix(stoneBase, panelCol, core.mul(0.82)))
        // Masonry patina weathering
        const patinaReach = TSL.select(uMobileCompact.greaterThan(0.5), 52.0, 114.0)
        const patinaStart = TSL.select(uMobileCompact.greaterThan(0.5), 28.0, 65.0)
        TSL.If(range.lessThan(patinaReach).and(uDetail.greaterThanEqual(0.5)), () => {
          const shift = TSL.vec2(seed.mul(9), seed.mul(3))
          const fine = uPatina.sample(wallV.xy.mul(0.35).add(shift)).level(0)
          const grain = uPatina.sample(wallV.xy.mul(TSL.vec2(0.073, 0.017)).add(shift)).level(0)
          const cld = uPatina.sample(wallV.xy.mul(TSL.vec2(0.009, 0.0027)).add(shift)).level(0)
          const sc = TSL.float(1).sub(TSL.smoothstep(patinaStart, patinaReach, range))
          const age = TSL.float(0.36).add(TSL.fract(seed.mul(14)).mul(0.87))
          const streaks = TSL.smoothstep(0.42, 0.74, grain.g.mul(0.64).add(cld.g.mul(0.36)))
          const stain = TSL.float(0.32).add(TSL.smoothstep(0.02, 0.22, edge.x).mul(0.68)).mul(streaks)
          const drip = TSL.smoothstep(0.08, 0.28, edge.y)
          const grime = stain.mul(0.21).add(drip.mul(streaks).mul(0.23)).add(grain.b.mul(0.09)).mul(age)
          stoneBase.mulAssign(TSL.float(1).add(sc.mul(fine.r.sub(0.5).mul(0.38).add(grain.r.sub(0.5).mul(0.39)).add(cld.b.sub(0.5).mul(0.24)).sub(grime))))
          stoneBase.mulAssign(TSL.float(1).sub(uClimate.w.mul(sc).mul(age).mul(0.065)))
        })
        stoneBase.mulAssign(TSL.float(1).sub(core.mul(lineFn(edge.y, TSL.float(0.031), foot.y)).mul(detail).mul(0.46)))
        const tan = TSL.vec2(faceV.z.negate(), faceV.x)
        const nv = TSL.clamp(TSL.dot(eyePre, faceV), 0, 1)
        const gaze = TSL.vec3(TSL.dot(eyePre.xz, tan), eyePre.y, nv)
        const receiving = TSL.smoothstep(-0.09, 0.5, TSL.dot(faceV, uSun))
        const vertical = TSL.smoothstep(sill.sub(0.011), sill.add(0.054).add(receiving.mul(0.052)), p.y)
        const flankSun = TSL.select(TSL.dot(uSun.xz, tan).greaterThan(0), TSL.float(1).sub(p.x), p.x)
        const reveal = TSL.smoothstep(trim.sub(0.009), trim.add(0.038), flankSun).mul(vertical)
        const bevel = silverFn(edge, TSL.vec2(trim, sill), foot).mul(detail).mul(TSL.float(1).sub(core)).mul(TSL.select(tower, 1.0, 0.41))
        stoneBase.mulAssign(TSL.float(1).sub(TSL.max(0, lineFn(TSL.abs(p.y.sub(sill).sub(0.013)), TSL.float(0.016), foot.y)).mul(detail).mul(0.54)))
        stoneBase.mulAssign(TSL.float(0.81).add(reveal.mul(detail).mul(0.22)).add(TSL.float(1).sub(detail).mul(0.18)))
        stoneBase.mulAssign(TSL.float(1).sub(lineFn(edge.y, TSL.float(0.017), foot.y).mul(detail).mul(0.32)))
        const facing = stoneBase.mul(light).add(frameMetal.mul(bevel).mul(light).mul(1.13)).add(TSL.vec3(0.030, 0.045, 0.052).mul(bevel).mul(TSL.float(1).sub(uClimate.y.mul(0.66)))).toVar()
        TSL.If(occ.greaterThan(0), () => {
          const drain = TSL.max(0, TSL.float(1).sub(TSL.abs(TSL.min(p.x, TSL.float(1).sub(p.x)).sub(trim)).mul(11)))
          const sh = profileFn(p.y.sub(1).add(sill), TSL.float(0.028), foot.y.mul(1.2))
          const skin = TSL.mix(TSL.vec3(1.05, 0.995, 0.93), TSL.vec3(0.93, 0.98, 1.04), resident.z).mul(TSL.float(0.94).add(resident.y.mul(0.14)).sub(TSL.float(0.14).add(drain.mul(0.27)).mul(sh).mul(TSL.float(1.37).sub(resident.x))))
          const shaftCol = TSL.vec3(0.96, 0.946, 0.91).mul(TSL.float(0.84).add(TSL.abs(p.x.sub(0.5)).mul(0.32)))
          facing.mulAssign(TSL.mix(TSL.vec3(1), TSL.mix(skin, shaftCol, core), occ))
          occ.mulAssign(TSL.float(1).sub(TSL.smoothstep(0, 0.16, core)))
        })
        const corner = lineFn(border, TSL.select(tower, TSL.float(0.031), TSL.float(0.053)), TSL.max(0.006, fwWallX.mul(0.42)))
        glass.mulAssign(TSL.float(1).sub(corner))
        facing.mulAssign(TSL.float(1).add(corner.mul(0.22)))
        const winDetail = TSL.float(1).sub(TSL.smoothstep(0.055, 0.27, TSL.max(foot.x, foot.y))).mul(detail)
        const inset = TSL.select(lobby, 0.078, TSL.select(apt, 0.042, TSL.select(tower, 0.009, 0.028)))
        const at = p.add(TSL.vec2(gaze.x.negate(), gaze.y).mul(inset).mul(winDetail).div(pitch.mul(TSL.max(0.105, nv))))
        const bow = p.sub(0.5).mul(TSL.float(0.011).add(variation.mul(0.011))).add(TSL.vec2(variation.sub(0.5), TSL.fract(variation.mul(12.4)).sub(0.5)).mul(0.012)).toVar()
        TSL.If(apt.and(lobby.not()), () => {
          const vent = TSL.float(1).sub(TSL.smoothstep(TSL.float(0.33).sub(foot.y), TSL.float(0.35).add(foot.y), at.y))
          const open = TSL.smoothstep(0.69, 0.81, TSL.fract(variation.mul(14.12)))
          bow.y.subAssign(vent.mul(open).mul(winDetail).mul(TSL.float(0.102).add(variation.mul(0.11))))
        })
        TSL.If(uClimate.x.greaterThan(0.47).and(range.lessThan(28)).and(uDetail.greaterThan(0.5)), () => {
          const drops = uPatina.sample(wallV.xy.mul(TSL.vec2(0.26, 0.053)).add(seed).sub(TSL.vec2(0, uDrift.mul(28)))).level(0).rgb
          const water = TSL.smoothstep(0.47, 0.95, uClimate.x).mul(TSL.float(1).sub(TSL.smoothstep(9, 28, range)))
          bow.addAssign(TSL.vec2(drops.r.sub(0.5), drops.b.sub(0.5)).mul(TSL.smoothstep(0.43, 0.72, drops.g)).mul(water).mul(0.045))
        })
        const nBent = TSL.normalize(faceV.add(TSL.vec3(tan.x.mul(bow.x), bow.y.negate(), tan.y.mul(bow.x)).mul(detail)))
        const ray = TSL.reflect(eyePre.negate(), nBent)
        const exterior = reflectedSky(ray, range, ptV, faceV, finV.y, distV)
        const fresnel = TSL.pow(TSL.float(1).sub(nv), 5.0)
        const tint = paneTint(seed, hue)
        const coat = TSL.select(apt, 0.14, TSL.select(lobby, 0.201, TSL.select(tower, TSL.float(0.38).add(banding.mul(0.28)), 0.38)))
        const specular = TSL.mix(coat, 0.96, fresnel)
        const sunHit = TSL.max(0, TSL.dot(ray, uSun))
        const refl = exterior.mul(TSL.mix(tint, TSL.vec3(0.94), fresnel))
          .mul(TSL.mix(0.47, 1.03, TSL.smoothstep(-0.33, 0.58, TSL.dot(faceV, uSun))))
          .mul(TSL.float(0.51).add(TSL.smoothstep(-1, 25, ptV.y).mul(0.49)))
          .mul(TSL.float(0.75).add(sunny.mul(0.25)))
          .add(TSL.mix(TSL.vec3(1, 0.89, 0.67), TSL.vec3(1, 0.4, 0.15), uClimate.y).mul(TSL.pow(sunHit, 86).mul(0.69).add(TSL.pow(sunHit, 1321).mul(16))).mul(sunny)).toVar()
        const surf = idx.add(TSL.clamp(at, TSL.vec2(0.001), TSL.vec2(0.999)))
        const dusk = TSL.smoothstep(0.42, 0.92, uClimate.y)
        const stormLit = TSL.smoothstep(0.55, 0.98, uClimate.x).mul(TSL.float(1).sub(dusk))
        const shift = TSL.select(lobby, 0.0, dusk.mul(TSL.smoothstep(28, 70, range)))
        const stormShift = TSL.select(lobby, 0.0, stormLit.mul(TSL.smoothstep(24, 65, range)))
        const daylight = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, uClimate.y))
        const farRoom = TSL.select(uMobileCompact.greaterThan(0.5), TSL.smoothstep(18, 42, range), TSL.smoothstep(32, 71, range))
        const distantRoom = TSL.select(lobby, 0.0, daylight.mul(TSL.select(uDetail.lessThan(0.5), 1.0, farRoom)))
        const room = TSL.select(shift.greaterThanEqual(1), TSL.vec3(0), TSL.vec3(TSL.float(0.051).add(uClimate.x.mul(0.024))).mul(TSL.float(0.82).add(variation.mul(0.36)))).toVar()
        TSL.If(shift.lessThan(1).and(distantRoom.lessThan(1)), () => {
          room.assign(TSL.mix(roomLight(surf, pitch, gaze, seed, variation, TSL.select(apt, TSL.float(1), TSL.float(0)), TSL.select(lobby, TSL.float(1), TSL.float(0)), TSL.select(shop, TSL.float(1), TSL.float(0)), detail, range, foot), room, distantRoom))
        })
        TSL.If(dusk.greaterThan(0).or(stormLit.greaterThan(0)), () => {
          TSL.If(dusk.greaterThan(0), () => { refl.addAssign(nfSkyline(ray, ptV.y, seed).mul(dusk).mul(TSL.float(0.78).add(fresnel.mul(0.36)))) })
          TSL.If(shift.greaterThan(0).or(stormShift.greaterThan(0)), () => {
            const occupied = nfTenants(surf, foot, seed, uTime, TSL.select(apt, TSL.float(1.0), TSL.float(0.0)), variation)
            const intensity = TSL.select(apt, 0.63, TSL.select(tower, 0.93, 0.67)).mul(TSL.float(0.57).add(hue.mul(0.75)))
            const roomW = TSL.max(shift, stormShift.mul(0.78))
            const roomGain = TSL.mix(0.84, 1.0, TSL.clamp(shift.div(TSL.max(0.001, roomW)), 0, 1))
            room.assign(TSL.mix(room, occupied.mul(intensity).mul(roomGain), roomW))
          })
        })
        const winCol = TSL.mix(room, refl, specular).toVar()
        TSL.If(daylight.greaterThan(0).and(lobby.not()).and(apt.not()), () => {
          const vision = sunGlass(exterior, room, TSL.mix(TSL.vec3(0.78, 0.84, 0.88), tint, 0.79), surf, foot, ray, nv, TSL.max(0, TSL.dot(faceV, uSun)), seed, variation, sunny, uClimate.w)
          const amount = daylight.mul(TSL.select(tower, 0.87, 0.51)).mul(TSL.float(1).sub(stormLit.mul(0.52)))
          winCol.assign(TSL.mix(winCol, vision, amount))
          TSL.If(tower, () => {
            const distant = TSL.smoothstep(0.10, 0.62, TSL.max(foot.x, foot.y))
            facing.assign(TSL.mix(facing, winCol.mul(0.86), TSL.float(0.28).add(distant.mul(0.42)).mul(amount).mul(TSL.float(1).sub(core))))
          })
        })
        winCol.mulAssign(TSL.float(0.93).add(detail.mul(variation.sub(0.5).mul(0.32).sub(TSL.float(1).sub(reveal).mul(0.52)))))
        TSL.If(lobby.or(apt), () => { winCol.mulAssign(TSL.mix(0.76, 1.0, uClimate.y)) })
        winCol.addAssign(TSL.vec3(0.004, 0.008, 0.013).mul(TSL.float(1).sub(uClimate.y.mul(0.87))))
        TSL.If(winDetail.greaterThan(0), () => {
          const hw = TSL.vec2(TSL.float(0.057).add(seed.mul(0.34)), banding).toVar()
          TSL.If(apt.and(lobby.not()), () => {
            hw.x.assign(TSL.mix(0.056, 0.69, TSL.smoothstep(0.13, 0.81, variation)))
            hw.y.assign(TSL.mix(0.22, 0.94, TSL.fract(variation.mul(7.4))))
          })
          TSL.If(occ.greaterThan(0), () => {
            const topC = TSL.clamp(TSL.float(1).sub(at.y.sub(sill).mul(6.2)), 0, 1)
            const priv = TSL.step(TSL.select(apt, 0.71, 0.86), resident.z)
            const shC = TSL.step(TSL.select(apt, 0.856, 0.93), resident.y)
            const opal = TSL.smoothstep(TSL.float(0.62).sub(sill.mul(0.24)).sub(foot.y), TSL.float(0.62).sub(sill.mul(0.24)).add(foot.y), at.y).mul(priv)
            const cTint = TSL.mix(TSL.mix(TSL.vec3(1.04, 0.92, 0.79), TSL.vec3(0.7, 0.98, 1.06), resident.y), TSL.vec3(0.49, 0.865, 0.696), shC)
            const cGlass = winCol.mul(TSL.mix(TSL.vec3(1), cTint.mul(TSL.float(0.70).add(resident.x.mul(0.54))), TSL.float(1).sub(uClimate.y.mul(0.51)))).mul(TSL.float(1).sub(topC.mul(0.44).add(shC.mul(0.16)).mul(TSL.float(1).sub(uClimate.y.mul(0.56)))))
            winCol.assign(TSL.mix(winCol, TSL.mix(cGlass, cGlass.mul(0.43).add(TSL.vec3(0.209, 0.226, 0.215).mul(light)), opal.mul(TSL.select(apt, 0.86, 0.59))), occ))
            hw.x.assign(TSL.mix(hw.x, TSL.float(0.075).add(TSL.step(0.47, resident.y).mul(0.30)), occ.mul(0.75)))
          })
          // Sash frame & reveal
          const gEdge = TSL.vec2(0.5).sub(TSL.abs(at.sub(0.5)))
          const sw2 = TSL.vec2(0.008, 0.009).div(pitch)
          const jamb = gEdge.sub(TSL.vec2(trim, sill))
          const rimS = TSL.vec2(1).sub(TSL.smoothstep(sw2.sub(foot), sw2.add(foot), jamb))
          const opaque = TSL.vec2(1).sub(TSL.smoothstep(foot.negate(), foot, jamb))
          const bolt = TSL.vec2(1).sub(TSL.smoothstep(sw2.mul(0.15).sub(foot), sw2.mul(0.15).add(foot), TSL.abs(jamb.sub(sw2.mul(0.53)))))
          const sillCol = stoneBase.mul(light)
          const recess = TSL.select(opaque.x.greaterThan(opaque.y), sillCol.mul(0.57), sillCol.mul(TSL.select(at.y.greaterThan(0.5), 0.92, 0.38)))
          const aluminium = light.mul(hw.x).add(TSL.vec3(0.018, 0.022, 0.027).mul(TSL.float(0.9).sub(uClimate.y.mul(0.7))))
          const inside = TSL.mix(winCol, TSL.mix(aluminium.mul(0.21), aluminium, TSL.max(bolt.x, bolt.y)), TSL.max(rimS.x, rimS.y)).toVar()
          const mid = TSL.abs(at.sub(0.5))
          const mul = lineFn(mid.x, TSL.select(tower, TSL.float(0.0035), TSL.float(0.006)).div(pitch.x), foot.x).toVar()
          TSL.If(apt, () => {
            mul.assign(TSL.max(mul, TSL.max(lineFn(TSL.abs(at.y.sub(0.342)), TSL.float(0.005).div(pitch.y), foot.y), lineFn(TSL.abs(mid.x.sub(0.243)), TSL.float(0.0035).div(pitch.x), foot.x).mul(hw.y))))
          })
          TSL.If(occ.greaterThan(0), () => {
            const pair = TSL.float(1).sub(TSL.step(0.55, resident.x)).mul(0.167).mul(TSL.float(1).sub(trim.mul(2)))
            const lvl = TSL.mix(TSL.float(0.21).add(resident.y.mul(0.09)), 0.62, TSL.step(TSL.select(apt, 0.71, 0.86), resident.z))
            const bars = TSL.max(profileFn(mid.x.sub(pair), TSL.float(0.0054).div(pitch.x), foot.x.mul(1.85)), TSL.step(TSL.select(apt, 0.21, 0.5), TSL.max(resident.x, lvl)).mul(profileFn(at.y.sub(TSL.mix(sill, TSL.float(1).sub(sill), lvl)), TSL.float(0.005).div(pitch.y), foot.y.mul(1.53))))
            mul.assign(TSL.mix(mul, bars, occ))
          })
          TSL.If(lobby, () => { mul.assign(TSL.max(mul, lineFn(TSL.abs(mid.x.sub(0.25)), TSL.float(0.006), foot.x))) })
          TSL.If(tower.not().or(hw.y.greaterThan(0.5)), () => { inside.assign(TSL.mix(inside, aluminium, mul)) })
          inside.assign(TSL.mix(inside, recess, TSL.max(opaque.x, opaque.y)))
          inside.mulAssign(TSL.float(0.63).add(TSL.smoothstep(0, 0.029, TSL.min(edge.x.sub(trim), edge.y.sub(sill))).mul(0.37)))
          winCol.assign(TSL.mix(winCol, inside, winDetail))
        })
        const cap = TSL.float(1).sub(TSL.smoothstep(0.085, 0.17, depth))
        const vents = TSL.float(0).toVar()
        TSL.If(lobby.not().and(apt.not()).and(wallV.w.greaterThan(13)), () => {
          const level = TSL.float(9).add(TSL.floor(seed.mul(7)))
          vents.assign(TSL.max(lineFn(TSL.abs(TSL.fract(uv.y.div(level).add(0.5)).sub(0.5)), TSL.float(0.37).div(level), foot.y.div(level)), TSL.smoothstep(0.15, 0.21, depth).mul(TSL.float(1).sub(TSL.smoothstep(0.77, 0.87, depth)))))
        })
        TSL.If(pod.and(lobby.not()).and(hue.greaterThan(0.68)), () => {
          const bay = hash21(TSL.vec2(TSL.floor(uv.x.mul(0.5)), idx.y.add(TSL.floor(seed.mul(841)))))
          const grille = lineFn(TSL.abs(p.y.sub(0.64)), TSL.float(0.13).add(bay.mul(0.1)), foot.y)
          const opening = lineFn(TSL.abs(p.x.sub(0.5)), TSL.float(0.423), foot.x)
          vents.assign(TSL.max(vents, opening.mul(TSL.mix(grille, lineFn(TSL.abs(p.y.sub(0.5)), TSL.float(0.34), foot.y), TSL.step(0.91, bay))).mul(TSL.float(1).sub(core.mul(0.93)))))
        })
        TSL.If(shop.and(variation.greaterThan(0.86)), () => { vents.assign(1.0) })
        const fin = TSL.float(0.5).add(TSL.cos(depth.mul(111)).mul(0.5).mul(TSL.float(1).sub(TSL.smoothstep(0.014, 0.056, fwWallY))))
        const slat = TSL.vec3(0.059, 0.069, 0.076).add(frameMetal.mul(fin).mul(0.25)).mul(light)
        const stripe = TSL.max(TSL.float(1).sub(glass), cap)
        const face = TSL.mix(TSL.mix(winCol, facing, stripe), slat, vents.mul(TSL.float(1).sub(rib.mul(0.81)))).toVar()
        TSL.If(daylight.greaterThan(0).and(uDetail.greaterThan(0.5)).and(tower).and(lobby.not()).and(wallV.z.greaterThan(1.25)), () => {
          face.assign(TSL.mix(face, sunFins(face, facing, uv, foot, modPre, TSL.dot(uSun.xz, tan), seed, sunny, receiving), daylight.mul(TSL.float(1).sub(core)).mul(TSL.float(1).sub(vents))))
        })
        TSL.If(dusk.greaterThan(0), () => {
          const rise = TSL.smoothstep(0.13, 0.32, depth).mul(TSL.float(1).sub(TSL.smoothstep(0.29, 2.7, depth)))
          const footlight = TSL.float(1).sub(TSL.smoothstep(0.67, 7.35, ptV.y))
          const metal = TSL.mix(TSL.vec3(0.034, 0.061, 0.114), TSL.vec3(0.074, 0.046, 0.021), hue)
          face.addAssign(metal.mul(dusk).mul(stripe.mul(0.16).add(rib.mul(0.20)).add(TSL.float(0.09).add(hue.mul(0.54)).mul(rise))))
          face.addAssign(TSL.vec3(0.023, 0.010, 0.004).mul(dusk).mul(footlight).mul(TSL.float(0.54).add(stripe.mul(0.46))))
        })
        const trimCol = TSL.select(seed.greaterThan(0.63), TSL.vec3(1.0, 0.44, 0.19), TSL.vec3(0.35, 0.74, 1.0))
        const evening = TSL.float(0.021).add(uClimate.y.mul(0.72)).add(uClimate.x.mul(0.08)).add(TSL.smoothstep(0.55, 0.98, uClimate.x).mul(0.26))
        TSL.If(wallV.w.greaterThan(15).and(wallV.z.greaterThan(3.8)).and(seed.greaterThan(0.46)).and(apt.not()).and(faceV.z.lessThan(0.13)), () => {
          // Roof marquee signature atlas
          const sUv = TSL.vec2(wallV.x.sub(wallV.z.mul(0.5)).div(sigW), sigUvY.sub(0.5))
          const sEdge = TSL.abs(sUv).sub(0.5)
          const sAa = TSL.max(0.005, fwSigUvY.mul(0.42))
          const sMask = TSL.float(1).sub(TSL.smoothstep(sAa.negate(), sAa, TSL.max(sEdge.x.mul(6), sEdge.y)))
          TSL.If(sMask.greaterThan(0), () => {
            const choice = TSL.floor(TSL.fract(seed.mul(22.26)).mul(8))
            const sp = TSL.clamp(sUv.add(0.5), TSL.vec2(0.002), TSL.vec2(0.998))
            const mark = uTenants.sample(TSL.vec2(TSL.float(1).sub(sp.x), sp.y.add(7).sub(choice).mul(0.125))).level(0).r
            const colId = TSL.fract(seed.mul(18.3))
            const tone = TSL.select(colId.lessThan(0.31), TSL.vec3(1, 0.059, 0.026), TSL.select(colId.lessThan(0.54), TSL.vec3(0.075, 0.59, 1), TSL.select(colId.lessThan(0.85), TSL.vec3(1, 0.54, 0.16), TSL.vec3(0.85, 0.12, 0.45))))
            const plate = TSL.mix(tone.mul(0.21), TSL.vec3(0.025, 0.029, 0.039), 0.4).mul(evening.add(0.6))
            const glowSig = TSL.mix(tone, TSL.vec3(1), 0.46).mul(mark).mul(TSL.float(0.72).add(evening.mul(4.75)))
            face.assign(TSL.mix(face, plate.add(glowSig).add(tone.mul(evening).mul(0.17)), sMask))
          })
          const cornice = lineFn(TSL.abs(depth.sub(0.12)), TSL.float(0.027), TSL.max(0.011, fwWallY.mul(0.47)))
          face.addAssign(trimCol.mul(cornice).mul(evening).mul(0.76))
        })
        TSL.If(tower.and(seed.greaterThan(0.55)), () => { face.addAssign(trimCol.mul(corner).mul(evening).mul(0.57)) })
        TSL.If(lobby, () => {
          face.addAssign(TSL.vec3(1, 0.68, 0.38).mul(lineFn(TSL.abs(p.y.sub(0.095)), TSL.float(0.02), foot.y)).mul(evening.add(0.15)).mul(0.9))
          TSL.If(dusk.greaterThan(0), () => {
            const tenant = hash21(TSL.vec2(TSL.floor(uv.x.mul(0.5)), seed.mul(67.7)))
            const duty = TSL.float(0.23).add(TSL.smoothstep(0.19, 0.72, tenant).mul(0.66))
            const colour = TSL.mix(TSL.vec3(0.51, 0.85, 1.34), TSL.vec3(1, 0.81, 0.67), hue)
            face.mulAssign(TSL.mix(TSL.vec3(1), colour.mul(TSL.float(0.69).add(duty.mul(0.42))), dusk))
          })
          face.mulAssign(TSL.float(1).sub(TSL.smoothstep(0.83, 0.99, p.y).mul(0.46)))
        })
        out.assign(face)
      })
      TSL.If(frontF.greaterThan(0.5).and(faceV.y.greaterThan(0.5)).and(style.lessThan(5.5)).and(ptV.z.lessThan(-451)), () => {
        out.assign(outerRoof(out, light, range, outskirtsPre, ptV.xz))
      })
      return TSL.max(out.add(glow.mul(0.055)), TSL.vec3(0))
    }, {
      name: 'skEval', type: 'vec3',
      inputs: [
        { name: 'wallV', type: 'vec4' }, { name: 'finV', type: 'vec3' }, { name: 'faceV', type: 'vec3' },
        { name: 'ptV', type: 'vec3' }, { name: 'distV', type: 'float' },
        { name: 'fwWallXY', type: 'vec2' }, { name: 'fwPointXZ', type: 'vec2' },
        { name: 'fwStSheets', type: 'vec2' }, { name: 'fwSigUvY', type: 'float' },
        { name: 'footPre', type: 'vec2' }, { name: 'fwLobby', type: 'vec2' }, { name: 'frontF', type: 'float' }
      ]
    })

    material = new WebGPU.MeshBasicNodeMaterial({ fog: true, side: WebGPU.DoubleSide })
    material.colorNode = TSL.Fn(() => {
      const style = vFinish.x, seed = vFinish.y
      const fwWallXY = TSL.max(TSL.fwidth(vWall.xy), TSL.vec2(0.0001))
      const fwPointXZ = TSL.max(TSL.fwidth(vPoint.xz), TSL.vec2(0.0001))
      const pSt = vPoint.xz.sub(TSL.vec2(635.88, -691.64)).div(TSL.vec2(22.88, 28))
      const stUnit = TSL.atan(pSt.y, pSt.x).mul(RECIPROCAL_PI2)
      const stSheets = TSL.vec2(stUnit.mul(76).add(vPoint.y.mul(0.68)), stUnit.mul(76).sub(vPoint.y.mul(0.68)))
      const fwStSheets = TSL.fwidth(stSheets)
      const sigW = TSL.max(0.01, TSL.min(vWall.z.mul(0.74), 4.25))
      const sigUvY = TSL.float(1.0).sub(vWall.y.div(sigW.mul(0.135)))
      const fwSigUvY = TSL.fwidth(sigUvY)
      const cellPre = TSL.select(style.lessThan(1.5), TSL.vec2(TSL.float(0.28).add(seed.mul(0.19)), 0.78), TSL.select(style.greaterThan(1.5).and(style.lessThan(2.5)), TSL.vec2(TSL.float(0.62).add(seed.mul(0.24)), 0.61), TSL.select(style.greaterThan(4.5), TSL.vec2(1.36, 1.0), TSL.vec2(TSL.float(0.53).add(seed.mul(0.21)), 0.71))))
      const modPre = TSL.max(TSL.vec2(1), TSL.floor(vWall.zw.div(cellPre).add(0.5)))
      const pitchPre = vWall.zw.div(modPre)
      const uvPre = vWall.xy.div(pitchPre)
      const footPre = TSL.max(TSL.fwidth(uvPre).mul(0.53), TSL.vec2(0.002))
      const lobbyPitchX = vWall.z.div(TSL.max(1, TSL.floor(vWall.z.div(1.24).add(0.5))))
      const lobbyUV = TSL.vec2(vWall.x.div(lobbyPitchX), TSL.float(1.04).sub(vPoint.y).div(1.02))
      const fwLobby = TSL.max(TSL.fwidth(lobbyUV).mul(0.53), TSL.vec2(0.002))
      return evalSkyline(vWall, vFinish, vFace, vPoint, vDistrict, fwWallXY, fwPointXZ, fwStSheets, fwSigUvY, footPre, fwLobby, TSL.select(TSL.frontFacing, TSL.float(1), TSL.float(0)))
    })()
    material.uniforms = uniforms
    scene.userData.breachField?.patch?.(material, 'vPoint', 'vFinish.x>5.5')
  } else {
    material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, fog:true, side:DoubleSide })
    scene.userData.breachField?.patch(material,'vPoint','vFinish.x>5.5')
  }
  const shadows = streetShadows(group)
  const shells = []
  const plant = []
  const structures = closeStructures(group,material)
  const ready = new Set()
  const coarseHint = Boolean(options?.coarseMobile ?? (typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(pointer: coarse)')?.matches))
  for (const {shell, detail, district} of districts()) {
    const buildings = new Mesh(shell, material)
    buildings.userData.surveyDistrict = district
    shells.push(buildings)
    group.add(buildings)
    if (detail) {
      const systems = new Mesh(detail, material)
      systems.userData.noReflection = true
      systems.userData.surveyDistrict = district
      plant.push(systems)
      group.add(systems)
    }
  }
  for (const geometry of outerKowloon()) {
    const mesh = new Mesh(geometry, material)
    mesh.userData.noReflection = true
    group.add(mesh)
  }
  const tiles=group.children.filter(mesh=>mesh.material===material && mesh.frustumCulled && !mesh.castShadow)
  for (const mesh of tiles) if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  const frustum=new Frustum(), view=new Matrix4(), hidden=[]
  const isCompactMobile = () => {
    if (uniforms.detailLevel.value > 1) return false
    if (coarseHint) return true
    for (let i = 0; i < shells.length; i++) {
      if ('mobileFullDrawCount' in shells[i].userData) return true
    }
    for (let i = 0; i < plant.length; i++) {
      if ('mobileOrigVis' in plant[i].userData) return true
    }
    return false
  }
  let farLodActive = false
  function applyFarShellLod(camera, compact) {
    if (!compact) {
      if (!farLodActive) return
      farLodActive = false
      for (let i = 0; i < shells.length; i++) {
        const m = shells[i]
        if ('skylineFarPrevCount' in m.userData) {
          if (m.geometry.drawRange.count === m.userData.skylineFarAppliedCount) {
            m.geometry.setDrawRange(0, m.userData.skylineFarPrevCount)
          }
          delete m.userData.skylineFarPrevCount
          delete m.userData.skylineFarAppliedCount
        }
      }
      return
    }
    farLodActive = true
    const pos = camera?.position
    if (!pos) return
    for (let i = 0; i < shells.length; i++) {
      const m = shells[i]
      if (ready.has(m.userData.surveyDistrict)) {
        if (m.visible) m.visible = false
        continue
      }
      const geo = m.geometry
      const idxCount = geo?.index?.count || 0
      if (idxCount < 300 || !geo.boundingBox) continue
      if (!('mobileFullDrawCount' in m.userData)) {
        m.userData.mobileFullDrawCount = idxCount
      }
      const full = m.userData.mobileFullDrawCount
      if (!('skylineFarPrevCount' in m.userData) || geo.drawRange.count !== m.userData.skylineFarAppliedCount) {
        m.userData.skylineFarPrevCount = geo.drawRange.count
      }
      const baseCap = m.userData.skylineFarPrevCount === Infinity ? full : Math.min(full, m.userData.skylineFarPrevCount)
      const dist = geo.boundingBox.distanceToPoint(pos)
      // Keep 100% of MOBILE_SKYLINE_SHELL_RATIO (0.68) across HK / West Kowloon / Central (<=540u);
      // trim only sub-pixel back-alley tenements on distant outer tiles (>540u, tallest towers stay first).
      const target = dist > 760
        ? Math.min(baseCap, Math.max(3, Math.floor((full * 0.28) / 3) * 3))
        : dist > 540
          ? Math.min(baseCap, Math.max(3, Math.floor((full * 0.42) / 3) * 3))
          : baseCap
      if (geo.drawRange.count !== target) geo.setDrawRange(0, target)
      m.userData.skylineFarAppliedCount = geo.drawRange.count
    }
  }
  group.userData.skylineGroup = true
  scene.add(group)
  return {
    // Survey districts use the same environment probes and interior sheets.
    // The skyline owns the resources, including their eventual disposal.
    uniforms,
    // Long, low districts often pass the sphere test entirely outside the
    // frame. Cull their fixed world bounds for the main pass only. Restore
    // visibility before the next reflection or district swap.
    clip(camera) {
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse), camera.coordinateSystem)
      for (const mesh of tiles) {
        if (!mesh.visible || frustum.intersectsBox(mesh.geometry.boundingBox)) continue
        mesh.visible=false
        hidden.push(mesh)
      }
    },
    restore() {
      for (const mesh of hidden) {
        if (!ready.has(mesh.userData.surveyDistrict)) mesh.visible=true
      }
      hidden.length=0
    },
    onReady(id, visible = true) {
      // Restore skyline proxies when leaving a flight-only district
      if (!visible) {
        if (!ready.delete(id)) return
        const compact = isCompactMobile()
        for (const mesh of group.children) {
          if (mesh.userData.surveyDistrict === id) {
            if (compact && mesh.userData.noReflection) continue
            mesh.visible = true
          }
        }
        structures.restore(id)
        return
      }
      if (!Number.isSafeInteger(id) || id<=0 || ready.has(id)) return
      ready.add(id)
      for (const mesh of group.children) {
        if (mesh.userData.surveyDistrict===id) mesh.visible=false
      }
      structures.onReady(id)
    },
    setQuality(q) {
      uniforms.detailLevel.value = q
      // Reset cached far-LOD baseline whenever quality changes so applyMobileSceneLod's
      // new drawRange (0.68 vs full) becomes the authoritative base cap.
      applyFarShellLod(null, false)
      uniforms.mobileCompact.value = isCompactMobile() ? 1 : 0
    },
    update(t, dt, camera, weather, state) {
      if (weather) {
        if (weather.sun) uniforms.sun.value.copy(weather.sun)
        uniforms.climate.value.set(weather.cloud ?? 0, weather.night ?? 0,
          weather.lightning ?? 0, weather.wet ?? 0)
      }
      shadows.update(uniforms.climate.value.x, uniforms.climate.value.y)
      bindOverlay(uniforms.aerial,uniforms.aerialArea,scene.userData.aerialMap)
      bindOverlay(uniforms.outskirts,uniforms.outskirtsArea,scene.userData.aerialMap?.outer)
      bindOverlay(uniforms.neon,uniforms.neonArea,scene.userData.neonMap)
      uniforms.programmeTime.value = state?.time ?? t
      uniforms.drift.value += (weather?.windX ?? 0) * dt * .000073
      const env = scene.environment
      const usable = env?.isTexture && !env.isCubeTexture && !env.isRenderTargetTexture
      uniforms.sky.value = usable ? env : null
      uniforms.useSky.value = !!usable
      const compact = isCompactMobile()
      uniforms.mobileCompact.value = compact ? 1 : 0
      if (compact) {
        for (let i = 0; i < group.children.length; i++) {
          const child = group.children[i]
          if (child.name === 'Close architecture' && child.visible) {
            child.visible = false
            child.geometry?.setDrawRange?.(0, 0)
          }
        }
        for (const mesh of plant) {
          if (mesh.visible) mesh.visible = false
        }
      } else {
        structures.update(camera,uniforms.detailLevel.value)
        for (const mesh of plant) {
          if (ready.has(mesh.userData.surveyDistrict)) continue
          setRoofRange(mesh,camera,uniforms.detailLevel.value)
        }
      }
      applyFarShellLod(camera, compact)
    },
    dispose() {
      structures.dispose()
      group.removeFromParent()
      for (const child of group.children) child.geometry.dispose()
      shadows.dispose()
      uniforms.district.value.dispose()
      uniforms.tenants.value?.dispose()
      uniforms.rooms.value?.dispose()
      uniforms.lots.value.dispose()
      uniforms.patina.value.dispose()
      material.dispose()
    }
  }
}
