// Data-driven weapon audio resolver reading audioPreset straight from Unit Cartridges (D5).
// Zero hardcoded unit IDs or per-unit muzzle tables.
import { resolveUnitAudioPreset } from './unit-kit-resolver.mjs'

const fallbackByType = { slash: 1, shot: 2, missile: 3, burst: 4 }
const returnStroke = ['backhand', 'glance', .35]
const finalStroke = ['scythe', 'rupture', -.22]

export function muzzle(event) {
  if (!event) return null
  const unitId = Number.isInteger(event.unit) ? event.unit : 0
  const preset = event.weapon ? resolveUnitAudioPreset(unitId, event.weapon) : null
  if (unitId > 0 && preset?.fire) {
    return [preset.fire, preset.hit || 'confirm', preset.pan ?? 0]
  }
  const kind = fallbackByType[event.type]
  if (!kind) return null
  if (kind === 1 && event.combo === 2) return returnStroke
  if (kind === 1 && event.combo === 3) return finalStroke
  if (preset?.fire) return [preset.fire, preset.hit || 'confirm', preset.pan ?? 0]
  const fbPreset = resolveUnitAudioPreset(0, kind)
  return fbPreset ? [fbPreset.fire, fbPreset.hit, fbPreset.pan ?? 0] : null
}

export function guardSide(mask) {
  return mask === 1 ? -.46 : mask === 2 ? .46 : 0
}

export function impact(event) {
  if (event?.blocked) return 'deflect'
  if (event?.weapon === 1 && event?.combo === 2) return returnStroke[1]
  if (event?.weapon === 1 && event?.combo === 3) return finalStroke[1]
  const unitId = Number.isInteger(event?.unit) ? event.unit : 0
  const preset = event?.weapon ? resolveUnitAudioPreset(unitId, event.weapon) : null
  return preset?.hit ?? 'confirm'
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
  return { strike, kill, fired }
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
