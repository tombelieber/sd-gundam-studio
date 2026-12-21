import {
  BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, RedFormat, ShaderMaterial, ShapeUtils, Vector2
} from 'three'
import { coast } from './shore-data.mjs'
import { sites } from './skyline-sites.mjs'
import { landmarks } from './landmarks.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

// Rotate the broad shadow atlas into the solar frame. Each building then
// casts a horizontal run of pixels. Trimming the projection mesh to land
// keeps the bay, the arena and all the ship wakes clear.
const size = 2048
const cosine = .60971, sine = .79262
function atlas() {
  const pixels = new Uint8Array(size * size)
  function cast(x,z,width,depth,h) {
    const u = size/2 + x*cosine - z*sine
    const v = size/2 + x*sine + z*cosine
    const a = Math.max(0, Math.round(u-width/2 - 2.85*(h+1)))
    const b = Math.min(size, Math.round(u+width/2))
    if (b <= a) return
    const first = Math.max(0,Math.round(v-depth/2))
    const last = Math.min(size,Math.round(v+depth/2))
    for (let j = first; j < last; ++j) pixels.fill(255, j*size+a, j*size+b)
  }
  for (const { x,z,h,ground,lot } of sites) {
    if (ground > .6 || h <= 0) continue
    let ux = Infinity, vx = -Infinity, uz = Infinity, vz = -Infinity
    for (let i = 5; i < lot.length; i+=2) {
      const u = lot[i]*cosine - lot[i+1]*sine
      const v = lot[i]*sine + lot[i+1]*cosine
      ux = Math.min(ux,u)
      vx = Math.max(vx,u)
      uz = Math.min(uz,v)
      vz = Math.max(vz,v)
    }
    cast(x,z,(vx-ux)*.079,(vz-uz)*.082,h)
  }
  for (const { x,z,w,d,h } of landmarks) cast(x,z,w,d,h)
  const tex = new DataTexture(pixels,size,size,RedFormat)
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

export function streetShadows(group) {
  const points = [], uv = [], indices = []
  for (const ring of coast) {
    const offset = points.length/3
    const contour = []
    for (let i = 0; i < ring.length; i+=2) {
      const x = ring[i]/10, z = ring[i+1]/10
      points.push(x,-.942,z)
      contour.push(new Vector2(x,-z))
      uv.push(.5 + (x*cosine-z*sine)/size, .5 + (x*sine+z*cosine)/size)
    }
    for (const [a,b,c] of ShapeUtils.triangulateShape(contour,[])) {
      indices.push(offset+a,offset+b,offset+c)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(points,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  const map = atlas()
  const strength = { value: .43 }
  const rt = tslRt()
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const uStrength = TSL.uniform(strength.value)
    uStrength.onUpdate(() => { uStrength.value = strength.value; return uStrength.value }, TSL.NodeUpdateType.OBJECT)
    const uMap = TSL.texture(map)
    material = new WebGPU.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, fog: false
    })
    material.colorNode = TSL.vec3(0.018, 0.036, 0.057)
    const fade = TSL.float(1).sub(TSL.smoothstep(130, 540, TSL.positionView.z.negate()))
    const mask = uMap.sample(TSL.uv()).r
    material.opacityNode = uStrength.mul(mask).mul(fade)
    material.userData.uniforms = { map: { value: map }, strength }
  } else {
    material = new ShaderMaterial({
      uniforms: { map: {value:map}, strength },
      transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1,
      vertexShader: `
        varying vec2 coord;
        varying float fade;
        void main(){
          coord = uv;
          vec4 mv = modelViewMatrix * vec4(position,1.);
          fade = 1.-smoothstep(130.,540.,-mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform float strength;
        varying vec2 coord;
        varying float fade;
        void main(){
          float mask = texture2D(map,coord).r;
          gl_FragColor = vec4(.018,.036,.057,strength*mask*fade);
          #include <colorspace_fragment>
        }`
    })
  }
  const mesh = new Mesh(geometry,material)
  mesh.name = 'Building shadows'
  mesh.renderOrder = -4
  group.add(mesh)
  return {
    update(cloud,night) { strength.value = .46-.21*cloud-.14*night },
    dispose() { map.dispose(); material.dispose() }
  }
}
