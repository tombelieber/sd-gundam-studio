import { MeshStandardMaterial, Vector2 } from 'three'

// Distances in the rotating face of each fixture keep surface detail
// continuous along eaves, pilings, shop windows and zinc roof seams.
const face = /* glsl */ `
  varying vec4 dockPanel;
  varying vec4 dockFinish;
  varying vec3 dockPosition;
`
const local = /* glsl */ `
  vec3 span = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz),
                   length(instanceMatrix[2].xyz));
  vec2 extent = abs(normal.y) > .5 ? span.xz : (abs(normal.x) > .5 ? span.zy : span.xy);
  dockPosition = (instanceMatrix * vec4(position, 1.)).xyz;
  dockPanel = vec4(uv * extent, extent);
  dockFinish = vec4(glazing, normal.y, normal.x, span.y);
`

const paint = /* glsl */ `
  vec2 panel = dockPanel.xy;
  vec2 side = min(panel, dockPanel.zw - panel);
  float border = min(side.x, side.y);
  float aa = max(.002, length(fwidth(panel)));
  float detail = 1. - smoothstep(.025, .109, aa);
  float apron = smoothstep(.0, .035 + aa*.18, border);
  float horizontal = abs(dockFinish.y);
  float kind = floor(dockFinish.x+.5);
  float wet = quayWeather.x;
  float night = quayWeather.y;
  vec2 point = vec2(dockPosition.x+.71*dockPosition.z,dockPosition.y);
  vec2 floorPoint = mix(point,dockPosition.xz,horizontal);
  vec4 grain = texture2D(quayGrain,floorPoint*.63);
  float streak = texture2D(quayGrain,point * vec2(.52,.047)).a;
  float runoff = smoothstep(.53,.76,streak*.68+grain.b*.32);
  float tide = 1. - smoothstep(-2.57, -2.23,
    dockPosition.y + .25 * (streak-.45) + .09 * (grain.b-.5));
  float polish = .64 - .16 * wet;
  float alloy = .09;
  vec3 base = diffuseColor.rgb;
  float seam = 0.;
  if(kind == 1. && horizontal < .5) {
    // Lit rooms behind an aluminium frame, darker by the deep slab.
    vec2 divs = dockPanel.zw / max(vec2(1.), floor(dockPanel.zw / vec2(.36,.42) + .5));
    vec2 coord = abs(mod(panel + divs * .5, divs) - divs * .5);
    float frame = 1. - smoothstep(.008 - aa, .008 + aa, min(coord.x,coord.y));
    vec2 block = floor(panel/divs) + floor(point*.12);
    float i = fract(dot(fract(vec2(.1634,.3163) * block), vec2(37.1,45.9)));
    vec3 tint = mix(vec3(.026,.049,.062),vec3(.7,.85,.92), i);
    base *= tint;
    base = mix(base, vec3(.11,.147,.138),frame*detail);
    totalEmissiveRadiance += vec3(.47,.3,.12) * smoothstep(.58,.98,i) * night *
        (1. - frame*detail) * mix(.25,.72,apron);
    polish = .18 + .31 * frame * detail;
    alloy = .22;
  } else if(kind == 2.) {
    float pitch = panel.x / .091;
    float bend = abs(fract(pitch)-.5);
    seam = (.56 - smoothstep(.012,.16,bend)) * detail;
    base *= .57 + .49 * grain.a + .19 * seam;
    polish = .51 - .2*wet;
    alloy = .37;
  } else if(kind == 3.) {
    // Black timber fenders are stained by bilge water and green fouling.
    float lines = texture2D(quayGrain, panel.xy * vec2(4.7, .35)).b;
    base *= .33 + .43*lines + .56*streak;
    base *= mix(vec3(1.),vec3(.39,.55,.36),tide);
    polish = .73 - .31*tide - .15*wet;
  } else if(kind == 5.) {
    // The open gallery receives daylight at its outer edge. Under the
    // roof only reflected light reaches the central boarding hall.
    float gallery = smoothstep(.02, .42, border);
    base *= 1. - .76 * gallery;
    totalEmissiveRadiance += vec3(.075,.044,.023) * (1.-.47*gallery) * night;
    polish = .68;
  } else if(kind == 6.) {
    // Brushed steel railings. Closed sill and full-height posts pin this
    // strip to the pavement even when the view is just above the water.
    float bay = dockPanel.z / max(1., floor(dockPanel.z / .457 + .5));
    float brace = abs(fract(panel.x/bay + .5)-.5) * bay;
    float wire = abs(fract(panel.y/.045)-.5) * .045;
    if(horizontal < .9 && abs(dockFinish.z)<.9 && panel.y>.045 &&
       brace>.008+aa*.17 && wire>.0034+aa*.086 && aa<.092) discard;
    base *= .7 + .38*apron + .22*grain.a;
    alloy = .61;
    polish = .28;
  } else if(kind == 4.) {
    // Exposed strips of flashing and bolt plates.
    alloy = .51;
    polish = .31;
  } else {
    base *= mix(vec3(.94),vec3(.68,.61,.48), runoff * .66 * detail);
    base *= 1. - .19*(1.-apron)*detail;
  }
  if(dockFinish.y < -.5) base *= .34;
  float accretion = smoothstep(.2,.77,dockFinish.w) * (1.-horizontal);
  base *= mix(vec3(1.), vec3(.34,.53,.38), tide);
  base *= 1.-.12*wet-.26*accretion*(1.-smoothstep(.0,.16,panel.y));
  base *= .67 + .22*grain.a + .14*grain.b + .1*streak;
  diffuseColor.rgb = base;
`

export function dockFinish(texture) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const mat = new WebGPU.MeshStandardNodeMaterial({ roughness: 0.67, metalness: 0.09 })
    const weather = mat.userData.weather = { value: new Vector2() }
    const uWeather = TSL.uniform(weather.value)
    uWeather.onUpdate(() => { uWeather.value = weather.value; return uWeather.value }, TSL.NodeUpdateType.OBJECT)
    const uGrain = TSL.texture(texture)
    const glazing = TSL.attribute('glazing', 'float')
    const vDockPanel = TSL.vec4(0).toVarying('vDockPanel')
    const vDockFinish = TSL.vec4(0).toVarying('vDockFinish')
    const vDockPos = TSL.vec3(0).toVarying('vDockPos')
    mat.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const nrm = TSL.normalGeometry
      const baseUV = TSL.uv()
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const span = TSL.vec3(TSL.length(im.element(0).xyz), TSL.length(im.element(1).xyz), TSL.length(im.element(2).xyz))
        const extent = TSL.select(TSL.abs(nrm.y).greaterThan(0.5), span.xz, TSL.select(TSL.abs(nrm.x).greaterThan(0.5), span.zy, span.xy))
        vDockPos.assign(im.mul(TSL.vec4(TSL.positionGeometry, 1.0)).xyz)
        vDockPanel.assign(TSL.vec4(baseUV.mul(extent), extent))
        vDockFinish.assign(TSL.vec4(glazing, nrm.y, nrm.x, span.y))
        return vDockPos
      }
      vDockPos.assign(TSL.positionGeometry)
      vDockPanel.assign(TSL.vec4(baseUV, 1, 1))
      vDockFinish.assign(TSL.vec4(glazing, nrm.y, nrm.x, 1))
      return TSL.positionGeometry
    })()
    const DockOut = TSL.struct({ base: 'vec3', em: 'vec3', alloy: 'float', rgh: 'float' })
    const evalDock = TSL.Fn(() => {
      const panel = vDockPanel.xy
      const fwPanel = TSL.fwidth(panel).toVar()
      const side = TSL.min(panel, vDockPanel.zw.sub(panel))
      const border = TSL.min(side.x, side.y)
      const aa = TSL.max(0.002, TSL.length(fwPanel))
      const detail = TSL.float(1).sub(TSL.smoothstep(0.025, 0.109, aa))
      const apron = TSL.smoothstep(0.0, aa.mul(0.18).add(0.035), border)
      const horiz = TSL.abs(vDockFinish.y)
      const kind = TSL.floor(vDockFinish.x.add(0.5))
      const wet = uWeather.x, night = uWeather.y
      const point = TSL.vec2(vDockPos.x.add(vDockPos.z.mul(0.71)), vDockPos.y)
      const fp = TSL.mix(point, vDockPos.xz, horiz)
      const grain = uGrain.sample(fp.mul(0.63))
      const streak = uGrain.sample(point.mul(TSL.vec2(0.52, 0.047))).a
      const runoff = TSL.smoothstep(0.53, 0.76, streak.mul(0.68).add(grain.b.mul(0.32)))
      const tide = TSL.float(1).sub(TSL.smoothstep(-2.57, -2.23, vDockPos.y.add(streak.sub(0.45).mul(0.25)).add(grain.b.sub(0.5).mul(0.09))))
      const polish = TSL.float(0.64).sub(wet.mul(0.16)).toVar()
      const alloy = TSL.float(0.09).toVar()
      const base = TSL.vertexColor().rgb.toVar()
      const em = TSL.vec3(0).toVar()
      TSL.If(kind.equal(1).and(horiz.lessThan(0.5)), () => {
        const divs = vDockPanel.zw.div(TSL.max(TSL.vec2(1), TSL.floor(vDockPanel.zw.div(TSL.vec2(0.36, 0.42)).add(0.5))))
        const coord = TSL.abs(TSL.mod(panel.add(divs.mul(0.5)), divs).sub(divs.mul(0.5)))
        const frame = TSL.float(1).sub(TSL.smoothstep(TSL.float(0.008).sub(aa), aa.add(0.008), TSL.min(coord.x, coord.y)))
        const blk = TSL.floor(panel.div(divs)).add(TSL.floor(point.mul(0.12)))
        const i = TSL.fract(TSL.dot(TSL.fract(blk.mul(TSL.vec2(0.1634, 0.3163))), TSL.vec2(37.1, 45.9)))
        base.mulAssign(TSL.mix(TSL.vec3(0.026, 0.049, 0.062), TSL.vec3(0.7, 0.85, 0.92), i))
        base.assign(TSL.mix(base, TSL.vec3(0.11, 0.147, 0.138), frame.mul(detail)))
        em.assign(TSL.vec3(0.47, 0.3, 0.12).mul(TSL.smoothstep(0.58, 0.98, i)).mul(night).mul(TSL.float(1).sub(frame.mul(detail))).mul(TSL.mix(0.25, 0.72, apron)))
        polish.assign(TSL.float(0.18).add(frame.mul(detail).mul(0.31))); alloy.assign(0.22)
      }).ElseIf(kind.equal(2), () => {
        const seam = TSL.float(0.56).sub(TSL.smoothstep(0.012, 0.16, TSL.abs(TSL.fract(panel.x.div(0.091)).sub(0.5)))).mul(detail)
        base.mulAssign(TSL.float(0.57).add(grain.a.mul(0.49)).add(seam.mul(0.19)))
        polish.assign(TSL.float(0.51).sub(wet.mul(0.2))); alloy.assign(0.37)
      }).ElseIf(kind.equal(3), () => {
        const lines = uGrain.sample(panel.mul(TSL.vec2(4.7, 0.35))).level(0).b
        base.mulAssign(TSL.float(0.33).add(lines.mul(0.43)).add(streak.mul(0.56)))
        base.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.39, 0.55, 0.36), tide))
        polish.assign(TSL.float(0.73).sub(tide.mul(0.31)).sub(wet.mul(0.15)))
      }).ElseIf(kind.equal(5), () => {
        const gallery = TSL.smoothstep(0.02, 0.42, border)
        base.mulAssign(TSL.float(1).sub(gallery.mul(0.76)))
        em.assign(TSL.vec3(0.075, 0.044, 0.023).mul(TSL.float(1).sub(gallery.mul(0.47))).mul(night))
        polish.assign(0.68)
      }).ElseIf(kind.equal(6), () => {
        const bay = vDockPanel.z.div(TSL.max(1, TSL.floor(vDockPanel.z.div(0.457).add(0.5))))
        const brace = TSL.abs(TSL.fract(panel.x.div(bay).add(0.5)).sub(0.5)).mul(bay)
        const wire = TSL.abs(TSL.fract(panel.y.div(0.045)).sub(0.5)).mul(0.045)
        TSL.If(horiz.lessThan(0.9).and(TSL.abs(vDockFinish.z).lessThan(0.9)).and(panel.y.greaterThan(0.045))
          .and(brace.greaterThan(aa.mul(0.17).add(0.008))).and(wire.greaterThan(aa.mul(0.086).add(0.0034))).and(aa.lessThan(0.092)), () => { TSL.Discard() })
        base.mulAssign(TSL.float(0.7).add(apron.mul(0.38)).add(grain.a.mul(0.22)))
        alloy.assign(0.61); polish.assign(0.28)
      }).ElseIf(kind.equal(4), () => {
        alloy.assign(0.51); polish.assign(0.31)
      }).Else(() => {
        base.mulAssign(TSL.mix(TSL.vec3(0.94), TSL.vec3(0.68, 0.61, 0.48), runoff.mul(0.66).mul(detail)))
        base.mulAssign(TSL.float(1).sub(TSL.float(1).sub(apron).mul(detail).mul(0.19)))
      })
      TSL.If(vDockFinish.y.lessThan(-0.5), () => { base.mulAssign(0.34) })
      const accretion = TSL.smoothstep(0.2, 0.77, vDockFinish.w).mul(TSL.float(1).sub(horiz))
      base.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.34, 0.53, 0.38), tide))
      base.mulAssign(TSL.float(1).sub(wet.mul(0.12)).sub(accretion.mul(TSL.float(1).sub(TSL.smoothstep(0.0, 0.16, panel.y))).mul(0.26)))
      base.mulAssign(TSL.float(0.67).add(grain.a.mul(0.22)).add(grain.b.mul(0.14)).add(streak.mul(0.1)))
      return DockOut(base, em, alloy, polish.add(grain.a.sub(0.5).mul(0.11)))
    })
    const res = evalDock().toVar()
    mat.colorNode = res.get('base')
    mat.emissiveNode = res.get('em')
    mat.metalnessNode = res.get('alloy')
    mat.roughnessNode = res.get('rgh')
    mat.userData.uniforms = { quayGrain: { value: texture }, quayWeather: weather }
    return mat
  }
  const mat = new MeshStandardMaterial({ roughness: .67, metalness: .09 })
  const weather = mat.userData.weather = {value:new Vector2()}
  mat.onBeforeCompile = shader => {
    shader.uniforms.quayGrain = {value:texture}
    shader.uniforms.quayWeather = weather
    shader.vertexShader = 'attribute float glazing;\n' + face + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      ` + local)
    shader.fragmentShader = 'uniform sampler2D quayGrain;\nuniform vec2 quayWeather;\n' + face + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + paint)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = alloy;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = polish + .11*(grain.a-.5);')
  }
  return mat
}
