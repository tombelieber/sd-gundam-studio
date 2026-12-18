import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DirectionalLight, FogExp2, LinearMipmapLinearFilter, NoColorSpace, PerspectiveCamera, Scene
} from 'three'
import { createBreachField } from './breach-field.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { surveyAtlas } from './survey-format.mjs'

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
