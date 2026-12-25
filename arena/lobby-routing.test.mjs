import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {orderOpenWorldShards} from './network-route.mjs'
import {parseJoin} from './network-fast.mjs'
import {parsePublicShard, publicShardAt} from './network-regions.mjs'
import {formatPublicLobbyRooms} from './lobby-api.mjs'
import {drawTopControls} from './hud-tactical.mjs'
import {formatRoomMeta} from './room-roster.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return {shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(ctx, env){ this.ctx = ctx; this.env = env } }'}
    }
    return next(specifier, context)
  }
})
const {default: router, BattleRoom, PilotAccounts} = await import('./worker.mjs')
hook.deregister()

class MockSocket {
  events = {}
  packets = []
  bufferedAmount = 0
  accept() {}
  addEventListener(name, fn) { this.events[name] = fn }
  send(data) { if (typeof data === 'string') this.packets.push(JSON.parse(data)) }
  close(code, reason) { this.closed = true; this.code = code; this.reason = reason }
  leave() { this.events.close?.() }
}

function createSqliteStorage() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const kv = new Map()
  return {
    db,
    storage: {
      kv: {get: k => kv.get(k), put: (k, v) => kv.set(k, v)},
      sql: {
        exec(query, ...params) {
          const trimmed = query.trim()
          if (trimmed.includes(';') && !params.length) {
            db.exec(trimmed)
            return {toArray: () => []}
          }
          const stmt = db.prepare(trimmed)
          if (/^(SELECT|WITH)/i.test(trimmed) || /RETURNING/i.test(trimmed)) {
            return {toArray: () => stmt.all(...params)}
          }
          stmt.run(...params)
          return {toArray: () => []}
        }
      },
      transactionSync(fn) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const out = fn()
          db.exec('COMMIT')
          return out
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      }
    }
  }
}

test('orderOpenWorldShards fills existing active rooms 1-by-1 before starting empty rooms, never adds empty cross-region shards', () => {
  // 1. When shard 0 emptied while shard 1 still has 8 players, pack into shard 1 first!
  const packExisting = orderOpenWorldShards({
    room: 'pvp', region: 'apac', maxShards: 4, openWorld: true, softCap: 64,
    activeRooms: [{shard: 'v3/pvp/1/0', room: 'pvp', region: 'apac', players: 8}]
  })
  assert.deepEqual(packExisting, ['v3/pvp/1/0', 'v3/pvp/0/0', 'v3/pvp/2/0', 'v3/pvp/3/0'])

  // 2. When two rooms exist in local region (40 vs 10), pack fullest below cap (40) first!
  const packFullest = orderOpenWorldShards({
    room: 'pvp', region: 'apac', maxShards: 4, openWorld: true, softCap: 64,
    activeRooms: [
      {shard: 'v3/pvp/1/0', room: 'pvp', region: 'apac', players: 10},
      {shard: 'v3/pvp/0/0', room: 'pvp', region: 'apac', players: 40}
    ]
  })
  assert.equal(packFullest[0], 'v3/pvp/0/0')
  assert.equal(packFullest[1], 'v3/pvp/1/0')

  // 3. Global low-CCU fill-1-by-1: WNAM pilot joins active APAC room (5/100) before opening empty WNAM room!
  const globalPack = orderOpenWorldShards({
    room: 'pvp', region: 'wnam', maxShards: 4, openWorld: true, softCap: 64,
    activeRooms: [{shard: 'v3/pvp/0/0', room: 'pvp', region: 'apac', players: 5}]
  })
  assert.equal(globalPack[0], 'v3/pvp/0/0')
  assert.equal(globalPack[1], 'v3/pvp/0/1')

  // 4. Once APAC room reaches softCap (64), WNAM pilot starts local WNAM #1 (does not spill to full APAC room)
  const afterCap = orderOpenWorldShards({
    room: 'pvp', region: 'wnam', maxShards: 4, openWorld: true, softCap: 64,
    activeRooms: [{shard: 'v3/pvp/0/0', room: 'pvp', region: 'apac', players: 64}]
  })
  assert.deepEqual(afterCap, ['v3/pvp/0/1', 'v3/pvp/1/1', 'v3/pvp/2/1', 'v3/pvp/3/1'])

  // 5. Peaceful rooms never pull PvP pilots and vice versa
  const modeIso = orderOpenWorldShards({
    room: 'pvp', region: 'wnam', maxShards: 4, openWorld: true, softCap: 64,
    activeRooms: [{shard: 'v3/flight/0/0', room: 'flight', region: 'apac', players: 20}]
  })
  assert.deepEqual(modeIso, ['v3/pvp/0/1', 'v3/pvp/1/1', 'v3/pvp/2/1', 'v3/pvp/3/1'])
})

test('parseJoin and publicShardAt strictly validate direct lobby shard parameters', () => {
  assert.deepEqual(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&r=apac&s=0'), true), {
    role: 0, openWorld: true, region: 'apac', slot: 0, reconnect: false
  })
  assert.deepEqual(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=2&ow=1&r=weur&s=3'), true), {
    role: 2, openWorld: true, region: 'weur', slot: 3, reconnect: false
  })
  assert.equal(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&s=0'), true), false)
  assert.equal(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&r=apac&s=8'), true), false)
  assert.equal(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&r=apac&s=-1'), true), false)
  assert.equal(publicShardAt('pvp', 'apac', 0, 4, true), 'v3/pvp/0/0')
  assert.equal(publicShardAt('flight', 'weur', 2, 4, true), 'v3/flight/2/3')
  assert.deepEqual(parsePublicShard('v3/pvp/1/2'), {version: 'v3', kind: 'pvp', slot: 1, region: 'enam'})
  assert.equal(parsePublicShard('v2/invite/0'), null)
})

test('formatPublicLobbyRooms strips private friend rooms and sorts open-world rooms by occupancy', () => {
  const result = formatPublicLobbyRooms([
    {shard: 'v2/invite/0', room: 'ffa-r0-' + 'a'.repeat(32), mode: 'pvp', region: 'apac', players: 5, softCap: 100, hardCap: 100, damagePct: 12, updated: 1000},
    {shard: 'v3/flight/0/0', room: 'flight', mode: 'flight', region: 'apac', players: 4, softCap: 64, hardCap: 100, damagePct: 5, updated: 1000},
    {shard: 'v3/pvp/0/0', room: 'pvp', mode: 'pvp', region: 'apac', players: 21, softCap: 64, hardCap: 100, damagePct: 33, updated: 1000},
    {shard: 'v3/pvp/1/0', room: 'pvp', mode: 'pvp', region: 'apac', players: 0, softCap: 64, hardCap: 100, damagePct: 0, updated: 1000}
  ], 'apac')
  assert.equal(result.activeRooms, 2)
  assert.equal(result.totalPlayers, 25)
  assert.equal(result.byMode.pvp.players, 21)
  assert.equal(result.byMode.flight.players, 4)
  assert.equal(result.rooms[0].shard, 'v3/pvp/0/0')
  assert.equal(result.rooms[0].slot, 1)
  assert.equal(result.rooms[1].shard, 'v3/flight/0/0')
})

test('Full-stack lobby API + fill-1-by-1 global routing + direct room join + private room isolation + GM pausePvp', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 2_000_000_000})
  const origResponse = globalThis.Response
  globalThis.Response = class extends origResponse {
    constructor(body, init) {
      if (init?.status === 101) {
        super(null, {status: 200})
        Object.defineProperty(this, 'status', {value: 101})
        this.webSocket = init.webSocket
        return
      }
      super(body, init)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new MockSocket()
      return [{server}, server]
    }
  }
  const authBack = createSqliteStorage()
  const shards = new Map()
  const shardDbs = []
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
    authBack.db.close()
    for (const d of shardDbs) d.close()
  })

  const env = {
    FLIGHT_SOFT_CAP: '2',
    FLIGHT_HARD_CAP: '20',
    FLIGHT_MAX_SHARDS: '4',
    PVP_SOFT_CAP: '2',
    PVP_HARD_CAP: '20',
    PVP_MAX_SHARDS: '4'
  }
  const accounts = new PilotAccounts({storage: authBack.storage}, env)
  accounts.env = env
  env.PILOTS = {idFromName: k => k, get: () => accounts}
  env.ROOMS = {
    idFromName: k => k,
    get(key) {
      if (!shards.has(key)) {
        const b = createSqliteStorage()
        shardDbs.push(b.db)
        shards.set(key, new BattleRoom({storage: b.storage, waitUntil: p => p}, env))
      }
      return shards.get(key)
    }
  }

  const origin = 'https://sd-gundam-studio.tomtang3.ai'

  // Guard checks on GET /battle/rooms
  assert.equal((await router.fetch(new Request(origin + '/battle/rooms', {method: 'POST'}), env)).status, 405)
  assert.equal((await router.fetch(new Request(origin + '/battle/rooms', {headers: {'Sec-Fetch-Site': 'cross-site'}}), env)).status, 403)
  assert.equal((await router.fetch(new Request(origin + '/battle/rooms?foo=1'), env)).status, 400)

  // Empty initial lobby
  const emptyRes = await router.fetch(new Request(origin + '/battle/rooms', {headers: {'Sec-Fetch-Site': 'same-origin'}}), env)
  assert.equal(emptyRes.status, 200)
  assert.match(emptyRes.headers.get('Cache-Control'), /no-store/)
  const emptyJson = await emptyRes.json()
  assert.equal(emptyJson.activeRooms, 0)
  assert.equal(emptyJson.openWorldCap.pvp.hard, 20)

  async function mintGuest(ip) {
    const res = await router.fetch(new Request(origin + '/auth/guest', {
      method: 'POST', body: '{}',
      headers: {Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip}
    }), env)
    assert.equal(res.status, 200)
    return res.headers.get('Set-Cookie').split(';')[0]
  }

  // Pilot 1 (APAC) joins PvP -> starts v3/pvp/0/0 (slot #1)
  const g1 = await mintGuest('203.0.113.1')
  const r1 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g1}
  }), env)
  assert.equal(r1.status, 101)
  assert.equal(r1.webSocket.server.packets[0][4].slot, 1)

  // Lobby immediately shows 1 active PvP room (1/10)
  const lobby1 = await (await router.fetch(new Request(origin + '/battle/rooms'), env)).json()
  assert.equal(lobby1.activeRooms, 1)
  assert.equal(lobby1.totalPlayers, 1)
  assert.equal(lobby1.rooms[0].shard, 'v3/pvp/0/0')
  assert.equal(lobby1.rooms[0].slot, 1)

  // Pilot 2 (WNAM) clicks Auto-Join PvP -> packs into existing APAC Room #1 (fill 1-by-1!) instead of opening empty WNAM room!
  const g2 = await mintGuest('203.0.113.2')
  const r2 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=1&ow=1&r=wnam', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g2}
  }), env)
  assert.equal(r2.status, 101)
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 2)
  assert.equal(shards.has('v3/pvp/0/1'), false)

  // Advance 2.1s so debounced presence reports 2 players -> Room #1 reaches softCap (2)
  t.mock.timers.tick(2100)

  // Pilot 3 (WNAM) clicks Auto-Join PvP -> Room #1 is at softCap (2), so Pilot 3 opens WNAM Room #1 (v3/pvp/0/1)
  const g3 = await mintGuest('203.0.113.3')
  const r3 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=2&ow=1&r=wnam', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g3}
  }), env)
  assert.equal(r3.status, 101)
  assert.equal(shards.get('v3/pvp/0/1').matches.get('pvp').sessions.size, 1)

  // Pilot 4 clicks APAC Room #1 DIRECTLY in Lobby (&r=apac&s=0) -> joins APAC Room #1 above softCap (3/10)!
  const g4 = await mintGuest('203.0.113.4')
  const r4 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac&s=0', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g4}
  }), env)
  assert.equal(r4.status, 101)
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 3)

  // Out-of-range direct slot rejected with 400
  const badSlot = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac&s=5', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g4}
  }), env)
  assert.equal(badSlot.status, 400)

  // GM pauses PvP -> guest PvP rejected with 503 while Peaceful flight still allowed!
  accounts.gmSetConfig({pausePvp: true}, 'gm', 'test pause')
  const g5 = await mintGuest('203.0.113.5')
  const blockedPvp = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g5}
  }), env)
  assert.equal(blockedPvp.status, 503)
  const allowedFlight = await router.fetch(new Request(origin + '/battle/flight?v=3&role=0&ow=1&r=apac', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g5}
  }), env)
  assert.equal(allowedFlight.status, 101)

  for (const res of [r1, r2, r3, r4, allowedFlight]) res.webSocket.server.leave()
})

test('In-game HUD top controls and Tab room meta clearly display PvP vs Peaceful sightseeing and public room slot', () => {
  const drawn = []
  const noop = () => {}
  const g = new Proxy({
    createLinearGradient: () => ({addColorStop: noop}),
    fillText: text => drawn.push(text),
    measureText: text => ({width: String(text).length * 6})
  }, {get: (obj, key) => obj[key] ?? noop})

  const me = {id: 0, team: 0, role: 0, name: 'Tom', hp: 420}
  drawTopControls(g, 20, 20, {online: true, worldCap: 100}, {flight: true, pvp: true, activeCount: 5, players: [me]}, true, false)
  assert.ok(drawn.some(s => s.includes('PVP 混戰')), 'Expected PvP pill on HUD')

  drawn.length = 0
  drawTopControls(g, 20, 20, {online: true, worldCap: 100}, {flight: true, pvp: false, activeCount: 5, players: [me]}, true, false)
  assert.ok(drawn.some(s => s.includes('遊覽飛行')), 'Expected Peaceful sightseeing pill on HUD')

  const meta = formatRoomMeta(
    {flight: true, pvp: true, activeCount: 14, rtt: 18, players: [me]},
    {online: true, room: 'pvp', slot: 1, hardCap: 100, edge: 'HKG', region: 'apac'},
    'zh-HK'
  )
  assert.equal(meta.kind, '公開世界 #1')
})

test('Direct-slot BattleRoom X-Shard-Error 503 converts to WS rejection instead of raw HTTP 503', async t => {
  const origResponse = globalThis.Response
  const sockets = []
  class Sock {
    sent = []
    accept() {}
    send(msg) { this.sent.push(JSON.parse(msg)) }
    close() {}
  }
  globalThis.Response = class MockRes {
    constructor(body, init = {}) {
      if (init.status === 101) {
        this.status = 101
        this.webSocket = init.webSocket
        this.headers = new Headers()
        return
      }
      return new origResponse(body, init)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Sock()
      sockets.push(server)
      return [{server}, server]
    }
  }
  const authBack = createSqliteStorage()
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
    authBack.db.close()
  })
  const env = {PVP_SOFT_CAP: '2', PVP_HARD_CAP: '20', PVP_MAX_SHARDS: '4'}
  const accounts = new PilotAccounts({storage: authBack.storage}, env)
  accounts.env = env
  env.PILOTS = {idFromName: k => k, get: () => accounts}
  env.ROOMS = {
    idFromName: k => k,
    get: () => ({
      fetch: async () => new Response(null, {status: 503, headers: {'Cache-Control': 'no-store', 'X-Shard-Error': '1'}})
    })
  }
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const guestRes = await router.fetch(new Request(origin + '/auth/guest', {
    method: 'POST', body: '{}',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.77'}
  }), env)
  const g = guestRes.headers.get('Set-Cookie').split(';')[0]
  const res = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac&s=0', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: g}
  }), env)
  assert.equal(res.status, 101)
  assert.deepEqual(res.webSocket.server.sent, [['error', 'Server busy. Try again.']])
})
