import test from 'node:test'
import assert from 'node:assert/strict'
import { chunkById } from './destruction.mjs'
import { gridOf } from './chunk-layout.mjs'
import { buildings } from './skyline-collision.mjs'
import { chunkDamage } from './destruction.mjs'
import { topple } from './demolition-effects-tower.mjs'
import { fragments, limits } from './demolition-effects-body.mjs'
import {
  BOAT_ID_BASE,
  BOAT_ID_END,
  DYNAMIC_ID_MAX,
  DYNAMIC_ID_MIN,
  boatChunkId,
  hasDamageInRange
} from './dynamic-destructibles.mjs'
import { lanes } from './boats-routes.mjs'
import { resolveStructures } from './sim-structures.mjs'
import { createMatch, join, step } from './sim.mjs'
import {
  activeCollapseHazards,
  clearCollapseHazards,
  computeCollapseHazard,
  registerCollapseHazards,
  stepCollapseHazards
} from './collapse-hazards.mjs'

function findGrid(predicate) {
  for (const b of buildings) {
    const g = gridOf(b)
    if (g && predicate(g)) return g
  }
  return null
}

function blastBuildingToCollapse(state, attacker, g, colsToHit, startLayer = 0) {
  for (const col of colsToHit) {
    const id = g.base + startLayer * g.stride + col
    const c = chunkById(id)
    resolveStructures(state, [{
      p: attacker,
      weapon: 5,
      hit: { id, x: c.x, y: c.y, z: c.z - c.d * 0.5 },
      from: { x: c.x, y: c.y, z: c.z - 20 },
      power: g.hp * 2,
      pressure: true
    }])
  }
}

test('collapse hazard lean direction agrees 100% with demolition-effects-tower.mjs tilt() across asymmetric and symmetric collapses', () => {
  const group = { data: new Float32Array(limits.tower * 16), upload() {} }
  const towers = fragments('tower', group)

  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  const b293 = findGrid(g => g.id === 293)
  assert.ok(ifc && b293)

  // 1. Asymmetric foundation failure on Building 293 (3 of 4 piers destroyed).
  {
    const state = createMatch('pvp', 0.4)
    const attacker = join(state, 0, 0, 'Striker')
    blastBuildingToCollapse(state, attacker, b293, [0, 1, 2], 0)
    const hazards = activeCollapseHazards(state)
    assert.equal(hazards.length, 1)
    const h = hazards[0]
    const first = chunkById(b293.base + b293.stride)
    const last = b293.end - 1
    const visual = topple(towers, first, last, state.damageChunks, 2)
    assert.ok(visual)
    assert.ok(Math.abs(h.angle - visual.angle) < 1e-6, `lean angle mismatch: ${h.angle} vs ${visual.angle}`)
    assert.ok(Math.abs(h.dirX - Math.cos(visual.angle)) < 1e-6)
    assert.ok(Math.abs(h.dirZ - Math.sin(visual.angle)) < 1e-6)
    assert.ok(h.hinge >= 0.72 && h.hinge <= 1.02)
    assert.ok(h.impactAt > h.sweepAt && h.endAt > h.impactAt)
    towers.clear()
  }

  // 2. Simultaneous symmetric full-layer failure on IFC (all 4 piers destroyed in one volley -> fallback seed(g.id + 751)).
  {
    const state = createMatch('pvp', 0.4)
    const attacker = join(state, 0, 0, 'Striker')
    resolveStructures(state, [0, 1, 2, 3].map(col => {
      const id = ifc.base + col
      const c = chunkById(id)
      return {
        p: attacker, weapon: 4,
        hit: { id, x: c.x, y: c.y, z: c.z - c.d * 0.5 },
        from: { x: c.x, y: c.y, z: c.z - 20 },
        power: ifc.hp * 2, pressure: true
      }
    }))
    const hazards = activeCollapseHazards(state)
    assert.equal(hazards.length, 1)
    const h = hazards[0]
    const first = chunkById(ifc.base + ifc.stride)
    const last = ifc.end - 1
    const visual = topple(towers, first, last, state.damageChunks, 2)
    assert.ok(visual)
    assert.ok(Math.abs(h.angle - visual.angle) < 1e-6, `IFC symmetric tilt mismatch: ${h.angle} vs ${visual.angle}`)
    towers.clear()
  }
})

test('PvP and Combat modes deal strong outward/downward knockback AND blunt crush damage (including elimination)', () => {
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)

  for (const mode of ['pvp', 'clash']) {
    const state = createMatch(mode, 0.25)
    const attacker = join(state, 0, 0, 'Demolisher')
    const victim = join(state, 1, 0, 'Target')
    if (mode === 'clash') victim.team = 1
    Object.assign(attacker, { x: -240, y: 40, z: 120, invuln: 0 })

    // Collapse IFC while victim stands on the street inside the lean footprint.
    blastBuildingToCollapse(state, attacker, ifc, [0, 1, 2], 0)
    const [h] = activeCollapseHazards(state)
    assert.ok(h)

    // Place victim inside the ground impact zone along the lean vector.
    const standX = h.x + h.dirX * (h.halfAlong + 10)
    const standZ = h.z + h.dirZ * (h.halfAlong + 10)
    Object.assign(victim, { x: standX, y: h.ground, z: standZ, vx: 0, vy: 0, vz: 0, hp: 200, invuln: 0 })
    const startX = victim.x, startZ = victim.z

    // Before sweepAt (Phase 1 hinge): victim is NOT harmed yet!
    state.time = h.sweepAt - 0.15
    stepCollapseHazards(state, 1 / 30)
    assert.equal(victim.hp, 200, 'hazard must not crush before Phase 1 hinge finishes')

    // Advance directly to ground impact -> victim takes heavy blunt crush + elimination!
    state.events.length = 0
    state.time = h.impactAt + 0.02
    stepCollapseHazards(state, 1 / 30)
    assert.equal(victim.hp, 0, `tall IFC impact in ${mode} must crush 200 HP pilot`)
    assert.equal(victim.deaths, 1)
    assert.ok(victim.respawn > 0)
    assert.equal(attacker.kills, 1)
    assert.ok(state.events.some(e => e.type === 'hit' && e.target === victim.id && e.amount === 200))
    assert.ok(state.events.some(e => e.type === 'kill' && e.target === victim.id && e.id === attacker.id))

    // Also verify non-lethal survival case with high-HP Guardian (560 HP) gets knockback + partial crush!
    const tank = join(state, 2, 1, 'Guardian')
    if (mode === 'clash') tank.team = 1
    Object.assign(tank, {
      x: h.x + h.dirX * (h.halfAlong + 6),
      y: h.ground + 1,
      z: h.z + h.dirZ * (h.halfAlong + 6),
      vx: 0, vy: 0, vz: 0, hp: 560, invuln: 0
    })
    const tx0 = tank.x, tz0 = tank.z
    state.time = h.impactAt + 0.05
    stepCollapseHazards(state, 1 / 30)
    assert.ok(tank.hp > 0 && tank.hp < 560, '560 HP Guardian must survive with heavy blunt damage')
    const disp = Math.hypot(tank.x - tx0, tank.z - tz0)
    const speedOut = Math.hypot(tank.vx, tank.vz)
    assert.ok(disp > 0.5 || speedOut > 12, 'pilot must receive strong outward knockback impulse')
    assert.ok(tank.vy < -8, 'pilot must receive strong downward impulse')

    // Deduplication: ticking again while still in settling window does NOT double-hit the tank!
    const hpAfterFirstHit = tank.hp
    state.time = h.impactAt + 0.15
    stepCollapseHazards(state, 1 / 30)
    assert.equal(tank.hp, hpAfterFirstHit, 'each collapsing building must strike a pilot at most once')
    assert.ok(Math.hypot(startX - standX, startZ - standZ) < 1e-6)
  }
})

test('Peaceful Flight modes (flight & shared-flight) apply strong non-lethal knockback with ZERO HP damage', () => {
  const b293 = findGrid(g => g.id === 293)
  assert.ok(b293)

  for (const mode of ['flight', 'shared-flight']) {
    const state = createMatch(mode, 0.3)
    const pilot = mode === 'shared-flight' ? join(state, 0, 0, 'Sightseer') : state.players[0]
    Object.assign(pilot, { invuln: 0, hp: pilot.maxHp })
    blastBuildingToCollapse(state, pilot, b293, [0, 1, 2], 0)
    const [h] = activeCollapseHazards(state)
    assert.ok(h)

    // Park sightseeing pilot right inside the impact footprint.
    const px = h.x + h.dirX * (h.halfAlong + 5)
    const pz = h.z + h.dirZ * (h.halfAlong + 5)
    Object.assign(pilot, { x: px, y: h.ground + 1.5, z: pz, vx: 0, vy: 0, vz: 0, hp: 100, invuln: 0 })

    state.time = h.impactAt + 0.02
    stepCollapseHazards(state, 1 / 30)

    assert.equal(pilot.hp, 100, `${mode} must NEVER deal crush damage to sightseeing pilots`)
    assert.equal(pilot.deaths, 0)
    assert.ok(Math.hypot(pilot.vx, pilot.vz) > 10, `${mode} must still apply strong outward knockback`)
    assert.ok(pilot.vy < -6, `${mode} must apply downward knockback impulse`)
  }
})

test('mid-fall tilted sweep strikes airborne pilots hovering directly in the falling skyscraper arc', () => {
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)
  const state = createMatch('pvp', 0.5)
  const attacker = join(state, 0, 0, 'A')
  const flyer = join(state, 1, 0, 'Flyer')
  blastBuildingToCollapse(state, attacker, ifc, [0, 1, 2], 0)
  const [h] = activeCollapseHazards(state)
  assert.ok(h)

  // Compute exact mid-fall position at u = 0.65 along the tilting skyscraper shaft (axial = 28m).
  const u = 0.65
  const tMid = h.sweepAt + u * (h.impactAt - h.sweepAt)
  const theta = h.tip + (1.15 - h.tip) * u * u
  const fallY = h.baseY + (h.ground - h.baseY) * u * u
  const axial = 28
  Object.assign(flyer, {
    x: h.x + h.dirX * (axial * Math.sin(theta)),
    y: fallY + axial * Math.cos(theta) - 1.6,
    z: h.z + h.dirZ * (axial * Math.sin(theta)),
    vx: 0, vy: 0, vz: 0, hp: 420, invuln: 0
  })

  // Step through mid-fall BEFORE ground impactAt -> airborne pilot gets swatted out of the sky!
  state.time = tMid
  stepCollapseHazards(state, 1 / 30)
  assert.ok(flyer.hp < 420, 'mid-fall skyscraper sweep must strike hovering pilot before impactAt')
  assert.ok(flyer.vy < -8, 'mid-fall strike must drive pilot downward')
  assert.equal(h.impacted, false, 'ground impact must not have fired yet')
})

test('ground impact destroys dynamic Central road traffic and harbour boats caught in impact footprint via applyDamage', () => {
  // 1. Building 293 in dense Central crashes onto active moving road traffic!
  const b293 = findGrid(g => g.id === 293)
  assert.ok(b293)
  const state = createMatch('shared-flight', 0.2)
  const p = join(state, 0, 0, 'Observer')
  blastBuildingToCollapse(state, p, b293, [0, 1, 2], 0)
  const [h] = activeCollapseHazards(state)
  assert.ok(h)
  assert.equal(hasDamageInRange(state.damageChunks, DYNAMIC_ID_MIN, DYNAMIC_ID_MAX), false)

  // Advance full sim through impactAt!
  const simSteps = Math.ceil((h.impactAt + 0.1 - state.time) * 30)
  for (let i = 0; i < simSteps; i++) step(state, [], 1 / 30)

  assert.equal(hasDamageInRange(state.damageChunks, DYNAMIC_ID_MIN, DYNAMIC_ID_MAX), true,
    'Central tower impact must destroy dynamic road traffic caught under impact footprint')

  // 2. Waterfront collapse hitting a harbour boat (ICC toppling due south into Victoria Harbour onto Tug Lane 7).
  const icc = findGrid(g => g.landmark?.key === 'icc')
  assert.ok(icc)
  const boatState = createMatch('shared-flight', 0.2)
  const bp = join(boatState, 0, 0, 'HarbourPilot')
  // Destroy the 6 south-side foundation piers [6, 7, 8, 5, 4, 3] so ICC leans due south (+Z) into Victoria Harbour!
  blastBuildingToCollapse(boatState, bp, icc, [6, 7, 8, 5, 4, 3], 0)
  const [ih] = activeCollapseHazards(boatState)
  assert.ok(ih)
  assert.ok(ih.dirZ > 0.99, `ICC south foundation collapse must lean due south, got dirZ=${ih.dirZ}`)
  // Find exact time when Tug Lane 7 passes inside ICC's south harbour impact footprint.
  const bPose = { x: 0, z: 0, dx: 0, dz: 1, speed: 0 }
  let bestT = -1, bestAcross = Infinity
  for (let t = 0; t < lanes[7].period; t += 0.25) {
    lanes[7].sample(t, bPose)
    if (bPose.z <= ih.z) continue
    const across = Math.abs((bPose.x - ih.x) * -ih.dirZ + (bPose.z - ih.z) * ih.dirX)
    const along = (bPose.x - ih.x) * ih.dirX + (bPose.z - ih.z) * ih.dirZ
    if (along > 0 && along <= ih.halfAlong + ih.reach + 1.5 && across < bestAcross) {
      bestAcross = across
      bestT = t
    }
  }
  assert.ok(bestT >= 0 && bestAcross < ih.halfAcross + 4, `Tug 7 must pass inside ICC harbour footprint (t=${bestT}, across=${bestAcross})`)
  ih.impactAt = bestT
  ih.sweepAt = bestT - 2
  ih.endAt = bestT + 1
  boatState.time = bestT + 0.01
  stepCollapseHazards(boatState, 1 / 30)
  assert.ok(
    hasDamageInRange(boatState.damageChunks, BOAT_ID_BASE, BOAT_ID_END) &&
    chunkDamage(boatState.damageChunks, boatChunkId(7)) > 0,
    'waterfront ICC collapse leaning into Victoria Harbour must destroy Tug Lane 7 in footprint'
  )
})

test('hazards auto-expire cleanly, deduplicate, and leave zero leaks on match reset or damageChunks clear', () => {
  const b293 = findGrid(g => g.id === 293)
  assert.ok(b293)

  const state = createMatch('pvp', 0.1)
  const p = join(state, 0, 0, 'Pilot')
  blastBuildingToCollapse(state, p, b293, [0, 1, 2], 0)
  assert.equal(activeCollapseHazards(state).length, 1)

  // Re-registering same building's failures deduplicates cleanly.
  const dupeIds = [b293.base + b293.stride, b293.end - 1]
  assert.equal(registerCollapseHazards(state, dupeIds), 0)
  assert.equal(activeCollapseHazards(state).length, 1)

  // Advance past endAt -> hazard auto-expires and queue empties to 0!
  const endAt = activeCollapseHazards(state)[0].endAt
  state.time = endAt + 0.05
  stepCollapseHazards(state, 1 / 30)
  assert.equal(activeCollapseHazards(state).length, 0)

  // Resetting damageChunks to [] immediately clears pending hazards.
  const state2 = createMatch('pvp', 0.2)
  const p2 = join(state2, 0, 0, 'Pilot2')
  blastBuildingToCollapse(state2, p2, b293, [0, 1, 2], 0)
  assert.equal(activeCollapseHazards(state2).length, 1)
  state2.damageChunks = []
  stepCollapseHazards(state2, 1 / 30)
  assert.equal(activeCollapseHazards(state2).length, 0)

  // Explicit clearCollapseHazards and fresh match isolation.
  const state3 = createMatch('pvp', 0.3)
  const p3 = join(state3, 0, 0, 'Pilot3')
  blastBuildingToCollapse(state3, p3, b293, [0, 1, 2], 0)
  assert.equal(activeCollapseHazards(createMatch('pvp', 0.4)).length, 0)
  clearCollapseHazards(state3)
  assert.equal(activeCollapseHazards(state3).length, 0)
  assert.equal(computeCollapseHazard(null, 0, 1, [], 0), null)
})

test('100-pilot PvP collapse respects invuln, Guardian barrier mitigation, outside clearance, and partial wing peel', () => {
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)
  const state = createMatch('pvp', 0.7, 100)
  const attacker = join(state, 0, 0, 'Demolisher')
  const invulnPilot = join(state, 1, 0, 'FreshSpawn')
  const shieldedGuardian = join(state, 2, 1, 'Shielded')
  const unshieldedGuardian = join(state, 3, 1, 'Unshielded')
  const safePilot = join(state, 4, 0, 'SafeObserver')
  for (let id = 5; id < 30; id++) join(state, id, id % 3, 'Pilot' + id)

  blastBuildingToCollapse(state, attacker, ifc, [0, 1, 2], 0)
  const [h] = activeCollapseHazards(state)
  assert.ok(h)

  const spotX = h.x + h.dirX * (h.halfAlong + 8)
  const spotZ = h.z + h.dirZ * (h.halfAlong + 8)
  Object.assign(invulnPilot, { x: spotX, y: h.ground, z: spotZ, vx: 0, vy: 0, vz: 0, hp: 420, invuln: 1.5 })
  Object.assign(shieldedGuardian, { x: spotX, y: h.ground, z: spotZ, vx: 0, vy: 0, vz: 0, hp: 560, invuln: 0, shield: 3 })
  Object.assign(unshieldedGuardian, { x: spotX, y: h.ground, z: spotZ, vx: 0, vy: 0, vz: 0, hp: 560, invuln: 0, shield: 0 })
  Object.assign(safePilot, { x: h.x - h.dirX * (h.halfAlong + 30), y: h.ground, z: h.z - h.dirZ * (h.halfAlong + 30), vx: 0, vy: 0, vz: 0, hp: 420, invuln: 0 })

  const t0 = performance.now()
  state.time = h.impactAt + 0.02
  stepCollapseHazards(state, 1 / 30)
  const elapsed = performance.now() - t0

  assert.equal(invulnPilot.hp, 420, 'invulnerable fresh spawn takes 0 crush damage')
  assert.ok(shieldedGuardian.hp > unshieldedGuardian.hp, 'active Guardian barrier must mitigate crush damage')
  assert.equal(safePilot.hp, 420, 'pilot clear of impact footprint must take 0 damage')
  assert.equal(safePilot.vx, 0)
  assert.ok(elapsed < 20, `100-seat collapse hazard impact step took ${elapsed.toFixed(2)}ms`)

  // Partial wing collapse on Building 12067 registers a bounded peeling hazard envelope.
  const wing = findGrid(g => g.id === 12067)
  assert.ok(wing)
  const wState = createMatch('pvp', 0.2)
  const wp = join(wState, 0, 0, 'WingBreaker')
  for (const id of [wing.base, wing.base + 1, wing.base + 2 * wing.stride + 2, wing.base + wing.stride + 2]) {
    const c = chunkById(id)
    resolveStructures(wState, [{ p: wp, weapon: 5, hit: { id, x: c.x, y: c.y, z: c.z - c.d / 2 }, from: { x: c.x, y: c.y, z: c.z - 20 }, power: 300, pressure: true }])
  }
  const wHazards = activeCollapseHazards(wState)
  assert.equal(wHazards.length, 1)
  assert.equal(wHazards[0].buildingId, 12067)
  assert.ok(Number.isFinite(wHazards[0].angle) && wHazards[0].impactAt > wHazards[0].sweepAt)
})

test('team modes (relay & deck) never award kill or damage credit for crushing an allied teammate', () => {
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)

  for (const mode of ['relay', 'deck']) {
    const state = createMatch(mode, 0.35)
    const attacker = join(state, 0, 0, 'AllyA')
    const ally = join(state, 1, 0, 'AllyB')
    const enemy = join(state, 5, 0, 'Rival')
    assert.equal(attacker.team, ally.team)
    assert.notEqual(attacker.team, enemy.team)

    blastBuildingToCollapse(state, attacker, ifc, [0, 1, 2], 0)
    const [h] = activeCollapseHazards(state)
    assert.ok(h)

    const spotX = h.x + h.dirX * (h.halfAlong + 8)
    const spotZ = h.z + h.dirZ * (h.halfAlong + 8)
    Object.assign(ally, { x: spotX, y: h.ground, z: spotZ, vx: 0, vy: 0, vz: 0, hp: 150, invuln: 0 })
    Object.assign(enemy, { x: spotX + 1, y: h.ground, z: spotZ, vx: 0, vy: 0, vz: 0, hp: 150, invuln: 0 })

    state.events.length = 0
    state.time = h.impactAt + 0.02
    stepCollapseHazards(state, 1 / 30)

    // Both caught pilots are crushed, but attacker ONLY gets credit for the enemy (not the ally!).
    assert.equal(ally.hp, 0)
    assert.equal(enemy.hp, 0)
    assert.equal(attacker.kills, 1, `${mode} must credit only enemy crush, not teammate`)
    assert.equal(attacker.damage, 150, `${mode} must credit damage only for enemy crush, not teammate`)
    const allyKill = state.events.find(e => e.type === 'kill' && e.target === ally.id)
    const enemyKill = state.events.find(e => e.type === 'kill' && e.target === enemy.id)
    assert.equal(allyKill?.id, ally.id, `${mode} ally crush must be attributed as self/environmental, not teammate kill`)
    assert.equal(enemyKill?.id, attacker.id, `${mode} enemy crush must be attributed to attacker`)
  }
})
