import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_ULT_CHARGE_COST,
  DEFAULT_ULT_RATES,
  MAX_SWAP_ULT_RETAIN,
  awardUltBlock,
  awardUltDamage,
  awardUltHeal,
  consumeUlt,
  createUltState,
  endUlt,
  isUltReady,
  onDeath,
  onUnitSwap,
  retainUltOnDeath,
  retainUltOnSwap,
  stepUltPassive,
  ultPercent
} from './ult-charge.mjs'

test('defaults match contract pacing (~1800 cost, 15% max swap retain)', () => {
  assert.equal(DEFAULT_ULT_CHARGE_COST, 1800)
  assert.equal(MAX_SWAP_ULT_RETAIN, 0.15)
  const s = createUltState()
  assert.equal(s.charge, 0)
  assert.equal(s.chargeCost, 1800)
  assert.equal(s.ultActive, false)
  assert.equal(ultPercent(s), 0)
  assert.equal(isUltReady(s), false)

  // Invalid options fall back safely.
  const safe = createUltState({ chargeCost: -5, charge: NaN, passivePerSec: -1 })
  assert.equal(safe.chargeCost, 1800)
  assert.equal(safe.charge, 0)
  assert.equal(safe.passivePerSec, DEFAULT_ULT_RATES.passivePerSec)
})

test('damage, shield damage, heal, block, and passive trickle charge cleanly and clamp at 100%', () => {
  let s = createUltState({ chargeCost: 1000 })
  const original = s

  s = awardUltDamage(s, 200)
  assert.equal(s.charge, 200)
  assert.equal(original.charge, 0, 'pure function must not mutate input')

  // Shield damage via option and breakdown object.
  s = awardUltDamage(s, 100, { shield: true })
  assert.equal(s.charge, 200 + 100 * DEFAULT_ULT_RATES.shieldDamageRatio)
  s = awardUltDamage(s, { hp: 50, shield: 40 })
  assert.equal(s.charge, 275 + 50 + 40 * DEFAULT_ULT_RATES.shieldDamageRatio)

  // Medic healing and Warden shield absorption.
  s = awardUltHeal(s, 100)
  assert.equal(s.charge, 355 + 100 * DEFAULT_ULT_RATES.healRatio)
  s = awardUltBlock(s, 100)
  assert.equal(s.charge, 445 + 100 * DEFAULT_ULT_RATES.blockRatio)

  // Passive trickle.
  s = stepUltPassive(s, 10)
  assert.equal(s.charge, 505 + 10 * DEFAULT_ULT_RATES.passivePerSec)

  // Clamp at chargeCost and handle invalid inputs.
  s = awardUltDamage(s, -50)
  s = awardUltHeal(s, NaN)
  s = awardUltBlock(s, Infinity)
  s = stepUltPassive(s, -3)
  assert.equal(s.charge, 565)

  s = awardUltDamage(s, 9999)
  assert.equal(s.charge, 1000)
  assert.equal(ultPercent(s), 100)
  assert.equal(isUltReady(s), true)
})

test('typical active 65s fight reaches 100% on default 1800 cost', () => {
  let s = createUltState()
  for (let i = 0; i < 65; i++) {
    s = stepUltPassive(s, 1)
    s = awardUltDamage(s, 22)
  }
  assert.equal(isUltReady(s), true)
  assert.equal(ultPercent(s), 100)
})

test('charge gain is locked to 0 while ultActive === true and resumes after endUlt', () => {
  let s = createUltState({ chargeCost: 500, charge: 400 })
  assert.equal(consumeUlt(s), s, 'cannot consume before 100%')

  s = awardUltDamage(s, 100)
  assert.equal(isUltReady(s), true)

  s = consumeUlt(s)
  assert.equal(s.charge, 0)
  assert.equal(s.ultActive, true)
  assert.equal(isUltReady(s), false)

  // All charge sources locked while Ult is active.
  assert.equal(stepUltPassive(s, 30), s)
  assert.equal(awardUltDamage(s, 500), s)
  assert.equal(awardUltDamage(s, { hp: 500, shield: 500 }), s)
  assert.equal(awardUltHeal(s, 500), s)
  assert.equal(awardUltBlock(s, 500), s)
  assert.equal(s.charge, 0)

  s = endUlt(s)
  assert.equal(s.ultActive, false)
  s = awardUltDamage(s, 120)
  assert.equal(s.charge, 120)
})

test('death retains 100% of Ult charge and clears ultActive', () => {
  const partial = createUltState({ chargeCost: 1800, charge: 1234 })
  assert.equal(retainUltOnDeath(partial), partial)
  assert.equal(onDeath(partial).charge, 1234)
  assert.equal(ultPercent(onDeath(partial)), (1234 / 1800) * 100)

  const full = createUltState({ chargeCost: 1800, charge: 1800 })
  assert.equal(retainUltOnDeath(full).charge, 1800)
  assert.equal(isUltReady(retainUltOnDeath(full)), true)

  const midUlt = { ...createUltState({ chargeCost: 1800 }), ultActive: true, charge: 0 }
  const respawned = retainUltOnDeath(midUlt)
  assert.equal(respawned.ultActive, false)
  assert.equal(respawned.charge, 0)
  assert.equal(awardUltDamage(respawned, 50).charge, 50)
})

test('mid-match unit swap caps retained charge at 15% and rescales to target unit cost', () => {
  assert.equal(onUnitSwap(100), 15)
  assert.equal(onUnitSwap(80), 15)
  assert.equal(onUnitSwap(15), 15)
  assert.equal(onUnitSwap(9.5), 9.5)
  assert.equal(onUnitSwap(0), 0)
  assert.equal(onUnitSwap(-20), 0)
  assert.equal(onUnitSwap(NaN), 0)

  // High charge capped at 15% of new unit's cost (Destiny M2000GX = 1950).
  const full = createUltState({ chargeCost: 1800, charge: 1800 })
  const swappedHigh = retainUltOnSwap(full, 1950)
  assert.equal(swappedHigh.chargeCost, 1950)
  assert.equal(swappedHigh.charge, 1950 * 0.15)
  assert.equal(ultPercent(swappedHigh), 15)
  assert.equal(swappedHigh.ultActive, false)

  // Low charge (<15%) retains exact fraction rescaled to new cost.
  const low = createUltState({ chargeCost: 1800, charge: 180 }) // 10%
  const swappedLow = retainUltOnSwap(low, 2000)
  assert.equal(swappedLow.chargeCost, 2000)
  assert.equal(swappedLow.charge, 200)
  assert.equal(ultPercent(swappedLow), 10)

  // Swapping mid-ult clears ultActive and retains 0.
  const active = createUltState({ chargeCost: 1800, ultActive: true })
  const swappedActive = retainUltOnSwap(active, 1800)
  assert.equal(swappedActive.ultActive, false)
  assert.equal(swappedActive.charge, 0)
})
