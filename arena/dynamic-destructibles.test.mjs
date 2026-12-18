import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
import { breachIndex } from './breach-index.mjs'
import {
  BOAT_HP,
  BOAT_ID_BASE,
  BOAT_ID_END,
  BOAT_RESPAWN_MS,
  BUS_HP,
  DING_TRAM_HP,
  DING_TRAM_ID_BASE,
  DYNAMIC_ID_MAX,
  DYNAMIC_ID_MIN,
  PEAK_TRAM_HP,
  PEAK_TRAM_ID_BASE,
  TAXI_HP,
  VEHICLE_ID_BASE,
  VEHICLE_RESPAWN_MS,
  boatChunkId,
  boatHp,
  dynamicChunkById,
  dynamicRespawnMs,
  firstDynamic,
  hasDamageInRange,
  isDynamicId,
  peakTramChunkId
} from './dynamic-destructibles.mjs'
import { PARKED_BUSES, getHeadlessTraffic, sampleRoadCarPose } from './road-vehicle-layout.mjs'
import { lanes } from './boats-routes.mjs'
import { seaLevel } from './water-height.mjs'
import { tramBody, tramMotion } from './tram-motion.mjs'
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

test('Phase 1 dynamic ID ranges are disjoint from buildings and expose valid metadata', () => {
  assert.equal(isDynamicId(1), false)
  assert.equal(isDynamicId(30348), false)
  assert.equal(isDynamicId(99999), false)
  assert.equal(isDynamicId(DYNAMIC_ID_MIN), true)
  assert.equal(isDynamicId(DYNAMIC_ID_MAX - 1), true)
  assert.equal(isDynamicId(DYNAMIC_ID_MAX), false)

  // Boats (14 active lanes)
  for (let i = 0; i < lanes.length; i++) {
    const id = boatChunkId(i)
    const c = chunkById(id)
    assert.ok(c && c.dynamic && c.kind === 'boat')
    assert.equal(c.hp, boatHp(lanes[i].type))
    assert.equal(dynamicRespawnMs(id), BOAT_RESPAWN_MS)
  }
  assert.equal(BOAT_HP.ferry, 140)
  assert.equal(BOAT_HP.barge, 220)
  assert.equal(BOAT_HP.tug, 110)
  assert.equal(BOAT_HP.junk, 90)

  // Peak Tram (4 half-car units)
  for (let lane = 0; lane < 2; lane++) {
    for (let unit = 0; unit < 2; unit++) {
      const id = peakTramChunkId(lane, unit)
      const c = chunkById(id)
      assert.ok(c && c.dynamic && c.kind === 'peak-tram')
      assert.equal(c.hp, PEAK_TRAM_HP)
      assert.equal(dynamicRespawnMs(id), VEHICLE_RESPAWN_MS)
    }
  }

  // Ding Ding trams + parked buses + moving vehicles
  const ding = chunkById(DING_TRAM_ID_BASE)
  assert.ok(ding && ding.dynamic && ding.kind === 'ding-tram' && ding.hp === DING_TRAM_HP)
  const parked = chunkById(VEHICLE_ID_BASE)
  assert.ok(parked && parked.dynamic && parked.kind === 'vehicle' && parked.hp === BUS_HP)
  const moving = chunkById(VEHICLE_ID_BASE + PARKED_BUSES.length)
  assert.ok(moving && moving.dynamic && moving.kind === 'vehicle')
  assert.ok(moving.hp === BUS_HP || moving.hp === TAXI_HP)
})

test('firstDynamic and sim-structures raycast hit boats, Peak Tram, Ding Ding trams, and road vehicles', () => {
  const state = createMatch('shared-flight', 0.5, 10)
  state.time = 42.5
  const shooter = state.players[0]
  shooter.vacant = false
  shooter.hp = 420

  // 1. Star Ferry (lane 0)
  const bPose = {}
  lanes[0].sample(state.time, bPose)
  const fromBoat = { x: bPose.x, y: seaLevel + 8, z: bPose.z }
  const toBoat = { x: bPose.x, y: seaLevel - 1, z: bPose.z }
  const boatHit = firstDynamic(fromBoat, toBoat, state.time, state.damageChunks, state.airspace)
  assert.ok(boatHit && boatHit.id === boatChunkId(0) && boatHit.kind === 'boat')

  const impacts = []
  contact(state, impacts, shooter, 4, fromBoat, toBoat) // weapon 4 = 250 force -> 1-shots ferry (140 HP)
  resolveStructures(state, impacts)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(0)), BOAT_HP.ferry)
  assert.ok(state.events.some(e => e.type === 'fracture' && e.target === boatChunkId(0) && e.blocked === 0))
  // Already destroyed boat is skipped on subsequent raycasts.
  assert.equal(firstDynamic(fromBoat, toBoat, state.time, state.damageChunks, state.airspace), null)

  // 2. Peak Tram (lane 0, unit 0)
  const mPose = {}, pPose = {}
  tramMotion(state.time, 0, mPose)
  tramBody(0, mPose.s, 0, pPose)
  const peakHit = firstDynamic(
    { x: pPose.x, y: pPose.y + 5, z: pPose.z },
    { x: pPose.x, y: pPose.y - 1, z: pPose.z },
    state.time, state.damageChunks, state.airspace
  )
  assert.ok(peakHit && peakHit.id === peakTramChunkId(0, 0) && peakHit.kind === 'peak-tram')

  // 3. Ding Ding tram (route 0, car 0)
  const traffic = getHeadlessTraffic()
  const tramRoute = traffic.trams[0]
  const tramCar = tramRoute.cars[0]
  const cPose = {}
  sampleRoadCarPose(tramRoute, tramCar, state.time, cPose)
  const tramHit = firstDynamic(
    { x: cPose.x, y: cPose.y + 4, z: cPose.z },
    { x: cPose.x, y: cPose.y - 1, z: cPose.z },
    state.time, state.damageChunks, state.airspace
  )
  assert.ok(tramHit && tramHit.id === tramCar.chunkId && tramHit.kind === 'ding-tram')

  // 4. Parked bus at Central pier
  const bus = PARKED_BUSES[0]
  const busHit = firstDynamic(
    { x: bus.x, y: bus.y + 4, z: bus.z },
    { x: bus.x, y: bus.y - 1, z: bus.z },
    state.time, state.damageChunks, state.airspace
  )
  assert.ok(busHit && busHit.id === bus.chunkId && busHit.kind === 'vehicle')

  // hasDamageInRange O(log K) check
  assert.equal(hasDamageInRange(state.damageChunks, BOAT_ID_BASE, BOAT_ID_END), true)
  assert.equal(hasDamageInRange(state.damageChunks, VEHICLE_ID_BASE, DYNAMIC_ID_MAX), false)
})

test('dynamic IDs round-trip cleanly through network-damage, SGF3, SGF4, and breach-index ignores them', () => {
  const state = createMatch('shared-flight', 0.2, 10)
  applyDamage(state, boatChunkId(2), 140)
  applyDamage(state, peakTramChunkId(1, 1), 120)
  applyDamage(state, DING_TRAM_ID_BASE + 3, 80)
  applyDamage(state, VEHICLE_ID_BASE + 1, 70)

  const patch = damageChanges(state.damageChunks, [], true)
  assert.deepEqual(mergeDamage([], patch, true), state.damageChunks)

  // SGF3 binary frame round-trip
  const sgf3 = encodeBinaryFrame(state, undefined, patch)
  const dec3 = decodeBinaryFrame(sgf3, [])
  assert.deepEqual(dec3.damageChunks, state.damageChunks)

  // SGF4 open-world binary frame round-trip
  const sgf4 = encodeOpenWorldFrame({
    state, seq: 1, baseSeq: 0, activeCount: 0,
    slices: [], vacated: [], distant: [], events: [], damagePatch: patch
  })
  const dec4 = decodeOpenWorldFrame(sgf4, [], null)
  assert.deepEqual(dec4.damageChunks, state.damageChunks)

  // breach-index skips dynamic chunks (leaves breachMask = -1)
  const index = breachIndex(chunkById)
  index.update(state.damageChunks)
  assert.equal(index.uniforms.breachMask.value, -1)
  index.dispose()
})

test('world-damage auto-repairs vehicles in 15s and boats in 25s while keeping building delay intact', () => {
  const storage = memoryStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '120000',
    WORLD_REPAIR_INTERVAL_MS: '5000',
    WORLD_REPAIR_AMOUNT: '25'
  }
  const t0 = 1_000_000
  const ledger = createWorldDamage(storage, 'flight', env)
  ledger.load(t0)

  const state = createMatch('shared-flight', 0.3, 10)
  applyDamage(state, 1, 50) // static building chunk
  applyDamage(state, boatChunkId(0), BOAT_HP.ferry)
  applyDamage(state, VEHICLE_ID_BASE + 0, BUS_HP)
  ledger.noteDamage(state.damageChunks, t0)

  // At +10s: nothing repaired yet.
  assert.equal(ledger.stepRepair(state, t0 + 10_000), false)
  assert.equal(chunkDamage(state.damageChunks, VEHICLE_ID_BASE + 0), BUS_HP)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(0)), BOAT_HP.ferry)

  // At +15s: vehicle respawns cleanly to 0; boat and building stay damaged.
  assert.equal(ledger.stepRepair(state, t0 + 15_000), true)
  assert.equal(chunkDamage(state.damageChunks, VEHICLE_ID_BASE + 0), 0)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(0)), BOAT_HP.ferry)
  assert.equal(chunkDamage(state.damageChunks, 1), 50)

  // At +25s: boat respawns cleanly to 0; building still intact at 50 damage (< 120s).
  assert.equal(ledger.stepRepair(state, t0 + 25_000), true)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(0)), 0)
  assert.equal(chunkDamage(state.damageChunks, 1), 50)
})

test('solo local flight auto-respawns destroyed vehicles (15s) and boats (25s) in sim.mjs', () => {
  const state = createMatch('flight', 0.4)
  applyDamage(state, boatChunkId(1), BOAT_HP.ferry)
  applyDamage(state, VEHICLE_ID_BASE + 1, BUS_HP)
  step(state, [], 0.1) // stamps creation time at ~0.1s
  assert.equal(chunkDamage(state.damageChunks, VEHICLE_ID_BASE + 1), BUS_HP)

  state.time += 15.1
  step(state, [], 0.05)
  assert.equal(chunkDamage(state.damageChunks, VEHICLE_ID_BASE + 1), 0)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(1)), BOAT_HP.ferry)

  state.time += 10.1
  step(state, [], 0.05)
  assert.equal(chunkDamage(state.damageChunks, boatChunkId(1)), 0)
})
