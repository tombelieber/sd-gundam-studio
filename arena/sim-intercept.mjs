import { DECK_X, DECK_Z, floorAt } from './map.mjs'
import { range } from './sim-aim.mjs'

function abroad(p, margin) {
  return Math.abs(p.x) > DECK_X + margin || Math.abs(p.z) > DECK_Z + margin || p.y > 20 + margin
}

// Send one interceptor after a real pilot leaving the deck. Prefer a
// striker, leave the other four free to contest, and recall at endgame.
// A radar cell is good enough for navigation; a firing solution still
// requires the normal visual scan and an unobstructed line of sight.
export function assignment(state, p) {
  if (!p.bot) return null
  const recall = state.overtime || state.remaining < 15 || state.score[1 - p.team] >= 93
  if (!recall) {
    const rival = state.players.find(q => q.bot === false && q.team !== p.team && q.hp && abroad(q, 4))
    if (rival) {
      let pilot = null
      for (const candidate of state.players) {
        if (candidate.bot && candidate.team === p.team && (!pilot || candidate.role < pilot.role)) {
          pilot = candidate
        }
      }
      if (pilot === p) {
        const cell = v => Math.round(v / 6) * 6
        return { id: rival.id, x: cell(rival.x), y: cell(rival.y), z: cell(rival.z) }
      }
    }
  }
  return abroad(p, 0) ? { id: -1, x: 0, y: 0, z: 0 } : null
}

export function intercept(state, p, brain) {
  const q = brain.focus ?? brain.route
  const home = q.id === -1
  const dx = q.x - p.x, dz = q.z - p.z
  const span = Math.hypot(dx, dz)
  const t = state.time + brain.phase
  const dueling = !home && brain.focus && range(p, q) < 42
  // Bank across the target instead of parking nose-to-nose. Fall back
  // to a direct approach when a building breaks visual contact.
  const radial = dueling ? Math.max(-1, Math.min(1, (span - 18) / 10)) : 1
  const tangent = dueling ? .85 * Math.sin(t * 1.4) : 0
  const scale = Math.max(1, span) * Math.max(1, Math.hypot(radial, tangent))
  const move = {
    x: (dx * radial - dz * tangent) / scale,
    z: (dz * radial + dx * tangent) / scale
  }
  const boost = span > 44
  // Keep the skyline in play. Climb over obstacles on this course only,
  // then drop back to the target's altitude to engage between buildings.
  let altitude = home ? (span < 42 ? 1 : 32) : Math.max(span > 44 ? 30 : 3, q.y + 5 + 6 * Math.sin(t))
  for (let d = 0; d <= (boost ? 36 : 9); d += 3) {
    const roof = floorAt(p.x + move.x * d, p.z + move.z * d, 1.5, state.damageChunks, p.y)
    altitude = Math.max(altitude, roof + 4)
  }
  const jump = p.y < altitude - 2
  const dive = p.y > altitude + 5
  return { move, buttons: { jump, dive, boost } }
}
