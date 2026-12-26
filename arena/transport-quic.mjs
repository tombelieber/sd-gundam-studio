// Hybrid QUIC WebTransport + 1.5s automatic Binary SGF4 WebSocket fallback.
// - Primary: HTTP/3 WebTransport Unreliable Datagrams (zero HoL blocking)
//            + Reliable Bidirectional Stream (ticket auth / roster control)
// - Fallback: Seamless downgrade to Binary SGF4 WebSocket after 1500ms timeout
//             or when WebTransport is unsupported (in-app browsers, corp UDP blocks).
// - Zero WebRTC DataChannels, zero COOP/COEP headers.

export const QUIC_FALLBACK_TIMEOUT_MS = 1500
export const QUIC_DELTA_MAGIC = 0x51444c31 // 'QDL1' LE
export const CMD_MAGIC_QUIC_ACKED = 0xb5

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
 */
export function encodeQuicAckedInput(cmd, subtickFrac = 0, lastAckedTick = 0, seq = 0, out = new Uint8Array(20)) {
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

  let ctrlWriter = null
  if (ticket) {
    const stream = await wt.createBidirectionalStream()
    ctrlWriter = stream.writable.getWriter()
    const tok = toUint8(ticket)
    if (tok) await ctrlWriter.write(tok)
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
  let closed = false
  let lastAckedTick = 0
  const _inputBuf = new Uint8Array(20)

  const close = () => {
    if (closed) return
    closed = true
    try { dgReader.cancel().catch(() => {}) } catch {}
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
          if (t > lastAckedTick || (lastAckedTick - t) > 0x80000000) lastAckedTick = t
          onBinary?.(u8)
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
    sendAckedInput(cmd, subtickFrac = 0, seq = 0) {
      if (closed) return false
      encodeQuicAckedInput(cmd, subtickFrac, lastAckedTick, seq, _inputBuf)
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
      if (!ctrlWriter) {
        const stream = await wt.createBidirectionalStream()
        ctrlWriter = stream.writable.getWriter()
      }
      const payload = toUint8(bytes)
      if (!payload) return false
      await ctrlWriter.write(payload)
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
        close() {
          if (closed) return
          closed = true
          closeQuietly(ws)
        }
      })
    }

    const handleMessage = ev => {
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

    const handleClose = () => {
      if (!settled) {
        settled = true
        reject(new Error('WebSocket closed before open'))
        return
      }
      if (!closed) {
        closed = true
        onClose?.('ws-closed')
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
    onClose
  })
}
