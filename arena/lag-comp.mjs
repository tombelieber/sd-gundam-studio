// Bounded 250ms SoA hitbox history ring buffer for server-side lag compensation
// and sub-tick hit detection. Zero external dependencies, zero per-frame object
// allocations on hot record/sample paths.

export const MAX_REWIND_MS = 250
export const DEFAULT_HISTORY_CAPACITY = 64
export const DEFAULT_MAX_SLOTS = 128
export const DEFAULT_ID_TABLE_SIZE = 256
export const DEFAULT_INTERP_DELAY_MS = 0
export const DEFAULT_MAX_SUBTICK_MS = 100
export const DEFAULT_TELEPORT_BASE = 8
export const DEFAULT_TELEPORT_SPEED = 110

// Shared authoritative hitbox geometry (mirrors sim-aim.mjs & sim-flight.mjs).
export const BODY_RADIUS = 0.92
export const BODY_HEIGHT = 3.2
export const BODY_CENTER_Y = 1.6
export const HEAD_CENTER_Y = 2.25
export const HIT_RAY_BASE_TOL = 1.45
export const HIT_RAY_DIST_TOL = 0.014
export const SNIPER_BODY_BASE_TOL = 1.55
export const SNIPER_BODY_DIST_TOL = 0.0045
export const SNIPER_CRIT_BASE_TOL = 0.78
export const SNIPER_CRIT_DIST_TOL = 0.00095

export const LAG_OK = ''
export const LAG_REASON_INVALID = 'invalid'
export const LAG_REASON_MISSING = 'missing'
export const LAG_REASON_FUTURE = 'future'
export const LAG_REASON_EXPIRED = 'expired'
export const LAG_REASON_BEFORE_HISTORY = 'before_history'
export const LAG_REASON_DISCONTINUITY = 'discontinuity'
export const LAG_REASON_DEAD = 'dead'

const FLAG_ALIVE = 1
const FLAG_DASHING = 2

const isPow2 = n => Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0
const finiteOr = (v, fallback) => Number.isFinite(v) ? v : fallback

function makeSampleScratch() {
  return {
    valid: false,
    reason: LAG_OK,
    id: -1,
    timeMs: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    radius: BODY_RADIUS,
    bodyHeight: BODY_HEIGHT,
    centerY: BODY_CENTER_Y,
    headY: HEAD_CENTER_Y,
    guard: 0,
    dashing: false,
    shield: 0,
    invuln: 0,
    team: 0,
    role: 0,
    deaths: 0,
    epoch: 0
  }
}

function makeTargetScratch() {
  return {
    x: 0,
    y: 0,
    z: 0,
    radius: BODY_RADIUS,
    bodyHeight: BODY_HEIGHT,
    centerY: BODY_CENTER_Y,
    headY: HEAD_CENTER_Y,
    rewound: false,
    reason: LAG_OK
  }
}

function clearSample(out, reason, id = -1) {
  out.valid = false
  out.reason = reason
  out.id = id
  return false
}

function lerpAngle(a, b, t) {
  const diff = b - a
  const yaw = a + Math.atan2(Math.sin(diff), Math.cos(diff)) * t
  return yaw > Math.PI || yaw < -Math.PI ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : yaw
}

function lookupSlot(history, entityId) {
  if (!Number.isInteger(entityId) || entityId < 0) return -1
  if (entityId < history.idTableSize) return history.idToSlot[entityId]
  return history.extraIdToSlot ? (history.extraIdToSlot.get(entityId) ?? -1) : -1
}

function setSlotMapping(history, entityId, slot) {
  if (entityId < history.idTableSize) {
    history.idToSlot[entityId] = slot
  } else if (slot === -1) {
    history.extraIdToSlot?.delete(entityId)
  } else {
    ;(history.extraIdToSlot ??= new Map()).set(entityId, slot)
  }
}

function allocateSlot(history, entityId) {
  const existing = lookupSlot(history, entityId)
  if (existing !== -1) return existing

  const { maxSlots, slotEntityId, slotLastTime, slotHead, slotCount, slotEpoch } = history
  let slot = -1
  let oldestSlot = 0
  let oldestTime = Infinity

  for (let s = 0; s < maxSlots; s++) {
    if (slotEntityId[s] === -1) {
      slot = s
      break
    }
    const t = slotLastTime[s]
    if (t < oldestTime) {
      oldestTime = t
      oldestSlot = s
    }
  }

  if (slot === -1) {
    slot = oldestSlot
    const evictedId = slotEntityId[slot]
    if (evictedId !== -1) setSlotMapping(history, evictedId, -1)
    history.evictions++
  }

  slotEntityId[slot] = entityId
  slotHead[slot] = 0
  slotCount[slot] = 0
  slotLastTime[slot] = -1
  slotEpoch[slot] = (slotEpoch[slot] + 1) >>> 0
  setSlotMapping(history, entityId, slot)
  return slot
}

function readLatestIndex(history, slot) {
  return (history.slotHead[slot] + history.slotCount[slot] - 1) & history.mask
}

function checkTeleport(history, ax, ay, az, bx, by, bz, dtMs) {
  const dtSec = dtMs > 0 ? dtMs * 0.001 : 0
  const allowed = history.teleportBase + history.teleportSpeed * dtSec
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  return dx * dx + dy * dy + dz * dz > allowed * allowed
}

function resolveAlive(sample) {
  if (sample.vacant) return false
  if (sample.alive !== undefined) return !!sample.alive
  if (Number.isFinite(sample.hp)) return sample.hp > 0
  return true
}

function resolveGuard(sample) {
  const g = sample.guard
  return Number.isInteger(g) && g >= 1 && g <= 3 ? g : 0
}

function resolveDeaths(sample) {
  const d = sample.deaths
  return Number.isInteger(d) && d >= 0 ? d : 0
}

function resolveTeam(sample) {
  return Number.isInteger(sample.team) ? sample.team : 0
}

function resolveRole(sample) {
  return Number.isInteger(sample.role) ? sample.role : 0
}

/**
 * Clamp lag-compensation rewind window to [0, min(maxRewindMs, 250)].
 * Formula: clamp(rttMs / 2 + interpDelayMs - subTickOffsetMs, 0, cap)
 * Non-finite and negative inputs are sanitized so callers cannot produce
 * NaN or future-timestamp rewinds.
 */
export function computeRewindMs(
  rttMs,
  interpDelayMs = DEFAULT_INTERP_DELAY_MS,
  subTickOffsetMs = 0,
  maxRewindMs = MAX_REWIND_MS,
  maxSubTickMs = DEFAULT_MAX_SUBTICK_MS
) {
  const cap = Number.isFinite(maxRewindMs) && maxRewindMs > 0
    ? (maxRewindMs < MAX_REWIND_MS ? maxRewindMs : MAX_REWIND_MS)
    : MAX_REWIND_MS
  const subCap = Number.isFinite(maxSubTickMs) && maxSubTickMs > 0 ? maxSubTickMs : DEFAULT_MAX_SUBTICK_MS
  const rtt = Number.isFinite(rttMs) && rttMs > 0 ? rttMs : 0
  const interp = Number.isFinite(interpDelayMs) && interpDelayMs > 0 ? interpDelayMs : 0
  const sub = Number.isFinite(subTickOffsetMs) && subTickOffsetMs > 0
    ? (subTickOffsetMs < subCap ? subTickOffsetMs : subCap)
    : 0
  const raw = rtt * 0.5 + interp - sub
  if (!Number.isFinite(raw) || raw <= 0) return 0
  return raw >= cap ? cap : raw
}

/**
 * Resolve the clamped historical timestamp for a shot fired at nowMs.
 * Returns NaN if nowMs is invalid/negative.
 */
export function resolveRewindTimeMs(
  nowMs,
  rttMs,
  interpDelayMs = DEFAULT_INTERP_DELAY_MS,
  subTickOffsetMs = 0,
  maxRewindMs = MAX_REWIND_MS,
  maxSubTickMs = DEFAULT_MAX_SUBTICK_MS
) {
  if (!Number.isFinite(nowMs) || nowMs < 0) return NaN
  const rewindMs = computeRewindMs(rttMs, interpDelayMs, subTickOffsetMs, maxRewindMs, maxSubTickMs)
  const target = nowMs - rewindMs
  return target > 0 ? target : 0
}

/**
 * Allocate a bounded SoA hitbox history ring buffer.
 * Uses power-of-two capacity per slot with contiguous TypedArray columns and
 * pre-allocated scratch structs to eliminate per-frame heap allocations.
 */
export function createLagComp(options = {}) {
  const maxSlots = options.maxSlots ?? DEFAULT_MAX_SLOTS
  const capacity = options.capacity ?? DEFAULT_HISTORY_CAPACITY
  const idTableSize = options.idTableSize ?? DEFAULT_ID_TABLE_SIZE

  if (!Number.isInteger(maxSlots) || maxSlots < 1) {
    throw new RangeError('lag-comp maxSlots must be a positive integer')
  }
  if (!isPow2(capacity)) {
    throw new RangeError('lag-comp capacity must be a power of two >= 2')
  }
  if (!Number.isInteger(idTableSize) || idTableSize < 1) {
    throw new RangeError('lag-comp idTableSize must be a positive integer')
  }

  const rawMaxRewind = options.maxRewindMs
  const maxRewindMs = Number.isFinite(rawMaxRewind) && rawMaxRewind > 0
    ? (rawMaxRewind < MAX_REWIND_MS ? rawMaxRewind : MAX_REWIND_MS)
    : MAX_REWIND_MS
  const interpDelayMs = Number.isFinite(options.interpDelayMs) && options.interpDelayMs > 0
    ? options.interpDelayMs
    : DEFAULT_INTERP_DELAY_MS
  const maxSubTickMs = Number.isFinite(options.maxSubTickMs) && options.maxSubTickMs > 0
    ? options.maxSubTickMs
    : DEFAULT_MAX_SUBTICK_MS
  const teleportBase = Number.isFinite(options.teleportBase) && options.teleportBase >= 0
    ? options.teleportBase
    : DEFAULT_TELEPORT_BASE
  const teleportSpeed = Number.isFinite(options.teleportSpeed) && options.teleportSpeed >= 0
    ? options.teleportSpeed
    : DEFAULT_TELEPORT_SPEED

  const total = maxSlots * capacity
  const idToSlot = new Int32Array(idTableSize)
  idToSlot.fill(-1)
  const slotEntityId = new Int32Array(maxSlots)
  slotEntityId.fill(-1)
  const slotLastTime = new Float64Array(maxSlots)
  slotLastTime.fill(-1)
  const pilotRtt = new Float64Array(idTableSize)
  pilotRtt.fill(NaN)

  const history = {
    maxSlots,
    capacity,
    mask: capacity - 1,
    idTableSize,
    maxRewindMs,
    interpDelayMs,
    maxSubTickMs,
    teleportBase,
    teleportSpeed,
    trustInputRtt: !!options.trustInputRtt,
    evictions: 0,

    // Entity-id -> slot mapping and per-slot ring metadata
    idToSlot,
    extraIdToSlot: null,
    slotEntityId,
    slotHead: new Int32Array(maxSlots),
    slotCount: new Int32Array(maxSlots),
    slotLastTime,
    slotEpoch: new Uint32Array(maxSlots),

    // Server-authoritative RTT per entity id (ms; NaN = unset)
    pilotRtt,
    extraPilotRtt: null,

    // Contiguous SoA history columns (indexed by slot * capacity + ringIdx)
    timeMs: new Float64Array(total),
    x: new Float32Array(total),
    y: new Float32Array(total),
    z: new Float32Array(total),
    vx: new Float32Array(total),
    vy: new Float32Array(total),
    vz: new Float32Array(total),
    yaw: new Float32Array(total),
    pitch: new Float32Array(total),
    radius: new Float32Array(total),
    bodyHeight: new Float32Array(total),
    centerY: new Float32Array(total),
    headY: new Float32Array(total),
    shield: new Float32Array(total),
    invuln: new Float32Array(total),
    epoch: new Uint32Array(total),
    deaths: new Uint32Array(total),
    team: new Int32Array(total),
    role: new Uint8Array(total),
    guard: new Uint8Array(total),
    flags: new Uint8Array(total),

    // Pre-allocated scratch buffers (zero per-frame heap churn)
    scratch: makeSampleScratch(),
    query: null
  }

  history.query = {
    history,
    shooterId: -1,
    nowMs: 0,
    rewindMs: 0,
    targetTimeMs: 0,
    hasHitPos: false,
    hitX: 0,
    hitY: 0,
    hitZ: 0,
    targetScratch: makeTargetScratch(),
    originScratch: { x: 0, y: 0, z: 0 },
    bodyScratch: { x: 0, y: 0, z: 0 },
    dirScratch: { x: 0, y: 0, z: 0 }
  }

  return history
}

/**
 * Record server-measured RTT (ms) for a pilot seat/entity.
 * Negative or non-finite values clear the stored RTT (treated as unset).
 */
export function setPilotRtt(history, entityId, rttMs) {
  if (!history || !Number.isInteger(entityId) || entityId < 0) return false
  const clean = Number.isFinite(rttMs) && rttMs >= 0 ? rttMs : NaN
  if (entityId < history.idTableSize) {
    history.pilotRtt[entityId] = clean
  } else if (Number.isNaN(clean)) {
    history.extraPilotRtt?.delete(entityId)
  } else {
    ;(history.extraPilotRtt ??= new Map()).set(entityId, clean)
  }
  return !Number.isNaN(clean)
}

/**
 * Read server-measured RTT (ms) for a pilot, or NaN if unset.
 */
export function getPilotRtt(history, entityId) {
  if (!history || !Number.isInteger(entityId) || entityId < 0) return NaN
  if (entityId < history.idTableSize) return history.pilotRtt[entityId]
  return history.extraPilotRtt ? (history.extraPilotRtt.get(entityId) ?? NaN) : NaN
}

/**
 * Record a single pilot hitbox sample into the SoA ring buffer.
 * Rejects invalid/non-finite positions, negative or backward timestamps, and
 * automatically bumps the slot epoch on teleport, respawn, death, team or role
 * discontinuities so rewind queries can never cross them.
 */
export function recordPilot(history, entityId, sample, timeMs) {
  if (!history || !sample || !Number.isInteger(entityId) || entityId < 0) return false
  if (!Number.isFinite(timeMs) || timeMs < 0) return false
  if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y) || !Number.isFinite(sample.z)) {
    return false
  }

  const slot = allocateSlot(history, entityId)
  const { capacity, mask, slotHead, slotCount, slotLastTime, slotEpoch } = history
  const base = slot * capacity
  const count = slotCount[slot]

  const alive = resolveAlive(sample)
  const dashing = !!sample.dashing
  const flags = (alive ? FLAG_ALIVE : 0) | (dashing ? FLAG_DASHING : 0)
  const deaths = resolveDeaths(sample)
  const team = resolveTeam(sample)
  const role = resolveRole(sample)
  const guard = resolveGuard(sample)

  let epoch = slotEpoch[slot]
  let writeIdx

  if (count === 0) {
    slotHead[slot] = 0
    slotCount[slot] = 1
    writeIdx = base
  } else {
    const prevRingIdx = (slotHead[slot] + count - 1) & mask
    const prevIdx = base + prevRingIdx
    const prevTime = history.timeMs[prevIdx]
    if (timeMs < prevTime) return false

    const prevAlive = (history.flags[prevIdx] & FLAG_ALIVE) !== 0
    const prevDeaths = history.deaths[prevIdx]
    const prevTeam = history.team[prevIdx]
    const prevRole = history.role[prevIdx]
    const dtMs = timeMs - prevTime

    const discontinuity = sample.reset === true ||
      prevAlive !== alive ||
      prevDeaths !== deaths ||
      prevTeam !== team ||
      prevRole !== role ||
      (prevAlive && alive && checkTeleport(
        history,
        history.x[prevIdx], history.y[prevIdx], history.z[prevIdx],
        sample.x, sample.y, sample.z,
        dtMs
      ))

    if (discontinuity) {
      epoch = (epoch + 1) >>> 0
      slotEpoch[slot] = epoch
    }

    if (timeMs === prevTime) {
      writeIdx = prevIdx
    } else if (count < capacity) {
      writeIdx = base + ((slotHead[slot] + count) & mask)
      slotCount[slot] = count + 1
    } else {
      const head = slotHead[slot]
      writeIdx = base + head
      slotHead[slot] = (head + 1) & mask
    }
  }

  slotLastTime[slot] = timeMs
  history.timeMs[writeIdx] = timeMs
  history.x[writeIdx] = sample.x
  history.y[writeIdx] = sample.y
  history.z[writeIdx] = sample.z
  history.vx[writeIdx] = finiteOr(sample.vx, 0)
  history.vy[writeIdx] = finiteOr(sample.vy, 0)
  history.vz[writeIdx] = finiteOr(sample.vz, 0)
  history.yaw[writeIdx] = finiteOr(sample.yaw, 0)
  history.pitch[writeIdx] = finiteOr(sample.pitch, 0)
  history.radius[writeIdx] = Number.isFinite(sample.radius) && sample.radius > 0 ? sample.radius : BODY_RADIUS
  history.bodyHeight[writeIdx] = Number.isFinite(sample.bodyHeight) && sample.bodyHeight > 0 ? sample.bodyHeight : BODY_HEIGHT
  history.centerY[writeIdx] = Number.isFinite(sample.centerY) && sample.centerY > 0 ? sample.centerY : BODY_CENTER_Y
  history.headY[writeIdx] = Number.isFinite(sample.headY) && sample.headY > 0 ? sample.headY : HEAD_CENTER_Y
  history.shield[writeIdx] = Number.isFinite(sample.shield) && sample.shield > 0 ? sample.shield : 0
  history.invuln[writeIdx] = Number.isFinite(sample.invuln) && sample.invuln > 0 ? sample.invuln : 0
  history.epoch[writeIdx] = epoch
  history.deaths[writeIdx] = deaths
  history.team[writeIdx] = team
  history.role[writeIdx] = role
  history.guard[writeIdx] = guard
  history.flags[writeIdx] = flags
  return true
}

/**
 * Snapshot every active pilot in state.players at timeMs (defaults to state.time * 1000).
 * Vacant seats are evicted so stale history never leaks across room turnover.
 */
export function recordWorld(history, state, timeMs = state ? state.time * 1000 : NaN) {
  if (!history || !state || !Array.isArray(state.players)) return 0
  if (!Number.isFinite(timeMs) || timeMs < 0) return 0
  let recorded = 0
  const players = state.players
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (!p) continue
    if (p.vacant) {
      if (hasPilot(history, p.id)) evictPilot(history, p.id)
      continue
    }
    if (recordPilot(history, p.id, p, timeMs)) recorded++
  }
  return recorded
}

/**
 * Mark a life/position break for a pilot without evicting its slot.
 * Prevents any future rewind from crossing into samples recorded before the reset.
 */
export function resetPilot(history, entityId) {
  const slot = lookupSlot(history, entityId)
  if (slot === -1) return false
  history.slotEpoch[slot] = (history.slotEpoch[slot] + 1) >>> 0
  history.slotHead[slot] = 0
  history.slotCount[slot] = 0
  history.slotLastTime[slot] = -1
  return true
}

/**
 * Evict a pilot's slot mapping, ring data, and stored RTT.
 */
export function evictPilot(history, entityId) {
  if (!history || !Number.isInteger(entityId) || entityId < 0) return false
  setPilotRtt(history, entityId, NaN)
  const slot = lookupSlot(history, entityId)
  if (slot === -1) return false
  history.slotEntityId[slot] = -1
  history.slotHead[slot] = 0
  history.slotCount[slot] = 0
  history.slotLastTime[slot] = -1
  history.slotEpoch[slot] = (history.slotEpoch[slot] + 1) >>> 0
  setSlotMapping(history, entityId, -1)
  return true
}

/**
 * Clear all tracked pilot slots and RTT entries while retaining pre-allocated TypedArrays.
 */
export function clearLagComp(history) {
  if (!history) return
  history.idToSlot.fill(-1)
  history.extraIdToSlot?.clear()
  history.slotEntityId.fill(-1)
  history.slotHead.fill(0)
  history.slotCount.fill(0)
  history.slotLastTime.fill(-1)
  for (let s = 0; s < history.maxSlots; s++) {
    history.slotEpoch[s] = (history.slotEpoch[s] + 1) >>> 0
  }
  history.pilotRtt.fill(NaN)
  history.extraPilotRtt?.clear()
  history.evictions = 0
}

export function hasPilot(history, entityId) {
  return lookupSlot(history, entityId) !== -1
}

export function pilotSampleCount(history, entityId) {
  const slot = lookupSlot(history, entityId)
  return slot === -1 ? 0 : history.slotCount[slot]
}

/**
 * Return true if the pilot's live state exhibits a teleport, respawn, death,
 * team, or role discontinuity relative to the latest recorded history sample.
 */
export function isDiscontinuous(history, sample, timeMs) {
  if (!history || !sample || !Number.isInteger(sample.id) || sample.id < 0) return false
  const slot = lookupSlot(history, sample.id)
  if (slot === -1 || history.slotCount[slot] === 0) return false
  const idx = slot * history.capacity + readLatestIndex(history, slot)
  const prevAlive = (history.flags[idx] & FLAG_ALIVE) !== 0
  const alive = resolveAlive(sample)
  if (prevAlive !== alive) return true
  if (history.deaths[idx] !== resolveDeaths(sample)) return true
  if (history.team[idx] !== resolveTeam(sample)) return true
  if (history.role[idx] !== resolveRole(sample)) return true
  if (!alive) return false
  if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y) || !Number.isFinite(sample.z)) return true
  const dtMs = Number.isFinite(timeMs) ? Math.max(0, timeMs - history.timeMs[idx]) : 0
  return checkTeleport(
    history,
    history.x[idx], history.y[idx], history.z[idx],
    sample.x, sample.y, sample.z,
    dtMs
  )
}

function copySample(history, idx, entityId, out) {
  out.valid = true
  out.reason = LAG_OK
  out.id = entityId
  out.timeMs = history.timeMs[idx]
  out.x = history.x[idx]
  out.y = history.y[idx]
  out.z = history.z[idx]
  out.vx = history.vx[idx]
  out.vy = history.vy[idx]
  out.vz = history.vz[idx]
  out.yaw = history.yaw[idx]
  out.pitch = history.pitch[idx]
  out.radius = history.radius[idx]
  out.bodyHeight = history.bodyHeight[idx]
  out.centerY = history.centerY[idx]
  out.headY = history.headY[idx]
  out.guard = history.guard[idx]
  out.dashing = (history.flags[idx] & FLAG_DASHING) !== 0
  out.shield = history.shield[idx]
  out.invuln = history.invuln[idx]
  out.team = history.team[idx]
  out.role = history.role[idx]
  out.deaths = history.deaths[idx]
  out.epoch = history.epoch[idx]
  return true
}

/**
 * Sample an interpolated pilot hitbox at targetTimeMs into `out` (zero-alloc).
 * Returns true if a valid, continuous, alive, non-expired sample was written.
 * Otherwise writes out.valid = false + out.reason and returns false.
 */
export function samplePilot(history, entityId, targetTimeMs, out = history?.scratch, nowMs = undefined) {
  if (!history || !out) return false
  if (!Number.isInteger(entityId) || entityId < 0) return clearSample(out, LAG_REASON_INVALID, -1)
  if (!Number.isFinite(targetTimeMs) || targetTimeMs < 0) return clearSample(out, LAG_REASON_INVALID, entityId)

  const hasNow = nowMs !== undefined
  if (hasNow) {
    if (!Number.isFinite(nowMs) || nowMs < 0) return clearSample(out, LAG_REASON_INVALID, entityId)
    if (targetTimeMs > nowMs) return clearSample(out, LAG_REASON_FUTURE, entityId)
    if (nowMs - targetTimeMs > history.maxRewindMs + 1e-6) return clearSample(out, LAG_REASON_EXPIRED, entityId)
  }

  const slot = lookupSlot(history, entityId)
  if (slot === -1) return clearSample(out, LAG_REASON_MISSING, entityId)
  const count = history.slotCount[slot]
  if (count === 0) return clearSample(out, LAG_REASON_MISSING, entityId)

  const { capacity, mask, slotHead } = history
  const head = slotHead[slot]
  const base = slot * capacity
  const latestIdx = base + ((head + count - 1) & mask)
  const oldestIdx = base + head
  const latestTime = history.timeMs[latestIdx]
  const oldestTime = history.timeMs[oldestIdx]

  if (hasNow && nowMs - latestTime > history.maxRewindMs + 1e-6) {
    return clearSample(out, LAG_REASON_EXPIRED, entityId)
  }
  if (targetTimeMs > latestTime) {
    // Reject future queries when no authoritative nowMs is supplied.
    // When targetTimeMs is bounded by nowMs (e.g. between tick N-1 and N),
    // clamp to latest recorded sample without extrapolating into the future.
    if (!hasNow) return clearSample(out, LAG_REASON_FUTURE, entityId)
    if ((history.flags[latestIdx] & FLAG_ALIVE) === 0) return clearSample(out, LAG_REASON_DEAD, entityId)
    return copySample(history, latestIdx, entityId, out)
  }
  if (latestTime - targetTimeMs > history.maxRewindMs + 1e-6) {
    return clearSample(out, LAG_REASON_EXPIRED, entityId)
  }
  if (targetTimeMs < oldestTime) {
    return clearSample(
      out,
      count === capacity ? LAG_REASON_EXPIRED : LAG_REASON_BEFORE_HISTORY,
      entityId
    )
  }

  const latestEpoch = history.epoch[latestIdx]

  // Walk backward from newest sample to locate bracketing [aIdx, bIdx].
  let i = count - 1
  let aIdx = latestIdx
  let bIdx = latestIdx
  while (i > 0) {
    const t = history.timeMs[aIdx]
    if (t <= targetTimeMs) break
    bIdx = aIdx
    i--
    aIdx = base + ((head + i) & mask)
  }

  if (history.epoch[aIdx] !== latestEpoch || history.epoch[bIdx] !== latestEpoch) {
    return clearSample(out, LAG_REASON_DISCONTINUITY, entityId)
  }
  if ((history.flags[aIdx] & FLAG_ALIVE) === 0 || (history.flags[bIdx] & FLAG_ALIVE) === 0) {
    return clearSample(out, LAG_REASON_DEAD, entityId)
  }

  const tA = history.timeMs[aIdx]
  const tB = history.timeMs[bIdx]
  if (aIdx === bIdx || targetTimeMs <= tA || tB <= tA) {
    return copySample(history, aIdx, entityId, out)
  }
  if (targetTimeMs >= tB) {
    return copySample(history, bIdx, entityId, out)
  }

  const k = (targetTimeMs - tA) / (tB - tA)
  out.valid = true
  out.reason = LAG_OK
  out.id = entityId
  out.timeMs = targetTimeMs
  out.x = history.x[aIdx] + (history.x[bIdx] - history.x[aIdx]) * k
  out.y = history.y[aIdx] + (history.y[bIdx] - history.y[aIdx]) * k
  out.z = history.z[aIdx] + (history.z[bIdx] - history.z[aIdx]) * k
  out.vx = history.vx[aIdx] + (history.vx[bIdx] - history.vx[aIdx]) * k
  out.vy = history.vy[aIdx] + (history.vy[bIdx] - history.vy[aIdx]) * k
  out.vz = history.vz[aIdx] + (history.vz[bIdx] - history.vz[aIdx]) * k
  out.yaw = lerpAngle(history.yaw[aIdx], history.yaw[bIdx], k)
  out.pitch = history.pitch[aIdx] + (history.pitch[bIdx] - history.pitch[aIdx]) * k
  out.radius = history.radius[aIdx] + (history.radius[bIdx] - history.radius[aIdx]) * k
  out.bodyHeight = history.bodyHeight[aIdx] + (history.bodyHeight[bIdx] - history.bodyHeight[aIdx]) * k
  out.centerY = history.centerY[aIdx] + (history.centerY[bIdx] - history.centerY[aIdx]) * k
  out.headY = history.headY[aIdx] + (history.headY[bIdx] - history.headY[aIdx]) * k
  out.guard = k < 0.5 ? history.guard[aIdx] : history.guard[bIdx]
  out.dashing = ((k < 0.5 ? history.flags[aIdx] : history.flags[bIdx]) & FLAG_DASHING) !== 0
  out.shield = history.shield[aIdx] + (history.shield[bIdx] - history.shield[aIdx]) * k
  out.invuln = history.invuln[aIdx] + (history.invuln[bIdx] - history.invuln[aIdx]) * k
  out.team = history.team[bIdx]
  out.role = history.role[bIdx]
  out.deaths = history.deaths[bIdx]
  out.epoch = latestEpoch
  return true
}

/**
 * Prepare a pre-allocated zero-alloc rewind query context for a shooter's fire tick.
 * Returns null when rewind is disabled or clamped to 0ms.
 * Server-measured RTT (via setPilotRtt) always takes precedence; client input.rttMs
 * is ignored unless createLagComp({ trustInputRtt: true }) was explicitly requested.
 */
export function createLagQuery(history, shooterId, input, nowMs) {
  if (!history || !Number.isFinite(nowMs) || nowMs < 0) return null
  const serverRtt = getPilotRtt(history, shooterId)
  const rttMs = !Number.isNaN(serverRtt)
    ? serverRtt
    : (history.trustInputRtt ? input?.rttMs : 0)
  const subTickOffsetMs = input?.subTickOffsetMs ?? 0
  const rewindMs = computeRewindMs(
    rttMs,
    history.interpDelayMs,
    subTickOffsetMs,
    history.maxRewindMs,
    history.maxSubTickMs
  )
  if (rewindMs <= 0) return null
  const q = history.query
  q.history = history
  q.shooterId = shooterId
  q.nowMs = nowMs
  q.rewindMs = rewindMs
  q.targetTimeMs = nowMs - rewindMs > 0 ? nowMs - rewindMs : 0
  q.hasHitPos = false
  return q
}

function writeLiveTarget(target, out, reason) {
  out.x = target.x
  out.y = target.y
  out.z = target.z
  out.radius = Number.isFinite(target.radius) && target.radius > 0 ? target.radius : BODY_RADIUS
  out.bodyHeight = Number.isFinite(target.bodyHeight) && target.bodyHeight > 0 ? target.bodyHeight : BODY_HEIGHT
  out.centerY = Number.isFinite(target.centerY) && target.centerY > 0 ? target.centerY : BODY_CENTER_Y
  out.headY = Number.isFinite(target.headY) && target.headY > 0 ? target.headY : HEAD_CENTER_Y
  out.rewound = false
  out.reason = reason
  return true
}

/**
 * Resolve the hitbox pose of `target` for a hit test under `lagCtx` (zero-alloc).
 * Returns false (skip target / zero hit) when expired, dead at rewind time,
 * future-timestamped, or invalid. Refuses to rewind across teleports/respawns
 * by falling back to the live post-teleport pose.
 */
export function resolveTargetForHit(lagCtx, target, out = lagCtx?.targetScratch) {
  if (!target || !out) return false
  if (!lagCtx || !lagCtx.history || !(lagCtx.rewindMs > 0)) {
    return writeLiveTarget(target, out, LAG_OK)
  }
  const history = lagCtx.history
  if (isDiscontinuous(history, target, lagCtx.nowMs)) {
    return writeLiveTarget(target, out, LAG_REASON_DISCONTINUITY)
  }
  const s = history.scratch
  if (samplePilot(history, target.id, lagCtx.targetTimeMs, s, lagCtx.nowMs)) {
    out.x = s.x
    out.y = s.y
    out.z = s.z
    out.radius = s.radius
    out.bodyHeight = s.bodyHeight
    out.centerY = s.centerY
    out.headY = s.headY
    out.rewound = true
    out.reason = LAG_OK
    return true
  }
  switch (s.reason) {
    case LAG_REASON_EXPIRED:
    case LAG_REASON_DEAD:
    case LAG_REASON_FUTURE:
    case LAG_REASON_INVALID:
      out.rewound = false
      out.reason = s.reason
      return false
    default:
      // LAG_REASON_DISCONTINUITY, LAG_REASON_BEFORE_HISTORY, LAG_REASON_MISSING:
      // Never rewind across a discontinuity or fabricate missing pre-spawn history.
      return writeLiveTarget(target, out, s.reason)
  }
}
