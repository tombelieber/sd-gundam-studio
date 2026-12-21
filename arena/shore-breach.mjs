import { InstancedBufferAttribute, Vector4 } from 'three'
import { sites } from './skyline-sites.mjs'

export const ferryLots = sites.filter(s=>s.lot[4]===-1).sort((a,b)=>a.x-b.x)

// The outside flanges, projecting canopies and return stairs can extend
// beyond a surveyed shell. Sample those fragments at the nearest edge of
// their own support, while keeping every interior fracture in world space.
const bounds = [new Vector4(0,0,0,0),new Vector4(0,0,0,0)]
for (const {x,z,lot} of ferryLots) {
  const limits = new Vector4(Infinity, Infinity, -Infinity, -Infinity)
  for (let i=5; i<lot.length; i+=2) {
    const u=x+lot[i]/10, v=z+lot[i+1]/10
    limits.x=Math.min(limits.x,u)
    limits.y=Math.min(limits.y,v)
    limits.z=Math.max(limits.z,u)
    limits.w=Math.max(limits.w,v)
  }
  bounds.push(limits)
}

export function pierFinish(material, field) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    material.userData.pierLimits = bounds
    const key = (material.customProgramCacheKey?.() ?? '') + '|terminal'
    material.customProgramCacheKey = () => key
    field?.patchNode?.(material, 'ferrySurface', true)
    return
  }
  const original = material.onBeforeCompile
  const key = material.customProgramCacheKey() + '|terminal'
  material.onBeforeCompile = function(shader, renderer) {
    original.call(this, shader, renderer)
    shader.uniforms.pierLimits = {value:bounds}
    const varyings = 'varying vec4 ferryPoint;\n'
    shader.vertexShader = 'attribute float terminal;\n' + varyings + shader.vertexShader.replace(
      '#include <project_vertex>', `
        #include <project_vertex>
        vec4 locationAtPier=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          locationAtPier=instanceMatrix*locationAtPier;
        #endif
        ferryPoint=vec4((modelMatrix*locationAtPier).xyz,terminal);
      `)
    shader.fragmentShader = varyings + `
      uniform vec4 pierLimits[` + bounds.length + `];
      vec3 ferrySurface(){
        // Gate zero identifies unrelated scenery in the shared batches.
        if (ferryPoint.w<.5) return breachHigh+vec3(1.);
        // Surveyed outer piers carry their own world-space contact rings.
        if (ferryPoint.w>254.5) return ferryPoint.xyz;
        vec4 limit=pierLimits[int(ferryPoint.w+.5)];
        vec3 p=ferryPoint.xyz;
        p.xz=clamp(p.xz,limit.xy,limit.zw);
        return p;
      }
    ` + shader.fragmentShader
  }
  material.customProgramCacheKey = () => key
  field.patch(material,'ferrySurface()',true)
}

export function pierInstances(mesh, terminals, field) {
  if (!field) return
  mesh.geometry.setAttribute('terminal', new InstancedBufferAttribute(terminals, 1))
  pierFinish(mesh.material, field)
}
