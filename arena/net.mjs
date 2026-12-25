import {capacity, flightCapacity, isFollow, isPvp, isFlight, isClash, isPublicRoom, isRelay, validRoom, validUnit} from './network-admission.mjs'
import {
  BINARY_CMD_BYTES, BINARY_CMD_EX_BYTES, EMOTE_DURATION_MS, clampPing, decodeFrame,
  encodeBinaryCommand, encodeBinaryCommandEx, flightPacket, isValidEmote, protocol,
  sanitizeChatText, sanitizeEmoteExtra
} from './network-wire.mjs'
import {coloToCountry, inviteRegion, normalizeCountry, regionPrefix, validRegion} from './network-regions.mjs'
import {edgeCode, shotClock} from './network-receipts.mjs'
import {inputStream} from './network-input.mjs'
import {networkMonitor} from './network-monitor.mjs'
import {sameLogin} from './auth-binding.mjs'
import {openWebTransport, QUIC_FALLBACK_TIMEOUT_MS} from './transport-quic.mjs'

function resolveQuicUrl(explicitUrl) {
  if (typeof explicitUrl === 'string' && explicitUrl.startsWith('https://')) return explicitUrl
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('quic')
    if (!q) return null
    if (q.startsWith('https://')) return q
    if (/^[a-zA-Z0-9.-]+(:\d+)?(\/.*)?$/.test(q)) return 'https://' + q
  } catch {}
  return null
}

export function createRoom(relay = false, region) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const invite = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const prefix = regionPrefix(region)
  if (relay === 'pvp') return 'ffa-' + (prefix || 'r0-') + invite
  if (relay === 'flight') return 'fly-' + (prefix || 'r0-') + invite
  if (relay === 'clash') return 'city-' + (prefix || 'r0-') + invite
  return (relay ? 'air-' : '') + prefix + invite
}

export async function connect({
  room = 'quick', role = 0, unit = 0, binding, region, slot = null, binary = 'auto', reconnect = false,
  quicUrl = null, quicTimeoutMs = QUIC_FALLBACK_TIMEOUT_MS,
  onReady, onFrame, onClose, onNotice, onChat, onEmote, onRoster, onReplay, signal
}) {
  if (!validRoom(room)) throw Error('Invalid room')
  if (!validUnit(unit)) throw Error('Invalid unit')
  const flight = isFlight(room), pvp = isPvp(room)
  const relay = isRelay(room)
  const clash = isClash(room)
  const maxSeats = flight ? flightCapacity : capacity
  signal?.throwIfAborted()
  const activeQuicUrl = resolveQuicUrl(quicUrl)
  let quicLink = null
  if (activeQuicUrl && typeof globalThis.WebTransport === 'function') {
    openWebTransport({
      quicUrl: activeQuicUrl,
      timeoutMs: quicTimeoutMs,
      onBinary: bytes => {
        if (!bytes) return
        if (onFrame && quicLink?.mode === 'quic') {
          quicLink._lastDatagramAt = performance.now()
        }
      },
      onClose: () => { quicLink = null }
    }).then(link => {
      if (link?.mode === 'quic') quicLink = link
    }).catch(() => { quicLink = null })
  }
  const url = new URL('/battle/' + room, location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (![0, 1, 2].includes(role)) throw Error('Invalid role')
  const regionHint = flight && isPublicRoom(room) && validRegion(region) ? '&r=' + region : ''
  const slotHint = regionHint && Number.isInteger(slot) && slot >= 0 && slot < 8 ? '&s=' + slot : ''
  const unitHint = unit > 0 ? '&u=' + unit : ''
  url.search = '?v=' + protocol + '&role=' + role + (flight ? '&ow=1' + regionHint + slotHint : '') + unitHint + (reconnect ? '&reconnect=1' : '')
  const socket = new WebSocket(url)
  let useBinary = binary !== false
  if (useBinary) socket.binaryType = 'arraybuffer'
  return new Promise((resolve, reject) => {
    const sent = new Map()
    const shots = shotClock()
    let openedAt, monitor
    function diagnostics(enabled) {
      if (enabled && active) monitor ??= networkMonitor(openedAt, performance.now(), flight)
      else monitor = undefined
    }
    const report = () => monitor?.snapshot(performance.now(), socket.bufferedAmount) ?? null
    const routeInfo = () => monitor ? {edge: edgeColo, region: inviteRegion(room) || worldRegion || (validRegion(region) ? region : '')} : null
    const worldInfo = () => ({hardCap, softCap, followCode, slot: worldSlot, edge: edgeColo, region: inviteRegion(room) || worldRegion || (validRegion(region) ? region : '')})
    function feedback(events) {
      if (!monitor) return
      for (const e of events) {
        if (e.preview && e.id === id && (e.type === 'shot' || e.type === 'prime')) {
          monitor.feedback(e.seq, performance.now())
        }
      }
    }
    let edgeColo = '', worldRegion = '', worldSlot = null
    let myCountry = '', myPassiveShield = 0, serverSocial = false
    let serverBinEx = false, serverHz = 60
    let hardCap = capacity, softCap = capacity, followCode = null
    let damageChunks = []
    let lastState = null
    let resyncPending = false
    let active = true
    let id = -1
    let lastPose = {yaw: 0, pitch: 0, weapon: 2, stow: false}
    let lastCmdBits = -1, lastRttPushAt = -Infinity
    let keepaliveTimer, pingInitTimer, pingTimer
    const rosterMeta = new Map()
    const combatClock = new Map()
    const command = inputStream(flight || binary !== false)
    let cmdBuf = useBinary ? new ArrayBuffer(BINARY_CMD_BYTES) : null
    let cmdBufEx = null
    let errorTimer = null
    let timeout = setTimeout(() => finish('Connection timed out'), 9000)
    let lastFrame = performance.now()
    let lastActivity = lastFrame
    let resumeGraceUntil = 0
    let rtt = 0

    function rosterSnapshot() {
      const out = {}
      for (const [pid, m] of rosterMeta) {
        out[pid] = {country: m.country, ping: m.ping, passiveShield: m.passiveShield}
      }
      return out
    }

    function applyRoster(entries, now) {
      const seen = new Set()
      for (const row of entries) {
        if (!Array.isArray(row) || !Number.isInteger(row[0])) continue
        const [pid, rawCountry, rawPing, rawShield, rawEmote, rawRem, rawExtra] = row
        seen.add(pid)
        const prev = rosterMeta.get(pid)
        const country = normalizeCountry(rawCountry) || prev?.country || null
        const ping = rawPing == null ? (prev?.ping ?? null) : clampPing(rawPing)
        const passiveShield = Number.isInteger(rawShield) && rawShield >= 0 && rawShield <= 3 ? rawShield : 0
        let emote = prev?.emote ?? null
        let emoteExtra = prev?.emoteExtra ?? null
        let emoteStartedAt = prev?.emoteStartedAt ?? 0
        let emoteUntil = prev?.emoteUntil ?? 0
        if (isValidEmote(rawEmote) && typeof rawRem === 'number' && rawRem > 0) {
          const rem = Math.min(EMOTE_DURATION_MS, rawRem)
          emote = rawEmote
          emoteExtra = rawExtra ?? null
          emoteUntil = now + rem
          emoteStartedAt = emoteUntil - EMOTE_DURATION_MS
        } else if (emote && now >= emoteUntil) {
          emote = null; emoteExtra = null; emoteStartedAt = 0; emoteUntil = 0
        }
        rosterMeta.set(pid, {country, ping, passiveShield, emote, emoteExtra, emoteStartedAt, emoteUntil})
      }
      for (const pid of [...rosterMeta.keys()]) {
        if (!seen.has(pid)) rosterMeta.delete(pid)
      }
      onRoster?.(rosterSnapshot())
    }

    function hydrateFrame(frame, now) {
      const t = Number.isFinite(frame.time) ? frame.time : 0
      const touched = new Set()
      if (Array.isArray(frame.events)) {
        for (const e of frame.events) {
          if (e.type === 'hit' || e.type === 'shot' || e.type === 'slash' ||
              e.type === 'missile' || e.type === 'burst' || e.type === 'prime') {
            if (Number.isInteger(e.id) && e.id >= 0) touched.add(e.id)
            if (e.type === 'hit' && Number.isInteger(e.target) && e.target >= 0) touched.add(e.target)
          }
        }
      }
      for (const p of frame.players) {
        if (!p || p.vacant) continue
        if (p.bot) {
          p.country = null
          p.ping = null
          p.passiveShield = 0
          p.emote = null
          p.emoteUntil = 0
          p.emoteElapsed = 0
          p.emoteExtra = null
        } else {
          const m = rosterMeta.get(p.id)
          p.country = m?.country || (p.id === id ? (myCountry || null) : null)
          const localPing = p.id === id && rtt > 0 ? clampPing(rtt) : null
          p.ping = m?.ping ?? localPing
          p.passiveShield = p.id === id ? (myPassiveShield || m?.passiveShield || 0) : (m?.passiveShield || 0)
          if (m?.emote && now < m.emoteUntil) {
            p.emote = m.emote
            p.emoteUntil = m.emoteUntil
            p.emoteElapsed = Math.max(0, (now - m.emoteStartedAt) / 1000)
            p.emoteExtra = m.emoteExtra ?? null
          } else {
            if (m && m.emote) {
              m.emote = null; m.emoteUntil = 0; m.emoteStartedAt = 0; m.emoteExtra = null
            }
            p.emote = null
            p.emoteUntil = 0
            p.emoteElapsed = 0
            p.emoteExtra = null
          }
        }
        p.autoHealing = !!p.autoHealing
        let clk = combatClock.get(p.id)
        if (!clk || p.hp <= 0 || t < clk.lastCombatTime) {
          clk = {lastHp: p.hp, lastCombatTime: t}
          combatClock.set(p.id, clk)
        } else {
          if (touched.has(p.id) || p.hp < clk.lastHp - 1e-4) clk.lastCombatTime = t
          clk.lastHp = p.hp
        }
        let outSec = p.hp > 0 ? Math.max(0, t - clk.lastCombatTime) : 0
        if (p.autoHealing && outSec < 10) outSec = 10
        p.outOfCombatSec = outSec
        p.healDelayRemaining = p.hp > 0 ? Math.max(0, 10 - outSec) : 10
      }
    }

    function sendPing() {
      if (!active || !serverSocial || id === -1 || socket.readyState !== 1 || socket.bufferedAmount > 8192) return
      const now = Math.round(performance.now())
      const reported = rtt > 0 ? clampPing(rtt) : null
      socket.send(JSON.stringify(reported !== null ? ['ping', now, reported] : ['ping', now]))
    }

    function sendChat(text) {
      if (!active || !serverSocial || id === -1 || socket.readyState !== 1) return false
      const clean = sanitizeChatText(text)
      if (!clean) return false
      socket.send(JSON.stringify(['chat', clean]))
      return true
    }

    function sendEmote(emoteId, extra) {
      if (!active || !serverSocial || id === -1 || socket.readyState !== 1) return false
      if (!isValidEmote(emoteId)) return false
      const cleanExtra = sanitizeEmoteExtra(emoteId, extra)
      socket.send(JSON.stringify(cleanExtra ? ['emote', emoteId, cleanExtra] : ['emote', emoteId]))
      return true
    }

    function sendShield(mask) {
      const clean = Number.isInteger(mask) && mask >= 0 && mask <= 3 ? mask : (mask ? 3 : 0)
      myPassiveShield = clean
      const existing = rosterMeta.get(id)
      if (existing) existing.passiveShield = clean
      if (!active || !serverSocial || id === -1 || socket.readyState !== 1) return false
      socket.send(JSON.stringify(['shield', clean]))
      return true
    }

    function requestClip() {
      if (!active || id === -1 || socket.readyState !== 1) return false
      socket.send(JSON.stringify(['clip']))
      return true
    }

    function isHidden() {
      return typeof document !== 'undefined' && document.hidden
    }
    function onVisibility() {
      if (!active || id === -1 || socket.readyState !== 1) return
      if (!isHidden()) {
        // Grant a foreground grace window before evaluating watchdog so
        // returning from a >6s background pause never self-kills a live socket
        // ahead of queued WebSocket frames.
        const now = performance.now()
        resumeGraceUntil = Math.max(resumeGraceUntil, now + 6000)
        send(lastPose)
        sendPing()
        clearTimeout(timeout)
        watchdog()
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }

    function finish(reason) {
      if (!active) return
      active = false
      monitor = undefined
      shots.reset()
      sent.clear()
      clearTimeout(timeout)
      clearTimeout(errorTimer)
      errorTimer = null
      clearTimeout(pingInitTimer)
      clearInterval(pingTimer)
      clearInterval(keepaliveTimer)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
      signal?.removeEventListener('abort', abort)
      socket.close()
      if (id === -1) reject(Error(reason || 'Connection cancelled'))
      else if (reason) onClose?.(reason)
    }
    const abort = () => finish()
    signal?.addEventListener('abort', abort, {once: true})
    function watchdog() {
      const now = performance.now()
      const limit = isHidden() ? (flight ? 25000 : 15000) : 12000
      const wait = Math.max(limit - (now - lastActivity), resumeGraceUntil - now)
      if (wait <= 0) finish('Connection timed out')
      else timeout = setTimeout(watchdog, wait)
    }

    function send(input, eventAt) {
      if (!active || socket.readyState !== 1) return
      if (socket.bufferedAmount > 8192) return monitor?.buffer(socket.bufferedAmount)
      const now = performance.now()
      const packet = command(input, now)
      if (!packet) return
      const bits = packet[5]
      const isEdge = bits !== lastCmdBits
      lastCmdBits = bits
      lastPose = {yaw: packet[3], pitch: packet[4], weapon: packet[6], stow: !!(bits & 256)}
      const seq = packet[0]
      sent.set(seq, now)
      sent.delete(seq - 128)
      if (useBinary && cmdBuf) {
        const sendEx = cmdBufEx && (isEdge || (bits & 1) || now - lastRttPushAt >= 500)
        if (sendEx) {
          const tickMs = 1000 / serverHz
          const dispatchMs = Number.isFinite(eventAt) && now >= eventAt && now - eventAt <= 250
            ? now - eventAt
            : 0
          const subTickMs = Math.min(tickMs, Math.max(0, dispatchMs))
          const reportedRtt = rtt > 0 ? Math.min(9999, Math.round(rtt)) : null
          lastRttPushAt = now
          socket.send(encodeBinaryCommandEx(packet, subTickMs, reportedRtt, cmdBufEx))
        } else {
          socket.send(encodeBinaryCommand(packet, cmdBuf))
        }
      } else {
        socket.send(JSON.stringify(packet))
      }
      shots.send(packet, now)
      if (monitor) {
        monitor.buffer(socket.bufferedAmount)
        if (bits & 1) monitor.sent(seq, now)
      }
      return seq
    }

    socket.onopen = () => {
      openedAt = performance.now()
      if (active) socket.send(JSON.stringify(unit > 0 ? [protocol, role, 'Pilot', unit] : [protocol, role, 'Pilot']))
    }
    socket.onclose = event => finish(event.reason || 'Connection lost')
    socket.onerror = () => {
      if (id === -1) return finish('Unable to reach the arena')
      // Give the paired close frame a brief window to report the real code/reason.
      if (!errorTimer) errorTimer = setTimeout(() => finish('Unable to reach the arena'), 150)
    }
    socket.onmessage = event => {
      if (!active) return
      let ack, body, extra, actual, meta, frame
      try {
        if (id !== -1 && typeof event.data !== 'string') {
          ;({ack, frame, marks: extra} = flightPacket(event.data, damageChunks, lastState))
          if (frame?.resync) {
            lastActivity = performance.now()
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
        const isControl = ack === 'error' || ack === 'notice' || ack === 'chat' ||
          ack === 'emote' || ack === 'roster' || ack === 'pong' || ack === 'replay'
        if (id !== -1 && !isControl) {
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
      if (ack === 'notice') {
        if (typeof body === 'string') onNotice?.(body)
        return
      }
      if (ack === 'replay') {
        if (body && typeof body === 'object') onReplay?.(body)
        return
      }
      if (ack === 'pong') {
        lastActivity = performance.now()
        if (typeof body === 'number' && Number.isFinite(body)) {
          const sample = lastActivity - body
          if (sample >= 0 && sample <= 9999) rtt = rtt ? rtt * .75 + sample * .25 : sample
        }
        return
      }
      if (ack === 'roster') {
        lastActivity = performance.now()
        if (Array.isArray(body)) applyRoster(body, lastActivity)
        return
      }
      if (ack === 'chat') {
        lastActivity = performance.now()
        if (body && typeof body === 'object' && (typeof body.text === 'string' || typeof body.event === 'string')) onChat?.(body)
        return
      }
      if (ack === 'emote') {
        lastActivity = performance.now()
        if (body && typeof body === 'object' && isValidEmote(body.emoteId) && Number.isInteger(body.pilotId)) {
          const now = lastActivity
          const durationMs = Number.isFinite(body.durationMs) && body.durationMs > 0
            ? Math.min(10000, body.durationMs)
            : EMOTE_DURATION_MS
          const prev = rosterMeta.get(body.pilotId)
          rosterMeta.set(body.pilotId, {
            country: normalizeCountry(body.country) || prev?.country || null,
            ping: prev?.ping ?? null,
            passiveShield: prev?.passiveShield ?? 0,
            emote: body.emoteId,
            emoteExtra: body.extra ?? null,
            emoteStartedAt: now,
            emoteUntil: now + durationMs
          })
          onEmote?.(body)
        }
        return
      }
      if (id === -1) {
        if (ack !== 'ready' || !Number.isInteger(body) || body < 0 || body >= maxSeats) {
          return finish('Incompatible arena version')
        }
        if (!sameLogin(binding, actual)) return finish('Sign in again')
        clearTimeout(timeout)
        lastFrame = performance.now()
        lastActivity = lastFrame
        watchdog()
        id = body
        edgeColo = edgeCode(extra)
        myCountry = coloToCountry(edgeColo) || 'HK'
        serverSocial = Boolean(meta && typeof meta === 'object' &&
          (meta.social === true || typeof meta.country === 'string' || Array.isArray(meta.roster)))
        const hasMeta = Boolean(meta && typeof meta === 'object')
        const serverBin = hasMeta && meta.bin === true
        const serverJsonOnly = hasMeta && meta.bin === false
        serverBinEx = serverBin || Boolean(hasMeta && meta.cmdEx === true)
        if (hasMeta && (meta.hz === 60 || meta.hz === 30)) serverHz = meta.hz
        else if (!hasMeta && !flight) serverHz = 30
        command.setRate(serverHz)
        if (binary === false || (binary === 'auto' && (serverJsonOnly || (!flight && !serverBin)))) {
          useBinary = false
          cmdBuf = null
          cmdBufEx = null
        } else {
          useBinary = true
          cmdBuf ??= new ArrayBuffer(BINARY_CMD_BYTES)
          if (serverBinEx) cmdBufEx ??= new ArrayBuffer(BINARY_CMD_EX_BYTES)
          if (socket.binaryType !== 'arraybuffer') socket.binaryType = 'arraybuffer'
        }
        if (meta && typeof meta === 'object') {
          if (Number.isInteger(meta.hard) && meta.hard >= capacity && meta.hard <= flightCapacity) hardCap = meta.hard
          if (Number.isInteger(meta.soft) && meta.soft >= 1 && meta.soft <= hardCap) softCap = meta.soft
          if (isFollow(meta.follow)) followCode = meta.follow
          if (validRegion(meta.region)) worldRegion = meta.region
          if (Number.isInteger(meta.slot) && meta.slot >= 1 && meta.slot <= 8) worldSlot = meta.slot
          const metaCountry = normalizeCountry(meta.country)
          if (metaCountry) myCountry = metaCountry
          if (Array.isArray(meta.roster)) applyRoster(meta.roster, lastFrame)
        }
        if (!rosterMeta.has(id)) {
          rosterMeta.set(id, {
            country: myCountry, ping: null, passiveShield: myPassiveShield,
            emote: null, emoteExtra: null, emoteStartedAt: 0, emoteUntil: 0
          })
        }
        keepaliveTimer = setInterval(() => {
          if (active && isHidden() && socket.readyState === 1) {
            send(lastPose)
            sendPing()
          }
        }, 4500)
        keepaliveTimer.unref?.()
        if (serverSocial) {
          pingInitTimer = setTimeout(sendPing, 40)
          pingInitTimer.unref?.()
          pingTimer = setInterval(sendPing, 2000)
          pingTimer.unref?.()
        }
        const api = {
          room, id, send, sendChat, sendEmote, sendShield, requestClip,
          transport: () => quicLink?.mode === 'quic' ? 'quic' : 'websocket',
          country: () => myCountry, roster: rosterSnapshot,
          close: () => { quicLink?.close?.(); quicLink = null; abort() }, diagnostics, report, routeInfo, worldInfo, feedback
        }
        onReady?.(api)
        resolve(api)
        return
      }
      lastFrame = performance.now()
      lastActivity = lastFrame
      monitor?.packet(lastFrame, frame.time, sent.get(ack), socket.bufferedAmount)
      if (sent.has(ack)) {
        const sample = lastFrame - sent.get(ack)
        rtt = rtt ? rtt * .8 + sample * .2 : sample
        sent.delete(ack)
      }
      frame.rtt = Math.round(rtt)
      if (serverHz === 60) frame.hz = 60
      frame.edgeColo = edgeColo
      frame.shotMs = shots.frame(frame, id, ack, extra, lastFrame)
      hydrateFrame(frame, lastFrame)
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
