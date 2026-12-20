import { blocked, obstruction } from './map.mjs'

export const center = p => ({ x: p.x, y: p.y + 1.6, z: p.z })
export const range = (p, q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)

function direction(yaw, pitch) {
  const horizontal = Math.cos(pitch)
  return {
    x: Math.sin(yaw) * horizontal,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * horizontal
  }
}

// A miss still needs to end at the visible surface, even when a player is
// dashing over a roof or aiming down from high above the battlefield.
export function impact(p, reach, damageChunks, airspace) {
  const a = center(p)
  const v = direction(p.yaw, p.pitch)
  const dx = v.x * reach, dy = v.y * reach, dz = v.z * reach
  const end = { x: a.x + dx, y: a.y + dy, z: a.z + dz }
  const t = obstruction(a, end, 0, damageChunks, airspace)
  return { x: a.x + t * dx, y: a.y + t * dy, z: a.z + t * dz }
}

export function face(p, q) {
  const x = q.x - p.x, z = q.z - p.z
  p.yaw = Math.atan2(x, -z)
  p.pitch = Math.atan2(q.y - p.y, Math.hypot(x, z))
}

function visible(state, p, q) {
  return q && q.team !== p.team && q.hp > 0 && !q.invuln && !blocked(center(p), center(q), 0, state.damageChunks, state.airspace)
}

function candidates(state, p, look, reach, minCosine, ray) {
  const v = direction(look.yaw ?? p.yaw, look.pitch ?? p.pitch)
  const hits = []
  for (const q of state.players) {
    if (q.team === p.team || q.hp <= 0 || q.invuln) continue
    const d = range(p, q)
    if (d > reach) continue
    const along = (q.x - p.x) * v.x + (q.y - p.y) * v.y + (q.z - p.z) * v.z
    const cosine = d > .001 ? along / d : 1
    if (cosine < minCosine) continue
    // Manual fire rewards placing the reticle on a body, with a small
    // distance-dependent allowance for the shoulder-mounted camera.
    if (ray && d * d - along * along > (1.45 + d * .014) ** 2) continue
    if (blocked(center(p), center(q), 0, state.damageChunks, state.airspace)) continue
    hits.push({ q, rank: ray ? d : d + (1 - cosine) * 105 })
  }
  return hits.sort((a, b) => a.rank - b.rank).map(hit => hit.q)
}

// Lock is deliberately sticky through a close fly-by. A wall or a hard
// range break severs it. A new target must be in the forward cone.
export function pickTarget(state, p, input = p) {
  const held = state.players[p.target]
  if (held && range(p, held) <= 76 && visible(state, p, held)) return held.id
  return candidates(state, p, input, 76, .848, false)[0]?.id ?? -1
}

export function sector(state, p, reach, cosine) {
  return candidates(state, p, p, reach, cosine, false)
}

export function trace(state, p, reach) {
  return candidates(state, p, p, reach, 0, true)[0]
}

// Precision optical raycast for scoped Weapon 5 sniping.
// Tighter angular tolerance than shoulder hip-fire, plus head/upper-core crit zone.
export function traceSniper(state, p, reach) {
  const origin = center(p)
  const v = direction(p.yaw, p.pitch)
  let best = null
  for (const q of state.players) {
    if (!q || q.vacant || q.team === p.team || q.hp <= 0 || q.invuln) continue
    const body = center(q)
    const dx = body.x - origin.x
    const dy = body.y - origin.y
    const dz = body.z - origin.z
    const along = dx * v.x + dy * v.y + dz * v.z
    if (along <= 0 || along > reach) continue
    const d = Math.hypot(dx, dy, dz)
    if (d > reach) continue
    const perp2 = d * d - along * along
    const bodyTol = 1.55 + d * 0.0045
    if (perp2 > bodyTol * bodyTol) continue
    if (blocked(origin, body, 0, state.damageChunks, state.airspace)) continue
    // Check head / upper-torso crit center (y + 2.25 vs body y + 1.6)
    const headDy = (q.y + 2.25) - origin.y
    const headAlong = dx * v.x + headDy * v.y + dz * v.z
    const headD2 = dx * dx + headDy * headDy + dz * dz
    const headPerp2 = Math.max(0, headD2 - headAlong * headAlong)
    const critTol = 0.78 + d * 0.00095
    const crit = headAlong > 0 && headPerp2 <= critTol * critTol
    if (!best || d < best.distance) {
      best = { target: q, distance: d, crit }
    }
  }
  return best
}
