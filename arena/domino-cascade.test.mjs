import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene } from 'three'
import { chunkById, gridOf } from './chunk-layout.mjs'
import { demolitionEffects } from './demolition-effects.mjs'
import { topple } from './demolition-effects-tower.mjs'
import { applyDamage, chunkDamage } from './destruction.mjs'
import {
  DOMINO_MAX_ETA,
  DOMINO_MIN_ETA,
  MAX_DOMINO_DEPTH,
  MAX_PENDING_DOMINOES,
  clearDominoes,
  dominoLeanAngle,
  dominoTarget,
  pendingDominoes,
  scheduleDominoes,
  stepDominoes
} from './domino-cascade.mjs'
import { damageChanges } from './network-damage.mjs'
import { decodeBinaryFrame, decodeFrame, encodeBinaryFrame, encodeFrame } from './network-wire.mjs'
import { resolveStructures } from './sim-structures.mjs'
import { createMatch, step } from './sim.mjs'
import { buildings } from './skyline-collision.mjs'
import { createWorldDamage } from './world-damage.mjs'

function buildingGrid(id) {
  for (let i = 0; i < buildings.length; i++) {
    const g = gridOf(buildings[i])
    if (g?.id === id) return g
  }
  return null
}

function activeCols(g) {
  const cols = []
  for (let i = 0; i < g.stride; i++) {
    if (g.columns?.[i] !== 0) cols.push(i)
  }
  return cols
}

function collapseColumns(state, g, cols, pressure = true, weapon = 5) {
  const p = state.players[0]
  const impacts = []
  for (const col of cols) {
    const id = g.base + col
    const c = chunkById(id)
    impacts.push({
      p,
      weapon,
      hit: { id, x: c.x, y: c.y, z: c.z - c.d * .5 },
      from: { x: c.x, y: c.y, z: c.z - 20 },
      power: g.hp * 2,
      pressure
    })
  }
  resolveStructures(state, impacts)
}

function mockTowerPool() {
  return {
    take() {
      return {
        size: { set() {} },
        rotation: { setFromAxisAngle() {} },
        p: { set() {} },
        face: { set() {} },
        axis: { set() {} },
        v: { set() {} }
      }
    }
  }
}

function allUpperCollapsed(state, g, fromLayer = 1) {
  let checked = 0
  for (let l = fromLayer; l < g.ny; l++) {
    for (const col of activeCols(g)) {
      checked++
      if (chunkDamage(state.damageChunks, g.base + l * g.stride + col) < g.hp) return false
    }
  }
  return checked > 0
}

function totalBuildingDamage(state, g) {
  let sum = 0
  for (let id = g.base; id < g.end; id++) {
    sum += chunkDamage(state.damageChunks, id)
  }
  return sum
}

test('server dominoLeanAngle matches client demolition-effects-tower tilt() bit-for-bit across asymmetric, symmetric, and channel cuts', () => {
  const pool = mockTowerPool()

  // 1. Asymmetric pressure failure (IFC keeping col 1 -> 135° SW)
  {
    const s = createMatch('flight', .3)
    const ifc = buildingGrid(27)
    collapseColumns(s, ifc, [0, 2, 3], true)
    const release = topple(pool, chunkById(ifc.base + ifc.stride), ifc.end - 1, s.damageChunks, 2)
    assert.ok(release)
    assert.equal(dominoLeanAngle(ifc, 1, s.damageChunks), release.angle)
  }

  // 2. Symmetric all-column failure -> seed(g.id + 751) fallback
  for (const id of [625, 293, 329]) {
    const s = createMatch('flight', .3)
    const g = buildingGrid(id)
    collapseColumns(s, g, activeCols(g), true)
    const release = topple(pool, chunkById(g.base + g.stride), g.end - 1, s.damageChunks, 2)
    assert.ok(release)
    assert.equal(dominoLeanAngle(g, 1, s.damageChunks), release.angle)
  }

  // 3. Direct channel perforation (pressure: false) carrying bore offsets in row[2]
  {
    const s = createMatch('flight', .3)
    const ifc = buildingGrid(27)
    const p = s.players[0]
    for (const col of [0, 2, 3]) {
      const id = ifc.base + col
      const c = chunkById(id)
      // Direct weapon-4 rail/cannon blasts carve wide through-channels (row[2]).
      for (let shot = 0; shot < 2; shot++) {
        resolveStructures(s, [{
          p, weapon: 4,
          hit: { id, x: c.x + .4, y: c.y, z: c.z - c.d * .5 },
          from: { x: c.x + .4, y: c.y, z: c.z - 22 },
          power: 250, pressure: false
        }])
      }
    }
    const release = topple(pool, chunkById(ifc.base + ifc.stride), ifc.end - 1, s.damageChunks, 2)
    assert.ok(release)
    assert.equal(dominoLeanAngle(ifc, 1, s.damageChunks), release.angle)
  }
})

test('IFC -> Exchange Square 1 (625) -> Exchange Square 2 (626) executes with realistic 1G delay and stops strictly at depth cap = 2', () => {
  const s = createMatch('flight', .3)
  const ifc = buildingGrid(27)
  const exch1 = buildingGrid(625)
  const exch2 = buildingGrid(626)
  const exch3 = buildingGrid(627)
  assert.ok(ifc && exch1 && exch2 && exch3)

  // Collapse IFC leaning 135° SW toward Exchange Square 1 (keep col 1).
  collapseColumns(s, ifc, [0, 2, 3])
  assert.ok(allUpperCollapsed(s, ifc))

  const queued = pendingDominoes(s)
  assert.equal(queued.length, 1)
  assert.equal(queued[0].sourceId, 27)
  assert.equal(queued[0].targetId, 625)
  assert.equal(queued[0].depth, 1)
  assert.ok(queued[0].eta >= DOMINO_MIN_ETA && queued[0].eta <= DOMINO_MAX_ETA)

  // Must NOT break Neighbor A instantaneously!
  assert.equal(totalBuildingDamage(s, exch1), 0)
  step(s, [{}], queued[0].eta - 0.15)
  assert.equal(totalBuildingDamage(s, exch1), 0, 'neighbor must remain intact until falling tower arrives')

  // Advance past ETA #1: Exchange Square 1 shatters, collapses, and schedules depth-2 into 626!
  let hit625Time = null
  let hit625Fractures = []
  let hit626Time = null
  let hit626Fractures = []
  let sawDepth2 = false

  for (let i = 0; i < 360; i++) {
    s.events.length = 0
    step(s, [{}], 1 / 30)
    const fracs = s.events.filter(e => e.type === 'fracture')
    assert.ok(fracs.length <= 32, 'per-tick fracture eventLimit invariant')
    if (!hit625Time && fracs.some(e => chunkById(e.target)?.building === 625)) {
      hit625Time = s.time
      hit625Fractures = fracs
      const next = pendingDominoes(s)
      assert.equal(next.length, 1)
      assert.equal(next[0].sourceId, 625)
      assert.equal(next[0].targetId, 626)
      assert.equal(next[0].depth, 2)
      assert.ok(next[0].eta >= DOMINO_MIN_ETA && next[0].eta <= DOMINO_MAX_ETA)
      sawDepth2 = true
    }
    if (!hit626Time && fracs.some(e => chunkById(e.target)?.building === 626)) {
      hit626Time = s.time
      hit626Fractures = fracs
      // Depth cap = 2: 626 MUST NOT schedule 627!
      assert.equal(pendingDominoes(s).length, 0, 'hard depth cap = 2 must stop chain at 626')
    }
  }

  assert.ok(hit625Time !== null && hit625Time >= DOMINO_MIN_ETA && hit625Time <= DOMINO_MAX_ETA + .1)
  assert.ok(sawDepth2)
  assert.ok(hit626Time !== null && hit626Time - hit625Time >= DOMINO_MIN_ETA - .05)
  assert.ok(hit625Fractures.some(e => e.amount > 0 && e.blocked === 0), 'emits direct struck-face fractures')
  assert.ok(hit625Fractures.some(e => e.amount === 0 && e.blocked === 0), 'emits secondary collapse fractures')
  assert.ok(hit626Fractures.some(e => e.amount === 0 && e.blocked === 0))
  assert.ok(allUpperCollapsed(s, exch1), 'Exchange Square 1 collapsed')
  assert.ok(allUpperCollapsed(s, exch2), 'Exchange Square 2 collapsed')
  assert.equal(totalBuildingDamage(s, exch3), 0, 'Exchange Square 3 untouched due to hard depth cap = 2')
  assert.equal(pendingDominoes(s).length, 0)
})

test('Central normal-tower chain (293 -> 329 -> 332) launches real 4-phase client collapse animations with zero angle drift', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), fx = demolitionEffects(scene)
  const s = createMatch('flight', .3), me = s.players[0]
  camera.position.set(-196, 35, 130)
  fx.update(s, [], me, 1 / 60, 0, camera)

  const b293 = buildingGrid(293)
  const b329 = buildingGrid(329)
  const b332 = buildingGrid(332)
  const b372 = buildingGrid(372)
  assert.ok(b293 && b329 && b332 && b372)

  s.events.length = 0
  collapseColumns(s, b293, [0, 2, 3])
  fx.update(s, s.events, me, 1 / 60, s.time, camera)

  const count = name => scene.getObjectByName('Falling ' + name).geometry.instanceCount
  assert.ok(count('tower') > 0, '293 begins visual 4-phase fall')

  const pool = mockTowerPool()
  let spawned329 = false, spawned332 = false
  for (let i = 0; i < 200; i++) {
    s.events.length = 0
    step(s, [{}], 1 / 30)
    const fracs = s.events.filter(e => e.type === 'fracture')
    const before = count('tower')
    fx.update(s, s.events, me, 1 / 30, s.time, camera)
    const after = count('tower')
    if (fracs.some(e => chunkById(e.target)?.building === 329)) {
      assert.ok(after > before, '329 launches its own falling tower tiers on client')
      const rel = topple(pool, chunkById(b329.base + b329.stride), b329.end - 1, s.damageChunks, 2)
      assert.equal(dominoLeanAngle(b329, 1, s.damageChunks), rel.angle)
      spawned329 = true
    }
    if (fracs.some(e => chunkById(e.target)?.building === 332)) {
      assert.ok(after > before, '332 launches its own falling tower tiers on client')
      spawned332 = true
    }
  }

  assert.ok(spawned329 && spawned332)
  assert.ok(allUpperCollapsed(s, b329))
  assert.ok(allUpperCollapsed(s, b332))
  assert.equal(totalBuildingDamage(s, b372), 0, 'depth-3 neighbor 372 untouched')
  fx.dispose()
})

test('Bank of China (29) -> 2958 -> 2957 chains cleanly and round-trips through JSON and SGF3 binary codecs', () => {
  const s = createMatch('shared-flight', .2, 10)
  const bank = buildingGrid(29)
  const b2958 = buildingGrid(2958)
  const b2957 = buildingGrid(2957)
  assert.ok(bank && b2958 && b2957)

  collapseColumns(s, bank, [0, 2, 3])
  let prevDamage = s.damageChunks
  let encodedChecked = false
  for (let i = 0; i < 160; i++) {
    s.events.length = 0
    step(s, [], 1 / 30)
    const fracs = s.events.filter(e => e.type === 'fracture')
    if (fracs.length) {
      const patch = damageChanges(s.damageChunks, prevDamage, true)
      const bin = encodeBinaryFrame(s, undefined, patch)
      const decBin = decodeBinaryFrame(bin, prevDamage)
      assert.deepEqual(decBin.damageChunks, s.damageChunks)
      assert.equal(decBin.events.filter(e => e.type === 'fracture').length, fracs.length)

      const json = encodeFrame(s, undefined, patch)
      const decJson = decodeFrame(JSON.parse(json), prevDamage)
      assert.deepEqual(decJson.damageChunks, s.damageChunks)
      encodedChecked = true
    }
    prevDamage = s.damageChunks
  }
  assert.ok(encodedChecked)
  assert.ok(allUpperCollapsed(s, b2958))
  assert.ok(allUpperCollapsed(s, b2957))
})

test('arena cover, Ferris wheel, short buildings (<4 storeys), and partial wing collapses never schedule dominoes', () => {
  // 1. Short building (ny < 4)
  {
    const s = createMatch('flight', .3)
    let shortB = null
    for (const b of buildings) {
      const g = gridOf(b)
      if (g && !g.site.kind && g.ny === 3 && !g.landmark) { shortB = g; break }
    }
    assert.ok(shortB)
    collapseColumns(s, shortB, activeCols(shortB))
    assert.equal(pendingDominoes(s).length, 0)
  }

  // 2. Ferris wheel
  {
    const s = createMatch('flight', .3)
    const wheel = buildings.map(b => gridOf(b)).find(g => g?.landmark?.key === 'wheel')
    assert.ok(wheel)
    collapseColumns(s, wheel, activeCols(wheel))
    assert.equal(pendingDominoes(s).length, 0)
  }

  // 3. Partial wing collapse (building 12067 keeps columns [4, 5] standing)
  {
    const s = createMatch('flight', .3)
    const wing = buildingGrid(12067)
    assert.ok(wing)
    const p = s.players[0]
    for (const id of [wing.base, wing.base + 1, wing.base + 2 * wing.stride + 2, wing.base + wing.stride + 2]) {
      const c = chunkById(id)
      resolveStructures(s, [{ p, weapon: 5, hit: { id, x: c.x, y: c.y, z: c.z - c.d * .5 }, from: { x: c.x, y: c.y, z: c.z - 20 }, power: 400, pressure: true }])
    }
    assert.equal(pendingDominoes(s).length, 0)
  }

  // 4. Cover box (cargo)
  {
    const s = createMatch('deck', .3)
    const cargo = chunkById(1)
    assert.ok(cargo?.cover)
    const p = s.players[0]
    resolveStructures(s, [{ p, weapon: 4, hit: { id: 1, x: cargo.x, y: cargo.y, z: cargo.z }, from: { x: cargo.x, y: cargo.y, z: cargo.z - 10 }, power: 300, pressure: true }])
    assert.equal(pendingDominoes(s).length, 0)
  }
})

test('deduplication, pending queue cap (max 16), and zero runaway recursion hold under mass Central collapse', () => {
  const s = createMatch('flight', .3)
  const ifc = buildingGrid(27)
  collapseColumns(s, ifc, [0, 2, 3])
  assert.equal(pendingDominoes(s).length, 1)

  // Re-submitting identical collapsed failures must deduplicate (sourceId, targetId).
  const dupFailures = [{ impact: { p: s.players[0], weapon: 5 }, id: ifc.base + ifc.stride }, { impact: { p: s.players[0], weapon: 5 }, id: ifc.end - 1 }]
  assert.equal(scheduleDominoes(s, dupFailures, 1), 0)
  assert.equal(pendingDominoes(s).length, 1)

  // Collapse 30 distinct tall buildings with valid targets simultaneously -> pending strictly <= 16.
  const mass = createMatch('flight', .3)
  const seen = new Set()
  let collapsed = 0
  for (let i = 0; i < buildings.length && collapsed < 35; i++) {
    const g = gridOf(buildings[i])
    if (!g || seen.has(g.id) || g.site.kind || g.ny < 4 || g.landmark?.key === 'wheel') continue
    seen.add(g.id)
    const probe = dominoTarget(g, 1, g.ny - 1, [])
    if (!probe) continue
    collapseColumns(mass, g, activeCols(g))
    collapsed++
  }
  assert.ok(collapsed >= 20, 'found >= 20 tall buildings with domino targets across HK')
  assert.ok(pendingDominoes(mass).length <= MAX_PENDING_DOMINOES)
  assert.equal(pendingDominoes(mass).length, MAX_PENDING_DOMINOES)

  // Advance 15 seconds: everything resolves cleanly with zero runaway recursion and bounded events.
  for (let i = 0; i < 450; i++) {
    mass.events.length = 0
    step(mass, [{}], 1 / 30)
    const fracs = mass.events.filter(e => e.type === 'fracture')
    assert.ok(fracs.length <= 32)
    assert.ok(pendingDominoes(mass).length <= MAX_PENDING_DOMINOES)
  }
  assert.equal(pendingDominoes(mass).length, 0)
})

test('room reset and open-world repair never trigger phantom dominoes, and repaired sources can domino again later', () => {
  // 1. Room reset clears pending dominoes immediately.
  {
    const s = createMatch('flight', .3)
    const ifc = buildingGrid(27), exch1 = buildingGrid(625)
    collapseColumns(s, ifc, [0, 2, 3])
    assert.equal(pendingDominoes(s).length, 1)
    s.damageChunks = []
    step(s, [{}], 4)
    assert.equal(pendingDominoes(s).length, 0)
    assert.equal(totalBuildingDamage(s, exch1), 0)
  }

  // 2. Open-world gradual repair NEVER triggers dominoes and aborts if source is repaired before ETA.
  {
    const s = createMatch('shared-flight', .3, 10)
    const b625 = buildingGrid(625), b626 = buildingGrid(626)
    collapseColumns(s, b625, activeCols(b625))
    assert.equal(pendingDominoes(s).length, 1)

    // Simulate open-world repair healing 625 before ETA arrives.
    const ledger = createWorldDamage(null, 'flight', {
      WORLD_REPAIR_DELAY_MS: '0',
      WORLD_REPAIR_INTERVAL_MS: '500',
      WORLD_REPAIR_AMOUNT: '500'
    })
    const t0 = 1_700_000_000_000
    ledger.noteDamage(s.damageChunks, t0)
    for (let k = 1; k <= 10; k++) ledger.stepRepair(s, t0 + k * 600)
    assert.equal(s.damageChunks.length, 0, 'open-world repair fully healed 625')
    step(s, [], 3)
    assert.equal(pendingDominoes(s).length, 0)
    assert.equal(totalBuildingDamage(s, b626), 0, 'repair must never trigger a domino')
  }

  // 3. Partial repair (other buildings stay damaged while source is repaired) prunes dedup so a later collapse works.
  {
    const s = createMatch('flight', .3)
    const b625 = buildingGrid(625), b626 = buildingGrid(626), decoy = buildingGrid(293)
    // Put unrelated damage on building 293 so state.damageChunks never empties.
    applyDamage(s, decoy.base, 10)
    collapseColumns(s, b625, activeCols(b625))
    assert.equal(pendingDominoes(s).length, 1)
    // Remove only 625's rows to simulate open-world repair of 625 while 293 stays damaged.
    s.damageChunks = s.damageChunks.filter(([id]) => id < b625.base || id >= b625.end)
    step(s, [{}], 2.5)
    assert.equal(pendingDominoes(s).length, 0)
    assert.equal(totalBuildingDamage(s, b626), 0, 'repaired source aborted pending domino')
    // Wait past 1s prune window so dedup clears, then collapse 625 fresh!
    step(s, [{}], 1.2)
    collapseColumns(s, b625, activeCols(b625))
    assert.equal(pendingDominoes(s).length, 1, 're-collapsing a fully repaired building schedules a fresh domino')
    step(s, [{}], 2.0)
    assert.ok(allUpperCollapsed(s, b626), 'fresh domino lands cleanly after earlier repair')
  }
})

test('already-collapsed target is skipped on fire, eventLimit <= 32 preserves [lo, hi] endpoints, and state stays WeakMap-clean', () => {
  // 1. Target destroyed before ETA -> aborts cleanly with zero events.
  {
    const s = createMatch('flight', .3)
    const b293 = buildingGrid(293), b329 = buildingGrid(329)
    collapseColumns(s, b293, [0, 2, 3])
    assert.equal(pendingDominoes(s)[0].targetId, 329)
    // Destroy 329 before 293 arrives.
    for (let id = b329.base; id < b329.end; id++) applyDamage(s, id, b329.hp)
    s.events.length = 0
    step(s, [{}], 2.5)
    assert.equal(s.events.filter(e => e.type === 'fracture' && chunkById(e.target)?.building === 329).length, 0)
  }

  // 2. Event budget with 28 pre-existing fractures keeps total <= 32 while preserving [lo, hi] endpoints.
  {
    const s = createMatch('flight', .3)
    const b625 = buildingGrid(625), b626 = buildingGrid(626)
    collapseColumns(s, b625, activeCols(b625))
    const eta = pendingDominoes(s)[0].eta
    s.time = eta + 0.01
    s.events = Array.from({ length: 28 }, (_, i) => ({
      type: 'fracture', id: 0, target: 1 + i, weapon: 2, x: 0, y: 0, z: 0, amount: 10, blocked: 1
    }))
    const fired = stepDominoes(s)
    assert.equal(fired, 1)
    const fracs = s.events.filter(e => e.type === 'fracture')
    assert.ok(fracs.length <= 32, 'must stay within eventLimit = 32')
    const secondary = fracs.filter(e => e.amount === 0 && chunkById(e.target)?.building === 626)
    assert.ok(secondary.length >= 2, 'must preserve both bottom and top collapse endpoints')
    assert.equal(secondary[0].target, b626.base + b626.stride)
    assert.equal(secondary.at(-1).target, b626.end - 1)
  }

  // 3. WeakMap isolation: zero extra properties on state and rooms stay isolated.
  {
    const a = createMatch('flight', .3)
    const b = createMatch('flight', .3)
    const keysBefore = Object.keys(a).sort()
    collapseColumns(a, buildingGrid(625), activeCols(buildingGrid(625)))
    assert.deepEqual(Object.keys(a).sort(), keysBefore)
    assert.doesNotThrow(() => structuredClone(a))
    assert.equal(pendingDominoes(a).length, 1)
    assert.equal(pendingDominoes(b).length, 0)
    clearDominoes(a)
    assert.equal(pendingDominoes(a).length, 0)
  }
})

test('a lighter falling building shatters a much larger skyscraper facade without collapsing its undamaged base', () => {
  // Find a real pair where source collapsedHeight / targetHeight < 0.45 (or verify direct energyRatio).
  let lightPair = null
  const seen = new Set()
  for (let i = 0; i < buildings.length; i++) {
    const g = gridOf(buildings[i])
    if (!g || seen.has(g.id) || g.site.kind || g.ny < 4 || g.landmark?.key === 'wheel') continue
    seen.add(g.id)
    const hit = dominoTarget(g, 1, g.ny - 1, [])
    if (!hit) continue
    const targetH = hit.target.site.h - hit.target.ground
    if (hit.collapsedHeight / targetH < 0.45 && activeCols(hit.target).length >= 2) {
      lightPair = { source: g, target: hit.target, hit }
      break
    }
  }
  assert.ok(lightPair, 'real HK skyline includes a smaller tall building leaning into a much taller tower')
  const s = createMatch('flight', .3)
  collapseColumns(s, lightPair.source, activeCols(lightPair.source))
  assert.equal(pendingDominoes(s).length, 1)
  assert.equal(pendingDominoes(s)[0].targetId, lightPair.target.id)
  step(s, [{}], lightPair.hit.eta + 0.1)
  assert.ok(totalBuildingDamage(s, lightPair.target) > 0, 'struck facade takes real structural damage')
  assert.equal(allUpperCollapsed(s, lightPair.target), false, 'much taller undamaged skyscraper does not fully collapse from a light impact')
})

test('real player weapon fire triggers Exchange Square 3-tower domino chain (625 -> 626 -> 627) stopping at depth 2', () => {
  const s = createMatch('flight', .3)
  const p = s.players[0]
  const b626 = buildingGrid(626), b627 = buildingGrid(627), b651 = buildingGrid(651)
  const aim = (x, y, z, tx, tz) => {
    Object.assign(p, { x, y, z, pitch: 0 })
    p.yaw = Math.atan2(tx - x, -(tz - z))
  }
  aim(-156, 8.5, 161.2, -169.7, 161.2)
  for (let i = 0; i < 120; i++) {
    if (i === 55) aim(-167, 8.5, 146, -167, 157.6)
    step(s, [{ weapon: 8, fire: true, yaw: p.yaw, pitch: 0 }], 1 / 30)
    if (pendingDominoes(s).length) break
  }
  const q = pendingDominoes(s)
  assert.equal(q.length, 1)
  assert.equal(q[0].sourceId, 625)
  assert.equal(q[0].targetId, 626)
  assert.equal(q[0].depth, 1)

  const hits = []
  for (let i = 0; i < 160; i++) {
    s.events.length = 0
    step(s, [{}], 1 / 30)
    const fracs = s.events.filter(e => e.type === 'fracture')
    if (fracs.length) hits.push(...new Set(fracs.map(e => chunkById(e.target)?.building).filter(Boolean)))
  }
  assert.deepEqual(hits, [626, 627])
  assert.ok(allUpperCollapsed(s, b626))
  assert.ok(allUpperCollapsed(s, b627))
  assert.equal(totalBuildingDamage(s, b651), 0, 'depth-3 neighbor 651 untouched')
})

test('MAX_DOMINO_DEPTH is strictly 2 and 100-pilot steady-state ticks stay fast with zero pending overhead', () => {
  assert.equal(MAX_DOMINO_DEPTH, 2)
  const s = createMatch('shared-flight', .4, 100)
  const t0 = performance.now()
  for (let i = 0; i < 60; i++) stepDominoes(s)
  const elapsedMs = performance.now() - t0
  assert.ok(elapsedMs < 10, `60 idle stepDominoes ticks took ${elapsedMs.toFixed(2)}ms`)
})
