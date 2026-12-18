import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
import { roadLines } from './roads-data.mjs'
import { streetNetwork } from './roads-paths.mjs'
import {
  ROAD_CRATER_HP,
  ROAD_CRATER_ID_BASE,
  ROAD_CRATER_ID_END,
  ROAD_CRATER_RESPAWN_MS,
  firstRoadCrater,
  isRoadCraterId,
  roadCraterById,
  roadCraterIdAt
} from './road-craters.mjs'
import { contact, resolveStructures } from './sim-structures.mjs'
import { createMatch, step } from './sim.mjs'
import { createWorldDamage } from './world-damage.mjs'
import { damageChanges, mergeDamage } from './network-damage.mjs'
import { decodeBinaryFrame, encodeBinaryFrame } from './network-binary.mjs'
import { decodeOpenWorldFrame, encodeOpenWorldFrame } from './network-binary-ow.mjs'

function memoryStorage() {
  const db = new DatabaseSync(':memory:')
  return {
    sql: {
      exec(query, ...params) {
        const trimmed = query.trim()
        if (trimmed.includes(';') && !params.length) {
          db.exec(trimmed)
          return { toArray: () => [] }
        }
        const stmt = db.prepare(trimmed)
        if (/^(SELECT|WITH)/i.test(trimmed)) return { toArray: () => stmt.all(...params) }
        stmt.run(...params)
        return { toArray: () => [] }
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE')
      try { const out = fn(); db.exec('COMMIT'); return out }
      catch (err) { db.exec('ROLLBACK'); throw err }
    }
  }
}

test('Phase 3 road crater ID math is closed-form, disjoint, and bounded in 300_000..371_999', () => {
  assert.equal(isRoadCraterId(259_999), false)
  assert.equal(isRoadCraterId(ROAD_CRATER_ID_BASE), true)
  assert.equal(isRoadCraterId(ROAD_CRATER_ID_END - 1), true)
  assert.equal(isRoadCraterId(ROAD_CRATER_ID_END), false)

  const id = roadCraterIdAt(-120, 140)
  assert.ok(isRoadCraterId(id))
  const c = chunkById(id)
  assert.ok(c && c.crater === true && c.kind === 'road' && c.hp === ROAD_CRATER_HP)
  assert.ok(Math.abs(c.x - (-120)) <= 2.5 && Math.abs(c.z - 140) <= 2.5)
  assert.equal(roadCraterIdAt(9000, 9000), 0)
  assert.equal(roadCraterById(999_999), null)
})

test('firstRoadCrater and sim-structures hit ground asphalt roads and miss water/deck/off-road', () => {
  const state = createMatch('shared-flight', 0.2, 10)
  const shooter = state.players[0]
  shooter.vacant = false
  shooter.hp = 420

  // Misses water and battle deck
  assert.equal(firstRoadCrater({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 0 }, []), null)
  assert.equal(firstRoadCrater({ x: 185, y: 10, z: 24 }, { x: 185, y: -3, z: 24 }, []), null)

  // Pick a real ground-level road sample from the street network
  const sample = streetNetwork(roadLines).find(r => !r.elevated && r.path.length > 2 && Math.abs(r.path[1].x) > 80 && Math.abs(r.path[1].z) > 80).path[1]
  const at = { x: sample.x, y: sample.y, z: sample.z }
  const from = { x: sample.x, y: sample.y + 8, z: sample.z }

  const hit = firstRoadCrater(from, at, state.damageChunks)
  assert.ok(hit && hit.crater === true && isRoadCraterId(hit.id))

  const impacts = []
  contact(state, impacts, shooter, 3, from, at) // weapon 3 = 100 force -> craters 60 HP road cell
  resolveStructures(state, impacts)
  assert.equal(chunkDamage(state.damageChunks, hit.id), ROAD_CRATER_HP)
  assert.ok(state.events.some(e => e.type === 'fracture' && e.target === hit.id && e.blocked === 0))

  // Already fully cratered cell is skipped on repeat hits
  assert.equal(firstRoadCrater(from, at, state.damageChunks), null)
})

test('road crater IDs round-trip through network-damage, SGF3, SGF4, and auto-repair in 45s', () => {
  const storage = memoryStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '120000',
    WORLD_REPAIR_INTERVAL_MS: '5000',
    WORLD_REPAIR_AMOUNT: '25'
  }
  const t0 = 3_000_000
  const ledger = createWorldDamage(storage, 'flight', env)
  ledger.load(t0)

  const state = createMatch('shared-flight', 0.3, 10)
  const id = roadCraterIdAt(120, 145)
  applyDamage(state, id, ROAD_CRATER_HP)

  const patch = damageChanges(state.damageChunks, [], true)
  assert.deepEqual(mergeDamage([], patch, true), state.damageChunks)
  assert.deepEqual(decodeBinaryFrame(encodeBinaryFrame(state, undefined, patch), []).damageChunks, state.damageChunks)
  assert.deepEqual(decodeOpenWorldFrame(encodeOpenWorldFrame({
    state, seq: 1, baseSeq: 0, activeCount: 0, slices: [], vacated: [], distant: [], events: [], damagePatch: patch
  }), [], null).damageChunks, state.damageChunks)

  ledger.noteDamage(state.damageChunks, t0)
  // At +40s: still cratered
  assert.equal(ledger.stepRepair(state, t0 + 40_000), false)
  assert.equal(chunkDamage(state.damageChunks, id), ROAD_CRATER_HP)
  // At +45s: auto-repaired cleanly to 0
  assert.equal(ledger.stepRepair(state, t0 + ROAD_CRATER_RESPAWN_MS), true)
  assert.equal(chunkDamage(state.damageChunks, id), 0)

  // Solo flight 45s auto-repair
  const solo = createMatch('flight', 0.4)
  applyDamage(solo, id, ROAD_CRATER_HP)
  step(solo, [], 0.1)
  solo.time += 45.1
  step(solo, [], 0.05)
  assert.equal(chunkDamage(solo.damageChunks, id), 0)
})
