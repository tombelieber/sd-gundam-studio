import { MeshStandardMaterial, Vector2, DoubleSide } from 'three'

// All inputs are in survey units, one unit per five metres. The texture
// repeats as fine mineral grain, timber fibres and elongated run-off.
const coat = /* glsl */ `
  float recipe = floor(paintAt.w + .5);
  vec3 p = paintAt.xyz;
  float dist = length(vViewPosition);
  float wet = harbourLight.x;
  float dusk = harbourLight.y;
  vec2 span = vec2(p.x + .73*p.z, p.y);
  vec2 weave = vec2(p.x + .39*p.y,p.z-.93*p.y);
  vec4 grain = texture2D(map, weave*1.51);
  float age = texture2D(map, weave*.25).a;
  float streak = texture2D(map,span*vec2(1.48,.088)).a;
  float tide = 1.-smoothstep(-2.62,-2.23,p.y + .24*(age-.5) + .08*grain.g);
  float grit = .5*(grain.b + age);
  float close = 1.-smoothstep(8.,65.,dist);
  float shine = .03;
  float polish = .69;
  float exposure = .63 + .39*grit + .12*streak;
  vec3 paint = diffuseColor.rgb;
  if (recipe == 1. || recipe == 3. || recipe == 4.) {
    // Brushed stainless steel, cast-iron mooring gear and the warmer bronze caps.
    shine = recipe == 3. ? .42 : .74;
    polish = recipe == 3. ? .55 : .27;
    paint *= .81 + .45*age;
    if (recipe == 3.) {
      float rust = smoothstep(.48,.76, .58*streak + .28*age + .14*grain.b);
      paint = mix(paint,vec3(.15,.058,.024),rust);
    }
  } else if (recipe == 2.) {
    vec2 uv = vMapUv;
    float fibre = texture2D(map,vec2(uv.x*4.,uv.y*.24)).b;
    vec2 v = uv * vec2(14.,.035);
    float line = abs(fract(v.x + age*.14 + .05*sin(uv.y*5.7))-.5);
    paint *= .64 + .46*fibre + .37*line;
  } else if (recipe == 11.) {
    // Curved blades reveal a fine midrib and striated marginal highlights.
    float fibre = texture2D(map, vMapUv * vec2(19.,.53)).b;
    float rim = 1.-smoothstep(.001,.005,abs(vMapUv.x-.005));
    paint *= .52 + .62*fibre + .35*rim;
    polish = .35;
    totalEmissiveRadiance += paint*.19;
  } else if (recipe == 5. || recipe == 10.) {
    // Ceramic salt-resisting paint with runoff accumulating below the rim.
    polish = recipe == 5. ? .48 : .27;
    float stain = smoothstep(.5,.78,streak);
    paint *= mix(vec3(.93),vec3(.49,.41,.34),stain*.6);
  } else if (recipe == 6.) {
    totalEmissiveRadiance += paint * (.23+3.02*dusk);
    paint *= .72;
  } else if (recipe == 7.) {
    // Narrow iron spikes. Fade the individual pickets into coverage at range.
    float u = vMapUv.x / .032;
    float w = fwidth(u);
    float t = abs(fract(u)-.5);
    if (w < .86 && t > .144 + .43*smoothstep(.36,.86,w)) discard;
    paint *= .48 + .51 * smoothstep(.0,.102,t);
    polish = .4;
  } else if (recipe == 8.) {
    float stripe = vMapUv.y / .034;
    float aa = min(.5,fwidth(stripe));
    float shade = smoothstep(.18-aa,.38+aa,fract(stripe));
    paint *= mix(.53, .12 + .87*shade, 1.-smoothstep(.11,.44,aa));
    polish = .48;
  } else if (recipe == 9.) {
    vec2 tiling = vMapUv / vec2(.144,.126);
    vec2 aa = max(vec2(.002),fwidth(tiling));
    vec2 grid = 1.-smoothstep(.033-aa,.045+aa,abs(fract(tiling+.5)-.5));
    float mullions = max(grid.x,grid.y) * (1.-smoothstep(.16,.8,length(aa)));
    paint = mix(paint*(.54+.45*age),vec3(.32,.35,.33),mullions);
    totalEmissiveRadiance += vec3(.45,.21,.064) * dusk * (1.-mullions) * (.3+age);
    polish = .15+.41*mullions;
    shine = .38;
  }
  exposure *= 1.-.12*wet;
  exposure *= .54 + .46*smoothstep(-2.6,-1.12,p.y);
  paint *= mix(vec3(1.),vec3(.38,.53,.32),tide);
  diffuseColor.rgb = paint * exposure;
`

export function waterlinePaint(texture) {
  const light = {value:new Vector2()}
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const uLight = TSL.uniform(light.value)
    uLight.onUpdate(() => { uLight.value = light.value; return uLight.value }, TSL.NodeUpdateType.OBJECT)
    const uMap = TSL.texture(texture)
    const vPaintAt = TSL.vec4(TSL.positionGeometry, TSL.attribute('alloy', 'float')).toVarying('vPaintAt')
    const uvBase = TSL.uv()
    const material = new WebGPU.MeshStandardNodeMaterial({ vertexColors: false, side: DoubleSide, roughness: 0.6 })
    const CoatOut = TSL.struct({ col: 'vec3', em: 'vec3', rgh: 'float', met: 'float' })
    const evalCoat = TSL.Fn(() => {
      const recipe = TSL.floor(vPaintAt.w.add(0.5))
      const p = vPaintAt.xyz
      const dist = TSL.length(TSL.positionView)
      const wet = uLight.x, dusk = uLight.y
      const span = TSL.vec2(p.x.add(p.z.mul(0.73)), p.y)
      const weave = TSL.vec2(p.x.add(p.y.mul(0.39)), p.z.sub(p.y.mul(0.93)))
      const grain = uMap.sample(weave.mul(1.51))
      const age = uMap.sample(weave.mul(0.25)).a
      const streak = uMap.sample(span.mul(TSL.vec2(1.48, 0.088))).a
      const tide = TSL.float(1).sub(TSL.smoothstep(-2.62, -2.23, p.y.add(age.sub(0.5).mul(0.24)).add(grain.g.mul(0.08))))
      const grit = grain.b.add(age).mul(0.5)
      const close = TSL.float(1).sub(TSL.smoothstep(8.0, 65.0, dist))
      const shine = TSL.float(0.03).toVar()
      const polish = TSL.float(0.69).toVar()
      const exposure = TSL.float(0.63).add(grit.mul(0.39)).add(streak.mul(0.12)).toVar()
      const paint = TSL.vertexColor().rgb.toVar()
      const em = TSL.vec3(0).toVar()
      const fwUv = TSL.fwidth(uvBase).toVar()
      TSL.If(recipe.equal(1).or(recipe.equal(3)).or(recipe.equal(4)), () => {
        shine.assign(TSL.select(recipe.equal(3), 0.42, 0.74))
        polish.assign(TSL.select(recipe.equal(3), 0.55, 0.27))
        paint.mulAssign(TSL.float(0.81).add(age.mul(0.45)))
        TSL.If(recipe.equal(3), () => {
          const rust = TSL.smoothstep(0.48, 0.76, streak.mul(0.58).add(age.mul(0.28)).add(grain.b.mul(0.14)))
          paint.assign(TSL.mix(paint, TSL.vec3(0.15, 0.058, 0.024), rust))
        })
      }).ElseIf(recipe.equal(2), () => {
        const fibre = uMap.sample(TSL.vec2(uvBase.x.mul(4), uvBase.y.mul(0.24))).level(0).b
        const v = uvBase.x.mul(14).add(age.mul(0.14)).add(TSL.sin(uvBase.y.mul(5.7)).mul(0.05))
        paint.mulAssign(TSL.float(0.64).add(fibre.mul(0.46)).add(TSL.abs(TSL.fract(v).sub(0.5)).mul(0.37)))
      }).ElseIf(recipe.equal(11), () => {
        const fibre = uMap.sample(uvBase.mul(TSL.vec2(19, 0.53))).level(0).b
        const rim = TSL.float(1).sub(TSL.smoothstep(0.001, 0.005, TSL.abs(uvBase.x.sub(0.005))))
        paint.mulAssign(TSL.float(0.52).add(fibre.mul(0.62)).add(rim.mul(0.35)))
        polish.assign(0.35); em.addAssign(paint.mul(0.19))
      }).ElseIf(recipe.equal(5).or(recipe.equal(10)), () => {
        polish.assign(TSL.select(recipe.equal(5), 0.48, 0.27))
        paint.mulAssign(TSL.mix(TSL.vec3(0.93), TSL.vec3(0.49, 0.41, 0.34), TSL.smoothstep(0.5, 0.78, streak).mul(0.6)))
      }).ElseIf(recipe.equal(6), () => {
        em.addAssign(paint.mul(TSL.float(0.23).add(dusk.mul(3.02))))
        paint.mulAssign(0.72)
      }).ElseIf(recipe.equal(7), () => {
        const u = uvBase.x.div(0.032), w = fwUv.x.div(0.032), t = TSL.abs(TSL.fract(u).sub(0.5))
        TSL.If(w.lessThan(0.86).and(t.greaterThan(TSL.float(0.144).add(TSL.smoothstep(0.36, 0.86, w).mul(0.43)))), () => { TSL.Discard() })
        paint.mulAssign(TSL.float(0.48).add(TSL.smoothstep(0.0, 0.102, t).mul(0.51))); polish.assign(0.4)
      }).ElseIf(recipe.equal(8), () => {
        const st = uvBase.y.div(0.034), aa = TSL.min(0.5, fwUv.y.div(0.034))
        paint.mulAssign(TSL.mix(0.53, TSL.float(0.12).add(TSL.smoothstep(TSL.float(0.18).sub(aa), aa.add(0.38), TSL.fract(st)).mul(0.87)), TSL.float(1).sub(TSL.smoothstep(0.11, 0.44, aa))))
        polish.assign(0.48)
      }).ElseIf(recipe.equal(9), () => {
        const tiling = uvBase.div(TSL.vec2(0.144, 0.126))
        const aa = TSL.max(TSL.vec2(0.002), fwUv.div(TSL.vec2(0.144, 0.126)))
        const grid = TSL.vec2(1).sub(TSL.smoothstep(TSL.vec2(0.033).sub(aa), aa.add(0.045), TSL.abs(TSL.fract(tiling.add(0.5)).sub(0.5))))
        const mullions = TSL.max(grid.x, grid.y).mul(TSL.float(1).sub(TSL.smoothstep(0.16, 0.8, TSL.length(aa))))
        paint.assign(TSL.mix(paint.mul(TSL.float(0.54).add(age.mul(0.45))), TSL.vec3(0.32, 0.35, 0.33), mullions))
        em.addAssign(TSL.vec3(0.45, 0.21, 0.064).mul(dusk).mul(TSL.float(1).sub(mullions)).mul(age.add(0.3)))
        polish.assign(TSL.float(0.15).add(mullions.mul(0.41))); shine.assign(0.38)
      })
      exposure.mulAssign(TSL.float(1).sub(wet.mul(0.12)).mul(TSL.float(0.54).add(TSL.smoothstep(-2.6, -1.12, p.y).mul(0.46))))
      paint.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.38, 0.53, 0.32), tide))
      const rgh = TSL.max(0.145, polish.mul(TSL.float(1).sub(wet.mul(0.28))).add(grit.sub(0.47).mul(0.18).mul(close)))
      return CoatOut(paint.mul(exposure), em, rgh, shine)
    })
    const res = evalCoat().toVar()
    material.colorNode = res.get('col')
    material.emissiveNode = res.get('em')
    material.roughnessNode = res.get('rgh')
    material.metalnessNode = res.get('met')
    material.userData.uniforms = { harbourLight: light }
    return { material, update(weather) { light.value.set(weather?.wet ?? 0, weather?.night ?? 0) } }
  }
  const material = new MeshStandardMaterial({
    map:texture, vertexColors:true, side:DoubleSide, roughness:.6,
  })
  material.onBeforeCompile = shader => {
    shader.uniforms.harbourLight=light
    const varied = 'varying vec4 paintAt;\n'
    shader.vertexShader = 'attribute float alloy;\n'+varied+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npaintAt=vec4(position,alloy);')
    shader.fragmentShader = 'uniform vec2 harbourLight;\n'+varied+shader.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', '#include <color_fragment>\n'+coat)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = max(.145,polish * (1.-.28*wet) + .18*(grit-.47)*close);
      `).replace('#include <metalnessmap_fragment>', 'float metalnessFactor = shine;')
  }
  return { material, update(weather){light.value.set(weather?.wet??0,weather?.night??0)} }
}
