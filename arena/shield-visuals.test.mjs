import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { suit } from './model.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { poseLayers } from './locomotion-pose.mjs'
import { flight } from './fx-flight.mjs'
import { firstPerson } from './first-person.mjs'

function makeStrikeFreedomAsset() {
  const links = []
  const rest = []
  const byName = {}
  const add = (name, parentName, p = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
    const idx = links.length
    const parent = parentName == null ? -1 : byName[parentName]
    links.push([name, parent])
    byName[name] = idx
    rest.push({
      p: new T.Vector3(...p),
      q: new T.Quaternion(...q).normalize(),
      s: new T.Vector3(...s)
    })
    return idx
  }

  add('ZGMF-X20A', null, [0, 0.01, -0.14])
  add('Helmet', 'ZGMF-X20A', [0, 1.638, 0.246])
  add('Pelvis', 'ZGMF-X20A', [0, -0.846, -0.025])
  add('Backpack', 'ZGMF-X20A', [0, 0.3, -0.7])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    add('Shoulder.' + side, 'ZGMF-X20A', [s * 1.173, 0.222, -0.056])
    add('Upper arm.' + side, 'ZGMF-X20A', [s * 1.31, 0.047, 0.041], [-0.205, -s * 0.08, s * 0.365, 0.904])
    add('Elbow.' + side, 'Upper arm.' + side, [0, -0.882, 0], [-0.03, s * 0.80, -s * 0.31, 0.50])
    add('Guard.' + side, 'Elbow.' + side, [0, -0.073, 0.229])
    add('Halo.' + side, 'Guard.' + side, [0, -0.281, 0.236], [0, 0, 0, 1], [0.0001, 0.0001, 0.0001])
    add('Wrist.' + side, 'Elbow.' + side, [-s * 0.037, -1.051, -0.013], [0, s * 0.99, s * 0.14, 0])
    add('Set.' + side, 'Wrist.' + side, [0, -0.239, 0.195])
    add('Slide.' + side, 'Set.' + side, [0, 1.8, -0.2])
    add('Clasp.' + side, 'Set.' + side, [0, 0.4, 0])
    add('Extension.' + side, 'Set.' + side, [0, 2.2, 0])
    add('Petal.' + side, 'Wrist.' + side, [0, -0.1, 0], [0, 0, 0, 1], [0.0001, 0.0001, 0.0001])
    add('Bloom.' + side, 'Petal.' + side, [0, 0.1, 0], [0, 0, 0, 1], [0.0001, 0.0001, 0.0001])
    add('Trim.' + side, 'Pelvis', [s * 0.6, 0, 0])
    add('Binder.' + side, 'Pelvis', [s * 0.7, 0, -0.1])
    add('Cameo.' + side, 'Binder.' + side, [0, 0, 0])
    add('Sash.' + side, 'Pelvis', [s * 0.65, -0.2, 0.1])
    add('Offset.' + side, 'Sash.' + side, [0, -0.52, 0])
    add('Thigh.' + side, 'Pelvis', [s * 0.55, -0.45, 0])
    add('Knee.' + side, 'Thigh.' + side, [0, -1.2, 0])
    add('Ankle.' + side, 'Knee.' + side, [0, -1.3, 0])
    add('Skirt.' + side, 'Pelvis', [s * 0.6, -0.1, 0.2])
    add('Rear flap.' + side, 'Pelvis', [s * 0.4, -0.1, -0.3])
    add('Dorsal.' + side, 'Backpack', [s * 0.4, 0.4, -0.2])
    add('Leaf0.' + side, 'Dorsal.' + side, [0, 0.3, 0])
    add('Leaf1.' + side, 'Dorsal.' + side, [0, -0.3, 0])
    for (let i = 0; i < 4; i++) {
      add('Fan' + i + '.' + side, i < 2 ? 'Leaf0.' + side : 'Leaf1.' + side, [0, 0.4, 0])
      add('Plume' + i + '.' + side, 'Fan' + i + '.' + side, [0, 0.6, 0])
      add('Veil' + i + '.' + side, 'Fan' + i + '.' + side, [0, 1.0, 0], [0, 0, 0, 1], [0, 0, 0])
    }
    for (let f = 1; f <= 5; f++) {
      for (let j = 1; j <= 3; j++) {
        add(`Finger ${f}.${j}.${side}`, j === 1 ? 'Wrist.' + side : `Finger ${f}.${j - 1}.${side}`, [0, -0.1, 0])
      }
    }
  }

  const pos = [], skin = [], weight = [], idx = []
  links.forEach((_, i) => {
    pos.push(i, 0, 0, i + 0.1, 0, 0, i, 0.1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const clonePose = () => rest.map(v => ({ p: v.p.clone(), q: v.q.clone(), s: v.s.clone() }))
  return {
    links,
    top: 3.424,
    bottom: -4.791,
    hasFinish: false,
    lod: [geo, geo, geo, geo],
    poses: { rest: clonePose(), bind: clonePose(), aim: clonePose(), fly: clonePose() },
    motion: {}
  }
}

function buildRig(enemy = false) {
  globalThis.innerWidth = 1280
  globalThis.innerHeight = 720
  const asset = makeStrikeFreedomAsset()
  const rig = suit(asset, enemy)
  const pose = sortiePose(rig, asset)
  const run = (p, frames = 20, events = []) => {
    for (let i = 0; i < frames; i++) {
      if (i === 0) for (const e of events) pose.event(e, p, [p], false)
      pose.animate(p, 1 / 60, i / 60, false, 0, 0, 0, 0, 0, false)
      pose.tick(p, 1 / 60)
    }
    rig.root.updateMatrixWorld(true)
  }
  return { asset, rig, pose, run }
}

function shieldMeshes(rig, side) {
  const halo = rig.byName['Halo.' + side]
  const optical = halo.getObjectByName('Optical layer')
  return {
    halo,
    optical,
    syntheticField: halo.getObjectByName('BeamShieldField.' + side),
    syntheticRim: halo.getObjectByName('BeamShieldRim.' + side),
    syntheticCore: halo.getObjectByName('BeamShieldCore.' + side)
  }
}

function assertAuthenticIrisShield(optical, label) {
  assert.ok(optical, `${label}: must attach authentic stage/iris.js Optical layer mesh`)
  assert.equal(optical.material.side, T.DoubleSide, `${label}: must remain DoubleSide for 3P chase-cam visibility`)
  assert.equal(optical.geometry.type, 'PlaneGeometry', `${label}: must preserve authentic stage/iris.js PlaneGeometry`)
  assert.ok(Math.abs(optical.geometry.parameters.width - 2.84) < 1e-4, `${label}: width must match stage/iris.js (2.84)`)
  assert.ok(Math.abs(optical.geometry.parameters.height - 4.79) < 1e-4, `${label}: height must match stage/iris.js (4.79)`)
  assert.ok(optical.material.fragmentShader.includes('aperture'), `${label}: must use authentic stage/iris.js red-gem aperture shader`)
  assert.equal(optical.material.fragmentShader.includes('hexDist'), false, `${label}: must NEVER use synthetic hexDist shader`)
}

function assertAllBonesFinite(rig) {
  for (const b of rig.bones) {
    for (const v of [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w, b.scale.x, b.scale.y, b.scale.z]) {
      assert.ok(Number.isFinite(v), `Bone ${b.name} has non-finite transform`)
    }
  }
}

test('3rd-person E guard produces an unmistakable forward guard stance with authentic stage/iris.js Beam Shields', () => {
  const { rig, run } = buildRig(false)
  const p = { id: 0, weapon: 2, guard: 0, passiveShield: 0, shield: 0, stow: false, pitch: 0, yaw: 0, hp: 420 }
  const chaseCamPos = new T.Vector3(-2.55, 2.34, -9.18)

  // OFF baseline
  run(p, 20)
  assertAllBonesFinite(rig)
  const offElbowL = new T.Vector3().setFromMatrixPosition(rig.byName['Elbow.L'].matrixWorld)
  const offUpperLQ = rig.byName['Upper arm.L'].quaternion.clone()
  const offHaloLPos = new T.Vector3().setFromMatrixPosition(rig.byName['Halo.L'].matrixWorld)
  for (const side of ['L', 'R']) {
    const { halo, optical, syntheticField, syntheticRim, syntheticCore } = shieldMeshes(rig, side)
    assertAuthenticIrisShield(optical, `3P ${side}`)
    assert.equal(syntheticField, undefined, `${side} must not attach synthetic BeamShieldField`)
    assert.equal(syntheticRim, undefined, `${side} must not attach synthetic BeamShieldRim`)
    assert.equal(syntheticCore, undefined, `${side} must not attach synthetic BeamShieldCore`)
    assert.ok(halo.scale.x < 0.002, `${side} Halo must be stowed when guard is OFF`)
    assert.equal(optical.visible, false, `${side} authentic iris shield must be hidden when OFF`)
  }

  // E Active Front Guard (guard = 3)
  p.guard = 3
  run(p, 20, [{ type: 'guard', id: 0, guard: 3 }])
  assertAllBonesFinite(rig)
  const onElbowL = new T.Vector3().setFromMatrixPosition(rig.byName['Elbow.L'].matrixWorld)
  const onUpperLQ = rig.byName['Upper arm.L'].quaternion.clone()
  const onHaloLPos = new T.Vector3().setFromMatrixPosition(rig.byName['Halo.L'].matrixWorld)

  // Unmistakable arm/forearm angular & positional delta between OFF and ON
  const armAngleDelta = offUpperLQ.angleTo(onUpperLQ)
  const elbowShift = offElbowL.distanceTo(onElbowL)
  const haloShift = offHaloLPos.distanceTo(onHaloLPos)
  assert.ok(armAngleDelta > 0.55, `Expected bold Upper arm angular delta on E guard, got ${armAngleDelta.toFixed(3)} rad`)
  assert.ok(elbowShift > 0.25, `Expected unmistakable Elbow displacement on E guard, got ${elbowShift.toFixed(3)} m`)
  assert.ok(onElbowL.z > offElbowL.z + 0.18, `Elbow must swing boldly forward (+Z) on E guard`)
  assert.ok(onElbowL.y > offElbowL.y + 0.12, `Elbow must lift higher (+Y) on E guard`)
  assert.ok(haloShift > 0.25, `Expected Halo to move cleanly forward with the Guard arm, got ${haloShift.toFixed(3)} m`)

  for (const side of ['L', 'R']) {
    const { halo, optical } = shieldMeshes(rig, side)
    // Gem-aligned seating: Halo must remain strictly at canonical (0, -0.281, 0.236) on Guard
    // so stage/iris.js's central aperture frames the raised red forearm gem with zero detachment.
    assert.ok(halo.position.distanceTo(new T.Vector3(0, -0.281, 0.236)) < 1e-5, `${side} Halo must seat directly over Guard red gem socket`)
    assert.ok(halo.quaternion.angleTo(new T.Quaternion()) < 1e-5, `${side} active Halo must align flat with Guard face`)
    assert.ok(halo.scale.x >= 1.85 && halo.scale.x <= 2.0, `${side} Halo must deploy to Canon B 1.92x 3P scale, got ${halo.scale.x}`)
    assert.equal(optical.visible, true, `${side} authentic iris shield must be visible`)
    assert.ok(optical.material.uniforms.strength.value > 0.7, `${side} iris shader strength must activate, got ${optical.material.uniforms.strength.value}`)

    // Beam shield normal (+Z) must face decisively FORWARD (never edge-on sideways!)
    const pos = new T.Vector3().setFromMatrixPosition(halo.matrixWorld)
    const normal = new T.Vector3(0, 0, 1).transformDirection(halo.matrixWorld).normalize()
    assert.ok(normal.z > 0.85, `${side} Beam Shield normal must face boldly forward (+Z), got ${normal.toArray()}`)
    const viewDir = pos.clone().sub(chaseCamPos).normalize()
    const camDot = Math.abs(viewDir.dot(normal))
    assert.ok(camDot >= 0.85, `${side} Beam Shield must read broadside from 3P chase camera, got dot=${camDot.toFixed(2)}`)
  }

  // Blocked hit triggers authentic stage/iris.js radial strike / ripple via seed uniform
  const baseStrength = shieldMeshes(rig, 'L').optical.material.uniforms.strength.value
  run(p, 2, [{ type: 'hit', id: 1, target: 0, amount: 60, blocked: 1 }])
  const hitOptical = shieldMeshes(rig, 'L').optical
  assert.ok(hitOptical.material.uniforms.seed.value > 0.6, 'blocked hit must trigger authentic 3P iris impact seed pulse')
  assert.ok(hitOptical.material.uniforms.strength.value > baseStrength + 0.15, 'blocked hit must boost authentic 3P iris glow')

  assert.ok(Math.abs(shieldMeshes(rig, 'L').halo.scale.x - shieldMeshes(rig, 'R').halo.scale.x) < 1e-5, 'Dual 3P shields must stay strictly equal size L=R')

  // Single-arm left guard (guard = 1): L shield ON & gem-seated forward (1.75x Ep39 diagonal), R shield OFF
  p.guard = 1
  run(p, 20)
  assert.equal(shieldMeshes(rig, 'L').optical.visible, true)
  assert.ok(shieldMeshes(rig, 'L').halo.position.distanceTo(new T.Vector3(0, -0.281, 0.236)) < 1e-5)
  assert.ok(shieldMeshes(rig, 'L').halo.scale.x >= 1.7 && shieldMeshes(rig, 'L').halo.scale.x <= 1.82)
  assert.equal(shieldMeshes(rig, 'R').optical.visible, false)
  assert.ok(shieldMeshes(rig, 'R').halo.scale.x < 0.002)

  // Single-arm right guard (guard = 2): R shield ON & gem-seated forward (1.75x Ep39 diagonal), L shield OFF
  p.guard = 2
  run(p, 20)
  assert.equal(shieldMeshes(rig, 'R').optical.visible, true)
  assert.ok(shieldMeshes(rig, 'R').halo.position.distanceTo(new T.Vector3(0, -0.281, 0.236)) < 1e-5)
  assert.ok(shieldMeshes(rig, 'R').halo.scale.x >= 1.7 && shieldMeshes(rig, 'R').halo.scale.x <= 1.82)
  assert.equal(shieldMeshes(rig, 'L').optical.visible, false)
  assert.ok(shieldMeshes(rig, 'L').halo.scale.x < 0.002)

  // Release E: stows cleanly back to hidden
  p.guard = 0
  run(p, 20)
  for (const side of ['L', 'R']) {
    const { halo, optical } = shieldMeshes(rig, side)
    assert.equal(optical.visible, false)
    assert.ok(halo.scale.x < 0.002)
  }
  rig.dispose()
})

test('3rd-person G passiveShield deploys authentic stage/iris.js forearm Beam Shields flush on Guard (0 deg detachment) with side-buckler arm stance', () => {
  const ally = buildRig(false)
  const foe = buildRig(true)
  // First verify unarmed side-buckler arm animation (w7 waist): OFF -> ON animates arm & stays 100% locked to Guard
  const p = { id: 0, weapon: 7, guard: 0, passiveShield: 0, shield: 0, stow: false, pitch: 0, yaw: 0, hp: 420 }
  ally.run(p, 20)
  const offUpperL = ally.rig.byName['Upper arm.L'].quaternion.clone()
  p.passiveShield = 3
  ally.run(p, 20)
  foe.run(p, 20)
  assert.ok(offUpperL.angleTo(ally.rig.byName['Upper arm.L'].quaternion) > 0.25, 'G passive toggle must animate unarmed side-buckler arm stance in 3P')

  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? 1 : -1
    const a = shieldMeshes(ally.rig, side)
    const f = shieldMeshes(foe.rig, side)
    assertAuthenticIrisShield(a.optical, `Ally passive 3P ${side}`)
    assertAuthenticIrisShield(f.optical, `Enemy passive 3P ${side}`)
    assert.equal(a.optical.visible, true, `Ally passive ${side} shield must be visible in 3P`)
    assert.equal(f.optical.visible, true, `Enemy passive ${side} shield must be visible in 3P`)
    assert.ok(a.halo.position.distanceTo(new T.Vector3(0, -0.281, 0.236)) < 1e-5, `Ally passive ${side} Halo must seat over Guard gem`)
    assert.ok(f.halo.position.distanceTo(new T.Vector3(0, -0.281, 0.236)) < 1e-5, `Enemy passive ${side} Halo must seat over Guard gem`)
    assert.ok(a.halo.quaternion.angleTo(new T.Quaternion()) < 1e-5, `Ally passive ${side} Halo must stay 100% coplanar with Guard emitter (0 deg detachment, matching E)`)
    assert.ok(f.halo.quaternion.angleTo(new T.Quaternion()) < 1e-5, `Enemy passive ${side} Halo must stay 100% coplanar with Guard emitter`)
    assert.ok(a.halo.scale.x >= 1.1 && a.halo.scale.x <= 1.35, `Passive ${side} shield must deploy cleanly in 3P`)
    assert.ok(a.optical.material.uniforms.strength.value > 0.7)
    const normal = new T.Vector3(0, 0, 1).transformDirection(a.halo.matrixWorld).normalize()
    assert.ok(sign * normal.x > 0.85 && normal.y >= 0, `Passive ${side} default side shield must face outer SIDE (not under), got (${normal.x.toFixed(2)},${normal.y.toFixed(2)},${normal.z.toFixed(2)})`)
  }
  // Verify linked sniper rifle (w5): right rifle half (Set.R) must NEVER detach when G passive
  // shield is ON OR during aggressive flight banking, AND right free-arm shield must stay outer SIDE!
  p.weapon = 5
  p.passiveShield = 0
  ally.run(p, 45)
  const linkedOffDist = ally.rig.byName['Set.L'].getWorldPosition(new T.Vector3()).distanceTo(ally.rig.byName['Set.R'].getWorldPosition(new T.Vector3()))
  p.passiveShield = 3
  ally.run(p, 45)
  const linkedOnDist = ally.rig.byName['Set.L'].getWorldPosition(new T.Vector3()).distanceTo(ally.rig.byName['Set.R'].getWorldPosition(new T.Vector3()))
  assert.ok(Math.abs(linkedOnDist - linkedOffDist) < 0.005, `Linked rifle Set.L-Set.R must stay locked with G ON (off=${linkedOffDist.toFixed(3)}, on=${linkedOnDist.toFixed(3)})`)
  const linkedRightNormal = new T.Vector3(0, 0, 1).transformDirection(shieldMeshes(ally.rig, 'R').halo.matrixWorld).normalize()
  assert.ok(-linkedRightNormal.x > 0.85 && linkedRightNormal.y >= 0, `Linked rifle free right side shield must face outer SIDE (not flat/under), got (${linkedRightNormal.x.toFixed(2)},${linkedRightNormal.y.toFixed(2)},${linkedRightNormal.z.toFixed(2)})`)
  const paintLinkedLoco = poseLayers(ally.rig, ally.asset)
  paintLinkedLoco(p, {
    free: 1, action: 0, release: 0, run: 0.4, air: 1, drive: 0.9, bank: 0.6, brake: 0.3,
    liftOff: 0.25, steer: 0.4, swing: 0.9, lag: 0.2, climb: 0.2, height: 1.2, open: 0
  })
  ally.rig.root.updateMatrixWorld(true)
  const linkedBankDist = ally.rig.byName['Set.L'].getWorldPosition(new T.Vector3()).distanceTo(ally.rig.byName['Set.R'].getWorldPosition(new T.Vector3()))
  assert.ok(Math.abs(linkedBankDist - linkedOffDist) < 0.005, `Linked rifle Set.L-Set.R must stay locked under aggressive banking (off=${linkedOffDist.toFixed(3)}, bank=${linkedBankDist.toFixed(3)})`)
  // Verify armed weapon (w2 twin rifles): shield stays 100% coplanar with Guard without locking weapon aim
  p.weapon = 2
  ally.run(p, 20)
  for (const side of ['L', 'R']) {
    const a = shieldMeshes(ally.rig, side)
    assert.equal(a.optical.visible, true)
    assert.ok(a.halo.quaternion.angleTo(new T.Quaternion()) < 1e-5, `Armed w2 passive ${side} Halo must remain strictly locked to Guard emitter`)
  }
  // Toggle G OFF: cleanly hides again
  p.passiveShield = 0
  ally.run(p, 20)
  for (const side of ['L', 'R']) {
    assert.equal(shieldMeshes(ally.rig, side).optical.visible, false)
  }
  ally.rig.dispose()
  foe.rig.dispose()
})

test('fx-flight emits 0 procedural orbiting electric spark lines/sprites around shieldL/shieldR in Hangar and 3P (shield visuals come 100% from stage/iris.js)', () => {
  const { rig, pose } = buildRig(false)
  const scene = new T.Scene(), camera = new T.PerspectiveCamera()
  camera.position.set(0, 8, 22)
  const me = { id: 0, team: 0, hp: 420, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, invuln: 0, guard: 0, passiveShield: true }
  const remote = { id: 1, team: 1, hp: 420, x: 6, y: 2, z: -4, vx: 4, vy: 0, vz: -2, yaw: 0, invuln: 0, guard: 0, passiveShield: 3 }
  const state = { players: [me, remote], damageChunks: [] }
  const sockets = {
    '0:shieldL': new T.Vector3(0.8, 2.2, 0.9),
    '0:shieldR': new T.Vector3(-0.8, 2.2, 0.9),
    '1:shieldL': new T.Vector3(6.8, 4.1, -3.5),
    '1:shieldR': new T.Vector3(5.2, 4.1, -3.5)
  }
  const shieldAnchorsQueried = []
  let lines = [], sprites = []
  const engine = flight(scene, {
    line: (a, b, w, end, tint, power) => lines.push({ a: a.clone(), b: b.clone(), power, tint }),
    sprite: (a, w, h, tint, power) => sprites.push({ p: a.clone(), w, power, tint }),
    ring: () => {}
  }, (id, name) => {
    if (name === 'shieldL' || name === 'shieldR') shieldAnchorsQueried.push(`${id}:${name}`)
    return sockets[id + ':' + name] ?? null
  })

  const assertZeroShieldSparks = (label) => {
    assert.deepEqual(shieldAnchorsQueried, [], `${label}: fx-flight must never query shieldL/shieldR for procedural 2D sparks`)
    for (const [key, pos] of Object.entries(sockets)) {
      assert.equal(
        sprites.some(s => s.p.distanceTo(pos) < 0.25),
        false,
        `${label}: expected 0 procedural sprites around ${key}`
      )
      assert.equal(
        lines.some(l => l.a.distanceTo(pos) < 0.25 || l.b.distanceTo(pos) < 0.25),
        false,
        `${label}: expected 0 procedural electric spark lines around ${key}`
      )
    }
  }

  // 1. Hangar (menu = true): sortie-pose hides stage/iris.js while default p.passiveShield = true (left hand bit 1);
  // fx-flight must emit 0 forearm sparks around Strike Freedom's left hand.
  pose.animate(me, 1 / 60, 0.5, true, 0, 0, 0, 0, 0, false)
  pose.tick(me, 1 / 60)
  rig.root.updateMatrixWorld(true)
  assert.equal(shieldMeshes(rig, 'L').optical.visible, false, 'Hangar must keep 3D iris shield hidden')
  engine.update({ players: [me], damageChunks: [] }, me, 0.5, camera, false, false)
  assertZeroShieldSparks('Hangar (menu=true, passiveShield=true)')

  // 2. 3rd person active E guard (guard = 3) + remote F passive shield (passiveShield = 3): 0 procedural 2D forearm sparks
  lines = []; sprites = []; shieldAnchorsQueried.length = 0
  me.guard = 3
  me.passiveShield = 3
  engine.update(state, me, 1.2, camera, false, false)
  assertZeroShieldSparks('3P active E guard + F passive shield')

  // 3. 1st person cockpit: also 0 procedural 2D forearm sparks
  lines = []; sprites = []; shieldAnchorsQueried.length = 0
  engine.update(state, me, 1.3, camera, false, true)
  assertZeroShieldSparks('1P cockpit')

  engine.dispose()
  rig.dispose()
})

test('3D Comm Wheel emote poses animate hello, salute, and all 8 OW emotes cleanly with zero NaN and instant combat/guard cancel', () => {
  const { asset, rig, run } = buildRig(false)
  const p = { id: 0, weapon: 2, guard: 0, passiveShield: 0, shield: 0, stow: false, pitch: 0, yaw: 0, hp: 420, emote: null, emoteElapsed: 0 }

  // Neutral baseline
  run(p, 15)
  const neutralUpperR = rig.byName['Upper arm.R'].quaternion.clone()
  const neutralElbowR = rig.byName['Elbow.R'].quaternion.clone()
  const neutralWristRPos = new T.Vector3().setFromMatrixPosition(rig.byName['Wrist.R'].matrixWorld)

  // Hello wave: right arm lifts high and oscillates smoothly between two time samples
  p.emote = 'hello'
  p.emoteElapsed = 0.55
  run(p, 2)
  assertAllBonesFinite(rig)
  assert.equal(rig.mesh.userData.gear.emote, 'hello')
  assert.ok(rig.mesh.userData.gear.emoting > 0.9)
  const helloUpperR = rig.byName['Upper arm.R'].quaternion.clone()
  const helloElbowT1 = rig.byName['Elbow.R'].quaternion.clone()
  const helloWristPos = new T.Vector3().setFromMatrixPosition(rig.byName['Wrist.R'].matrixWorld)
  assert.ok(neutralUpperR.angleTo(helloUpperR) > 0.6, 'hello emote must lift right arm boldly')
  assert.ok(helloWristPos.y > neutralWristRPos.y + 0.15, 'hello emote must raise right wrist above neutral carry')

  p.emoteElapsed = 0.90
  run(p, 2)
  const helloElbowT2 = rig.byName['Elbow.R'].quaternion.clone()
  assert.ok(helloElbowT1.angleTo(helloElbowT2) > 0.15, 'hello emote must visibly wave the forearm over time')

  // Salute: crisp distinct pose from both neutral and hello
  p.emote = 'salute'
  p.emoteElapsed = 0.70
  run(p, 2)
  assertAllBonesFinite(rig)
  assert.equal(rig.mesh.userData.gear.emote, 'salute')
  assert.ok(neutralElbowR.angleTo(rig.byName['Elbow.R'].quaternion) > 0.5, 'salute must bend right elbow sharply')
  assert.ok(helloUpperR.angleTo(rig.byName['Upper arm.R'].quaternion) > 0.2, 'salute pose must be distinct from hello wave')

  // All 8 OW emotes run cleanly without NaN
  for (const id of ['hello', 'salute', 'thanks', 'understood', 'group', 'heal', 'ult', 'gg']) {
    p.emote = id
    p.emoteElapsed = 0.85
    run(p, 2)
    assertAllBonesFinite(rig)
    assert.equal(rig.mesh.userData.gear.emote, id)
    assert.ok(rig.mesh.userData.gear.emoting > 0.8)
  }

  // Raising E guard immediately cancels emote modulation
  p.emote = 'hello'
  p.emoteElapsed = 0.7
  p.guard = 3
  run(p, 3)
  assert.equal(rig.mesh.userData.gear.emote, null)
  assert.equal(rig.mesh.userData.gear.emoting, 0)
  assert.equal(shieldMeshes(rig, 'L').optical.visible, true)

  // After releasing guard and letting panels retract, emote resumes cleanly and locomotion preserves emote arm pose
  p.guard = 0
  p.emote = 'salute'
  p.emoteElapsed = 0.7
  run(p, 12)
  assert.equal(rig.mesh.userData.gear.emote, 'salute')
  assert.ok(rig.mesh.userData.gear.emoting > 0.9)
  const beforeLoco = rig.byName['Upper arm.R'].quaternion.clone()
  const beforeLocoLeaf = rig.byName['Leaf0.L'].quaternion.clone()
  const beforeLocoKnee = rig.byName['Knee.R'].quaternion.clone()
  const paintLoco = poseLayers(rig, asset)
  paintLoco(p, {
    free: 1, action: 0, release: 0, run: 1, air: 1, drive: 0.8, bank: 0.4, brake: 0.2,
    liftOff: 0.3, steer: 0.3, swing: 0.8, lag: 0.2, climb: 0, height: 8, open: 0
  })
  assert.ok(beforeLoco.angleTo(rig.byName['Upper arm.R'].quaternion) < 1e-6, 'locomotion must not overwrite active 3D emote arms')
  assert.ok(beforeLocoLeaf.angleTo(rig.byName['Leaf0.L'].quaternion) < 1e-6, 'locomotion must not overwrite active 3D emote Super DRAGOON wing fans')
  assert.ok(beforeLocoKnee.angleTo(rig.byName['Knee.R'].quaternion) < 1e-6, 'locomotion must not overwrite active 3D emote aerial legs')
  for (const side of ['L', 'R']) {
    assertAuthenticIrisShield(shieldMeshes(rig, side).optical, `post-emote ${side}`)
  }

  rig.dispose()
})

test('1st-person passive Left/Right/Both Beam Shields preserve authentic stage/iris.js, stay upright & broad in viewport, ramp smoothly, and hide when broken', () => {
  const { asset, rig, pose } = buildRig(false)
  rig.asset = asset
  const world = new T.Scene()
  const camera = new T.PerspectiveCamera(68, 16 / 9, 0.08, 300)
  camera.position.set(10, 14, -22)
  camera.rotation.set(-0.06, 0.22, 0, 'YXZ')
  camera.updateMatrixWorld()
  const camInv = camera.matrixWorld.clone().invert()
  const fp = firstPerson(world, [asset], { pilot: () => rig, anchor: () => null })
  let view
  const renderer = { autoClear: true, clearDepth() {}, render(s) { view = s } }

  const p = {
    id: 0, weapon: 2, guard: 0, passiveShield: 0, shield: 0, shieldHp: 180, shieldBroken: false,
    stow: false, pitch: 0, yaw: 0, hp: 420, vx: 0, vy: 0, vz: 0, dashing: false, ammo: 12
  }
  const stepAll = (frames, tStart = 0) => {
    for (let i = 0; i < frames; i++) {
      const t = tStart + i / 60
      pose.animate(p, 1 / 60, t, false, 0, 0, 0, 0, 0, false)
      pose.tick(p, 1 / 60)
      rig.root.updateMatrixWorld(true)
      fp.update(true, p, [], 1 / 60, t, camera, {}, false, [], p.passiveShield)
      fp.render(renderer, camera)
    }
    return view
  }

  // Smooth deploy ramp 0 -> mid -> full via gear.passive (zero 1-frame pop)
  stepAll(12, 0)
  for (const s of ['L', 'R']) {
    const opt = view.getObjectByName('First person Halo.' + s).getObjectByName('Optical layer')
    assertAuthenticIrisShield(opt, `1P passive OFF ${s}`)
    assert.equal(opt.visible, false)
  }

  p.passiveShield = 3
  stepAll(2, 0.25)
  const earlyScale = new T.Vector3().setFromMatrixScale(view.getObjectByName('First person Halo.R').matrix).x
  stepAll(3, 0.30)
  const midScale = new T.Vector3().setFromMatrixScale(view.getObjectByName('First person Halo.R').matrix).x
  stepAll(10, 0.36)
  const fullScale = new T.Vector3().setFromMatrixScale(view.getObjectByName('First person Halo.R').matrix).x
  assert.ok(earlyScale > 0 && earlyScale < midScale && midScale < fullScale,
    `1P passive shield must ramp smoothly (early=${earlyScale.toFixed(3)}, mid=${midScale.toFixed(3)}, full=${fullScale.toFixed(3)})`)

  // Left-only (1), Right-only (2), Both (3) across all weapon classes + stowed
  for (const [label, weapon, stow] of [
    ['w1 blades', 1, false], ['w2 twin', 2, false], ['w5 linked', 5, false],
    ['w6 wings', 6, false], ['w7 waist', 7, false], ['w8 core', 8, false], ['stowed', 2, true]
  ]) {
    p.weapon = weapon
    p.stow = stow
    for (const mask of [1, 2, 3]) {
      p.passiveShield = mask
      stepAll(20, 1.0)
      for (const s of ['L', 'R']) {
        const bit = s === 'L' ? 1 : 2
        const sign = s === 'R' ? 1 : -1
        const halo = view.getObjectByName('First person Halo.' + s)
        const opt = halo.getObjectByName('Optical layer')
        assertAuthenticIrisShield(opt, `1P ${label} mask=${mask} ${s}`)
        if (!(mask & bit)) {
          assert.equal(opt.visible, false, `${label} mask=${mask} must hide ${s}`)
          continue
        }
        assert.equal(opt.visible, true, `${label} mask=${mask} must show ${s}`)
        const haloInCam = new T.Matrix4().multiplyMatrices(camInv, halo.matrix)
        const cuff = view.getObjectByName('First person cuff ' + s)
        const guardInCam = new T.Matrix4().multiplyMatrices(camInv, new T.Matrix4().multiplyMatrices(cuff.matrix, rig.byName['Guard.' + s].matrixWorld))
        const pos = new T.Vector3().setFromMatrixPosition(haloInCam)
        const ndc = pos.clone().applyMatrix4(camera.projectionMatrix)
        assert.ok(Math.abs(ndc.x) <= 0.92 && ndc.y >= -0.82,
          `${label} ${s} emitter clipped viewport/HUD: ndc=(${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`)
        assert.ok(sign * ndc.x > 0.40, `${label} ${s} emitter must sit on its own flanking side, got ndcX=${ndc.x.toFixed(2)}`)
        const normal = new T.Vector3(0, 0, 1).transformDirection(haloInCam).normalize()
        const guardNormal = new T.Vector3(0, 0, 1).transformDirection(guardInCam).normalize()
        assert.ok(normal.dot(guardNormal) > 0.999, `${label} ${s} Halo must remain 100% coplanar with real forearm Guard emitter (0 deg detachment)`)
        const viewDir = pos.clone().normalize()
        const facing = Math.abs(viewDir.dot(normal))
        assert.ok(sign * normal.x > 0.85 && normal.y >= 0,
          `${label} ${s} default side shield must face outer SIDE (not under) in camera space, got (${normal.x.toFixed(2)}, ${normal.y.toFixed(2)}, ${normal.z.toFixed(2)})`)
        assert.ok(facing >= 0.50, `${label} ${s} must read broadly (|view·n|>=0.50), got ${facing.toFixed(2)}`)
        const innerEdge = new T.Vector3(-sign * 0.95, 0, 0).applyMatrix4(haloInCam).applyMatrix4(camera.projectionMatrix)
        assert.ok(sign * innerEdge.x >= 0.16, `${label} ${s} inner shield edge must keep center crosshair open, got ${innerEdge.x.toFixed(2)}`)
      }
    }
  }

  // Broken shield & zero shieldHp immediately hide passive shields
  p.weapon = 2; p.stow = false; p.passiveShield = 3; p.shieldBroken = true
  stepAll(2, 3.0)
  for (const s of ['L', 'R']) {
    assert.equal(view.getObjectByName('First person Halo.' + s).getObjectByName('Optical layer').visible, false,
      `shieldBroken must hide 1P passive ${s}`)
  }
  p.shieldBroken = false; p.shieldHp = 0
  stepAll(2, 3.1)
  for (const s of ['L', 'R']) {
    assert.equal(view.getObjectByName('First person Halo.' + s).getObjectByName('Optical layer').visible, false,
      `shieldHp=0 must hide 1P passive ${s}`)
  }

  rig.dispose()
})
