import {capacity, isRelay, validRoom} from './network-admission.mjs'
import {decodeFrame, protocol} from './network-wire.mjs'
import {inputStream} from './network-input.mjs'

export function createRoom(relay = false) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const invite = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return relay ? 'air-' + invite : invite
}

export async function connect({room = 'quick', role = 0, name = 'Pilot', onFrame, onClose, signal}) {
  if (!validRoom(room)) throw Error('Invalid room')
  const relay = isRelay(room)
  signal?.throwIfAborted()
  const url = new URL('/battle/' + room, location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  return new Promise((resolve, reject) => {
    const sent = new Map()
    let damageChunks = []
    let active = true
    let id = -1
    const command = inputStream()
    let timeout = setTimeout(() => finish('Connection timed out'), 9000)
    let lastFrame = performance.now()
    let rtt = 0

    function finish(reason) {
      if (!active) return
      active = false
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      socket.close()
      if (id === -1) reject(Error(reason || 'Connection cancelled'))
      else if (reason) onClose?.(reason)
    }
    const abort = () => finish()
    signal?.addEventListener('abort', abort, {once: true})
    function watchdog() {
      const wait = 6000 - (performance.now() - lastFrame)
      if (wait <= 0) finish('Connection timed out')
      else timeout = setTimeout(watchdog, wait)
    }

    function send(input) {
      if (!active || socket.readyState !== 1 || socket.bufferedAmount > 8192) return
      const now = performance.now()
      const packet = command(input, now)
      if (!packet) return
      const seq = packet[0]
      sent.set(seq, now)
      sent.delete(seq - 128)
      socket.send(JSON.stringify(packet))
    }

    socket.onopen = () => {
      if (active) socket.send(JSON.stringify([protocol, role, String(name).slice(0, 48)]))
    }
    socket.onclose = event => finish(event.reason || 'Connection lost')
    socket.onerror = () => finish('Unable to reach the arena')
    socket.onmessage = event => {
      if (!active) return
      let ack, body, frame
      try {
        ;[ack, body] = JSON.parse(event.data)
        if (id !== -1 && ack !== 'error') {
          frame = decodeFrame(body, damageChunks)
          if (!!frame.relay !== relay) return finish('Incompatible arena version')
          damageChunks = frame.damageChunks
        }
      } catch {
        return finish('Incompatible arena version')
      }
      if (ack === 'error') return finish(body)
      if (id === -1) {
        if (ack !== 'ready' || !Number.isInteger(body) || body < 0 || body >= capacity) {
          return finish('Incompatible arena version')
        }
        clearTimeout(timeout)
        lastFrame = performance.now()
        watchdog()
        id = body
        resolve({room, id, send, close: abort})
        return
      }
      lastFrame = performance.now()
      if (sent.has(ack)) {
        const sample = lastFrame - sent.get(ack)
        rtt = rtt ? rtt * .8 + sample * .2 : sample
        sent.delete(ack)
      }
      frame.rtt = Math.round(rtt)
      if (frame.winner !== null) finish()
      onFrame(frame)
    }
  })
}
