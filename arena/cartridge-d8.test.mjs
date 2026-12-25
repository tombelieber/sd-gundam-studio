import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import {
  StatusEffectRegistry,
  STATUS_BIT,
  computeDamageState,
  computeHitImpulseDir,
  computeStatusBits,
  packHitImpulseDir,
  resolveInstCondition,
  unpackHitImpulseDir,
} from './status-registry.mjs'
import {
  validateCartridgeSpecV2,
  REQUIRED_CARTRIDGE_LOCALES,
  resolveCartridgeLocaleName,
} from './cartridge-format.mjs'
import {
  createCartridgePlayer,
  computeWingEmissionWeights,
  stepStagedPodRailDeploy,
} from './cartridge-player.mjs'
import { createDamageVfxPool, resolveVfxBinding, resolveWingEmissionNodes } from './vfx-blocks.mjs'
import { muzzle, impact } from './audio-weapons.mjs'
import {
  FRAME_HEADER_FLOATS,
  PLAYER_STRIDE,
  packFrameSnapshot,
  unpackFrameSnapshot,
} from './render-worker-protocol.mjs'
import { suit, enamel } from './model.mjs'
import { resolveUnitSpec, resolveUnitHideIn1P, resolveUnitAttachmentState, resolveUnitActionTimeline } from './unit-kit-resolver.mjs'

function makeSyntheticCartridgeAsset(spec) {
  const names = [
    ['Unit', -1],
    ['Torso', 0],
    ['Head', 1],
    ['Eye1P', 2],
    ['ArmL', 1],
    ['HandL', 4],
    ['ArmR', 1],
    ['HandR', 6],
    ['Shield', 4],
    ['DamageVent0', 1],
    ['DamageVent1', 1],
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

test('D2+D7: all 4 units/*/unit.spec.json satisfy Cartridge v2 (7 locales, sockets, 60Hz actionTimeline, D8)', () => {
  for (const slug of ['strike-freedom', 'destiny', 'infinite-justice', 'legend']) {
    const raw = fs.readFileSync(path.resolve('units', slug, 'unit.spec.json'), 'utf8')
    const spec = JSON.parse(raw)
    const res = validateCartridgeSpecV2(spec)
    assert.equal(res.ok, true, `${slug} invalid: ${res.errors.join('; ')}`)
    for (const loc of REQUIRED_CARTRIDGE_LOCALES) {
      assert.ok(resolveCartridgeLocaleName(spec, loc).length > 0, `${slug} missing ${loc} name`)
    }
    assert.ok(resolveUnitHideIn1P(spec.unitId).length > 0)
    assert.ok(Object.keys(resolveUnitActionTimeline(spec.unitId)).length > 0)
    assert.ok(resolveUnitAttachmentState(spec.unitId, spec.forms[0].id, 1))
  }
})

test('D5: audio-weapons and vfx-blocks read purely from Cartridge data', () => {
  for (const unitId of [0, 1, 2, 3]) {
    const spec = resolveUnitSpec(unitId)
    assert.ok(muzzle({ type: 'shot', unit: unitId, weapon: 1 }), `unit ${unitId} rifle muzzle`)
    assert.ok(impact({ unit: unitId, weapon: 1 }), `unit ${unitId} rifle impact`)
    assert.ok(resolveVfxBinding(spec, 'rifle'), `unit ${unitId} rifle vfx binding`)
    assert.ok(resolveVfxBinding(spec, 'damage'), `unit ${unitId} damage vfx binding`)
  }
  const pool = createDamageVfxPool(new T.Scene())
  pool.spawnSpark(0, 2, 0, '#ffaa44', 4)
  pool.spawnSmoke(0, 2.2, 0, 0.08)
  const res = pool.step(1 / 60)
  assert.equal(res.aliveSparks, 4)
  assert.equal(res.aliveSmoke, 1)
  pool.dispose()
})

test('D6+D8: cartridge-player 4-layer mixer handles staged deploy, directional flinch, guard recoil, knockdown, partBreak & instCondition', () => {
  const ij = resolveUnitSpec(2)
  const asset = makeSyntheticCartridgeAsset(ij)
  const rig = suit(asset, false)
  const player = createCartridgePlayer(rig, asset)
  const wingNodes = resolveWingEmissionNodes(rig.byName, ij)
  assert.equal(wingNodes.length, 2)

  // Staged deploy (zero 1-frame pop)
  const s1 = stepStagedPodRailDeploy(0, 1, 0.15)
  assert.ok(s1.stage > 0 && s1.stage < 1 && s1.podSlide > s1.wingEmit)
  const ww = computeWingEmissionWeights(0.65, 8)
  assert.ok(ww[0] > ww[7])

  // Directional flinch + part break + Tier 2 damage
  const p = {
    id: 0, unit: 2, hp: 100, maxHp: 450, weapon: 1, mobilityMode: 0,
    guard: 0, passiveShield: 0, partBreakMask: 1,
    statusBits: 1 << STATUS_BIT.OVERDRIVE,
    hitImpulseDir: packHitImpulseDir(1, 0, 0.5),
  }
  player.event({ type: 'hit', id: 1, target: 0, hitImpulseDir: p.hitImpulseDir, blocked: false }, p)
  const out = player.animate(p, 1 / 60, 0.5, false, 0, 0, 0, 0, 0, false)
  assert.ok(out.hit > 0)
  assert.equal(rig.byName.Shield.scale.x, 0.0001, 'partBreakMask bit 0 hides Shield node')
  assert.equal(rig.mesh.userData.gear.damageTier, 2)
  assert.equal(rig.mesh.userData.gear.damageSparks, true)
  assert.equal(rig.mesh.userData.gear.damageSmoke, true)
  assert.ok(rig.mat.userData.uInstCondition.value.y > 0.7, 'Tier 2 damageWear bound to shader uniform')
  assert.ok(rig.mat.userData.uInstCondition.value.z > 0.5, 'OVERDRIVE glow bound to shader uniform')

  // Guard recoil & knockdown
  player.event({ type: 'hit', id: 1, target: 0, blocked: true }, p)
  p.statusBits |= 1 << STATUS_BIT.KNOCKDOWN
  const outKd = player.animate(p, 1 / 60, 0.55, false, 0, 0, 0, 0, 0, false)
  assert.ok(outKd.pulse > 0)
  rig.dispose()
})

test('D8: StatusEffectRegistry open bits 10..31, 3-tier damageWear, hitImpulseDir & PLAYER_STRIDE 52 round-trip', () => {
  // Open registration (Phase-Shift / Trans-Am / custom) without touching engine shaders
  const rec = StatusEffectRegistry.register('TEST_TRANS_AM', { emissiveRgb: [1, 0.12, 0.3], intensity: 0.95 })
  assert.ok(rec.bit >= 10 && rec.bit < 32)
  try {
    const bits = computeStatusBits({ overdrive: 1, shieldBroken: true, statusBits: 1 << rec.bit }, 1.0)
    assert.ok(StatusEffectRegistry.has(bits, 'OVERDRIVE'))
    assert.ok(StatusEffectRegistry.has(bits, 'SHIELD_BROKEN'))
    assert.ok(StatusEffectRegistry.has(bits, 'TEST_TRANS_AM'))
    const cond = resolveInstCondition(bits, 0.8, 0.5)
    assert.equal(cond.x, 0.5)
    assert.equal(cond.y, 0.8)
    assert.ok(cond.z >= 0.95)
    assert.ok(cond.r > 0.8)
  } finally {
    StatusEffectRegistry.unregister('TEST_TRANS_AM')
  }

  // 3-tier damage wear
  assert.equal(computeDamageState(450, 450).tier, 0)
  assert.equal(computeDamageState(250, 450).tier, 1)
  assert.equal(computeDamageState(100, 450).tier, 2)
  assert.equal(computeDamageState(100, 450).sparks, true)

  // Quantized impulse dir round-trip
  const packed = computeHitImpulseDir({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 4 })
  const dir = unpackHitImpulseDir(packed)
  assert.ok(Math.abs(dir.x - 0.6) < 0.02 && Math.abs(dir.z - 0.8) < 0.02)

  // PLAYER_STRIDE === 52 bit-exact uint32 round-trip (including high bits 10..31!)
  assert.equal(PLAYER_STRIDE, 52)
  const highBits = ((1 << 31) | (1 << 12) | (1 << STATUS_BIT.OVERDRIVE)) >>> 0
  const buf = packFrameSnapshot({
    state: {
      players: [{
        id: 0, team: 0, unit: 2, hp: 120, maxHp: 450,
        statusBits: highBits, damageWear: 0.73, hitImpulseDir: packed, partBreakMask: 0x05,
      }],
    },
  })
  assert.equal(buf.length, FRAME_HEADER_FLOATS + PLAYER_STRIDE)
  const out = unpackFrameSnapshot(buf)
  const p0 = out.state.players[0]
  assert.equal(p0.statusBits >>> 0, highBits)
  assert.ok(Math.abs(p0.damageWear - 0.73) < 1e-4)
  assert.equal(p0.hitImpulseDir >>> 0, packed)
  assert.equal(p0.partBreakMask, 0x05)

  // Enamel WebGL2 shader exposes uInstCondition & uStatusEmissive without recompiles
  const mat = enamel(false, false)
  assert.ok(mat.userData.uInstCondition?.value?.isVector4)
  assert.ok(mat.userData.uStatusEmissive?.value?.isVector3)
  mat.dispose()
})

test('D2 regression: compiled cartridges have non-degenerate poses.bind bone scales (no Halo.L 10000x inverse-bind sky wall)', () => {
  const dir = path.resolve('output', 'cartridges')
  if (!fs.existsSync(dir)) return
  for (const slug of ['strike-freedom', 'destiny', 'infinite-justice', 'legend']) {
    const file = path.join(dir, `${slug}.cartridge.bin`)
    if (!fs.existsSync(file)) continue
    const raw = gunzipSync(fs.readFileSync(file))
    const headLen = raw.readUInt32LE(0)
    const head = JSON.parse(raw.subarray(4, 4 + headLen).toString('utf8'))
    const bind = head?.poses?.bind
    assert.ok(Array.isArray(bind) && bind.length === head.links.length, `${slug} bind/links length mismatch`)
    for (let i = 0; i < bind.length; i++) {
      const sx = bind[i][7], sy = bind[i][8], sz = bind[i][9]
      const det = Math.abs(sx * sy * sz)
      assert.ok(Number.isFinite(det) && det >= 1e-4, `${slug} bone ${head.links[i]?.[0]} (#${i}) degenerate bind scale [${sx}, ${sy}, ${sz}]`)
    }
  }
})
