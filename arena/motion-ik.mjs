// Pillar 3 Motion, IK & Contact Module (zero per-frame heap allocations, zero DOM deps).
// Provides:
//   1. O(1) Quintic Polynomial Inertialization (C2 continuous, 90-140ms)
//   2. Analytical 2-Bone IK (foot grounding & upper-body aim/recoil) + R1-R6 Joint Clamp
//   3. Semi-implicit Euler Spring Secondary Motion (30-240Hz stable)
//   4. Asymmetric 3-5f (50-83ms) Local Animation Hit-Stop (camera/net clock unaffected)
//   5. High-Speed Building Facade Wall-Skid (<28 deg grazing contact & spark trigger)
import * as T from 'three'

export const DEG2RAD = Math.PI / 180
export const RAD2DEG = 180 / Math.PI

export const INERTIA_MIN_SEC = 0.09
export const INERTIA_MAX_SEC = 0.14
export const INERTIA_DEFAULT_SEC = 0.115

export const HITSTOP_3F_SEC = 3 / 60  // 50.0 ms
export const HITSTOP_4F_SEC = 4 / 60  // 66.7 ms
export const HITSTOP_5F_SEC = 5 / 60  // 83.3 ms

export const WALL_SKID_MAX_ANGLE_DEG = 28
export const WALL_SKID_SIN_MAX_ANGLE = Math.sin(WALL_SKID_MAX_ANGLE_DEG * DEG2RAD)
export const WALL_SKID_MIN_SPEED = 14

// Canonical R1-R6 anatomical joint constraints (radians).
export const R1_R6_LIMITS = Object.freeze({
  R1_SPINE_PITCH: 35 * DEG2RAD,
  R1_SPINE_ROLL: 28 * DEG2RAD,
  R1_SPINE_YAW: 55 * DEG2RAD,
  R2_HEAD_PITCH: 42 * DEG2RAD,
  R2_HEAD_YAW: 65 * DEG2RAD,
  R2_HEAD_ROLL: 25 * DEG2RAD,
  R3_SHOULDER_CONE: 120 * DEG2RAD,
  R3_HIP_CONE: 95 * DEG2RAD,
  R3_TWIST: 45 * DEG2RAD,
  R4_KNEE_MIN: 0,
  R4_KNEE_MAX: 145 * DEG2RAD,
  R5_ELBOW_MIN: 0,
  R5_ELBOW_MAX: 145 * DEG2RAD,
  R6_DISTAL_CONE: 45 * DEG2RAD,
})

// Module-level scratch math objects (zero hot-loop allocations).
const _qTmp = new T.Quaternion()
const _qDelta = new T.Quaternion()
const _qSwing = new T.Quaternion()
const _qTwist = new T.Quaternion()
const _eTmp = new T.Euler(0, 0, 0, 'XYZ')
const _vA = new T.Vector3()
const _vB = new T.Vector3()
const _vC = new T.Vector3()

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const finiteOr = (v, fb = 0) => (Number.isFinite(v) ? v : fb)

/**
 * Guarantee a finite, unit-length quaternion (never NaN/Inf/zero-norm).
 */
export function sanitizeQuaternion(q) {
  if (!q) return false
  let x = q.x
  let y = q.y
  let z = q.z
  let w = q.w
  const lenSq = x * x + y * y + z * z + w * w
  if (!Number.isFinite(lenSq) || lenSq < 1e-10) {
    q.set(0, 0, 0, 1)
    return false
  }
  const inv = 1 / Math.sqrt(lenSq)
  q.set(x * inv, y * inv, z * inv, w * inv)
  return true
}

/**
 * Single-axis hinge clamp (R4 knee / R5 elbow: strictly 0..145 deg, zero lateral/twist).
 * Uses X axis as canonical flexion hinge (positive or signed matching rig convention).
 */
export function clampHingeAngle(angleRad, minRad = 0, maxRad = R1_R6_LIMITS.R4_KNEE_MAX) {
  if (!Number.isFinite(angleRad)) return 0
  return clamp(angleRad, minRad, maxRad)
}

/**
 * Extract signed flexion angle around local X axis and kill parasitic Y/Z bend.
 */
export function clampHingeQuaternion(q, minRad = 0, maxRad = R1_R6_LIMITS.R4_KNEE_MAX) {
  sanitizeQuaternion(q)
  const sinHalf = q.x
  const cosHalf = q.w >= 0 ? q.w : -q.w
  const s = q.w >= 0 ? 1 : -1
  let angle = 2 * Math.atan2(sinHalf * s, cosHalf)
  if (angle > Math.PI) angle -= Math.PI * 2
  if (angle < -Math.PI) angle += Math.PI * 2
  const clamped = clamp(finiteOr(angle, 0), minRad, maxRad)
  const half = clamped * 0.5
  q.set(Math.sin(half), 0, 0, Math.cos(half))
  return clamped
}

/**
 * Swing-twist ball-cone clamp around canonical +Y/+Z bone axis (zero NaN).
 */
export function clampConeQuaternion(q, maxSwingRad, maxTwistRad = R1_R6_LIMITS.R3_TWIST) {
  sanitizeQuaternion(q)
  const halfAngle = Math.acos(clamp(Math.abs(q.w), 0, 1))
  const angle = 2 * halfAngle
  if (angle <= 1e-6) return 0
  // Clamp twist around local Y, then swing around remaining XZ plane.
  const twistSq = q.y * q.y + q.w * q.w
  let twistAngle = 0
  if (twistSq > 1e-10) {
    const inv = 1 / Math.sqrt(twistSq)
    _qTwist.set(0, q.y * inv, 0, q.w * inv)
    if (_qTwist.w < 0) _qTwist.set(0, -_qTwist.y, 0, -_qTwist.w)
    twistAngle = 2 * Math.atan2(_qTwist.y, _qTwist.w)
    const clampedTwist = clamp(twistAngle, -maxTwistRad, maxTwistRad)
    const th = clampedTwist * 0.5
    _qTwist.set(0, Math.sin(th), 0, Math.cos(th))
    _qSwing.copy(q).multiply(_qTmp.copy(_qTwist).invert())
  } else {
    _qTwist.set(0, 0, 0, 1)
    _qSwing.copy(q)
  }
  sanitizeQuaternion(_qSwing)
  if (_qSwing.w < 0) _qSwing.set(-_qSwing.x, -_qSwing.y, -_qSwing.z, -_qSwing.w)
  const swingAngle = 2 * Math.acos(clamp(_qSwing.w, -1, 1))
  if (swingAngle > maxSwingRad && swingAngle > 1e-6) {
    const ratio = maxSwingRad / swingAngle
    const halfNew = maxSwingRad * 0.5
    const s = Math.sin(halfNew) / Math.sin(swingAngle * 0.5)
    _qSwing.set(_qSwing.x * s, _qSwing.y * s, _qSwing.z * s, Math.cos(halfNew))
    q.copy(_qSwing).multiply(_qTwist)
    sanitizeQuaternion(q)
    return ratio * swingAngle
  }
  q.copy(_qSwing).multiply(_qTwist)
  sanitizeQuaternion(q)
  return swingAngle
}

/**
 * Clamp a bone Euler (XYZ) to symmetric pitch/yaw/roll limits without NaN.
 */
export function clampEulerQuaternion(q, maxPitch, maxYaw, maxRoll) {
  sanitizeQuaternion(q)
  _eTmp.setFromQuaternion(q, 'XYZ')
  _eTmp.x = clamp(finiteOr(_eTmp.x), -maxPitch, maxPitch)
  _eTmp.y = clamp(finiteOr(_eTmp.y), -maxYaw, maxYaw)
  _eTmp.z = clamp(finiteOr(_eTmp.z), -maxRoll, maxRoll)
  q.setFromEuler(_eTmp)
  sanitizeQuaternion(q)
}

/**
 * 1. O(1) Quintic Polynomial Inertialization (C2 continuous: x, v, a -> 0 at t1).
 *    Pre-allocated Float32Array state for up to `maxChannels` scalar/3D bone offsets.
 */
export function createQuinticInertializer(maxChannels = 64) {
  const cap = Math.max(1, maxChannels | 0)
  const x0 = new Float32Array(cap)
  const v0 = new Float32Array(cap)
  const a0 = new Float32Array(cap)
  const coefA = new Float32Array(cap)
  const coefB = new Float32Array(cap)
  const coefC = new Float32Array(cap)
  const dur = new Float32Array(cap)
  const elapsed = new Float32Array(cap)
  const val = new Float32Array(cap)
  const vel = new Float32Array(cap)
  const acc = new Float32Array(cap)
  const active = new Uint8Array(cap)
  let anyActive = false

  function trigger(ch, initX, initV = 0, initA = 0, durationSec = INERTIA_DEFAULT_SEC) {
    if (ch < 0 || ch >= cap) return
    const t1 = clamp(finiteOr(durationSec, INERTIA_DEFAULT_SEC), INERTIA_MIN_SEC, INERTIA_MAX_SEC)
    const cx = clamp(finiteOr(initX, 0), -1.8, 1.8)
    const cv = clamp(finiteOr(initV, 0), -18, 18)
    const ca = clamp(finiteOr(initA, 0), -120, 120)
    if (Math.abs(cx) < 1e-5 && Math.abs(cv) < 1e-4 && Math.abs(ca) < 1e-3) {
      active[ch] = 0
      val[ch] = 0
      vel[ch] = 0
      acc[ch] = 0
      return
    }
    const t2 = t1 * t1
    const t3 = t2 * t1
    const t4 = t3 * t1
    const t5 = t4 * t1
    x0[ch] = cx
    v0[ch] = cv
    a0[ch] = ca
    coefA[ch] = -(ca * t2 + 6 * cv * t1 + 12 * cx) / (2 * t5)
    coefB[ch] = (3 * ca * t2 + 16 * cv * t1 + 30 * cx) / (2 * t4)
    coefC[ch] = -(3 * ca * t2 + 12 * cv * t1 + 20 * cx) / (2 * t3)
    dur[ch] = t1
    elapsed[ch] = 0
    val[ch] = cx
    vel[ch] = cv
    acc[ch] = ca
    active[ch] = 1
    anyActive = true
  }

  function step(dt) {
    if (!anyActive) return false
    const safeDt = clamp(finiteOr(dt, 0), 0, 0.1)
    let still = false
    for (let i = 0; i < cap; i++) {
      if (active[i] === 0) continue
      const t = elapsed[i] + safeDt
      const t1 = dur[i]
      if (t >= t1) {
        active[i] = 0
        elapsed[i] = t1
        val[i] = 0
        vel[i] = 0
        acc[i] = 0
        continue
      }
      elapsed[i] = t
      const A = coefA[i]
      const B = coefB[i]
      const C = coefC[i]
      const halfA0 = 0.5 * a0[i]
      const V0 = v0[i]
      const X0 = x0[i]
      val[i] = ((((A * t + B) * t + C) * t + halfA0) * t + V0) * t + X0
      vel[i] = (((5 * A * t + 4 * B) * t + 3 * C) * t + a0[i]) * t + V0
      acc[i] = ((20 * A * t + 12 * B) * t + 6 * C) * t + a0[i]
      still = true
    }
    anyActive = still
    return still
  }

  function triggerFromQuatDelta(chBase, prevQ, targetQ, durationSec = INERTIA_DEFAULT_SEC) {
    if (!prevQ || !targetQ || chBase < 0 || chBase + 2 >= cap) return
    _qDelta.copy(targetQ).invert().multiply(prevQ)
    sanitizeQuaternion(_qDelta)
    if (_qDelta.w < 0) _qDelta.set(-_qDelta.x, -_qDelta.y, -_qDelta.z, -_qDelta.w)
    const sinHalf = Math.hypot(_qDelta.x, _qDelta.y, _qDelta.z)
    if (sinHalf < 1e-5) return
    const angle = 2 * Math.atan2(sinHalf, clamp(_qDelta.w, -1, 1))
    const scale = angle / sinHalf
    const rx = _qDelta.x * scale
    const ry = _qDelta.y * scale
    const rz = _qDelta.z * scale
    trigger(chBase, rx, vel[chBase], acc[chBase], durationSec)
    trigger(chBase + 1, ry, vel[chBase + 1], acc[chBase + 1], durationSec)
    trigger(chBase + 2, rz, vel[chBase + 2], acc[chBase + 2], durationSec)
  }

  function applyToQuat(chBase, targetQ) {
    if (!anyActive || !targetQ || chBase < 0 || chBase + 2 >= cap) return false
    if (active[chBase] === 0 && active[chBase + 1] === 0 && active[chBase + 2] === 0) return false
    const rx = val[chBase]
    const ry = val[chBase + 1]
    const rz = val[chBase + 2]
    const angle = Math.hypot(rx, ry, rz)
    if (angle < 1e-5) return false
    const half = angle * 0.5
    const s = Math.sin(half) / angle
    _qTmp.set(rx * s, ry * s, rz * s, Math.cos(half))
    targetQ.multiply(_qTmp)
    sanitizeQuaternion(targetQ)
    return true
  }

  function reset() {
    x0.fill(0)
    v0.fill(0)
    a0.fill(0)
    coefA.fill(0)
    coefB.fill(0)
    coefC.fill(0)
    dur.fill(0)
    elapsed.fill(0)
    val.fill(0)
    vel.fill(0)
    acc.fill(0)
    active.fill(0)
    anyActive = false
  }

  return {
    cap,
    trigger,
    triggerFromQuatDelta,
    applyToQuat,
    step,
    reset,
    get anyActive() { return anyActive },
    value: ch => (ch >= 0 && ch < cap ? val[ch] : 0),
    velocity: ch => (ch >= 0 && ch < cap ? vel[ch] : 0),
    acceleration: ch => (ch >= 0 && ch < cap ? acc[ch] : 0),
    isActive: ch => (ch >= 0 && ch < cap ? active[ch] !== 0 : false),
  }
}

/**
 * 2. Analytical 2-Bone IK Solver (Law of Cosines, R4/R5 clamped 0..145 deg, zero alloc).
 *    Used for both foot grounding on rooftop slopes and upper-body aim/recoil IK.
 */
export function solveTwoBoneIK(
  rootX, rootY, rootZ,
  targetX, targetY, targetZ,
  len1, len2,
  poleX = 0, poleY = 0, poleZ = 1,
  minHingeRad = 0,
  maxHingeRad = R1_R6_LIMITS.R4_KNEE_MAX,
  out = null
) {
  const l1 = Math.max(1e-3, finiteOr(len1, 0.8))
  const l2 = Math.max(1e-3, finiteOr(len2, 0.8))
  const dx = finiteOr(targetX) - finiteOr(rootX)
  const dy = finiteOr(targetY) - finiteOr(rootY)
  const dz = finiteOr(targetZ) - finiteOr(rootZ)
  const rawDist = Math.hypot(dx, dy, dz)
  const minDist = Math.max(0.05, Math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(Math.PI - maxHingeRad)))
  const maxDist = Math.min(l1 + l2 - 1e-4, Math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(Math.PI - minHingeRad)))
  const d = clamp(rawDist, Math.min(minDist, maxDist), Math.max(minDist, maxDist))

  const cosRoot = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
  const cosHinge = clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1)
  // Flexion angle: 0 = fully straight, pi = folded back; strictly clamped to [minHingeRad, maxHingeRad].
  const hingeAngle = clamp(Math.PI - Math.acos(cosHinge), minHingeRad, maxHingeRad)
  const rootAngle = clamp(Math.acos(cosRoot), 0, R1_R6_LIMITS.R3_HIP_CONE)

  const dir = _vA.set(dx, dy, dz)
  if (rawDist > 1e-5) dir.multiplyScalar(1 / rawDist)
  else dir.set(0, -1, 0)
  // Orthogonalize pole hint against root->target axis.
  _vB.set(finiteOr(poleX, 0), finiteOr(poleY, 0), finiteOr(poleZ, 1))
  const dot = _vB.dot(dir)
  _vB.addScaledVector(dir, -dot)
  const pLen = _vB.length()
  if (pLen > 1e-5) _vB.multiplyScalar(1 / pLen)
  else _vB.set(0, 0, 1)

  const midDist = l1 * Math.cos(rootAngle)
  const midOff = l1 * Math.sin(rootAngle)
  _vC.set(rootX, rootY, rootZ)
    .addScaledVector(dir, midDist)
    .addScaledVector(_vB, midOff)

  const res = out || { hingeAngle: 0, rootAngle: 0, midX: 0, midY: 0, midZ: 0, clamped: false }
  res.hingeAngle = hingeAngle
  res.rootAngle = rootAngle
  res.midX = _vC.x
  res.midY = _vC.y
  res.midZ = _vC.z
  res.clamped = rawDist > maxDist + 1e-4 || rawDist < minDist - 1e-4
  return res
}

/**
 * Clamp all present anatomical joints on a rig to canonical R1-R6 limits.
 * Guarantees 0 backward-bent knees/elbows and 0 NaN quaternions across all cartridges.
 */
export function clampRigJointsR1R6(byName, stats = null) {
  if (!byName) return 0
  let clamped = 0

  const spine = byName.Torso || byName['ZGMF-X20A']
  if (spine?.quaternion) {
    clampEulerQuaternion(spine.quaternion, R1_R6_LIMITS.R1_SPINE_PITCH, R1_R6_LIMITS.R1_SPINE_YAW, R1_R6_LIMITS.R1_SPINE_ROLL)
    clamped++
  }
  const head = byName.Head || byName.Helmet
  if (head?.quaternion) {
    clampEulerQuaternion(head.quaternion, R1_R6_LIMITS.R2_HEAD_PITCH, R1_R6_LIMITS.R2_HEAD_YAW, R1_R6_LIMITS.R2_HEAD_ROLL)
    clamped++
  }

  const checkCone = (names, coneRad) => {
    for (let i = 0; i < names.length; i++) {
      const node = byName[names[i]]
      if (node?.quaternion) {
        clampConeQuaternion(node.quaternion, coneRad, R1_R6_LIMITS.R3_TWIST)
        clamped++
      }
    }
  }
  checkCone(['Upper arm.L', 'Upper arm.R', 'ArmL', 'ArmR', 'Arm.L', 'Arm.R', 'UpperArmL', 'UpperArmR'], R1_R6_LIMITS.R3_SHOULDER_CONE)
  checkCone(['Thigh.L', 'Thigh.R', 'HipL', 'HipR', 'Hip.L', 'Hip.R', 'ThighL', 'ThighR'], R1_R6_LIMITS.R3_HIP_CONE)
  checkCone(['Ankle.L', 'Ankle.R', 'FootL', 'FootR', 'Foot.L', 'Foot.R', 'AnkleL', 'AnkleR', 'Wrist.L', 'Wrist.R', 'HandL', 'HandR', 'Hand.L', 'Hand.R', 'WristL', 'WristR'], R1_R6_LIMITS.R6_DISTAL_CONE)

  const checkHinge = (names, minRad, maxRad) => {
    for (let i = 0; i < names.length; i++) {
      const node = byName[names[i]]
      if (node?.quaternion) {
        clampHingeQuaternion(node.quaternion, minRad, maxRad)
        clamped++
      }
    }
  }
  checkHinge(['Knee.L', 'Knee.R', 'KneeL', 'KneeR'], R1_R6_LIMITS.R4_KNEE_MIN, R1_R6_LIMITS.R4_KNEE_MAX)
  checkHinge(['Elbow.L', 'Elbow.R', 'ElbowL', 'ElbowR'], R1_R6_LIMITS.R5_ELBOW_MIN, R1_R6_LIMITS.R5_ELBOW_MAX)

  if (stats) stats.clamped = clamped
  return clamped
}

/**
 * 3. Allocation-free Semi-Implicit Euler Spring-Damper Pool (stable across 30-240 Hz).
 *    Drives wing binders, side skirts, and rear flaps from boost accel & yaw turns.
 */
export function createSecondarySpringPool(count = 16, stiffness = 92, damping = 14) {
  const n = Math.max(1, count | 0)
  const posX = new Float32Array(n)
  const posZ = new Float32Array(n)
  const velX = new Float32Array(n)
  const velZ = new Float32Array(n)
  const stiff = Math.max(1, finiteOr(stiffness, 92))
  const damp = Math.max(1, finiteOr(damping, 14))
  const MAX_SUBSTEP = 1 / 120
  const MAX_ANGLE = 0.62 // ~35.5 deg physical limit

  function step(dt, accelForward = 0, accelLateral = 0, yawRate = 0) {
    const rawDt = clamp(finiteOr(dt, 1 / 60), 0, 0.1)
    if (rawDt <= 0) return
    const steps = Math.max(1, Math.ceil(rawDt / MAX_SUBSTEP))
    const h = rawDt / steps
    const txBase = clamp(-finiteOr(accelForward) * 0.014, -MAX_ANGLE, MAX_ANGLE)
    const tzBase = clamp(-finiteOr(accelLateral) * 0.012 + finiteOr(yawRate) * 0.09, -MAX_ANGLE, MAX_ANGLE)
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < n; i++) {
        const side = (i & 1) === 0 ? 1 : -1
        const tx = txBase
        const tz = tzBase * side
        // Semi-implicit (symplectic) Euler: update velocity FIRST, then position.
        const ax = stiff * (tx - posX[i]) - damp * velX[i]
        const az = stiff * (tz - posZ[i]) - damp * velZ[i]
        velX[i] = clamp(velX[i] + ax * h, -16, 16)
        velZ[i] = clamp(velZ[i] + az * h, -16, 16)
        posX[i] = clamp(posX[i] + velX[i] * h, -MAX_ANGLE, MAX_ANGLE)
        posZ[i] = clamp(posZ[i] + velZ[i] * h, -MAX_ANGLE, MAX_ANGLE)
      }
    }
  }

  function reset() {
    posX.fill(0)
    posZ.fill(0)
    velX.fill(0)
    velZ.fill(0)
  }

  return {
    count: n,
    step,
    reset,
    pitch: i => (i >= 0 && i < n ? posX[i] : 0),
    roll: i => (i >= 0 && i < n ? posZ[i] : 0),
  }
}

/**
 * 4. Asymmetric 3-5f (50-83ms) Local Animation Hit-Stop Controller.
 *    Pauses rig animation dt while keeping cameraDt & netDt ticking at full rate.
 */
export function createHitStopController() {
  let remaining = 0
  let lastDuration = 0
  let reason = ''
  const out = { animDt: 0, cameraDt: 0, netDt: 0, frozen: false, remaining: 0, reason: '' }

  function trigger(frames = 4, label = 'impact') {
    const f = clamp(Math.round(finiteOr(frames, 4)), 3, 5)
    const dur = f / 60
    if (dur >= remaining) {
      remaining = dur
      lastDuration = dur
      reason = label
    }
    return dur
  }

  function advance(rawDt) {
    const dt = Math.max(0, Math.min(0.1, finiteOr(rawDt, 1 / 60)))
    out.cameraDt = dt
    out.netDt = dt
    if (remaining > 1e-6) {
      remaining = Math.max(0, remaining - dt)
      out.animDt = 0
      out.frozen = true
      out.remaining = remaining
      out.reason = reason
    } else {
      remaining = 0
      out.animDt = dt
      out.frozen = false
      out.remaining = 0
      out.reason = ''
    }
    return out
  }

  function reset() {
    remaining = 0
    lastDuration = 0
    reason = ''
  }

  return {
    trigger,
    advance,
    reset,
    get active() { return remaining > 1e-6 },
    get remaining() { return remaining },
    get lastDuration() { return lastDuration },
  }
}

/**
 * 5. High-Speed Building Facade Wall-Skid Detector (<28 deg grazing contact).
 *    Returns true when scraping a skyscraper facade, writing deflected tangential
 *    velocity, contact point, surface normal, spark intensity, and scrape cue into `out`.
 */
export function detectWallSkid(
  px, py, pz,
  vx, vy, vz,
  radius,
  boxes,
  out = null,
  minSpeed = WALL_SKID_MIN_SPEED
) {
  const res = out || {
    hit: false,
    nx: 0, ny: 0, nz: 0,
    cx: 0, cy: 0, cz: 0,
    dvx: 0, dvy: 0, dvz: 0,
    pushX: 0, pushZ: 0,
    angleDeg: 90,
    intensity: 0,
    scrapeCue: false,
  }
  res.hit = false
  res.scrapeCue = false
  res.intensity = 0
  res.angleDeg = 90
  res.pushX = 0
  res.pushZ = 0

  if (!Array.isArray(boxes) || boxes.length === 0) return false
  const spd = Math.hypot(vx, vz)
  if (!(spd >= minSpeed)) return false
  const invSpd = 1 / spd
  const dirX = vx * invSpd
  const dirZ = vz * invSpd
  const pad = Math.max(0.4, finiteOr(radius, 0.92)) + 0.35

  let bestPen = -Infinity
  let hitNx = 0, hitNz = 0, hitCx = px, hitCz = pz

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue
    const lo = Number.isFinite(b.base) ? b.base : (b.kind ? 0 : -1)
    const hi = Number.isFinite(b.h) ? b.h : 0
    if (py + 2.8 < lo || py + 0.2 > hi) continue
    const hw = (b.w ?? 0) * 0.5
    const hd = (b.d ?? 0) * 0.5
    if (hw <= 0.1 || hd <= 0.1) continue

    const u = Number.isFinite(b.u) ? b.u : 1
    const v = Number.isFinite(b.v) ? b.v : 0
    const dx = (px - b.x) * u + (pz - b.z) * v
    const dz = (pz - b.z) * u - (px - b.x) * v
    const penX = hw + pad - Math.abs(dx)
    const penZ = hd + pad - Math.abs(dz)
    if (penX < 0 || penZ < 0) continue

    // Nearest vertical facade face normal in world space.
    let nx, nz, pen, lcx, lcz
    if (penX <= penZ) {
      const s = dx >= 0 ? 1 : -1
      nx = s * u
      nz = s * v
      pen = penX
      lcx = s * hw
      lcz = clamp(dz, -hd, hd)
    } else {
      const s = dz >= 0 ? 1 : -1
      nx = -s * v
      nz = s * u
      pen = penZ
      lcx = clamp(dx, -hw, hw)
      lcz = s * hd
    }

    // Must be approaching or sliding along facade (grazing angle < 28 deg).
    const vn = dirX * nx + dirZ * nz
    if (vn > 0.05) continue
    const sinAngle = Math.abs(vn)
    if (sinAngle >= WALL_SKID_SIN_MAX_ANGLE) continue

    if (pen > bestPen) {
      bestPen = pen
      hitNx = nx
      hitNz = nz
      hitCx = b.x + lcx * u - lcz * v
      hitCz = b.z + lcx * v + lcz * u
    }
  }

  if (bestPen === -Infinity) return false
  const vnDot = vx * hitNx + vz * hitNz
  const angleDeg = Math.asin(clamp(Math.abs(vnDot) * invSpd, 0, 1)) * RAD2DEG
  // Tangential deflection with light scrape drag (preserve 92-97% forward speed).
  const drag = 0.97 - 0.05 * clamp(angleDeg / WALL_SKID_MAX_ANGLE_DEG, 0, 1)
  res.hit = true
  res.nx = hitNx
  res.ny = 0
  res.nz = hitNz
  res.cx = hitCx
  res.cy = py + 1.5
  res.cz = hitCz
  res.dvx = (vx - vnDot * hitNx) * drag
  res.dvy = vy * 0.96
  res.dvz = (vz - vnDot * hitNz) * drag
  res.pushX = hitNx * Math.max(0.01, bestPen)
  res.pushZ = hitNz * Math.max(0.01, bestPen)
  res.angleDeg = angleDeg
  res.intensity = clamp((spd - minSpeed) / 28, 0.2, 1) * (1 - angleDeg / (WALL_SKID_MAX_ANGLE_DEG * 1.2))
  res.scrapeCue = true
  return true
}
