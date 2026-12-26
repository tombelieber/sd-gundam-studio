import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import * as T from 'three'
import {
  clampHingeQuaternion,
  clampRigJointsR1R6,
  createHitStopController,
  createQuinticInertializer,
  createSecondarySpringPool,
  DEG2RAD,
  detectWallSkid,
  HITSTOP_3F_SEC,
  HITSTOP_5F_SEC,
  INERTIA_DEFAULT_SEC,
  R1_R6_LIMITS,
  solveTwoBoneIK,
} from './motion-ik.mjs'
import {
  createWasmAuthoritativeRoom,
  PART_BACKPACK_WING,
  PART_BREAK_LOCKOUT_TICKS,
  PART_COUNT,
  PART_HEAD,
  PART_LEFT_SHIELD_ARM,
  PART_MAX_HP,
  PART_RIGHT_WEAPON_ARM,
  PART_TORSO,
} from './sim-wasm-host.mjs'
import { createCartridgePlayer } from './cartridge-player.mjs'
import { drawLimbStatusIndicator } from './hud-tactical.mjs'
import { impacts } from './fx-impacts.mjs'
import { solveAimIK } from './aim-joints.mjs'
import { suit } from './model.mjs'

function makeWave0CartridgeAsset(spec) {
  const names = [
    ['Unit', -1],
    ['Torso', 0],
    ['Head', 1],
    ['Eye1P', 2],
    ['ShoulderL', 1],
    ['ArmL', 4],
    ['ElbowL', 5],
    ['HandL', 6],
    ['ShoulderR', 1],
    ['ArmR', 8],
    ['ElbowR', 9],
    ['HandR', 10],
    ['HipL', 0],
    ['KneeL', 12],
    ['FootL', 13],
    ['HipR', 0],
    ['KneeR', 15],
    ['FootR', 16],
    ['SkirtFrontL', 0],
    ['SkirtFrontR', 0],
    ['SkirtRearL', 0],
    ['SkirtRearR', 0],
    ['WingL', 1],
    ['WingR', 1],
  ]
  const rest = names.map((_, i) => ({
    p: new T.Vector3(0, i * 0.1, 0),
    q: new T.Quaternion(),
    s: new T.Vector3(1, 1, 1),
  }))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0.5, 0, 0, 0, 6.44, 0], 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  geo.setAttribute('color', new T.Float32BufferAttribute([0.2, 0.5, 0.9, 1, 1, 1, 0.9, 0.1, 0.2], 3))
  geo.setAttribute('finish', new T.Float32BufferAttribute([0.2, 0.4, 0, 0.2, 0.4, 0, 0.2, 0.4, 0], 3))
  geo.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  geo.setIndex([0, 1, 2])
  return {
    slug: spec.slug,
    spec,
    links: names,
    top: 6.44,
    bottom: 0,
    hasFinish: false,
    lod: [geo, geo, geo, geo],
    poses: { rest, bind: rest, fly: rest },
    motion: {},
  }
}

function makeHudRecorder(width = 1920, height = 1080) {
  const texts = []
  const rects = []
  const roundRects = []
  let shadowBlurTouched = false
  const ctx = {
    canvas: { width, height },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    get shadowBlur() { return 0 },
    set shadowBlur(v) { if (v > 0) shadowBlurTouched = true },
    save() {},
    restore() {},
    translate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    roundRect(x, y, w, h, r) { roundRects.push({ x, y, w, h, r }) },
    fill() {},
    stroke() {},
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, fillStyle: ctx.fillStyle }) },
    measureText(s) { return { width: String(s).length * 6.5 } },
    fillText(s, x, y) { texts.push({ text: String(s), x, y, fillStyle: ctx.fillStyle }) },
    createLinearGradient() { return { addColorStop() {} } },
  }
  return { ctx, texts, rects, roundRects, get shadowBlurTouched() { return shadowBlurTouched } }
}

function isFiniteUnitQuat(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w)
  return Number.isFinite(len) && Math.abs(len - 1) < 1e-4
}

test('O(1) quintic polynomial inertialization is C2 continuous and NaN-free', () => {
  const inert = createQuinticInertializer(12)
  const dur = INERTIA_DEFAULT_SEC
  inert.trigger(0, 0.72, -1.8, 6.0, dur)
  assert.equal(inert.isActive(0), true)
  assert.ok(Math.abs(inert.value(0) - 0.72) < 1e-5)
  assert.ok(Math.abs(inert.velocity(0) - (-1.8)) < 1e-4)
  assert.ok(Math.abs(inert.acceleration(0) - 6.0) < 1e-3)

  const dt = 1 / 240
  let prevX = inert.value(0)
  let prevV = inert.velocity(0)
  for (let i = 0; i < 40; i++) {
    inert.step(dt)
    const x = inert.value(0)
    const v = inert.velocity(0)
    const a = inert.acceleration(0)
    assert.ok(Number.isFinite(x) && Number.isFinite(v) && Number.isFinite(a))
    // Smooth continuity (no pop jumps between adjacent 240Hz samples)
    assert.ok(Math.abs(x - prevX) < 0.08, `position discontinuity: ${Math.abs(x - prevX)}`)
    assert.ok(Math.abs(v - prevV) < 1.2, `velocity discontinuity: ${Math.abs(v - prevV)}`)
    prevX = x
    prevV = v
  }
  assert.equal(inert.isActive(0), false)
  assert.equal(inert.value(0), 0)
  assert.equal(inert.velocity(0), 0)
  assert.equal(inert.acceleration(0), 0)

  // Quaternion delta round-trip
  const qA = new T.Quaternion().setFromEuler(new T.Euler(0.35, -0.4, 0.2))
  const qB = new T.Quaternion().setFromEuler(new T.Euler(-0.2, 0.15, -0.1))
  inert.triggerFromQuatDelta(3, qA, qB, 0.11)
  const outQ = qB.clone()
  assert.equal(inert.applyToQuat(3, outQ), true)
  assert.ok(isFiniteUnitQuat(outQ))

  // Non-finite inputs fail safe
  inert.trigger(6, NaN, Infinity, -Infinity, NaN)
  inert.step(1 / 60)
  assert.ok(Number.isFinite(inert.value(6)))
})

test('R1-R6 analytical 2-bone IK clamp sweep across ALL 4 Wave-0 cartridges (slopes + dash-cancel)', () => {
  const slugs = ['strike-freedom', 'destiny', 'infinite-justice', 'legend']
  const ikOut = { hingeAngle: 0, rootAngle: 0, midX: 0, midY: 0, midZ: 0, clamped: false }
  for (const slug of slugs) {
    const spec = JSON.parse(fs.readFileSync(path.resolve('units', slug, 'unit.spec.json'), 'utf8'))
    const asset = makeWave0CartridgeAsset(spec)
    const rig = suit(asset, false)
    const player = createCartridgePlayer(rig, asset)

    // Sweep extreme rooftop slopes (-38 deg .. +38 deg) and rapid dash-cancel transitions
    for (let step = 0; step < 32; step++) {
      const slopeRad = (-38 + (step / 31) * 76) * DEG2RAD
      const dashing = (step % 3) === 0
      const p = {
        id: spec.unitId,
        unit: spec.unitId,
        hp: 400,
        maxHp: 450,
        weapon: (step % 3) + 1,
        mobilityMode: step % 2,
        guard: step % 5 === 0 ? 1 : 0,
        passiveShield: 0,
        vx: dashing ? Math.cos(step) * 32 : Math.sin(step) * 6,
        vy: Math.sin(slopeRad) * 14,
        vz: dashing ? Math.sin(step) * 32 : -Math.cos(step) * 6,
        yaw: (step * 0.43) % (Math.PI * 2),
        partBreakMask: step > 20 ? (1 << PART_RIGHT_WEAPON_ARM) | (1 << PART_BACKPACK_WING) : 0,
      }
      // Inject hostile hyper-extended / backward-bent / NaN joint angles before clamp
      rig.byName.KneeL.quaternion.setFromEuler(new T.Euler(-1.2, 0.7, 0.6))
      rig.byName.KneeR.quaternion.setFromEuler(new T.Euler(3.0, -0.5, 0.4))
      rig.byName.ElbowL.quaternion.setFromEuler(new T.Euler(-0.9, 0.8, -0.7))
      rig.byName.ElbowR.quaternion.set(NaN, 0, 0, 1)

      player.animate(p, 1 / 60, step * (1 / 60), false, dashing ? 1 : 0.4, Math.sin(slopeRad), step, 0.5, dashing ? 1 : 0, false)

      // Check 2-bone foot grounding & aim IK across extreme reach & folded distances
      const footY = -1.6 + Math.sin(slopeRad) * 1.15
      solveTwoBoneIK(0, 0, 0, 0.12, footY, 0.25, 0.85, 0.85, 0, 0, 1, R1_R6_LIMITS.R4_KNEE_MIN, R1_R6_LIMITS.R4_KNEE_MAX, ikOut)
      assert.ok(ikOut.hingeAngle >= R1_R6_LIMITS.R4_KNEE_MIN && ikOut.hingeAngle <= R1_R6_LIMITS.R4_KNEE_MAX, `${slug} knee clamp failed: ${ikOut.hingeAngle}`)
      assert.ok(Number.isFinite(ikOut.midX) && Number.isFinite(ikOut.midY) && Number.isFinite(ikOut.midZ))

      solveAimIK(
        { x: 0, y: 1.8, z: 0 },
        { x: Math.sin(step) * 3, y: 1.8 + Math.sin(slopeRad) * 2.5, z: -2.2 },
        0.55, 0.55, { x: 0, y: -1, z: 0 }, ikOut
      )
      assert.ok(ikOut.hingeAngle >= R1_R6_LIMITS.R5_ELBOW_MIN && ikOut.hingeAngle <= R1_R6_LIMITS.R5_ELBOW_MAX, `${slug} elbow clamp failed: ${ikOut.hingeAngle}`)

      // Every bone quaternion must be finite unit-length, and hinges strictly clamped with 0 backward bend
      for (const bone of rig.bones) {
        assert.ok(isFiniteUnitQuat(bone.quaternion), `${slug} bone ${bone.name} invalid quat`)
      }
      for (const hingeName of ['KneeL', 'KneeR', 'ElbowL', 'ElbowR']) {
        const q = rig.byName[hingeName].quaternion
        const ang = 2 * Math.atan2(q.x * (q.w >= 0 ? 1 : -1), Math.abs(q.w))
        assert.ok(ang >= -1e-4 && ang <= R1_R6_LIMITS.R4_KNEE_MAX + 1e-4, `${slug} ${hingeName} out of R4/R5 range: ${ang}`)
        assert.ok(Math.abs(q.y) < 1e-4 && Math.abs(q.z) < 1e-4, `${slug} ${hingeName} has parasitic lateral bend`)
      }

      // Layer-4 part break MUST preserve authored 3D arm/wing meshes (never shrink/replace!)
      if (step > 20) {
        assert.ok(rig.byName.ArmR.scale.x > 0.5, `${slug} RightWeaponArm authored mesh must stay intact`)
        assert.ok(rig.byName.WingL.scale.x > 0.5, `${slug} BackpackWing authored mesh must stay intact`)
        assert.equal(rig.mesh.userData.gear.partBreakSubtrees.rightWeaponArm, true)
        assert.equal(rig.mesh.userData.gear.partBreakSubtrees.backpackWing, true)
        assert.equal(rig.mesh.userData.gear.damageSparks, true)
      }
    }

    // Double-check direct clampRigJointsR1R6 returns positive clamped count
    assert.ok(clampRigJointsR1R6(rig.byName) >= 10, `${slug} expected >=10 clamped joints`)
    // Negative hinge test
    const negQ = new T.Quaternion().setFromEuler(new T.Euler(-0.9, 0.5, 0.4))
    assert.equal(clampHingeQuaternion(negQ, 0, R1_R6_LIMITS.R4_KNEE_MAX), 0)
    assert.ok(isFiniteUnitQuat(negQ))
    rig.dispose()
  }
})

test('semi-implicit Euler secondary spring pool stays bounded and stable across 30-240 Hz', () => {
  for (const hz of [30, 60, 120, 240]) {
    const pool = createSecondarySpringPool(16, 92, 14)
    const dt = 1 / hz
    for (let i = 0; i < hz * 2; i++) {
      const impulse = i < hz * 0.4 ? 55 : 0
      pool.step(dt, impulse, Math.sin(i * 0.25) * 40, Math.cos(i * 0.17) * 5.2)
      for (let k = 0; k < 16; k++) {
        const px = pool.pitch(k)
        const pz = pool.roll(k)
        assert.ok(Number.isFinite(px) && Number.isFinite(pz), `${hz}Hz spring NaN`)
        assert.ok(Math.abs(px) <= 0.63 && Math.abs(pz) <= 0.63, `${hz}Hz spring blew up`)
      }
    }
    // After impulse stops, springs should damp near zero
    for (let i = 0; i < hz; i++) pool.step(dt, 0, 0, 0)
    assert.ok(Math.abs(pool.pitch(0)) < 0.08, `${hz}Hz spring failed to settle: ${pool.pitch(0)}`)
  }
})

test('asymmetric 3-5f hit-stop freezes animDt while cameraDt and netDt continue uninterrupted', () => {
  const hs = createHitStopController()
  assert.equal(hs.trigger(4, 'parry'), 4 / 60)
  assert.equal(hs.active, true)

  let animSum = 0
  let camSum = 0
  let netSum = 0
  for (let i = 0; i < 6; i++) {
    const r = hs.advance(1 / 60)
    animSum += r.animDt
    camSum += r.cameraDt
    netSum += r.netDt
    if (i < 4) assert.equal(r.frozen, true, `frame ${i} must be frozen`)
  }
  assert.ok(Math.abs(camSum - 6 / 60) < 1e-4, 'cameraDt must never stall during hit-stop')
  assert.ok(Math.abs(netSum - 6 / 60) < 1e-4, 'netDt must never stall during hit-stop')
  assert.ok(animSum > 0 && animSum < camSum, 'animDt must pause for 4f then resume cleanly')
  assert.equal(hs.trigger(1, 'clampLow'), HITSTOP_3F_SEC)
  assert.equal(hs.trigger(12, 'clampHigh'), HITSTOP_5F_SEC)
})

test('grazing <28 deg wall-skid deflects tangentially, rejects steep hits, and sparks cleanly', () => {
  const boxes = [{ x: 10, z: 0, w: 4, d: 30, base: 0, h: 40, u: 1, v: 0 }]
  const out = {}
  // Grazing ~14 deg contact scraping west facade (normal = -1,0)
  const spd = 30
  const ang = 14 * DEG2RAD
  const hit = detectWallSkid(7.0, 12, 0, Math.sin(ang) * spd, 0, -Math.cos(ang) * spd, 0.92, boxes, out)
  assert.equal(hit, true)
  assert.equal(out.scrapeCue, true)
  assert.ok(out.angleDeg < 28 && out.angleDeg > 10)
  assert.ok(out.nx < -0.9)
  const newSpd = Math.hypot(out.dvx, out.dvz)
  assert.ok(newSpd > spd * 0.88 && newSpd < spd, `expected tangential speed retention, got ${newSpd}`)
  assert.ok(out.intensity > 0.2)

  // Head-on 60 deg impact must NOT trigger grazing wall-skid
  const rejectOut = {}
  const steep = 60 * DEG2RAD
  assert.equal(detectWallSkid(7.0, 12, 0, Math.sin(steep) * spd, 0, -Math.cos(steep) * spd, 0.92, boxes, rejectOut), false)
  // Slow scrape below threshold must NOT trigger
  assert.equal(detectWallSkid(7.0, 12, 0, Math.sin(ang) * 6, 0, -Math.cos(ang) * 6, 0.92, boxes, rejectOut), false)

  // fx-impacts wallSkidSpark & partBreakSpark smoke check
  let lines = 0
  let sprites = 0
  let chips = 0
  const fx = impacts({
    line() { lines++ },
    sprite() { sprites++ },
    chip() { chips++ },
    stamp() {},
  })
  fx.wallSkidSpark(new T.Vector3(out.cx, out.cy, out.cz), new T.Vector3(out.nx, 0, out.nz), new T.Vector3(0, 0, -1), out.intensity, 0.05)
  fx.partBreakSpark(new T.Vector3(0, 2, 0), new T.Vector3(1, 0, 0), 1, 0.05)
  assert.ok(lines >= 16 && sprites >= 3 && chips >= 3)
})

test('WASM 5-part OBB raycast, limb getters, 12s lockout round-trip, and memory budgets', () => {
  const wasmSize = fs.statSync(path.resolve('arena/wasm/sim_core.wasm')).size
  assert.ok(wasmSize < 96 * 1024, `sim_core.wasm ${wasmSize} B exceeds 96 KB cap`)

  const room = createWasmAuthoritativeRoom({ seed: 20261225 })
  assert.ok(room.roomBytes() < 220 * 1024, `roomBytes ${room.roomBytes()} exceeds 220 KB`)
  assert.ok(room.rollbackRingBytes() < 14 * 1024 * 1024, `rollbackRingBytes ${room.rollbackRingBytes()} exceeds 14 MB`)

  room.join(0, 0, 0, 0)
  room.join(1, 1, 0, 0)
  room.stepOnly(1 / 60)

  // Verify initial limb HP via both copied getter and zero-copy view
  const initHp = room.partHp(1)
  assert.equal(initHp.length, PART_COUNT)
  assert.deepEqual([...initHp], [...PART_MAX_HP])
  assert.equal(room.partBreakMask(1), 0)
  assert.equal(room.partHpView().byteLength, 100 * PART_COUNT)
  assert.equal(room.partRepairTicksView().length, 100 * PART_COUNT)

  // Clear invuln by advancing 130 ticks (invuln = 2.0s)
  for (let i = 0; i < 130; i++) room.stepOnly(1 / 60)

  // Raycast all 5 OBB parts directly against seat 1 (canonical JS yaw=0 faces -Z, back=+Z)
  const slab = room.playerSlabView()
  const base = 1 * 52
  const px = slab[base]
  const py = slab[base + 1]
  const pz = slab[base + 2]
  assert.equal(room.raycastPilotObb(1, px, py + 2.78, pz - 10, 0, 0, 1, 40), PART_HEAD)
  assert.equal(room.raycastPilotObb(1, px, py + 1.80, pz - 10, 0, 0, 1, 40), PART_TORSO)
  assert.equal(room.raycastPilotObb(1, px - 0.84, py + 1.82, pz - 10, 0, 0, 1, 40), PART_LEFT_SHIELD_ARM)
  assert.equal(room.raycastPilotObb(1, px + 0.84, py + 1.82, pz - 10, 0, 0, 1, 40), PART_RIGHT_WEAPON_ARM)
  assert.equal(room.raycastPilotObb(1, px, py + 2.02, pz + 10, 0, 0, -1, 40), PART_BACKPACK_WING)

  // Break RightWeaponArm via WASM C ABI
  room.applyPartHit(0, 1, PART_RIGHT_WEAPON_ARM, 120, 0)
  assert.notEqual(room.partBreakMask(1) & (1 << PART_RIGHT_WEAPON_ARM), 0)
  assert.equal(room.partHp(1)[PART_RIGHT_WEAPON_ARM], 0)
  assert.equal(room.partRepairTicks(1)[PART_RIGHT_WEAPON_ARM], PART_BREAK_LOCKOUT_TICKS)

  // Advance 720 ticks (12.0s) -> auto-repaired!
  for (let i = 0; i < PART_BREAK_LOCKOUT_TICKS; i++) room.stepOnly(1 / 60)
  assert.equal(room.partBreakMask(1) & (1 << PART_RIGHT_WEAPON_ARM), 0)
  assert.equal(room.partHp(1)[PART_RIGHT_WEAPON_ARM], PART_MAX_HP[PART_RIGHT_WEAPON_ARM])
  assert.equal(room.partRepairTicks(1)[PART_RIGHT_WEAPON_ARM], 0)
})

test('HUD Liquid Glass limb status indicator stays hidden when healthy and draws zero-shadowBlur chips when damaged', () => {
  const rec = makeHudRecorder()
  // Healthy -> returns null (zero clutter, zero layout reflow)
  assert.equal(
    drawLimbStatusIndicator(rec.ctx, 40, 800, { partBreakMask: 0, partHp: [60, 180, 90, 85, 90], partRepairTicks: [0, 0, 0, 0, 0] }),
    null
  )
  assert.equal(rec.texts.length, 0)

  // Broken RightWeaponArm & damaged BackpackWing -> renders H / T / LA / RA / W + repair bar, zero shadowBlur
  const box = drawLimbStatusIndicator(
    rec.ctx, 40, 800,
    { partBreakMask: (1 << PART_RIGHT_WEAPON_ARM), partHp: [60, 180, 90, 0, 45], partRepairTicks: [0, 0, 0, 360, 0] },
    null, 'en', 1.25, false, 1
  )
  assert.ok(box && box.right > box.left && box.bottom > box.top)
  assert.equal(rec.shadowBlurTouched, false, 'HUD limb indicator must NEVER use ctx.shadowBlur')
  const labels = rec.texts.map(t => t.text)
  assert.deepEqual(labels, ['H', 'T', 'LA', 'RA', 'W'])
  assert.ok(rec.rects.length >= 2, 'expected repair progress bar + damaged HP bar rects')
})
