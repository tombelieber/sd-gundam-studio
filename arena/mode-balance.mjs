// Mode balance presets (6v6 Arena vs Giant Warfare) and enhancement chip modifiers.

export const MODE_BALANCE = Object.freeze({
  arena6v6: Object.freeze({
    id: 'arena6v6',
    maxHpMult: 1.0,
    damageMult: 1.0,
    shieldMult: 1.0,
    bossDamageMult: 1.0,
    ultChargeMult: 1.0,
    ammoCapMult: 1.0,
    respawnSec: 3.5,
    teamUpsEnabled: true,
    enhancementsEnabled: false
  }),
  giantWarfare: Object.freeze({
    id: 'giantWarfare',
    maxHpMult: 1.35,
    damageMult: 1.15,
    shieldMult: 1.25,
    bossDamageMult: 1.6,
    ultChargeMult: 1.25,
    ammoCapMult: 1.35,
    respawnSec: 4.5,
    teamUpsEnabled: true,
    enhancementsEnabled: true
  })
})

export const ENHANCEMENT_CHIPS = Object.freeze({
  'ps-plate': Object.freeze({
    id: 'ps-plate',
    tag: 'armor-dr',
    label: Object.freeze({ en: 'PS Plate', 'zh-HK': 'PS 裝甲板' }),
    mods: Object.freeze({ damageTakenMult: 0.88, maxHpMult: 1.12 })
  }),
  'high-cap': Object.freeze({
    id: 'high-cap',
    tag: 'ammo-cap',
    label: Object.freeze({ en: 'High-Cap Mag', 'zh-HK': '高容量彈匣' }),
    mods: Object.freeze({ maxAmmoMult: 1.25, reloadSpeedMult: 1.15 })
  }),
  'thruster-pack': Object.freeze({
    id: 'thruster-pack',
    tag: 'boost-regen',
    label: Object.freeze({ en: 'Thruster Pack', 'zh-HK': '高出力推進器' }),
    mods: Object.freeze({ boostRegenMult: 1.20, dashAccelMult: 1.08 })
  }),
  'sp-core': Object.freeze({
    id: 'sp-core',
    tag: 'ult-charge',
    label: Object.freeze({ en: 'SP Core', 'zh-HK': 'SP 核心' }),
    mods: Object.freeze({ ultChargeMult: 1.18 })
  }),
  'awakening-chip': Object.freeze({
    id: 'awakening-chip',
    tag: 'power-mult',
    label: Object.freeze({ en: 'Awakening Chip', 'zh-HK': '覺醒晶片' }),
    mods: Object.freeze({ powerMult: 1.12, cooldownRegenMult: 1.12, shieldBreakMult: 1.10 })
  })
})

/** Resolve balance preset for a mode identifier (defaults to `arena6v6`). */
export function resolveModeBalance(mode) {
  if (mode === 'giantWarfare' || mode === 'giant-warfare' || mode === 'giant') {
    return MODE_BALANCE.giantWarfare
  }
  return MODE_BALANCE.arena6v6
}

/**
 * Apply an array of enhancement chip IDs (or chip descriptors) to a stats object.
 * Returns a new shallow-cloned object without mutating the input `stats`.
 */
export function applyEnhancementChips(stats, chips) {
  const out = { ...(stats && typeof stats === 'object' ? stats : {}) }
  if (!Array.isArray(chips) || chips.length === 0) return out

  const mults = {}
  for (let i = 0; i < chips.length; i++) {
    const entry = chips[i]
    const chip = typeof entry === 'string'
      ? (Object.hasOwn(ENHANCEMENT_CHIPS, entry) ? ENHANCEMENT_CHIPS[entry] : null)
      : (entry && typeof entry === 'object' ? entry : null)
    if (!chip || !chip.mods || typeof chip.mods !== 'object') continue
    for (const [k, v] of Object.entries(chip.mods)) {
      if (!Number.isFinite(v) || v <= 0) continue
      mults[k] = mults[k] === undefined ? v : mults[k] * v
    }
  }

  for (const [k, m] of Object.entries(mults)) {
    if (Number.isFinite(out[k])) {
      out[k] *= m
    } else {
      out[k] = m
    }
  }

  if (mults.maxHpMult !== undefined && Number.isFinite(out.maxHp)) {
    out.maxHp = Math.round(out.maxHp * mults.maxHpMult)
  }
  if (mults.maxAmmoMult !== undefined && Number.isFinite(out.maxAmmo)) {
    out.maxAmmo = Math.max(1, Math.round(out.maxAmmo * mults.maxAmmoMult))
  }
  if (mults.reloadSpeedMult !== undefined && Number.isFinite(out.reloadSec)) {
    out.reloadSec = out.reloadSec / mults.reloadSpeedMult
  }
  if (mults.powerMult !== undefined && Number.isFinite(out.power)) {
    out.power = Math.round(out.power * mults.powerMult)
  }
  if (mults.boostRegenMult !== undefined && Number.isFinite(out.boostRegen)) {
    out.boostRegen *= mults.boostRegenMult
  }
  if (mults.dashAccelMult !== undefined && Number.isFinite(out.dashAccel)) {
    out.dashAccel *= mults.dashAccelMult
  }
  if (mults.ultChargeMult !== undefined && Number.isFinite(out.ultChargeRate)) {
    out.ultChargeRate *= mults.ultChargeMult
  }
  if (mults.damageTakenMult !== undefined && Number.isFinite(out.damageTaken)) {
    out.damageTaken *= mults.damageTakenMult
  }

  return out
}
