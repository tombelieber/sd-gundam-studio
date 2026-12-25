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
