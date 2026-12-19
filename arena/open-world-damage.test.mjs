import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { applyDamage, chunkById, chunkNeighbor, firstStructure } from './destruction.mjs'
import { blocked } from './map.mjs'
import { damageChanges, mergeDamage } from './network-damage.mjs'
import { createWorldDamage, WORLD_DAMAGE_SCHEMA, worldStorageId } from './world-damage.mjs'
import { createMatch, join } from './sim.mjs'
import { decodeFrame, encodeFrame, encodeBinaryFrame, decodeBinaryFrame } from './network-wire.mjs'

function createCountingStorage() {
  const db = new DatabaseSync(':memory:')
  let writeCount = 0
  const sql = {
    exec(query, ...params) {
      const trimmed = query.trim()
      if (/^(INSERT|UPDATE|DELETE)/i.test(trimmed)) writeCount++
      if (trimmed.includes(';') && !params.length) {
        db.exec(trimmed)
        return { toArray: () => [] }
      }
      const stmt = db.prepare(trimmed)
      if (/^(SELECT|WITH)/i.test(trimmed) || /RETURNING/i.test(trimmed)) {
        return { toArray: () => stmt.all(...params) }
      }
      stmt.run(...params)
      return { toArray: () => [] }
    }
  }
  return {
    db,
    sql,
    get writes() { return writeCount },
    resetWrites() { writeCount = 0 },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const out = fn()
        db.exec('COMMIT')
        return out
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }
  }
}

test('world storage identity separates public, private and legacy modes', () => {
  assert.equal(worldStorageId('flight'), 'public:flight')
  assert.equal(worldStorageId('pvp'), 'public:pvp')
  assert.equal(worldStorageId('fly-r0-' + 'a'.repeat(32)), 'private:fly-r0-' + 'a'.repeat(32))
  assert.equal(worldStorageId('ffa-r1-' + 'b'.repeat(32)), 'private:ffa-r1-' + 'b'.repeat(32))
  assert.equal(worldStorageId('quick'), null)
  assert.equal(worldStorageId('relay'), null)
  assert.equal(worldStorageId('clash'), null)
  assert.equal(worldStorageId('city-r0-' + 'c'.repeat(32)), null)
})

test('damageChanges and mergeDamage support repair in open world while preserving legacy regression guard', () => {
  const before = [[10, 80], [20, 40], [30, 100]]
  const after = [[10, 55], [30, 100], [45, 25]] // 10 repaired partially, 20 repaired to 0, 45 newly damaged
  const patch = damageChanges(after, before, true)
  assert.deepEqual(patch, [10, 55, 10, 0, 25, 25])
  const merged = mergeDamage(before, patch, true)
  assert.deepEqual(merged, after)
  // Legacy mode still rejects regression.
  assert.throws(() => mergeDamage(before, patch, false), RangeError)
  // Full repair back to intact world emits removals cleanly.
  const clearPatch = damageChanges([], after, true)
  assert.deepEqual(clearPatch, [10, 0, 20, 0, 15, 0])
  assert.deepEqual(mergeDamage(after, clearPatch, true), [])
})

test('world damage persists across empty interval + eviction, catches up gradually, and keeps collision in sync', () => {
  const storage = createCountingStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '60000',
    WORLD_REPAIR_INTERVAL_MS: '10000',
    WORLD_REPAIR_AMOUNT: '25'
  }
  const t0 = 1_000_000
  const ledgerA = createWorldDamage(storage, 'flight', env)
  assert.deepEqual(ledgerA.load(t0), [])

  // Breach a building wall on the server and verify LOS opens.
  const state = createMatch('shared-flight', 0.1, 100)
  const from = { x: -151, y: 17.4, z: 90 }
  const to = { x: -151, y: 17.4, z: 143 }
  const hit = firstStructure(from, to, state.damageChunks, 0, state.airspace)
  assert.ok(hit)
  const chunk = chunkById(hit.id)
  assert.ok(blocked(from, to, 0, state.damageChunks, state.airspace))
  applyDamage(state, hit.id, chunk.hp)
  assert.ok(state.damageChunks.length > 0)

  // noteDamage marks dirty in memory with ZERO synchronous storage writes on tick.
  storage.resetWrites()
  ledgerA.noteDamage(state.damageChunks, t0)
  assert.equal(ledgerA.dirty, true)
  assert.equal(storage.writes, 0)

  // Off-tick persist writes atomically once.
  assert.equal(ledgerA.persist(state.damageChunks, t0), true)
  assert.equal(ledgerA.dirty, false)
  assert.equal(storage.writes, 1)

  // Private world in the same DO storage does NOT see public world damage.
  const privateLedger = createWorldDamage(storage, 'fly-r0-' + '1'.repeat(32), env)
  assert.deepEqual(privateLedger.load(t0 + 1000), [])

  // Simulate DO eviction & reentry after 30s (still within 60s repair delay -> damage intact).
  const ledgerB = createWorldDamage(storage, 'flight', env)
  const restoredEarly = ledgerB.load(t0 + 30_000)
  assert.deepEqual(restoredEarly, state.damageChunks)

  // Simulate DO eviction & reentry after 75s (60s delay + 15s -> 2 repair steps = 50 HP healed).
  const ledgerC = createWorldDamage(storage, 'flight', env)
  const restoredMid = ledgerC.load(t0 + 75_000)
  const midRow = restoredMid.find(([id]) => id === hit.id)
  if (chunk.hp > 50) {
    assert.ok(midRow && midRow[1] === chunk.hp - 50)
  }

  // Simulate long empty interval (20 minutes) -> full catch-up repair back to intact!
  const ledgerD = createWorldDamage(storage, 'flight', env)
  const restoredFull = ledgerD.load(t0 + 20 * 60_000)
  assert.deepEqual(restoredFull, [])
  assert.ok(blocked(from, to, 0, restoredFull, state.airspace))
})

test('live repair reconstructs bottom-up, avoids trapping pilots, and syncs over JSON and binary frames', () => {
  const storage = createCountingStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '1000',
    WORLD_REPAIR_INTERVAL_MS: '1000',
    WORLD_REPAIR_AMOUNT: '50'
  }
  const t0 = 500_000
  const state = createMatch('shared-flight', 0.2, 100)
  const p = join(state, 15, 0, 'HoverPilot')

  // Pick a stacked pair of chunks (lower + upper).
  const hit = firstStructure({ x: -151, y: 17.4, z: 90 }, { x: -151, y: 17.4, z: 143 }, [], 0, state.airspace)
  const lowerId = hit.id
  const upperId = chunkNeighbor(lowerId, 4) // face 4 = up
  assert.ok(upperId > lowerId)
  const lowerChunk = chunkById(lowerId)
  const upperChunk = chunkById(upperId)

  state.damageChunks = [[lowerId, lowerChunk.hp], [upperId, upperChunk.hp]]
  const ledger = createWorldDamage(storage, 'flight', env)
  ledger.load(t0)
  ledger.noteDamage(state.damageChunks, t0)

  // Park pilot directly inside the broken lower chunk -> repair must defer so pilot is never trapped!
  Object.assign(p, { x: lowerChunk.x, y: lowerChunk.y, z: lowerChunk.z })
  const deferred = ledger.stepRepair(state, t0 + 2000)
  assert.equal(deferred, false)
  assert.equal(state.damageChunks[0][1], lowerChunk.hp)
  assert.equal(state.damageChunks[1][1], upperChunk.hp)

  // Move pilot clear -> lower chunk begins repairing; upper chunk waits until lower is < hp.
  Object.assign(p, { x: 185, y: 20, z: 24 })
  const prev = state.damageChunks
  assert.equal(ledger.stepRepair(state, t0 + 3000), true)
  const lowerNow = state.damageChunks.find(([id]) => id === lowerId)?.[1] ?? 0
  assert.equal(lowerNow, Math.max(0, lowerChunk.hp - 50))

  // Verify JSON and binary SGF3 round-trip the repair delta identically.
  const patch = damageChanges(state.damageChunks, prev, true)
  const jsonDecoded = decodeFrame(JSON.parse(encodeFrame(state, 0, patch)), prev)
  const binDecoded = decodeBinaryFrame(encodeBinaryFrame(state, undefined, patch), prev)
  assert.deepEqual(jsonDecoded.damageChunks, state.damageChunks)
  assert.deepEqual(binDecoded.damageChunks, state.damageChunks)
})

test('corrupt JSON, unknown schema version and expired rows recover safely without crashing', () => {
  const storage = createCountingStorage()
  const ledger = createWorldDamage(storage, 'flight', {})
  const now = 2_000_000
  assert.deepEqual(ledger.load(now), [])

  // Inject corrupt JSON directly into SQLite -> recovers cleanly to empty intact world.
  storage.sql.exec(
    'INSERT OR REPLACE INTO world_damage VALUES(?, ?, ?, ?, ?, ?)',
    'public:flight', WORLD_DAMAGE_SCHEMA, 5, now - 1000, now + 60_000, '{corrupt'
  )
  assert.deepEqual(ledger.load(now), [])

  // Inject unsupported future schema version -> recovers cleanly.
  storage.sql.exec(
    'INSERT OR REPLACE INTO world_damage VALUES(?, ?, ?, ?, ?, ?)',
    'public:flight', 999, 6, now - 1000, now + 60_000, '[[1,10,100]]'
  )
  assert.deepEqual(ledger.load(now), [])

  // Inject expired private world -> pruned on next load.
  storage.sql.exec(
    'INSERT OR REPLACE INTO world_damage VALUES(?, ?, ?, ?, ?, ?)',
    'private:fly-r0-' + 'a'.repeat(32), WORLD_DAMAGE_SCHEMA, 1, now - 90_000, now - 1000, '[[1,10,100]]'
  )
  ledger.load(now)
  const remaining = storage.sql.exec('SELECT world_id FROM world_damage WHERE world_id LIKE ?', 'private:%').toArray()
  assert.equal(remaining.length, 0)
})

test('channel geometry persists and shrinks identically during live and offline repair', () => {
  const storage = createCountingStorage()
  const env = { WORLD_REPAIR_DELAY_MS: '1000', WORLD_REPAIR_INTERVAL_MS: '1000', WORLD_REPAIR_AMOUNT: '25' }
  const now = 1_000_000
  const ledger = createWorldDamage(storage,'flight',env)
  const s = {damageChunks:ledger.load(now),players:[]}
  const from = {x:-152,y:77,z:96}, to = {...from,z:145}
  const hit = firstStructure(from,to,[])
  applyDamage(s,hit.id,195,{hit,from,weapon:4})
  assert.ok(s.damageChunks[0][2])
  const offset = {...from,y:81}
  const second = firstStructure(offset,{...offset,z:145},s.damageChunks)
  assert.equal(second.id,hit.id)
  storage.resetWrites()
  ledger.noteDamage(s.damageChunks,now)
  assert.equal(storage.writes,0)
  ledger.persist(s.damageChunks,now)
  applyDamage(s,second.id,25,{from:offset,hit:second,weapon:2})
  assert.equal(ledger.noteDamage(s.damageChunks,now+100),true)
  assert.equal(s.damageChunks[0][2].length,2)
  ledger.persist(s.damageChunks,now+100)
  const load = t => createWorldDamage(storage,'flight',env).load(now+t)
  assert.deepEqual(load(1050),s.damageChunks)
  assert.ok(ledger.stepRepair(s,now+1100))
  assert.ok(ledger.stepRepair(s,now+2100))
  assert.deepEqual(load(2100),s.damageChunks)
  assert.equal(s.damageChunks[0][1],145)
  assert.deepEqual(load(20000),[])
  storage.db.close()
})
