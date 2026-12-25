import { arsenal } from './arsenal.mjs'
import { blocked, floorAt } from './map.mjs'
import { center, range } from './sim-aim.mjs'

// Open-world Victoria Harbour AI calibrated from real human PvP & Flight sessions:
// - 4 natural archetypes: rusher (22%), skirmisher (20%), sniper (36%), explorer (22%)
// - Non-uniform hover pauses, erratic strafe flips, bursty dashes, occasional skyscraper shots
// - Spring-damper + saccade aim with human reaction lag and natural miss spread (never robotic)
// - Fair anti-dogpile targeting so pilots duel both bots and humans without 5v1 focus fire

const brainSym = Symbol('openWorldPilot')
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a))
const alive = p => p && !p.vacant && p.hp > 0 && !p.respawn

function mulberry32(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Mined Victoria Harbour PvP combat hotspots (world coords; 1u = 5m)
export const PVP_HOTSPOTS = Object.freeze([
  { x: 150, y: 31, z: 30, r: 26 },
  { x: 210, y: 26, z: 0, r: 28 },
  { x: 180, y: 28, z: 60, r: 26 },
  { x: 210, y: 30, z: 30, r: 24 },
  { x: 180, y: 37, z: -30, r: 28 },
  { x: 240, y: 44, z: 90, r: 30 },
  { x: 180, y: 32, z: 0, r: 22 },
  { x: 150, y: 55, z: -60, r: 32 },
  { x: 120, y: 40, z: 60, r: 30 },
  { x: 240, y: 42, z: -30, r: 28 },
  { x: 270, y: 45, z: 60, r: 32 },
  { x: 150, y: 36, z: 60, r: 24 }
])

// Mined Victoria Harbour Flight sightseeing landmarks
export const FLIGHT_LANDMARKS = Object.freeze([
  { x: 180, y: 20, z: 0, r: 36 },
  { x: 240, y: 24, z: 90, r: 34 },
  { x: 150, y: 18, z: -260, r: 44 },
  { x: 310, y: 20, z: 320, r: 48 },
  { x: 100, y: 22, z: -340, r: 42 },
  { x: -60, y: 40, z: 210, r: 48 },
  { x: 220, y: 48, z: -120, r: 40 },
  { x: 520, y: 125, z: 180, r: 54 }
])

// Playstyle archetypes directly parameterized from mined player clusters
export const ARCHETYPES = Object.freeze({
  rusher: Object.freeze({
    id: 'rusher',
    prefDist: [20, 48],
    altRange: [20, 46],
    dashChance: 0.44,
    hoverChance: 0.16,
    guardChance: 0.24,
    wolChance: 0.48,
    demolishChance: 0.08,
    reaction: [0.26, 0.48],
    turnSpeed: 3.9,
    pitchSpeed: 3.1,
    aimJitter: 0.068,
    fireDuty: 0.68,
    strafeRange: [0.35, 1.25],
    pauseRange: [0.45, 1.3],
    engageRange: 105,
    disengageHp: 0.28,
    sniperBias: 0.12,
    saberRange: 13
  }),
  skirmisher: Object.freeze({
    id: 'skirmisher',
    prefDist: [38, 72],
    altRange: [24, 52],
    dashChance: 0.30,
    hoverChance: 0.38,
    guardChance: 0.34,
    wolChance: 0.28,
    demolishChance: 0.12,
    reaction: [0.34, 0.62],
    turnSpeed: 3.2,
    pitchSpeed: 2.6,
    aimJitter: 0.086,
    fireDuty: 0.50,
    strafeRange: [0.48, 1.65],
    pauseRange: [0.7, 2.4],
    engageRange: 125,
    disengageHp: 0.36,
    sniperBias: 0.26,
    saberRange: 10
  }),
  sniper: Object.freeze({
    id: 'sniper',
    prefDist: [62, 114],
    altRange: [38, 82],
    dashChance: 0.34,
    hoverChance: 0.42,
    guardChance: 0.42,
    wolChance: 0.22,
    demolishChance: 0.09,
    reaction: [0.32, 0.60],
    turnSpeed: 3.0,
    pitchSpeed: 2.5,
    aimJitter: 0.064,
    fireDuty: 0.46,
    strafeRange: [0.65, 2.1],
    pauseRange: [0.9, 3.2],
    engageRange: 165,
    disengageHp: 0.42,
    sniperBias: 0.62,
    saberRange: 8.5
  }),
  explorer: Object.freeze({
    id: 'explorer',
    prefDist: [45, 90],
    altRange: [18, 68],
    dashChance: 0.14,
    hoverChance: 0.68,
    guardChance: 0.20,
    wolChance: 0.15,
    demolishChance: 0.24,
    reaction: [0.55, 1.05],
    turnSpeed: 2.1,
    pitchSpeed: 1.8,
    aimJitter: 0.115,
    fireDuty: 0.26,
    strafeRange: [0.8, 2.4],
    pauseRange: [1.4, 5.2],
    engageRange: 78,
    disengageHp: 0.46,
    sniperBias: 0.18,
    saberRange: 8
  })
})

const ARCHETYPE_LIST = [ARCHETYPES.rusher, ARCHETYPES.skirmisher, ARCHETYPES.sniper, ARCHETYPES.explorer]

export function pickArchetype(rng) {
  const r = rng()
  if (r < 0.22) return ARCHETYPES.rusher
  if (r < 0.42) return ARCHETYPES.skirmisher
  if (r < 0.78) return ARCHETYPES.sniper
  return ARCHETYPES.explorer
}

function randRange(rng, lo, hi) {
  return lo + (hi - lo) * rng()
}

function pickWaypoint(rng, isPvp, arch, bounds) {
  const pool = isPvp ? PVP_HOTSPOTS : FLIGHT_LANDMARKS
  const base = pool[Math.floor(rng() * pool.length) % pool.length]
  const ang = rng() * Math.PI * 2
  const rad = rng() * base.r
  const x = clamp(base.x + Math.cos(ang) * rad, (bounds?.minX ?? -260) + 28, (bounds?.maxX ?? 820) - 28)
  const z = clamp(base.z + Math.sin(ang) * rad, (bounds?.minZ ?? -480) + 28, (bounds?.maxZ ?? 520) - 28)
  const yLo = isPvp ? arch.altRange[0] : 14
  const yHi = isPvp ? arch.altRange[1] : 56
  const y = clamp(base.y * 0.45 + randRange(rng, yLo, yHi) * 0.55, 10, (bounds?.top ?? 190) - 18)
  return { x, y, z }
}

function initBrain(state, p) {
  const seed = ((p.id + 1) * 2654435761) ^ ((p.deaths + 1) * 2246822519) ^ Math.floor((state.seed ?? 0.5) * 0xffffffff)
  const rng = mulberry32(seed)
  const arch = (p.archetype && ARCHETYPES[p.archetype]) || pickArchetype(rng)
  const wp = pickWaypoint(rng, !!state.pvp, arch, state.airspace)
  const t = state.time || 0
  return {
    deaths: p.deaths,
    kills: p.kills || 0,
    rng,
    arch,
    mode: state.pvp ? 'roam' : 'sightsee',
    modeUntil: t + randRange(rng, 2.5, 7.5),
    thinkAt: t + randRange(rng, 0.05, 0.25),
    focusId: -1,
    focus: null,
    lastSeenPos: null,
    lastSeenAt: -9,
    readyAt: t + randRange(rng, arch.reaction[0], arch.reaction[1]),
    wp,
    strafeDir: rng() < 0.5 ? 1 : -1,
    strafeFlipAt: t + randRange(rng, arch.strafeRange[0], arch.strafeRange[1]),
    dashUntil: 0,
    dashCdUntil: t + randRange(rng, 0.6, 2.8),
    pauseUntil: 0,
    nextPauseAt: t + randRange(rng, 2.0, 6.5),
    guard: 0,
    guardUntil: 0,
    guardCdUntil: t + randRange(rng, 1.5, 4.0),
    mobilityMode: 0,
    wolUntil: 0,
    wolCdUntil: t + randRange(rng, 5.0, 14.0),
    burstWindow: true,
    burstToggleAt: t + randRange(rng, 0.8, 2.4),
    weapon: arch.id === 'sniper' ? 5 : 2,
    weaponHoldUntil: t + randRange(rng, 2.0, 5.0),
    scoping: false,
    scopeStartAt: 0,
    scopeFireAt: 0,
    heavyCdUntil: t + randRange(rng, 3.0, 7.5),
    demolishTarget: null,
    demolishUntil: 0,
    postKillUntil: 0,
    pendingEmote: null,
    yaw: Number.isFinite(p.yaw) ? p.yaw : 0,
    pitch: Number.isFinite(p.pitch) ? p.pitch : 0,
    yawVel: 0,
    pitchVel: 0,
    errYaw: 0,
    errPitch: 0,
    errNextAt: t + 0.4,
    prevHp: p.hp,
    lastHurtAt: -9,
    lastPos: { x: p.x, z: p.z },
    stuckTicks: 0,
    divertUntil: 0,
    divertSide: rng() < 0.5 ? 1 : -1,
    glanceYaw: p.yaw || 0,
    glancePitch: 0,
    glanceUntil: 0
  }
}

function countFocusers(state, targetId, excludeId) {
  let n = 0
  for (const q of state.players) {
    if (!q || q.vacant || !q.bot || q.id === excludeId) continue
    if (q[brainSym]?.focusId === targetId) n++
  }
  return n
}

function pickTargetPvp(state, p, brain) {
  const { arch, rng } = brain
  const t = state.time
  const from = center(p)
  const hurtRecently = t - brain.lastHurtAt < 4.5
  const scanRange = hurtRecently ? Math.max(arch.engageRange, 135) : arch.engageRange
  let best = null
  let bestScore = Infinity

  for (const other of state.players) {
    if (!alive(other) || other.id === p.id || other.team === p.team) continue
    if (other.invuln > 0) continue
    const d = range(p, other)
    if (d > scanRange) continue

    // Tunnel-vision realism: ignore distant targets far behind unless recently hit
    const fx = Math.sin(brain.yaw)
    const fz = -Math.cos(brain.yaw)
    const dot = ((other.x - p.x) * fx + (other.z - p.z) * fz) / Math.max(1, d)
    if (!hurtRecently && d > 32 && dot < -0.35 && other.id !== brain.focusId) continue
    if (blocked(from, center(other), 0, state.damageChunks, state.airspace)) continue

    // Anti-dogpile: penalize targets already focused by >=2 bots so humans never feel ganged up on
    const crowd = countFocusers(state, other.id, p.id)
    const dogpilePenalty = crowd >= 2 ? 32 * (crowd - 1) : crowd === 1 ? 8 : 0
    const stickyBonus = other.id === brain.focusId ? -22 : 0
    const woundedBonus = other.hp < other.maxHp * 0.45 ? -14 : 0
    const anglePenalty = (1 - dot) * 14
    const noise = (rng() - 0.5) * 10

    const score = d + anglePenalty + dogpilePenalty + stickyBonus + woundedBonus + noise
    if (score < bestScore) {
      bestScore = score
      best = other
    }
  }
  return best
}

function chooseWeapon(state, p, brain, d, linedUp) {
  const t = state.time
  const { arch, rng } = brain
  const ammoOf = w => Array.isArray(p.weaponAmmo) ? (p.weaponAmmo[w] ?? 0) : p.ammo
  const cdOf = w => Array.isArray(p.weaponCd) ? (p.weaponCd[w] ?? 0) : 0

  // Close-range beam saber slash (rusher / opportunistic CQC)
  if (d < arch.saberRange && p.hp > p.maxHp * 0.3 && cdOf(1) <= 0) {
    return { weapon: 1, scope: false, dragoonMode: 0 }
  }

  // Full Burst Ult when SP ready and target in cone/range
  if (p.sp >= 100 && d < 82 && linedUp && rng() < 0.72) {
    return { weapon: 4, scope: false, dragoonMode: 0 }
  }

  // Role skill (Overdrive / Shield / Repair) when appropriate
  if (p.skill <= 0 && ((p.role === 0 && d < 65 && p.hp < p.maxHp * 0.75) || (p.role !== 0 && p.hp < p.maxHp * 0.6))) {
    return { weapon: 3, scope: false, dragoonMode: 0 }
  }

  // Hold current weapon for a natural human duration so bots don't swap every tick
  if (t < brain.weaponHoldUntil && brain.weapon && brain.weapon !== 1 && brain.weapon !== 3 && brain.weapon !== 4) {
    const cur = brain.weapon
    if (ammoOf(cur) >= (cur === 6 ? 2 : 1)) {
      const wantScope = cur === 5 && d > 54 && brain.arch.id === 'sniper' && brain.scoping
      return { weapon: cur, scope: wantScope, dragoonMode: cur === 6 && rng() < 0.35 ? 1 : 0 }
    }
  }

  // Pick a fresh weapon fitting range + archetype + mined weapon ratios
  let picked = 2
  let wantScope = false
  let dragoonMode = 0

  if (d > 58 && ammoOf(5) >= 1 && rng() < arch.sniperBias + (d > 82 ? 0.25 : 0)) {
    picked = 5
    wantScope = d > 62 && (arch.id === 'sniper' || rng() < 0.35)
  } else if (t >= brain.heavyCdUntil && d >= 18 && d <= 62 && ammoOf(6) >= 2 && (p.dragoonSwarmCd ?? 0) <= 0 && rng() < 0.22) {
    picked = 6
    dragoonMode = rng() < 0.35 ? 1 : 0
    brain.heavyCdUntil = t + randRange(rng, 5.5, 11.5)
  } else if (t >= brain.heavyCdUntil && d >= 16 && d <= 52 && ammoOf(7) >= 1 && rng() < 0.16) {
    picked = 7
    brain.heavyCdUntil = t + randRange(rng, 4.0, 8.5)
  } else if (t >= brain.heavyCdUntil && d >= 12 && d <= 40 && ammoOf(8) >= 1 && rng() < 0.12) {
    picked = 8
    brain.heavyCdUntil = t + randRange(rng, 6.0, 12.0)
  } else if (ammoOf(2) >= 1) {
    picked = 2
  } else if (ammoOf(5) >= 1) {
    picked = 5
  } else if (ammoOf(7) >= 1) {
    picked = 7
  }

  brain.weapon = picked
  brain.weaponHoldUntil = t + randRange(rng, 2.2, 5.8)
  if (wantScope) {
    brain.scoping = true
    brain.scopeStartAt = t
    brain.scopeFireAt = t + randRange(rng, 0.55, 1.35)
  } else {
    brain.scoping = false
  }
  return { weapon: picked, scope: wantScope, dragoonMode }
}

function updateTacticalState(state, p, brain) {
  const t = state.time
  const { arch, rng } = brain

  // Track kills for natural post-kill breather + rare emote
  if ((p.kills || 0) > brain.kills) {
    brain.kills = p.kills
    brain.postKillUntil = t + randRange(rng, 0.7, 1.9)
    if (rng() < 0.16) brain.pendingEmote = rng() < 0.55 ? 'gg' : 'salute'
  }

  // Detect taking damage
  if (p.hp < brain.prevHp - 1) {
    brain.lastHurtAt = t
    if (t >= brain.guardCdUntil && !p.shieldBroken && (p.shieldHp ?? 1) > 0 && rng() < arch.guardChance) {
      brain.guard = p.hp < p.maxHp * 0.35 ? 3 : (rng() < 0.5 ? 1 : 2)
      brain.guardUntil = t + randRange(rng, 0.55, 1.25)
      brain.guardCdUntil = t + randRange(rng, 4.5, 9.5)
    }
  }
  brain.prevHp = p.hp

  // Peaceful sightseeing flight mode
  if (!state.pvp) {
    brain.focus = null
    brain.focusId = -1
    if (t >= brain.modeUntil) {
      if (brain.mode === 'sightsee' && rng() < 0.48) {
        brain.mode = 'hover_scan'
        brain.modeUntil = t + randRange(rng, 2.2, 6.8)
        brain.glanceYaw = brain.yaw + randRange(rng, -1.6, 1.6)
        brain.glancePitch = randRange(rng, -0.25, 0.2)
      } else {
        brain.mode = 'sightsee'
        brain.wp = pickWaypoint(rng, false, arch, state.airspace)
        brain.modeUntil = t + randRange(rng, 8.0, 18.0)
      }
    }
    // Occasionally greet a nearby player in peaceful flight
    if (rng() < 0.03) {
      for (const q of state.players) {
        if (!alive(q) || q.id === p.id || q.bot) continue
        if (range(p, q) < 35) {
          brain.pendingEmote = rng() < 0.6 ? 'salute' : 'cheer'
          break
        }
      }
    }
    return
  }

  // PvP target scan
  const enemy = pickTargetPvp(state, p, brain)
  if (enemy) {
    if (brain.focusId !== enemy.id) {
      brain.focusId = enemy.id
      brain.readyAt = t + randRange(rng, arch.reaction[0], arch.reaction[1])
      brain.scoping = false
      // Slight initial human saccade overshoot on new target
      brain.errYaw = (rng() - 0.5) * arch.aimJitter * 3.2
      brain.errPitch = (rng() - 0.5) * arch.aimJitter * 2.2
    }
    brain.focus = {
      id: enemy.id, x: enemy.x, y: enemy.y, z: enemy.z,
      vx: enemy.vx || 0, vy: enemy.vy || 0, vz: enemy.vz || 0,
      hp: enemy.hp, maxHp: enemy.maxHp, guard: enemy.guard
    }
    brain.lastSeenPos = { x: enemy.x, y: enemy.y, z: enemy.z }
    brain.lastSeenAt = t
  } else {
    brain.focus = null
    brain.focusId = -1
    brain.scoping = false
  }

  // High-level behavioral state transitions
  const hpFrac = p.hp / Math.max(1, p.maxHp)
  if (t < brain.postKillUntil) {
    brain.mode = 'post_kill'
  } else if (brain.focus && hpFrac < arch.disengageHp && p.shield <= 0) {
    brain.mode = 'disengage'
  } else if (brain.focus) {
    brain.mode = 'duel'
  } else if (t >= brain.modeUntil) {
    const roll = rng()
    if (roll < arch.hoverChance * 0.65) {
      brain.mode = 'hover_scan'
      brain.modeUntil = t + randRange(rng, arch.pauseRange[0], arch.pauseRange[1])
      brain.glanceYaw = brain.yaw + randRange(rng, -1.8, 1.8)
      brain.glancePitch = randRange(rng, -0.22, 0.24)
    } else if (roll < arch.hoverChance * 0.65 + arch.demolishChance) {
      // Real humans love blasting HK skyscrapers between fights (998 fractures in 10 replays!)
      brain.mode = 'demolish'
      brain.demolishUntil = t + randRange(rng, 2.0, 4.2)
      brain.modeUntil = brain.demolishUntil
      const ang = rng() * Math.PI * 2
      brain.demolishTarget = {
        x: p.x + Math.cos(ang) * 42,
        y: Math.max(8, p.y - randRange(rng, 4, 16)),
        z: p.z + Math.sin(ang) * 42
      }
    } else {
      brain.mode = 'roam'
      // Bias slightly toward last seen fight or a popular harbour hotspot
      if (brain.lastSeenPos && t - brain.lastSeenAt < 10 && rng() < 0.45) {
        brain.wp = {
          x: brain.lastSeenPos.x + randRange(rng, -35, 35),
          y: clamp(brain.lastSeenPos.y + randRange(rng, -10, 14), arch.altRange[0], arch.altRange[1]),
          z: brain.lastSeenPos.z + randRange(rng, -35, 35)
        }
      } else {
        brain.wp = pickWaypoint(rng, true, arch, state.airspace)
      }
      brain.modeUntil = t + randRange(rng, 4.5, 11.0)
    }
  }

  // Toggle Wings of Light high-mobility mode occasionally during chases or retreats
  if (t >= brain.wolCdUntil && (brain.mode === 'duel' || brain.mode === 'disengage' || brain.mode === 'roam')) {
    if (rng() < arch.wolChance) {
      brain.mobilityMode = 1
      brain.wolUntil = t + randRange(rng, 4.5, 10.5)
      brain.wolCdUntil = brain.wolUntil + randRange(rng, 7.0, 16.0)
    } else {
      brain.wolCdUntil = t + randRange(rng, 3.0, 7.0)
    }
  }
  if (brain.mobilityMode === 1 && t >= brain.wolUntil) {
    brain.mobilityMode = 0
  }

  // Stuck detector (vault/divert around skyscrapers)
  const moved = Math.hypot(p.x - brain.lastPos.x, p.z - brain.lastPos.z)
  brain.lastPos.x = p.x
  brain.lastPos.z = p.z
  if (brain.mode !== 'hover_scan' && brain.mode !== 'post_kill' && !brain.scoping && moved < 0.5) {
    brain.stuckTicks++
    if (brain.stuckTicks >= 4) {
      brain.divertUntil = t + randRange(rng, 0.9, 1.8)
      brain.divertSide = -brain.divertSide
      brain.stuckTicks = 0
    }
  } else {
    brain.stuckTicks = Math.max(0, brain.stuckTicks - 1)
  }
}

function computeMovement(state, p, brain, dt) {
  const t = state.time
  const { arch, rng } = brain
  const bounds = state.airspace

  // Irregular strafe flips (never predictable sine wave)
  if (t >= brain.strafeFlipAt) {
    brain.strafeDir = rng() < 0.18 ? 0 : -brain.strafeDir || (rng() < 0.5 ? 1 : -1)
    brain.strafeFlipAt = t + randRange(rng, arch.strafeRange[0], arch.strafeRange[1])
  }

  // Natural mid-fight micro-pauses (real humans hover 24–80% of the time!)
  if (t >= brain.nextPauseAt && brain.mode === 'duel') {
    if (rng() < arch.hoverChance) {
      brain.pauseUntil = t + randRange(rng, 0.35, Math.min(2.2, arch.pauseRange[1] * 0.55))
    }
    brain.nextPauseAt = t + randRange(rng, 2.2, 6.0)
  }

  let tx = brain.wp.x
  let ty = brain.wp.y
  let tz = brain.wp.z
  let hovering = brain.mode === 'hover_scan' || brain.mode === 'post_kill' || brain.mode === 'demolish' ||
    brain.scoping || t < brain.pauseUntil

  if (brain.mode === 'duel' && brain.focus && !hovering) {
    const f = brain.focus
    const dx = p.x - f.x
    const dz = p.z - f.z
    const hd = Math.hypot(dx, dz) || 1
    const ux = dx / hd
    const uz = dz / hd
    const pref = (arch.prefDist[0] + arch.prefDist[1]) * 0.5
    const radial = hd < arch.prefDist[0] ? 1 : hd > arch.prefDist[1] ? -1 : (pref - hd) * 0.04
    const strafe = brain.strafeDir * (arch.id === 'rusher' ? 1.1 : 0.85)
    tx = p.x + (ux * radial - uz * strafe) * 18
    tz = p.z + (uz * radial + ux * strafe) * 18
    const targetAlt = arch.id === 'sniper'
      ? Math.max(f.y + 10, arch.altRange[0])
      : clamp(f.y + (arch.id === 'rusher' ? 2 : 6), arch.altRange[0], arch.altRange[1])
    ty = targetAlt
  } else if (brain.mode === 'disengage' && brain.focus) {
    const f = brain.focus
    const dx = p.x - f.x
    const dz = p.z - f.z
    const hd = Math.hypot(dx, dz) || 1
    tx = p.x + (dx / hd) * 48 - (dz / hd) * brain.strafeDir * 16
    tz = p.z + (dz / hd) * 48 + (dx / hd) * brain.strafeDir * 16
    ty = clamp(p.y + 8, arch.altRange[0], arch.altRange[1])
    hovering = false
  } else if (brain.mode === 'roam' || brain.mode === 'sightsee') {
    const dWp = Math.hypot(brain.wp.x - p.x, brain.wp.z - p.z)
    if (dWp < 18) {
      brain.modeUntil = Math.min(brain.modeUntil, t + 0.1)
    }
  }

  // Clamp inside open-world bounds
  tx = clamp(tx, (bounds?.minX ?? -260) + 22, (bounds?.maxX ?? 820) - 22)
  tz = clamp(tz, (bounds?.minZ ?? -480) + 22, (bounds?.maxZ ?? 520) - 22)

  // Soft separation from immediate neighbors so pilots don't stack
  let sepX = 0, sepZ = 0
  for (const q of state.players) {
    if (!alive(q) || q.id === p.id) continue
    const dx = p.x - q.x, dz = p.z - q.z
    const d2 = dx * dx + dz * dz
    if (d2 > 0.01 && d2 < 49) {
      const d = Math.sqrt(d2)
      const w = (7 - d) / d
      sepX += dx * w
      sepZ += dz * w
    }
  }

  let dx = hovering ? sepX * 0.4 : (tx - p.x + sepX * 4)
  let dz = hovering ? sepZ * 0.4 : (tz - p.z + sepZ * 4)
  const dist = Math.hypot(dx, dz)

  if (t < brain.divertUntil && dist > 0.5) {
    const gx = dx / dist, gz = dz / dist
    dx = (gx * 0.4 - gz * brain.divertSide * 0.9) * 18
    dz = (gz * 0.4 + gx * brain.divertSide * 0.9) * 18
  }

  const len = Math.hypot(dx, dz)
  const move = len < 0.9 ? { x: 0, z: 0 } : { x: dx / Math.max(4, len), z: dz / Math.max(4, len) }

  // Obstacle clearance over HK skyscrapers using real terrain/destruction map
  const roof = (x, z) => floorAt(x, z, 1.3, state.damageChunks, p.y, 3.2, bounds)
  const h0 = roof(p.x, p.z)
  const h1 = len > 0.5 ? roof(p.x + move.x * 10, p.z + move.z * 10) : h0
  const h2 = len > 0.5 ? roof(p.x + move.x * 22, p.z + move.z * 22) : h0
  const aheadRoof = Math.max(h1, h2)
  let safeY = Math.max(ty, h0 + 5, aheadRoof > p.y - 1 ? aheadRoof + 6 : ty)
  if (t < brain.divertUntil) safeY = Math.max(safeY, p.y + 8)
  safeY = clamp(safeY, Math.max(8, h0 + 3), (bounds?.top ?? 190) - 10)

  // Bursty, non-uniform human dash decisions (p10=0.2s, p50=0.8s, p90=2.6s)
  if (t >= brain.dashCdUntil && !hovering && p.boost > 36 && !p.boostOverheated && len > 2) {
    const longTravel = (brain.mode === 'roam' || brain.mode === 'sightsee') && dist > 65
    const wantDash = brain.mode === 'disengage' || longTravel || (brain.mode === 'duel' && rng() < arch.dashChance)
    if (wantDash) {
      const dur = longTravel ? randRange(rng, 1.0, 2.6) : randRange(rng, 0.28, 1.35)
      brain.dashUntil = t + dur
      brain.dashCdUntil = brain.dashUntil + randRange(rng, 1.1, 3.8)
    } else {
      brain.dashCdUntil = t + randRange(rng, 0.7, 2.0)
    }
  }

  const dy = safeY - p.y
  const jump = dy > 2.2 || (dy > 0.6 && (p.vy || 0) < -2.5) || p.y < h0 + 2.5
  const dive = !jump && (dy < -3.2 || (dy < -1.0 && (p.vy || 0) > 2.5))
  const boost = !hovering && !jump && t < brain.dashUntil && p.boost > 18 && !p.boostOverheated

  return { move, jump, dive, boost }
}

function computeAim(state, p, brain, move, dt) {
  const t = state.time
  const { arch, rng } = brain

  // Periodically drift the human aiming error (creates realistic bursts that slightly trail/lead)
  if (t >= brain.errNextAt) {
    const spread = brain.scoping ? arch.aimJitter * 0.45 : arch.aimJitter
    brain.errYaw = (rng() - 0.5) * 2 * spread
    brain.errPitch = (rng() - 0.5) * 1.6 * spread
    brain.errNextAt = t + randRange(rng, 0.35, 1.1)
  }

  let goalYaw = brain.yaw
  let goalPitch = 0
  let hasAimTarget = false

  if (brain.focus) {
    const f = brain.focus
    const d = Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z)
    // Imperfect human velocity lead (0..0.28s depending on archetype)
    const lead = arch.id === 'rusher' ? 0.16 : arch.id === 'sniper' ? 0.22 : 0.12
    const px = f.x + f.vx * lead - p.x
    const py = (f.y + f.vy * lead * 0.5) - p.y
    const pz = f.z + f.vz * lead - p.z
    goalYaw = Math.atan2(px, -pz) + brain.errYaw
    goalPitch = clamp(Math.atan2(py, Math.max(1, Math.hypot(px, pz))) + brain.errPitch, -1.15, 1.15)
    hasAimTarget = d < 180
  } else if (brain.mode === 'demolish' && brain.demolishTarget) {
    const dtgt = brain.demolishTarget
    const dx = dtgt.x - p.x, dy = dtgt.y - p.y, dz = dtgt.z - p.z
    goalYaw = Math.atan2(dx, -dz) + brain.errYaw * 0.6
    goalPitch = clamp(Math.atan2(dy, Math.max(1, Math.hypot(dx, dz))), -0.9, 0.6)
    hasAimTarget = true
  } else if (brain.mode === 'hover_scan' || brain.mode === 'post_kill') {
    goalYaw = brain.glanceYaw
    goalPitch = brain.glancePitch
  } else if (Math.hypot(move.x, move.z) > 0.1) {
    goalYaw = Math.atan2(move.x, -move.z)
    goalPitch = clamp((brain.wp.y - p.y) * 0.015, -0.35, 0.35)
  }

  // Spring-damper turn dynamics (smooth acceleration + tiny human overshoot)
  const yawErr = wrapAngle(goalYaw - brain.yaw)
  const maxTurn = brain.scoping ? arch.turnSpeed * 0.55 : arch.turnSpeed
  const desiredYawVel = clamp(yawErr * 5.2, -maxTurn, maxTurn)
  brain.yawVel += (desiredYawVel - brain.yawVel) * Math.min(1, dt * 9.5)
  brain.yaw = wrapAngle(brain.yaw + brain.yawVel * dt)

  const pitchErr = goalPitch - brain.pitch
  const desiredPitchVel = clamp(pitchErr * 4.8, -arch.pitchSpeed, arch.pitchSpeed)
  brain.pitchVel += (desiredPitchVel - brain.pitchVel) * Math.min(1, dt * 9.5)
  brain.pitch = clamp(brain.pitch + brain.pitchVel * dt, -1.25, 1.25)

  const tol = brain.scoping ? 0.08 : 0.22
  const linedUp = hasAimTarget && Math.abs(wrapAngle(goalYaw - brain.yaw)) < tol && Math.abs(goalPitch - brain.pitch) < tol
  return linedUp
}

export function consumePendingBotEmote(p) {
  const b = p?.[brainSym]
  if (!b || !b.pendingEmote) return null
  const out = b.pendingEmote
  b.pendingEmote = null
  return out
}

export function botInputOpenWorld(state, p, dt) {
  if (!p[brainSym] || p[brainSym].deaths !== p.deaths) {
    Object.defineProperty(p, brainSym, { value: initBrain(state, p), configurable: true })
  }
  const brain = p[brainSym]
  const t = state.time

  if (t >= brain.thinkAt) {
    updateTacticalState(state, p, brain)
    brain.thinkAt = t + randRange(brain.rng, 0.14, 0.28)
  }

  const { move, jump, dive, boost } = computeMovement(state, p, brain, dt)
  const linedUp = computeAim(state, p, brain, move, dt)

  // Non-uniform burst-fire duty cycle (real humans pause between bursts!)
  if (t >= brain.burstToggleAt) {
    brain.burstWindow = !brain.burstWindow
    brain.burstToggleAt = t + (brain.burstWindow
      ? randRange(brain.rng, 0.55, 1.85)
      : randRange(brain.rng, 0.35, 1.45))
  }

  const sin = Math.sin(brain.yaw)
  const cos = Math.cos(brain.yaw)
  const mx = move.x * cos + move.z * sin
  const mz = move.x * sin - move.z * cos

  // Peaceful flight: never shoot!
  if (!state.pvp) {
    return {
      yaw: brain.yaw,
      pitch: brain.pitch,
      mx,
      mz,
      jump,
      dive,
      boost,
      fire: false,
      weapon: 2,
      guard: 0,
      lock: false,
      mobilityMode: brain.mobilityMode
    }
  }

  // Active guard window when taking fire
  const guarding = brain.guard > 0 && t < brain.guardUntil && !p.shieldBroken && (p.shieldHp ?? 1) > 0
  if (!guarding) brain.guard = 0

  // Demolish-building interlude (when idle with no target)
  if (!brain.focus && brain.mode === 'demolish' && t < brain.demolishUntil) {
    return {
      yaw: brain.yaw,
      pitch: brain.pitch,
      mx: mx * 0.3,
      mz: mz * 0.3,
      jump,
      dive,
      boost: false,
      fire: linedUp && brain.burstWindow,
      weapon: 2,
      guard: 0,
      lock: false,
      mobilityMode: 0
    }
  }

  const d = brain.focus ? range(p, brain.focus) : Infinity
  const ready = brain.focus && t >= brain.readyAt && brain.mode !== 'post_kill'

  if (guarding && brain.focus && d < 72) {
    const single = brain.guard !== 3
    return {
      yaw: brain.yaw,
      pitch: brain.pitch,
      mx,
      mz,
      jump,
      dive,
      boost: false,
      guard: brain.guard,
      weapon: single ? brain.guard + 8 : 2,
      fire: single && linedUp && ready,
      lock: false,
      mobilityMode: 0
    }
  }

  let weapon = brain.weapon || 2
  let scope = false
  let dragoonMode = 0
  let fire = false
  let lock = false

  if (ready) {
    const sel = chooseWeapon(state, p, brain, d, linedUp)
    weapon = sel.weapon
    scope = sel.scope
    dragoonMode = sel.dragoonMode
    const spec = arsenal[weapon]
    const inRange = !spec || d <= spec.range + 4
    if (scope) {
      fire = linedUp && t >= brain.scopeFireAt
      if (fire) brain.scopeFireAt = t + randRange(brain.rng, 1.0, 1.8)
    } else if (weapon === 1 || weapon === 3 || weapon === 4) {
      fire = linedUp && inRange
      lock = weapon === 1 || weapon === 4
    } else {
      fire = linedUp && inRange && brain.burstWindow && brain.rng() < brain.arch.fireDuty + 0.25
    }
  }

  return {
    yaw: brain.yaw,
    pitch: brain.pitch,
    mx,
    mz,
    jump,
    dive,
    boost: scope ? false : boost,
    weapon,
    fire,
    guard: 0,
    lock,
    scope,
    dragoonMode,
    mobilityMode: scope ? 0 : brain.mobilityMode
  }
}
