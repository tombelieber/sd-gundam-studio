import {damageChanges} from './network-damage.mjs'
import {encodeBinaryFrame} from './network-binary.mjs'
import {authRequest,readEntry} from './auth.mjs'
import {telemetryRequest} from './telemetry.mjs'
import {validTag} from './auth-binding.mjs'
import {firstEcho, ingressColo, parseJoin} from './network-fast.mjs'
import {route} from './network-route.mjs'
import {shotReceipts} from './network-receipts.mjs'
export {PilotAccounts} from './auth-accounts.mjs'
import {canJoin, capacity, chooseSeat, isPvp, isFlight, isClash, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {DurableObject} from 'cloudflare:workers'
import {createMatch, join, leave, step} from './sim.mjs'
import {BINARY_CMD_BYTES, controls, decodeBinaryCommand, encodeFrame, parseCommand, parseHello, teamFrames, tick, flightTick} from './network-wire.mjs'

const roomsPerShard = 2
const inputBurst = 60
const inputsPerSecond = 48
const lateReason = 'Match nearly over. Try again.'

// WebSocket clients cannot inspect the body of a failed HTTP upgrade.
function rejected(reason) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.send(JSON.stringify(['error', reason]))
  server.close(1000, reason)
  return new Response(null, {status: 101, webSocket: client})
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/auth/')) return authRequest(request,env)
    if (url.pathname === '/monitor' || url.pathname.startsWith('/telemetry/')) {
      return telemetryRequest(request, env)
    }
    if (!url.pathname.startsWith('/battle/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status: 404})
    }
    const room = url.pathname.slice('/battle/'.length)
    if (!validRoom(room)) return new Response('Invalid room', {status: 400})
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', {status: 426})
    }
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden', {status: 403})
    return route(request, env, room, rejected)
  }
}

export class BattleRoom extends DurableObject {
  matches = new Map()

  // Each ticket expires within five seconds, covering an upgrade racing logout.
  revoked = new Map()

  revoke(session) {
    this.revoked.set(session, Date.now() + 5000)
    for (const match of this.matches.values()) {
      for (const hold of match.sessions.values()) {
        if (hold.pilot.session === session) match.drop(hold, 'Sign in again')
      }
    }
    this.prune()
  }

  prune() {
    const now = Date.now()
    for (const [id, expiry] of this.revoked) if (expiry <= now) this.revoked.delete(id)
  }

  fetch(request) {
    this.prune()
    const pilot = readEntry(request)
    if (!pilot || this.revoked.has(pilot.session)) return new Response(null, {status: 401})
    const url = new URL(request.url)
    const name = url.pathname.slice('/battle/'.length)
    const initial = parseJoin(url)
    if (!validRoom(name) || initial === false || (initial === null && isClash(name))) {
      return new Response(null, {status: 400})
    }
    if (initial && !validTag(pilot.binding)) return new Response(null, {status: 401})
    let match = this.matches.get(name)
    if (!match) {
      if (this.matches.size >= roomsPerShard) return new Response(null, {status: 429})
      match = new MatchRoom(name, () => this.matches.delete(name))
      this.matches.set(name, match)
    }
    return match.open(pilot, initial)
  }
}



// Each room is intentionally transient. A standard socket keeps the live
// simulation in memory. No timers, storage writes or bot-only battles remain
// when the final player leaves.
class MatchRoom {
  constructor(name, onEmpty) {
    this.name = name
    this.tick = isFlight(name) ? flightTick : tick
    this.inputRate = isFlight(name) ? 75 : inputsPerSecond
    this.onEmpty = onEmpty
  }

  sessions = new Map()
  slots = Array(capacity).fill(null)
  state = null
  publishedDamage = []
  timer
  nextTick = 0

  open(pilot, initial) {
    for (const hold of this.sessions.values()) {
      if (hold.pilot.id === pilot.id) return new Response(null, {status: 423})
    }
    if (!canJoin(this.name, this.state, this.sessions.size)) return new Response(null, {status: 409})
    const [client, socket] = Object.values(new WebSocketPair())
    const session = {pilot, socket, id: -1, tokens: inputBurst, last: Date.now(), ack: 0}
    this.sessions.set(socket, session)
    if (!initial) session.handshake = setTimeout(() => this.drop(session, 'Join timed out'), 5000)
    socket.accept()
    socket.addEventListener('message', event => this.message(session, event.data))
    socket.addEventListener('close', () => this.drop(session))
    socket.addEventListener('error', () => this.drop(session, 'Connection lost'))
    if (initial) this.admit(session, initial.role, Date.now(), true)
    return new Response(null, {status: 101, webSocket: client})
  }

  drop(session, reason = '') {
    if (!this.sessions.delete(session.socket)) return
    clearTimeout(session.handshake)
    if (session.id !== -1) {
      this.slots[session.id] = null
      if (this.slots.some(Boolean)) leave(this.state, session.id)
      else {
        clearTimeout(this.timer)
        this.state = null
        this.publishedDamage = []
      }
    }
    if (!this.sessions.size) this.onEmpty()
    try {
      session.socket.close(reason ? 1008 : 1000, reason)
    } catch {
      // A failed transport can already be closed.
    }
  }

  message(session, data) {
    if (!this.sessions.has(session.socket)) return
    const now = Date.now()
    if (session.pilot.expiresAt <= now) return this.drop(session, 'Sign in again')
    session.tokens = Math.min(inputBurst, session.tokens + (now - session.last) * this.inputRate / 1000) - 1
    session.last = now
    if (session.tokens < 0) return this.drop(session, 'Input limit exceeded')
    if (typeof data !== 'string') {
      if (session.id === -1 || !(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) ||
          data.byteLength !== BINARY_CMD_BYTES) {
        return this.drop(session, 'Input limit exceeded')
      }
      const command = decodeBinaryCommand(data)
      if (this.state.shared) session.binary = true
      if (command) session.receipts.note(command)
      if (!command || !session.controls.receive(command, now)) this.drop(session, 'Invalid command')
      return
    }
    if (data.length > 256) {
      return this.drop(session, 'Input limit exceeded')
    }
    let value
    try {
      value = JSON.parse(data)
    } catch {
      return this.drop(session, 'Invalid message')
    }
    if (session.id === -1) {
      const hello = parseHello(value)
      if (!hello) return this.reject(session, 'Invalid pilot or outdated client')
      return this.admit(session, hello.role, now, false)
    }
    // A new client still sends one hello so an old worker can accept it.
    if (session.echo != null && firstEcho(session, value)) return
    if (session.binary) return this.drop(session, 'Invalid command')
    const command = parseCommand(value)
    if (command) session.receipts.note(command)
    if (!command || !session.controls.receive(command, now)) this.drop(session, 'Invalid command')
  }

  admit(session, role, now, fast) {
    if (this.sessions.get(session.socket) !== session || session.id !== -1) return
    const {pilot} = session
    if (pilot.expiresAt <= now) return this.drop(session, 'Sign in again')
    if (![0,1,2].includes(role)) return this.reject(session, 'Invalid role')
    // A reservation can straddle the time or score cutoff. Exclude its
    // own hold when rechecking the tenth seat.
    if (!canJoin(this.name, this.state, this.sessions.size - 1)) return this.reject(session, lateReason)
    clearTimeout(session.handshake)
    if (!this.state) {
      const mode = isFlight(this.name) ? (isPvp(this.name) ? 'pvp' : 'shared-flight')
        : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : undefined
      this.state = createMatch(mode)
      this.nextTick = now + this.tick * 1000
      this.schedule()
    }
    const id = this.state.shared ? this.slots.indexOf(null) : chooseSeat(this.state.players, role)
    join(this.state, id, role, pilot.name)
    session.id = id
    session.controls = controls(this.state.players[id])
    session.receipts = shotReceipts()
    this.slots[id] = session
    if (fast) session.echo = role
    const colo = ingressColo(pilot.colo)
    this.send(session, JSON.stringify(fast ? ['ready', id, colo, pilot.binding] : ['ready', id]))
    if (this.slots[id] !== session) return
    // Send the complete damage ledger without replaying impact effects.
    const initial = encodeFrame({...this.state, events: []})
    this.send(session, '[0,' + initial + ']')
  }

  reject(session, reason) {
    this.send(session, JSON.stringify(['error', reason]))
    this.drop(session, reason)
  }

  schedule() {
    this.timer = setTimeout(() => this.run(), Math.max(1, Math.ceil(this.nextTick - Date.now())))
  }

  run() {
    const now = Date.now()
    for (const s of this.sessions.values()) {
      if (s.pilot.expiresAt <= now) this.drop(s, 'Sign in again')
      else if (now - s.last > 12000) this.drop(s, 'Connection timed out')
    }
    if (!this.state) return
    // Do not let a delayed timer create an unbounded simulation catch-up loop.
    const stepMs = this.tick * 1000
    let advanced = 0
    while (now >= this.nextTick && advanced < 4) {
      const inputs = this.slots.map(s => {
        if (!s) return null
        const input = s.controls.sample(now)
        s.ack = input.seq
        return input
      })
      const start = this.state.events.length
      step(this.state, inputs, this.tick)
      for (const s of this.slots) {
        if (s) s.receipts.sample(inputs[s.id], this.state, s.id, start)
      }
      this.nextTick += stepMs
      advanced++
      if (this.state.winner !== null) break
    }
    if (this.nextTick <= now) this.nextTick = now + stepMs
    if (advanced) {
      // The first snapshot stays JSON. A binary command opts that seat into
      // compact updates. Encode only the formats in use, once per room tick.
      const binary = this.slots.some(s => s?.binary)
        ? encodeBinaryFrame(this.state, undefined, damageChanges(this.state.damageChunks, this.publishedDamage)) : null
      const frames = !binary || this.slots.some(s => s && !s.binary)
        ? teamFrames(this.state, this.publishedDamage) : null
      this.publishedDamage = this.state.damageChunks
      const ended = this.state.winner !== null
      this.state.events.length = 0
      if (ended && isPublicRoom(this.name)) {
        for (const s of this.sessions.values()) if (s.id === -1) this.reject(s, lateReason)
      }
      for (const s of this.slots) {
        if (!s) continue
        if (s.binary) this.send(s, s.receipts.packet(binary, s.ack))
        else {
          const frame = frames[this.state.shared ? 0 : this.state.players[s.id].team]
          this.send(s, '[' + s.ack + ',' + frame + s.receipts.tail() + ']')
        }
        if (ended) this.drop(s)
      }
    }
    if (this.state) this.schedule()
  }

  send(session, value) {
    const socket = session.socket
    if (socket.bufferedAmount > 128 * 1024) return this.drop(session, 'Network too slow')
    try {
      socket.send(value)
    } catch {
      this.drop(session, 'Connection lost')
    }
  }
}
