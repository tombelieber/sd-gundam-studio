// Pure OW2 / Marvel Rivals style Ultimate charge rules (renderer-agnostic).
// Target pacing: ~60-75s active fight for default 1800-point Ult cost.

export const DEFAULT_ULT_CHARGE_COST = 1800
export const MAX_SWAP_ULT_RETAIN = 0.15

export const DEFAULT_ULT_RATES = Object.freeze({
  passivePerSec: 6.0,       // ~360 pts/60s passive trickle (~20% of 1800)
  damageRatio: 1.0,         // 1:1 effective HP damage dealt
  shieldDamageRatio: 0.75,  // shield pressure still rewards charge
  healRatio: 0.9,           // Medic healing contribution
  blockRatio: 0.6           // Warden barrier absorption contribution
})

const validCost = cost => (Number.isFinite(cost) && cost > 0 ? cost : DEFAULT_ULT_CHARGE_COST)
const nonNegFinite = value => (Number.isFinite(value) && value > 0 ? value : 0)
const clampCharge = (charge, cost) => {
  if (!Number.isFinite(charge) || charge <= 0) return 0
  return charge >= cost ? cost : charge
}

/**
 * Create an immutable Ult charge state object.
 * @param {object} [options]
 * @param {number} [options.chargeCost=1800]
 * @param {number} [options.charge=0]
 * @param {boolean} [options.ultActive=false]
 * @param {number} [options.passivePerSec]
 * @param {number} [options.damageRatio]
 * @param {number} [options.shieldDamageRatio]
 * @param {number} [options.healRatio]
 * @param {number} [options.blockRatio]
 */
export function createUltState(options = {}) {
  const chargeCost = validCost(options.chargeCost)
  const ultActive = Boolean(options.ultActive)
  const charge = ultActive ? 0 : clampCharge(options.charge ?? 0, chargeCost)
  return {
    charge,
    chargeCost,
    ultActive,
    passivePerSec: options.passivePerSec !== undefined && Number.isFinite(options.passivePerSec) && options.passivePerSec >= 0
      ? options.passivePerSec
      : DEFAULT_ULT_RATES.passivePerSec,
    damageRatio: options.damageRatio !== undefined && Number.isFinite(options.damageRatio) && options.damageRatio >= 0
      ? options.damageRatio
      : DEFAULT_ULT_RATES.damageRatio,
    shieldDamageRatio: options.shieldDamageRatio !== undefined && Number.isFinite(options.shieldDamageRatio) && options.shieldDamageRatio >= 0
      ? options.shieldDamageRatio
      : DEFAULT_ULT_RATES.shieldDamageRatio,
    healRatio: options.healRatio !== undefined && Number.isFinite(options.healRatio) && options.healRatio >= 0
      ? options.healRatio
      : DEFAULT_ULT_RATES.healRatio,
    blockRatio: options.blockRatio !== undefined && Number.isFinite(options.blockRatio) && options.blockRatio >= 0
      ? options.blockRatio
      : DEFAULT_ULT_RATES.blockRatio
  }
}

function addCharge(state, delta) {
  if (!state || state.ultActive) return state
  const gain = nonNegFinite(delta)
  if (gain === 0) return state
  const cost = validCost(state.chargeCost)
  const next = clampCharge(state.charge + gain, cost)
  if (next === state.charge) return state
  return { ...state, charge: next }
}

/** Add passive trickle charge for elapsed seconds `dt`. Locked to 0 while `ultActive`. */
export function stepUltPassive(state, dt, rate = state?.passivePerSec ?? DEFAULT_ULT_RATES.passivePerSec) {
  if (!state || state.ultActive) return state
  const sec = nonNegFinite(dt)
  const perSec = nonNegFinite(rate)
  if (sec === 0 || perSec === 0) return state
  return addCharge(state, sec * perSec)
}

/**
 * Award Ult charge from effective damage dealt.
 * Accepts either a numeric `amount` with optional `{ shield = false, ratio }` or a breakdown `{ hp, shield }`.
 */
export function awardUltDamage(state, amount, options = {}) {
  if (!state || state.ultActive) return state
  if (amount && typeof amount === 'object') {
    const hpDmg = nonNegFinite(amount.hp)
    const shieldDmg = nonNegFinite(amount.shield)
    const hpRate = options.damageRatio ?? state.damageRatio ?? DEFAULT_ULT_RATES.damageRatio
    const shRate = options.shieldDamageRatio ?? state.shieldDamageRatio ?? DEFAULT_ULT_RATES.shieldDamageRatio
    return addCharge(state, hpDmg * nonNegFinite(hpRate) + shieldDmg * nonNegFinite(shRate))
  }
  const dmg = nonNegFinite(amount)
  if (dmg === 0) return state
  const ratio = options.ratio !== undefined
    ? options.ratio
    : options.shield
      ? (state.shieldDamageRatio ?? DEFAULT_ULT_RATES.shieldDamageRatio)
      : (state.damageRatio ?? DEFAULT_ULT_RATES.damageRatio)
  return addCharge(state, dmg * nonNegFinite(ratio))
}

/** Award Ult charge from Medic healing done to allies. */
export function awardUltHeal(state, amount, ratio = state?.healRatio ?? DEFAULT_ULT_RATES.healRatio) {
  if (!state || state.ultActive) return state
  return addCharge(state, nonNegFinite(amount) * nonNegFinite(ratio))
}

/** Award Ult charge from Warden shield damage absorbed. */
export function awardUltBlock(state, amount, ratio = state?.blockRatio ?? DEFAULT_ULT_RATES.blockRatio) {
  if (!state || state.ultActive) return state
  return addCharge(state, nonNegFinite(amount) * nonNegFinite(ratio))
}

/** True when Ult charge has reached 100% and no Ult is currently active. */
export function isUltReady(state) {
  if (!state || state.ultActive) return false
  return nonNegFinite(state.charge) >= validCost(state.chargeCost)
}

/** Current Ult charge expressed as a clamped percentage in `[0, 100]`. */
export function ultPercent(state) {
  if (!state) return 0
  const cost = validCost(state.chargeCost)
  const pct = (clampCharge(state.charge, cost) / cost) * 100
  return pct > 100 ? 100 : pct
}

/** Spend a ready 100% Ult gauge and lock charge gain (`ultActive = true`). */
export function consumeUlt(state) {
  if (!isUltReady(state)) return state
  return { ...state, charge: 0, ultActive: true }
}

/** Clear `ultActive` when the Ult animation/window concludes so charging resumes. */
export function endUlt(state) {
  if (!state || !state.ultActive) return state
  return { ...state, ultActive: false }
}

/**
 * Retain 100% of Ult charge on death (OW2 / Marvel Rivals rule).
 * Clears `ultActive` so charge gain resumes after respawn.
 */
export function retainUltOnDeath(state) {
  if (!state) return state
  const cost = validCost(state.chargeCost)
  const charge = clampCharge(state.charge, cost)
  if (!state.ultActive && charge === state.charge) return state
  return { ...state, charge, ultActive: false }
}

/** Alias for `retainUltOnDeath`. */
export const onDeath = retainUltOnDeath

/**
 * Pure percentage helper for mid-match unit swap:
 * retains at most `MAX_SWAP_ULT_RETAIN * 100` (15%) of `currentPct` (0..100).
 */
export function onUnitSwap(currentPct) {
  if (!Number.isFinite(currentPct) || currentPct <= 0) return 0
  const maxPct = MAX_SWAP_ULT_RETAIN * 100
  const clamped = currentPct > 100 ? 100 : currentPct
  return clamped > maxPct ? maxPct : clamped
}

/**
 * Apply mid-match unit swap retention (at most 15% of previous charge fraction),
 * rescaled onto `nextChargeCost` (defaults to current `state.chargeCost`).
 */
export function retainUltOnSwap(state, nextChargeCost = state?.chargeCost) {
  if (!state) return state
  const oldCost = validCost(state.chargeCost)
  const newCost = validCost(nextChargeCost)
  const fraction = clampCharge(state.charge, oldCost) / oldCost
  const retainedFraction = fraction > MAX_SWAP_ULT_RETAIN ? MAX_SWAP_ULT_RETAIN : fraction
  return {
    ...state,
    chargeCost: newCost,
    charge: clampCharge(retainedFraction * newCost, newCost),
    ultActive: false
  }
}
