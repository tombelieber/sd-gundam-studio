// Zero-copy WebAssembly host for crates/sim-core (`sim_core.wasm` +simd128).
// Dual-mode loader:
//   - Cloudflare Workers: precompiled `__CF_SIM_WASM__` WebAssembly.Module (0ms boot, zero COOP/COEP)
//   - Browser: async `initSimWasm(url)` with instantiateStreaming fallback
//   - Node / Web Worker: synchronous `ensureSimWasmSync()` from embedded base64 module
//
// All combat/defense/clash/down-value/auto-heal/segment-hit/pod-orbit hot math executes inside
// Rust `sim_core.wasm` over persistent zero-copy TypedArray views on `wasm.memory.buffer`.

import { arsenal, AMMO_SLOTS, ammoSlotOf, maxAmmoFor } from './arsenal.mjs'
import { clashSite } from './clash-site.mjs'
import { createLagQuery, resolveTargetForHit } from './lag-comp.mjs'
import { blocked, floorAt, obstruction } from './map.mjs'
import { relayAt } from './relay.mjs'
import {
  aimPoint, center, face, impact, impactAlong, lockStateFor,
  pickAutoLockTarget, range, sector, trace, traceSniper
} from './sim-aim.mjs'
import {
  DOWN_VALUE_DECAY_DELAY, DOWN_VALUE_DECAY_RATE, DOWN_VALUE_THRESHOLD,
  DRAGOON_COUNT, DRAGOON_FOLLOW_DURATION, DRAGOON_PHASE_LAUNCH,
  DRAGOON_PHASE_ORBIT, DRAGOON_PHASE_RECALL, DRAGOON_POD_HIT_RADIUS,
  DRAGOON_POD_HP, DRAGOON_SABER_HIT_RADIUS, DRAGOON_SWARM_ACTIVE_SEC,
  DRAGOON_SWARM_CD_SEC, DRAGOON_SWARM_DURATION, DRAGOON_SWARM_LAUNCH_SEC,
  DRAGOON_SWARM_MAX_CYCLE_DAMAGE, DRAGOON_SWARM_POKE_DAMAGE,
  DRAGOON_SWARM_POKE_INTERVAL, DRAGOON_SWARM_RADIUS, DRAGOON_SWARM_RECALL_SEC,
  EX_OPENER_WHIFF_RECOVERY, EX_OPENER_WHIFF_REFUND, GLOBAL_CADENCE_CD,
  GUARD_COUNTER_WINDOW, HEAVY_SLASH_COOLDOWN, HEAVY_SLASH_DAMAGE,
  JUST_GUARD_BOOST_RESTORE, JUST_GUARD_WINDOW, KNOCKDOWN_DURATION,
  MAP_CANNON_TELEGRAPH_SEC, MELEE_CLASH_HITSTOP, MELEE_CLASH_KNOCKBACK,
  MELEE_CLASH_REACH, MELEE_CLASH_WINDOW, OVERDRIVE_DURATION,
  OVERDRIVE_RATE_MULT, PARRY_JUST_GUARD_WINDOW, PILOT_HIT_RADIUS,
  PROJECTILE_SPEEDS, PROJECTILE_WEAPONS, RAIL_STAGGER_DURATION,
  SHIELD_BREAK_COOLDOWN, SHIELD_BREAK_REBOOT_FRAC, SHIELD_BREAK_STAGGER,
  SHIELD_HP_BY_ROLE, SHIELD_REGEN_DELAY, SHIELD_REGEN_RATE,
  TWIN_SALVO_COST, TWIN_SALVO_DAMAGE, TWIN_SALVO_RECOVERY,
  ULT_CONE_COS, ULT_RANGE, ULT_WAVE_DAMAGE, ULT_WAVE_TIMES,
  ULT_WINDUP_DURATION, WEAPON_OVERHEAT_DURATION,
  autoHealDelay, autoHealRate, cooldowns, respawnDelay
} from './sim-constants.mjs'
import { displace } from './sim-flight.mjs'
import { bodyBetween, contact, surfaceContact } from './sim-structures.mjs'
import {
  SNIPER_CHARGE_DURATION, SNIPER_REVEAL_DURATION, SNIPER_SCOPED_RANGE,
  SNIPER_SCOPED_RECOVERY, SNIPER_WEAPON, isSniperActive, sniperDamage, sniperStateOf
} from './sniper-scope.mjs'
import { computeDamageState, computeHitImpulseDir, computeStatusBits } from './status-registry.mjs'
import {
  DEFAULT_ULT_CHARGE_COST, awardUltBlock, awardUltDamage, awardUltHeal,
  consumeUlt, createUltState, endUlt, retainUltOnDeath, retainUltOnSwap,
  stepUltPassive, ultPercent
} from './ult-charge.mjs'
import {
  isValidPlayableUnit, resolveActiveUltSpec, resolveActiveWeaponSpec,
  resolveDefenseSpec, resolveFormSpec, resolveUnitCapabilities
} from './unit-kit-resolver.mjs'
import {
  PRO_BOT_WEIGHTS_B64, SIM_CORE_WASM_B64, UNIT_TABLE_B64, decodeB64ToUint8Array
} from './wasm/sim-core-embedded.mjs'

export * from './sim-constants.mjs'

export const PLAYER_STRIDE = 52
export const TOWER_STRIDE_I32 = 15 // 60 bytes per TowerStructureState
export const HARBOUR_WAVE_STRIDE_I32 = 6 // 24 bytes per HarbourWaveRing
export const MAX_ACTIVE_TOWERS = 64
export const MAX_WAVE_RINGS = 8
export const PART_COUNT = 5
export const PART_HEAD = 0
export const PART_TORSO = 1
export const PART_LEFT_SHIELD_ARM = 2
export const PART_RIGHT_WEAPON_ARM = 3
export const PART_BACKPACK_WING = 4
export const PART_BREAK_LOCKOUT_TICKS = 720
export const PART_MAX_HP = Object.freeze([60, 180, 90, 85, 90])
export const PART_DMG_MULT = Object.freeze([1.35, 1.0, 0.85, 1.0, 1.0])
export const Q16_ONE = 65536
const Q16_INV = 1 / Q16_ONE
const SHIELD_ROW_FLOATS = 8
const DOWN_HEAL_ROW_FLOATS = 10
const CLASH_ROW_FLOATS = 9
const CLASH_OUT_OFFSET = 2048

const DEF_TYPE_CODE = Object.freeze({
  beam: 0,
  hybrid: 1,
  physical: 2,
  none: 3,
  'remote-barrier': 4,
  'parry-evade': 5
})

// ── Zero-copy WASM runtime state ────────────────────────────────────────────
let _wasm = null
let _mem = null
let _cachedBuf = null
let _f32 = null
let _i32 = null
let _u32 = null
let _u8 = null
let _kernelPtr = 0
let _kernelBase = 0
let _initPromise = null

function bindViews(wasm) {
  const buf = wasm.memory.buffer
  if (_cachedBuf === buf && _f32 && _i32 && _u32 && _u8) return
  _cachedBuf = buf
  _f32 = new Float32Array(buf)
  _i32 = new Int32Array(buf)
  _u32 = new Uint32Array(buf)
  _u8 = new Uint8Array(buf)
}

let _unitTableBytesCache = null
let _proBotWeightsBytesCache = null

function loadEmbeddedUnits(ex) {
  const uBytes = _unitTableBytesCache || decodeB64ToUint8Array(UNIT_TABLE_B64)
  if (!uBytes.byteLength) return
  const ptr = ex.sim_scratch_ptr(uBytes.byteLength)
  bindViews(ex)
  _u8.set(uBytes, ptr)
  ex.sim_init_units(ptr, uBytes.byteLength)
}

export const PRO_BOT_IN_DIM = 20
export const PRO_BOT_OUT_DIM = 12
export const PRO_BOT_FLAGS = Object.freeze({
  DASH_CANCEL: 1 << 0,
  JUST_GUARD: 1 << 1,
  FIRE: 1 << 2,
  FOCUS_ARM: 1 << 3,
  FOCUS_WING: 1 << 4,
  SLICE_COL: 1 << 5,
  EVADE_COLLAPSE: 1 << 6,
  MELEE_RUSH: 1 << 7,
  ULT_COMMIT: 1 << 8
})

let _proBotLoaded = false
let _proBotObsPtr = 0
let _proBotOutPtr = 0
let _proBotObsView = null
let _proBotOutView = null
let _proBotBufRef = null

function loadEmbeddedProBotWeights(ex) {
  if (typeof ex.sim_load_pro_bot_weights !== 'function') {
    _proBotLoaded = false
    return false
  }
  const bBytes = _proBotWeightsBytesCache || decodeB64ToUint8Array(PRO_BOT_WEIGHTS_B64)
  if (!bBytes.byteLength) {
    _proBotLoaded = false
    return false
  }
  const ptr = ex.sim_scratch_ptr(bBytes.byteLength + 256)
  bindViews(ex)
  _u8.set(bBytes, ptr)
  const ok = ex.sim_load_pro_bot_weights(ptr, bBytes.byteLength) !== 0
  _proBotLoaded = ok
  // Reuse the same staging buffer after weights are copied into Rust Vec.
  _proBotObsPtr = ex.sim_scratch_ptr((PRO_BOT_IN_DIM + PRO_BOT_OUT_DIM) * 4) >>> 0
  _proBotOutPtr = _proBotObsPtr + PRO_BOT_IN_DIM * 4
  bindViews(ex)
  _proBotBufRef = _cachedBuf
  _proBotObsView = new Float32Array(_cachedBuf, _proBotObsPtr, PRO_BOT_IN_DIM)
  _proBotOutView = new Float32Array(_cachedBuf, _proBotOutPtr, PRO_BOT_OUT_DIM)
  return ok
}

export function isProBotLoaded() {
  return _proBotLoaded
}

/**
 * Evaluate the externalized quantized i8 2-layer MLP Pro Bot policy inside `sim_core.wasm`.
 * Zero heap allocations per call when `out` is supplied.
 * Returns bitmask of PRO_BOT_FLAGS.
 */
export function evalProBot(obs, out = null) {
  if (!_wasm && !SIM_CORE_WASM_B64) return 0
  const ex = ensureSimWasmSync()
  if (!_proBotLoaded && !loadEmbeddedProBotWeights(ex)) return 0
  bindViews(ex)
  if (_proBotBufRef !== _cachedBuf) {
    _proBotBufRef = _cachedBuf
    _proBotObsView = new Float32Array(_cachedBuf, _proBotObsPtr, PRO_BOT_IN_DIM)
    _proBotOutView = new Float32Array(_cachedBuf, _proBotOutPtr, PRO_BOT_OUT_DIM)
  }
  for (let i = 0; i < PRO_BOT_IN_DIM; i++) {
    const v = obs[i]
    _proBotObsView[i] = Number.isFinite(v) ? v : 0
  }
  const mask = ex.sim_eval_pro_bot(_proBotObsPtr, _proBotOutPtr) >>> 0
  if (out) {
    for (let i = 0; i < PRO_BOT_OUT_DIM; i++) out[i] = _proBotOutView[i]
  }
  return mask
}

function activateExports(ex) {
  if (!ex || typeof ex.sim_kernel_slab_ptr !== 'function') {
    throw new Error('Invalid sim_core.wasm exports')
  }
  _wasm = ex
  _mem = ex.memory
  _kernelPtr = ex.sim_kernel_slab_ptr() >>> 0
  _kernelBase = _kernelPtr >> 2
  bindViews(ex)
  loadEmbeddedUnits(ex)
  loadEmbeddedProBotWeights(ex)
  return ex
}

export function ensureSimWasmSync() {
  if (_wasm) return _wasm
  const precompiled = typeof __CF_SIM_WASM__ !== 'undefined' ? __CF_SIM_WASM__ : null
  if (precompiled instanceof WebAssembly.Module) {
    return activateExports(new WebAssembly.Instance(precompiled, {}).exports)
  }
  const bytes = decodeB64ToUint8Array(SIM_CORE_WASM_B64)
  const mod = new WebAssembly.Module(bytes)
  return activateExports(new WebAssembly.Instance(mod, {}).exports)
}

export async function initSimWasm(urlOrBytes) {
  if (_wasm) return _wasm
  if (_initPromise) return _initPromise
  _initPromise = (async () => {
    const precompiled = typeof __CF_SIM_WASM__ !== 'undefined' ? __CF_SIM_WASM__ : null
    if (precompiled instanceof WebAssembly.Module) {
      return activateExports((await WebAssembly.instantiate(precompiled, {})).exports)
    }
    if (urlOrBytes instanceof WebAssembly.Module) {
      return activateExports((await WebAssembly.instantiate(urlOrBytes, {})).exports)
    }
    if (urlOrBytes instanceof ArrayBuffer || ArrayBuffer.isView(urlOrBytes)) {
      const view = urlOrBytes instanceof ArrayBuffer ? new Uint8Array(urlOrBytes) : new Uint8Array(urlOrBytes.buffer, urlOrBytes.byteOffset, urlOrBytes.byteLength)
      const { instance } = await WebAssembly.instantiate(view, {})
      return activateExports(instance.exports)
    }
    const assetPaths = globalThis.__ARENA_ASSET_PATHS__
    if (typeof fetch === 'function' && assetPaths) {
      await Promise.all([
        (!UNIT_TABLE_B64 && !_unitTableBytesCache && assetPaths.unitTable)
          ? fetch(assetPaths.unitTable).then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) _unitTableBytesCache = new Uint8Array(b) }).catch(() => {})
          : null,
        (!PRO_BOT_WEIGHTS_B64 && !_proBotWeightsBytesCache && assetPaths.proBotWeights)
          ? fetch(assetPaths.proBotWeights).then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) _proBotWeightsBytesCache = new Uint8Array(b) }).catch(() => {})
          : null
      ])
    }
    if (typeof urlOrBytes === 'string' && typeof fetch === 'function') {
      try {
        const resp = await fetch(urlOrBytes)
        if (resp.ok) {
          if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
              const { instance } = await WebAssembly.instantiateStreaming(resp.clone(), {})
              return activateExports(instance.exports)
            } catch {
              // Fallback for servers without application/wasm MIME header
            }
          }
          const bytes = await resp.arrayBuffer()
          const { instance } = await WebAssembly.instantiate(bytes, {})
          return activateExports(instance.exports)
        }
      } catch {
        // Fallback to embedded module bytes below
      }
    }
    return ensureSimWasmSync()
  })()
  return _initPromise
}

export function isSimWasmReady() {
  return _wasm !== null
}

export const VISUAL_ERROR_HALF_LIFE_MS = 45
const VISUAL_ERROR_LN2_OVER_HL = Math.LN2 / (VISUAL_ERROR_HALF_LIFE_MS * 0.001)

/**
 * Quantize intra-tick input offset `(nowMs - lastTickStartMs) / 16.6667ms` into `0..=255`.
 */
export function computeSubtickFrac(nowMs, lastTickStartMs, tickMs = 1000 / 60) {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastTickStartMs) || !(tickMs > 0)) return 0
  const frac = (nowMs - lastTickStartMs) / tickMs
  if (frac <= 0) return 0
  if (frac >= 1) return 255
  return Math.round(frac * 255) & 0xff
}

/**
 * Zero-allocation exponential visual error decay damper (`half-life = 45 ms`).
 * Eliminates rollback mesh snaps/teleports across authoritative corrections.
 */
export function createVisualErrorDamper(halfLifeMs = VISUAL_ERROR_HALF_LIFE_MS) {
  const ln2OverHl = Math.LN2 / Math.max(0.001, halfLifeMs * 0.001)
  let ex = 0, ey = 0, ez = 0
  return {
    add(dx, dy, dz) {
      ex += dx
      ey += dy
      ez += dz
    },
    reset() {
      ex = 0
      ey = 0
      ez = 0
    },
    magnitude() {
      return Math.hypot(ex, ey, ez)
    },
    step(dtSec, out) {
      const k = dtSec > 0 ? Math.exp(-ln2OverHl * dtSec) : 1
      ex *= k
      ey *= k
      ez *= k
      if (Math.abs(ex) < 1e-5) ex = 0
      if (Math.abs(ey) < 1e-5) ey = 0
      if (Math.abs(ez) < 1e-5) ez = 0
      if (out) {
        out.x = ex
        out.y = ey
        out.z = ez
      }
      return out
    }
  }
}

/**
 * Create a standalone authoritative Rust 60Hz `SimEngine` room backed by
 * `sim_core.wasm` zero-copy `Float32Array` player slab & `SGF4` byte views,
 * including 64-tick rollback/resimulation and a 45ms visual error damper.
 */
export function createWasmAuthoritativeRoom({ seed = 0x5d602027, worldpackBytes = null } = {}) {
  const ex = ensureSimWasmSync()
  if (worldpackBytes) {
    const src = worldpackBytes instanceof Uint8Array ? worldpackBytes : new Uint8Array(worldpackBytes)
    const ptr = ex.sim_scratch_ptr(src.byteLength)
    bindViews(ex)
    _u8.set(src, ptr)
    ex.sim_init_world(ptr, src.byteLength)
  }
  loadEmbeddedUnits(ex)
  ex.sim_create_room(seed >>> 0)
  bindViews(ex)
  const slabPtr = ex.sim_player_slab_ptr() >>> 0
  const sgfBufPtr = ex.sim_sgf4_buf_ptr() >>> 0
  const sgfOffPtr = ex.sim_sgf4_offsets_ptr() >>> 0
  const sgfLenPtr = ex.sim_sgf4_lens_ptr() >>> 0
  let errX = 0, errY = 0, errZ = 0
  const _reconcileOut = { rolledBack: false, replayedTicks: 0, errorMeters: 0 }
  return {
    abiVersion: ex.sim_abi_version() >>> 0,
    roomBytes: () => ex.sim_room_bytes() >>> 0,
    roomStructBytes: () => ex.sim_room_struct_bytes() >>> 0,
    rollbackRingBytes: () => ex.sim_rollback_ring_bytes() >>> 0,
    snapshotBytes: () => ex.sim_snapshot_bytes() >>> 0,
    join: (seat, team, role, unitId = 0) => ex.sim_join(seat, team, role, unitId),
    leave: seat => ex.sim_leave(seat),
    setInput: (seat, mx, mz, yaw, pitch, buttons, weaponSlot) => {
      ex.sim_set_input(seat, mx, mz, yaw, pitch, buttons, weaponSlot)
    },
    setInputSubtick: (seat, mx, mz, yaw, pitch, buttons, weaponSlot, subtickFrac = 0) => {
      ex.sim_set_input_subtick(seat, mx, mz, yaw, pitch, buttons, weaponSlot, subtickFrac & 0xff)
    },
    recordInput: (tick, seat, mx, mz, yaw, pitch, buttons, weaponSlot, subtickFrac = 0) => {
      ex.sim_record_input(tick >>> 0, seat, mx, mz, yaw, pitch, buttons, weaponSlot, subtickFrac & 0xff)
    },
    saveSnapshot: tick => ex.sim_save_snapshot(tick >>> 0),
    restoreSnapshot: tick => ex.sim_restore_snapshot(tick >>> 0) !== 0,
    rollbackAndResim: (authoritativeTick, latestPredictedTick) => {
      return ex.sim_rollback_and_resim(authoritativeTick >>> 0, latestPredictedTick >>> 0) >>> 0
    },
    ackTick: (seat, ackedTick) => ex.sim_ack_tick(seat, ackedTick >>> 0),
    reconcileAuthoritativePilot({ authoritativeTick, latestPredictedTick, seat, authState }) {
      bindViews(ex)
      const base = (slabPtr >> 2) + seat * PLAYER_STRIDE
      const oldX = _f32[base]
      const oldY = _f32[base + 1]
      const oldZ = _f32[base + 2]
      if (!ex.sim_restore_snapshot(authoritativeTick >>> 0)) {
        _reconcileOut.rolledBack = false
        _reconcileOut.replayedTicks = 0
        _reconcileOut.errorMeters = 0
        return _reconcileOut
      }
      const changed = ex.sim_apply_authoritative_pilot(
        seat,
        authState.x, authState.y, authState.z,
        authState.vx ?? 0, authState.vy ?? 0, authState.vz ?? 0,
        authState.yaw ?? 0, authState.pitch ?? 0,
        authState.hp ?? 0, authState.shieldHp ?? 0,
        authState.boost ?? 0, authState.ammo ?? 0,
        authState.guard ?? 0, authState.statusBits ?? 0
      ) >>> 0
      if (changed === 0) {
        ex.sim_restore_snapshot(latestPredictedTick >>> 0)
        _reconcileOut.rolledBack = false
        _reconcileOut.replayedTicks = 0
        _reconcileOut.errorMeters = 0
        return _reconcileOut
      }
      ex.sim_save_snapshot(authoritativeTick >>> 0)
      const replayed = ex.sim_rollback_and_resim(authoritativeTick >>> 0, latestPredictedTick >>> 0) >>> 0
      bindViews(ex)
      const dx = oldX - _f32[base]
      const dy = oldY - _f32[base + 1]
      const dz = oldZ - _f32[base + 2]
      errX += dx
      errY += dy
      errZ += dz
      _reconcileOut.rolledBack = replayed > 0 || (dx * dx + dy * dy + dz * dz) > 0
      _reconcileOut.replayedTicks = replayed
      _reconcileOut.errorMeters = Math.hypot(dx, dy, dz)
      return _reconcileOut
    },
    stepVisualErrorDecay(dtSec, out) {
      const k = dtSec > 0 ? Math.exp(-VISUAL_ERROR_LN2_OVER_HL * dtSec) : 1
      errX *= k
      errY *= k
      errZ *= k
      if (Math.abs(errX) < 1e-5) errX = 0
      if (Math.abs(errY) < 1e-5) errY = 0
      if (Math.abs(errZ) < 1e-5) errZ = 0
      if (out) {
        out.x = errX
        out.y = errY
        out.z = errZ
      }
      return out
    },
    resetVisualError() {
      errX = 0
      errY = 0
      errZ = 0
    },
    stepAndEncode: dt => ex.sim_step_and_encode(dt),
    stepOnly: dt => ex.sim_step_only(dt),
    tick: () => ex.sim_tick() >>> 0,
    registerTower: (towerId, slabIdx, cx, cy, cz, hw, hd, h) => {
      return ex.sim_register_tower(towerId >>> 0, slabIdx >>> 0, cx, cy, cz, hw, hd, h) | 0
    },
    damageTowerColumn: (towerId, hx, hy, hz, amount) => {
      const packed = ex.sim_damage_tower_column(towerId >>> 0, hx, hy, hz, amount >>> 0) >>> 0
      if (packed === 0xffffffff) return null
      return {
        col: packed & 0xff,
        tiltingNow: ((packed >> 8) & 1) !== 0,
        slot: (packed >> 16) & 0xffff
      }
    },
    towersCount: () => ex.sim_towers_count() >>> 0,
    towersView() {
      bindViews(ex)
      const count = ex.sim_towers_count() >>> 0
      const ptr = ex.sim_towers_ptr() >>> 0
      return new Int32Array(_mem.buffer, ptr, count * TOWER_STRIDE_I32)
    },
    readTower(slot, out) {
      bindViews(ex)
      const ptr = (ex.sim_towers_ptr() >>> 0) >> 2
      const o = ptr + slot * TOWER_STRIDE_I32
      const res = out || { colHp: new Uint8Array(12) }
      res.towerId = _u32[o]
      res.slabIdx = _u32[o + 1]
      res.cx = _i32[o + 2] * Q16_INV
      res.cy = _i32[o + 3] * Q16_INV
      res.cz = _i32[o + 4] * Q16_INV
      res.hw = _i32[o + 5] * Q16_INV
      res.hd = _i32[o + 6] * Q16_INV
      res.h = _i32[o + 7] * Q16_INV
      res.toppleYaw = _i32[o + 8] * Q16_INV
      res.toppleAngle = _i32[o + 9] * Q16_INV
      res.toppleOmega = _i32[o + 10] * Q16_INV
      const byteOff = (o + 11) * 4
      for (let k = 0; k < 12; k++) res.colHp[k] = _u8[byteOff + k]
      const tail = _u32[o + 14]
      res.flags = tail & 0xff
      res.waterEmitted = (tail >> 8) & 0xff
      res.cascadeDone = (tail >> 16) & 0xff
      return res
    },
    spawnHarbourWave: (x, z, amplitude = 1.0, wavelength = 8.0, flags = 2) => {
      return ex.sim_spawn_harbour_wave(x, z, amplitude, wavelength, flags >>> 0) >>> 0
    },
    sampleHarbourWaveY: (x, z) => ex.sim_sample_harbour_wave_y(x, z),
    harbourWavesView() {
      bindViews(ex)
      const cap = ex.sim_harbour_waves_cap() >>> 0
      const ptr = ex.sim_harbour_waves_ptr() >>> 0
      return new Int32Array(_mem.buffer, ptr, cap * HARBOUR_WAVE_STRIDE_I32)
    },
    readHarbourWaves(outRings) {
      bindViews(ex)
      const cap = ex.sim_harbour_waves_cap() >>> 0
      const ptr = (ex.sim_harbour_waves_ptr() >>> 0) >> 2
      const arr = outRings || Array.from({ length: cap }, () => ({}))
      for (let i = 0; i < cap; i++) {
        const o = ptr + i * HARBOUR_WAVE_STRIDE_I32
        const r = arr[i] || (arr[i] = {})
        const flags = _u32[o + 5] & 0xff
        r.x = _i32[o] * Q16_INV
        r.z = _i32[o + 1] * Q16_INV
        r.birthTick = _u32[o + 2]
        r.amplitude = _i32[o + 3] * Q16_INV
        r.wavelength = _i32[o + 4] * Q16_INV
        r.flags = flags
        r.active = (flags & 1) !== 0
      }
      return arr
    },
    playerSlabView() {
      bindViews(ex)
      return new Float32Array(_mem.buffer, slabPtr, 100 * PLAYER_STRIDE)
    },
    sgf4PacketView(seat) {
      bindViews(ex)
      const off = _u32[(sgfOffPtr >> 2) + seat]
      const len = _u32[(sgfLenPtr >> 2) + seat]
      return new Uint8Array(_mem.buffer, sgfBufPtr + off, len)
    },
    partHpView() {
      bindViews(ex)
      const ptr = ex.sim_part_hp_ptr() >>> 0
      return new Uint8Array(_mem.buffer, ptr, 100 * PART_COUNT)
    },
    partRepairTicksView() {
      bindViews(ex)
      const ptr = ex.sim_part_repair_ticks_ptr() >>> 0
      return new Uint16Array(_mem.buffer, ptr, 100 * PART_COUNT)
    },
    partHp(seat, out = null) {
      bindViews(ex)
      const ptr = ex.sim_part_hp_ptr() >>> 0
      const base = ptr + (seat | 0) * PART_COUNT
      const res = out || new Uint8Array(PART_COUNT)
      for (let i = 0; i < PART_COUNT; i++) res[i] = _u8[base + i]
      return res
    },
    partRepairTicks(seat, out = null) {
      bindViews(ex)
      const ptr = ex.sim_part_repair_ticks_ptr() >>> 0
      const view = new Uint16Array(_mem.buffer, ptr + (seat | 0) * PART_COUNT * 2, PART_COUNT)
      const res = out || new Uint16Array(PART_COUNT)
      for (let i = 0; i < PART_COUNT; i++) res[i] = view[i]
      return res
    },
    partBreakMask(seat) {
      return ex.sim_part_break_mask(seat >>> 0) >>> 0
    },
    raycastPilotObb(seat, ox, oy, oz, dx, dy, dz, maxT = 120) {
      return ex.sim_raycast_pilot_obb(seat >>> 0, ox, oy, oz, dx, dy, dz, maxT) | 0
    },
    applyPartHit(attacker, victim, part, power, downVal = 0) {
      ex.sim_apply_part_hit(attacker >>> 0, victim >>> 0, part >>> 0, power, downVal)
    }
  }
}

// ── Defense / Shield kernels (backed by sim_core.wasm) ──────────────────────

export function resolveDefenseType(q) {
  return resolveDefenseSpec(q?.unit ?? 0)?.type ?? 'beam'
}

export function maxShieldForRole(role = 0) {
  return SHIELD_HP_BY_ROLE[role] ?? SHIELD_HP_BY_ROLE[0]
}

export function resetShield(p) {
  const max = maxShieldForRole(p.role)
  p.maxShieldHp = max
  p.shieldHp = max
  p.shieldCooldownUntil = 0
  p.shieldCooldown = 0
  p.shieldBroken = false
  p.lastShieldHitAt = -100
  p.guardCounterUntil = 0
  if (p.passiveShield === undefined) p.passiveShield = true
}

export function stepShield(p, now, dt) {
  if (!p || p.vacant || p.hp <= 0) return
  if (!Number.isFinite(p.maxShieldHp) || p.maxShieldHp <= 0) resetShield(p)
  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  _f32[b] = p.shieldHp
  _f32[b + 1] = p.maxShieldHp
  _f32[b + 2] = p.shieldCooldownUntil ?? 0
  _f32[b + 3] = p.shieldCooldown ?? 0
  _f32[b + 4] = p.shieldBroken ? 1 : 0
  _f32[b + 5] = p.lastShieldHitAt ?? -100
  _f32[b + 6] = p.guard ? 1 : 0
  _f32[b + 7] = 1
  ex.sim_kernel_step_shields(1, now, dt)
  p.shieldHp = _f32[b]
  p.shieldCooldownUntil = _f32[b + 2]
  p.shieldCooldown = _f32[b + 3]
  p.shieldBroken = _f32[b + 4] !== 0
  p.lastShieldHitAt = _f32[b + 5]
}

export function posture(state, p, input, g) {
  if (typeof input.passiveShield === 'boolean') p.passiveShield = input.passiveShield
  if (input.weapon !== 2 && (input.dragoonMode === 0 || input.dragoonMode === 1)) p.dragoonMode = input.dragoonMode
  if (input.mobilityMode === 0 || input.mobilityMode === 1) p.mobilityMode = input.mobilityMode
  if (Number.isInteger(input.altMask) && input.altMask >= 0) p.altMask = input.altMask
  const now = state.time
  const defSpec = resolveDefenseSpec(p.unit ?? 0)
  const isParryEvade = defSpec?.type === 'parry-evade'
  const shieldReady = isParryEvade || ((p.shieldCooldownUntil ?? 0) <= now && (p.shieldHp ?? maxShieldForRole(p.role)) > 0)
  const notStaggered = (p.staggerUntil ?? 0) <= now || (p.ultWindup ?? 0) > 0
  const requested = Number.isInteger(input.guard) && input.guard >= 1 && input.guard <= 3 ? input.guard : 0
  const last = p.guard
  p.guard = now >= g.brokenUntil && shieldReady && notStaggered ? requested : 0
  p.stow = !!input.stow && !input.fire && !requested
  if (p.guard && p.guard !== last) {
    g.guardRaisedAt = now
    state.events.push({ type: 'guard', id: p.id, target: -1, ...center(p), guard: p.guard })
  }
  if (!p.guard && last) g.guardRaisedAt = -100
  if (requested || p.stow) g.pending = null
  if (Number.isInteger(input.weapon) && input.weapon >= 1 && input.weapon <= 10) g.selected = input.weapon
  const counter = input.fire && (p.guard === 1 || p.guard === 2)
  p.weapon = counter ? p.guard + 8 : g.pending?.weapon ?? g.selected
  return input.fire && (!requested || counter)
}

export function isBackAttack(q, origin) {
  if (!q || !origin) return false
  const ex = ensureSimWasmSync()
  return ex.sim_kernel_is_back_attack(q.x, q.y, q.z, q.yaw || 0, q.pitch || 0, origin.x, origin.y, origin.z) !== 0
}

export function mitigate(state, q, g, power, origin, weapon = 2, opts = null) {
  const now = state.time
  if (!Number.isFinite(q.maxShieldHp) || q.maxShieldHp <= 0) resetShield(q)
  const defSpec = resolveDefenseSpec(q.unit ?? 0)
  const defenseType = opts?.defenseType ?? defSpec?.type ?? 'beam'
  const defCode = DEF_TYPE_CODE[defenseType] ?? 0
  let barrier = false
  const players = state.players
  for (let i = 0; i < players.length; i++) {
    const ally = players[i]
    if (ally && !ally.vacant && ally.team === q.team && ally.shield > 0 &&
        range(ally, q) <= 8 && !blocked(center(q), center(ally), 0, state.damageChunks, state.airspace)) {
      barrier = true
      break
    }
  }
  const superArmor = (q.ultWindup ?? 0) > 0
  const isSaber = weapon === 1 || opts?.damageKind === 'melee'
  const isPhysIn = opts?.damageKind === 'physical' || weapon === 7
  const incomingBreakMult = Number.isFinite(opts?.shieldBreakMult) && opts.shieldBreakMult > 0 ? opts.shieldBreakMult : 1
  const caps = resolveUnitCapabilities(q.unit ?? 0)
  const flags =
    (barrier ? 1 : 0) |
    (superArmor ? 2 : 0) |
    (isSaber ? 4 : 0) |
    (isPhysIn ? 8 : 0) |
    (q.passiveShield !== false ? 16 : 0) |
    (opts?.scoped && opts?.crit ? 32 : 0) |
    (defSpec?.hidePassiveSlot ? 64 : 0) |
    (defSpec?.hasCounter ? 128 : 0) |
    (caps?.passiveCounter ? 256 : 0)

  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  _f32[b] = q.x
  _f32[b + 1] = q.y
  _f32[b + 2] = q.z
  _f32[b + 3] = q.yaw || 0
  _f32[b + 4] = q.pitch || 0
  _f32[b + 5] = origin.x
  _f32[b + 6] = origin.y
  _f32[b + 7] = origin.z
  _f32[b + 8] = q.shieldHp ?? 0
  _f32[b + 9] = q.maxShieldHp
  _f32[b + 10] = q.shieldCooldownUntil ?? 0
  _f32[b + 11] = q.guard ? 1 : 0
  _f32[b + 12] = g?.guardRaisedAt ?? -100
  _f32[b + 13] = q.boost ?? 0
  _f32[b + 14] = g?.brokenUntil ?? 0
  _f32[b + 15] = q.staggerUntil ?? 0

  const packed = ex.sim_kernel_mitigate(defCode, weapon, flags, now, power, incomingBreakMult) >>> 0
  const scale = Math.round(_f32[b + 16] * 1e4) / 1e4
  const nextShield = _f32[b + 17]
  const shieldBrokenNow = (packed & 32) !== 0
  const justGuard = (packed & 16) !== 0
  const pierced = (packed & 64) !== 0
  const counterReady = (packed & 128) !== 0
  const blockKind = packed & 15
  const shieldDrained = _f32[b + 25]

  if (shieldDrained > 0 || shieldBrokenNow) {
    q.shieldHp = nextShield
    q.lastShieldHitAt = now
  }
  if (shieldBrokenNow) {
    q.shieldBroken = true
    q.shieldCooldownUntil = _f32[b + 19]
    q.shieldCooldown = _f32[b + 20]
    if (!superArmor) {
      if (g) g.brokenUntil = _f32[b + 21]
      q.staggerUntil = _f32[b + 22]
    }
    q.guard = 0
  }
  if (justGuard) {
    q.boost = _f32[b + 23]
  }
  if (counterReady) {
    q.guardCounterUntil = _f32[b + 24]
  }
  const out = { scale, blocked: blockKind, justGuard, shieldBroken: shieldBrokenNow, shieldDrained, counterReady, defenseType }
  if (pierced) out.pierced = true
  return out
}

// ── Projectiles & DRAGOON Pods (segment math + orbits via sim_core.wasm) ────

const AIM_ASSIST_HIT_RADIUS = 1.95
const TURN_RATE_HOMING = 3.6
const PROJ_SYM = Symbol('combat2Projectiles')
const POD_SYM = Symbol('combat2DragoonPods')
const ID_SYM = Symbol('combat2EntityId')

function nextEntityId(state) {
  const id = (state[ID_SYM] ?? 0) + 1
  state[ID_SYM] = id
  return id
}

function emitRaw(state, type, p, targetId, at, data) {
  state.events.push({ type, id: p?.id ?? -1, target: targetId ?? -1, ...at, ...data })
}

export function getProjectiles(state) {
  if (!state) return []
  return state[PROJ_SYM] ?? (Array.isArray(state.projectiles) ? state.projectiles : [])
}

export function getDragoonPods(state) {
  if (!state) return []
  return state[POD_SYM] ?? (Array.isArray(state.dragoonPods) ? state.dragoonPods : [])
}

function syncPublicArrays(state) {
  state.projectiles = state[PROJ_SYM] ?? []
  state.dragoonPods = state[POD_SYM] ?? []
}

export function ensureCombat2Containers(state) {
  if (!state[PROJ_SYM]) state[PROJ_SYM] = []
  if (!state[POD_SYM]) state[POD_SYM] = []
  syncPublicArrays(state)
}

export function clearOwnerEntities(state, ownerId) {
  const pods = state[POD_SYM]
  if (pods?.length) {
    let w = 0
    for (let i = 0; i < pods.length; i++) {
      if (pods[i].owner !== ownerId) pods[w++] = pods[i]
    }
    pods.length = w
  }
  syncPublicArrays(state)
}

export function countOwnerSwarmPods(state, ownerId) {
  const pods = state?.[POD_SYM]
  if (!pods?.length) return 0
  let n = 0
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.owner === ownerId && pod.mode === 1 && pod.hp > 0) n++
  }
  return n
}

const _prev = { x: 0, y: 0, z: 0 }
const _end = { x: 0, y: 0, z: 0 }
const _podHitEnd = { x: 0, y: 0, z: 0 }
const _hitAt = { x: 0, y: 0, z: 0 }
const _tc = { x: 0, y: 0, z: 0 }
const _qc = { x: 0, y: 0, z: 0 }
const _near = { x: 0, y: 0, z: 0 }
const _dock = { x: 0, y: 0, z: 0 }
let _segT = 0

function centerInto(out, p) {
  out.x = p.x
  out.y = p.y + 1.6
  out.z = p.z
  return out
}

function attachHiddenPodMeta(pod, targetObj, cycleTracker = null) {
  Object.defineProperty(pod, 'targetObj', {
    value: targetObj, writable: true, enumerable: false, configurable: true
  })
  if (cycleTracker) {
    Object.defineProperty(pod, 'cycleTracker', {
      value: cycleTracker, writable: true, enumerable: false, configurable: true
    })
  }
  return pod
}

function distToSegmentSqFast(px, py, pz, ax, ay, az, bx, by, bz) {
  const ex = ensureSimWasmSync()
  const d2 = ex.sim_kernel_dist_seg_sq(px, py, pz, ax, ay, az, bx, by, bz)
  _segT = _f32[_kernelBase]
  return d2
}

function normalize(x, y, z) {
  const len = Math.hypot(x, y, z)
  if (len < 1e-6) return { x: 0, y: 0, z: -1 }
  return { x: x / len, y: y / len, z: z / len }
}

export function spawnProjectile(state, p, weapon, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? PROJECTILE_SPEEDS[weapon] ?? 195
  const d = normalize(dir.x, dir.y, dir.z)
  const origin = opts.origin ? { x: opts.origin.x, y: opts.origin.y, z: opts.origin.z } : center(p)
  const maxDist = opts.maxDist ?? 80
  const tracking = Boolean(opts.tracking && opts.target >= 0)
  const proj = {
    id: nextEntityId(state),
    owner: p.id,
    team: p.team,
    weapon,
    hand: opts.hand ?? 0,
    x: origin.x + d.x * 1.1,
    y: origin.y + d.y * 1.1,
    z: origin.z + d.z * 1.1,
    px: origin.x,
    py: origin.y,
    pz: origin.z,
    vx: d.x * speed,
    vy: d.y * speed,
    vz: d.z * speed,
    speed,
    origin,
    target: tracking ? opts.target : -1,
    tracking,
    aimAssist: Boolean(opts.aimAssist),
    power: opts.power ?? 34,
    push: opts.push ?? 0,
    downValue: opts.downValue ?? 0,
    staggerSec: opts.staggerSec ?? 0,
    shieldBreakMult: opts.shieldBreakMult ?? 1,
    damageKind: opts.damageKind ?? 'beam',
    splash: weapon === 8 || Boolean(opts.splashRadius > 0),
    splashRadius: opts.splashRadius ?? (weapon === 8 ? 7 : 0),
    maxDist,
    traveled: 0,
    life: 0,
    maxLife: opts.maxLife ?? ((maxDist / speed) + 0.12),
    kind: opts.kind ?? 'bolt'
  }
  state[PROJ_SYM].push(proj)
  syncPublicArrays(state)
  return proj
}

export function spawnBoomerang(state, p, spec, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 92
  const maxDist = opts.maxDist ?? spec?.range ?? 48
  const returnAt = opts.returnAt ?? (spec?.flight ? spec.flight * 0.55 : maxDist * 0.55 / speed)
  const proj = spawnProjectile(state, p, opts.weapon ?? 2, dir, {
    ...opts,
    speed,
    maxDist: maxDist * 2.2,
    maxLife: Math.max(1.6, returnAt * 2.6 + 0.4),
    power: opts.power ?? spec?.power ?? 50,
    push: opts.push ?? spec?.knockback ?? 4.0,
    downValue: opts.downValue ?? spec?.downValue ?? 26,
    staggerSec: opts.staggerSec ?? spec?.staggerSec ?? 0.28,
    shieldBreakMult: opts.shieldBreakMult ?? spec?.shieldBreakMult ?? 1.15,
    damageKind: opts.damageKind ?? spec?.damageKind ?? 'beam',
    kind: 'boomerang'
  })
  proj.returning = false
  proj.returnAt = returnAt
  proj.arcSide = opts.arcSide ?? 1
  proj.curveRate = opts.curveRate ?? 1.4
  proj.hitIds = new Set()
  proj.returnHitIds = new Set()
  emitRaw(state, 'boomerang', p, opts.target ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

export function spawnTethered(state, p, spec, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 125
  const maxDist = opts.maxDist ?? spec?.range ?? 34
  const proj = spawnProjectile(state, p, opts.weapon ?? 7, dir, {
    ...opts,
    speed,
    maxDist,
    maxLife: (maxDist / speed) + 0.25,
    power: opts.power ?? spec?.power ?? 58,
    push: opts.push ?? spec?.knockback ?? -6.0,
    downValue: opts.downValue ?? spec?.downValue ?? 35,
    staggerSec: opts.staggerSec ?? spec?.staggerSec ?? 0.45,
    shieldBreakMult: opts.shieldBreakMult ?? spec?.shieldBreakMult ?? 1.35,
    damageKind: opts.damageKind ?? spec?.damageKind ?? 'physical',
    kind: 'tethered'
  })
  proj.tether = true
  emitRaw(state, 'tether', p, opts.target ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

export function spawnFatumPass(state, p, spec, target, dir, opts = {}) {
  ensureCombat2Containers(state)
  const speed = opts.speed ?? 145
  const maxDist = opts.maxDist ?? spec?.range ?? 64
  const proj = spawnProjectile(state, p, opts.weapon ?? 7, dir, {
    ...opts,
    speed,
    maxDist: maxDist * 1.8,
    maxLife: (maxDist * 1.8 / speed) + 0.3,
    power: opts.power ?? Math.round((spec?.power ?? 120) * 0.5),
    push: opts.push ?? 7.5,
    downValue: opts.downValue ?? 25,
    staggerSec: opts.staggerSec ?? 0.3,
    shieldBreakMult: opts.shieldBreakMult ?? 1.35,
    damageKind: 'physical',
    target: target?.id ?? -1,
    tracking: Boolean(target),
    kind: 'fatum-pass'
  })
  proj.returning = false
  proj.returnAt = Math.min(0.65, maxDist / speed)
  proj.hitIds = new Set()
  proj.returnHitIds = new Set()
  emitRaw(state, 'fatumPass', p, target?.id ?? -1, center(p), { weapon: proj.weapon, combo: 0 })
  return proj
}

function followOffsetInto(out, owner, index, podCount = DRAGOON_COUNT) {
  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  _f32[b + 3] = owner.x
  _f32[b + 4] = owner.y
  _f32[b + 5] = owner.z
  _f32[b + 6] = owner.yaw || 0
  _f32[b + 11] = index
  ex.sim_kernel_step_pod_orbit(3, podCount)
  out.x = _f32[b]
  out.y = _f32[b + 1]
  out.z = _f32[b + 2]
  return out
}

function swarmWingOffsetInto(out, owner, index, podCount = DRAGOON_COUNT) {
  const half = Math.max(1, Math.ceil(podCount / 2))
  const side = index < half ? -1 : 1
  const slot = index % half
  const lateral = side * (1.72 + slot * 0.48)
  const up = 1.15 + (half - 1 - slot) * 0.12
  const forward = 0.55 + slot * 0.14
  const sin = Math.sin(owner.yaw || 0)
  const cos = Math.cos(owner.yaw || 0)
  out.x = owner.x + cos * lateral + sin * forward
  out.y = owner.y + up
  out.z = owner.z + sin * lateral - cos * forward
  return out
}

export function spawnDragoonFollow(state, p, targets, spec, fireAim = null, podCount = DRAGOON_COUNT) {
  ensureCombat2Containers(state)
  const count = Math.max(1, Math.min(16, podCount | 0 || DRAGOON_COUNT))
  const prevPods = state[POD_SYM]
  const pods = []
  for (let i = 0; i < prevPods.length; i++) {
    const pod = prevPods[i]
    if (!(pod.owner === p.id && pod.mode === 0)) pods.push(pod)
  }
  const list = Array.isArray(targets) ? targets : []
  const now = state.time
  const ownerOrigin = center(p)
  const aimYaw = fireAim?.yaw ?? p.yaw ?? 0
  const aimPitch = fireAim?.pitch ?? p.pitch ?? 0
  const beamsPerTarget = list.length ? list.map((_, i) => Math.floor((count + list.length - 1 - i) / list.length)) : []
  let assigned = 0
  let targetIdx = 0
  let remainForTarget = beamsPerTarget[0] ?? 0
  let fallbackAim = null
  if (!list.length) {
    if (fireAim && Number.isFinite(fireAim.x) && Number.isFinite(fireAim.y) && Number.isFinite(fireAim.z)) {
      fallbackAim = { x: fireAim.x, y: fireAim.y, z: fireAim.z }
    } else {
      const cp = Math.cos(aimPitch)
      const aimEnd = {
        x: ownerOrigin.x + Math.sin(aimYaw) * cp * spec.range,
        y: ownerOrigin.y + Math.sin(aimPitch) * spec.range,
        z: ownerOrigin.z - Math.cos(aimYaw) * cp * spec.range
      }
      const hitFrac = obstruction(ownerOrigin, aimEnd, 0, state.damageChunks, state.airspace)
      fallbackAim = hitFrac < 1 ? {
        x: ownerOrigin.x + (aimEnd.x - ownerOrigin.x) * hitFrac,
        y: ownerOrigin.y + (aimEnd.y - ownerOrigin.y) * hitFrac,
        z: ownerOrigin.z + (aimEnd.z - ownerOrigin.z) * hitFrac
      } : aimEnd
    }
  }
  for (let i = 0; i < count; i++) {
    let q = null
    if (list.length) {
      while (targetIdx < list.length && remainForTarget <= 0) {
        targetIdx++
        remainForTarget = beamsPerTarget[targetIdx] ?? 0
      }
      q = list[targetIdx] ?? null
      remainForTarget--
    }
    const pos = followOffsetInto({ x: 0, y: 0, z: 0 }, p, i, count)
    const pod = attachHiddenPodMeta({
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: q?.id ?? -1,
      targetDeaths: q?.deaths ?? 0,
      index: i,
      podCount: count,
      mode: 0,
      phase: DRAGOON_PHASE_ORBIT,
      x: pos.x, y: pos.y, z: pos.z,
      px: pos.x, py: pos.y, pz: pos.z,
      vx: 0, vy: 0, vz: 0,
      yaw: aimYaw,
      pitch: aimPitch,
      age: 0,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + DRAGOON_FOLLOW_DURATION,
      nextFireAt: now + (spec.flight ?? 0.38),
      fired: false,
      power: spec.power / count,
      downValue: spec.downValue ? spec.downValue / count : 0,
      origin: { ...pos },
      aimAt: q ? center(q) : fallbackAim,
      angle: (i / count) * Math.PI * 2
    }, q ?? null)
    pods.push(pod)
    // Free-aim parity: always emit podFire even when target === -1.
    emitRaw(state, 'podFire', p, q?.id ?? -1, { x: pos.x, y: pos.y, z: pos.z }, { weapon: 6, hand: i, combo: 0 })
    assigned++
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emitRaw(state, 'dragoon', p, list[0]?.id ?? -1, ownerOrigin, { weapon: 6, combo: 0 })
  return assigned
}

export function spawnDragoonSwarm(state, p, target, podCount = DRAGOON_COUNT) {
  ensureCombat2Containers(state)
  const count = Math.max(1, Math.min(16, podCount | 0 || DRAGOON_COUNT))
  const prevPods = state[POD_SYM]
  const pods = []
  for (let i = 0; i < prevPods.length; i++) {
    const pod = prevPods[i]
    if (!(pod.owner === p.id && pod.mode === 1)) pods.push(pod)
  }
  const now = state.time
  const ownerOrigin = center(p)
  const cycleToken = nextEntityId(state)
  const cycleTracker = { dealt: 0 }
  const half = Math.max(1, Math.ceil(count / 2))
  const totalLife = DRAGOON_SWARM_LAUNCH_SEC + DRAGOON_SWARM_DURATION + DRAGOON_SWARM_RECALL_SEC + 0.6
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    const start = swarmWingOffsetInto({ x: 0, y: 0, z: 0 }, p, i, count)
    const pod = attachHiddenPodMeta({
      id: nextEntityId(state),
      owner: p.id,
      team: p.team,
      target: target.id,
      targetDeaths: target.deaths ?? 0,
      index: i,
      podCount: count,
      mode: 1,
      phase: DRAGOON_PHASE_LAUNCH,
      phaseAge: 0,
      phaseDur: DRAGOON_SWARM_LAUNCH_SEC,
      startX: start.x, startY: start.y, startZ: start.z,
      arcSide: i < half ? -1 : 1,
      arcLift: 2.0 + (i % half) * 0.55,
      cycleToken,
      x: start.x, y: start.y, z: start.z,
      px: start.x, py: start.y, pz: start.z,
      vx: 0, vy: 0, vz: 0,
      yaw: p.yaw || 0,
      pitch: p.pitch || 0,
      age: 0,
      hp: DRAGOON_POD_HP,
      maxHp: DRAGOON_POD_HP,
      createdAt: now,
      expiresAt: now + totalLife,
      nextFireAt: now + DRAGOON_SWARM_LAUNCH_SEC + 0.12 + (i / count) * DRAGOON_SWARM_POKE_INTERVAL,
      angle,
      orbitSpeed: 2.35 + (i % 2) * 0.25,
      elevPhase: i * ((Math.PI * 2) / count)
    }, target, cycleTracker)
    pods.push(pod)
  }
  state[POD_SYM] = pods
  syncPublicArrays(state)
  emitRaw(state, 'dragoon', p, target.id, ownerOrigin, { weapon: 6, combo: 1 })
  return count
}

export function damagePodsAlongSegment(state, attacker, from, to, damage, radius = DRAGOON_POD_HIT_RADIUS, reasonCode = 0, singleHit = true) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  let w = 0
  let consumed = false
  const r2 = radius * radius
  const minX = Math.min(from.x, to.x) - radius, maxX = Math.max(from.x, to.x) + radius
  const minY = Math.min(from.y, to.y) - radius, maxY = Math.max(from.y, to.y) + radius
  const minZ = Math.min(from.z, to.z) - radius, maxZ = Math.max(from.z, to.z) + radius
  const atkTeam = attacker.team
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (consumed || pod.team === atkTeam || pod.hp <= 0 ||
        pod.x < minX || pod.x > maxX || pod.y < minY || pod.y > maxY || pod.z < minZ || pod.z > maxZ) {
      pods[w++] = pod
      continue
    }
    const d2 = distToSegmentSqFast(pod.x, pod.y, pod.z, from.x, from.y, from.z, to.x, to.y, to.z)
    if (d2 > r2) {
      pods[w++] = pod
      continue
    }
    pod.hp -= damage
    if (singleHit) consumed = true
    if (pod.hp <= 0) {
      destroyed++
      attacker.boost = Math.min(100, (attacker.boost ?? 0) + 8)
      emitRaw(state, 'podBreak', attacker, pod.owner, { x: pod.x, y: pod.y, z: pod.z }, { weapon: 6, combo: reasonCode })
      continue
    }
    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
  return destroyed
}

export function damagePodsInRadius(state, attacker, origin, radius, damage, reasonCode = 1) {
  const pods = state[POD_SYM]
  if (!pods?.length || !attacker) return 0
  let destroyed = 0
  let w = 0
  const r2 = radius * radius
  const atkTeam = attacker.team
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.team === atkTeam || pod.hp <= 0) {
      pods[w++] = pod
      continue
    }
    const dx = pod.x - origin.x, dy = pod.y - origin.y, dz = pod.z - origin.z
    if (dx * dx + dy * dy + dz * dz > r2) {
      pods[w++] = pod
      continue
    }
    pod.hp -= damage
    if (pod.hp <= 0) {
      destroyed++
      attacker.boost = Math.min(100, (attacker.boost ?? 0) + 8)
      emitRaw(state, 'podBreak', attacker, pod.owner, { x: pod.x, y: pod.y, z: pod.z }, { weapon: 6, combo: reasonCode })
      continue
    }
    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
  return destroyed
}

function addSplashStrikes(state, p, at, origin, weapon, power, excludeId, strikes) {
  _near.x = at.x + (origin.x - at.x) * 0.001
  _near.y = at.y + (origin.y - at.y) * 0.001
  _near.z = at.z + (origin.z - at.z) * 0.001
  const players = state.players
  for (let i = 0; i < players.length; i++) {
    const other = players[i]
    if (!other || other.vacant || other.id === excludeId || other.team === p.team || !other.hp || other.invuln) continue
    const to = centerInto(_qc, other)
    const d = range(at, to)
    if (d >= 7) continue
    if (obstruction(origin, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (obstruction(_near, to, 0, state.damageChunks, state.airspace) < 1) continue
    if (bodyBetween(state, origin, to)) continue
    strikes.push({ p, q: other, weapon, origin, power: Math.ceil(power * 0.7 * (1 - d / 7)) })
  }
}

export function stepProjectiles(state, dt, strikes, impacts) {
  const list = state[PROJ_SYM]
  if (!list?.length) return
  let w = 0
  const now = state.time
  const players = state.players
  const pods = state[POD_SYM]
  const hasPods = Boolean(pods?.length)
  for (let i = 0; i < list.length; i++) {
    const proj = list[i]
    const owner = players[proj.owner]
    if (!owner || owner.vacant) continue
    proj.life += dt
    if (proj.life > proj.maxLife || proj.traveled >= proj.maxDist) continue

    const isBoomerang = proj.kind === 'boomerang'
    const isFatumPass = proj.kind === 'fatum-pass'
    if (isBoomerang || isFatumPass) {
      if (!proj.returning && proj.life >= proj.returnAt) proj.returning = true
      if (!proj.returning && isBoomerang) {
        const curve = (proj.curveRate || 1.4) * (proj.arcSide || 1) * dt
        const cs = Math.cos(curve), sn = Math.sin(curve)
        const nvx = proj.vx * cs - proj.vz * sn
        const nvz = proj.vx * sn + proj.vz * cs
        proj.vx = nvx; proj.vz = nvz
      } else if (proj.returning) {
        const oc = centerInto(_tc, owner)
        const dx = oc.x - proj.x, dy = oc.y - proj.y, dz = oc.z - proj.z
        const dist = Math.hypot(dx, dy, dz)
        if (dist <= 2.4) continue
        const blend = Math.min(1, 9.0 * dt)
        const cl = Math.hypot(proj.vx, proj.vy, proj.vz) || proj.speed
        const nx = proj.vx / cl + (dx / dist - proj.vx / cl) * blend
        const ny = proj.vy / cl + (dy / dist - proj.vy / cl) * blend
        const nz = proj.vz / cl + (dz / dist - proj.vz / cl) * blend
        const nl = Math.hypot(nx, ny, nz) || 1
        proj.vx = (nx / nl) * proj.speed
        proj.vy = (ny / nl) * proj.speed
        proj.vz = (nz / nl) * proj.speed
      }
    }

    if (!isBoomerang && !isFatumPass && proj.tracking && proj.target >= 0) {
      const target = players[proj.target]
      if (!target || target.vacant || target.hp <= 0 || target.invuln || target.team === proj.team) {
        proj.tracking = false
        proj.target = -1
      } else if ((target.evadeUntil ?? 0) > now) {
        proj.tracking = false
        proj.target = -1
        emitRaw(state, 'evade', target, proj.owner, centerInto(_tc, target), { weapon: proj.weapon })
      } else {
        const tc = centerInto(_tc, target)
        let dx = tc.x - proj.x, dy = tc.y - proj.y, dz = tc.z - proj.z
        const dl = Math.hypot(dx, dy, dz)
        if (dl < 1e-6) { dx = 0; dy = 0; dz = -1 } else { dx /= dl; dy /= dl; dz /= dl }
        let cx = proj.vx, cy = proj.vy, cz = proj.vz
        const cl = Math.hypot(cx, cy, cz)
        if (cl < 1e-6) { cx = 0; cy = 0; cz = -1 } else { cx /= cl; cy /= cl; cz /= cl }
        const blend = Math.min(1, TURN_RATE_HOMING * dt)
        let nx = cx + (dx - cx) * blend, ny = cy + (dy - cy) * blend, nz = cz + (dz - cz) * blend
        const nl = Math.hypot(nx, ny, nz)
        if (nl < 1e-6) { nx = 0; ny = 0; nz = -1 } else { nx /= nl; ny /= nl; nz /= nl }
        proj.vx = nx * proj.speed
        proj.vy = ny * proj.speed
        proj.vz = nz * proj.speed
      }
    }

    _prev.x = proj.x; _prev.y = proj.y; _prev.z = proj.z
    proj.px = _prev.x; proj.py = _prev.y; proj.pz = _prev.z
    const rawStepX = proj.vx * dt, rawStepY = proj.vy * dt, rawStepZ = proj.vz * dt
    const rawSegLen = Math.hypot(rawStepX, rawStepY, rawStepZ)
    const remain = proj.maxDist - proj.traveled
    if (remain <= 1e-4) continue
    const clip = rawSegLen > remain ? remain / rawSegLen : 1
    const stepX = rawStepX * clip, stepY = rawStepY * clip, stepZ = rawStepZ * clip
    const segLen = rawSegLen * clip
    _end.x = _prev.x + stepX; _end.y = _prev.y + stepY; _end.z = _prev.z + stepZ

    const obsT = obstruction(_prev, _end, 0, state.damageChunks, state.airspace)
    const bodyHit = bodyBetween(state, _prev, _end, now)
    let worldT = obsT < 1 ? obsT : Infinity
    if (bodyHit && bodyHit.t < worldT) worldT = bodyHit.t

    const hitRadius = proj.aimAssist ? AIM_ASSIST_HIT_RADIUS : PILOT_HIT_RADIUS
    const hitRadiusSq = hitRadius * hitRadius
    const minX = Math.min(_prev.x, _end.x) - hitRadius, maxX = Math.max(_prev.x, _end.x) + hitRadius
    const minY = Math.min(_prev.y, _end.y) - hitRadius, maxY = Math.max(_prev.y, _end.y) + hitRadius
    const minZ = Math.min(_prev.z, _end.z) - hitRadius, maxZ = Math.max(_prev.z, _end.z) + hitRadius
    let hitPilot = null
    let bestPilotT = worldT
    const projTeam = proj.team
    const hitSet = (isBoomerang || isFatumPass) ? (proj.returning ? proj.returnHitIds : proj.hitIds) : null
    for (let j = 0; j < players.length; j++) {
      const q = players[j]
      if (!q || q.vacant || q.team === projTeam || q.hp <= 0 || q.invuln) continue
      if (hitSet && hitSet.has(q.id)) continue
      const qy = q.y + 1.6
      if (q.x < minX || q.x > maxX || qy < minY || qy > maxY || q.z < minZ || q.z > maxZ) continue
      const d2 = distToSegmentSqFast(q.x, qy, q.z, _prev.x, _prev.y, _prev.z, _end.x, _end.y, _end.z)
      if (d2 <= hitRadiusSq && _segT < bestPilotT) {
        bestPilotT = _segT
        hitPilot = q
      }
    }

    if (hasPods && state[POD_SYM].length) {
      let podTargetEnd = _end
      if (hitPilot) {
        _podHitEnd.x = _prev.x + stepX * bestPilotT
        _podHitEnd.y = _prev.y + stepY * bestPilotT
        _podHitEnd.z = _prev.z + stepZ * bestPilotT
        podTargetEnd = _podHitEnd
      } else if (worldT < 1) {
        _podHitEnd.x = _prev.x + stepX * worldT
        _podHitEnd.y = _prev.y + stepY * worldT
        _podHitEnd.z = _prev.z + stepZ * worldT
        podTargetEnd = _podHitEnd
      }
      if (damagePodsAlongSegment(state, owner, _prev, podTargetEnd, proj.power, DRAGOON_POD_HIT_RADIUS, 0, true) > 0) {
        continue
      }
    }

    if (hitPilot) {
      const isTether = Boolean(proj.tether || proj.kind === 'tethered')
      strikes.push({
        p: owner,
        q: hitPilot,
        power: proj.power,
        weapon: proj.weapon,
        origin: proj.origin,
        push: proj.push,
        pull: isTether,
        downValue: proj.downValue || undefined,
        staggerSec: proj.staggerSec || undefined,
        shieldBreakMult: proj.shieldBreakMult !== 1 ? proj.shieldBreakMult : undefined,
        damageKind: proj.damageKind
      })
      if (isTether) emitRaw(state, 'tetherHit', owner, hitPilot.id, centerInto(_hitAt, hitPilot), { weapon: proj.weapon })
      if (proj.splash) {
        _hitAt.x = _prev.x + stepX * bestPilotT
        _hitAt.y = _prev.y + stepY * bestPilotT
        _hitAt.z = _prev.z + stepZ * bestPilotT
        addSplashStrikes(state, owner, _hitAt, proj.origin, proj.weapon, proj.power, hitPilot.id, strikes)
      }
      if (hitSet) {
        hitSet.add(hitPilot.id)
        if (!proj.returning) proj.returning = true
        proj.x = _end.x; proj.y = _end.y; proj.z = _end.z
        proj.traveled += segLen
        list[w++] = proj
        continue
      }
      continue
    }

    if (worldT < 1) {
      contact(state, impacts, owner, proj.weapon,
        { x: _prev.x, y: _prev.y, z: _prev.z },
        { x: _end.x, y: _end.y, z: _end.z },
        1, 1, false)
      if (proj.splash) {
        _hitAt.x = _prev.x + stepX * worldT
        _hitAt.y = _prev.y + stepY * worldT
        _hitAt.z = _prev.z + stepZ * worldT
        addSplashStrikes(state, owner, _hitAt, proj.origin, proj.weapon, proj.power, -1, strikes)
      }
      continue
    }

    proj.x = _end.x; proj.y = _end.y; proj.z = _end.z
    proj.traveled += segLen
    list[w++] = proj
  }
  if (w !== list.length) {
    list.length = w
    syncPublicArrays(state)
  }
}

export function stepDragoonPods(state, dt, strikes, impacts) {
  const pods = state[POD_SYM]
  if (!pods?.length) return
  const ex = ensureSimWasmSync()
  let w = 0
  const now = state.time
  const players = state.players
  for (let i = 0; i < pods.length; i++) {
    const pod = pods[i]
    if (pod.hp <= 0 || now >= pod.expiresAt) continue
    const owner = players[pod.owner]
    if (!owner || owner.vacant || owner.hp <= 0) continue

    if (pod.mode === 0) {
      pod.age = (pod.age || 0) + dt
      const desired = followOffsetInto(_dock, owner, pod.index, pod.podCount || DRAGOON_COUNT)
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.x = desired.x; pod.y = desired.y; pod.z = desired.z
      if (!pod.fired && now >= pod.nextFireAt - 1e-8) {
        pod.fired = true
        const q = pod.target >= 0 ? players[pod.target] : null
        const podOrigin = { x: pod.x, y: pod.y, z: pod.z }
        if (q && q === pod.targetObj && q.deaths === pod.targetDeaths && !q.vacant && q.hp > 0 && !q.invuln && q.team !== pod.team) {
          const qc = { x: q.x, y: q.y + 1.6, z: q.z }
          if (obstruction(podOrigin, qc, 0, state.damageChunks, state.airspace) >= 1) {
            if (!contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144, 1, true)) {
              strikes.push({ p: owner, q, power: pod.power, weapon: 6, origin: podOrigin, downValue: pod.downValue || undefined })
            }
          } else {
            contact(state, impacts, owner, 6, podOrigin, qc, pod.power / 144)
          }
        } else if (pod.aimAt) {
          contact(state, impacts, owner, 6, podOrigin, pod.aimAt, pod.power / 144)
        }
      }
      pods[w++] = pod
      continue
    }

    pod.age = (pod.age || 0) + dt
    pod.phaseAge = (pod.phaseAge || 0) + dt
    const invDt = dt > 1e-5 ? 1 / dt : 60
    const target = pod.target >= 0 ? players[pod.target] : null
    const targetAlive = Boolean(
      target && target === pod.targetObj && target.deaths === pod.targetDeaths && !target.vacant && target.hp > 0
    )

    if (pod.phase === DRAGOON_PHASE_LAUNCH) {
      if (!targetAlive) {
        pod.phase = DRAGOON_PHASE_RECALL
        pod.phaseAge = 0
        pod.phaseDur = DRAGOON_SWARM_RECALL_SEC
        pod.startX = pod.x; pod.startY = pod.y; pod.startZ = pod.z
        pods[w++] = pod
        continue
      }
      const tc = centerInto(_tc, target)
      const u = Math.min(1, pod.phaseAge / Math.max(1e-4, pod.phaseDur || DRAGOON_SWARM_LAUNCH_SEC))
      bindViews(ex)
      const b = _kernelBase
      _f32[b] = pod.startX; _f32[b + 1] = pod.startY; _f32[b + 2] = pod.startZ
      _f32[b + 3] = tc.x; _f32[b + 4] = tc.y; _f32[b + 5] = tc.z
      _f32[b + 6] = pod.angle; _f32[b + 7] = pod.elevPhase; _f32[b + 8] = u
      _f32[b + 9] = pod.arcSide || 1; _f32[b + 10] = pod.arcLift || 2.4; _f32[b + 11] = pod.index
      ex.sim_kernel_step_pod_orbit(0, pod.podCount || DRAGOON_COUNT)
      const nx = _f32[b], ny = _f32[b + 1], nz = _f32[b + 2]
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.vx = (nx - pod.x) * invDt; pod.vy = (ny - pod.y) * invDt; pod.vz = (nz - pod.z) * invDt
      pod.yaw = Math.atan2(pod.vx, -pod.vz)
      pod.pitch = Math.atan2(pod.vy, Math.max(1e-4, Math.hypot(pod.vx, pod.vz)))
      pod.x = nx; pod.y = ny; pod.z = nz
      if (u >= 1 - 1e-6) {
        pod.phase = DRAGOON_PHASE_ORBIT
        pod.phaseAge = 0
        pod.phaseDur = DRAGOON_SWARM_DURATION
        pod.nextFireAt = Math.min(pod.nextFireAt, now + 0.12 + (pod.index / (pod.podCount || DRAGOON_COUNT)) * DRAGOON_SWARM_POKE_INTERVAL)
      }
      pods[w++] = pod
      continue
    }

    if (pod.phase === DRAGOON_PHASE_RECALL) {
      const u = Math.min(1, pod.phaseAge / Math.max(1e-4, pod.phaseDur || DRAGOON_SWARM_RECALL_SEC))
      if (u >= 1 - 1e-6) continue
      const dock = swarmWingOffsetInto(_dock, owner, pod.index, pod.podCount || DRAGOON_COUNT)
      bindViews(ex)
      const b = _kernelBase
      _f32[b] = pod.startX; _f32[b + 1] = pod.startY; _f32[b + 2] = pod.startZ
      _f32[b + 3] = dock.x; _f32[b + 4] = dock.y; _f32[b + 5] = dock.z
      _f32[b + 8] = u
      ex.sim_kernel_step_pod_orbit(2, pod.podCount || DRAGOON_COUNT)
      const nx = _f32[b], ny = _f32[b + 1], nz = _f32[b + 2]
      pod.px = pod.x; pod.py = pod.y; pod.pz = pod.z
      pod.vx = (nx - pod.x) * invDt; pod.vy = (ny - pod.y) * invDt; pod.vz = (nz - pod.z) * invDt
      pod.yaw = Math.atan2(pod.vx, -pod.vz)
      pod.pitch = Math.atan2(pod.vy, Math.max(1e-4, Math.hypot(pod.vx, pod.vz)))
      pod.x = nx; pod.y = ny; pod.z = nz
      pods[w++] = pod
      continue
    }

    if (!targetAlive || pod.phaseAge >= (pod.phaseDur || DRAGOON_SWARM_DURATION) - 1e-8) {
      pod.phase = DRAGOON_PHASE_RECALL
      pod.phaseAge = 0
      pod.phaseDur = DRAGOON_SWARM_RECALL_SEC
      pod.startX = pod.x; pod.startY = pod.y; pod.startZ = pod.z
      pods[w++] = pod
      continue
    }

    const tc = centerInto(_tc, target)
    _prev.x = pod.x; _prev.y = pod.y; _prev.z = pod.z
    pod.px = _prev.x; pod.py = _prev.y; pod.pz = _prev.z
    pod.angle += pod.orbitSpeed * dt
    bindViews(ex)
    const b = _kernelBase
    _f32[b + 3] = tc.x; _f32[b + 4] = tc.y; _f32[b + 5] = tc.z
    _f32[b + 6] = pod.angle; _f32[b + 7] = pod.elevPhase
    ex.sim_kernel_step_pod_orbit(1, pod.podCount || DRAGOON_COUNT)
    const nx = _f32[b], ny = _f32[b + 1], nz = _f32[b + 2]
    _end.x = nx; _end.y = ny; _end.z = nz

    // Reuse `obs` in surfaceContact(..., obs) to avoid redundant raycast.
    const obs = obstruction(_prev, _end, 0.25, state.damageChunks, state.airspace)
    if (obs < 1) {
      pod.hp = 0
      emitRaw(state, 'podBreak', owner, target.id, { x: nx, y: ny, z: nz }, { weapon: 6, combo: 2 })
      continue
    }
    const surf = surfaceContact(state, _prev, _end, now, obs)
    if (surf) {
      pod.hp = 0
      emitRaw(state, 'podBreak', owner, target.id, { x: surf.x, y: surf.y, z: surf.z }, { weapon: 6, combo: 2 })
      continue
    }
    const roofY = floorAt(nx, nz, 0.35, state.damageChunks, ny, 0.8, state.airspace)
    if (roofY > ny + 0.05) {
      pod.hp = 0
      emitRaw(state, 'podBreak', owner, target.id, { x: nx, y: ny, z: nz }, { weapon: 6, combo: 2 })
      continue
    }

    pod.vx = (nx - _prev.x) * invDt; pod.vy = (ny - _prev.y) * invDt; pod.vz = (nz - _prev.z) * invDt
    pod.x = nx; pod.y = ny; pod.z = nz
    pod.yaw = Math.atan2(tc.x - nx, -(tc.z - nz))
    pod.pitch = Math.atan2(tc.y - ny, Math.max(1e-4, Math.hypot(tc.x - nx, tc.z - nz)))

    if (now >= pod.nextFireAt - 1e-8) {
      pod.nextFireAt += DRAGOON_SWARM_POKE_INTERVAL
      if (!target.invuln && pod.cycleTracker.dealt < DRAGOON_SWARM_MAX_CYCLE_DAMAGE) {
        const podOrigin = { x: pod.x, y: pod.y, z: pod.z }
        emitRaw(state, 'podFire', owner, target.id, podOrigin, { weapon: 6, hand: pod.index, combo: 1 })
        if (obstruction(podOrigin, tc, 0, state.damageChunks, state.airspace) >= 1) {
          pod.cycleTracker.dealt += DRAGOON_SWARM_POKE_DAMAGE
          strikes.push({ p: owner, q: target, power: DRAGOON_SWARM_POKE_DAMAGE, weapon: 6, origin: podOrigin, nonFatal: true })
        }
      }
    }
    pods[w++] = pod
  }
  if (w !== pods.length) {
    pods.length = w
    syncPublicArrays(state)
  }
}

// ── Combat Orchestration (Cartridge v4 + EX Director + WASM kernels) ────────

const gun = Symbol('weapons')
const identity = Symbol('identity')
const ultKeep = Symbol('ultState')

function syncUltFromExternal(p, g) {
  if (!g?.ult) return
  if (Number.isFinite(p.sp) && Math.abs(p.sp - (g.lastSyncedSp ?? 0)) > 1e-6) {
    const pct = Math.max(0, Math.min(100, p.sp))
    g.ult = createUltState({
      ...g.ult,
      charge: (pct / 100) * g.ult.chargeCost,
      ultActive: g.ultActive
    })
  }
}

function syncUltToPublic(p, g) {
  if (!g?.ult) return
  p.sp = ultPercent(g.ult)
  const val = Boolean(g.ultActive)
  const desc = Object.getOwnPropertyDescriptor(p, 'ultActive')
  if (!desc) Object.defineProperty(p, 'ultActive', { value: val, writable: true, enumerable: false, configurable: true })
  else p.ultActive = val
  g.lastSyncedSp = p.sp
}

function charge(p, amount) {
  const g = p?.[gun]
  if (!g?.ult) {
    p.sp = Math.min(100, (p.sp ?? 0) + amount)
    return
  }
  syncUltFromExternal(p, g)
  if (g.ult.ultActive) return
  const pts = (amount / 100) * g.ult.chargeCost
  g.ult = awardUltDamage(g.ult, pts, { ratio: 1 })
  syncUltToPublic(p, g)
}

function defaultDownValueFor(p, weapon, combo = 0) {
  if (weapon === 1) {
    if (combo === 3) return 45
    if (combo === 4) return 55
    return 30
  }
  if (weapon === 5) return 55
  if (weapon === 7) return 40
  if (weapon === 8) return 75
  if (weapon === 6) return 18
  if (weapon === 4) return 35
  return 18
}

function resolveUnitSlot(weapon) {
  if (weapon >= 1 && weapon <= 3) return weapon
  if (weapon === 5) return 2
  if (weapon === 6) return 1
  if (weapon === 7 || weapon === 8) return 3
  return 1
}

function mapUnitWeaponCode(spec) {
  if (!spec) return 2
  if (spec.behavior === 'melee-combo') return 1
  if (spec.behavior === 'hitscan-sniper') return 5
  if (spec.behavior === 'remote-pod') return 6
  if (spec.behavior === 'close-burst') return 8
  if (spec.behavior === 'tethered' || spec.behavior === 'boomerang') return 7
  return 2
}

function teamCooldownMult(state, p) {
  return state?.teamUps?.byPlayer?.[p.id]?.mods?.cooldownRegenMult ?? 1
}

function teamShieldBreakMult(state, p) {
  return state?.teamUps?.byPlayer?.[p.id]?.mods?.shieldBreakMult ?? 1
}

const _fireAim = { yaw: 0, pitch: 0, x: NaN, y: NaN, z: NaN, hasPoint: false }

function resolveFireAim(p, input) {
  _fireAim.yaw = Number.isFinite(input?.aimYaw) ? input.aimYaw : (p.yaw || 0)
  _fireAim.pitch = Number.isFinite(input?.aimPitch) ? input.aimPitch : (p.pitch || 0)
  const hasPt = Number.isFinite(input?.aimX) && Number.isFinite(input?.aimY) && Number.isFinite(input?.aimZ)
  _fireAim.hasPoint = hasPt
  _fireAim.x = hasPt ? input.aimX : NaN
  _fireAim.y = hasPt ? input.aimY : NaN
  _fireAim.z = hasPt ? input.aimZ : NaN
  return _fireAim
}

function defaultWeaponAmmo() {
  return [0, 0, arsenal[2].maxAmmo, 0, 0, arsenal[5].maxAmmo, arsenal[6].maxAmmo, arsenal[7].maxAmmo, arsenal[8].maxAmmo, arsenal[2].maxAmmo, arsenal[2].maxAmmo]
}

function syncPublicWeaponSlots(p, g, now) {
  const wa = p.weaponAmmo
  const wf = p.weaponReloadFrac
  const wc = p.weaponCd
  if ((p.unit ?? 0) > 0 && g.unitAmmo) {
    if (!Object.getOwnPropertyDescriptor(p, 'unitAmmo')) {
      Object.defineProperties(p, {
        unitAmmo: { value: [0, 0, 0, 0], writable: true, enumerable: false, configurable: true },
        unitMaxAmmo: { value: [0, 0, 0, 0], writable: true, enumerable: false, configurable: true },
        unitCd: { value: [0, 0, 0, 0], writable: true, enumerable: false, configurable: true },
        unitReloadFrac: { value: [0, 0, 0, 0], writable: true, enumerable: false, configurable: true }
      })
    }
    for (let s = 1; s <= 3; s++) {
      const spec = resolveActiveWeaponSpec(p.unit, p.mobilityMode ?? 0, s, p.altMask ?? 0)
      p.unitAmmo[s] = spec && spec.maxAmmo > 0 ? g.unitAmmo[s] : 0
      p.unitMaxAmmo[s] = spec?.maxAmmo || 0
      p.unitCd[s] = g.unitCd[s]
      p.unitReloadFrac[s] = g.unitReloadFrac[s]
    }
    const activeSlot = resolveUnitSlot(p.weapon)
    p.ammo = p.unitAmmo[activeSlot] ?? 0
    p.maxAmmo = arsenal[ammoSlotOf(p.weapon)]?.maxAmmo || 12
    g.lastSyncedAmmo = p.ammo
    g.lastSyncedWeapon = p.weapon
    const ohUntil = g.unitOverheatUntil[activeSlot] ?? 0
    p.weaponOverheat = Math.max(0, ohUntil - now)
    p.weaponOverheated = p.weaponOverheat > 0
    p.unitForm = resolveFormSpec(p.unit, p.mobilityMode ?? 0)?.id ?? 'standard'
    return
  }
  wa[9] = wa[10] = wa[2]
  wf[9] = wf[10] = wf[2]
  wc[0] = 0
  wc[1] = g.heavySlashCd
  wc[2] = g.weaponCd[2]
  wc[3] = p.skill ?? 0
  wc[4] = 0
  wc[5] = g.weaponCd[5]
  wc[6] = Math.max(g.weaponCd[6], p.dragoonSwarmCd ?? 0)
  wc[7] = g.weaponCd[7]
  wc[8] = g.weaponCd[8]
  wc[9] = g.weaponCd[9]
  wc[10] = g.weaponCd[10]
  const slot = ammoSlotOf(p.weapon)
  p.ammo = wa[slot] ?? 0
  p.maxAmmo = arsenal[slot]?.maxAmmo || 12
  g.lastSyncedAmmo = p.ammo
  g.lastSyncedWeapon = p.weapon
  const ohUntil = g.weaponOverheatUntil[slot] ?? 0
  p.weaponOverheat = Math.max(0, ohUntil - now)
  p.weaponOverheated = p.weaponOverheat > 0
  p.unitForm = resolveFormSpec(0, p.mobilityMode ?? 0)?.id ?? 'heavy'
}

function touchCombat(p, now) {
  const g = p?.[gun]
  if (!g) return
  g.lastCombatAt = now
  g.outOfCombatSec = 0
  g.healDelayRemaining = autoHealDelay
  p.autoHealing = false
}

function emit(state, type, p, q, at, data) {
  state.events.push({ type, id: p.id, target: q?.id ?? -1, ...at, ...data })
}

function initUnitAmmo(p, g) {
  g.unitAmmo = new Float64Array(4)
  g.unitCd = new Float64Array(4)
  g.unitReloadTimer = new Float64Array(4)
  g.unitReloadDelayLeft = new Float64Array(4)
  g.unitReloadFrac = new Float64Array(4)
  g.unitOverheatUntil = new Float64Array(4)
  g.unitFormSeen = p.mobilityMode ?? 0
  for (let s = 1; s <= 3; s++) {
    const spec = resolveActiveWeaponSpec(p.unit ?? 0, p.mobilityMode ?? 0, s, p.altMask ?? 0)
    g.unitAmmo[s] = spec?.maxAmmo ?? 0
  }
}

export function arm(p, now = 0) {
  p.unit = isValidPlayableUnit(p.unit) ? p.unit : 0
  p.altMask = Number.isInteger(p.altMask) ? p.altMask : 0
  p.pendingUnit = isValidPlayableUnit(p.pendingUnit) ? p.pendingUnit : null
  p.guard = 0
  p.stow = false
  p.autoHealing = false
  p.overdrive = 0
  p.ultWindup = 0
  p.ultWavesLeft = 0
  p.downValue = 0
  p.lastDownHitAt = -100
  p.knockdownUntil = 0
  p.hitStopUntil = 0
  p.exLockedBy = -1
  p.exLockedTarget = -1
  p.guardCounterUntil = 0
  if (!Object.getOwnPropertyDescriptor(p, 'statusBits')) {
    Object.defineProperties(p, {
      statusBits: { value: 0, writable: true, configurable: true, enumerable: false },
      damageWear: { value: 0, writable: true, configurable: true, enumerable: false },
      hitImpulseDir: { value: 0, writable: true, configurable: true, enumerable: false },
      partBreakMask: { value: 0, writable: true, configurable: true, enumerable: false }
    })
  } else {
    p.statusBits = 0
    p.damageWear = 0
    p.hitImpulseDir = 0
    p.partBreakMask = 0
  }
  p.weaponAmmo = defaultWeaponAmmo()
  p.weaponCd = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  p.weaponReloadFrac = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  p.dragoonSwarmLeft = 0
  p.dragoonSwarmCd = 0
  p.dragoonSwarmCdMax = DRAGOON_SWARM_CD_SEC
  const s = sniperStateOf(p, true)
  s.scoping = false
  s.charge = 0
  s.revealUntil = 0
  s.lastScopedAt = -1
  p[identity] ??= Symbol()
  const ultSpec = resolveActiveUltSpec(p.unit, p.mobilityMode ?? 0, false)
  const prevUlt = p[ultKeep]
  const ultState = prevUlt
    ? retainUltOnDeath({ ...prevUlt, chargeCost: ultSpec?.chargeCost ?? prevUlt.chargeCost })
    : createUltState({
        chargeCost: ultSpec?.chargeCost ?? DEFAULT_ULT_CHARGE_COST,
        charge: ((Math.max(0, Math.min(100, p.sp ?? 0))) / 100) * (ultSpec?.chargeCost ?? DEFAULT_ULT_CHARGE_COST)
      })
  p[ultKeep] = ultState
  const g = {
    selected: p.weapon, hand: 1, cooldown: 0, globalCd: 0, saberRecovery: 0,
    weaponCd: new Float64Array(11),
    reloadTimer: new Float64Array(11),
    reloadDelayLeft: new Float64Array(11),
    weaponOverheatUntil: new Float64Array(11),
    combo: 0, chain: 0,
    pending: null, salvo: null, brokenUntil: 0, guardRaisedAt: -100,
    ping: false, nextPing: 0,
    heavySlashCd: 0, ultActive: false, ultElapsed: 0, ultNextWave: 0,
    ultSpec: null, ultTargetId: -1, ultOrigin: null, ultDir: null, ultFiredMap: false, ultLocked: false,
    ult: ultState, lastSyncedSp: ultPercent(ultState),
    meleeSwingAt: -100, meleeSwingReach: 0, meleeSwingDir: null, clashedAt: -100, clashCancelled: -100,
    lastBoost: false,
    fireBuffer: 0, fireBufferWeapon: p.weapon, lastFire: false,
    lastSyncedAmmo: 0, lastSyncedWeapon: p.weapon,
    lastCombatAt: now, outOfCombatSec: 0, healDelayRemaining: autoHealDelay,
    contributors: new Map()
  }
  initUnitAmmo(p, g)
  p[gun] = g
  syncUltToPublic(p, g)
  syncPublicWeaponSlots(p, g, now)
  if (!Object.getOwnPropertyDescriptor(p, 'outOfCombatSec')) {
    Object.defineProperties(p, {
      outOfCombatSec: { configurable: true, enumerable: false, get() { return this[gun]?.outOfCombatSec ?? 0 } },
      healDelayRemaining: { configurable: true, enumerable: false, get() { return this[gun]?.healDelayRemaining ?? autoHealDelay } }
    })
  }
}

export function resetUltForNewPilot(p) {
  delete p[ultKeep]
}

export function applyUnitSwap(state, p, nextUnit) {
  if (!p || !isValidPlayableUnit(nextUnit)) return false
  const g = p[gun]
  if (g?.ult) syncUltFromExternal(p, g)
  const prevUlt = g?.ult ?? p[ultKeep] ?? createUltState({
    chargeCost: resolveActiveUltSpec(p.unit ?? 0, p.mobilityMode ?? 0, !!state?.fullEx)?.chargeCost ?? DEFAULT_ULT_CHARGE_COST,
    charge: ((p.sp ?? 0) / 100) * DEFAULT_ULT_CHARGE_COST
  })
  const nextUltSpec = resolveActiveUltSpec(nextUnit, 0, !!state?.fullEx)
  const nextUlt = retainUltOnSwap(prevUlt, nextUltSpec?.chargeCost ?? DEFAULT_ULT_CHARGE_COST)
  if (p.exLockedTarget >= 0) {
    const t = state?.players?.[p.exLockedTarget]
    if (t) { t.exLockedBy = -1; t.invuln = Math.min(t.invuln || 0, 0.2) }
  }
  clearOwnerEntities(state, p.id)
  p.unit = nextUnit
  p.pendingUnit = null
  p.mobilityMode = 0
  p.altMask = 0
  p.weapon = nextUnit > 0 ? 1 : 5
  p.downValue = 0
  p.knockdownUntil = 0
  p.exLockedBy = -1
  p.exLockedTarget = -1
  p[ultKeep] = nextUlt
  arm(p, state?.time ?? 0)
  p[gun].ult = nextUlt
  p[ultKeep] = nextUlt
  syncUltToPublic(p, p[gun])
  emit(state, 'unitSwap', p, null, center(p), { weapon: p.weapon, amount: nextUnit })
  return true
}

function pulse(state, p) {
  let total = 0
  for (const ally of state.players) {
    if (ally.team !== p.team || ally.hp <= 0 || range(p, ally) > 16) continue
    if (blocked(center(p), center(ally), 0, state.damageChunks, state.airspace)) continue
    const amount = Math.min(ally.maxHp - ally.hp, ally === p ? 115 : 165)
    ally.hp += amount
    total += amount
    const maxShd = ally.maxShieldHp ?? 180
    if (ally.shieldBroken || (ally.shieldCooldownUntil ?? 0) > state.time) {
      ally.shieldBroken = false
      ally.shieldCooldownUntil = 0
      ally.shieldCooldown = 0
    }
    ally.shieldHp = Math.min(maxShd, (ally.shieldHp ?? maxShd) + maxShd * 0.5)
  }
  p.healing += total
  const g = p[gun]
  if (g?.ult) {
    syncUltFromExternal(p, g)
    g.ult = awardUltHeal(g.ult, total)
    p[ultKeep] = g.ult
    syncUltToPublic(p, g)
  } else {
    charge(p, total * 0.053)
  }
  emit(state, 'heal', p, p, center(p), { amount: total })
}

function findSwarmTarget(state, p, spec, lagCtx, fireAim) {
  const locked = state.players[p.target]
  if (locked && !locked.vacant && locked.team !== p.team && locked.hp > 0 && !locked.invuln &&
      range(p, locked) <= spec.range && !blocked(center(p), center(locked), 0, state.damageChunks, state.airspace)) {
    return locked
  }
  return sector(state, p, spec.range, 0.68, lagCtx, fireAim)[0] ?? null
}

function spendSlotAmmo(state, p, g, weapon, cost, triggerOverheat = true) {
  const slot = ammoSlotOf(weapon)
  const spec = arsenal[slot]
  if (!spec || spec.maxAmmo <= 0 || cost <= 0) return
  p.weaponAmmo[slot] = Math.max(0, p.weaponAmmo[slot] - cost)
  g.reloadDelayLeft[slot] = spec.reloadDelay
  g.reloadTimer[slot] = 0
  p.weaponReloadFrac[slot] = 0
  if (slot === 2) {
    p.weaponAmmo[9] = p.weaponAmmo[10] = p.weaponAmmo[2]
    p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = 0
  }
  if (triggerOverheat && p.weaponAmmo[slot] <= 0) {
    g.weaponOverheatUntil[slot] = state.time + WEAPON_OVERHEAT_DURATION
    emit(state, 'overheat', p, null, center(p), { weapon, combo: 1 })
  }
}

function salvo(state, p, g, spec, lagCtx, fireAim, rateMult, forceSwarm = false) {
  if ((p.dragoonSwarmCd ?? 0) > 1e-8) return false
  const mode = forceSwarm || p.dragoonMode === 1 ? 1 : 0
  if (mode === 1) {
    const target = findSwarmTarget(state, p, spec, lagCtx, fireAim)
    if (!target) {
      emit(state, 'dryFire', p, null, center(p), { weapon: 6, combo: 1 })
      g.weaponCd[6] = 0.25 / rateMult
      g.globalCd = GLOBAL_CADENCE_CD / rateMult
      return false
    }
    spawnDragoonSwarm(state, p, target)
    p.weaponAmmo[6] = 0
    g.reloadTimer[6] = 0
    g.reloadDelayLeft[6] = 0
    p.weaponReloadFrac[6] = 0
    p.dragoonSwarmLeft = DRAGOON_SWARM_ACTIVE_SEC
    p.dragoonSwarmCd = DRAGOON_SWARM_CD_SEC
    p.dragoonSwarmCdMax = DRAGOON_SWARM_CD_SEC
    g.weaponCd[6] = DRAGOON_SWARM_CD_SEC
    g.globalCd = GLOBAL_CADENCE_CD / rateMult
    touchCombat(p, state.time)
    return true
  }
  spendSlotAmmo(state, p, g, 6, spec.cost, true)
  g.weaponCd[6] = spec.recovery / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  const targets = sector(state, p, spec.range, 0.68, lagCtx, fireAim)
  targets.length = Math.min(8, targets.length)
  spawnDragoonFollow(state, p, targets, spec, fireAim)
  touchCombat(p, state.time)
  return true
}

function skill(state, p) {
  p.skill = cooldowns[p.role]
  if (p.role === 2) {
    pulse(state, p)
  } else if (p.role === 1) {
    p.shield = 4
    emit(state, 'shield', p, p, center(p))
  } else {
    p.overdrive = OVERDRIVE_DURATION
    emit(state, 'overdrive', p, p, center(p), { amount: OVERDRIVE_DURATION, weapon: 3 })
  }
}

function saber(state, p, g, strikes, spec, combo, impacts, lagCtx, fireAim) {
  const isHeavy = combo === 4
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  const q = sector(state, p, spec.range, isHeavy ? 0.45 : 0.38, lagCtx, fireAim)[0]
  g.combo = isHeavy ? 0 : combo
  g.chain = isHeavy ? 0 : 0.75
  g.saberRecovery = (combo === 3 ? 0.62 : spec.recovery) / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  if (isHeavy) g.heavySlashCd = HEAVY_SLASH_COOLDOWN / rateMult
  let targetPose = null
  if (q) {
    if (lagCtx && resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) targetPose = lagCtx.targetScratch
    const aimAt = targetPose ?? q
    face(p, aimAt)
    const d = range(p, aimAt)
    if (d > 2.45 && (isHeavy || p.boost >= 5)) {
      if (p.boost >= 5) p.boost -= 5
      const scale = (d - 2.45) / d
      displace(p, (aimAt.x - p.x) * scale, (aimAt.z - p.z) * scale, (aimAt.y - p.y) * scale, state.damageChunks, state.airspace)
    }
  } else if (isHeavy) {
    const cp = Math.cos(fireAim.pitch || 0)
    const dist = 7
    displace(p, Math.sin(fireAim.yaw || 0) * cp * dist, -Math.cos(fireAim.yaw || 0) * cp * dist, Math.sin(fireAim.pitch || 0) * dist, state.damageChunks, state.airspace)
  }
  const hitCenter = q
    ? (targetPose ? { x: targetPose.x, y: targetPose.y + targetPose.centerY, z: targetPose.z } : center(q))
    : null
  let hit = q && range(p, targetPose ?? q) <= 4.6 && !blocked(center(p), hitCenter, 0, state.damageChunks, state.airspace) ? q : null
  let at = hit ? hitCenter : impact(p, 4, state.damageChunks, state.airspace)
  const stop = contact(state, impacts, p, 1, center(p), at, 1, combo, !!hit)
  if (stop) { at = stop; hit = null }
  const swingCp = Math.cos(fireAim.pitch || 0)
  g.meleeSwingAt = state.time
  g.meleeSwingReach = Math.max(MELEE_CLASH_REACH, spec.range || 12)
  g.meleeSwingDir = {
    x: Math.sin(fireAim.yaw || 0) * swingCp,
    y: Math.sin(fireAim.pitch || 0),
    z: -Math.cos(fireAim.yaw || 0) * swingCp
  }
  emit(state, 'slash', p, hit, at, { weapon: 1, combo })
  const saberPower = [0, spec.power, 80, 115, HEAVY_SLASH_DAMAGE][combo] ?? spec.power
  damagePodsInRadius(state, p, center(p), DRAGOON_SABER_HIT_RADIUS, saberPower, 1)
  if (hit) strikes.push({
    p, q: hit, weapon: 1, origin: center(p), power: saberPower, combo,
    push: combo === 3 || isHeavy ? 4 : 0,
    downValue: isHeavy ? 55 : combo === 3 ? 45 : 30
  })
}

function twinSalvo(state, p, g, spec, input, fireAim) {
  const origin = center(p)
  const yaw = fireAim.yaw
  const pitch = fireAim.pitch
  const cp = Math.cos(pitch)
  const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
  let aimPt = null
  if (fireAim.hasPoint) {
    const along = (fireAim.x - origin.x) * dir.x + (fireAim.y - origin.y) * dir.y + (fireAim.z - origin.z) * dir.z
    if (along >= 4.5) aimPt = { x: fireAim.x, y: fireAim.y, z: fireAim.z }
  }
  if (!aimPt) {
    const onRay = trace(state, p, spec.range, null, fireAim)
    if (onRay) {
      const qc = center(onRay)
      const along = (qc.x - origin.x) * dir.x + (qc.y - origin.y) * dir.y + (qc.z - origin.z) * dir.z
      if (along >= 4.5) aimPt = { x: origin.x + dir.x * along, y: origin.y + dir.y * along, z: origin.z + dir.z * along }
    }
  }
  if (!aimPt) aimPt = impactAlong(origin, dir, spec.range, state.damageChunks, state.airspace)
  const rx = Math.cos(yaw) * 0.55
  const rz = Math.sin(yaw) * 0.55
  const perPower = TWIN_SALVO_DAMAGE / 2
  const at = impactAlong(origin, dir, spec.range, state.damageChunks, state.airspace)
  for (const [hand, sign] of [[1, -1], [2, 1]]) {
    const muzzle = { x: origin.x + rx * sign, y: origin.y, z: origin.z + rz * sign }
    const dx = aimPt.x - muzzle.x, dy = aimPt.y - muzzle.y, dz = aimPt.z - muzzle.z
    const len = Math.hypot(dx, dy, dz)
    const muzzleDir = len > 0.5 ? { x: dx / len, y: dy / len, z: dz / len } : dir
    spawnProjectile(state, p, 2, muzzleDir, {
      origin: muzzle, hand, power: perPower, push: 0, maxDist: spec.range,
      target: -1, tracking: false, aimAssist: !!input?.aimAssist
    })
    emit(state, 'shot', p, null, at, { weapon: 2, hand })
  }
  spendSlotAmmo(state, p, g, 2, TWIN_SALVO_COST, true)
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  g.weaponCd[2] = TWIN_SALVO_RECOVERY / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  touchCombat(p, state.time)
}

function impulse(p, from, to, force, launch = false) {
  const d = force / Math.max(0.1, range(from, to))
  const v = p[gun].impulse ??= { x: 0, y: 0, z: 0, launch: false }
  v.x += (to.x - from.x) * d
  v.y += (to.y - from.y) * d
  v.z += (to.z - from.z) * d
  v.launch ||= launch
}

function guns(state, p, g, strikes, spec, impacts, scoped = false, lagCtx = null, aimAssist = false, fireAim = _fireAim) {
  const weapon = p.weapon
  const origin = center(p)
  const reach = scoped ? SNIPER_SCOPED_RANGE : spec.range
  const yaw = fireAim.yaw
  const pitch = fireAim.pitch
  const cp = Math.cos(pitch)
  const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }

  if (!scoped && PROJECTILE_WEAPONS.has(weapon)) {
    const hand = weapon === 2 ? g.hand : weapon >= 9 ? weapon - 8 : 0
    if (weapon === 2) g.hand = 3 - g.hand
    const proj = spawnProjectile(state, p, weapon, dir, {
      origin, hand, power: spec.power, push: weapon === 7 ? 5 : 0, maxDist: reach,
      target: -1, tracking: false, aimAssist: Boolean(aimAssist)
    })
    const at = impactAlong(origin, dir, reach, state.damageChunks, state.airspace)
    emit(state, 'shot', p, null, at, hand ? { weapon, hand } : { weapon })
    if (weapon === 7 || weapon === 8) impulse(p, at, origin, weapon === 7 ? 0.65 : 1.2)
    return proj
  }

  if (lagCtx) lagCtx.hasHitPos = false
  let q = null
  let crit = false
  if (scoped) {
    const hit = traceSniper(state, p, reach, lagCtx, fireAim)
    q = hit?.target ?? null
    crit = Boolean(hit?.crit)
  } else {
    q = trace(state, p, reach, lagCtx, fireAim)
  }
  let at = q
    ? (lagCtx?.hasHitPos ? { x: lagCtx.hitX, y: lagCtx.hitY, z: lagCtx.hitZ } : aimPoint(state, p, q))
    : impactAlong(origin, dir, reach, state.damageChunks, state.airspace)
  const stop = contact(state, impacts, p, weapon, origin, at, 1, 1, !!q)
  if (stop) { at = stop; q = null; crit = false }
  const s = sniperStateOf(p, true)
  const chargeLevel = scoped ? Math.max(0, Math.min(1, s.charge || 0)) : 0
  const power = scoped ? sniperDamage(chargeLevel, crit) : (p.target < 0 ? spec.power : spec.lockPower)
  const hand = weapon === 2 ? g.hand : weapon >= 9 ? weapon - 8 : 0
  if (weapon === 2) g.hand = 3 - g.hand
  if (scoped) {
    s.charge = 0
    s.revealUntil = state.time + SNIPER_REVEAL_DURATION
  }
  damagePodsAlongSegment(state, p, origin, at, power, undefined, 0, false)
  const shotData = scoped
    ? { weapon, hand: 3, scoped: true, charge: Math.round(chargeLevel * 100), crit }
    : (hand ? { weapon, hand } : { weapon })
  emit(state, 'shot', p, q, at, shotData)
  if (q) strikes.push({ p, q, power, weapon, origin, push: weapon === 7 ? 5 : 0, crit, scoped })
  if (weapon === 8) {
    const near = { x: at.x + (origin.x - at.x) * 0.001, y: at.y + (origin.y - at.y) * 0.001, z: at.z + (origin.z - at.z) * 0.001 }
    for (const other of state.players) {
      if (other === q || other.team === p.team || !other.hp || other.invuln) continue
      let to
      if (lagCtx) {
        if (!resolveTargetForHit(lagCtx, other, lagCtx.targetScratch)) continue
        to = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
      } else {
        to = center(other)
      }
      const d = range(at, to)
      if (d >= 7 || blocked(origin, to, 0, state.damageChunks, state.airspace) || blocked(near, to, 0, state.damageChunks, state.airspace)) continue
      if (bodyBetween(state, origin, to)) continue
      strikes.push({ p, q: other, weapon, origin, power: Math.ceil(power * 0.7 * (1 - d / 7)) })
    }
  }
  if (weapon === 7 || weapon === 8) impulse(p, at, origin, weapon === 7 ? 0.65 : 1.2)
}

function emitUltThreat(state, p, rangeLimit) {
  const origin = center(p)
  for (const q of state.players) {
    if (!q || q.vacant || q.team === p.team || q.hp <= 0) continue
    if (range(p, q) <= rangeLimit) emit(state, 'ultThreat', p, q, origin, { weapon: 4, combo: 0 })
  }
}

function startUlt(state, p, g, fireAim = _fireAim, lagCtx = null) {
  const ultSpec = resolveActiveUltSpec(p.unit ?? 0, p.mobilityMode ?? 0, !!state.fullEx)
  const category = ultSpec?.category ?? 'group-barrage'
  const dur = ultSpec?.duration ?? 3.5

  syncUltFromExternal(p, g)
  g.ult = createUltState({
    ...g.ult,
    chargeCost: ultSpec?.chargeCost ?? g.ult?.chargeCost ?? DEFAULT_ULT_CHARGE_COST,
    charge: ultSpec?.chargeCost ?? g.ult?.chargeCost ?? DEFAULT_ULT_CHARGE_COST,
    ultActive: false
  })
  g.ult = consumeUlt(g.ult)
  p[ultKeep] = g.ult
  syncUltToPublic(p, g)
  p.invuln = 0
  if (g.pending?.weapon === 1) g.pending = null
  g.ultSpec = ultSpec
  g.ultTargetId = -1
  g.ultOrigin = center(p)
  const yaw = fireAim?.yaw ?? p.yaw ?? 0
  const pitch = fireAim?.pitch ?? p.pitch ?? 0
  const cp = Math.cos(pitch)
  g.ultDir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
  g.ultFiredMap = false
  g.ultLocked = false
  g.ultElapsed = 0
  g.ultNextWave = 0
  touchCombat(p, state.time)

  if (category === 'single-combo') {
    const reach = ultSpec?.range || 16
    const q = sector(state, p, reach, 0.45, lagCtx, fireAim)[0]
    if (!q || blocked(center(p), center(q), 0, state.damageChunks, state.airspace)) {
      g.ultActive = false
      g.ult = endUlt(g.ult)
      g.ult = createUltState({ ...g.ult, charge: g.ult.chargeCost * EX_OPENER_WHIFF_REFUND, ultActive: false })
      p[ultKeep] = g.ult
      syncUltToPublic(p, g)
      g.globalCd = EX_OPENER_WHIFF_RECOVERY
      p.ultWindup = 0
      p.ultWavesLeft = 0
      emit(state, 'ultWhiff', p, null, center(p), { weapon: 4, amount: Math.round(EX_OPENER_WHIFF_REFUND * 100) })
      return
    }
    g.ultActive = true
    g.ultLocked = true
    g.ultTargetId = q.id
    p.exLockedTarget = q.id
    q.exLockedBy = p.id
    p.invuln = Math.max(p.invuln || 0, dur)
    q.invuln = Math.max(q.invuln || 0, dur)
    p.ultWindup = dur
    p.ultWavesLeft = ultSpec?.waves || 4
    face(p, center(q))
    emitUltThreat(state, p, reach)
    emit(state, 'ultCharge', p, q, center(p), { weapon: 4, combo: 0, amount: Math.round(dur * 100) })
    return
  }

  if (category === 'map-cannon') {
    const telegraph = ultSpec?.telegraphSec || MAP_CANNON_TELEGRAPH_SEC
    const reach = ultSpec?.range || 140
    const radius = ultSpec?.corridorRadius || 4.5
    g.ultActive = true
    g.ultLocked = true
    p.ultWindup = telegraph
    p.ultWavesLeft = 1
    p.exLockedTarget = p.id
    emit(state, 'mapWarn', p, null, g.ultOrigin, {
      weapon: 4, combo: 0, amount: Math.round(telegraph * 100),
      dx: g.ultDir.x, dy: g.ultDir.y, dz: g.ultDir.z, radius, range: reach, duration: telegraph
    })
    emit(state, 'ultCharge', p, null, g.ultOrigin, { weapon: 4, combo: 0 })
    return
  }

  g.ultActive = true
  p.ultWindup = (p.unit ?? 0) === 0 ? ULT_WINDUP_DURATION : Math.min(0.45, dur * 0.2)
  p.ultWavesLeft = ultSpec?.waves || 3
  emitUltThreat(state, p, ultSpec?.range || ULT_RANGE)
  emit(state, 'ultCharge', p, null, center(p), { weapon: 4, combo: 0 })
}

function fireMapCannon(state, p, g, strikes, impacts) {
  const ultSpec = g.ultSpec
  const origin = g.ultOrigin ?? center(p)
  const dir = g.ultDir ?? { x: Math.sin(p.yaw || 0), y: 0, z: -Math.cos(p.yaw || 0) }
  const reach = ultSpec?.range || 140
  const radius = ultSpec?.corridorRadius || 4.5
  const power = ultSpec?.power || 260
  const destructMult = ultSpec?.destructPower || 3.0
  for (let d = 6; d <= reach; d += 8) {
    contact(state, impacts, p, 4, origin, { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d }, destructMult / 3)
  }
  const farEnd = { x: origin.x + dir.x * reach, y: origin.y + dir.y * reach, z: origin.z + dir.z * reach }
  let hitCount = 0
  for (const q of state.players) {
    if (!q || q.vacant || q.team === p.team || q.hp <= 0) continue
    if (q.exLockedBy >= 0 || q.exLockedTarget >= 0) continue
    const qc = center(q)
    const rx = qc.x - origin.x, ry = qc.y - origin.y, rz = qc.z - origin.z
    const along = rx * dir.x + ry * dir.y + rz * dir.z
    if (along < 0 || along > reach) continue
    const px = rx - dir.x * along, py = ry - dir.y * along, pz = rz - dir.z * along
    if (px * px + py * py + pz * pz <= radius * radius) {
      hitCount++
      strikes.push({ p, q, power, weapon: 4, origin, push: 10, downValue: 100, bypassInvuln: false, isUlt: true })
      emit(state, 'burst', p, q, qc, { weapon: 4, combo: 0, hand: hitCount % 13 })
    }
  }
  if (!hitCount) emit(state, 'burst', p, null, farEnd, { weapon: 4, combo: 0, hand: 0 })
  emit(state, 'mapFire', p, null, farEnd, { weapon: 4, combo: 0, amount: hitCount })
}

function stepActiveUlt(state, p, g, dt, strikes, impacts, lagCtx) {
  if (!g.ultActive) return
  const ultSpec = g.ultSpec ?? resolveActiveUltSpec(p.unit ?? 0, p.mobilityMode ?? 0, !!state.fullEx)
  const category = ultSpec?.category ?? 'group-barrage'
  const dur = ultSpec?.duration ?? 3.5
  g.ultElapsed += dt

  if (category === 'single-combo') {
    const q = state.players[g.ultTargetId]
    if (!q || q.vacant || q.hp <= 0) {
      g.ultActive = false; g.ultLocked = false; p.exLockedTarget = -1
      p.ultWindup = 0; p.ultWavesLeft = 0
      g.ult = endUlt(g.ult); p[ultKeep] = g.ult; syncUltToPublic(p, g)
      return
    }
    const waves = Math.max(2, ultSpec?.waves || 4)
    const totalPower = ultSpec?.power || 340
    const perWave = Math.round(totalPower / waves)
    p.ultWindup = Math.max(0, dur - g.ultElapsed)
    let unlockAfter = false
    while (g.ultNextWave < waves) {
      const waveAt = ((g.ultNextWave + 1) / waves) * dur
      if (g.ultElapsed < waveAt - 1e-8) break
      const waveIdx = g.ultNextWave++
      const isFinal = waveIdx === waves - 1
      p.ultWavesLeft = waves - g.ultNextWave
      emit(state, 'burst', p, q, center(q), { weapon: 4, combo: waveIdx, hand: waveIdx })
      strikes.push({
        p, q, power: isFinal ? (totalPower - perWave * (waves - 1)) : perWave,
        weapon: 4, origin: center(p), combo: waveIdx, nonFatal: !isFinal,
        exTarget: true, isFinalEx: isFinal, isUlt: true,
        push: isFinal ? 12 : 0, downValue: isFinal ? 100 : 0
      })
      if (isFinal) unlockAfter = true
    }
    if (g.ultElapsed >= dur - 1e-8 || g.ultNextWave >= waves) {
      g.ultActive = false; g.ultLocked = false; p.ultWindup = 0; p.ultWavesLeft = 0
      g.ult = endUlt(g.ult); p[ultKeep] = g.ult; syncUltToPublic(p, g)
      if (!unlockAfter) {
        p.exLockedTarget = -1; q.exLockedBy = -1; p.invuln = 0
        if (q.hp > 0) q.invuln = Math.min(q.invuln || 0, 0.25)
      }
    }
    return
  }

  if (category === 'map-cannon') {
    const telegraph = ultSpec?.telegraphSec || MAP_CANNON_TELEGRAPH_SEC
    p.ultWindup = Math.max(0, telegraph - g.ultElapsed)
    if (!g.ultFiredMap && g.ultElapsed >= telegraph - 1e-8) {
      g.ultFiredMap = true
      p.ultWavesLeft = 0
      fireMapCannon(state, p, g, strikes, impacts)
    }
    if (g.ultFiredMap && g.ultElapsed >= telegraph + 0.35) {
      g.ultActive = false; g.ultLocked = false; p.exLockedTarget = -1
      p.ultWindup = 0; p.ultWavesLeft = 0
      g.ult = endUlt(g.ult); p[ultKeep] = g.ult; syncUltToPublic(p, g)
    }
    return
  }

  if ((p.unit ?? 0) === 0) {
    p.ultWindup = Math.max(0, ULT_WINDUP_DURATION - g.ultElapsed)
    while (g.ultNextWave < ULT_WAVE_TIMES.length && g.ultElapsed >= ULT_WAVE_TIMES[g.ultNextWave] - 1e-8) {
      const waveIdx = g.ultNextWave++
      p.ultWavesLeft = ULT_WAVE_TIMES.length - g.ultNextWave
      fireUltWave(state, p, waveIdx, strikes, impacts, lagCtx)
    }
    if (g.ultNextWave >= ULT_WAVE_TIMES.length) {
      g.ultActive = false; p.ultWindup = 0; p.ultWavesLeft = 0
      g.ult = endUlt(g.ult); p[ultKeep] = g.ult; syncUltToPublic(p, g)
    }
    return
  }

  const waves = Math.max(1, ultSpec?.waves || 3)
  const windup = Math.min(0.4, dur * 0.2)
  const activeSpan = Math.max(0.4, dur - windup)
  const perWavePower = Math.round((ultSpec?.power || 310) / waves)
  const ultRange = ultSpec?.range || ULT_RANGE
  p.ultWindup = Math.max(0, windup - g.ultElapsed)
  while (g.ultNextWave < waves) {
    const waveAt = windup + (g.ultNextWave / waves) * activeSpan
    if (g.ultElapsed < waveAt - 1e-8) break
    const waveIdx = g.ultNextWave++
    p.ultWavesLeft = waves - g.ultNextWave
    const targets = sector(state, p, ultRange, ULT_CONE_COS, lagCtx)
    if (targets.length > 12) targets.length = 12
    if (!targets.length) {
      const at = impact(p, ultRange, state.damageChunks, state.airspace)
      const end = contact(state, impacts, p, 4, center(p), at)
      emit(state, 'burst', p, null, end ?? at, { weapon: 4, combo: waveIdx, hand: 0 })
      continue
    }
    for (let i = 0; i < targets.length; i++) {
      const q = targets[i]
      const origin = center(p)
      const at = center(q)
      const stop = contact(state, impacts, p, 4, origin, at, 1, 1, true)
      emit(state, 'burst', p, stop ? null : q, stop ?? at, { weapon: 4, combo: waveIdx, hand: i % 13 })
      if (!stop) strikes.push({ p, q, power: perWavePower, origin, weapon: 4, combo: waveIdx, isUlt: true, downValue: 25 })
    }
    if (resolveUnitCapabilities(p.unit ?? 0)?.launchBarrageOnUlt?.kind === 'fatum-pass' && targets[0]) {
      const qc = center(targets[0]), oc = center(p)
      spawnFatumPass(state, p, ultSpec, targets[0], { x: qc.x - oc.x, y: qc.y - oc.y, z: qc.z - oc.z }, { power: Math.round(perWavePower * 0.4) })
    }
  }
  if (g.ultNextWave >= waves) {
    g.ultActive = false; p.ultWindup = 0; p.ultWavesLeft = 0
    g.ult = endUlt(g.ult); p[ultKeep] = g.ult; syncUltToPublic(p, g)
  }
}

function fireUltWave(state, p, waveIndex, strikes, impacts, lagCtx) {
  const targets = sector(state, p, ULT_RANGE, ULT_CONE_COS, lagCtx)
  if (targets.length > 12) targets.length = 12
  if (!targets.length) {
    const at = impact(p, ULT_RANGE, state.damageChunks, state.airspace)
    const end = contact(state, impacts, p, 4, center(p), at)
    emit(state, 'burst', p, null, end ?? at, { weapon: 4, combo: waveIndex, hand: 0 })
    return
  }
  for (let i = 0; i < targets.length; i++) {
    const q = targets[i]
    const origin = center(p)
    let at
    if (lagCtx) {
      if (!resolveTargetForHit(lagCtx, q, lagCtx.targetScratch)) continue
      at = { x: lagCtx.targetScratch.x, y: lagCtx.targetScratch.y + lagCtx.targetScratch.centerY, z: lagCtx.targetScratch.z }
    } else {
      at = center(q)
    }
    const stop = contact(state, impacts, p, 4, origin, at, 1, 1, true)
    emit(state, 'burst', p, stop ? null : q, stop ?? at, { weapon: 4, combo: waveIndex, hand: i % 13 })
    if (!stop) strikes.push({ p, q, power: ULT_WAVE_DAMAGE, origin, weapon: 4, combo: waveIndex })
  }
}

export function prepareWeapon(state, p, input, dt, strikes, impacts = []) {
  const g = p[gun]
  p.skill = Math.max(0, p.skill - dt)
  if (g.salvo && g.salvo.time <= state.time + 1e-8) {
    for (const hit of g.salvo.hits) {
      const { q, origin, weapon } = hit
      if (q && (q !== state.players[q.id] || !q.hp)) continue
      if (!q) contact(state, impacts, p, weapon, origin, hit.at)
      else if (blocked(origin, center(q), 0, state.damageChunks, state.airspace)) {
        contact(state, impacts, p, weapon, origin, center(q), hit.power / arsenal[weapon].power)
      } else if (!contact(state, impacts, p, weapon, origin, center(q), hit.power / arsenal[weapon].power, 1, true)) {
        strikes.push(hit)
      }
    }
    g.salvo = null
  }
  const s = sniperStateOf(p, true)
  if (!p.hp) {
    s.scoping = false; s.charge = 0
    g.ultActive = false; p.ultActive = false
    g.ultElapsed = 0; g.ultNextWave = 0
    p.ultWindup = 0; p.ultWavesLeft = 0
    p.overdrive = 0; p.dragoonSwarmLeft = 0; p.dragoonSwarmCd = 0
    return
  }
  const externalAmmo = Number.isFinite(p.ammo) && p.ammo !== g.lastSyncedAmmo ? p.ammo : null
  p.shield = Math.max(0, p.shield - dt)
  p.invuln = Math.max(0, p.invuln - dt)
  p.overdrive = Math.max(0, (p.overdrive ?? 0) - dt)
  g.heavySlashCd = Math.max(0, (g.heavySlashCd ?? 0) - dt)
  g.saberRecovery = Math.max(0, (g.saberRecovery ?? 0) - dt)
  g.globalCd = Math.max(0, (g.globalCd ?? 0) - dt)
  for (let w = 1; w <= 10; w++) {
    if (g.weaponCd[w] > 0) g.weaponCd[w] = Math.max(0, g.weaponCd[w] - dt)
  }
  syncUltFromExternal(p, g)
  if (!g.ultActive) {
    const cost = g.ult.chargeCost || DEFAULT_ULT_CHARGE_COST
    const passiveRate = (state.flight && !state.pvp) ? cost * 0.15 : g.ult.passivePerSec
    g.ult = stepUltPassive(g.ult, dt, passiveRate)
    p[ultKeep] = g.ult
    syncUltToPublic(p, g)
  }
  g.chain -= dt

  p.yaw = input.yaw ?? p.yaw
  p.pitch = input.pitch ?? p.pitch
  const boostEdge = !!input.boost && !g.lastBoost
  g.lastBoost = !!input.boost
  if (boostEdge && (g.pending?.weapon === 1 || g.selected === 1)) {
    if (g.pending?.weapon === 1) g.pending = null
    if (g.selected === 1) { g.saberRecovery = 0; g.globalCd = 0 }
  }
  const trigger = posture(state, p, input, g)
  if (input.dragoonMode === 0 || input.dragoonMode === 1) p.dragoonMode = input.dragoonMode

  const isMulti = (p.unit ?? 0) > 0
  if (isMulti && g.unitAmmo) {
    if (g.unitFormSeen !== (p.mobilityMode ?? 0)) {
      g.unitFormSeen = p.mobilityMode ?? 0
      for (let sIdx = 1; sIdx <= 3; sIdx++) {
        const spec = resolveActiveWeaponSpec(p.unit, p.mobilityMode ?? 0, sIdx, p.altMask ?? 0)
        g.unitAmmo[sIdx] = spec?.maxAmmo ?? 0
        g.unitCd[sIdx] = 0; g.unitReloadTimer[sIdx] = 0; g.unitReloadDelayLeft[sIdx] = 0
        g.unitReloadFrac[sIdx] = 0; g.unitOverheatUntil[sIdx] = 0
      }
      g.pending = null; g.combo = 0; g.chain = 0
    }
    const cdRate = ((p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1) * teamCooldownMult(state, p)
    for (let sIdx = 1; sIdx <= 3; sIdx++) {
      if (g.unitCd[sIdx] > 0) g.unitCd[sIdx] = Math.max(0, g.unitCd[sIdx] - dt * cdRate)
      const spec = resolveActiveWeaponSpec(p.unit, p.mobilityMode ?? 0, sIdx, p.altMask ?? 0)
      const maxA = spec?.maxAmmo ?? 0
      if (maxA <= 0) { g.unitReloadFrac[sIdx] = 0; continue }
      if (g.unitOverheatUntil[sIdx] > 0 && state.time >= g.unitOverheatUntil[sIdx]) {
        g.unitOverheatUntil[sIdx] = 0
        g.unitAmmo[sIdx] = Math.max(g.unitAmmo[sIdx], Math.min(maxA, Math.max(1, Math.ceil(maxA * 0.5))))
      }
      if (g.unitOverheatUntil[sIdx] > state.time) {
        g.unitReloadFrac[sIdx] = Math.max(0, Math.min(1, 1 - (g.unitOverheatUntil[sIdx] - state.time) / WEAPON_OVERHEAT_DURATION))
        continue
      }
      if (g.unitAmmo[sIdx] < maxA) {
        if (g.unitReloadDelayLeft[sIdx] > 1e-8) {
          g.unitReloadDelayLeft[sIdx] = Math.max(0, g.unitReloadDelayLeft[sIdx] - dt * cdRate)
          g.unitReloadFrac[sIdx] = 0
        } else {
          const rSec = Math.max(0.15, spec.reloadSec || 1.0)
          g.unitReloadTimer[sIdx] += dt * cdRate
          while (g.unitReloadTimer[sIdx] >= rSec - 1e-8 && g.unitAmmo[sIdx] < maxA) {
            g.unitAmmo[sIdx]++
            g.unitReloadTimer[sIdx] = Math.max(0, g.unitReloadTimer[sIdx] - rSec)
          }
          g.unitReloadFrac[sIdx] = g.unitAmmo[sIdx] < maxA ? Math.min(1, g.unitReloadTimer[sIdx] / rSec) : 0
        }
      } else {
        g.unitReloadTimer[sIdx] = 0; g.unitReloadDelayLeft[sIdx] = 0; g.unitReloadFrac[sIdx] = 0
      }
    }
    syncPublicWeaponSlots(p, g, state.time)
    const activeSlot = Number.isInteger(input.slot) && input.slot >= 1 && input.slot <= 3 ? input.slot : resolveUnitSlot(p.weapon)
    const uSpec = resolveActiveWeaponSpec(p.unit, p.mobilityMode ?? 0, activeSlot, p.altMask ?? 0)
    const isBotRoleSkill = p.bot && !input.slot && p.weapon === 3
    const slotCd = isBotRoleSkill ? (p.skill ?? 0) : (uSpec?.behavior === 'melee-combo' ? Math.max(g.saberRecovery, g.unitCd[activeSlot]) : g.unitCd[activeSlot])
    g.cooldown = Math.max(g.globalCd, slotCd)
    const notStaggered = (p.staggerUntil ?? 0) <= state.time || (p.ultWindup ?? 0) > 0
    const notDown = (p.knockdownUntil ?? 0) <= state.time && (p.hitStopUntil ?? 0) <= state.time && p.exLockedBy < 0 && p.exLockedTarget < 0
    const cost = isBotRoleSkill ? 0 : (uSpec?.cost ?? 0)
    const ammoReady = isBotRoleSkill || cost === 0 || (g.unitOverheatUntil[activeSlot] <= state.time && g.unitAmmo[activeSlot] >= cost)
    g.ready = trigger && !p.stow && p.guard !== 3 && notStaggered && notDown && g.cooldown <= 1e-8 && ammoReady && !g.ultActive && (!isBotRoleSkill || !p.skill)
    if (g.ready) p.invuln = 0
    return
  }

  const activeSlot = ammoSlotOf(p.weapon)
  const activeMax = maxAmmoFor(activeSlot)
  if (externalAmmo !== null && activeMax > 0) {
    const clamped = Math.max(0, Math.min(activeMax, Math.floor(externalAmmo)))
    p.weaponAmmo[activeSlot] = clamped
    if (clamped >= activeMax) {
      g.reloadTimer[activeSlot] = 0; g.reloadDelayLeft[activeSlot] = 0
      p.weaponReloadFrac[activeSlot] = 0; g.weaponOverheatUntil[activeSlot] = 0
    }
  }

  if ((p.dragoonSwarmCd ?? 0) > 0) {
    const prevCd = p.dragoonSwarmCd
    p.dragoonSwarmCd = Math.max(0, prevCd - dt)
    p.dragoonSwarmLeft = Math.max(0, (p.dragoonSwarmLeft ?? 0) - dt)
    if (p.dragoonSwarmLeft > 0 && prevCd < DRAGOON_SWARM_CD_SEC - 0.1 && countOwnerSwarmPods(state, p.id) === 0) {
      p.dragoonSwarmLeft = 0
    }
    if (p.dragoonSwarmCd <= 1e-8) {
      p.dragoonSwarmCd = 0; p.dragoonSwarmLeft = 0
      p.weaponAmmo[6] = arsenal[6].maxAmmo
      g.weaponCd[6] = 0; g.reloadTimer[6] = 0; g.reloadDelayLeft[6] = 0; p.weaponReloadFrac[6] = 0
    } else {
      p.weaponAmmo[6] = 0; g.reloadTimer[6] = 0; g.reloadDelayLeft[6] = 0; p.weaponReloadFrac[6] = 0
    }
  }

  const rate = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  for (let i = 0; i < AMMO_SLOTS.length; i++) {
    const w = AMMO_SLOTS[i]
    if (w === 6 && (p.dragoonSwarmCd ?? 0) > 0) continue
    const spec = arsenal[w]
    if (g.weaponOverheatUntil[w] > 0 && state.time >= g.weaponOverheatUntil[w]) {
      g.weaponOverheatUntil[w] = 0
      const floor = Math.min(spec.maxAmmo, Math.max(2, Math.ceil(spec.maxAmmo * 0.42)))
      if (p.weaponAmmo[w] < floor) {
        p.weaponAmmo[w] = floor
        g.reloadTimer[w] = 0; g.reloadDelayLeft[w] = 0; p.weaponReloadFrac[w] = 0
        if (w === 2) { p.weaponAmmo[9] = p.weaponAmmo[10] = floor; p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = 0 }
      }
    }
    if (g.weaponOverheatUntil[w] > state.time) {
      p.weaponReloadFrac[w] = Math.max(0, Math.min(1, 1 - (g.weaponOverheatUntil[w] - state.time) / WEAPON_OVERHEAT_DURATION))
      if (w === 2) p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = p.weaponReloadFrac[w]
      continue
    }
    if (p.weaponAmmo[w] < spec.maxAmmo) {
      if (g.reloadDelayLeft[w] > 1e-8) {
        g.reloadDelayLeft[w] = Math.max(0, g.reloadDelayLeft[w] - dt)
        p.weaponReloadFrac[w] = 0
      } else {
        g.reloadTimer[w] += dt * rate
        while (g.reloadTimer[w] >= spec.reloadSec - 1e-8 && p.weaponAmmo[w] < spec.maxAmmo) {
          p.weaponAmmo[w]++
          g.reloadTimer[w] = Math.max(0, g.reloadTimer[w] - spec.reloadSec)
        }
        p.weaponReloadFrac[w] = p.weaponAmmo[w] < spec.maxAmmo ? Math.min(1, g.reloadTimer[w] / spec.reloadSec) : 0
      }
    } else {
      g.reloadTimer[w] = 0; g.reloadDelayLeft[w] = 0; p.weaponReloadFrac[w] = 0
    }
  }

  syncPublicWeaponSlots(p, g, state.time)
  const slotCd = p.weapon === 1 ? g.saberRecovery : p.weapon === 6 ? Math.max(g.weaponCd[6], p.dragoonSwarmCd ?? 0) : (g.weaponCd[p.weapon] ?? 0)
  g.cooldown = Math.max(g.globalCd, slotCd)

  const fireEdge = trigger && !g.lastFire
  g.lastFire = !!trigger
  g.fireBuffer = Math.max(0, (g.fireBuffer || 0) - dt)
  if (p.stow || p.guard === 3 || g.selected !== g.fireBufferWeapon) g.fireBuffer = 0
  if (!p.stow && p.guard !== 3 && fireEdge && g.cooldown > 1e-8 && g.cooldown <= 0.10) {
    g.fireBuffer = 0.10
    g.fireBufferWeapon = g.selected
  }
  const wantsFire = trigger || (g.fireBuffer > 0 && !p.stow && p.guard !== 3 && g.selected === g.fireBufferWeapon)
  const scoping = isSniperActive(p, input)
  s.scoping = scoping
  if (scoping) {
    s.lastScopedAt = state.time
    if (g.weaponCd[SNIPER_WEAPON] <= 0.25) s.charge = Math.min(1, (s.charge || 0) + dt / SNIPER_CHARGE_DURATION)
  } else if (p.weapon !== SNIPER_WEAPON || p.stow || p.guard || state.time - (s.lastScopedAt ?? -1) > 0.12) {
    s.charge = 0
  }
  const notStaggered = (p.staggerUntil ?? 0) <= state.time || (p.ultWindup ?? 0) > 0
  const weaponCost = p.weapon === 2 && input.twinSalvoMode ? TWIN_SALVO_COST : arsenal[p.weapon].cost
  const slotAmmo = p.weaponAmmo[activeSlot] ?? 0
  const dragoonSwarmLocked = p.weapon === 6 && (p.dragoonSwarmCd ?? 0) > 1e-8
  const ammoReady = weaponCost === 0 || (!p.weaponOverheated && !dragoonSwarmLocked && slotAmmo >= weaponCost)
  g.ready = wantsFire && notStaggered && !dragoonSwarmLocked && g.cooldown <= 1e-8 && ammoReady &&
    (p.weapon !== 3 || !p.skill) && (p.weapon !== 4 || (p.sp >= 100 && !g.ultActive))
  if (g.ready) p.invuln = 0
}

function ping(state, p, g, pressed, fireAim) {
  if (pressed && !g.ping && state.time >= g.nextPing) {
    const target = state.players[p.target] ?? trace(state, p, Math.max(76, arsenal[p.weapon].range), null, fireAim)
    const { x, y, z } = target ? center(target)
      : state.clash ? clashSite
      : state.relay ? relayAt(state.time).zone : { x: 0, y: 0, z: 0 }
    emit(state, 'ping', p, target, { x, y, z })
    g.nextPing = state.time + 2.5
  }
  g.ping = !!pressed
}

export function updateWeapon(state, p, input, strikes, impacts = [], dt = 1 / 60) {
  const g = p[gun]
  if (!p.hp) return
  const s = sniperStateOf(p, true)
  const scoping = isSniperActive(p, input)
  s.scoping = scoping
  if (scoping) s.lastScopedAt = state.time
  const prevTarget = p.target
  if (scoping || p.stow || p.weapon === SNIPER_WEAPON) {
    p.target = -1
  } else if (input.lock && input.autoLock !== false) {
    p.target = pickAutoLockTarget(state, p, input)
  } else {
    p.target = -1
  }
  if (prevTarget >= 0 && p.target === -1) {
    const prevQ = state.players[prevTarget]
    if (prevQ && (prevQ.evadeUntil ?? 0) > state.time) emit(state, 'evade', prevQ, p.id, center(prevQ))
  }
  p.lockState = lockStateFor(state, p, p.target)
  const fireAim = resolveFireAim(p, input)
  if (!state.flight) ping(state, p, g, input.ping, fireAim)

  const lagCtx = state.lagComp && !p.bot
    ? createLagQuery(state.lagComp, p.id, input, Number.isFinite(state.lagCompNowMs) ? state.lagCompNowMs : state.time * 1000)
    : null

  if (input.castSkill && !p.skill && (p.staggerUntil ?? 0) <= state.time) {
    if (g.pending?.weapon === 1) g.pending = null
    skill(state, p)
    if (p.role === 0) touchCombat(p, state.time)
  }
  if (input.castUlt && p.sp >= 100 && !g.ultActive && p.exLockedBy < 0 && (p.knockdownUntil ?? 0) <= state.time) {
    startUlt(state, p, g, fireAim, lagCtx)
  }
  if (g.ultActive) stepActiveUlt(state, p, g, dt, strikes, impacts, lagCtx)

  if ((p.unit ?? 0) > 0) {
    dispatchMultiUnitWeapon(state, p, g, input, strikes, impacts, lagCtx, fireAim, scoping)
    syncPublicWeaponSlots(p, g, state.time)
    return
  }

  const weapon = p.weapon, spec = arsenal[weapon]
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  const scopedShot = weapon === SNIPER_WEAPON && !p.stow && !p.guard &&
    (scoping || (state.time - (s.lastScopedAt ?? -1) <= 0.12 && state.time >= (s.lastScopedAt ?? -1)))

  if (!g.pending) {
    if (!g.ready) { syncPublicWeaponSlots(p, g, state.time); return }
    if (weapon === 4) { startUlt(state, p, g, fireAim, lagCtx); syncPublicWeaponSlots(p, g, state.time); return }
    if (weapon === 1 && (p.dashing || input.boost) && g.heavySlashCd <= 1e-8) {
      p.invuln = 0; g.fireBuffer = 0; touchCombat(p, state.time)
      saber(state, p, g, strikes, spec, 4, impacts, lagCtx, fireAim)
      syncPublicWeaponSlots(p, g, state.time); return
    }
    if (weapon === 2 && input.twinSalvoMode) {
      p.invuln = 0; g.fireBuffer = 0
      twinSalvo(state, p, g, spec, input, fireAim)
      syncPublicWeaponSlots(p, g, state.time); return
    }
    if (weapon === 6 && p.dragoonMode === 1 && !findSwarmTarget(state, p, spec, lagCtx, fireAim)) {
      g.fireBuffer = 0
      emit(state, 'dryFire', p, null, center(p), { weapon: 6, combo: 1 })
      g.weaponCd[6] = 0.25 / rateMult
      g.globalCd = GLOBAL_CADENCE_CD / rateMult
      syncPublicWeaponSlots(p, g, state.time); return
    }
    if (spec.windup && !scopedShot) {
      const combo = weapon === 1 ? (g.chain > 0 ? g.combo % 3 + 1 : 1) : 0
      g.pending = { weapon, combo, time: state.time + spec.windup }
      if (weapon !== 3 || p.role === 0) touchCombat(p, state.time)
      emit(state, 'prime', p, state.players[p.target], center(p), { weapon, combo })
      syncPublicWeaponSlots(p, g, state.time); return
    }
  } else if (g.pending.time > state.time + 1e-8) {
    syncPublicWeaponSlots(p, g, state.time); return
  }

  const combo = g.pending?.combo
  g.pending = null
  g.fireBuffer = 0
  if (weapon === 6) {
    salvo(state, p, g, spec, lagCtx, fireAim, rateMult, false)
    syncPublicWeaponSlots(p, g, state.time); return
  }
  if (weapon === 1) {
    touchCombat(p, state.time)
    saber(state, p, g, strikes, spec, combo, impacts, lagCtx, fireAim)
    syncPublicWeaponSlots(p, g, state.time); return
  }
  if (weapon === 3) {
    g.weaponCd[3] = spec.recovery / rateMult
    g.globalCd = GLOBAL_CADENCE_CD / rateMult
    if (p.role === 0) touchCombat(p, state.time)
    skill(state, p)
    syncPublicWeaponSlots(p, g, state.time); return
  }
  g.weaponCd[weapon] = (scopedShot ? SNIPER_SCOPED_RECOVERY : spec.recovery) / rateMult
  g.globalCd = GLOBAL_CADENCE_CD / rateMult
  spendSlotAmmo(state, p, g, weapon, spec.cost, true)
  touchCombat(p, state.time)
  guns(state, p, g, strikes, spec, impacts, scopedShot, lagCtx, !!input.aimAssist, fireAim)
  syncPublicWeaponSlots(p, g, state.time)
}

function eliminate(state, p, q, weapon, combo) {
  const wasAce = !!q.ace || (q.streak ?? 0) >= 3
  q.deaths++; q.streak = 0; q.ace = false
  p.kills++; p.streak = (p.streak ?? 0) + 1
  if (p.streak >= 3) p.ace = true
  clearOwnerEntities(state, q.id)
  if (state.clash) state.score[p.team]++
  q.respawn = respawnDelay
  q.shield = 0; q.guard = 0; q.autoHealing = false; q.dashing = false
  q.overdrive = 0; q.ultWindup = 0; q.ultWavesLeft = 0
  q.dragoonSwarmLeft = 0; q.dragoonSwarmCd = 0
  if (q.exLockedTarget >= 0) {
    const locked = state.players[q.exLockedTarget]
    if (locked && locked.exLockedBy === q.id) locked.exLockedBy = -1
    q.exLockedTarget = -1
  }
  if (q.exLockedBy >= 0) {
    const atk = state.players[q.exLockedBy]
    if (atk && atk.exLockedTarget === q.id) { atk.exLockedTarget = -1; atk.invuln = 0 }
    q.exLockedBy = -1
  }
  if (q[gun]) {
    q[gun].ultActive = false; q.ultActive = false
    q[gun].ultElapsed = 0; q[gun].ultNextWave = 0; q[gun].ultLocked = false
    if (q[gun].ult) {
      q[gun].ult = retainUltOnDeath(q[gun].ult)
      q[ultKeep] = q[gun].ult
      syncUltToPublic(q, q[gun])
    }
  }
  q.vx = q.vy = q.vz = 0; q.target = -1; q.lockState = 'none'
  for (const [id, record] of q[gun].contributors) {
    const pilot = state.players[id]
    if (pilot === p || pilot[identity] !== record.key || state.time - record.time > 7) continue
    pilot.assists++
    charge(pilot, 4)
  }
  emit(state, 'kill', p, q, center(q), { weapon, combo })
  if (p.hp > 0) {
    p.boost = Math.min(100, (p.boost ?? 0) + 25)
    if ((p.shieldCooldownUntil ?? 0) <= state.time && (p.shieldHp ?? 0) > 0) {
      p.shieldHp = Math.min(p.maxShieldHp ?? 180, p.shieldHp + (p.maxShieldHp ?? 180) * 0.25)
    }
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15)
    emit(state, 'siphon', p, q, center(p), { weapon })
  }
  if (wasAce) {
    p.bountyScore = (p.bountyScore ?? 0) + 2
    if (p.hp > 0) {
      p.boost = 100; p.boostOverheatUntil = 0; p.boostOverheat = 0; p.boostOverheated = false
      p.shieldHp = p.maxShieldHp ?? 180; p.shieldCooldownUntil = 0; p.shieldCooldown = 0; p.shieldBroken = false
    }
    emit(state, 'bounty', p, q, center(q), { amount: 2, weapon })
  }
}

function spendMultiUnitAmmo(state, p, g, slot, spec) {
  if (!spec || spec.maxAmmo <= 0 || spec.cost <= 0) return
  g.unitAmmo[slot] = Math.max(0, g.unitAmmo[slot] - spec.cost)
  g.unitReloadDelayLeft[slot] = spec.reloadDelay ?? 0.45
  g.unitReloadTimer[slot] = 0
  g.unitReloadFrac[slot] = 0
  if (g.unitAmmo[slot] <= 0 && spec.ammoMode === 'capacitor') {
    g.unitOverheatUntil[slot] = state.time + WEAPON_OVERHEAT_DURATION
    emit(state, 'overheat', p, null, center(p), { weapon: mapUnitWeaponCode(spec), combo: 1 })
  }
}

function dispatchMultiUnitWeapon(state, p, g, input, strikes, impacts, lagCtx, fireAim, scoping) {
  if (g.ultActive) return
  if (p.bot && !input.slot && p.weapon === 3 && !p.skill && g.ready) {
    g.pending = null; g.fireBuffer = 0
    g.weaponCd[3] = (arsenal[3].recovery || 0.25); g.globalCd = GLOBAL_CADENCE_CD
    if (p.role === 0) touchCombat(p, state.time)
    skill(state, p)
    return
  }
  const slot = Number.isInteger(input.slot) && input.slot >= 1 && input.slot <= 3 ? input.slot : resolveUnitSlot(p.weapon)
  const spec = resolveActiveWeaponSpec(p.unit, p.mobilityMode ?? 0, slot, p.altMask ?? 0)
  if (!spec) return
  const rateMult = (p.overdrive ?? 0) > 0 ? OVERDRIVE_RATE_MULT : 1
  if (!g.pending) {
    if (!g.ready) return
    if (p.weapon === 4) { startUlt(state, p, g, fireAim, lagCtx); return }
    if (spec.windup > 0 && !(spec.behavior === 'hitscan-sniper' && scoping)) {
      const combo = spec.behavior === 'melee-combo' ? (g.chain > 0 ? g.combo % 3 + 1 : 1) : 0
      g.pending = { weapon: p.weapon, slot, combo, time: state.time + spec.windup }
      touchCombat(p, state.time)
      emit(state, 'prime', p, state.players[p.target], center(p), { weapon: mapUnitWeaponCode(spec), combo })
      return
    }
  } else if (g.pending.time > state.time + 1e-8) {
    return
  }
  const combo = g.pending?.combo || (spec.behavior === 'melee-combo' ? (g.chain > 0 ? g.combo % 3 + 1 : 1) : 0)
  g.pending = null; g.fireBuffer = 0
  const origin = center(p)
  const yaw = fireAim.yaw, pitch = fireAim.pitch, cp = Math.cos(pitch)
  const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
  const wCode = mapUnitWeaponCode(spec)
  const isHeavy = spec.behavior === 'melee-combo' && (p.dashing || input.boost) && g.heavySlashCd <= 1e-8 && spec.dashHeavy
  touchCombat(p, state.time)

  if (spec.behavior === 'melee-combo') {
    const step = isHeavy ? spec.dashHeavy : (spec.comboSteps?.[Math.max(0, Math.min(2, (combo || 1) - 1))] ?? spec)
    const hitCombo = isHeavy ? 4 : (combo || 1)
    const reach = step.range || spec.range || 13
    const q = sector(state, p, reach, isHeavy ? 0.45 : 0.38, lagCtx, fireAim)[0]
    g.combo = isHeavy ? 0 : hitCombo
    g.chain = isHeavy ? 0 : 0.78
    g.saberRecovery = (step.recovery || spec.recovery || 0.22) / rateMult
    g.unitCd[slot] = g.saberRecovery
    g.globalCd = GLOBAL_CADENCE_CD / rateMult
    if (isHeavy) g.heavySlashCd = (step.cooldown || HEAVY_SLASH_COOLDOWN) / rateMult
    if (q) {
      face(p, q)
      const d = range(p, q)
      if (d > 2.45) {
        const scale = (d - 2.45) / d
        displace(p, (q.x - p.x) * scale, (q.z - p.z) * scale, (q.y - p.y) * scale, state.damageChunks, state.airspace)
      }
    }
    const hit = q && range(p, q) <= 5.2 && !blocked(center(p), center(q), 0, state.damageChunks, state.airspace) ? q : null
    const at = hit ? center(hit) : impact(p, 4.5, state.damageChunks, state.airspace)
    g.meleeSwingAt = state.time; g.meleeSwingReach = Math.max(MELEE_CLASH_REACH, reach); g.meleeSwingDir = dir
    emit(state, 'slash', p, hit, at, { weapon: 1, combo: hitCombo })
    damagePodsInRadius(state, p, center(p), DRAGOON_SABER_HIT_RADIUS, step.power || spec.power || 68, 1)
    if (hit) {
      strikes.push({
        p, q: hit, weapon: 1, origin: center(p), power: step.power || spec.power || 68, combo: hitCombo,
        push: (hitCombo === 3 || isHeavy) ? (step.knockback ?? 6) : 0,
        downValue: step.downValue ?? (hitCombo === 3 ? 45 : 30),
        staggerSec: (hitCombo === 3 || isHeavy) ? (step.staggerSec || 0) : 0,
        shieldBreakMult: spec.shieldBreakMult || 1, damageKind: 'melee'
      })
    }
    spendMultiUnitAmmo(state, p, g, slot, spec); return
  }
  if (spec.behavior === 'boomerang') {
    g.unitCd[slot] = (spec.recovery || 0.45) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
    spendMultiUnitAmmo(state, p, g, slot, spec)
    spawnBoomerang(state, p, spec, dir, { weapon: wCode, origin })
    emit(state, 'shot', p, null, impactAlong(origin, dir, spec.range || 48, state.damageChunks, state.airspace), { weapon: wCode }); return
  }
  if (spec.behavior === 'tethered') {
    g.unitCd[slot] = (spec.recovery || 0.55) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
    spendMultiUnitAmmo(state, p, g, slot, spec)
    spawnTethered(state, p, spec, dir, { weapon: wCode, origin })
    emit(state, 'shot', p, null, impactAlong(origin, dir, spec.range || 34, state.damageChunks, state.airspace), { weapon: wCode }); return
  }
  if (spec.behavior === 'remote-pod') {
    const podCount = spec.podCount || 10
    g.unitCd[slot] = (spec.recovery || 0.8) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
    if (p.dragoonMode === 1) {
      const target = findSwarmTarget(state, p, spec, lagCtx, fireAim)
      if (!target) {
        emit(state, 'dryFire', p, null, origin, { weapon: 6, combo: 1 })
        g.unitCd[slot] = 0.25 / rateMult; return
      }
      spawnDragoonSwarm(state, p, target, podCount)
      g.unitAmmo[slot] = 0; g.unitCd[slot] = DRAGOON_SWARM_CD_SEC
      p.dragoonSwarmLeft = DRAGOON_SWARM_ACTIVE_SEC; p.dragoonSwarmCd = DRAGOON_SWARM_CD_SEC; return
    }
    spendMultiUnitAmmo(state, p, g, slot, spec)
    const targets = sector(state, p, spec.range || 70, 0.68, lagCtx, fireAim)
    targets.length = Math.min(podCount, targets.length)
    spawnDragoonFollow(state, p, targets, spec, fireAim, podCount); return
  }
  if (spec.behavior === 'hitscan-sniper') {
    g.unitCd[slot] = (scoping ? SNIPER_SCOPED_RECOVERY : (spec.recovery || 0.56)) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
    spendMultiUnitAmmo(state, p, g, slot, spec)
    const hit = traceSniper(state, p, spec.range || 124, lagCtx, fireAim)
    const q = hit?.target ?? null, crit = Boolean(hit?.crit)
    const at = q ? center(q) : impactAlong(origin, dir, spec.range || 124, state.damageChunks, state.airspace)
    const stop = contact(state, impacts, p, 5, origin, at, spec.destructPower || 1, 1, !!q)
    const hitQ = stop ? null : q
    emit(state, 'shot', p, hitQ, stop ?? at, scoping ? { weapon: 5, hand: 3, scoped: true, crit } : { weapon: 5 })
    if (hitQ) strikes.push({
      p, q: hitQ, weapon: 5, origin, power: Math.round((spec.power || 108) * (crit ? 1.4 : 1)),
      downValue: spec.downValue || 60, staggerSec: spec.staggerSec || 0.35,
      shieldBreakMult: spec.shieldBreakMult || 1.45, push: 0, crit, scoped: scoping, damageKind: 'beam'
    })
    return
  }
  if (spec.behavior === 'close-burst') {
    g.unitCd[slot] = (spec.recovery || 0.62) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
    spendMultiUnitAmmo(state, p, g, slot, spec)
    const q = trace(state, p, spec.range || 22, lagCtx, fireAim) ?? sector(state, p, spec.range || 22, 0.72, lagCtx, fireAim)[0] ?? null
    const at = q ? center(q) : impactAlong(origin, dir, spec.range || 22, state.damageChunks, state.airspace)
    const stop = contact(state, impacts, p, 8, origin, at, spec.destructPower || 2.0, 1, !!q)
    emit(state, 'shot', p, stop ? null : q, stop ?? at, { weapon: 8 })
    if (q && !stop) strikes.push({
      p, q, weapon: 8, origin, power: spec.power || 145, downValue: spec.downValue || 70,
      staggerSec: spec.staggerSec || 0.45, shieldBreakMult: spec.shieldBreakMult || 1.6, push: 0, damageKind: 'beam'
    })
    return
  }
  g.unitCd[slot] = (spec.recovery || 0.27) / rateMult; g.globalCd = GLOBAL_CADENCE_CD / rateMult
  spendMultiUnitAmmo(state, p, g, slot, spec)
  spawnProjectile(state, p, wCode, dir, {
    origin, power: spec.power || 36, push: 0, maxDist: spec.range || 74,
    downValue: spec.downValue || 18, staggerSec: spec.staggerSec || 0,
    shieldBreakMult: spec.shieldBreakMult || 1, splashRadius: spec.splashRadius || 0,
    damageKind: spec.damageKind || 'beam', aimAssist: Boolean(input.aimAssist)
  })
  emit(state, 'shot', p, null, impactAlong(origin, dir, spec.range || 74, state.damageChunks, state.airspace), { weapon: wCode })
}

export function stepDownValue(state, dt) {
  const now = state.time
  const players = state.players
  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  const n = Math.min(players.length, Math.floor(2048 / DOWN_HEAL_ROW_FLOATS))
  for (let i = 0; i < n; i++) {
    const p = players[i]
    const o = b + i * DOWN_HEAL_ROW_FLOATS
    if (!p || p.vacant || p.hp <= 0) {
      _f32[o + 9] = 0
      continue
    }
    _f32[o] = p.hp
    _f32[o + 1] = p.maxHp ?? 450
    _f32[o + 2] = p.downValue ?? 0
    _f32[o + 3] = p.lastDownHitAt ?? -100
    _f32[o + 4] = p.knockdownUntil ?? 0
    _f32[o + 5] = p.hitStopUntil ?? 0
    _f32[o + 6] = p[gun]?.lastCombatAt ?? now
    _f32[o + 7] = 0
    _f32[o + 8] = p.damageWear ?? 0
    _f32[o + 9] = 1
  }
  ex.sim_kernel_step_down_and_heal(n, now, dt)
  for (let i = 0; i < n; i++) {
    const p = players[i]
    if (!p || p.vacant || p.hp <= 0) continue
    const o = b + i * DOWN_HEAL_ROW_FLOATS
    p.downValue = _f32[o + 2]
    p.knockdownUntil = _f32[o + 4]
    p.hitStopUntil = _f32[o + 5]
    p.statusBits = computeStatusBits(p, now)
  }
}

export function resolveMeleeClashes(state) {
  const now = state.time
  const players = state.players
  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  const n = Math.min(players.length, 100)
  for (let i = 0; i < n; i++) {
    const a = players[i]
    const ga = a?.[gun]
    const o = b + i * CLASH_ROW_FLOATS
    const active = a && !a.vacant && a.hp > 0 && ga && now - ga.meleeSwingAt <= MELEE_CLASH_WINDOW && ga.clashedAt !== ga.meleeSwingAt
    if (!active) { _f32[o + 8] = 0; continue }
    const da = ga.meleeSwingDir ?? { x: Math.sin(a.yaw || 0), y: 0, z: -Math.cos(a.yaw || 0) }
    _f32[o] = a.x; _f32[o + 1] = a.y; _f32[o + 2] = a.z
    _f32[o + 3] = a.team; _f32[o + 4] = now - ga.meleeSwingAt
    _f32[o + 5] = da.x; _f32[o + 6] = da.y; _f32[o + 7] = da.z
    _f32[o + 8] = 1
  }
  const pairs = ex.sim_kernel_resolve_clashes(n) >>> 0
  for (let k = 0; k < pairs; k++) {
    const ai = _f32[b + CLASH_OUT_OFFSET + k * 2] | 0
    const bi = _f32[b + CLASH_OUT_OFFSET + k * 2 + 1] | 0
    const a = players[ai], bv = players[bi]
    if (!a || !bv) continue
    const ga = a[gun], gb = bv[gun]
    ga.clashedAt = ga.meleeSwingAt; gb.clashedAt = gb.meleeSwingAt
    ga.clashCancelled = now; gb.clashCancelled = now
    a.hitStopUntil = Math.max(a.hitStopUntil ?? 0, now + MELEE_CLASH_HITSTOP)
    bv.hitStopUntil = Math.max(bv.hitStopUntil ?? 0, now + MELEE_CLASH_HITSTOP)
    impulse(a, center(bv), center(a), MELEE_CLASH_KNOCKBACK, false)
    impulse(bv, center(a), center(bv), MELEE_CLASH_KNOCKBACK, false)
    emit(state, 'clash', a, bv, { x: (a.x + bv.x) * 0.5, y: (a.y + bv.y) * 0.5 + 1.6, z: (a.z + bv.z) * 0.5 }, { weapon: 1, combo: 0 })
  }
  return pairs
}

export function resolveHits(state, strikes) {
  const eliminations = []
  const deferredHitEmits = []
  for (const { p, q, power, weapon, origin, push, combo = 0, crit = false, scoped = false, nonFatal = false, downValue, staggerSec = 0, shieldBreakMult = 1, damageKind, pull = false, exTarget = false, isFinalEx = false, isUlt = false } of strikes) {
    if (!q.hp || (state.shared && !state.pvp) || ((state.shared || state.clash) && p.team === q.team)) continue
    if (weapon === 1 && (p[gun]?.clashCancelled === state.time || q[gun]?.clashCancelled === state.time)) continue
    const lockedByThisAttacker = exTarget && q.exLockedBy === p.id
    if (q.invuln > 0 && !lockedByThisAttacker) continue
    if (!exTarget && q.exLockedBy >= 0) continue
    if (isFinalEx) { p.exLockedTarget = -1; q.exLockedBy = -1; p.invuln = 0; q.invuln = 0 }

    const backCrit = isBackAttack(q, origin)
    const backMult = backCrit ? (weapon === 1 ? 1.45 : 1.35) : 1
    const adjustedPower = power * backMult
    const totalShieldBreak = shieldBreakMult * teamShieldBreakMult(state, p)
    const { scale, blocked: blk, justGuard, shieldBroken, pierced, shieldDrained } = mitigate(
      state, q, q[gun], adjustedPower, origin, weapon,
      { scoped, crit, shieldBreakMult: totalShieldBreak, damageKind }
    )
    if (shieldBroken) {
      q.partBreakMask = ((q.partBreakMask ?? 0) | 1) & 0xff
      emit(state, 'shieldBreak', q, p, center(q), { weapon })
    }
    if (shieldDrained > 0 && !isUlt && p[gun]?.ult && !p[gun].ultActive) {
      p[gun].ult = awardUltDamage(p[gun].ult, shieldDrained, { shield: true })
      p[ultKeep] = p[gun].ult; syncUltToPublic(p, p[gun])
    }
    if ((blk === 1 || blk === 2 || blk === 3) && q[gun]?.ult && !q[gun].ultActive) {
      const absorbed = Math.max(0, adjustedPower - adjustedPower * scale)
      q[gun].ult = awardUltBlock(q[gun].ult, absorbed)
      q[ultKeep] = q[gun].ult; syncUltToPublic(q, q[gun])
    }
    if (justGuard) {
      emit(state, 'justGuard', q, p, center(q), { weapon })
      emit(state, 'hit', p, q, center(q), { amount: 0, weapon, combo, blocked: 2, justGuard: true })
      continue
    }
    let rawAmount = Math.max(1, Math.round(adjustedPower * scale))
    if (nonFatal && rawAmount >= q.hp) rawAmount = Math.max(0, q.hp - 1)
    const amount = Math.min(q.hp, rawAmount)
    p.damage += amount
    q.hp -= amount
    q.damageWear = computeDamageState(q.hp, q.maxHp ?? 450).wear
    q.hitImpulseDir = computeHitImpulseDir(p, q)
    q.statusBits = computeStatusBits(q, state.time)
    touchCombat(p, state.time); touchCombat(q, state.time)
    if (weapon !== 4 && !isUlt && p[gun]?.ult && !p[gun].ultActive) {
      p[gun].ult = awardUltDamage(p[gun].ult, amount)
      p[ultKeep] = p[gun].ult; syncUltToPublic(p, p[gun])
    } else if (weapon !== 4 && !isUlt) {
      charge(p, amount * 0.052)
    }
    charge(q, amount * 0.018)
    q[gun].contributors.set(p.id, { key: p[identity], time: state.time })

    let triggeredKnockdown = false
    if (q.hp > 0 && (blk === 0 || pierced)) {
      const dv = Number.isFinite(downValue) ? downValue : defaultDownValueFor(p, weapon, combo)
      if (dv > 0) {
        q.downValue = (q.downValue ?? 0) + dv
        q.lastDownHitAt = state.time
        if (q.downValue >= DOWN_VALUE_THRESHOLD && q.exLockedBy < 0) {
          q.downValue = 0
          q.knockdownUntil = state.time + KNOCKDOWN_DURATION
          q.invuln = Math.max(q.invuln || 0, KNOCKDOWN_DURATION)
          triggeredKnockdown = true
        }
      }
    }
    const isCrit = (crit || backCrit) && blk !== 1 && blk !== 2 && blk !== 3
    const evData = { amount: amount > 0 ? Math.max(1, Math.round(amount)) : 0, weapon, combo, blocked: blk, hitImpulseDir: q.hitImpulseDir || 0 }
    if (isCrit) evData.crit = true
    if (backCrit && blk !== 2) evData.backCrit = true
    const hitAt = center(q)
    if (!q.hp) {
      eliminations.push({ p, q, weapon, combo, hitAt, evData })
    } else {
      const applyStagger = (weapon === 7 || staggerSec > 0) && blk !== 2 && !((q.ultWindup ?? 0) > 0)
      const staggerDur = staggerSec > 0 ? staggerSec : RAIL_STAGGER_DURATION
      deferredHitEmits.push({ p, q, hitAt, evData, stagger: applyStagger, staggerDur, weapon, knockdown: triggeredKnockdown })
      if (push) impulse(q, origin, hitAt, push * (pull ? 1 : scale), weapon === 1 && !blk && !pull)
    }
  }
  for (const h of deferredHitEmits) {
    emit(state, 'hit', h.p, h.q, h.hitAt, h.evData)
    if (h.stagger) {
      h.q.staggerUntil = Math.max(h.q.staggerUntil ?? 0, state.time + h.staggerDur)
      h.q.stagger = Math.max(0, h.q.staggerUntil - state.time)
      emit(state, 'stagger', h.p, h.q, h.hitAt, { weapon: h.weapon })
    }
    if (h.knockdown) emit(state, 'knockdown', h.p, h.q, h.hitAt, { weapon: h.weapon, amount: Math.round(KNOCKDOWN_DURATION * 100) })
  }
  for (const { p, q, weapon, combo, hitAt, evData } of eliminations) {
    emit(state, 'hit', p, q, hitAt, evData)
    eliminate(state, p, q, weapon, combo)
  }
  for (const p of state.players) {
    const v = p[gun].impulse
    if (!v) continue
    p[gun].impulse = null
    if (!p.hp) continue
    displace(p, v.x, v.z, v.y, state.damageChunks, state.airspace)
    if (v.launch) p.vy = 8
  }
}

export function stepAutoHeal(state, dt) {
  const now = state.time
  const players = state.players
  const ex = ensureSimWasmSync()
  bindViews(ex)
  const b = _kernelBase
  const n = Math.min(players.length, Math.floor(2048 / DOWN_HEAL_ROW_FLOATS))
  for (let i = 0; i < n; i++) {
    const p = players[i]
    const g = p?.[gun]
    const o = b + i * DOWN_HEAL_ROW_FLOATS
    if (!g || p.vacant || p.hp <= 0) {
      if (p) p.autoHealing = false
      if (g) { g.outOfCombatSec = 0; g.healDelayRemaining = autoHealDelay }
      _f32[o + 9] = 0
      continue
    }
    const outSec = Math.max(0, now - g.lastCombatAt)
    g.outOfCombatSec = outSec
    g.healDelayRemaining = Math.max(0, autoHealDelay - outSec)
    _f32[o] = p.hp
    _f32[o + 1] = p.maxHp ?? 450
    _f32[o + 2] = p.downValue ?? 0
    _f32[o + 3] = p.lastDownHitAt ?? -100
    _f32[o + 4] = p.knockdownUntil ?? 0
    _f32[o + 5] = p.hitStopUntil ?? 0
    _f32[o + 6] = g.lastCombatAt
    _f32[o + 7] = 0
    _f32[o + 8] = p.damageWear ?? 0
    _f32[o + 9] = 1
  }
  ex.sim_kernel_step_down_and_heal(n, now, dt)
  for (let i = 0; i < n; i++) {
    const p = players[i]
    if (!p || p.vacant || p.hp <= 0 || !p[gun]) continue
    const o = b + i * DOWN_HEAL_ROW_FLOATS
    p.hp = _f32[o]
    p.autoHealing = _f32[o + 7] !== 0
  }
}
