// Hybrid QUIC WebTransport + 1.5s automatic Binary SGF4 WebSocket fallback.
// - Primary: HTTP/3 WebTransport Unreliable Datagrams (zero HoL blocking)
//            + Reliable Bidirectional Stream (ticket auth / roster control)
// - Fallback: Seamless downgrade to Binary SGF4 WebSocket after 1500ms timeout
//             or when WebTransport is unsupported (in-app browsers, corp UDP blocks).
// - Zero WebRTC DataChannels, zero COOP/COEP headers.

export const QUIC_FALLBACK_TIMEOUT_MS = 1500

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

async function openWebTransport({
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

  const dgWriter = wt.datagrams.writable.getWriter()
  const dgReader = wt.datagrams.readable.getReader()
  let closed = false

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
        if (value) onBinary?.(toUint8(value))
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
