// Declarative UnitManifest registry (Contract v1) for the 4 SEED Arena units.
// Canon-faithful to arena/arsenal.mjs and trio/*.js.

import { arsenal } from './arsenal.mjs'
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

function arsenalSlot(slot, id, behavior, arsenalIndex, damageKind, ammoMode, extra = {}) {
  const entry = arsenal[arsenalIndex]
  return {
    slot,
    id,
    behavior,
    arsenalIndex,
    damageKind,
    ammoMode,
    cost: entry.cost,
    range: entry.range,
    windup: entry.windup,
    recovery: entry.recovery,
    power: entry.power,
    ...(entry.flight ? { flight: entry.flight } : {}),
    ...extra
  }
}

export const DEFAULT_UNIT_ID = 0

const STRIKE_FREEDOM_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 0,
  slug: 'strike-freedom',
  code: 'ZGMF-X20A',
  shortTag: 'SF',
  name: {
    en: 'Strike Freedom Gundam',
    'zh-HK': '突擊自由高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.92,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Helmet',
    mobilityMod: {
      dashAccel: 1.0,
      wolTopSpeed: 1.0,
      meleeLunge: 1.0
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 8
  },
  defense: {
    type: 'beam',
    activeE: { clip: 'guard', emitter: 'Halo' },
    passiveF: { toggle: true, emitter: 'Halo' }
  },
  defaultUltId: 'himat-full-burst',
  forms: [
    {
      id: 'heavy',
      trigger: 'toggle',
      banks: [
        arsenalSlot(1, 'twin-rifles', 'beam-bolt', 2, 'beam', 'capacitor'),
        arsenalSlot(2, 'linked-sniper', 'hitscan-sniper', 5, 'beam', 'capacitor', { scope: true }),
        arsenalSlot(3, 'railguns', 'beam-bolt', 7, 'physical', 'capacitor')
      ],
      ultId: 'himat-full-burst'
    },
    {
      id: 'wings-of-light',
      trigger: 'toggle',
      deployClip: 'Aurora',
      retractClip: 'Aurora',
      banks: [
        arsenalSlot(1, 'super-dragoon', 'remote-pod', 6, 'beam', 'capacitor', { podCount: 8 }),
        arsenalSlot(2, 'super-lacerta', 'melee-combo', 1, 'melee', 'none'),
        arsenalSlot(3, 'callidus', 'close-burst', 8, 'beam', 'capacitor')
      ],
      ultId: 'himat-full-burst'
    }
  ],
  ults: {
    'himat-full-burst': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.5,
      fullDuration: 10.5,
      studioClip: 'Corona',
      arsenalIndex: 4,
      power: arsenal[4].power,
      range: arsenal[4].range,
      chargeCost: 1800
    }
  }
})

const DESTINY_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 1,
  slug: 'destiny',
  code: 'ZGMF-X42S',
  shortTag: 'DES',
  name: {
    en: 'Destiny Gundam',
    'zh-HK': '命運高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.92,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.12,
      wolTopSpeed: 1.08,
      meleeLunge: 1.10
    }
  },
  armorTrait: 'ps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 0
  },
  defense: {
    type: 'hybrid',
    activeE: { clip: 'guard_active', studioClip: 'solidus', emitter: 'Solidus' },
    passiveF: { clip: 'guard_passive', studioClip: 'shieldLong', node: 'Shield' },
    passiveG: { clip: 'guard_passive', node: 'Shield' }
  },
  defaultUltId: 'arondight-palma-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      banks: [
        { slot: 1, id: 'rifle', behavior: 'beam-bolt', altId: 'vulcan', damageKind: 'beam', ammoMode: 'capacitor' },
        { slot: 2, id: 'cannon', behavior: 'hitscan-sniper', damageKind: 'beam', ammoMode: 'capacitor', scope: true, studioClip: 'cannon' },
        { slot: 3, id: 'flash', behavior: 'boomerang', damageKind: 'beam', ammoMode: 'cooldown', studioClip: 'flash' }
      ],
      ultId: 'm2000gx-pierce'
    },
    {
      id: 'wings-of-light',
      trigger: 'toggle',
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'light',
      studioRetractClip: 'folded',
      banks: [
        { slot: 1, id: 'arondight', behavior: 'melee-combo', damageKind: 'melee', ammoMode: 'none', studioClip: 'arondight' },
        { slot: 2, id: 'palma', behavior: 'close-burst', damageKind: 'beam', ammoMode: 'cooldown', studioClip: 'palma' },
        { slot: 3, id: 'flashSaber', behavior: 'melee-combo', damageKind: 'melee', ammoMode: 'none', studioClip: 'flashSaber' }
      ],
      ultId: 'arondight-palma-ex'
    }
  ],
  ults: {
    'arondight-palma-ex': {
      category: 'single-combo',
      inPlace: true,
      fastDuration: 3.5,
      fullDuration: 12.0,
      studioClip: 'arondightEX',
      chargeCost: 1800
    },
    'm2000gx-pierce': {
      category: 'map-cannon',
      inPlace: true,
      fastDuration: 3.2,
      fullDuration: 6.1,
      studioClip: 'cannon',
      chargeCost: 1950
    }
  }
})

const INFINITE_JUSTICE_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 2,
  slug: 'infinite-justice',
  code: 'ZGMF-X19A',
  shortTag: 'IJ',
  name: {
    en: 'Infinite Justice Gundam',
    'zh-HK': '無限正義高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.90,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.08,
      wolTopSpeed: 1.04,
      meleeLunge: 1.15
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: true,
    subArms: false,
    tail: false,
    pods: 0
  },
  defense: {
    type: 'hybrid',
    activeE: { clip: 'guard_active', emitter: 'Guard' },
    passiveF: { clip: 'guard_passive', node: 'Shield' }
  },
  defaultUltId: 'griffon-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      banks: [
        { slot: 1, id: 'rifle', behavior: 'beam-bolt', altId: 'vulcan', damageKind: 'beam', ammoMode: 'capacitor' },
        { slot: 2, id: 'edge', behavior: 'boomerang', damageKind: 'beam', ammoMode: 'cooldown', studioClip: 'edge' },
        { slot: 3, id: 'grapple', behavior: 'tethered', damageKind: 'physical', ammoMode: 'cooldown', studioClip: 'grapple' }
      ],
      ultId: 'griffon-ex'
    },
    {
      id: 'fatum-ride',
      trigger: 'mount-ride',
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'ride',
      studioRetractClip: 'spread',
      banks: [
        { slot: 1, id: 'lacerta', behavior: 'melee-combo', altId: 'staff', damageKind: 'melee', ammoMode: 'none', studioClip: 'lacerta' },
        { slot: 2, id: 'griffon', behavior: 'melee-combo', damageKind: 'melee', ammoMode: 'cooldown', studioClip: 'griffon' },
        { slot: 3, id: 'hyper', behavior: 'beam-bolt', damageKind: 'beam', ammoMode: 'capacitor', studioClip: 'hyper' }
      ],
      ultId: 'fatum-volley-ex'
    }
  ],
  ults: {
    'griffon-ex': {
      category: 'single-combo',
      inPlace: true,
      fastDuration: 3.6,
      fullDuration: 14.2,
      studioClip: 'justiceEX',
      chargeCost: 1750
    },
    'fatum-volley-ex': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.4,
      fullDuration: 8.4,
      studioClip: 'fatum',
      chargeCost: 1850
    }
  }
})

const LEGEND_SPEC = deepFreeze({
  schemaVersion: 1,
  unitId: 3,
  slug: 'legend',
  code: 'ZGMF-X666S',
  shortTag: 'LEG',
  name: {
    en: 'Legend Gundam',
    'zh-HK': '傳說高達'
  },
  chassis: {
    proportions: 'sd',
    height: 1.0,
    hitRadius: 0.94,
    cameraOffset: [0, 0.42, 4.6],
    eye1PNode: 'Eye1P',
    mobilityMod: {
      dashAccel: 1.0,
      wolTopSpeed: 1.0,
      meleeLunge: 0.98
    }
  },
  armorTrait: 'vps-armor',
  rigCaps: {
    arms: true,
    legs: true,
    wings: false,
    subArms: false,
    tail: false,
    pods: 10
  },
  defense: {
    type: 'beam',
    activeE: { clip: 'guard_active', emitter: 'GuardL' },
    passiveF: { clip: 'guard_passive', studioClip: 'aegis', emitter: 'GuardR' }
  },
  defaultUltId: 'dragoon-system-ex',
  forms: [
    {
      id: 'standard',
      trigger: 'toggle',
      banks: [
        { slot: 1, id: 'rifle', behavior: 'beam-bolt', altId: 'vulcan', damageKind: 'beam', ammoMode: 'capacitor' },
        { slot: 2, id: 'mounted', behavior: 'beam-bolt', damageKind: 'beam', ammoMode: 'capacitor', studioClip: 'mounted' },
        { slot: 3, id: 'staff', behavior: 'melee-combo', altId: 'sabers', damageKind: 'melee', ammoMode: 'none', studioClip: 'staff' }
      ]
    },
    {
      id: 'all-range',
      trigger: 'toggle',
      deployClip: 'mode_deploy',
      retractClip: 'mode_retract',
      studioDeployClip: 'formation',
      studioRetractClip: 'disc',
      banks: [
        { slot: 1, id: 'dragoon', behavior: 'remote-pod', damageKind: 'beam', ammoMode: 'capacitor', podCount: 10, studioClip: 'dragoon' },
        { slot: 2, id: 'crossFire', behavior: 'remote-pod', damageKind: 'beam', ammoMode: 'cooldown', podCount: 8, studioClip: 'crossFire' },
        { slot: 3, id: 'spikes', behavior: 'remote-pod', damageKind: 'beam', ammoMode: 'cooldown', podCount: 2, studioClip: 'spikes' }
      ],
      ultId: 'dragoon-system-ex'
    }
  ],
  ults: {
    'dragoon-system-ex': {
      category: 'group-barrage',
      inPlace: true,
      fastDuration: 3.8,
      fullDuration: 15.2,
      studioClip: 'legendEx',
      chargeCost: 1850
    }
  }
})

export const UNIT_SPECS = Object.freeze([
  STRIKE_FREEDOM_SPEC,
  DESTINY_SPEC,
  INFINITE_JUSTICE_SPEC,
  LEGEND_SPEC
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
