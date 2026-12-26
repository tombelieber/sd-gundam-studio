// Hybrid QUIC WebTransport + 1.5s automatic Binary SGF4 WebSocket fallback.
// - Primary: HTTP/3 WebTransport Unreliable Datagrams (zero HoL blocking)
//            + Reliable Bidirectional Stream (ticket auth / JSON roster & control)
// - Fallback: Seamless downgrade to Binary SGF4 WebSocket after 1500ms timeout
//             or when WebTransport is unsupported (in-app browsers, corp UDP blocks).
// - Zero WebRTC DataChannels, zero COOP/COEP headers.

import { initDefaultWeaponSlots } from './network-binary.mjs'

export const QUIC_FALLBACK_TIMEOUT_MS = 1500
export const QUIC_DELTA_MAGIC = 0x51444c31 // 'QDL1' LE
export const QUIC_DELTA_FLAG_KEYFRAME = 1
export const CMD_MAGIC_QUIC_ACKED = 0xb5
export const CMD_FLAG_JS_CANONICAL = 0x80

const QDL1_RING_CAP = 64
const QDL1_RING_MASK = QDL1_RING_CAP - 1
const ROLE_MAX_HP = [450, 550, 400]
const QDL1_EVENT_TYPES = [
  'shot', 'hit', 'prime', 'slash', 'missile', 'burst', 'heal',
  'shield', 'fracture', 'ping', 'spawn', 'dash', 'land', 'kill',
  'clash', 'knockdown', 'podFire'
]

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

/** Parse a 64-char hex SHA-256 certificate hash into WebTransport `serverCertificateHashes`. */
export function parseCertSha256Hex(hex) {
  if (typeof hex !== 'string') return null
  const clean = hex.trim().replace(/^sha256:/i, '').replace(/:/g, '')
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) return null
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return [{ algorithm: 'sha-256', value: out }]
}

/** Read server tick from a `QDL1` unreliable delta datagram (returns 0 if non-QDL1). */
export function readQuicDeltaTick(bytes) {
  if (!bytes || bytes.byteLength < 8) return 0
  const magic = (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0
  if (magic !== QUIC_DELTA_MAGIC) return 0
  return (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0
}

/**
 * Encode a 20-byte `0xb5` unreliable QUIC input datagram with piggybacked
 * `subtickFrac` (`0..=255`) and `lastAckedTick` (`u32 LE`) for zero-HoL delta sync.
 * Supports both raw Rust button objects (`{ weapon, buttons, mx, mz, yaw, pitch }`)
 * and canonical JS 7-tuples (`[seq, mx, mz, yaw, pitch, jsBits, weapon]`).
 */
export function encodeQuicAckedInput(cmd, subtickFrac = 0, lastAckedTick = 0, seq = 0, out = new Uint8Array(20)) {
  if (Array.isArray(cmd)) {
    return encodeQuicAckedPacket(cmd, subtickFrac, lastAckedTick, out)
  }
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
  const v = new DataView(out.buffer, out.byteOffset, 20)
  out[0] = CMD_MAGIC_QUIC_ACKED
  out[1] = (cmd?.weapon ?? 1) & 0xff
  out[2] = clamp(Math.round(subtickFrac), 0, 255) & 0xff
  out[3] = 0
  v.setUint16(4, (cmd?.buttons ?? 0) & 0xffff, true)
  v.setInt16(6, Math.round(clamp(cmd?.mx ?? 0, -1, 1) * 32767), true)
  v.setInt16(8, Math.round(clamp(cmd?.mz ?? 0, -1, 1) * 32767), true)
  v.setInt16(10, Math.round(clamp((cmd?.yaw ?? 0) / Math.PI, -1, 1) * 32767), true)
  v.setInt16(12, Math.round(clamp((cmd?.pitch ?? 0) / (Math.PI * 0.5), -1, 1) * 32767), true)
  v.setUint32(14, lastAckedTick >>> 0, true)
  v.setUint16(18, seq & 0xffff, true)
  return out
}

/**
 * Encode a canonical JS 7-tuple `[seq, mx, mz, yaw, pitch, jsBits, weapon]` into a
 * 20-byte `0xb5` QUIC datagram tagged with `CMD_FLAG_JS_CANONICAL` (`0x80` on byte 3)
 * so `dedicated-server` translates JS bitmasks, arsenal weapon IDs (`1..10`), vertical
 * jump/dive (`alt_mask`), and persistent `mobilityMode` cleanly.
 */
export function encodeQuicAckedPacket(packet, subtickFrac = 0, lastAckedTick = 0, out = new Uint8Array(20)) {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
  const seq = packet[0] >>> 0
  const mx = packet[1] ?? 0
  const mz = packet[2] ?? 0
  const yaw = packet[3] ?? 0
  const pitch = packet[4] ?? 0
  const jsBits = packet[5] >>> 0
  const weapon = packet[6] ?? 2
  const altBits =
    ((jsBits & 4) ? 1 : 0) |
    ((jsBits & 16) ? 2 : 0) |
    ((jsBits & 4096) ? 4 : 0) |
    ((jsBits & 65536) ? 8 : 0) |
    (((jsBits & 8192) ? 1 : 0) << 4)
  const v = new DataView(out.buffer, out.byteOffset, 20)
  out[0] = CMD_MAGIC_QUIC_ACKED
  out[1] = weapon & 0x0f
  out[2] = clamp(Math.round(subtickFrac), 0, 255) & 0xff
  out[3] = CMD_FLAG_JS_CANONICAL | altBits
  v.setUint16(4, jsBits & 0xffff, true)
  v.setInt16(6, Math.round(clamp(mx, -1, 1) * 32767), true)
  v.setInt16(8, Math.round(clamp(mz, -1, 1) * 32767), true)
  v.setInt16(10, Math.round(clamp(yaw / Math.PI, -1, 1) * 32767), true)
  v.setInt16(12, Math.round(clamp(pitch / (Math.PI * 0.5), -1, 1) * 32767), true)
  v.setUint32(14, lastAckedTick >>> 0, true)
  v.setUint16(18, seq & 0xffff, true)
  return out
}

function emptyRawPilot() {
  return {
    x_mm: 0, y_mm: 0, z_mm: 0,
    vx_cms: 0, vy_cms: 0, vz_cms: 0,
    yaw_q: 0, pitch_q: 0,
    hp_q: 0, shield_q: 0,
    boost_q: 0, ammo_q: 0,
    state_bits: 0
  }
}

function copyRawPilot(dst, src) {
  dst.x_mm = src.x_mm
  dst.y_mm = src.y_mm
  dst.z_mm = src.z_mm
  dst.vx_cms = src.vx_cms
  dst.vy_cms = src.vy_cms
  dst.vz_cms = src.vz_cms
  dst.yaw_q = src.yaw_q
  dst.pitch_q = src.pitch_q
  dst.hp_q = src.hp_q
  dst.shield_q = src.shield_q
  dst.boost_q = src.boost_q
  dst.ammo_q = src.ammo_q
  dst.state_bits = src.state_bits
}

function zeroRawPilot(dst) {
  dst.x_mm = 0; dst.y_mm = 0; dst.z_mm = 0
  dst.vx_cms = 0; dst.vy_cms = 0; dst.vz_cms = 0
  dst.yaw_q = 0; dst.pitch_q = 0
  dst.hp_q = 0; dst.shield_q = 0
  dst.boost_q = 0; dst.ammo_q = 0
  dst.state_bits = 0
}

function emptySeatObj(id) {
  return { id, team: 0, hp: 0, name: '', vacant: true, distant: false, x: 0, y: 0, z: 0 }
}

/**
 * Stateful 64-tick ring `QDL1` (`0x51444c31`) decoder matching `crates/sim-core/src/sgf4.rs`.
 * Immune to UDP packet drops and reordering: only commits and advances `lastAckedTick`
 * when `keyframe` is set or `baseTick` exists in the verified client ring.
 */
export function createQuicDeltaDecoder({
  maxSeats = 100,
  pvp = true,
  shared = true,
  flight = true,
  clash = false,
  relay = false,
  seatMeta = null
} = {}) {
  const ring = Array.from({ length: QDL1_RING_CAP }, () =>
    Array.from({ length: maxSeats }, () => emptyRawPilot())
  )
  const ringTicks = new Uint32Array(QDL1_RING_CAP)
  const everSeen = new Uint8Array(maxSeats)
  let latestTick = 0

  function reset() {
    ringTicks.fill(0)
    everSeen.fill(0)
    latestTick = 0
  }

  function decode(data, damageChunks = []) {
    const u8 = toUint8(data)
    if (!u8 || u8.byteLength < 36) return null
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
    if (v.getUint32(0, true) !== QUIC_DELTA_MAGIC) return null
    const tick = v.getUint32(4, true)
    const baseTick = v.getUint32(8, true)
    const time = v.getFloat32(12, true)
    const flags = u8[16]
    const subtickFrac = u8[17]
    const eventCount = u8[19]
    const keyframe = (flags & QUIC_DELTA_FLAG_KEYFRAME) !== 0 || baseTick === 0

    if (latestTick !== 0 && tick <= latestTick && (latestTick - tick) < 0x80000000) {
      return null
    }

    let baseSnap = null
    if (!keyframe) {
      const bslot = baseTick & QDL1_RING_MASK
      if (ringTicks[bslot] !== baseTick) {
        return { unanchored: true, tick, baseTick }
      }
      baseSnap = ring[bslot]
    }

    const dstSlot = tick & QDL1_RING_MASK
    const dstSnap = ring[dstSlot]
    if (keyframe) {
      for (let s = 0; s < maxSeats; s++) zeroRawPilot(dstSnap[s])
    } else {
      for (let s = 0; s < maxSeats; s++) copyRawPilot(dstSnap[s], baseSnap[s])
    }

    let off = 36
    for (let seat = 0; seat < 100; seat++) {
      const bit = (u8[20 + (seat >> 3)] >>> (seat & 7)) & 1
      if (bit === 0) continue
      if (off + 2 > u8.byteLength) return null
      const fmask = v.getUint16(off, true); off += 2
      const s = seat < maxSeats ? dstSnap[seat] : emptyRawPilot()
      if (fmask & (1 << 0)) { if (off + 4 > u8.byteLength) return null; s.x_mm = (s.x_mm ^ v.getInt32(off, true)) | 0; off += 4 }
      if (fmask & (1 << 1)) { if (off + 4 > u8.byteLength) return null; s.y_mm = (s.y_mm ^ v.getInt32(off, true)) | 0; off += 4 }
      if (fmask & (1 << 2)) { if (off + 4 > u8.byteLength) return null; s.z_mm = (s.z_mm ^ v.getInt32(off, true)) | 0; off += 4 }
      if (fmask & (1 << 3)) { if (off + 2 > u8.byteLength) return null; s.vx_cms = (s.vx_cms ^ v.getInt16(off, true)) << 16 >> 16; off += 2 }
      if (fmask & (1 << 4)) { if (off + 2 > u8.byteLength) return null; s.vy_cms = (s.vy_cms ^ v.getInt16(off, true)) << 16 >> 16; off += 2 }
      if (fmask & (1 << 5)) { if (off + 2 > u8.byteLength) return null; s.vz_cms = (s.vz_cms ^ v.getInt16(off, true)) << 16 >> 16; off += 2 }
      if (fmask & (1 << 6)) { if (off + 2 > u8.byteLength) return null; s.yaw_q = (s.yaw_q ^ v.getInt16(off, true)) << 16 >> 16; off += 2 }
      if (fmask & (1 << 7)) { if (off + 2 > u8.byteLength) return null; s.pitch_q = (s.pitch_q ^ v.getInt16(off, true)) << 16 >> 16; off += 2 }
      if (fmask & (1 << 8)) { if (off + 2 > u8.byteLength) return null; s.hp_q = (s.hp_q ^ v.getUint16(off, true)) & 0xffff; off += 2 }
      if (fmask & (1 << 9)) { if (off + 2 > u8.byteLength) return null; s.shield_q = (s.shield_q ^ v.getUint16(off, true)) & 0xffff; off += 2 }
      if (fmask & (1 << 10)) { if (off + 1 > u8.byteLength) return null; s.boost_q = (s.boost_q ^ u8[off]) & 0xff; off += 1 }
      if (fmask & (1 << 11)) { if (off + 1 > u8.byteLength) return null; s.ammo_q = (s.ammo_q ^ u8[off]) & 0xff; off += 1 }
      if (fmask & (1 << 12)) { if (off + 2 > u8.byteLength) return null; s.state_bits = (s.state_bits ^ v.getUint16(off, true)) & 0xffff; off += 2 }
    }

    const events = []
    for (let e = 0; e < eventCount; e++) {
      if (off + 18 > u8.byteLength) break
      const kind = u8[off]
      const eflags = u8[off + 1]
      const eid = u8[off + 2]
      const target = v.getInt8(off + 3)
      const weapon = u8[off + 4]
      const comboOrHand = u8[off + 5]
      const x = v.getFloat32(off + 6, true)
      const y = v.getFloat32(off + 10, true)
      const z = v.getFloat32(off + 14, true)
      off += 18
      let amount
      if (eflags & 1) {
        if (off + 4 > u8.byteLength) break
        amount = v.getInt32(off, true)
        off += 4
      }
      const type = QDL1_EVENT_TYPES[kind]
      if (!type) continue
      const scoped = Boolean(eflags & 2)
      const ev = { type, id: eid, target, x, y, z }
      if (weapon > 0) ev.weapon = weapon
      if (scoped) {
        ev.hand = comboOrHand || 3
        ev.scoped = true
      } else if (comboOrHand > 0 && type === 'slash') {
        ev.combo = comboOrHand
      }
      if (eflags & 4) ev.crit = true
      if (eflags & 8) ev.blocked = 1
      if (amount !== undefined) ev.amount = amount
      events.push(ev)
    }

    ringTicks[dstSlot] = tick
    latestTick = tick

    let activeCount = 0
    const players = new Array(maxSeats)
    for (let id = 0; id < maxSeats; id++) {
      const s = dstSnap[id]
      const occupied = (s.state_bits & (1 << 9)) !== 0
      const meta = typeof seatMeta === 'function' ? seatMeta(id) : null
      if (!occupied) {
        if (meta?.present || everSeen[id]) {
          if (meta?.present === false) {
            everSeen[id] = 0
            players[id] = emptySeatObj(id)
          } else {
            players[id] = {
              id,
              team: meta?.team ?? id,
              role: meta?.role ?? 0,
              unit: meta?.unit ?? 0,
              hp: 0,
              name: meta?.name || `Pilot ${id + 1}`,
              bot: Boolean(meta?.bot),
              vacant: false,
              distant: true,
              x: 0, y: 0, z: 0,
              kills: meta?.kills ?? 0,
              deaths: meta?.deaths ?? 0,
              assists: meta?.assists ?? 0,
              damage: meta?.damage ?? 0
            }
          }
        } else {
          players[id] = emptySeatObj(id)
        }
        continue
      }
      everSeen[id] = 1
      activeCount++
      const role = meta?.role ?? 0
      const maxHp = ROLE_MAX_HP[role] || 450
      const weapon = (s.state_bits & 0x0f) || 2
      const guard = (s.state_bits >>> 4) & 3
      const dashing = Boolean((s.state_bits >>> 6) & 1)
      const scoping = Boolean((s.state_bits >>> 7) & 1)
      const mobilityMode = (s.state_bits >>> 8) & 1
      const partBreakMask = (s.state_bits >>> 10) & 0x1f
      const p = {
        id,
        team: meta?.team ?? (pvp || shared ? id : (id & 1)),
        role,
        unit: meta?.unit ?? 0,
        name: meta?.name || `Pilot ${id + 1}`,
        bot: Boolean(meta?.bot),
        x: s.x_mm * 0.001,
        y: s.y_mm * 0.001,
        z: s.z_mm * 0.001,
        vx: s.vx_cms * 0.01,
        vy: s.vy_cms * 0.01,
        vz: s.vz_cms * 0.01,
        yaw: s.yaw_q * (Math.PI / 32767),
        pitch: s.pitch_q * ((Math.PI * 0.5) / 32767),
        hp: s.hp_q,
        maxHp,
        boost: s.boost_q,
        ammo: s.ammo_q,
        skill: 0,
        sp: 0,
        weapon,
        target: -1,
        respawn: 0,
        shield: s.shield_q,
        invuln: 0,
        dashing,
        scoping,
        mobilityMode,
        partBreakMask,
        kills: meta?.kills ?? 0,
        deaths: meta?.deaths ?? 0,
        assists: meta?.assists ?? 0,
        damage: meta?.damage ?? 0,
        healing: 0,
        guard,
        stow: false,
        autoHealing: false,
        vacant: false,
        distant: false
      }
      initDefaultWeaponSlots(p)
      if (Array.isArray(p.weaponAmmo) && weapon >= 1 && weapon < p.weaponAmmo.length) {
        p.weaponAmmo[weapon] = s.ammo_q
      }
      players[id] = p
    }

    return {
      tick,
      baseTick,
      subtickFrac,
      time,
      remaining: 180,
      score: [0, 0],
      owner: -1,
      capture: 0,
      contested: false,
      overtime: false,
      winner: null,
      ...(shared && { shared: true, flight: Boolean(flight), pvp: Boolean(pvp) }),
      ...(relay && { relay: true, flight: false }),
      ...(clash && { clash: true, flight: false }),
      activeCount,
      damageChunks,
      players,
      events
    }
  }

  return { decode, reset, getLatestTick: () => latestTick }
}

function closeQuietly(target) {
  try {
    target?.close?.()
  } catch {
    // Ignore close errors on aborted transports.
  }
}

function toUint8(data) {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return null
}

export async function openWebTransport({
  quicUrl,
  ticket = null,
  serverCertificateHashes = null,
  timeoutMs = QUIC_FALLBACK_TIMEOUT_MS,
  WebTransportImpl = globalThis.WebTransport,
  onBinary,
  onText,
  onClose
}) {
  if (!quicUrl || typeof WebTransportImpl !== 'function') {
    throw new Error('WebTransport unavailable')
  }
  const wtOpts = Array.isArray(serverCertificateHashes) && serverCertificateHashes.length
    ? { serverCertificateHashes }
    : undefined
  const wt = wtOpts ? new WebTransportImpl(quicUrl, wtOpts) : new WebTransportImpl(quicUrl)
  let timer = null
  try {
    await Promise.race([
      wt.ready,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('QUIC UDP timeout')), timeoutMs)
      })
    ])
  } catch (err) {
    clearTimeout(timer)
    closeQuietly(wt)
    throw err
  }
  clearTimeout(timer)

  let closed = false
  let ctrlStream = null
  let ctrlWriter = null
  let ctrlReader = null
  const ensureCtrlStream = async () => {
    if (!ctrlWriter) {
      ctrlStream = await wt.createBidirectionalStream()
      ctrlWriter = ctrlStream.writable.getWriter()
      if (onText && ctrlStream.readable && typeof ctrlStream.readable.getReader === 'function') {
        ctrlReader = ctrlStream.readable.getReader()
        ;(async () => {
          let pending = ''
          try {
            while (!closed) {
              const { value, done } = await ctrlReader.read()
              if (done) break
              if (!value) continue
              const chunk = toUint8(value)
              if (!chunk) continue
              pending += textDecoder.decode(chunk, { stream: true })
              let nl = pending.indexOf('\n')
              while (nl !== -1) {
                const line = pending.slice(0, nl).trim()
                pending = pending.slice(nl + 1)
                if (line) onText(line)
                nl = pending.indexOf('\n')
              }
            }
            const tail = pending.trim()
            if (tail) onText(tail)
          } catch {
            // Stream closed.
          }
        })()
      }
    }
  }

  if (ticket || onText) {
    await ensureCtrlStream()
    if (ticket) {
      const tok = toUint8(ticket)
      if (tok) await ctrlWriter.write(tok)
    }
  }

  const dgWritable = typeof wt.datagrams?.createWritable === 'function'
    ? wt.datagrams.createWritable()
    : wt.datagrams?.writable
  if (!dgWritable || typeof dgWritable.getWriter !== 'function') {
    closeQuietly(wt)
    throw new Error('WebTransport datagrams writable unavailable')
  }
  const dgWriter = dgWritable.getWriter()
  const dgReader = wt.datagrams.readable.getReader()
  let lastAckedTick = 0
  const _inputBuf = new Uint8Array(20)

  const close = () => {
    if (closed) return
    closed = true
    try { dgReader.cancel().catch(() => {}) } catch {}
    try { ctrlReader?.cancel?.().catch?.(() => {}) } catch {}
    try { dgWriter.releaseLock?.() } catch {}
    try { ctrlWriter?.releaseLock?.() } catch {}
    closeQuietly(wt)
  }

  ;(async () => {
    try {
      while (!closed) {
        const { value, done } = await dgReader.read()
        if (done) break
        if (value) {
          const u8 = toUint8(value)
          const t = readQuicDeltaTick(u8)
          if (!onBinary && (t > lastAckedTick || (lastAckedTick - t) > 0x80000000)) {
            lastAckedTick = t
          }
          onBinary?.(u8)
          if (t > 0 && lastAckedTick === 0) {
            lastAckedTick = t
          }
        }
      }
    } catch {
      // Closed by peer or abort.
    } finally {
      if (!closed) {
        closed = true
        onClose?.('quic-closed')
      }
    }
  })()

  return {
    mode: 'quic',
    fallbackReason: null,
    getLastAckedTick: () => lastAckedTick,
    setLastAckedTick(tick) {
      const t = tick >>> 0
      if (t > 0) lastAckedTick = t
    },
    sendAckedInput(cmd, subtickFrac = 0, seq = 0) {
      if (closed) return false
      encodeQuicAckedInput(cmd, subtickFrac, lastAckedTick, seq, _inputBuf)
      dgWriter.write(_inputBuf).catch(() => {})
      return true
    },
    sendAckedPacket(packet, subtickFrac = 0) {
      if (closed) return false
      encodeQuicAckedPacket(packet, subtickFrac, lastAckedTick, _inputBuf)
      dgWriter.write(_inputBuf).catch(() => {})
      return true
    },
    sendBinary(bytes) {
      if (closed) return false
      const payload = toUint8(bytes)
      if (!payload) return false
      dgWriter.write(payload).catch(() => {})
      return true
    },
    async sendControl(bytes) {
      if (closed) return false
      await ensureCtrlStream()
      const payload = toUint8(bytes)
      if (!payload) return false
      await ctrlWriter.write(payload)
      return true
    },
    sendText(text) {
      if (closed || typeof text !== 'string') return false
      const line = text.endsWith('\n') ? text : text + '\n'
      const bytes = textEncoder.encode(line)
      ensureCtrlStream()
        .then(() => { if (!closed) return ctrlWriter.write(bytes) })
        .catch(() => {})
      return true
    },
    close
  }
}

function openWebSocket({
  wsUrl,
  ticket = null,
  fallbackReason = null,
  WebSocketImpl = globalThis.WebSocket,
  onBinary,
  onText,
  onClose
}) {
  if (!wsUrl || typeof WebSocketImpl !== 'function') {
    return Promise.reject(new Error('WebSocket unavailable'))
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocketImpl(wsUrl)
    ws.binaryType = 'arraybuffer'
    let settled = false
    let closed = false

    const handleOpen = () => {
      if (settled) return
      settled = true
      if (ticket) {
        const tok = toUint8(ticket)
        if (tok) ws.send(tok)
      }
      resolve({
        mode: 'ws',
        fallbackReason,
        getLastAckedTick: () => 0,
        setLastAckedTick() {},
        sendBinary(bytes) {
          if (closed || ws.readyState !== 1) return false
          const payload = toUint8(bytes)
          if (!payload) return false
          ws.send(payload)
          return true
        },
        async sendControl(bytes) {
          if (closed || ws.readyState !== 1) return false
          const payload = toUint8(bytes)
          if (!payload) return false
          ws.send(payload)
          return true
        },
        sendText(text) {
          if (closed || ws.readyState !== 1 || typeof text !== 'string') return false
          ws.send(text)
          return true
        },
        close() {
          if (closed) return
          closed = true
          closeQuietly(ws)
        }
      })
    }

    const handleMessage = ev => {
      if (typeof ev?.data === 'string') {
        onText?.(ev.data)
        return
      }
      const bytes = toUint8(ev?.data)
      if (bytes) onBinary?.(bytes)
    }

    const handleError = err => {
      if (!settled) {
        settled = true
        closeQuietly(ws)
        reject(err instanceof Error ? err : new Error('WebSocket connect failed'))
      }
    }

    const handleClose = ev => {
      if (!settled) {
        settled = true
        reject(new Error('WebSocket closed before open'))
        return
      }
      if (!closed) {
        closed = true
        onClose?.(ev?.reason || 'ws-closed')
      }
    }

    if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('open', handleOpen)
      ws.addEventListener('message', handleMessage)
      ws.addEventListener('error', handleError)
      ws.addEventListener('close', handleClose)
    } else {
      ws.onopen = handleOpen
      ws.onmessage = handleMessage
      ws.onerror = handleError
      ws.onclose = handleClose
    }
  })
}

export async function connectHybridTransport({
  quicUrl = null,
  wsUrl,
  ticket = null,
  serverCertificateHashes = null,
  timeoutMs = QUIC_FALLBACK_TIMEOUT_MS,
  WebTransportImpl = globalThis.WebTransport,
  WebSocketImpl = globalThis.WebSocket,
  onBinary,
  onText,
  onClose,
  onFallback
} = {}) {
  let fallbackReason = null
  if (quicUrl && typeof WebTransportImpl === 'function') {
    try {
      return await openWebTransport({
        quicUrl,
        ticket,
        serverCertificateHashes,
        timeoutMs,
        WebTransportImpl,
        onBinary,
        onText,
        onClose
      })
    } catch (err) {
      fallbackReason = err?.message || 'quic-failed'
      onFallback?.(fallbackReason)
    }
  } else if (quicUrl) {
    fallbackReason = 'webtransport-unsupported'
    onFallback?.(fallbackReason)
  }

  return openWebSocket({
    wsUrl,
    ticket,
    fallbackReason,
    WebSocketImpl,
    onBinary,
    onText,
    onClose
  })
}
