import { botInput } from './bots.mjs'
import { clashBounds } from './clash-site.mjs'
import { clashSpawn } from './clash-spawn.mjs'
import { relayAt } from './relay.mjs'
import { arm, prepareWeapon, resolveHits, updateWeapon } from './sim-combat.mjs'
import { control, duration } from './sim-control.mjs'
import { move, resetMotion, separate } from './sim-flight.mjs'
import { resolveStructures } from './sim-structures.mjs'

export { pickTarget } from './sim-aim.mjs'
export { cooldowns } from './sim-combat.mjs'

const callsigns = ['Comet', 'Bastion', 'Iris', 'Echo', 'Kodiak', 'Nova', 'Talon', 'Sol', 'Vega', 'Flint']
const roles = [0, 1, 2, 0, 1]
const armor = [420, 560, 390]
const lanes = [0, -7, 7, -14, 14]

function zoneAt(state) {
  return state.relay ? relayAt(state.time).zone : null
}

function deploy(p, zone) {
  const side = p.team ? -1 : 1
  Object.assign(p, {
    x: lanes[p.id % 5] * side, y: 0, z: 53 * side, vx: 0, vy: 0, vz: 0,
    yaw: p.team ? Math.PI : 0, pitch: 0, hp: p.maxHp, boost: 100,
    ammo: 12, weapon: 2, target: -1, respawn: 0, shield: 0, invuln: 2, dashing: false
  })
  if (zone) {
    p.x = zone.x - side * 53
    p.z = zone.z + lanes[p.id % 5] * side
    p.y = zone.y - 1.6
    p.yaw = Math.atan2(zone.x - p.x, p.z - zone.z)
  }
  resetMotion(p)
  arm(p)
  return p
}

function pilot(id, bot, zone, role = roles[id % 5], name = callsigns[id]) {
  return deploy({
    id, team: id < 5 ? 0 : 1, role, bot, name, maxHp: armor[role],
    skill: 0, sp: 0, kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0
  }, zone)
}

export function createMatch(mode, seed = Math.random()) {
  const flight = mode === 'flight'
  const zone = mode === 'relay' ? relayAt(0).zone : null
  const state = {
    time: 0, remaining: duration, score: [0, 0], owner: -1, capture: 0,
    contested: false, overtime: false, winner: null, events: [], damageChunks: [], flight, seed,
    ...(zone && { relay: true }),
    ...(mode === 'clash' && { clash: true, airspace: clashBounds }),
    players: flight ? [pilot(0, false)] : callsigns.map((_, id) => pilot(id, true, zone))
  }
  if (state.clash) {
    for (const p of state.players) clashSpawn(p, state)
  }
  return state
}

function replace(state, p) {
  state.players[p.id] = p
  if (state.clash) clashSpawn(p, state)
  return p
}

export function join(state, id, role, name) {
  if (!state.players[id] || !Number.isInteger(id)) throw new RangeError('Invalid seat')
  if (![0, 1, 2].includes(role)) throw new RangeError('Invalid role')
  return replace(state, pilot(id, false, zoneAt(state), role, name || 'Pilot'))
}

export function leave(state, id) {
  if (!state.players[id] || !Number.isInteger(id)) throw new RangeError('Invalid seat')
  return replace(state, pilot(id, true, zoneAt(state)))
}

function event(state, p, type) {
  state.events.push({ type, id: p.id, target: -1, x: p.x, y: p.y, z: p.z })
}

function tick(state, inputs, dt) {
  state.time += dt
  const commands = state.players.map(p =>
    inputs[p.id] ?? (p.bot && p.hp > 0 ? botInput(state, p, dt) : {}))
  for (const p of state.players) {
    if (!p.hp) {
      p.respawn = Math.max(0, p.respawn - dt)
      if (p.respawn > 1e-8) continue
      deploy(p, zoneAt(state))
      if (state.clash) clashSpawn(p, state)
      // Keep the new spawn heading clear of input from the previous life.
      if (state.relay || state.clash) commands[p.id] = {}
      event(state, p, 'spawn')
    }
    const flags = move(p, commands[p.id], dt, state.flight, state.damageChunks, state.airspace)
    if (flags & 1) event(state, p, 'dash')
    if (flags & 2) event(state, p, 'land')
  }
  separate(state.players, state.damageChunks, state.airspace)
  const strikes = [], impacts = []
  for (const p of state.players) prepareWeapon(state, p, commands[p.id], dt, strikes, impacts)
  for (const p of state.players) updateWeapon(state, p, commands[p.id], strikes, impacts)
  resolveHits(state, strikes)
  resolveStructures(state, impacts)
  if (!state.flight) control(state, dt)
}

export function step(state, inputs = [], dt = 1 / 30) {
  if (!Number.isFinite(dt) || dt <= 0) return
  const steps = Math.ceil(dt * 30)
  for (let i = 0; i < steps && state.winner === null; i++) tick(state, inputs, dt / steps)
}
