import { damageBytes, damagePairs as pairCount, mergeDamage, readDamage, writeDamage } from './network-damage.mjs'
import { clashBounds } from './clash-site.mjs'
import { ammoSlotOf, arsenal } from './arsenal.mjs'

export const BINARY_CMD_MAGIC = 0xb3
export const BINARY_CMD_BYTES = 16
export const BINARY_CMD_EX_MAGIC = 0xb4
export const BINARY_CMD_EX_BYTES = 20
export const BINARY_FRAME_MAGIC = 0x53474633 // 'SGF3'
const MAX_SUBTICK_MS = 655.35
const RTT_UNSET = 0xffff
const NAME_CACHE_MAX = 256

const TAU = Math.PI * 2
const HALF_PI = Math.PI / 2
const YAW_TO_I16 = 32767 / Math.PI
const I16_TO_YAW = Math.PI / 32767
const PITCH_TO_I16 = 32767 / HALF_PI
const I16_TO_PITCH = HALF_PI / 32767
const UNIT_TO_I16 = 32767
const I16_TO_UNIT = 1 / 32767

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const wrapSignedPi = yaw => (((yaw % TAU) + 3 * Math.PI) % TAU) - Math.PI

const EVENT_TYPES = [
  'shot', 'hit', 'prime', 'slash', 'missile', 'burst', 'heal',
  'shield', 'fracture', 'ping', 'spawn', 'dash', 'land', 'kill'
]
const DECODE_EVENT_TYPES = [
  ...EVENT_TYPES, 'clash', 'knockdown', 'podFire'
]
const EVENT_CODE = new Map(EVENT_TYPES.map((name, idx) => [name, idx]))
const EVENT_EXTRA_KEYS = [
  'id', 'target', 'x', 'y', 'z', 'amount', 'combo', 'weapon', 'hand', 'blocked', 'guard',
  'crit', 'scoped', 'charge'
]
// Float32 for continuous spatial fields (< 0.0001 precision around [-1000,1000]), uint/int for integers.
const EVENT_FLOAT_MASK = (1 << 2) | (1 << 3) | (1 << 4)
const EVENT_BOOL_MASK = (1 << 11) | (1 << 12)
const PLAYER_NUM_KEYS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch',
  'hp', 'maxHp', 'boost', 'ammo', 'skill', 'sp',
  'respawn', 'shield', 'invuln', 'damage', 'healing',
  'kills', 'deaths', 'assists'
]
const TAG_ZERO = 0
const TAG_U16 = 1
const TAG_M16 = 2
const TAG_F32 = 3
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const nameCache = new Map()
let scratchTagsLo = new Uint32Array(16)
let scratchTagsHi = new Uint16Array(16)

function cachedNameBytes(name) {
  const key = String(name ?? 'Pilot')
  let bytes = nameCache.get(key)
  if (!bytes) {
    bytes = encoder.encode(key).subarray(0, 255)
    if (nameCache.size >= NAME_CACHE_MAX) nameCache.clear()
    nameCache.set(key, bytes)
  }
  return bytes
}

function classifyField(v) {
  if (v === 0) return TAG_ZERO
  if (Number.isInteger(v) && v >= 0 && v <= 65535) return TAG_U16
  if (Number.isFinite(v)) {
    const q = Math.round(v * 1000)
    if (q >= -32768 && q <= 32767 && Math.abs(v - q / 1000) <= 0.0005) return TAG_M16
  }
  return TAG_F32
}

export const C2_TRAILER_MAGIC = 0x32434753 // 'SGC2'
const LOCK_STATE_CODE = { none: 0, yellow: 1, red: 2 }
const LOCK_STATE_NAME = ['none', 'yellow', 'red']
const toCs = v => {
  if (!Number.isFinite(v) || v <= 0) return 0
  const cs = Math.round(v * 100)
  return cs > 65535 ? 65535 : cs
}

const SLOT_AMMO_IDS = [2, 5, 6, 7, 8]
const SLOT_CD_IDS = [1, 2, 5, 6, 7, 8]

export function initDefaultWeaponSlots(p) {
  if (!p || p.vacant) return p
  p.weaponAmmo = [0, 0, arsenal[2].maxAmmo, 0, 0, arsenal[5].maxAmmo, arsenal[6].maxAmmo, arsenal[7].maxAmmo, arsenal[8].maxAmmo, arsenal[2].maxAmmo, arsenal[2].maxAmmo]
  p.weaponCd = [0, 0, 0, p.skill ?? 0, 0, 0, 0, 0, 0, 0, 0]
  p.weaponReloadFrac = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  p.dragoonSwarmLeft = 0
  p.dragoonSwarmCd = 0
  p.dragoonSwarmCdMax = 10
  p.maxAmmo = arsenal[ammoSlotOf(p.weapon)]?.maxAmmo || 12
  return p
}

export function hasV120Player(p) {
  return p && !p.vacant && !p.distant && (
    p.mobilityMode === 1 || (p.overdrive ?? 0) > 0 || (p.ultWindup ?? 0) > 0 || (p.ultWavesLeft ?? 0) > 0
  )
}

export function hasV132Player(p) {
  if (!p || p.vacant || p.distant) return false
  if ((p.dragoonSwarmLeft ?? 0) > 0 || (p.dragoonSwarmCd ?? 0) > 0) return true
  const wa = p.weaponAmmo
  if (Array.isArray(wa)) {
    for (let i = 0; i < SLOT_AMMO_IDS.length; i++) {
      const w = SLOT_AMMO_IDS[i]
      if (Number.isFinite(wa[w]) && wa[w] !== arsenal[w].maxAmmo) return true
    }
  }
  const wc = p.weaponCd
  if (Array.isArray(wc)) {
    for (let i = 0; i < SLOT_CD_IDS.length; i++) {
      if ((wc[SLOT_CD_IDS[i]] ?? 0) > 0) return true
    }
  }
  const wf = p.weaponReloadFrac
  if (Array.isArray(wf)) {
    for (let i = 0; i < SLOT_AMMO_IDS.length; i++) {
      if ((wf[SLOT_AMMO_IDS[i]] ?? 0) > 0) return true
    }
  }
  return false
}

export function hasC2Player(p) {
  return p && !p.vacant && !p.distant && (
    (Number.isFinite(p.maxShieldHp) && (p.shieldHp ?? p.maxShieldHp) < p.maxShieldHp - 0.01) ||
    p.passiveShield === false || p.dragoonMode === 1 ||
    p.shieldBroken || p.boostOverheated || p.weaponOverheated || p.ace ||
    (p.streak ?? 0) > 0 || (p.bountyScore ?? 0) > 0 || (p.stagger ?? 0) > 0 || (p.evade ?? 0) > 0 ||
    (p.lockState && p.lockState !== 'none')
  )
}

const _prepC2Players = []
const _prepV120Players = []
const _prepV132Players = []
const _prepResult = { c2Players: _prepC2Players, v120Players: _prepV120Players, v132Players: _prepV132Players }
const _c2Players = []
const _v120Players = []
const _v132Players = []
const _c2Proj = []
const _c2Pods = []
const _c2Evs = []
const _c2Result = { size: 0, payloadSize: 0, c2Players: _c2Players, c2Proj: _c2Proj, c2Pods: _c2Pods, c2Evs: _c2Evs, v120Players: _v120Players, v132Players: _v132Players }

export function prepareC2State(players) {
  _prepC2Players.length = 0
  _prepV120Players.length = 0
  _prepV132Players.length = 0
  if (players) {
    for (let i = 0; i < players.length; i++) {
      const p = players[i]
      if (hasC2Player(p)) _prepC2Players.push(p)
      if (hasV120Player(p)) _prepV120Players.push(p)
      if (hasV132Player(p)) _prepV132Players.push(p)
    }
  }
  return _prepResult
}

function isIncluded(filter, id) {
  if (!filter) return true
  if (filter.includedMask) return filter.includedMask[id] === 1
  if (filter.includedIds) return filter.includedIds.has(id)
  return true
}

export function computeC2Trailer(players, events, projectiles, pods, filter = null) {
  _c2Players.length = 0
  _v120Players.length = 0
  _v132Players.length = 0
  const prepared = filter?.prepared
  const hasMask = Boolean(filter?.includedMask || filter?.includedIds)
  const obsId = filter && Number.isInteger(filter.observerId) && filter.observerId >= 0 ? filter.observerId : -1
  if (prepared) {
    const srcC2 = prepared.c2Players
    for (let i = 0; i < srcC2.length; i++) {
      const p = srcC2[i]
      if (!hasMask || isIncluded(filter, p.id)) _c2Players.push(p)
    }
    const srcV120 = prepared.v120Players
    for (let i = 0; i < srcV120.length; i++) {
      const p = srcV120[i]
      if (!hasMask || isIncluded(filter, p.id)) _v120Players.push(p)
    }
    const srcV132 = prepared.v132Players
    if (srcV132) {
      for (let i = 0; i < srcV132.length; i++) {
        const p = srcV132[i]
        if (obsId >= 0 && p.id !== obsId && !((p.dragoonSwarmCd ?? 0) > 0)) continue
        if (!hasMask || isIncluded(filter, p.id)) _v132Players.push(p)
      }
    }
  } else {
    for (let i = 0; i < players.length; i++) {
      const p = players[i]
      if (hasMask && !isIncluded(filter, p?.id ?? i)) continue
      if (hasC2Player(p)) _c2Players.push(p)
      if (hasV120Player(p)) _v120Players.push(p)
      if (hasV132Player(p) && (obsId < 0 || (p?.id ?? i) === obsId || (p?.dragoonSwarmCd ?? 0) > 0)) _v132Players.push(p)
    }
  }
  const rawProj = Array.isArray(projectiles) ? projectiles : null
  const rawPods = Array.isArray(pods) ? pods : null
  let c2Proj = rawProj || _c2Proj
  let c2Pods = rawPods || _c2Pods
  if (!rawProj) _c2Proj.length = 0
  if (!rawPods) _c2Pods.length = 0
  if (filter?.origin && ((rawProj && rawProj.length) || (rawPods && rawPods.length))) {
    const { x: ox, y: oy, z: oz } = filter.origin
    const r2 = (filter.maxRange ?? 120) ** 2
    const maxP = filter.maxProj ?? 32
    const maxD = filter.maxPods ?? 32
    _c2Proj.length = 0
    if (rawProj) {
      for (let i = 0; i < rawProj.length && _c2Proj.length < maxP; i++) {
        const pr = rawProj[i]
        const dx = pr.x - ox, dy = pr.y - oy, dz = pr.z - oz
        if (dx * dx + dy * dy + dz * dz <= r2 || (hasMask && (isIncluded(filter, pr.owner) || isIncluded(filter, pr.target)))) {
          _c2Proj.push(pr)
        }
      }
    }
    _c2Pods.length = 0
    if (rawPods) {
      for (let i = 0; i < rawPods.length && _c2Pods.length < maxD; i++) {
        const pod = rawPods[i]
        const dx = pod.x - ox, dy = pod.y - oy, dz = pod.z - oz
        if (dx * dx + dy * dy + dz * dz <= r2 || (hasMask && (isIncluded(filter, pod.owner) || isIncluded(filter, pod.target)))) {
          _c2Pods.push(pod)
        }
      }
    }
    c2Proj = _c2Proj
    c2Pods = _c2Pods
  }
  _c2Evs.length = 0
  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    if (e && (e.backCrit || e.justGuard)) _c2Evs.push({ i, flags: (+!!e.backCrit) | (!!e.justGuard << 1) })
  }
  _c2Result.c2Proj = c2Proj
  _c2Result.c2Pods = c2Pods
  if (!_c2Players.length && !c2Proj.length && !c2Pods.length && !_c2Evs.length && !_v120Players.length && !_v132Players.length) {
    _c2Result.size = 0
    _c2Result.payloadSize = 0
    return _c2Result
  }
  let payloadSize = 2 // version(1) + sectionMask(1)
  if (_c2Players.length) payloadSize += 1 + _c2Players.length * 18
  if (c2Proj.length) payloadSize += 2 + c2Proj.length * 22
  if (c2Pods.length) payloadSize += 2 + c2Pods.length * 18
  if (_c2Evs.length) payloadSize += 2 + _c2Evs.length * 3
  if (_v120Players.length) payloadSize += 1 + _v120Players.length * 5
  if (_v132Players.length) payloadSize += 1 + _v132Players.length * 28
  _c2Result.payloadSize = payloadSize
  _c2Result.size = payloadSize + 8
  return _c2Result
}

export function writeC2Trailer(v, off, c2) {
  if (!c2 || !c2.size) return off
  let sectionMask = 0
  if (c2.c2Players.length) sectionMask |= 1
  if (c2.c2Proj.length) sectionMask |= 2
  if (c2.c2Pods.length) sectionMask |= 4
  if (c2.c2Evs.length) sectionMask |= 8
  if (c2.v120Players?.length) sectionMask |= 16
  if (c2.v132Players?.length) sectionMask |= 32
  v.setUint8(off++, 1)
  v.setUint8(off++, sectionMask)
  if (sectionMask & 1) {
    v.setUint8(off++, c2.c2Players.length)
    for (let i = 0; i < c2.c2Players.length; i++) {
      const p = c2.c2Players[i]
      const lockCode = LOCK_STATE_CODE[p.lockState] ?? 0
      const flags2 = (p.passiveShield === false ? 0 : 1) |
        ((p.dragoonMode === 1 ? 1 : 0) << 1) |
        ((p.shieldBroken ? 1 : 0) << 2) |
        ((p.ace ? 1 : 0) << 3) |
        ((p.boostOverheated ? 1 : 0) << 4) |
        ((p.weaponOverheated ? 1 : 0) << 5) |
        ((lockCode & 3) << 6)
      v.setUint8(off++, p.id)
      v.setUint8(off++, flags2)
      v.setUint16(off, clamp(Math.round(p.shieldHp ?? 0), 0, 65535), true); off += 2
      v.setUint16(off, clamp(Math.round(p.maxShieldHp ?? 0), 0, 65535), true); off += 2
      v.setUint16(off, toCs(p.shieldCooldown), true); off += 2
      v.setUint16(off, toCs(p.boostOverheat), true); off += 2
      v.setUint16(off, toCs(p.weaponOverheat), true); off += 2
      v.setUint16(off, toCs(p.stagger), true); off += 2
      v.setUint16(off, toCs(p.evade), true); off += 2
      v.setUint8(off++, clamp(p.streak ?? 0, 0, 255))
      v.setUint8(off++, clamp(p.bountyScore ?? 0, 0, 255))
    }
  }
  if (sectionMask & 2) {
    v.setUint16(off, c2.c2Proj.length, true); off += 2
    for (let i = 0; i < c2.c2Proj.length; i++) {
      const pr = c2.c2Proj[i]
      v.setUint16(off, pr.id & 0xffff, true); off += 2
      v.setUint8(off++, pr.owner & 255)
      v.setUint8(off++, (pr.weapon & 15) | ((pr.hand & 3) << 4) | (pr.tracking ? 64 : 0) | ((pr.team & 1) << 7))
      v.setFloat32(off, pr.x, true); off += 4
      v.setFloat32(off, pr.y, true); off += 4
      v.setFloat32(off, pr.z, true); off += 4
      v.setInt16(off, clamp(Math.round((pr.vx ?? 0) * 10), -32768, 32767), true); off += 2
      v.setInt16(off, clamp(Math.round((pr.vy ?? 0) * 10), -32768, 32767), true); off += 2
      v.setInt16(off, clamp(Math.round((pr.vz ?? 0) * 10), -32768, 32767), true); off += 2
    }
  }
  if (sectionMask & 4) {
    v.setUint16(off, c2.c2Pods.length, true); off += 2
    for (let i = 0; i < c2.c2Pods.length; i++) {
      const pod = c2.c2Pods[i]
      v.setUint16(off, pod.id & 0xffff, true); off += 2
      v.setUint8(off++, pod.owner & 255)
      v.setInt8(off++, clamp(pod.target ?? -1, -128, 127))
      v.setUint8(off++, (pod.index & 15) | ((pod.mode === 1 ? 1 : 0) << 4) | ((pod.team & 1) << 5) | (((pod.phase ?? 1) & 3) << 6))
      v.setUint8(off++, clamp(Math.round(pod.hp ?? 0), 0, 255))
      v.setFloat32(off, pod.x, true); off += 4
      v.setFloat32(off, pod.y, true); off += 4
      v.setFloat32(off, pod.z, true); off += 4
    }
  }
  if (sectionMask & 8) {
    v.setUint16(off, c2.c2Evs.length, true); off += 2
    for (let i = 0; i < c2.c2Evs.length; i++) {
      v.setUint16(off, c2.c2Evs[i].i, true); off += 2
      v.setUint8(off++, c2.c2Evs[i].flags)
    }
  }
  if (sectionMask & 16) {
    v.setUint8(off++, c2.v120Players.length)
    for (let i = 0; i < c2.v120Players.length; i++) {
      const p = c2.v120Players[i]
      const vf = (p.mobilityMode === 1 ? 1 : 0) | ((clamp(p.ultWavesLeft ?? 0, 0, 3) & 3) << 1)
      v.setUint8(off++, p.id)
      v.setUint8(off++, vf)
      v.setUint16(off, toCs(p.overdrive), true); off += 2
      v.setUint8(off++, clamp(Math.round((p.ultWindup ?? 0) * 100), 0, 255))
    }
  }
  if (sectionMask & 32) {
    v.setUint8(off++, c2.v132Players.length)
    for (let i = 0; i < c2.v132Players.length; i++) {
      const p = c2.v132Players[i]
      const wa = p.weaponAmmo
      const wf = p.weaponReloadFrac
      const wc = p.weaponCd
      v.setUint8(off++, p.id)
      for (let k = 0; k < SLOT_AMMO_IDS.length; k++) {
        const w = SLOT_AMMO_IDS[k]
        v.setUint8(off++, clamp(Math.round(wa?.[w] ?? arsenal[w].maxAmmo), 0, 255))
      }
      for (let k = 0; k < SLOT_AMMO_IDS.length; k++) {
        const w = SLOT_AMMO_IDS[k]
        v.setUint8(off++, clamp(Math.round((wf?.[w] ?? 0) * 255), 0, 255))
      }
      for (let k = 0; k < SLOT_CD_IDS.length; k++) {
        const w = SLOT_CD_IDS[k]
        v.setUint16(off, toCs(wc?.[w]), true); off += 2
      }
      v.setUint16(off, toCs(p.dragoonSwarmLeft), true); off += 2
      v.setUint16(off, toCs(p.dragoonSwarmCd), true); off += 2
      v.setUint8(off++, clamp(Math.round((p.dragoonSwarmCdMax ?? 10) * 10), 0, 255))
    }
  }
  v.setUint32(off, c2.payloadSize, true); off += 4
  v.setUint32(off, C2_TRAILER_MAGIC, true); off += 4
  return off
}

export function locateC2Trailer(v, minOffset) {
  if (v.byteLength - minOffset < 10) return null
  if (v.getUint32(v.byteLength - 4, true) !== C2_TRAILER_MAGIC) return null
  const payloadSize = v.getUint32(v.byteLength - 8, true)
  const start = v.byteLength - 8 - payloadSize
  if (payloadSize < 2 || start < minOffset) return null
  return { start, end: v.byteLength - 8 }
}

export function applyC2Trailer(v, span, players, events) {
  if (!span) return { projectiles: [], dragoonPods: [] }
  let off = span.start
  const version = v.getUint8(off++)
  if (version !== 1) return { projectiles: [], dragoonPods: [] }
  const sectionMask = v.getUint8(off++)
  if (sectionMask & 1) {
    const count = v.getUint8(off++)
    for (let i = 0; i < count; i++) {
      const id = v.getUint8(off++)
      const flags2 = v.getUint8(off++)
      const shieldHp = v.getUint16(off, true); off += 2
      const maxShieldHp = v.getUint16(off, true); off += 2
      const shieldCooldown = v.getUint16(off, true) / 100; off += 2
      const boostOverheat = v.getUint16(off, true) / 100; off += 2
      const weaponOverheat = v.getUint16(off, true) / 100; off += 2
      const stagger = v.getUint16(off, true) / 100; off += 2
      const evade = v.getUint16(off, true) / 100; off += 2
      const streak = v.getUint8(off++)
      const bountyScore = v.getUint8(off++)
      const p = players[id]
      if (p && !p.vacant) {
        p.passiveShield = !!(flags2 & 1)
        p.dragoonMode = (flags2 & 2) ? 1 : 0
        p.shieldBroken = !!(flags2 & 4)
        p.ace = !!(flags2 & 8)
        p.boostOverheated = !!(flags2 & 16)
        p.weaponOverheated = !!(flags2 & 32)
        p.lockState = LOCK_STATE_NAME[(flags2 >> 6) & 3] ?? 'none'
        p.shieldHp = shieldHp
        p.maxShieldHp = maxShieldHp
        p.shieldCooldown = shieldCooldown
        p.boostOverheat = boostOverheat
        p.weaponOverheat = weaponOverheat
        p.stagger = stagger
        p.evade = evade
        p.streak = streak
        p.bountyScore = bountyScore
      }
    }
  }
  const projectiles = []
  if (sectionMask & 2) {
    const count = v.getUint16(off, true); off += 2
    for (let i = 0; i < count; i++) {
      const id = v.getUint16(off, true); off += 2
      const owner = v.getUint8(off++)
      const packed = v.getUint8(off++)
      const x = v.getFloat32(off, true); off += 4
      const y = v.getFloat32(off, true); off += 4
      const z = v.getFloat32(off, true); off += 4
      const vx = v.getInt16(off, true) / 10; off += 2
      const vy = v.getInt16(off, true) / 10; off += 2
      const vz = v.getInt16(off, true) / 10; off += 2
      projectiles.push({
        id, owner, team: (packed >> 7) & 1, weapon: packed & 15,
        hand: (packed >> 4) & 3, tracking: !!(packed & 64), target: -1,
        x, y, z, vx, vy, vz
      })
    }
  }
  const dragoonPods = []
  if (sectionMask & 4) {
    const count = v.getUint16(off, true); off += 2
    for (let i = 0; i < count; i++) {
      const id = v.getUint16(off, true); off += 2
      const owner = v.getUint8(off++)
      const target = v.getInt8(off++)
      const modeAndIndex = v.getUint8(off++)
      const hp = v.getUint8(off++)
      const x = v.getFloat32(off, true); off += 4
      const y = v.getFloat32(off, true); off += 4
      const z = v.getFloat32(off, true); off += 4
      dragoonPods.push({ id, owner, team: (modeAndIndex >> 5) & 1, target, index: modeAndIndex & 15, mode: (modeAndIndex & 16) ? 1 : 0, phase: (modeAndIndex >> 6) & 3, hp, maxHp: 28, x, y, z })
    }
  }
  if (sectionMask & 8) {
    const count = v.getUint16(off, true); off += 2
    for (let i = 0; i < count; i++) {
      const idx = v.getUint16(off, true); off += 2
      const flags = v.getUint8(off++)
      const ev = events[idx]
      if (ev) {
        if (flags & 1) ev.backCrit = true
        if (flags & 2) ev.justGuard = true
      }
    }
  }
  if (sectionMask & 16) {
    const count = v.getUint8(off++)
    for (let i = 0; i < count; i++) {
      const id = v.getUint8(off++)
      const vf = v.getUint8(off++)
      const overdrive = v.getUint16(off, true) / 100; off += 2
      const ultWindup = v.getUint8(off++) / 100
      const p = players[id]
      if (p && !p.vacant) {
        p.mobilityMode = (vf & 1) ? 1 : 0
        p.ultWavesLeft = (vf >> 1) & 3
        p.overdrive = overdrive
        p.ultWindup = ultWindup
      }
    }
  }
  if (sectionMask & 32) {
    const count = v.getUint8(off++)
    for (let i = 0; i < count; i++) {
      const id = v.getUint8(off++)
      const p = players[id]
      if (p && !p.vacant) {
        if (!Array.isArray(p.weaponAmmo)) initDefaultWeaponSlots(p)
        for (let k = 0; k < SLOT_AMMO_IDS.length; k++) {
          p.weaponAmmo[SLOT_AMMO_IDS[k]] = v.getUint8(off++)
        }
        p.weaponAmmo[9] = p.weaponAmmo[10] = p.weaponAmmo[2]
        for (let k = 0; k < SLOT_AMMO_IDS.length; k++) {
          p.weaponReloadFrac[SLOT_AMMO_IDS[k]] = v.getUint8(off++) / 255
        }
        p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = p.weaponReloadFrac[2]
        for (let k = 0; k < SLOT_CD_IDS.length; k++) {
          p.weaponCd[SLOT_CD_IDS[k]] = v.getUint16(off, true) / 100; off += 2
        }
        p.weaponCd[3] = p.skill ?? 0
        p.dragoonSwarmLeft = v.getUint16(off, true) / 100; off += 2
        p.dragoonSwarmCd = v.getUint16(off, true) / 100; off += 2
        p.dragoonSwarmCdMax = v.getUint8(off++) / 10 || 10
        p.maxAmmo = arsenal[ammoSlotOf(p.weapon)]?.maxAmmo || 12
      } else {
        off += 27
      }
    }
  }
  return { projectiles, dragoonPods }
}

/**
 * Encode one 7-tuple `[seq, mx, mz, yaw, pitch, bits, weapon]` or command object
 * into a compact 16-byte Little-Endian datagram. Reuse `target` for 0 allocations.
 */
export function encodeBinaryCommand(cmd, target = new ArrayBuffer(BINARY_CMD_BYTES)) {
  const isArr = Array.isArray(cmd)
  const seq = isArr ? cmd[0] : cmd.seq
  const mx = isArr ? cmd[1] : cmd.mx
  const mz = isArr ? cmd[2] : cmd.mz
  const yaw = isArr ? cmd[3] : cmd.yaw
  const pitch = isArr ? cmd[4] : cmd.pitch
  const bits = isArr ? cmd[5] : (
    (+!!cmd.fire) | (!!cmd.lock << 1) | (!!cmd.jump << 2) |
    (!!cmd.boost << 3) | (!!cmd.dive << 4) | (!!cmd.ping << 5) |
    ((cmd.guard & 3) << 6) | (!!cmd.stow << 8) |
    ((cmd.passiveShield === false ? 1 : 0) << 9) |
    ((cmd.dragoonMode === 1 ? 1 : 0) << 10) |
    ((cmd.castUlt ? 1 : 0) << 11) |
    ((cmd.castSkill ? 1 : 0) << 12) |
    ((cmd.mobilityMode === 1 ? 1 : 0) << 13) |
    ((cmd.aimAssist ? 1 : 0) << 14) |
    ((cmd.autoLock ? 1 : 0) << 15) |
    ((cmd.twinSalvoMode ? 1 : 0) << 16)
  )
  const weapon = isArr ? cmd[6] : cmd.weapon
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > 0xffffffff ||
      !Number.isFinite(mx) || !Number.isFinite(mz) ||
      !Number.isFinite(yaw) || !Number.isFinite(pitch) ||
      !Number.isInteger(bits) || bits < 0 || bits > 131071 ||
      !Number.isInteger(weapon) || weapon < 1 || weapon > 10) {
    throw new RangeError('Invalid command packet')
  }
  const buf = target instanceof ArrayBuffer ? target : target.buffer
  const offset = target instanceof ArrayBuffer ? 0 : target.byteOffset
  const view = new DataView(buf, offset, BINARY_CMD_BYTES)
  view.setUint8(0, BINARY_CMD_MAGIC)
  view.setUint8(1, (weapon & 0x0f) | ((bits & 65536) ? 0x80 : 0))
  view.setUint16(2, bits & 0xffff, true)
  view.setUint32(4, seq, true)
  view.setInt16(8, Math.round(clamp(mx, -1, 1) * UNIT_TO_I16), true)
  view.setInt16(10, Math.round(clamp(mz, -1, 1) * UNIT_TO_I16), true)
  view.setInt16(12, Math.round(wrapSignedPi(yaw) * YAW_TO_I16), true)
  view.setInt16(14, Math.round(clamp(pitch, -HALF_PI, HALF_PI) * PITCH_TO_I16), true)
  return new Uint8Array(buf, offset, BINARY_CMD_BYTES)
}

/**
 * Encode one 7-tuple or command object plus sub-tick fire offset (0.01 ms
 * resolution, 0..655.35 ms) and optional RTT hint into a 20-byte Little-Endian
 * datagram (`0xb4`). Reuse `target` for 0 allocations.
 */
export function encodeBinaryCommandEx(cmd, subTickMs = 0, rttMs = null, target = new ArrayBuffer(BINARY_CMD_EX_BYTES)) {
  const isArr = Array.isArray(cmd)
  const seq = isArr ? cmd[0] : cmd.seq
  const mx = isArr ? cmd[1] : cmd.mx
  const mz = isArr ? cmd[2] : cmd.mz
  const yaw = isArr ? cmd[3] : cmd.yaw
  const pitch = isArr ? cmd[4] : cmd.pitch
  const bits = isArr ? cmd[5] : (
    (+!!cmd.fire) | (!!cmd.lock << 1) | (!!cmd.jump << 2) |
    (!!cmd.boost << 3) | (!!cmd.dive << 4) | (!!cmd.ping << 5) |
    ((cmd.guard & 3) << 6) | (!!cmd.stow << 8) |
    ((cmd.passiveShield === false ? 1 : 0) << 9) |
    ((cmd.dragoonMode === 1 ? 1 : 0) << 10) |
    ((cmd.castUlt ? 1 : 0) << 11) |
    ((cmd.castSkill ? 1 : 0) << 12) |
    ((cmd.mobilityMode === 1 ? 1 : 0) << 13) |
    ((cmd.aimAssist ? 1 : 0) << 14) |
    ((cmd.autoLock ? 1 : 0) << 15) |
    ((cmd.twinSalvoMode ? 1 : 0) << 16)
  )
  const weapon = isArr ? cmd[6] : cmd.weapon
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > 0xffffffff ||
      !Number.isFinite(mx) || !Number.isFinite(mz) ||
      !Number.isFinite(yaw) || !Number.isFinite(pitch) ||
      !Number.isInteger(bits) || bits < 0 || bits > 131071 ||
      !Number.isInteger(weapon) || weapon < 1 || weapon > 10) {
    throw new RangeError('Invalid command packet')
  }
  const qSub = Number.isFinite(subTickMs) ? Math.round(clamp(subTickMs, 0, MAX_SUBTICK_MS) * 100) : 0
  const qRtt = Number.isFinite(rttMs) && rttMs >= 0 ? Math.min(9999, Math.round(rttMs)) : RTT_UNSET
  const buf = target instanceof ArrayBuffer ? target : target.buffer
  const offset = target instanceof ArrayBuffer ? 0 : target.byteOffset
  const view = new DataView(buf, offset, BINARY_CMD_EX_BYTES)
  view.setUint8(0, BINARY_CMD_EX_MAGIC)
  view.setUint8(1, (weapon & 0x0f) | ((bits & 65536) ? 0x80 : 0))
  view.setUint16(2, bits & 0xffff, true)
  view.setUint32(4, seq, true)
  view.setInt16(8, Math.round(clamp(mx, -1, 1) * UNIT_TO_I16), true)
  view.setInt16(10, Math.round(clamp(mz, -1, 1) * UNIT_TO_I16), true)
  view.setInt16(12, Math.round(wrapSignedPi(yaw) * YAW_TO_I16), true)
  view.setInt16(14, Math.round(clamp(pitch, -HALF_PI, HALF_PI) * PITCH_TO_I16), true)
  view.setUint16(16, qSub, true)
  view.setUint16(18, qRtt, true)
  return new Uint8Array(buf, offset, BINARY_CMD_EX_BYTES)
}

/** Parse and validate a 16-byte (`0xb3`) or 20-byte (`0xb4`) Little-Endian command packet. */
export function decodeBinaryCommand(data) {
  let buf, offset, len
  if (data instanceof ArrayBuffer) {
    buf = data; offset = 0; len = data.byteLength
  } else if (ArrayBuffer.isView(data)) {
    buf = data.buffer; offset = data.byteOffset; len = data.byteLength
  } else return null
  if (len !== BINARY_CMD_BYTES && len !== BINARY_CMD_EX_BYTES) return null
  const view = new DataView(buf, offset, len)
  const magic = view.getUint8(0)
  const isEx = len === BINARY_CMD_EX_BYTES
  if (magic !== (isEx ? BINARY_CMD_EX_MAGIC : BINARY_CMD_MAGIC)) return null
  const rawWeapon = view.getUint8(1)
  const weapon = rawWeapon & 0x0f
  const twinSalvoMode = (rawWeapon & 0x80) !== 0
  const bits = view.getUint16(2, true)
  const seq = view.getUint32(4, true)
  if (seq < 1 || (rawWeapon & 0x70) !== 0 || bits > 65535 || weapon < 1 || weapon > 10) return null
  const cmd = {
    seq,
    mx: clamp(view.getInt16(8, true) * I16_TO_UNIT, -1, 1),
    mz: clamp(view.getInt16(10, true) * I16_TO_UNIT, -1, 1),
    weapon,
    yaw: view.getInt16(12, true) * I16_TO_YAW,
    pitch: clamp(view.getInt16(14, true) * I16_TO_PITCH, -HALF_PI, HALF_PI),
    fire: !!(bits & 1),
    lock: !!(bits & 2),
    jump: !!(bits & 4),
    boost: !!(bits & 8),
    dive: !!(bits & 16),
    ping: !!(bits & 32),
    guard: (bits >> 6) & 3,
    stow: !!(bits & 256),
    passiveShield: !(bits & 512),
    dragoonMode: (bits & 1024) ? 1 : 0,
    twinSalvoMode,
    castUlt: !!(bits & 2048),
    castSkill: !!(bits & 4096),
    mobilityMode: (bits & 8192) ? 1 : 0,
    aimAssist: !!(bits & 16384),
    autoLock: !!(bits & 32768)
  }
  if (isEx) {
    cmd.subTickOffsetMs = view.getUint16(16, true) / 100
    const rawRtt = view.getUint16(18, true)
    if (rawRtt !== RTT_UNSET) {
      if (rawRtt > 9999) return null
      cmd.rttMs = rawRtt
    }
  }
  return cmd
}

/** Fixed-point Little-Endian binary snapshot encoder (~65-72% smaller than JSON). */
export function encodeBinaryFrame(state, team, changes = null) {
  const events = []
  for (let i = 0; i < state.events.length; i++) {
    const e = state.events[i]
    if (e.type !== 'ping' || (team !== undefined && state.players[e.id]?.team === team)) events.push(e)
  }
  const players = state.players
  const nameBytesList = new Array(players.length)
  for (let i = 0; i < players.length; i++) {
    nameBytesList[i] = players[i].vacant ? null : cachedNameBytes(players[i].name)
  }
  const eventTypeBytes = events.length
    ? events.map(e => EVENT_CODE.has(e.type) ? null : encoder.encode(String(e.type)))
    : null

  let size = 32
  if (scratchTagsLo.length < players.length) {
    scratchTagsLo = new Uint32Array(players.length)
    scratchTagsHi = new Uint16Array(players.length)
  }
  const tagsLo = scratchTagsLo
  const tagsHi = scratchTagsHi
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (p.vacant) { size++; continue }
    let lo = 0, hi = 0
    const unitId = Number.isInteger(p.unit) && p.unit > 0 && p.unit <= 65535 ? p.unit : 0
    size += 13 + nameBytesList[i].byteLength + (unitId ? 2 : 0) // id,team,role,sf,target,weapon(6) + tagsLo(4) + tagsHi(2) + nameLen(1) [+ unit(2)]
    for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
      const tag = classifyField(p[PLAYER_NUM_KEYS[k]])
      if (k < 16) lo |= tag << (k * 2)
      else hi |= tag << ((k - 16) * 2)
      if (tag === TAG_U16 || tag === TAG_M16) size += 2
      else if (tag === TAG_F32) size += 4
    }
    tagsLo[i] = lo >>> 0
    tagsHi[i] = hi
  }
  for (let i = 0; i < events.length; i++) {
    size += 3 + (eventTypeBytes[i] ? 1 + eventTypeBytes[i].byteLength : 0)
    const e = events[i]
    for (let k = 0; k < EVENT_EXTRA_KEYS.length; k++) {
      if (e[EVENT_EXTRA_KEYS[k]] != null) size += 4
    }
  }
  size += damageBytes(changes)
  const c2 = computeC2Trailer(players, events, state.projectiles, state.dragoonPods)
  size += c2.size

  const buf = new ArrayBuffer(size)
  const bytes = new Uint8Array(buf)
  const v = new DataView(buf)
  v.setUint32(0, BINARY_FRAME_MAGIC, true)
  v.setFloat32(4, state.time, true)
  v.setFloat32(8, state.remaining, true)
  v.setFloat32(12, state.capture, true)
  v.setFloat32(16, state.score[0], true)
  v.setFloat32(20, state.score[1], true)
  v.setInt8(24, state.owner)
  v.setInt8(25, state.winner === null ? -128 : state.winner)
  const modeBits = state.shared ? 3 : state.clash ? 2 : state.relay ? 1 : 0
  v.setUint8(26, (+!!state.contested) | (!!state.overtime << 1) | (modeBits << 2) | (!!state.pvp << 4))
  v.setUint8(27, players.length)
  v.setUint16(28, events.length, true)
  v.setUint16(30, pairCount(changes), true)

  let off = 32
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (p.vacant) { v.setUint8(off++, 255); continue }
    const lo = tagsLo[i], hi = tagsHi[i]
    const unitId = Number.isInteger(p.unit) && p.unit > 0 && p.unit <= 65535 ? p.unit : 0
    v.setUint8(off, p.id); off++
    v.setUint8(off, p.team); off++
    v.setUint8(off, p.role); off++
    const wireBot = Boolean(p.bot && !p.stealthBot)
    v.setUint8(off, (+wireBot) | (!!p.dashing << 1) | ((p.guard & 3) << 2) | (!!p.stow << 4) | (!!p.autoHealing << 5) | (unitId ? 64 : 0)); off++
    v.setInt8(off, p.target); off++
    v.setUint8(off, p.weapon); off++
    v.setUint32(off, lo, true); off += 4
    v.setUint16(off, hi, true); off += 2
    for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
      const tag = (k < 16 ? (lo >>> (k * 2)) : (hi >>> ((k - 16) * 2))) & 3
      const val = p[PLAYER_NUM_KEYS[k]]
      if (tag === TAG_U16) {
        v.setUint16(off, val, true); off += 2
      } else if (tag === TAG_M16) {
        v.setInt16(off, Math.round(val * 1000), true); off += 2
      } else if (tag === TAG_F32) {
        v.setFloat32(off, val, true); off += 4
      }
    }
    const nb = nameBytesList[i]
    v.setUint8(off, nb.byteLength); off++
    bytes.set(nb, off); off += nb.byteLength
    if (unitId) { v.setUint16(off, unitId, true); off += 2 }
  }

  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    const code = EVENT_CODE.get(e.type)
    if (code === undefined) {
      v.setUint8(off, 255); off++
      const tb = eventTypeBytes[i]
      v.setUint8(off, tb.byteLength); off++
      bytes.set(tb, off); off += tb.byteLength
    } else {
      v.setUint8(off, code); off++
    }
    let mask = 0
    for (let k = 0; k < EVENT_EXTRA_KEYS.length; k++) {
      if (e[EVENT_EXTRA_KEYS[k]] != null) mask |= (1 << k)
    }
    v.setUint16(off, mask, true); off += 2
    for (let k = 0; k < EVENT_EXTRA_KEYS.length; k++) {
      if (!(mask & (1 << k))) continue
      const val = e[EVENT_EXTRA_KEYS[k]]
      if (EVENT_FLOAT_MASK & (1 << k)) v.setFloat32(off, val, true)
      else v.setInt32(off, (EVENT_BOOL_MASK & (1 << k)) ? (val ? 1 : 0) : val, true)
      off += 4
    }
  }

  if (changes) off = writeDamage(v,off,changes)
  if (c2.size) off = writeC2Trailer(v, off, c2)
  return bytes.subarray(0, off)
}

export function decodeBinaryFrame(data, previousDamage) {
  const buf = data instanceof ArrayBuffer ? data : data.buffer
  const start = data instanceof ArrayBuffer ? 0 : data.byteOffset
  const bytes = new Uint8Array(buf, start, data.byteLength)
  const v = new DataView(buf, start, data.byteLength)
  if (v.getUint32(0, true) !== BINARY_FRAME_MAGIC) throw RangeError('Invalid binary frame')
  const time = v.getFloat32(4, true)
  const remaining = v.getFloat32(8, true)
  const capture = v.getFloat32(12, true)
  const score = [v.getFloat32(16, true), v.getFloat32(20, true)]
  const owner = v.getInt8(24)
  const rawWinner = v.getInt8(25)
  const winner = rawWinner === -128 ? null : rawWinner
  const flags = v.getUint8(26)
  const contested = !!(flags & 1)
  const overtime = !!(flags & 2)
  const modeBits = (flags >> 2) & 3
  const playerCount = v.getUint8(27)
  const eventCount = v.getUint16(28, true)
  const damagePairs = v.getUint16(30, true)

  let off = 32
  const players = new Array(playerCount)
  for (let i = 0; i < playerCount; i++) {
    const id = v.getUint8(off); off++
    if (modeBits === 3 && id === 255) {
      players[i] = {id:i, team:0, hp:0, name:'', vacant:true, x:0, y:0, z:0}
      continue
    }
    const team = v.getUint8(off); off++
    const role = v.getUint8(off); off++
    const sf = v.getUint8(off); off++
    const target = v.getInt8(off); off++
    const weapon = v.getUint8(off); off++
    const lo = v.getUint32(off, true); off += 4
    const hi = v.getUint16(off, true); off += 2
    const p = {
      id, team, role, unit: 0, name: '', bot: !!(sf & 1),
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
      hp: 0, maxHp: 0, boost: 0, ammo: 0, skill: 0, sp: 0,
      weapon, target, respawn: 0, shield: 0, invuln: 0,
      dashing: !!(sf & 2), kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0,
      guard: (sf >> 2) & 3, stow: !!(sf & 16), autoHealing: !!(sf & 32)
    }
    for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
      const tag = (k < 16 ? (lo >>> (k * 2)) : (hi >>> ((k - 16) * 2))) & 3
      let val = 0
      if (tag === TAG_U16) { val = v.getUint16(off, true); off += 2 }
      else if (tag === TAG_M16) { val = v.getInt16(off, true) / 1000; off += 2 }
      else if (tag === TAG_F32) { val = v.getFloat32(off, true); off += 4 }
      p[PLAYER_NUM_KEYS[k]] = val
    }
    const nameLen = v.getUint8(off); off++
    p.name = decoder.decode(bytes.subarray(off, off + nameLen))
    off += nameLen
    initDefaultWeaponSlots(p)
    if (sf & 64) { p.unit = v.getUint16(off, true); off += 2 }
    players[i] = p
  }

  const events = new Array(eventCount)
  for (let i = 0; i < eventCount; i++) {
    const code = v.getUint8(off); off++
    let type
    if (code === 255) {
      const len = v.getUint8(off); off++
      type = decoder.decode(bytes.subarray(off, off + len)); off += len
    } else type = DECODE_EVENT_TYPES[code]
    const mask = v.getUint16(off, true); off += 2
    const ev = { type }
    for (let k = 0; k < EVENT_EXTRA_KEYS.length; k++) {
      if (!(mask & (1 << k))) continue
      ev[EVENT_EXTRA_KEYS[k]] = (EVENT_FLOAT_MASK & (1 << k))
        ? v.getFloat32(off, true)
        : (EVENT_BOOL_MASK & (1 << k))
          ? Boolean(v.getInt32(off, true))
          : v.getInt32(off, true)
      off += 4
    }
    events[i] = ev
  }

  const c2Span = locateC2Trailer(v, off)
  const dmgView = c2Span ? new DataView(buf, start, c2Span.start) : v
  const changes = readDamage(dmgView, off, damagePairs)
  const c2Data = applyC2Trailer(v, c2Span, players, events)

  return {
    time, remaining, score, owner, capture, contested, overtime, winner,
    ...(modeBits === 3 && {shared: true, flight: true, pvp: !!(flags & 16)}),
    ...(modeBits === 1 && { relay: true, flight: false }),
    ...(modeBits === 2 && { clash: true, flight: false, airspace: clashBounds }),
    damageChunks: mergeDamage(previousDamage, changes, modeBits === 3),
    players,
    events,
    ...(c2Data.projectiles.length && { projectiles: c2Data.projectiles }),
    ...(c2Data.dragoonPods.length && { dragoonPods: c2Data.dragoonPods })
  }
}
