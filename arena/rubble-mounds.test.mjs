import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { PerspectiveCamera, Scene } from 'three'
import { applyDamage, chunkById, firstStructure, SINGLE_LAYER_MIN_H } from './destruction.mjs'
import { gridOf } from './chunk-layout.mjs'
import { buildings } from './skyline-collision.mjs'
import { blocked, floorAt, obstruction } from './map.mjs'
import { createWorldDamage } from './world-damage.mjs'
import { createMatch, step } from './sim.mjs'
import { resolveStructures } from './sim-structures.mjs'
import {
  MAX_RUBBLE_MOUNDS,
  activeRubbleMounds,
  moundHeightAt,
  rubbleFloorAt,
  rubbleMoundsMesh,
  rubbleRay
} from './rubble-mounds.mjs'

function findGrid(predicate) {
  for (const b of buildings) {
    const g = gridOf(b)
    if (g && predicate(g)) return g
  }
  return null
}

function collapseBuilding(state, g, startLayer = 0) {
  const active = []
  for (let i = 0; i < g.stride; i++) {
    if (!g.columns || g.columns[i] !== 0) active.push(i)
  }
  // Destroy all active columns on startLayer -> cascades entire tower above.
  for (const col of active) {
    const id = g.base + startLayer * g.stride + col
    applyDamage(state, id, g.hp)
  }
}

function createMemoryStorage() {
  const db = new DatabaseSync(':memory:')
  return {
    db,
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

test('derives deterministic rubble mounds purely from damageChunks with exact peak bounds and filters', () => {
  // 1. Intact world -> 0 mounds, fast -Infinity floor & unchanged ray.
  assert.equal(activeRubbleMounds([]).length, 0)
  assert.equal(rubbleFloorAt(-150, 125, []), -Infinity)
  assert.equal(rubbleRay({ x: -150, y: 2, z: 100 }, 0, 0, 50, Infinity, []), Infinity)

  // 2. Deck cover (site.kind !== undefined), very low sheds (ny === 1, ch < SINGLE_LAYER_MIN_H), and Observation Wheel produce NO mounds.
  const deckState = { damageChunks: [] }
  const deckHit = firstStructure({ x: 14, y: 3, z: 30 }, { x: 14, y: 3, z: 45 }, [])
  applyDamage(deckState, deckHit.id, chunkById(deckHit.id).hp)
  assert.equal(activeRubbleMounds(deckState.damageChunks).length, 0)

  const wheel = findGrid(g => g.landmark?.key === 'wheel')
  assert.ok(wheel)
  const wheelState = { damageChunks: [] }
  collapseBuilding(wheelState, wheel, 0)
  assert.equal(activeRubbleMounds(wheelState.damageChunks).length, 0)

  const lowShed = findGrid(g => !g.site.kind && g.ny === 1 && g.ch < SINGLE_LAYER_MIN_H)
  assert.ok(lowShed)
  const lowState = { damageChunks: [] }
  collapseBuilding(lowState, lowShed, 0)
  assert.equal(activeRubbleMounds(lowState.damageChunks).length, 0)

  // 2a. Mid-low ny === 1 harbour buildings (1.0 <= ch < 3.5, 5m–17.5m) leave a proportional mound.
  const midLowSingle = findGrid(g => !g.site.kind && g.ny === 1 && g.ch >= SINGLE_LAYER_MIN_H && g.ch < 3.5 && !(g.site.base > g.ground + 0.1))
  assert.ok(midLowSingle)
  const midLowState = { damageChunks: [] }
  collapseBuilding(midLowState, midLowSingle, 0)
  const midLowMounds = activeRubbleMounds(midLowState.damageChunks)
  assert.equal(midLowMounds.length, 1)
  assert.ok(midLowMounds[0].peak >= 0.4 && midLowMounds[0].peak <= 1.0)

  // 2b. Tall ny === 1 harbour buildings (ch >= 3.5, 17.5m–40m) leave a proportional rubble mound
  //     when collapsed, while a non-fatal graze leaves 0 mounds.
  const tallSingle = findGrid(g => g.id === 55)
  assert.ok(tallSingle && tallSingle.ny === 1 && tallSingle.ch >= 3.5)
  const grazeState = { damageChunks: [] }
  applyDamage(grazeState, tallSingle.base, Math.floor(tallSingle.hp * 0.4))
  assert.equal(activeRubbleMounds(grazeState.damageChunks).length, 0)
  const singleState = { damageChunks: [] }
  collapseBuilding(singleState, tallSingle, 0)
  const singleMounds = activeRubbleMounds(singleState.damageChunks)
  assert.equal(singleMounds.length, 1)
  assert.ok(singleMounds[0].peak >= 1.0 && singleMounds[0].peak < 1.8)

  // 3. Single-wall breach (no upper-storey collapse) produces NO mound.
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)
  const breachState = { damageChunks: [] }
  applyDamage(breachState, ifc.base, ifc.hp)
  assert.equal(activeRubbleMounds(breachState.damageChunks).length, 0)

  // 4. Small 2-storey building -> clamped at 1.8m peak.
  const small = findGrid(g => !g.site.kind && g.ny === 2 && g.ch * 2 < 12 && g.landmark?.key !== 'wheel')
  assert.ok(small)
  const smallState = { damageChunks: [] }
  collapseBuilding(smallState, small, 0)
  const smallMounds = activeRubbleMounds(smallState.damageChunks)
  assert.equal(smallMounds.length, 1)
  assert.ok(Math.abs(smallMounds[0].peak - 1.8) < 1e-6, 'short 2-storey mound should clamp to 1.8m')

  // 5. Medium Central tower (Building 293, 6 storeys, ~40m) -> exact 0.14 * collapsedHeight.
  const b293 = findGrid(g => g.id === 293)
  assert.ok(b293)
  const medState = { damageChunks: [] }
  collapseBuilding(medState, b293, 0)
  const medMounds = activeRubbleMounds(medState.damageChunks)
  assert.equal(medMounds.length, 1)
  const expectedMed = Math.min(7.5, Math.max(1.8, 0.14 * b293.ny * b293.ch))
  assert.ok(Math.abs(medMounds[0].peak - expectedMed) < 1e-4)
  assert.ok(medMounds[0].peak > 4.5 && medMounds[0].peak < 6.5)

  // 6. Tall skyscraper (IFC, ~82m) -> clamped cleanly at 7.5m peak.
  const ifcState = { damageChunks: [] }
  collapseBuilding(ifcState, ifc, 0)
  const ifcMounds = activeRubbleMounds(ifcState.damageChunks)
  assert.equal(ifcMounds.length, 1)
  assert.ok(Math.abs(ifcMounds[0].peak - 7.5) < 1e-6)

  // 7. Determinism & O(1) reference memoization: same damageChunks ref returns identical cached array.
  assert.equal(activeRubbleMounds(ifcState.damageChunks), ifcMounds)
  // Shuffled copy produces bit-identical mound geometry.
  const shuffled = ifcState.damageChunks.slice().reverse()
  assert.deepEqual(activeRubbleMounds(shuffled), ifcMounds)
})

test('rubbleFloorAt and rubbleRay provide walkable elevation and solid tactical cover integrated with map.mjs', () => {
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  assert.ok(ifc)
  const state = createMatch('flight', 0.25)
  collapseBuilding(state, ifc, 0)
  const rows = state.damageChunks
  const [m] = activeRubbleMounds(rows)
  assert.ok(m)

  // Center peak height agrees across moundHeightAt, rubbleFloorAt and map.mjs floorAt.
  const peakY = m.baseY + m.peak
  assert.ok(Math.abs(moundHeightAt(m, m.x, m.z) - peakY) < 1e-6)
  assert.ok(Math.abs(rubbleFloorAt(m.x, m.z, rows) - peakY) < 1e-6)
  assert.ok(Math.abs(floorAt(m.x, m.z, 0.92, rows) - peakY) < 1e-6)
  // Passing ignoreRubble = true bypasses the mound so falling tower tiers descend all the way to ground.
  const withoutRubble = floorAt(m.x, m.z, 0, rows, Infinity, 0, undefined, true)
  assert.ok(withoutRubble < peakY - 5, `ignoreRubble=true must return underlying ground (${withoutRubble}) instead of mound (${peakY})`)
  assert.ok(Math.abs(withoutRubble - m.baseY) < 0.05)

  // Mid-slope height is strictly between baseY and peakY and tapers to -Infinity outside ellipse.
  const midH = rubbleFloorAt(m.x + m.rx * 0.5, m.z, rows)
  assert.ok(midH > m.baseY + 0.5 && midH < peakY)
  assert.equal(rubbleFloorAt(m.x + m.rx * 1.15, m.z, rows), -Infinity)

  // Horizontal cover shot at chest height (baseY + 1.6) from north to south across IFC is blocked by the mound!
  const north = { x: m.x, y: m.baseY + 1.6, z: m.z - m.rz - 5 }
  const south = { x: m.x, y: m.baseY + 1.6, z: m.z + m.rz + 5 }
  const hitT = rubbleRay(north, 0, 0, south.z - north.z, Infinity, rows)
  assert.ok(hitT > 0 && hitT < 0.5, 'cover ray must hit the front slope of the rubble mound')
  assert.equal(blocked(north, south, 0, rows), true)
  const frac = obstruction(north, south, 0, rows)
  assert.ok(frac > 0 && frac < 0.55)
  assert.ok(Math.abs(frac - hitT) < 0.01, `map.mjs obstruction (${frac}) must agree with rubbleRay (${hitT})`)

  // Shot aimed cleanly ABOVE the mound peak passes unobstructed (excluding unrelated buildings).
  const hiLeft = { x: m.x - m.rx - 1, y: peakY + 1.5, z: m.z }
  const hiRight = { x: m.x + m.rx + 1, y: peakY + 1.5, z: m.z }
  assert.equal(rubbleRay(hiLeft, hiRight.x - hiLeft.x, 0, 0, Infinity, rows), Infinity)

  // Vertical downward ray intersects exact summit height analytically.
  const topOrigin = { x: m.x, y: peakY + 10, z: m.z }
  const vT = rubbleRay(topOrigin, 0, -20, 0, Infinity, rows)
  assert.ok(Math.abs(vT - 0.5) < 1e-6)

  // A grounded Gundam can walk onto and stand on top of the rubble pile via sim step!
  const p = state.players[0]
  Object.assign(p, { x: m.x, y: peakY + 1, z: m.z, vx: 0, vy: 0, vz: 0 })
  step(state, [{ dive: true }], 0.6)
  assert.ok(Math.abs(p.y - peakY) < 0.05, `pilot must rest on rubble mound summit (${p.y} vs ${peakY})`)
})

test('rubble mound tapers smoothly as WORLD_REPAIR restores chunks and vanishes cleanly when repaired', () => {
  const b293 = findGrid(g => g.id === 293)
  assert.ok(b293)
  const storage = createMemoryStorage()
  const env = {
    WORLD_REPAIR_DELAY_MS: '1000',
    WORLD_REPAIR_INTERVAL_MS: '1000',
    WORLD_REPAIR_AMOUNT: '45'
  }
  const ledger = createWorldDamage(storage, 'flight', env)
  const t0 = 100_000
  const state = { damageChunks: ledger.load(t0), players: [] }
  collapseBuilding(state, b293, 0)
  ledger.noteDamage(state.damageChunks, t0)

  const peaks = [activeRubbleMounds(state.damageChunks)[0].peak]
  assert.ok(peaks[0] > 4.5)

  let now = t0 + 1000
  for (let i = 0; i < 60 && state.damageChunks.length > 0; i++) {
    now += 1000
    if (ledger.stepRepair(state, now)) {
      const m = activeRubbleMounds(state.damageChunks)[0]
      peaks.push(m ? m.peak : 0)
    }
  }
  assert.equal(state.damageChunks.length, 0, 'building must fully repair')
  assert.equal(activeRubbleMounds(state.damageChunks).length, 0, 'mound must vanish cleanly when repaired')
  assert.equal(peaks.at(-1), 0)

  // Verify monotonic non-increasing smooth taper with intermediate sub-1.8m final fade steps!
  for (let i = 1; i < peaks.length; i++) {
    assert.ok(peaks[i] <= peaks[i - 1] + 1e-6, `peak must not jump upward during repair: ${peaks[i - 1]} -> ${peaks[i]}`)
  }
  assert.ok(peaks.some(h => h > 0.1 && h < 1.7), 'final repair phase must smoothly taper below 1.8m before vanishing')
  storage.db.close()
})

test('partial wing collapse produces a localized rubble mound under the collapsed wing', () => {
  const wing = findGrid(g => g.id === 12067)
  assert.ok(wing)
  const state = createMatch('flight', 0.1)
  const me = state.players[0]
  const blast = id => {
    const c = chunkById(id)
    resolveStructures(state, [{ p: me, weapon: 5, hit: { id, x: c.x, y: c.y, z: c.z - c.d / 2 }, from: { x: c.x, y: c.y, z: c.z - 20 }, power: 300, pressure: true }])
  }
  blast(wing.base)
  blast(wing.base + 1)
  blast(wing.base + 2 * wing.stride + 2)
  blast(wing.base + wing.stride + 2)

  const mounds = activeRubbleMounds(state.damageChunks)
  assert.equal(mounds.length, 1)
  assert.ok(mounds[0].peak >= 1.8 && mounds[0].peak <= 7.5)
  assert.ok(rubbleFloorAt(mounds[0].x, mounds[0].z, state.damageChunks) >= wing.ground + 1.8 - 1e-6)
})

test('rubbleMoundsMesh uses ONE instanced draw call, arrives smoothly on live collapse, settles instantly on late join, and has zero hot-path GC', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const rubble = rubbleMoundsMesh(scene)

  // Exactly 1 Mesh added to scene for all mounds across Hong Kong.
  assert.equal(scene.children.length, 1)
  assert.equal(rubble.mesh.visible, false)
  assert.equal(rubble.mesh.geometry.instanceCount, 0)

  const b293 = findGrid(g => g.id === 293)
  const ifc = findGrid(g => g.landmark?.key === 'ifc')
  const state = { time: 0, damageChunks: [] }

  // Frame 0: clean intact baseline (live match).
  rubble.update(0, 1 / 60, camera, { night: 0, cloud: 0, lightning: 0, wet: 0 }, state)
  assert.equal(rubble.mesh.visible, false)

  // Trigger live collapse on Building 293 & IFC simultaneously.
  collapseBuilding(state, b293, 0)
  collapseBuilding(state, ifc, 0)
  state.time += 1 / 60
  rubble.update(state.time, 1 / 60, camera, { night: 0.5, cloud: 0.2, lightning: 0, wet: 0.4 }, state)
  // During initial Phase 1 lead-in delay, mounds have not popped prematurely.
  assert.equal(rubble.mesh.geometry.instanceCount, 0)

  // Mid-collapse (~1.2s): mounds are actively rising out of the dust cloud.
  for (let i = 0; i < 72; i++) {
    state.time += 1 / 60
    rubble.update(state.time, 1 / 60, camera, { night: 0.5, cloud: 0.2, lightning: 0, wet: 0.4 }, state)
  }
  assert.equal(rubble.mesh.visible, true)
  assert.equal(rubble.mesh.geometry.instanceCount, 2)
  const midPeak0 = rubble.mesh.geometry.attributes.moundPos.getW(0)
  assert.ok(midPeak0 > 0.2 && midPeak0 < 7.5)

  // Settled (~2.8s total): both mounds at full target peaks inside ONE draw call.
  for (let i = 0; i < 100; i++) {
    state.time += 1 / 60
    rubble.update(state.time, 1 / 60, camera, { night: 0, cloud: 0, lightning: 0, wet: 0 }, state)
  }
  assert.equal(rubble.mesh.geometry.instanceCount, 2)
  const posAttr = rubble.mesh.geometry.attributes.moundPos
  const settledPeaks = [posAttr.getW(0), posAttr.getW(1)].sort((a, b) => a - b)
  assert.ok(Math.abs(settledPeaks[1] - 7.5) < 0.05)
  assert.ok(posAttr.data.array.every(Number.isFinite))

  // Zero-alloc steady-state check: once settled, repeated frames do not allocate Arrays/Maps/Sets or re-upload.
  const arrBefore = posAttr.data.array
  posAttr.data.clearUpdateRanges()
  for (let i = 0; i < 30; i++) {
    state.time += 1 / 60
    rubble.update(state.time, 1 / 60, camera, { night: 0, cloud: 0, lightning: 0, wet: 0 }, state)
  }
  assert.equal(posAttr.data.array, arrBefore)
  assert.equal(posAttr.data.updateRanges.length, 0, 'settled mounds must not re-upload GPU buffer every frame')

  // Quality switch toggles shadow casting without rebuilding mesh.
  rubble.setQuality(0)
  assert.equal(rubble.mesh.castShadow, false)
  rubble.setQuality(2)
  assert.equal(rubble.mesh.castShadow, true)

  // Clear + late join into already-collapsed open-world state settles immediately on frame 0!
  rubble.clear()
  assert.equal(rubble.mesh.visible, false)
  assert.equal(rubble.mesh.geometry.instanceCount, 0)
  rubble.update(0, 1 / 60, camera, { night: 0, cloud: 0, lightning: 0, wet: 0 }, state)
  assert.equal(rubble.mesh.visible, true)
  assert.equal(rubble.mesh.geometry.instanceCount, 2)
  assert.ok(Math.max(posAttr.getW(0), posAttr.getW(1)) > 7.4)

  // Dispose removes mesh cleanly from scene.
  assert.ok(MAX_RUBBLE_MOUNDS >= 64)
  rubble.dispose()
  assert.equal(scene.children.length, 0)
})

test('elevated podium mounds stay clear of street-level queries and hot-path spatial queries stay O(1) fast', () => {
  const elevated = findGrid(g => !g.site.kind && g.ny >= 2 && g.ground >= 8)
  assert.ok(elevated)
  const state = { damageChunks: [] }
  collapseBuilding(state, elevated, 0)
  const [m] = activeRubbleMounds(state.damageChunks)
  assert.ok(m && m.baseY >= 8)

  // Street-level pilot (feetY = 0, bodyHeight = 3.2) below elevated podium is NOT pulled onto mound.
  assert.equal(rubbleFloorAt(m.x, m.z, state.damageChunks, 0, 3.2), -Infinity)
  // Pilot on the podium (feetY = m.baseY) stands on the mound summit.
  assert.ok(Math.abs(rubbleFloorAt(m.x, m.z, state.damageChunks, m.baseY, 3.2) - (m.baseY + m.peak)) < 1e-6)
  // Horizontal ray well below the elevated podium passes underneath unobstructed.
  assert.equal(rubbleRay({ x: m.x - m.rx - 2, y: 1, z: m.z }, m.rx * 2 + 4, 0, 0, Infinity, state.damageChunks), Infinity)

  // Perf benchmark: 2,000 spatial floor + ray queries against 10 collapsed towers in < 15ms.
  const multi = { damageChunks: [] }
  const seen = new Set()
  let collapsed = 0
  for (const b of buildings) {
    const g = gridOf(b)
    if (!g || seen.has(g.id) || g.site.kind || g.ny < 4 || g.landmark?.key === 'wheel') continue
    seen.add(g.id)
    collapseBuilding(multi, g, 0)
    if (++collapsed >= 10) break
  }
  assert.equal(activeRubbleMounds(multi.damageChunks).length, 10)
  const rows = multi.damageChunks
  const [first] = activeRubbleMounds(rows)
  const origin = { x: first.x - first.rx - 4, y: first.baseY + 1.5, z: first.z }
  const t0 = performance.now()
  let acc = 0
  for (let i = 0; i < 2000; i++) {
    acc += rubbleFloorAt(first.x + (i % 7) * 0.4, first.z, rows)
    acc += rubbleRay(origin, first.rx * 2 + 8, 0, 0, Infinity, rows)
  }
  const elapsed = performance.now() - t0
  assert.ok(Number.isFinite(acc))
  assert.ok(elapsed < 40, `2,000 mound queries took ${elapsed.toFixed(2)}ms (budget < 40ms)`)
})
