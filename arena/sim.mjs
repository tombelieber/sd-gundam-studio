import { freeAirspace } from './free-airspace.mjs'
import { botInput } from './bots.mjs'
import { clashBounds } from './clash-site.mjs'
import { clashSpawn } from './clash-spawn.mjs'
import { relayAt } from './relay.mjs'
import { recordHistory } from './sim-aim.mjs'
import {
  applyUnitSwap,
  arm,
  clearOwnerEntities,
  ensureCombat2Containers,
  prepareWeapon,
  resetShield,
  resetUltForNewPilot,
  resolveHits,
  resolveMeleeClashes,
  stepAutoHeal,
  stepDownValue,
  stepDragoonPods,
  stepProjectiles,
  stepShield,
  updateWeapon
} from './sim-wasm-host.mjs'
import { control, duration } from './sim-control.mjs'
import { move, resetMotion, separate } from './sim-flight.mjs'
import { resolveStructures } from './sim-structures.mjs'
import { evaluateTeamUps } from './team-up.mjs'
import { isValidPlayableUnit, resolveUnitChassis } from './unit-kit-resolver.mjs'
import { stepCollapseHazards } from './collapse-hazards.mjs'
import { stepDominoes } from './domino-cascade.mjs'
import { pilotInsideChunk } from './impact-support.mjs'
import {
  DYNAMIC_ID_MAX,
  DYNAMIC_ID_MIN,
  dynamicRespawnMs,
  hasDamageInRange,
  isDynamicId
} from './dynamic-destructibles.mjs'
import {
  STATIC_PROP_ID_MAX,
  STATIC_PROP_ID_MIN,
  isBridgeId,
  isStaticPropId,
  staticPropById,
  staticPropRespawnMs
} from './static-props.mjs'
import {
  ROAD_CRATER_ID_BASE,
  ROAD_CRATER_ID_END,
  ROAD_CRATER_RESPAWN_MS,
  isRoadCraterId
} from './road-craters.mjs'

const soloRespawn = Symbol('soloDynamicRespawn')

function stepSoloDynamicRespawn(state) {
  const rows = state.damageChunks
  if (!hasDamageInRange(rows, DYNAMIC_ID_MIN, DYNAMIC_ID_MAX) &&
      !hasDamageInRange(rows, STATIC_PROP_ID_MIN, STATIC_PROP_ID_MAX) &&
      !hasDamageInRange(rows, ROAD_CRATER_ID_BASE, ROAD_CRATER_ID_END)) {
    state[soloRespawn]?.clear()
    return
  }
  const stamps = state[soloRespawn] ?? (state[soloRespawn] = new Map())
  let changed = false
  const next = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const id = row[0]
    const dyn = isDynamicId(id)
    const prop = !dyn && isStaticPropId(id)
    const crater = !dyn && !prop && isRoadCraterId(id)
    if (!dyn && !prop && !crater) {
      next.push(row)
      continue
    }
    let stamp = stamps.get(id)
    if (stamp?.row !== row) {
      stamp = { row, time:state.time }
      stamps.set(id, stamp)
    }
    const cd = (crater ? ROAD_CRATER_RESPAWN_MS : prop ? staticPropRespawnMs(id) : dynamicRespawnMs(id)) / 1000
    if (state.time - stamp.time >= cd) {
      if (prop && isBridgeId(id) && pilotInsideChunk(state.players,staticPropById(id))) {
        next.push(row)
        continue
      }
      stamps.delete(id)
      changed = true
      continue
    }
    next.push(row)
  }
  if (changed) state.damageChunks = next
}

export { pickTarget, recordHistory, rewindPos, setPilotLag } from './sim-aim.mjs'
export {
  VISUAL_ERROR_HALF_LIFE_MS,
  applyUnitSwap,
  autoHealDelay,
  autoHealRate,
  computeSubtickFrac,
  cooldowns,
  createVisualErrorDamper,
  createWasmAuthoritativeRoom
} from './sim-wasm-host.mjs'
export { evaluateTeamUps } from './team-up.mjs'

function refreshTeamUps(state) {
  state.teamUps = evaluateTeamUps(state.players.filter(p => p && !p.vacant), { isFfa: Boolean(state.pvp) })
}

const callsigns = ['Comet', 'Bastion', 'Iris', 'Echo', 'Kodiak', 'Nova', 'Talon', 'Sol', 'Vega', 'Flint']
const roles = [0, 1, 2, 0, 1]
// Combat 2.0 HP balance: Striker 450, Vanguard 550, Support 400.
const armor = [450, 550, 400]
const lanes = [0, -7, 7, -14, 14]

function zoneAt(state) {
  return state.relay ? relayAt(state.time).zone : null
}

function initHiddenTimers(p) {
  const hidden = {
    boostOverheatUntil: 0,
    staggerUntil: 0,
    evadeUntil: 0,
    shieldCooldownUntil: 0,
    lastShieldHitAt: -100,
    downValue: 0,
    lastDownHitAt: -100,
    knockdownUntil: 0,
    hitStopUntil: 0,
    exLockedBy: -1,
    exLockedTarget: -1,
    altMask: 0,
    pendingUnit: null,
    guardCounterUntil: 0,
    unitForm: 'heavy',
    ultActive: false
  }
  for (const [key, initVal] of Object.entries(hidden)) {
    if (!Object.getOwnPropertyDescriptor(p, key)) {
      Object.defineProperty(p, key, { value: initVal, writable: true, enumerable: false, configurable: true })
    } else if (key !== 'altMask' && key !== 'pendingUnit' && key !== 'unitForm') {
      p[key] = initVal
    }
  }
}

function deploy(p, zone, now = 0) {
  const side = p.team ? -1 : 1
  const validUnit = isValidPlayableUnit(p.unit) ? p.unit : 0
  initHiddenTimers(p)
  Object.assign(p, {
    x: lanes[p.id % 5] * side, y: 0, z: 53 * side, vx: 0, vy: 0, vz: 0,
    yaw: p.team ? Math.PI : 0, pitch: 0, hp: p.maxHp, boost: 100,
    ammo: 6, maxAmmo: 6, weapon: validUnit > 0 ? 1 : 5, target: -1, respawn: 0, shield: 0, invuln: 2, dashing: false,
    unit: validUnit,
    passiveShield: p.passiveShield !== false, dragoonMode: p.dragoonMode ?? 0,
    dragoonSwarmLeft: 0, dragoonSwarmCd: 0, dragoonSwarmCdMax: 10,
    mobilityMode: 0, overdrive: 0, ultWindup: 0, ultWavesLeft: 0,
    downValue: 0, lastDownHitAt: -100, knockdownUntil: 0, hitStopUntil: 0,
    exLockedBy: -1, exLockedTarget: -1,
    altMask: p.altMask ?? 0,
    pendingUnit: isValidPlayableUnit(p.pendingUnit) ? p.pendingUnit : null,
    boostOverheat: 0, boostOverheated: false,
    weaponOverheat: 0, weaponOverheated: false,
    stagger: 0, evade: 0,
    lockState: 'none', streak: p.streak ?? 0, ace: (p.streak ?? 0) >= 3, bountyScore: p.bountyScore ?? 0
  })
  resetShield(p)
  if (zone) {
    p.x = zone.x - side * 53
    p.z = zone.z + lanes[p.id % 5] * side
    p.y = zone.y - 1.6
    p.yaw = Math.atan2(zone.x - p.x, p.z - zone.z)
  }
  resetMotion(p)
  arm(p, now)
  return p
}

function pilot(id, bot, zone, role = roles[id % 5], name = callsigns[id] ?? ('Pilot ' + (id + 1)), now = 0, unit = 0) {
  const validUnit = isValidPlayableUnit(unit) ? unit : 0
  return deploy({
    id, team: id < 5 ? 0 : 1, role, bot, name, unit: validUnit, maxHp: armor[role],
    skill: 0, sp: 0, kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0
  }, zone, now)
}

// Stable seat indices keep remote pilots and effects attached to their owner.
// Vacancies have no input, health, AI, collision or respawn timer.
function emptySeat(id) {
  return Object.assign(pilot(id, false), {team: 0, name: '', hp: 0, vacant: true})
}

let cachedFreeAirspace = null
function getSharedFreeAirspace() {
  if (!cachedFreeAirspace) cachedFreeAirspace = freeAirspace()
  return cachedFreeAirspace
}

export function createMatch(mode, seed = Math.random(), seats = 10) {
  const shared = mode === 'shared-flight' || mode === 'pvp'
  const flight = shared || mode === 'flight'
  const zone = mode === 'relay' ? relayAt(0).zone : null
  const count = shared ? Math.max(10, Math.min(100, Math.floor(seats) || 10)) : callsigns.length
  const airspace = shared ? Object.assign({}, getSharedFreeAirspace(), mode === 'pvp' ? { pvp: true } : null)
    : mode === 'clash' ? clashBounds : null
  const state = {
    time: 0, remaining: duration, score: [0, 0], owner: -1, capture: 0,
    contested: false, overtime: false, winner: null, events: [], damageChunks: [], flight, seed,
    ...(zone && { relay: true }),
    ...(mode === 'clash' && { clash: true, airspace }),
    ...(shared && { shared: true, pvp: mode === 'pvp', airspace }),
    players: shared ? Array.from({ length: count }, (_, id) => emptySeat(id)) :
      flight ? [pilot(0, false, undefined, undefined, undefined, 0, 0)] : callsigns.map((_, id) => pilot(id, true, zone, undefined, undefined, 0, 0)),
    teamUps: { active: [], byTeam: {}, byPlayer: {} }
  }
  ensureCombat2Containers(state)
  if (state.clash) {
    for (const p of state.players) clashSpawn(p, state)
  }
  refreshTeamUps(state)
  return state
}

function launchFlight(state, p) {
  const expanded = state.players.length > 10 || p.id >= 10
  if (state.pvp) {
    if (!expanded) {
      // Each seat is its own side. Rotate protected spawns over open water.
      const angle = ((p.id % 2) * 5 + Math.floor(p.id / 2) + p.deaths * .5) * Math.PI / 5
      Object.assign(p, { team: p.id, x: 185 + 32 * Math.sin(angle),
        y: 24, z: 24 + 32 * Math.cos(angle), yaw: -angle, pitch: 0 })
      return
    }
    // Multi-ring open-harbour distribution for up to 100 independent pilots.
    // On respawn, sample candidate angles and pick the clearest separation.
    const golden = 2.399963229728653
    const baseRing = Math.floor(p.id / 25)
    let best = null, bestClear = -1
    const tries = p.deaths > 0 ? 5 : 1
    for (let k = 0; k < tries; k++) {
      const ring = (baseRing + k) % 4
      const radius = 32 + ring * 18
      const angle = p.id * golden + (p.deaths + k) * 1.13
      const x = 185 + radius * Math.sin(angle)
      const z = 24 + radius * Math.cos(angle)
      const y = 22 + ring * 8
      if (tries === 1) { best = { x, y, z, angle }; break }
      let nearest = Infinity
      for (const q of state.players) {
        if (q === p || q.vacant || !q.hp) continue
        const d2 = (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2
        if (d2 < nearest) nearest = d2
      }
      if (nearest > bestClear) { bestClear = nearest; best = { x, y, z, angle } }
    }
    Object.assign(p, { team: p.id, x: best.x, y: best.y, z: best.z, yaw: -best.angle, pitch: 0 })
  } else if (!expanded) {
    Object.assign(p, { team: 0, x: 185 + 6 * Math.floor(p.id / 5),
      y: 18, z: 24 + lanes[p.id % 5], yaw: -1.34, pitch: -.03 })
  } else {
    const col = p.id % 10, row = Math.floor(p.id / 10)
    Object.assign(p, { team: 0, x: 165 + row * 12,
      y: 18 + (row % 3) * 4, z: 24 + (col - 4.5) * 6, yaw: -1.34, pitch: -.03 })
  }
}

function replace(state, p) {
  state.players[p.id] = p
  if (state.shared && !p.vacant) launchFlight(state, p)
  if (state.clash) clashSpawn(p, state)
  return p
}

export function join(state, id, role, name, unit = 0) {
  if (!state.players[id] || !Number.isInteger(id)) throw new RangeError('Invalid seat')
  if (![0, 1, 2].includes(role)) throw new RangeError('Invalid role')
  const validUnit = isValidPlayableUnit(unit) ? unit : 0
  const created = pilot(id, false, zoneAt(state), role, name || 'Pilot', state.time, validUnit)
  resetUltForNewPilot(created)
  const out = replace(state, created)
  refreshTeamUps(state)
  return out
}

export function leave(state, id) {
  if (!state.players[id] || !Number.isInteger(id)) throw new RangeError('Invalid seat')
  clearOwnerEntities(state, id)
  const out = state.shared
    ? replace(state, emptySeat(id))
    : replace(state, pilot(id, true, zoneAt(state), undefined, undefined, state.time, 0))
  refreshTeamUps(state)
  return out
}

function event(state, p, type) {
  state.events.push({ type, id: p.id, target: -1, x: p.x, y: p.y, z: p.z })
}

const EMPTY_INPUT = Object.freeze({})

function tick(state, inputs, dt) {
  state.time += dt
  const players = state.players
  let commands = state._tickCmds
  if (!commands || commands.length !== players.length) {
    commands = new Array(players.length)
    Object.defineProperty(state, '_tickCmds', { value: commands, writable: true, configurable: true })
  }
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    commands[p.id] = inputs[p.id] ?? (p.bot && p.hp > 0 ? botInput(state, p, dt) : EMPTY_INPUT)
  }
  let rosterChanged = false
  for (const p of players) {
    if (p.vacant) continue
    if (!p.hp) {
      p.respawn = Math.max(0, p.respawn - dt)
      if (p.respawn > 1e-8) continue
      if (isValidPlayableUnit(p.pendingUnit)) {
        applyUnitSwap(state, p, p.pendingUnit)
        rosterChanged = true
      }
      deploy(p, zoneAt(state), state.time)
      if (state.shared) launchFlight(state, p)
      if (state.clash) clashSpawn(p, state)
      // Keep the new spawn heading clear of input from the previous life.
      if (state.shared || state.relay || state.clash) commands[p.id] = EMPTY_INPUT
      event(state, p, 'spawn')
    }
    const locked = (p.exLockedBy ?? -1) >= 0 || (p.exLockedTarget ?? -1) >= 0 ||
      (p.knockdownUntil ?? 0) > state.time || (p.hitStopUntil ?? 0) > state.time
    const moveCmd = locked ? { yaw: p.yaw, pitch: p.pitch } : commands[p.id]
    const prevVx = p.vx, prevVz = p.vz
    const flags = move(p, moveCmd, dt, state.flight && !state.pvp, state.damageChunks, state.airspace, state.time, !!state.pvp)
    // Apply subtle unit chassis flight personality (8-12% for non-SF units).
    if (!locked && (p.unit ?? 0) > 0) {
      const mod = resolveUnitChassis(p.unit)?.mobilityMod
      if (mod) {
        const accel = p.mobilityMode === 1 ? (mod.wolTopSpeed ?? 1) : (mod.dashAccel ?? 1)
        if (accel !== 1 && (p.dashing || flags & 1)) {
          p.vx = prevVx + (p.vx - prevVx) * accel
          p.vz = prevVz + (p.vz - prevVz) * accel
        }
      }
    }
    // Apply Eternal Pair Team-Up boost regen bonus (team modes only).
    const boostMult = state.teamUps?.byPlayer?.[p.id]?.mods?.boostRegenMult ?? 1
    if (boostMult > 1 && !p.dashing && p.boost < 100 && p.hp > 0) {
      p.boost = Math.min(100, p.boost + 34 * (boostMult - 1) * dt)
    }
    if (flags & 1) event(state, p, 'dash')
    if (flags & 2) event(state, p, 'land')
    if (flags & 4) state.events.push({ type: 'overheat', id: p.id, target: -1, x: p.x, y: p.y + 1.6, z: p.z, combo: 0 })
    p.stagger = Math.max(0, (p.staggerUntil ?? 0) - state.time)
    stepShield(p, state.time, dt)
  }
  if (rosterChanged) refreshTeamUps(state)
  if (!state.shared || state.pvp) separate(state.players, state.damageChunks, state.airspace)
  recordHistory(state)
  const strikes = [], impacts = []
  for (const p of state.players) prepareWeapon(state, p, commands[p.id], dt, strikes, impacts)
  for (const p of state.players) updateWeapon(state, p, commands[p.id], strikes, impacts, dt)
  stepProjectiles(state, dt, strikes, impacts)
  stepDragoonPods(state, dt, strikes, impacts)
  resolveMeleeClashes(state)
  resolveHits(state, strikes)
  stepDownValue(state, dt)
  stepAutoHeal(state, dt)
  resolveStructures(state, impacts)
  stepCollapseHazards(state, dt)
  stepDominoes(state)
  if (!state.shared && state.flight && state.damageChunks?.length) stepSoloDynamicRespawn(state)
  if (!state.flight) control(state, dt)
}

export function step(state, inputs = [], dt = 1 / 30) {
  if (!Number.isFinite(dt) || dt <= 0) return
  const steps = Math.ceil(dt * 30)
  for (let i = 0; i < steps && state.winner === null; i++) tick(state, inputs, dt / steps)
}
