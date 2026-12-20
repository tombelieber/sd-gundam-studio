import { blocked, obstruction } from './map.mjs'

export const center = p => ({ x: p.x, y: p.y + 1.6, z: p.z })
export const range = (p, q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)

const HISTORY_CAP = 18 // 300ms @ 60 Hz, 600ms @ 30 Hz
const MAX_REWIND_MS = 180
const historySym = Symbol('poseHistory')
const lagSym = Symbol('pilotLagMs')
const rewindScratch = { x: 0, y: 0, z: 0 }

export function setPilotLag(state, id, rttMs, interpDelayMs = state?.shared ? 25 : 33) {
  const p = state?.players?.[id]
  if (!p) return
  const rtt = Number.isFinite(rttMs) && rttMs > 0 ? rttMs : 0
  p[lagSym] = rtt > 0 ? Math.max(0, Math.min(MAX_REWIND_MS, rtt / 2 + interpDelayMs)) : 0
}

export function getPilotLag(p) {
  return p?.[lagSym] ?? 0
}

export function recordHistory(state) {
  const players = state?.players
  if (!players?.length) return
  const count = players.length
  let h = state[historySym]
  if (!h || h.cap !== count) {
    h = state[historySym] = {
      cap: count,
      head: 0,
      len: 0,
      times: new Float64Array(HISTORY_CAP),
      slots: Array.from({ length: HISTORY_CAP }, () => ({
        x: new Float64Array(count),
        y: new Float64Array(count),
        z: new Float64Array(count),
        alive: new Uint8Array(count),
        deaths: new Uint32Array(count)
      }))
    }
  }
  const idx = h.head
  h.head = (idx + 1) % HISTORY_CAP
  if (h.len < HISTORY_CAP) h.len++
  h.times[idx] = state.time
  const slot = h.slots[idx]
  for (let i = 0; i < count; i++) {
    const p = players[i]
    if (!p || p.vacant || p.hp <= 0) {
      slot.alive[i] = 0
      continue
    }
    slot.alive[i] = 1
    slot.x[i] = p.x
    slot.y[i] = p.y
    slot.z[i] = p.z
    slot.deaths[i] = p.deaths | 0
  }
}

export function rewindPos(state, shooter, target, out = { x: 0, y: 0, z: 0 }) {
  out.x = target.x
  out.y = target.y
  out.z = target.z
  const lagMs = shooter?.[lagSym] ?? 0
  if (lagMs <= 0) return out
  const h = state?.[historySym]
  if (!h || h.len < 2 || target.id < 0 || target.id >= h.cap) return out
  const want = state.time - Math.min(MAX_REWIND_MS / 1000, lagMs / 1000)
  if (want >= state.time) return out
  const id = target.id
  const curDeaths = target.deaths | 0
  let newerIdx = (h.head - 1 + HISTORY_CAP) % HISTORY_CAP
  let newerT = h.times[newerIdx]
  if (want >= newerT) return out
  let found = false
  for (let step = 1; step < h.len; step++) {
    const olderIdx = (h.head - 1 - step + HISTORY_CAP * 2) % HISTORY_CAP
    const olderT = h.times[olderIdx]
    if (olderT <= want && want <= newerT) {
      const a = h.slots[olderIdx]
      const b = h.slots[newerIdx]
      if (a.alive[id] && b.alive[id] && a.deaths[id] === curDeaths && b.deaths[id] === curDeaths) {
        const dx = b.x[id] - a.x[id], dy = b.y[id] - a.y[id], dz = b.z[id] - a.z[id]
        if (dx * dx + dy * dy + dz * dz <= 256) {
          const k = newerT > olderT ? (want - olderT) / (newerT - olderT) : 1
          out.x = a.x[id] + dx * k
          out.y = a.y[id] + dy * k
          out.z = a.z[id] + dz * k
        }
      }
      found = true
      break
    }
    newerIdx = olderIdx
    newerT = olderT
  }
  if (!found && want < newerT && state.time - newerT <= 0.28) {
    const oldest = h.slots[newerIdx]
    if (oldest.alive[id] && oldest.deaths[id] === curDeaths) {
      out.x = oldest.x[id]
      out.y = oldest.y[id]
      out.z = oldest.z[id]
    }
  }
  return out
}

export function aimPoint(state, shooter, target) {
  const rq = rewindPos(state, shooter, target, rewindScratch)
  return { x: rq.x, y: rq.y + 1.6, z: rq.z }
}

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
  const origin = center(p)
  const hits = []
  for (const q of state.players) {
    if (q.team === p.team || q.hp <= 0 || q.invuln) continue
    const rq = ray ? rewindPos(state, p, q, rewindScratch) : q
    const d = range(p, rq)
    if (d > reach) continue
    const along = (rq.x - p.x) * v.x + (rq.y - p.y) * v.y + (rq.z - p.z) * v.z
    const cosine = d > .001 ? along / d : 1
    if (cosine < minCosine) continue
    // Manual fire rewards placing the reticle on a body, with a small
    // distance-dependent allowance for the shoulder-mounted camera.
    if (ray && d * d - along * along > (1.45 + d * .014) ** 2) continue
    if (blocked(origin, center(rq), 0, state.damageChunks, state.airspace)) continue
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
    const rq = rewindPos(state, p, q, rewindScratch)
    const body = { x: rq.x, y: rq.y + 1.6, z: rq.z }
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
    const headDy = (rq.y + 2.25) - origin.y
    const headAlong = dx * v.x + headDy * v.y + dz * v.z
    const headD2 = dx * dx + headDy * headDy + dz * dz
    const headPerp2 = Math.max(0, headD2 - headAlong * headAlong)
    const critTol = 0.78 + d * 0.00095
    const crit = headAlong > 0 && headPerp2 <= critTol * critTol
    if (!best || d < best.distance) {
      best = { target: q, distance: d, crit, point: body }
    }
  }
  return best
}
