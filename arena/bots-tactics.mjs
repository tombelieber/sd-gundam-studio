import { arsenal } from './arsenal.mjs'
import { PRO_BOT_FLAGS, PRO_BOT_IN_DIM, PRO_BOT_OUT_DIM, evalProBot } from './sim-wasm-host.mjs'

// Shared zero-alloc scratch vectors for Rust WASM Pro Bot inference.
const _proObs = new Float32Array(PRO_BOT_IN_DIM)
const _proOut = new Float32Array(PRO_BOT_OUT_DIM)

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
    proMask: 0, proPart: 1, proDashCancel: false, proSliceCol: false, proEvadeCollapse: false,
  }
}

export function evaluateProBotTactics(p, brain, linedUp, distance) {
  const f = brain?.focus
  if (!f || !p) return 0
  const maxHp = Math.max(1, p.maxHp || 450)
  const roleShield = p.role === 1 ? 260 : p.role === 2 ? 150 : 180
  const dx = f.x - p.x
  const dy = f.y - p.y
  const dz = f.z - p.z
  const invD = 1 / Math.max(0.1, distance || Math.hypot(dx, dy, dz))
  const c = Math.cos(brain.yaw || 0), s = Math.sin(brain.yaw || 0)
  _proObs[0] = Math.min(1, Math.max(0, distance / 120))
  _proObs[1] = Math.min(1, Math.max(-1, (dx * c + dz * s) * invD))
  _proObs[2] = Math.min(1, Math.max(-1, dy / 40))
  _proObs[3] = Math.min(1, Math.max(-1, (dx * s - dz * c) * invD))
  _proObs[4] = Math.min(1, Math.max(0, (p.hp ?? maxHp) / maxHp))
  _proObs[5] = Math.min(1, Math.max(0, (p.shieldHp ?? roleShield) / roleShield))
  _proObs[6] = Math.min(1, Math.max(0, (p.boost ?? 100) / 100))
  _proObs[7] = Math.min(1, Math.max(0, (p.ammo ?? 10) / 10))
  _proObs[8] = Math.min(1, Math.max(0, (f.hpFrac ?? 1)))
  _proObs[9] = Math.min(1, Math.max(0, (f.shieldFrac ?? 1)))
  _proObs[10] = f.guard ? 1 : 0
  _proObs[11] = p.hp < (brain.hp ?? p.hp) ? 0.9 : 0
  _proObs[12] = f.armHpFrac ?? 1
  _proObs[13] = f.wingHpFrac ?? 1
  _proObs[14] = f.y > p.y + 12 ? 1 : 0
  _proObs[15] = f.towerColHp ?? 1
  _proObs[16] = f.collapseRisk ?? 0
  _proObs[17] = (p.sp ?? 0) >= 100 ? 1 : 0
  _proObs[18] = Math.min(1, Math.hypot(p.vx || 0, p.vz || 0) / 30)
  _proObs[19] = linedUp ? 1 : 0
  const mask = evalProBot(_proObs, _proOut)
  if (brain.tactics) {
    const plan = brain.tactics
    plan.proMask = mask
    plan.proDashCancel = (mask & PRO_BOT_FLAGS.DASH_CANCEL) !== 0
    plan.proSliceCol = (mask & PRO_BOT_FLAGS.SLICE_COL) !== 0
    plan.proEvadeCollapse = (mask & PRO_BOT_FLAGS.EVADE_COLLAPSE) !== 0
    // Target damaged RightWeaponArm (3) or BackpackWing (4) OBB to disarm/cripple rivals.
    plan.proPart = (mask & PRO_BOT_FLAGS.FOCUS_ARM) ? 3 : (mask & PRO_BOT_FLAGS.FOCUS_WING) ? 4 : 1
  }
  return mask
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
  if (t >= (plan.nextProEval ?? 0)) {
    evaluateProBotTactics(p, brain, linedUp, distance)
    plan.nextProEval = t + 0.12
  }
  const support = shot === 3 && p.role !== 0
  if (support || brain.covered || !brain.focus || p.shieldBroken || (p.shieldHp ?? 1) <= 0) plan.guard = 0
  if (plan.guard && t >= plan.raiseAt && t < plan.lowerAt && t >= plan.committed && linedUp) {
    plan.windup = null
    const single = plan.guard !== 3
    return {
      weapon: single ? plan.guard + 8 : 2,
      fire: single && p.ammo >= 1 && distance < 60 && t >= brain.ready,
      guard: plan.guard, lock: false,
      ...(plan.proPart !== 1 && { aimPart: plan.proPart }),
    }
  }
  if (shot === 4 || shot === 1 || shot === 3) {
    plan.windup = null
    plan.committed = Math.max(plan.committed, t + arsenal[shot].windup + .04)
  } else {
    const heavy = charged(t, p, brain, linedUp, distance)
    if (heavy) return heavy
  }
  const proHints = (plan.proDashCancel || plan.proSliceCol || plan.proEvadeCollapse || plan.proPart !== 1)
    ? {
        ...(plan.proPart !== 1 && { aimPart: plan.proPart }),
        ...(plan.proDashCancel && { dashCancel: true }),
        ...(plan.proSliceCol && { sliceTowerCol: true }),
        ...(plan.proEvadeCollapse && { evadeCollapse: true }),
      }
    : null
  return {
    fire: shot !== 0, weapon: shot || 2, guard: 0,
    lock: t >= plan.manualUntil && (shot === 1 || shot === 4 || (shot === 3 && p.role === 0)),
    ...(proHints && proHints),
  }
}
