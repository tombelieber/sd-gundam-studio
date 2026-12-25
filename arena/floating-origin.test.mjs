import test from 'node:test'
import assert from 'node:assert/strict'
import { createFloatingOrigin } from './floating-origin.mjs'
import { metroLimits } from './flight-limits.mjs'
import { terrainHeight } from './terrain-height.mjs'

test('floating origin rebases at 512u quanta and round-trips world/local coordinates cleanly', () => {
  const fo = createFloatingOrigin(512)
  const worldRoot = { position: { x: 0, z: 0 } }
  const shadow = { position: { x: 100, z: 50 } }

  // Within threshold: no rebase
  const r0 = fo.update(300, -250, worldRoot, shadow)
  assert.equal(r0.rebased, false)
  assert.equal(worldRoot.position.x, 0)

  // Move to Kai Tak Cruise Terminal (896, -400) -> rebase X to 1024, Z to -512
  const r1 = fo.update(896, -400, worldRoot, shadow)
  assert.equal(r1.rebased, true)
  assert.equal(fo.originX, 1024)
  assert.equal(fo.originZ, -512)
  assert.equal(worldRoot.position.x, -1024)
  assert.equal(worldRoot.position.z, 512)
  assert.equal(shadow.position.x, 100 - 1024)
  assert.equal(shadow.position.z, 50 + 512)

  const local = fo.toLocal(896, 12, -400)
  const back = fo.toWorld(local.x, local.y, local.z)
  assert.equal(back.x, 896)
  assert.equal(back.y, 12)
  assert.equal(back.z, -400)

  fo.reset(worldRoot)
  assert.equal(fo.originX, 0)
  assert.equal(worldRoot.position.x, 0)
})

test('metroLimits cover 15x12 km and terrainHeight returns finite elevations at all 4 corners', () => {
  assert.equal(metroLimits.east - metroLimits.west, 3000)
  assert.equal(metroLimits.south - metroLimits.north, 2400)
  for (const [x, z] of [[-1500, -1200], [1500, -1200], [-1500, 1200], [1500, 1200], [635.88, -691.64], [896, -400]]) {
    const h = terrainHeight(x, z)
    assert.ok(Number.isFinite(h), `terrainHeight(${x},${z}) must be finite`)
  }
})
