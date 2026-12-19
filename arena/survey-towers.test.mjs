import assert from 'node:assert/strict'
import test from 'node:test'
import { Mesh, Scene, ShaderLib } from 'three'
import { createBreachField } from './breach-field.mjs'
import { districtWeather } from './survey-light.mjs'

function shaderOf(material, source) {
  const shader = { ...source, uniforms: {} }
  material.onBeforeCompile(shader)
  return shader
}

test('landmark profiles share the survey pass and retain destruction on colour and depth', t => {
  const scene = new Scene()
  const breach = createBreachField(scene)
  t.after(() => breach.dispose())
  const keys = new Set()
  for (const rooms of [false, true]) for (const lots of [false, true]) {
    const shared = {
      ...(rooms && {rooms:{value:{}}, district:{value:{}}}),
      ...(lots && {lots:{value:{}}}),
    }
    const weather = districtWeather(shared)
    const material = weather.material(null)
    const mesh = breach.mesh(new Mesh(undefined, material), 'vPoint', true, 'survey')
    t.after(() => {
      mesh.geometry.dispose()
      mesh.customDepthMaterial.dispose()
      material.dispose()
    })
    keys.add(material.customProgramCacheKey())
    const { fragmentShader: frag, uniforms } = shaderOf(material, ShaderLib.lambert)
    const depth = shaderOf(mesh.customDepthMaterial, ShaderLib.depth)
    assert.match(frag, /surfaceDamage = breachAt\(vPoint,true\)/)
    assert.equal(frag.split('surfaceDamage = breachAt(').length,2)
    const cut=frag.indexOf('surfaceDamage = breachAt(')
    assert.ok(frag.indexOf('pixelFootprint = fwidth(vPoint)')<cut)
    assert.ok(cut<frag.indexOf('outgoingLight = weathered('))
    assert.match(frag,/if \(channelEdge>=0\.\)\s+outgoingLight = weathered\(/)
    assert.match(depth.fragmentShader, /surfaceDamage = breachAt\(vBreachPoint,true\)/)
    assert.ok(frag.indexOf('float nfLine(') >= 0)
    assert.ok(frag.indexOf('float nfLine(') < frag.indexOf('vec3 hallRoof('))
    for (const name of ['bankWeb', 'bankTruss', 'ifcBlades', 'ifcFrame', 'iccFrame', 'hallRoof', 'hallSoffit']) {
      assert.equal(frag.split(name+'(').length, 3, name+' must be defined and called once')
      assert.ok(!depth.fragmentShader.includes(name+'('))
    }
    // Each tower starts with the current reflection and room lighting.
    const finish = frag.indexOf('vec3 result = mix(base,finish,layer)')
    const damage = frag.indexOf('gl_FragColor.rgb = breachFinish(')
    assert.ok(finish >= 0)
    for (const name of ['bankTruss', 'ifcFrame', 'iccFrame']) {
      const profile = frag.indexOf('result = '+name+'(result,')
      assert.ok(finish < profile && profile < damage, name+' must preserve glass and precede damage')
    }
    weather.update(scene, {night:1, wet:.73}, 40)
    assert.equal(uniforms.climate.value.y, 1)
    assert.equal(uniforms.climate.value.w, .73)
  }
  assert.equal(keys.size, 4)
})
