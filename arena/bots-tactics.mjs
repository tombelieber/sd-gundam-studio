import { arsenal } from './arsenal.mjs'

// Use the same specialties on both teams. Each pair of
// vanguards and strikers gets a different follow-up after its shared skill.
const specialties = [
  { weapon: 5, minimum: 27 }, // precision striker
  { weapon: 8, minimum: 9 },  // close support
  { weapon: 7, minimum: 9 },  // medic peeling an attacker off a teammate
  { weapon: 6, minimum: 16 }, // airborne flanker
  { weapon: 7, minimum: 8 },  // point displacement
]

export function tactics(t, p, stagger) {
  return {
    ...specialties[p.id % 5],
    nextHeavy: t + 3.2 + stagger * 3,
    nextGuard: t + 1.2, guard: 0, raiseAt: 0, lowerAt: 0,
    windup: null, committed: 0, manualUntil: 0,
  }
}

// Respond to damage seen in the last scan, never to an opponent's private
// inputs or future hits. Both hands defend only when badly hurt.
export function underFire(t, p, brain) {
  const plan = brain.tactics
  if (t < plan.nextGuard || t < plan.committed || brain.covered ||
    !brain.focus || p.shieldBroken || (p.shieldHp ?? 1) <= 0 || p.hp >= brain.hp) return
  const c = Math.cos(brain.yaw), s = Math.sin(brain.yaw)
  const side = (brain.focus.x - p.x) * c + (brain.focus.z - p.z) * s
  plan.guard = p.hp < p.maxHp * .3 ? 3 : side < 0 ? 1 : 2
  plan.raiseAt = t + .14 + brain.stagger * .14
  plan.lowerAt = plan.raiseAt + .48 + brain.stagger * .22
  plan.nextGuard = t + 4.5 + brain.stagger * 2.5
}

function charged(t, p, brain, linedUp, distance) {
  const plan = brain.tactics
  const spec = arsenal[plan.weapon]
  if (!plan.windup && (!brain.focus || t < plan.nextHeavy || !linedUp || distance < plan.minimum ||
    distance >= spec.range - 4 || p.ammo <= spec.cost || t < brain.ready || brain.focus.guard)) return
  if (!plan.windup) {
    // First show the weapon change. The simulation adds its usual charge
    // after the trigger. A visible opponent can still strafe out of the shot.
    const fireAt = t + .22 + .16 * brain.stagger
    plan.windup = { id: brain.focus.id, fireAt }
    plan.nextHeavy = t + 8 + brain.stagger * 4
  }
  const { id, fireAt } = plan.windup
  if (brain.focus?.id !== id || distance >= spec.range || t >= fireAt + .24) {
    plan.windup = null
    return
  }
  const fire = t >= fireAt && linedUp
  if (fire) plan.committed = plan.manualUntil = t + spec.windup + .04
  return {
    weapon: plan.weapon, fire, lock: false, guard: 0,
    ...(plan.weapon === 6 && { dragoonMode: p.id % 2 === 1 ? 1 : 0 })
  }
}

export function engage(t, p, brain, shot, linedUp, distance) {
  const plan = brain.tactics
  const support = shot === 3 && p.role !== 0
  if (support || brain.covered || !brain.focus || p.shieldBroken || (p.shieldHp ?? 1) <= 0) plan.guard = 0
  if (plan.guard && t >= plan.raiseAt && t < plan.lowerAt && t >= plan.committed && linedUp) {
    plan.windup = null
    const single = plan.guard !== 3
    return {
      weapon: single ? plan.guard + 8 : 2,
      fire: single && p.ammo >= 1 && distance < 60 && t >= brain.ready,
      guard: plan.guard, lock: false,
    }
  }
  if (shot === 4 || shot === 1 || shot === 3) {
    plan.windup = null
    plan.committed = Math.max(plan.committed, t + arsenal[shot].windup + .04)
  } else {
    const heavy = charged(t, p, brain, linedUp, distance)
    if (heavy) return heavy
  }
  return {
    fire: shot !== 0, weapon: shot || 2, guard: 0,
    lock: t >= plan.manualUntil && (shot === 1 || shot === 4 || (shot === 3 && p.role === 0)),
  }
}
