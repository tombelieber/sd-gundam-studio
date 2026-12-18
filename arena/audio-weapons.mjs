// Muzzle, contact and firing-hand bias are independent. Delayed missiles
// must retain the weapon on the event even if the pilot has switched slots.
const guns = {
  1: ['slash', 'cleave', 0],
  2: ['shot', 'confirm', 0],
  3: ['missile', 'concuss', 0],
  4: ['burst', 'collapse', 0],
  5: ['linked', 'punchThrough', 0],
  6: ['remoteGun', 'arcHit', 0],
  7: ['rails', 'railHit', 0],
  8: ['core', 'coreHit', 0],
  9: ['sidearm', 'sideHit', .42],
  10: ['sidearm', 'sideHit', -.42]
}
const returnStroke = ['backhand', 'glance', .35]
const finalStroke = ['scythe', 'rupture', -.22]
const fallback = { slash: 1, shot: 2, missile: 3, burst: 4 }
export function muzzle(event) {
  const kind = fallback[event.type]
  if (!kind) return null
  if (kind === 1 && event.combo === 2) return returnStroke
  if (kind === 1 && event.combo === 3) return finalStroke
  return guns[event.weapon] ?? guns[kind]
}

export function guardSide(mask) {
  return mask === 1 ? -.46 : mask === 2 ? .46 : 0
}

export function impact(event) {
  if (event.blocked) return 'deflect'
  if (event.weapon === 1 && event.combo === 2) return returnStroke[1]
  if (event.weapon === 1 && event.combo === 3) return finalStroke[1]
  return guns[event.weapon]?.[1] ?? 'confirm'
}

// One contact accent per volley. A full hit takes precedence over a ricochet
// against another opponent in the same cone. A miss has no contact sound.
export function contacts(events, pilotId) {
  let strike, kill, fired = false
  for (const event of events) {
    if (event.id !== pilotId || event.target === pilotId) continue
    if (event.type === 'kill') kill = event
    if (muzzle(event)) fired = true
    if (event.type !== 'hit' || (!event.blocked && event.amount <= 0)) continue
    if (!strike || (strike.blocked && !event.blocked) ||
      (!!strike.blocked === !!event.blocked && event.amount > strike.amount)) strike = event
  }
  return {strike, kill, fired}
}

// One incoming impact accent per tick. Unblocked hull damage always takes
// precedence over a simultaneous shield deflection, and stronger hits win.
export function incomingHit(events, pilotId) {
  let hit
  for (const event of events) {
    if (event.type !== 'hit' || event.target !== pilotId || event.id === pilotId) continue
    if (!event.blocked && event.amount <= 0) continue
    if (!hit || (hit.blocked && !event.blocked) ||
      (!!hit.blocked === !!event.blocked && (event.amount ?? 0) > (hit.amount ?? 0))) hit = event
  }
  return hit
}
