import { floorAt } from './map.mjs'
import { center, range } from './sim-aim.mjs'

const lanes = [1, -1, 0, -1, 1]

export const relayDistance = (p, zone) => range(center(p), zone)

// Pick one anchor per team so a second vanguard can screen the approach.
// Give an established defender priority over a fresh respawn across the bay.
export function relayAnchor(state, p, zone) {
  let lead
  let best = Infinity
  for (const mate of state.players) {
    if (!mate.hp || mate.team !== p.team) continue
    const d = relayDistance(mate, zone)
    // Do not assume a human flying past will turn back to defend.
    if (!mate.bot && d > zone.r) continue
    const cost = d + (mate.role === 1 ? 0 : 22) - (d < zone.r ? 12 : 0)
    if (cost < best) {
      lead = mate
      best = cost
    }
  }
  return lead === p
}

// Fly in staggered lanes. During a fight the vanguards sweep through the
// sphere, strikers bank around its sides and medics cross behind their team.
// An isolated pilot comes inside to contest regardless of class.
function station(state, p, brain, relay) {
  const { zone, switchIn } = relay
  const home = p.team ? -1 : 1
  const flank = lanes[p.id % 5] * home
  const t = state.time + brain.phase
  const urgent = state.overtime || state.remaining < 10 || switchIn < 5 || state.score[1 - p.team] >= 93
  const reinforce = urgent && p.role === 1 && !brain.anchored
  const wide = !brain.anchor && !reinforce
  const retreat = wide && state.time < brain.retreat && !brain.covered

  let cross = flank * 4 + 4 * Math.sin(t)
  let y = 4 * Math.sin(t * 1.3)
  let back = home * 3 + 5 * Math.cos(t * 1.5)
  if (retreat || p.role === 2) {
    cross = 5 * Math.sin(t * 1.25) + (wide ? brain.rallyOffset * 0.4 : 0)
    // Leave the opening contest to the anchor. On a claimed point a
    // medic can close for one pulse, then fall back while it recharges.
    const assist = !retreat && state.owner >= 0 && p.skill < 1.5
    back = home * (!wide ? 7 : assist ? 10 : 16)
    y = 2 + 4 * Math.sin(t)
  } else if (p.role === 0) {
    cross = flank * (wide ? 21 : 6) + 4 * Math.sin(t)
    back = (wide ? 11 : 4) * Math.cos(t * 1.4)
    y = (wide ? 9 : 5) * Math.sin(t * 1.1)
  } else if (wide) {
    cross = flank * (9 + 4 * Math.sin(t))
    back = -home * (14 + 5 * Math.cos(t))
    y = 7 * Math.sin(t * 1.5)
  }
  // Team zero approaches from the west. The players spread north/south.
  return { x: zone.x - back, y: zone.y + y - 1.6, z: zone.z + cross }
}

export function flyRelay(state, p, brain, relay) {
  const goal = station(state, p, brain, relay)
  let dx = goal.x - p.x
  let dz = goal.z - p.z
  const distance = Math.hypot(dx, dz)
  if (distance < 30) {
    for (const mate of state.players) {
      if (mate === p || !mate.hp || mate.team !== p.team) continue
      const d = range(p, mate)
      if (d >= 5) continue
      const push = (5 - d) * 1.8 / Math.max(0.1, d)
      dx += (p.x - mate.x) * push
      dz += (p.z - mate.z) * push
    }
  }

  // At cruise speed allow ~20 units to brake. Never chase an old target
  // back to the previous sphere while crossing Victoria Harbour.
  const boost = distance > 31
  const length = Math.max(4, Math.hypot(dx, dz))
  const move = { x: dx / length, z: dz / length }
  let altitude = goal.y
  if (boost) {
    for (let d = 3; d <= 36; d += 3) {
      altitude = Math.max(altitude, floorAt(p.x + d * move.x, p.z + d * move.z, 1.5, state.damageChunks, p.y) + 5)
    }
  }
  const rise = altitude - p.y - p.vy * 0.14
  const buttons = { jump: rise > 1.8, dive: rise < -1.8, boost }
  return { move, buttons }
}
