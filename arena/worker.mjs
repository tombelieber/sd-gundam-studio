import {damageChanges} from './network-damage.mjs'
import {encodeBinaryFrame} from './network-binary.mjs'
import {authRequest,readEntry} from './auth.mjs'
import {telemetryRequest} from './telemetry.mjs'
import {handleAnalyticsRequest} from './analytics-server.mjs'
import {feedbackRequest} from './feedback.mjs'
import {replayRequest} from './replay-api.mjs'
import {createReplayRecorder} from './replay-recorder.mjs'
import {createRequestLog} from './request-log.mjs'
import {handleHk3dRequest} from './hk3d-proxy.mjs'
import {validTag} from './auth-binding.mjs'
import {firstEcho, ingressColo, parseJoin} from './network-fast.mjs'
import {probeStub, route} from './network-route.mjs'
import {lobbyRoomsRequest} from './lobby-api.mjs'
import {normalizeCountry, parsePublicShard, resolveCountry, validRegion} from './network-regions.mjs'
import {shotReceipts} from './network-receipts.mjs'
import {sandboxLimits} from './world-config.mjs'
import {createWorldDamage} from './world-damage.mjs'
import {createInterestManager} from './world-interest.mjs'
import {createOpenWorldPopulation} from './openworld-roster.mjs'
import {handleMediaRange, isRangeMediaPath} from './media-range.mjs'
import {releaseSharedRoadPrimitives} from './road-vehicle-layout.mjs'
import {prewarmStaticProps} from './static-props.mjs'
import {prewarmDynamicDestructibles} from './dynamic-destructibles.mjs'
import {prewarmRoadCraters} from './road-craters.mjs'
import {prewarmShoreStems} from './shore-stems.mjs'
import {ensureSimWasmSync} from './sim-wasm-host.mjs'
export {PilotAccounts} from './auth-accounts.mjs'
import {canJoin, chooseSeat, isPvp, isFlight, isClash, isPublicRoom, isRelay, validRoom} from './network-admission.mjs'
import {DurableObject} from 'cloudflare:workers'
import {applyUnitSwap, createMatch, evaluateTeamUps, join, leave, setPilotLag, step} from './sim.mjs'
import {assignBotUnits} from './bots.mjs'
import {isValidPlayableUnit} from './unit-kit-resolver.mjs'
import {createLagComp, evictPilot, recordPilot, recordWorld, setPilotRtt} from './lag-comp.mjs'
import {
  BINARY_CMD_BYTES, BINARY_CMD_EX_BYTES, EMOTE_DURATION_MS, arenaTick, clampPing, controls,
  decodeBinaryCommand, encodeFrame, isValidEmote, parseCommand, parseHello, sanitizeChatText,
  sanitizeEmoteExtra, teamFrames
} from './network-wire.mjs'

const roomsPerShard = 2
const inputBurst = 180
const inputsPerSecond = 75
const controlBurst = 24
const controlRate = 12
const socialBurst = 4
const socialRefillMs = 1500
const staleSeatMs = 2000
const RECONNECT_SEAT_TTL_MS = 25000
const RECONNECT_SEAT_MAX = 128
const nonRecoverableDropReasons = new Set([
  'Sign in again', 'Input limit exceeded', 'Invalid command',
  'Invalid message', 'Server maintenance'
])
const lateReason = 'Match nearly over. Try again.'
const outdatedReason = 'Invalid pilot or outdated client'
const loggedDrops = new Set([
  'Input limit exceeded', 'Invalid command', 'Invalid message',
  'Network too slow', 'Connection timed out', 'Connection lost'
])

function wrapRoomsWithCountry(env, country) {
  const rooms = env.ROOMS
  return {
    ...env,
    ROOMS: {
      idFromName: name => rooms.idFromName(name),
      get(id, options) {
        const stub = options !== undefined ? rooms.get(id, options) : rooms.get(id)
        return {
          fetch(req, init) {
            const headers = new Headers(req.headers)
            headers.delete('X-Pilot-Country')
            if (country) headers.set('X-Pilot-Country', country)
            const next = new Request(req.url, {method: req.method, headers})
            if (req.cf) Object.defineProperty(next, 'cf', {value: req.cf})
            return init !== undefined ? stub.fetch(next, init) : stub.fetch(next)
          }
        }
      }
    }
  }
}

// WebSocket clients cannot inspect the body of a failed HTTP upgrade.
function rejected(reason) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.send(JSON.stringify(['error', reason]))
  server.close(1000, reason)
  return new Response(null, {status: 101, webSocket: client})
}
const APPLE_TOUCH_ICON_RE = /^\/apple-touch-icon(?:-\d+x\d+)?(?:-precomposed)?\.png$/

function resolveAssetAlias(pathname, method) {
  if (method !== 'GET' && method !== 'HEAD') return null
  if (pathname === '/play/icon-192.png' || APPLE_TOUCH_ICON_RE.test(pathname)) return '/icon-192.png'
  if (pathname === '/play/icon-512.png') return '/icon-512.png'
  return null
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
      else if (url.pathname === '/api/feedback') response = await feedbackRequest(request, env, ctx)
      else if (url.pathname.startsWith('/api/replays/')) response = await replayRequest(request, env)
      else if (url.pathname.startsWith('/api/hk3d/')) response = await handleHk3dRequest(request, env, ctx)
      else if (url.pathname === '/monitor' || url.pathname.startsWith('/telemetry/')) {
        response = await telemetryRequest(request, env, ctx)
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
            if (isRangeMediaPath(url.pathname)) {
              response = await handleMediaRange(request, env, url)
            } else {
              const aliasPath = resolveAssetAlias(url.pathname, request.method)
              const assetReq = aliasPath
                ? new Request(new URL(aliasPath, url), {method: request.method, headers: request.headers})
                : request
              response = await env.ASSETS.fetch(assetReq)
            }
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
        else {
          const edgeCountry = normalizeCountry(request.cf?.country)
          let cleanRequest = request
          if (request.headers.has('X-Pilot-Country')) {
            const headers = new Headers(request.headers)
            headers.delete('X-Pilot-Country')
            cleanRequest = new Request(request.url, {method: request.method, headers})
            if (request.cf) Object.defineProperty(cleanRequest, 'cf', {value: request.cf})
          }
          const routedEnv = env?.ROOMS ? wrapRoomsWithCountry(env, edgeCountry) : env
          response = await route(cleanRequest, routedEnv, room, rejected)
        }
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
            country: s.country || 'HK',
            ping: s.ping ?? null,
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
        ...(match.stealthPop?.count() ? {stealthBots: match.stealthPop.count()} : {}),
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
          match.drop(hold, cleanReason, {event: 'kick'})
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
    match.broadcastRoomEvent?.('world_reset', {now: Date.now()})
    return { ok: true, room: roomName }
  }

  gmDrain(roomName, reason = 'Server maintenance') {
    let dropped = 0
    const cleanReason = String(reason || 'Server maintenance').slice(0, 120)
    const targets = roomName ? [this.matches.get(roomName)].filter(Boolean) : [...this.matches.values()]
    for (const match of targets) {
      for (const hold of [...match.sessions.values()]) {
        match.send(hold, JSON.stringify(['error', cleanReason]))
        match.drop(hold, cleanReason, {silent: true})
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

  async gmFlushReplay(roomName) {
    const target = roomName
      ? this.matches.get(roomName)
      : [...this.matches.values()].find(m => m.recorder)
    if (!target || !target.recorder) return { ok: false, error: 'not_found' }
    releaseSharedRoadPrimitives()
    const flushed = target.recorder.flush('gm_flush', {
      env: this.env,
      origin: target.origin,
      ctx: this.ctx,
      state: target.state,
      region: target.replayRegion?.() || '',
      force: true
    })
    if (!flushed) return { ok: false, error: 'too_short' }
    const uploaded = await flushed.uploadPromise
    if (!uploaded?.ok) return { ok: false, error: uploaded?.error || 'upload_failed', code: flushed.code }
    return {
      ok: true,
      code: flushed.code,
      mode: flushed.mode,
      roomLabel: flushed.roomLabel,
      durationSec: flushed.durationSec,
      peakHumans: flushed.peakHumans,
      totalKills: flushed.totalKills,
      byteSize: uploaded.byteSize
    }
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
      const pilot = readEntry(request, this.env)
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
      const country = resolveCountry(
        {country: request.cf?.country || request.headers.get('X-Pilot-Country'), colo: request.cf?.colo},
        pilot.colo
      )
      return match.open(pilot, initial, country)
    } catch (err) {
      console.error({
        event: 'battle_room_exception',
        name: String(err?.name || 'Error').slice(0, 48),
        message: String(err?.message || err).slice(0, 160)
      })
      return new Response(null, {status: 503, headers: {'Cache-Control': 'no-store', 'X-Shard-Error': '1'}})
    }
  }
}



// Legacy competitive rooms are strictly transient. Shared open worlds persist
// their destruction ledger off-tick via SQLite so damage and gradual repair
// survive empty intervals, eviction and reentry.
let worldSimPrewarmed = false
let flightTrafficPrewarmed = false
function prewarmWorkerWorldSim(needFlight) {
  if (!worldSimPrewarmed) {
    worldSimPrewarmed = true
    ensureSimWasmSync()
    prewarmShoreStems()
    prewarmRoadCraters()
    prewarmStaticProps()
    prewarmDynamicDestructibles({ includeFlight: Boolean(needFlight) })
    if (needFlight) flightTrafficPrewarmed = true
  } else if (needFlight && !flightTrafficPrewarmed) {
    flightTrafficPrewarmed = true
    prewarmDynamicDestructibles({ includeFlight: true })
  }
}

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
    this.tick = arenaTick
    this.inputRate = inputsPerSecond
    this.inputBurst = inputBurst
    this.onEmpty = onEmpty
    this.slots = Array(this.hardCap).fill(null)
    this.tickInputs = Array(this.hardCap).fill(null)
    this.reconnectSeats = new Map()
    this.shardKey = opts.shardKey || ''
    this.origin = opts.origin || 'https://sd-gundam-studio.tomtang3.ai'
    this.ledger = this.flight ? createWorldDamage(this.ctx?.storage, name, this.env) : null
    this.interest = this.openWorld ? createInterestManager(this.hardCap) : null
    const parsedShard = isPublicRoom(name) ? parsePublicShard(this.shardKey) : null
    this.stealthPop = this.openWorld && this.flight && isPublicRoom(name)
      ? createOpenWorldPopulation({
          room: name,
          region: parsedShard?.region || 'apac',
          openWorld: this.openWorld,
          env: this.env
        })
      : null
    const replayMode = this.flight ? (isPvp(this.name) ? 'pvp' : 'flight')
      : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : 'deck'
    this.recorder = this.env?.REPLAYS ? createReplayRecorder({
      room: this.name,
      mode: replayMode,
      isPublic: isPublicRoom(this.name),
      tickHz: Math.round(1 / this.tick),
      openWorld: this.openWorld,
      pvp: isPvp(this.name)
    }) : null
    this.presenceTimer = null
    this.lastPresenceAt = 0
  }

  sessions = new Map()
  state = null
  publishedDamage = []
  timer
  persistTimer
  nextTick = 0
  chatSeq = 0
  lastRosterPushAt = 0
  rosterDirty = false

  rosterEntries(now = Date.now()) {
    const list = []
    for (const s of this.slots) {
      if (!s || s.id === -1) continue
      const emoteRem = s.emote && s.emoteUntil > now ? Math.max(0, s.emoteUntil - now) : 0
      if (emoteRem > 0) {
        list.push([s.id, s.country, s.ping, s.passiveShield, s.emote, emoteRem, s.emoteExtra])
      } else {
        list.push([s.id, s.country, s.ping, s.passiveShield])
      }
    }
    if (this.stealthPop?.count()) {
      for (const entry of this.stealthPop.rosterEntries(now)) list.push(entry)
    }
    return list
  }

  sendRoster(session, now = Date.now()) {
    this.send(session, JSON.stringify(['roster', this.rosterEntries(now)]))
  }

  broadcastRoster(now = Date.now(), exclude = null) {
    let hasSocial = false
    for (const s of this.slots) {
      if (s && s !== exclude && s.social) { hasSocial = true; break }
    }
    if (!hasSocial) return
    const wire = JSON.stringify(['roster', this.rosterEntries(now)])
    for (const s of this.slots) {
      if (s && s !== exclude && s.social) this.send(s, wire)
    }
    this.lastRosterPushAt = now
    this.rosterDirty = false
  }

  consumeSocial(session, kind, now) {
    const tokKey = kind + 'Tokens'
    const lastKey = kind + 'Last'
    const refilled = Math.min(socialBurst, session[tokKey] + Math.max(0, now - session[lastKey]) / socialRefillMs)
    session[lastKey] = now
    if (refilled < 1) {
      session[tokKey] = refilled
      return false
    }
    session[tokKey] = refilled - 1
    return true
  }

  handleChat(session, rawText, now) {
    const text = sanitizeChatText(rawText)
    if (!text) return
    if (!this.consumeSocial(session, 'chat', now)) return
    const msg = {
      id: 'c-' + (++this.chatSeq),
      pilotId: session.id,
      name: session.pilot.name,
      country: session.country,
      team: this.state?.players?.[session.id]?.team ?? 0,
      text,
      ts: now,
      kind: 'chat'
    }
    const wire = JSON.stringify(['chat', msg])
    for (const s of this.slots) {
      if (s && s.id !== -1 && s.social) this.send(s, wire)
    }
  }

  handleEmote(session, emoteId, extra, now) {
    if (!isValidEmote(emoteId)) return
    if (!this.consumeSocial(session, 'emote', now)) return
    const player = this.state?.players?.[session.id]
    const cleanExtra = sanitizeEmoteExtra(emoteId, extra, player?.sp)
    session.emote = emoteId
    session.emoteExtra = cleanExtra
    session.emoteAt = now
    session.emoteUntil = now + EMOTE_DURATION_MS
    const msg = {
      pilotId: session.id,
      name: session.pilot.name,
      country: session.country,
      team: player?.team ?? 0,
      emoteId,
      extra: cleanExtra,
      ts: now,
      durationMs: EMOTE_DURATION_MS
    }
    const wire = JSON.stringify(['emote', msg])
    for (const s of this.slots) {
      if (s && s.id !== -1 && s.social) this.send(s, wire)
    }
  }

  replayRegion() {
    for (const s of this.sessions.values()) {
      if (s.pilot?.region) return s.pilot.region
    }
    const parsed = isPublicRoom(this.name) ? parsePublicShard(this.shardKey) : null
    if (parsed?.region) return parsed.region
    return ''
  }

  occupiedCount() {
    let n = 0
    for (const s of this.slots) if (s && s.id !== -1) n++
    return n + (this.stealthPop?.count() ?? 0)
  }

  broadcastStealthEmote(meta, emoteId, now = Date.now()) {
    const player = this.state?.players?.[meta.id]
    const msg = {
      pilotId: meta.id,
      name: meta.name,
      country: meta.country,
      team: player?.team ?? 0,
      emoteId,
      extra: null,
      ts: now,
      durationMs: EMOTE_DURATION_MS
    }
    const wire = JSON.stringify(['emote', msg])
    for (const s of this.slots) {
      if (s && s.id !== -1 && s.social) this.send(s, wire)
    }
  }

  broadcastRoomEvent(event, {pilotId = -1, name = '', country = '', team = -1, occupied = this.occupiedCount(), now = Date.now(), exclude = null} = {}) {
    let hasSocial = false
    for (const s of this.slots) {
      if (s && s !== exclude && s.id !== -1 && s.social) { hasSocial = true; break }
    }
    if (!hasSocial) return
    const countStr = `(${occupied}/${this.hardCap})`
    const who = name || (pilotId >= 0 ? `Pilot #${pilotId + 1}` : 'Pilot')
    let text = ''
    if (event === 'join') text = `${who} joined the room ${countStr}`
    else if (event === 'leave') text = `${who} left the room ${countStr}`
    else if (event === 'disconnect') text = `${who} disconnected ${countStr}`
    else if (event === 'kick') text = `${who} was removed from the room ${countStr}`
    else if (event === 'world_reset') text = 'Victoria Harbour landmarks restored'
    if (!text) return
    const msg = {
      id: 'e-' + (++this.chatSeq),
      kind: 'system',
      event,
      pilotId,
      name,
      country,
      team,
      occupied,
      hardCap: this.hardCap,
      text,
      ts: now
    }
    const wire = JSON.stringify(['chat', msg])
    for (const s of this.slots) {
      if (s && s !== exclude && s.id !== -1 && s.social) this.send(s, wire)
    }
  }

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

  consumeInput(session, now) {
    session.tokens = Math.min(this.inputBurst, session.tokens + Math.max(0, now - session.inputLast) * this.inputRate / 1000) - 1
    session.inputLast = now
    return session.tokens >= 0
  }

  consumeControl(session, now) {
    const refilled = Math.min(controlBurst, session.controlTokens + Math.max(0, now - session.controlLast) * controlRate / 1000)
    session.controlLast = now
    if (refilled < 1) {
      session.controlTokens = refilled
      return false
    }
    session.controlTokens = refilled - 1
    return true
  }

  pruneReconnectSeats(now = Date.now()) {
    for (const [pilotId, entry] of this.reconnectSeats) {
      if (now - entry.savedAt > RECONNECT_SEAT_TTL_MS) this.reconnectSeats.delete(pilotId)
    }
    while (this.reconnectSeats.size > RECONNECT_SEAT_MAX) {
      const oldest = this.reconnectSeats.keys().next().value
      this.reconnectSeats.delete(oldest)
    }
  }

  open(pilot, initial, country) {
    const now = Date.now()
    this.pruneReconnectSeats(now)
    let replaced = false
    for (const hold of [...this.sessions.values()]) {
      if (hold.pilot.id !== pilot.id) continue
      // Replace a half-open stale socket (silent >= 2s while live clients ping
      // every 2-4.5s) or an immediate same-session reconnect takeover so network
      // handoffs recover immediately instead of failing with 423.
      const sameSessionReconnect = Boolean(initial?.reconnect) && hold.pilot.session === pilot.session
      if (now - hold.last >= staleSeatMs || sameSessionReconnect) {
        this.drop(hold, 'Replaced by reconnect', {silent: true, replacing: true})
        replaced = true
        continue
      }
      return new Response(null, {status: 423})
    }
    const cleanupIfEmpty = () => {
      if (replaced && !this.sessions.size) {
        this.reportPresence(true)
        this.onEmpty()
      }
    }
    const occupied = this.sessions.size
    if (!canJoin(this.name, this.state, occupied, this.hardCap)) {
      cleanupIfEmpty()
      return new Response(null, {status: 409, headers: {'X-Room-Full': 'hard'}})
    }
    const limit = this.admissionLimit(pilot)
    if (occupied >= limit) {
      cleanupIfEmpty()
      return new Response(null, {status: 409, headers: {'X-Room-Full': 'soft'}})
    }
    if (this.openWorld && initial && !initial.openWorld) {
      cleanupIfEmpty()
      return rejected(outdatedReason)
    }
    const [client, socket] = Object.values(new WebSocketPair())
    const session = {
      pilot, socket, id: -1, tokens: this.inputBurst, inputLast: now,
      controlTokens: controlBurst, controlLast: now, last: now, ack: 0,
      openWorld: !!initial?.openWorld, view: null,
      country: resolveCountry({country}, pilot.colo),
      ping: null, passiveShield: 0,
      emote: null, emoteExtra: null, emoteAt: 0, emoteUntil: 0,
      social: false, sentRoster: false,
      chatTokens: socialBurst, chatLast: now,
      emoteTokens: socialBurst, emoteLast: now
    }
    this.sessions.set(socket, session)
    if (!initial) session.handshake = setTimeout(() => this.drop(session, 'Join timed out'), 5000)
    socket.accept()
    socket.addEventListener('message', event => this.message(session, event.data))
    socket.addEventListener('close', event => this.drop(session, '', {closeCode: event?.code, wasClean: event?.wasClean}))
    socket.addEventListener('error', () => this.drop(session, 'Connection lost'))
    if (initial) this.admit(session, initial.role, now, true, initial.unit ?? 0)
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

  drop(session, reason = '', opts = {}) {
    if (!this.sessions.delete(session.socket)) return
    clearTimeout(session.handshake)
    const now = Date.now()
    this.pruneReconnectSeats(now)
    const abnormalClose = opts.closeCode != null && !opts.wasClean && opts.closeCode !== 1000 && opts.closeCode !== 1001
    if (!opts.silent && (loggedDrops.has(reason) || abnormalClose)) {
      const mode = this.flight ? (isPvp(this.name) ? 'pvp' : 'flight')
        : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : 'deck'
      console.warn({
        event: 'battle_room_drop',
        mode,
        reason: reason || (abnormalClose ? 'Abnormal close' : ''),
        closeCode: opts.closeCode ?? null,
        wasClean: opts.wasClean ?? null,
        connectedSec: session.joinedAt ? Math.max(0, Math.round((now - session.joinedAt) / 1000)) : 0,
        idleMs: Math.max(0, now - (session.last || now)),
        tokens: Math.round(session.tokens ?? 0)
      })
    }
    if (session.id !== -1) {
      if (this.state && this.state.winner === null) {
        const cleanIntentionalLeave = opts.wasClean === true && opts.closeCode === 1000 && !reason
        const canSaveSeat = opts.replacing || (
          !cleanIntentionalLeave &&
          opts.event !== 'kick' &&
          !nonRecoverableDropReasons.has(reason)
        )
        const p = this.state.players?.[session.id]
        if (canSaveSeat && p) {
          this.reconnectSeats.set(session.pilot.id, {
            seatId: session.id,
            savedAt: now,
            x: p.x, y: p.y, z: p.z,
            vx: p.vx, vy: p.vy, vz: p.vz,
            yaw: p.yaw, pitch: p.pitch,
            hp: p.hp, shieldHp: p.shieldHp, sp: p.sp,
            unit: p.unit,
            altMask: p.altMask,
            damageWear: p.damageWear,
            partBreakMask: p.partBreakMask,
            statusBits: p.statusBits,
            weapon: p.weapon,
            mobilityMode: p.mobilityMode,
            dragoonMode: p.dragoonMode,
            kills: p.kills, deaths: p.deaths, assists: p.assists,
            damage: p.damage, healing: p.healing,
            streak: p.streak, ace: p.ace, bountyScore: p.bountyScore
          })
          this.pruneReconnectSeats(now)
        }
      }
      if (this.state?.lagComp) evictPilot(this.state.lagComp, session.id)
      const leavingTeam = this.state?.players?.[session.id]?.team ?? 0
      const matchRunning = this.state?.winner === null
      this.slots[session.id] = null
      if (this.slots.some(Boolean)) {
        leave(this.state, session.id)
        this.broadcastRoster(now)
        if (!opts.silent && matchRunning) {
          const event = opts.event === 'kick'
            ? 'kick'
            : (reason === 'Connection timed out' || reason === 'Connection lost' || reason === 'Network too slow')
              ? 'disconnect'
              : 'leave'
          this.broadcastRoomEvent(event, {
            pilotId: session.id,
            name: session.pilot.name,
            country: session.country,
            team: leavingTeam,
            occupied: this.occupiedCount(),
            now
          })
        }
      } else {
        clearTimeout(this.timer)
        clearTimeout(this.persistTimer)
        if (this.presenceTimer) { clearTimeout(this.presenceTimer); this.presenceTimer = null }
        this.persistTimer = undefined
        if (this.state && this.recorder) {
          releaseSharedRoadPrimitives()
          this.recorder.flush('empty', {
            env: this.env,
            origin: this.origin,
            ctx: this.ctx,
            now,
            state: this.state,
            region: this.replayRegion()
          })
        }
        if (this.state && this.ledger) this.flushPersistAsync(this.state.damageChunks)
        this.stealthPop?.reset()
        this.state = null
        this.publishedDamage = []
        this.reconnectSeats.clear()
      }
    }
    if (!opts.replacing) {
      if (!this.sessions.size) {
        this.reportPresence(true)
        this.onEmpty()
      } else this.reportPresence(false)
    }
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
    session.last = now
    if (typeof data !== 'string') {
      if (!this.consumeInput(session, now)) return this.drop(session, 'Input limit exceeded')
      if (session.id === -1 || !this.state || !(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) ||
          (data.byteLength !== BINARY_CMD_BYTES && data.byteLength !== BINARY_CMD_EX_BYTES)) {
        return this.drop(session, 'Input limit exceeded')
      }
      const command = decodeBinaryCommand(data)
      if (!command) return this.drop(session, 'Invalid command')
      if (data.byteLength === BINARY_CMD_EX_BYTES || this.state.shared) session.binary = true
      if (this.state.shared && this.interest && !session.view) session.view = this.interest.createView()
      if (command.rttMs !== undefined) {
        const clampedRtt = clampPing(command.rttMs)
        if (clampedRtt !== null) session.cmdRtt = clampedRtt
      }
      session.receipts.note(command)
      if (!session.controls.receive(command, now)) this.drop(session, 'Invalid command')
      return
    }
    if (data.length > 640) {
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
      return this.admit(session, hello.role, now, false, hello.unit ?? 0)
    }
    // Mid-match unit swap: ['swapUnit', nextUnit]
    if (Array.isArray(value) && value.length === 2 && value[0] === 'swapUnit') {
      if (!this.consumeControl(session, now)) return
      const nextUnit = value[1]
      if (!isValidPlayableUnit(nextUnit) || !this.state) return
      const player = this.state.players[session.id]
      if (!player || player.vacant) return
      const instant = (this.flight && !isPvp(this.name)) || player.hp <= 0
      if (instant) {
        applyUnitSwap(this.state, player, nextUnit)
        this.state.teamUps = evaluateTeamUps(
          this.state.players.filter(p => p && !p.vacant),
          { isFfa: Boolean(this.state.pvp) }
        )
        this.send(session, JSON.stringify(['unitSwapped', nextUnit, Math.round(player.sp ?? 0)]))
      } else {
        player.pendingUnit = nextUnit
        this.send(session, JSON.stringify(['unitSwapQueued', nextUnit]))
      }
      this.rosterDirty = true
      return
    }
    // Client-requested full open-world resync after sequence gap.
    if (Array.isArray(value) && value.length === 1 && value[0] === 'resync' && this.interest && session.view) {
      if (!this.consumeControl(session, now)) return
      this.interest.requestResync(session.view)
      return
    }
    // Client-requested Overwatch-style replay clip save (rate-limited per room).
    if (Array.isArray(value) && value.length === 1 && value[0] === 'clip') {
      if (!this.consumeControl(session, now)) return
      if (!this.recorder) {
        this.send(session, JSON.stringify(['replay', {ok: false, error: 'unavailable'}]))
        return
      }
      if (!this.recorder.canClip(now)) {
        this.send(session, JSON.stringify(['replay', {ok: false, error: 'cooldown'}]))
        return
      }
      releaseSharedRoadPrimitives()
      const flushed = this.recorder.flush('clip', {
        env: this.env,
        origin: this.origin,
        ctx: this.ctx,
        now,
        state: this.state,
        region: this.replayRegion()
      })
      if (!flushed) {
        this.send(session, JSON.stringify(['replay', {ok: false, error: 'too_short'}]))
        return
      }
      flushed.uploadPromise.then(uploaded => {
        if (!this.sessions.has(session.socket)) return
        if (!uploaded?.ok) {
          this.send(session, JSON.stringify(['replay', {ok: false, error: uploaded?.error || 'upload_failed'}]))
          return
        }
        this.send(session, JSON.stringify(['replay', {
          ok: true,
          code: flushed.code,
          mode: flushed.mode,
          roomLabel: flushed.roomLabel,
          durationSec: flushed.durationSec,
          peakHumans: flushed.peakHumans,
          totalKills: flushed.totalKills,
          reason: 'clip'
        }]))
      }).catch(() => {
        if (this.sessions.has(session.socket)) {
          this.send(session, JSON.stringify(['replay', {ok: false, error: 'upload_failed'}]))
        }
      })
      return
    }
    // Room-scoped text chat: ['chat', text] or {type: 'chat', text}
    if ((Array.isArray(value) && value[0] === 'chat') ||
        (value && typeof value === 'object' && !Array.isArray(value) && value.type === 'chat')) {
      session.social = true
      if (!this.consumeControl(session, now)) return
      this.handleChat(session, Array.isArray(value) ? value[1] : value.text, now)
      return
    }
    // Room-scoped OW Comm/Action Wheel emote: ['emote', emoteId, extra?] or {type: 'emote', emoteId, extra?}
    if ((Array.isArray(value) && value[0] === 'emote') ||
        (value && typeof value === 'object' && !Array.isArray(value) && value.type === 'emote')) {
      session.social = true
      if (!this.consumeControl(session, now)) return
      const emoteId = Array.isArray(value) ? value[1] : value.emoteId
      const extra = Array.isArray(value) ? value[2] : value.extra
      this.handleEmote(session, emoteId, extra, now)
      return
    }
    // Heartbeat ping-pong & live RTT reporting: ['ping', ts, rttMs?] or ['rtt', rttMs]
    if (Array.isArray(value) && value[0] === 'ping' && value.length >= 2 && value.length <= 3) {
      const ts = typeof value[1] === 'number' && Number.isFinite(value[1]) ? value[1] : null
      if (ts === null) return
      session.social = true
      if (!this.consumeControl(session, now)) return
      if (value.length === 3 && value[2] != null) {
        const ms = clampPing(value[2])
        if (ms !== null && ms !== session.ping) {
          session.ping = ms
          this.rosterDirty = true
          if (this.state?.lagComp) setPilotRtt(this.state.lagComp, session.id, ms)
        }
      }
      this.send(session, JSON.stringify(['pong', ts]))
      if (!session.sentRoster) {
        session.sentRoster = true
        this.sendRoster(session, now)
      }
      if (this.stealthPop?.isActive() && this.state && this.sessions.size > 0) {
        const popDirty = this.stealthPop.step(this.state, this.slots, this.sessions.size, now, {
          leaveFn: leave,
          notify: (event, meta) => {
            this.broadcastRoomEvent(event, {
              pilotId: meta.id,
              name: meta.name,
              country: meta.country,
              team: this.state?.players?.[meta.id]?.team ?? 0,
              occupied: this.occupiedCount(),
              now
            })
          },
          onEmote: (meta, emoteId) => this.broadcastStealthEmote(meta, emoteId, now)
        })
        if (popDirty) this.rosterDirty = true
      }
      if (this.rosterDirty && now - this.lastRosterPushAt >= 1500) {
        this.broadcastRoster(now)
      }
      return
    }
    if (Array.isArray(value) && value[0] === 'rtt' && value.length === 2) {
      const ms = clampPing(value[1])
      session.social = true
      if (!this.consumeControl(session, now)) return
      if (ms !== null && ms !== session.ping) {
        session.ping = ms
        this.rosterDirty = true
        if (this.state?.lagComp) setPilotRtt(this.state.lagComp, session.id, ms)
      }
      if (!session.sentRoster) {
        session.sentRoster = true
        this.sendRoster(session, now)
      }
      if (this.stealthPop?.isActive() && this.state && this.sessions.size > 0) {
        const popDirty = this.stealthPop.step(this.state, this.slots, this.sessions.size, now, {
          leaveFn: leave,
          notify: (event, meta) => {
            this.broadcastRoomEvent(event, {
              pilotId: meta.id,
              name: meta.name,
              country: meta.country,
              team: this.state?.players?.[meta.id]?.team ?? 0,
              occupied: this.occupiedCount(),
              now
            })
          },
          onEmote: (meta, emoteId) => this.broadcastStealthEmote(meta, emoteId, now)
        })
        if (popDirty) this.rosterDirty = true
      }
      if (this.rosterDirty && now - this.lastRosterPushAt >= 1500) {
        this.broadcastRoster(now)
      }
      return
    }
    // Passive dual beam shield toggle (F) replication for 3rd-person remote pilots: ['shield', mask]
    if (Array.isArray(value) && value[0] === 'shield' && value.length === 2) {
      const mask = Number.isInteger(value[1]) && value[1] >= 0 && value[1] <= 3 ? value[1] : 0
      session.social = true
      if (!this.consumeControl(session, now)) return
      if (session.passiveShield !== mask) {
        session.passiveShield = mask
        this.broadcastRoster(now)
      }
      return
    }
    // A new client still sends one hello so an old worker can accept it.
    if (session.echo != null && firstEcho(session, value)) return
    if (!this.consumeInput(session, now)) return this.drop(session, 'Input limit exceeded')
    if (session.binary) return this.drop(session, 'Invalid command')
    const command = parseCommand(value)
    if (command) session.receipts.note(command)
    if (!command || !session.controls.receive(command, now)) this.drop(session, 'Invalid command')
  }

  admit(session, role, now, fast, unit = 0) {
    if (this.sessions.get(session.socket) !== session || session.id !== -1) return
    const {pilot} = session
    if (pilot.expiresAt <= now) return this.drop(session, 'Sign in again')
    if (![0,1,2].includes(role)) return this.reject(session, 'Invalid role')
    const validUnit = isValidPlayableUnit(unit) ? unit : 0
    // A reservation can straddle the time or score cutoff. Exclude its
    // own hold when rechecking capacity.
    if (!canJoin(this.name, this.state, this.sessions.size - 1, this.hardCap)) return this.reject(session, lateReason)
    clearTimeout(session.handshake)
    if (!this.state) {
      prewarmWorkerWorldSim(this.flight)
      const mode = this.flight ? (isPvp(this.name) ? 'pvp' : 'shared-flight')
        : isClash(this.name) ? 'clash' : isRelay(this.name) ? 'relay' : undefined
      this.state = createMatch(mode, Math.random(), this.hardCap)
      if (!this.flight) assignBotUnits(this.state)
      this.state.lagComp = createLagComp({
        maxSlots: Math.max(16, this.hardCap),
        capacity: 64,
        interpDelayMs: this.tick * 1500
      })
      if (this.ledger) {
        this.state.damageChunks = this.ledger.load(now)
        this.publishedDamage = this.state.damageChunks
        if (this.ledger.dirty) this.schedulePersist()
      }
      recordWorld(this.state.lagComp, this.state, this.state.time * 1000)
      this.nextTick = now + this.tick * 1000
      this.schedule()
    }
    this.pruneReconnectSeats(now)
    const rawSaved = this.reconnectSeats.get(pilot.id)
    const saved = rawSaved && now - rawSaved.savedAt <= RECONNECT_SEAT_TTL_MS ? rawSaved : null
    if (rawSaved) this.reconnectSeats.delete(pilot.id)
    let id
    if (this.state.shared) {
      id = -1
      if (saved && saved.seatId >= 0 && saved.seatId < this.slots.length &&
          !this.slots[saved.seatId] && !this.stealthPop?.isStealthSeat(saved.seatId)) {
        id = saved.seatId
      }
      if (id < 0) {
        for (let i = 0; i < this.slots.length; i++) {
          if (!this.slots[i] && !this.stealthPop?.isStealthSeat(i)) { id = i; break }
        }
      }
      if (id < 0 && this.stealthPop?.count()) {
        id = this.stealthPop.evictOneForHuman(this.state, this.slots, now, { leaveFn: leave })
      }
    } else {
      id = chooseSeat(this.state.players, role)
    }
    if (id < 0 || id >= this.slots.length) return this.reject(session, 'Room full')
    join(this.state, id, role, pilot.name, validUnit)
    if (saved) {
      const p = this.state.players[id]
      if (Number.isFinite(saved.x)) p.x = saved.x
      if (Number.isFinite(saved.y)) p.y = saved.y
      if (Number.isFinite(saved.z)) p.z = saved.z
      if (Number.isFinite(saved.vx)) p.vx = saved.vx
      if (Number.isFinite(saved.vy)) p.vy = saved.vy
      if (Number.isFinite(saved.vz)) p.vz = saved.vz
      if (Number.isFinite(saved.yaw)) p.yaw = saved.yaw
      if (Number.isFinite(saved.pitch)) p.pitch = saved.pitch
      if (Number.isFinite(saved.hp)) p.hp = Math.max(0, Math.min(p.maxHp ?? saved.hp, saved.hp))
      if (Number.isFinite(saved.shieldHp)) p.shieldHp = Math.max(0, Math.min(p.maxShieldHp ?? saved.shieldHp, saved.shieldHp))
      if (Number.isFinite(saved.sp)) p.sp = Math.max(0, Math.min(100, saved.sp))
      if (saved.weapon !== undefined) p.weapon = saved.weapon
      if (saved.altMask !== undefined) p.altMask = saved.altMask
      if (saved.damageWear !== undefined) p.damageWear = saved.damageWear
      if (saved.partBreakMask !== undefined) p.partBreakMask = saved.partBreakMask
      if (saved.statusBits !== undefined) p.statusBits = saved.statusBits
      if (saved.mobilityMode !== undefined) p.mobilityMode = saved.mobilityMode
      if (saved.dragoonMode !== undefined) p.dragoonMode = saved.dragoonMode
      if (Number.isFinite(saved.kills)) p.kills = saved.kills
      if (Number.isFinite(saved.deaths)) p.deaths = saved.deaths
      if (Number.isFinite(saved.assists)) p.assists = saved.assists
      if (Number.isFinite(saved.damage)) p.damage = saved.damage
      if (Number.isFinite(saved.healing)) p.healing = saved.healing
      if (Number.isFinite(saved.streak)) p.streak = saved.streak
      if (saved.ace !== undefined) p.ace = saved.ace
      if (Number.isFinite(saved.bountyScore)) p.bountyScore = saved.bountyScore
    }
    if (this.state.lagComp) {
      evictPilot(this.state.lagComp, id)
      recordPilot(this.state.lagComp, id, this.state.players[id], this.state.time * 1000)
    }
    session.id = id
    session.joinedAt = now
    session.controls = controls(this.state.players[id])
    session.receipts = shotReceipts()
    this.slots[id] = session
    if (this.stealthPop?.isActive()) {
      this.stealthPop.onHumanJoined(this.state, this.slots, this.sessions.size, now)
      if (this.state.lagComp) recordWorld(this.state.lagComp, this.state, this.state.time * 1000)
    }
    this.reportPresence(this.sessions.size === 1)
    if (fast) session.echo = role
    const colo = ingressColo(pilot.colo)
    const parsedShard = isPublicRoom(this.name) ? parsePublicShard(this.shardKey) : null
    const readyMeta = {
      social: true,
      bin: true,
      hz: Math.round(1 / this.tick),
      country: session.country,
      roster: this.rosterEntries(now),
      ...(session.openWorld ? {
        hard: this.hardCap,
        soft: this.softCap,
        follow: pilot.followCode ?? null,
        ...(pilot.region && { region: pilot.region }),
        ...(parsedShard && { slot: parsedShard.slot + 1 })
      } : {})
    }
    const readyMsg = !fast
      ? ['ready', id]
      : ['ready', id, colo, pilot.binding, readyMeta]
    this.send(session, JSON.stringify(readyMsg))
    if (this.slots[id] !== session) return
    // Send the complete damage ledger without replaying impact effects.
    const initial = encodeFrame({...this.state, events: []}, undefined, damageChanges(this.state.damageChunks, [], !!this.state.shared))
    this.send(session, '[0,' + initial + ']')
    if (this.slots[id] !== session) return
    this.broadcastRoster(now, session)
    this.broadcastRoomEvent('join', {
      pilotId: id,
      name: pilot.name,
      country: session.country,
      team: this.state?.players?.[id]?.team ?? 0,
      occupied: this.occupiedCount(),
      now,
      exclude: session
    })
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
    try {
      const now = Date.now()
      const idleLimit = this.flight ? 75000 : 12000
      for (const s of this.sessions.values()) {
        if (s.pilot.expiresAt <= now) this.drop(s, 'Sign in again')
        else if (now - s.last > idleLimit) this.drop(s, 'Connection timed out')
      }
      if (!this.state) return
      // Do not let a delayed timer create an unbounded simulation catch-up loop.
      const stepMs = this.tick * 1000
      let advanced = 0
      const inputs = this.tickInputs
      while (now >= this.nextTick && advanced < 4) {
        for (let i = 0; i < this.slots.length; i++) {
          const s = this.slots[i]
          if (!s) { inputs[i] = null; continue }
          const input = s.controls.sample(now)
          s.ack = input.seq
          setPilotLag(this.state, s.id, s.ping, this.state.shared ? 25 : 33)
          inputs[i] = input
        }
        const start = this.state.events.length
        step(this.state, inputs, this.tick)
        if (this.state.lagComp) recordWorld(this.state.lagComp, this.state, this.state.time * 1000)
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
        const hasPing = needLegacyBinary && !this.state.shared && this.state.events.some(e => e.type === 'ping')
        const binaryDelta = needLegacyBinary
          ? damageChanges(this.state.damageChunks, this.publishedDamage, allowRepair)
          : null
        const binaryBlue = needLegacyBinary
          ? encodeBinaryFrame(this.state, this.state.shared ? undefined : 0, binaryDelta)
          : null
        const binaryRed = hasPing
          ? encodeBinaryFrame(this.state, 1, binaryDelta)
          : binaryBlue
        if (needInterest) this.interest.prepare(this.state)
        const frames = needJson ? teamFrames(this.state, this.publishedDamage) : null
        this.publishedDamage = this.state.damageChunks
        const ended = this.state.winner !== null
        let replayInfo = null
        if (this.recorder) {
          const cap = this.recorder.captureTick(this.state, this.slots, now)
          if (ended) {
            releaseSharedRoadPrimitives()
            const flushed = this.recorder.flush('match_end', {
              env: this.env,
              origin: this.origin,
              ctx: this.ctx,
              now,
              state: this.state,
              region: this.replayRegion()
            })
            if (flushed) {
              replayInfo = {
                ok: true,
                code: flushed.code,
                mode: flushed.mode,
                roomLabel: flushed.roomLabel,
                durationSec: flushed.durationSec,
                peakHumans: flushed.peakHumans,
                totalKills: flushed.totalKills,
                reason: 'match_end'
              }
            }
          } else if (cap.shouldRoll) {
            releaseSharedRoadPrimitives()
            this.recorder.flush('segment', {
              env: this.env,
              origin: this.origin,
              ctx: this.ctx,
              now,
              state: this.state,
              region: this.replayRegion()
            })
          }
        }
        if (ended && isPublicRoom(this.name)) {
          for (const s of this.sessions.values()) if (s.id === -1) this.reject(s, lateReason)
        }
        const replayWire = replayInfo ? JSON.stringify(['replay', replayInfo]) : null
        for (const s of this.slots) {
          if (!s) continue
          if (replayWire) this.send(s, replayWire)
          if (s.binary && this.interest && s.view) {
            const owFrame = this.interest.buildFrame(s.view, s.id, this.state)
            if (owFrame) this.send(s, s.receipts.packet(owFrame, s.ack))
          } else if (s.binary) {
            const bFrame = this.state.shared || this.state.players[s.id].team === 0 ? binaryBlue : binaryRed
            this.send(s, s.receipts.packet(bFrame, s.ack))
          } else {
            const frame = frames[this.state.shared ? 0 : this.state.players[s.id].team]
            this.send(s, '[' + s.ack + ',' + frame + s.receipts.tail() + ']')
          }
          if (ended) this.drop(s, '', {silent: true})
        }
        if (this.state) this.state.events.length = 0
      }
      if (this.stealthPop?.isActive() && this.state && this.sessions.size > 0) {
        const popDirty = this.stealthPop.step(this.state, this.slots, this.sessions.size, now, {
          leaveFn: leave,
          notify: (event, meta) => {
            this.broadcastRoomEvent(event, {
              pilotId: meta.id,
              name: meta.name,
              country: meta.country,
              team: this.state?.players?.[meta.id]?.team ?? 0,
              occupied: this.occupiedCount(),
              now
            })
          },
          onEmote: (meta, emoteId) => this.broadcastStealthEmote(meta, emoteId, now)
        })
        if (popDirty) this.rosterDirty = true
      }
      if (this.rosterDirty && now - this.lastRosterPushAt >= 1500) {
        this.broadcastRoster(now)
      }
      if (this.sessions.size > 0 && now - this.lastPresenceAt >= 60_000) {
        this.reportPresence(false)
      }
    } catch (err) {
      console.error({
        event: 'match_room_tick_error',
        room: this.name.slice(0, 32),
        name: String(err?.name || 'Error').slice(0, 48),
        message: String(err?.message || err).slice(0, 160)
      })
      if (this.nextTick <= Date.now()) this.nextTick = Date.now() + this.tick * 1000
    } finally {
      if (this.state) this.schedule()
    }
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
