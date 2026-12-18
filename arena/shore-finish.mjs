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
