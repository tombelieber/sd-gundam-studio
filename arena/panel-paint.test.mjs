import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { localPaint, markPanels, envelope } from './panel-paint.mjs'

function makeBone(name) {
  return [name]
}

function makeGeometry(positions, skinIndices) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('skinIndex', new T.BufferAttribute(new Uint16Array(skinIndices), 4))
  return geometry
}

function readVec4(output, vertexIndex) {
  const array = output instanceof T.BufferAttribute ? output.array : output
  if (output instanceof T.BufferAttribute) {
    assert.equal(output.itemSize, 4)
  }
  const offset = vertexIndex * 4
  return [array[offset], array[offset + 1], array[offset + 2], array[offset + 3]]
}

function assertVec4Close(actual, expected, eps = 1e-5) {
  assert.equal(actual.length, 4)
  for (let i = 0; i < 4; i++) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= eps,
      `component ${i}: expected ${expected[i]}, got ${actual[i]}`,
    )
  }
}

function makeStandardShader() {
  return {
    uniforms: T.UniformsUtils.clone(T.ShaderLib.standard.uniforms),
    vertexShader: T.ShaderLib.standard.vertexShader,
    fragmentShader: T.ShaderLib.standard.fragmentShader,
  }
}

test('localPaint maps panel bone names to expected w channels and zeros unmarked bones', () => {
  const cases = [
    ['Set.R', 1],
    ['Slide.L', 1],
    ['Extension.R', 1],
    ['Elbow.L', 2],
    ['Guard.R', 2],
    ['Finger 3.1.L', 3],
    ['Petal.R', 4],
    ['Saber.L', 4],
    ['Wrist.L', 5],
    ['Spine', 0],
    ['Head', 0],
  ]

  const bones = cases.map(([name]) => makeBone(name))
  const inverses = cases.map(() => new T.Matrix4())
  const positions = []
  const skinIndices = []

  for (let i = 0; i < cases.length; i++) {
    positions.push(i + 1, -(i + 0.5), i * 0.25 + 2)
    skinIndices.push(i, 0, 0, 0)
  }

  const geometry = makeGeometry(positions, skinIndices)
  const out = localPaint(geometry, bones, inverses)

  for (let i = 0; i < cases.length; i++) {
    const [, expectedW] = cases[i]
    const actual = readVec4(out, i)
    if (expectedW === 0) {
      assertVec4Close(actual, [0, 0, 0, 0])
    } else {
      assertVec4Close(actual, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], expectedW])
    }
  }
})

test('localPaint handles left and right bone variants symmetrically', () => {
  const pairs = [
    ['Set.L', 'Set.R', 1],
    ['Slide.L', 'Slide.R', 1],
    ['Extension.L', 'Extension.R', 1],
    ['Elbow.L', 'Elbow.R', 2],
    ['Guard.L', 'Guard.R', 2],
    ['Finger 3.1.L', 'Finger 3.1.R', 3],
    ['Petal.L', 'Petal.R', 4],
    ['Saber.L', 'Saber.R', 4],
    ['Wrist.L', 'Wrist.R', 5],
  ]

  const names = pairs.flatMap(([left, right]) => [left, right])
  const bones = names.map(makeBone)
  const inverses = names.map(() => new T.Matrix4())
  const positions = names.flatMap((_, i) => [1 + i * 0.1, 2, 3])
  const skinIndices = names.flatMap((_, i) => [i, 0, 0, 0])

  const out = localPaint(makeGeometry(positions, skinIndices), bones, inverses)

  for (let i = 0; i < pairs.length; i++) {
    const expectedW = pairs[i][2]
    const leftVec = readVec4(out, i * 2)
    const rightVec = readVec4(out, i * 2 + 1)
    assert.equal(leftVec[3], expectedW)
    assert.equal(rightVec[3], expectedW)
  }
})

test('localPaint applies Three.js column-major rotation and translation and zeros unmarked vertices', () => {
  const rotTransA = new T.Matrix4()
    .compose(
      new T.Vector3(3, -4, 5),
      new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, -Math.PI / 4, Math.PI / 3)),
      new T.Vector3(1, 1, 1),
    )
    .invert()

  const rotTransB = new T.Matrix4()
    .compose(
      new T.Vector3(-2, 7, -1.5),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2),
      new T.Vector3(1, 1, 1),
    )
    .invert()

  const unmarkedInv = new T.Matrix4().makeTranslation(10, 20, 30)

  const p0 = new T.Vector3(1.5, -2, 4)
  const p1 = new T.Vector3(-0.5, 3.25, 1.75)
  const p2 = new T.Vector3(9, 8, 7)

  const geometry = makeGeometry(
    [p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z],
    [0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0],
  )
  const bones = [makeBone('Elbow.L'), makeBone('Wrist.L'), makeBone('Torso')]
  const inverses = [rotTransA, rotTransB, unmarkedInv]

  const out = localPaint(geometry, bones, inverses)

  const expected0 = p0.clone().applyMatrix4(rotTransA)
  const expected1 = p1.clone().applyMatrix4(rotTransB)

  assertVec4Close(readVec4(out, 0), [expected0.x, expected0.y, expected0.z, 2])
  assertVec4Close(readVec4(out, 1), [expected1.x, expected1.y, expected1.z, 5])
  assertVec4Close(readVec4(out, 2), [0, 0, 0, 0])
})

test('localPaint does not mutate shared source geometry, bones, or inverse matrices', () => {
  const geometry = makeGeometry([1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 1, 0, 0, 0])
  const bones = [makeBone('Set.R'), makeBone('Torso')]
  const inv0 = new T.Matrix4().makeRotationZ(Math.PI / 2).setPosition(2, 3, 4)
  const inv1 = new T.Matrix4().makeTranslation(-5, 6, -7)
  const inverses = [inv0, inv1]

  const posSnapshot = Float32Array.from(geometry.attributes.position.array)
  const skinSnapshot = Uint16Array.from(geometry.attributes.skinIndex.array)
  const inv0Snapshot = Array.from(inv0.elements)
  const inv1Snapshot = Array.from(inv1.elements)
  const boneNamesSnapshot = bones.map((b) => b[0])
  const attrKeysSnapshot = Object.keys(geometry.attributes).sort()

  localPaint(geometry, bones, inverses)

  assert.deepEqual(Array.from(geometry.attributes.position.array), Array.from(posSnapshot))
  assert.deepEqual(Array.from(geometry.attributes.skinIndex.array), Array.from(skinSnapshot))
  assert.deepEqual(Array.from(inv0.elements), inv0Snapshot)
  assert.deepEqual(Array.from(inv1.elements), inv1Snapshot)
  assert.deepEqual(bones.map((b) => b[0]), boneNamesSnapshot)
  assert.deepEqual(Object.keys(geometry.attributes).sort(), attrKeysSnapshot)
})

test('localPaint supports multiple invocations with independent results', () => {
  const geomA = makeGeometry([1, 0, 0], [0, 0, 0, 0])
  const geomB = makeGeometry([0, 2, 0], [0, 0, 0, 0])

  const outA = localPaint(geomA, [makeBone('Set.R')], [new T.Matrix4().makeTranslation(1, 0, 0)])
  const outB = localPaint(geomB, [makeBone('Saber.L')], [new T.Matrix4().makeTranslation(0, -1, 3)])

  assertVec4Close(readVec4(outA, 0), [2, 0, 0, 1])
  assertVec4Close(readVec4(outB, 0), [0, 1, 3, 4])
})

test('markPanels grafts onto existing onBeforeCompile and preserves customProgramCacheKey as prefix', () => {
  const mat = new T.MeshStandardMaterial()
  const calls = []
  const fakeRenderer = { tag: 'renderer' }

  mat.customProgramCacheKey = () => 'base-key-v1'
  mat.onBeforeCompile = (shader, renderer) => {
    calls.push(renderer)
    shader.uniforms.uOriginal = { value: 42 }
    shader.fragmentShader = `// original-compile-marker\n${shader.fragmentShader}`
  }

  markPanels(mat)

  const cacheKey = mat.customProgramCacheKey()
  assert.equal(typeof cacheKey, 'string')
  assert.ok(cacheKey.startsWith('base-key-v1'), `expected key "${cacheKey}" to start with "base-key-v1"`)
  assert.notEqual(cacheKey, 'base-key-v1')

  const shader = makeStandardShader()
  mat.onBeforeCompile(shader, fakeRenderer)

  assert.equal(calls.length, 1)
  assert.equal(calls[0], fakeRenderer)
  assert.equal(shader.uniforms.uOriginal?.value, 42)
  assert.match(shader.fragmentShader, /original-compile-marker/)
})

test('markPanels connects panelWet and ammo uniforms, passes panelPosition, and keeps lighting intact', () => {
  const mat = new T.MeshStandardMaterial()
  markPanels(mat)
  const shader = makeStandardShader()

  mat.onBeforeCompile(shader, {})

  assert.ok('panelWet' in shader.uniforms, 'missing panelWet uniform')
  assert.ok('ammo' in shader.uniforms, 'missing ammo uniform')
  assert.equal(typeof shader.uniforms.panelWet.value, 'number')
  assert.equal(typeof shader.uniforms.ammo.value, 'number')

  mat.userData.panelWet.value = 0.75
  mat.userData.ammo.value = 5
  assert.equal(shader.uniforms.panelWet.value, 0.75)
  assert.equal(shader.uniforms.ammo.value, 5)
  assert.equal(shader.uniforms.envelope, mat.userData.envelope)
  assert.match(shader.vertexShader, /\bpanelPosition\b/)
  assert.match(shader.fragmentShader, /\bpanelWet\b/)
  assert.match(shader.fragmentShader, /\bammo\b/)
  assert.match(shader.fragmentShader, /vPanel/)

  assert.match(shader.fragmentShader, /#include <lights_pars_begin>/)
  assert.match(shader.fragmentShader, /#include <lights_fragment_begin>/)
  assert.match(shader.fragmentShader, /#include <lights_fragment_end>/)
})

test('markPanels does not leak uniforms or cache key to other materials or ShaderLib', () => {
  const marked = new T.MeshStandardMaterial()
  const unmarked = new T.MeshStandardMaterial()

  markPanels(marked)

  const markedShader = makeStandardShader()
  const unmarkedShader = makeStandardShader()

  marked.onBeforeCompile(markedShader, {})
  unmarked.onBeforeCompile(unmarkedShader, {})

  assert.ok('panelWet' in markedShader.uniforms)
  assert.ok('ammo' in markedShader.uniforms)

  assert.equal('panelWet' in unmarkedShader.uniforms, false)
  assert.equal('ammo' in unmarkedShader.uniforms, false)
  assert.equal('panelWet' in T.ShaderLib.standard.uniforms, false)
  assert.equal('ammo' in T.ShaderLib.standard.uniforms, false)
  assert.notEqual(marked.customProgramCacheKey(), unmarked.customProgramCacheKey())
})

test('first-person exposure stays within the authored palette through dusk, storms and flashes', () => {
  const tint = new T.Vector3()
  assert.deepEqual(envelope(tint,{}).toArray(), [.96,.98,1.03])
  assert.deepEqual(envelope(tint,{night:.59}).toArray(), [1.06,.89,.78])
  assert.deepEqual(envelope(tint,{cloud:1,rain:1}).toArray(), [.52,.69,.86])
  const dark = envelope(tint,{night:1}).clone()
  assert.ok(dark.x < dark.y && dark.y < dark.z && dark.z < 1)
  let previous = dark.x
  for(let i=0; i<=100; i++){
    const next = envelope(tint,{night:1,lightning:i/100})
    assert.equal(next,tint)
    assert.ok(next.x >= previous && next.x - previous < .01)
    previous = next.x
  }
})
