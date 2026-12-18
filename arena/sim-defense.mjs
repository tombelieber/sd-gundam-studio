import { blocked } from './map.mjs'
import { center, range } from './sim-aim.mjs'

// A depleted guard needs a brief recharge. A held two-arm guard must
// never turn a click into an unintended attack when the meter runs out.
export function posture(state, p, input, g) {
  const requested = Number.isInteger(input.guard) && input.guard >= 1 && input.guard <= 3 ? input.guard : 0
  const last = p.guard
  p.guard = state.time >= g.brokenUntil && p.boost >= (last ? .01 : 8) ? requested : 0
  p.stow = !!input.stow && !input.fire && !requested
  if (p.guard && p.guard !== last) {
    state.events.push({ type: 'guard', id: p.id, target: -1, ...center(p), guard: p.guard })
  }
  if (requested || p.stow) g.pending = null
  if (Number.isInteger(input.weapon) && input.weapon >= 1 && input.weapon <= 10) g.selected = input.weapon
  const counter = input.fire && (p.guard === 1 || p.guard === 2)
  p.weapon = counter ? p.guard + 8 : g.pending?.weapon ?? g.selected
  return input.fire && (!requested || counter)
}

function facing(q, origin) {
  // Guard sides follow the pilot's own left and right, including when
  // aiming upwards or down at an opponent in a vertical chase.
  const dx = origin.x - q.x, dy = origin.y - (q.y + 1.6), dz = origin.z - q.z
  const az = Math.sin(q.yaw), cz = Math.cos(q.yaw)
  const front = (dx * az - dz * cz) * Math.cos(q.pitch) + dy * Math.sin(q.pitch)
  const distance = Math.hypot(dx, dy, dz)
  if (q.guard === 3) return front >= .24 * distance
  const side = (dx * cz + dz * az) * (q.guard === 1 ? -1 : 1)
  return front * .94 + side * .342 >= .56 * distance
}

export function mitigate(state, q, g, power, origin) {
  const barrier = state.players.some(ally => ally.team === q.team && ally.shield > 0 &&
    range(ally, q) <= 8 && !blocked(center(q), center(ally), 0, state.damageChunks, state.airspace))
  let scale = barrier ? .3 : q.dashing ? .6 : 1
  let guarded = false
  if (q.guard && facing(q, origin)) {
    const cost = 5 + power * .2
    const strength = Math.min(1, q.boost / cost)
    const guardScale = 1 - strength * (q.guard === 3 ? .84 : .6)
    if (guardScale < scale) {
      guarded = true
      scale = guardScale
      q.boost = Math.max(0, q.boost - cost)
      if (!q.boost) {
        g.brokenUntil = state.time + .7
        q.guard = 0
      }
    }
  }
  return { scale, blocked: barrier || guarded ? 1 : 0 }
}
