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
