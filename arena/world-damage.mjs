import { pilotInsideChunk } from './impact-support.mjs'
import { chunkById, chunkDamage, chunkNeighbor, MAX_DAMAGE_CHUNKS } from './destruction.mjs'
import { dynamicRespawnMs } from './dynamic-destructibles.mjs'
import { isBridgeId, isStaticPropId, staticPropRespawnMs } from './static-props.mjs'
import { isRoadCraterId, ROAD_CRATER_RESPAWN_MS } from './road-craters.mjs'
import { isFlight, isPublicRoom } from './network-admission.mjs'
import { repairConfig } from './world-config.mjs'
import { validChannels, repairChannels } from './impact-channel.mjs'

export const WORLD_DAMAGE_SCHEMA = 1
export const TOWER_FLAG_ACTIVE = 1 << 0
export const TOWER_FLAG_TILTING = 1 << 1
export const TOWER_FLAG_IMPACTED = 1 << 2
export const TOWER_FLAG_FALLEN = 1 << 3
export const TOWER_FLAG_SECONDARY = 1 << 4
const DOWN_FACE = 8

// Validate a transient deterministic 12-column tower collapse record (matches Rust TowerStructureState).
export function sanitizeTowerSnapshot(raw) {
  if (!raw || !Number.isSafeInteger(raw.towerId) || raw.towerId <= 0) return null
  if (!Array.isArray(raw.colHp) || raw.colHp.length !== 12) return null
  const colHp = raw.colHp.map(v => Math.max(0, Math.min(100, Math.floor(Number(v) || 0))))
  return {
    towerId: raw.towerId >>> 0,
    toppleYaw: Number.isFinite(raw.toppleYaw) ? raw.toppleYaw : 0,
    toppleAngle: Number.isFinite(raw.toppleAngle) ? Math.max(0, Math.min(Math.PI * 0.5, raw.toppleAngle)) : 0,
    toppleOmega: Number.isFinite(raw.toppleOmega) ? raw.toppleOmega : 0,
    flags: (raw.flags | 0) & 0x1f,
    colHp
  }
}

// Public and private open-world rooms never share persisted destruction keys.
// Legacy competitive modes return null and remain strictly transient.
export function worldStorageId(room) {
  if (!isFlight(room)) return null
  if (isPublicRoom(room)) return 'public:' + room
  return 'private:' + room
}

function sanitizeEntries(raw, fallbackTime) {
  if (!Array.isArray(raw)) return []
  const byId = new Map()
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!Array.isArray(item) || item.length < 2) continue
    const id = item[0], dmg = item[1], touched = item[2]
    if (!Number.isSafeInteger(id) || id < 1 || id > 0x7fffffff) continue
    if (!Number.isFinite(dmg) || dmg <= 0) continue
    const chunk = chunkById(id)
    if (!chunk) continue
    const clamped = Math.max(1, Math.min(chunk.hp, Math.floor(dmg)))
    const ts = Number.isFinite(touched) && touched > 0 ? Math.min(fallbackTime, Math.floor(touched)) : fallbackTime
    const prev = byId.get(id)
    const cuts = validChannels(item[3]) ? item[3] : undefined
    const tick=cuts && (item[4]|0)===item[4] ? item[4] : undefined
    if (!prev || clamped > prev[1]) byId.set(id, [id, clamped, ts, cuts, tick])
  }
  const list = [...byId.values()].sort((a, b) => a[0] - b[0])
  if (list.length > MAX_DAMAGE_CHUNKS) list.length = MAX_DAMAGE_CHUNKS
  return list
}

function advanceEntries(entries, now, config, players = null) {
  if (!entries.length || config.amount <= 0 || config.intervalMs <= 0) {
    return { entries, changed: false }
  }
  // Build a fast damage lookup for bottom-up structural support checks.
  const rows = entries.map(([id, dmg]) => [id, dmg])
  const next = []
  let changed = false
  // Ascending chunk ID order visits lower storeys before upper storeys of each
  // building, preventing floating upper floors from repairing above a breach.
  for (let i = 0; i < entries.length; i++) {
    const [id, dmg, touchedAt] = entries[i]
    const chunk = chunkById(id)
    if (!chunk) { changed = true; continue }
    const isProp = isStaticPropId(id)
    const isCrater = !isProp && isRoadCraterId(id)
    const delay = isCrater ? ROAD_CRATER_RESPAWN_MS : isProp ? staticPropRespawnMs(id) : chunk.dynamic ? dynamicRespawnMs(id) : config.delayMs
    const quietSince = touchedAt + delay
    if (now < quietSince) {
      next.push(entries[i])
      continue
    }
    if (chunk.dynamic || isProp || isCrater) {
      if (isBridgeId(id) && (dmg >= chunk.hp || entries[i][3]) && pilotInsideChunk(players, chunk)) {
        next.push(entries[i])
        continue
      }
      changed = true
      rows[i] = [id, 0]
      continue
    }
    const below = chunkNeighbor(id, DOWN_FACE)
    if (below) {
      const belowChunk = chunkById(below)
      if (belowChunk && chunkDamage(rows, below) >= belowChunk.hp) {
        next.push(entries[i])
        continue
      }
    }
    if (dmg >= chunk.hp && pilotInsideChunk(players, chunk)) {
      next.push(entries[i])
      continue
    }
    const steps = Math.max(1, Math.floor((now - quietSince) / config.intervalMs) + 1)
    const healed = Math.min(dmg, steps * config.amount)
    const remaining = dmg - healed
    changed = true
    if (remaining > 0) {
      // Advance touchedAt to reflect the elapsed repair steps so future
      // ticks/catch-ups remain deterministic without double-healing.
      const nextTouched = Math.min(now, quietSince + (steps - 1) * config.intervalMs - config.delayMs + config.intervalMs)
      next.push([id, remaining, nextTouched, repairChannels(entries[i][3],remaining,dmg)])
      rows[i] = [id, remaining]
    } else {
      rows[i] = [id, 0]
    }
  }
  return { entries: changed ? next : entries, changed }
}

function initSchema(storage) {
  if (!storage?.sql) return false
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS world_damage (' +
      'world_id TEXT PRIMARY KEY,' +
      'schema_version INTEGER NOT NULL,' +
      'generation INTEGER NOT NULL,' +
      'updated_at INTEGER NOT NULL,' +
      'expires_at INTEGER NOT NULL,' +
      'damage_json TEXT NOT NULL' +
    ') STRICT;' +
    'CREATE INDEX IF NOT EXISTS world_damage_expiry ON world_damage(expires_at)'
  )
  return true
}

// Server-owned persistent destruction ledger with off-tick persistence and
// deterministic server-time gradual repair (including catch-up across empty
// intervals and Durable Object eviction).
export function createWorldDamage(storage, room, env) {
  const worldId = worldStorageId(room)
  const isPublic = isPublicRoom(room)
  const config = repairConfig(env)
  let schemaReady = false
  let generation = 0
  let dirty = false
  let loaded = false
  let nextRepairAt = 0
  let lastRows = []
  const touched = new Map() // chunkId -> last damaged/repaired anchor ms
  const scratchPrevMap = new Map()
  const scratchSeen = new Set()

  function ensureSchema() {
    if (schemaReady) return true
    try {
      schemaReady = initSchema(storage)
    } catch {
      schemaReady = false
    }
    return schemaReady
  }

  function load(now = Date.now()) {
    loaded = true
    touched.clear()
    lastRows = []
    nextRepairAt = now + config.intervalMs
    if (!worldId || !ensureSchema()) return []
    let row
    try {
      storage.sql.exec(
        'DELETE FROM world_damage WHERE rowid IN (' +
          'SELECT rowid FROM world_damage WHERE expires_at <= ? AND world_id != ? ORDER BY expires_at LIMIT 16)',
        now, worldId
      )
      const rows = storage.sql.exec(
        'SELECT schema_version, generation, updated_at, expires_at, damage_json FROM world_damage WHERE world_id = ?',
        worldId
      ).toArray()
      row = rows[0]
    } catch {
      return []
    }
    if (!row || row.expires_at <= now || row.schema_version !== WORLD_DAMAGE_SCHEMA) {
      if (row) dirty = true
      return []
    }
    generation = Number.isSafeInteger(row.generation) ? row.generation : 0
    let parsed
    try {
      parsed = JSON.parse(row.damage_json)
    } catch {
      // Recover gracefully from corrupted JSON rather than crashing the room.
      dirty = true
      return []
    }
    const baseTime = Number.isFinite(row.updated_at) ? Math.min(now, row.updated_at) : now
    const sanitized = sanitizeEntries(parsed, baseTime)
    const { entries, changed } = advanceEntries(sanitized, now, config, null)
    const damageChunks = entries.map(([id, dmg, ts, cuts, tick]) => {
      touched.set(id, ts)
      if (tick!=null) return [id,dmg,cuts,tick<0 ? tick : -tick-1]
      return cuts ? [id,dmg,cuts] : [id,dmg]
    })
    lastRows = damageChunks
    if (changed || entries.length !== (Array.isArray(parsed) ? parsed.length : 0)) dirty = true
    return damageChunks
  }

  // Called in-memory after simulation impacts; NEVER writes storage on tick.
  function noteDamage(damageChunks, now) {
    if (!worldId || damageChunks === lastRows) return false
    scratchPrevMap.clear()
    for (let i = 0; i < lastRows.length; i++) {
      const row = lastRows[i]
      scratchPrevMap.set(row[0], row)
    }
    let changed = false
    scratchSeen.clear()
    for (let i = 0; i < damageChunks.length; i++) {
      const row = damageChunks[i]
      const id = row[0], dmg = row[1]
      scratchSeen.add(id)
      const previous = scratchPrevMap.get(id)
      const prevDmg = previous?.[1] ?? 0
      if (dmg !== prevDmg || previous?.[2] !== row[2]) {
        changed = true
        if (dmg >= prevDmg || !touched.has(id)) touched.set(id, now)
      }
    }
    for (const id of scratchPrevMap.keys()) {
      if (!scratchSeen.has(id)) {
        touched.delete(id)
        changed = true
      }
    }
    lastRows = damageChunks
    if (changed) dirty = true
    return changed
  }

  // Deterministic live gradual repair, evaluated at repair interval cadence.
  function stepRepair(state, now) {
    if (!worldId || config.amount <= 0 || !state?.damageChunks?.length || now < nextRepairAt) return false
    nextRepairAt = now + config.intervalMs
    const rows = state.damageChunks
    const next = []
    let changed = false
    const working = rows.map(([id, dmg]) => [id, dmg])
    for (let i = 0; i < rows.length; i++) {
      const [id, dmg] = rows[i]
      const ts = touched.get(id) ?? now
      const chunk = chunkById(id)
      if (!chunk) {
        touched.delete(id)
        changed = true
        continue
      }
      const isProp = isStaticPropId(id)
      const isCrater = !isProp && isRoadCraterId(id)
      const delay = isCrater ? ROAD_CRATER_RESPAWN_MS : isProp ? staticPropRespawnMs(id) : chunk.dynamic ? dynamicRespawnMs(id) : config.delayMs
      if (now - ts < delay) {
        next.push(rows[i])
        continue
      }
      if (chunk.dynamic || isProp || isCrater) {
        if (isBridgeId(id) && (dmg >= chunk.hp || rows[i][2]) && pilotInsideChunk(state.players, chunk)) {
          next.push(rows[i])
          continue
        }
        touched.delete(id)
        working[i] = [id, 0]
        changed = true
        continue
      }
      const below = chunkNeighbor(id, DOWN_FACE)
      if (below) {
        const belowChunk = chunkById(below)
        if (belowChunk && chunkDamage(working, below) >= belowChunk.hp) {
          next.push(rows[i])
          continue
        }
      }
      if (dmg >= chunk.hp && pilotInsideChunk(state.players, chunk)) {
        next.push(rows[i])
        continue
      }
      const remaining = Math.max(0, dmg - config.amount)
      changed = true
      if (remaining > 0) {
        const cuts = repairChannels(rows[i][2],remaining,dmg)
        next.push(cuts ? [id, remaining, cuts] : [id, remaining])
        working[i] = [id, remaining]
      } else {
        touched.delete(id)
        working[i] = [id, 0]
      }
    }
    if (!changed) return false
    state.damageChunks = next
    lastRows = next
    dirty = true
    return true
  }

  // Off-tick atomic SQLite snapshot write. Safe against interrupted writes via
  // single-row transaction + monotonic generation counter.
  function persist(damageChunks, now = Date.now(), force = false) {
    if (!worldId || (!dirty && !force) || !ensureSchema()) return false
    const rows = damageChunks ?? lastRows ?? []
    const payload = rows.map(([id, dmg, cuts, tick]) => {
      const entry=[id,dmg,touched.get(id) ?? now]
      if (cuts) entry.push(cuts)
      if (tick!=null) entry.push(tick)
      return entry
    })
    const json = JSON.stringify(payload)
    const nextGen = generation + 1
    const expiresAt = now + (isPublic ? config.publicExpiryMs : config.privateExpiryMs)
    try {
      storage.transactionSync(() => {
        if (!payload.length) {
          storage.sql.exec('DELETE FROM world_damage WHERE world_id = ?', worldId)
        } else {
          storage.sql.exec(
            'INSERT INTO world_damage(world_id, schema_version, generation, updated_at, expires_at, damage_json) ' +
            'VALUES(?, ?, ?, ?, ?, ?) ' +
            'ON CONFLICT(world_id) DO UPDATE SET ' +
              'schema_version = excluded.schema_version, ' +
              'generation = excluded.generation, ' +
              'updated_at = excluded.updated_at, ' +
              'expires_at = excluded.expires_at, ' +
              'damage_json = excluded.damage_json ' +
            'WHERE world_damage.generation < excluded.generation',
            worldId, WORLD_DAMAGE_SCHEMA, nextGen, now, expiresAt, json
          )
        }
      })
      generation = nextGen
      dirty = false
      return true
    } catch {
      dirty = true
      return false
    }
  }

  return {
    worldId,
    config,
    get dirty() { return dirty },
    get generation() { return generation },
    get loaded() { return loaded },
    load,
    noteDamage,
    stepRepair,
    persist
  }
}
