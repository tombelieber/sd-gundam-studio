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
    const { TSL, WebGPU } = rt
    material.userData.pierLimits = bounds
    const key = (material.customProgramCacheKey?.() ?? '') + '|terminal'
    material.customProgramCacheKey = () => key
    if (material.userData._hasTerminalAttr) {
      const flat = new Float32Array(bounds.length * 4)
      for (let i = 0; i < bounds.length; i++) {
        flat[i * 4] = bounds[i].x
        flat[i * 4 + 1] = bounds[i].y
        flat[i * 4 + 2] = bounds[i].z
        flat[i * 4 + 3] = bounds[i].w
      }
      const pierStorage = new WebGPU.StorageBufferAttribute(flat, 4)
      const uPierLimits = TSL.storage(pierStorage, 'vec4', bounds.length).toReadOnly()
      const vFerry = TSL.varyingProperty('vec4', 'vFerryPoint')
      const prevPos = material.positionNode
      material.positionNode = TSL.Fn(() => {
        const p = prevPos ? prevPos : TSL.positionLocal
        const wp = TSL.modelWorldMatrix.mul(TSL.vec4(p, 1.0)).xyz
        vFerry.assign(TSL.vec4(wp, TSL.attribute('terminal', 'float')))
        return p
      })()
      const hiVec = field?.uniforms?.breachHigh
        ? TSL.uniform(field.uniforms.breachHigh.value)
        : TSL.vec3(1e5)
      if (field?.uniforms?.breachHigh) {
        hiVec.onUpdate(() => { hiVec.value = field.uniforms.breachHigh.value; return hiVec.value }, TSL.NodeUpdateType.OBJECT)
      }
      material.userData.ferrySurfaceNode = TSL.Fn(() => {
        const term = vFerry.w
        const raw = vFerry.xyz
        const idx = TSL.clamp(TSL.int(term.add(0.5)), 0, Math.max(0, bounds.length - 1))
        const lim = uPierLimits.element(idx)
        const clamped = TSL.vec3(
          TSL.clamp(raw.x, lim.x, lim.z),
          raw.y,
          TSL.clamp(raw.z, lim.y, lim.w)
        )
        return TSL.select(term.lessThan(0.5), hiVec.add(1.0), TSL.select(term.greaterThan(254.5), raw, clamped))
      })
    }
    field?.patch?.(material, 'ferrySurface', true)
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
  if (mesh.material?.userData) mesh.material.userData._hasTerminalAttr = true
  pierFinish(mesh.material, field)
}
