// Canonical Unit Cartridge v2 schema validator & binary container helpers (D2/D4/D7/D8).
// Shared by scripts/import-unit-cartridge.mjs, arena/bake-rig.mjs, arena/pack.mjs,
// arena/model.mjs, and scripts/check-perf-invariants.mjs.
import { SUPPORTED_LOCALES } from './locale.mjs'

export const CARTRIDGE_VERSION = 4
export const REQUIRED_CARTRIDGE_LOCALES = SUPPORTED_LOCALES
export const REQUIRED_CARTRIDGE_SOCKETS = Object.freeze([
  'eye1P',
  'gripR',
  'gripL',
  'forearmMountL',
  'damageVents',
])
export const REQUIRED_TIMELINE_FIELDS = Object.freeze([
  'clip',
  'windupFrames',
  'activeHitWindow',
  'cancelWindow',
  'lungeImpulse',
  'downValue',
  'hitStopMs',
  'vfxCueFrame',
  'audioCueFrame',
])

export function validateCartridgeSpecV2(spec) {
  const errors = []
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['spec must be an object'] }
  }
  if (spec.schemaVersion !== 2) errors.push(`schemaVersion must be 2 (got ${spec.schemaVersion})`)
  if (!Number.isInteger(spec.unitId) || spec.unitId < 0) errors.push(`unitId must be non-negative integer`)
  if (typeof spec.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(spec.slug)) errors.push(`invalid slug "${spec.slug}"`)
  if (typeof spec.code !== 'string' || !spec.code.trim()) errors.push('missing chassis code')
  if (typeof spec.shortTag !== 'string' || !spec.shortTag.trim()) errors.push('missing shortTag')

  if (!spec.locales || typeof spec.locales !== 'object') {
    errors.push('missing locales map')
  } else {
    for (const loc of REQUIRED_CARTRIDGE_LOCALES) {
      const entry = spec.locales[loc]
      if (!entry || typeof entry.name !== 'string' || !entry.name.trim()) {
        errors.push(`missing locales["${loc}"].name`)
      }
      if (!entry || typeof entry.shortTag !== 'string' || !entry.shortTag.trim()) {
        errors.push(`missing locales["${loc}"].shortTag`)
      }
    }
  }

  if (!spec.sockets || typeof spec.sockets !== 'object') {
    errors.push('missing sockets map')
  } else {
    for (const key of REQUIRED_CARTRIDGE_SOCKETS) {
      if (key === 'damageVents') {
        if (!Array.isArray(spec.sockets.damageVents) || spec.sockets.damageVents.length < 1) {
          errors.push('sockets.damageVents must be a non-empty array')
        }
      } else if (typeof spec.sockets[key] !== 'string' || !spec.sockets[key].trim()) {
        errors.push(`missing sockets.${key}`)
      }
    }
  }

  if (!Array.isArray(spec.hideIn1P)) errors.push('hideIn1P must be an array')
  if (!spec.attachmentStates || typeof spec.attachmentStates !== 'object' || !Object.keys(spec.attachmentStates).length) {
    errors.push('attachmentStates must be a non-empty object')
  }
  if (!spec.capabilities || typeof spec.capabilities !== 'object') errors.push('missing capabilities object')
  if (!spec.vfxBindings || typeof spec.vfxBindings !== 'object' || !Object.keys(spec.vfxBindings).length) {
    errors.push('vfxBindings must be a non-empty object')
  }
  if (!spec.audioPreset || typeof spec.audioPreset !== 'object' || !Object.keys(spec.audioPreset).length) {
    errors.push('audioPreset must be a non-empty object')
  }
  if (!spec.actionTimeline || typeof spec.actionTimeline !== 'object' || !Object.keys(spec.actionTimeline).length) {
    errors.push('actionTimeline must be a non-empty object')
  } else {
    for (const [actId, row] of Object.entries(spec.actionTimeline)) {
      if (!row || typeof row !== 'object') {
        errors.push(`actionTimeline.${actId} must be an object`)
        continue
      }
      for (const field of REQUIRED_TIMELINE_FIELDS) {
        if (row[field] === undefined || row[field] === null) {
          errors.push(`actionTimeline.${actId} missing ${field}`)
        }
      }
      if (Array.isArray(row.activeHitWindow) && row.activeHitWindow.length !== 2) {
        errors.push(`actionTimeline.${actId}.activeHitWindow must have 2 frame indices`)
      }
      if (Array.isArray(row.cancelWindow) && row.cancelWindow.length !== 2) {
        errors.push(`actionTimeline.${actId}.cancelWindow must have 2 frame indices`)
      }
    }
  }

  if (!spec.damageModel || !Array.isArray(spec.damageModel.tiers) || spec.damageModel.tiers.length < 2) {
    errors.push('damageModel.tiers must define at least Tier 1 and Tier 2 thresholds')
  }
  if (!spec.reactions || typeof spec.reactions !== 'object') {
    errors.push('missing reactions object')
  } else if (!Number.isFinite(spec.reactions.flinchDeg) || !Number.isFinite(spec.reactions.flinchSec)) {
    errors.push('reactions must include numeric flinchDeg and flinchSec')
  }
  if (!spec.statusProfiles || typeof spec.statusProfiles !== 'object') {
    errors.push('missing statusProfiles object')
  }

  if (!Array.isArray(spec.forms) || spec.forms.length < 1) {
    errors.push('forms must be a non-empty array')
  }
  if (!spec.ults || typeof spec.ults !== 'object' || !Object.keys(spec.ults).length) {
    errors.push('ults must be a non-empty object')
  }

  return { ok: errors.length === 0, errors }
}

/** Extract localized name for a Cartridge spec using exact 7-locale fallback chain. */
export function resolveCartridgeLocaleName(spec, locale = 'en') {
  const table = spec?.locales
  if (table && typeof table === 'object') {
    const entry = table[locale] || table.en || table['zh-HK']
    if (entry?.name) return entry.name
  }
  return spec?.name?.[locale] || spec?.name?.en || spec?.slug || 'Unknown'
}

export function resolveCartridgeShortTag(spec, locale = 'en') {
  const table = spec?.locales
  if (table && typeof table === 'object') {
    const entry = table[locale] || table.en
    if (entry?.shortTag) return entry.shortTag
  }
  return spec?.shortTag || 'MS'
}
