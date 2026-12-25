// Team-Up Synergy evaluation & built-in Wave 0 SEED Team-Up registrations.
// Active only in team modes; automatically disabled in FFA.

import { TeamUpRegistry, registerTeamUp } from './unit-registry.mjs'
import { getUnitSpec } from './unit-specs.mjs'

export const BUILTIN_TEAM_UPS = Object.freeze([
  Object.freeze({
    id: 'eternal-pair',
    members: Object.freeze(['strike-freedom', 'infinite-justice']),
    mods: Object.freeze({
      boostRegenMult: 1.12,
      lockRangeMult: 1.10
    }),
    label: Object.freeze({
      en: 'ETERNAL PAIR',
      zh: '永恆連攜'
    })
  }),
  Object.freeze({
    id: 'zaft-ace-pair',
    members: Object.freeze(['destiny', 'legend']),
    mods: Object.freeze({
      shieldBreakMult: 1.15,
      cooldownRegenMult: 1.10
    }),
    label: Object.freeze({
      en: 'ZAFT ACE',
      zh: 'ZAFT 王牌'
    })
  })
])

for (const tu of BUILTIN_TEAM_UPS) {
  if (!TeamUpRegistry.has(tu.id)) {
    registerTeamUp(tu.id, {
      members: tu.members,
      mods: tu.mods,
      label: tu.label
    })
  }
}

function combineMods(activeList) {
  const combined = {}
  for (let i = 0; i < activeList.length; i++) {
    const mods = activeList[i].mods
    if (!mods) continue
    for (const [key, val] of Object.entries(mods)) {
      if (!Number.isFinite(val)) continue
      combined[key] = combined[key] === undefined ? val : combined[key] * val
    }
  }
  return combined
}

/**
 * Evaluate all registered Team-Ups for a roster of players.
 * Returns empty results when `isFfa === true`.
 *
 * @param {Array<object>|Record<string, object>|Map<any, object>} players
 * @param {{ isFfa?: boolean }} [options]
 */
export function evaluateTeamUps(players, { isFfa = false } = {}) {
  const empty = { active: [], byTeam: {}, byPlayer: {} }
  if (isFfa || !players) return empty

  const list = Array.isArray(players)
    ? players
    : players instanceof Map
      ? Array.from(players.values())
      : Object.values(players)

  if (list.length < 2) return empty

  const teamMembers = new Map()
  const teamSlugs = new Map()

  for (let i = 0; i < list.length; i++) {
    const p = list[i]
    if (!p || typeof p !== 'object') continue
    const team = p.team ?? p.side
    if (team === undefined || team === null) continue
    const teamKey = String(team)
    const spec = getUnitSpec(p.unit ?? 0)
    if (!spec) continue
    if (!teamMembers.has(teamKey)) {
      teamMembers.set(teamKey, [])
      teamSlugs.set(teamKey, new Set())
    }
    teamMembers.get(teamKey).push(p)
    teamSlugs.get(teamKey).add(spec.slug)
  }

  const registered = TeamUpRegistry.list()
  if (!registered.length) return empty

  const active = []
  const byTeam = {}
  const byPlayer = {}

  for (const [teamKey, slugs] of teamSlugs.entries()) {
    const matched = []
    for (let i = 0; i < registered.length; i++) {
      const tu = registered[i]
      if (!Array.isArray(tu.members) || tu.members.length === 0) continue
      let ok = true
      for (let m = 0; m < tu.members.length; m++) {
        if (!slugs.has(tu.members[m])) {
          ok = false
          break
        }
      }
      if (ok) {
        const entry = {
          id: tu.id,
          team: teamKey,
          label: tu.label,
          members: tu.members,
          mods: tu.mods
        }
        matched.push(entry)
        active.push(entry)
      }
    }

    if (matched.length === 0) continue
    const mods = combineMods(matched)
    byTeam[teamKey] = {
      teamUps: matched,
      mods
    }

    const roster = teamMembers.get(teamKey)
    for (let i = 0; i < roster.length; i++) {
      const p = roster[i]
      const pid = p.id ?? p.pid ?? p.slot ?? i
      byPlayer[pid] = {
        team: teamKey,
        teamUps: matched,
        mods
      }
    }
  }

  return { active, byTeam, byPlayer }
}
