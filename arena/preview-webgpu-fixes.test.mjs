import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { createDynamicOrthoSlot, bindDynamicOrthoLayer, createOrthoSamplerTSL, orthoKey } from './terrain-ortho.mjs'
import { createGpuPacer } from './gpu-pacer.mjs'
import { releaseImageOnUpload } from './texture-memory.mjs'
import { copyBlendProps } from './armament-optics-material.mjs'
import { ensureTslRuntime } from './renderer-backend.mjs'

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

test('survey-light WebGPU TSL binds per-object material.map via materialReference so shared cache keys never cross-bind districts', () => {
  const lightSrc = fs.readFileSync(new URL('./survey-light.mjs', import.meta.url), 'utf8')
  assert.match(lightSrc, /TSL\.materialReference\('map',\s*'texture'\)/, 'survey-light TSL must sample per-object material.map via materialReference')
  assert.doesNotMatch(lightSrc, /Object\.defineProperty\(texNode,\s*'_value'/, 'survey-light TSL must not close over District #1 mat.map inside a shared customProgramCacheKey')
  withWebGPU(() => {
    const light = districtWeather(null)
    const placeholder = new T.Texture()
    const realAtlas = new T.DataTexture(new Uint8Array([10, 20, 30, 255]), 1, 1)
    realAtlas.needsUpdate = true
    const matA = light.material(placeholder)
    const matB = light.material(realAtlas)
    assert.equal(matA.customProgramCacheKey(), matB.customProgramCacheKey())
    assert.equal(matA.map, placeholder)
    assert.equal(matB.map, realAtlas)
    matA.map = realAtlas
    assert.equal(matA.map, realAtlas)
  })
})

test('survey-fall WebGPU TSL uses varyingProperty for vSfState/vSfRot instead of read-only .toVarying()', () => {
  const src = fs.readFileSync(new URL('./survey-fall.mjs', import.meta.url), 'utf8')
  assert.match(src, /varyingProperty\('vec3',\s*'vSfState'\)/)
  assert.match(src, /varyingProperty\('vec4',\s*'vSfRot'\)/)
  assert.doesNotMatch(src, /\.toVarying\('vSfState'\)/)
  assert.doesNotMatch(src, /\.toVarying\('vSfRot'\)/)

  withWebGPU(() => {
    const scene = new T.Scene()
    const light = districtWeather(null)
    const released = fallingSurvey(scene, light, () => null)
    const geo = new T.PlaneGeometry()
    const vCount = geo.attributes.position.count
    geo.setAttribute('exposureSeed', new T.BufferAttribute(new Float32Array(vCount), 1))
    geo.setAttribute('surfaceClass', new T.BufferAttribute(new Float32Array(vCount), 1))
    const sample = new T.Mesh(geo, light.material(new T.Texture()))
    assert.doesNotThrow(() => released.prepare(sample))
  })
})

test('WebGPU TSL shaders avoid pow(possibly_negative, 2) NaN traps and mod(vec, scalar) type mismatches', () => {
  const opticsSrc = fs.readFileSync(new URL('./armament-optics-material.mjs', import.meta.url), 'utf8')
  const bloomStart = opticsSrc.indexOf("if (name === 'Bloom')")
  const engravedStart = opticsSrc.indexOf("else if (name === 'Engraved light')")
  const pulseBlock = opticsSrc.slice(bloomStart, engravedStart).replace(/\/\/[^\n]*/g, '')
  assert.doesNotMatch(pulseBlock, /\bpow\([^;\n]*,\s*2\b/, 'Chalk/Bloom/Vapour must use sq() instead of pow(..., 2)')
  assert.match(pulseBlock, /p = curl\(p,/, 'Vapour TSL must restore full 6-vortex curl() choreography')
  assert.match(pulseBlock, /haloRadius/, 'Chalk TSL must restore full Studio lance head/rim/orb/fan choreography')

  const modelSrc = fs.readFileSync(new URL('./model.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(modelSrc, /railP\s*=\s*exp\(pow\(/, 'model.mjs railP must not call pow(possibly_negative, 2)')
  assert.doesNotMatch(modelSrc, /coatLine\s*=\s*exp\(pow\(/, 'model.mjs coatLine must not call pow(possibly_negative, 2)')

  const rainSrc = fs.readFileSync(new URL('./rain.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(rainSrc, /wrap\s*=\s*\(p,\s*span\)\s*=>\s*mod\(/, 'rain.mjs wrap must not call TSL mod(vec3, scalar/vec3(scalar)) which emits invalid tsl_mod_vec3 in r185')
  assert.match(rainSrc, /u\.sub\(floor\(u\.div\(span\)\)\.mul\(span\)\)/, 'rain.mjs wrap must use floor-based modulo for WGSL vec3/f32 safety')

  const scudSrc = fs.readFileSync(new URL('./rain-scud.mjs', import.meta.url), 'utf8')
  const scudTslBlock = scudSrc.slice(0, scudSrc.indexOf('export function scud('))
  assert.doesNotMatch(scudTslBlock, /\bmod\([^;\n]*1440\.0/, 'rain-scud.mjs TSL must not call mod(vec2, 1440.0)')
  assert.match(scudTslBlock, /driftU\.sub\(floor\(driftU\.div\(1440\.0\)\)\.mul\(1440\.0\)\)/, 'rain-scud.mjs TSL must use floor-based modulo')
})

test('WebGPU Wings of Light and copyBlendProps never rely on unimplemented ConstantColorFactor', async () => {
  await ensureTslRuntime()
  withWebGPU(() => {
    const src = {
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      blendSrcAlpha: T.ConstantAlphaFactor,
      blendAlpha: 0.5,
      blendDstAlpha: T.OneMinusSrcAlphaFactor,
    }
    const dst = new WebGPU.NodeMaterial()
    copyBlendProps(src, dst)
    assert.equal(dst.blendSrcAlpha, WebGPU.OneFactor)
    assert.notEqual(dst.blendSrcAlpha, WebGPU.ConstantColorFactor)
  })
  const photonsSrc = fs.readFileSync(new URL('../photons.js', import.meta.url), 'utf8')
  assert.doesNotMatch(photonsSrc, /blendSrcAlpha:\s*WebGPU\.ConstantColorFactor/, 'photons.js must not use unimplemented ConstantColorFactor')
})

test('render-worker forwards distinct view.fx confirmed online shots separately from view.events', () => {
  const clientSrc = fs.readFileSync(new URL('./render-worker-client.mjs', import.meta.url), 'utf8')
  const entrySrc = fs.readFileSync(new URL('./render-worker-entry.mjs', import.meta.url), 'utf8')
  assert.match(clientSrc, /fxEvents:\s*fxCues/)
  assert.match(entrySrc, /pendingFxEvents/)
  assert.match(entrySrc, /setCombat2FrameFn\?\.\(f\.state,\s*fxEvents\)/)
})

test('dynamic WebGPU ortho slot streams lazily and gpu-pacer skips un-uploaded empty textures', () => {
  const slot = createDynamicOrthoSlot()
  assert.equal(slot.map.value, null)
  assert.equal(slot.bounds.value.z, 0)
  const ortho = { isDynamicOrtho: true, inner: slot, outer: null, wing: null }
  assert.equal(orthoKey(ortho), 'dynamic-single')

  withWebGPU(() => {
    const sample = createOrthoSamplerTSL(TSL, WebGPU, ortho)
    assert.equal(typeof sample, 'function')
  })

  const tex = new T.DataTexture(new Uint8Array([1, 2, 3, 255]), 1, 1)
  tex.flipY = true
  bindDynamicOrthoLayer(slot, { texture: tex, west: -100, east: 100, north: -50, south: 50 })
  assert.equal(slot.map.value, tex)
  assert.ok(Math.abs(slot.bounds.value.z - 0.005) < 1e-6)

  // gpu-pacer must NOT invoke onUploaded (hiding skyline proxy) for an un-uploaded texture with null image.
  const uploaded = []
  const renderer = { initTexture() {} }
  const pacer = createGpuPacer(renderer)
  const emptyTex = new T.Texture() // source.data === null, never uploaded
  pacer.enqueueTexture(emptyTex, 2, 1, () => uploaded.push('bad'))
  const goodTex = new T.Texture({ width: 4, height: 4, close() {} })
  releaseImageOnUpload(goodTex)
  goodTex.onUpdate(goodTex) // marks _uploaded = true and clears image
  pacer.enqueueTexture(goodTex, 2, 2, () => uploaded.push('already-uploaded'))
  pacer.beginFrame(16.6)
  pacer.pumpUploads(true)
  assert.deepEqual(uploaded, ['already-uploaded'])
})
