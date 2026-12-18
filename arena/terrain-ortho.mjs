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
  if(ortho?.texture && ortho?.outer?.texture) return 'dual'
  return ortho?.texture || ortho?.outer?.texture ? 'single':'none'
}

export function orthoShader(shader, ortho) {
  const inner=ortho?.texture ? ortho:ortho?.outer
  if(!inner?.texture) {
    shader.fragmentShader='vec4 sampleOrtho(vec2 p){return vec4(0.);}\n'+shader.fragmentShader
    return
  }
  let source=register(shader,inner,'')
  if(orthoKey(ortho)==='dual') {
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
  shader.fragmentShader=source+shader.fragmentShader
}
