import {damageChanges} from './network-damage.mjs'
import {encodeBinaryFrame} from './network-binary.mjs'
import {authRequest,readEntry} from './auth.mjs'
import {telemetryRequest} from './telemetry.mjs'
import {handleAnalyticsRequest} from './analytics-server.mjs'
import {createRequestLog} from './request-log.mjs'
import {validTag} from './auth-binding.mjs'
import {firstEcho, ingressColo, parseJoin} from './network-fast.mjs'
import {probeStub, route} from './network-route.mjs'
import {lobbyRoomsRequest} from './lobby-api.mjs'
import {parsePublicShard, validRegion} from './network-regions.mjs'
import {shotReceipts} from './network-receipts.mjs'
import {sandboxLimits} from './world-config.mjs'
import {createWorldDamage} from './world-damage.mjs'
import {createInterestManager} from './world-interest.mjs'
export {PilotAccounts} from './auth-accounts.mjs'
import {canJoin, chooseSeat, isPvp, isFlight, isClash, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {DurableObject} from 'cloudflare:workers'
import {createMatch, join, leave, step} from './sim.mjs'
import {BINARY_CMD_BYTES, controls, decodeBinaryCommand, encodeFrame, parseCommand, parseHello, teamFrames, tick, flightTick} from './network-wire.mjs'

const roomsPerShard = 2
const inputBurst = 60
const inputsPerSecond = 48
const lateReason = 'Match nearly over. Try again.'
const outdatedReason = 'Invalid pilot or outdated client'

// WebSocket clients cannot inspect the body of a failed HTTP upgrade.
function rejected(reason) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.send(JSON.stringify(['error', reason]))
  server.close(1000, reason)
  return new Response(null, {status: 101, webSocket: client})
}
const requestLog = createRequestLog()
export default {
  async fetch(request, env, ctx) {
    const started = Date.now()
    const url = new URL(request.url)
    let response
    try {
      if (url.pathname.startsWith('/auth/')) response = await authRequest(request, env)
      else if (url.pathname === '/api/analytics') response = await handleAnalyticsRequest(request, env, ctx)
      else if (url.pathname === '/monitor' || url.pathname.startsWith('/telemetry/')) {
        response = await telemetryRequest(request, env)
      } else if (url.pathname === '/battle/rooms') {
        response = await lobbyRoomsRequest(request, env)
      } else if (url.pathname === '/battle/probe') {
        if (request.method !== 'GET' || request.headers.has('Upgrade')) {
          response = new Response('Method not allowed', {status: 405})
        } else {
          const fetchSite = request.headers.get('Sec-Fetch-Site')
          if (fetchSite && fetchSite !== 'same-origin') response = new Response('Forbidden', {status: 403})
          else {
            const region = url.searchParams.get('r')
            if (!validRegion(region) || [...url.searchParams.keys()].length !== 1) {
              response = new Response('Invalid region', {status: 400})
            } else {
              try {
                response = await probeStub(request, env, region).fetch(
                  new Request('https://probe.internal/probe', {headers: {'X-Arena-Probe': '1'}})
                )
              } catch {
                console.warn({event: 'probe_failed', region})
                response = new Response(null, {status: 503, headers: {'Cache-Control': 'no-store'}})
              }
            }
          }
        }
      } else if (!url.pathname.startsWith('/battle/')) {
        if (env.ASSETS) {
          try {
            response = await env.ASSETS.fetch(request)
          } catch {
            console.warn({event: 'assets_fetch_failed', path: url.pathname.slice(0, 64)})
            response = new Response('Service temporarily unavailable', {status: 503, headers: {'Cache-Control': 'no-store'}})
          }
        } else {
          response = new Response('Not found', {status: 404})
        }
      } else {
        const room = url.pathname.slice('/battle/'.length)
        if (!validRoom(room)) response = new Response('Invalid room', {status: 400})
        else if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
          response = new Response('WebSocket required', {status: 426})
        } else if (request.headers.get('Origin') !== url.origin) response = new Response('Forbidden', {status: 403})
        else response = await route(request, env, room, rejected)
      }
      requestLog.record(request, url, response, started, ctx)
      return response
    } catch (err) {
      console.error({
        event: 'studio_worker_exception',
        path: url.pathname.slice(0, 64),
        name: String(err?.name || 'Error').slice(0, 48),
        message: String(err?.message || err).slice(0, 160)
      })
      response = url.pathname.startsWith('/battle/') && request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
        ? rejected('Server temporarily unavailable. Try again.')
        : new Response('Service temporarily unavailable', {status: 503, headers: {'Cache-Control': 'no-store'}})
      requestLog.record(request, url, response, started, ctx)
      return response
    }
  }
}

export class BattleRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.ctx = ctx
    this.env = env
  }

  matches = new Map()
  shardKey = ''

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

  // Internal GM Live Ops RPCs (never exposed via HTTP fetch).
  gmSnapshot() {
    const matches = []
    for (const match of this.matches.values()) {
      const players = []
      for (const s of match.sessions.values()) {
        if (s.id !== -1) {
          players.push({
            id: s.id,
            handle: s.pilot.id,
            name: s.pilot.name,
            colo: s.pilot.colo || '',
            region: s.pilot.region || '',
            joinedAt: s.joinedAt || s.last
          })
        }
      }
      const mode = match.flight ? (isPvp(match.name) ? 'pvp' : 'flight')
        : isClash(match.name) ? 'clash' : isRelay(match.name) ? 'relay' : 'deck'
      const damagedChunks = match.state?.damageChunks?.length ?? 0
      matches.push({
        room: match.name,
        mode,
        occupied: match.sessions.size,
        softCap: match.softCap,
        hardCap: match.hardCap,
        damagedChunks,
        damagePct: Math.min(100, Math.round((damagedChunks / 500) * 100)),
        players
      })
    }
    return { shard: this.shardKey, matches }
  }

  gmKick(target, reason = 'Removed by GM') {
    let kicked = 0
    const cleanReason = String(reason || 'Removed by GM').slice(0, 120)
    for (const match of this.matches.values()) {
      for (const hold of [...match.sessions.values()]) {
        if (hold.pilot.id === target || hold.pilot.session === target) {
          match.send(hold, JSON.stringify(['error', cleanReason]))
          match.drop(hold, cleanReason)
          kicked++
        }
      }
    }
    return { kicked }
  }

  gmResetWorld(roomName) {
    const match = this.matches.get(roomName)
    if (!match || !match.state) return { ok: false, error: 'not_found' }
    match.state.damageChunks = []
    if (match.ledger) match.ledger.persist([], Date.now(), true)
    match.reportPresence?.(true)
    return { ok: true, room: roomName }
  }

  gmDrain(roomName, reason = 'Server maintenance') {
    let dropped = 0
    const cleanReason = String(reason || 'Server maintenance').slice(0, 120)
    const targets = roomName ? [this.matches.get(roomName)].filter(Boolean) : [...this.matches.values()]
    for (const match of targets) {
      for (const hold of [...match.sessions.values()]) {
        match.send(hold, JSON.stringify(['error', cleanReason]))
        match.drop(hold, cleanReason)
        dropped++
      }
    }
    return { dropped }
  }

  gmBroadcast(message) {
    const clean = String(message || '').trim().slice(0, 160)
    if (!clean) return { delivered: 0 }
    let delivered = 0
    const frame = JSON.stringify(['notice', clean])
    for (const match of this.matches.values()) {
      for (const hold of match.sessions.values()) {
        if (hold.id !== -1) {
          match.send(hold, frame)
          delivered++
        }
      }
    }
    return { delivered }
  }

  prune() {
    const now = Date.now()
    for (const [id, expiry] of this.revoked) if (expiry <= now) this.revoked.delete(id)
  }

  fetch(request) {
    try {
      const url = new URL(request.url)
      if (url.pathname === '/probe' && request.headers.get('X-Arena-Probe') === '1') {
        return new Response(null, {status: 204, headers: {'Cache-Control': 'no-store'}})
      }
      this.prune()
      const pilot = readEntry(request)
      if (!pilot || this.revoked.has(pilot.session)) return new Response(null, {status: 401})
      const name = url.pathname.slice('/battle/'.length)
      const flight = isFlight(name)
      const initial = parseJoin(url, flight)
      if (!validRoom(name) || initial === false || (initial === null && isClash(name))) {
        return new Response(null, {status: 400})
      }
      if (initial && !validTag(pilot.binding)) return new Response(null, {status: 401})
      if (pilot.shard && !this.shardKey) this.shardKey = pilot.shard
      let match = this.matches.get(name)
      if (!match) {
        if (this.matches.size >= roomsPerShard) return new Response(null, {status: 429})
        const limits = sandboxLimits(name, this.env)
        match = new MatchRoom(name, () => this.matches.delete(name), {
          limits,
          ctx: this.ctx,
          env: this.env,
          shardKey: this.shardKey,
          origin: pilot.origin
        })
        this.matches.set(name, match)
      }
      return match.open(pilot, initial)
    } catch (err) {
      console.error({
        event: 'battle_room_exception',
        name: String(err?.name || 'Error').slice(0, 48),
        message: String(err?.message || err).slice(0, 160)
      })
      return new Response(null, {status: 503, headers: {'Cache-Control': 'no-store'}})
    }
  }
}



// Legacy competitive rooms are strictly transient. Shared open worlds persist
// their destruction ledger off-tick via SQLite so damage and gradual repair
// survive empty intervals, eviction and reentry.
class MatchRoom {
  constructor(name, onEmpty, opts = {}) {
    this.name = name
    this.flight = isFlight(name)
    this.limits = opts.limits ?? sandboxLimits(name, opts.env)
    this.softCap = this.limits.soft
    this.hardCap = this.limits.hard
    this.openWorld = this.limits.openWorld
    this.ctx = opts.ctx
    this.env = opts.env
    this.tick = this.flight ? flightTick : tick
    this.inputRate = this.flight ? 75 : inputsPerSecond
    this.onEmpty = onEmpty
    this.slots = Array(this.hardCap).fill(null)
    this.shardKey = opts.shardKey || ''
    this.origin = opts.origin || 'https://sd-gundam-studio.tomtang3.ai'
    this.ledger = this.flight ? createWorldDamage(this.ctx?.storage, name, this.env) : null
    this.interest = this.openWorld ? createInterestManager(this.hardCap) : null
    this.presenceTimer = null
    this.lastPresenceAt = 0
  }

  sessions = new Map()
  state = null
  publishedDamage = []
  timer
  persistTimer
  nextTick = 0

  reportPresence(immediate = false) {
    if (!this.env?.PILOTS || !this.shardKey) return
    const push = () => {
      this.presenceTimer = null
      this.lastPresenceAt = Date.now()
      const mode = this.flight ? (isPvp(this.name) ? 'pvp' : 'flight')
        : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : 'deck'
      let region = 'apac'
      for (const s of this.sessions.values()) { if (s.pilot?.region) { region = s.pilot.region; break } }
      const damaged = this.state?.damageChunks?.length ?? 0
      const info = {
        shard: this.shardKey,
        room: this.name,
        mode,
        region,
        players: this.sessions.size,
        softCap: this.softCap,
        hardCap: this.hardCap,
        damagePct: Math.min(100, Math.round((damaged / 500) * 100))
      }
      try {
        const ns = this.env.PILOTS
        const stub = ns.get(ns.idFromName('accounts/' + this.origin), {locationHint: 'apac'})
        const p = stub.gmNoteRoom?.(info)
        if (p && typeof p.catch === 'function') p.catch(() => {})
        if (p && typeof this.ctx?.waitUntil === 'function') this.ctx.waitUntil(p)
      } catch {}
    }
    if (immediate) {
      if (this.presenceTimer) { clearTimeout(this.presenceTimer); this.presenceTimer = null }
      push()
      return
    }
    if (!this.presenceTimer) this.presenceTimer = setTimeout(push, 2000)
  }

  admissionLimit(pilot) {
    if (!this.openWorld) return this.hardCap
    if (pilot.follow || pilot.admission === 'follow' || pilot.admission === 'hard' || !isPublicRoom(this.name)) {
      return this.hardCap
    }
    return this.softCap
  }

  open(pilot, initial) {
    for (const hold of this.sessions.values()) {
      if (hold.pilot.id === pilot.id) return new Response(null, {status: 423})
    }
    const occupied = this.sessions.size
    if (!canJoin(this.name, this.state, occupied, this.hardCap)) {
      return new Response(null, {status: 409, headers: {'X-Room-Full': 'hard'}})
    }
    const limit = this.admissionLimit(pilot)
    if (occupied >= limit) {
      return new Response(null, {status: 409, headers: {'X-Room-Full': 'soft'}})
    }
    if (this.openWorld && initial && !initial.openWorld) {
      return rejected(outdatedReason)
    }
    const [client, socket] = Object.values(new WebSocketPair())
    const session = {
      pilot, socket, id: -1, tokens: inputBurst, last: Date.now(), ack: 0,
      openWorld: !!initial?.openWorld, view: null
    }
    this.sessions.set(socket, session)
    if (!initial) session.handshake = setTimeout(() => this.drop(session, 'Join timed out'), 5000)
    socket.accept()
    socket.addEventListener('message', event => this.message(session, event.data))
    socket.addEventListener('close', () => this.drop(session))
    socket.addEventListener('error', () => this.drop(session, 'Connection lost'))
    if (initial) this.admit(session, initial.role, Date.now(), true)
    return new Response(null, {status: 101, webSocket: client})
  }

  schedulePersist() {
    if (!this.ledger || !this.ledger.dirty || this.persistTimer) return
    const delay = this.ledger.config.persistDebounceMs
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined
      if (this.state && this.ledger.dirty) this.ledger.persist(this.state.damageChunks, Date.now())
    }, delay)
  }

  flushPersistAsync(damageChunks) {
    if (!this.ledger || !this.ledger.dirty) return
    clearTimeout(this.persistTimer)
    this.persistTimer = undefined
    const snapshot = damageChunks.slice()
    const task = Promise.resolve().then(() => {
      this.ledger.persist(snapshot, Date.now(), true)
    })
    if (typeof this.ctx?.waitUntil === 'function') this.ctx.waitUntil(task)
  }

  drop(session, reason = '') {
    if (!this.sessions.delete(session.socket)) return
    clearTimeout(session.handshake)
    if (session.id !== -1) {
      this.slots[session.id] = null
      if (this.slots.some(Boolean)) leave(this.state, session.id)
      else {
        clearTimeout(this.timer)
        clearTimeout(this.persistTimer)
        this.persistTimer = undefined
        if (this.state && this.ledger) this.flushPersistAsync(this.state.damageChunks)
        this.state = null
        this.publishedDamage = []
      }
    }
    if (!this.sessions.size) {
      this.reportPresence(true)
      this.onEmpty()
    } else this.reportPresence(false)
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
      if (this.state.shared) {
        session.binary = true
        if (this.interest && !session.view) session.view = this.interest.createView()
      }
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
      if (!hello || this.openWorld) return this.reject(session, outdatedReason)
      return this.admit(session, hello.role, now, false)
    }
    // Client-requested full open-world resync after sequence gap.
    if (Array.isArray(value) && value.length === 1 && value[0] === 'resync' && this.interest && session.view) {
      this.interest.requestResync(session.view)
      return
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
    // own hold when rechecking capacity.
    if (!canJoin(this.name, this.state, this.sessions.size - 1, this.hardCap)) return this.reject(session, lateReason)
    clearTimeout(session.handshake)
    if (!this.state) {
      const mode = this.flight ? (isPvp(this.name) ? 'pvp' : 'shared-flight')
        : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : undefined
      this.state = createMatch(mode, Math.random(), this.hardCap)
      if (this.ledger) {
        this.state.damageChunks = this.ledger.load(now)
        this.publishedDamage = this.state.damageChunks
        if (this.ledger.dirty) this.schedulePersist()
      }
      this.nextTick = now + this.tick * 1000
      this.schedule()
    }
    const id = this.state.shared ? this.slots.indexOf(null) : chooseSeat(this.state.players, role)
    if (id < 0 || id >= this.slots.length) return this.reject(session, 'Room full')
    join(this.state, id, role, pilot.name)
    session.id = id
    session.joinedAt = now
    session.controls = controls(this.state.players[id])
    session.receipts = shotReceipts()
    this.slots[id] = session
    this.reportPresence(this.sessions.size === 1)
    if (fast) session.echo = role
    const colo = ingressColo(pilot.colo)
    const parsedShard = isPublicRoom(this.name) ? parsePublicShard(this.shardKey) : null
    const readyMsg = !fast
      ? ['ready', id]
      : session.openWorld
        ? ['ready', id, colo, pilot.binding, {
            hard: this.hardCap,
            soft: this.softCap,
            follow: pilot.followCode ?? null,
            ...(pilot.region && { region: pilot.region }),
            ...(parsedShard && { slot: parsedShard.slot + 1 })
          }]
        : ['ready', id, colo, pilot.binding]
    this.send(session, JSON.stringify(readyMsg))
    if (this.slots[id] !== session) return
    // Send the complete damage ledger without replaying impact effects.
    const initial = encodeFrame({...this.state, events: []}, undefined, damageChanges(this.state.damageChunks, [], !!this.state.shared))
    this.send(session, '[0,' + initial + ']')
    if (this.slots[id] !== session) return
    if (session.openWorld && this.state.shared && this.interest) {
      session.binary = true
      session.view = this.interest.createView()
    }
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
    const idleLimit = this.flight ? 30000 : 12000
    for (const s of this.sessions.values()) {
      if (s.pilot.expiresAt <= now) this.drop(s, 'Sign in again')
      else if (now - s.last > idleLimit) this.drop(s, 'Connection timed out')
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
      if (this.ledger) {
        const damaged = this.ledger.noteDamage(this.state.damageChunks, now)
        const repaired = this.ledger.stepRepair(this.state, now)
        if (damaged || repaired) this.schedulePersist()
      }
      const allowRepair = !!this.state.shared
      const needLegacyBinary = !this.interest && this.slots.some(s => s?.binary)
      const needInterest = !!this.interest && this.slots.some(s => s?.binary)
      const needJson = this.slots.some(s => s && !s.binary)
      const binary = needLegacyBinary
        ? encodeBinaryFrame(this.state, undefined, damageChanges(this.state.damageChunks, this.publishedDamage, allowRepair))
        : null
      if (needInterest) this.interest.prepare(this.state)
      const frames = needJson ? teamFrames(this.state, this.publishedDamage) : null
      this.publishedDamage = this.state.damageChunks
      const ended = this.state.winner !== null
      if (ended && isPublicRoom(this.name)) {
        for (const s of this.sessions.values()) if (s.id === -1) this.reject(s, lateReason)
      }
      for (const s of this.slots) {
        if (!s) continue
        if (s.binary && this.interest && s.view) {
          const owFrame = this.interest.buildFrame(s.view, s.id, this.state)
          if (owFrame) this.send(s, s.receipts.packet(owFrame, s.ack))
        } else if (s.binary) {
          this.send(s, s.receipts.packet(binary, s.ack))
        } else {
          const frame = frames[this.state.shared ? 0 : this.state.players[s.id].team]
          this.send(s, '[' + s.ack + ',' + frame + s.receipts.tail() + ']')
        }
        if (ended) this.drop(s)
      }
      if (this.state) this.state.events.length = 0
    }
    if (this.sessions.size > 0 && now - this.lastPresenceAt >= 60_000) {
      this.reportPresence(false)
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
