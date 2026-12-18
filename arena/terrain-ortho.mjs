import {Vector4} from 'three'

// The island surface and the flat quays must sample the same world-space
// registration. North is negative Z. TextureLoader's default flips the image
// vertically, so its northern edge is V=1. Alpha represents survey coverage.
function register(shader,layer,suffix) {
  const {texture,west,east,north,south}=layer
  if (!(east>west && south>north)) throw Error('Invalid orthophoto bounds')
  const z0=texture.flipY ? south : north
  shader.uniforms['hkGround'+suffix]={value:texture}
  shader.uniforms['hkBounds'+suffix]={value:new Vector4(west,z0,1/(east-west),(texture.flipY?-1:1)/(south-north))}
  return `
    uniform sampler2D hkGround${suffix};
    uniform vec4 hkBounds${suffix};
    vec4 hkImage${suffix}(vec2 xz) {
      vec2 uv = (xz - hkBounds${suffix}.xy) * hkBounds${suffix}.zw;
      vec2 border = min(uv, 1. - uv);
      vec4 ground = texture2D(hkGround${suffix}, uv);
      ground.a *= smoothstep(0., .012, min(border.x, border.y));
      return ground;
    }
  `
}

export function orthoKey(ortho) {
  const base=ortho?.texture && ortho?.outer?.texture ? 'dual' : (ortho?.texture || ortho?.outer?.texture ? 'single':'none')
  return base!=='none' && ortho?.wing ? base+'-wing':base
}

export function orthoShader(shader, ortho) {
  const inner=ortho?.texture ? ortho:ortho?.outer
  if(!inner?.texture) {
    shader.fragmentShader='vec4 sampleOrtho(vec2 p){return vec4(0.);}\n'+shader.fragmentShader
    return
  }
  let source=register(shader,inner,'')
  if(ortho?.texture && ortho?.outer?.texture) {
    // Fade into the broader hills survey for the last 1.2% of the central
    // image. Both layers are decoded to linear RGB before the blend.
    source+=register(shader,ortho.outer,'Far')+`
      vec4 sampleOrtho(vec2 p) {
        vec4 city=hkImage(p), hills=hkImageFar(p);
        float farWeight=hills.a*(1.-city.a);
        float weight=city.a+farWeight;
        return vec4((city.rgb*city.a+hills.rgb*farWeight)/max(.0001,weight), weight);
      }
    `
  } else source+='vec4 sampleOrtho(vec2 p){return hkImage(p);}\n'
  const wing=ortho?.wing
  if(wing?.map && wing?.bounds && wing?.weight) {
    shader.uniforms.hkWingMap=wing.map
    shader.uniforms.hkWingBounds=wing.bounds
    shader.uniforms.hkWingWeight=wing.weight
    source=source.replace('vec4 sampleOrtho(vec2 p)','vec4 baseSampleOrtho(vec2 p)')+`
      #define HK_WATERFRONT 1
      uniform sampler2D hkWingMap;
      uniform vec4 hkWingBounds;
      uniform float hkWingWeight;
      float hkWingMask(vec2 uv) {
        vec2 border = min(uv, 1. - uv);
        vec2 dist = border / max(abs(hkWingBounds.zw), vec2(1e-6));
        float edge = smoothstep(0., 22., min(dist.x, dist.y));
        return clamp(hkWingWeight, 0., 1.) * edge;
      }
      vec4 sampleOrtho(vec2 p) {
        vec4 base = baseSampleOrtho(p);
        if (hkWingWeight <= 0.) return base;
        // Compute derivatives in uniform control flow before rejecting outside bounds.
        vec2 uv = (p - hkWingBounds.xy) * hkWingBounds.zw;
        vec2 duvdx = dFdx(uv);
        vec2 duvdy = dFdy(uv);
        float mask = hkWingMask(uv);
        if (mask <= 0.) return base;
        vec4 wing = textureGrad(hkWingMap, uv, duvdx, duvdy);
        return vec4(mix(base.rgb, wing.rgb, mask * wing.a), base.a);
      }
    `
  }
  shader.fragmentShader=source+shader.fragmentShader
}
