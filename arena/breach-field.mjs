import { DynamicDrawUsage, InstancedBufferAttribute, MeshDepthMaterial, RGBADepthPacking } from 'three'
import { breachIndex, breachLookup } from './breach-index.mjs'
import { channelFinish } from './breach-channel.mjs'
import { chunkById } from './destruction.mjs'
import { fixtureDamage } from './static-props.mjs'

// A fracture stays anchored in world space when the survey replaces a
// procedural facade, the camera moves or the material drops to a lower LOD.
const fissures = /* glsl */`
  vec2 breachNoise(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.xx+q.yz)*q.zy);
  }

  ${channelFinish}
  vec3 breachFinish(vec3 base,vec3 point,vec2 mark) {
    if (mark.x+mark.y<=0.) return base;
    vec2 p = vec2(point.x+.83*point.z,point.y-.36*point.z+.29*point.x);
    float grain = breachNoise(floor(p*54.)).x;
    float chip = breachNoise(floor(p*9.)).y;
    // The inset and inner lip are opaque. Skip the wall crack search and
    // soot layer underneath the exposed steel and aggregate.
    if (channelEdge<=.02) return cutFinish(base,point,grain,chip);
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
    vec3 burned = mix(cracked,vec3(.011,.010,.010)*(.75+.5*grain),pitCore);
    return channelEdge<2. ? cutFinish(burned,point,grain,chip) : burned;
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

function inject(shader,uniforms,position,trim,depth,deck) {
  Object.assign(shader.uniforms,uniforms)
  let prefix=deck==='fixture' ? '#define BREACH_FIXTURE\n' : deck ? '#define BREACH_DECK\n' : ''
  if (deck==='viaduct') {
    const varying='varying vec2 vPierAnchor;\n'
    prefix+='#define BREACH_PIERS\n'+varying
    shader.vertexShader=varying+'attribute vec2 pierAnchor;\n'+
      shader.vertexShader.replace('#include <project_vertex>', 'vPierAnchor=pierAnchor;\n#include <project_vertex>')
  }
  if (deck==='survey') {
    const varying='varying float vDeckClass;\n'
    prefix+='#define BREACH_SURVEY\n'+varying
    shader.vertexShader=varying+(depth?'attribute float surfaceClass;\n':'')+
      shader.vertexShader.replace('#include <project_vertex>', 'vDeckClass=surfaceClass;\n#include <project_vertex>')
  }
  if (position==='vCutLocal') {
    // The object can turn, pitch, sink or move between LOD batches without
    // re-uploading world coordinates for any of its holes.
    prefix='#define BREACH_INSTANCE\nvarying vec3 vCutLocal,vCutEye; varying float vCutSlot;\n'
    shader.vertexShader=prefix+'attribute float cutSlot;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      #ifdef USE_INSTANCING
        vCutSlot=cutSlot;
        vCutLocal=vec3(0.);
        vCutEye=vec3(0.);
        if(cutSlot>.5) {
          mat4 cutTransform=modelMatrix*instanceMatrix;
          float cutScale=max(.0001,length(cutTransform[0].xyz));
          vCutLocal=transformed*cutScale;
          vCutEye=(cameraPosition-cutTransform[3].xyz)*mat3(cutTransform)/cutScale;
        }
      #else
        vCutSlot=0.;
        vCutLocal=position;
        vCutEye=cameraPosition;
      #endif
    `)
  } else if (!position) {
    position = 'vBreachPoint'
    const varying = 'varying vec3 vBreachPoint;\n'
    shader.vertexShader = varying+shader.vertexShader.replace('#include <project_vertex>',projection)
    shader.fragmentShader = varying+shader.fragmentShader
  }
  // Compute and consume the cut in one scope. A live mouth, direction,
  // heat and lining across the entire PBR pass can spill registers even
  // for pixels on the intact side of the city.
  const lookup=`vec2 surfaceDamage = breachAt(${position},${trim});`
  const tone='#include <tonemapping_fragment>'
  let source=shader.fragmentShader
  // The survey samples its UV derivatives before the cut. A missing pane
  // or opaque bore wall needs no interior, glass or reflection lighting.
  const facade='/* before facade lighting */'
  const early=deck==='survey' && !depth && source.includes(facade)
  if (early) source=source.replace(facade,`${lookup}
        if (channelEdge>=0.)`)
  shader.fragmentShader = prefix+breachLookup+(depth ? '' : fissures)+(
    depth || !source.includes(tone)
      ? source.replace(/void\s+main\s*\(\s*\)\s*\{/, `$&\n ${lookup}`)
      : source.replace(tone,`
          ${early ? '' : lookup}
          gl_FragColor.rgb = breachFinish(gl_FragColor.rgb,${position},surfaceDamage);
          ${tone}`))
}

// The simulation owns the chunks. A scene has a single index, shared by
// survey levels, decorative trim, actual shadows and the reflection pass.
export function createBreachField(scene) {
  if (scene.userData.breachField) return scene.userData.breachField
  const index = breachIndex(chunkById)
  const patched = new WeakSet()
  function patch(material,position,trim='false',deck=false) {
    if (patched.has(material)) return material
    patched.add(material)
    const original = material.onBeforeCompile
    const key = material.customProgramCacheKey()+'|breach-'+(position ?? 'world')+'-'+trim+'-'+deck
    material.onBeforeCompile = function(shader,renderer) {
      original.call(this,shader,renderer)
      inject(shader,index.uniforms,position,trim,this.isMeshDepthMaterial || this.defines?.BREACH_INTERIOR,deck)
    }
    material.customProgramCacheKey = () => key
    material.needsUpdate = true
    return material
  }
  function mesh(object,position,overhang=false,deck=false) {
    // Survey shells can include an antenna above the highest occupied slab.
    // Clip that overhang in the same way for lighting and visible geometry.
    patch(object.material,position,overhang,deck)
    // The mesh owns this depth material and disposes it with its surface.
    object.customDepthMaterial ??= new MeshDepthMaterial({depthPacking:RGBADepthPacking})
    patch(object.customDepthMaterial,undefined,overhang,deck)
    return object
  }
  function instances(object) {
    const slots = new InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count),1)
      .setUsage(DynamicDrawUsage)
    object.geometry.setAttribute('cutSlot',slots)
    patch(object.material,'vCutLocal')
    if (object.castShadow) {
      object.customDepthMaterial ??= new MeshDepthMaterial({depthPacking:RGBADepthPacking})
      patch(object.customDepthMaterial,'vCutLocal')
      object.addEventListener('dispose',()=>object.customDepthMaterial.dispose())
    }
    object.userData.bindCut = (slot,id) => {
      const ptr = index.instances.get(id) ?? 0
      if (slots.array[slot]===ptr) return
      slots.array[slot]=ptr
      // A culled batch may not upload for many frames. Coalesce changes
      // in one range so offscreen instance reordering cannot grow a list.
      const range=slots.updateRanges[0]
      if (range) {
        const end=Math.max(range.start+range.count,slot+1)
        range.start=Math.min(slot,range.start)
        range.count=end-range.start
      } else slots.addUpdateRange(slot,1)
      slots.needsUpdate=true
    }
  }
  function dispose() {
    index.dispose()
    if (scene.userData.breachField===api) delete scene.userData.breachField
  }
  function update(state,events) {
    const rows=state?.damageChunks
    index.update(fixtureDamage(rows)?.display??rows,state?.time,events??state?.events)
  }
  const api = { patch,mesh,instances,update,dispose }
  scene.userData.breachField = api
  return api
}
