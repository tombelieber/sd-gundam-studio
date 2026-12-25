// Unified Zero-Code Cartridge Player & 4-Layer Pose Mixer (D6 + D8).
// Plays ALL units (Strike Freedom + Destiny + Infinite Justice + Legend + future units)
// purely from baked 60Hz Cartridge clips + declarative unit.spec.json v2 capabilities.
// Extracts dualWeaponDock, stagedPodRailDeploy, and wingEmissionChoreography as
// reusable capabilities with zero hardcoded unit IDs or trio/*.js imports.
import * as T from 'three'
import { applyMotion } from './articulation.mjs'
import {
  computeDamageState,
  computeStatusBits,
  resolveInstCondition,
  STATUS_BIT,
  StatusEffectRegistry,
  unpackHitImpulseDir,
} from './status-registry.mjs'
import {
  clampRigJointsR1R6,
  createHitStopController,
  createQuinticInertializer,
  createSecondarySpringPool,
  INERTIA_DEFAULT_SEC,
} from './motion-ik.mjs'
import { resolveActiveUltSpec, resolveActiveWeaponSpec, resolveUnitSpec } from './unit-kit-resolver.mjs'

const TARGET_HEIGHT = 3.22
const { clamp, smoothstep } = T.MathUtils
const moveTo = (val, goal, step) => val + clamp(goal - val, -step, step)

/**
 * Capability 1: Generic Dual-Weapon Dock (welds secondary weapon onto primary dock).
 * Extracted from legacy weapon-blend.mjs weldLinkedRifle so any unit can declare it.
 */
export function createDualWeaponDock(byName, cfg, dockTransform = null) {
  if (!cfg || !byName) return null
  const leftNode = byName[cfg.leftNode]
  const rightNode = byName[cfg.rightNode]
  if (!leftNode || !rightNode || !rightNode.parent) return null
  const savedMat = new T.Matrix4()
  const localMat = new T.Matrix4()
  const tmpScale = new T.Vector3()
  let cachedDock = dockTransform ? dockTransform.clone() : null
  return {
    capture() {
      leftNode.updateWorldMatrix(true, false)
      rightNode.updateWorldMatrix(true, false)
      cachedDock = new T.Matrix4().copy(leftNode.matrixWorld).invert().multiply(rightNode.matrixWorld)
      return cachedDock
    },
    weld(drawWeight = 1) {
      if (!cachedDock || drawWeight < 0.88 || (leftNode.scale?.x ?? 0) < 0.01) return false
      leftNode.updateWorldMatrix(true, false)
      rightNode.parent.updateWorldMatrix(true, false)
      savedMat.multiplyMatrices(leftNode.matrixWorld, cachedDock)
      localMat.copy(rightNode.parent.matrixWorld).invert().multiply(savedMat)
      localMat.decompose(rightNode.position, rightNode.quaternion, tmpScale)
      rightNode.scale.copy(leftNode.scale)
      rightNode.updateWorldMatrix(false, true)
      return true
    },
  }
}

/**
 * Capability 2: Staged Pod Rail Deploy (zero 1-frame pops).
 * Stage 0.00..0.48 slides pods straight along rail axes;
 * Stage 0.48..1.00 opens wings / emitters once rails clear.
 */
export function stepStagedPodRailDeploy(currentStage, goalForm, dt, deploySec = 0.55, retractSec = 0.42) {
  const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 1 / 60))
  const rate = goalForm > currentStage ? (safeDt / Math.max(0.1, deploySec)) : (safeDt / Math.max(0.1, retractSec))
  const stage = moveTo(currentStage, goalForm, Math.max(0.0001, rate))
  const podSlide = smoothstep(stage, 0.0, 0.52)
  const wingEmit = smoothstep(stage, 0.44, 1.0)
  return { stage, podSlide, wingEmit, transitioning: stage > 0.001 && stage < 0.999 }
}

/**
 * Capability 3: Parameterized Wing Emission Choreography.
 * Drives blade-by-blade stagger activation across any unit's wing nodes.
 */
export function computeWingEmissionWeights(wingEmit, bladeCount = 8, out = null) {
  const count = Math.max(1, bladeCount | 0)
  const arr = out && out.length >= count ? out : new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const start = (i / Math.max(1, count)) * 0.42
    arr[i] = smoothstep(wingEmit, start, Math.min(1, start + 0.52))
  }
  return arr
}

/**
 * Identify whether an asset/rig uses Cartridge v2 playback.
 */
export function isCartridgeRig(byName, asset = null) {
  if (asset?.spec?.schemaVersion === 2) return true
  if (!byName || typeof byName !== 'object') return false
  return Boolean(byName.Unit && byName.Torso)
}

/**
 * Resolve unit slug from asset spec, unitId, or rig marker nodes.
 */
export function resolveCartridgeSlug(assetOrUnit, byName = null) {
  if (assetOrUnit?.spec?.slug) return assetOrUnit.spec.slug
  if (assetOrUnit?.slug) return assetOrUnit.slug
  if (Number.isInteger(assetOrUnit)) {
    const s = resolveUnitSpec(assetOrUnit)
    if (s?.slug) return s.slug
  }
  const map = byName || (assetOrUnit && typeof assetOrUnit === 'object' && !assetOrUnit.lod ? assetOrUnit : null)
  if (map) {
    if (map['ZGMF-X20A']) return 'strike-freedom'
    if (map.PalmaR || map.Vane0L || map.CalfHoodL) return 'destiny'
    if (map.CarrierL || map.Grapple || map.Boomerang) return 'infinite-justice'
    if (map.DiscL || map.MantleOutletL || map.Pod8) return 'legend'
  }
  return 'strike-freedom'
}

/**
 * Unified 4-Layer Pose Mixer & Cartridge Animation Player (D6 + D7 + D8):
 *   Layer 1: Base locomotion clip (idle / flight / dash / guard)
 *   Layer 2: 60Hz Action Timeline clip playback + cue window tracking
 *   Layer 3: Additive damped spring directional hit-flinch (80-140ms),
 *            guard_recoil, stagger, knockdown (launch->ground->wakeup), clash_recoil
 *   Layer 4: Part-Break visibility layer (partBreakMask: u8)
 */
export function createCartridgePlayer(rig, asset, specOverride = null) {
  const byName = rig?.byName || {}
  const bones = rig?.bones || []
  const spec = specOverride || asset?.spec || resolveUnitSpec(
    byName['ZGMF-X20A'] ? 0 : (byName.PalmaR ? 1 : (byName.CarrierL ? 2 : (byName.DiscL ? 3 : 0)))
  )
  const slug = spec?.slug || resolveCartridgeSlug(asset, byName)
  const unitId = Number.isInteger(spec?.unitId) ? spec.unitId : 0
  const caps = spec?.capabilities || {}
  const reactions = spec?.reactions || { flinchDeg: 6.5, flinchSec: 0.11, guardRecoil: 0.18, clashRecoil: 0.24 }
  const motion = asset?.motion || {}
  const links = Array.isArray(asset?.links) ? asset.links : []
  const bindPose = asset?.poses?.bind || asset?.poses?.rest || []
  const span = (asset?.top ?? 6.345) - (asset?.bottom ?? 0)
  const heightMult = Number.isFinite(spec?.chassis?.height) && spec.chassis.height > 0.5 ? spec.chassis.height : 1
  const scale = span > 1e-4 ? (TARGET_HEIGHT * heightMult) / span : heightMult
  const breakableParts = Array.isArray(spec?.damageModel?.breakableParts) ? spec.damageModel.breakableParts : []

  const bindNodes = []
  for (let i = 0; i < links.length; i++) {
    const node = byName[links[i][0]]
    const bp = bindPose[i]
    if (!node || !bp) continue
    bindNodes.push([
      node,
      bp.p ? bp.p.clone() : node.position.clone(),
      bp.q ? bp.q.clone() : node.quaternion.clone(),
      bp.s ? bp.s.clone() : node.scale.clone(),
    ])
  }

  const dualDock = createDualWeaponDock(byName, caps.dualWeaponDock)
  const wingNodes = Array.isArray(caps.wingEmission?.nodes)
    ? caps.wingEmission.nodes.map(name => byName[name]).filter(Boolean)
    : []
  const wingWeights = new Float32Array(Math.max(1, wingNodes.length || caps.wingEmission?.bladeCount || 8))
  const secondaryTargets = []
  for (const name of ['Skirt.L', 'Skirt.R', 'SkirtFrontL', 'SkirtFrontR', 'Rear flap.L', 'Rear flap.R', 'SkirtRearL', 'SkirtRearR']) {
    if (byName[name]) secondaryTargets.push(byName[name])
  }
  for (let i = 0; i < wingNodes.length && secondaryTargets.length < 16; i++) {
    secondaryTargets.push(wingNodes[i])
  }
  const inertializer = createQuinticInertializer(Math.max(24, bones.length * 3))
  const secondarySprings = createSecondarySpringPool(Math.max(4, secondaryTargets.length), 92, 14)
  const hitStop = createHitStopController()
  const prevQuats = bones.map(b => b.quaternion.clone())
  let hasPrevQuats = false
  let prevVx = 0
  let prevVz = 0
  let prevYaw = 0
  let partSparkTimer = 0
  const partBreakSubtrees = {
    head: false,
    torso: false,
    leftShieldArm: false,
    rightWeaponArm: false,
    backpackWing: false,
    sparkTimer: 0,
  }
  const bodyNode = byName[caps.hasLegacyBodyFrame ? 'ZGMF-X20A' : 'Torso'] || byName.Unit || null
  const headNode = byName[caps.hasLegacyBodyFrame ? 'Helmet' : 'Head'] || null
  const dirScratch = { x: 0, y: 0, z: 0 }
  const condScratch = { x: 0, y: 0, z: 0, w: 0, r: 0, g: 0, b: 0 }
  const dmgScratch = { tier: 0, ratio: 1, wear: 0, scorch: 0, roughnessBoost: 0, sparks: false, smoke: false }
  const animOut = { hit: 0, pulse: 0, glow: 0 }
  const panels = { L: 0, R: 0 }
  const passivePanels = { L: 0, R: 0 }
  const gearState = {
    id: 'idle',
    slug,
    unitId,
    guarding: false,
    cover: '',
    panels,
    passive: passivePanels,
    passiveMask: 0,
    shield: 0,
    draw: 1,
    deployStage: 0,
    podSlide: 0,
    wingEmit: 0,
    wingWeights,
    mobilityMode: false,
    phase: 'ready',
    clip: 'idle',
    t: 0,
    pilotId: -1,
    weaponSlot: 1,
    damageTier: 0,
    damageWear: 0,
    damageSparks: false,
    damageSmoke: false,
    statusBits: 0,
    partBreakMask: 0,
    partBreakSubtrees,
    hitStopFrozen: false,
    emote: null,
    emoteElapsed: 0,
    emoting: 0,
  }

  let deployStage = 0
  let activeClip = 'idle'
  let clipClock = 0
  let clipDuration = 4.0
  let activeCue = null
  let actPulse = 0
  let actHit = 0
  let flinchTimer = 0
  let flinchDuration = Math.max(0.08, Math.min(0.14, reactions.flinchSec || 0.11))
  let flinchDirX = 0
  let flinchDirZ = 1
  let guardRecoil = 0
  let clashRecoil = 0
  let lastPartBreakMask = -1

  function pickClip(a, b, c, d) {
    if (a && motion[a]) return a
    if (b && motion[b]) return b
    if (c && motion[c]) return c
    if (d && motion[d]) return d
    return null
  }

  function restoreBind() {
    for (let i = 0; i < bindNodes.length; i++) {
      const [node, p, q, s] = bindNodes[i]
      node.position.copy(p)
      node.quaternion.copy(q)
      node.scale.copy(s)
    }
  }

  function resolveTimelineForAction(wSlot, isUlt, formIdx, altMask, fullEx) {
    if (isUlt) {
      const ultSpec = resolveActiveUltSpec(unitId, formIdx, fullEx)
      const tl = ultSpec?.id ? spec?.actionTimeline?.[ultSpec.id] : null
      return {
        clip: tl?.clip || ultSpec?.studioClip || 'idle',
        dur: ultSpec?.duration || 3.5,
        timeline: tl || null,
      }
    }
    const wSpec = resolveActiveWeaponSpec(unitId, formIdx, Math.max(1, Math.min(3, wSlot)), altMask)
    const tl = wSpec?.id ? spec?.actionTimeline?.[wSpec.id] : null
    return {
      clip: tl?.clip || wSpec?.studioClip || 'rifle',
      dur: Math.max(0.8, (wSpec?.windup || 0) + (wSpec?.recovery || 0.6) + 0.65),
      timeline: tl || null,
    }
  }

  function applyPartBreakLayer(mask) {
    const clean = (mask | 0) & 0xff
    const prevMask = lastPartBreakMask < 0 ? 0 : lastPartBreakMask
    const newlyBroken = clean & ~prevMask
    if (newlyBroken & ((1 << 3) | (1 << 4))) {
      hitStop.trigger(4, 'partBreak')
      partSparkTimer = 1.6
    }
    partBreakSubtrees.head = (clean & (1 << 0)) !== 0
    partBreakSubtrees.torso = (clean & (1 << 1)) !== 0
    partBreakSubtrees.leftShieldArm = (clean & (1 << 2)) !== 0
    partBreakSubtrees.rightWeaponArm = (clean & (1 << 3)) !== 0
    partBreakSubtrees.backpackWing = (clean & (1 << 4)) !== 0
    if (clean === lastPartBreakMask) return
    lastPartBreakMask = clean
    for (let i = 0; i < breakableParts.length; i++) {
      const part = breakableParts[i]
      const node = byName[part?.node]
      if (!node) continue
      const broken = (clean & (1 << (part.bit | 0))) !== 0
      if (broken) node.scale.setScalar(0.0001)
      else {
        for (let b = 0; b < bindNodes.length; b++) {
          if (bindNodes[b][0] === node) {
            node.scale.copy(bindNodes[b][3])
            break
          }
        }
      }
    }
  }

  function applyReactionsLayer(p, now, dt, reduced) {
    flinchTimer = Math.max(0, flinchTimer - dt)
    guardRecoil = Math.max(0, guardRecoil - dt * 5.2)
    clashRecoil = Math.max(0, clashRecoil - dt * 4.2)
    if (!bodyNode) return 0

    const maxFlinchRad = T.MathUtils.degToRad(reactions.flinchDeg || 6.5)
    let pitchKick = 0
    let rollKick = 0
    let knockBlend = 0
    const statusBits = p?.statusBits ?? computeStatusBits(p, now)

    if ((statusBits & (1 << STATUS_BIT.KNOCKDOWN)) !== 0) {
      knockBlend = 1
      if (!reduced) pitchKick += 0.68
    } else if ((statusBits & (1 << STATUS_BIT.STAGGER)) !== 0) {
      knockBlend = 0.55
      if (!reduced) pitchKick -= 0.28
    }

    if (flinchTimer > 0 && !reduced) {
      const u = flinchTimer / Math.max(0.05, flinchDuration)
      const spring = Math.sin(u * Math.PI) * u
      pitchKick += -flinchDirZ * maxFlinchRad * spring
      rollKick += flinchDirX * maxFlinchRad * 0.9 * spring
    }
    if (guardRecoil > 0.001 && !reduced) {
      pitchKick -= (reactions.guardRecoil || 0.18) * guardRecoil * 0.7
    }
    if (clashRecoil > 0.001 && !reduced) {
      pitchKick -= (reactions.clashRecoil || 0.24) * clashRecoil
    }

    if (pitchKick !== 0 || rollKick !== 0) {
      bodyNode.rotateX(pitchKick)
      bodyNode.rotateZ(rollKick)
      if (headNode) headNode.rotateX(pitchKick * 0.45)
    }
    return knockBlend
  }

  function triggerHitImpulse(packedDir, blocked = false, clash = false) {
    unpackHitImpulseDir(packedDir, dirScratch)
    if (clash) {
      clashRecoil = 1
      actPulse = 1
      actHit = 0.5
      hitStop.trigger(5, 'clash')
      return
    }
    if (blocked) {
      guardRecoil = 1
      actPulse = 1
      hitStop.trigger(3, 'guard')
      return
    }
    flinchDirX = dirScratch.x || 0
    flinchDirZ = dirScratch.z || -1
    flinchDuration = Math.max(0.08, Math.min(0.14, reactions.flinchSec || 0.11))
    flinchTimer = flinchDuration
    actHit = 1
  }

  function animate(p, dt, t, menu, run, tilt, _walk, _spin, air, reduced) {
    const rawDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 1 / 60))
    const hs = menu ? { animDt: rawDt, frozen: false } : hitStop.advance(rawDt)
    const safeDt = hs.animDt
    const now = Number.isFinite(t) ? t : 0
    partSparkTimer = Math.max(0, partSparkTimer - rawDt)
    partBreakSubtrees.sparkTimer = partSparkTimer
    const guarding = p?.guard || (!p?.stow && p?.shield ? 3 : 0)
    const passiveMask = menu ? 0 : (p?.passiveShield || 0)
    panels.L = moveTo(panels.L, guarding & 1 ? 1 : 0, safeDt / 0.134)
    panels.R = moveTo(panels.R, guarding & 2 ? 1 : 0, safeDt / 0.134)
    passivePanels.L = moveTo(passivePanels.L, passiveMask & 1 ? 1 : 0, safeDt / 0.14)
    passivePanels.R = moveTo(passivePanels.R, passiveMask & 2 ? 1 : 0, safeDt / 0.14)

    const goalForm = menu ? 0 : (p?.mobilityMode ? 1 : 0)
    const deploy = stepStagedPodRailDeploy(deployStage, goalForm, safeDt, caps.deploySec || 0.55, caps.retractSec || 0.42)
    deployStage = deploy.stage
    computeWingEmissionWeights(deploy.wingEmit, wingWeights.length, wingWeights)

    const isUltState = Boolean(
      p?.ultActive || (p?.ultWavesLeft ?? 0) > 0 || (p?.ultWindup ?? 0) > 0 || (p?.exLockedTarget ?? -1) >= 0
    )
    if (activeCue) {
      activeCue.elapsed += safeDt
      if (activeCue.elapsed >= activeCue.dur && !isUltState) activeCue = null
    }
    if (!activeCue && isUltState) {
      const formIdx = Number(p?.mobilityMode) ? 1 : 0
      const resolved = resolveTimelineForAction(4, true, formIdx, p?.altMask || 0, Boolean(p?.fullEx))
      activeCue = {
        type: 'ultCharge',
        weapon: 4,
        isUlt: true,
        clip: resolved.clip,
        dur: resolved.dur,
        elapsed: 0,
        time: 0,
        timeline: resolved.timeline,
      }
    }

    const statusBits = p?.statusBits ?? computeStatusBits(p, now)
    const isKnockdown = (statusBits & (1 << STATUS_BIT.KNOCKDOWN)) !== 0
    const isWakeup = (statusBits & (1 << STATUS_BIT.WAKEUP_INVULN)) !== 0
    const isStagger = (statusBits & (1 << STATUS_BIT.STAGGER)) !== 0
    const cue = activeCue || rig?.mesh?.userData?.cue || null

    // Layer 1 + Layer 2 clip selection strictly from baked Cartridge motion table
    let nextClip = null
    let nextDur = 4.0
    if (menu) {
      nextClip = pickClip('idle', 'Float', 'flight')
      nextDur = 5.0
    } else if (isKnockdown) {
      nextClip = pickClip('knockdown', reactions.knockdownClips?.launch, 'flip', 'Comet')
      nextDur = 1.4
    } else if (isWakeup && !cue) {
      nextClip = pickClip('wakeup', reactions.knockdownClips?.wakeup, 'idle', 'Float')
      nextDur = 0.8
    } else if (isStagger) {
      nextClip = pickClip('hit_flinch', 'stagger', reactions.staggerClip, 'guard')
      nextDur = 1.2
    } else if (guarding) {
      nextClip = pickClip('guard_active', 'guard', 'Aegis', 'idle')
      nextDur = 4.0
    } else if (cue) {
      nextClip = pickClip(cue.clip, 'rifle', 'Crosslight', 'idle')
      nextDur = Number.isFinite(cue.dur) ? cue.dur : 1.2
    } else if (deploy.transitioning) {
      nextClip = pickClip(
        goalForm ? 'mode_deploy' : 'mode_retract',
        goalForm ? caps.modeClips?.enter : caps.modeClips?.exit,
        'Aurora',
        'flight'
      )
      nextDur = 2.4
    } else if (run > 0.15 || air > 0.1 || tilt > 0.1) {
      nextClip = pickClip('flight', 'Comet', 'idle')
      nextDur = 5.0
    } else {
      nextClip = pickClip('idle', 'Float')
      nextDur = 4.0
    }

    const resolvedClip = nextClip || activeClip
    const clipSwitched = resolvedClip !== activeClip
    if (clipSwitched) {
      activeClip = resolvedClip
      clipDuration = Math.max(0.4, nextDur)
      clipClock = 0
    } else if (deploy.transitioning) {
      clipClock = deploy.stage * nextDur
    } else {
      clipClock = (clipClock + safeDt) % Math.max(0.4, nextDur)
    }
    if (activeCue) activeCue.time = clipClock

    restoreBind()
    if (activeClip && motion[activeClip]) {
      const actionDur = motion[activeClip].duration || nextDur
      const sampleT = Math.min(actionDur, Math.max(0, clipClock % Math.max(0.05, actionDur)))
      applyMotion(motion, bones, activeClip, sampleT)
    }

    // Quintic polynomial C2 inertialization on clip switches (90-140ms, zero alloc).
    if (clipSwitched && hasPrevQuats && !reduced) {
      for (let i = 0; i < bones.length; i++) {
        inertializer.triggerFromQuatDelta(i * 3, prevQuats[i], bones[i].quaternion, INERTIA_DEFAULT_SEC)
      }
    }
    inertializer.step(safeDt)
    if (inertializer.anyActive && !reduced) {
      for (let i = 0; i < bones.length; i++) {
        inertializer.applyToQuat(i * 3, bones[i].quaternion)
      }
    }

    // Semi-implicit Euler spring secondary motion (wings/skirts, 30-240Hz stable).
    if (!menu && !reduced && secondaryTargets.length > 0) {
      const invDt = rawDt > 1e-4 ? 1 / rawDt : 60
      const vx = Number.isFinite(p?.vx) ? p.vx : 0
      const vz = Number.isFinite(p?.vz) ? p.vz : 0
      const yaw = Number.isFinite(p?.yaw) ? p.yaw : 0
      const dvx = (vx - prevVx) * invDt
      const dvz = (vz - prevVz) * invDt
      const accelFwd = dvx * Math.sin(yaw) - dvz * Math.cos(yaw)
      const accelLat = dvx * Math.cos(yaw) + dvz * Math.sin(yaw)
      const yawRate = Math.atan2(Math.sin(yaw - prevYaw), Math.cos(yaw - prevYaw)) * invDt
      secondarySprings.step(safeDt, accelFwd, accelLat, yawRate)
      for (let i = 0; i < secondaryTargets.length; i++) {
        secondaryTargets[i].rotateX(secondarySprings.pitch(i) * 0.45)
        secondaryTargets[i].rotateZ(secondarySprings.roll(i) * 0.35)
      }
      prevVx = vx
      prevVz = vz
      prevYaw = yaw
    }

    // Layer 3: Additive hit-reaction / knockdown / guard-recoil / clash spring
    applyReactionsLayer(p, now, safeDt, reduced)

    // Layer 4: Part-break visibility / subtree spark flags (preserving authored 3D meshes!)
    applyPartBreakLayer(p?.partBreakMask ?? 0)

    // Canonical R1-R6 anatomical joint clamping (zero backward-bent limbs, zero NaN quaternions).
    clampRigJointsR1R6(byName)
    for (let i = 0; i < bones.length; i++) prevQuats[i].copy(bones[i].quaternion)
    hasPrevQuats = true

    if (dualDock && !guarding && p?.weapon === 5) dualDock.weld(1)

    // Sync D8 per-instance damageWear & status uniforms (zero shader recompile!)
    const dmg = computeDamageState(p?.hp ?? p?.maxHp ?? 450, p?.maxHp ?? 450, spec?.damageModel, dmgScratch)
    const brokenSubtree = partBreakSubtrees.rightWeaponArm || partBreakSubtrees.backpackWing
    const wear = Math.max(
      Number.isFinite(p?.damageWear) && p.damageWear > 0 ? p.damageWear : dmg.wear,
      brokenSubtree ? 0.55 : 0
    )
    const cond = resolveInstCondition(statusBits, wear, actHit, spec?.statusProfiles, StatusEffectRegistry, condScratch)
    if (rig?.mat?.userData?.uInstCondition?.value) {
      rig.mat.userData.uInstCondition.value.set(cond.x, cond.y, cond.z, cond.w)
    }
    if (rig?.mat?.userData?.uStatusEmissive?.value) {
      const sparkBoost = brokenSubtree && partSparkTimer > 0 ? 0.25 : 0
      rig.mat.userData.uStatusEmissive.value.set(cond.r + sparkBoost, cond.g + sparkBoost * 0.45, cond.b)
    }

    actPulse = Math.max(0, actPulse - safeDt * 3.0)
    actHit = Math.max(0, actHit - safeDt * 4.5)
    const shieldLevel = Math.max(panels.L, panels.R, passivePanels.L, passivePanels.R)
    const formEase = smoothstep(deployStage, 0, 1)

    if (rig?.mesh?.userData) {
      rig.mesh.userData.cue = activeCue
      gearState.id = activeClip
      gearState.guarding = Boolean(guarding)
      gearState.cover = ['', 'L', 'R', 'both'][guarding] || ''
      gearState.passiveMask = passiveMask
      gearState.shield = Math.max(panels.L, panels.R)
      gearState.deployStage = formEase
      gearState.podSlide = deploy.podSlide
      gearState.wingEmit = deploy.wingEmit
      gearState.mobilityMode = Boolean(p?.mobilityMode)
      gearState.phase = guarding ? 'guard' : cue ? 'attack' : deploy.transitioning ? (goalForm ? 'draw' : 'stow') : 'ready'
      gearState.clip = activeClip
      gearState.t = clipClock
      gearState.pilotId = p?.id
      gearState.weaponSlot = p?.weapon || 1
      gearState.damageTier = dmg.tier
      gearState.damageWear = wear
      gearState.damageSparks = dmg.sparks || partBreakSubtrees.rightWeaponArm || partBreakSubtrees.backpackWing
      gearState.damageSmoke = dmg.smoke || partBreakSubtrees.backpackWing
      gearState.statusBits = statusBits
      gearState.partBreakMask = (p?.partBreakMask ?? 0) & 0xff
      gearState.hitStopFrozen = Boolean(hs.frozen)
      rig.mesh.userData.gear = gearState
    }
    animOut.hit = actHit
    animOut.pulse = Math.max(actPulse, shieldLevel * 0.26)
    animOut.glow = cue ? 0.8 : formEase * 0.25
    return animOut
  }

  function event(e, p) {
    if (!e) return
    if (e.type === 'hit' && e.target === p?.id) {
      triggerHitImpulse(e.hitImpulseDir || p?.hitImpulseDir || 0, Boolean(e.blocked), false)
    } else if (e.type === 'clash' && (e.id === p?.id || e.target === p?.id)) {
      triggerHitImpulse(0, false, true)
      if (motion.melee_clash) {
        activeCue = { type: 'clash', weapon: 3, isUlt: false, clip: 'melee_clash', dur: 0.75, elapsed: 0, time: 0, timeline: null }
        clipClock = 0
        if (rig?.mesh?.userData) rig.mesh.userData.cue = activeCue
      }
    } else if (e.id === p?.id && (
      e.type === 'shot' || e.type === 'slash' || e.type === 'burst' || e.type === 'missile' ||
      e.type === 'prime' || e.type === 'ultCharge' || e.type === 'mapWarn' || e.type === 'mapFire' || e.type === 'podFire'
    )) {
      const isUlt = e.weapon === 4 || e.type === 'ultCharge' || e.type === 'mapWarn' || e.type === 'mapFire'
      const wSlot = isUlt ? 4 : (e.weapon || p?.weapon || 1)
      const formIdx = Number(p?.mobilityMode) ? 1 : 0
      const resolved = resolveTimelineForAction(wSlot, isUlt, formIdx, p?.altMask || 0, Boolean(p?.fullEx))
      let chosenClip = resolved.clip
      if (e.type === 'slash' && !isUlt) {
        const comboIdx = Math.max(1, Math.min(3, e.combo || 1))
        const meleeKey = e.counter && motion.counter_slash ? 'counter_slash' : (`melee_${comboIdx}`)
        if (motion[meleeKey]) chosenClip = meleeKey
      }
      if (!(isUlt && activeCue?.isUlt && activeCue.clip === chosenClip)) {
        activeCue = {
          type: e.type,
          weapon: wSlot,
          isUlt,
          clip: chosenClip,
          dur: isUlt ? resolved.dur : Math.min(resolved.dur, 1.05),
          elapsed: 0,
          time: 0,
          timeline: resolved.timeline,
        }
        clipClock = 0
      }
      if (rig?.mesh?.userData) rig.mesh.userData.cue = activeCue
    }
  }

  function tick(_p, dt) {
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0)
    actPulse = Math.max(0, actPulse - safeDt * 2.5)
    actHit = Math.max(0, actHit - safeDt * 4.0)
    flinchTimer = Math.max(0, flinchTimer - safeDt)
    guardRecoil = Math.max(0, guardRecoil - safeDt * 5.2)
    clashRecoil = Math.max(0, clashRecoil - safeDt * 4.2)
  }

  function reset() {
    restoreBind()
    panels.L = panels.R = passivePanels.L = passivePanels.R = 0
    deployStage = clipClock = actPulse = actHit = flinchTimer = guardRecoil = clashRecoil = 0
    partSparkTimer = 0
    partBreakSubtrees.head = false
    partBreakSubtrees.torso = false
    partBreakSubtrees.leftShieldArm = false
    partBreakSubtrees.rightWeaponArm = false
    partBreakSubtrees.backpackWing = false
    partBreakSubtrees.sparkTimer = 0
    lastPartBreakMask = -1
    hasPrevQuats = false
    prevVx = prevVz = prevYaw = 0
    inertializer.reset()
    secondarySprings.reset()
    hitStop.reset()
    activeClip = 'idle'
    activeCue = null
    if (rig?.mesh?.userData) rig.mesh.userData.cue = null
  }

  return {
    slug,
    unitId,
    spec,
    scale,
    animate,
    event,
    tick,
    reset,
    triggerHitImpulse,
    get wingWeights() { return wingWeights },
    get deployStage() { return deployStage },
    get hitStopActive() { return hitStop.active },
    get partBreakSubtrees() { return partBreakSubtrees },
  }
}
