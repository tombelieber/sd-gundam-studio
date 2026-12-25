// Declarative UnitManifest registry (Cartridge v2) loaded straight from
// units/*/unit.spec.json so adding a new Gundam requires zero JS/Rust engine edits.
import strikeFreedomRaw from '../units/strike-freedom/unit.spec.json' with { type: 'json' }
import destinyRaw from '../units/destiny/unit.spec.json' with { type: 'json' }
import infiniteJusticeRaw from '../units/infinite-justice/unit.spec.json' with { type: 'json' }
import legendRaw from '../units/legend/unit.spec.json' with { type: 'json' }
import { validateUnitSpec } from './unit-registry.mjs'

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

export const DEFAULT_UNIT_ID = 0

export const UNIT_SPECS = Object.freeze([
  deepFreeze(structuredClone(strikeFreedomRaw)),
  deepFreeze(structuredClone(destinyRaw)),
  deepFreeze(structuredClone(infiniteJusticeRaw)),
  deepFreeze(structuredClone(legendRaw)),
])

const BUILTIN_IDS = new Set(UNIT_SPECS.map(s => s.unitId))
const specsById = new Map()
const specsBySlug = new Map()
const specsByCode = new Map()

function indexSpec(spec) {
  specsById.set(spec.unitId, spec)
  specsBySlug.set(spec.slug, spec)
  specsByCode.set(spec.code.toUpperCase(), spec)
}

for (const spec of UNIT_SPECS) {
  indexSpec(spec)
}

export function getUnitSpec(idOrSlug) {
  if (typeof idOrSlug === 'number') {
    return Number.isInteger(idOrSlug) ? (specsById.get(idOrSlug) ?? null) : null
  }
  if (typeof idOrSlug === 'string') {
    const trimmed = idOrSlug.trim()
    if (!trimmed) return null
    if (/^\d+$/.test(trimmed)) {
      return specsById.get(Number(trimmed)) ?? null
    }
    const lower = trimmed.toLowerCase()
    if (specsBySlug.has(lower)) return specsBySlug.get(lower)
    return specsByCode.get(trimmed.toUpperCase()) ?? null
  }
  return null
}

export function listUnitSpecs() {
  return Array.from(specsById.values())
}

export function registerUnitSpec(spec, opts = {}) {
  const result = validateUnitSpec(spec)
  if (!result.ok) {
    throw new Error(`Invalid UnitManifest: ${result.errors.join('; ')}`)
  }
  if ((specsById.has(spec.unitId) || specsBySlug.has(spec.slug)) && !opts.override) {
    throw new Error(`UnitManifest unitId=${spec.unitId} or slug="${spec.slug}" is already registered`)
  }
  const frozen = deepFreeze(structuredClone(spec))
  indexSpec(frozen)
  return frozen
}

export function unregisterUnitSpec(idOrSlug) {
  const spec = getUnitSpec(idOrSlug)
  if (!spec) return false
  if (BUILTIN_IDS.has(spec.unitId)) {
    throw new Error(`Cannot unregister built-in unit "${spec.slug}"`)
  }
  specsById.delete(spec.unitId)
  specsBySlug.delete(spec.slug)
  specsByCode.delete(spec.code.toUpperCase())
  return true
}
