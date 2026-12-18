import { isFlight, isPvp } from './network-admission.mjs'

export const LEGACY_CAPACITY = 10
export const FLIGHT_MAX_CAPACITY = 100
export const DEFAULT_OPEN_SOFT = 64
export const DEFAULT_OPEN_HARD = 100
export const MAX_REGION_SHARDS = 8

// Tunable world persistence and gradual repair defaults (server wall-clock ms).
// Never synchronously written on the 60 Hz simulation tick.
export const DEFAULT_REPAIR_DELAY_MS = 120_000
export const DEFAULT_REPAIR_INTERVAL_MS = 5_000
export const DEFAULT_REPAIR_AMOUNT = 25
export const DEFAULT_PERSIST_DEBOUNCE_MS = 3_000
export const DEFAULT_PUBLIC_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000
export const DEFAULT_PRIVATE_EXPIRY_MS = 24 * 60 * 60 * 1000

function intOpt(raw, fallback, min, max) {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

// Capacity is independently controllable per sandbox mode via Worker env vars:
//   Peaceful: FLIGHT_SOFT_CAP, FLIGHT_HARD_CAP, FLIGHT_MAX_SHARDS
//   PvP:      PVP_SOFT_CAP,    PVP_HARD_CAP,    PVP_MAX_SHARDS
// When unconfigured, sandbox rooms retain the last qualified 10-seat default
// while legacy competitive modes always remain fixed at 10 seats.
export function sandboxLimits(room, env) {
  if (!isFlight(room)) {
    return {
      soft: LEGACY_CAPACITY,
      hard: LEGACY_CAPACITY,
      maxShards: 2,
      openWorld: false
    }
  }
  const pvp = isPvp(room)
  const hardRaw = pvp ? env?.PVP_HARD_CAP : env?.FLIGHT_HARD_CAP
  const softRaw = pvp ? env?.PVP_SOFT_CAP : env?.FLIGHT_SOFT_CAP
  const shardsRaw = pvp ? env?.PVP_MAX_SHARDS : env?.FLIGHT_MAX_SHARDS
  const configured = hardRaw !== undefined || softRaw !== undefined
  const hard = intOpt(hardRaw, configured ? DEFAULT_OPEN_HARD : LEGACY_CAPACITY, LEGACY_CAPACITY, FLIGHT_MAX_CAPACITY)
  const defaultSoft = hard > LEGACY_CAPACITY ? Math.min(DEFAULT_OPEN_SOFT, hard) : hard
  const soft = intOpt(softRaw, defaultSoft, 1, hard)
  const defaultShards = hard > LEGACY_CAPACITY ? 4 : 2
  const maxShards = intOpt(shardsRaw, defaultShards, 2, MAX_REGION_SHARDS)
  return {
    soft,
    hard,
    maxShards,
    openWorld: hard > LEGACY_CAPACITY
  }
}

export function repairConfig(env) {
  return {
    delayMs: intOpt(env?.WORLD_REPAIR_DELAY_MS, DEFAULT_REPAIR_DELAY_MS, 0, 3_600_000),
    intervalMs: intOpt(env?.WORLD_REPAIR_INTERVAL_MS, DEFAULT_REPAIR_INTERVAL_MS, 500, 600_000),
    amount: intOpt(env?.WORLD_REPAIR_AMOUNT, DEFAULT_REPAIR_AMOUNT, 0, 65535),
    persistDebounceMs: intOpt(env?.WORLD_PERSIST_DEBOUNCE_MS, DEFAULT_PERSIST_DEBOUNCE_MS, 250, 60_000),
    publicExpiryMs: intOpt(env?.WORLD_PUBLIC_EXPIRY_MS, DEFAULT_PUBLIC_EXPIRY_MS, 60_000, 30 * 24 * 60 * 60 * 1000),
    privateExpiryMs: intOpt(env?.WORLD_PRIVATE_EXPIRY_MS, DEFAULT_PRIVATE_EXPIRY_MS, 60_000, 14 * 24 * 60 * 60 * 1000)
  }
}
