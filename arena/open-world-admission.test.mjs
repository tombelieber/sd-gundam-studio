import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from './auth-store.mjs'
import { createMatch, join, step } from './sim.mjs'
import { decodeFrame, protocol } from './network-wire.mjs'
import { hintForKey, publicShards, validShard } from './network-regions.mjs'
import { isFlight, isFollow, isPvp, validRoom } from './network-admission.mjs'
import { sandboxLimits } from './world-config.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}' }
    }
    return next(specifier, context)
  }
})
const { default: router, BattleRoom } = await import('./worker.mjs')
hook.deregister()

class MockSocket {
  events = {}
  packets = []
  raw = []
  bufferedAmount = 0
  accept() {}
  addEventListener(name, fn) { this.events[name] = fn }
  send(data) {
    this.raw.push(data)
    if (typeof data === 'string') this.packets.push(JSON.parse(data))
  }
  close(code, reason) { this.closed = true; this.code = code; this.reason = reason }
  input(data) { this.events.message({ data: typeof data === 'string' || ArrayBuffer.isView(data) || data instanceof ArrayBuffer ? data : JSON.stringify(data) }) }
  leave() { this.events.close() }
}

function createSqliteStorage() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const sql = {
    exec(query, ...params) {
      const trimmed = query.trim()
      if (trimmed.includes(';') && !params.length) {
        db.exec(trimmed)
        return { toArray: () => [] }
      }
      const stmt = db.prepare(trimmed)
      if (/^(SELECT|WITH)/i.test(trimmed) || /RETURNING/i.test(trimmed)) {
        const rows = stmt.all(...params)
        return { toArray: () => rows }
      }
      stmt.run(...params)
      return { toArray: () => [] }
    }
  }
  return {
    sql,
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

function harness(t, envOverrides = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 })
  const originalResponse = globalThis.Response
  globalThis.Response = class MockResponse {
    constructor(body, init = {}) {
      this.body = body
      this.status = init.status ?? 200
      this.webSocket = init.webSocket
      this.headers = new Headers(init.headers)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new MockSocket()
      return [{ server }, server]
    }
  }
  t.after(() => {
    globalThis.Response = originalResponse
    delete globalThis.WebSocketPair
  })

  const authStorage = createSqliteStorage()
  const store = createStore(authStorage)
  const shards = new Map()
  const shardStorages = new Map()
  const probes = []
  let seq = 0

  const env = {
    FLIGHT_SOFT_CAP: '64',
    FLIGHT_HARD_CAP: '100',
    FLIGHT_MAX_SHARDS: '4',
    PVP_SOFT_CAP: '64',
    PVP_HARD_CAP: '100',
    PVP_MAX_SHARDS: '4',
    ...envOverrides,
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        admit: async (digest, shard, followRoom) => store.session(digest, Date.now(), shard, followRoom),
        admitFollow: async (digest, code) => {
          const mode = code[3] === 'p' ? 'pvp' : 'flight'
          return store.resolveFollow(digest, code, mode, Date.now())
        }
      })
    },
    ROOMS: {
      idFromName: name => name,
      get(key, options) {
        if (!key.startsWith('probe/')) {
          assert.ok(validShard(key), 'invalid shard ' + key)
          if (options?.locationHint) assert.equal(options.locationHint, hintForKey(key))
        }
        probes.push(key)
        if (!shards.has(key)) {
          const st = createSqliteStorage()
          shardStorages.set(key, st)
          shards.set(key, new BattleRoom({ storage: st, waitUntil: p => p }, env))
        }
        return shards.get(key)
      }
    }
  }

  async function issuePilot(name = 'Pilot', idOverride) {
    const n = ++seq
    const handle = idOverride ?? String(n).padStart(43, 'P')
    const rawToken = String(n).padStart(64, 'a')
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken))))
      .map(b => b.toString(16).padStart(2, '0')).join('')
    const credId = 'cred-' + n
    store.issue({ id: credId, handle, name, publicKey: new Uint8Array([1, 2, 3]), counter: 0 }, true, digest, Date.now())
    return { rawToken, digest, handle, name }
  }

  async function open(path, pilot, cf = { colo: 'SIN' }) {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const req = new Request(origin + '/battle/' + path, {
      headers: {
        Origin: origin,
        Upgrade: 'websocket',
        Cookie: '__Host-Pilot=' + pilot.rawToken
      }
    })
    Object.defineProperty(req, 'cf', { value: cf })
    const res = await router.fetch(req, env)
    return res
  }

  async function logout(pilot) {
    const removed = store.drop(pilot.digest)
    for (const { token_hash, shards: rawShards } of removed) {
      for (const key of JSON.parse(rawShards)) {
        shards.get(key)?.revoke(token_hash)
      }
    }
  }

  return { env, shards, shardStorages, probes, issuePilot, open, logout, advance: ms => t.mock.timers.tick(ms) }
}

test('capacity limits stay independently configurable per sandbox mode and preserve legacy 10-seat modes', () => {
  const flightOnly = { FLIGHT_SOFT_CAP: '64', FLIGHT_HARD_CAP: '100', PVP_SOFT_CAP: '10', PVP_HARD_CAP: '10' }
  assert.deepEqual(sandboxLimits('flight', flightOnly), { soft: 64, hard: 100, maxShards: 4, openWorld: true })
  assert.deepEqual(sandboxLimits('pvp', flightOnly), { soft: 10, hard: 10, maxShards: 2, openWorld: false })
  assert.deepEqual(sandboxLimits('quick', flightOnly), { soft: 10, hard: 10, maxShards: 2, openWorld: false })
  assert.deepEqual(sandboxLimits('relay', flightOnly), { soft: 10, hard: 10, maxShards: 2, openWorld: false })
  assert.deepEqual(sandboxLimits('clash', flightOnly), { soft: 10, hard: 10, maxShards: 2, openWorld: false })
  assert.deepEqual(sandboxLimits('flight', {}), { soft: 10, hard: 10, maxShards: 2, openWorld: false })
  assert.equal(publicShards('flight', 'apac', 4, true).length, 4)
  assert.ok(publicShards('flight', 'apac', 4, true).every(k => k.startsWith('v3/flight/') && hintForKey(k) === 'apac'))
})

test('63->64 ordinary joins work, 65th prefers a new world, authorized friend joins 65..100, and 101st is rejected', async t => {
  const { shards, issuePilot, open } = harness(t)
  const pilots = []
  const sockets = []

  // Fill shard 0 up to 64 ordinary joins; shard 1 must NOT be created prematurely.
  for (let i = 0; i < 64; i++) {
    const p = await issuePilot('Pilot ' + i)
    pilots.push(p)
    const res = await open('flight?v=3&role=' + (i % 3) + '&ow=1', p)
    assert.equal(res.status, 101)
    const sock = res.webSocket.server
    assert.equal(sock.packets[0][0], 'ready')
    assert.equal(sock.packets[0][1], i)
    sockets.push(sock)
  }
  assert.deepEqual([...shards.keys()], ['v3/flight/0/0'])
  assert.equal(shards.get('v3/flight/0/0').matches.get('flight').sessions.size, 64)

  // Inspect seat IDs 0, 9, 10, 63 and verify server-minted follow code on host.
  const hostMeta = sockets[0].packets[0][4]
  assert.equal(hostMeta.hard, 100)
  assert.equal(hostMeta.soft, 64)
  assert.ok(isFollow(hostMeta.follow))
  assert.ok(validRoom(hostMeta.follow) && isFlight(hostMeta.follow) && !isPvp(hostMeta.follow))

  // 65th ordinary arrival prefers a new world (shard 1), leaving shard 0 at 64.
  const ordinary65 = await issuePilot('Ordinary 65')
  const ordRes = await open('flight?v=3&role=0&ow=1', ordinary65)
  assert.equal(ordRes.status, 101)
  const ordSock = ordRes.webSocket.server
  assert.equal(ordSock.packets[0][0], 'ready')
  assert.equal(ordSock.packets[0][1], 0) // seat 0 in shard 1!
  assert.deepEqual([...shards.keys()], ['v3/flight/0/0', 'v3/flight/1/0'])
  assert.equal(shards.get('v3/flight/0/0').matches.get('flight').sessions.size, 64)
  assert.equal(shards.get('v3/flight/1/0').matches.get('flight').sessions.size, 1)

  // Friends using host's follow code join shard 0 above 64, up to seat 99 (100 total).
  const friendSockets = []
  for (let i = 64; i < 100; i++) {
    const f = await issuePilot('Friend ' + i)
    const res = await open(hostMeta.follow + '?v=3&role=' + (i % 3) + '&ow=1', f)
    assert.equal(res.status, 101)
    const sock = res.webSocket.server
    assert.equal(sock.packets[0][0], 'ready')
    assert.equal(sock.packets[0][1], i)
    friendSockets.push(sock)
  }
  assert.equal(shards.get('v3/flight/0/0').matches.get('flight').sessions.size, 100)
  assert.equal(shards.get('v3/flight/1/0').matches.get('flight').sessions.size, 1)

  // 101st friend MUST be rejected with Room full and NEVER swapped into shard 1.
  const friend101 = await issuePilot('Friend 101')
  const fullRes = await open(hostMeta.follow + '?v=3&role=0&ow=1', friend101)
  assert.deepEqual(fullRes.webSocket.server.packets[0], ['error', 'Room full'])
  assert.equal(shards.get('v3/flight/0/0').matches.get('flight').sessions.size, 100)
  assert.equal(shards.get('v3/flight/1/0').matches.get('flight').sessions.size, 1)

  // Duplicate seat check on an already-seated pilot yields Already playing.
  const dupRes = await open(hostMeta.follow + '?v=3&role=0&ow=1', pilots[0])
  assert.deepEqual(dupRes.webSocket.server.packets[0], ['error', 'Already playing'])

  // Seat reuse: seat 64 leaves, next friend takes exact seat 64.
  friendSockets[0].leave()
  assert.equal(shards.get('v3/flight/0/0').matches.get('flight').sessions.size, 99)
  const reuse = await open(hostMeta.follow + '?v=3&role=1&ow=1', friend101)
  assert.equal(reuse.webSocket.server.packets[0][0], 'ready')
  assert.equal(reuse.webSocket.server.packets[0][1], 64)

  // Cleanup: everyone leaves -> exact cleanup.
  reuse.webSocket.server.leave()
  for (const s of [...sockets, ...friendSockets.slice(1), ordSock]) s.leave()
  assert.equal(shards.get('v3/flight/0/0').matches.size, 0)
  assert.equal(shards.get('v3/flight/1/0').matches.size, 0)
})

test('simultaneous upgrades cannot exceed 100 seats, older clients are rejected cleanly, and logout revokes follow tokens', async t => {
  const { shards, issuePilot, open, logout } = harness(t)
  const host = await issuePilot('Host')
  const hostRes = await open('pvp?v=3&role=0&ow=1', host)
  const hostSock = hostRes.webSocket.server
  const follow = hostSock.packets[0][4].follow
  assert.ok(isFollow(follow) && isPvp(follow))

  // Older client (missing ow=1) is rejected cleanly before consuming a seat.
  const oldPilot = await issuePilot('OldClient')
  const oldFast = await open('pvp?v=3&role=0', oldPilot)
  assert.deepEqual(oldFast.webSocket.server.packets[0], ['error', 'Invalid pilot or outdated client'])
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 1)

  // Legacy hello client without query also rejected on hello and releases its hold.
  const oldHelloRes = await open('pvp', oldPilot)
  const oldHello = oldHelloRes.webSocket.server
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 2)
  oldHello.input([protocol, 0, 'Old'])
  assert.deepEqual(oldHello.packets[0], ['error', 'Invalid pilot or outdated client'])
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 1)

  // 110 simultaneous friend upgrades -> exactly 99 admitted (100 total), 11 rejected.
  const racers = await Promise.all(Array.from({ length: 110 }, (_, i) => issuePilot('Racer ' + i)))
  const results = await Promise.all(racers.map(p => open(follow + '?v=3&role=0&ow=1', p)))
  const admitted = results.filter(r => r.webSocket.server.packets[0]?.[0] === 'ready')
  const denied = results.filter(r => r.webSocket.server.packets[0]?.[0] === 'error')
  assert.equal(admitted.length, 99)
  assert.equal(denied.length, 11)
  assert.equal(new Set([0, ...admitted.map(r => r.webSocket.server.packets[0][1])]).size, 100)
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 100)

  // Host logs out -> host socket dropped AND follow token immediately revoked via CASCADE.
  await logout(host)
  assert.equal(hostSock.reason, 'Sign in again')
  assert.equal(shards.get('v3/pvp/0/0').matches.get('pvp').sessions.size, 99)
  const afterRevoke = await open(follow + '?v=3&role=0&ow=1', await issuePilot('LateFriend'))
  assert.deepEqual(afterRevoke.webSocket.server.packets[0], ['error', 'World invite expired'])

  // Forged / cross-mode follow code rejected cleanly.
  const forged = 'fw-f-' + 'f'.repeat(32)
  const forgedRes = await open(forged + '?v=3&role=0&ow=1', await issuePilot('Forged'))
  assert.deepEqual(forgedRes.webSocket.server.packets[0], ['error', 'World invite expired'])

  for (const r of admitted) r.webSocket.server.leave()
  assert.equal(shards.get('v3/pvp/0/0').matches.size, 0)
})

test('region isolation holds with no cross-region overflow and /battle/probe validates regions strictly', async t => {
  const { env, shards, issuePilot, open } = harness(t, {
    FLIGHT_SOFT_CAP: '10',
    FLIGHT_HARD_CAP: '12',
    FLIGHT_MAX_SHARDS: '2'
  })
  // Fill both APAC shards to hard cap (24 pilots).
  const held = []
  for (let i = 0; i < 24; i++) {
    const p = await issuePilot('Apac ' + i)
    const res = await open('flight?v=3&role=0&ow=1&r=apac', p, { colo: 'SIN' })
    assert.equal(res.webSocket.server.packets[0][0], 'ready')
    held.push(res.webSocket.server)
  }
  assert.deepEqual([...shards.keys()].sort(), ['v3/flight/0/0', 'v3/flight/1/0'])
  // 25th APAC pilot is rejected rather than overflowing to wnam/enam/weur.
  const overflow = await open('flight?v=3&role=0&ow=1&r=apac', await issuePilot('Overflow'), { colo: 'SIN' })
  assert.deepEqual(overflow.webSocket.server.packets[0], ['error', 'All matches are busy'])
  assert.equal(shards.size, 2)

  // /battle/probe accepts only the 4 valid regions and rejects invalid params or cross-site fetches.
  const okProbe = await router.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/battle/probe?r=weur', {
    headers: { 'Sec-Fetch-Site': 'same-origin' }
  }), env)
  assert.equal(okProbe.status, 204)
  const badRegion = await router.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/battle/probe?r=mars'), env)
  assert.equal(badRegion.status, 400)
  const extraParam = await router.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/battle/probe?r=apac&shard=0'), env)
  assert.equal(extraParam.status, 400)
  const crossSite = await router.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/battle/probe?r=apac', {
    headers: { 'Sec-Fetch-Site': 'cross-site' }
  }), env)
  assert.equal(crossSite.status, 403)

  for (const s of held) s.leave()
})

test('100-seat PvP spawns do not repeat a 10-slot ring and combat credit works across seats 0..99', () => {
  const s = createMatch('pvp', 0.42, 100)
  assert.equal(s.players.length, 100)
  for (let i = 0; i < 100; i++) join(s, i, i % 3, 'Pilot ' + i)
  // Every pilot has a unique team (0..99) and distinct spawn coordinates (no 10-slot repeat).
  assert.equal(new Set(s.players.map(p => p.team)).size, 100)
  const coords = new Set(s.players.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`))
  assert.equal(coords.size, 100)
  // Seat 99 kills seat 64 -> kill credit, target IDs, shielding, and respawn work at high seat IDs.
  const shooter = s.players[99], victim = s.players[64]
  Object.assign(shooter, { x: 0, y: 80, z: 25, yaw: 0, pitch: 0, invuln: 0 })
  Object.assign(victim, { x: 0, y: 80, z: 5, yaw: Math.PI, pitch: 0, invuln: 0, hp: 1 })
  const inputs = Array(100).fill(null)
  inputs[99] = { fire: true, lock: true, weapon: 2, yaw: 0, pitch: 0 }
  step(s, inputs, 1 / 60)
  assert.equal(shooter.target, 64)
  inputs[99] = { fire: false, lock: true, weapon: 2, yaw: 0, pitch: 0 }
  step(s, inputs, 8 / 60)
  assert.equal(victim.hp, 0)
  assert.equal(shooter.kills, 1)
  assert.equal(victim.deaths, 1)
  assert.ok(victim.respawn > 3.2 && victim.respawn <= 3.5)
  assert.ok(s.events.some(e => e.type === 'kill' && e.id === 99 && e.target === 64))
  // Respawn after 3.5s restores protection and keeps team=64.
  step(s, [], 3.6)
  assert.equal(victim.hp, victim.maxHp)
  assert.ok(victim.invuln > 0)
  assert.equal(victim.team, 64)
})

test('ow=1 fast join emits region metadata, switches to SGF4 binary on tick 1, ignores legacy hello, and allows 20s idle in free flight', async t => {
  const { issuePilot, open, advance } = harness(t)
  const { flightPacket, BINARY_OW_MAGIC } = await import('./network-wire.mjs')

  const host = await issuePilot('HostBin')
  const hostRes = await open('flight?v=3&role=0&ow=1&r=apac', host, { colo: 'SIN' })
  assert.equal(hostRes.status, 101)
  const sock = hostRes.webSocket.server
  assert.equal(sock.packets[0][0], 'ready')
  const meta = sock.packets[0][4]
  assert.equal(meta.region, 'apac')
  assert.ok(isFollow(meta.follow))

  // Legacy hello echo must be silently ignored even though session.binary is already enabled.
  sock.input([protocol, 0, 'Untrusted'])
  assert.equal(sock.reason, undefined)

  // Tick 1 immediately streams SGF4 binary (never 6+ JSON frames first).
  advance(20)
  const firstBin = sock.raw.find(frame => typeof frame !== 'string')
  assert.ok(firstBin, 'Expected SGF4 binary frame immediately on tick 1')
  const payload = firstBin.subarray(5)
  assert.equal(new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true), BINARY_OW_MAGIC)
  const decoded = flightPacket(firstBin, [], null)
  assert.equal(decoded.frame.shared, true)
  assert.equal(decoded.frame.activeCount, 1)

  // Follow join also receives region metadata.
  const friend = await issuePilot('FriendBin')
  const followRes = await open(meta.follow + '?v=3&role=1&ow=1', friend, { colo: 'LAX' })
  assert.equal(followRes.status, 101)
  assert.equal(followRes.webSocket.server.packets[0][4].region, 'apac')

  // Idle 45s in free flight keeps socket alive; past 75s drops.
  for (let i = 0; i < 45; i++) advance(1000)
  assert.equal(sock.reason, undefined)
  for (let i = 0; i < 32; i++) advance(1000)
  assert.equal(sock.reason, 'Connection timed out')

  // Competitive 5v5 retains 12s idle timeout.
  const fighter = await issuePilot('Fighter')
  const clashRes = await open('clash?v=3&role=0', fighter, { colo: 'SIN' })
  const clashSock = clashRes.webSocket.server
  assert.equal(clashSock.packets[0][0], 'ready')
  for (let i = 0; i < 13; i++) advance(1000)
  assert.equal(clashSock.reason, 'Connection timed out')
})

test('distantSeat preserves PvP kills, deaths, assists, and damage across SGF4 frames', async () => {
  const { createInterestManager } = await import('./world-interest.mjs')
  const { decodeOpenWorldFrame } = await import('./network-binary-ow.mjs')
  const s = createMatch('pvp', 0.2, 100)
  const me = join(s, 0, 0, 'Me')
  const far = join(s, 1, 1, 'Sniper')
  Object.assign(me, { x: 0, y: 20, z: 0 })
  Object.assign(far, { x: 100, y: 20, z: 0, kills: 7, deaths: 2, assists: 3, damage: 1450, healing: 120 })
  const mgr = createInterestManager(100)
  const view = mgr.createView()
  mgr.prepare(s)
  const f1 = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), [], null)
  assert.equal(f1.players[1].distant, false)
  assert.equal(f1.players[1].kills, 7)

  far.x = 900
  mgr.prepare(s)
  const f2 = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), f1.damageChunks, f1)
  assert.equal(f2.players[1].distant, true)
  assert.equal(f2.players[1].kills, 7)
  assert.equal(f2.players[1].deaths, 2)
  assert.equal(f2.players[1].assists, 3)
  assert.equal(f2.players[1].damage, 1450)
  assert.equal(f2.players[1].healing, 120)
})
