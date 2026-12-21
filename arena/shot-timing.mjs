import { arsenal } from './arsenal.mjs'
import { tick } from './network-wire.mjs'

export function ticks(seconds, step = tick) {
  return 1000 * step * Math.max(0, Math.ceil(seconds / step - 1e-8))
}

// Tick-aligned recovery in milliseconds, on the same clock as input events.
export function recovery(weapon, combo, step = tick) {
  if (weapon === 1 && combo === 3) return ticks(0.62, step)
  return ticks(arsenal[weapon].recovery, step)
}

export function selectShot(p, input, reserved = 0) {
  if (!input.fire || !(p.hp > 0) || input.stow || input.guard === 3) return 0
  let w = input.weapon
  if (!Number.isInteger(w) || w < 1 || w > 10) return 0
  if (input.guard === 1 || input.guard === 2) {
    const minBoost = p.guard ? 0.01 : 8
    if (!(p.boost >= minBoost)) return 0
    w = input.guard === 1 ? 9 : 10
  }
  const spec = arsenal[w]
  if (!spec || !(p.ammo - reserved >= spec.cost)) return 0
  if (w === 3 && p.skill !== 0) return 0
  if (w === 4 && !(p.sp >= 100)) return 0
  return w
}

export function pressType(w, role = 0) {
  if (w === 4) return 'ultCharge'
  if (arsenal[w].windup) return 'prime'
  if (w === 3) return role === 1 ? 'shield' : role === 2 ? 'heal' : 'overdrive'
  return 'shot'
}
