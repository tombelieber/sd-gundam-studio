import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {registerHooks} from 'node:module'
import {decodeReplayContainer, maybeGunzip} from './replay-format.mjs'
import {replayRequest} from './replay-api.mjs'
import {createReplayStore} from './replay-store.mjs'

class FakeDurableObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env }
}
class FakeSocket extends EventTarget {
  readyState = 1
  bufferedAmount = 0
  sent = []
  accept() {}
  send(data) { this.sent.push(data) }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')) }
}
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return {shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(c,e){this.ctx=c;this.env=e} }'}
    return next(specifier, context)
  }
})
const {BattleRoom} = await import('./worker.mjs')
const {PilotAccounts} = await import('./auth-accounts.mjs')

function makeSqlStorage() {
  const db = new DatabaseSync(':memory:')
  const kvMap = new Map()
  return {
    kv: {
      get: k => kvMap.get(k),
      put: (k, v) => kvMap.set(k, v),
      delete: k => kvMap.delete(k)
    },
    sql: {
      exec(sql, ...params) {
        if (!params.length) {
          if (/^\s*SELECT\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
            return {toArray: () => db.prepare(sql).all()}
          }
          db.exec(sql)
          return {toArray: () => []}
        }
        const stmt = db.prepare(sql)
        if (/^\s*SELECT\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
          return {toArray: () => stmt.all(...params)}
        }
        stmt.run(...params)
        return {toArray: () => []}
      }
    },
    transactionSync: fn => fn()
  }
}

function makeR2() {
  const objects = new Map()
  return {
    objects,
    put: async (key, body) => {
      let bytes
      if (body instanceof Uint8Array) bytes = body
      else if (body instanceof ArrayBuffer) bytes = new Uint8Array(body)
      else {
        const reader = body.getReader()
        const chunks = []
        let total = 0
        for (;;) {
          const {done, value} = await reader.read()
          if (done) break
          chunks.push(value)
          total += value.byteLength
        }
        bytes = new Uint8Array(total)
        let off = 0
        for (const c of chunks) { bytes.set(c, off); off += c.byteLength }
      }
      objects.set(key, bytes)
    },
    get: async key => {
      const data = objects.get(key)
      if (!data) return null
      return {
        body: new ReadableStream({
          start(controller) { controller.enqueue(data); controller.close() }
        })
      }
    },
    delete: async key => { objects.delete(key) }
  }
}

test('end-to-end replay lifecycle: BattleRoom record -> R2 -> PilotAccounts -> replayRequest -> pin -> delete', async () => {
  const origPair = globalThis.WebSocketPair
  const origResponse = globalThis.Response
  globalThis.WebSocketPair = class {
    constructor() {
      const a = new FakeSocket(), b = new FakeSocket()
      this[0] = a; this[1] = b
    }
  }
  globalThis.Response = class extends origResponse {
    constructor(body, init) {
      if (init?.status === 101) {
        super(null, {status: 200})
        this.webSocket = init.webSocket
      } else super(body, init)
    }
  }

  try {
    const r2 = makeR2()
    const waitList = []
    const ctx = {
      storage: makeSqlStorage(),
      waitUntil: p => waitList.push(p)
    }
    const env = {REPLAYS: r2}
    const accounts = new PilotAccounts(ctx, env)
    env.PILOTS = {
      idFromName: name => name,
      get: () => accounts
    }
    const room = new BattleRoom({storage: makeSqlStorage(), waitUntil: p => waitList.push(p)}, env)
    const origin = 'https://sd-gundam-studio.tomtang3.ai'

    const now = Date.now()
    const entry = {
      id: 'A'.repeat(43),
      name: 'KiraE2E',
      session: 'b'.repeat(64),
      origin,
      region: 'apac',
      shard: 'v3/pvp/0/0',
      issued: now,
      expiresAt: now + 60_000,
      binding: '0'.repeat(32)
    }

    const req = new Request(`${origin}/battle/pvp?v=3&role=0&ow=1&r=apac`, {
      headers: {
        Upgrade: 'websocket',
        Origin: origin,
        'X-Pilot-Entry': encodeURIComponent(JSON.stringify(entry))
      }
    })
    const upgradeRes = await room.fetch(req)
    assert.ok(upgradeRes.webSocket, `Expected WS upgrade, got HTTP ${upgradeRes.status}`)
    const match = room.matches.get('pvp')
    assert.ok(match)
    assert.ok(match.recorder)

    // Step 15 simulated ticks so gmFlushReplay produces a valid multi-frame SGR1 archive
    match.state.time = 1
    for (let i = 0; i < 36; i++) {
      match.state.time += match.tick
      match.state.events.push(i === 5 ? {type: 'shot', id: 0, weapon: 5, x: 1, y: 12, z: -10} : {type: 'dash', id: 0})
      match.recorder.captureTick(match.state, match.slots, Date.now())
      match.state.events.length = 0
    }

    const flushed = await room.gmFlushReplay('pvp')
    assert.equal(flushed.ok, true)
    assert.equal(flushed.mode, 'pvp')
    assert.ok(r2.objects.has(`replays/${flushed.code}.sgrep.gz`))

    // Verify public listing & metadata API
    const recentRes = await replayRequest(new Request(`${origin}/api/replays/recent?mode=pvp&sort=recent`), env)
    assert.equal(recentRes.status, 200)
    const recent = await recentRes.json()
    assert.equal(recent.replays.length, 1)
    assert.equal(recent.replays[0].code, flushed.code)
    assert.equal(recent.replays[0].region, 'apac')
    assert.equal(recent.replays[0].roomRaw, undefined)

    // Verify data download & full SGR1 decode
    const dataRes = await replayRequest(new Request(`${origin}/api/replays/${flushed.code}/data`), env)
    assert.equal(dataRes.status, 200)
    const raw = await maybeGunzip(new Uint8Array(await dataRes.arrayBuffer()))
    const decoded = decodeReplayContainer(raw)
    assert.ok(decoded.frames.length >= 10)
    assert.equal(decoded.frames[0].shared, true)

    // Verify pin moves object from replays/ -> pinned/
    const pinned = await accounts.gmPinReplay(flushed.code, true)
    assert.equal(pinned.ok, true)
    assert.equal(r2.objects.has(`replays/${flushed.code}.sgrep.gz`), false)
    assert.equal(r2.objects.has(`pinned/${flushed.code}.sgrep.gz`), true)

    // Verify delete removes both SQLite row and R2 object
    const deleted = await accounts.gmDeleteReplay(flushed.code)
    assert.equal(deleted.ok, true)
    assert.equal(r2.objects.has(`pinned/${flushed.code}.sgrep.gz`), false)
    assert.equal((await replayRequest(new Request(`${origin}/api/replays/${flushed.code}`), env)).status, 404)

    match.gmCleanup?.()
    clearTimeout(match.timer)
    clearTimeout(match.persistTimer)
    clearTimeout(match.presenceTimer)
    await Promise.allSettled(waitList)
  } finally {
    globalThis.WebSocketPair = origPair
    globalThis.Response = origResponse
  }
})
