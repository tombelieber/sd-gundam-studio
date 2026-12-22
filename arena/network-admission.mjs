export const capacity = 10
export const flightCapacity = 100
export const isPublicRoom = room => room === 'flight' || room === 'pvp' || room === 'quick' || room === 'relay' || room === 'clash'
export function regionalIndex(room) {
  const match = typeof room === 'string' && /^(?:(?:air|city|fly|ffa)-)?r([0-3])-[0-9a-f]{32}$/.exec(room)
  return match ? Number(match[1]) : -1
}
export const isRegional = room => regionalIndex(room) >= 0
export const isFollow = room => typeof room === 'string' && /^fw-[fp]-[0-9a-f]{32}$/.test(room)
export const followMode = room => isFollow(room) ? (room[3] === 'p' ? 'pvp' : 'flight') : ''
export const isPvp = room => room === 'pvp' || (isRegional(room) && room.startsWith('ffa-')) || (isFollow(room) && room[3] === 'p')
export const isFlight = room => isPvp(room) || room === 'flight' || (isRegional(room) && room.startsWith('fly-')) || isFollow(room)
export const isClash = room => room === 'clash' || (isRegional(room) && room.startsWith('city-'))
export const isRelay = room => room === 'relay' || (typeof room === 'string' && /^air-(?:r[0-3]-)?[a-f0-9]{32}$/.test(room))
export function validRoom(room) {
  return typeof room === 'string' &&
    (isPublicRoom(room) || isRegional(room) || isRelay(room) || isFollow(room) || /^[a-zA-Z0-9]{12,48}$/.test(room))
}

export const validUnit = unit => Number.isInteger(unit) && unit >= 0 && unit <= 65535

// A quick match should leave time for a comeback. An invite always
// connects to its specified battle, even in overtime.
export function canJoin(room, state, occupied, limit = capacity) {
  const cap = isFlight(room) ? Math.max(1, Math.min(flightCapacity, Math.floor(limit) || capacity)) : capacity
  if (!validRoom(room) || occupied >= cap) return false
  if (!state || isFlight(room) || !isPublicRoom(room)) return true
  return state.remaining > 30 && (room === 'clash' || Math.max(...state.score) < 90)
}

export function chooseSeat(players, role) {
  const humans = [0, 0]
  for (const p of players) if (!p.bot) humans[p.team]++
  const team = humans[0] <= humans[1] ? 0 : 1
  const open = players.filter(p => p.team === team && p.bot)
  return (open.find(p => p.role === role) ?? open[0]).id
}
