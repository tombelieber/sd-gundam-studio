import {capacity, flightCapacity, isFollow, isPvp, isFlight, isClash, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {BINARY_CMD_BYTES, flightPacket, decodeFrame, encodeBinaryCommand, protocol} from './network-wire.mjs'
import {inviteRegion, regionPrefix, validRegion} from './network-regions.mjs'
import {edgeCode, shotClock} from './network-receipts.mjs'
import {inputStream} from './network-input.mjs'
import {networkMonitor} from './network-monitor.mjs'
import {sameLogin} from './auth-binding.mjs'

export function createRoom(relay = false, region) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const invite = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const prefix = regionPrefix(region)
  if (relay === 'pvp') return 'ffa-' + (prefix || 'r0-') + invite
  if (relay === 'flight') return 'fly-' + (prefix || 'r0-') + invite
  if (relay === 'clash') return 'city-' + (prefix || 'r0-') + invite
  return (relay ? 'air-' : '') + prefix + invite
}

export async function connect({room = 'quick', role = 0, binding, region, binary = false, onFrame, onClose, signal}) {
  if (!validRoom(room)) throw Error('Invalid room')
  const flight = isFlight(room), pvp = isPvp(room)
  const relay = isRelay(room)
  const clash = isClash(room)
  const maxSeats = flight ? flightCapacity : capacity
  signal?.throwIfAborted()
  const url = new URL('/battle/' + room, location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (![0, 1, 2].includes(role)) throw Error('Invalid role')
  const regionHint = flight && isPublicRoom(room) && validRegion(region) ? '&r=' + region : ''
  url.search = '?v=' + protocol + '&role=' + role + (flight ? '&ow=1' + regionHint : '')
  const socket = new WebSocket(url)
  if (flight) socket.binaryType = 'arraybuffer'
  return new Promise((resolve, reject) => {
    const sent = new Map()
    const shots = shotClock()
    let openedAt, monitor
    function diagnostics(enabled) {
      if (enabled && active) monitor ??= networkMonitor(openedAt, performance.now(), flight)
      else monitor = undefined
    }
    const report = () => monitor?.snapshot(performance.now(), socket.bufferedAmount) ?? null
    const routeInfo = () => monitor ? {edge: edgeColo, region: inviteRegion(room) || (validRegion(region) ? region : '')} : null
    const worldInfo = () => ({hardCap, softCap, followCode, edge: edgeColo, region: inviteRegion(room) || (validRegion(region) ? region : '')})
    function feedback(events) {
      if (!monitor) return
      for (const e of events) {
        if (e.preview && e.id === id && (e.type === 'shot' || e.type === 'prime')) {
          monitor.feedback(e.seq, performance.now())
        }
      }
    }
    let edgeColo = ''
    let hardCap = capacity, softCap = capacity, followCode = null
    let damageChunks = []
    let lastState = null
    let resyncPending = false
    let active = true
    let id = -1
    const command = inputStream(flight)
    const cmdBuf = binary || flight ? new ArrayBuffer(BINARY_CMD_BYTES) : null
    let timeout = setTimeout(() => finish('Connection timed out'), 9000)
    let lastFrame = performance.now()
    let rtt = 0

    function finish(reason) {
      if (!active) return
      active = false
      monitor = undefined
      shots.reset()
      sent.clear()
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
      if (!active || socket.readyState !== 1) return
      if (socket.bufferedAmount > 8192) return monitor?.buffer(socket.bufferedAmount)
      const now = performance.now()
      const packet = command(input, now)
      if (!packet) return
      const seq = packet[0]
      sent.set(seq, now)
      sent.delete(seq - 128)
      socket.send(cmdBuf ? encodeBinaryCommand(packet, cmdBuf) : JSON.stringify(packet))
      shots.send(packet, now)
      if (monitor) {
        monitor.buffer(socket.bufferedAmount)
        if (packet[5] & 1) monitor.sent(seq, now)
      }
      return seq
    }

    socket.onopen = () => {
      openedAt = performance.now()
      if (active) socket.send(JSON.stringify([protocol, role, 'Pilot']))
    }
    socket.onclose = event => finish(event.reason || 'Connection lost')
    socket.onerror = () => finish('Unable to reach the arena')
    socket.onmessage = event => {
      if (!active) return
      let ack, body, extra, actual, meta, frame
      try {
        if (flight && id !== -1 && typeof event.data !== 'string') {
          ;({ack, frame, marks: extra} = flightPacket(event.data, damageChunks, lastState))
          if (frame?.resync) {
            if (!resyncPending && socket.readyState === 1) {
              resyncPending = true
              socket.send(JSON.stringify(['resync']))
            }
            return
          }
          resyncPending = false
        } else {
          ;[ack, body, extra, actual, meta] = JSON.parse(event.data)
        }
        if (id !== -1 && ack !== 'error') {
          frame ??= decodeFrame(body, damageChunks)
          if (!!frame.shared !== flight || !!frame.pvp !== pvp || !!frame.relay !== relay ||
              !!frame.clash !== clash || (flight && frame.players[id]?.id !== id) || frame.players[id]?.vacant) {
            return finish('Incompatible arena version')
          }
          damageChunks = frame.damageChunks
          lastState = frame
        }
      } catch {
        return finish('Incompatible arena version')
      }
      if (ack === 'error') return finish(body)
      if (id === -1) {
        if (ack !== 'ready' || !Number.isInteger(body) || body < 0 || body >= maxSeats) {
          return finish('Incompatible arena version')
        }
        if (!sameLogin(binding, actual)) return finish('Sign in again')
        clearTimeout(timeout)
        lastFrame = performance.now()
        watchdog()
        id = body
        edgeColo = edgeCode(extra)
        if (meta && typeof meta === 'object') {
          if (Number.isInteger(meta.hard) && meta.hard >= capacity && meta.hard <= flightCapacity) hardCap = meta.hard
          if (Number.isInteger(meta.soft) && meta.soft >= 1 && meta.soft <= hardCap) softCap = meta.soft
          if (isFollow(meta.follow)) followCode = meta.follow
        }
        resolve({room, id, send, close: abort, diagnostics, report, routeInfo, worldInfo, feedback})
        return
      }
      lastFrame = performance.now()
      monitor?.packet(lastFrame, frame.time, sent.get(ack), socket.bufferedAmount)
      if (sent.has(ack)) {
        const sample = lastFrame - sent.get(ack)
        rtt = rtt ? rtt * .8 + sample * .2 : sample
        sent.delete(ack)
      }
      frame.rtt = Math.round(rtt)
      frame.edgeColo = edgeColo
      frame.shotMs = shots.frame(frame, id, ack, extra, lastFrame)
      if (monitor && frame.shotMs != null) {
        for (const e of frame.events) {
          if (e.type === 'shot' && e.id === id && e.fireSeq) monitor.shot(e.fireSeq, lastFrame)
        }
      }
      if (frame.winner !== null) finish()
      onFrame(frame, ack)
    }
  })
}
