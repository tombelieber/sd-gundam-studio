import {decodeBinaryFrame, BINARY_FRAME_MAGIC} from './network-binary.mjs'

export const REPLAY_MAGIC = 0x31524753 // 'SGR1'
export const REPLAY_VERSION = 1
export const REPLAY_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_RE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function normalizeReplayCode(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function isValidReplayCode(raw) {
  return typeof raw === 'string' && CODE_RE.test(raw)
}

export function generateReplayCode(rng = null) {
  const alpha = REPLAY_CODE_ALPHABET
  const out = new Array(6)
  if (typeof rng === 'function') {
    for (let i = 0; i < 6; i++) out[i] = alpha[Math.floor(rng() * alpha.length) % alpha.length]
    return out.join('')
  }
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  for (let i = 0; i < 6; i++) out[i] = alpha[bytes[i] & 31]
  return out.join('')
}

/**
 * Container layout ('SGR1', Little-Endian):
 *   0..3   magic = 0x31524753 ('SGR1')
 *   4      version = 1
 *   5      flags (bit 0 = openWorld/shared, bit 1 = pvp)
 *   6..7   tickHz (uint16)
 *   8..11  frameCount (uint32)
 *   12..15 metaLen (uint32)
 *   16..   UTF-8 JSON meta
 *   ...    repeated [uint32 frameLen][SGF3 frame bytes]
 */
export function encodeReplayContainer({flags = 0, tickHz = 30, meta = {}, frames = []}) {
  if (!Array.isArray(frames)) throw TypeError('frames must be an array')
  const metaBytes = encoder.encode(JSON.stringify(meta))
  let total = 16 + metaBytes.byteLength
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    if (!(f instanceof Uint8Array)) throw TypeError('each frame must be a Uint8Array')
    total += 4 + f.byteLength
  }
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  view.setUint32(0, REPLAY_MAGIC, true)
  view.setUint8(4, REPLAY_VERSION)
  view.setUint8(5, flags & 0xff)
  view.setUint16(6, Math.max(1, Math.min(240, Math.round(tickHz))), true)
  view.setUint32(8, frames.length, true)
  view.setUint32(12, metaBytes.byteLength, true)
  out.set(metaBytes, 16)
  let off = 16 + metaBytes.byteLength
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    view.setUint32(off, f.byteLength, true)
    off += 4
    out.set(f, off)
    off += f.byteLength
  }
  return out
}

export function decodeReplayContainer(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : null
  if (!bytes || bytes.byteLength < 16) throw RangeError('Replay buffer too short')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== REPLAY_MAGIC) throw RangeError('Invalid replay header')
  const version = view.getUint8(4)
  if (version !== REPLAY_VERSION) throw RangeError('Unsupported replay version: ' + version)
  const flags = view.getUint8(5)
  const tickHz = view.getUint16(6, true)
  const frameCount = view.getUint32(8, true)
  const metaLen = view.getUint32(12, true)
  if (16 + metaLen > bytes.byteLength) throw RangeError('Truncated replay metadata')
  const metaText = decoder.decode(bytes.subarray(16, 16 + metaLen))
  const meta = metaText ? JSON.parse(metaText) : {}
  const initialDamage = Array.isArray(meta.initialDamageChunks) ? meta.initialDamageChunks : []
  let damage = initialDamage
  let off = 16 + metaLen
  const frames = []
  const isShared = !!(flags & 1)
  const isPvp = !!(flags & 2)
  for (let i = 0; i < frameCount; i++) {
    if (off + 4 > bytes.byteLength) throw RangeError('Truncated replay frame length')
    const len = view.getUint32(off, true)
    off += 4
    if (len < 32 || off + len > bytes.byteLength) throw RangeError('Truncated replay frame payload')
    const slice = bytes.subarray(off, off + len)
    off += len
    const fv = new DataView(slice.buffer, slice.byteOffset, slice.byteLength)
    if (fv.getUint32(0, true) !== BINARY_FRAME_MAGIC) throw RangeError('Invalid frame magic inside replay')
    const decoded = decodeBinaryFrame(slice, damage)
    if (isShared) decoded.shared = true
    if (isPvp) decoded.pvp = true
    if (Array.isArray(decoded.damageChunks)) damage = decoded.damageChunks
    frames.push(decoded)
  }
  return {version, flags, tickHz, meta, frames}
}

async function pipeStream(bytes, stream) {
  const writer = stream.writable.getWriter()
  const writeDone = writer.write(bytes).then(() => writer.close())
  const reader = stream.readable.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.byteLength
    }
    await writeDone
  } catch (err) {
    reader.releaseLock()
    throw err
  }
  const out = new Uint8Array(total)
  let off = 0
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], off)
    off += chunks[i].byteLength
  }
  return out
}

export async function gzipBytes(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return pipeStream(input, new CompressionStream('gzip'))
}

// Stream header + metadata + each frame directly into gzip so flushing a replay
// never allocates a duplicate contiguous multi-MB copy of the container buffer.
export async function gzipReplayContainer({flags = 0, tickHz = 20, meta = {}, frames = []}) {
  const metaBytes = encoder.encode(JSON.stringify(meta))
  const header = new Uint8Array(16 + metaBytes.byteLength)
  const hv = new DataView(header.buffer)
  hv.setUint32(0, REPLAY_MAGIC, true)
  hv.setUint8(4, REPLAY_VERSION)
  hv.setUint8(5, flags & 0xff)
  hv.setUint16(6, Math.max(1, Math.min(240, Math.round(tickHz))), true)
  hv.setUint32(8, frames.length, true)
  hv.setUint32(12, metaBytes.byteLength, true)
  header.set(metaBytes, 16)

  const stream = new CompressionStream('gzip')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const chunks = []
  let total = 0
  const readDone = (async () => {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.byteLength
    }
  })()

  try {
    await writer.write(header)
    const lenBuf = new Uint8Array(4)
    const lenView = new DataView(lenBuf.buffer)
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i]
      lenView.setUint32(0, f.byteLength, true)
      await writer.write(lenBuf.slice())
      await writer.write(f)
    }
    await writer.close()
    await readDone
  } catch (err) {
    reader.releaseLock()
    throw err
  }

  const out = new Uint8Array(total)
  let off = 0
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], off)
    off += chunks[i].byteLength
  }
  return out
}

export async function gunzipBytes(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return pipeStream(input, new DecompressionStream('gzip'))
}

export async function maybeGunzip(bytes) {
  const input = bytes instanceof Uint8Array
    ? bytes
    : inputOrArray(bytes)
  if (input.byteLength >= 2 && input[0] === 0x1f && input[1] === 0x8b) {
    return gunzipBytes(input)
  }
  return input
}

function inputOrArray(v) {
  if (v instanceof ArrayBuffer) return new Uint8Array(v)
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
  throw TypeError('Expected Uint8Array or ArrayBuffer')
}

export function replayShareUrl(code, opts = {}) {
  const origin = typeof location !== 'undefined' ? location.origin : 'https://sd-gundam-studio.tomtang3.ai'
  const u = new URL('/play', origin)
  u.searchParams.set('replay', code)
  if (opts.clean) u.searchParams.set('clean', '1')
  if (Number.isFinite(opts.t) && opts.t > 0) u.searchParams.set('t', String(Math.round(opts.t)))
  return u.href
}
