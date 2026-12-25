// Zero-allocation pre-indexed unit kit resolver for DO tick (< 0.25ms) and HUD.
// All tables are frozen and pre-computed at module load time.

import { UNIT_SPECS } from './unit-specs.mjs'
import { ExRegistry } from './unit-registry.mjs'

const DEFAULT_LOD_POLICY = Object.freeze({
  heroMinLod: 0,
  desktopRivalMinLod: 1,
  mobileRivalMinLod: 2
})

const PLAYABLE_UNITS = Object.freeze(UNIT_SPECS.slice(0, 4))
const PLAYABLE_COUNT = PLAYABLE_UNITS.length

function buildWeaponDescriptor(bank, isAlt) {
  const alt = isAlt && bank.altMode ? bank.altMode : null
  const src = alt ? { ...bank, ...alt } : bank
  return Object.freeze({
    slot: bank.slot,
    id: src.id,
    behavior: src.behavior,
    arsenalIndex: src.arsenalIndex ?? -1,
    damageKind: src.damageKind,
    ammoMode: src.ammoMode,
    cost: src.cost ?? 0,
    range: src.range ?? 0,
    windup: src.windup ?? 0,
    recovery: src.recovery ?? 0,
    power: src.power ?? 0,
    maxAmmo: src.maxAmmo ?? 0,
    reloadSec: src.reloadSec ?? 0,
    reloadDelay: src.reloadDelay ?? 0,
    flight: src.flight ?? 0,
    downValue: src.downValue ?? 0,
    staggerSec: src.staggerSec ?? 0,
    shieldBreakMult: src.shieldBreakMult ?? 1.0,
    knockback: src.knockback ?? 0,
    splashRadius: src.splashRadius ?? 0,
    destructPower: src.destructPower ?? 1.0,
    scope: Boolean(src.scope),
    comboSteps: src.comboSteps ?? null,
    dashHeavy: src.dashHeavy ?? null,
    altMode: bank.altMode ?? null,
    podCount: src.podCount ?? 0,
    glyphId: src.glyphId ?? src.id,
    label: src.label ?? Object.freeze({ en: src.id }),
    shortLabel: src.shortLabel ?? Object.freeze({ en: src.id.toUpperCase() }),
    studioClip: src.studioClip ?? null,
    isAlt: Boolean(alt)
  })
}

function buildUltDescriptor(spec, form, isFull) {
  const ultId = form.ultId ?? spec.defaultUltId
  const ult = spec.ults[ultId]
  const cat = ExRegistry.get(ult.category)
  const fastDuration = Number.isFinite(ult.fastDuration) ? ult.fastDuration : (cat?.defaultFastDuration ?? 3.5)
  const fullDuration = Number.isFinite(ult.fullDuration) ? ult.fullDuration : (cat?.defaultFullDuration ?? 12.0)
  return Object.freeze({
    id: ultId,
    category: ult.category,
    inPlace: Boolean(ult.inPlace),
    duration: isFull ? fullDuration : fastDuration,
    fastDuration,
    fullDuration,
    studioClip: ult.studioClip ?? null,
    chargeCost: ult.chargeCost ?? cat?.defaultChargeCost ?? 1800,
    power: ult.power ?? 0,
    waves: ult.waves ?? 1,
    range: ult.range ?? 0,
    corridorRadius: ult.corridorRadius ?? 0,
    telegraphSec: ult.telegraphSec ?? 0,
    destructPower: ult.destructPower ?? 1.0,
    label: ult.label ?? Object.freeze({ en: ultId.toUpperCase() }),
    shortLabel: ult.shortLabel ?? Object.freeze({ en: ultId.toUpperCase() })
  })
}

const CHASSIS_TABLE = []
const DEFENSE_TABLE = []
const FORMS_TABLE = []
const WEAPON_BASE_TABLE = []
const WEAPON_ALT_TABLE = []
const ULT_FAST_TABLE = []
const ULT_FULL_TABLE = []

for (let i = 0; i < PLAYABLE_COUNT; i++) {
  const spec = PLAYABLE_UNITS[i]
  const c = spec.chassis
  CHASSIS_TABLE.push(Object.freeze({
    unitId: spec.unitId,
    slug: spec.slug,
    code: spec.code,
    shortTag: spec.shortTag,
    name: spec.name,
    proportions: c.proportions,
    height: c.height,
    hitRadius: c.hitRadius,
    cameraOffset: c.cameraOffset,
    eye1PNode: c.eye1PNode,
    mobilityMod: c.mobilityMod,
    lodPolicy: spec.lodPolicy ?? DEFAULT_LOD_POLICY
  }))

  const d = spec.defense
  DEFENSE_TABLE.push(Object.freeze({
    type: d.type,
    activeE: d.activeE ?? null,
    passiveG: d.passiveG ?? d.passiveF ?? null,
    shieldBreakMult: d.shieldBreakMult ?? 1.0,
    hasCounter: Boolean(d.hasCounter),
    hidePassiveSlot: Boolean(d.hidePassiveSlot)
  }))

  const fList = []
  const wBaseForms = []
  const wAltForms = []
  const uFastForms = []
  const uFullForms = []

  for (let fi = 0; fi < spec.forms.length; fi++) {
    const form = spec.forms[fi]
    fList.push(Object.freeze({
      id: form.id,
      trigger: form.trigger,
      label: form.label ?? Object.freeze({ en: form.id.toUpperCase() }),
      shortLabel: form.shortLabel ?? Object.freeze({ en: form.id.toUpperCase() }),
      deployClip: form.deployClip ?? null,
      retractClip: form.retractClip ?? null,
      banks: form.banks,
      ultId: form.ultId ?? spec.defaultUltId
    }))

    const baseSlots = [null]
    const altSlots = [null]
    for (let bi = 0; bi < form.banks.length; bi++) {
      const bank = form.banks[bi]
      baseSlots[bank.slot] = buildWeaponDescriptor(bank, false)
      altSlots[bank.slot] = buildWeaponDescriptor(bank, true)
    }
    wBaseForms.push(Object.freeze(baseSlots))
    wAltForms.push(Object.freeze(altSlots))
    uFastForms.push(buildUltDescriptor(spec, form, false))
    uFullForms.push(buildUltDescriptor(spec, form, true))
  }

  FORMS_TABLE.push(Object.freeze(fList))
  WEAPON_BASE_TABLE.push(Object.freeze(wBaseForms))
  WEAPON_ALT_TABLE.push(Object.freeze(wAltForms))
  ULT_FAST_TABLE.push(Object.freeze(uFastForms))
  ULT_FULL_TABLE.push(Object.freeze(uFullForms))
}

function normUnitId(unitId) {
  return (unitId >= 0 && unitId < PLAYABLE_COUNT && (unitId | 0) === unitId) ? unitId : 0
}

function normFormIdx(uid, formIdx) {
  const forms = FORMS_TABLE[uid]
  const n = formIdx | 0
  return (n >= 0 && n < forms.length) ? n : 0
}

/** Return true only for built-in playable unit IDs 0..3. */
export function isValidPlayableUnit(unitId) {
  return Number.isInteger(unitId) && unitId >= 0 && unitId <= 3
}

/** Return the frozen array of built-in playable UnitManifests (0..3). */
export function listPlayableUnits() {
  return PLAYABLE_UNITS
}

/** Zero-allocation manifest lookup (defaults out-of-range IDs to unit 0). */
export function resolveUnitSpec(unitId = 0) {
  return PLAYABLE_UNITS[normUnitId(unitId)]
}

/** Zero-allocation chassis descriptor lookup. */
export function resolveUnitChassis(unitId = 0) {
  return CHASSIS_TABLE[normUnitId(unitId)]
}

/** Zero-allocation defense descriptor lookup. */
export function resolveDefenseSpec(unitId = 0) {
  return DEFENSE_TABLE[normUnitId(unitId)]
}

/** Zero-allocation form descriptor lookup. */
export function resolveFormSpec(unitId = 0, formIdx = 0) {
  const uid = normUnitId(unitId)
  return FORMS_TABLE[uid][normFormIdx(uid, formIdx)]
}

/**
 * Zero-allocation active weapon lookup (slotIdx is 1-based: 1, 2, 3).
 * Bit `(1 << (slotIdx - 1))` in `altMask` selects the slot's pre-indexed `altMode` descriptor.
 */
export function resolveActiveWeaponSpec(unitId = 0, formIdx = 0, slotIdx = 1, altMask = 0) {
  const uid = normUnitId(unitId)
  const fidx = normFormIdx(uid, formIdx)
  const s = slotIdx | 0
  const bit = s >= 1 ? (1 << (s - 1)) : 0
  const table = (altMask & bit) !== 0 ? WEAPON_ALT_TABLE : WEAPON_BASE_TABLE
  const slots = table[uid][fidx]
  return slots[s] ?? slots[1] ?? null
}

/** Zero-allocation active Ultimate/EX lookup sharing one 100% gauge across forms. */
export function resolveActiveUltSpec(unitId = 0, formIdx = 0, roomFullEx = false) {
  const uid = normUnitId(unitId)
  const fidx = normFormIdx(uid, formIdx)
  return roomFullEx ? ULT_FULL_TABLE[uid][fidx] : ULT_FAST_TABLE[uid][fidx]
}
