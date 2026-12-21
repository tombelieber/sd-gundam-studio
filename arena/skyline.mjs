import { Frustum, Group, Matrix4, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three'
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

export function skyline(scene) {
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
    sun: { value: new Vector3(100,53,-130).normalize() },
    climate: { value: new Vector4(0,0,0,0) },
    sky: { value: null }, useSky: { value: false }
  }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update.bind(n); if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uSun = uSync(uniforms.sun, new Vector3(100, 53, -130).normalize())
    const uClimate = uSync(uniforms.climate, new Vector4())
    const uTime = uSync(uniforms.programmeTime, 0)
    const uDrift = uSync(uniforms.drift, 0)
    const uDetail = uSync(uniforms.detailLevel, 2)
    const uUseSky = TSL.uniform(uniforms.useSky.value ? 1 : 0)
    uUseSky.onUpdate(() => { uUseSky.value = uniforms.useSky.value ? 1 : 0; return uUseSky.value }, TSL.NodeUpdateType.OBJECT)
    const uSky = texSync(uniforms.sky)
    const uNeon = texSync(uniforms.neon)
    const uNeonArea = uSync(uniforms.neonArea, new Vector4())
    const uOutskirts = texSync(uniforms.outskirts)
    const uOutskirtsArea = uSync(uniforms.outskirtsArea, new Vector4())
    const uDistrict = texSync(uniforms.district)
    const uLots = texSync(uniforms.lots)

    const vWall = TSL.attribute('wall', 'vec4').toVarying('vSkWall')
    const vFinish = TSL.attribute('finish', 'vec3').toVarying('vSkFinish')
    const vFace = TSL.normalGeometry.toVarying('vSkFace')
    const vPoint = TSL.positionGeometry.toVarying('vSkPoint')
    const hash21 = (p) => {
      const p3 = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
      p3.addAssign(TSL.dot(p3, p3.yzx.add(33.33)))
      return TSL.fract(p3.x.add(p3.y).mul(p3.z))
    }
    const lineFn = (ud, hw, fp) => {
      const h = TSL.float(hw)
      return TSL.float(1).sub(TSL.smoothstep(h.sub(fp), h.add(fp), ud))
    }
    const nfLine = (d, r, px) => {
      const rad = TSL.float(r)
      const span = TSL.max(0.002, px)
      return TSL.clamp(rad.add(span.mul(0.5)).sub(TSL.abs(d)).div(span), 0, TSL.min(1, rad.mul(2).div(span)))
    }
    const blueHour = () => TSL.smoothstep(0.5, 1.0, uClimate.y)
    const reflectedSky = (ray, range) => {
      const az = TSL.atan(ray.z, ray.x).mul(0.159154943).add(0.5)
      const y = TSL.clamp(ray.y, 0, 0.995)
      const clouds = TSL.select(
        uUseSky.greaterThan(0.5),
        uSky.sample(TSL.vec2(TSL.fract(az.add(0.308).add(uDrift)), TSL.float(0.544).add(TSL.asin(y).mul(0.30)))).rgb,
        TSL.mix(TSL.vec3(0.66, 0.81, 0.89), TSL.vec3(0.11, 0.36, 0.65), TSL.smoothstep(0.02, 0.62, y))
      )
      const daylight = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, uClimate.y))
      const sunset = TSL.mix(TSL.vec3(1.23, 0.39, 0.14), TSL.vec3(0.168, 0.15, 0.33), TSL.smoothstep(0.01, 0.43, y))
      const duskImg = TSL.mix(clouds.mul(1.31), sunset.mul(clouds.g.add(0.27)), TSL.smoothstep(0.06, 0.70, uClimate.y))
      const nightImg = TSL.mix(duskImg, TSL.vec3(0.041, 0.08, 0.16).mul(clouds.g.add(0.36)), blueHour())
      const stormImg = TSL.mix(nightImg, TSL.vec3(0.13, 0.174, 0.235).mul(clouds.g.add(0.27)), uClimate.x.mul(0.97))
      const groundImg = TSL.mix(TSL.vec3(0.065, 0.106, 0.14).mul(TSL.float(1).sub(uClimate.y.mul(0.81))), stormImg, TSL.smoothstep(-0.26, 0.018, ray.y))
      const probe = TSL.clamp(TSL.floor(vPoint.xz.div(120).add(TSL.vec2(5, 4))), TSL.vec2(0), TSL.vec2(9, 7))
      const dRow = probe.x.add(probe.y.mul(10)).add(0.5).div(80)
      const dProbe = uDistrict.sample(TSL.vec2(az, dRow)).rgb
      const cityMix = TSL.mix(groundImg, TSL.mix(groundImg, dProbe, 0.35).add(dProbe.mul(0.22).mul(TSL.float(1).sub(daylight))), TSL.smoothstep(0, 1, uDetail.mul(0.5).add(daylight)))
      return TSL.mix(cityMix, clouds.mul(1.15), daylight.mul(0.65)).mul(TSL.float(1).sub(TSL.smoothstep(180, 720, range).mul(0.2)))
    }
    const nfTenants = (uv, fw, seed, clockTime, hotel, variation) => {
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
    }

    material = new WebGPU.MeshBasicNodeMaterial({ fog: true })
    material.colorNode = TSL.Fn(() => {
      const range = TSL.distance(TSL.cameraPosition, vPoint)
      const diffuse = TSL.max(0.0, TSL.dot(vFace, uSun))
      const vis = TSL.smoothstep(-1, 0.6, vPoint.y.sub(vFinish.z))
      const night = blueHour()
      const day = TSL.float(1).sub(uClimate.y.mul(0.76))
      const sunny = vis.mul(TSL.float(1).sub(uClimate.x.mul(0.89))).mul(TSL.float(1).sub(night))
      const skyReach = TSL.float(0.42).add(TSL.smoothstep(-1, 25, vPoint.y).mul(0.58))
      const amb = TSL.mix(TSL.vec3(0.203, 0.285, 0.375), TSL.vec3(0.215, 0.301, 0.361), uClimate.x).add(TSL.vec3(0.054, 0.064, 0.073).mul(night))
      const key = TSL.mix(TSL.vec3(1.48, 1.198, 0.83), TSL.vec3(2.36, 1.09, 0.53), uClimate.y)
      const light = amb.mul(skyReach).add(key.mul(diffuse).mul(sunny)).mul(day)
        .mul(TSL.mix(TSL.vec3(1), TSL.vec3(0.42, 0.61, 1.14), night))
        .add(TSL.vec3(0.38, 0.5, 0.83).mul(uClimate.z)).toVar()
      const nUV = vPoint.xz.sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
      const nIn = TSL.step(0, uNeonArea.z.sub(0.01)).mul(TSL.smoothstep(0, 0.01, TSL.min(TSL.min(nUV.x, nUV.y), TSL.min(TSL.float(1).sub(nUV.x), TSL.float(1).sub(nUV.y)))))
      const glow = uNeon.sample(nUV).rgb.mul(nIn).mul(uClimate.y.mul(0.85).add(0.1)).mul(TSL.float(1).sub(TSL.smoothstep(2, 18, vPoint.y)))
      light.addAssign(glow)
      const style = vFinish.x, seed = vFinish.y
      const out = TSL.vec3(0).toVar()
      const eyePre = TSL.normalize(TSL.cameraPosition.sub(vPoint))
      const rayPre = TSL.reflect(eyePre.negate(), vFace)
      const rangePre = TSL.distance(TSL.cameraPosition, vPoint)
      const fwWallX = TSL.fwidth(vWall.x).toVar()
      const cellPre = TSL.select(style.lessThan(1.5), TSL.vec2(TSL.float(0.28).add(seed.mul(0.19)), 0.78), TSL.select(style.greaterThan(1.5).and(style.lessThan(2.5)), TSL.vec2(TSL.float(0.62).add(seed.mul(0.24)), 0.61), TSL.select(style.greaterThan(4.5), TSL.vec2(1.36, 1.0), TSL.vec2(TSL.float(0.53).add(seed.mul(0.21)), 0.71))))
      const pitchPre = vWall.zw.div(TSL.max(TSL.vec2(1), TSL.floor(vWall.zw.div(cellPre).add(0.5))))
      const uvPre = vWall.xy.div(pitchPre)
      const footPre = TSL.max(TSL.fwidth(uvPre).mul(0.53), TSL.vec2(0.002)).toVar()
      const skyReflPre = reflectedSky(rayPre, rangePre).toVar()
      const outskirtsPre = uOutskirts.sample(TSL.vec2(
        vPoint.xz.x.sub(uOutskirtsArea.x).div(TSL.max(uOutskirtsArea.z, 0.001)),
        TSL.float(1).sub(vPoint.xz.y.sub(uOutskirtsArea.y).div(TSL.max(uOutskirtsArea.w, 0.001)))
      )).toVar()
      TSL.If(style.greaterThan(26.5), () => {
        const rim = TSL.float(1).sub(TSL.clamp(TSL.dot(eyePre, vFace), 0, 1))
        const p = vPoint.xz.sub(TSL.vec2(635.88, -691.64)).div(TSL.vec2(22.88, 28))
        const unit = TSL.atan(p.y, p.x).mul(0.159154943)
        const hue = TSL.float(0.5).add(TSL.cos(unit.mul(18.85).add(vPoint.y.mul(0.78))).mul(0.5))
        const prism = TSL.mix(TSL.vec3(0.094, 0.212, 0.344), TSL.vec3(0.345, 0.143, 0.214), hue.mul(0.62).add(rim.mul(0.38)))
        const event = TSL.mix(TSL.vec3(0.02, 0.048, 0.26), TSL.vec3(0.34, 0.059, 0.145), hue)
        const dusk = TSL.smoothstep(0.38, 0.99, uClimate.y)
        out.assign(TSL.mix(prism.mul(light).add(TSL.mix(TSL.vec3(0.028, 0.046, 0.087), TSL.vec3(0.18, 0.2, 0.24), TSL.max(0, vFace.y))), event.mul(TSL.float(0.44).add(TSL.max(0, vFace.y).mul(0.69))), dusk))
      }).ElseIf(vFace.y.greaterThan(0.5), () => {
        const roof = light.mul(TSL.mix(TSL.vec3(0.16, 0.18, 0.20), TSL.vec3(0.28, 0.26, 0.24), seed)).toVar()
        TSL.If(style.lessThan(5.5).and(vPoint.z.lessThan(-451)).and(uOutskirtsArea.z.greaterThan(0)), () => {
          const oUV = vPoint.xz.sub(uOutskirtsArea.xy).div(uOutskirtsArea.zw)
          const cov = TSL.smoothstep(0, 0.012, TSL.min(TSL.min(oUV.x, oUV.y), TSL.min(TSL.float(1).sub(oUV.x), TSL.float(1).sub(oUV.y))))
          roof.assign(TSL.mix(roof, TSL.clamp(outskirtsPre.rgb.mul(TSL.vec3(1.27, 1.23, 1.24)), TSL.vec3(0.023), TSL.vec3(0.61)).mul(light), TSL.mix(0.14, 0.86, TSL.smoothstep(74, 236, range)).mul(cov).mul(outskirtsPre.a)))
        })
        out.assign(roof)
      }).ElseIf(style.greaterThan(5.5), () => {
        out.assign(light.mul(TSL.mix(TSL.vec3(0.14, 0.16, 0.18), TSL.vec3(0.25, 0.25, 0.23), seed)))
      }).Else(() => {
        const tower = style.lessThan(1.5)
        const apt = style.greaterThan(1.5).and(style.lessThan(2.5))
        const pod = style.greaterThan(4.5)
        const lobby = vPoint.y.lessThan(1.04).and(vPoint.y.greaterThanEqual(-1.1))
        const uv = uvPre
        const foot = footPre
        const detail = TSL.float(1).sub(TSL.smoothstep(0.28, 0.89, TSL.max(foot.x, foot.y)))
        const edge = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(uv).sub(0.5)))
        const hue = TSL.fract(seed.mul(75.7)), banding = TSL.fract(seed.mul(29.32))
        const sill = TSL.select(lobby, 0.042, TSL.select(tower, TSL.float(0.035).add(banding.mul(0.071)), TSL.select(apt, 0.141, TSL.select(pod, 0.134, TSL.float(0.1).add(banding.mul(0.061))))))
        const trim = TSL.select(lobby, 0.041, TSL.select(tower, TSL.float(0.018).add(hue.mul(0.03)), TSL.select(apt, TSL.float(0.09).add(seed.mul(0.044)), TSL.select(pod, 0.035, TSL.float(0.057).add(hue.mul(0.064))))))
        const frame = TSL.max(lineFn(edge.x, trim, foot.x), lineFn(edge.y, sill, foot.y))
        const glass = TSL.mix(TSL.float(1).sub(trim.mul(2)).mul(TSL.float(1).sub(sill.mul(2))), TSL.float(1).sub(frame), detail)
        const frameMetal = TSL.mix(TSL.vec3(0.077, 0.086, 0.101), TSL.vec3(0.53, 0.51, 0.46), TSL.fract(seed.mul(17.37)))
        const stone = TSL.select(tower.or(lobby), frameMetal.mul(TSL.float(0.55).add(seed.mul(0.4))), TSL.mix(TSL.vec3(0.55, 0.64, 0.65), TSL.vec3(0.68, 0.57, 0.49), hue))
        const nv = TSL.clamp(TSL.dot(eyePre, vFace), 0, 1)
        const fresnel = TSL.pow(TSL.float(1).sub(nv), 5.0)
        const tint = TSL.mix(TSL.vec3(0.45, 0.65, 0.85), TSL.vec3(0.75, 0.78, 0.80), hue)
        const refl = skyReflPre.mul(TSL.mix(tint, TSL.vec3(0.94), fresnel))
          .mul(TSL.float(0.51).add(TSL.smoothstep(-1, 25, vPoint.y).mul(0.49)))
        const sunHit = TSL.max(0, TSL.dot(rayPre, uSun))
        const reflSun = refl.add(TSL.mix(TSL.vec3(1, 0.89, 0.67), TSL.vec3(1, 0.4, 0.15), uClimate.y).mul(TSL.pow(sunHit, 86).mul(0.69).add(TSL.pow(sunHit, 1321).mul(16))).mul(vis))
        const dusk = TSL.smoothstep(0.42, 0.92, uClimate.y)
        const stormLit = TSL.smoothstep(0.55, 0.98, uClimate.x).mul(TSL.float(1).sub(dusk))
        const occupied = nfTenants(uv, foot, seed, uTime, TSL.select(apt, 1, 0), hash21(TSL.floor(uv).add(TSL.floor(seed.mul(111)))))
        const room = TSL.mix(TSL.vec3(0.051).add(uClimate.x.mul(0.024)), occupied.mul(TSL.select(apt, 0.63, TSL.select(tower, 0.93, 0.67))).mul(TSL.float(0.57).add(hue.mul(0.75))), TSL.max(dusk, stormLit.mul(0.78)))
        const coat = TSL.select(apt, 0.14, TSL.select(lobby, 0.201, TSL.select(tower, TSL.float(0.38).add(banding.mul(0.28)), 0.38)))
        const winCol = TSL.mix(room, reflSun, TSL.mix(coat, 0.96, fresnel))
        const face = TSL.mix(winCol, stone.mul(light), TSL.float(1).sub(glass)).toVar()
        const trimCol = TSL.select(seed.greaterThan(0.63), TSL.vec3(1.0, 0.44, 0.19), TSL.vec3(0.35, 0.74, 1.0))
        const evening = TSL.float(0.021).add(uClimate.y.mul(0.72)).add(uClimate.x.mul(0.08)).add(TSL.smoothstep(0.55, 0.98, uClimate.x).mul(0.26))
        const border = TSL.min(vWall.x, vWall.z.sub(vWall.x))
        const corner = lineFn(border, TSL.select(tower, 0.031, 0.053), TSL.max(0.006, fwWallX.mul(0.42)))
        TSL.If(tower.and(seed.greaterThan(0.55)), () => { face.addAssign(trimCol.mul(corner).mul(evening).mul(0.57)) })
        TSL.If(lobby, () => {
          face.addAssign(TSL.vec3(1, 0.68, 0.38).mul(lineFn(TSL.abs(TSL.fract(uv.y).sub(0.095)), 0.02, foot.y)).mul(evening.add(0.15)).mul(0.9))
        })
        out.assign(face)
      })
      return TSL.max(out.add(glow.mul(0.055)), TSL.vec3(0))
    })()
    material.uniforms = uniforms
    scene.userData.breachField?.patchNode?.(material, 'vPoint', 'vFinish.x>5.5')
  } else {
    material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, fog:true })
    scene.userData.breachField?.patch(material,'vPoint','vFinish.x>5.5')
  }
  const shadows = streetShadows(group)
  const plant = []
  const structures = closeStructures(group,material)
  const ready = new Set()
  for (const {shell, detail, district} of districts()) {
    const buildings = new Mesh(shell, material)
    buildings.userData.surveyDistrict = district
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
  scene.add(group)
  return {
    // Survey districts use the same environment probes and interior sheets.
    // The skyline owns the resources, including their eventual disposal.
    uniforms,
    // Long, low districts often pass the sphere test entirely outside the
    // frame. Cull their fixed world bounds for the main pass only. Restore
    // visibility before the next reflection or district swap.
    clip(camera) {
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for (const mesh of tiles) {
        if (!mesh.visible || frustum.intersectsBox(mesh.geometry.boundingBox)) continue
        mesh.visible=false
        hidden.push(mesh)
      }
    },
    restore() {
      for (const mesh of hidden) mesh.visible=true
      hidden.length=0
    },
    onReady(id, visible = true) {
      // Restore skyline proxies when leaving a flight-only district
      if (!visible) {
        if (!ready.delete(id)) return
        for (const mesh of group.children) {
          if (mesh.userData.surveyDistrict === id) mesh.visible = true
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
    setQuality(q) { uniforms.detailLevel.value = q },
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
      structures.update(camera,uniforms.detailLevel.value)
      for (const mesh of plant) {
        if (ready.has(mesh.userData.surveyDistrict)) continue
        setRoofRange(mesh,camera,uniforms.detailLevel.value)
      }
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
