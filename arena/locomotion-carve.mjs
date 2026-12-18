const W = 14.5 // Critically damped spring (zeta=1): ~116-138ms delay, <4% at 0.35s, dBank <6 rad/s
const GAIN = 0.47 / (70 * 1.5)
const MIN_SPEED = 30
const FULL_SPEED = 55
const MAX_ACCEL = 170
const STALL_DT = 0.12
const MAX_STEP_DT = 0.05

export function makeBank() {
  let bank = 0
  let bankVel = 0
  let pvx = 0
  let pvz = 0
  let hasPrev = false
  let stepDt = 0

  return function update(vx, vz, dt, fresh) {
    if (!(dt > 0) || !Number.isFinite(dt)) return bank
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) return bank

    let impulse = 0

    if (fresh || !hasPrev || dt > STALL_DT) {
      bank = bankVel = 0
      pvx = vx
      pvz = vz
      hasPrev = true
      stepDt = 0
    } else {
      stepDt += dt
      if (vx !== pvx || vz !== pvz) {
        const mx = 0.5 * (pvx + vx)
        const mz = 0.5 * (pvz + vz)
        const midSpeed = Math.hypot(mx, mz)
        const dot = pvx * vx + pvz * vz

        if (midSpeed > MIN_SPEED && dot > 0) {
          // Integrate impulse (a*dt) directly so 60Hz sim pulses at 120/240Hz stay time-invariant
          const effDt = Math.min(Math.max(stepDt, dt), MAX_STEP_DT)
          const maxDv = MAX_ACCEL * effDt
          const cross = pvx * vz - pvz * vx
          const dvLat = Math.max(-maxDv, Math.min(maxDv, cross / midSpeed))
          const t = Math.min(1, (midSpeed - MIN_SPEED) / (FULL_SPEED - MIN_SPEED))
          const gate = t * t * (3 - 2 * t)
          impulse = dvLat * GAIN * gate
        }

        pvx = vx
        pvz = vz
        stepDt = 0
      }
    }

    // Exact ZOH/impulse transition for x'' + 2*W*x' + W^2*x = W^2*u with u*dt = impulse
    const s = W * dt
    const e = Math.exp(-s)
    const p = s > 1e-4 ? (1 - e * (1 + s)) / dt : 0.5 * W * s
    const c = bankVel + W * bank
    bank = e * (bank + c * dt) + impulse * p
    bankVel = e * (bankVel - W * c * dt + W * W * impulse)

    return bank
  }
}
