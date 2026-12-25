import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorldStreamerV2, resolveBudgetBytes, TIER_BUDGET_BYTES } from './world-streamer-v2.mjs'

test('world streamer v2 enforces per-tier VRAM budgets with LRU eviction', async () => {
  const evicted = []
  const fakeFetch = async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(1024)
  })
  const streamer = createWorldStreamerV2({
    budgetBytes: 1500,
    fetchImpl: fakeFetch,
    onTileEvicted: k => evicted.push(k)
  })
  streamer.setManifest({
    tiles: [
      { id: '0_0', cx: 0, cz: 0, collisionUri: 'collision/0_0.bin', estBytes: 1024 },
      { id: '1_0', cx: 200, cz: 0, collisionUri: 'collision/1_0.bin', estBytes: 1024 }
    ],
    landmarks: []
  })
  streamer.update(0, 0)
  await new Promise(r => setTimeout(r, 10))
  assert.ok(evicted.length >= 1, 'LRU must evict oldest tile when residentBytes exceeds budget')
  assert.ok(streamer.getStats().residentBytes <= 1500)
  streamer.dispose()

  assert.equal(resolveBudgetBytes(1, false), TIER_BUDGET_BYTES.mobile)
  assert.equal(resolveBudgetBytes(2, false), TIER_BUDGET_BYTES.desktop)
  assert.equal(resolveBudgetBytes(3, false), TIER_BUDGET_BYTES.ultra)
})

test('attachLandmarkObject sets exact world placement and modulates night emissives', async () => {
  const { attachLandmarkObject } = await import('./world-streamer-v2.mjs')
  const children = []
  const parent = { add: o => children.push(o) }
  const mat = { emissiveIntensity: 2.0, userData: {} }
  const node = { material: mat }
  const obj = {
    name: '',
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z } },
    rotation: { y: 0 },
    traverse: fn => fn(node)
  }
  attachLandmarkObject(parent, obj, { slug: 'kai-tak-stadium-2025', x: 635.88, y: 0, z: -691.64, yaw: 0.24 })
  assert.equal(children.length, 1)
  assert.equal(obj.position.x, 635.88)
  assert.equal(obj.position.z, -691.64)
  assert.equal(mat.userData._baseEmissive, 2.0)
})

test('streamTiles: false skips collision tile fetches and setNightFactor dirty-checks traversals', async () => {
  const fetched = []
  const fakeFetch = async url => {
    fetched.push(url)
    const buf = new ArrayBuffer(20)
    new DataView(buf).setUint32(0, 0x46546c67, true)
    return { ok: true, arrayBuffer: async () => buf }
  }
  let traverseCount = 0
  const streamer = createWorldStreamerV2({
    streamTiles: false,
    fetchImpl: fakeFetch,
    parseLandmark: async () => ({
      traverse: fn => { traverseCount++; fn({ material: { emissiveIntensity: 1, userData: { _baseEmissive: 1 } } }) }
    })
  })
  streamer.setManifest({
    tiles: [{ id: '0_0', cx: 0, cz: 0, collisionUri: 'collision/0_0.bin', estBytes: 100 }],
    landmarks: [{ slug: 'hero-lm', x: 0, z: 0, radius: 10, meshUri: 'landmarks/hero-lm.bin' }]
  })
  streamer.update(0, 0)
  await new Promise(r => setTimeout(r, 15))
  assert.deepEqual(fetched, ['/world-v2/landmarks/hero-lm.bin'])
  streamer.setNightFactor(0.2)
  const first = traverseCount
  assert.equal(first, 1)
  streamer.setNightFactor(0.205)
  assert.equal(traverseCount, first, 'dirty check must skip redundant traversal')
  streamer.setNightFactor(0.9)
  assert.equal(traverseCount, first + 1, 'material night change must update emissives')
  streamer.dispose()
})
