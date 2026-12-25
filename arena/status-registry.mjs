// Open 4-channel 3D Damage, Hit-Reaction & Status System (D8).
// Pure headless module (zero Three.js/DOM imports) so Rust crates/sim-core
// mirrors the exact bit layout and damage tier curves in Phase 3.

export const STATUS_BIT = Object.freeze({
  STAGGER: 0,
  KNOCKDOWN: 1,
  WAKEUP_INVULN: 2,
  SHIELD_BROKEN: 3,
  GUARD_IMPACT: 4,
  OVERDRIVE: 5,
  CLOAK: 6,
  ARMOR_DEPLETED: 7,
  EMP_JAMMED: 8,
  BURNING: 9,
})

export const STATUS_BUILTIN_NAMES = Object.freeze(Object.keys(STATUS_BIT))
export const FIRST_CUSTOM_STATUS_BIT = 10
export const MAX_STATUS_BITS = 32

const DEFAULT_STATUS_PROFILES = Object.freeze({
  STAGGER: {
    bit: STATUS_BIT.STAGGER,
    emissiveRgb: [0.95, 0.42, 0.14],
    intensity: 0.35,
    desaturate: 0,
    alpha: 1,
    sparkColor: '#ffad52',
    smoke: false,
  },
  KNOCKDOWN: {
    bit: STATUS_BIT.KNOCKDOWN,
    emissiveRgb: [0.85, 0.22, 0.18],
    intensity: 0.4,
    desaturate: 0.12,
    alpha: 1,
    sparkColor: '#ff8a5c',
    smoke: true,
  },
  WAKEUP_INVULN: {
    bit: STATUS_BIT.WAKEUP_INVULN,
    emissiveRgb: [0.35, 0.85, 1.0],
    intensity: 0.06,
    desaturate: 0,
    alpha: 1,
    sparkColor: null,
    smoke: false,
  },
  SHIELD_BROKEN: {
    bit: STATUS_BIT.SHIELD_BROKEN,
    emissiveRgb: [1.0, 0.24, 0.16],
    intensity: 0.55,
    desaturate: 0.08,
    alpha: 1,
    sparkColor: '#5de8ff',
    smoke: true,
  },
  GUARD_IMPACT: {
    bit: STATUS_BIT.GUARD_IMPACT,
    emissiveRgb: [0.42, 0.92, 1.0],
    intensity: 0.65,
    desaturate: 0,
    alpha: 1,
    sparkColor: '#8ef5ff',
    smoke: false,
  },
  OVERDRIVE: {
    bit: STATUS_BIT.OVERDRIVE,
    emissiveRgb: [1.0, 0.32, 0.56],
    intensity: 0.8,
    desaturate: 0,
    alpha: 1,
    sparkColor: '#ff8cc2',
    smoke: false,
  },
  CLOAK: {
    bit: STATUS_BIT.CLOAK,
    emissiveRgb: [0.22, 0.65, 1.0],
    intensity: 0.18,
    desaturate: 0.15,
    alpha: 0.24,
    sparkColor: null,
    smoke: false,
  },
  ARMOR_DEPLETED: {
    bit: STATUS_BIT.ARMOR_DEPLETED,
    emissiveRgb: [0.1, 0.1, 0.12],
    intensity: 0,
    desaturate: 0.85,
    alpha: 1,
    sparkColor: '#ffcf66',
    smoke: true,
  },
  EMP_JAMMED: {
    bit: STATUS_BIT.EMP_JAMMED,
    emissiveRgb: [0.3, 0.78, 1.0],
    intensity: 0.5,
    desaturate: 0.2,
    alpha: 1,
    sparkColor: '#66e0ff',
    smoke: false,
  },
  BURNING: {
    bit: STATUS_BIT.BURNING,
    emissiveRgb: [1.0, 0.36, 0.08],
    intensity: 0.72,
    desaturate: 0,
    alpha: 1,
    sparkColor: '#ff7033',
    smoke: true,
  },
})

export const DEFAULT_DAMAGE_MODEL = Object.freeze({
  tiers: Object.freeze([
    Object.freeze({ tier: 0, hpBelow: 1.01, scorch: 0.0, roughnessBoost: 0.0, sparks: false, smoke: false }),
    Object.freeze({ tier: 1, hpBelow: 0.70, scorch: 0.45, roughnessBoost: 0.22, sparks: false, smoke: false }),
    Object.freeze({ tier: 2, hpBelow: 0.35, scorch: 0.85, roughnessBoost: 0.36, sparks: true, smoke: true }),
  ]),
  breakableParts: Object.freeze([]),
})

export function createStatusEffectRegistry(initial = DEFAULT_STATUS_PROFILES) {
  const byId = new Map()
  const byBit = new Array(MAX_STATUS_BITS).fill(null)

  function freezeProfile(id, bit, spec) {
    const rgb = Array.isArray(spec.emissiveRgb) && spec.emissiveRgb.length === 3
      ? Object.freeze([+spec.emissiveRgb[0] || 0, +spec.emissiveRgb[1] || 0, +spec.emissiveRgb[2] || 0])
      : Object.freeze([0, 0, 0])
    return Object.freeze({
      id,
      bit,
      emissiveRgb: rgb,
      intensity: Number.isFinite(spec.intensity) ? Math.max(0, Math.min(2, spec.intensity)) : 0,
      desaturate: Number.isFinite(spec.desaturate) ? Math.max(0, Math.min(1, spec.desaturate)) : 0,
      alpha: Number.isFinite(spec.alpha) ? Math.max(0.05, Math.min(1, spec.alpha)) : 1,
      sparkColor: typeof spec.sparkColor === 'string' ? spec.sparkColor : null,
      smoke: Boolean(spec.smoke),
      builtin: Boolean(spec._builtin),
    })
  }

  function register(id, spec = {}, opts = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new TypeError('StatusEffectRegistry: id must be a non-empty string')
    }
    const key = id.trim().toUpperCase()
    const existing = byId.get(key)
    let bit = Number.isInteger(spec.bit) ? spec.bit : existing?.bit
    if (!Number.isInteger(bit)) {
      for (let b = FIRST_CUSTOM_STATUS_BIT; b < MAX_STATUS_BITS; b++) {
        if (!byBit[b]) { bit = b; break }
      }
    }
    if (!Number.isInteger(bit) || bit < 0 || bit >= MAX_STATUS_BITS) {
      throw new RangeError(`StatusEffectRegistry: no valid bit [0..31] for "${key}"`)
    }
    if (byBit[bit] && byBit[bit].id !== key && !opts.override) {
      throw new Error(`StatusEffectRegistry: bit ${bit} already used by "${byBit[bit].id}"`)
    }
    if (existing && !opts.override) {
      throw new Error(`StatusEffectRegistry: status "${key}" is already registered`)
    }
    if (existing && existing.bit !== bit && byBit[existing.bit] === existing) {
      byBit[existing.bit] = null
    }
    const record = freezeProfile(key, bit, { ...spec, _builtin: Boolean(opts._builtin) })
    byId.set(key, record)
    byBit[bit] = record
    return record
  }

  function unregister(id) {
    const key = typeof id === 'string' ? id.trim().toUpperCase() : ''
    const existing = byId.get(key)
    if (!existing) return false
    if (existing.builtin) throw new Error(`StatusEffectRegistry: cannot unregister built-in "${key}"`)
    byId.delete(key)
    if (byBit[existing.bit] === existing) byBit[existing.bit] = null
    return true
  }

  function get(id) {
    if (typeof id === 'number') return (id >= 0 && id < MAX_STATUS_BITS) ? byBit[id] : null
    return typeof id === 'string' ? (byId.get(id.trim().toUpperCase()) ?? null) : null
  }

  function bitOf(id) {
    return get(id)?.bit ?? -1
  }

  function maskOf(id) {
    const bit = bitOf(id)
    return bit >= 0 ? ((1 << bit) >>> 0) : 0
  }

  function has(bits, id) {
    const m = maskOf(id)
    return m !== 0 && ((bits >>> 0) & m) !== 0
  }

  function list() {
    return Array.from(byId.values())
  }

  for (const [id, spec] of Object.entries(initial)) {
    register(id, spec, { _builtin: true, override: true })
  }

  return Object.freeze({
    register,
    unregister,
    get,
    bitOf,
    maskOf,
    has,
    list,
    get size() { return byId.size },
  })
}

export const StatusEffectRegistry = createStatusEffectRegistry()

export function computeStatusBits(pilot, now = 0) {
  if (!pilot) return 0
  let bits = ((pilot.statusBits >>> 0) & 0xfffffc00) >>> 0
  if ((pilot.staggerUntil ?? 0) > now) bits |= (1 << STATUS_BIT.STAGGER)
  if ((pilot.knockdownUntil ?? 0) > now) bits |= (1 << STATUS_BIT.KNOCKDOWN)
  if ((pilot.invuln ?? 0) > 0) bits |= (1 << STATUS_BIT.WAKEUP_INVULN)
  if (pilot.shieldBroken) bits |= (1 << STATUS_BIT.SHIELD_BROKEN)
  if ((pilot.guardImpact ?? 0) > 0.05) bits |= (1 << STATUS_BIT.GUARD_IMPACT)
  if ((pilot.overdrive ?? 0) > 0) bits |= (1 << STATUS_BIT.OVERDRIVE)
  if (pilot.cloaked || (pilot.cloak ?? 0) > 0) bits |= (1 << STATUS_BIT.CLOAK)
  if (pilot.armorDepleted) bits |= (1 << STATUS_BIT.ARMOR_DEPLETED)
  if ((pilot.empJammedUntil ?? 0) > now) bits |= (1 << STATUS_BIT.EMP_JAMMED)
  if ((pilot.burningUntil ?? 0) > now) bits |= (1 << STATUS_BIT.BURNING)
  return bits >>> 0
}

const sortedTiersCache = new WeakMap()

function getSortedTiers(tiers) {
  let cached = sortedTiersCache.get(tiers)
  if (!cached) {
    cached = Object.freeze([...tiers].sort((a, b) => (b.hpBelow ?? 1) - (a.hpBelow ?? 1)))
    sortedTiersCache.set(tiers, cached)
  }
  return cached
}

export function computeDamageState(hp, maxHp, damageModel = DEFAULT_DAMAGE_MODEL, out = null) {
  const cap = Math.max(1, Number.isFinite(maxHp) ? maxHp : 450)
  const cur = Number.isFinite(hp) ? Math.max(0, Math.min(cap, hp)) : cap
  const ratio = cur / cap
  const wear = Math.max(0, Math.min(1, 1 - ratio))
  const tiers = Array.isArray(damageModel?.tiers) && damageModel.tiers.length
    ? damageModel.tiers
    : DEFAULT_DAMAGE_MODEL.tiers
  let tier = 0
  let scorch = 0
  let roughnessBoost = 0
  let sparks = false
  let smoke = false
  const sorted = getSortedTiers(tiers)
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]
    if (ratio < (entry.hpBelow ?? 0)) {
      tier = Number.isInteger(entry.tier) ? entry.tier : i
      scorch = Math.max(0, Math.min(1, Number.isFinite(entry.scorch) ? entry.scorch : wear))
      roughnessBoost = Math.max(0, Math.min(0.6, entry.roughnessBoost ?? 0))
      sparks = Boolean(entry.sparks)
      smoke = Boolean(entry.smoke)
    }
  }
  if (out) {
    out.tier = tier
    out.ratio = ratio
    out.wear = wear
    out.scorch = scorch
    out.roughnessBoost = roughnessBoost
    out.sparks = sparks
    out.smoke = smoke
    return out
  }
  return { tier, ratio, wear, scorch, roughnessBoost, sparks, smoke }
}

/** Quantize a 3D direction vector into a single uint32 (3 signed bytes in bits 0..23). */
export function packHitImpulseDir(dx = 0, dy = 0, dz = 0) {
  const len = Math.hypot(dx, dy, dz)
  if (!(len > 1e-6)) return 0
  const inv = 127 / len
  const ix = Math.max(-127, Math.min(127, Math.round(dx * inv))) & 0xff
  const iy = Math.max(-127, Math.min(127, Math.round(dy * inv))) & 0xff
  const iz = Math.max(-127, Math.min(127, Math.round(dz * inv))) & 0xff
  return ((ix) | (iy << 8) | (iz << 16)) >>> 0
}

export function unpackHitImpulseDir(packed, out = { x: 0, y: 0, z: 0 }) {
  const u = packed >>> 0
  if (u === 0) {
    out.x = 0; out.y = 0; out.z = 0
    return out
  }
  const toI8 = b => (b & 0x80 ? b - 256 : b)
  const x = toI8(u & 0xff) / 127
  const y = toI8((u >>> 8) & 0xff) / 127
  const z = toI8((u >>> 16) & 0xff) / 127
  const len = Math.hypot(x, y, z)
  if (len > 1e-5) {
    out.x = x / len
    out.y = y / len
    out.z = z / len
  } else {
    out.x = 0; out.y = 0; out.z = 0
  }
  return out
}

export function computeHitImpulseDir(attacker, victim) {
  if (!attacker || !victim) return 0
  return packHitImpulseDir(
    (victim.x ?? 0) - (attacker.x ?? 0),
    (victim.y ?? 0) - (attacker.y ?? 0),
    (victim.z ?? 0) - (attacker.z ?? 0)
  )
}

/**
 * Resolve per-instance vec4 instCondition(hitFlash, damageWear, overdriveGlow, cloakOrPhaseShift)
 * plus composite emissive RGB from open StatusEffectRegistry & per-unit statusProfiles overrides.
 */
export function resolveInstCondition(statusBits, damageWear = 0, hitFlash = 0, unitStatusProfiles = null, registry = StatusEffectRegistry, out = null) {
  const dst = out || { x: 0, y: 0, z: 0, w: 0, r: 0, g: 0, b: 0 }
  const bits = statusBits >>> 0
  let glow = 0
  let desatOrCloak = 0
  let r = 0, g = 0, b = 0
  if (bits !== 0) {
    for (let bit = 0; bit < MAX_STATUS_BITS; bit++) {
      if ((bits & ((1 << bit) >>> 0)) === 0) continue
      const base = registry.get(bit)
      if (!base) continue
      const ov = unitStatusProfiles?.[base.id]
      const intensity = Number.isFinite(ov?.intensity) ? ov.intensity : base.intensity
      const rgb = Array.isArray(ov?.emissiveRgb) ? ov.emissiveRgb : base.emissiveRgb
      const desat = Number.isFinite(ov?.desaturate) ? ov.desaturate : base.desaturate
      const alpha = Number.isFinite(ov?.alpha) ? ov.alpha : base.alpha
      if (intensity > 0) {
        glow = Math.max(glow, intensity)
        r += (rgb[0] ?? 0) * intensity
        g += (rgb[1] ?? 0) * intensity
        b += (rgb[2] ?? 0) * intensity
      }
      if (desat > 0) desatOrCloak = Math.max(desatOrCloak, desat)
      if (alpha < 1) desatOrCloak = Math.max(desatOrCloak, 1 - alpha)
    }
  }
  dst.x = Math.max(0, Math.min(1, hitFlash || 0))
  dst.y = Math.max(0, Math.min(1, damageWear || 0))
  dst.z = Math.max(0, Math.min(1, glow))
  dst.w = Math.max(0, Math.min(1, desatOrCloak))
  dst.r = Math.min(1.6, r)
  dst.g = Math.min(1.6, g)
  dst.b = Math.min(1.6, b)
  return dst
}
