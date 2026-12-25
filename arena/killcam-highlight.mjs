// Rolling 8s (480-tick @ 60Hz) zero-alloc SGF4 Kill-Cam highlight ring,
// Auto Best-Play Scorer, <= 12 KB deflate-base64url `?kc=` Share URL codec,
// CopyableLinkRow UI helper, and pure-JS ISO-BMFF H.264 WebCodecs 60fps .mp4 exporter.

export const KILLCAM_TICKS = 480 // 8s @ 60Hz
export const KILLCAM_HZ = 60
export const KILLCAM_MAX_SHARE_CHARS = 12 * 1024
export const KILLCAM_RAW_MAGIC = 0x53474634 // 'SGF4' LE
export const KILLCAM_SUBTYPE = 0x4b43 // 'KC'
export const KILLCAM_KEYFRAME_STRIDE = 16
export const KILLCAM_PILOT_STRIDE_I16 = 8 // x,y,z,yaw,pitch,hp,unit/team/flags,state
export const KILLCAM_DEFAULT_MAX_BYTES = 16 * 1024

export const HIGHLIGHT_WEIGHTS = Object.freeze({
  just_guard: 35,
  parry: 35,
  part_break: 50,
  kill: 60,
  multi_kill: 40,
  tower_crush: 95,
  burst: 30,
  clash: 30,
  knockdown: 18
})

/**
 * Compute Auto Best-Play score for a combat event.
 */
export function scoreKillCamEvent(ev, recentKillCount = 0) {
  if (!ev) return 0
  const type = ev.type || ev.kind || ''
  let score = HIGHLIGHT_WEIGHTS[type] || 0
  if (type === 'kill') {
    if (recentKillCount >= 1) score += HIGHLIGHT_WEIGHTS.multi_kill * Math.min(3, recentKillCount)
    if (ev.cause === 'collapse' || ev.crush || ev.towerCrush) score += HIGHLIGHT_WEIGHTS.tower_crush
  } else if (type === 'hit' && ev.partBroken) {
    score += HIGHLIGHT_WEIGHTS.part_break
  } else if (type === 'shield' && (ev.justGuard || ev.parry)) {
    score += HIGHLIGHT_WEIGHTS.just_guard
  } else if (type === 'fracture' && ev.towerCollapse) {
    score += 45
  }
  return score
}

/**
 * Zero-allocation 480-tick circular SGF4 Kill-Cam highlight ring.
 * Stores up to `maxPilots` quantized pilot snapshots per tick inside pre-allocated
 * TypedArrays (strictly < 16 KB raw for default focal clip config).
 */
export function createKillCamRing({ maxTicks = KILLCAM_TICKS, maxPilots = 1, keyStride = 2 } = {}) {
  // Sample stored frames at `keyStride` (default every 2nd tick -> 240 frames @ 30Hz effective)
  // while tracking all 480 60Hz ticks, keeping raw ring <= 16 KB even with full metadata.
  const stride = Math.max(1, keyStride | 0)
  const cap = Math.max(16, Math.floor(maxTicks / stride))
  const pilotsPerFrame = Math.max(1, Math.min(4, maxPilots | 0))
  const i16Stride = pilotsPerFrame * KILLCAM_PILOT_STRIDE_I16
  const data = new Int16Array(cap * i16Stride)
  const ticks = new Uint32Array(cap)
  const flags = new Uint8Array(cap) // bit0 = hasEvent, bit1 = highlightPeak
  const scores = new Uint16Array(cap)
  const eventTypes = new Uint8Array(cap) // compact event enum

  let head = 0
  let count = 0
  let bestScore = 0
  let bestTick = 0
  let bestLabel = 'kill'
  let lastKillTick = -1000
  let killStreak = 0
  let capturedFrames = 0

  const quantPos = v => Math.max(-32767, Math.min(32767, Math.round((Number(v) || 0) * 16)))
  const quantAng = a => Math.max(-32767, Math.min(32767, Math.round((Number(a) || 0) * 4096)))

  function encodeEventCode(type) {
    switch (type) {
      case 'kill': return 1
      case 'part_break': return 2
      case 'just_guard':
      case 'parry': return 3
      case 'tower_crush': return 4
      case 'burst': return 5
      case 'clash': return 6
      default: return 0
    }
  }

  function recordTick(tick, players, events = null, focusId = 0) {
    let evScore = 0
    let evCode = 0
    let evLabel = ''
    if (events && events.length) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i]
        if (!ev) continue
        if (ev.type === 'kill') {
          if (tick - lastKillTick <= 180) killStreak++
          else killStreak = 0
          lastKillTick = tick
        }
        const s = scoreKillCamEvent(ev, ev.type === 'kill' ? killStreak : 0)
        if (s > evScore) {
          evScore = s
          evCode = encodeEventCode(ev.type || (ev.justGuard ? 'just_guard' : ev.partBroken ? 'part_break' : ''))
          evLabel = ev.towerCrush || ev.cause === 'collapse' ? 'tower_crush' : (ev.type || 'highlight')
        }
      }
    }
    if (evScore > bestScore) {
      bestScore = evScore
      bestTick = tick >>> 0
      bestLabel = evLabel || 'highlight'
    }

    // Always capture highlight ticks; otherwise respect stride for compact < 16 KB raw footprint.
    if (evScore === 0 && (tick % stride) !== 0) return

    const slot = head
    ticks[slot] = tick >>> 0
    flags[slot] = evScore > 0 ? (evScore >= 50 ? 3 : 1) : 0
    scores[slot] = Math.min(65535, evScore)
    eventTypes[slot] = evCode

    const base = slot * i16Stride
    const pList = Array.isArray(players) ? players : null
    for (let k = 0; k < pilotsPerFrame; k++) {
      const off = base + k * KILLCAM_PILOT_STRIDE_I16
      let p = null
      if (pList && pList.length) {
        if (k === 0) {
          p = pList[focusId] && !pList[focusId].vacant ? pList[focusId] : pList[0]
        } else {
          const idx = (focusId + k) % pList.length
          p = pList[idx] && !pList[idx].vacant ? pList[idx] : null
        }
      }
      if (!p) {
        data[off] = 0; data[off + 1] = 0; data[off + 2] = 0
        data[off + 3] = 0; data[off + 4] = 0; data[off + 5] = 0
        data[off + 6] = 0; data[off + 7] = 0
        continue
      }
      data[off] = quantPos(p.x)
      data[off + 1] = quantPos(p.y)
      data[off + 2] = quantPos(p.z)
      data[off + 3] = quantAng(p.yaw)
      data[off + 4] = quantAng(p.pitch)
      data[off + 5] = Math.max(0, Math.min(32767, Math.round(Number(p.hp) || 0)))
      const meta = ((p.id & 0x3f) << 8) | ((p.team & 3) << 6) | ((p.unit & 0x0f) << 2) | (p.guard & 3)
      data[off + 6] = meta > 32767 ? meta - 65536 : meta
      data[off + 7] = ((p.weapon & 0x0f) << 4) | ((p.dashing ? 1 : 0) << 1) | (p.respawn ? 1 : 0)
    }

    head = (head + 1) % cap
    if (count < cap) count++
    capturedFrames++
  }

  /**
   * Export circular buffer into a compact binary SGF4 Kill-Cam clip (< 16 KB raw).
   * Header (16 B LE):
   *   0..3   magic = 'SGF4' (0x53474634)
   *   4..5   subtype = 'KC' (0x4b43)
   *   6      pilotsPerFrame (u8)
   *   7      stride (u8)
   *   8..9   frameCount (u16)
   *   10..11 bestScore (u16)
   *   12..15 firstTick (u32)
   * Per-frame body:
   *   4 B keyframe-relative tick (u16) + flags (u8) + evCode (u8)
   *   + pilotsPerFrame * 16 B (i16 quantized pose/state; delta-friendly for deflate)
   */
  function exportBytes() {
    const n = count
    const frameBytes = 4 + pilotsPerFrame * KILLCAM_PILOT_STRIDE_I16 * 2
    const total = 16 + n * frameBytes
    const out = new Uint8Array(total)
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength)
    const startIdx = (head - n + cap) % cap
    const firstTick = n > 0 ? ticks[startIdx] : 0

    dv.setUint32(0, KILLCAM_RAW_MAGIC, true)
    dv.setUint16(4, KILLCAM_SUBTYPE, true)
    dv.setUint8(6, pilotsPerFrame)
    dv.setUint8(7, stride)
    dv.setUint16(8, n, true)
    dv.setUint16(10, Math.min(65535, bestScore), true)
    dv.setUint32(12, firstTick, true)

    let off = 16
    for (let i = 0; i < n; i++) {
      const slot = (startIdx + i) % cap
      const relTick = Math.min(65535, (ticks[slot] - firstTick) >>> 0)
      dv.setUint16(off, relTick, true)
      dv.setUint8(off + 2, flags[slot])
      dv.setUint8(off + 3, eventTypes[slot])
      off += 4
      const base = slot * i16Stride
      for (let j = 0; j < i16Stride; j++) {
        dv.setInt16(off, data[base + j], true)
        off += 2
      }
    }
    return out
  }

  function reset() {
    head = 0
    count = 0
    bestScore = 0
    bestTick = 0
    bestLabel = 'kill'
    lastKillTick = -1000
    killStreak = 0
    capturedFrames = 0
    data.fill(0)
    ticks.fill(0)
    flags.fill(0)
    scores.fill(0)
    eventTypes.fill(0)
  }

  return {
    capacity: cap,
    maxTicks,
    recordTick,
    exportBytes,
    reset,
    rawByteBudget: 16 + cap * (4 + pilotsPerFrame * KILLCAM_PILOT_STRIDE_I16 * 2),
    get frameCount() { return count },
    get capturedFrames() { return capturedFrames },
    get bestHighlight() { return { score: bestScore, tick: bestTick, label: bestLabel } },
    get byteLength() { return 16 + count * (4 + pilotsPerFrame * KILLCAM_PILOT_STRIDE_I16 * 2) }
  }
}

function bytesToBase64Url(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (padded.length % 4)) % 4
  const b64 = padded + '='.repeat(padLen)
  if (typeof atob === 'function') {
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

async function compressDeflateRaw(bytes) {
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw')
    const writer = cs.writable.getWriter()
    writer.write(bytes)
    writer.close()
    const buf = await new Response(cs.readable).arrayBuffer()
    return { data: new Uint8Array(buf), compressed: true }
  }
  return { data: bytes, compressed: false }
}

async function decompressDeflateRaw(bytes) {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw')
    const writer = ds.writable.getWriter()
    writer.write(bytes)
    writer.close()
    const buf = await new Response(ds.readable).arrayBuffer()
    return new Uint8Array(buf)
  }
  return bytes
}

/**
 * Encode SGF4 Kill-Cam bytes into a `?kc=<payload>` URL (deflate-base64url).
 * Flags `needsFallback: true` if compressed payload exceeds 12 KB so callers can
 * upload to `/api/replays` instead.
 */
export async function encodeKillCamUrl(rawBytes, baseOrigin = 'https://sd-gundam-studio.tomtang3.ai') {
  const src = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes)
  const { data, compressed } = await compressDeflateRaw(src)
  const prefix = compressed ? 'z' : 'r'
  const payload = prefix + bytesToBase64Url(data)
  const needsFallback = payload.length > KILLCAM_MAX_SHARE_CHARS
  const base = String(baseOrigin || 'https://sd-gundam-studio.tomtang3.ai').replace(/\/+$/, '')
  const url = `${base}/play?kc=${payload}`
  return { url, payload, byteLength: data.length, chars: payload.length, compressed, needsFallback }
}

/**
 * Decode `?kc=<payload>` string back into a ReplayPlayer-compatible container
 * (`{ tickHz, flags, meta, frames }`) for instant 3D free-orbit playback.
 */
export async function decodeKillCamPayload(encoded) {
  if (typeof encoded !== 'string' || encoded.length < 16) {
    throw RangeError('Invalid Kill-Cam payload')
  }
  const mode = encoded[0]
  const raw = base64UrlToBytes(mode === 'z' || mode === 'r' ? encoded.slice(1) : encoded)
  const bytes = mode === 'z' ? await decompressDeflateRaw(raw) : raw
  if (bytes.byteLength < 16) throw RangeError('Kill-Cam buffer too short')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (dv.getUint32(0, true) !== KILLCAM_RAW_MAGIC || dv.getUint16(4, true) !== KILLCAM_SUBTYPE) {
    throw TypeError('Invalid SGF4 Kill-Cam header')
  }
  const pilotsPerFrame = dv.getUint8(6)
  const stride = Math.max(1, dv.getUint8(7))
  const frameCount = dv.getUint16(8, true)
  const bestScore = dv.getUint16(10, true)
  const firstTick = dv.getUint32(12, true)
  const frameBytes = 4 + pilotsPerFrame * KILLCAM_PILOT_STRIDE_I16 * 2
  if (16 + frameCount * frameBytes > bytes.byteLength) {
    throw RangeError('Truncated Kill-Cam frames')
  }

  const frames = []
  const highlights = []
  let off = 16
  const EV_MAP = ['', 'kill', 'part_break', 'just_guard', 'tower_crush', 'burst', 'clash']
  for (let i = 0; i < frameCount; i++) {
    const relTick = dv.getUint16(off, true)
    const fl = dv.getUint8(off + 2)
    const evCode = dv.getUint8(off + 3)
    off += 4
    const t = relTick / KILLCAM_HZ
    const players = []
    for (let k = 0; k < pilotsPerFrame; k++) {
      const x = dv.getInt16(off, true) / 16
      const y = dv.getInt16(off + 2, true) / 16
      const z = dv.getInt16(off + 4, true) / 16
      const yaw = dv.getInt16(off + 6, true) / 4096
      const pitch = dv.getInt16(off + 8, true) / 4096
      const hp = dv.getInt16(off + 10, true)
      const metaRaw = dv.getInt16(off + 12, true) & 0xffff
      const stRaw = dv.getInt16(off + 14, true) & 0xffff
      off += 16
      players.push({
        id: (metaRaw >> 8) & 0x3f,
        team: (metaRaw >> 6) & 3,
        unit: (metaRaw >> 2) & 0x0f,
        guard: metaRaw & 3,
        weapon: (stRaw >> 4) & 0x0f,
        dashing: Boolean(stRaw & 2),
        respawn: (stRaw & 1) ? 1 : 0,
        role: 0,
        name: `P${(metaRaw >> 8) & 0x3f}`,
        x, y, z, vx: 0, vy: 0, vz: 0,
        yaw, pitch, hp, maxHp: Math.max(450, hp), boost: 100, ammo: 10
      })
    }
    const events = []
    if ((fl & 1) && evCode > 0 && EV_MAP[evCode]) {
      events.push({ type: EV_MAP[evCode], id: players[0]?.id ?? 0 })
      highlights.push({ t, type: EV_MAP[evCode] === 'kill' ? 'kill' : 'burst', pilot: players[0]?.name || 'Pilot' })
    }
    frames.push({ time: t, shared: false, players, events })
  }

  return {
    tickHz: KILLCAM_HZ / stride,
    flags: 0,
    meta: {
      code: 'KILLCAM',
      mode: 'killcam',
      roomLabel: '8S KILL-CAM',
      bestScore,
      firstTick,
      highlights
    },
    frames
  }
}

// ── Pure-JS ISO-BMFF (ftyp / moov / mdat) single-track H.264 MP4 muxer ──────
function mp4Box(type, ...chunks) {
  let len = 8
  for (let i = 0; i < chunks.length; i++) len += chunks[i].byteLength
  const out = new Uint8Array(len)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, len, false)
  out[4] = type.charCodeAt(0)
  out[5] = type.charCodeAt(1)
  out[6] = type.charCodeAt(2)
  out[7] = type.charCodeAt(3)
  let off = 8
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], off)
    off += chunks[i].byteLength
  }
  return out
}

function u32be(v) {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, v >>> 0, false)
  return b
}

function u16be(v) {
  const b = new Uint8Array(2)
  new DataView(b.buffer).setUint16(0, v & 0xffff, false)
  return b
}

function str4(s) {
  return new Uint8Array([s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)])
}

function concatBytes(chunks) {
  let len = 0
  for (let i = 0; i < chunks.length; i++) len += chunks[i].byteLength
  const out = new Uint8Array(len)
  let off = 0
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], off)
    off += chunks[i].byteLength
  }
  return out
}

/**
 * Build a minimal playable ISO-BMFF MP4 container (`ftyp` + `moov` + `mdat`)
 * around encoded H.264 (`avc1.640028`) video samples.
 */
export function buildIsoBmffMp4({
  width = 1280,
  height = 720,
  timescale = 60,
  samples = [],
  avcC = new Uint8Array([1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x00, 0x01, 0x00, 0x00])
}) {
  const n = samples.length
  const totalDur = n // 1 tick per frame at timescale=fps
  const sampleChunks = samples.map(s => (s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data)))
  const sizes = new Uint8Array(4 * n)
  const szDv = new DataView(sizes.buffer)
  const syncList = []
  let mdatPayloadLen = 0
  for (let i = 0; i < n; i++) {
    szDv.setUint32(i * 4, sampleChunks[i].byteLength, false)
    mdatPayloadLen += sampleChunks[i].byteLength
    if (samples[i].key || i === 0) syncList.push(i + 1)
  }

  const ftyp = mp4Box('ftyp', str4('isom'), u32be(0x200), str4('isom'), str4('iso2'), str4('avc1'), str4('mp41'))

  // Placeholder mvhd/tkhd/mdhd/hdlr/stbl so we compute exact mdat chunk offset.
  const mvhd = mp4Box('mvhd',
    new Uint8Array(4), u32be(0), u32be(0), u32be(timescale), u32be(totalDur),
    u32be(0x00010000), u16be(0x0100), new Uint8Array(10),
    u32be(0x00010000), u32be(0), u32be(0), u32be(0), u32be(0x00010000), u32be(0), u32be(0), u32be(0), u32be(0x40000000),
    new Uint8Array(24), u32be(2)
  )
  const tkhd = mp4Box('tkhd',
    new Uint8Array([0, 0, 0, 3]), u32be(0), u32be(0), u32be(1), u32be(0), u32be(totalDur),
    new Uint8Array(8), u16be(0), u16be(0), u16be(0), u16be(0),
    u32be(0x00010000), u32be(0), u32be(0), u32be(0), u32be(0x00010000), u32be(0), u32be(0), u32be(0), u32be(0x40000000),
    u32be(width << 16), u32be(height << 16)
  )
  const mdhd = mp4Box('mdhd', new Uint8Array(4), u32be(0), u32be(0), u32be(timescale), u32be(totalDur), u16be(0x55c4), u16be(0))
  const hdlr = mp4Box('hdlr', new Uint8Array(4), u32be(0), str4('vide'), new Uint8Array(12), new TextEncoder().encode('VideoHandler\0'))
  const vmhd = mp4Box('vmhd', new Uint8Array([0, 0, 0, 1]), new Uint8Array(8))
  const urlBox = mp4Box('url ', new Uint8Array([0, 0, 0, 1]))
  const dref = mp4Box('dref', new Uint8Array(4), u32be(1), urlBox)
  const dinf = mp4Box('dinf', dref)

  const avcCBox = mp4Box('avcC', avcC)
  const avc1 = mp4Box('avc1',
    new Uint8Array(6), u16be(1), new Uint8Array(16), u16be(width), u16be(height),
    u32be(0x00480000), u32be(0x00480000), u32be(0), u16be(1), new Uint8Array(32),
    u16be(0x0018), u16be(0xffff), avcCBox
  )
  const stsd = mp4Box('stsd', new Uint8Array(4), u32be(1), avc1)
  const stts = mp4Box('stts', new Uint8Array(4), u32be(n > 0 ? 1 : 0), ...(n > 0 ? [u32be(n), u32be(1)] : []))
  const stssBody = new Uint8Array(4 * syncList.length)
  const ssDv = new DataView(stssBody.buffer)
  for (let i = 0; i < syncList.length; i++) ssDv.setUint32(i * 4, syncList[i], false)
  const stss = mp4Box('stss', new Uint8Array(4), u32be(syncList.length), stssBody)
  const stsc = mp4Box('stsc', new Uint8Array(4), u32be(n > 0 ? 1 : 0), ...(n > 0 ? [u32be(1), u32be(n), u32be(1)] : []))
  const stsz = mp4Box('stsz', new Uint8Array(4), u32be(0), u32be(n), sizes)

  const makeMoov = chunkOff => {
    const stco = mp4Box('stco', new Uint8Array(4), u32be(n > 0 ? 1 : 0), ...(n > 0 ? [u32be(chunkOff)] : []))
    const stbl = mp4Box('stbl', stsd, stts, stss, stsc, stsz, stco)
    const minf = mp4Box('minf', vmhd, dinf, stbl)
    const mdia = mp4Box('mdia', mdhd, hdlr, minf)
    const trak = mp4Box('trak', tkhd, mdia)
    return mp4Box('moov', mvhd, trak)
  }

  const probeMoov = makeMoov(0)
  const mdatDataOffset = ftyp.byteLength + probeMoov.byteLength + 8
  const moov = makeMoov(mdatDataOffset)
  const mdat = mp4Box('mdat', concatBytes(sampleChunks))
  return {
    bytes: concatBytes([ftyp, moov, mdat]),
    mdatPayloadLen,
    sampleCount: n
  }
}

/**
 * Capture a 60fps MP4 clip from a WebGL/WebGPU canvas using hardware `VideoEncoder`
 * (`avc1.640028`) with graceful `MediaRecorder` fallback. Manages `aria-busy="true"`
 * progress feedback on `button`.
 */
export async function exportKillCamMp4({
  canvas,
  durationSec = 2,
  fps = 60,
  bitrate = 6_000_000,
  button = null,
  onProgress = null
}) {
  if (!canvas) throw new Error('Canvas required for MP4 export')
  if (button) button.setAttribute('aria-busy', 'true')
  try {
    if (typeof VideoEncoder === 'function' && typeof VideoFrame === 'function') {
      const width = Math.max(2, (canvas.width || 1280) & ~1)
      const height = Math.max(2, (canvas.height || 720) & ~1)
      const samples = []
      let avcC = null
      const encoder = new VideoEncoder({
        output(chunk, meta) {
          if (meta?.decoderConfig?.description && !avcC) {
            avcC = new Uint8Array(meta.decoderConfig.description)
          }
          const buf = new Uint8Array(chunk.byteLength)
          chunk.copyTo(buf)
          samples.push({ data: buf, key: chunk.type === 'key' })
        },
        error(err) {
          throw err
        }
      })
      encoder.configure({ codec: 'avc1.640028', width, height, bitrate, framerate: fps })
      const totalFrames = Math.max(1, Math.round(durationSec * fps))
      const frameUs = Math.round(1_000_000 / fps)
      for (let i = 0; i < totalFrames; i++) {
        const vf = new VideoFrame(canvas, { timestamp: i * frameUs, duration: frameUs })
        encoder.encode(vf, { keyFrame: i % fps === 0 })
        vf.close()
        if (onProgress && (i % 6 === 0 || i === totalFrames - 1)) {
          onProgress((i + 1) / totalFrames)
        }
        if (typeof requestAnimationFrame === 'function' && i < totalFrames - 1) {
          await new Promise(r => requestAnimationFrame(r))
        }
      }
      await encoder.flush()
      encoder.close()
      const mux = buildIsoBmffMp4({
        width, height, timescale: fps, samples,
        ...(avcC && { avcC })
      })
      return new Blob([mux.bytes], { type: 'video/mp4' })
    }

    // Graceful MediaRecorder fallback where WebCodecs VideoEncoder is unavailable.
    if (typeof MediaRecorder === 'function' && typeof canvas.captureStream === 'function') {
      const mime = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm'
      const stream = canvas.captureStream(fps)
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate })
      const chunks = []
      return await new Promise((resolve, reject) => {
        rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data) }
        rec.onerror = reject
        rec.onstop = () => {
          stream.getTracks().forEach(t => t.stop())
          onProgress?.(1)
          resolve(new Blob(chunks, { type: mime }))
        }
        rec.start()
        setTimeout(() => { if (rec.state !== 'inactive') rec.stop() }, Math.max(250, durationSec * 1000))
      })
    }

    throw new Error('MP4 export unavailable in this browser')
  } finally {
    if (button) button.removeAttribute('aria-busy')
  }
}

/**
 * Create a `CopyableLinkRow`-standard tap-to-copy link row (entire row clickable,
 * inline copy icon, toast feedback, zero detached Copy button, zero 320px/390px overflow).
 */
export function createKillCamCopyRow(url, { label = 'Share Kill-Cam Link', onCopy = null, toast = null } = {}) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'kc-copy-row'
  row.setAttribute('aria-label', label)
  row.style.cssText = 'box-sizing:border-box;width:100%;max-width:100%;min-width:0;display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;border:1px solid rgba(125,224,255,.35);background:rgba(9,20,34,.82);color:#eef6ff;font-size:12px;text-align:left;cursor:pointer;overflow:hidden'
  const text = document.createElement('span')
  text.textContent = url
  text.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:"SF Mono",ui-monospace,Menlo,monospace;color:#7beeff'
  const icon = document.createElement('span')
  icon.setAttribute('aria-hidden', 'true')
  icon.style.cssText = 'flex:0 0 auto;display:inline-flex;align-items:center;opacity:.9'
  icon.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
  row.append(text, icon)
  row.onclick = async () => {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
        ok = true
      }
    } catch {}
    toast?.(ok ? 'Kill-Cam link copied!' : 'Copy unavailable')
    onCopy?.(ok, url)
  }
  return row
}
