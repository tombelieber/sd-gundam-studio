import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { sightJoints } from './aim-joints.mjs'
import { aimRegistered } from './aim-registered.mjs'
import { locomotion } from './locomotion.mjs'
import { poseLayers } from './locomotion-pose.mjs'
import { firstPerson } from './first-person.mjs'
import { EMOTE_IDS, applyEmotePose } from './emote-poses.mjs'

function makeSkinnedGeo(boneCount) {
  const pos = [], skin = [], weight = [], idx = []
  for (let i = 0; i < boneCount; i++) {
    pos.push(i, 0, 0, i + 0.1, 0, 0, i, 0.1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  }
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  return geo
}

function finalizeRig(root, mesh, byName, bones, anchors, opts = {}) {
  root.updateMatrixWorld(true)
  const geo = makeSkinnedGeo(bones.length)
  const clonePoses = () => bones.map(b => ({ p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }))
  const poses = opts.emptyPoses ? {} : { rest: clonePoses(), fly: clonePoses() }
  const asset = { links: bones.map(b => [b.name]), lod: [geo], poses }
  mesh.skeleton = new T.Skeleton(bones)
  mesh.userData.gear = { id: opts.gearId ?? 'twin', phase: 'ready', panels: { L: 0, R: 0 }, draw: 1, shield: 0 }
  mesh.userData.cue = opts.cue ?? null
  return {
    root,
    mesh,
    byName,
    bones,
    anchors,
    asset,
    mat: { userData: { edgeLight: { value: new T.Vector3() } } }
  }
}

function createRigBuilder() {
  const root = new T.Group()
  const mesh = new T.Group()
  root.add(mesh)
  const byName = {}
  const bones = []
  const anchors = {}
  const add = (name, parent, pos = [0, 0, 0]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(...pos)
    parent.add(b)
    byName[name] = b
    bones.push(b)
    return b
  }
  const anchor = (key, parent, pos = [0, 0, 0]) => {
    const o = new T.Object3D()
    o.position.set(...pos)
    parent.add(o)
    anchors[key] = o
    return o
  }
  return { root, mesh, byName, bones, anchors, add, anchor }
}

function buildStrikeFreedomRig(opts) {
  const { root, mesh, byName, bones, anchors, add, anchor } = createRigBuilder()
  const body = add('ZGMF-X20A', mesh)
  add('Helmet', body, [0, 1.59, 0.21])
  const pelvis = add('Pelvis', body, [0, -0.84, -0.02])
  const backpack = add('Backpack', body, [0, 0.05, -0.76])
  anchor('chest', body, [0, 0.2, 0.65])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    add('Shoulder.' + side, body, [s * 1.17, 0.22, -0.05])
    const upper = add('Upper arm.' + side, body, [s * 1.31, 0.04, 0.04])
    const elbow = add('Elbow.' + side, upper, [0, -0.88, 0])
    const guard = add('Guard.' + side, elbow, [0, -0.07, 0.23])
    add('Halo.' + side, guard, [0, -0.28, 0.24])
    const wrist = add('Wrist.' + side, elbow, [0, -1.03, 0])
    const set = add('Set.' + side, wrist, [0, -0.24, 0.2])
    const slide = add('Slide.' + side, set, [0, 2.58, -0.45])
    anchor('gun' + side, slide, [0, 0.76, 0])
    const sash = add('Sash.' + side, pelvis, [s * 0.65, -0.2, 0.1])
    const offset = add('Offset.' + side, sash, [0, -0.52, 0])
    anchor('rail' + side, offset, [0, -1.1, 0])
    const thigh = add('Thigh.' + side, pelvis, [s * 0.54, -0.35, -0.09])
    const knee = add('Knee.' + side, thigh, [0, -0.9, 0])
    add('Ankle.' + side, knee, [0, -1.22, 0.02])
    add('Skirt.' + side, pelvis, [0, 0, 0.1])
    add('Rear flap.' + side, pelvis, [0, 0, 0.03])
    const dorsal = add('Dorsal.' + side, backpack, [s * 1.2, 0.28, -1.53])
    const leaf0 = add('Leaf0.' + side, dorsal, [0, 0, 0.36])
    const leaf1 = add('Leaf1.' + side, dorsal, [0, 0, -0.36])
    add('Crest0.' + side, leaf0)
    add('Crest1.' + side, leaf1)
    for (let i = 0; i < 4; i++) {
      const fan = add(`Fan${i}.${side}`, i < 2 ? leaf0 : leaf1, [0, 0.39, 0])
      const plume = add(`Plume${i}.${side}`, fan, [0, 1.32, 0])
      anchor(`plume${i}${side}`, plume, [0, 2.0, 0])
    }
  }
  return finalizeRig(root, mesh, byName, bones, anchors, opts)
}

function buildDestinyTrioRig(opts = { emptyPoses: true }) {
  const { root, mesh, byName, bones, anchors, add, anchor } = createRigBuilder()
  const unit = add('Unit', mesh)
  const waist = add('Waist', unit, [0, 0.9, 0])
  const torso = add('Torso', waist, [0, 0.85, 0])
  const head = add('Head', torso, [0, 0.9, 0.05])
  add('Eye1P', head, [0, 0.12, 0.35])
  add('Pack', torso, [0, 0.2, -0.6])
  add('WingL', byName.Pack, [0.5, 0.3, -0.2])
  add('WingR', byName.Pack, [-0.5, 0.3, -0.2])
  anchor('chest', torso, [0, 0.15, 0.55])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    const shoulder = add('Shoulder' + side, torso, [s * 0.95, 0.35, 0])
    const arm = add('Arm' + side, shoulder, [s * 0.2, -0.1, 0])
    const elbow = add('Elbow' + side, arm, [0, -0.82, 0])
    const hand = add('Hand' + side, elbow, [0, -0.92, 0])
    anchor('gun' + side, hand, [0, -0.3, 0.8])
    const hip = add('Hip' + side, waist, [s * 0.45, -0.2, 0])
    const knee = add('Knee' + side, hip, [0, -0.9, 0])
    add('Foot' + side, knee, [0, -1.0, 0.05])
  }
  return finalizeRig(root, mesh, byName, bones, anchors, opts)
}

function buildZeongRig(opts = { emptyPoses: true }) {
  const { root, mesh, byName, bones, anchors, add, anchor } = createRigBuilder()
  const unit = add('Unit', mesh)
  const torso = add('Torso', unit, [0, 1.2, 0])
  add('Head', torso, [0, 0.9, 0.1])
  anchor('chest', torso, [0, 0.2, 0.7])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    const arm = add('Arm' + side, torso, [s * 1.15, 0.15, 0])
    const elbow = add('Elbow' + side, arm, [0, -0.9, 0])
    const hand = add('Hand' + side, elbow, [0, -0.95, 0])
    anchor('gun' + side, hand, [0, -0.4, 0.6])
  }
  return finalizeRig(root, mesh, byName, bones, anchors, opts)
}

function buildMinimalUnitRig() {
  const { root, mesh, byName, bones, anchors, add, anchor } = createRigBuilder()
  const unit = add('Unit', mesh)
  anchor('chest', unit, [0, 0, 0.5])
  return finalizeRig(root, mesh, byName, bones, anchors, { emptyPoses: true })
}

function assertAllFinite(bones, label) {
  for (const b of bones) {
    for (const v of [
      b.position.x, b.position.y, b.position.z,
      b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w,
      b.scale.x, b.scale.y, b.scale.z
    ]) {
      assert.ok(Number.isFinite(v), `${label}: bone ${b.name} has non-finite transform`)
    }
  }
}

const makePlayer = (id, rigOverrides = {}) => ({
  id, hp: 100, x: 0, y: 4, z: 0, vx: 6, vy: 1, vz: -12, yaw: 0.2, pitch: -0.1,
  dashing: true, target: -1, ammo: 8, weapon: 2, sp: 100, ...rigOverrides
})

test('aim-joints and aim-registered work safely on Strike Freedom, Destiny Trio, Zeong, and minimal Unit rigs', () => {
  const rigs = [
    ['strike-freedom', buildStrikeFreedomRig()],
    ['destiny-trio', buildDestinyTrioRig()],
    ['zeong', buildZeongRig()],
    ['minimal-unit', buildMinimalUnitRig()]
  ]
  const solver = sightJoints()
  const focus = new T.Vector3(2, 5, -35)
  const targets = [new T.Vector3(4, 6, -30)]

  for (const [label, rig] of rigs) {
    // Test chest-cannon core aim (w=8) where ancestor pelvis vs child pelvis matters.
    rig.mesh.userData.cue = { weapon: 8, key: 'chest', elapsed: 0.05, weight: 1, commit: 1 }
    rig.root.updateMatrixWorld(true)
    const waistBefore = rig.byName.Waist?.position.clone()
    const unitBefore = rig.byName.Unit?.position.clone()

    assert.doesNotThrow(() => solver.pose(rig, targets, focus, false, 1, 1 / 60), label)
    assertAllFinite(rig.bones, `aim-joints:${label}`)

    // On Unit/Waist/Torso rigs, core aim must NOT corrupt ancestor Waist/Unit positions.
    if (label === 'destiny-trio') {
      assert.ok(rig.byName.Waist.position.distanceTo(waistBefore) < 1e-9, 'destiny Waist must stay uncorrupted by core aim')
      assert.ok(rig.byName.Unit.position.distanceTo(unitBefore) < 1e-9, 'destiny Unit must stay uncorrupted by core aim')
    }
    if (label === 'zeong' || label === 'minimal-unit') {
      assert.ok(rig.byName.Unit.position.distanceTo(unitBefore) < 1e-9, `${label} Unit must stay uncorrupted by core aim`)
    }
  }

  // aimRegistered across mixed fleet containing all rigs + an unready rig.
  const unready = buildMinimalUnitRig()
  delete unready.byName.Unit
  const fleetMap = new Map(rigs.map(([, r], i) => [i, r]))
  fleetMap.set(99, unready)
  const fleet = { pilot: id => fleetMap.get(id) ?? null, anchor: () => new T.Vector3() }
  const register = aimRegistered(fleet)
  const players = [makePlayer(0), makePlayer(1), makePlayer(2), makePlayer(3), makePlayer(99)]
  const me = players[0]
  assert.doesNotThrow(() => register(me, { players }, [{ type: 'shot', id: 1, weapon: 2, target: -1, x: 1, y: 5, z: -20 }], 1 / 60, false))
  for (const [label, rig] of rigs) assertAllFinite(rig.bones, `aim-registered:${label}`)
})

test('locomotion and locomotion-pose handle legacy Freedom, Destiny Trio, and legless Zeong cleanly', () => {
  // Legacy Strike Freedom still returns null if asset.poses.fly is missing.
  const sfNoFly = buildStrikeFreedomRig({ emptyPoses: true })
  assert.equal(locomotion(sfNoFly, sfNoFly.asset), null)

  // Unready rig returns null cleanly.
  assert.equal(locomotion({ byName: {}, mesh: new T.Group(), root: new T.Group() }, {}), null)

  const state = { damageChunks: null, airspace: null }
  const cases = [
    ['strike-freedom', buildStrikeFreedomRig()],
    ['destiny-trio', buildDestinyTrioRig()],
    ['zeong', buildZeongRig()]
  ]

  for (const [label, rig] of cases) {
    const loco = locomotion(rig, rig.asset)
    assert.ok(loco, `${label}: locomotion must initialize`)
    const p = makePlayer(0)
    const unitQuatBefore = rig.byName.Unit?.quaternion.clone()
    assert.doesNotThrow(() => {
      loco.update(p, state, 1 / 60, 0.25, { hero: true })
      p.y = 12
      p.vy = 5
      p.dashing = true
      loco.update(p, state, 1 / 60, 0.5, { hero: true })
      loco.reset()
    }, label)
    assertAllFinite(rig.bones, `locomotion:${label}`)

    // Direct poseLayers check with airborne flight + emote layers.
    const layers = poseLayers(rig, rig.asset)
    const m = {
      free: 1, action: 0, release: 0, run: 0, air: 1, drive: 0.8, bank: 0.35,
      brake: 0.1, liftOff: 0.2, steer: 0.3, swing: 0.4, lag: 0.25, climb: 0.1, height: 10, open: 0.2
    }
    assert.doesNotThrow(() => layers(p, m), `poseLayers:${label}`)
    assertAllFinite(rig.bones, `poseLayers:${label}`)

    if (label === 'destiny-trio') {
      assert.ok(rig.byName.KneeL.quaternion.angleTo(new T.Quaternion()) > 1e-4, 'destiny KneeL should flex during flight')
      assert.ok(rig.byName.Head.quaternion.angleTo(new T.Quaternion()) > 1e-4, 'destiny Head should track aim lag')
    }
    if (label === 'zeong' && unitQuatBefore) {
      assert.ok(rig.byName.Unit.quaternion.angleTo(unitQuatBefore) < 1e-9, 'legless zeong Unit root must not be twisted by leg layer')
      assert.ok(rig.byName.Head.quaternion.angleTo(new T.Quaternion()) > 1e-4, 'zeong Head should still track aim lag')
    }
  }
})

test('first-person runs safely on Strike Freedom, Destiny Trio, and legless Zeong rigs', () => {
  const sf = buildStrikeFreedomRig()
  const des = buildDestinyTrioRig()
  const zeo = buildZeongRig()
  const rigs = [sf, des, zeo]
  const world = new T.Scene()
  const camera = new T.PerspectiveCamera(68, 16 / 9, 0.08, 300)
  camera.position.set(0, 4, 10)
  camera.updateMatrixWorld(true)
  const renderer = { autoClear: true, clearDepth() {}, render() {} }
  const fleet = { pilot: id => rigs[id] ?? null, anchor: () => null }
  const fp = firstPerson(world, rigs.map(r => r.asset), fleet)

  // Missing pilot must be a safe no-op.
  assert.doesNotThrow(() => fp.update(true, makePlayer(99), [], 1 / 60, 0, camera, {}, false, []))

  for (let id = 0; id < rigs.length; id++) {
    // Also verify missing gear.panels does not crash non-legacy rigs.
    if (id > 0) delete rigs[id].mesh.userData.gear.panels
    assert.doesNotThrow(() => {
      fp.update(true, makePlayer(id), [], 1 / 60, 0.1 * id, camera, {}, false, [])
      fp.render(renderer, camera)
    }, `first-person rig #${id}`)
  }
})

test('emote-poses animate all 8 emotes cleanly on Strike Freedom, Destiny Trio, and legless Zeong', () => {
  for (const id of EMOTE_IDS) {
    // Strike Freedom
    const sf = buildStrikeFreedomRig()
    assert.equal(applyEmotePose(sf.byName, id, 0.8, 1, { ultPct: 100 }), true)
    assertAllFinite(sf.bones, `emote-sf:${id}`)

    // Destiny Trio (Contract v1 bone names)
    const des = buildDestinyTrioRig()
    const desArmBefore = des.byName.ArmR.quaternion.clone()
    const desKneeBefore = des.byName.KneeR.quaternion.clone()
    const desHeadBefore = des.byName.Head.quaternion.clone()
    assert.equal(applyEmotePose(des.byName, id, 0.8, 1, { ultPct: 100 }), true)
    assertAllFinite(des.bones, `emote-destiny:${id}`)
    assert.ok(des.byName.ArmR.quaternion.angleTo(desArmBefore) > 0.05, `destiny ${id} should pose ArmR`)
    assert.ok(des.byName.KneeR.quaternion.angleTo(desKneeBefore) > 0.05, `destiny ${id} should pose KneeR`)
    assert.ok(des.byName.Head.quaternion.angleTo(desHeadBefore) > 1e-4, `destiny ${id} should pose Head`)

    // Legless Zeong (arms + torso + head animate; Unit root untouched)
    const zeo = buildZeongRig()
    const zeoUnitBefore = zeo.byName.Unit.quaternion.clone()
    const zeoArmBefore = zeo.byName.ArmR.quaternion.clone()
    assert.equal(applyEmotePose(zeo.byName, id, 0.8, 1, { ultPct: 100 }), true)
    assertAllFinite(zeo.bones, `emote-zeong:${id}`)
    assert.ok(zeo.byName.ArmR.quaternion.angleTo(zeoArmBefore) > 0.05, `zeong ${id} should pose ArmR`)
    assert.ok(zeo.byName.Unit.quaternion.angleTo(zeoUnitBefore) < 1e-9, `zeong ${id} must leave Unit root untouched when legless`)
  }
})
