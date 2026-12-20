import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import {
  EMOTE_CATALOG,
  EMOTE_BY_ID,
  EMOTE_IDS,
  EMOTE_BONE_GROUPS,
  isShowcaseEmote,
  emoteDuration,
  emoteDurationMs,
  emoteWeightCurve,
  applyEmotePose,
  applyEmoteWings
} from './emote-poses.mjs'
import { suit } from './model.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { poseLayers } from './locomotion-pose.mjs'

function buildStrikeFreedomSkeleton() {
  const root = new T.Group()
  const nodes = {}
  const bones = []
  const add = (name, parent, pos = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(...pos)
    b.quaternion.set(...q).normalize()
    b.scale.set(...s)
    parent.add(b)
    nodes[name] = b
    bones.push(b)
    return b
  }

  const body = add('ZGMF-X20A', root, [0, 0, 0])
  add('Helmet', body, [0, 1.594, 0.215])
  const pelvis = add('Pelvis', body, [0, -0.846, -0.025])
  const backpack = add('Backpack', body, [0, 0.054, -0.759])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    add('Shoulder.' + side, body, [s * 1.173, 0.222, -0.056])
    const upper = add('Upper arm.' + side, body, [s * 1.31, 0.047, 0.041])
    const elbow = add('Elbow.' + side, upper, [0, -0.882, 0])
    const guard = add('Guard.' + side, elbow, [0, -0.073, 0.229])
    add('Halo.' + side, guard, [0, -0.281, 0.236], [0, 0, 0, 1], [0.0001, 0.0001, 0.0001])
    const wrist = add('Wrist.' + side, elbow, [0, -1.034, 0])
    add('Set.' + side, wrist, [0, -0.239, 0.195])
    const petal = add('Petal.' + side, wrist, [0, -0.239, 0.195])
    add('Bloom.' + side, petal, [0, 0.44, 0])
    for (let f = 1; f <= 5; f++) {
      let parent = wrist
      for (let j = 1; j <= 3; j++) {
        parent = add(`Finger ${f}.${j}.${side}`, parent, [0, -0.1, 0])
      }
    }
    const thigh = add('Thigh.' + side, pelvis, [s * 0.542, -0.349, -0.095])
    const knee = add('Knee.' + side, thigh, [0, -0.903, 0])
    add('Ankle.' + side, knee, [0, -1.224, 0.021])
    add('Skirt.' + side, pelvis, [0, 0, 0.107])
    add('Rear flap.' + side, pelvis, [0, 0, 0.035])
    const dorsal = add('Dorsal.' + side, backpack, [s * 1.203, 0.285, -1.536])
    const leaf0 = add('Leaf0.' + side, dorsal, [0, 0, 0.362])
    const leaf1 = add('Leaf1.' + side, dorsal, [0, 0, -0.362])
    add('Crest0.' + side, leaf0)
    add('Crest1.' + side, leaf1)
    for (let i = 0; i < 4; i++) {
      const fan = add(`Fan${i}.${side}`, i < 2 ? leaf0 : leaf1, [0, 0.395, 0])
      add(`Plume${i}.${side}`, fan, [0, 1.326, 0])
      add(`Veil${i}.${side}`, fan, [0, 1.078, 0], [0, 0, 0, 1], [0, 0, 0])
    }
  }
  root.updateMatrixWorld(true)
  return { root, nodes, bones }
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

function worldPos(node) {
  return new T.Vector3().setFromMatrixPosition(node.matrixWorld)
}

function poseFingerprint(nodes) {
  const keys = [
    'ZGMF-X20A', 'Helmet',
    'Upper arm.R', 'Elbow.R', 'Upper arm.L', 'Elbow.L',
    'Thigh.R', 'Knee.R', 'Dorsal.L', 'Leaf0.L', 'Leaf1.L', 'Fan0.L'
  ]
  return keys.map(k => nodes[k].quaternion.clone())
}

function poseDistance(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i].angleTo(b[i])
  return sum
}

test('EMOTE_CATALOG exports all 8 OW emotes with showcase durations and smooth weight curve', () => {
  assert.equal(EMOTE_CATALOG.length, 8)
  assert.deepEqual([...EMOTE_IDS], ['hello', 'salute', 'thanks', 'understood', 'group', 'heal', 'ult', 'gg'])
  assert.ok(EMOTE_BONE_GROUPS.wings.includes('Dorsal.L'))
  assert.ok(EMOTE_BONE_GROUPS.wings.includes('Leaf0.L'))
  assert.ok(EMOTE_BONE_GROUPS.wings.includes('Fan3.R'))

  for (const entry of EMOTE_CATALOG) {
    assert.equal(EMOTE_BY_ID[entry.id], entry)
    assert.ok(entry.label.length > 0 && entry.zhLabel.length > 0)
    if (entry.id === 'salute' || entry.id === 'gg') {
      assert.equal(entry.kind, 'showcase')
      assert.equal(isShowcaseEmote(entry.id), true)
      assert.equal(emoteDuration(entry.id), 3.8)
      assert.equal(emoteDurationMs(entry.id), 3800)
    } else {
      assert.equal(entry.kind, 'comm')
      assert.equal(isShowcaseEmote(entry.id), false)
      assert.equal(emoteDuration(entry.id), 2.8)
      assert.equal(emoteDurationMs(entry.id), 2800)
    }
  }

  assert.equal(isShowcaseEmote('unknown'), false)
  assert.equal(emoteWeightCurve(-0.1, 2.8), 0)
  assert.equal(emoteWeightCurve(0, 2.8), 0)
  assert.equal(emoteWeightCurve(2.8, 2.8), 0)
  assert.equal(emoteWeightCurve(NaN, 2.8), 0)

  const wIn1 = emoteWeightCurve(0.06, 'hello')
  const wIn2 = emoteWeightCurve(0.14, 'hello')
  const wHold = emoteWeightCurve(1.0, 'hello')
  const wOut1 = emoteWeightCurve(2.55, 'hello')
  const wOut2 = emoteWeightCurve(2.72, 'hello')
  assert.ok(wIn1 > 0 && wIn2 > wIn1 && wHold === 1)
  assert.ok(wOut1 < 1 && wOut2 < wOut1 && wOut2 > 0)

  // Showcase emotes stay at full weight well past 2.8s and fade cleanly near 3.8s
  assert.equal(emoteWeightCurve(3.1, 'salute'), 1)
  assert.ok(emoteWeightCurve(3.6, 'salute') > 0 && emoteWeightCurve(3.6, 'salute') < 1)
  assert.equal(emoteWeightCurve(3.85, 'salute'), 0)
})

test('all 8 emotes produce distinct, deterministic 3D full-body + Super DRAGOON silhouettes with zero NaN and untouched Halo/Guard', () => {
  const fingerprints = {}

  for (const em of EMOTE_CATALOG) {
    const samples = [0.12, 0.55, 0.9, 1.5, 2.3, em.durationSec - 0.12]
    for (const t of samples) {
      for (const opts of [
        { hideProps: true, ultPct: 100, onGround: false, reduced: false },
        { hideProps: false, ultPct: 30, onGround: true, reduced: true }
      ]) {
        const { root, nodes, bones } = buildStrikeFreedomSkeleton()
        const beforeHaloL = nodes['Halo.L'].scale.clone()
        const beforeGuardL = nodes['Guard.L'].quaternion.clone()
        const w = emoteWeightCurve(t, em.durationSec)
        const applied = applyEmotePose(nodes, em.id, t, w, opts)
        assert.equal(applied, true)
        root.updateMatrixWorld(true)
        assertAllFinite(bones, `${em.id} t=${t}`)

        // HARD INVARIANT: Halo and Guard are never altered by emote choreography
        assert.ok(nodes['Halo.L'].scale.distanceTo(beforeHaloL) < 1e-9, `${em.id} must not alter Halo.L`)
        assert.ok(nodes['Guard.L'].quaternion.angleTo(beforeGuardL) < 1e-9, `${em.id} must not alter Guard.L`)

        if (opts.hideProps === false) {
          assert.equal(nodes['Set.L'].scale.x, 1, `${em.id} hideProps:false must leave Set.L untouched`)
          assert.equal(nodes['Set.R'].scale.x, 1, `${em.id} hideProps:false must leave Set.R untouched`)
        } else if (w > 0.7) {
          assert.ok(nodes['Set.L'].scale.x < 0.002, `${em.id} hideProps:true must hide Set.L to prevent hip/thigh clipping`)
          assert.ok(nodes['Set.R'].scale.x < 0.002, `${em.id} hideProps:true must hide Set.R to prevent helmet/chest clipping`)
        }
      }
    }

    // Determinism check: two fresh rigs at identical elapsed produce bit-identical bone transforms
    const a = buildStrikeFreedomSkeleton()
    const b = buildStrikeFreedomSkeleton()
    applyEmotePose(a.nodes, em.id, 0.85, 1, { ultPct: 100 })
    applyEmotePose(b.nodes, em.id, 0.85, 1, { ultPct: 100 })
    const fpA = poseFingerprint(a.nodes)
    const fpB = poseFingerprint(b.nodes)
    for (let k = 0; k < fpA.length; k++) {
      assert.ok(
        Math.abs(fpA[k].x - fpB[k].x) < 1e-12 &&
        Math.abs(fpA[k].y - fpB[k].y) < 1e-12 &&
        Math.abs(fpA[k].z - fpB[k].z) < 1e-12 &&
        Math.abs(fpA[k].w - fpB[k].w) < 1e-12,
        `${em.id} bone #${k} must be deterministic`
      )
    }
    fingerprints[em.id] = fpA
  }

  // Every single pair of the 8 emotes must be unmistakably distinct
  for (let i = 0; i < EMOTE_IDS.length; i++) {
    for (let j = i + 1; j < EMOTE_IDS.length; j++) {
      const idA = EMOTE_IDS[i]
      const idB = EMOTE_IDS[j]
      const diff = poseDistance(fingerprints[idA], fingerprints[idB])
      assert.ok(diff > 1.2, `Emotes ${idA} and ${idB} must have distinct full-body silhouettes, got total angle diff ${diff.toFixed(2)} rad`)
    }
  }
})

test('each of the 8 emotes hits its signature Gundam SEED × Overwatch 2 silhouette and motion beats', () => {
  const sample = (id, t, opts = {}) => {
    const { root, nodes } = buildStrikeFreedomSkeleton()
    applyEmotePose(nodes, id, t, 1, opts)
    root.updateMatrixWorld(true)
    return { root, nodes }
  }

  // 1. hello: right wrist high above shoulder + waving across time + left hand low near hip
  const h1 = sample('hello', 0.55)
  const h2 = sample('hello', 0.90)
  const hWr1 = worldPos(h1.nodes['Wrist.R'])
  const hWr2 = worldPos(h2.nodes['Wrist.R'])
  assert.ok(hWr1.y > 1.45, `hello must raise right wrist high overhead, got y=${hWr1.y.toFixed(2)}`)
  assert.ok(hWr1.distanceTo(hWr2) > 0.35, `hello must wave right hand vigorously across time, got delta=${hWr1.distanceTo(hWr2).toFixed(2)}`)
  assert.ok(worldPos(h1.nodes['Wrist.L']).y < -1.0, 'hello left arm should rest poised near hip')

  // 2. salute: right wrist crisp near right V-fin temple, left arm disciplined down, V-crest wings
  const sal = sample('salute', 0.85)
  const salWr = worldPos(sal.nodes['Wrist.R'])
  const salWl = worldPos(sal.nodes['Wrist.L'])
  assert.ok(salWr.y > 1.35 && salWr.x < -0.7 && salWr.x > -1.4, `salute right wrist must frame right temple cleanly, got ${salWr.toArray()}`)
  assert.ok(salWl.y < -1.2, `salute left arm must stand disciplined at side, got y=${salWl.y.toFixed(2)}`)
  assert.ok(Math.abs(sal.nodes['Leaf0.L'].rotation.z) < 1.3, 'salute wings must flare cleanly into V-crest')

  // 3. thanks: deep forward gratitude bow + wings folding inward
  const thx = sample('thanks', 1.1)
  const thxBodyE = new T.Euler().setFromQuaternion(thx.nodes['ZGMF-X20A'].quaternion, 'YXZ')
  assert.ok(thxBodyE.x > 0.4, `thanks must bow torso forward (~28 deg), got rx=${thxBodyE.x.toFixed(2)}`)
  assert.ok(thx.nodes['Dorsal.L'].rotation.y > 0.55, 'thanks wings must fold humbly inward')
  assert.ok(Math.abs(thx.nodes['Leaf0.L'].rotation.z) > 2.2, 'thanks upper wing leaves must tuck down in humility')

  // 4. understood: decisive head nod + sharp right forearm raise then crisp snap down
  const uNod = sample('understood', 0.39)
  const uRaise = sample('understood', 0.65)
  const uSnap = sample('understood', 1.75)
  const uHeadE = new T.Euler().setFromQuaternion(uNod.nodes.Helmet.quaternion, 'YXZ')
  assert.ok(uHeadE.x > 0.25, `understood must perform decisive head nod, got rx=${uHeadE.x.toFixed(2)}`)
  assert.ok(worldPos(uRaise.nodes['Wrist.R']).y > worldPos(uSnap.nodes['Wrist.R']).y + 0.8,
    'understood must raise right forearm sharply then snap crisply down')

  // 5. group: right wrist punched straight skyward + skyward wing beacon
  const grp = sample('group', 0.48)
  const grpWr = worldPos(grp.nodes['Wrist.R'])
  assert.ok(grpWr.y > 1.7, `group rally must thrust right fist high skyward, got y=${grpWr.y.toFixed(2)}`)
  assert.ok(Math.abs(grp.nodes['Leaf0.L'].rotation.z) < 0.95, 'group must flare wings high skyward as rally beacon')

  // 6. heal: raised open LEFT palm beacon + tightly folded protective wings
  const heal = sample('heal', 0.75)
  const healWl = worldPos(heal.nodes['Wrist.L'])
  const healWr = worldPos(heal.nodes['Wrist.R'])
  assert.ok(healWl.y > 1.15, `heal must raise open left hand beacon, got y=${healWl.y.toFixed(2)}`)
  assert.ok(healWr.y < 0.1, 'heal right arm must brace across chest')
  assert.ok(heal.nodes['Dorsal.L'].rotation.y > 0.65, 'heal wings must pull tightly in for protection')

  // 7. ult: symmetric wide HiMAT power stance, stronger flare when ultPct >= 85
  const ultLow = sample('ult', 0.95, { ultPct: 25 })
  const ultHigh = sample('ult', 0.95, { ultPct: 100 })
  assert.ok(Math.abs(worldPos(ultHigh.nodes['Wrist.L']).x) > 2.2, 'ult must sweep arms boldly outward')
  assert.ok(Math.abs(worldPos(ultHigh.nodes['Wrist.R']).x) > 2.2, 'ult must sweep both arms symmetrically')
  assert.ok(Math.abs(ultHigh.nodes['Leaf0.L'].rotation.z) < Math.abs(ultLow.nodes['Leaf0.L'].rotation.z) - 0.05,
    'ult >= 85% must flare Super DRAGOON wings wider than low ult charge')
  assert.ok(ultHigh.nodes['Fan0.L'].rotation.z > ultLow.nodes['Fan0.L'].rotation.z + 0.02,
    'ult >= 85% must fan DRAGOON binders wider')

  // 8. gg: dual-arm overhead V-cheer + triumphant leg tuck + panoramic wing celebration wave
  const gg1 = sample('gg', 0.85)
  const gg2 = sample('gg', 1.25)
  assert.ok(worldPos(gg1.nodes['Wrist.L']).y > 1.45 && worldPos(gg1.nodes['Wrist.R']).y > 1.45,
    'gg must raise both arms overhead in triumphant victory V')
  assert.ok(gg1.nodes['Knee.R'].rotation.x > 0.85, 'gg aerial stance must include triumphant knee tuck')
  assert.ok(gg1.nodes['Fan0.L'].quaternion.angleTo(gg2.nodes['Fan0.L'].quaternion) > 0.04,
    'gg wings must ripple dynamically over time')
})

test('sortiePose + locomotion-pose preserve emote arms, legs, and Super DRAGOON wings and cancel at 0ms on combat/guard/spawn', () => {
  globalThis.innerWidth = 1280
  globalThis.innerHeight = 720
  const links = []
  const rest = []
  const byIdx = {}
  const add = (name, parentName, p = [0, 0, 0]) => {
    const idx = links.length
    links.push([name, parentName == null ? -1 : byIdx[parentName]])
    byIdx[name] = idx
    rest.push({ p: new T.Vector3(...p), q: new T.Quaternion(), s: new T.Vector3(1, 1, 1) })
  }
  add('ZGMF-X20A', null)
  add('Helmet', 'ZGMF-X20A', [0, 1.594, 0.215])
  add('Pelvis', 'ZGMF-X20A', [0, -0.846, -0.025])
  add('Backpack', 'ZGMF-X20A', [0, 0.054, -0.759])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    add('Shoulder.' + side, 'ZGMF-X20A', [s * 1.173, 0.222, -0.056])
    add('Upper arm.' + side, 'ZGMF-X20A', [s * 1.31, 0.047, 0.041])
    add('Elbow.' + side, 'Upper arm.' + side, [0, -0.882, 0])
    add('Guard.' + side, 'Elbow.' + side, [0, -0.073, 0.229])
    add('Halo.' + side, 'Guard.' + side, [0, -0.281, 0.236])
    add('Wrist.' + side, 'Elbow.' + side, [0, -1.034, 0])
    add('Set.' + side, 'Wrist.' + side, [0, -0.239, 0.195])
    add('Slide.' + side, 'Set.' + side, [0, 1.8, -0.2])
    add('Clasp.' + side, 'Set.' + side, [0, 0.4, 0])
    add('Extension.' + side, 'Set.' + side, [0, 2.2, 0])
    add('Petal.' + side, 'Wrist.' + side, [0, -0.1, 0])
    add('Bloom.' + side, 'Petal.' + side, [0, 0.1, 0])
    add('Trim.' + side, 'Pelvis', [s * 0.6, 0, 0])
    add('Binder.' + side, 'Pelvis', [s * 0.7, 0, -0.1])
    add('Cameo.' + side, 'Binder.' + side)
    add('Sash.' + side, 'Pelvis', [s * 0.65, -0.2, 0.1])
    add('Offset.' + side, 'Sash.' + side, [0, -0.52, 0])
    add('Thigh.' + side, 'Pelvis', [s * 0.542, -0.349, -0.095])
    add('Knee.' + side, 'Thigh.' + side, [0, -0.903, 0])
    add('Ankle.' + side, 'Knee.' + side, [0, -1.224, 0.021])
    add('Skirt.' + side, 'Pelvis', [0, 0, 0.107])
    add('Rear flap.' + side, 'Pelvis', [0, 0, 0.035])
    add('Dorsal.' + side, 'Backpack', [s * 1.203, 0.285, -1.536])
    add('Leaf0.' + side, 'Dorsal.' + side, [0, 0, 0.362])
    add('Leaf1.' + side, 'Dorsal.' + side, [0, 0, -0.362])
    add('Crest0.' + side, 'Leaf0.' + side)
    add('Crest1.' + side, 'Leaf1.' + side)
    for (let i = 0; i < 4; i++) {
      add('Fan' + i + '.' + side, i < 2 ? 'Leaf0.' + side : 'Leaf1.' + side, [0, 0.395, 0])
      add('Plume' + i + '.' + side, 'Fan' + i + '.' + side, [0, 1.326, 0])
      add('Veil' + i + '.' + side, 'Fan' + i + '.' + side, [0, 1.078, 0])
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  const clone = () => rest.map(v => ({ p: v.p.clone(), q: v.q.clone(), s: v.s.clone() }))
  const asset = {
    links, top: 3.424, bottom: -4.791, hasFinish: false,
    lod: [geo, geo, geo, geo],
    poses: { rest: clone(), bind: clone(), aim: clone(), fly: clone() },
    motion: {}
  }

  const rig = suit(asset, false)
  const pose = sortiePose(rig, asset)
  const paintLoco = poseLayers(rig, asset)
  const p = { id: 0, weapon: 2, guard: 0, passiveShield: 0, shield: 0, stow: false, pitch: 0.3, yaw: 0, hp: 420, sp: 100, emote: 'gg', emoteElapsed: 3.1 }

  // Showcase emote stays active at 3.1s (past 2.8s comm duration!) and locomotion must preserve arms, legs, AND wings
  pose.animate(p, 1 / 60, 0.5, false, 0, 0, 0, 0, 0, false)
  assert.equal(rig.mesh.userData.gear.emote, 'gg')
  assert.equal(rig.mesh.userData.gear.emoting, 1)

  const beforeArmR = rig.byName['Upper arm.R'].quaternion.clone()
  const beforeKneeR = rig.byName['Knee.R'].quaternion.clone()
  const beforeLeaf0 = rig.byName['Leaf0.L'].quaternion.clone()
  const beforeDorsal = rig.byName['Dorsal.L'].quaternion.clone()

  paintLoco(p, {
    free: 1, action: 0, release: 0, run: 0, air: 1, drive: 0.9, bank: 0.5, brake: 0.3,
    liftOff: 0.4, steer: 0.4, swing: 0.6, lag: 0.35, climb: 0.2, height: 12, open: 0
  })

  assert.ok(beforeArmR.angleTo(rig.byName['Upper arm.R'].quaternion) < 1e-6, 'locomotion must not overwrite emote arms')
  assert.ok(beforeKneeR.angleTo(rig.byName['Knee.R'].quaternion) < 1e-6, 'locomotion must not overwrite emote flight legs')
  assert.ok(beforeLeaf0.angleTo(rig.byName['Leaf0.L'].quaternion) < 1e-6, 'locomotion must not overwrite emote Super DRAGOON wing leaves')
  assert.ok(beforeDorsal.angleTo(rig.byName['Dorsal.L'].quaternion) < 1e-6, 'locomotion must not overwrite emote Dorsal sweep')

  // Firing shot event cancels emote at 0ms on the exact frame
  pose.event({ type: 'shot', id: 0, weapon: 2, hand: 1 }, p, [p], false)
  pose.animate(p, 1 / 60, 0.52, false, 0, 0, 0, 0, 0, false)
  assert.equal(rig.mesh.userData.gear.emote, null)
  assert.equal(rig.mesh.userData.gear.emoting, 0)

  // applyEmoteWings returns false cleanly for invalid/zero weight inputs
  assert.equal(applyEmoteWings(rig.byName, 'invalid', 0.5, 1), false)
  assert.equal(applyEmoteWings(rig.byName, 'ult', 0.5, 0), false)

  rig.dispose()
})
