import test from 'node:test'
import assert from 'node:assert/strict'
import {ShaderLib, Vector3} from 'three'
import {districtWeather} from './survey-light.mjs'

const baseVert = ShaderLib.lambert.vertexShader
const baseFrag = ShaderLib.lambert.fragmentShader
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5)

const compile = opts => {
  const fx = districtWeather(opts)
  const mat = fx.material(null)
  const shader = {uniforms: {}, vertexShader: baseVert, fragmentShader: baseFrag}
  mat.onBeforeCompile(shader)
  return {fx, mat, shader}
}

const combos = [
  ['none', {}],
  ['lots', {lots: {value: {}}}],
  ['rooms+district', {rooms: {value: {}}, district: {value: {}}}],
  ['all', {rooms: {value: {}}, district: {value: {}}, lots: {value: {}}}]
]

test('all survey variants inject one material pass with a common derivative footprint', () => {
  for (const [name, opts] of combos) {
    const {mat, shader: {vertexShader: vert, fragmentShader: frag}} = compile(opts)
    assert.equal(mat.type, 'MeshLambertMaterial', name)
    assert.equal(frag.split('vec3 brickRelief(').length - 1, 1, name)
    assert.equal(frag.match(/\bbrickRelief\s*\(/g)?.length, 2, name)
    assert.match(frag, /market\s*&&\s*detailLevel\s*>\s*0?\.5[\s\S]{0,240}brickRelief\s*\(/, name)
    assert.match(frag, /abs\(\s*kind\s*-\s*22\.0?\s*\)\s*<\s*0?\.1/, name)
    assert.match(frag, /abs\(kind-23\.\).*detailLevel.*caseGlass\(/, name)
    assert.match(vert, /\bsurfaceClass\b/, name)
    assert.match(vert, /\bvSurveyFace\b/, name)
    assert.match(frag, /\bvSurveyFace\b/, name)
    mat.dispose()
    assert.match(frag, /fwidth\(\s*vPoint\s*\)/, name)
  }
  assert.equal(ShaderLib.lambert.vertexShader, baseVert)
  assert.equal(ShaderLib.lambert.fragmentShader, baseFrag)
})

test('updates climate and normalized sun without cross-variant leakage', () => {
  const a = compile({rooms: {value: {}}, district: {value: {}}, lots: {value: {}}})
  const b = compile()
  a.fx.update({}, {wet: .75, night: .9, sun: new Vector3(1, 0, 0)}, 42)
  b.fx.update({}, {wet: 0, night: 0, sun: new Vector3(0, 3, 4).normalize()}, 99)
  const {climate: {value: ca}, districtSun: {value: sa}} = a.shader.uniforms
  const {climate: {value: cb}, districtSun: {value: sb}} = b.shader.uniforms
  assert.ok(ca.isVector4 && sa.isVector3 && ca !== cb && sa !== sb)
  for (const [actual, expected] of [
    [ca.y, .9], [ca.w, .75], [cb.y, 0], [cb.w, 0],
    [sa.x, 1], [sa.length(), 1], [sb.y, .6], [sb.z, .8], [sb.length(), 1]
  ]) near(actual, expected)
})
