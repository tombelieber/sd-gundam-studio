const TAU = Math.PI * 2
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const num = (v) => (Number.isFinite(v) ? v : 0)
const wrap = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI
const soft = (v, lim) => lim * Math.tanh(v / lim)
const asym = (v, lo, hi) => (v < 0 ? -soft(-v, lo) : soft(v, hi))

function step(pos, vel, i, target, freq, dt) {
  const wt = freq * dt
  if (wt > 40) { pos[i] = target; vel[i] = 0; return; }
  const e = Math.exp(-wt)
  const d = pos[i] - target
  const k = vel[i] + freq * d
  const p = d + k * dt
  pos[i] = target + p * e
  vel[i] = (k - freq * p) * e
}

export function motion() {
  const pos = [0, 0, 0, 0, 0]
  const vel = [0, 0, 0, 0, 0]
  let prevYaw = 0, prevPitch = 0, prevSpeed = 0, acc = 0, primed = false

  const prime = (y, p, s) => { prevYaw = y; prevPitch = p; prevSpeed = s; primed = true; }
  const read = () => ({
    x: clamp(pos[0], -0.06, 0.06) + 0,
    y: clamp(pos[1], -0.06, 0.06) + 0,
    yaw: clamp(pos[2], -0.1, 0.1) + 0,
    pitch: clamp(pos[3], -0.1, 0.1) + 0,
    roll: clamp(pos[4], -0.1, 0.1) + 0,
  })

  function reset() {
    pos.fill(0)
    vel.fill(0)
    prevYaw = prevPitch = prevSpeed = acc = 0
    primed = false
  }

  function update(dt, yaw, pitch, speed, strafe, dive, boost, reduced) {
    if (!Number.isFinite(dt) || dt < 0) return read()
    const yIn = num(yaw)
    const pIn = num(pitch)
    const spd = clamp(num(speed), 0, 70)
    if (dt === 0) {
      if (!primed) prime(yIn, pIn, spd)
      return read()
    }

    const invDt = 1 / Math.max(dt, 1e-4)
    const yr = primed ? Math.tanh((wrap(yIn - prevYaw) * invDt) / 3.2) : 0
    const pr = primed ? Math.tanh((wrap(pIn - prevPitch) * invDt) / 2.6) : 0
    const rawAcc = primed ? clamp((spd - prevSpeed) * invDt, -140, 140) : 0
    prime(yIn, pIn, spd)

    acc += (rawAcc - acc) * (1 - Math.exp(-Math.min(14 * dt, 40)))
    const str = clamp(num(strafe), -1, 1)
    const div = clamp(num(dive), -1, 1)
    const bst = boost ? 1 : 0
    const spdN = spd / 70
    const posA = Math.tanh(Math.max(0, acc) / 28)
    const negA = Math.tanh(Math.max(0, -acc) / 45)
    const drive = Math.tanh(0.75 * posA + 0.62 * bst + 0.24 * spdN * spdN)
    const tight = 1 - 0.18 * bst
    const scale = reduced ? 0.25 : 1
    const rollScale = reduced ? 0.15 : 1

    step(pos, vel, 0, soft(-0.028 * yr * tight - 0.018 * str, 0.055) * scale, 15, dt)
    step(pos, vel, 1, asym(-0.024 * pr * tight - 0.026 * drive + 0.01 * div + 0.005 * negA, 0.054, 0.028) * scale, 13, dt)
    step(pos, vel, 2, soft(-0.064 * yr * tight - 0.018 * str, 0.092) * scale, 16, dt)
    step(pos, vel, 3, asym(-0.044 * pr * tight - 0.072 * drive - 0.018 * div + 0.01 * negA, 0.092, 0.072) * scale, 12, dt)
    step(pos, vel, 4, soft(-0.048 * str - 0.028 * yr * (0.65 + 0.35 * spdN), 0.092) * rollScale, 11, dt)
    return read()
  }

  return { update, reset }
}
