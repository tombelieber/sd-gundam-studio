import { chunkById, gridForId, gridOf } from './chunk-layout.mjs'
import { applyDamage, chunkDamage, damagedGrid } from './destruction.mjs'
import { damageRow } from './impact-body.mjs'
import { channels } from './impact-channel.mjs'
import { sectionLost } from './impact-support.mjs'
import { orientation } from './lm-survey.mjs'
import { nearBuildings } from './skyline-collision.mjs'

export const MAX_DOMINO_DEPTH = 2
export const MAX_PENDING_DOMINOES = 16
export const DOMINO_REACH_RATIO = 0.72
export const DOMINO_MIN_ETA = 1.4
export const DOMINO_MAX_ETA = 3.4

const TOWER_GRAVITY = 9.81
const DOMINO_WEAPON = 4
const EVENT_LIMIT = 32
const MIN_COLLAPSE_LAYERS = 2
const MIN_COLLAPSE_HEIGHT = 10
const MIN_TARGET_HEIGHT = 10
const MIN_TARGET_AREA = 16
const COLLAPSE_ENERGY_RATIO = 0.45
const MAX_FIRED_HISTORY = 64
const TAU = 2 * Math.PI

const dominoStates = new WeakMap()
const sweepScratch = []
const clipA = new Float64Array(4)
const clipB = new Float64Array(4)
const clipOut = { minA: Infinity, maxA: -Infinity }

// Match fx-shapes.mjs seed() bit-for-bit without importing three on the server.
function seed(n) {
  let bits = Math.imul(n + 324199, 0x5bd1e995)
  bits = Math.imul(bits ^ (bits >>> 13), 0x85ebca6b)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

// Match destruction.mjs supportedCell / demolition-effects-tower.mjs cellStanding.
function cellStanding(g, id, damage) {
  const row = damageRow(damage, id)
  if (!row || row[1] < g.hp) return true
  return !!row[2] && !g.site.kind && !sectionLost(chunkById(id), row[2])
}

function footprint(g) {
  const site = g.landmark
  if (site) {
    const { cos, sin } = orientation(site)
    return { x: site.x, z: site.z, width: site.w, depth: site.d, yaw: Math.atan2(sin, cos) }
  }
  const width = g.cw * g.nx, depth = g.cd * g.nz
  return { x: g.left + width * .5, z: g.back + depth * .5, width, depth, yaw: 0 }
}

// Deterministic fall direction matching demolition-effects-tower.mjs tilt() 100%.
export function dominoLeanAngle(g, fullStart, damage) {
  const { x, z } = footprint(g)
  const first = g.base + Math.max(0, fullStart - 1) * g.stride
  let u = 0, v = 0
  for (let i = 0; i < g.stride; i++) {
    if (g.columns?.[i] === 0) continue
    if (cellStanding(g, first + i, damage)) continue
    const row = damageRow(damage, first + i)
    const c = chunkById(first + i)
    if (!c) continue
    if (row?.[2]) {
      for (const a of channels(c, row[2])) {
        u += (a.x - x) * a.radius ** 2
        v += (a.z - z) * a.radius ** 2
      }
    } else {
      u += c.x - x
      v += c.z - z
    }
  }
  return Math.hypot(u, v) > .02 ? Math.atan2(v, u) : TAU * seed(g.id + 751)
}

function layerStanding(g, layer, damage) {
  const base = g.base + layer * g.stride
  for (let i = 0; i < g.stride; i++) {
    if (g.columns?.[i] === 0) continue
    if (cellStanding(g, base + i, damage)) return true
  }
  return false
}

function hasStandingInBand(g, maxLayer, damage) {
  const top = Math.min(g.ny - 1, maxLayer)
  for (let layer = 0; layer <= top; layer++) {
    if (layerStanding(g, layer, damage)) return true
  }
  return false
}

// Match demolition-effects-tower.mjs full-footprint contiguous storey scan.
function fullCollapseSpan(g, firstId, lastId, damage) {
  const rawStart = Math.floor((firstId - g.base) / g.stride)
  const rawEnd = Math.floor((lastId - g.base) / g.stride)
  let fullStart = -1, fullLayers = 0
  for (let j = rawStart; j <= rawEnd; j++) {
    if (!layerStanding(g, j, damage)) {
      if (fullStart < 0) fullStart = j
      fullLayers++
    } else if (fullStart >= 0) break
  }
  if (fullLayers < MIN_COLLAPSE_LAYERS) return null
  return { fullStart, fullLayers }
}

// Clip an axis-aligned target slab against the oriented corridor strip
// |(q - origin) · perp| <= halfWidth and report its longitudinal [minA, maxA].
function clipBoxToStrip(ox, oz, dx, dz, hw, box, out) {
  const px = -dz, pz = dx
  const x0 = box.x - box.w * .5, x1 = box.x + box.w * .5
  const z0 = box.z - box.d * .5, z1 = box.z + box.d * .5
  let allPos = true, allNeg = true
  for (let i = 0; i < 4; i++) {
    const rx = (i === 1 || i === 2 ? x1 : x0) - ox
    const rz = (i >= 2 ? z1 : z0) - oz
    const av = rx * dx + rz * dz
    const bv = rx * px + rz * pz
    clipA[i] = av
    clipB[i] = bv
    if (bv <= hw) allPos = false
    if (bv >= -hw) allNeg = false
  }
  if (allPos || allNeg) {
    out.minA = Infinity
    out.maxA = -Infinity
    return false
  }
  let minA = Infinity, maxA = -Infinity
  for (let i = 0; i < 4; i++) {
    const b0 = clipB[i], a0 = clipA[i]
    if (b0 >= -hw && b0 <= hw) {
      if (a0 < minA) minA = a0
      if (a0 > maxA) maxA = a0
    }
    const j = (i + 1) & 3
    const b1 = clipB[j], a1 = clipA[j]
    if ((b0 - hw) * (b1 - hw) < 0) {
      const av = a0 + (a1 - a0) * ((hw - b0) / (b1 - b0))
      if (av < minA) minA = av
      if (av > maxA) maxA = av
    }
    if ((b0 + hw) * (b1 + hw) < 0) {
      const av = a0 + (a1 - a0) * ((-hw - b0) / (b1 - b0))
      if (av < minA) minA = av
      if (av > maxA) maxA = av
    }
  }
  out.minA = minA
  out.maxA = maxA
  return minA <= maxA
}

function strikeElevation(baseY, collapsedHeight, entryDist, target) {
  const clamped = Math.min(collapsedHeight, Math.max(0, entryDist))
  const arcY = baseY + Math.sqrt(Math.max(0, collapsedHeight * collapsedHeight - clamped * clamped))
  return Math.min(target.site.h, arcY)
}

// Match demolition-effects-tower.mjs hinge + 1G drop physics (demolition-effects-body.mjs).
function impactEta(source, collapsedHeight, baseY, srcFwd, entryDist, strikeY) {
  const totalH = Math.max(source.ch, collapsedHeight)
  const hinge = Math.min(1.02, Math.max(.72, .60 + .042 * Math.sqrt(totalH) + .05 * seed(source.id + 47)))
  const gap = Math.max(0, entryDist - srcFwd)
  const verticalDrop = Math.max(0, baseY + collapsedHeight * .62 - strikeY)
  const dropDist = Math.max(1.8, gap * .52 + verticalDrop * .35)
  const raw = hinge + Math.sqrt(2 * dropDist / TOWER_GRAVITY)
  return Math.max(DOMINO_MIN_ETA, Math.min(DOMINO_MAX_ETA, raw))
}

// Trace a collapsing tall building's footprint sweep out to 0.72 * collapsedHeight
// along its exact deterministic lean vector to find the FIRST standing neighbor.
export function dominoTarget(g, fullStart, fullLayers, damage, airspace = null) {
  if (!g || g.site.kind || g.ny < 4 || g.landmark?.key === 'wheel') return null
  const collapsedHeight = fullLayers * g.ch
  if (collapsedHeight < MIN_COLLAPSE_HEIGHT) return null
  const baseY = g.ground + fullStart * g.ch
  const reach = DOMINO_REACH_RATIO * collapsedHeight
  const fp = footprint(g)
  const angle = dominoLeanAngle(g, fullStart, damage)
  const dx = Math.cos(angle), dz = Math.sin(angle)
  const px = -dz, pz = dx
  const cosY = Math.cos(fp.yaw), sinY = Math.sin(fp.yaw)
  const srcFwd = Math.abs(cosY * dx - sinY * dz) * fp.width * .5 +
    Math.abs(sinY * dx + cosY * dz) * fp.depth * .5
  const srcLat = Math.abs(cosY * px - sinY * pz) * fp.width * .5 +
    Math.abs(sinY * px + cosY * pz) * fp.depth * .5
  const hw = srcLat * .85
  const midX = fp.x + dx * reach * .5
  const midZ = fp.z + dz * reach * .5
  const queryRadius = Math.hypot(reach * .5, hw) + 1
  const near = nearBuildings(midX, midZ, queryRadius, sweepScratch)
  const minRoof = Math.max(baseY, g.ground + g.ch)
  let best = null, bestDist = Infinity, bestStrikeY = 0, bestMaxLayer = 0
  for (let k = 0; k < near.length; k++) {
    const box = near[k]
    if (airspace?.peak && box.peakProxy) continue
    if (airspace?.peakHomes && box.peakHomesProxy) continue
    const ng = gridOf(box)
    if (!ng || ng.id === g.id || ng.site.kind) continue
    if (ng.ny < 2 || ng.site.h - ng.ground < MIN_TARGET_HEIGHT) continue
    if (ng.site.h <= minRoof) continue
    const nfp = footprint(ng)
    if (!ng.landmark && nfp.width * nfp.depth < MIN_TARGET_AREA) continue
    const centerAlong = (nfp.x - fp.x) * dx + (nfp.z - fp.z) * dz
    if (centerAlong <= 1) continue
    if (!clipBoxToStrip(fp.x, fp.z, dx, dz, hw, box, clipOut)) continue
    if (clipOut.maxA <= 0 || clipOut.minA > reach) continue
    const entryDist = Math.max(0, clipOut.minA)
    if (entryDist >= bestDist) continue
    const strikeY = strikeElevation(baseY, collapsedHeight, entryDist, ng)
    const maxLayer = Math.min(ng.ny - 1, Math.max(0, Math.floor((strikeY - ng.ground) / ng.ch)))
    if (!hasStandingInBand(ng, maxLayer, damage)) continue
    bestDist = entryDist
    best = ng
    bestStrikeY = strikeY
    bestMaxLayer = maxLayer
  }
  if (!best) return null
  const eta = impactEta(g, collapsedHeight, baseY, srcFwd, bestDist, bestStrikeY)
  return {
    target: best,
    angle,
    dx,
    dz,
    entryDist: bestDist,
    strikeY: bestStrikeY,
    maxLayer: bestMaxLayer,
    eta,
    collapsedHeight,
    baseY
  }
}

function getQueue(state, create = false) {
  let q = dominoStates.get(state)
  if (!q && create) {
    q = { pending: [], fired: new Map(), lastTime: state.time ?? 0, lastPrune: state.time ?? 0 }
    dominoStates.set(state, q)
  }
  return q
}

function pairKey(sourceId, targetId) {
  return sourceId * 1_048_576 + targetId
}

function pruneFired(q, damage) {
  for (const [key, rec] of q.fired) {
    if (!damagedGrid(damage, rec.source) || layerStanding(rec.source, rec.sourceStart, damage)) {
      q.fired.delete(key)
    }
  }
  if (q.fired.size >= MAX_FIRED_HISTORY) {
    const drop = q.fired.size - MAX_FIRED_HISTORY + 1
    let removed = 0
    for (const key of q.fired.keys()) {
      q.fired.delete(key)
      if (++removed >= drop) break
    }
  }
}

export function clearDominoes(state) {
  const q = state && dominoStates.get(state)
  if (!q) return
  q.pending.length = 0
  q.fired.clear()
  q.lastTime = state.time ?? 0
  q.lastPrune = q.lastTime
}

export function pendingDominoes(state) {
  const q = state && dominoStates.get(state)
  if (!q || !q.pending.length) return []
  return q.pending.map(e => ({
    sourceId: e.source.id,
    targetId: e.target.id,
    depth: e.depth,
    at: e.at,
    eta: e.eta,
    angle: e.angle,
    entryDist: e.entryDist,
    strikeY: e.strikeY,
    maxLayer: e.maxLayer
  }))
}

// Schedule delayed building-to-building domino impacts for any tall buildings
// that just underwent a full-footprint structural collapse in `failures`.
export function scheduleDominoes(state, failures, depth = 1) {
  if (!state || !failures?.length || depth > MAX_DOMINO_DEPTH) return 0
  const damage = state.damageChunks
  if (!damage?.length) return 0
  const grouped = new Map()
  for (let i = 0; i < failures.length; i++) {
    const item = failures[i]
    const id = item.id
    const g = gridForId(id)
    if (!g || g.site.kind || g.ny < 4 || g.landmark?.key === 'wheel') continue
    const rec = grouped.get(g.id)
    if (!rec) {
      grouped.set(g.id, { g, firstId: id, lastId: id, impact: item.impact })
    } else {
      if (id < rec.firstId) rec.firstId = id
      if (id > rec.lastId) rec.lastId = id
    }
  }
  if (!grouped.size) return 0
  const q = getQueue(state, true)
  const now = state.time ?? 0
  if (now < q.lastTime - 1e-6) {
    q.pending.length = 0
    q.fired.clear()
    q.lastPrune = now
  }
  q.lastTime = now
  let scheduled = 0
  for (const { g, firstId, lastId, impact } of grouped.values()) {
    if (q.pending.length >= MAX_PENDING_DOMINOES) break
    const span = fullCollapseSpan(g, firstId, lastId, damage)
    if (!span) continue
    const hit = dominoTarget(g, span.fullStart, span.fullLayers, damage, state.airspace)
    if (!hit) continue
    const key = pairKey(g.id, hit.target.id)
    if (q.fired.has(key)) continue
    if (q.fired.size >= MAX_FIRED_HISTORY) pruneFired(q, damage)
    q.fired.set(key, { source: g, sourceStart: span.fullStart })
    const ownerId = Number.isInteger(impact?.p?.id) ? impact.p.id : 0
    q.pending.push({
      source: g,
      target: hit.target,
      sourceStart: span.fullStart,
      sourceGround: g.ground,
      collapsedHeight: hit.collapsedHeight,
      angle: hit.angle,
      dx: hit.dx,
      dz: hit.dz,
      entryDist: hit.entryDist,
      strikeY: hit.strikeY,
      maxLayer: hit.maxLayer,
      eta: hit.eta,
      at: now + hit.eta,
      depth,
      ownerId
    })
    scheduled++
  }
  return scheduled
}

function struckFacePoint(c, dx, dz) {
  if (Math.abs(dx) >= Math.abs(dz)) {
    return { id: c.id, x: c.x - Math.sign(dx || 1) * c.w * .5, y: c.y, z: c.z }
  }
  return { id: c.id, x: c.x, y: c.y, z: c.z - Math.sign(dz || 1) * c.d * .5 }
}

function emitFracture(events, ownerId, at, amount, blocked) {
  events.push({
    type: 'fracture',
    id: ownerId,
    target: at.id,
    weapon: DOMINO_WEAPON,
    x: at.x,
    y: at.y,
    z: at.z,
    amount,
    blocked
  })
}

function applyDominoImpact(state, entry, directHits, secondaryFailures, nextChain) {
  const damage = state.damageChunks
  // Abort if source was repaired/reset or target is already collapsed in the struck band.
  if (layerStanding(entry.source, entry.sourceStart, damage)) return false
  const ng = entry.target
  if (!hasStandingInBand(ng, entry.maxLayer, damage)) return false

  const preferredLayer = Math.min(
    entry.maxLayer,
    Math.max(0, Math.floor((Math.max(ng.ground, entry.sourceGround) - ng.ground) / ng.ch))
  )
  let impactLayer = -1
  for (let l = preferredLayer; l <= entry.maxLayer; l++) {
    if (layerStanding(ng, l, damage)) { impactLayer = l; break }
  }
  if (impactLayer < 0) {
    for (let l = 0; l < preferredLayer; l++) {
      if (layerStanding(ng, l, damage)) { impactLayer = l; break }
    }
  }
  if (impactLayer < 0) return false

  const nfp = footprint(ng)
  const cols = []
  let totalCols = 0
  for (let i = 0; i < ng.stride; i++) {
    if (ng.columns?.[i] === 0) continue
    totalCols++
    const id = ng.base + impactLayer * ng.stride + i
    if (!cellStanding(ng, id, damage)) continue
    const c = chunkById(id)
    if (!c) continue
    const proj = (c.x - nfp.x) * entry.dx + (c.z - nfp.z) * entry.dz
    cols.push({ col: i, proj })
  }
  if (!cols.length) return false
  cols.sort((a, b) => a.proj - b.proj)

  const targetHeight = Math.max(ng.ch, ng.site.h - ng.ground)
  const energyRatio = entry.collapsedHeight / targetHeight
  const fullShear = energyRatio >= COLLAPSE_ENERGY_RATIO
  const impact = { p: { id: entry.ownerId }, weapon: DOMINO_WEAPON, pressure: true }
  const targets = []
  if (fullShear) {
    // Heavy skyscraper impact shears across the struck bearing piers so the
    // neighbor crosses its structural threshold and launches a 4-phase collapse.
    for (let i = 0; i < cols.length; i++) {
      targets.push({ id: ng.base + impactLayer * ng.stride + cols[i].col, power: ng.hp })
    }
  } else {
    // Lighter impact shatters the near-side facade without collapsing a much
    // larger tower on its own (unless already weakened by prior battle damage).
    const faceCount = totalCols >= 2 ? Math.max(1, Math.floor(totalCols / 2)) : 1
    const power = totalCols >= 2 ? ng.hp : Math.max(1, Math.round(ng.hp * Math.min(.85, energyRatio * 1.6)))
    const topFaceLayer = Math.min(entry.maxLayer, impactLayer + 2)
    for (let l = impactLayer; l <= topFaceLayer; l++) {
      for (let i = 0; i < Math.min(faceCount, cols.length); i++) {
        targets.push({ id: ng.base + l * ng.stride + cols[i].col, power })
      }
    }
  }

  let anyDamage = false
  const entrySecondary = []
  for (let i = 0; i < targets.length; i++) {
    const { id, power } = targets[i]
    const before = chunkDamage(state.damageChunks, id)
    const rows = state.damageChunks
    const broken = applyDamage(state, id, power, impact)
    const amount = chunkDamage(state.damageChunks, id) - before || (rows !== state.damageChunks ? power : 0)
    if (amount > 0) {
      anyDamage = true
      const c = chunkById(id)
      if (c) {
        directHits.push({
          ownerId: entry.ownerId,
          at: struckFacePoint(c, entry.dx, entry.dz),
          amount,
          blocked: broken.includes(id) ? 0 : 1
        })
      }
    }
    for (let k = 0; k < broken.length; k++) {
      const bid = broken[k]
      if (bid !== id) {
        const fail = { impact, id: bid }
        secondaryFailures.push(fail)
        entrySecondary.push(fail)
      }
    }
  }
  if (entrySecondary.length && entry.depth < MAX_DOMINO_DEPTH) {
    nextChain.push({ failures: entrySecondary, depth: entry.depth + 1 })
  }
  return anyDamage
}

function flushDominoEvents(state, directHits, secondaryFailures) {
  const events = state.events
  if (!events || (!directHits.length && !secondaryFailures.length)) return
  let existingFractures = 0
  for (let i = 0; i < events.length; i++) {
    if (events[i].type === 'fracture') existingFractures++
  }
  const budget = Math.max(0, EVENT_LIMIT - existingFractures)
  if (!budget) return

  const spans = new Map()
  for (let i = 0; i < secondaryFailures.length; i++) {
    const building = chunkById(secondaryFailures[i].id)?.building ?? 0
    const span = spans.get(building)
    if (!span) spans.set(building, [i, i])
    else span[1] = i
  }
  const reserve = Math.min(budget, spans.size * 2)
  const directLimit = Math.min(directHits.length, budget - reserve)
  let emitted = 0
  for (let i = 0; i < directLimit; i++) {
    const h = directHits[i]
    emitFracture(events, h.ownerId, h.at, h.amount, h.blocked)
    emitted++
  }

  const samples = Math.min(secondaryFailures.length, budget - emitted)
  if (samples > 0) {
    const picked = new Set()
    for (const [lo, hi] of spans.values()) {
      if (picked.size < samples) picked.add(lo)
      if (picked.size < samples) picked.add(hi)
    }
    for (let i = 0; i < samples && picked.size < samples; i++) {
      picked.add(Math.round(i * (secondaryFailures.length - 1) / Math.max(1, samples - 1)))
    }
    const ordered = [...picked].sort((a, b) => a - b)
    for (let i = 0; i < ordered.length; i++) {
      const { impact, id } = secondaryFailures[ordered[i]]
      const at = chunkById(id)
      if (at) emitFracture(events, impact.p.id, at, 0, 0)
    }
  }
}

// Execute any due delayed domino impacts once per simulation step.
// Fast-paths to a single WeakMap check when no dominoes are pending.
export function stepDominoes(state) {
  if (!state) return 0
  const q = dominoStates.get(state)
  if (!q) return 0
  const now = state.time ?? 0
  const damage = state.damageChunks
  if (!damage?.length || now < q.lastTime - 1e-6) {
    q.pending.length = 0
    q.fired.clear()
    q.lastTime = now
    q.lastPrune = now
    return 0
  }
  q.lastTime = now
  if (q.fired.size && now - q.lastPrune >= 1) {
    q.lastPrune = now
    pruneFired(q, damage)
  }
  if (!q.pending.length) return 0

  let due = null
  let keep = 0
  for (let i = 0; i < q.pending.length; i++) {
    const entry = q.pending[i]
    if (now + 1e-9 >= entry.at) {
      ;(due ??= []).push(entry)
    } else {
      q.pending[keep++] = entry
    }
  }
  if (!due) return 0
  q.pending.length = keep

  const directHits = []
  const secondaryFailures = []
  const nextChain = []
  let firedCount = 0
  for (let i = 0; i < due.length; i++) {
    if (applyDominoImpact(state, due[i], directHits, secondaryFailures, nextChain)) {
      firedCount++
    }
  }
  flushDominoEvents(state, directHits, secondaryFailures)
  for (let i = 0; i < nextChain.length; i++) {
    scheduleDominoes(state, nextChain[i].failures, nextChain[i].depth)
  }
  return firedCount
}
