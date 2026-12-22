import * as T from 'three'
import { resolveRigJoints, resolveRigSkirts } from './unit-rig-adapter.mjs'

const { clamp, smoothstep, lerp } = T.MathUtils

const DISABLED_SCALE = 0.0001
const FADE_IN_SEC = 0.22
const FADE_OUT_SEC = 0.38
const SIDES = ['L', 'R']

export const EMOTE_CATALOG = Object.freeze([
  Object.freeze({
    id: 'hello',
    label: 'Hello',
    zhLabel: '打招呼',
    kind: 'comm',
    durationSec: 2.8,
    icon: '👋',
    tone: 'cyan'
  }),
  Object.freeze({
    id: 'salute',
    label: 'Salute',
    zhLabel: '敬禮動作',
    kind: 'showcase',
    durationSec: 3.8,
    icon: '✨',
    tone: 'gold'
  }),
  Object.freeze({
    id: 'thanks',
    label: 'Thanks',
    zhLabel: '多謝',
    kind: 'comm',
    durationSec: 2.8,
    icon: '🙏',
    tone: 'cyan'
  }),
  Object.freeze({
    id: 'understood',
    label: 'Understood',
    zhLabel: '收到',
    kind: 'comm',
    durationSec: 2.8,
    icon: '🫡',
    tone: 'cyan'
  }),
  Object.freeze({
    id: 'group',
    label: 'Group Up',
    zhLabel: '集合',
    kind: 'comm',
    durationSec: 2.8,
    icon: '🤝',
    tone: 'cyan'
  }),
  Object.freeze({
    id: 'heal',
    label: 'Need Healing',
    zhLabel: '需要治療',
    kind: 'comm',
    durationSec: 2.8,
    icon: '💚',
    tone: 'emerald'
  }),
  Object.freeze({
    id: 'ult',
    label: 'Ultimate',
    zhLabel: '大絕進度',
    kind: 'comm',
    durationSec: 2.8,
    icon: '⚡',
    tone: 'gold'
  }),
  Object.freeze({
    id: 'gg',
    label: 'Good Game',
    zhLabel: '打得好',
    kind: 'showcase',
    durationSec: 3.8,
    icon: '🔥',
    tone: 'gold'
  })
])

export const EMOTE_BY_ID = Object.freeze(
  Object.fromEntries(EMOTE_CATALOG.map(entry => [entry.id, entry]))
)

export const EMOTE_IDS = Object.freeze(EMOTE_CATALOG.map(entry => entry.id))

export const EMOTE_BONE_GROUPS = Object.freeze({
  core: Object.freeze(['ZGMF-X20A', 'Helmet', 'Pelvis']),
  arms: Object.freeze([
    'Shoulder.L', 'Upper arm.L', 'Elbow.L', 'Wrist.L',
    'Shoulder.R', 'Upper arm.R', 'Elbow.R', 'Wrist.R'
  ]),
  legs: Object.freeze([
    'Thigh.L', 'Knee.L', 'Ankle.L', 'Skirt.L', 'Rear flap.L',
    'Thigh.R', 'Knee.R', 'Ankle.R', 'Skirt.R', 'Rear flap.R'
  ]),
  wings: Object.freeze([
    'Dorsal.L', 'Leaf0.L', 'Leaf1.L', 'Crest0.L', 'Crest1.L', 'Fan0.L', 'Fan1.L', 'Fan2.L', 'Fan3.L',
    'Dorsal.R', 'Leaf0.R', 'Leaf1.R', 'Crest0.R', 'Crest1.R', 'Fan0.R', 'Fan1.R', 'Fan2.R', 'Fan3.R'
  ]),
  props: Object.freeze(['Set.L', 'Petal.L', 'Bloom.L', 'Set.R', 'Petal.R', 'Bloom.R'])
})

export function isShowcaseEmote(id) {
  return typeof id === 'string' && Object.hasOwn(EMOTE_BY_ID, id) && EMOTE_BY_ID[id].kind === 'showcase'
}

export function emoteDuration(id) {
  if (typeof id === 'string' && Object.hasOwn(EMOTE_BY_ID, id)) return EMOTE_BY_ID[id].durationSec
  return 2.8
}

export function emoteDurationMs(id) {
  return Math.round(emoteDuration(id) * 1000)
}

export function emoteWeightCurve(elapsed, durationOrId = 2.8) {
  const duration = typeof durationOrId === 'string' ? emoteDuration(durationOrId) : durationOrId
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0) return 0
  if (elapsed < 0 || elapsed >= duration) return 0
  const fadeInEnd = Math.min(FADE_IN_SEC, duration * 0.25)
  const fadeOutStart = Math.max(fadeInEnd, duration - Math.min(FADE_OUT_SEC, duration * 0.3))
  const fadeIn = smoothstep(elapsed, 0, fadeInEnd)
  const fadeOut = 1 - smoothstep(elapsed, fadeOutStart, duration)
  return clamp(fadeIn * fadeOut, 0, 1)
}

// Reusable scratch math objects (zero per-frame GC allocation).
const _down = new T.Vector3(0, -1, 0)
const _armX = new T.Vector3()
const _armY = new T.Vector3()
const _armZ = new T.Vector3()
const _armM = new T.Matrix4()
const _qUpper = new T.Quaternion()
const _qForearm = new T.Quaternion()
const _qElbow = new T.Quaternion()
const _qWrist = new T.Quaternion()
const _qFlex = new T.Quaternion()
const _qTmp = new T.Quaternion()
const _eul = new T.Euler(0, 0, 0, 'YXZ')
const _eulXYZ = new T.Euler(0, 0, 0, 'XYZ')

/**
 * Build a right-handed orthonormal rotation in ZGMF-X20A body space where
 * local -Y aligns with `along` (parent->child bone axis) and local +Z aligns
 * with `norm` (outer/dorsal face normal, i.e. MX2200 beam shield emitter face).
 */
function armBasis(alongX, alongY, alongZ, normX, normY, normZ, out) {
  _armY.set(-alongX, -alongY, -alongZ)
  if (_armY.lengthSq() < 1e-8) _armY.set(0, 1, 0)
  else _armY.normalize()
  _armZ.set(normX, normY, normZ)
  if (_armZ.lengthSq() < 1e-8) _armZ.set(0, 0, 1)
  else _armZ.normalize()
  _armZ.addScaledVector(_armY, -_armZ.dot(_armY))
  if (_armZ.lengthSq() < 1e-6) {
    if (Math.abs(_armY.z) < 0.9) _armZ.set(0, 0, 1)
    else _armZ.set(1, 0, 0)
    _armZ.addScaledVector(_armY, -_armZ.dot(_armY))
  }
  _armZ.normalize()
  _armX.crossVectors(_armY, _armZ).normalize()
  _armZ.crossVectors(_armX, _armY).normalize()
  _armM.makeBasis(_armX, _armY, _armZ)
  return out.setFromRotationMatrix(_armM)
}

function slerpEuler(bone, rx, ry, rz, w, order = 'YXZ') {
  if (!bone || w <= 0.0001) return
  if (order === 'XYZ') _qTmp.setFromEuler(_eulXYZ.set(rx, ry, rz, 'XYZ'))
  else _qTmp.setFromEuler(_eul.set(rx, ry, rz, order))
  bone.quaternion.slerp(_qTmp, w)
}

function setFingers(nodes, side, curl, w, splay = 0) {
  if (w <= 0.0001) return
  const sign = side === 'L' ? 1 : -1
  const c = clamp(curl, 0, 1)
  const r1 = lerp(-0.06, -1.08, c)
  const r2 = lerp(-0.05, -1.05, c)
  const r3 = lerp(-0.04, -0.88, c)
  for (let f = 1; f <= 4; f++) {
    const f1 = nodes[`Finger ${f}.1.${side}`]
    const f2 = nodes[`Finger ${f}.2.${side}`]
    const f3 = nodes[`Finger ${f}.3.${side}`]
    const spreadZ = splay * sign * (2.5 - f) * 0.065
    if (f1) slerpEuler(f1, r1, 0, spreadZ, w, 'XYZ')
    if (f2) slerpEuler(f2, r2, 0, 0, w, 'XYZ')
    if (f3) slerpEuler(f3, r3, 0, 0, w, 'XYZ')
  }
  const t1 = nodes[`Finger 5.1.${side}`]
  const t2 = nodes[`Finger 5.2.${side}`]
  const t3 = nodes[`Finger 5.3.${side}`]
  if (t1) slerpEuler(t1, lerp(-0.24, -1.02, c), -sign * lerp(0.22, 0.38, c), sign * lerp(0.32, 0.62, c), w, 'XYZ')
  if (t2) slerpEuler(t2, lerp(0.02, 0.11, c), -sign * lerp(0.10, 0.27, c), sign * lerp(0.18, 0.56, c), w, 'XYZ')
  if (t3) slerpEuler(t3, lerp(-0.08, -0.34, c), -sign * lerp(0.05, 0.16, c), sign * lerp(0.14, 0.58, c), w, 'XYZ')
}

function setArm(nodes, side, spec, w, joints = resolveRigJoints(nodes)) {
  if (w <= 0.0001) return
  const sign = side === 'L' ? 1 : -1
  const shoulder = side === 'L' ? joints.shoulderL : joints.shoulderR
  const upper = side === 'L' ? joints.armL : joints.armR
  const elbow = side === 'L' ? joints.elbowL : joints.elbowR
  const wrist = side === 'L' ? joints.handL : joints.handR

  if (shoulder && spec.shoulder) {
    slerpEuler(shoulder, spec.shoulder[0], spec.shoulder[1], spec.shoulder[2], w, 'YXZ')
  }
  if (upper) {
    armBasis(spec.u[0], spec.u[1], spec.u[2], spec.uOut[0], spec.uOut[1], spec.uOut[2], _qUpper)
    upper.quaternion.slerp(_qUpper, w)
  }
  if (elbow && upper) {
    armBasis(spec.f[0], spec.f[1], spec.f[2], spec.fOut[0], spec.fOut[1], spec.fOut[2], _qForearm)
    _qElbow.copy(_qUpper).invert().multiply(_qForearm)
    elbow.quaternion.slerp(_qElbow, w)
  }
  if (wrist) {
    _qWrist.setFromAxisAngle(_down, -Math.PI * sign)
    if (spec.wrist) {
      _qFlex.setFromEuler(_eul.set(spec.wrist[0] || 0, spec.wrist[1] || 0, spec.wrist[2] || 0, 'YXZ'))
      _qWrist.multiply(_qFlex)
    }
    wrist.quaternion.slerp(_qWrist, w)
  }
  if (spec.curl !== undefined) {
    setFingers(nodes, side, spec.curl, w, spec.splay || 0)
  }
}

function setLegs(nodes, legSpec, w, onGround, joints = resolveRigJoints(nodes)) {
  if (w <= 0.0001 || !legSpec) return
  const hasLegs = Boolean(joints.hipL || joints.hipR || joints.kneeL || joints.kneeR || joints.footL || joints.footR)
  if (!hasLegs) return
  // On ground keep legs subtly weighted so grounded footwork stays natural;
  // airborne and 3D Studio showcase get full heroic Gundam SEED contrapposto/tuck.
  const lw = onGround ? w * 0.32 : w
  if (legSpec.pelvis && joints.pelvis && joints.pelvis !== joints.body) {
    slerpEuler(joints.pelvis, legSpec.pelvis[0], legSpec.pelvis[1], legSpec.pelvis[2], w, 'YXZ')
  }
  if (lw <= 0.0001) return
  const skirts = resolveRigSkirts(nodes)
  for (const side of SIDES) {
    const s = legSpec[side]
    if (!s) continue
    const thigh = side === 'L' ? joints.hipL : joints.hipR
    const knee = side === 'L' ? joints.kneeL : joints.kneeR
    const ankle = side === 'L' ? joints.footL : joints.footR
    const skirt = side === 'L' ? skirts.skirtL : skirts.skirtR
    const rear = side === 'L' ? skirts.rearSkirtL : skirts.rearSkirtR
    if (thigh && s.thigh) slerpEuler(thigh, s.thigh[0], s.thigh[1], s.thigh[2], lw, 'XYZ')
    if (knee && s.knee !== undefined) slerpEuler(knee, Math.max(0, s.knee), 0, 0, lw, 'XYZ')
    if (ankle && s.ankle) slerpEuler(ankle, s.ankle[0], s.ankle[1], s.ankle[2], lw, 'XYZ')
    if (skirt && s.thigh) {
      const lift = Math.max(0, -s.thigh[0])
      slerpEuler(skirt, -Math.min(0.62, lift * 0.92), 0, 0, lw, 'XYZ')
    }
    if (rear && s.thigh) {
      const back = Math.max(0, s.thigh[0])
      slerpEuler(rear, Math.min(0.45, back * 0.8), 0, 0, lw, 'XYZ')
    }
  }
}

function hideHandProps(nodes, side, w) {
  if (w <= 0.18) return
  const scale = Math.max(DISABLED_SCALE, 1 - smoothstep(w, 0.18, 0.62))
  for (const prefix of ['Set.', 'Petal.', 'Bloom.']) {
    const prop = nodes[prefix + side]
    if (prop) prop.scale.setScalar(scale)
  }
}

function computeWingParams(id, elapsed, opts) {
  const reduced = !!opts?.reduced
  const ultPct = Number.isFinite(opts?.ultPct) ? clamp(opts.ultPct, 0, 100) : 0
  switch (id) {
    case 'hello': {
      const flutter = reduced ? 0 : Math.sin(elapsed * 4.6)
      return {
        tilt: 0.04,
        sweep: 0.22,
        roll: 0.06,
        leaf0: 1.38 - 0.09 * flutter,
        leaf1: 2.48 - 0.06 * (reduced ? 0 : Math.sin(elapsed * 4.6 + 0.5)),
        fanBase: 0.23,
        fanWave: (i, s) => (reduced ? 0 : 0.036 * Math.sin(elapsed * 6.5 + i * 0.55 + s * 0.35))
      }
    }
    case 'salute': {
      // Heroic balanced V-crest framing Strike Freedom's brow salute.
      const breath = reduced ? 0 : Math.sin(elapsed * 2.4) * 0.03
      const snap = smoothstep(elapsed, 0.06, 0.34)
      return {
        tilt: -0.06,
        sweep: lerp(0.32, 0.12, snap),
        roll: 0.05,
        leaf0: lerp(1.58, 1.16, snap) - breath,
        leaf1: lerp(2.58, 2.45, snap),
        fanBase: lerp(0.20, 0.255, snap),
        fanWave: () => 0
      }
    }
    case 'thanks': {
      // Humble inward wing fold synced to the graceful gratitude bow.
      const bow = smoothstep(elapsed, 0.12, 0.72) * (1 - smoothstep(elapsed, 1.95, 2.55))
      return {
        tilt: 0.08 + 0.18 * bow,
        sweep: 0.24 + 0.44 * bow,
        roll: -0.04 * bow,
        leaf0: 1.62 + 0.86 * bow,
        leaf1: 2.54 + 0.26 * bow,
        fanBase: 0.185 - 0.045 * bow,
        fanWave: () => 0
      }
    }
    case 'understood': {
      // Crisp tactical pulse synchronized with the double nod and snap.
      const pulse = smoothstep(elapsed, 0.12, 0.34) * (1 - smoothstep(elapsed, 1.18, 1.68))
      return {
        tilt: 0.04 - 0.10 * pulse,
        sweep: 0.34 - 0.22 * pulse,
        roll: 0.04 * pulse,
        leaf0: 1.66 - 0.54 * pulse,
        leaf1: 2.60 - 0.20 * pulse,
        fanBase: 0.20 + 0.085 * pulse,
        fanWave: () => 0
      }
    }
    case 'group': {
      // Skyward rallying beacon wings pulsing wide with each commander fist pump.
      const p1 = Math.sin(clamp((elapsed - 0.12) / 0.72, 0, 1) * Math.PI)
      const p2 = Math.sin(clamp((elapsed - 1.02) / 0.78, 0, 1) * Math.PI)
      const pump = reduced ? 0.45 : Math.max(p1, p2)
      return {
        tilt: -0.14 - 0.06 * pump,
        sweep: 0.08,
        roll: 0.10 + 0.04 * pump,
        leaf0: 0.88 - 0.12 * pump,
        leaf1: 2.34 - 0.10 * pump,
        fanBase: 0.27 + 0.05 * pump,
        fanWave: i => (reduced ? 0 : 0.025 * Math.sin(elapsed * 5.8 - i * 0.4))
      }
    }
    case 'heal': {
      // Wings pulled tightly inward around the back in protective defensive posture.
      return {
        tilt: 0.24,
        sweep: 0.72,
        roll: -0.06,
        leaf0: 2.54,
        leaf1: 2.82,
        fanBase: 0.125,
        fanWave: () => 0
      }
    }
    case 'ult': {
      // Full HiMAT 8-wing Strike Freedom glory — even stronger flare when ultPct >= 85%.
      const highCharge = ultPct >= 85 ? 1 : clamp(ultPct / 100, 0, 1) * 0.45
      const gather = smoothstep(elapsed, 0, 0.16) * (1 - smoothstep(elapsed, 0.16, 0.42))
      const surge = smoothstep(elapsed, 0.16, 0.56)
      const shimmer = reduced ? 0 : Math.sin(elapsed * (highCharge >= 0.9 ? 14 : 6.5)) * (highCharge >= 0.9 ? 0.032 : 0.015)
      return {
        tilt: -0.12 * surge - 0.05 * highCharge + 0.12 * gather,
        sweep: lerp(0.45, 0.02, surge),
        roll: (0.08 + 0.04 * highCharge) * surge,
        leaf0: lerp(1.72, 0.94 - 0.12 * highCharge, surge) + shimmer,
        leaf1: lerp(2.64, 2.22 - 0.12 * highCharge, surge) - shimmer,
        fanBase: lerp(0.18, 0.295 + 0.065 * highCharge, surge),
        fanWave: i => (reduced ? 0 : shimmer * (i % 2 === 0 ? 1 : -1))
      }
    }
    case 'gg': {
      // Panoramic Super DRAGOON celebration wave rippling across all 8 binders.
      const waveA = reduced ? 0.3 : Math.sin(elapsed * 4.2)
      const waveB = reduced ? 0.2 : Math.sin(elapsed * 4.2 - 0.65)
      return {
        tilt: -0.10 - (reduced ? 0 : 0.06 * Math.sin(elapsed * 3.4)),
        sweep: 0.06,
        roll: 0.08,
        leaf0: 1.00 - 0.14 * waveA,
        leaf1: 2.30 - 0.12 * waveB,
        fanBase: 0.275,
        fanWave: (i, s) => (reduced ? 0 : 0.068 * Math.sin(elapsed * 6.8 - i * 0.75 + (s < 0 ? 0.25 : 0)))
      }
    }
    default:
      return null
  }
}

/**
 * Apply ONLY the Super DRAGOON wing choreography (`Dorsal`, `Leaf0/1`, `Crest0/1`, `Fan0..3`).
 * Shared between `applyEmotePose` and `arena/locomotion-pose.mjs` so live Arena flight pack
 * kinematics blend smoothly into emote wing spreads without overwriting them.
 */
export function applyEmoteWings(nodes, id, elapsed, weight, opts = {}) {
  if (!nodes || !id) return false
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1)
  if (w <= 0.0001) return false
  const t = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0
  const params = computeWingParams(id, t, opts)
  if (!params) return false

  for (const side of SIDES) {
    const s = side === 'L' ? 1 : -1
    const dorsal = nodes['Dorsal.' + side]
    const leaf0 = nodes['Leaf0.' + side]
    const leaf1 = nodes['Leaf1.' + side]
    const crest0 = nodes['Crest0.' + side]
    const crest1 = nodes['Crest1.' + side]

    if (dorsal) slerpEuler(dorsal, params.tilt, s * params.sweep, s * params.roll, w, 'XYZ')
    if (leaf0) slerpEuler(leaf0, 0, 0, -s * params.leaf0, w, 'XYZ')
    if (leaf1) slerpEuler(leaf1, 0, 0, -s * params.leaf1, w, 'XYZ')
    // Keep dorsal cover plates counter-rotated cleanly with each wing leaf so they never clip.
    if (crest0) slerpEuler(crest0, 0, 0, s * clamp(0.56 + 0.80 * params.leaf0, 0.9, 2.75), w, 'XYZ')
    if (crest1) slerpEuler(crest1, 0, 0, s * clamp(0.35 + 0.82 * params.leaf1, 1.5, 2.85), w, 'XYZ')

    for (let i = 0; i < 4; i++) {
      const fan = nodes[`Fan${i}.${side}`]
      if (!fan) continue
      const k = i % 2 === 0 ? 1 : -1
      const angle = clamp(params.fanBase + params.fanWave(i, s), 0.08, 0.44)
      slerpEuler(fan, 0, 0, k * s * angle, w, 'XYZ')
    }
  }
  return true
}

/**
 * Apply full-body + Super DRAGOON wing skeletal choreography for any of the 8 OW emotes.
 * Works identically on both Arena (`rig.byName`) and 3D Studio (`actor.nodes`).
 * Never alters any 3D mesh, geometry, texture, or stage/iris.js shader.
 */
export function applyEmotePose(nodes, id, elapsed, weight, opts = {}) {
  if (!nodes || typeof id !== 'string' || !Object.hasOwn(EMOTE_BY_ID, id)) return false
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1)
  if (w <= 0.0001) return false
  const t = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0
  const hideProps = opts.hideProps !== false
  const onGround = !!opts.onGround
  const reduced = !!opts.reduced
  const ultPct = Number.isFinite(opts.ultPct) ? clamp(opts.ultPct, 0, 100) : 0

  const joints = resolveRigJoints(nodes)
  const body = joints.body
  const head = joints.head
  // Hide held hand weapons on BOTH hands during full-body emotes so neither rifle nor
  // saber can clip through Strike Freedom's skirt, thigh, hip, chest, or helmet.
  if (hideProps) {
    hideHandProps(nodes, 'L', w)
    hideHandProps(nodes, 'R', w)
  }

  switch (id) {
    case 'hello': {
      // 1. Energetic high-overhead right-arm Gundam wave (clearly above shoulder & wings!),
      //    left hand poised on hip/akimbo, cheerful torso turn + head tilt, gentle hover bounce.
      const wave = reduced ? 0.25 : Math.sin(t * 9.2)
      const waveLag = reduced ? 0.2 : Math.sin(t * 9.2 - 0.55)
      const bounce = reduced || onGround ? 0 : Math.sin(t * 4.6)

      if (body) {
        slerpEuler(body, -0.05, -0.12, -0.06, w, 'YXZ')
        if (!onGround) body.position.y += 0.08 * bounce * w
      }
      if (head) slerpEuler(head, -0.08 + 0.04 * bounce, 0.10, -0.14, w, 'YXZ')

      setArm(nodes, 'R', {
        shoulder: [0, 0, -0.58],
        u: [-0.62, 0.76, 0.18],
        uOut: [-0.35, -0.25, -0.90],
        f: [-0.20 + 0.42 * wave, 0.92 - 0.08 * Math.abs(wave), 0.18],
        fOut: [-0.18, -0.10, -0.98],
        wrist: [0.06, 0, 0.24 * waveLag],
        curl: 0.10,
        splay: 0.8
      }, w)
      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.14],
        u: [0.62, -0.74, -0.18],
        uOut: [0.85, 0.20, -0.45],
        f: [-0.66, -0.64, 0.36],
        fOut: [0.78, -0.10, 0.62],
        wrist: [0.12, 0, 0],
        curl: 0.55
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [0.02, 0.08, 0.04],
          L: { thigh: [-0.10, 0.14, 0.28], knee: 0.24, ankle: [0.22, 0.06, -0.08] },
          R: { thigh: [-0.28, -0.12, -0.24], knee: 0.54, ankle: [0.26, -0.06, 0.08] }
        }, w, onGround)
      }
      break
    }

    case 'salute': {
      // 2. Iconic Gundam SEED crisp brow salute (Showcase Emote — 3.8s):
      //    Right knife-hand snaps smartly to right V-fin temple, left arm disciplined at attention,
      //    proud chest lift, heroic contrapposto aerial stance, symmetric V-crest wings.
      const snap = smoothstep(t, 0.06, 0.34)
      const breath = reduced ? 0 : Math.sin(t * 2.4) * 0.025

      if (body) {
        slerpEuler(body, -0.10 - breath, 0.08, 0.02, w, 'YXZ')
        if (!onGround && !reduced) body.position.y += 0.04 * Math.sin(t * 2.4) * w
      }
      if (head) slerpEuler(head, -0.07, -0.06, 0, w, 'YXZ')

      setArm(nodes, 'R', {
        shoulder: [0, 0, lerp(-0.18, -0.46, snap)],
        u: [lerp(-0.35, -0.50, snap), lerp(-0.40, 0.80, snap), lerp(0.55, 0.33, snap)],
        uOut: [-0.45, 0.30, -0.84],
        f: [lerp(0.25, 0.66, snap), lerp(0.50, 0.72, snap), lerp(0.75, 0.22, snap)],
        fOut: [-0.25, 0.58, -0.77],
        wrist: [0.04, 0.06, 0],
        curl: 0.04,
        splay: 0
      }, w)
      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.10],
        u: [0.28, -0.94, 0.16],
        uOut: [0.92, 0.22, 0.32],
        f: [-0.10, -0.95, 0.30],
        fOut: [0.94, 0, 0.34],
        wrist: [0, 0, 0],
        curl: 0.88
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [-0.03, -0.06, -0.02],
          L: { thigh: [-0.08, 0.14, 0.26], knee: 0.22, ankle: [0.24, 0.05, -0.08] },
          R: { thigh: [-0.34, -0.10, -0.24], knee: 0.62, ankle: [0.28, -0.06, 0.08] }
        }, w, onGround)
      }
      break
    }

    case 'thanks': {
      // 3. Respectful Gundam gratitude bow (~28-32° torso + head bow):
      //    Right open palm warm across chest reactor, left arm gracefully swept back-outward,
      //    wings folding softly inward, knees softened.
      const bow = smoothstep(t, 0.12, 0.72) * (1 - smoothstep(t, 1.95, 2.55))

      if (body) slerpEuler(body, 0.48 * bow, -0.05 * bow, 0, w, 'YXZ')
      if (head) slerpEuler(head, 0.24 * bow, 0.04 * bow, 0, w, 'YXZ')

      setArm(nodes, 'R', {
        shoulder: [0.10 * bow, 0, -0.14],
        u: [-0.36, -0.64, 0.68],
        uOut: [-0.85, -0.10, -0.52],
        f: [0.85, 0.46, 0.25],
        fOut: [-0.15, 0.18, 0.97],
        wrist: [-0.08, 0, 0],
        curl: 0.12,
        splay: 0.1
      }, w)
      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.16],
        u: [0.52, -0.76, -0.39],
        uOut: [0.88, 0.25, -0.40],
        f: [0.38, -0.82, -0.43],
        fOut: [0.85, 0.20, 0.48],
        wrist: [-0.14, 0, 0],
        curl: 0.16,
        splay: 0.35
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [-0.14 * bow, 0, 0],
          L: { thigh: [-0.18, 0.12, 0.24], knee: 0.38, ankle: [0.18, 0.04, -0.06] },
          R: { thigh: [-0.20, -0.12, -0.24], knee: 0.40, ankle: [0.18, -0.04, 0.06] }
        }, w, onGround)
      }
      break
    }

    case 'understood': {
      // 4. Tactical Copy: decisive double head nod + sharp right forearm tactical raise & crisp snap down
      //    + synchronized sharp wing pulse.
      const nod1 = Math.sin(clamp((t - 0.16) / 0.46, 0, 1) * Math.PI)
      const nod2 = Math.sin(clamp((t - 0.70) / 0.46, 0, 1) * Math.PI) * 0.85
      const nod = reduced ? 0.35 : (nod1 + nod2)
      const raise = smoothstep(t, 0.06, 0.28) * (1 - smoothstep(t, 1.15, 1.48))

      if (body) slerpEuler(body, 0.07 * nod - 0.04 * raise, 0.12, 0, w, 'YXZ')
      if (head) slerpEuler(head, 0.36 * nod, -0.06, 0, w, 'YXZ')

      setArm(nodes, 'R', {
        shoulder: [0, 0, lerp(-0.14, -0.26, raise)],
        u: [-0.42, lerp(-0.44, 0.26, raise), lerp(0.79, 0.87, raise)],
        uOut: [-0.82, 0.10, -0.56],
        f: [lerp(0.08, 0.18, raise), lerp(-0.34, 0.94, raise), lerp(0.93, 0.28, raise)],
        fOut: [-0.82, 0.06, -0.57],
        wrist: [0, 0, 0],
        curl: 0.90
      }, w)
      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.12],
        u: [0.44, -0.78, 0.44],
        uOut: [0.85, 0.15, 0.50],
        f: [-0.28, -0.38, 0.88],
        fOut: [0.88, 0.10, 0.46],
        wrist: [0, 0, 0],
        curl: 0.84
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [0, -0.10, 0],
          L: { thigh: [-0.14, 0.14, 0.26], knee: 0.34, ankle: [0.22, 0.04, -0.06] },
          R: { thigh: [-0.26, -0.10, -0.26], knee: 0.52, ankle: [0.24, -0.04, 0.06] }
        }, w, onGround)
      }
      break
    }

    case 'group': {
      // 5. Rally Commander: right arm thrust skyward pumping rhythmically twice,
      //    chest arched upward, energetic upward hover thrust, wings flaring wide skyward.
      const p1 = Math.sin(clamp((t - 0.12) / 0.72, 0, 1) * Math.PI)
      const p2 = Math.sin(clamp((t - 1.02) / 0.78, 0, 1) * Math.PI)
      const pump = reduced ? 0.55 : Math.max(p1, p2)

      if (body) {
        slerpEuler(body, -0.14 - 0.05 * pump, -0.14, -0.04, w, 'YXZ')
        if (!onGround) body.position.y += 0.12 * (0.35 + 0.65 * pump) * w
      }
      if (head) slerpEuler(head, -0.16, 0.12, 0, w, 'YXZ')

      setArm(nodes, 'R', {
        shoulder: [0, 0, -0.68],
        u: [-0.26, 0.94, 0.20],
        uOut: [-0.72, 0.18, -0.67],
        f: [-0.08 + 0.16 * (1 - pump), 0.96 - 0.18 * (1 - pump), 0.25 + 0.26 * (1 - pump)],
        fOut: [-0.32, 0, -0.95],
        wrist: [0, 0, 0],
        curl: 0.96
      }, w)
      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.22],
        u: [0.66, -0.64, 0.39],
        uOut: [0.85, 0.25, 0.46],
        f: [0.22, -0.58, 0.78],
        fOut: [0.86, 0.18, 0.48],
        wrist: [0, 0, 0],
        curl: 0.85
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [0.05, 0.10, 0.03],
          L: { thigh: [-0.06, 0.12, 0.28], knee: 0.22, ankle: [0.32, 0.06, -0.08] },
          R: { thigh: [-0.46, -0.12, -0.26], knee: 0.84, ankle: [0.34, -0.06, 0.08] }
        }, w, onGround)
      }
      break
    }

    case 'heal': {
      // 6. Emergency Support Signal: braced defensive crouch/lean,
      //    raised open LEFT palm beacon wave + RIGHT arm guarding chest, wings pulled tightly in.
      const wave = reduced ? 0.2 : Math.sin(t * 7.2)

      if (body) {
        slerpEuler(body, 0.18, 0.22, 0.08, w, 'YXZ')
        if (!onGround) body.position.y -= 0.08 * w
      }
      if (head) slerpEuler(head, -0.10, -0.18, -0.06, w, 'YXZ')

      setArm(nodes, 'L', {
        shoulder: [0, 0, 0.54],
        u: [0.62, 0.62, 0.48],
        uOut: [0.42, 0.25, -0.87],
        f: [0.18 + 0.30 * wave, 0.92, 0.34],
        fOut: [0.22, -0.10, -0.97],
        wrist: [0.06, 0, -0.18 * wave],
        curl: 0.08,
        splay: 0.9
      }, w)
      setArm(nodes, 'R', {
        shoulder: [0.12, 0, -0.18],
        u: [-0.42, -0.68, 0.60],
        uOut: [-0.78, -0.10, 0.62],
        f: [0.84, 0.32, 0.44],
        fOut: [-0.20, 0.12, 0.97],
        wrist: [0, 0, 0],
        curl: 0.88
      }, w)

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [-0.08, -0.12, -0.05],
          L: { thigh: [-0.36, 0.12, 0.24], knee: 0.80, ankle: [0.22, 0.04, -0.06] },
          R: { thigh: [-0.32, -0.14, -0.22], knee: 0.74, ankle: [0.20, -0.04, 0.06] }
        }, w, onGround)
      }
      break
    }

    case 'ult': {
      // 7. HiMAT Full-Burst Power Stance: both arms swept boldly back-and-outward,
      //    chest & head thrust proud, braced aerial power stance, ALL 8 wings fanned wide open!
      const highCharge = ultPct >= 85 ? 1 : clamp(ultPct / 100, 0, 1) * 0.45
      const surge = smoothstep(t, 0.14, 0.56)
      const tremor = reduced ? 0 : Math.sin(t * (highCharge >= 0.9 ? 16 : 7)) * (highCharge >= 0.9 ? 0.03 : 0.012)

      if (body) {
        slerpEuler(body, -0.22 * surge - 0.05 * highCharge + tremor, 0, 0, w, 'YXZ')
        if (!onGround) body.position.y += 0.10 * surge * w
      }
      if (head) slerpEuler(head, -0.20 * surge - 0.04 * highCharge, 0, 0, w, 'YXZ')

      for (const side of SIDES) {
        const s = side === 'L' ? 1 : -1
        setArm(nodes, side, {
          shoulder: [0, 0, s * (0.44 + 0.10 * highCharge)],
          u: [s * (0.78 + 0.06 * highCharge), -0.14 + 0.12 * surge, -0.56],
          uOut: [s * 0.45, 0.65, -0.60],
          f: [s * 0.68, -0.64 + tremor, 0.34],
          fOut: [s * 0.55, 0.45, 0.70],
          wrist: [0.12, 0, 0],
          curl: 0.96
        }, w)
      }

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [0.06 * surge, 0, 0],
          L: { thigh: [-0.22, 0.16, 0.38], knee: 0.48, ankle: [0.34, 0.08, -0.12] },
          R: { thigh: [-0.22, -0.16, -0.38], knee: 0.48, ankle: [0.34, -0.08, 0.12] }
        }, w, onGround)
      }
      break
    }

    case 'gg': {
      // 8. Triumphant Victory Flourish (Showcase Emote — 3.8s):
      //    Exuberant dual-arm overhead V-cheer / double fist pump, playful triumphant leg tuck,
      //    panoramic Super DRAGOON wing celebration wave!
      const lift = smoothstep(t, 0.06, 0.34)
      const pumpL = reduced ? 0.3 : Math.sin(t * 6.8)
      const pumpR = reduced ? 0.3 : Math.sin(t * 6.8 + 0.55)
      const sway = reduced ? 0 : Math.sin(t * 3.4)

      if (body) {
        slerpEuler(body, -0.14 - 0.04 * pumpL, 0.06 * sway, 0.06 * sway, w, 'YXZ')
        if (!onGround) body.position.y += (0.14 * lift + 0.065 * pumpL) * w
      }
      if (head) slerpEuler(head, -0.16, -0.05 * sway, -0.08 * sway, w, 'YXZ')

      for (const side of SIDES) {
        const s = side === 'L' ? 1 : -1
        const p = side === 'L' ? pumpL : pumpR
        setArm(nodes, side, {
          shoulder: [0, 0, s * 0.66],
          u: [s * 0.64, 0.75, 0.16],
          uOut: [s * 0.32, 0.25, -0.91],
          f: [s * (0.42 + 0.14 * p), 0.88 - 0.10 * p, 0.20],
          fOut: [s * 0.22, -0.10, -0.97],
          wrist: [0.06, 0, -s * 0.12 * p],
          curl: 0.95
        }, w)
      }

      if (opts.applyLegs !== false) {
        setLegs(nodes, {
          pelvis: [0.04, -0.06 * sway, -0.05 * sway],
          L: { thigh: [-0.14, 0.12, 0.28], knee: 0.34, ankle: [0.32, 0.05, -0.08] },
          R: { thigh: [-0.52, -0.10, -0.28], knee: 1.08, ankle: [0.38, -0.06, 0.08] }
        }, w, onGround)
      }
      break
    }
  }

  if (opts.applyWings !== false) {
    applyEmoteWings(nodes, id, t, w, opts)
  }
  return true
}
