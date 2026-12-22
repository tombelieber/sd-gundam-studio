import * as T from 'three'
import { reflectedLettering } from './roads-projectors.mjs'
import { shopLight } from './roads-lighting.mjs'
import { localReflection } from './roads-reflection.mjs'
import { pavement, stripeHelpers } from './roads-paint.mjs'
import { streetLight } from './roads-rain.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

export function asphalt(lighting,facades) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => {
      const n = TSL.texture(box?.value ?? dummy)
      if (box) {
        Object.defineProperty(n, '_value', {
          configurable: true,
          get() { return box.value ?? dummy },
          set() {},
        })
      }
      return n
    }
    const uWet = uSync(lighting.uniforms.uRoadWet, 0)
    const uNight = uSync(lighting.uniforms.uRoadNight, 0)
    const uQual = uSync(lighting.uniforms.uRoadQuality, 2)
    const uRain = uSync(lighting.uniforms.uRoadRain, 0)
    const uTime = uSync(lighting.uniforms.uRoadTime, 0)
    const uShops = uSync(lighting.uniforms.uRoadShops, 0)
    const uRect = uSync(lighting.uniforms.uRoadRect, new T.Vector4(0, 0, 1, 1))
    const uGrain = texSync(lighting.uniforms.uRoadGrain)
    const uNeon = texSync(lighting.uniforms.uRoadNeon)
    const uStreetMap = texSync({ value: facades })
    const uPaved = TSL.uniform(lighting.uniforms.uPaved?.value ? 1 : 0)
    if (lighting.uniforms.uPaved) uPaved.onUpdate(() => { uPaved.value = lighting.uniforms.uPaved.value ? 1 : 0; return uPaved.value }, TSL.NodeUpdateType.OBJECT)

    const vLane = TSL.attribute('lane', 'vec4').toVarying('vRmLane')
    const vPool = TSL.attribute('lightPool', 'vec4').toVarying('vRmPool')
    const vWalk = TSL.attribute('crossing', 'vec4').toVarying('vRmWalk')
    const vCentre = TSL.attribute('centre', 'float').toVarying('vRmCentre')
    const vRoad = TSL.positionGeometry.toVarying('vRmRoad')
    const lineInk = TSL.Fn(([d, hw, aa]) => TSL.float(1).sub(TSL.smoothstep(hw.sub(aa), hw.add(aa), TSL.abs(d))))
      .setLayout({ name: 'rmLineInk', type: 'float', inputs: [{ name: 'd', type: 'float' }, { name: 'hw', type: 'float' }, { name: 'aa', type: 'float' }] })
    const streetIrr = tslLocalFn(TSL, ([pt]) => {
      const uv = pt.sub(uRect.xy).div(uRect.zw)
      const b = TSL.min(uv, TSL.vec2(1).sub(uv))
      const e = TSL.smoothstep(0, 0.006, TSL.min(b.x, b.y))
      return TSL.select(e.mul(uShops).lessThan(0.001), TSL.vec3(0), uNeon.sample(uv).level(0).rgb.mul(e))
    }, { name: 'rmStreetIrr', type: 'vec3', inputs: [{ name: 'pt', type: 'vec2' }] })
    const evalRoad = tslLocalFn(TSL, ([laneV, poolV, walkV, centreV, roadV, fp]) => {
      const s = laneV.y, lanes = laneV.z
      const edge = TSL.min(laneV.x, TSL.float(1).sub(laneV.x)).mul(laneV.w)
      const across = laneV.x.mul(TSL.abs(lanes))
      const strip = TSL.abs(TSL.fract(across.add(0.5)).sub(0.5))
      const ground = roadV.xz
      const aa = TSL.clamp(fp.mul(0.46), 0.002, 0.051)
      const detail = TSL.float(1).sub(TSL.smoothstep(0.092, 0.38, fp))
      const macro = TSL.float(1).sub(TSL.smoothstep(0.014, 0.082, fp))
      const laneUV = TSL.vec2(s, laneV.x.mul(laneV.w))
      const fleck = TSL.fract(TSL.fract(TSL.dot(TSL.floor(ground.mul(121)), TSL.vec2(0.0671, 0.00583))).mul(52.982))
      const grain = TSL.float(0.234).toVar(), stain = TSL.float(0.234).toVar(), pepper = TSL.float(0.234).toVar(), crust = TSL.float(0.234).toVar()
      TSL.If(uPaved.greaterThan(0.5), () => {
        grain.assign(uGrain.sample(ground.mul(0.317)).level(0).g)
        stain.assign(uGrain.sample(TSL.vec2(ground.x.sub(ground.y), ground.x.add(ground.y)).mul(0.067)).level(0).g)
        TSL.If(uQual.greaterThan(0.5).and(detail.greaterThan(0.001)), () => {
          pepper.assign(uGrain.sample(ground.mul(1.113)).level(0).g)
          crust.assign(uGrain.sample(laneUV.mul(TSL.vec2(0.115, 0.797))).level(0).g)
        })
      })
      const breakup = TSL.vec2(grain, stain).sub(0.234)
      const aggregate = TSL.vec2(pepper, crust).sub(0.234)
      const grit = aggregate.x.mul(0.81).add(macro.mul(fleck.sub(0.5)).mul(0.096))
      const wear = TSL.clamp(TSL.float(1).add(breakup.x.mul(1.21)).add(breakup.y.mul(0.76)).add(grit.mul(1.66)), 0.63, 1.41)
      const roadWet = TSL.smoothstep(0.43, 0.91, uWet)
      const drift = TSL.sin(s.mul(1.38).add(TSL.floor(across).mul(3.1))).mul(0.014).add(TSL.sin(s.mul(0.51)).mul(0.013)).add(aggregate.y.mul(0.091))
      const track = TSL.abs(TSL.abs(TSL.fract(across.add(drift)).sub(0.5)).sub(0.22))
      const groove = TSL.float(1).sub(TSL.smoothstep(0.029, 0.113, track)).mul(detail)
      const rough = breakup.y.mul(0.7).add(breakup.x.mul(0.31)).add(aggregate.y.mul(0.41))
      const standing = TSL.smoothstep(-0.057, 0.108, rough.add(roadWet.mul(0.071)).add(groove.mul(0.01)).sub(0.038))
      const film = TSL.float(0.049).add(roadWet.mul(0.96)).mul(TSL.float(0.184).add(standing.mul(0.816))).toVar()
      const rail = TSL.float(0).toVar(), coating = TSL.float(0).toVar(), gutter = TSL.float(0).toVar()
      const col = TSL.vec3(0.062, 0.071, 0.079).toVar()
      TSL.If(lanes.lessThan(-5.5), () => {
        col.assign(TSL.vec3(0.062, 0.071, 0.079))
      }).ElseIf(lanes.lessThan(0), () => {
        const base = TSL.select(lanes.lessThan(-3.5), TSL.vec3(0.091, 0.098, 0.109), TSL.select(lanes.greaterThan(-1.5), TSL.vec3(0.252, 0.236, 0.208), TSL.vec3(0.198, 0.182, 0.154))).toVar()
        const pGrid = laneUV.mul(TSL.vec2(4.1, 6.2)).add(TSL.vec2(TSL.step(0.5, TSL.fract(laneUV.y.mul(3.1))).mul(0.5), 0.5))
        const seam = TSL.abs(TSL.fract(pGrid).sub(0.5))
        const mortar = TSL.smoothstep(0.005, 0.058, TSL.min(seam.x, seam.y)).toVar()
        TSL.If(lanes.greaterThanEqual(-3.5), () => {
          const pv = TSL.fract(TSL.fract(TSL.dot(TSL.floor(pGrid), TSL.vec2(0.0713, 0.00583))).mul(52.982))
          base.mulAssign(TSL.mix(TSL.vec3(0.91, 0.90, 0.88), TSL.vec3(1.07, 1.03, 0.97), pv))
          base.assign(TSL.mix(base, TSL.vec3(0.22, 0.225, 0.232), TSL.float(1).sub(TSL.smoothstep(0.022, 0.088, edge)).mul(0.55)))
          TSL.If(lanes.greaterThan(-1.5), () => {
            const tactile = TSL.smoothstep(0.095, 0.115, edge).mul(TSL.float(1).sub(TSL.smoothstep(0.165, 0.185, edge))).mul(detail)
            base.assign(TSL.mix(base, TSL.vec3(0.30, 0.265, 0.175), tactile.mul(0.28).mul(TSL.float(0.8).add(TSL.sin(s.mul(38)).mul(0.2)))))
          })
        })
        TSL.If(lanes.lessThan(-4.5), () => {
          const slot = lineInk(edge.sub(0.122), TSL.float(0.019), TSL.float(0.01))
          rail.assign(lineInk(edge.sub(0.122), TSL.float(0.012), TSL.float(0.006)))
          base.assign(TSL.mix(TSL.mix(TSL.vec3(0.072, 0.077, 0.08), TSL.vec3(0.017, 0.022, 0.027), slot), TSL.vec3(0.46, 0.5, 0.5), rail))
          mortar.assign(TSL.float(0.9).add(TSL.step(0.16, TSL.fract(s.mul(1.14))).mul(0.1)))
        })
        col.assign(base.mul(TSL.float(0.74).add(mortar.mul(0.19)).add(grain.mul(0.12))))
        film.mulAssign(TSL.select(lanes.lessThan(-3.5), TSL.float(0.89), TSL.float(0.74).mul(TSL.float(0.82).add(mortar.mul(0.36)))))
      }).Else(() => {
        const lw = laneV.w.div(lanes)
        const inside = TSL.float(0.5).sub(strip).mul(lw)
        const joint = TSL.sin(s.mul(1.24)).mul(0.013).add(TSL.sin(s.mul(4.3)).mul(0.01)).add(aggregate.y.mul(0.086))
        const blocks = TSL.floor(s.add(breakup.x.mul(0.097)).add(laneV.x.mul(0.09)).mul(0.32))
        const seed = TSL.fract(TSL.fract(blocks.mul(0.335).add(TSL.floor(across).mul(0.5219))).mul(81.32))
        const seal = lineInk(inside.sub(0.161).sub(joint), TSL.float(0.003), TSL.float(0.004)).mul(TSL.step(0.75, seed))
        const rut = groove.mul(TSL.float(0.145).add(TSL.step(0.3, seed).mul(0.081))).add(lineInk(track.sub(0.032), TSL.float(0.009), TSL.float(0.009)).mul(detail).mul(0.063))
        const mottled = breakup.x.mul(0.19).add(breakup.y.mul(1.11)).add(aggregate.y.mul(0.66)).add(seed.sub(0.5).mul(0.089))
        const surf = TSL.mix(TSL.vec3(0.071, 0.08, 0.088), TSL.vec3(0.077, 0.074, 0.067), TSL.smoothstep(0.04, 0.15, mottled))
          .mul(TSL.float(1).add(mottled).sub(rut).sub(seal.mul(macro).mul(0.37))).toVar()
        const curb = TSL.float(1).sub(TSL.smoothstep(0.044, 0.072, edge)).mul(detail)
        const slots = lineInk(TSL.fract(s.mul(0.134)).sub(0.5), TSL.float(0.016), TSL.float(0.004))
        const grate = TSL.float(1).sub(TSL.smoothstep(0.045, 0.061, edge)).mul(slots)
        surf.assign(TSL.mix(surf, TSL.vec3(0.129, 0.13, 0.13), curb))
        surf.mulAssign(TSL.float(1).sub(grate.mul(detail).mul(TSL.float(0.57).add(TSL.step(0.36, TSL.fract(s.mul(37))).mul(0.34)))))
        gutter.assign(curb)
        const dash = lineInk(TSL.fract(s.mul(0.417)).sub(0.5), TSL.float(0.163), TSL.float(0.009))
        const laneLine = lineInk(strip.mul(lw), TSL.float(0.012), aa).mul(dash).mul(TSL.step(0.17, edge)).toVar()
        TSL.If(centreV.greaterThan(0.001), () => {
          const divider = TSL.abs(laneV.x.sub(centreV)).mul(laneV.w)
          TSL.If(divider.lessThan(0.082), () => { laneLine.assign(lineInk(divider.sub(0.031), TSL.float(0.011), aa)) })
        })
        const amber = TSL.max(lineInk(edge.sub(0.083), TSL.float(0.012), aa), TSL.select(lanes.greaterThan(1), lineInk(edge.sub(0.13), TSL.float(0.011), aa), 0)).toVar()
        const white = laneLine.toVar()
        const dTo = TSL.abs(s.sub(TSL.abs(walkV))).add(TSL.step(TSL.abs(walkV), TSL.vec4(0.001)).mul(1e4))
        const f1 = TSL.select(dTo.x.lessThan(dTo.y), TSL.vec2(dTo.x, walkV.x), TSL.vec2(dTo.y, walkV.y))
        const f2 = TSL.select(dTo.z.lessThan(dTo.w), TSL.vec2(dTo.z, walkV.z), TSL.vec2(dTo.w, walkV.w))
        const marker = TSL.select(f1.x.lessThan(f2.x), f1.y, f2.y)
        TSL.If(TSL.abs(marker).greaterThan(0.001).and(edge.greaterThan(0.142)), () => {
          const ahead = TSL.select(centreV.greaterThan(0.001).and(laneV.x.greaterThan(centreV)), TSL.abs(marker).sub(s), s.sub(TSL.abs(marker)))
          const walk = lineInk(ahead, TSL.float(0.387), aa)
          const bands = lineInk(TSL.fract(across.mul(3.5)).sub(0.5), TSL.float(0.238), TSL.min(0.168, aa.mul(4.7)))
          white.mulAssign(TSL.step(0.57, TSL.abs(ahead)))
          TSL.If(marker.greaterThan(0), () => { amber.assign(TSL.max(amber, walk.mul(bands))) })
            .Else(() => { white.assign(TSL.max(white, walk.mul(bands))) })
          white.assign(TSL.max(white, lineInk(ahead.sub(0.624), TSL.float(0.031), aa)))
          TSL.If(ahead.greaterThan(1.03).and(ahead.lessThan(2.56)), () => {
            const shaft = lineInk(inside, TSL.float(0.032), aa).mul(lineInk(ahead.sub(2.144), TSL.float(0.325), aa))
            const wing = TSL.clamp(ahead.sub(1.37).mul(0.36), 0, 0.138)
            const arrow = TSL.step(1.37, ahead).mul(lineInk(inside, wing, aa)).mul(TSL.step(ahead, TSL.float(1.776).add(inside.mul(0.83))))
            white.assign(TSL.max(white, TSL.max(arrow, shaft)))
          })
        })
        const age = grain.add(grit.mul(0.74)).add(aggregate.y.mul(0.62)).sub(groove.mul(0.06)).add(seed.sub(0.5).mul(0.047))
        const flake = TSL.smoothstep(0.096, 0.25, age)
        coating.assign(TSL.max(white, amber).mul(detail).mul(TSL.float(0.28).add(flake.mul(0.59))))
        const ink = TSL.mix(TSL.vec3(0.643, 0.651, 0.623), TSL.vec3(0.81, 0.494, 0.081), TSL.step(0.001, amber))
        col.assign(TSL.mix(surf, ink, coating).mul(TSL.mix(0.55, 1.0, TSL.smoothstep(0, 0.24, edge))))
        film.mulAssign(TSL.float(1).sub(coating.mul(0.6)).sub(curb.mul(0.59)))
      })
      col.mulAssign(wear.mul(TSL.float(1).sub(roadWet.mul(0.19)).sub(film.mul(0.27))))

      const eye = TSL.cameraPosition.sub(roadV)
      const dir = TSL.normalize(eye)
      const grazing = TSL.pow(TSL.float(1).sub(TSL.clamp(dir.y, 0, 1)), 2.0)
      const near = TSL.float(1).sub(TSL.smoothstep(28, 77, TSL.length(eye)))
      const ripple = TSL.vec2(0).toVar()
      TSL.If(uQual.greaterThan(1.5).and(uRain.greaterThan(0.018)).and(near.greaterThan(0.01)), () => {
        const field = ground.mul(4.26)
        const seed = TSL.fract(TSL.fract(TSL.dot(TSL.floor(field), TSL.vec2(0.0713, 0.00583))).mul(52.982))
        const cell = TSL.fract(field).sub(0.29).sub(TSL.fract(TSL.vec2(9.1, 3.7).mul(seed)).mul(0.421))
        const tide = TSL.fract(seed.add(uTime.mul(1.7)))
        const ring = TSL.length(cell).sub(tide.mul(0.32))
        ripple.assign(cell.mul(TSL.exp(ring.mul(ring).mul(-751))).mul(TSL.float(1).sub(tide)).mul(uRain).mul(near))
      })
      const shine = breakup.add(aggregate.mul(0.69)).add(ripple)
      const flecks = TSL.clamp(TSL.float(1).add(shine.x.mul(1.42)).add(shine.y.mul(0.94)), 0.62, 1.38)
      const em = TSL.vec3(0).toVar()
      TSL.If(uNight.greaterThan(0.01).and(poolV.y.greaterThanEqual(0)).and(poolV.x.greaterThan(-0.46)).and(poolV.x.lessThan(poolV.y.add(0.46))), () => {
        const along = TSL.fract(poolV.x.add(0.5)).sub(0.5)
        const lateral = laneV.x.mul(laneV.w).sub(0.272)
        const light = TSL.exp(along.mul(along).mul(-59).sub(lateral.mul(lateral).mul(1.05)))
        const tan = TSL.normalize(poolV.zw)
        const refl = eye.xz.mul(TSL.float(1.67).div(TSL.max(0.7, eye.y)))
        const stn = poolV.x.add(TSL.dot(refl, poolV.zw))
        const side = lateral.add(TSL.dot(refl, TSL.vec2(tan.y.negate(), tan.x))).add(shine.x.mul(0.86))
        const reach = stn.sub(TSL.clamp(TSL.floor(stn.add(0.5)), 0, poolV.y))
        const sparkle = TSL.exp(reach.mul(reach).mul(-164).sub(side.mul(side).mul(8.4)))
        em.addAssign(TSL.vec3(1.0, 0.564, 0.223).mul(uNight).mul(light.mul(0.079).add(sparkle.mul(TSL.float(0.034).add(film.mul(0.66))).mul(flecks))))
      })
      TSL.If(uShops.greaterThan(0.5).and(near.greaterThan(0.001)).and(uQual.greaterThan(0.5)), () => {
        const spill = streetIrr(ground).mul(TSL.vec3(0.164, 0.158, 0.153)).toVar()
        TSL.If(uQual.greaterThan(1.5).and(eye.y.greaterThan(0)), () => {
          const bank0 = eye.xz.div(TSL.max(eye.y, 0.57))
          const bank = bank0.mul(TSL.min(1, TSL.float(3.21).div(TSL.max(0.01, TSL.length(bank0)))))
          const wobble = shine.mul(TSL.float(0.57).add(grazing.mul(0.73)))
          const m0 = streetIrr(ground.sub(bank.mul(0.743)).add(wobble)).mul(0.33)
            .add(streetIrr(ground.sub(bank.mul(1.92)).add(wobble.mul(1.7))).mul(0.7))
            .add(streetIrr(ground.sub(bank.mul(2.92)).add(wobble.mul(2.32))).mul(0.43))
          const m = TSL.max(TSL.vec3(0), m0.sub(TSL.vec3(TSL.min(m0.r, TSL.min(m0.g, m0.b)).mul(0.37))))
            .mul(TSL.float(0.051).add(grazing.mul(0.27)).add(film.mul(TSL.float(0.41).add(grazing.mul(0.59)))))
          spill.addAssign(m.mul(flecks))
        })
        em.addAssign(spill.mul(near).mul(TSL.float(0.048).add(uNight.mul(0.957))).mul(TSL.float(0.84).sub(coating.mul(0.32))))
      })
      // Subtle facade-height reflection proxy on wet asphalt at high quality
      TSL.If(uQual.greaterThan(1.5).and(film.mul(near).greaterThan(0.018)).and(eye.y.greaterThan(0.08)), () => {
        const heading = TSL.normalize(TSL.vec3(dir.x.negate(), dir.y, dir.z.negate())).xz.add(shine.mul(0.048))
        const hit = uStreetMap.sample(ground.add(heading.mul(6.0)).div(TSL.vec2(1254.4, 940.8)).add(0.5)).level(0)
        const cover = TSL.step(hit.r, 0.01)
        const tower = TSL.mix(TSL.vec3(0.039, 0.063, 0.088), TSL.vec3(0.121, 0.168, 0.208), hit.b).mul(TSL.mix(1.0, 0.19, uNight))
        col.assign(TSL.mix(col, tower, TSL.float(0.14).add(grazing.mul(0.58)).mul(film).mul(cover).mul(near).mul(0.5)))
      })
      const rgh = TSL.clamp(TSL.float(0.78).sub(roadWet.mul(0.295)).sub(film.mul(0.342)).add(coating.mul(0.24)).add(gutter.mul(0.12)).add(breakup.x.mul(0.58)).add(grit.mul(0.41)).sub(groove.mul(0.065)).sub(rail.mul(0.27)), 0.119, 0.95)
      return TSL.mat3(col, em, TSL.vec3(rgh, 0, 0))
    }, {
      name: 'rmEval', type: 'mat3',
      inputs: [
        { name: 'laneV', type: 'vec4' }, { name: 'poolV', type: 'vec4' }, { name: 'walkV', type: 'vec4' },
        { name: 'centreV', type: 'float' }, { name: 'roadV', type: 'vec3' }, { name: 'fp', type: 'float' }
      ]
    })
    const res = evalRoad(vLane, vPool, vWalk, vCentre, vRoad, TSL.length(TSL.fwidth(vRoad.xz))).toVar()
    const mat = new WebGPU.MeshStandardNodeMaterial({
      roughness: 0.84, metalness: 0.03, polygonOffset: true, polygonOffsetFactor: -0.4, polygonOffsetUnits: -1
    })
    mat.colorNode = res.element(0)
    mat.emissiveNode = res.element(1)
    mat.roughnessNode = res.element(2).x
    mat.userData.uniforms = { ...lighting.uniforms, uStreetMap: { value: facades } }
    return mat
  }
  const mat = new T.MeshStandardMaterial({
    roughness:.84,metalness:.03,polygonOffset:true,polygonOffsetFactor:-.4,polygonOffsetUnits:-1
  })
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,lighting.uniforms,{uStreetMap:{value:facades}})
    const shared='varying vec4 vLane,vPool,vWalk; varying float vCentre; varying vec3 vRoad;\n'
    shader.vertexShader=shared+'attribute vec4 lane,lightPool,crossing;attribute float centre;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vLane=lane;
        vWalk=crossing;
        vCentre=centre;
        vPool=lightPool;
        vRoad=position;
      `)
    shader.fragmentShader=shared+`
      uniform float uRoadWet,uRoadNight,uRoadQuality,uRoadRain,uRoadTime;
      uniform bool uPaved;
      uniform sampler2D uRoadGrain;
      ${shopLight}
      ${reflectedLettering}
      ${stripeHelpers}
      ${localReflection}
    `+shader.fragmentShader
      .replace('#include <map_fragment>',pavement)
      .replace('#include <emissivemap_fragment>',streetLight)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=clamp(.78-.295*roadWet-.342*film+.24*coating+.12*gutter
                              +.58*breakup.x+.41*grit-.065*groove-.27*rail,.119,.95);
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 micro=(breakup+aggregate*.73)*(.31-.12*film+.14*coating);
        normal=normalize(normal+mat3(viewMatrix)*vec3(micro.x,0.,micro.y)*detail);
      `)
      .replace('#include <opaque_fragment>',`
        if (uRoadQuality>1.5) outgoingLight=roadMirror(outgoingLight,eye,film*(1.-.66*rail),shine);
        #include <opaque_fragment>
      `)
  }
  return mat
}
