export const capacity = 10
export const isPublicRoom = room => room === 'quick' || room === 'relay'
export const isRegional = room => typeof room === 'string' && /^(?:air-)?r[0-3]-[a-f0-9]{32}$/.test(room)
export const isRelay = room => room === 'relay' || (typeof room === 'string' && /^air-(?:r[0-3]-)?[a-f0-9]{32}$/.test(room))
export const validRoom = room => typeof room === 'string' &&
  (isPublicRoom(room) || isRegional(room) || isRelay(room) || /^[a-zA-Z0-9]{12,48}$/.test(room))

// A quick match should leave time for a comeback. An invite always
// connects to its specified battle, even in overtime.
export function canJoin(room, state, occupied) {
  if (!validRoom(room) || occupied >= capacity) return false
  if (!state || !isPublicRoom(room)) return true
  return state.remaining > 30 && Math.max(...state.score) < 90
}

export function chooseSeat(players, role) {
  const humans = [0, 0]
  for (const p of players) if (!p.bot) humans[p.team]++
  const team = humans[0] <= humans[1] ? 0 : 1
  const open = players.filter(p => p.team === team && p.bot)
  return (open.find(p => p.role === role) ?? open[0]).id
}
