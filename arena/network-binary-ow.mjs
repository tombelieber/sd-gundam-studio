import { damageBytes, damagePairs as pairCount, mergeDamage, readDamage, writeDamage } from './network-damage.mjs'
import { applyC2Trailer, computeC2Trailer, initDefaultWeaponSlots, locateC2Trailer, writeC2Trailer } from './network-binary.mjs'

export const BINARY_OW_MAGIC = 0x53474634 // 'SGF4'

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

function classifyField(v) {
  if (v === 0) return TAG_ZERO
  if (Number.isInteger(v) && v >= 0 && v <= 65535) return TAG_U16
  if (Number.isFinite(v)) {
    const q = Math.round(v * 1000)
    if (q >= -32768 && q <= 32767 && Math.abs(v - q / 1000) <= 0.0005) return TAG_M16
  }
  return TAG_F32
}

export function encodePilotName(name) {
  return encoder.encode(String(name ?? 'Pilot')).subarray(0, 255)
}

// Pre-encode one occupied pilot into a compact binary slice once per tick so
// N observers copy it with Uint8Array.set() instead of re-classifying 22 fields.
export function encodePilotSlice(p, nameBytes, includeName) {
  let lo = 0, hi = 0
  const unitId = Number.isInteger(p.unit) && p.unit > 0 && p.unit <= 65535 ? p.unit : 0
  let size = 12 + (includeName ? 1 + nameBytes.byteLength : 0) + (unitId ? 2 : 0)
  for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
    const tag = classifyField(p[PLAYER_NUM_KEYS[k]])
    if (k < 16) lo |= tag << (k * 2)
    else hi |= tag << ((k - 16) * 2)
    if (tag === TAG_U16 || tag === TAG_M16) size += 2
    else if (tag === TAG_F32) size += 4
  }
  lo = lo >>> 0
  const buf = new ArrayBuffer(size)
  const bytes = new Uint8Array(buf)
  const v = new DataView(buf)
  let off = 0
  v.setUint8(off++, p.id)
  v.setUint8(off++, p.team)
  v.setUint8(off++, p.role)
  const wireBot = Boolean(p.bot && !p.stealthBot)
  v.setUint8(off++, (+wireBot) | (!!p.dashing << 1) | ((p.guard & 3) << 2) | (!!p.stow << 4) | (includeName ? 32 : 0) | (!!p.autoHealing << 6) | (unitId ? 128 : 0))
  v.setInt8(off++, p.target)
  v.setUint8(off++, p.weapon)
  v.setUint32(off, lo, true); off += 4
  v.setUint16(off, hi, true); off += 2
  for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
    const tag = (k < 16 ? (lo >>> (k * 2)) : (hi >>> ((k - 16) * 2))) & 3
    const val = p[PLAYER_NUM_KEYS[k]]
    if (tag === TAG_U16) { v.setUint16(off, val, true); off += 2 }
    else if (tag === TAG_M16) { v.setInt16(off, Math.round(val * 1000), true); off += 2 }
    else if (tag === TAG_F32) { v.setFloat32(off, val, true); off += 4 }
  }
  if (includeName) {
    v.setUint8(off++, nameBytes.byteLength)
    bytes.set(nameBytes, off)
    off += nameBytes.byteLength
  }
  if (unitId) { v.setUint16(off, unitId, true); off += 2 }
  return bytes.subarray(0, off)
}

const _owOrigin = { x: 0, y: 0, z: 0 }
const _owFilter = { includedMask: null, includedIds: null, origin: null, observerId: -1, prepared: null, maxRange: 120, maxProj: 10, maxPods: 16 }
const _owMaskScratch = new Uint8Array(128)
const _owEventTypeBytes = []

export function encodeOpenWorldFrame({
  state, seq, baseSeq, activeCount, slices, vacated, distant, events, damagePatch,
  includedMask = null, c2Prepared = null
}) {
  _owEventTypeBytes.length = events.length
  let size = 26
  for (let i = 0; i < slices.length; i++) size += slices[i].byteLength
  size += vacated.length + distant.length
  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    const custom = EVENT_CODE.has(e.type) ? null : encoder.encode(String(e.type))
    _owEventTypeBytes[i] = custom
    size += 3 + (custom ? 1 + custom.byteLength : 0)
    for (let k = 0; k < EVENT_EXTRA_KEYS.length; k++) {
      if (e[EVENT_EXTRA_KEYS[k]] != null) size += 4
    }
  }
  size += damageBytes(damagePatch)
  let c2Filter = null
  if (slices.length) {
    let mask = includedMask
    if (!mask) {
      mask = state.players.length <= _owMaskScratch.length ? _owMaskScratch : new Uint8Array(state.players.length)
      mask.fill(0)
      for (let i = 0; i < slices.length; i++) mask[slices[i][0]] = 1
    }
    const obsId = slices[0][0]
    const obsPlayer = state.players[obsId]
    if (obsPlayer) {
      _owOrigin.x = obsPlayer.x
      _owOrigin.y = obsPlayer.y
      _owOrigin.z = obsPlayer.z
      _owFilter.origin = _owOrigin
    } else {
      _owFilter.origin = null
    }
    _owFilter.observerId = obsId
    _owFilter.includedMask = mask
    _owFilter.includedIds = null
    _owFilter.prepared = c2Prepared
    c2Filter = _owFilter
  }
  const c2 = computeC2Trailer(state.players, events, state.projectiles, state.dragoonPods, c2Filter)
  size += c2.size

  const buf = new ArrayBuffer(size)
  const bytes = new Uint8Array(buf)
  const v = new DataView(buf)
  v.setUint32(0, BINARY_OW_MAGIC, true)
  v.setUint32(4, seq >>> 0, true)
  v.setUint32(8, baseSeq >>> 0, true)
  v.setFloat32(12, state.time, true)
  const flags = (state.pvp ? 1 : 0) | (baseSeq === 0 ? 2 : 0)
  v.setUint8(16, flags)
  v.setUint8(17, state.players.length)
  v.setUint8(18, activeCount)
  v.setUint8(19, slices.length)
  v.setUint8(20, vacated.length)
  v.setUint8(21, distant.length)
  v.setUint16(22, events.length, true)
  v.setUint16(24, pairCount(damagePatch), true)

  let off = 26
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i]
    bytes.set(s, off)
    off += s.byteLength
  }
  for (let i = 0; i < vacated.length; i++) v.setUint8(off++, vacated[i])
  for (let i = 0; i < distant.length; i++) v.setUint8(off++, distant[i])

  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    const code = EVENT_CODE.get(e.type)
    if (code === undefined) {
      v.setUint8(off++, 255)
      const tb = _owEventTypeBytes[i]
      v.setUint8(off++, tb.byteLength)
      bytes.set(tb, off); off += tb.byteLength
    } else {
      v.setUint8(off++, code)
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

  if (damagePatch) off = writeDamage(v,off,damagePatch)
  if (c2.size) off = writeC2Trailer(v, off, c2)
  return bytes.subarray(0, off)
}

function emptySeat(id) {
  return { id, team: 0, unit: 0, hp: 0, name: '', vacant: true, distant: false, x: 0, y: 0, z: 0 }
}

function distantSeat(id, prior) {
  return {
    id,
    team: prior?.team ?? 0,
    role: prior?.role ?? 0,
    unit: prior?.unit ?? 0,
    name: prior?.name ?? '',
    bot: false,
    hp: 0,
    maxHp: prior?.maxHp ?? 420,
    vacant: false,
    distant: true,
    x: prior?.x ?? 0,
    y: prior?.y ?? 0,
    z: prior?.z ?? 0,
    vx: 0, vy: 0, vz: 0, yaw: prior?.yaw ?? 0, pitch: 0,
    kills: prior?.kills ?? 0,
    deaths: prior?.deaths ?? 0,
    assists: prior?.assists ?? 0,
    damage: prior?.damage ?? 0,
    healing: prior?.healing ?? 0
  }
}

export function decodeOpenWorldFrame(data, previousDamage, previousState) {
  const buf = data instanceof ArrayBuffer ? data : data.buffer
  const start = data instanceof ArrayBuffer ? 0 : data.byteOffset
  const bytes = new Uint8Array(buf, start, data.byteLength)
  const v = new DataView(buf, start, data.byteLength)
  if (data.byteLength < 26 || v.getUint32(0, true) !== BINARY_OW_MAGIC) {
    throw RangeError('Invalid open-world binary frame')
  }
  const seq = v.getUint32(4, true)
  const baseSeq = v.getUint32(8, true)
  const time = v.getFloat32(12, true)
  const flags = v.getUint8(16)
  const pvp = !!(flags & 1)
  const fullSync = !!(flags & 2) || baseSeq === 0
  const seatCount = v.getUint8(17)
  const activeCount = v.getUint8(18)
  const updatedCount = v.getUint8(19)
  const vacatedCount = v.getUint8(20)
  const distantCount = v.getUint8(21)
  const eventCount = v.getUint16(22, true)
  const damagePairs = v.getUint16(24, true)

  if (!fullSync && (!previousState || previousState.owSeq !== baseSeq || previousState.players?.length !== seatCount)) {
    return { resync: true, seq, baseSeq }
  }

  const players = fullSync
    ? Array.from({ length: seatCount }, (_, id) => emptySeat(id))
    : previousState.players.slice()

  let off = 26
  for (let i = 0; i < updatedCount; i++) {
    const id = v.getUint8(off++)
    if (id >= seatCount) throw RangeError('Invalid seat id')
    const team = v.getUint8(off++)
    const role = v.getUint8(off++)
    const sf = v.getUint8(off++)
    const target = v.getInt8(off++)
    const weapon = v.getUint8(off++)
    const lo = v.getUint32(off, true); off += 4
    const hi = v.getUint16(off, true); off += 2
    const prior = previousState?.players?.[id]
    const p = {
      id, team, role, unit: 0, name: prior?.name || '', bot: !!(sf & 1),
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
      hp: 0, maxHp: 0, boost: 0, ammo: 0, skill: 0, sp: 0,
      weapon, target, respawn: 0, shield: 0, invuln: 0,
      dashing: !!(sf & 2), kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0,
      guard: (sf >> 2) & 3, stow: !!(sf & 16), autoHealing: !!(sf & 64), vacant: false, distant: false
    }
    for (let k = 0; k < PLAYER_NUM_KEYS.length; k++) {
      const tag = (k < 16 ? (lo >>> (k * 2)) : (hi >>> ((k - 16) * 2))) & 3
      let val = 0
      if (tag === TAG_U16) { val = v.getUint16(off, true); off += 2 }
      else if (tag === TAG_M16) { val = v.getInt16(off, true) / 1000; off += 2 }
      else if (tag === TAG_F32) { val = v.getFloat32(off, true); off += 4 }
      p[PLAYER_NUM_KEYS[k]] = val
    }
    if (sf & 32) {
      const nameLen = v.getUint8(off++)
      p.name = decoder.decode(bytes.subarray(off, off + nameLen))
      off += nameLen
    }
    initDefaultWeaponSlots(p)
    if (sf & 128) { p.unit = v.getUint16(off, true); off += 2 }
    players[id] = p
  }

  for (let i = 0; i < vacatedCount; i++) {
    const id = v.getUint8(off++)
    if (id < seatCount) players[id] = emptySeat(id)
  }
  for (let i = 0; i < distantCount; i++) {
    const id = v.getUint8(off++)
    if (id < seatCount) players[id] = distantSeat(id, previousState?.players?.[id])
  }

  const events = new Array(eventCount)
  for (let i = 0; i < eventCount; i++) {
    const code = v.getUint8(off++)
    let type
    if (code === 255) {
      const len = v.getUint8(off++)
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

  const baseDamage = fullSync ? [] : (previousDamage ?? [])
  return {
    time, remaining: 180, score: [0, 0], owner: -1, capture: 0,
    contested: false, overtime: false, winner: null,
    shared: true, flight: true, pvp,
    owSeq: seq,
    activeCount,
    damageChunks: mergeDamage(baseDamage, changes, true),
    players,
    events,
    ...(c2Data.projectiles.length && { projectiles: c2Data.projectiles }),
    ...(c2Data.dragoonPods.length && { dragoonPods: c2Data.dragoonPods })
  }
}
