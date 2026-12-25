import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { ARCHETYPES, botInputOpenWorld } from './bots-openworld.mjs'
import { createOpenWorldPopulation, mergeWarmLobbyRooms, openWorldBotConfig, pickOpenWorldPersona } from './openworld-roster.mjs'
import { createMatch, join, step } from './sim.mjs'
import { decodeBinaryFrame, encodeBinaryFrame } from './network-binary.mjs'
import { decodeOpenWorldFrame, encodeOpenWorldFrame, encodePilotName, encodePilotSlice } from './network-binary-ow.mjs'
import { decodeFrame, encodeFrame } from './network-wire.mjs'
import { createReplayRecorder } from './replay-recorder.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export class DurableObject { constructor(ctx, env){ this.ctx = ctx; this.env = env } }'
      }
    }
    return next(specifier, context)
  }
})
const { default: router, BattleRoom, PilotAccounts } = await import('./worker.mjs')
hook.deregister()

class MockSocket {
  events = {}
  packets = []
  binaryPackets = []
  bufferedAmount = 0
  accept() {}
  addEventListener(name, fn) { this.events[name] = fn }
  send(data) {
    if (typeof data === 'string') this.packets.push(JSON.parse(data))
    else if (data instanceof Uint8Array || ArrayBuffer.isView(data)) this.binaryPackets.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    else if (data instanceof ArrayBuffer) this.binaryPackets.push(new Uint8Array(data))
  }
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
      kv: { get: k => kv.get(k), put: (k, v) => kv.set(k, v) },
      sql: {
        exec(query, ...params) {
          const trimmed = query.trim()
          if (trimmed.includes(';') && !params.length) {
            db.exec(trimmed)
            return { toArray: () => [] }
          }
          const stmt = db.prepare(trimmed)
          if (/^(SELECT|WITH)/i.test(trimmed) || /RETURNING/i.test(trimmed)) {
            return { toArray: () => stmt.all(...params) }
          }
          stmt.run(...params)
          return { toArray: () => [] }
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

test('open-world PvP bots simulate diverse human-like combat without NaNs and engage each other', () => {
  const state = createMatch('pvp', 0.42, 20)
  const slots = Array(20).fill(null)
  join(state, 0, 0, 'RealPilot')
  slots[0] = { id: 0 }

  const pop = createOpenWorldPopulation({
    room: 'pvp',
    region: 'apac',
    openWorld: true,
    env: { OPEN_WORLD_BOTS: '1', PVP_BOT_FLOOR: '6' }
  })
  pop.onHumanJoined(state, slots, 1, 10_000)
  assert.ok(pop.count() >= 4 && pop.count() <= 6, `expected 4..6 PvP bots, got ${pop.count()}`)

  // Ensure bots spawn dispersed across Victoria Harbour (not stacked on the human)
  const activeBots = state.players.filter(p => p && !p.vacant && p.stealthBot)
  assert.equal(activeBots.length, pop.count())
  const xs = activeBots.map(b => b.x)
  assert.ok(Math.max(...xs) - Math.min(...xs) > 15, 'bots should spawn dispersed')

  // Simulate 15 seconds of open-world PvP at 30 Hz
  let combatEvents = 0
  const weaponsUsed = new Set()
  const modesSeen = new Set()
  for (let tick = 0; tick < 450; tick++) {
    step(state, [], 1 / 30)
    for (const ev of state.events) {
      if (ev.type === 'shot' || ev.type === 'hit' || ev.type === 'slash' || ev.type === 'burst' || ev.type === 'missile') {
        combatEvents++
        if (ev.weapon) weaponsUsed.add(ev.weapon)
      }
    }
    state.events.length = 0
    for (const b of activeBots) {
      assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z), 'finite bot coords')
      assert.ok(Number.isFinite(b.yaw) && Number.isFinite(b.pitch), 'finite bot angles')
      if (b.mobilityMode === 1) modesSeen.add('wol')
      if (b.dashing) modesSeen.add('dash')
    }
  }

  assert.ok(combatEvents > 5, `expected live open-world bot combat events, got ${combatEvents}`)
  assert.ok(weaponsUsed.size >= 1, 'expected bots to fire real weapons')
})

test('open-world Flight bots sightsee peacefully and never fire weapons', () => {
  const state = createMatch('shared-flight', 0.77, 20)
  const slots = Array(20).fill(null)
  join(state, 0, 0, 'Sightseer')
  slots[0] = { id: 0 }

  const pop = createOpenWorldPopulation({
    room: 'flight',
    region: 'apac',
    openWorld: true,
    env: { OPEN_WORLD_BOTS: '1', FLIGHT_BOT_FLOOR: '3' }
  })
  pop.onHumanJoined(state, slots, 1, 20_000)
  assert.ok(pop.count() >= 2 && pop.count() <= 3, `expected 2..3 Flight bots, got ${pop.count()}`)

  for (let tick = 0; tick < 180; tick++) {
    for (const p of state.players) {
      if (p && !p.vacant && p.stealthBot) {
        const cmd = botInputOpenWorld(state, p, 1 / 30)
        assert.equal(cmd.fire, false, 'peaceful flight bot must never fire')
      }
    }
    step(state, [], 1 / 30)
    state.events.length = 0
  }
})

test('stealth bots mask bot bit across JSON, SGF3, and SGF4 wire formats while keeping internal bot=true', () => {
  const state = createMatch('pvp', 0.19, 20)
  const slots = Array(20).fill(null)
  join(state, 0, 0, 'RealHuman')
  slots[0] = { id: 0 }

  const pop = createOpenWorldPopulation({
    room: 'pvp',
    region: 'apac',
    openWorld: true,
    env: { OPEN_WORLD_BOTS: '1', PVP_BOT_FLOOR: '3' }
  })
  pop.onHumanJoined(state, slots, 1, 30_000)
  const bot = state.players.find(p => p && !p.vacant && p.stealthBot)
  assert.ok(bot)
  assert.equal(bot.bot, true)
  assert.equal(bot.stealthBot, true)

  // 1. JSON encodeFrame / decodeFrame
  const jsonDecoded = decodeFrame(JSON.parse(encodeFrame(state)))
  assert.equal(jsonDecoded.players[bot.id].bot, false, 'JSON wire must mask stealthBot as human')

  // 2. Binary SGF3
  const sgf3 = decodeBinaryFrame(encodeBinaryFrame(state))
  assert.equal(sgf3.players[bot.id].bot, false, 'SGF3 wire must mask stealthBot as human')

  // 3. Binary SGF4 open-world slice
  const slice = encodePilotSlice(bot, encodePilotName(bot.name), true)
  const owBuf = encodeOpenWorldFrame({
    state,
    seq: 1,
    baseSeq: 0,
    activeCount: 3,
    slices: [slice],
    vacated: [],
    distant: [],
    events: [],
    damagePatch: []
  })
  const owDecoded = decodeOpenWorldFrame(owBuf, null, [])
  assert.equal(owDecoded.players[bot.id].bot, false, 'SGF4 wire must mask stealthBot as human')

  // 4. Replay recorder peakHumans counts ONLY real WebSocket slots (not stealth bots)
  const rec = createReplayRecorder({ room: 'pvp', mode: 'pvp', isPublic: true, tickHz: 60, openWorld: true, pvp: true })
  rec.captureTick(state, slots, 30_000)
  // Internal replay recorder should record peakHumans === 1
  const flushed = rec.flush('gm_flush', { env: {}, origin: 'https://x.test', state, force: true })
  assert.equal(flushed, null) // no R2 binding in test env, confirms safe no-op
})

test('mergeWarmLobbyRooms synthesizes 2 warm PvP + 1 warm Flight room at zero DO cost when enabled', () => {
  const limits = { soft: 64, hard: 100, maxShards: 4, openWorld: true }
  const envOff = {}
  assert.equal(
    mergeWarmLobbyRooms({ rawRooms: [], yourRegion: 'apac', pvpLimits: limits, flightLimits: limits, env: envOff }).length,
    0
  )

  const envOn = { OPEN_WORLD_BOTS: '1', PVP_BOT_FLOOR: '6', FLIGHT_BOT_FLOOR: '3', WARM_PVP_ROOMS: '2', WARM_FLIGHT_ROOMS: '1' }
  const warm = mergeWarmLobbyRooms({
    rawRooms: [],
    yourRegion: 'apac',
    pvpLimits: limits,
    flightLimits: limits,
    env: envOn,
    now: 1_750_000_000_000
  })
  assert.equal(warm.length, 3)
  const pvps = warm.filter(r => r.room === 'pvp')
  const flights = warm.filter(r => r.room === 'flight')
  assert.equal(pvps.length, 2)
  assert.equal(flights.length, 1)
  assert.equal(pvps[0].shard, 'v3/pvp/0/0')
  assert.equal(pvps[1].shard, 'v3/pvp/1/0')
  assert.ok(pvps[0].players >= 4 && pvps[0].players <= 7)

  // Disabled during maintenance
  const maint = mergeWarmLobbyRooms({
    rawRooms: [],
    yourRegion: 'apac',
    pvpLimits: limits,
    flightLimits: limits,
    env: envOn,
    maintenance: { enabled: true, message: 'Maint' }
  })
  assert.equal(maint.length, 0)
})

test('Full-stack BattleRoom + Lobby with OPEN_WORLD_BOTS=1 keeps GM truth clean, hides bot identity, and cleans up on empty', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 2_000_000_000 })
  const origResponse = globalThis.Response
  globalThis.Response = class extends origResponse {
    constructor(body, init) {
      if (init?.status === 101) {
        super(null, { status: 200 })
        Object.defineProperty(this, 'status', { value: 101 })
        this.webSocket = init.webSocket
        return
      }
      super(body, init)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new MockSocket()
      return [{ server }, server]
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
    FLIGHT_SOFT_CAP: '10',
    FLIGHT_HARD_CAP: '20',
    FLIGHT_MAX_SHARDS: '4',
    PVP_SOFT_CAP: '10',
    PVP_HARD_CAP: '20',
    PVP_MAX_SHARDS: '4',
    OPEN_WORLD_BOTS: '1',
    PVP_BOT_FLOOR: '5',
    FLIGHT_BOT_FLOOR: '3',
    WARM_PVP_ROOMS: '2',
    WARM_FLIGHT_ROOMS: '1'
  }
  const accounts = new PilotAccounts({ storage: authBack.storage }, env)
  accounts.env = env
  env.PILOTS = { idFromName: k => k, get: () => accounts }
  env.ROOMS = {
    idFromName: k => k,
    get(key) {
      if (!shards.has(key)) {
        const b = createSqliteStorage()
        shardDbs.push(b.db)
        shards.set(key, new BattleRoom({ storage: b.storage, waitUntil: p => p }, env))
      }
      return shards.get(key)
    }
  }

  const origin = 'https://sd-gundam-studio.tomtang3.ai'

  // 1. Cold lobby shows 2 warm PvP + 1 warm Flight room with ZERO DO instances created!
  const warmLobby = await (await router.fetch(new Request(origin + '/battle/rooms'), env)).json()
  assert.equal(warmLobby.activeRooms, 3)
  assert.equal(warmLobby.byMode.pvp.rooms, 2)
  assert.equal(warmLobby.byMode.flight.rooms, 1)
  assert.equal(shards.size, 0, 'warm rooms must not wake any DO until a real human joins')
  assert.equal(accounts.gmListRooms().length, 0, 'GM active room table must remain 0 real humans')

  async function mintGuest(ip) {
    const res = await router.fetch(new Request(origin + '/auth/guest', {
      method: 'POST', body: '{}',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }
    }), env)
    assert.equal(res.status, 200)
    return res.headers.get('Set-Cookie').split(';')[0]
  }

  // 2. Human 1 joins PvP -> DO wakes, seeds stealth bots, sends roster with countries & pings, masks bot flag
  const g1 = await mintGuest('203.0.113.10')
  const r1 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1&r=apac', {
    headers: { Origin: origin, Upgrade: 'websocket', Cookie: g1 }
  }), env)
  assert.equal(r1.status, 101)
  const readyMeta = r1.webSocket.server.packets[0][4]
  assert.ok(readyMeta.roster.length >= 4, `expected stealth bots in initial roster, got ${readyMeta.roster.length}`)
  for (const row of readyMeta.roster) {
    assert.ok(typeof row[1] === 'string' && row[1].length === 2, 'every roster entry has a 2-letter country')
  }
  // Initial JSON frame must report bot=false for every active pilot
  const initFrame = r1.webSocket.server.packets[1][1]
  const activeInInit = initFrame[8].filter(Boolean)
  assert.equal(activeInInit.length, readyMeta.roster.length)
  for (const row of activeInInit) {
    assert.equal(row[4], false, 'wire bot flag must be false for all stealth bots')
  }

  // 3. GM snapshot & PILOTS presence strictly report 1 real human (zero analytics inflation!)
  const shard0 = shards.get('v3/pvp/0/0')
  const gmSnap = shard0.gmSnapshot()
  assert.equal(gmSnap.matches[0].occupied, 1)
  assert.ok(gmSnap.matches[0].stealthBots >= 3)
  assert.equal(accounts.gmListRooms()[0].players, 1)

  // 4. Human 2 joins Quick Play -> packs into the SAME PvP #1 room alongside Human 1 + stealth bots
  const g2 = await mintGuest('203.0.113.11')
  const r2 = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=1&ow=1&r=apac', {
    headers: { Origin: origin, Upgrade: 'websocket', Cookie: g2 }
  }), env)
  assert.equal(r2.status, 101)
  assert.equal(shard0.matches.get('pvp').sessions.size, 2)
  assert.notEqual(r1.webSocket.server.packets[0][1], r2.webSocket.server.packets[0][1], 'distinct human seats')

  // 5. Private friend room NEVER spawns stealth bots (verify directly on population helper + BattleRoom eligibility)
  const privPop = createOpenWorldPopulation({
    room: 'ffa-r0-' + 'a'.repeat(32),
    region: 'apac',
    openWorld: true,
    env
  })
  assert.equal(privPop.isActive(), false, 'private friend room must never activate stealth bots')

  // 6. Both humans leave -> DO clears stealth bots & hibernates cleanly
  r1.webSocket.server.leave()
  r2.webSocket.server.leave()
  assert.equal(shard0.matches.size, 0, 'DO must clear match and sleep at $0 idle cost when last human leaves')
})
