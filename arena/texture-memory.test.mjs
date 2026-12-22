import assert from 'node:assert/strict'
import test from 'node:test'
import { DataTexture, Texture } from 'three'
import { createGpuPacer } from './gpu-pacer.mjs'
import { releaseImageOnUpload, releaseDataTextureOnUpload, downsampleChartPreview, recoverRegisteredTextures, recoveryRegistrySize } from './texture-memory.mjs'
import { surveyAtlas, loadOrthophoto } from './survey-format.mjs'
import { drawChart } from './chart-surface.mjs'

for (const kind of ['bitmap', 'canvas']) {
  for (const upload of [true, false]) {
    test(`${kind} backing is released once on ${upload ? 'upload' : 'early disposal'}`, () => {
      let releases = 0, width = 64
      const image = kind === 'bitmap' ? { close() { releases++ } } : {
        getContext() {}, height: 32,
        get width() { return width },
        set width(value) { width = value; releases++ }
      }
      const tex = new Texture(image)
      const order = []
      tex.onUpdate = value => order.push(value)
      assert.equal(releaseImageOnUpload(tex, value => order.push(value)), tex)
      const versions = [tex.version, tex.source.version]
      assert.equal(tex.source.data, image)
      assert.equal(releases, 0)
      if (upload) {
        tex.onUpdate(tex)
        assert.equal(tex.onUpdate, null)
        assert.equal(tex.source.data, null)
        assert.equal(releases, 1)
        assert.deepEqual([tex.version, tex.source.version], versions)
      }
      tex.dispose()
      tex.dispose()
      assert.deepEqual(order, upload ? [tex, image] : [])
      assert.equal(releases, 1)
      if (kind === 'canvas') assert.deepEqual([image.width, image.height], [0, 0])
    })
  }
}

test('dropping a district before its upload skips the closed bitmap and keeps the next slot', () => {
  const uploads = []
  const pacer = createGpuPacer({ initTexture: texture => uploads.push(texture) })
  let closed = 0
  const dropped = surveyAtlas({ close() { closed++ } })
  const next = new Texture({})
  pacer.enqueueTexture(dropped)
  pacer.enqueueTexture(next)
  dropped.dispose()
  pacer.beginFrame()
  assert.equal(pacer.pumpUploads(), true)
  assert.deepEqual(uploads, [next])
  assert.equal(dropped.image, null)
  assert.equal(closed, 1)
})

test('survey atlas captures the live frame before closing without scheduling a new upload', () => {
  const events = []
  const bitmap = { close: () => events.push('close') }
  const map = surveyAtlas(bitmap, { onBeforeRelease: image => events.push(image) })
  const version = map.version
  assert.equal(map.image, bitmap)
  assert.deepEqual(events, [])
  map.onUpdate(map)
  assert.equal(map.source.data, null)
  assert.equal(map.version, version)
  map.dispose()
  assert.deepEqual(events, [bitmap, 'close'])
})

test('orthophoto preview failure cannot leak or invalidate a replacement image', async () => {
  let closed = 0
  const replacement = {}
  const map = await loadOrthophoto('photo', null, async () => ({ close() { closed++ } }),
    async () => ({ ok: true, blob: async () => new Blob() }),
    { onBeforeRelease() { map.source.data = replacement; throw Error('preview unavailable') } })
  map.onUpdate(map)
  assert.equal(map.image, replacement)
  assert.equal(closed, 1)
})

test('flight chart draws the bounded north-up preview without flipping twice', t => {
  const bitmap = { width: 4096, height: 3266 }
  const calls = []
  const record = name => (...args) => calls.push([name, ...args])
  const canvas = { getContext: () => ({
    translate: record('translate'), scale: record('scale'), drawImage: record('draw')
  }) }
  const chartImage = downsampleChartPreview(bitmap, undefined, { createElement: () => canvas })
  assert.deepEqual([chartImage.width, chartImage.height], [1024, 817])
  assert.deepEqual(calls, [['translate', 0, 817], ['scale', 1, -1], ['draw', bitmap, 0, 0, 1024, 817]])
  calls.length = 0
  const previous = globalThis.Path2D
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} rect() {} addPath() {} }
  t.after(() => { if (previous) globalThis.Path2D = previous; else delete globalThis.Path2D })
  const gradient = () => ({ addColorStop() {} })
  const ctx = new Proxy({
    createLinearGradient: gradient, createRadialGradient: gradient,
    drawImage: record('draw'), scale: record('scale')
  }, { get: (target, key) => target[key] ?? (() => {}) })
  drawChart(ctx, 500, 400, { scale: 2, ox: 0, oy: 0 },
    { chartImage, texture: { image: null }, rect: [-100, -80, 200, 160] })
  assert.deepEqual(calls.slice(0, 1), [['draw', canvas, 0, 0, 400, 320]])
})

test('recovery registry restores freed textures on context restore and cleans up on dispose', async () => {
  const fresh = { id: 'restored-bitmap' }
  const initialSize = recoveryRegistrySize()
  const tex = new Texture({ close() {} })
  const reuploaded = []
  releaseImageOnUpload(tex, null, () => fresh)
  tex.onUpdate(tex)
  assert.equal(tex.source.data, null)
  assert.equal(recoveryRegistrySize(), initialSize + 1)

  const count = recoverRegisteredTextures({ initTexture: t => reuploaded.push(t) })
  assert.ok(count >= 1)
  assert.equal(tex.source.data, fresh)
  assert.deepEqual(reuploaded, [tex])

  tex.dispose()
  assert.equal(recoveryRegistrySize(), initialSize)
})

test('WebGPU upload release replaces source.data with frozen zero-pixel stub so neither Source.getSize (width) nor updateTexture (complete) throws', async t => {
  const prevRuntime = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL: {}, WebGPU: {} }
  t.after(() => { globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRuntime })

  let closed = 0
  const events = []
  const bitmap = { width: 256, height: 128, close() { closed++ } }
  const tex = new Texture(bitmap)
  releaseImageOnUpload(tex, img => events.push(img.width))

  // Synchronously inside WebGPURenderer.updateTexture: onUpdate runs before info.createTexture reads width.
  tex.onUpdate(tex)
  assert.deepEqual(events, [256])
  assert.equal(tex.source.data, bitmap)
  assert.equal(tex.width, 256)
  assert.equal(closed, 0)

  // After microtask: CPU bitmap is closed and replaced with a frozen zero-pixel stub
  // so later tex.width / Source.getSize() AND updateTexture (image.complete === false) never throw.
  await Promise.resolve()
  assert.equal(closed, 1)
  assert.notEqual(tex.source.data, bitmap)
  assert.equal(tex.source.data._released, true)
  assert.equal(tex.source.data.complete, false)
  assert.equal(tex.width, 256)
  assert.equal(tex.height, 128)

  // DataTexture backing stays intact under WebGPU because replacing source.data
  // with a { complete: false } stub causes Three.js r185 to skip uploading shared
  // static DataTextures across passes -> `u.texture.mipLevelCount` crash.
  const dataTex = new DataTexture(new Uint8Array(16), 2, 2)
  assert.equal(releaseDataTextureOnUpload(dataTex), false)
  assert.equal(dataTex.width, 2)
  assert.equal(dataTex.height, 2)
  assert.ok(dataTex.source.data.data instanceof Uint8Array)

  // Uploaded texture disposed later under WebGPU also resets version = 0 so
  // evicted GPU textures never leave version > 0 paired with a released stub.
  tex.dispose()
  assert.equal(tex.version, 0)
  assert.equal(tex.source.version, 0)

  // Early disposal before upload releases immediately, preserves safe width/complete stub,
  // and resets source.version = 0 so WebGPURenderer falls back to createDefaultTexture().
  let earlyClosed = 0
  const earlyTex = new Texture({ width: 64, height: 64, close() { earlyClosed++ } })
  earlyTex.needsUpdate = true
  releaseImageOnUpload(earlyTex)
  earlyTex.dispose()
  assert.equal(earlyClosed, 1)
  assert.equal(earlyTex.source.data._released, true)
  assert.equal(earlyTex.source.data.complete, false)
  assert.equal(earlyTex.source.data.closed, true)
  assert.equal(earlyTex.version, 0)
  assert.equal(earlyTex.width, 64)
  assert.equal(earlyTex.height, 64)
})
