import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createStore } from './auth-store.mjs'
import { createRateWindow } from './rate-window.mjs'
import { createTelemetryStore } from './telemetry-store.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(ctx, env){ this.ctx = ctx; this.env = env } }' }
    }
    return next(specifier, context)
  }
})
const { PilotAccounts } = await import('./auth-accounts.mjs')
hook.deregister()

function instrumentedBacking(t, seedSql = null) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  if (seedSql) db.exec(seedSql)
  const kv = new Map()
  const kvOps = []
  const executed = []
  const plans = new Map()
  return {
    db,
    kvOps,
    executed,
    plans,
    storage: {
      kv: {
        get(k) { kvOps.push(['get', k]); return kv.get(k) },
        put(k, v) { kvOps.push(['put', k]); kv.set(k, v) }
      },
      sql: {
        exec(text, ...args) {
          if (/^(?:CREATE|ALTER|DROP)\s/i.test(text.trim())) return db.exec(text)
          executed.push(text)
          if (!plans.has(text)) {
            const plan = db.prepare('EXPLAIN QUERY PLAN ' + text).all(...args).map(r => r.detail)
            plans.set(text, plan)
          }
          const result = db.prepare(text).all(...args)
          return { toArray: () => result }
        }
      },
      transactionSync(fn) {
        db.exec('BEGIN')
        try {
          const result = fn()
          db.exec('COMMIT')
          return result
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      }
    }
  }
}

function sample(overrides = {}) {
  return {
    kind: 'heartbeat',
    revision: 'rev-budget-1',
    mode: 'flight',
    quality: 2,
    device: 'desktop',
    colo: 'HKG',
    frames: 900,
    fps: 60,
    p50: 16.5,
    p95: 18.2,
    p99: 21.0,
    maxMs: 24.0,
    hitches33: 0,
    hitches50: 0,
    freezes120: 0,
    freezes250: 0,
    verdict: 'smooth',
    cause: 'smooth',
    tag: '',
    programs: 80,
    textures: 60,
    heapMb: 240,
    ...overrides
  }
}

function assertNoFullTableScan(plans, allowedPatterns = []) {
  for (const [sql, details] of plans) {
    if (allowedPatterns.some(re => re.test(sql))) continue
    for (const line of details) {
      if (/\bSCAN\b/.test(line) && !/\bCONSTANT ROW\b/.test(line)) {
        assert.fail(`Table/index SCAN detected on hotpath:\nSQL: ${sql}\nPLAN: ${JSON.stringify(details)}`)
      }
    }
  }
}

test('createRateWindow enforces per-key sliding caps, expires old entries, and bounds memory', () => {
  const rw = createRateWindow({ windowMs: 1000, limit: 3, maxKeys: 4 })
  assert.equal(rw.take('a', 100), true)
  assert.equal(rw.take('a', 200), true)
  assert.equal(rw.take('a', 300), true)
  assert.equal(rw.take('a', 400), false)
  // Oldest entry at 100 expires at 1100
  assert.equal(rw.take('a', 1100), true)
  // Memory stays bounded at maxKeys
  for (let i = 0; i < 20; i++) rw.take('k' + i, 1200 + i)
  assert.ok(rw.size() <= 5)
})

test('telemetry store upgrades legacy schema cleanly, has zero full-table scans, and keeps ingest O(1)', t => {
  // Seed exact legacy production schema (including telemetry_rates + old telemetry_events_ts + 520 rows at high IDs)
  const legacySql = `
    CREATE TABLE telemetry_rates (client TEXT NOT NULL, expiry INTEGER NOT NULL) STRICT;
    CREATE INDEX telemetry_rate_lookup ON telemetry_rates(client, expiry);
    CREATE INDEX telemetry_rate_expiry ON telemetry_rates(expiry);
    CREATE TABLE telemetry_buckets (
      bucket INTEGER NOT NULL, revision TEXT NOT NULL, mode TEXT NOT NULL,
      samples INTEGER NOT NULL, frames INTEGER NOT NULL, smooth INTEGER NOT NULL,
      hitches33 INTEGER NOT NULL, hitches50 INTEGER NOT NULL, freezes120 INTEGER NOT NULL,
      freezes250 INTEGER NOT NULL, crashes INTEGER NOT NULL, fps_sum REAL NOT NULL,
      p50_sum REAL NOT NULL, p95_sum REAL NOT NULL, p99_sum REAL NOT NULL, max_ms REAL NOT NULL,
      PRIMARY KEY (bucket, revision, mode)
    ) STRICT;
    CREATE TABLE telemetry_causes (
      bucket INTEGER NOT NULL, cause TEXT NOT NULL, count INTEGER NOT NULL, max_ms REAL NOT NULL,
      PRIMARY KEY (bucket, cause)
    ) STRICT;
    CREATE TABLE telemetry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL,
      revision TEXT NOT NULL, mode TEXT NOT NULL, quality INTEGER NOT NULL, device TEXT NOT NULL,
      colo TEXT NOT NULL, frames INTEGER NOT NULL, fps INTEGER NOT NULL, p50 REAL NOT NULL,
      p95 REAL NOT NULL, p99 REAL NOT NULL, max_ms REAL NOT NULL, hitches50 INTEGER NOT NULL,
      freezes120 INTEGER NOT NULL, freezes250 INTEGER NOT NULL, verdict TEXT NOT NULL,
      cause TEXT NOT NULL, tag TEXT NOT NULL, programs INTEGER NOT NULL, textures INTEGER NOT NULL,
      heap_mb INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX telemetry_events_ts ON telemetry_events(ts DESC);
  `
  const backing = instrumentedBacking(t, legacySql)
  const baseTs = 1_760_000_000_000
  const insertEvent = backing.db.prepare(
    'INSERT INTO telemetry_events(id, ts, kind, revision, mode, quality, device, colo, frames, fps, p50, p95, p99, max_ms, hitches50, freezes120, freezes250, verdict, cause, tag, programs, textures, heap_mb) ' +
    'VALUES(?, ?, ?, ?, ?, 2, ?, ?, 900, 60, 16, 18, 21, 24, 0, 0, 0, ?, ?, ?, 50, 50, 200)'
  )
  for (let i = 0; i < 520; i++) {
    const isIncident = i % 50 === 0
    insertEvent.run(
      25_000 + i,
      baseTs + i * 1000,
      isIncident ? 'freeze-alert' : 'heartbeat',
      'legacy-rev',
      'flight',
      'desktop',
      'HKG',
      isIncident ? 'degraded' : 'smooth',
      isIncident ? 'shader-compile' : 'smooth',
      ''
    )
  }

  const store = createTelemetryStore(backing.storage)

  // Legacy data remains readable through the upgraded indexes
  const preSummary = store.summary('24h', baseTs + 600_000)
  assert.equal(preSummary.recentReports.length, 30)
  assert.equal(preSummary.recentIncidents.length, 11)
  assert.equal(preSummary.recentReports[0].id, 25_519)

  // Measure steady-state ingest budget over 100 smooth reports
  backing.executed.length = 0
  for (let i = 0; i < 100; i++) {
    const r = store.ingest(sample(), 'client-' + (i % 20), baseTs + 601_000 + i * 1000)
    assert.equal(r.accepted, true)
  }
  const statementsPerIngest = backing.executed.length / 100
  assert.ok(statementsPerIngest <= 2.3, `Expected <= 2.3 SQL statements/ingest, got ${statementsPerIngest}`)

  // Legacy overflow (>400) was pruned efficiently down to <= 432 rows
  const { n: retained } = backing.db.prepare('SELECT COUNT(*) AS n FROM telemetry_events').get()
  assert.ok(retained >= 400 && retained <= 432, `Expected bounded retention 400..432, got ${retained}`)

  // Rate-limited flood costs ZERO SQL queries
  for (let i = 0; i < 40; i++) {
    assert.equal(store.ingest(sample(), 'flood', baseTs + 800_000 + i).accepted, true)
  }
  backing.executed.length = 0
  for (let i = 0; i < 10; i++) {
    assert.equal(store.ingest(sample(), 'flood', baseTs + 800_100 + i).accepted, false)
  }
  assert.equal(backing.executed.length, 0, 'Rate-limited telemetry floods must execute zero SQL queries')

  // Summary also has zero full-table scans
  store.summary('24h', baseTs + 900_000)
  assertNoFullTableScan(backing.plans)
})

test('auth store hotpaths avoid full-table scans at scale, cache gm_config, and upgrade legacy data safely', t => {
  const legacySql = `
    CREATE TABLE credentials (
      id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      public_key BLOB NOT NULL, counter INTEGER NOT NULL CHECK(counter BETWEEN 0 AND 4294967295),
      provider TEXT NOT NULL DEFAULT 'passkey'
    ) STRICT;
    CREATE TABLE challenges (
      flow TEXT PRIMARY KEY, purpose TEXT NOT NULL, origin TEXT NOT NULL, challenge TEXT NOT NULL,
      handle TEXT, name TEXT, expiry INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX challenge_deadline ON challenges(expiry);
    CREATE TABLE rates (client TEXT NOT NULL, purpose TEXT NOT NULL, expiry INTEGER NOT NULL) STRICT;
    CREATE INDEX rate_client ON rates(client,purpose,expiry);
    CREATE INDEX rate_deadline ON rates(expiry);
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, credential TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,
      created INTEGER NOT NULL, expiry INTEGER NOT NULL, shards TEXT NOT NULL DEFAULT '[]'
    ) STRICT;
    CREATE INDEX session_owner ON sessions(credential,created,token_hash);
    CREATE INDEX session_deadline ON sessions(expiry);
    CREATE TABLE follow_tokens (
      code TEXT PRIMARY KEY, room TEXT NOT NULL, shard TEXT NOT NULL,
      owner_session TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX follow_owner ON follow_tokens(owner_session,room,shard);
    CREATE INDEX follow_deadline ON follow_tokens(expires);
    CREATE TABLE bans (
      handle TEXT PRIMARY KEY, name TEXT NOT NULL, reason TEXT NOT NULL,
      actor TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER
    ) STRICT;
    CREATE TABLE gm_config (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL, actor TEXT NOT NULL
    ) STRICT;
    CREATE TABLE gm_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL,
      action TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL
    ) STRICT;
    CREATE INDEX gm_audit_ts ON gm_audit(ts DESC);
    CREATE TABLE active_rooms (
      shard TEXT PRIMARY KEY, room TEXT NOT NULL, mode TEXT NOT NULL, region TEXT NOT NULL,
      players INTEGER NOT NULL, soft_cap INTEGER NOT NULL, hard_cap INTEGER NOT NULL,
      damage_pct INTEGER NOT NULL, updated INTEGER NOT NULL
    ) STRICT;
  `
  const backing = instrumentedBacking(t, legacySql)
  const t0 = 1_760_000_000_000

  // Seed 500 legacy passkey users, 50 legacy bans (half expired), 1 active session, 1 config row
  const insCred = backing.db.prepare("INSERT INTO credentials(id,handle,name,public_key,counter,provider) VALUES(?,?,?,?,0,'passkey')")
  const insBan = backing.db.prepare('INSERT INTO bans(handle,name,reason,actor,created,expires) VALUES(?,?,?,?,?,?)')
  for (let i = 0; i < 500; i++) {
    insCred.run('cred-' + i, 'H' + String(i).padStart(42, '0'), 'Pilot ' + i, new Uint8Array([1]))
  }
  for (let i = 0; i < 50; i++) {
    insBan.run('H' + String(i).padStart(42, '0'), 'Pilot ' + i, 'test', 'gm', t0 - 10_000, i < 25 ? t0 - 1000 : t0 + 100_000)
  }
  backing.db.prepare('INSERT INTO sessions(token_hash,credential,created,expiry,shards) VALUES(?,?,?,?,?)')
    .run('legacy-tok', 'cred-400', t0 - 5000, t0 + 10_000_000, '[]')
  backing.db.prepare('INSERT INTO gm_config(key,value,updated,actor) VALUES(?,?,?,?)')
    .run('pause_pvp', 'true', t0 - 1000, 'gm')

  const store = createStore(backing.storage)

  // Warm gm_config cache once; subsequent 50 reads must hit memory (0 SQL queries)
  assert.equal(store.getConfig(t0).pausePvp, true)
  backing.executed.length = 0
  for (let i = 0; i < 50; i++) assert.equal(store.getConfig(t0 + i).pausePvp, true)
  assert.equal(backing.executed.length, 0, 'gm_config must be served from in-memory cache')

  // setConfig invalidates cache immediately
  store.setConfig({ pausePvp: false }, { actor: 'gm', reason: 'resume' }, t0 + 100)
  assert.equal(store.getConfig(t0 + 101).pausePvp, false)

  // Legacy session lookup + activeBan check: first call renews short legacy expiry (3 queries),
  // immediate repeat check does strictly 2 indexed point queries (session + PK ban lookup), zero scans.
  const firstCheck = store.session('legacy-tok', t0 + 200)
  assert.equal(firstCheck?.name, 'Pilot 400')
  assert.equal(firstCheck?.renewed, true)
  backing.executed.length = 0
  const s = store.session('legacy-tok', t0 + 250)
  assert.equal(s?.name, 'Pilot 400')
  assert.equal(s?.renewed, undefined)
  assert.equal(backing.executed.length, 2, `Expected 2 SQL queries for warm session check, got ${backing.executed.length}`)

  // Expired legacy ban lazily cleans itself on PK lookup
  assert.equal(store.activeBan('H' + '0'.padStart(42, '0'), t0 + 200), null)
  assert.ok(store.activeBan('H' + '30'.padStart(42, '0'), t0 + 200))

  // Rate-limited guest flood executes zero SQL queries
  let seq = 0
  for (let i = 0; i < 30; i++) {
    const res = store.issueGuest({ createHandle: () => String(++seq).padStart(43, 'G'), defaultName: 'Guest ' + i, client: 'flood-ip' }, 'g-' + i, t0 + 1000 + i)
    assert.equal(res.guest, true)
  }
  backing.executed.length = 0
  assert.deepEqual(
    store.issueGuest({ createHandle: () => 'X'.repeat(43), defaultName: 'Guest X', client: 'flood-ip' }, 'g-over', t0 + 1500),
    { rateLimited: true }
  )
  assert.equal(backing.executed.length, 0, 'Rate-limited guest floods must execute zero SQL queries')

  // Guest logout (drop) prunes unbanned guest credential in O(1) without scanning active guests
  const droppedGuest = store.drop('g-1')
  assert.equal(droppedGuest.length, 1)
  assert.equal(backing.db.prepare("SELECT COUNT(*) AS n FROM credentials WHERE id LIKE 'guest:%'").get().n, 29)

  // Verify ZERO table OR index scans on all hotpaths (only 1-time gm_config load scans tiny <=4-row config table)
  assertNoFullTableScan(backing.plans, [/^SELECT key,value,updated,actor FROM gm_config$/])
})

test('PilotAccounts uses WebSocket Hibernation API and lazy-initializes auth store on telemetry DOs', t => {
  const backing = instrumentedBacking(t)
  const accepted = []
  const origResponse = globalThis.Response
  const origPair = globalThis.WebSocketPair

  class HibernatableSocket {
    attachment = null
    sent = []
    closed = false
    accept() { assert.fail('Must use ctx.acceptWebSocket instead of server.accept() when hibernation is available') }
    serializeAttachment(v) { this.attachment = v }
    deserializeAttachment() { return this.attachment }
    send(msg) { this.sent.push(JSON.parse(msg)) }
    close() {
      this.closed = true
      const idx = accepted.indexOf(this)
      if (idx >= 0) accepted.splice(idx, 1)
    }
  }
  globalThis.Response = class MockResponse {
    constructor(body, init = {}) {
      if (init.status === 101) { this.status = 101; this.webSocket = init.webSocket; return }
      return new origResponse(body, init)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new HibernatableSocket()
      return [{ server }, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    globalThis.WebSocketPair = origPair
  })

  const ctx = {
    storage: backing.storage,
    acceptWebSocket(ws, tags) {
      assert.deepEqual(tags, ['telemetry'])
      accepted.push(ws)
    },
    getWebSockets(tag) {
      assert.equal(tag, 'telemetry')
      return [...accepted]
    }
  }

  const telemetryDO = new PilotAccounts(ctx, {})
  // Constructor must NOT eagerly touch SQLite auth tables or kv.get('rate-salt')
  assert.equal(backing.kvOps.length, 0)
  const tablesBefore = backing.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
  assert.equal(tablesBefore.length, 0)

  // Connect GM monitor via Hibernation API
  const res = telemetryDO.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/telemetry/stream?window=1h', {
    headers: { Upgrade: 'websocket' }
  }))
  assert.equal(res.status, 101)
  assert.equal(accepted.length, 1)
  assert.deepEqual(accepted[0].deserializeAttachment(), { win: '1h' })
  assert.equal(accepted[0].sent[0].type, 'init')

  // Simulate hibernation wakeup: control message updates attachment and returns new summary
  telemetryDO.webSocketMessage(accepted[0], JSON.stringify({ window: '7d' }))
  assert.deepEqual(accepted[0].deserializeAttachment(), { win: '7d' })
  assert.equal(accepted[0].sent[1].type, 'summary')
  assert.equal(accepted[0].sent[1].summary.window, '7d')

  // Ingest pushes to hibernatable socket via ctx.getWebSockets() without touching auth tables
  const ing = telemetryDO.ingestTelemetry(sample(), 'client-h1')
  assert.equal(ing.accepted, true)
  assert.equal(accepted[0].sent[2].type, 'update')
  assert.equal(accepted[0].sent[2].summary.window, '7d')

  // Auth tables were NEVER created on the telemetry DO instance
  const tablesAfter = backing.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
  assert.ok(!tablesAfter.includes('credentials'), 'telemetry DO must never initialize auth tables')
  assert.equal(backing.kvOps.length, 0, 'telemetry DO must never read/write auth rate-salt KV')
})

test('static guard: arena DO SQLite modules never contain NOT IN (SELECT ...) full-table anti-joins', () => {
  const arenaDir = path.dirname(new URL(import.meta.url).pathname)
  const files = fs.readdirSync(arenaDir).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))
  for (const file of files) {
    const src = fs.readFileSync(path.join(arenaDir, file), 'utf8')
    assert.ok(
      !/NOT\s+IN\s*\(\s*SELECT\b/i.test(src),
      `${file} contains a NOT IN (SELECT ...) anti-join that causes full-table SQLite scans in Durable Objects`
    )
  }
})
