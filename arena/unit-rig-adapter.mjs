// Canonical semantic rig adapter mapping legacy ZGMF-X20A and Contract v1
// (Unit/Torso/Head/ArmL/R/...) node hierarchies into a single safe interface.

const POD_NODE_RE = /^(?:(?:Pod|Funnel|Bit|Fang|Dragoon)\d+(?:\.[LR])?|Plume\d+\.[LR])$/
const WING_NODE_RE = /^(?:Dorsal|Leaf\d|Veil\d|Wing|Vane\d|Fatum)/
const SUB_ARM_NODE_RE = /^SubArm(?:\d+)?(?:[._]?[LR])?$/
const TAIL_INDEX_RE = /^Tail(\d+)$/
const TAIL_EXPLICIT_RE = /^Tail(?:Blade|Bone|Seg|Wire)?$/

function pick(byName, names) {
  for (let i = 0; i < names.length; i++) {
    const node = byName[names[i]]
    if (node) return node
  }
  return null
}

export function resolveRigBody(byName) {
  if (!byName || typeof byName !== 'object') return null
  return pick(byName, ['ZGMF-X20A', 'Torso', 'Unit', 'Kite', 'Breaker', 'Body', 'Chest'])
}

export function resolveRigPelvis(byName) {
  if (!byName || typeof byName !== 'object') return null
  return pick(byName, ['Pelvis', 'Waist', 'Unit'])
}

export function resolveRigHead(byName) {
  if (!byName || typeof byName !== 'object') return null
  return pick(byName, ['Helmet', 'Head'])
}

export function isUnitRigReady(byName) {
  return Boolean(resolveRigBody(byName))
}

export function resolveRigSkirts(byName) {
  if (!byName || typeof byName !== 'object') {
    return { skirtL: null, skirtR: null, rearSkirtL: null, rearSkirtR: null }
  }
  return {
    skirtL: pick(byName, ['Skirt.L', 'SkirtFrontL', 'SkirtL']),
    skirtR: pick(byName, ['Skirt.R', 'SkirtFrontR', 'SkirtR']),
    rearSkirtL: pick(byName, ['Rear flap.L', 'SkirtRearL', 'RearSkirtL', 'RearSkirt']),
    rearSkirtR: pick(byName, ['Rear flap.R', 'SkirtRearR', 'RearSkirtR', 'RearSkirt'])
  }
}

export function resolveRigJoints(byName) {
  if (!byName || typeof byName !== 'object') {
    return {
      body: null,
      pelvis: null,
      head: null,
      eye1P: null,
      shoulderL: null,
      shoulderR: null,
      armL: null,
      armR: null,
      elbowL: null,
      elbowR: null,
      handL: null,
      handR: null,
      hipL: null,
      hipR: null,
      kneeL: null,
      kneeR: null,
      footL: null,
      footR: null,
      backpack: null,
      hasLegacyBodyFrame: false
    }
  }
  const body = resolveRigBody(byName)
  const pelvis = resolveRigPelvis(byName)
  const head = resolveRigHead(byName)
  const eye1P = pick(byName, ['Eye1P', 'Eye.1P']) || head
  return {
    body,
    pelvis,
    head,
    eye1P,
    shoulderL: pick(byName, ['Shoulder.L', 'ShoulderL']),
    shoulderR: pick(byName, ['Shoulder.R', 'ShoulderR']),
    armL: pick(byName, ['Upper arm.L', 'ArmL', 'Arm.L', 'UpperArmL']),
    armR: pick(byName, ['Upper arm.R', 'ArmR', 'Arm.R', 'UpperArmR']),
    elbowL: pick(byName, ['Elbow.L', 'ElbowL']),
    elbowR: pick(byName, ['Elbow.R', 'ElbowR']),
    handL: pick(byName, ['Wrist.L', 'HandL', 'Hand.L', 'WristL', 'PalmFrameL', 'PalmSeatL']),
    handR: pick(byName, ['Wrist.R', 'HandR', 'Hand.R', 'WristR', 'PalmFrameR', 'PalmSeatR']),
    hipL: pick(byName, ['Thigh.L', 'HipL', 'Hip.L', 'ThighL']),
    hipR: pick(byName, ['Thigh.R', 'HipR', 'Hip.R', 'ThighR']),
    kneeL: pick(byName, ['Knee.L', 'KneeL']),
    kneeR: pick(byName, ['Knee.R', 'KneeR']),
    footL: pick(byName, ['Ankle.L', 'FootL', 'Foot.L', 'AnkleL']),
    footR: pick(byName, ['Ankle.R', 'FootR', 'Foot.R', 'AnkleR']),
    backpack: pick(byName, ['Pack', 'Backpack', 'Dock', 'Dorsal.L', 'Dorsal.R', 'DiscL', 'DiscR']),
    hasLegacyBodyFrame: Boolean(byName['ZGMF-X20A'])
  }
}

export function detectRigCaps(byName) {
  if (!byName || typeof byName !== 'object') {
    return { arms: false, legs: false, subArms: false, tail: false, wings: false, pods: 0 }
  }
  const j = resolveRigJoints(byName)
  const arms = Boolean(j.armL || j.armR || j.elbowL || j.elbowR || j.handL || j.handR || j.shoulderL || j.shoulderR)
  const legs = Boolean(j.hipL || j.hipR || j.kneeL || j.kneeR || j.footL || j.footR)
  let subArms = false
  let tail = false
  let wings = false
  let pods = 0

  for (const name of Object.keys(byName)) {
    const node = byName[name]
    if (!node) continue
    if (POD_NODE_RE.test(name)) pods++
    if (!wings && WING_NODE_RE.test(name)) wings = true
    if (!subArms && SUB_ARM_NODE_RE.test(name)) subArms = true
    if (!tail) {
      if (TAIL_EXPLICIT_RE.test(name)) {
        tail = true
      } else {
        const m = TAIL_INDEX_RE.exec(name)
        // Distinguish Barbatos-style Tail0..N bones from Legend Pod0..N thruster nozzles.
        if (m && !byName['Pod' + m[1]] && node?.parent?.name !== 'Pod' + m[1]) {
          tail = true
        }
      }
    }
  }

  return { arms, legs, subArms, tail, wings, pods }
}
