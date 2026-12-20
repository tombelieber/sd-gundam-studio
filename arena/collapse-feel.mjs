// Zero-allocation structural collapse camera trauma & damped seismic shake.
// Frame-rate invariant across 30/60/120+ Hz using closed-form two-pole
// impulse response and analytical damped harmonic spring integration.

const clamp = (x, lo = 0, hi = 1) => x < lo ? lo : x > hi ? hi : x

// Two-pole trauma envelope: snappy ~71ms build-up, quadratic intensity
// settles cleanly over ~0.6-1.1s with exact dt invariance.
const DECAY = 2.05
const RISE = 46
const PULSE_GAIN = (RISE / (RISE - DECAY)) / (DECAY / RISE) ** (DECAY / (RISE - DECAY))

// Underdamped vertical seismic jolt spring (~3.0 Hz heavy thud rebound).
const SPRING_W = 20
const SPRING_ZETA = 0.30
const SPRING_WD = SPRING_W * Math.sqrt(1 - SPRING_ZETA * SPRING_ZETA)
const SPRING_DECAY = SPRING_ZETA * SPRING_W
const SPRING_ZW_OVER_WD = SPRING_DECAY / SPRING_WD
const SPRING_W2_OVER_WD = (SPRING_W * SPRING_W) / SPRING_WD

// Low-frequency seismic rumble ceilings (radians & world units at trauma = 1).
const MAX_ROLL = 0.052
const MAX_PITCH = 0.036
const MAX_YAW = 0.024
const MAX_JOLT_Y = 0.45
const MAX_JOLT_V = 13.5
const IDLE_EPS = 1e-6

const KIND_WEIGHT = { strain: 0.16, yield: 0.36, impact: 0.82 }
const JOLT_WEIGHT = { strain: 0.08, yield: 0.35, impact: 1.0 }

// Deterministic, unit-bounded low-frequency seismic wave (~3.4-8.5 Hz).
function rumbleWave(p, a, b, c) {
  return 0.52 * Math.sin(21.7 * p + a) + 0.31 * Math.sin(35.3 * p + b) + 0.17 * Math.sin(53.1 * p + c)
}

export function collapseMassScale(mass) {
  if (!Number.isFinite(mass) || mass <= 0) return 0
  return clamp((mass / 2000) ** 0.38, 0, 1.45)
}

export function collapseImpulseStrength(impulse, listenerPos) {
  if (!impulse || !listenerPos) return 0
  const weight = KIND_WEIGHT[impulse.kind]
  if (!weight) return 0
  const { x, y, z, mass, speed = 0 } = impulse
  const { x: lx, y: ly, z: lz } = listenerPos
  if (!Number.isFinite(x + y + z + mass + speed + lx + ly + lz) || mass <= 0) return 0
  const massScale = collapseMassScale(mass)
  const distance = Math.hypot(x - lx, y - ly, z - lz)
  // Larger structural masses couple deeper into bedrock and carry farther.
  const refDist = 36 + 34 * clamp(massScale, 0, 1.45)
  const atten = 1 / (1 + (distance / refDist) ** 2.1)
  const speedScale = impulse.kind === 'impact'
    ? clamp(0.32 + 0.68 * Math.min(1.4, Math.max(0, speed) / 26), 0.32, 1.30)
    : impulse.kind === 'yield'
      ? 0.85 + 0.15 * clamp(Math.max(0, speed) / 12, 0, 1.2)
      : 1
  return clamp(weight * massScale * speedScale * atten, 0, 1)
}

export function createCollapseShake() {
  let drive = 0
  let trauma = 0
  let joltY = 0
  let joltV = 0
  let phase = 0
  const out = { trauma: 0, intensity: 0, pitch: 0, yaw: 0, roll: 0, joltY: 0, active: false }

  function clearOutput() {
    out.trauma = 0
    out.intensity = 0
    out.pitch = 0
    out.yaw = 0
    out.roll = 0
    out.joltY = 0
    out.active = false
    return out
  }

  function reset() {
    drive = 0
    trauma = 0
    joltY = 0
    joltV = 0
    phase = 0
    return clearOutput()
  }

  function addImpulse(impulse, listenerPos, reduced = false) {
    if (reduced) {
      reset()
      return 0
    }
    const add = collapseImpulseStrength(impulse, listenerPos)
    if (add <= 0) return 0
    // Soft saturation keeps concurrent multi-tier slams heavy without violent clipping.
    const headroom = Math.max(0, 1 - drive)
    const applied = add * (0.28 + 0.72 * headroom)
    drive = Math.min(1, drive + applied)
    const joltKick = add * (JOLT_WEIGHT[impulse.kind] ?? 0) * 12.5
    if (joltKick > 0) {
      const vRoom = Math.max(0, 1 - Math.abs(joltV) / MAX_JOLT_V)
      joltV = clamp(joltV - joltKick * (0.25 + 0.75 * vRoom), -MAX_JOLT_V, MAX_JOLT_V)
    }
    return applied
  }

  function ingest(impulses, listenerPos, reduced = false) {
    if (reduced) {
      reset()
      return 0
    }
    if (!impulses?.length) return 0
    let total = 0
    for (let i = 0; i < impulses.length; i++) {
      total += addImpulse(impulses[i], listenerPos, false)
    }
    return total
  }

  function step(dt, reduced = false) {
    if (reduced) return reset()
    const h = Number.isFinite(dt) && dt > 0 ? dt : 0
    if (h > 0 && (drive > 0 || trauma > 0 || joltY !== 0 || joltV !== 0)) {
      const ed = Math.exp(-DECAY * h)
      const er = Math.exp(-RISE * h)
      trauma = Math.min(1, trauma * er + drive * PULSE_GAIN * (ed - er))
      drive *= ed

      const env = Math.exp(-SPRING_DECAY * h)
      const c = Math.cos(SPRING_WD * h)
      const s = Math.sin(SPRING_WD * h)
      const nextY = env * (joltY * (c + SPRING_ZW_OVER_WD * s) + (joltV / SPRING_WD) * s)
      const nextV = env * (joltV * (c - SPRING_ZW_OVER_WD * s) - SPRING_W2_OVER_WD * joltY * s)
      joltY = nextY
      joltV = nextV
      phase += h

      if (drive < IDLE_EPS && trauma < IDLE_EPS && Math.abs(joltY) < IDLE_EPS && Math.abs(joltV) < IDLE_EPS * 10) {
        return reset()
      }
    }

    const intensity = trauma * trauma
    const clampedJolt = clamp(joltY, -MAX_JOLT_Y, MAX_JOLT_Y)
    const active = intensity > 1e-7 || Math.abs(clampedJolt) > 1e-5
    out.trauma = trauma
    out.intensity = intensity
    if (!active) {
      out.pitch = 0
      out.yaw = 0
      out.roll = 0
      out.joltY = 0
      out.active = false
      return out
    }
    out.roll = rumbleWave(phase, 0.0, -1.3, -2.7) * intensity * MAX_ROLL
    out.pitch = rumbleWave(phase, 1.1, 3.8, 0.2) * intensity * MAX_PITCH
    out.yaw = rumbleWave(phase, 2.9, 0.4, 3.1) * intensity * MAX_YAW
    out.joltY = clampedJolt
    out.active = true
    return out
  }

  return {
    addImpulse,
    ingest,
    step,
    reset,
    get state() { return out }
  }
}
