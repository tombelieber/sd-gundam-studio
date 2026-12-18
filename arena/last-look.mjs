import { respawnDelay } from './sim-combat.mjs'

// The framing eases partway towards the last known position of the attacker.
// The camera still runs through the terrain and cover tests in chase.
const TAU = Math.PI * 2
const MAX_BEHIND = Math.PI * 0.6
const MIN_XZ = 0.5
const START_AT = respawnDelay - .2
const MOVE_SEC = 1.5
const YAW_WEIGHT = 0.55
const PITCH_WEIGHT = 0.5
const MAX_PITCH = 0.42
const MAX_YAW_RATE = 1.05
const MAX_PITCH_RATE = 0.5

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
  if (Math.abs(rawYaw) > MAX_BEHIND) return base
  const u = clamp((START_AT - remaining) / MOVE_SEC, 0, 1)
  if (u === 0) return base
  const ease = u * u * (3 - 2 * u)
  const dYaw = clamp(rawYaw * YAW_WEIGHT, -MAX_YAW_RATE, MAX_YAW_RATE)
  const aimPitch = Math.atan2(record.y - me.y, xz)
  const targetPitch = clamp(me.pitch + (aimPitch - me.pitch) * PITCH_WEIGHT, -MAX_PITCH, MAX_PITCH)
  const dPitch = clamp(targetPitch - me.pitch, -MAX_PITCH_RATE, MAX_PITCH_RATE)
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
