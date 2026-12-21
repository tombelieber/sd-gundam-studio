import { slab } from './shore-slab.mjs'
import * as T from 'three'
import { orthoShader, orthoKey } from './terrain-ortho.mjs'

// The four channels store relief, flecked granite, run-off and a longer
// pattern of damp patches. They share one repeatable, mipmapped texture.
export function aggregate() {
  const n = 256
  let seed = 0xc1742a
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const bytes = new Uint8Array(n * n * 4)
  const random = Float32Array.from({ length: n * n }, noise)
  const fetch = (x, y) => random[(x & 255) + (y & 255) * n]
  const mix = (a, b, u) => a + (b - a) * u
  function sample(x, y, cell) {
    const i = x - x % cell, j = y - y % cell
    const u = (x - i) / cell, v = (y - j) / cell
    const k = u * u * (3 - 2 * u)
    return mix(mix(fetch(i, j), fetch(i + cell, j), k),
      mix(fetch(i, j + cell), fetch(i + cell, j + cell), k), v * v * (3 - 2 * v))
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x + 16 * ((y >> 4) & 1)
      const joint = Math.min(u % 32, y % 16, 32 - u % 32, 16 - y % 16)
      const grit = random[x + n * y]
      const face = fetch((u >> 5) * 29, (y >> 4) * 11)
      const chip = sample(x, y, 4)
      const depth = joint === 0 ? .48 : joint === 1 ? .17 * chip : 0
      const blemish = sample(x, y, 32) * .46 + sample(x, y, 16) * .28
        + sample(x, y, 8) * .16 + chip * .1
      const i = (x + y * n) * 4
      bytes[i] = ( .64 + grit * .093 + face * .08 - depth ) * 255
      bytes[i + 1] = ( .29 + grit * .15 + face * .26 + .26 * blemish ) * 255 * (1 - depth)
      bytes[i + 2] = ( .55 * chip + .3 * grit + .15 * blemish ) * 255
      bytes[i + 3] = blemish * 255
    }
  }
  const texture = new T.DataTexture(bytes, n, n)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

const surface = /* glsl */ `
  vec3 world = quay.xyz;
  // Substrate and quay courses are tagged explicitly so a vertical banner,
  // roof or raised ramp never inherits the shore streaks or aerial image.
  float lawn = 1. - step(.1, abs(quay.w - 1.));
  float urban = 1. - step(.1, abs(quay.w - 2.));
  float wall = 1. - step(.1, abs(quay.w - 3.));
  float walkway = 1. - step(.1, abs(quay.w - 4.));
  float roof = 1. - step(.1, abs(quay.w - 5.));
  float distanceToEye = length(vViewPosition);
  vec2 coord = mix(world.xz, vec2(world.x + world.z, world.y), wall);
  vec4 mineral = texture2D(map, vMapUv);
  float damp = texture2D(map, coord * vec2(.029,.046)).a;
  float fine = texture2D(map, coord * .29).b;
  float closeUp = 1. - smoothstep(32., 120., distanceToEye);
  float outside = smoothstep(435., 628., max(.76 * abs(world.x), abs(world.z))) * urban;
  float wetness = clamp((.82 - roughness) * 2.04, 0., 1.);
  float pools = smoothstep(.58, .78, damp * .76 + fine * .19 + .16 * wetness);
  float drip = .0;
  float paver = mineral.g * (.51 + .5 * damp + .34 * fine);
  vec2 pathUV=mix(mat2(.964,.266,-.266,.964)*world.xz*5.,vMapUv*vec2(8.,6.2),walkway);
  vec2 pixelSize=max(vec2(.0001),fwidth(pathUV));
  vec3 original = diffuseColor.rgb;
  vec3 base = original * paver;
  if (lawn > .5) {
    float growth = texture2D(map, world.xz * .103).a;
    vec4 clumps = texture2D(map, world.xz * vec2(.91,1.07));
    float blade = texture2D(map, world.xz * vec2(5.74,3.94)).b;
    float dry = smoothstep(.53,.74,.55*growth+.3*clumps.a+.15*fine);
    vec3 grass = mix(vec3(.066, .115, .044), vec3(.193, .163, .075), dry);
    grass *= .13 + .26*damp + .29*fine + .41*clumps.a + .45*clumps.b;
    grass *= .32 + .39*mineral.a + .9*blade;
    base = grass * diffuse;
  } else if (wall > .5) {
    float streak = texture2D(map, coord * vec2(.3,.023)).a;
    float weep = texture2D(map, coord * vec2(1.7,.034)).b;
    float height = world.y + .49 * (streak - .46) + .22 * (weep - .5) + .1 * (fine - .5);
    float tide = 1. - smoothstep(-2.67, -2.19, height);
    float cap = 1. - smoothstep(.05, .24, abs(world.y + 1.18));
    float foam = 1. - smoothstep(.02,.125,abs(height+2.43));
    drip = smoothstep(.57,.83, .48 * streak + .4 * weep + .12 * mineral.a);
    vec3 algae = mix(vec3(.23,.38,.31), vec3(.6,.7,.32), fine);
    base *= mix(vec3(1.), algae, tide);
    base *= 1. - .54 * drip - .37 * cap;
    base += vec3(.098,.095,.077) * foam * smoothstep(.39,.75, fine);
    base *= .67 + .61 * streak;
    wetness = max(wetness * .58, tide * .78);
  } else if (walkway > .5) {
    float transverse = vMapUv.y;
    float turn=abs(fract(pathUV.x/5.)-.5)*5.;
    float cut=1.-smoothstep(.018,.042+pixelSize.x,turn);
    float masking=1.-smoothstep(.055,.37,pixelSize.x);
    base*=1.-cut*masking*.47;
    float drain = 1. - smoothstep(.041,.048,abs(transverse-.226));
    float trim = 1. - smoothstep(.022,.027,abs(transverse-1.753));
    vec4 gravel = texture2D(map, vMapUv*vec2(5.2,6.4));
    float bevel = 1.-smoothstep(.02,.21,transverse);
    base *= (.59 + .92*gravel.b) * (1.-.75*drain-.23*trim-.49*bevel);
    base += .014*smoothstep(.18,.53,transverse)*vec3(1.,.91,.83);
  } else if (roof > .5) {
    float t = vMapUv.x * 7.;
    float rib = 1. - smoothstep(.02,.08+fwidth(t),abs(fract(t)-.5));
    base = original * (.63+.4*damp+.22*fine) * (1.-.29*rib*closeUp);
  } else if (urban > .5) {
    vec4 survey = sampleOrtho(world.xz);
    // Keep the close stone relief visible. Ground-level shots depend on
    // metre-scale paving and cannot project a neighbouring rooftop.
    float farMix = smoothstep(3.,38.,max(cameraPosition.y, distanceToEye * .31));
    base = original * (.51 + .06 * mineral.g + .05*(damp-.5));
    base *= 1. - .26 * smoothstep(.21,.84,damp);
    base *= mix(vec3(1.),vec3(.21,.35,.28),outside);
    vec3 albedo = min(survey.rgb * 1.12, vec3(.5)) * (.79 + .39 * fine);
    float chroma=max(survey.g-max(survey.r,survey.b),0.);
    vec3 substrate=mix(albedo,albedo*vec3(.64,1.05,.69),smoothstep(.003,.029,chroma));
    vec3 filtered=mix(clamp(substrate,vec3(.057),vec3(.205)),substrate,farMix);
    base = mix(base, filtered * diffuse, survey.a * (.42 + .54 * farMix));
    base*=1.-.16*outside;
  }
  if(urban+walkway>.5) {
    base=apConcourse(base,pathUV,pixelSize,wetness,damp,fine);
  }
  base *= 1. - (.12 + .25 * pools) * wetness;
  diffuseColor.rgb = base;
`

export function masonry(texture, ortho) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const mat = new WebGPU.MeshStandardNodeMaterial({
      bumpMap: texture, bumpScale: 0.028, vertexColors: true, roughness: 0.84, side: T.DoubleSide
    })
    mat.customProgramCacheKey = () => 'quay-stone-' + orthoKey(ortho)
    const uMap = TSL.texture(texture)
    const inner = ortho?.texture ? ortho : ortho?.outer
    const outer = ortho?.texture && ortho?.outer?.texture ? ortho.outer : null
    const sampleLayer = (layer, xz) => {
      const z0 = layer.texture.flipY ? layer.south : layer.north
      const sx = 1 / (layer.east - layer.west)
      const sy = (layer.texture.flipY ? -1 : 1) / (layer.south - layer.north)
      const uv = xz.sub(TSL.vec2(layer.west, z0)).mul(TSL.vec2(sx, sy))
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const g = TSL.texture(layer.texture).sample(uv).level(0)
      return TSL.vec4(g.rgb, g.a.mul(TSL.smoothstep(0.0, 0.012, TSL.min(border.x, border.y))))
    }
    const sampleOrtho = (xz) => {
      if (!inner?.texture) return TSL.vec4(0)
      if (!outer) return sampleLayer(inner, xz)
      const c = sampleLayer(inner, xz), h = sampleLayer(outer, xz)
      const fw = h.a.mul(TSL.float(1).sub(c.a)), w = c.a.add(fw)
      return TSL.vec4(c.rgb.mul(c.a).add(h.rgb.mul(fw)).div(TSL.max(0.0001, w)), w)
    }
    const apH = (p) => {
      const r = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.103, 0.0973)).add(TSL.vec3(0.19, 0.37, 0.73))).toVar()
      r.addAssign(TSL.dot(r, r.yzx.add(33.33)))
      return TSL.fract(r.x.add(r.y).mul(r.z))
    }
    const apConcourse = (base, q, fw, wet, damp, grit) => {
      const row = TSL.floor(q.y.div(2.6))
      const size = TSL.vec2(TSL.mix(3.7, 4.7, apH(TSL.vec2(row, 11))), 2.6)
      const p = q.div(size).toVar()
      p.x.addAssign(TSL.fract(row.mul(0.5)).add(apH(TSL.vec2(row, 19)).sub(0.5).mul(0.24)))
      const id = TSL.floor(p), f = p.sub(id)
      const s = f.sub(TSL.step(0.5, f)).mul(size), a = TSL.abs(s)
      const keep = TSL.vec2(1).sub(TSL.smoothstep(size.mul(0.18), size.mul(0.45), fw))
      const hp = apH(id)
      const major = TSL.step(TSL.vec2(0.68, 0.64), TSL.vec2(apH(TSL.vec2(TSL.floor(p.x.add(0.5)), id.y.add(37))), apH(TSL.vec2(TSL.floor(p.y.add(0.5)), 53))))
      const hw = TSL.mix(TSL.vec2(0.013), TSL.vec2(0.027, 0.029), major)
      const g = TSL.vec2(1).sub(TSL.smoothstep(TSL.max(hw.sub(fw.mul(0.75)), 0), hw.add(fw.mul(0.75)), a)).mul(hw.mul(2).div(hw.mul(2).add(fw))).mul(keep)
      const b = TSL.smoothstep(hw, hw.add(0.015), a).mul(TSL.vec2(1).sub(TSL.smoothstep(hw.add(0.018), hw.add(0.072), a))).mul(TSL.sign(s)).mul(TSL.vec2(1).sub(TSL.smoothstep(0.012, 0.085, fw)))
      const exposure = hp.sub(0.5).mul(0.22).add(TSL.smoothstep(0.8, 0.97, hp).add(TSL.smoothstep(0.03, 0.2, hp)).sub(1).mul(0.092))
      const seam = TSL.max(g.x, g.y).mul(TSL.float(0.84).add(grit.mul(0.32)))
      const wear = damp.sub(0.5).mul(0.26).add(grit.sub(0.5).mul(0.14))
      const shift = TSL.vec3(0.042, 0.008, -0.045).mul(hp.sub(0.5))
      const fin = TSL.vec3(exposure.add(wear)).add(shift).sub(TSL.vec3(wet.mul(0.13).mul(TSL.float(1.32).sub(damp))))
      return TSL.select(TSL.max(fw.x, fw.y).greaterThan(2.2), base, base.mul(TSL.vec3(1).add(fin.mul(keep.x.mul(keep.y))).add(TSL.dot(b, TSL.vec2(0.059, 0.053)))).mul(TSL.float(1).sub(seam.mul(TSL.float(0.52).add(wet.mul(0.24))))))
    }
    const vQuay = TSL.vec4(TSL.positionGeometry, TSL.attribute('surface', 'float')).toVarying('vQuay')
    const baseUV = TSL.uv()
    const uRough = TSL.materialRoughness
    const evalMasonry = TSL.Fn(() => {
      const world = vQuay.xyz
      const lawn = TSL.float(1).sub(TSL.step(0.1, TSL.abs(vQuay.w.sub(1))))
      const urban = TSL.float(1).sub(TSL.step(0.1, TSL.abs(vQuay.w.sub(2))))
      const wall = TSL.float(1).sub(TSL.step(0.1, TSL.abs(vQuay.w.sub(3))))
      const walkway = TSL.float(1).sub(TSL.step(0.1, TSL.abs(vQuay.w.sub(4))))
      const roof = TSL.float(1).sub(TSL.step(0.1, TSL.abs(vQuay.w.sub(5))))
      const distEye = TSL.length(TSL.positionView)
      const coord = TSL.mix(world.xz, TSL.vec2(world.x.add(world.z), world.y), wall)
      const mineral = uMap.sample(baseUV).toVar()
      const damp = uMap.sample(coord.mul(TSL.vec2(0.029, 0.046))).a.toVar()
      const fine = uMap.sample(coord.mul(0.29)).b.toVar()
      const closeUp = TSL.float(1).sub(TSL.smoothstep(32.0, 120.0, distEye))
      const outside = TSL.smoothstep(435.0, 628.0, TSL.max(TSL.abs(world.x).mul(0.76), TSL.abs(world.z))).mul(urban)
      const wetness = TSL.clamp(TSL.float(0.82).sub(uRough).mul(2.04), 0, 1).toVar()
      const pools = TSL.smoothstep(0.58, 0.78, damp.mul(0.76).add(fine.mul(0.19)).add(wetness.mul(0.16)))
      const drip = TSL.float(0).toVar()
      const paver = mineral.g.mul(TSL.float(0.51).add(damp.mul(0.5)).add(fine.mul(0.34)))
      const pRot = TSL.vec2(world.x.mul(0.964).add(world.z.mul(-0.266)), world.x.mul(0.266).add(world.z.mul(0.964))).mul(5)
      const pathUV = TSL.mix(pRot, baseUV.mul(TSL.vec2(8, 6.2)), walkway)
      const px = TSL.max(TSL.vec2(0.0001), TSL.fwidth(pathUV)).toVar()
      const fwRoofT = TSL.fwidth(baseUV.x.mul(7)).toVar()
      const growthPre = uMap.sample(world.xz.mul(0.103)).level(0).a.toVar()
      const clumpsPre = uMap.sample(world.xz.mul(TSL.vec2(0.91, 1.07))).level(0).toVar()
      const bladePre = uMap.sample(world.xz.mul(TSL.vec2(5.74, 3.94))).level(0).b.toVar()
      const streakPre = uMap.sample(coord.mul(TSL.vec2(0.3, 0.023))).level(0).a.toVar()
      const weepPre = uMap.sample(coord.mul(TSL.vec2(1.7, 0.034))).level(0).b.toVar()
      const gravelPre = uMap.sample(baseUV.mul(TSL.vec2(5.2, 6.4))).level(0).toVar()
      const surveyPre = sampleOrtho(world.xz).toVar()
      const orig = TSL.vertexColor().rgb
      const base = orig.mul(paver).toVar()
      TSL.If(lawn.greaterThan(0.5), () => {
        const growth = growthPre
        const clumps = clumpsPre
        const blade = bladePre
        const dry = TSL.smoothstep(0.53, 0.74, growth.mul(0.55).add(clumps.a.mul(0.3)).add(fine.mul(0.15)))
        const grass = TSL.mix(TSL.vec3(0.066, 0.115, 0.044), TSL.vec3(0.193, 0.163, 0.075), dry)
          .mul(TSL.float(0.13).add(damp.mul(0.26)).add(fine.mul(0.29)).add(clumps.a.mul(0.41)).add(clumps.b.mul(0.45)))
          .mul(TSL.float(0.32).add(mineral.a.mul(0.39)).add(blade.mul(0.9)))
        base.assign(grass.mul(TSL.materialColor.rgb))
      }).ElseIf(wall.greaterThan(0.5), () => {
        const streak = streakPre
        const weep = weepPre
        const height = world.y.add(streak.sub(0.46).mul(0.49)).add(weep.sub(0.5).mul(0.22)).add(fine.sub(0.5).mul(0.1))
        const tide = TSL.float(1).sub(TSL.smoothstep(-2.67, -2.19, height))
        const cap = TSL.float(1).sub(TSL.smoothstep(0.05, 0.24, TSL.abs(world.y.add(1.18))))
        const foam = TSL.float(1).sub(TSL.smoothstep(0.02, 0.125, TSL.abs(height.add(2.43))))
        drip.assign(TSL.smoothstep(0.57, 0.83, streak.mul(0.48).add(weep.mul(0.4)).add(mineral.a.mul(0.12))))
        const algae = TSL.mix(TSL.vec3(0.23, 0.38, 0.31), TSL.vec3(0.6, 0.7, 0.32), fine)
        base.mulAssign(TSL.mix(TSL.vec3(1), algae, tide))
        base.mulAssign(TSL.float(1).sub(drip.mul(0.54)).sub(cap.mul(0.37)))
        base.addAssign(TSL.vec3(0.098, 0.095, 0.077).mul(foam).mul(TSL.smoothstep(0.39, 0.75, fine)))
        base.mulAssign(TSL.float(0.67).add(streak.mul(0.61)))
        wetness.assign(TSL.max(wetness.mul(0.58), tide.mul(0.78)))
      }).ElseIf(walkway.greaterThan(0.5), () => {
        const tr = baseUV.y
        const turn = TSL.abs(TSL.fract(pathUV.x.div(5)).sub(0.5)).mul(5)
        const cut = TSL.float(1).sub(TSL.smoothstep(0.018, px.x.add(0.042), turn))
        const masking = TSL.float(1).sub(TSL.smoothstep(0.055, 0.37, px.x))
        base.mulAssign(TSL.float(1).sub(cut.mul(masking).mul(0.47)))
        const drain = TSL.float(1).sub(TSL.smoothstep(0.041, 0.048, TSL.abs(tr.sub(0.226))))
        const trim = TSL.float(1).sub(TSL.smoothstep(0.022, 0.027, TSL.abs(tr.sub(1.753))))
        const gravel = gravelPre
        const bevel = TSL.float(1).sub(TSL.smoothstep(0.02, 0.21, tr))
        base.mulAssign(TSL.float(0.59).add(gravel.b.mul(0.92)).mul(TSL.float(1).sub(drain.mul(0.75)).sub(trim.mul(0.23)).sub(bevel.mul(0.49))))
        base.addAssign(TSL.vec3(1, 0.91, 0.83).mul(TSL.smoothstep(0.18, 0.53, tr).mul(0.014)))
      }).ElseIf(roof.greaterThan(0.5), () => {
        const t = baseUV.x.mul(7)
        const rib = TSL.float(1).sub(TSL.smoothstep(0.02, fwRoofT.add(0.08), TSL.abs(TSL.fract(t).sub(0.5))))
        base.assign(orig.mul(TSL.float(0.63).add(damp.mul(0.4)).add(fine.mul(0.22))).mul(TSL.float(1).sub(rib.mul(closeUp).mul(0.29))))
      }).ElseIf(urban.greaterThan(0.5), () => {
        const survey = surveyPre
        const farMix = TSL.smoothstep(3.0, 38.0, TSL.max(TSL.cameraPosition.y, distEye.mul(0.31)))
        base.assign(orig.mul(TSL.float(0.51).add(mineral.g.mul(0.06)).add(damp.sub(0.5).mul(0.05))))
        base.mulAssign(TSL.float(1).sub(TSL.smoothstep(0.21, 0.84, damp).mul(0.26)))
        base.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.21, 0.35, 0.28), outside))
        const albedo = TSL.min(survey.rgb.mul(1.12), TSL.vec3(0.5)).mul(TSL.float(0.79).add(fine.mul(0.39)))
        const chroma = TSL.max(survey.g.sub(TSL.max(survey.r, survey.b)), 0)
        const substrate = TSL.mix(albedo, albedo.mul(TSL.vec3(0.64, 1.05, 0.69)), TSL.smoothstep(0.003, 0.029, chroma))
        const filtered = TSL.mix(TSL.clamp(substrate, TSL.vec3(0.057), TSL.vec3(0.205)), substrate, farMix)
        base.assign(TSL.mix(base, filtered.mul(TSL.materialColor.rgb), survey.a.mul(TSL.float(0.42).add(farMix.mul(0.54)))))
        base.mulAssign(TSL.float(1).sub(outside.mul(0.16)))
      })
      TSL.If(urban.add(walkway).greaterThan(0.5), () => {
        base.assign(apConcourse(base, pathUV, px, wetness, damp, fine))
      })
      base.mulAssign(TSL.float(1).sub(TSL.float(0.12).add(pools.mul(0.25)).mul(wetness)))
      const rgh = TSL.mix(0.85, 0.44, wetness).add(fine.sub(0.5).mul(0.17)).sub(pools.mul(wetness).mul(0.27))
      const rghOut = TSL.max(
        TSL.max(TSL.max(rgh, TSL.max(outside, lawn).mul(0.93)), urban.mul(0.44).add(walkway.mul(0.31))),
        TSL.float(0.18).add(wall.mul(0.28)).add(drip.mul(0.24))
      )
      return TSL.vec4(base, rghOut)
    })()
    mat.colorNode = evalMasonry.rgb
    mat.roughnessNode = evalMasonry.a
    return mat
  }
  const mat = new T.MeshStandardMaterial({
    map: texture, bumpMap: texture, bumpScale: .028, vertexColors: true,
    roughness: .84, side: T.DoubleSide,
  })
  mat.customProgramCacheKey = () => 'quay-stone-' + orthoKey(ortho)
  mat.onBeforeCompile = shader => {
    orthoShader(shader, ortho)
    const coords = 'varying vec4 quay;\n'
    shader.vertexShader = 'attribute float surface;\n' + coords + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nquay=vec4(position,surface);')
    shader.fragmentShader = coords + slab + shader.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + surface)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(.85, .44, wetness) + .17 * (fine - .5);
        roughnessFactor -= .27 * pools * wetness;
        roughnessFactor = max(roughnessFactor, max(outside, lawn) * .93);
        roughnessFactor = max(roughnessFactor,.44*urban+.31*walkway);
        roughnessFactor = max(roughnessFactor, .18 + .28 * wall + .24 * drip);
      `).replace('#include <normal_fragment_maps>', `
        vec3 uncut = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(uncut, normal, closeUp * (1.-lawn-roof) * max(.06,.91 - .58*pools - .59*walkway)));
      `)
  }
  return mat
}
