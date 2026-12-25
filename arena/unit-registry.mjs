// Open pluggable capability registries for Multi-Unit Arena (Contract v1.1).
// New weapon behaviors, form triggers, defense systems, EX categories,
// team-up synergies, and buff tags can be registered at runtime without
// editing core modules.

function createRegistry(domain, builtins) {
  const entries = new Map()
  const builtinIds = new Set()

  function register(id, descriptor, opts = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError(`${domain}: capability id must be a non-empty string`)
    }
    if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)) {
      throw new TypeError(`${domain}: capability descriptor for "${id}" must be an object`)
    }
    const key = id.trim()
    if (entries.has(key) && !opts.override) {
      throw new Error(`${domain}: capability "${key}" is already registered (pass { override: true } to replace)`)
    }
    const record = Object.freeze({
      ...descriptor,
      id: key,
      builtin: Boolean(opts._builtin)
    })
    entries.set(key, record)
    if (opts._builtin) builtinIds.add(key)
    return record
  }

  function get(id) {
    return typeof id === 'string' ? (entries.get(id) ?? null) : null
  }

  function has(id) {
    return typeof id === 'string' && entries.has(id)
  }

  function list() {
    return Array.from(entries.values())
  }

  function ids() {
    return Array.from(entries.keys())
  }

  function unregister(id) {
    if (typeof id !== 'string' || !entries.has(id)) return false
    if (builtinIds.has(id)) {
      throw new Error(`${domain}: cannot unregister built-in capability "${id}"`)
    }
    return entries.delete(id)
  }

  for (const [id, spec] of Object.entries(builtins)) {
    register(id, spec, { _builtin: true, override: true })
  }

  return Object.freeze({
    domain,
    register,
    get,
    has,
    list,
    ids,
    unregister,
    get size() {
      return entries.size
    }
  })
}

const BUILTIN_WEAPONS = {
  'beam-bolt': {
    delivery: 'projectile',
    straightBeam: true,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'capacitor',
    description: 'Straight energy bolt or rapid-fire beam/rail projectile.'
  },
  'hitscan-sniper': {
    delivery: 'hitscan',
    straightBeam: true,
    supportsScope: true,
    requiresPods: false,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'capacitor',
    description: 'Zero-delay hitscan long-range beam cannon with optional 1P scope.'
  },
  'melee-combo': {
    delivery: 'melee',
    straightBeam: false,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'melee',
    defaultAmmoMode: 'none',
    description: 'Multi-hit close-quarters saber, sword, or shin-blade combo.'
  },
  boomerang: {
    delivery: 'returning',
    straightBeam: false,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'cooldown',
    description: 'Thrown beam boomerang that arcs and returns to the unit.'
  },
  tethered: {
    delivery: 'tether',
    straightBeam: false,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'physical',
    defaultAmmoMode: 'cooldown',
    description: 'Wire-guided claw, anchor, or tail weapon with physical tether.'
  },
  'remote-pod': {
    delivery: 'remote',
    straightBeam: true,
    supportsScope: false,
    requiresPods: true,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'capacitor',
    description: 'Detached 3D remote weapon units firing straight beams from real muzzles.'
  },
  'curved-missile': {
    delivery: 'homing-physical',
    straightBeam: false,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'physical',
    defaultAmmoMode: 'cooldown',
    description: 'Physical guided or salvo ordnance permitted to curve in flight.'
  },
  'bit-on-form': {
    delivery: 'attach-bits',
    straightBeam: true,
    supportsScope: false,
    requiresPods: true,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'cooldown',
    description: 'Remote bit staves docked directly onto frame hardpoints for enhanced output.'
  },
  'close-burst': {
    delivery: 'point-blank',
    straightBeam: true,
    supportsScope: false,
    requiresPods: false,
    defaultDamageKind: 'beam',
    defaultAmmoMode: 'cooldown',
    description: 'Short-range palm or chest multi-phase beam discharge.'
  }
}

const BUILTIN_FORMS = {
  toggle: {
    reversible: true,
    stagedTransition: true,
    requiresGauge: false,
    description: 'Manual staged mode shift toggling weapon banks and flight posture.'
  },
  gauge: {
    reversible: true,
    stagedTransition: true,
    requiresGauge: true,
    description: 'Resource-driven overdrive or psycommu resonance form.'
  },
  purge: {
    reversible: false,
    stagedTransition: true,
    requiresGauge: false,
    description: 'Ejectable outer armor purge transitioning to lighter core frame.'
  },
  'addon-mount': {
    reversible: true,
    stagedTransition: true,
    requiresGauge: false,
    description: 'External heavy weapon or armor unit docked onto the mobile suit.'
  },
  'mount-ride': {
    reversible: true,
    stagedTransition: true,
    requiresGauge: false,
    description: 'Sub-flight lifter or backpack carrier deployed for mounted assault.'
  },
  'minovsky-glide': {
    reversible: true,
    stagedTransition: true,
    requiresGauge: false,
    description: 'Atmospheric glide or high-speed flight transformation mode.'
  }
}

const BUILTIN_DEFENSES = {
  beam: {
    blocksBeam: true,
    blocksPhysical: true,
    hasShieldHp: true,
    requiresPods: false,
    description: 'Forearm energy beam shield projector with independent shield HP.'
  },
  physical: {
    blocksBeam: true,
    blocksPhysical: true,
    hasShieldHp: true,
    requiresPods: false,
    description: 'Solid anti-beam coated armor shield.'
  },
  hybrid: {
    blocksBeam: true,
    blocksPhysical: true,
    hasShieldHp: true,
    requiresPods: false,
    description: 'Combined physical shield and beam shield emitter system.'
  },
  'remote-barrier': {
    blocksBeam: true,
    blocksPhysical: true,
    hasShieldHp: true,
    requiresPods: true,
    description: 'Remote bit/funnel defensive barrier field deployed around the unit.'
  },
  'parry-evade': {
    blocksBeam: false,
    blocksPhysical: true,
    hasShieldHp: false,
    requiresPods: false,
    description: 'Timed melee deflection, counter stance, or high-speed evade window.'
  },
  'active-cloak': {
    blocksBeam: false,
    blocksPhysical: false,
    hasShieldHp: false,
    requiresPods: false,
    description: 'Optical stealth cloak or anti-beam diffusing mantle.'
  }
}

const BUILTIN_EX = {
  'single-combo': {
    targeting: 'single',
    inPlaceDefault: true,
    defaultFastDuration: 3.5,
    fastDurationRange: Object.freeze([3.0, 4.0]),
    defaultFullDuration: 12.0,
    fullDurationRange: Object.freeze([8.0, 15.0]),
    defaultChargeCost: 1800,
    description: 'Single-target melee rush or precision multi-hit combo EX.'
  },
  'group-barrage': {
    targeting: 'multi',
    inPlaceDefault: true,
    defaultFastDuration: 3.5,
    fastDurationRange: Object.freeze([3.0, 4.0]),
    defaultFullDuration: 12.0,
    fullDurationRange: Object.freeze([8.0, 15.0]),
    defaultChargeCost: 1650,
    description: 'Multi-target full-burst or all-range remote swarm barrage EX.'
  },
  'map-cannon': {
    targeting: 'corridor',
    inPlaceDefault: true,
    defaultFastDuration: 3.2,
    fastDurationRange: Object.freeze([3.0, 4.0]),
    defaultFullDuration: 10.0,
    fullDurationRange: Object.freeze([6.0, 15.0]),
    defaultChargeCost: 1800,
    description: 'High-output piercing corridor beam or wide-area map weapon EX.'
  }
}

const BUILTIN_BUFF_TAGS = {
  'boost-regen': { stat: 'boostRegenMult', op: 'mult', description: 'Boost thruster recovery multiplier.' },
  'lock-range': { stat: 'lockRangeMult', op: 'mult', description: 'Target lock range multiplier.' },
  'shield-break': { stat: 'shieldBreakMult', op: 'mult', description: 'Shield damage multiplier.' },
  'cooldown-regen': { stat: 'cooldownRegenMult', op: 'mult', description: 'Weapon cooldown recovery multiplier.' },
  'armor-dr': { stat: 'damageTakenMult', op: 'mult', description: 'Incoming damage multiplier.' },
  'ammo-cap': { stat: 'maxAmmoMult', op: 'mult', description: 'Magazine capacity multiplier.' },
  'ult-charge': { stat: 'ultChargeMult', op: 'mult', description: 'Ultimate charge rate multiplier.' },
  'power-mult': { stat: 'powerMult', op: 'mult', description: 'Weapon output damage multiplier.' }
}

export const WeaponRegistry = createRegistry('WeaponRegistry', BUILTIN_WEAPONS)
export const FormRegistry = createRegistry('FormRegistry', BUILTIN_FORMS)
export const DefenseRegistry = createRegistry('DefenseRegistry', BUILTIN_DEFENSES)
export const ExRegistry = createRegistry('ExRegistry', BUILTIN_EX)
export const TeamUpRegistry = createRegistry('TeamUpRegistry', {})
export const BuffTagRegistry = createRegistry('BuffTagRegistry', BUILTIN_BUFF_TAGS)

export const registerWeapon = (id, descriptor, opts) => WeaponRegistry.register(id, descriptor, opts)
export const getWeapon = id => WeaponRegistry.get(id)
export const hasWeapon = id => WeaponRegistry.has(id)
export const listWeapons = () => WeaponRegistry.list()

export const registerForm = (id, descriptor, opts) => FormRegistry.register(id, descriptor, opts)
export const getForm = id => FormRegistry.get(id)
export const hasForm = id => FormRegistry.has(id)
export const listForms = () => FormRegistry.list()

export const registerDefense = (id, descriptor, opts) => DefenseRegistry.register(id, descriptor, opts)
export const getDefense = id => DefenseRegistry.get(id)
export const hasDefense = id => DefenseRegistry.has(id)
export const listDefenses = () => DefenseRegistry.list()

export const registerEx = (id, descriptor, opts) => ExRegistry.register(id, descriptor, opts)
export const getEx = id => ExRegistry.get(id)
export const hasEx = id => ExRegistry.has(id)
export const listEx = () => ExRegistry.list()

export const registerTeamUp = (id, descriptor, opts) => TeamUpRegistry.register(id, descriptor, opts)
export const getTeamUp = id => TeamUpRegistry.get(id)
export const hasTeamUp = id => TeamUpRegistry.has(id)
export const listTeamUps = () => TeamUpRegistry.list()

export const registerBuffTag = (id, descriptor, opts) => BuffTagRegistry.register(id, descriptor, opts)
export const getBuffTag = id => BuffTagRegistry.get(id)
export const hasBuffTag = id => BuffTagRegistry.has(id)
export const listBuffTags = () => BuffTagRegistry.list()

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function isValidLabel(value) {
  if (typeof value === 'string' && value.trim()) return true
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && typeof value.en === 'string' && value.en.trim())
}

function validateWeaponTraits(obj, label, errors) {
  if (obj.downValue !== undefined && (!Number.isFinite(obj.downValue) || obj.downValue < 0)) {
    errors.push(`${label}.downValue must be a finite number >= 0`)
  }
  if (obj.staggerSec !== undefined && (!Number.isFinite(obj.staggerSec) || obj.staggerSec < 0)) {
    errors.push(`${label}.staggerSec must be a finite number >= 0`)
  }
  if (obj.shieldBreakMult !== undefined && (!Number.isFinite(obj.shieldBreakMult) || obj.shieldBreakMult <= 0)) {
    errors.push(`${label}.shieldBreakMult must be a finite number > 0`)
  }
  if (obj.knockback !== undefined && !Number.isFinite(obj.knockback)) {
    errors.push(`${label}.knockback must be a finite number`)
  }
  if (obj.splashRadius !== undefined && (!Number.isFinite(obj.splashRadius) || obj.splashRadius < 0)) {
    errors.push(`${label}.splashRadius must be a finite number >= 0`)
  }
  if (obj.destructPower !== undefined && (!Number.isFinite(obj.destructPower) || obj.destructPower < 0)) {
    errors.push(`${label}.destructPower must be a finite number >= 0`)
  }
  if (obj.scope !== undefined && typeof obj.scope !== 'boolean') {
    errors.push(`${label}.scope must be a boolean`)
  }
  if (obj.podCount !== undefined && (!Number.isInteger(obj.podCount) || obj.podCount < 0)) {
    errors.push(`${label}.podCount must be a non-negative integer`)
  }
  if (obj.glyphId !== undefined && (typeof obj.glyphId !== 'string' || !obj.glyphId.trim())) {
    errors.push(`${label}.glyphId must be a non-empty string`)
  }
  if (obj.label !== undefined && !isValidLabel(obj.label)) {
    errors.push(`${label}.label must be a non-empty string or object with non-empty en`)
  }
  if (obj.shortLabel !== undefined && !isValidLabel(obj.shortLabel)) {
    errors.push(`${label}.shortLabel must be a non-empty string or object with non-empty en`)
  }
  if (obj.comboSteps !== undefined) {
    if (!Array.isArray(obj.comboSteps) || obj.comboSteps.length === 0) {
      errors.push(`${label}.comboSteps must be a non-empty array`)
    } else {
      for (let i = 0; i < obj.comboSteps.length; i++) {
        const step = obj.comboSteps[i]
        const sLabel = `${label}.comboSteps[${i}]`
        if (!step || typeof step !== 'object' || Array.isArray(step)) {
          errors.push(`${sLabel} must be an object`)
          continue
        }
        if (step.power !== undefined && (!Number.isFinite(step.power) || step.power <= 0)) {
          errors.push(`${sLabel}.power must be a finite number > 0`)
        }
        if (step.downValue !== undefined && (!Number.isFinite(step.downValue) || step.downValue < 0)) {
          errors.push(`${sLabel}.downValue must be a finite number >= 0`)
        }
        if (step.staggerSec !== undefined && (!Number.isFinite(step.staggerSec) || step.staggerSec < 0)) {
          errors.push(`${sLabel}.staggerSec must be a finite number >= 0`)
        }
        if (step.knockback !== undefined && !Number.isFinite(step.knockback)) {
          errors.push(`${sLabel}.knockback must be a finite number`)
        }
      }
    }
  }
  if (obj.dashHeavy !== undefined) {
    if (!obj.dashHeavy || typeof obj.dashHeavy !== 'object' || Array.isArray(obj.dashHeavy)) {
      errors.push(`${label}.dashHeavy must be an object`)
    } else {
      if (obj.dashHeavy.power !== undefined && (!Number.isFinite(obj.dashHeavy.power) || obj.dashHeavy.power <= 0)) {
        errors.push(`${label}.dashHeavy.power must be a finite number > 0`)
      }
      if (obj.dashHeavy.downValue !== undefined && (!Number.isFinite(obj.dashHeavy.downValue) || obj.dashHeavy.downValue < 0)) {
        errors.push(`${label}.dashHeavy.downValue must be a finite number >= 0`)
      }
      if (obj.dashHeavy.cooldown !== undefined && (!Number.isFinite(obj.dashHeavy.cooldown) || obj.dashHeavy.cooldown < 0)) {
        errors.push(`${label}.dashHeavy.cooldown must be a finite number >= 0`)
      }
    }
  }
  if (obj.altMode !== undefined) {
    if (!obj.altMode || typeof obj.altMode !== 'object' || Array.isArray(obj.altMode)) {
      errors.push(`${label}.altMode must be an object`)
    } else {
      if (typeof obj.altMode.id !== 'string' || !obj.altMode.id.trim()) {
        errors.push(`${label}.altMode.id must be a non-empty string`)
      }
      if (obj.altMode.behavior !== undefined && !WeaponRegistry.has(obj.altMode.behavior)) {
        errors.push(`${label}.altMode.behavior "${obj.altMode.behavior}" is not registered in WeaponRegistry`)
      }
      validateWeaponTraits(obj.altMode, `${label}.altMode`, errors)
    }
  }
}

/**
 * Resolve the active Ultimate/EX for a unit in a given form:
 * `form.ultId ?? spec.defaultUltId`, sharing a single 100% Ult gauge across forms.
 * Defaults to Fast EX pacing (3-4s); pass `{ mode: 'full' }` for Full EX rooms.
 */
export function resolveUnitUlt(spec, formId, opts = {}) {
  if (!spec || typeof spec !== 'object' || !spec.ults || typeof spec.ults !== 'object') {
    return null
  }
  const forms = Array.isArray(spec.forms) ? spec.forms : []
  const form = formId != null
    ? (forms.find(f => f && f.id === formId) ?? null)
    : (forms[0] ?? null)
  const ultId = form?.ultId ?? spec.defaultUltId ?? null
  if (typeof ultId !== 'string' || !Object.hasOwn(spec.ults, ultId)) {
    return null
  }
  const ult = spec.ults[ultId]
  if (!ult || typeof ult !== 'object') return null
  const categorySpec = ExRegistry.get(ult.category)
  const mode = opts?.mode === 'full' ? 'full' : 'fast'
  const duration = mode === 'full'
    ? (Number.isFinite(ult.fullDuration) ? ult.fullDuration : (categorySpec?.defaultFullDuration ?? 12.0))
    : (Number.isFinite(ult.fastDuration) ? ult.fastDuration : (categorySpec?.defaultFastDuration ?? 3.5))
  return {
    ...ult,
    id: ultId,
    formId: form?.id ?? null,
    sharedGauge: true,
    mode,
    duration,
    categorySpec
  }
}

/**
 * Validate a declarative UnitManifest against Contract v1.1 and the live
 * pluggable registries (so newly registered future capabilities pass with
 * zero edits to this validator).
 */
export function validateUnitSpec(spec) {
  const errors = []
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['UnitManifest must be a non-null object'] }
  }

  if (spec.schemaVersion !== 1 && spec.schemaVersion !== 2) {
    errors.push(`schemaVersion must be 1 or 2 (got ${JSON.stringify(spec.schemaVersion)})`)
  }
  if (!Number.isInteger(spec.unitId) || spec.unitId < 0 || spec.unitId > 65535) {
    errors.push(`unitId must be a uint16 integer in 0..65535 (got ${JSON.stringify(spec.unitId)})`)
  }
  if (typeof spec.slug !== 'string' || !SLUG_RE.test(spec.slug)) {
    errors.push(`slug must be lowercase kebab-case (got ${JSON.stringify(spec.slug)})`)
  }
  if (typeof spec.code !== 'string' || !spec.code.trim()) {
    errors.push('code must be a non-empty string')
  }
  if (typeof spec.shortTag !== 'string' || spec.shortTag.trim().length < 2 || spec.shortTag.trim().length > 6) {
    errors.push(`shortTag must be 2..6 characters (got ${JSON.stringify(spec.shortTag)})`)
  }
  if (!spec.name || typeof spec.name !== 'object' || typeof spec.name.en !== 'string' || !spec.name.en.trim()) {
    errors.push('name.en must be a non-empty string')
  }

  if (spec.entityRole !== undefined && (typeof spec.entityRole !== 'string' || !spec.entityRole.trim())) {
    errors.push('entityRole must be a non-empty string')
  }
  if (spec.synergyTags !== undefined) {
    if (!Array.isArray(spec.synergyTags) || !spec.synergyTags.every(t => typeof t === 'string' && t.trim())) {
      errors.push('synergyTags must be an array of non-empty strings')
    }
  }
  if (spec.lodPolicy !== undefined) {
    const lp = spec.lodPolicy
    if (!lp || typeof lp !== 'object' || Array.isArray(lp)) {
      errors.push('lodPolicy must be an object')
    } else {
      for (const k of ['heroMinLod', 'desktopRivalMinLod', 'mobileRivalMinLod']) {
        if (lp[k] !== undefined && (!Number.isInteger(lp[k]) || lp[k] < 0)) {
          errors.push(`lodPolicy.${k} must be a non-negative integer`)
        }
      }
    }
  }

  // Chassis validation
  const c = spec.chassis
  if (!c || typeof c !== 'object' || Array.isArray(c)) {
    errors.push('chassis must be an object')
  } else {
    if (typeof c.proportions !== 'string' || !c.proportions.trim()) {
      errors.push('chassis.proportions must be a non-empty string')
    }
    if (!Number.isFinite(c.height) || c.height <= 0) {
      errors.push('chassis.height must be a finite positive number')
    }
    if (!Number.isFinite(c.hitRadius) || c.hitRadius <= 0) {
      errors.push('chassis.hitRadius must be a finite positive number')
    }
    if (!Array.isArray(c.cameraOffset) || c.cameraOffset.length !== 3 || !c.cameraOffset.every(Number.isFinite)) {
      errors.push('chassis.cameraOffset must be a 3-number tuple [x, y, z]')
    }
    if (typeof c.eye1PNode !== 'string' || !c.eye1PNode.trim()) {
      errors.push('chassis.eye1PNode must be a non-empty string')
    }
    if (!c.mobilityMod || typeof c.mobilityMod !== 'object' || Array.isArray(c.mobilityMod)) {
      errors.push('chassis.mobilityMod must be an object')
    } else {
      for (const [k, v] of Object.entries(c.mobilityMod)) {
        if (!Number.isFinite(v) || v <= 0) {
          errors.push(`chassis.mobilityMod.${k} must be a finite positive number`)
        }
      }
    }
  }

  if (typeof spec.armorTrait !== 'string' || !spec.armorTrait.trim()) {
    errors.push('armorTrait must be a non-empty string')
  }

  // rigCaps validation
  const rc = spec.rigCaps
  if (!rc || typeof rc !== 'object' || Array.isArray(rc)) {
    errors.push('rigCaps must be an object')
  } else {
    for (const flag of ['arms', 'legs', 'wings', 'subArms', 'tail']) {
      if (typeof rc[flag] !== 'boolean') {
        errors.push(`rigCaps.${flag} must be a boolean`)
      }
    }
    if (!Number.isInteger(rc.pods) || rc.pods < 0) {
      errors.push('rigCaps.pods must be a non-negative integer')
    }
  }

  // Defense validation
  if (!spec.defense || typeof spec.defense !== 'object' || Array.isArray(spec.defense)) {
    errors.push('defense must be an object')
  } else if (!DefenseRegistry.has(spec.defense.type)) {
    errors.push(`defense.type "${spec.defense.type}" is not registered in DefenseRegistry`)
  }

  // Ults validation
  const ults = spec.ults
  const ultKeys = ults && typeof ults === 'object' && !Array.isArray(ults) ? Object.keys(ults) : []
  if (!ultKeys.length) {
    errors.push('ults must define at least one EX entry')
  } else {
    for (const key of ultKeys) {
      const ult = ults[key]
      if (!ult || typeof ult !== 'object') {
        errors.push(`ults.${key} must be an object`)
        continue
      }
      if (!ExRegistry.has(ult.category)) {
        errors.push(`ults.${key}.category "${ult.category}" is not registered in ExRegistry`)
      }
      if (typeof ult.inPlace !== 'boolean') {
        errors.push(`ults.${key}.inPlace must be a boolean`)
      }
      if (!Number.isFinite(ult.fastDuration) || ult.fastDuration <= 0 || ult.fastDuration > 6) {
        errors.push(`ults.${key}.fastDuration must be within (0, 6] seconds`)
      }
      if (!Number.isFinite(ult.fullDuration) || ult.fullDuration < (ult.fastDuration || 0) || ult.fullDuration > 20) {
        errors.push(`ults.${key}.fullDuration must be >= fastDuration and <= 20 seconds`)
      }
      if (!Number.isFinite(ult.chargeCost) || ult.chargeCost <= 0) {
        errors.push(`ults.${key}.chargeCost must be a finite positive number`)
      }
    }
  }

  if (spec.defaultUltId != null) {
    if (typeof spec.defaultUltId !== 'string' || !ults || !Object.hasOwn(ults, spec.defaultUltId)) {
      errors.push(`defaultUltId "${spec.defaultUltId}" does not match any entry in ults`)
    }
  }

  // Forms validation
  if (!Array.isArray(spec.forms) || spec.forms.length === 0) {
    errors.push('forms must be a non-empty array')
  } else {
    const seenForms = new Set()
    for (let i = 0; i < spec.forms.length; i++) {
      const form = spec.forms[i]
      const label = `forms[${i}]`
      if (!form || typeof form !== 'object') {
        errors.push(`${label} must be an object`)
        continue
      }
      if (typeof form.id !== 'string' || !form.id.trim()) {
        errors.push(`${label}.id must be a non-empty string`)
      } else if (seenForms.has(form.id)) {
        errors.push(`duplicate form id "${form.id}"`)
      } else {
        seenForms.add(form.id)
      }
      if (!FormRegistry.has(form.trigger)) {
        errors.push(`${label}.trigger "${form.trigger}" is not registered in FormRegistry`)
      }
      const resolvedUltId = form.ultId ?? spec.defaultUltId
      if (typeof resolvedUltId !== 'string' || !ults || !Object.hasOwn(ults, resolvedUltId)) {
        errors.push(`${label} resolves to missing ult "${resolvedUltId}" (set form.ultId or spec.defaultUltId)`)
      }
      if (!Array.isArray(form.banks) || form.banks.length === 0) {
        errors.push(`${label}.banks must be a non-empty array`)
      } else {
        const seenSlots = new Set()
        for (let b = 0; b < form.banks.length; b++) {
          const bank = form.banks[b]
          const bLabel = `${label}.banks[${b}]`
          if (!bank || typeof bank !== 'object') {
            errors.push(`${bLabel} must be an object`)
            continue
          }
          if (!Number.isInteger(bank.slot) || bank.slot < 1) {
            errors.push(`${bLabel}.slot must be an integer >= 1`)
          } else if (seenSlots.has(bank.slot)) {
            errors.push(`${label} has duplicate bank slot ${bank.slot}`)
          } else {
            seenSlots.add(bank.slot)
          }
          if (typeof bank.id !== 'string' || !bank.id.trim()) {
            errors.push(`${bLabel}.id must be a non-empty string`)
          }
          if (!WeaponRegistry.has(bank.behavior)) {
            errors.push(`${bLabel}.behavior "${bank.behavior}" is not registered in WeaponRegistry`)
          }
          if (typeof bank.damageKind !== 'string' || !bank.damageKind.trim()) {
            errors.push(`${bLabel}.damageKind must be a non-empty string`)
          }
          if (typeof bank.ammoMode !== 'string' || !bank.ammoMode.trim()) {
            errors.push(`${bLabel}.ammoMode must be a non-empty string`)
          }
          validateWeaponTraits(bank, bLabel, errors)
        }
      }
    }
  }

  return { ok: errors.length === 0, errors }
}
