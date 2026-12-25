import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { createUnitLoader } from './unit-loader.mjs'
import { disposeRigAsset } from './model.mjs'
import { clearTextureVramRegistry, setVramTrackingContext, recordTextureVram, vramBreakdown } from './texture-memory.mjs'
import { selectClientProfile } from './client-autofit.mjs'

function makeFakeAsset(name) {
  let disposedCount = 0
  const makeGeo = () => {
    const g = new T.BufferGeometry()
    const orig = g.dispose.bind(g)
    g.dispose = () => { disposedCount++; orig() }
    return g
  }
  const g1 = makeGeo()
  const g2 = makeGeo()
  const g3 = makeGeo()
  return {
    name,
    lod: [g1, g1, g2, g3],
    get disposedCount() { return disposedCount }
  }
}

test('W3.2 vramBreakdown exposes geometryMb and unifiedGpuMb without altering texture totalMb', () => {
  clearTextureVramRegistry()
  const fakeRenderer = {
    info: {
      memory: {
        attributesSize: 8 * 1024 * 1024,
        indexAttributesSize: 4 * 1024 * 1024,
        storageAttributesSize: 2 * 1024 * 1024,
      }
    }
  }
  setVramTrackingContext({ renderer: fakeRenderer })
  const tex = new T.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64)
  tex.generateMipmaps = false
  recordTextureVram(tex, { label: 'test', category: 'dataTextures', width: 64, height: 64, bytes: 2 * 1024 * 1024 })
  const br = vramBreakdown()
  assert.equal(br.totalMb, 2, 'texture totalMb must stay untouched for perf-budgets.json')
  assert.equal(br.geometryMb, 14)
  assert.equal(br.unifiedGpuMb, 16)
  clearTextureVramRegistry()
})

test('W3.2 selectClientProfile sets iPhone 350 MB / Desktop 680 MB unified GPU guardrails and maxResidentRigs', () => {
  const ios = selectClientProfile({ os: 'ios', browser: 'safari', hasWebGPU: true, hasOffscreenCanvas: false, inApp: false, lowGpu: false, coarseMobile: true, cores: 6 })
  assert.equal(ios.maxResidentRigs, 3)
  assert.equal(ios.rigSoftGpuMb, 320)
  assert.equal(ios.rigHardGpuMb, 350)

  const desktop = selectClientProfile({ os: 'macos', browser: 'chrome', hasWebGPU: true, hasOffscreenCanvas: true, inApp: false, lowGpu: false, coarseMobile: false, cores: 10 })
  assert.equal(desktop.maxResidentRigs, 8)
  assert.equal(desktop.rigSoftGpuMb, 620)
  assert.equal(desktop.rigHardGpuMb, 680)
})

test('W3.2 createUnitLoader evicts cold unpinned archetypes in strict LRU order under iPhone 235 MB budget', async () => {
  let gpuMb = 194
  const evicted = []
  const models = [makeFakeAsset('SF'), null, null, null]
  const rigUrls = ['/sf.bin', '/d.bin', '/ij.bin', '/lg.bin']
  const loader = createUnitLoader({
    rigUrls,
    models,
    maxResident: 3,
    softGpuMb: 215,
    hardGpuMb: 235,
    pinnedIds: [0],
    getGpuMb: () => gpuMb,
    loadRig: async (url, id) => {
      gpuMb += 18
      return makeFakeAsset(`unit-${id}`)
    },
    onEvict: (id, asset) => {
      evicted.push(id)
      const count = disposeRigAsset(asset)
      assert.equal(count, 3, 'disposeRigAsset must deduplicate shared lod[0] === lod[1]')
      gpuMb -= 18
    }
  })

  // Load unit 1 (194 -> 212 MB, resident 2)
  await loader.ensureUnit(1)
  assert.equal(loader.isUnitLoaded(1), true)
  // Load unit 2 (212 -> 230 MB > softGpuMb 215 -> evicts LRU unpinned unit 1!)
  await loader.ensureUnit(2)
  assert.deepEqual(evicted, [1])
  assert.equal(loader.isUnitLoaded(0), true, 'pinned hero must never be evicted')
  assert.equal(loader.isUnitLoaded(1), false)
  assert.equal(loader.isUnitLoaded(2), true)

  // Pin active combat ref on unit 2 and load unit 3: unit 2 must NOT be evicted while active!
  loader.setActiveUnits([0, 2])
  await loader.ensureUnit(3)
  assert.equal(loader.isUnitLoaded(2), true, 'actively seated rig must never be evicted')
  assert.equal(loader.isUnitLoaded(3), true)

  // Release unit 2 ref, touch unit 3 -> evictIfNeeded evicts unit 2 now
  loader.setActiveUnits([0])
  loader.touch(3)
  const dropped = loader.evictIfNeeded()
  assert.deepEqual(dropped, [2])
  assert.equal(loader.isUnitLoaded(2), false)
  assert.equal(loader.stats().evictions, 2)
  loader.dispose()
})

test('W3.2 concurrent ensureUnit calls with active refs set before resolution cause zero evictions and 1 fetch per unit', async () => {
  let gpuMb = 458
  const fetches = new Map()
  const models = [makeFakeAsset('SF'), null, null, null]
  const rigUrls = ['/sf.bin', '/d.bin', '/ij.bin', '/lg.bin']
  const loader = createUnitLoader({
    rigUrls,
    models,
    maxResident: 8,
    softGpuMb: 620,
    hardGpuMb: 680,
    pinnedIds: [0],
    getGpuMb: () => gpuMb,
    loadRig: async (url, id) => {
      fetches.set(id, (fetches.get(id) || 0) + 1)
      await new Promise(r => setTimeout(r, 10 + id * 5))
      gpuMb += 18
      return makeFakeAsset(`unit-${id}`)
    }
  })

  loader.setActiveUnits([0, 1, 2, 3])
  const results = await Promise.all([loader.ensureUnit(1), loader.ensureUnit(2), loader.ensureUnit(3)])
  assert.equal(results.every(Boolean), true)
  assert.equal(loader.stats().evictions, 0)
  assert.equal(fetches.get(1), 1)
  assert.equal(fetches.get(2), 1)
  assert.equal(fetches.get(3), 1)
  assert.equal(loader.isUnitLoaded(1), true)
  assert.equal(loader.isUnitLoaded(2), true)
  assert.equal(loader.isUnitLoaded(3), true)
  loader.dispose()
})
