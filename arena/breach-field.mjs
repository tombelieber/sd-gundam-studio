import { MeshDepthMaterial, RGBADepthPacking } from 'three'
import { breachIndex, breachLookup } from './breach-index.mjs'
import { chunkById } from './destruction.mjs'

// A fracture stays anchored in world space when the survey replaces a
// procedural facade, the camera moves or the material drops to a lower LOD.
const fissures = /* glsl */`
  vec2 breachNoise(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.xx+q.yz)*q.zy);
  }

  vec3 breachFinish(vec3 base,vec3 point,vec2 mark) {
    if (mark.x+mark.y<=0.) return base;
    vec2 p = vec2(point.x+.83*point.z,point.y-.36*point.z+.29*point.x);
    float grain = breachNoise(floor(p*54.)).x;
    float chip = breachNoise(floor(p*9.)).y;
    float rim = smoothstep(.09,.87,mark.y+.18*(chip-.5)+.1*(grain-.5));
    float damage = mark.x;
    float score = 0.;
    if (damage>.01 && distance(cameraPosition,point)<95.) {
      // The two closest cell centres describe a continuous branching seam.
      vec2 q = p*1.7+.082*sin(p.yx*14.)+.022*sin(p.xy*39.);
      vec2 nearest = vec2(9.);
      for (int j=-1;j<=1;j++) {
        for (int i=-1;i<=1;i++) {
          vec2 b = vec2(float(i),float(j));
          vec2 delta = b+.08+.84*breachNoise(floor(q)+b)-fract(q);
          float d = dot(delta,delta);
          nearest = vec2(min(d,nearest.x),min(max(d,nearest.x),nearest.y));
        }
      }
      score = (1.-smoothstep(.012,.049+.087*damage,nearest.y-nearest.x))
               *smoothstep(.064,.77,damage+.24*(chip-.5));
    }
    float burnt = max(rim,damage*(.52+.28*chip));
    vec3 soot = mix(vec3(.036,.032,.029),vec3(.13,.105,.078),grain*chip);
    vec3 stone = mix(base,soot,burnt);
    vec3 cracked = mix(stone,vec3(.026,.024,.021),.55*score);
    float pitCore = smoothstep(1.08,1.32,mark.y+.08*(chip-.5));
    return mix(cracked,vec3(.011,.010,.010)*(.75+.5*grain),pitCore);
  }
`

const projection = /* glsl */`
  #include <project_vertex>
  vec4 breachVertex = vec4(transformed,1.);
  #ifdef USE_BATCHING
    breachVertex = batchingMatrix * breachVertex;
  #endif
  #ifdef USE_INSTANCING
    breachVertex = instanceMatrix * breachVertex;
  #endif
  vBreachPoint = (modelMatrix * breachVertex).xyz;
`

function inject(shader,uniforms,position,trim,depth) {
  Object.assign(shader.uniforms,uniforms)
  if (!position) {
    position = 'vBreachPoint'
    const varying = 'varying vec3 vBreachPoint;\n'
    shader.vertexShader = varying+shader.vertexShader.replace('#include <project_vertex>',projection)
    shader.fragmentShader = varying+shader.fragmentShader
  }
  shader.fragmentShader = breachLookup+(depth ? '' : fissures)+shader.fragmentShader
    .replace(/void\s+main\s*\(\s*\)\s*\{/, `$&\n vec2 surfaceDamage = breachAt(${position},${trim});`)
    .replace('#include <tonemapping_fragment>', `
      gl_FragColor.rgb = breachFinish(gl_FragColor.rgb,${position},surfaceDamage);
      #include <tonemapping_fragment>`)
}

// The simulation owns the chunks. A scene has a single index, shared by
// survey levels, decorative trim, actual shadows and the reflection pass.
export function createBreachField(scene) {
  if (scene.userData.breachField) return scene.userData.breachField
  const index = breachIndex(chunkById)
  const patched = new WeakSet()
  function patch(material,position,trim='false') {
    if (patched.has(material)) return material
    patched.add(material)
    const original = material.onBeforeCompile
    const key = material.customProgramCacheKey()+'|breach-'+(position ?? 'world')+'-'+trim
    material.onBeforeCompile = function(shader,renderer) {
      original.call(this,shader,renderer)
      inject(shader,index.uniforms,position,trim,this.isMeshDepthMaterial)
    }
    material.customProgramCacheKey = () => key
    material.needsUpdate = true
    return material
  }
  function mesh(object,position,overhang=false) {
    // Survey shells can include an antenna above the highest occupied slab.
    // Clip that overhang in the same way for lighting and visible geometry.
    patch(object.material,position,overhang)
    // The mesh owns this depth material and disposes it with its surface.
    object.customDepthMaterial ??= new MeshDepthMaterial({depthPacking:RGBADepthPacking})
    patch(object.customDepthMaterial,undefined,overhang)
    return object
  }
  function dispose() {
    index.dispose()
    if (scene.userData.breachField===api) delete scene.userData.breachField
  }
  const api = { patch,mesh,update:state=>index.update(state?.damageChunks),dispose }
  scene.userData.breachField = api
  return api
}
