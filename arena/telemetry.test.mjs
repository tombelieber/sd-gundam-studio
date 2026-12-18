import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createTelemetryClient } from './telemetry-client.mjs'
import { createTelemetryStore } from './telemetry-store.mjs'
import { validateTelemetryReport } from './telemetry.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(ctx, env){ this.ctx = ctx; this.env = env } }' }
    }
    return next(specifier, context)
  }
})
const { default: worker, PilotAccounts } = await import('./worker.mjs')
hook.deregister()

function sqliteBacking(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const kv = new Map()
  return {
    kv: { get: k => kv.get(k), put: (k, v) => kv.set(k, v) },
    sql: {
      exec(text, ...args) {
        if (text.startsWith('CREATE TABLE')) return db.exec(text)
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

function samplePayload(overrides = {}) {
  return {
    kind: 'heartbeat',
    revision: 'abc1234567890def',
    mode: 'clash',
    quality: 2,
    device: 'desktop',
    frames: 900,
    fps: 60,
    p50: 16.6,
    p95: 18.2,
    p99: 21.4,
    maxMs: 24.5,
    hitches33: 0,
    hitches50: 0,
    freezes120: 0,
    freezes250: 0,
    verdict: 'smooth',
    cause: 'smooth',
    tag: '',
    programs: 106,
    textures: 86,
    heapMb: 312,
    ...overrides
  }
}

test('createTelemetryStore aggregates smooth/degraded/critical health, causes, and rate limits', t => {
  const store = createTelemetryStore(sqliteBacking(t))
  const now = 1_750_000_000_000
  assert.equal(store.summary('24h', now).health, 'no-data')

  for (let i = 0; i < 9; i++) {
    const r = store.ingest({ ...samplePayload(), colo: 'HKG' }, 'c1', now + i * 1000)
    assert.equal(r.accepted, true)
  }
  let s = store.summary('24h', now + 10_000)
  assert.equal(s.health, 'healthy')
  assert.equal(s.samples, 9)
  assert.equal(s.smoothRatePct, 100)
  assert.equal(s.crashFreePct, 100)

  // Inject freezes and crashes to push health into critical
  for (let i = 0; i < 4; i++) {
    store.ingest({
      ...samplePayload({ kind: 'crash-recovery', p95: 48, maxMs: 620, hitches50: 4, freezes120: 2, freezes250: 1, verdict: 'critical', cause: 'texture-upload', tag: 'district-detail#3' }),
      colo: 'HKG'
    }, 'c2', now + 20_000 + i * 1000)
  }
  s = store.summary('1h', now + 25_000)
  assert.equal(s.health, 'critical')
  assert.equal(s.crashes, 4)
  assert.ok(s.causes.some(c => c.cause === 'crash-reload' && c.count === 4))
  assert.equal(s.recentIncidents.length, 4)

  // Per-client rate limit caps excessive report floods
  let rejected = 0
  for (let i = 0; i < 45; i++) {
    const res = store.ingest({ ...samplePayload(), colo: 'LOC' }, 'flood-client', now + 30_000 + i)
    if (!res.accepted) rejected++
  }
  assert.equal(rejected, 5)
})

test('validateTelemetryReport enforces strict schema and rejects unexpected keys or invalid enums', () => {
  const valid = validateTelemetryReport(samplePayload(), 'HKG')
  assert.equal(valid.colo, 'HKG')
  assert.equal(validateTelemetryReport(samplePayload({ kind: 'crash-recovery', verdict: 'critical', cause: 'contextlost', tag: 'district-detail#3' }), 'HKG').verdict, 'critical')
  assert.equal(validateTelemetryReport(samplePayload({ kind: 'evil' })), null)
  assert.equal(validateTelemetryReport(samplePayload({ quality: 9 })), null)
  assert.equal(validateTelemetryReport(samplePayload({ tag: 'bad script <' })), null)
  assert.equal(validateTelemetryReport({ ...samplePayload(), pilotName: 'Tom' }), null)
  assert.equal(validateTelemetryReport([]), null)
})

test('worker telemetry routes validate input, serve nonced /monitor HTML, and push live WebSocket updates', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const origResponse = globalThis.Response
  const origPair = globalThis.WebSocketPair
  const sockets = []

  class FakeSocket {
    listeners = {}
    sent = []
    accept() {}
    addEventListener(type, fn) { this.listeners[type] = fn }
    send(msg) { this.sent.push(JSON.parse(msg)) }
    close() { this.listeners.close?.() }
  }
  globalThis.Response = class MockResponse {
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
      const server = new FakeSocket()
      sockets.push(server)
      return [{ server }, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    globalThis.WebSocketPair = origPair
  })

  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  const env = {
    PILOTS: {
      idFromName: name => name,
      get(key) {
        assert.equal(key, 'telemetry/' + origin)
        return telemetryDO
      }
    }
  }

  // GET /monitor returns CSP-nonced live HTML dashboard
  const monRes = await worker.fetch(new Request(origin + '/monitor'), env)
  assert.equal(monRes.status, 200)
  const csp = monRes.headers.get('Content-Security-Policy')
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
  assert.ok(nonce && csp.includes("connect-src 'self' ws: wss:"))
  const html = await monRes.text()
  assert.ok(html.includes(`<script nonce="${nonce}">`) && html.includes('/telemetry/stream'))
  assert.ok(!html.includes('style="'), 'Strict style-src nonce requires zero inline style attributes')

  // Connect live WebSocket monitor listener
  const wsRes = await worker.fetch(new Request(origin + '/telemetry/stream?window=1h', {
    headers: { Origin: origin, Upgrade: 'websocket' }
  }), env)
  assert.equal(wsRes.status, 101)
  const sock = sockets.at(-1)
  assert.equal(sock.sent.length, 1)
  assert.equal(sock.sent[0].type, 'init')
  assert.equal(sock.sent[0].summary.window, '1h')

  // Reject cross-origin and bad telemetry uploads, accept valid upload & push over WS
  const badOrigin = await worker.fetch(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: JSON.stringify(samplePayload())
  }), env)
  assert.equal(badOrigin.status, 403)

  const okUpload = await worker.fetch(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' },
    body: JSON.stringify(samplePayload({ freezes120: 1, maxMs: 145, cause: 'planar-mirror' }))
  }), env)
  assert.equal(okUpload.status, 202)
  assert.equal(sock.sent.length, 2)
  assert.equal(sock.sent[1].type, 'update')
  assert.equal(sock.sent[1].summary.samples, 1)
  assert.equal(sock.sent[1].event.cause, 'planar-mirror')

  // Summary endpoint returns no-store aggregated report & rejects invalid window
  const sumRes = await worker.fetch(new Request(origin + '/telemetry/summary?window=24h'), env)
  assert.equal(sumRes.status, 200)
  assert.match(sumRes.headers.get('cache-control'), /no-store/)
  const sumJson = await sumRes.json()
  assert.equal(sumJson.samples, 1)
  assert.equal((await worker.fetch(new Request(origin + '/telemetry/summary?window=bogus'), env)).status, 400)
})

test('createTelemetryClient auto-uploads crash-recovery, active heartbeats, freeze alerts, and flushes cleanly', async () => {
  const posts = []
  let frames = 0, freezes250 = 0, hitches50 = 0, freezes120 = 0
  let crash = null
  const profiler = {
    get previousCrash() { return crash },
    get freezes250() { return freezes250 },
    report: () => ({
      mode: 'clash', quality: 2, frames, fpsAvg: 60,
      total: { p50: 16.6, p95: 18.2, p99: 21 }, maxMs: 25,
      hitches33: 0, hitches50, freezes120, freezes250,
      verdict: 'smooth', gpu: { programs: 40, textures: 50 }, heapMb: 200,
      worst: []
    })
  }
  const fetchFn = async (url, init) => {
    posts.push({ url, init, body: JSON.parse(init.body) })
    return { ok: true }
  }
  const timers = []
  const client = createTelemetryClient(profiler, {
    fetchFn,
    host: { innerWidth: 1280, innerHeight: 800, setTimeout: (fn) => { timers.push(fn); return 1 }, clearTimeout: () => {} },
    doc: { querySelector: () => ({ content: 'rev1234' }) },
    firstHeartbeatSec: 15,
    heartbeatSec: 20,
    freezeAlertCooldownSec: 15,
    minFlushFrames: 120
  })

  // No crash -> zero boot uploads
  client.scheduleCrashUpload(10)
  assert.equal(timers.length, 0)
  assert.equal(posts.length, 0)

  // Tiny smoke probe (<120 frames, 0 hitches) -> no exit upload
  frames = 40
  assert.equal(await client.flush('session-end'), false)
  assert.equal(posts.length, 0)

  // Active play ticks hit 15s heartbeat threshold with >= 120 frames
  frames = 900
  for (let i = 0; i < 65; i++) client.tick(0.25, true)
  await new Promise(r => setImmediate(r))
  assert.equal(posts.length, 1)
  assert.equal(posts[0].body.kind, 'heartbeat')
  assert.equal(posts[0].body.revision, 'rev1234')
  assert.equal(posts[0].init.credentials, 'omit')
  assert.equal(posts[0].init.keepalive, true)

  // Immediate freeze alert when freezes250 increments
  freezes250 = 1
  freezes120 = 1
  frames = 1000
  client.tick(0.016, true)
  await new Promise(r => setImmediate(r))
  assert.equal(posts.length, 2)
  assert.equal(posts[1].body.kind, 'freeze-alert')

  // Crash-recovery auto-uploads on next session when previousCrash is present
  crash = {
    mode: 'practice', quality: 2, frames: 300, maxMs: 410, hitches33: 3, hitches50: 2, freezes120: 1, freezes250: 1,
    reason: 'contextlost', lastEvent: ['district-detail', 5], gpu: { programs: 20, textures: 30 }, heapMb: 180, worst: []
  }
  const crashClient = createTelemetryClient(profiler, {
    fetchFn,
    host: { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }), setTimeout: (fn) => { timers.push(fn); return 2 }, clearTimeout: () => {} },
    doc: { querySelector: () => ({ content: 'rev1234' }) }
  })
  crashClient.scheduleCrashUpload(10)
  assert.equal(timers.length, 1)
  await timers[0]()
  assert.equal(posts.length, 3)
  assert.equal(posts[2].body.kind, 'crash-recovery')
  assert.equal(posts[2].body.cause, 'contextlost')
  assert.equal(posts[2].body.device, 'mobile')
})
