import {authRequest,roomEntry,readEntry} from './auth.mjs'
export {PilotAccounts} from './auth-accounts.mjs'
import {canJoin, capacity, chooseSeat, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {DurableObject} from 'cloudflare:workers'
import {createMatch, join, leave, step} from './sim.mjs'
import {controls, encodeFrame, parseCommand, parseHello, teamFrames, tick} from './network-wire.mjs'

const deckRooms = 8
const relayRooms = 4
const privateShards = 8
const roomsPerShard = 2
const inputBurst = 60
const inputsPerSecond = 48
const lateReason = 'Match nearly over. Try again.'

// A link always routes to a single shard. Trying another shard on overflow
// could split friends who use the same link into different matches.
async function privateKey(room) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(room))
  return 'invite/' + (new Uint8Array(digest)[0] % privateShards)
}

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
    if (!url.pathname.startsWith('/battle/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status: 404})
    }
    const room = url.pathname.slice('/battle/'.length)
    if (!validRoom(room)) return new Response('Invalid room', {status: 400})
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', {status: 426})
    }
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden', {status: 403})
    const enter = async key => {
      const entry = await roomEntry(request, env, key)
      if (entry instanceof Response) return entry
      const result = await env.ROOMS.get(env.ROOMS.idFromName(key), {locationHint:'apac'}).fetch(entry)
      return result.status === 423 ? rejected('Already playing') : result
    }
    if (!isPublicRoom(room)) {
      const result = await enter(await privateKey(room))
      if (result.status === 429) return rejected('Friend rooms are busy. Try again.')
      if (result.status === 409) return rejected('Room full')
      return result
    }
    const relay = isRelay(room)
    const limit = relay ? relayRooms : deckRooms
    const pool = relay ? 'relay/' : 'public/'
    for (let i = 0; i < limit; i++) {
      const result = await enter(pool + i)
      if (result.status !== 409) return result
    }
    return rejected('All matches are busy')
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
    const name = new URL(request.url).pathname.slice('/battle/'.length)
    if (!validRoom(name)) return new Response(null, {status: 400})
    let match = this.matches.get(name)
    if (!match) {
      if (this.matches.size >= roomsPerShard) return new Response(null, {status: 429})
      match = new MatchRoom(name, () => this.matches.delete(name))
      this.matches.set(name, match)
    }
    return match.open(pilot)
  }
}

const stepMs = tick * 1000

// Each room is intentionally transient. A standard socket keeps the live
// simulation in memory. No timers, storage writes or bot-only battles remain
// when the final player leaves.
class MatchRoom {
  constructor(name, onEmpty) {
    this.name = name
    this.onEmpty = onEmpty
  }

  sessions = new Map()
  slots = Array(capacity).fill(null)
  state = null
  publishedDamage = []
  timer
  nextTick = 0

  open(pilot) {
    for (const hold of this.sessions.values()) {
      if (hold.pilot.id === pilot.id) return new Response(null, {status: 423})
    }
    if (!canJoin(this.name, this.state, this.sessions.size)) return new Response(null, {status: 409})
    const [client, socket] = Object.values(new WebSocketPair())
    const session = {pilot, socket, id: -1, tokens: inputBurst, last: Date.now(), ack: 0}
    this.sessions.set(socket, session)
    session.handshake = setTimeout(() => this.drop(session, 'Join timed out'), 5000)
    socket.accept()
    socket.addEventListener('message', event => this.message(session, event.data))
    socket.addEventListener('close', () => this.drop(session))
    socket.addEventListener('error', () => this.drop(session, 'Connection lost'))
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
    session.tokens = Math.min(inputBurst, session.tokens + (now - session.last) * inputsPerSecond / 1000) - 1
    session.last = now
    if (session.tokens < 0 || typeof data !== 'string' || data.length > 256) {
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
      // A reservation can straddle the time or score cutoff. Exclude
      // this socket's own hold when rechecking the tenth seat.
      if (!canJoin(this.name, this.state, this.sessions.size - 1)) {
        return this.reject(session, lateReason)
      }
      clearTimeout(session.handshake)
      if (!this.state) {
        this.state = createMatch(isRelay(this.name) ? 'relay' : undefined)
        this.nextTick = now + stepMs
        this.schedule()
      }
      const id = chooseSeat(this.state.players, hello.role)
      join(this.state, id, hello.role, session.pilot.name)
      session.id = id
      session.controls = controls(this.state.players[id])
      this.slots[id] = session
      // Render the pilot immediately even when the first physics step is
      // waiting on a busy event loop. Include every damaged wall, without
      // replaying any of the effects or altering the existing room baseline.
      const initial = encodeFrame({...this.state, events: []})
      this.send(session, JSON.stringify(['ready', id]))
      if (this.slots[id]) this.send(session, '[0,' + initial + ']')
      return
    }
    const command = parseCommand(value)
    if (!command || !session.controls.receive(command, now)) this.drop(session, 'Invalid command')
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
    let advanced = 0
    while (now >= this.nextTick && advanced < 4) {
      const inputs = this.slots.map(s => {
        if (!s) return null
        const input = s.controls.sample(now)
        s.ack = input.seq
        return input
      })
      step(this.state, inputs, tick)
      this.nextTick += stepMs
      advanced++
      if (this.state.winner !== null) break
    }
    if (this.nextTick <= now) this.nextTick = now + stepMs
    if (advanced) {
      const frames = teamFrames(this.state, this.publishedDamage)
      this.publishedDamage = this.state.damageChunks
      const ended = this.state.winner !== null
      this.state.events.length = 0
      if (ended && isPublicRoom(this.name)) {
        for (const s of this.sessions.values()) if (s.id === -1) this.reject(s, lateReason)
      }
      for (const s of this.slots) {
        if (!s) continue
        const frame = frames[this.state.players[s.id].team]
        this.send(s, '[' + s.ack + ',' + frame + ']')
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
