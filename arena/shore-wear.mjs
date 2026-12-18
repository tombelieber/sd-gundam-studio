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
