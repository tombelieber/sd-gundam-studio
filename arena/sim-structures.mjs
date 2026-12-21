import { applyDamage, chunkBuilding, chunkById, chunkDamage, chunkNeighbor, firstStructure } from './destruction.mjs'
import { firstDynamic } from './dynamic-destructibles.mjs'
import { firstStaticProp } from './static-props.mjs'
import { firstRoadCrater } from './road-craters.mjs'
import { blocked, obstruction } from './map.mjs'
import { center, range } from './sim-aim.mjs'
import { estateHit } from './estate-contact.mjs'
import { piercedStem } from './shore-stems.mjs'
import { registerCollapseHazards } from './collapse-hazards.mjs'
import { scheduleDominoes } from './domino-cascade.mjs'

// Separate from pilot damage. Cover gives up faster to rails and charged
// beams than to sustained rifle fire. A miss never charges a pilot's SP.
const force = [0, 55, 25, 100, 250, 145, 110, 160, 200, 18, 18]
const cuts = [0, 55, 75, 105]
const eventLimit = 32

function structure(state,from,end) {
  const {airspace,damageChunks}=state
  const base=firstStructure(from,end,damageChunks,0,airspace)
  if(!airspace?.shells) return base
  const hit={id:0}
  const t=estateHit(airspace,from,end,0,base?.t??Infinity,damageChunks,hit)
  if(!hit.id) return base
  return {id:hit.id,t,x:from.x+(end.x-from.x)*t,y:from.y+(end.y-from.y)*t,z:from.z+(end.z-from.z)*t}
}

// Pilot targeting has already ruled out terrain and building occlusion.
// A bus, ferry or street fixture can still cross this line of fire.
export function bodyBetween(state,from,end,time=state.time) {
  // The funicular reaches the Peak well above both roads and lamps.
  // Each index has its own vertical range.
  const dyn=firstDynamic(from,end,time,state.damageChunks,state.airspace)
  const prop=firstStaticProp(from,end,state.damageChunks,state.airspace)
  return prop && (!dyn || prop.t<dyn.t) ? prop : dyn
}

// Aim delayed salvos at the same moving surface used for resolution.
// Retest at arrival because the target or its support may have failed.
export function surfaceContact(state,from,at,time=state.time,knownObs=null) {
  const distance = range(from, at)
  if (distance < .001) return
  // Extend the segment by a millimeter to include faces hit exactly at t=1.
  const k = .001 / distance
  const end = {
    x: at.x + (at.x - from.x) * k,
    y: at.y + (at.y - from.y) * k,
    z: at.z + (at.z - from.z) * k
  }
  const structHit = structure(state,from,end)
  const body = bodyBetween(state,from,end,time)
  let hit = body && (!structHit || body.t<structHit.t) ? body : structHit
  if (!hit) {
    const craterHit = firstRoadCrater(from, at, state.damageChunks)
    const obs = knownObs !== null ? knownObs : obstruction(from, at, 0, state.damageChunks, state.airspace)
    if (craterHit && obs >= 1 - 1e-4) hit = craterHit
  }
  if (!hit) return
  if (!hit.crater) {
    const obsEnd = knownObs !== null && knownObs >= 1 ? knownObs : obstruction(from, end, 0, state.damageChunks, state.airspace)
    if (obsEnd + 1e-7 < hit.t) return
  }
  return hit
}

// Queue contacts against the same geometry for every pilot. A wall
// breached this tick first admits projectiles and movement next tick.
export function contact(state, impacts, p, weapon, from, at, share = 1, combo = 1, clearPath = false) {
  const hit=clearPath ? bodyBetween(state,from,at) : surfaceContact(state,from,at)
  const power = (weapon === 1 ? cuts[combo] : force[weapon]) * share
  if(hit)record(impacts, p, weapon, from, hit, power)
  const stem=piercedStem(from,hit??at,state.damageChunks)
  if(stem)record(impacts,p,weapon,from,stem,power)
  if(!hit) return
  if (!hit.dynamic && !hit.staticProp && !hit.crater && (weapon === 3 || weapon === 4 || weapon === 8)) {
    splash(state, impacts, p, weapon, from, hit, power)
  }
  return {x:hit.x,y:hit.y,z:hit.z}
}

function record(impacts, p, weapon, from, hit, power, pressure = false) {
  // Retain distinct trajectories even when a volley shares one damage cue.
  const prior = impacts.find(i => i.p === p && i.weapon === weapon && i.hit.id === hit.id && i.pressure === pressure)
  if (prior) {
    if (!pressure) {
      prior.rays ??= [{from: prior.from, hit: prior.hit, power: prior.power}]
      prior.rays.push({from,hit,power})
      prior.total = prior.power + power
    }
    prior.power += power
  } else impacts.push({ p, weapon, hit, from, power, pressure })
}

// Blast pressure can break adjoining exposed panels. Cast a fresh ray
// to the nearest interior point of each neighbor so solid walls still
// protect their own back face, even under a full-burst attack.
function splash(state, impacts, p, weapon, from, hit, power) {
  const radius = weapon === 3 ? 3.5 : weapon === 8 ? 6 : 9
  const inset = (v, center, span) => {
    const half = Math.max(0, span * .5 - .15)
    return Math.min(center + half, Math.max(center - half, v))
  }
  for (let face = 1; face <= 32; face *= 2) {
    const id = chunkNeighbor(hit.id, face)
    if (!id) continue
    const q = chunkById(id)
    if (chunkDamage(state.damageChunks, id) >= q.hp) continue
    const at = {
      x: inset(hit.x, q.x, q.w), y: inset(hit.y, q.y, q.h), z: inset(hit.z, q.z, q.d)
    }
    if (range(hit, at) >= radius) continue
    // The real surveyed facade can be set back inside the cell's
    // bounding box. Extend the test, then use the true impact distance.
    const k = radius / Math.max(.01, range(from, at))
    const end = {
      x: at.x + k * (at.x - from.x), y: at.y + k * (at.y - from.y), z: at.z + k * (at.z - from.z)
    }
    const other = structure(state,from,end)
    if (other?.id !== id) continue
    const d = range(hit, other)
    if (d >= radius || obstruction(from, end, 0, state.damageChunks, state.airspace) + 1e-7 < other.t) continue
    record(impacts, p, weapon, from, other, power * .55 * (1 - d / radius), true)
  }
}

// Reinforced bunker walls survive stray rifle fire. Two direct rail or
// cannon blasts, a complete blade chain or a full burst can still breach.
function resistance({ hit, weapon }) {
  const chunk = chunkById(hit.id)
  if (!chunk || chunk.dynamic || chunk.staticProp || chunk.crater || !chunk.building) return 1
  if (chunkBuilding(chunk.building)?.kind !== 'bunker') return 1
  if (weapon === 2 || weapon === 9 || weapon === 10) return .3
  return weapon === 1 ? .7 : .6
}

function covered(state, impact) {
  const { p, hit, from } = impact
  for (const q of state.players) {
    if (q.team === p.team || !q.hp || !q.shield || range(center(q), hit) > 8) continue
    // Test just in front of the contact, since a wall blocks its own face.
    const k = .025 / Math.max(.025, range(from, hit))
    const near = {
      x: hit.x + (from.x - hit.x) * k,
      y: hit.y + (from.y - hit.y) * k,
      z: hit.z + (from.z - hit.z) * k
    }
    if (!blocked(center(q), near, 0, state.damageChunks, state.airspace)) return true
  }
  return false
}

function fracture(state, impact, at, amount, blocked, kind) {
  const ev = {
    type: 'fracture', id: impact.p.id, target: at.id, weapon: impact.weapon,
    x: at.x, y: at.y, z: at.z, amount, blocked
  }
  if (kind) ev.kind = kind
  state.events.push(ev)
}

export function resolveStructures(state, impacts) {
  if (!impacts.length) return
  // Evaluate every shield before changing its line of sight.
  for (const impact of impacts) {
    impact.power = Math.max(1, Math.round(impact.power * resistance(impact) * (covered(state, impact) ? .3 : 1)))
  }
  const failures = []
  let emitted = 0
  for (const impact of impacts) {
    const { hit, power } = impact
    const before = chunkDamage(state.damageChunks, hit.id)
    const rows = state.damageChunks
    const broken = applyDamage(state, hit.id, power, impact)
    // The actual tree and shadow topple from the shared timestamp. Emit a
    // lightweight tree fracture cue so audio/VFX play wood snap & leaf burst
    // without spawning masonry particles or competing collapse bounds.
    if(hit.kind==='tree'){
      if(emitted<eventLimit){
        fracture(state,impact,hit,0,broken.includes(hit.id)?0:1,'tree')
        emitted++
      }
      continue
    }
    const amount = chunkDamage(state.damageChunks, hit.id) - before || (rows !== state.damageChunks ? power : 0)
    if (amount > 0 && emitted < eventLimit) {
      fracture(state, impact, hit, amount, broken.includes(hit.id) ? 0 : 1)
      emitted++
    }
    for (const id of broken) {
      if (id !== hit.id) failures.push({ impact, id })
    }
  }
  // The ledger records every failed cell. Bound only transient debris
  // cues, and reserve priority for actual points of impact while keeping
  // the bottom-to-top endpoints for every collapsing building.
  const samples = Math.min(failures.length, eventLimit - emitted)
  if (samples > 0) {
    const picked = new Set()
    const spans = new Map()
    for (let i = 0; i < failures.length; i++) {
      const building = chunkById(failures[i].id)?.building ?? 0
      const span = spans.get(building)
      if (!span) spans.set(building, [i, i])
      else span[1] = i
    }
    for (const [lo, hi] of spans.values()) {
      if (picked.size < samples) picked.add(lo)
      if (picked.size < samples) picked.add(hi)
    }
    for (let i = 0; i < samples && picked.size < samples; i++) {
      picked.add(Math.round(i * (failures.length - 1) / Math.max(1, samples - 1)))
    }
    const ordered = [...picked].sort((a, b) => a - b)
    for (const index of ordered) {
      const { impact, id } = failures[index]
      const post = impact.hit.subkind === 'pier' && chunkById(impact.hit.id)
      const at = post ? { id, x: post.x, y: post.crown, z: post.z } : chunkById(id)
      fracture(state, impact, at, 0, 0)
    }
  }
  if (failures.length) {
    registerCollapseHazards(state, failures)
    scheduleDominoes(state, failures)
  }
}
