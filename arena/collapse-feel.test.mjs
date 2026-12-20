import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { createCollapseShake, collapseImpulseStrength } from './collapse-feel.mjs'
import { chase } from './chase.mjs'
import { demolitionEffects } from './demolition-effects.mjs'
import { buildings } from './skyline-collision.mjs'
import { gridOf } from './chunk-layout.mjs'
import { chunkById } from './destruction.mjs'
import { resolveStructures } from './sim-structures.mjs'
import { createMatch } from './sim.mjs'

test('IFC slamming down at 60u shakes strongly over ~0.6-1.1s while a shed at 180u barely registers', () => {
  const origin = { x: 0, y: 12, z: 0 }
  const ifcImpact = { kind: 'impact', x: 60, y: 0, z: 0, mass: 18320, speed: 34 }
  const ifcTier = { kind: 'impact', x: 60, y: 0, z: 0, mass: 2040, speed: 28 }
  const shedFar = { kind: 'impact', x: 180, y: 0, z: 0, mass: 20, speed: 8 }

  const ifcStrength = collapseImpulseStrength(ifcImpact, origin)
  const tierStrength = collapseImpulseStrength(ifcTier, origin)
  const shedStrength = collapseImpulseStrength(shedFar, origin)

  assert.ok(ifcStrength > 0.7, `expected strong IFC trauma, got ${ifcStrength}`)
  assert.ok(tierStrength > 0.4, `expected strong single IFC tier trauma, got ${tierStrength}`)
  assert.ok(shedStrength >= 0 && shedStrength < 0.01, `expected tiny distant shed trauma, got ${shedStrength}`)
  assert.ok(ifcStrength > shedStrength * 100)

  const big = createCollapseShake()
  big.addImpulse(ifcImpact, origin)
  let peakTrauma = 0, peakRoll = 0, peakPitch = 0, peakYaw = 0, peakJolt = 0
  let intensityAt06 = 0, intensityAt11 = 0
  for (let i = 1; i <= 120; i++) {
    const out = big.step(1 / 60)
    peakTrauma = Math.max(peakTrauma, out.trauma)
    peakRoll = Math.max(peakRoll, Math.abs(out.roll))
    peakPitch = Math.max(peakPitch, Math.abs(out.pitch))
    peakYaw = Math.max(peakYaw, Math.abs(out.yaw))
    peakJolt = Math.max(peakJolt, Math.abs(out.joltY))
    if (i === 36) intensityAt06 = out.intensity // 0.6s
    if (i === 66) intensityAt11 = out.intensity // 1.1s
  }
  assert.ok(peakTrauma > 0.75)
  assert.ok(peakRoll > 0.02 && peakPitch > 0.012 && peakYaw > 0.008)
  assert.ok(peakJolt > 0.18 && peakJolt <= 0.45)
  // Decays meaningfully over ~0.6-1.1s without vanishing instantly or lingering forever.
  const peakIntensity = peakTrauma * peakTrauma
  assert.ok(intensityAt06 > peakIntensity * 0.04 && intensityAt06 < peakIntensity * 0.35, `0.6s intensity ${intensityAt06}`)
  assert.ok(intensityAt11 < peakIntensity * 0.06, `1.1s intensity ${intensityAt11}`)

  const small = createCollapseShake()
  small.addImpulse(shedFar, origin)
  let shedPeakRoll = 0, shedPeakJolt = 0
  for (let i = 0; i < 60; i++) {
    const out = small.step(1 / 60)
    shedPeakRoll = Math.max(shedPeakRoll, Math.abs(out.roll))
    shedPeakJolt = Math.max(shedPeakJolt, Math.abs(out.joltY))
  }
  assert.ok(shedPeakRoll < 1e-4, `shed roll ${shedPeakRoll}`)
  assert.ok(shedPeakJolt < 0.005, `shed jolt ${shedPeakJolt}`)
  assert.ok(peakRoll > shedPeakRoll * 500)
})

test('collapse phases scale monotonically: strain < yield < impact and impact responds to speed', () => {
  const origin = { x: 0, y: 10, z: 0 }
  const strain = collapseImpulseStrength({ kind: 'strain', x: 35, y: 10, z: 0, mass: 5000, speed: 0 }, origin)
  const yld = collapseImpulseStrength({ kind: 'yield', x: 35, y: 10, z: 0, mass: 5000, speed: 8 }, origin)
  const slowImpact = collapseImpulseStrength({ kind: 'impact', x: 35, y: 0, z: 0, mass: 5000, speed: 8 }, origin)
  const fastImpact = collapseImpulseStrength({ kind: 'impact', x: 35, y: 0, z: 0, mass: 5000, speed: 34 }, origin)

  assert.ok(strain > 0 && yld > strain * 1.5)
  assert.ok(slowImpact > yld)
  assert.ok(fastImpact > slowImpact * 1.4)
})

test('trauma envelope, rumble wave and vertical jolt spring converge identically across 30, 60 and 120 Hz', () => {
  const origin = { x: 0, y: 8, z: 0 }
  const hit = { kind: 'impact', x: 45, y: 0, z: 0, mass: 12000, speed: 30 }

  function sampleAt(hz) {
    const shake = createCollapseShake()
    shake.addImpulse(hit, origin)
    const marks = []
    const stride = hz / 10 // sample every 0.1s
    for (let i = 1; i <= hz * 1.2; i++) {
      const out = shake.step(1 / hz)
      if (i % stride === 0) {
        marks.push({
          trauma: out.trauma,
          intensity: out.intensity,
          roll: out.roll,
          pitch: out.pitch,
          yaw: out.yaw,
          joltY: out.joltY
        })
      }
    }
    return marks
  }

  const m30 = sampleAt(30)
  const m60 = sampleAt(60)
  const m120 = sampleAt(120)
  assert.equal(m30.length, 12)
  assert.equal(m60.length, 12)
  assert.equal(m120.length, 12)

  for (let i = 0; i < m60.length; i++) {
    for (const key of ['trauma', 'intensity', 'roll', 'pitch', 'yaw', 'joltY']) {
      assert.ok(Math.abs(m30[i][key] - m60[i][key]) < 1e-6, `30 vs 60 Hz mismatch at mark ${i} ${key}: ${m30[i][key]} vs ${m60[i][key]}`)
      assert.ok(Math.abs(m120[i][key] - m60[i][key]) < 1e-6, `120 vs 60 Hz mismatch at mark ${i} ${key}: ${m120[i][key]} vs ${m60[i][key]}`)
    }
  }
})

test('reduced motion strictly clears trauma and zeroes all camera offsets in both 3P and 1P', () => {
  const origin = { x: 0, y: 10, z: 0 }
  const hit = { kind: 'impact', x: 25, y: 0, z: 0, mass: 18320, speed: 36 }
  const shake = createCollapseShake()
  const ref = shake.state

  // Zero-allocation reused output check.
  assert.equal(shake.step(1 / 60, false), ref)
  assert.equal(shake.addImpulse(hit, origin, true), 0)
  const blocked = shake.step(1 / 60, false)
  assert.equal(blocked, ref)
  assert.deepEqual(blocked, { trauma: 0, intensity: 0, pitch: 0, yaw: 0, roll: 0, joltY: 0, active: false })

  // Active trauma clears immediately when reduced turns on, and stays cleared if turned off again.
  shake.addImpulse(hit, origin, false)
  const active = shake.step(1 / 60, false)
  assert.ok(active.active && active.trauma > 0 && active.joltY !== 0)
  const cleared = shake.step(1 / 60, true)
  assert.equal(cleared, ref)
  assert.deepEqual(cleared, { trauma: 0, intensity: 0, pitch: 0, yaw: 0, roll: 0, joltY: 0, active: false })
  const resumed = shake.step(1 / 60, false)
  assert.deepEqual(resumed, { trauma: 0, intensity: 0, pitch: 0, yaw: 0, roll: 0, joltY: 0, active: false })

  // Chase camera integration in 3P and 1P cockpit views.
  for (const cockpit of [false, true]) {
    const camBase = new PerspectiveCamera(54, 1.6, 0.14, 3500)
    const camQuake = new PerspectiveCamera(54, 1.6, 0.14, 3500)
    const camReduced = new PerspectiveCamera(54, 1.6, 0.14, 3500)
    const fBase = chase(camBase)
    const fQuake = chase(camQuake)
    const fReduced = chase(camReduced)
    if (cockpit) {
      fBase.toggle()
      fQuake.toggle()
      fReduced.toggle()
    }
    const me = { id: 0, team: 0, hp: 100, x: 0, y: 20, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, dashing: false, target: -1, weapon: 2 }
    const state = { players: [me], damageChunks: [] }
    const input = { yaw: 0, pitch: 0, lock: false }

    fBase.update(me, input, 1 / 60, [], 1, state, false)
    fQuake.update(me, input, 1 / 60, [], 1, state, false)
    fReduced.update(me, input, 1 / 60, [], 1, state, true)

    fQuake.ingestCollapse([hit], camQuake.position, false)
    fReduced.ingestCollapse([hit], camReduced.position, true)

    fBase.update(me, input, 1 / 60, [], 1 + 1 / 60, state, false)
    fQuake.update(me, input, 1 / 60, [], 1 + 1 / 60, state, false)
    fReduced.update(me, input, 1 / 60, [], 1 + 1 / 60, state, true)

    const dirBase = camBase.getWorldDirection(new Vector3())
    const dirQuake = camQuake.getWorldDirection(new Vector3())
    const dirReduced = camReduced.getWorldDirection(new Vector3())

    assert.ok(dirBase.angleTo(dirQuake) > 1e-4 || Math.abs(camQuake.position.y - camBase.position.y) > 1e-3,
      `expected camera shake in ${cockpit ? '1P' : '3P'}`)
    assert.ok(dirBase.angleTo(dirReduced) < 1e-9, `reduced motion must keep zero angular offset in ${cockpit ? '1P' : '3P'}`)
    assert.ok(Math.abs(camReduced.position.y - camBase.position.y) < 1e-9, `reduced motion must keep zero vertical jolt in ${cockpit ? '1P' : '3P'}`)
  }
})

test('concurrent multi-tower bursts and invalid impulses stay finite, bounded and settle cleanly', () => {
  const origin = { x: 0, y: 10, z: 0 }
  const shake = createCollapseShake()
  const bad = [
    null,
    { kind: 'unknown', x: 0, y: 0, z: 0, mass: 5000, speed: 10 },
    { kind: 'impact', x: NaN, y: 0, z: 0, mass: 5000, speed: 20 },
    { kind: 'impact', x: 10, y: 0, z: 0, mass: -50, speed: 20 },
    { kind: 'impact', x: 10, y: 0, z: 0, mass: Infinity, speed: 20 }
  ]
  assert.equal(shake.ingest(bad, origin), 0)
  assert.equal(shake.step(1 / 60).active, false)

  // 4 simultaneous skyscrapers slamming down nearby.
  const burst = [
    { kind: 'impact', x: 15, y: 0, z: 10, mass: 28000, speed: 45 },
    { kind: 'impact', x: -20, y: 0, z: 15, mass: 21000, speed: 40 },
    { kind: 'impact', x: 12, y: 0, z: -18, mass: 18320, speed: 38 },
    { kind: 'impact', x: -16, y: 0, z: -14, mass: 14160, speed: 35 }
  ]
  shake.ingest(burst, origin)
  for (let i = 0; i < 420; i++) {
    const out = shake.step(1 / 60)
    assert.ok(Number.isFinite(out.trauma) && out.trauma >= 0 && out.trauma <= 1)
    assert.ok(Number.isFinite(out.roll) && Math.abs(out.roll) <= 0.053)
    assert.ok(Number.isFinite(out.pitch) && Math.abs(out.pitch) <= 0.037)
    assert.ok(Number.isFinite(out.yaw) && Math.abs(out.yaw) <= 0.025)
    assert.ok(Number.isFinite(out.joltY) && Math.abs(out.joltY) <= 0.451)
  }
  assert.equal(shake.state.active, false)
  assert.equal(shake.state.trauma, 0)
  assert.equal(shake.state.joltY, 0)
})

test('demolitionEffects emits zero-alloc reused impulses for Phase 0 strain, Phase 1 yield, and Phase 3 tower landing', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const fx = demolitionEffects(scene)
  const impulseArrayRef = fx.impulses
  const state = createMatch('flight', 0.34)
  const me = state.players[0]
  const ifc = buildings.map(b => gridOf(b)).find(g => g?.landmark?.key === 'ifc')
  assert.ok(ifc)

  camera.position.set(-154, 14, 98)
  let t = 0
  const tick = (events = [], frames = 1, reduced = false) => {
    const collected = []
    for (let i = 0; i < frames; i++) {
      t += 1 / 60
      fx.update(state, i ? [] : events, me, 1 / 60, t, camera, false, undefined, reduced)
      assert.equal(fx.impulses, impulseArrayRef, 'impulses array must be reused without reallocation')
      for (const imp of fx.impulses) collected.push({ ...imp })
    }
    return collected
  }
  const blast = col => {
    const id = ifc.base + col
    const c = chunkById(id)
    state.events = []
    resolveStructures(state, [{ p: me, weapon: 5, hit: { id, x: c.x, y: c.y, z: c.z - c.d / 2 }, from: { x: c.x, y: c.y, z: c.z - 20 }, power: 400, pressure: true }])
    return tick(state.events, 1)
  }

  tick([], 1)
  blast(0)
  // 2 of 4 columns lost -> Phase 0 strain warning impulse.
  const strainImpulses = blast(1)
  assert.ok(strainImpulses.some(imp => imp.kind === 'strain' && imp.mass > 5000), 'Phase 0 must emit strain impulse')
  // Next quiet frame clears impulses cleanly.
  assert.equal(tick([], 1).length, 0)
  assert.equal(fx.impulses.length, 0)

  // 3rd column lost -> Phase 1 yield impulse as IFC begins toppling.
  const yieldImpulses = blast(2)
  assert.ok(yieldImpulses.some(imp => imp.kind === 'yield' && imp.mass > 5000 && imp.speed > 1), 'Phase 1 must emit yield impulse')

  // Advance through Phase 2 fall into Phase 3 ground impacts.
  const impactImpulses = tick([], 260).filter(imp => imp.kind === 'impact')
  assert.ok(impactImpulses.length >= 2, `expected multiple tower tier impacts, got ${impactImpulses.length}`)
  for (const imp of impactImpulses) {
    assert.ok(imp.mass > 500, `real IFC tier mass expected, got ${imp.mass}`)
    assert.ok(imp.speed > 2, `real impact speed expected, got ${imp.speed}`)
    assert.ok(Number.isFinite(imp.x + imp.y + imp.z))
  }

  // Feed real emitted impulses into collapseShake and confirm strong physical trauma.
  const shake = createCollapseShake()
  shake.ingest(impactImpulses, camera.position)
  const out = shake.step(1 / 60)
  assert.ok(out.active && out.trauma > 0.3 && Math.abs(out.joltY) > 0.05)

  fx.clear()
  assert.equal(fx.impulses.length, 0)
  fx.dispose()
})

test('demolitionEffects emits impulses for non-building fractures and tree snaps', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  camera.position.set(0, 10, 0)
  const fx = demolitionEffects(scene)
  const state = createMatch('flight', 0.34)
  const me = state.players[0]

  // Tree snap fracture emits lightweight strain impulse without masonry debris
  fx.update(state, [{ type: 'fracture', id: 0, target: 999999, weapon: 1, x: 10, y: 2, z: 0, amount: 0, blocked: 0, kind: 'tree' }], me, 1 / 60, 1, camera, false, undefined, false)
  assert.ok(fx.impulses.some(imp => imp.kind === 'strain' && imp.mass > 0), 'tree snap should emit strain impulse')

  // Dynamic vehicle / boat fracture emits impact impulse
  const boatChunk = 210000
  const boat = chunkById(boatChunk)
  if (boat) {
    camera.position.set(boat.x, boat.y + 10, boat.z + 12)
    fx.update(state, [{ type: 'fracture', id: 0, target: boatChunk, weapon: 5, x: boat.x, y: boat.y, z: boat.z, amount: 200, blocked: 0 }], me, 1 / 60, 2, camera, false, undefined, false)
    assert.ok(fx.impulses.some(imp => imp.kind === 'impact' && imp.mass > 100), 'boat fracture should emit impact impulse')
  }

  fx.clear()
  fx.dispose()
})
