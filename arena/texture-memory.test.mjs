import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CompressedTexture, DataTexture,
  DepthFormat, DepthTexture, DynamicDrawUsage, Group, HalfFloatType, InterleavedBuffer,
  InterleavedBufferAttribute, LinearFilter, Mesh, MeshBasicMaterial, RGBAFormat,
  RGBA_ASTC_4x4_Format, Scene, SkinnedMesh, Texture, UnsignedByteType, WebGLRenderTarget
} from 'three'
import { createGpuPacer } from './gpu-pacer.mjs'
import {
  MOBILE_SKYLINE_SHELL_RATIO,
  applyMobileSceneLod,
  clearTextureVramRegistry,
  downsampleChartPreview,
  estimateTextureVramBytes,
  recordRenderTargetVram,
  recordTextureVram,
  recoverRegisteredTextures,
  recoveryRegistrySize,
  releaseDataTextureOnUpload,
  releaseImageOnUpload,
  releaseStaticSceneCpuMemory,
  setVramTrackingContext,
  totalTextureVramMb,
  vramBreakdown
} from './texture-memory.mjs'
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

test('MOBILE_SKYLINE_SHELL_RATIO is restored to 0.68 and applyMobileSceneLod retains 68% of skyline shells on mobile q<=1', () => {
  assert.equal(MOBILE_SKYLINE_SHELL_RATIO, 0.68)
  const scene = new Scene()
  const grp = new Group()
  grp.name = 'Victoria Harbour buildings'
  const geo = new BufferGeometry()
  const idxCount = 3000
  geo.setAttribute('position', new BufferAttribute(new Float32Array(300), 3))
  geo.setIndex(new BufferAttribute(new Uint16Array(idxCount), 1))
  const mesh = new Mesh(geo, new MeshBasicMaterial())
  grp.add(mesh)
  scene.add(grp)

  applyMobileSceneLod(scene, true, 1)
  const expected = Math.floor((idxCount * 0.68) / 3) * 3
  assert.equal(geo.drawRange.count, expected)
  assert.ok(geo.drawRange.count / idxCount >= 0.67 && geo.drawRange.count / idxCount <= 0.68)

  applyMobileSceneLod(scene, false, 2)
  assert.equal(geo.drawRange.count, idxCount)
})

test('releaseStaticSceneCpuMemory is 100% WebGPU-safe: releases already-uploaded & post-createAttribute buffers while preserving metadata and storage buffers', async t => {
  const prevRuntime = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL: {}, WebGPU: {} }
  t.after(() => {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRuntime
    clearTextureVramRegistry()
  })

  const scene = new Scene()
  const gpuMap = new WeakMap()

  // Already-uploaded static mesh
  const uploadedGeo = new BufferGeometry()
  const uploadedPos = new BufferAttribute(new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]), 3)
  const uploadedIdx = new BufferAttribute(new Uint16Array([0, 1, 2]), 1)
  uploadedGeo.setAttribute('position', uploadedPos)
  uploadedGeo.setIndex(uploadedIdx)
  gpuMap.set(uploadedPos, { buffer: { label: 'gpu-pos' } })
  gpuMap.set(uploadedIdx, { buffer: { label: 'gpu-idx' } })
  const uploadedMesh = new Mesh(uploadedGeo, new MeshBasicMaterial())
  uploadedMesh.name = 'StaticUploaded'

  // Not-yet-uploaded interleaved static mesh
  const deferredGeo = new BufferGeometry()
  const ib = new InterleavedBuffer(new Float32Array(24), 4)
  deferredGeo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0))
  const deferredMesh = new Mesh(deferredGeo, new MeshBasicMaterial())
  deferredMesh.name = 'StaticDeferred'

  // Storage / dynamic buffer must NEVER be released
  const storageGeo = new BufferGeometry()
  const storageAttr = new BufferAttribute(new Float32Array(12), 3)
  storageAttr.isStorageBufferAttribute = true
  const dynAttr = new BufferAttribute(new Float32Array(12), 3).setUsage(DynamicDrawUsage)
  storageGeo.setAttribute('position', storageAttr)
  storageGeo.setAttribute('normal', dynAttr)
  const storageMesh = new Mesh(storageGeo, new MeshBasicMaterial())
  storageMesh.name = 'ComputePool'

  scene.add(uploadedMesh, deferredMesh, storageMesh)

  const fakeRenderer = {
    isWebGPURenderer: true,
    backend: {
      isWebGPUBackend: true,
      get: k => gpuMap.get(k),
      attributeUtils: {
        createAttribute(attr) {
          const buf = attr.isInterleavedBufferAttribute ? attr.data : attr
          gpuMap.set(buf, { buffer: { label: 'uploaded-now' } })
        }
      }
    }
  }

  const res = releaseStaticSceneCpuMemory(scene, { renderer: fakeRenderer })
  assert.ok(res.buffersReleased >= 2, 'already-uploaded WebGPU buffers release immediately')
  assert.equal(uploadedPos.array.length, 0)
  assert.equal(uploadedPos.count, 3)
  assert.equal(uploadedPos.itemSize, 3)
  assert.equal(uploadedPos.array.BYTES_PER_ELEMENT, 4)
  assert.equal(uploadedIdx.array.length, 0)
  assert.equal(uploadedIdx.count, 3)
  assert.ok(uploadedGeo.boundingSphere && Number.isFinite(uploadedGeo.boundingSphere.radius))

  // Deferred buffer stays populated until createAttribute uploads it, then frees on microtask
  assert.equal(ib.array.length, 24)
  fakeRenderer.backend.attributeUtils.createAttribute(deferredGeo.attributes.position, 0)
  assert.equal(ib.array.length, 24, 'still readable synchronously during info.createAttribute()')
  await Promise.resolve()
  assert.equal(ib.array.length, 0, 'freed automatically on microtask after WebGPU buffer upload')
  assert.equal(ib.count, 6)
  assert.equal(ib.stride, 4)
  assert.ok(deferredGeo.boundingSphere && Number.isFinite(deferredGeo.boundingSphere.radius))

  // Storage & dynamic attributes remain 100% untouched
  assert.equal(storageAttr.array.length, 12)
  assert.equal(dynAttr.array.length, 12)
})

test('WebGPU releaseStaticSceneCpuMemory releases read-only SkinnedMesh attributes while preserving position, skinIndex, and index', async t => {
  const prevRuntime = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL: {}, WebGPU: {} }
  t.after(() => {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRuntime
    clearTextureVramRegistry()
  })

  const scene = new Scene()
  const gpuMap = new WeakMap()
  const skinGeo = new BufferGeometry()
  const posAttr = new BufferAttribute(new Float32Array(12), 3)
  const skinIdxAttr = new BufferAttribute(new Uint8Array(16), 4)
  const normalAttr = new BufferAttribute(new Int8Array(16).fill(127), 4, true)
  const studioPtAttr = new BufferAttribute(new Uint16Array(16), 4)
  const panelPosAttr = new BufferAttribute(new Float32Array(16), 4)
  const packedU8 = new InterleavedBuffer(new Uint8Array(80), 20)
  const idxAttr = new BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1)

  skinGeo.setAttribute('position', posAttr)
  skinGeo.setAttribute('skinIndex', skinIdxAttr)
  skinGeo.setAttribute('normal', normalAttr)
  skinGeo.setAttribute('studioPoint', studioPtAttr)
  skinGeo.setAttribute('panelPosition', panelPosAttr)
  skinGeo.setAttribute('color', new InterleavedBufferAttribute(packedU8, 4, 0, true))
  skinGeo.setAttribute('finish', new InterleavedBufferAttribute(packedU8, 4, 4, true))
  skinGeo.setAttribute('cavity', new InterleavedBufferAttribute(packedU8, 4, 8, true))
  skinGeo.setAttribute('studioFinish', new InterleavedBufferAttribute(packedU8, 4, 12, true))
  skinGeo.setAttribute('skinWeight', new InterleavedBufferAttribute(packedU8, 4, 16, true))
  skinGeo.setIndex(idxAttr)

  gpuMap.set(normalAttr, { buffer: { label: 'gpu-nrm' } })
  gpuMap.set(studioPtAttr, { buffer: { label: 'gpu-sp' } })
  const skinMesh = new SkinnedMesh(skinGeo, new MeshBasicMaterial())
  skinMesh.name = 'FreedomHero'
  scene.add(skinMesh)

  const fakeRenderer = {
    isWebGPURenderer: true,
    backend: {
      isWebGPUBackend: true,
      get: k => gpuMap.get(k),
      attributeUtils: {
        createAttribute(attr) {
          const buf = attr.isInterleavedBufferAttribute ? attr.data : attr
          gpuMap.set(buf, { buffer: { label: 'gpu-uploaded' } })
        }
      }
    }
  }

  releaseStaticSceneCpuMemory(scene, { renderer: fakeRenderer })

  // Already-uploaded read-only attributes release immediately
  assert.equal(normalAttr.array.length, 0)
  assert.equal(studioPtAttr.array.length, 0)
  // Deferred read-only attributes release on microtask after createAttribute upload
  fakeRenderer.backend.attributeUtils.createAttribute(panelPosAttr, 0)
  fakeRenderer.backend.attributeUtils.createAttribute(skinGeo.attributes.color, 0)
  await Promise.resolve()
  assert.equal(panelPosAttr.array.length, 0)
  assert.equal(packedU8.array.length, 0)

  // position, skinIndex, and index MUST stay intact on CPU (for localPaint / silhouette)
  assert.equal(posAttr.array.length, 12)
  assert.equal(skinIdxAttr.array.length, 16)
  assert.equal(idxAttr.array.length, 6)
})

test('complete VRAM accounting includes surveyBase, surveyDetail, RenderTargets (color+depth+MSAA), KTX2, DataTextures, and exact LinearFilter zero-mip bytes', t => {
  clearTextureVramRegistry()
  t.after(() => clearTextureVramRegistry())

  // 1. LinearFilter (1006) with generateMipmaps=false must NOT add +33% mipmap overhead
  const zeroMip2K = new Texture({ width: 2048, height: 2048 })
  zeroMip2K.generateMipmaps = false
  zeroMip2K.minFilter = LinearFilter
  assert.equal(estimateTextureVramBytes(zeroMip2K), 2048 * 2048 * 4) // exact 16 MB

  // 2. Record surveyBase (512 zero-mip = 1 MB) + surveyDetail (2048 zero-mip = 16 MB) + KTX2 ASTC (1024x1024 = 1 MB)
  const baseTex = new Texture({ width: 512, height: 512 })
  baseTex.generateMipmaps = false
  baseTex.minFilter = LinearFilter
  recordTextureVram(baseTex, { label: 'District 16 · base', category: 'surveyBase', mipmaps: false })
  recordTextureVram(zeroMip2K, { label: 'District 16 · detail', category: 'surveyDetail', mipmaps: false })
  const ktxTex = new CompressedTexture(
    [{ data: new Uint8Array(Math.ceil(1024 / 4) * Math.ceil(1024 / 4) * 16), width: 1024, height: 1024 }],
    1024, 1024, RGBA_ASTC_4x4_Format
  )
  recordTextureVram(ktxTex, { label: 'sky.ktx2', mipmaps: false })

  // 3. RenderTarget (1024x1024 HalfFloat color = 8 MB + DepthTexture 4 MB = 12 MB)
  const rt = new WebGLRenderTarget(1024, 1024, { type: HalfFloatType, format: RGBAFormat })
  rt.depthTexture = new DepthTexture(1024, 1024)
  rt.depthTexture.format = DepthFormat
  recordRenderTargetVram(rt, { label: 'HDR scenePass' })

  // 4. WebGPU renderer.info.memoryMap with additional Bloom RT texture (512x512 HalfFloat = 2 MB) + DataTexture (2048x1536 RGBA = 12 MB)
  const bloomTex = new Texture({ width: 512, height: 512 })
  bloomTex.isRenderTargetTexture = true
  bloomTex.type = HalfFloatType
  bloomTex.format = RGBAFormat
  bloomTex.generateMipmaps = false
  bloomTex.minFilter = LinearFilter
  const lotsTex = new DataTexture(new Uint8Array(2048 * 1536 * 4), 2048, 1536, RGBAFormat, UnsignedByteType)
  lotsTex.name = 'skylineLots'
  lotsTex.generateMipmaps = false
  lotsTex.minFilter = LinearFilter

  const memoryMap = new Map([
    [zeroMip2K, 16 * 1048576], // already in explicit registry -> must deduplicate!
    [bloomTex, 2 * 1048576],
    [lotsTex, 12 * 1048576]
  ])
  // Match Three.js WebGPURenderer Info.destroyTexture(texture) on dispose
  zeroMip2K.addEventListener('dispose', () => memoryMap.delete(zeroMip2K))
  const fakeRenderer = {
    info: {
      memoryMap,
      memory: { attributesSize: 6 * 1048576, indexAttributesSize: 2 * 1048576, storageAttributesSize: 0 }
    }
  }
  const scene = new Scene()
  const extraDataTex = new DataTexture(new Uint8Array(256 * 256 * 4), 256, 256)
  extraDataTex.generateMipmaps = false
  extraDataTex.minFilter = LinearFilter
  scene.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: extraDataTex })))

  setVramTrackingContext({ scene, renderer: fakeRenderer })

  const b = vramBreakdown()
  assert.equal(b.categories.surveyBase.mb, 1)
  assert.equal(b.categories.surveyDetail.mb, 16)
  assert.equal(b.categories.ktx2.mb, 1)
  assert.equal(b.categories.renderTargets.mb, 14) // 8 + 4 + 2 MB
  assert.equal(b.categories.dataTextures.mb, 12.25) // 12 + 0.25 MB
  assert.equal(b.surveyAtlasMb, 17)
  assert.equal(b.renderTargetMb, 14)
  assert.equal(b.ktx2Mb, 1)
  assert.equal(b.dataTextureMb, 12.25)
  assert.equal(b.geometryMb, 8)
  assert.equal(b.totalMb, 44.25)
  assert.equal(totalTextureVramMb(), 44.25)

  // Disposal removes tracked entries cleanly
  rt.dispose()
  baseTex.dispose()
  zeroMip2K.dispose()
  ktxTex.dispose()
  assert.ok(vramBreakdown().totalMb < 20)
})

test('vramBreakdown deduplicates cloned textures by tex.source, skips 1x1 WebGPU default textures, and deduplicates shared InterleavedBuffer geometryMb', t => {
  clearTextureVramRegistry()
  t.after(() => clearTextureVramRegistry())

  // 1. Cloned textures sharing one `tex.source` (e.g. pavement.clone() in deck-surface & roads) count ONCE
  const pavement = new CompressedTexture(
    [{ data: new Uint8Array(Math.ceil(1024 / 4) * Math.ceil(1024 / 4) * 16), width: 1024, height: 1024 }],
    1024, 1024, RGBA_ASTC_4x4_Format
  )
  pavement.name = 'pavement'
  const pavementClone1 = pavement.clone()
  const pavementClone2 = pavement.clone()
  assert.equal(pavementClone1.source, pavement.source)
  recordTextureVram(pavement, { label: 'pavement', mipmaps: false })

  // 2. Placeholder 1x1 defaultTextures (both renderer._textures and backend.get paths) must be skipped
  const defaultPlaceholder = new Texture({ width: 2048, height: 2048 })
  const uninitDefaultPlaceholder = new Texture({ width: 2048, height: 2048 })
  const texManagerMap = new WeakMap([[defaultPlaceholder, { isDefaultTexture: true }]])
  const backendMap = new WeakMap([[uninitDefaultPlaceholder, { initialized: false, texture: { width: 1, height: 1 } }]])

  // 3. Implicit RenderTarget depthTexture auto-created by Three.js WebGPU `renderer._textures`
  //    must be deduplicated against `renderer.info.memoryMap` (counted ONCE, not twice!)
  const implicitRt = new WebGLRenderTarget(1024, 1024, { type: UnsignedByteType, depthBuffer: true })
  const autoDepthTex = new Texture({ width: 1024, height: 1024 })
  autoDepthTex.isDepthTexture = true
  autoDepthTex.format = 1026
  autoDepthTex.generateMipmaps = false
  texManagerMap.set(implicitRt, { depthTexture: autoDepthTex })
  recordRenderTargetVram(implicitRt, { label: 'implicitDepthRt' })

  // 4. 5 InterleavedBufferAttributes sharing ONE 4 MB InterleavedBuffer + 1 standalone 2 MB index buffer = 6 MB (NOT 5*4 + 2 = 22 MB!)
  const sharedInter = new InterleavedBuffer(new Uint8Array(4 * 1048576), 20)
  const attr0 = new InterleavedBufferAttribute(sharedInter, 4, 0, true)
  const attr1 = new InterleavedBufferAttribute(sharedInter, 4, 4, true)
  const attr2 = new InterleavedBufferAttribute(sharedInter, 4, 8, true)
  const attr3 = new InterleavedBufferAttribute(sharedInter, 4, 12, true)
  const attr4 = new InterleavedBufferAttribute(sharedInter, 4, 16, true)
  const idxBuf = new BufferAttribute(new Uint16Array(1048576), 1) // 2 MB
  backendMap.set(sharedInter, { buffer: { size: 4 * 1048576 } })

  const memoryMap = new Map([
    [pavement, 1],
    [pavementClone1, 1],
    [pavementClone2, 1],
    [defaultPlaceholder, 16 * 1048576],
    [uninitDefaultPlaceholder, 16 * 1048576],
    [implicitRt.texture, 4 * 1048576],
    [autoDepthTex, 4 * 1048576],
    [attr0, { size: 4 * 1048576, type: 'attributes' }],
    [attr1, { size: 4 * 1048576, type: 'attributes' }],
    [attr2, { size: 4 * 1048576, type: 'attributes' }],
    [attr3, { size: 4 * 1048576, type: 'attributes' }],
    [attr4, { size: 4 * 1048576, type: 'attributes' }],
    [idxBuf, { size: 2 * 1048576, type: 'indexAttributes' }]
  ])

  const scene = new Scene()
  scene.add(
    new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: pavementClone1 })),
    new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: pavementClone2 }))
  )

  setVramTrackingContext({
    scene,
    renderer: {
      _textures: { get: k => texManagerMap.get(k) },
      backend: { get: k => backendMap.get(k) },
      info: {
        memoryMap,
        memory: { attributesSize: 20 * 1048576, indexAttributesSize: 2 * 1048576, storageAttributesSize: 0 }
      }
    }
  })

  const stats = vramBreakdown()
  assert.equal(stats.count, 3, 'pavement (once) + implicitRt color + implicitRt depth (once), placeholders skipped')
  assert.equal(stats.ktx2Mb, 1)
  assert.equal(stats.renderTargetMb, 8, 'implicitRt 4MB color + 4MB autoDepthTex = 8MB (never 12MB double-counted)')
  assert.equal(stats.totalMb, 9)
  assert.equal(stats.geometryMb, 6, '5 InterleavedBufferAttributes sharing one 4MB buffer + 2MB index = 6MB (not 22MB)')

  implicitRt.dispose()
  pavement.dispose()
})
