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

export function createDynamicOrthoSlot() {
  return { map: { value: null }, bounds: { value: new Vector4(0, 0, 0, 0) } }
}

export function bindDynamicOrthoLayer(slot, layer) {
  if (!slot) return
  if (!layer?.texture || !(layer.east > layer.west && layer.south > layer.north)) {
    slot.map.value = null
    slot.bounds.value.set(0, 0, 0, 0)
    return
  }
  const { texture, west, east, north, south } = layer
  const z0 = texture.flipY ? south : north
  slot.map.value = texture
  slot.bounds.value.set(west, z0, 1 / (east - west), (texture.flipY ? -1 : 1) / (south - north))
}

export function createOrthoSamplerTSL(TSL, WebGPU, ortho, { level0 = false, dummy = null } = {}) {
  const makeDummy = () => {
    const d = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    d.magFilter = d.minFilter = WebGPU.LinearFilter
    d.needsUpdate = true
    return d
  }
  const fb = dummy || makeDummy()
  const makeDynamicLayer = (slot) => {
    const texNode = TSL.texture(slot.map.value ?? fb)
    Object.defineProperty(texNode, '_value', {
      configurable: true,
      get() { return slot.map.value ?? fb },
      set() {},
    })
    const uBounds = TSL.uniform(slot.bounds.value)
    uBounds.onUpdate(() => { uBounds.value = slot.bounds.value; return uBounds.value }, TSL.NodeUpdateType.OBJECT)
    return (xz) => {
      const uv = xz.sub(uBounds.xy).mul(uBounds.zw)
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const g = level0 ? texNode.sample(uv).level(0) : texNode.sample(uv)
      const active = TSL.step(1e-7, TSL.abs(uBounds.z))
      return TSL.vec4(g.rgb, g.a.mul(TSL.smoothstep(0.0, 0.012, TSL.min(border.x, border.y))).mul(active))
    }
  }
  const makeStaticLayer = (layer) => {
    const z0 = layer.texture.flipY ? layer.south : layer.north
    const sx = 1 / (layer.east - layer.west)
    const sy = (layer.texture.flipY ? -1 : 1) / (layer.south - layer.north)
    const texNode = TSL.texture(layer.texture)
    return (xz) => {
      const uv = xz.sub(TSL.vec2(layer.west, z0)).mul(TSL.vec2(sx, sy))
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const g = level0 ? texNode.sample(uv).level(0) : texNode.sample(uv)
      return TSL.vec4(g.rgb, g.a.mul(TSL.smoothstep(0.0, 0.012, TSL.min(border.x, border.y))))
    }
  }
  if (ortho?.isDynamicOrtho) {
    const sampleInner = ortho.inner ? makeDynamicLayer(ortho.inner) : null
    const sampleOuter = ortho.outer ? makeDynamicLayer(ortho.outer) : null
    if (!sampleInner && !sampleOuter) return () => TSL.vec4(0)
    if (sampleInner && !sampleOuter) return sampleInner
    if (!sampleInner && sampleOuter) return sampleOuter
    return (xz) => {
      const c = sampleInner(xz), h = sampleOuter(xz)
      const fw = h.a.mul(TSL.float(1).sub(c.a)), w = c.a.add(fw)
      return TSL.vec4(c.rgb.mul(c.a).add(h.rgb.mul(fw)).div(TSL.max(0.0001, w)), w)
    }
  }
  const inner = ortho?.texture ? ortho : ortho?.outer
  const outer = ortho?.texture && ortho?.outer?.texture ? ortho.outer : null
  if (!inner?.texture) return () => TSL.vec4(0)
  const sampleInner = makeStaticLayer(inner)
  if (!outer) return sampleInner
  const sampleOuter = makeStaticLayer(outer)
  return (xz) => {
    const c = sampleInner(xz), h = sampleOuter(xz)
    const fw = h.a.mul(TSL.float(1).sub(c.a)), w = c.a.add(fw)
    return TSL.vec4(c.rgb.mul(c.a).add(h.rgb.mul(fw)).div(TSL.max(0.0001, w)), w)
  }
}

export function orthoKey(ortho) {
  if (ortho?.isDynamicOrtho) {
    const base = ortho.inner && ortho.outer ? 'dynamic-dual' : (ortho.inner || ortho.outer ? 'dynamic-single' : 'none')
    return base !== 'none' && ortho.wing ? base + '-wing' : base
  }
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
