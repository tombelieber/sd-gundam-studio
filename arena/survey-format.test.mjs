import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DirectionalLight, FogExp2, LinearMipmapLinearFilter, NoColorSpace, PerspectiveCamera, SRGBColorSpace, Scene, Texture
} from 'three'
import { createBreachField } from './breach-field.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { loadOrthophoto, orthophotoTexture, surveyAtlas } from './survey-format.mjs'
import { orthoShader } from './terrain-ortho.mjs'

test('a streamed district uploads one sRGB frame, preserves mip filtering and releases its bitmap', () => {
  let releases = 0
  const bitmap = { width: 4096, height: 4096, close() { ++releases } }
  const map = surveyAtlas(bitmap)
  assert.equal(map.image, bitmap)
  assert.equal(map.isVideoFrameTexture, true)
  assert.equal(map.internalFormat, 'SRGB8_ALPHA8')
  assert.equal(map.colorSpace, NoColorSpace, 'skip redundant shader decoding of hardware sRGB')
  assert.equal(map.generateMipmaps, true)
  assert.equal(map.minFilter, LinearMipmapLinearFilter)
  assert.equal(map.anisotropy, 4)
  assert.equal(map.flipY, false)
  const initialVersion = map.version
  assert.ok(initialVersion > 0)
  map.update()
  map.update()
  assert.equal(map.version, initialVersion, 'the static photo is uploaded only once')
  assert.equal(releases, 0)
  map.dispose()
  assert.equal(releases, 1)
})

test('district color and alpha-tested shadow programs prepare off-scene before streaming', async () => {
  const scene = new Scene()
  const sun = new DirectionalLight()
  sun.castShadow = true
  scene.add(sun)
  scene.fog = new FogExp2()
  const field = createBreachField(scene)
  const pending = []
  const renderer = {
    compileAsync(mesh, camera, target) {
      return new Promise(resolve => pending.push({ mesh, camera, target, resolve }))
    }
  }
  const camera = new PerspectiveCamera()
  const paths = { survey: [{ id: 1, base: 'test' }] }
  const group = surveyDistricts(scene, paths, null, null, async () => { throw Error('offline') })
  const preparing = group.prepare(renderer, camera)
  assert.equal(group.prepare(renderer, camera), preparing)
  assert.equal(pending.length, 2)
  const [color, depth] = pending
  assert.equal(color.target, scene)
  assert.equal(color.camera, camera)
  assert.equal(depth.camera, camera)
  assert.equal(color.mesh.parent, null)
  assert.equal(depth.mesh.parent, null)
  assert.ok(color.mesh.geometry.attributes.normal)
  assert.ok(color.mesh.geometry.attributes.uv)
  assert.equal(depth.target.fog, null)
  assert.equal(depth.target.children.length, 1)
  assert.equal(depth.target.children[0].castShadow, true)
  assert.equal(sun.parent, scene)
  assert.equal(depth.mesh.material, color.mesh.customDepthMaterial)
  for (const key of ['side', 'alphaTest', 'map']) {
    assert.equal(depth.mesh.material[key], color.mesh.material[key])
  }

  const resources = [color.mesh.geometry, color.mesh.material, color.mesh.material.map, depth.mesh.material]
  let released = 0
  for (const item of resources) item.addEventListener('dispose', () => ++released)
  group.dispose()
  depth.resolve()
  await group.ready
  assert.equal(released, 0)
  color.resolve()
  await preparing
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(released, resources.length)
  assert.equal(group.prepare(renderer, camera), undefined)
  field.dispose()
})

test('pre-flipped orthophotos and fallback textures register north at V=1 and south at V=-0', async () => {
  let releases = 0
  const calls = [], innerImage = { width: 2048, height: 2048 }, bitmap = { width: 2048, height: 2048, close() { ++releases } }
  const innerMap = await orthophotoTexture(new Texture(innerImage), async function (image, options) {
    calls.push({ receiver: this, image, options })
    return bitmap
  })
  assert.ok(calls.length === 1 && calls[0].receiver === globalThis && calls[0].image === innerImage)
  assert.deepEqual(calls[0].options, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  assert.ok(innerMap.image === bitmap && innerMap.internalFormat === 'SRGB8_ALPHA8')
  const outerSource = Object.assign(new Texture({ width: 1024, height: 1024 }), { flipY: false })
  const outerMap = await orthophotoTexture(outerSource, async () => { throw new Error('decode failed') })
  assert.ok(outerMap === outerSource && outerMap instanceof Texture && outerMap.isTexture === true)
  const zones = [
    { texture: innerMap, west: -100, east: 100, north: -200, south: 200, ground: 'hkGround', bounds: 'hkBounds', isVideo: true, colorSpace: NoColorSpace },
    { texture: outerMap, west: -500, east: 500, north: -600, south: 600, ground: 'hkGroundFar', bounds: 'hkBoundsFar', isVideo: undefined, colorSpace: SRGBColorSpace }
  ]
  const shader = { uniforms: {}, fragmentShader: '' }
  orthoShader(shader, { ...zones[0], outer: zones[1] })
  for (const { texture, ground, bounds, isVideo, colorSpace, north, south } of zones) {
    const b = shader.uniforms[bounds].value
    assert.ok(shader.uniforms[ground].value === texture && texture.isVideoFrameTexture === isVideo && texture.colorSpace === colorSpace && texture.anisotropy === 4 && texture.flipY === true)
    assert.equal((north - b.y) * b.w, 1)
    assert.equal((south - b.y) * b.w, -0)
  }
  assert.equal(releases, 0)
  innerMap.dispose()
  assert.equal(releases, 1)
})

test('loading an orthophoto passes compressed bytes directly to the bitmap decoder', async () => {
  const blob = new Blob(['map'], { type: 'image/webp' })
  let closed = 0
  const bitmap = { width: 16, height: 8, close() { closed++ } }
  const map = await loadOrthophoto('/map.webp', null, async function (source, options) {
    assert.equal(this, globalThis)
    assert.equal(source, blob)
    assert.deepEqual(options, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    return bitmap
  }, async (url, options) => {
    assert.equal(url, '/map.webp')
    assert.equal(options.mode, 'same-origin')
    return { ok: true, blob: async () => blob }
  })
  assert.equal(map.image, bitmap)
  assert.equal(map.internalFormat, 'SRGB8_ALPHA8')
  assert.equal(map.flipY, true)
  map.dispose()
  assert.equal(closed, 1)
})

test('a rejected bitmap reuses its response bytes and revokes the temporary URL, even on image failure', async () => {
  const source = new Texture({ width: 8, height: 4 })
  const reject = async () => { throw Error('unsupported bitmap') }
  let requests = 0, local
  const request = async () => {
    requests++
    return new Response('map', { headers: { 'content-type': 'image/webp' } })
  }
  const loader = { async loadAsync(url) {
    local = url
    assert.match(url, /^blob:/)
    assert.equal(await (await fetch(url)).text(), 'map')
    return source
  } }
  const map = await loadOrthophoto('/map.webp', loader, reject, request)
  assert.equal(map, source)
  assert.equal(map.colorSpace, SRGBColorSpace)
  assert.equal(map.anisotropy, 4)
  assert.equal(requests, 1)
  await assert.rejects(fetch(local))
  loader.loadAsync = async url => { local = url; throw Error('bad image') }
  await assert.rejects(loadOrthophoto('/map.webp', loader, reject, request), /bad image/)
  await assert.rejects(fetch(local))
})

test('missing bitmap support takes the direct image path and missing optional maps are skipped', async () => {
  const source = new Texture()
  const loader = { async loadAsync(url) { assert.equal(url, '/map.webp'); return source } }
  const map = await loadOrthophoto('/map.webp', loader, null, () => assert.fail('duplicate request'))
  assert.equal(map, source)
  assert.equal(map.flipY, true)
  assert.equal(map.colorSpace, SRGBColorSpace)
  const missing = await loadOrthophoto('/missing.webp', null, () => assert.fail('empty response'), async () => ({ ok: false }))
  assert.equal(missing, null)
})
