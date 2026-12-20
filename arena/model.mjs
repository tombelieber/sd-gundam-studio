import * as T from 'three'
import {setSortBounds} from './sort-bounds.mjs'
import fan from '../fans.json' with {type:'json'}
import silhouette from '../parts/silhouette.json' with {type:'json'}
import {integrateExhibit} from './sortie-enamel.mjs'
import { rigPaint } from './rig-paint.mjs'
import { decodeMotion } from './articulation.mjs'
import { createArenaSlab, dequantizeInt16, viewTypedArray } from './zero-copy.mjs'

export async function readRig(url, signal) {
  const res = await fetch(url, signal ? { signal, priority: 'high' } : { priority: 'high' })
  if (!res.ok) throw Object.assign(Error(`Model unavailable (HTTP ${res.status})`), { status: res.status })
  const data = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const n = new DataView(data).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)))
  if(head.version!==2&&head.version!==3)throw Error('Model version mismatch')
  let offset = n+4
  const [position,normal,paint,rig,t0,t1,t2,t3,cavityView] = [Int16Array,Int8Array,Uint8Array,Uint8Array,
    Uint32Array,Uint32Array,Uint32Array,Uint32Array,Uint8Array].map((Type,i)=>{
    const start = offset
    offset+=head.counts[i]*Type.BYTES_PER_ELEMENT
    return viewTypedArray(Type,data,start,head.counts[i])
  })
  if(offset!==data.byteLength)throw Error('Incomplete model')
  const vCount = rig.length
  const { views: [posF32, normI8, colors, finish, indices, weights, cavity, s0, s1, s2, s3] } = createArenaSlab([
    [Float32Array, position.length],
    [Int8Array, normal.length],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 4],
    [Uint8Array, vCount * 4],
    [Uint8Array, cavityView.length],
    [Uint32Array, t0.length],
    [Uint32Array, t1.length],
    [Uint32Array, t2.length],
    [Uint32Array, t3.length]
  ])
  dequantizeInt16(position, posF32, 1 / 1024)
  normI8.set(normal)
  cavity.set(cavityView)
  s0.set(t0); s1.set(t1); s2.set(t2); s3.set(t3)
  for (let i = 0, c3 = 0, p6 = 0, k4 = 0; i < vCount; i++, c3 += 3, p6 += 6, k4 += 4) {
    indices[k4] = rig[i]
    weights[k4] = 255
    colors[c3] = paint[p6]
    colors[c3 + 1] = paint[p6 + 1]
    colors[c3 + 2] = paint[p6 + 2]
    finish[c3] = paint[p6 + 3]
    finish[c3 + 1] = paint[p6 + 4]
    finish[c3 + 2] = paint[p6 + 5]
  }
  const attrs={
    ...rigPaint(head,position,rig,paint),
    cavity:new T.BufferAttribute(cavity,1,true),
    position:new T.BufferAttribute(posF32,3),
    normal:new T.BufferAttribute(normI8,3,true),
    color:new T.BufferAttribute(colors,3,true),
    finish:new T.BufferAttribute(finish,3,true),
    skinIndex:new T.BufferAttribute(indices,4),
    skinWeight:new T.BufferAttribute(weights,4,true)
  }
  head.hasFinish=!!head.shellPaint&&head.links.some(([name])=>name==='ZGMF-X20A')
  delete head.shellPaint
  const lod=[s0,s1,s2,s3].map(arr=>{
    const g=new T.BufferGeometry()
    for(const [key,attr] of Object.entries(attrs))g.setAttribute(key,attr)
    g.setIndex(new T.BufferAttribute(arr,1))
    return g
  })
  const poses={}
  for(const [name,pose] of Object.entries(head.poses)){
    poses[name]=pose.map(v=>({
      p:new T.Vector3().fromArray(v),q:new T.Quaternion().fromArray(v,3).normalize(),s:new T.Vector3().fromArray(v,7)
    }))
  }
  return {...head,lod,poses,motion:decodeMotion(head.motion)}
}

// Preserve the per-piece metal, clear lacquer and glowing optics in one rigid
// draw. Only the enemy's cobalt panels change hue for identification.
export function enamel(enemy,coated=false) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.43,metalness:.45,envMapIntensity:1.25})
  const edgeLight={value:new T.Vector3()}
  mat.userData.edgeLight=edgeLight
  if(coated)mat.userData.paintHero={value:false}
  mat.customProgramCacheKey=()=>enemy?'crimson':coated?'regalia':'cobalt'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.edgeLight=edgeLight
    shader.vertexShader='attribute vec3 finish; attribute float cavity; varying float vis; varying vec3 coat;\n'+shader.vertexShader.replace(
      '#include <color_vertex>', '#include <color_vertex>\ncoat=finish; vis=cavity;')
    shader.fragmentShader='uniform vec3 edgeLight; varying float vis; varying vec3 coat;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 c=diffuseColor.rgb;
        ${enemy?'if (c.b>c.r*1.75 && c.b>c.g*1.23 && c.b>.23 && coat.b<.15) c=vec3(c.b,c.r*.85,c.g*.65);':''}
        diffuseColor.rgb=pow(max(vec3(0.),c),vec3(2.18));
        float occlusion=.27+.73*smoothstep(.05,.97,vis);
        diffuseColor.rgb*=mix(vec3(.92,.96,1.)*occlusion,vec3(1.),.2);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(coat.g*.88,.18,.66);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=coat.r*.78;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=occlusion;
        reflectedLight.indirectSpecular*=.19+.81*occlusion;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (coat.b*6.7+.046);
        float edge=pow(clamp(1.0-dot(normal,normalize(vViewPosition)),0.,1.),3.);
        vec3 eye=normalize(vViewPosition);
        vec3 ray=reflect(-eye,normal);
        float upper=smoothstep(.35,.42,ray.y+.18*ray.x)*(1.-smoothstep(.43,.58,ray.y+.18*ray.x));
        float sheen=pow(max(0.,dot(normal,normalize(eye+vec3(.38,.72,.5)))),86.);
        totalEmissiveRadiance += vec3(.84,.92,1.)*(upper*.077+.19*sheen)*occlusion;
        float side=pow(max(0.,dot(normal,normalize(vec3(.6,.58,-.51)))),4.);
        float bounced=pow(max(0.,-normal.y),2.)*edgeLight.z;
        float lacquer=smoothstep(.16,.58,c.b)*(1.-smoothstep(.12,.46,c.r));
        float ridge=pow(max(0.,dot(normal,normalize(vec3(-.52,.72,-.29)))),3.);
        vec3 wash=mix(vec3(.17,.61,1.),vec3(.95,.42,.18),edgeLight.y);
        totalEmissiveRadiance += (.39*side*vec3(.69,.85,1.)+vec3(.083,.163,.28)*edge
          +edgeLight.x*(vec3(.20,.48,.78)*ridge*(.28+lacquer)+.47*lacquer*diffuseColor.rgb)
          +wash*bounced*(diffuseColor.rgb*.58+.21))*occlusion;`)
    if(coated)integrateExhibit(shader,mat.userData.paintHero)
  }
  return mat
}

const SHIELD_W = 3.6
const SHIELD_H = 5.2
const SHIELD_Y_OFFSET = -0.35

function shieldBowZ(x, y) {
  const nx = x / 1.65
  const ny = (y - SHIELD_Y_OFFSET) / 2.5
  const r2 = Math.min(1, nx * nx * 0.55 + ny * ny * 0.45)
  return 0.16 + 0.52 * (1 - r2)
}

function createShieldShellGeometry() {
  const geo = new T.PlaneGeometry(SHIELD_W, SHIELD_H, 16, 22)
  geo.translate(0, SHIELD_Y_OFFSET, 0)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i)
    pos.setZ(i, shieldBowZ(x, y))
  }
  pos.needsUpdate = true
  geo.computeVertexNormals()
  return geo
}

function createShieldRimGeometry() {
  // Exact 6-corner faceted Strike Freedom MX2200 diamond-hex perimeter matching SDF d === 1.
  const corners = [
    [0.457, 1.65], [1.48, 0], [0.579, -2.65],
    [-0.579, -2.65], [-1.48, 0], [-0.457, 1.65]
  ]
  const segsPerEdge = 6
  const pts = []
  for (let e = 0; e < corners.length; e++) {
    const [ax, ay] = corners[e]
    const [bx, by] = corners[(e + 1) % corners.length]
    for (let s = 0; s < segsPerEdge; s++) {
      const u = s / segsPerEdge
      pts.push([ax + (bx - ax) * u, ay + (by - ay) * u])
    }
  }
  const n = pts.length
  const positions = new Float32Array((n + 1) * 2 * 3)
  const uvs = new Float32Array((n + 1) * 2 * 2)
  const indices = []
  for (let i = 0; i <= n; i++) {
    const [x, y] = pts[i % n]
    const z = shieldBowZ(x, y)
    const len = Math.hypot(x, y - SHIELD_Y_OFFSET) || 1
    const ox = x / len, oy = (y - SHIELD_Y_OFFSET) / len
    // Outer front edge and slightly recessed inner bevel so the glowing rim reads from oblique/rear angles.
    const k = i * 6
    positions[k] = x + ox * 0.095
    positions[k + 1] = y + oy * 0.095
    positions[k + 2] = z + 0.075
    positions[k + 3] = x - ox * 0.13
    positions[k + 4] = y - oy * 0.13
    positions[k + 5] = z - 0.165
    const u = i / n
    const uv = i * 4
    uvs[uv] = u; uvs[uv + 1] = 1
    uvs[uv + 2] = u; uvs[uv + 3] = 0
    if (i < n) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3
      indices.push(a, b, c, b, d, c)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createEmitterCoreGeometry() {
  // Two crossed orthogonal quads at the forearm MX2200 emitter so the core flare reads from every angle.
  const positions = new Float32Array([
    // Front XY flare
    -0.82, -0.82, 0.22,  0.82, -0.82, 0.22,  0.82, 0.82, 0.22,  -0.82, 0.82, 0.22,
    // Orthogonal YZ depth flare (visible even straight edge-on / from behind)
    0, -0.78, -0.42,  0, -0.78, 0.86,  0, 0.78, 0.86,  0, 0.78, -0.42
  ])
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1
  ])
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.BufferAttribute(uvs, 2))
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  return geo
}

const shieldFieldVertex = `
  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vLocal = position.xy;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

const shieldFieldFragment = `
  uniform float strength;
  uniform float clock;
  uniform float impact;
  uniform float mode;
  uniform float firstPerson;
  uniform vec3 primaryColor;
  uniform vec3 accentColor;
  uniform vec3 coreColor;
  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  float hexDist(vec2 p) {
    vec2 pitch = vec2(1.0, 1.7320508);
    vec2 a = mod(p, pitch) - 0.5 * pitch;
    vec2 b = mod(p + 0.5 * pitch, pitch) - 0.5 * pitch;
    vec2 q = abs(dot(a, a) < dot(b, b) ? a : b);
    return max(dot(q, vec2(0.5, 0.8660254)), q.x);
  }

  void main() {
    vec2 p = vLocal;
    vec2 q = vec2(abs(p.x), p.y);
    float u = max(q.y / 1.65, -q.y / 2.65);
    float s1 = (q.x + 0.62 * q.y) / 1.48;
    float s2 = (q.x - 0.34 * q.y) / 1.48;
    float d = max(u, max(s1, s2));

    float ang = atan(p.x, p.y + 0.35);
    float ripple = 0.011 * sin(ang * 12.0 + clock * 4.2) + 0.007 * sin(ang * 24.0 - clock * 7.1);
    float r = d / (1.0 + ripple);
    float aa = clamp(fwidth(d), 0.0025, 0.025);
    float fill = 1.0 - smoothstep(0.985 - aa, 1.015 + aa, r);
    if (fill <= 0.002 && r > 1.09) discard;

    // Crisp Fresnel edge highlight so the curved 3D shield blazes from behind/oblique angles too.
    float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.85);

    // Anti-aliased hexagonal energy lattice.
    float hexScale = mix(6.8, 8.6, firstPerson);
    vec2 hexUv = vec2(p.x, p.y + 0.35) * hexScale;
    float h = hexDist(hexUv);
    float hw = max(0.014, fwidth(h));
    float hexLine = smoothstep(0.455 - hw, 0.455 + hw, h) * (1.0 - smoothstep(0.18, 0.38, hw));

    // Travelling plasma energy scanwave & radial generator shimmer.
    float scanWave = exp(-pow(abs(fract(r * 0.9 - clock * 0.62) - 0.5) * 8.5, 2.0));
    float radialGlow = exp(-length(p * vec2(0.85, 0.58)) * 1.45);
    float impactWave = impact * exp(-pow(abs(fract(r * 1.35 - clock * 3.8) - 0.5) * 9.0, 2.0));
    float breathe = 0.92 + 0.08 * sin(clock * 5.2 + r * 3.0);

    // Razor-sharp dual holographic perimeter border (authentic MX2200 energy frame).
    float outerRim = exp(-abs(r - 0.985) * 72.0);
    float innerPin = exp(-abs(r - 0.912) * 115.0) * fill;
    float softHalo = exp(-abs(r - 0.99) * 14.0) * 0.55;

    // Keep 1P interior crisp & translucent so battlefield sightlines stay clear; boost 3P presence.
    float bodyOpacity = mix(0.36 + 0.14 * mode, 0.14 + 0.08 * mode, firstPerson);
    vec3 col = mix(primaryColor, accentColor, clamp(0.35 + 0.45 * fresnel + 0.35 * scanWave, 0.0, 1.0));
    float fieldEnergy = fill * (bodyOpacity + 0.42 * fresnel + 0.24 * radialGlow + 0.16 * scanWave);
    float latticeEnergy = fill * hexLine * (0.28 + 0.58 * fresnel + 0.48 * scanWave + 0.95 * impact);

    vec3 rgb = col * fieldEnergy;
    rgb += accentColor * (latticeEnergy + innerPin * 0.72 + softHalo * (0.52 + 0.25 * mode));
    rgb += coreColor * (outerRim * (1.15 + 0.35 * mode) + radialGlow * fill * 0.42 + (impactWave + impact * 0.55) * fill);
    rgb *= breathe * strength;

    float alpha = fill * (bodyOpacity * 0.92 + 0.34 * fresnel + 0.26 * hexLine * (0.5 + 0.5 * fresnel) + 0.28 * radialGlow + 0.35 * impact);
    alpha = max(alpha, outerRim * 0.96 + innerPin * 0.65 + softHalo * 0.38);
    alpha = clamp(alpha * strength, 0.0, 0.96);

    gl_FragColor = vec4(rgb, alpha);
    #include <colorspace_fragment>
  }
`

const shieldRimVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const shieldRimFragment = `
  uniform float strength;
  uniform float clock;
  uniform float impact;
  uniform vec3 accentColor;
  uniform vec3 coreColor;
  varying vec2 vUv;
  void main() {
    float edge = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
    float core = exp(-pow((vUv.y - 0.62) * 5.2, 2.0));
    float travel = 0.78 + 0.22 * sin(vUv.x * 37.699 - clock * 6.5);
    vec3 col = mix(accentColor, coreColor, clamp(core * 0.75 + impact * 0.6, 0.0, 1.0));
    float power = (edge * 0.9 + core * 1.15) * travel * (1.0 + impact * 0.85) * strength;
    gl_FragColor = vec4(col * power, clamp(power * 0.82, 0.0, 0.98));
    #include <colorspace_fragment>
  }
`

const emitterCoreVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const emitterCoreFragment = `
  uniform float strength;
  uniform float clock;
  uniform float impact;
  uniform vec3 accentColor;
  uniform vec3 coreColor;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float pulse = 0.88 + 0.12 * sin(clock * 11.0);
    float spot = exp(-r * r * 11.0) * 1.25 + exp(-r * 4.2) * 0.55;
    float crossFlare = exp(-abs(p.y) * 18.0 - abs(p.x) * 2.2) * 0.65 + exp(-abs(p.x) * 18.0 - abs(p.y) * 2.2) * 0.45;
    float ring = exp(-abs(r - 0.44 - 0.05 * sin(clock * 6.0)) * 24.0) * 0.72;
    float mask = 1.0 - smoothstep(0.74, 1.0, r);
    vec3 col = mix(accentColor, coreColor, clamp(spot * 0.7 + impact * 0.5, 0.0, 1.0));
    float power = (spot + crossFlare + ring) * mask * pulse * (1.0 + impact * 0.75) * strength;
    gl_FragColor = vec4(col * power, clamp(power * 0.78, 0.0, 0.95));
    #include <colorspace_fragment>
  }
`

export function beamShields(nodes, { enemy = false, firstPerson = false, layerIndex = 0, renderOrder = 26 } = {}) {
  const primary = enemy ? new T.Color(0xd81848) : new T.Color(0x0088ff)
  const accent = enemy ? new T.Color(0xff4f7a) : new T.Color(0x36f2ff)
  const core = enemy ? new T.Color(0xffdbe6) : new T.Color(0xdcfcff)
  const shellGeo = createShieldShellGeometry()
  const rimGeo = createShieldRimGeometry()
  const coreGeo = createEmitterCoreGeometry()
  const blendOpts = {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneMinusSrcAlphaFactor
  }
  const additiveOpts = {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.AdditiveBlending
  }
  const entries = []
  const meshes = []
  for (const side of ['L', 'R']) {
    const node = nodes['Halo.' + side]
    if (!node) continue
    const sharedUniforms = {
      strength: { value: 0 },
      clock: { value: 0 },
      impact: { value: 0 },
      mode: { value: 1 },
      firstPerson: { value: firstPerson ? 1 : 0 },
      primaryColor: { value: primary },
      accentColor: { value: accent },
      coreColor: { value: core }
    }
    const fieldMat = new T.ShaderMaterial({
      ...blendOpts,
      uniforms: sharedUniforms,
      vertexShader: shieldFieldVertex,
      fragmentShader: shieldFieldFragment
    })
    const rimMat = new T.ShaderMaterial({
      ...additiveOpts,
      uniforms: sharedUniforms,
      vertexShader: shieldRimVertex,
      fragmentShader: shieldRimFragment
    })
    const coreMat = new T.ShaderMaterial({
      ...additiveOpts,
      uniforms: sharedUniforms,
      vertexShader: emitterCoreVertex,
      fragmentShader: emitterCoreFragment
    })
    const group = new T.Group()
    group.name = 'BeamShieldRig.' + side
    const field = new T.Mesh(shellGeo, fieldMat)
    field.name = 'BeamShieldField.' + side
    const rim = new T.Mesh(rimGeo, rimMat)
    rim.name = 'BeamShieldRim.' + side
    const emitter = new T.Mesh(coreGeo, coreMat)
    emitter.name = 'BeamShieldCore.' + side
    for (const m of [field, rim, emitter]) {
      m.frustumCulled = false
      m.visible = false
      m.layers.set(layerIndex)
      m.renderOrder = m === field ? renderOrder : renderOrder + 1
      m.userData.noReflection = true
      group.add(m)
      meshes.push(m)
    }
    node.add(group)
    entries.push({ side, node, group, field, rim, emitter, uniforms: sharedUniforms, mats: [fieldMat, rimMat, coreMat] })
  }
  const update = (power = 0, clock = 0, enabled = true, mode = 1) => {
    const isObj = typeof enabled === 'object' && enabled !== null
    const on = isObj ? enabled.enabled !== false : enabled !== false
    const activeMode = isObj ? (enabled.mode ?? 1) : mode
    const impact = Math.max(0, Math.min(1.5, Number.isFinite(power) ? power : 0))
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      const sideScale = e.node.scale.x
      const sideMode = isObj && e.side === 'L' && enabled.modeL != null ? enabled.modeL
        : isObj && e.side === 'R' && enabled.modeR != null ? enabled.modeR
        : activeMode
      const show = on && sideScale >= 0.003
      e.field.visible = e.rim.visible = e.emitter.visible = show
      if (!show) {
        e.uniforms.strength.value = 0
        e.uniforms.impact.value = 0
        continue
      }
      const deploy = T.MathUtils.smoothstep(sideScale, 0.003, 0.65)
      const baseStrength = (firstPerson ? 0.92 : 1.06) * (0.82 + 0.18 * sideMode)
      e.uniforms.strength.value = (baseStrength + 0.34 * impact) * deploy
      e.uniforms.clock.value = clock
      e.uniforms.impact.value = impact
      e.uniforms.mode.value = sideMode
    }
  }
  update.meshes = meshes
  update.entries = entries
  update.dispose = () => {
    for (const e of entries) {
      e.group.removeFromParent()
      for (const m of e.mats) m.dispose()
    }
    shellGeo.dispose()
    rimGeo.dispose()
    coreGeo.dispose()
  }
  return update
}

export function suit(asset,enemy=false){
  const mat=enamel(enemy,!enemy&&asset.hasFinish)
  const mesh=new T.SkinnedMesh(asset.lod[0],mat)
  const root=new T.Group()
  const bones=[], byName={}
  const {poses,links}=asset
  for (const [i,[name,parent]] of links.entries()) {
    const bone=new T.Bone()
    bone.name=name
    byName[name]=bone
    bones.push(bone)
    const base=(poses.bind||poses.rest)[i]
    bone.position.copy(base.p)
    bone.quaternion.copy(base.q)
    bone.scale.copy(base.s)
    ;(parent<0?mesh:bones[parent]).add(bone)
  }
  mesh.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  mesh.frustumCulled=false
  setSortBounds(mesh)
  mesh.userData.reflectionGeometry=asset.lod[2]??asset.lod[1]
  mesh.castShadow=true
  mesh.receiveShadow=true
  const scale=3.22/(asset.top-asset.bottom)
  mesh.scale.setScalar(scale)
  mesh.position.y=-asset.bottom*scale
  root.add(mesh)
  function pose(i,name,weight=1){
    const b=bones[i],value=(poses[name]||poses.rest)[i]
    b.position.lerp(value.p,weight)
    b.quaternion.slerp(value.q,weight)
    b.scale.lerp(value.s,weight)
  }
  const anchors=effectSockets(byName)
  const guard=byName['Halo.L'] || byName['Halo.R']
    ? beamShields(byName, { enemy, firstPerson: false, layerIndex: 0, renderOrder: 26 })
    : null
  function dispose(){
    guard?.dispose?.()
    root.removeFromParent()
    mesh.skeleton.dispose()
    mat.dispose()
  }
  return {root,mesh,bones,byName,anchors,pose,mat,guard,dispose}
}

// The two original pilots carry exact effect markers in their own units.
// An omitted marker should fall back to the game's local launch pattern,
// never to offsets measured on the Studio body.
export function effectSockets(byName){
  const authored=!!(byName.Kite||byName.Breaker)
  const anchors={}
  for(const side of ['L','R']){
    const sign=side==='L'?1:-1
    const create=(tag,key,x=0,y=0,z=0)=>{
      if(!byName[key])return
      const anchor=new T.Object3D()
      anchor.position.set(x,y,z)
      byName[key].add(anchor)
      anchors[tag+side]=anchor
    }
    if(byName['Muzzle.'+side])create('gun','Muzzle.'+side)
    else if(byName['Slide.'+side])create('gun','Slide.'+side,0,.761,.033)
    else create('gun','Set.'+side,0,3.29,-.29)
    if(authored)create('rail','Rail.'+side)
    else create('rail','Offset.'+side,0,-1.186-silhouette.pendantExtension,silhouette.pendantFace)
    create('shield','Halo.'+side)
    create('edge','Halo.'+side,.99,.021,.02)
    if(authored&&byName['Blade.'+side]&&byName['Saber.'+side]){
      create('blade','Blade.'+side)
      create('tip','Saber.'+side)
    }else{
      create('blade','Bloom.'+side)
      create('tip','Bloom.'+side,0,3.12)
    }
    for(let i=0;i<4;i++){
      if(authored){create('plume'+i,'Port'+i+'.'+side);continue}
      const across=sign*fan.flank[i]*fan.width[i]
      const lip=across*((fan.profile.tip+fan.profile.outside)*.5-fan.offset)
      create('plume'+i,'Plume'+i+'.'+side,lip,fan.length[i]-fan.socket)
    }
    if(byName['Jet.'+side])create('jet','Jet.'+side)
    else if(sign<0)create('jet','Backpack',0,.2,-2.04)
    else create('jet','Backpack',0,-.485,-1.96)
    if(byName['Saber.'+side])create('saber','Saber.'+side)
    else create('saber','Bloom.'+side,0,3.54,0)
    if(byName['Wing.'+side])create('wing','Wing.'+side)
    else create('wing','Fan0.'+side,-sign*.458,4.957,.0047)
  }
  if(authored&&byName.Core){
    byName.Core.add(anchors.chest=new T.Object3D())
  }else if(byName['ZGMF-X20A']){
    const tip=anchors.chest=new T.Object3D()
    tip.position.set(0,-.413,1.18)
    byName['ZGMF-X20A'].add(tip)
  }
  return anchors
}
