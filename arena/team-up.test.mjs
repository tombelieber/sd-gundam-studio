import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { TeamUpRegistry, registerTeamUp, hasTeamUp, getTeamUp } from './unit-registry.mjs'
import { BUILTIN_TEAM_UPS, evaluateTeamUps } from './team-up.mjs'
import {
  MODE_BALANCE,
  ENHANCEMENT_CHIPS,
  resolveModeBalance,
  applyEnhancementChips
} from './mode-balance.mjs'

describe('team-up: Wave 0 synergies & evaluation', () => {
  it('registers eternal-pair and zaft-ace-pair in TeamUpRegistry', () => {
    assert.equal(BUILTIN_TEAM_UPS.length, 2)
    assert.equal(hasTeamUp('eternal-pair'), true)
    assert.equal(hasTeamUp('zaft-ace-pair'), true)

    const eternal = getTeamUp('eternal-pair')
    assert.deepEqual(eternal.members, ['strike-freedom', 'infinite-justice'])
    assert.deepEqual(eternal.mods, { boostRegenMult: 1.12, lockRangeMult: 1.10 })
    assert.deepEqual(eternal.label, { en: 'ETERNAL PAIR', zh: '永恆連攜' })

    const zaft = getTeamUp('zaft-ace-pair')
    assert.deepEqual(zaft.members, ['destiny', 'legend'])
    assert.deepEqual(zaft.mods, { shieldBreakMult: 1.15, cooldownRegenMult: 1.10 })
    assert.deepEqual(zaft.label, { en: 'ZAFT ACE', zh: 'ZAFT 王牌' })
  })

  it('activates team-ups only when all members share a team and disables in FFA', () => {
    const players = [
      { id: 'p1', team: 0, unit: 0 }, // SF
      { id: 'p2', team: 0, unit: 2 }, // IJ -> eternal-pair on team 0
      { id: 'p3', team: 1, unit: 1 }, // Destiny
      { id: 'p4', team: 1, unit: 3 }  // Legend -> zaft-ace-pair on team 1
    ]

    const res = evaluateTeamUps(players)
    assert.equal(res.active.length, 2)
    assert.equal(res.byTeam['0'].teamUps[0].id, 'eternal-pair')
    assert.equal(res.byTeam['0'].mods.boostRegenMult, 1.12)
    assert.equal(res.byTeam['0'].mods.lockRangeMult, 1.10)
    assert.equal(res.byTeam['1'].teamUps[0].id, 'zaft-ace-pair')
    assert.equal(res.byTeam['1'].mods.shieldBreakMult, 1.15)
    assert.equal(res.byTeam['1'].mods.cooldownRegenMult, 1.10)
    assert.equal(res.byPlayer.p1.mods.boostRegenMult, 1.12)
    assert.equal(res.byPlayer.p2.teamUps[0].id, 'eternal-pair')
    assert.equal(res.byPlayer.p3.mods.shieldBreakMult, 1.15)
    assert.equal(res.byPlayer.p4.teamUps[0].id, 'zaft-ace-pair')

    // Disabled automatically in FFA
    const ffa = evaluateTeamUps(players, { isFfa: true })
    assert.deepEqual(ffa, { active: [], byTeam: {}, byPlayer: {} })

    // Split across opposing teams -> inactive
    const split = evaluateTeamUps([
      { id: 'a', team: 0, unit: 0 },
      { id: 'b', team: 1, unit: 2 }
    ])
    assert.deepEqual(split, { active: [], byTeam: {}, byPlayer: {} })
  })

  it('stacks multiple team-ups on one team and supports Map / object inputs', () => {
    const mapRoster = new Map([
      ['a', { id: 'a', team: 'blue', unit: 0 }],
      ['b', { id: 'b', team: 'blue', unit: 1 }],
      ['c', { id: 'c', team: 'blue', unit: 2 }],
      ['d', { id: 'd', team: 'blue', unit: 3 }]
    ])
    const res = evaluateTeamUps(mapRoster)
    assert.equal(res.active.length, 2)
    assert.equal(res.byTeam.blue.teamUps.length, 2)
    assert.equal(res.byPlayer.a.mods.boostRegenMult, 1.12)
    assert.equal(res.byPlayer.a.mods.shieldBreakMult, 1.15)

    // Supports runtime registration of a new synergy
    registerTeamUp('custom-seed-quartet', {
      members: ['strike-freedom', 'destiny', 'infinite-justice', 'legend'],
      mods: { boostRegenMult: 1.05 },
      label: { en: 'SEED QUARTET' }
    })
    try {
      const stacked = evaluateTeamUps(mapRoster)
      assert.equal(stacked.byTeam.blue.teamUps.length, 3)
      assert.ok(Math.abs(stacked.byTeam.blue.mods.boostRegenMult - (1.12 * 1.05)) < 1e-9)
    } finally {
      TeamUpRegistry.unregister('custom-seed-quartet')
    }
  })
})

describe('mode-balance: presets & enhancement chips', () => {
  it('resolves arena6v6 and giantWarfare presets with safe fallback', () => {
    assert.equal(MODE_BALANCE.arena6v6.enhancementsEnabled, false)
    assert.equal(MODE_BALANCE.giantWarfare.enhancementsEnabled, true)
    assert.ok(MODE_BALANCE.giantWarfare.bossDamageMult > MODE_BALANCE.arena6v6.bossDamageMult)
    assert.equal(resolveModeBalance('giantWarfare'), MODE_BALANCE.giantWarfare)
    assert.equal(resolveModeBalance('giant-warfare'), MODE_BALANCE.giantWarfare)
    assert.equal(resolveModeBalance('giant'), MODE_BALANCE.giantWarfare)
    assert.equal(resolveModeBalance('arena6v6'), MODE_BALANCE.arena6v6)
    assert.equal(resolveModeBalance('unknown'), MODE_BALANCE.arena6v6)
  })

  it('applies all 5 enhancement chips without mutating input stats', () => {
    const expectedChips = ['ps-plate', 'high-cap', 'thruster-pack', 'sp-core', 'awakening-chip']
    for (const id of expectedChips) {
      assert.ok(ENHANCEMENT_CHIPS[id], `missing chip ${id}`)
    }

    const base = Object.freeze({
      maxHp: 1000,
      maxAmmo: 12,
      reloadSec: 2.0,
      power: 100,
      boostRegen: 10,
      dashAccel: 1.0,
      ultChargeRate: 1.0,
      damageTaken: 100
    })

    const boosted = applyEnhancementChips(base, expectedChips)
    assert.equal(base.maxHp, 1000)
    assert.equal(boosted.maxHp, 1120)
    assert.equal(boosted.maxAmmo, 15)
    assert.ok(boosted.reloadSec < base.reloadSec)
    assert.equal(boosted.power, 112)
    assert.equal(boosted.boostRegen, 12)
    assert.equal(boosted.dashAccel, 1.08)
    assert.equal(boosted.ultChargeRate, 1.18)
    assert.equal(boosted.damageTaken, 88)
    assert.equal(boosted.shieldBreakMult, 1.10)
    assert.equal(boosted.cooldownRegenMult, 1.12)

    // Unknown chip IDs ignored gracefully
    assert.deepEqual(applyEnhancementChips(base, ['non-existent']), { ...base })
  })
})
