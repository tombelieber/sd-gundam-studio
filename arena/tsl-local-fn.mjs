/**
 * Wraps a layout-scoped `TSL.Fn(jsFunc).setLayout(layout)` so its compiled WGSL
 * `FunctionNode` is cached strictly per `(WGSLNodeBuilder, shaderStage)` instead
 * of globally per `renderer.backend`.
 *
 * Three.js r185's `NodeBuilder.buildFunctionNode()` caches `FunctionNode` per
 * backend keyed by `ShaderNode`. When a `.setLayout()` function captures outer
 * uniforms/textures and compiles across 2+ pipelines (e.g. main pass + mirror /
 * shadow pass, or shared breach-field materials), pipeline #2 reuses pipeline #1's
 * hardcoded `nodeUniformN` names and fails WebGPU WGSL validation. Scoping the
 * `ShaderNode` per `(builder.uniforms, shaderStage)` keeps function-local `var`
 * storage (<= 256B `var<private>`) and guarantees valid bindings on every pass.
 *
 * Kept dependency-free so World Pack B modules never pull in webgpu-core files.
 */
export function tslLocalFn(TSL, jsFunc, layout) {
  const perBuilder = new WeakMap()
  return (...args) => TSL.Fn((_, builder) => {
    const key = builder.uniforms || builder
    let stages = perBuilder.get(key)
    if (!stages) {
      stages = Object.create(null)
      perBuilder.set(key, stages)
    }
    const stage = builder.shaderStage || 'fragment'
    let fn = stages[stage]
    if (!fn) {
      fn = TSL.Fn(jsFunc).setLayout(layout)
      stages[stage] = fn
    }
    return fn(...args)
  })()
}
