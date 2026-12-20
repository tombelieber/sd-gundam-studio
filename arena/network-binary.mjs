import { damageBytes, damagePairs as pairCount, mergeDamage, readDamage, writeDamage } from './network-damage.mjs'
import { clashBounds } from './clash-site.mjs'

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
    ((cmd.guard & 3) << 6) | (!!cmd.stow << 8)
  )
  const weapon = isArr ? cmd[6] : cmd.weapon
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > 0xffffffff ||
      !Number.isFinite(mx) || !Number.isFinite(mz) ||
      !Number.isFinite(yaw) || !Number.isFinite(pitch) ||
      !Number.isInteger(bits) || bits < 0 || bits > 511 ||
      !Number.isInteger(weapon) || weapon < 1 || weapon > 10) {
    throw new RangeError('Invalid command packet')
  }
  const buf = target instanceof ArrayBuffer ? target : target.buffer
  const offset = target instanceof ArrayBuffer ? 0 : target.byteOffset
  const view = new DataView(buf, offset, BINARY_CMD_BYTES)
  view.setUint8(0, BINARY_CMD_MAGIC)
  view.setUint8(1, weapon)
  view.setUint16(2, bits, true)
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
    ((cmd.guard & 3) << 6) | (!!cmd.stow << 8)
  )
  const weapon = isArr ? cmd[6] : cmd.weapon
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > 0xffffffff ||
      !Number.isFinite(mx) || !Number.isFinite(mz) ||
      !Number.isFinite(yaw) || !Number.isFinite(pitch) ||
      !Number.isInteger(bits) || bits < 0 || bits > 511 ||
      !Number.isInteger(weapon) || weapon < 1 || weapon > 10) {
    throw new RangeError('Invalid command packet')
  }
  const qSub = Number.isFinite(subTickMs) ? Math.round(clamp(subTickMs, 0, MAX_SUBTICK_MS) * 100) : 0
  const qRtt = Number.isFinite(rttMs) && rttMs >= 0 ? Math.min(9999, Math.round(rttMs)) : RTT_UNSET
  const buf = target instanceof ArrayBuffer ? target : target.buffer
  const offset = target instanceof ArrayBuffer ? 0 : target.byteOffset
  const view = new DataView(buf, offset, BINARY_CMD_EX_BYTES)
  view.setUint8(0, BINARY_CMD_EX_MAGIC)
  view.setUint8(1, weapon)
  view.setUint16(2, bits, true)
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
  const weapon = view.getUint8(1)
  const bits = view.getUint16(2, true)
  const seq = view.getUint32(4, true)
  if (seq < 1 || bits > 511 || weapon < 1 || weapon > 10) return null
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
    stow: !!(bits & 256)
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
    size += 13 + nameBytesList[i].byteLength // id,team,role,sf,target,weapon(6) + tagsLo(4) + tagsHi(2) + nameLen(1)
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
    v.setUint8(off, p.id); off++
    v.setUint8(off, p.team); off++
    v.setUint8(off, p.role); off++
    v.setUint8(off, (+!!p.bot) | (!!p.dashing << 1) | ((p.guard & 3) << 2) | (!!p.stow << 4) | (!!p.autoHealing << 5)); off++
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
      id, team, role, name: '', bot: !!(sf & 1),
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
    players[i] = p
  }

  const events = new Array(eventCount)
  for (let i = 0; i < eventCount; i++) {
    const code = v.getUint8(off); off++
    let type
    if (code === 255) {
      const len = v.getUint8(off); off++
      type = decoder.decode(bytes.subarray(off, off + len)); off += len
    } else type = EVENT_TYPES[code]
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

  const changes = readDamage(v,off,damagePairs)

  return {
    time, remaining, score, owner, capture, contested, overtime, winner,
    ...(modeBits === 3 && {shared: true, flight: true, pvp: !!(flags & 16)}),
    ...(modeBits === 1 && { relay: true, flight: false }),
    ...(modeBits === 2 && { clash: true, flight: false, airspace: clashBounds }),
    damageChunks: mergeDamage(previousDamage, changes, modeBits === 3),
    players,
    events
  }
}
