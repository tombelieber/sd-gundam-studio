import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { arsenal } from './arsenal.mjs'
import {
  WeaponRegistry,
  FormRegistry,
  DefenseRegistry,
  ExRegistry,
  registerWeapon,
  getWeapon,
  hasWeapon,
  listWeapons,
  registerForm,
  getForm,
  hasForm,
  listForms,
  registerDefense,
  getDefense,
  hasDefense,
  listDefenses,
  registerEx,
  getEx,
  hasEx,
  listEx,
  TeamUpRegistry,
  BuffTagRegistry,
  registerTeamUp,
  getTeamUp,
  hasTeamUp,
  listTeamUps,
  registerBuffTag,
  getBuffTag,
  hasBuffTag,
  listBuffTags,
  validateUnitSpec,
  resolveUnitUlt
} from './unit-registry.mjs'
import {
  isValidPlayableUnit,
  listPlayableUnits,
  resolveUnitSpec,
  resolveUnitChassis,
  resolveDefenseSpec,
  resolveFormSpec,
  resolveActiveWeaponSpec,
  resolveActiveUltSpec
} from './unit-kit-resolver.mjs'
import {
  DEFAULT_UNIT_ID,
  UNIT_SPECS,
  getUnitSpec,
  listUnitSpecs,
  registerUnitSpec,
  unregisterUnitSpec
} from './unit-specs.mjs'
import {
  resolveRigBody,
  resolveRigPelvis,
  resolveRigHead,
  resolveRigJoints,
  resolveRigSkirts,
  detectRigCaps,
  isUnitRigReady
} from './unit-rig-adapter.mjs'

function mockNode(name, parent = null) {
  return { name, parent }
}

function makeRigMap(names) {
  const byName = Object.create(null)
  for (const name of names) byName[name] = mockNode(name)
  return byName
}

describe('unit-registry: 4 open pluggable registries', () => {
  it('registers all Contract v1 built-in weapons, forms, defenses, and EX categories', () => {
    const expectedWeapons = [
      'beam-bolt',
      'hitscan-sniper',
      'melee-combo',
      'boomerang',
      'tethered',
      'remote-pod',
      'curved-missile',
      'bit-on-form',
      'close-burst'
    ]
    for (const id of expectedWeapons) {
      assert.equal(hasWeapon(id), true, `missing built-in weapon "${id}"`)
      assert.equal(WeaponRegistry.has(id), true)
      const entry = getWeapon(id)
      assert.equal(entry.id, id)
      assert.equal(entry.builtin, true)
    }
    assert.ok(listWeapons().length >= expectedWeapons.length)
    assert.equal(getWeapon('beam-bolt').straightBeam, true)
    assert.equal(getWeapon('curved-missile').straightBeam, false)
    assert.equal(getWeapon('hitscan-sniper').supportsScope, true)
    assert.equal(getWeapon('remote-pod').requiresPods, true)

    const expectedForms = [
      'toggle',
      'gauge',
      'purge',
      'addon-mount',
      'mount-ride',
      'minovsky-glide'
    ]
    for (const id of expectedForms) {
      assert.equal(hasForm(id), true, `missing built-in form "${id}"`)
      assert.equal(FormRegistry.has(id), true)
      assert.equal(getForm(id).id, id)
    }
    assert.ok(listForms().length >= expectedForms.length)
    assert.equal(getForm('purge').reversible, false)
    assert.equal(getForm('gauge').requiresGauge, true)

    const expectedDefenses = [
      'beam',
      'physical',
      'hybrid',
      'remote-barrier',
      'parry-evade',
      'active-cloak'
    ]
    for (const id of expectedDefenses) {
      assert.equal(hasDefense(id), true, `missing built-in defense "${id}"`)
      assert.equal(DefenseRegistry.has(id), true)
      assert.equal(getDefense(id).id, id)
    }
    assert.ok(listDefenses().length >= expectedDefenses.length)
    assert.equal(getDefense('remote-barrier').requiresPods, true)

    const expectedEx = ['single-combo', 'group-barrage', 'map-cannon']
    for (const id of expectedEx) {
      assert.equal(hasEx(id), true, `missing built-in EX category "${id}"`)
      assert.equal(ExRegistry.has(id), true)
      const ex = getEx(id)
      assert.equal(ex.id, id)
      assert.equal(ex.inPlaceDefault, true)
      assert.ok(ex.defaultFastDuration >= 3.0 && ex.defaultFastDuration <= 4.0)
      assert.ok(ex.defaultFullDuration >= 8.0 && ex.defaultFullDuration <= 15.0)
    }
    assert.ok(listEx().length >= expectedEx.length)
  })

  it('guards built-ins against accidental overwrite/unregister and validates registration inputs', () => {
    assert.throws(() => registerWeapon('beam-bolt', { delivery: 'custom' }), /already registered/)
    assert.throws(() => WeaponRegistry.unregister('beam-bolt'), /cannot unregister built-in/)
    assert.throws(() => registerForm('', { reversible: true }), TypeError)
    assert.throws(() => registerDefense('bad', null), TypeError)
    assert.equal(getWeapon('non-existent'), null)
    assert.equal(hasEx('non-existent'), false)
  })

  it('supports registering mock 2028 Gundam capabilities across all 4 registries with zero core edits', () => {
    const weaponId = 'moonlight-butterfly-2028'
    const formId = 'permet-overdrive-2028'
    const defenseId = 'i-field-barrier-2028'
    const exId = 'nanomachine-reset-2028'

    const mock2028Spec = {
      schemaVersion: 1,
      unitId: 2028,
      slug: 'turn-a-2028',
      code: 'WD-M01',
      shortTag: 'TRNA',
      name: { en: 'Turn A Gundam (2028 Mock)', 'zh-HK': '逆A高達' },
      chassis: {
        proportions: 'real',
        height: 1.15,
        hitRadius: 0.96,
        cameraOffset: [0, 0.48, 4.9],
        eye1PNode: 'Eye1P',
        mobilityMod: { dashAccel: 1.06, wolTopSpeed: 1.12, meleeLunge: 1.05 }
      },
      armorTrait: 'nanoskin',
      rigCaps: { arms: true, legs: true, wings: true, subArms: false, tail: false, pods: 0 },
      defense: { type: defenseId },
      defaultUltId: 'butterfly-ex',
      forms: [
        {
          id: 'standard',
          trigger: 'toggle',
          banks: [
            { slot: 1, id: 'beam-rifle', behavior: 'beam-bolt', damageKind: 'beam', ammoMode: 'capacitor' }
          ]
        },
        {
          id: 'butterfly-awake',
          trigger: formId,
          banks: [
            { slot: 1, id: 'nanomachine-wave', behavior: weaponId, damageKind: 'nanomachine', ammoMode: 'cooldown' }
          ],
          ultId: 'butterfly-ex'
        }
      ],
      ults: {
        'butterfly-ex': {
          category: exId,
          inPlace: true,
          fastDuration: 3.9,
          fullDuration: 13.5,
          studioClip: 'butterflyEx',
          chargeCost: 2200
        }
      }
    }

    // Before registering the 2028 capabilities, validation must fail closed.
    const before = validateUnitSpec(mock2028Spec)
    assert.equal(before.ok, false)
    assert.ok(before.errors.some(e => e.includes(weaponId)))
    assert.ok(before.errors.some(e => e.includes(formId)))
    assert.ok(before.errors.some(e => e.includes(defenseId)))
    assert.ok(before.errors.some(e => e.includes(exId)))

    try {
      registerWeapon(weaponId, {
        delivery: 'nanomachine-wave',
        straightBeam: false,
        supportsScope: false,
        requiresPods: false,
        defaultDamageKind: 'nanomachine',
        defaultAmmoMode: 'cooldown',
        description: 'Wide-area nanomachine dispersion arc.'
      })
      registerForm(formId, {
        reversible: true,
        stagedTransition: true,
        requiresGauge: true,
        description: 'High-resonance awakening mode.'
      })
      registerDefense(defenseId, {
        blocksBeam: true,
        blocksPhysical: false,
        hasShieldHp: true,
        requiresPods: false,
        description: 'Omnidirectional I-Field beam negation dome.'
      })
      registerEx(exId, {
        targeting: 'global-radius',
        inPlaceDefault: true,
        defaultFastDuration: 3.8,
        fastDurationRange: [3.0, 4.0],
        defaultFullDuration: 13.5,
        fullDurationRange: [8.0, 15.0],
        defaultChargeCost: 2200,
        description: 'Full-spectrum nanomachine reset.'
      })

      // Zero edits to validateUnitSpec or core engine — spec now validates & registers cleanly.
      const after = validateUnitSpec(mock2028Spec)
      assert.equal(after.ok, true, `unexpected errors: ${after.errors.join('; ')}`)
      assert.deepEqual(after.errors, [])

      const registered = registerUnitSpec(mock2028Spec)
      assert.equal(registered.unitId, 2028)
      assert.equal(getUnitSpec(2028)?.slug, 'turn-a-2028')
      assert.equal(getUnitSpec('turn-a-2028')?.code, 'WD-M01')

      const fastUlt = resolveUnitUlt(registered, 'standard')
      assert.equal(fastUlt.id, 'butterfly-ex')
      assert.equal(fastUlt.duration, 3.9)
      assert.equal(fastUlt.sharedGauge, true)
      assert.equal(fastUlt.categorySpec.id, exId)

      const fullUlt = resolveUnitUlt(registered, 'butterfly-awake', { mode: 'full' })
      assert.equal(fullUlt.duration, 13.5)
    } finally {
      unregisterUnitSpec(2028)
      WeaponRegistry.unregister(weaponId)
      FormRegistry.unregister(formId)
      DefenseRegistry.unregister(defenseId)
      ExRegistry.unregister(exId)
    }

    assert.equal(hasWeapon(weaponId), false)
    assert.equal(getUnitSpec(2028), null)
  })
})

describe('unit-specs: 4 SEED manifests & resolveUnitUlt', () => {
  it('validates all 4 SEED UNIT_SPECS cleanly and exposes exact IDs/slugs/codes', () => {
    assert.equal(DEFAULT_UNIT_ID, 0)
    assert.equal(UNIT_SPECS.length, 4)
    assert.equal(listUnitSpecs().length, 4)

    const expected = [
      { id: 0, slug: 'strike-freedom', code: 'ZGMF-X20A', shortTag: 'SF' },
      { id: 1, slug: 'destiny', code: 'ZGMF-X42S', shortTag: 'DES' },
      { id: 2, slug: 'infinite-justice', code: 'ZGMF-X19A', shortTag: 'IJ' },
      { id: 3, slug: 'legend', code: 'ZGMF-X666S', shortTag: 'LEG' }
    ]

    for (const item of expected) {
      const spec = UNIT_SPECS[item.id]
      assert.equal(spec.unitId, item.id)
      assert.equal(spec.slug, item.slug)
      assert.equal(spec.code, item.code)
      assert.equal(spec.shortTag, item.shortTag)
      assert.equal(getUnitSpec(item.id), spec)
      assert.equal(getUnitSpec(String(item.id)), spec)
      assert.equal(getUnitSpec(item.slug), spec)
      assert.equal(getUnitSpec(item.code), spec)
      assert.equal(getUnitSpec(item.code.toLowerCase()), spec)

      const res = validateUnitSpec(spec)
      assert.equal(res.ok, true, `${item.slug} failed validation: ${res.errors.join('; ')}`)
      assert.equal(Object.isFrozen(spec), true)
    }

    assert.equal(getUnitSpec(999), null)
    assert.equal(getUnitSpec('unknown-gundam'), null)
    assert.equal(getUnitSpec(null), null)
  })

  it('keeps Strike Freedom banks canon-faithful to arena/arsenal.mjs and Trio units faithful to trio/*.js', () => {
    const sf = getUnitSpec('strike-freedom')
    assert.equal(sf.rigCaps.pods, 8)
    assert.equal(sf.rigCaps.wings, true)
    assert.equal(sf.defense.type, 'beam')
    const sfBanks = sf.forms.flatMap(f => f.banks)
    for (const bank of sfBanks) {
      const a = arsenal[bank.arsenalIndex]
      assert.ok(a, `missing arsenal[${bank.arsenalIndex}] for ${bank.id}`)
      assert.equal(bank.cost, a.cost)
      assert.equal(bank.range, a.range)
      assert.equal(bank.power, a.power)
    }

    const destiny = getUnitSpec('destiny')
    assert.equal(destiny.defense.type, 'hybrid')
    assert.equal(destiny.rigCaps.wings, true)
    assert.equal(destiny.rigCaps.pods, 0)
    assert.deepEqual(
      destiny.forms[0].banks.map(b => [b.id, b.behavior]),
      [['rifle', 'beam-bolt'], ['cannon', 'hitscan-sniper'], ['flash', 'boomerang']]
    )
    assert.deepEqual(
      destiny.forms[1].banks.map(b => [b.id, b.behavior]),
      [['arondight', 'melee-combo'], ['palma', 'close-burst'], ['flashSaber', 'melee-combo']]
    )

    const ij = getUnitSpec('infinite-justice')
    assert.equal(ij.defense.type, 'hybrid')
    assert.equal(ij.forms[1].id, 'griffon-assault')
    assert.equal(ij.forms[1].trigger, 'mount-ride')
    assert.ok(ij.forms[0].banks.some(b => b.id === 'grapple' && b.behavior === 'tethered'))
    assert.ok(ij.forms[0].banks.some(b => b.id === 'edge' && b.behavior === 'boomerang'))

    const legend = getUnitSpec('legend')
    assert.equal(legend.defense.type, 'beam')
    assert.equal(legend.rigCaps.wings, false)
    assert.equal(legend.rigCaps.pods, 10)
    assert.equal(legend.forms[1].banks.every(b => b.behavior === 'remote-pod'), true)

    // Flexibility-tax Ult costs & calibrated melee combo Down Value (30 + 30 + 45 = 105 >= 100)
    assert.equal(sf.ults['himat-full-burst'].chargeCost, 1650)
    assert.equal(sf.ults['himat-full-burst'].fastDuration, 3.0)
    assert.equal(sf.ults['himat-full-burst'].fullDuration, 3.0)
    assert.equal(destiny.ults['m2000gx-pierce'].chargeCost, 1800)
    assert.equal(destiny.ults['arondight-palma-ex'].chargeCost, 1800)
    assert.equal(ij.ults['fatum-volley-ex'].chargeCost, 1800)
    assert.equal(ij.ults['griffon-combo-ex'].chargeCost, 1800)
    assert.equal(legend.ults['dragoon-system-ex'].chargeCost, 1650)

    for (const spec of UNIT_SPECS) {
      assert.equal(spec.entityRole, 'playable')
      assert.ok(Array.isArray(spec.synergyTags) && spec.synergyTags.length > 0)
      assert.deepEqual(spec.lodPolicy, { heroMinLod: 0, desktopRivalMinLod: 1, mobileRivalMinLod: 2 })
      for (const form of spec.forms) {
        for (const bank of form.banks) {
          if (bank.comboSteps) {
            const sum = bank.comboSteps.reduce((acc, st) => acc + st.downValue, 0)
            assert.equal(sum, 105, `${spec.slug}.${bank.id} 3-hit combo downValue must be 105 (got ${sum})`)
            assert.ok(sum >= 100)
          }
        }
      }
    }
  })

  it('resolves per-form Ult overrides and defaultUltId fallbacks sharing one 100% gauge', () => {
    const destiny = getUnitSpec('destiny')
    const stdUlt = resolveUnitUlt(destiny, 'standard')
    const wolUlt = resolveUnitUlt(destiny, 'wings-of-light')
    assert.equal(stdUlt.id, 'm2000gx-pierce')
    assert.equal(stdUlt.category, 'map-cannon')
    assert.equal(stdUlt.mode, 'fast')
    assert.equal(stdUlt.duration, 3.2)
    assert.equal(stdUlt.sharedGauge, true)

    assert.equal(wolUlt.id, 'arondight-palma-ex')
    assert.equal(wolUlt.category, 'single-combo')
    assert.equal(wolUlt.mode, 'fast')
    assert.equal(wolUlt.duration, 3.5)
    assert.equal(wolUlt.sharedGauge, true)

    // Optional Full EX duration mode
    assert.equal(resolveUnitUlt(destiny, 'wings-of-light', { mode: 'full' }).duration, 12.0)
    assert.equal(resolveUnitUlt(destiny, 'standard', { mode: 'full' }).duration, 6.1)

    // Unknown form falls back to spec.defaultUltId
    const fallbackDestiny = resolveUnitUlt(destiny, 'non-existent-form')
    assert.equal(fallbackDestiny.id, 'arondight-palma-ex')
    assert.equal(fallbackDestiny.formId, null)

    // Legend standard form omits form.ultId -> falls back to spec.defaultUltId
    const legend = getUnitSpec('legend')
    assert.equal(legend.forms[0].ultId, undefined)
    const legendStdUlt = resolveUnitUlt(legend, 'standard')
    assert.equal(legendStdUlt.id, 'dragoon-system-ex')
    assert.equal(legendStdUlt.formId, 'standard')
    assert.equal(legendStdUlt.duration, 3.5)
    assert.equal(resolveUnitUlt(legend, 'standard', { mode: 'full' }).duration, 15.2)

    // Infinite Justice per-form override between standard & griffon-assault
    const ij = getUnitSpec('infinite-justice')
    assert.equal(resolveUnitUlt(ij, 'standard').id, 'fatum-volley-ex')
    assert.equal(resolveUnitUlt(ij, 'standard').duration, 3.4)
    assert.equal(resolveUnitUlt(ij, 'standard', { mode: 'full' }).duration, 8.38)
    assert.equal(resolveUnitUlt(ij, 'griffon-assault').id, 'griffon-combo-ex')
    assert.equal(resolveUnitUlt(ij, 'griffon-assault').duration, 3.6)
    assert.equal(resolveUnitUlt(ij, 'griffon-assault', { mode: 'full' }).duration, 14.2)

    // Null-safety
    assert.equal(resolveUnitUlt(null, 'standard'), null)
    assert.equal(resolveUnitUlt({}, 'standard'), null)
  })
})

describe('unit-registry v1.1: TeamUpRegistry, BuffTagRegistry & combat trait validation', () => {
  it('supports pluggable TeamUpRegistry and BuffTagRegistry operations', () => {
    assert.equal(hasBuffTag('boost-regen'), true)
    assert.equal(getBuffTag('boost-regen').stat, 'boostRegenMult')
    assert.ok(listBuffTags().length >= 8)

    registerBuffTag('test-crit-2028', { stat: 'critMult', op: 'mult', description: 'Test crit tag.' })
    registerTeamUp('test-pair-2028', {
      members: ['strike-freedom', 'destiny'],
      mods: { critMult: 1.1 },
      label: { en: 'TEST PAIR' }
    })
    try {
      assert.equal(hasBuffTag('test-crit-2028'), true)
      assert.equal(hasTeamUp('test-pair-2028'), true)
      assert.equal(getTeamUp('test-pair-2028').mods.critMult, 1.1)
      assert.ok(listTeamUps().some(t => t.id === 'test-pair-2028'))
    } finally {
      TeamUpRegistry.unregister('test-pair-2028')
      BuffTagRegistry.unregister('test-crit-2028')
    }
    assert.equal(hasTeamUp('test-pair-2028'), false)
    assert.equal(hasBuffTag('test-crit-2028'), false)
  })

  it('rejects invalid Contract v1.1 optional weapon combat traits', () => {
    const bad = structuredClone(UNIT_SPECS[0])
    bad.forms[0].banks[0].downValue = -5
    bad.forms[0].banks[0].shieldBreakMult = 0
    bad.forms[0].banks[0].altMode = { id: 'bad-alt', behavior: 'missing-behavior' }
    bad.lodPolicy = { heroMinLod: -1, desktopRivalMinLod: 1, mobileRivalMinLod: 2 }
    const res = validateUnitSpec(bad)
    assert.equal(res.ok, false)
    assert.ok(res.errors.some(e => e.includes('downValue')))
    assert.ok(res.errors.some(e => e.includes('shieldBreakMult')))
    assert.ok(res.errors.some(e => e.includes('altMode.behavior')))
    assert.ok(res.errors.some(e => e.includes('lodPolicy.heroMinLod')))
  })
})

describe('unit-kit-resolver: zero-allocation flat pre-indexed tables', () => {
  it('validates playable IDs and returns stable frozen descriptor references', () => {
    assert.equal(listPlayableUnits().length, 4)
    for (const id of [0, 1, 2, 3]) {
      assert.equal(isValidPlayableUnit(id), true)
      assert.equal(resolveUnitSpec(id), UNIT_SPECS[id])
      assert.equal(resolveUnitChassis(id), resolveUnitChassis(id))
      assert.equal(resolveDefenseSpec(id), resolveDefenseSpec(id))
      assert.equal(resolveFormSpec(id, 0), resolveFormSpec(id, 0))
    }
    for (const bad of [-1, 4, 1.5, '0', null, undefined, NaN]) {
      assert.equal(isValidPlayableUnit(bad), false)
    }
    // Invalid IDs fall back cleanly to unit 0
    assert.equal(resolveUnitSpec(99).slug, 'strike-freedom')
    assert.equal(resolveUnitChassis(-1).code, 'ZGMF-X20A')
    assert.equal(resolveDefenseSpec(99).type, 'beam')
    assert.equal(resolveActiveUltSpec(1, 0, false).id, 'm2000gx-pierce')
    assert.equal(resolveActiveUltSpec(1, 0, true).duration, 6.1)
    assert.equal(resolveActiveUltSpec(1, 1, false).id, 'arondight-palma-ex')
    assert.equal(resolveActiveUltSpec(1, 1, true).duration, 12.0)
    assert.equal(resolveActiveUltSpec(2, 0, false).id, 'fatum-volley-ex')
    assert.equal(resolveActiveUltSpec(2, 1, false).id, 'griffon-combo-ex')
    assert.equal(resolveActiveUltSpec(3, 0, false).id, 'dragoon-system-ex')
  })

  it('resolves altMode overrides via altMask bitmask with zero allocations', () => {
    const base = resolveActiveWeaponSpec(0, 0, 1, 0)
    const alt = resolveActiveWeaponSpec(0, 0, 1, 0b001)
    assert.equal(base.id, 'twin-rifles')
    assert.equal(base.isAlt, false)
    assert.equal(alt.id, 'twin-salvo')
    assert.equal(alt.isAlt, true)
    assert.equal(alt.cost, 2)
    assert.equal(alt, resolveActiveWeaponSpec(0, 0, 1, 0b001))

    // Unrelated bit does not toggle slot 1
    assert.equal(resolveActiveWeaponSpec(0, 0, 1, 0b010), base)

    // Destiny slot 1 toggles rifle <-> vulcan
    assert.equal(resolveActiveWeaponSpec(1, 0, 1, 0).id, 'rifle')
    assert.equal(resolveActiveWeaponSpec(1, 0, 1, 1).id, 'vulcan')

    // IJ form 1 slot 1 toggles lacerta <-> staff
    assert.equal(resolveActiveWeaponSpec(2, 1, 1, 0).id, 'lacerta')
    assert.equal(resolveActiveWeaponSpec(2, 1, 1, 1).id, 'staff')

    // Legend form 0 slot 3 toggles staff <-> sabers (bit 2 = 0b100)
    assert.equal(resolveActiveWeaponSpec(3, 0, 3, 0).id, 'staff')
    assert.equal(resolveActiveWeaponSpec(3, 0, 3, 0b100).id, 'sabers')
  })
})

describe('unit-rig-adapter: semantic joint resolution & detectRigCaps', () => {
  it('resolves legacy Strike Freedom (ZGMF-X20A) rig accurately with 8 pods & wings', () => {
    const sf = makeRigMap([
      'ZGMF-X20A', 'Pelvis', 'Helmet',
      'Shoulder.L', 'Shoulder.R',
      'Upper arm.L', 'Upper arm.R',
      'Elbow.L', 'Elbow.R',
      'Wrist.L', 'Wrist.R',
      'Thigh.L', 'Thigh.R',
      'Knee.L', 'Knee.R',
      'Ankle.L', 'Ankle.R',
      'Skirt.L', 'Skirt.R', 'Rear flap.L', 'Rear flap.R',
      'Dorsal.L', 'Dorsal.R', 'Leaf0.L', 'Leaf0.R',
      'Fan0.L', 'Fan1.L', 'Fan2.L', 'Fan3.L',
      'Fan0.R', 'Fan1.R', 'Fan2.R', 'Fan3.R',
      'Plume0.L', 'Plume1.L', 'Plume2.L', 'Plume3.L',
      'Plume0.R', 'Plume1.R', 'Plume2.R', 'Plume3.R'
    ])

    assert.equal(isUnitRigReady(sf), true)
    assert.equal(resolveRigBody(sf), sf['ZGMF-X20A'])
    assert.equal(resolveRigPelvis(sf), sf.Pelvis)
    assert.equal(resolveRigHead(sf), sf.Helmet)

    const j = resolveRigJoints(sf)
    assert.equal(j.hasLegacyBodyFrame, true)
    assert.equal(j.body, sf['ZGMF-X20A'])
    assert.equal(j.pelvis, sf.Pelvis)
    assert.equal(j.head, sf.Helmet)
    assert.equal(j.eye1P, sf.Helmet)
    assert.equal(j.shoulderL, sf['Shoulder.L'])
    assert.equal(j.shoulderR, sf['Shoulder.R'])
    assert.equal(j.armL, sf['Upper arm.L'])
    assert.equal(j.armR, sf['Upper arm.R'])
    assert.equal(j.elbowL, sf['Elbow.L'])
    assert.equal(j.elbowR, sf['Elbow.R'])
    assert.equal(j.handL, sf['Wrist.L'])
    assert.equal(j.handR, sf['Wrist.R'])
    assert.equal(j.hipL, sf['Thigh.L'])
    assert.equal(j.hipR, sf['Thigh.R'])
    assert.equal(j.kneeL, sf['Knee.L'])
    assert.equal(j.kneeR, sf['Knee.R'])
    assert.equal(j.footL, sf['Ankle.L'])
    assert.equal(j.footR, sf['Ankle.R'])
    assert.equal(j.backpack, sf['Dorsal.L'])

    const skirts = resolveRigSkirts(sf)
    assert.equal(skirts.skirtL, sf['Skirt.L'])
    assert.equal(skirts.rearSkirtR, sf['Rear flap.R'])

    assert.deepEqual(detectRigCaps(sf), {
      arms: true,
      legs: true,
      subArms: false,
      tail: false,
      wings: true,
      pods: 8
    })
  })

  it('resolves Trio Destiny (Contract v1) rig accurately with explicit Eye1P and wings', () => {
    const destiny = makeRigMap([
      'Unit', 'Torso', 'Waist', 'Head', 'Eye1P',
      'ShoulderL', 'ShoulderR',
      'ArmL', 'ArmR',
      'ElbowL', 'ElbowR',
      'HandL', 'HandR',
      'HipL', 'HipR',
      'KneeL', 'KneeR',
      'FootL', 'FootR',
      'SkirtFrontL', 'SkirtFrontR', 'SkirtRearL', 'SkirtRearR',
      'Pack', 'WingL', 'WingR', 'Vane0L', 'Vane0R'
    ])

    assert.equal(isUnitRigReady(destiny), true)
    assert.equal(resolveRigBody(destiny), destiny.Torso)
    assert.equal(resolveRigPelvis(destiny), destiny.Waist)
    assert.equal(resolveRigHead(destiny), destiny.Head)

    const j = resolveRigJoints(destiny)
    assert.equal(j.hasLegacyBodyFrame, false)
    assert.equal(j.eye1P, destiny.Eye1P)
    assert.equal(j.armL, destiny.ArmL)
    assert.equal(j.handR, destiny.HandR)
    assert.equal(j.hipL, destiny.HipL)
    assert.equal(j.footR, destiny.FootR)
    assert.equal(j.backpack, destiny.Pack)

    const skirts = resolveRigSkirts(destiny)
    assert.equal(skirts.skirtL, destiny.SkirtFrontL)
    assert.equal(skirts.rearSkirtL, destiny.SkirtRearL)

    assert.deepEqual(detectRigCaps(destiny), {
      arms: true,
      legs: true,
      subArms: false,
      tail: false,
      wings: true,
      pods: 0
    })
  })

  it('detects Legend 10 pods without misclassifying Pod Tail0..9 nozzles as a melee tail', () => {
    const legend = makeRigMap([
      'Unit', 'Torso', 'Head', 'Eye1P',
      'ShoulderL', 'ShoulderR', 'ArmL', 'ArmR', 'ElbowL', 'ElbowR', 'HandL', 'HandR',
      'HipL', 'HipR', 'KneeL', 'KneeR', 'FootL', 'FootR',
      'Pack', 'DiscL', 'DiscR',
      'Pod0', 'Pod1', 'Pod2', 'Pod3', 'Pod4', 'Pod5', 'Pod6', 'Pod7', 'Pod8', 'Pod9',
      'Tail0', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'Tail6', 'Tail7', 'Tail8', 'Tail9'
    ])

    assert.equal(resolveRigPelvis(legend), legend.Unit)
    assert.deepEqual(detectRigCaps(legend), {
      arms: true,
      legs: true,
      subArms: false,
      tail: false,
      wings: false,
      pods: 10
    })
  })

  it('handles legless Zeong, Thunderbolt sub-arms, Barbatos tail, and compact SD Three Kingdoms rigs safely', () => {
    // Legless Zeong (no Hip/Knee/Foot nodes)
    const zeong = makeRigMap([
      'Unit', 'Torso', 'Head', 'Eye1P',
      'ShoulderL', 'ShoulderR', 'ArmL', 'ArmR', 'ElbowL', 'ElbowR', 'HandL', 'HandR'
    ])
    assert.equal(isUnitRigReady(zeong), true)
    const zj = resolveRigJoints(zeong)
    assert.equal(zj.hipL, null)
    assert.equal(zj.kneeL, null)
    assert.equal(zj.footR, null)
    assert.equal(zj.pelvis, zeong.Unit)
    assert.deepEqual(detectRigCaps(zeong), {
      arms: true,
      legs: false,
      subArms: false,
      tail: false,
      wings: false,
      pods: 0
    })

    // Thunderbolt sub-arms + Barbatos tail
    const exotic = makeRigMap([
      'Unit', 'Torso', 'Head', 'ArmL', 'ArmR', 'HipL', 'HipR',
      'SubArm0', 'SubArm1', 'Tail0', 'Tail1', 'Tail2'
    ])
    assert.deepEqual(detectRigCaps(exotic), {
      arms: true,
      legs: true,
      subArms: true,
      tail: true,
      wings: false,
      pods: 0
    })

    // Compact SD Three Kingdoms / BB Knight rig (no separate elbows/knees/wings)
    const sd3k = makeRigMap([
      'Unit', 'Torso', 'Head', 'Eye1P',
      'ArmL', 'ArmR', 'HandL', 'HandR',
      'HipL', 'HipR', 'FootL', 'FootR'
    ])
    assert.equal(isUnitRigReady(sd3k), true)
    const sj = resolveRigJoints(sd3k)
    assert.equal(sj.body, sd3k.Torso)
    assert.equal(sj.head, sd3k.Head)
    assert.equal(sj.eye1P, sd3k.Eye1P)
    assert.equal(sj.elbowL, null)
    assert.equal(sj.kneeL, null)
    assert.equal(sj.handL, sd3k.HandL)
    assert.equal(sj.footL, sd3k.FootL)
    assert.deepEqual(detectRigCaps(sd3k), {
      arms: true,
      legs: true,
      subArms: false,
      tail: false,
      wings: false,
      pods: 0
    })
  })

  it('handles null, undefined, and empty node maps without throwing', () => {
    for (const input of [null, undefined, {}]) {
      assert.equal(isUnitRigReady(input), false)
      assert.equal(resolveRigBody(input), null)
      assert.equal(resolveRigPelvis(input), null)
      assert.equal(resolveRigHead(input), null)
      assert.equal(resolveRigJoints(input).hasLegacyBodyFrame, false)
      assert.equal(resolveRigJoints(input).body, null)
      assert.deepEqual(resolveRigSkirts(input), {
        skirtL: null,
        skirtR: null,
        rearSkirtL: null,
        rearSkirtR: null
      })
      assert.deepEqual(detectRigCaps(input), {
        arms: false,
        legs: false,
        subArms: false,
        tail: false,
        wings: false,
        pods: 0
      })
    }
  })
})
