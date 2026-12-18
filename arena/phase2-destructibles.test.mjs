import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
import { breachIndex } from './breach-index.mjs'
import { bridgeAt, bridgeSpans } from './roads-bridges.mjs'
import { overpassAt, overpassSpans } from './tram-decks.mjs'
import { floorAt } from './map.mjs'
import {
  BRIDGE_HP,
  BRIDGE_ID_BASE,
  BRIDGE_RESPAWN_MS,
  FURNITURE_RESPAWN_MS,
  GANTRY_HP,
  GANTRY_ID_BASE,
  LAMP_HP,
  LAMP_ID_BASE,
  MOORED_BOAT_ID_BASE,
  MOORED_BOAT_RESPAWN_MS,
  OVERPASS_HP,
  OVERPASS_ID_BASE,
  SHELTER_HP,
  TRANSIT_ID_BASE,
  firstStaticProp,
  isBridgeId,
  isFurnitureId,
  isMooredBoatId,
  isStaticPropId,
  mooredBoatChunkId,
  staticPropById,
  staticPropRespawnMs
} from './static-props.mjs'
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

test('Phase 2 static prop ID ranges and metadata are valid and disjoint', () => {
  assert.equal(isStaticPropId(100_000), false)
  assert.equal(isStaticPropId(BRIDGE_ID_BASE), true)
  assert.equal(isBridgeId(BRIDGE_ID_BASE), true)
  assert.equal(isBridgeId(OVERPASS_ID_BASE), true)
  assert.equal(isFurnitureId(LAMP_ID_BASE), true)
  assert.equal(isFurnitureId(GANTRY_ID_BASE), true)
  assert.equal(isFurnitureId(TRANSIT_ID_BASE), true)
  assert.equal(isMooredBoatId(MOORED_BOAT_ID_BASE), true)

  assert.equal(staticPropRespawnMs(BRIDGE_ID_BASE), BRIDGE_RESPAWN_MS)
  assert.equal(staticPropRespawnMs(LAMP_ID_BASE), FURNITURE_RESPAWN_MS)
  assert.equal(staticPropRespawnMs(MOORED_BOAT_ID_BASE), MOORED_BOAT_RESPAWN_MS)

  assert.ok(bridgeSpans.length >= 1000)
  assert.ok(overpassSpans.length >= 4)
  assert.equal(chunkById(BRIDGE_ID_BASE)?.hp, BRIDGE_HP)
  assert.equal(chunkById(OVERPASS_ID_BASE)?.hp, OVERPASS_HP)
  assert.equal(chunkById(LAMP_ID_BASE)?.hp, LAMP_HP)
  assert.equal(chunkById(GANTRY_ID_BASE)?.hp, GANTRY_HP)
  assert.equal(chunkById(TRANSIT_ID_BASE)?.hp, SHELTER_HP)
  assert.ok(chunkById(mooredBoatChunkId(0))?.dynamic === true)
})

test('breaching a viaduct or Peak Tram overpass drops bridgeAt/overpassAt/floorAt collision', () => {
  const state = createMatch('shared-flight', 0.2, 10)
  const shooter = state.players[0]
  shooter.vacant = false
  shooter.hp = 420

  // 1. Elevated highway viaduct span (pick one clearly above ground)
  const b0 = bridgeSpans.find(s => {
    const y = bridgeAt(s.x, s.z, 0.5, null, [])
    const g = floorAt(s.x, s.z, 0.5, [[s.id, s.hp]], y + 1, 3.2, state.airspace)
    return Number.isFinite(y) && y - g > 1.2
  })
  assert.ok(b0, 'expected an elevated bridge span clearly above ground')
  const intactY = bridgeAt(b0.x, b0.z, 0.5, null, state.damageChunks)
  assert.ok(Number.isFinite(intactY), 'expected intact bridge deck elevation')

  const from = { x: b0.x, y: intactY + 6, z: b0.z }
  const to = { x: b0.x, y: intactY - 2, z: b0.z }
  const hit = firstStaticProp(from, to, state.damageChunks)
  assert.ok(hit && hit.id === b0.id && hit.kind === 'bridge')

  const impacts = []
  contact(state, impacts, shooter, 4, from, to) // 250 force -> breaches 180 HP span
  resolveStructures(state, impacts)
  assert.equal(chunkDamage(state.damageChunks, b0.id), BRIDGE_HP)
  assert.ok(state.events.some(e => e.type === 'fracture' && e.target === b0.id && e.blocked === 0))

  // Collision drops immediately once breached!
  assert.equal(bridgeAt(b0.x, b0.z, 0.5, null, state.damageChunks), -Infinity)
  const floorIntact = floorAt(b0.x, b0.z, 0.5, [], intactY + 1, 3.2, state.airspace)
  const floorBreached = floorAt(b0.x, b0.z, 0.5, state.damageChunks, intactY + 1, 3.2, state.airspace)
  assert.ok(floorBreached < floorIntact - 0.5, `expected mech floor to drop (${floorIntact} -> ${floorBreached})`)

  // 2. Peak Tram overpass span
  const o0 = overpassSpans[0]
  const intactOv = overpassAt(o0.x, o0.z, 0.5, state.damageChunks)
  assert.ok(Number.isFinite(intactOv))
  applyDamage(state, o0.id, OVERPASS_HP)
  assert.equal(overpassAt(o0.x, o0.z, 0.5, state.damageChunks), -Infinity)
})

test('street furniture & moored boats raycast cleanly; breach-index uploads static props and skips moored boats', () => {
  const state = createMatch('shared-flight', 0.3, 10)
  const lamp = staticPropById(LAMP_ID_BASE)
  assert.ok(lamp)
  const lampHit = firstStaticProp(
    { x: lamp.x, y: lamp.y + 3, z: lamp.z },
    { x: lamp.x, y: lamp.y - 2, z: lamp.z },
    state.damageChunks
  )
  assert.ok(lampHit && lampHit.id === lamp.id && lampHit.kind === 'furniture')
  applyDamage(state, lamp.id, LAMP_HP)

  // breach-index MUST index static furniture/bridges into GPU DataTexture
  const idx = breachIndex(chunkById)
  idx.update(state.damageChunks)
  assert.ok(idx.uniforms.breachMask.value >= 0)

  // Moored boat raycast + breach-index skip
  const boat = staticPropById(mooredBoatChunkId(0))
  assert.ok(boat && boat.dynamic)
  const boatHit = firstStaticProp(
    { x: boat.x, y: boat.y + 4, z: boat.z },
    { x: boat.x, y: boat.y - 2, z: boat.z },
    []
  )
  assert.ok(boatHit && boatHit.id === boat.id && boatHit.kind === 'boat')

  const boatOnly = [[boat.id, boat.hp]]
  idx.update(boatOnly)
  assert.equal(idx.uniforms.breachMask.value, -1)
  idx.dispose()
})

test('Phase 2 IDs round-trip through network-damage, SGF3, SGF4, and obey world-damage & solo cooldowns', () => {
  const storage = memoryStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '120000',
    WORLD_REPAIR_INTERVAL_MS: '5000',
    WORLD_REPAIR_AMOUNT: '25'
  }
  const t0 = 2_000_000
  const ledger = createWorldDamage(storage, 'flight', env)
  ledger.load(t0)

  const state = createMatch('shared-flight', 0.4, 10)
  const b0 = bridgeSpans[0]
  applyDamage(state, b0.id, BRIDGE_HP)
  applyDamage(state, LAMP_ID_BASE, LAMP_HP)
  applyDamage(state, mooredBoatChunkId(0), staticPropById(mooredBoatChunkId(0)).hp)

  // Wire round-trip (zero protocol changes)
  const patch = damageChanges(state.damageChunks, [], true)
  assert.deepEqual(mergeDamage([], patch, true), state.damageChunks)
  assert.deepEqual(decodeBinaryFrame(encodeBinaryFrame(state, undefined, patch), []).damageChunks, state.damageChunks)
  assert.deepEqual(decodeOpenWorldFrame(encodeOpenWorldFrame({
    state, seq: 1, baseSeq: 0, activeCount: 0, slices: [], vacated: [], distant: [], events: [], damagePatch: patch
  }), [], null).damageChunks, state.damageChunks)

  ledger.noteDamage(state.damageChunks, t0)
  // +25s: moored boat respawns; lamp & bridge stay damaged
  assert.equal(ledger.stepRepair(state, t0 + 25_000), true)
  assert.equal(chunkDamage(state.damageChunks, mooredBoatChunkId(0)), 0)
  assert.equal(chunkDamage(state.damageChunks, LAMP_ID_BASE), LAMP_HP)
  assert.equal(chunkDamage(state.damageChunks, b0.id), BRIDGE_HP)

  // +30s: street lamp respawns; bridge stays damaged
  assert.equal(ledger.stepRepair(state, t0 + 30_000), true)
  assert.equal(chunkDamage(state.damageChunks, LAMP_ID_BASE), 0)
  assert.equal(chunkDamage(state.damageChunks, b0.id), BRIDGE_HP)

  // +60s with a pilot standing inside the bridge chunk: repair is deferred so pilot isn't trapped!
  const p = state.players[0]
  p.vacant = false; p.hp = 420; p.x = b0.x; p.y = b0.y; p.z = b0.z
  assert.equal(ledger.stepRepair(state, t0 + 60_000), false)
  assert.equal(chunkDamage(state.damageChunks, b0.id), BRIDGE_HP)

  // Pilot leaves -> bridge repairs cleanly on next step!
  p.x = 0; p.y = 20; p.z = 0
  assert.equal(ledger.stepRepair(state, t0 + 65_000), true)
  assert.equal(chunkDamage(state.damageChunks, b0.id), 0)

  // Solo flight cooldown test
  const solo = createMatch('flight', 0.5)
  applyDamage(solo, LAMP_ID_BASE, LAMP_HP)
  step(solo, [], 0.1)
  solo.time += 30.1
  step(solo, [], 0.05)
  assert.equal(chunkDamage(solo.damageChunks, LAMP_ID_BASE), 0)
})
