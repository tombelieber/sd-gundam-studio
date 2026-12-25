import { respawnDelay } from './sim-constants.mjs'

// Smoothly pans full 360° (shortest signed angle) toward the killer's frozen
// kill position so the death camera clearly reveals threats even from behind.
// The camera still runs through terrain and cover tests in chase.
const TAU = Math.PI * 2
const MIN_XZ = 0.5
const START_AT = respawnDelay - 0.08
const MOVE_SEC = 0.85
const YAW_WEIGHT = 0.92
const PITCH_WEIGHT = 0.65
const MAX_PITCH = 0.55
const MAX_PITCH_DELTA = 0.65

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const shortest = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI

export function lastLook(me, record, reduced = false, remaining = me.respawn) {
  const base = { yaw: me.yaw, pitch: me.pitch }
  if (reduced || !record || !(me.respawn > 0) || me.hp > 0 || record.deaths !== me.deaths) {
    return base
  }
  const dx = record.x - me.x
  const dz = record.z - me.z
  const xz = Math.hypot(dx, dz)
  if (!(xz >= MIN_XZ)) return base
  const rawYaw = shortest(Math.atan2(dx, -dz) - me.yaw)
  const u = clamp((START_AT - remaining) / MOVE_SEC, 0, 1)
  if (u === 0) return base
  const ease = u * u * (3 - 2 * u)
  const dYaw = rawYaw * YAW_WEIGHT
  const aimPitch = Math.atan2((record.y ?? me.y) - me.y, xz)
  const targetPitch = clamp(me.pitch + (aimPitch - me.pitch) * PITCH_WEIGHT, -MAX_PITCH, MAX_PITCH)
  const dPitch = clamp(targetPitch - me.pitch, -MAX_PITCH_DELTA, MAX_PITCH_DELTA)
  return { yaw: me.yaw + dYaw * ease, pitch: me.pitch + dPitch * ease }
}

// Smooth 30 Hz packets on screen. The server owns the actual countdown.
export function deathTimer() {
  let rep = null, shown = 0, target = 0
  return function present(report, remaining, dt) {
    if (!report) { rep = null; return null }
    if (report !== rep) {
      rep = report
      shown = target = remaining
      return shown
    }
    target = Math.min(target, remaining)
    const step = clamp(dt, 0, .1)
    const next = shown - step
    if (next > target + .25) shown = target
    else if (next > target) shown = Math.max(target, shown - step * 1.1)
    else shown = Math.max(.001, next, target - .1)
    return shown
  }
}
