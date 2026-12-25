import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createTelemetryClient } from './telemetry-client.mjs'
import { clearJwksCache, verifyMonitorAccess } from './telemetry-access.mjs'
import { createTelemetryStore } from './telemetry-store.mjs'
import { telemetryRequest, validateTelemetryReport } from './telemetry.mjs'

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

test('createTelemetryStore frame-weights FPS/P95 averages and skips zero-frame crashes', t => {
  const backing = sqliteBacking(t)
  const store = createTelemetryStore(backing)
  const now = 1_750_000_000_000
  // 1 long smooth report (900 frames @ 60fps, p95 16.0ms)
  store.ingest({ ...samplePayload({ frames: 900, fps: 60, p50: 16.0, p95: 16.0, p99: 18.0 }), colo: 'HKG' }, 'c1', now)
  // 1 tiny hitchy report (100 frames @ 30fps, p95 36.0ms)
  store.ingest({ ...samplePayload({ frames: 100, fps: 30, p50: 33.0, p95: 36.0, p99: 40.0 }), colo: 'HKG' }, 'c2', now + 1000)
  // 1 zero-frame crash (must NOT drag avgFps/avgP95 down)
  store.ingest({ ...samplePayload({ kind: 'crash-recovery', frames: 0, fps: 0, p50: 0, p95: 0, p99: 0, maxMs: 500, verdict: 'critical', cause: 'crash-reload' }), colo: 'HKG' }, 'c3', now + 2000)
  const s = store.summary('24h', now + 5000)
  assert.equal(s.avgFps, 57) // (60*900 + 30*100) / 1000 = 57
  assert.equal(s.avgP95Ms, 18) // (16*900 + 36*100) / 1000 = 18.0
  assert.equal(s.crashes, 1)
})

function toBase64Url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input)
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function createAccessSigner({ kid = 'test-kid-1' } = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  jwk.kid = kid
  jwk.alg = 'RS256'
  jwk.use = 'sig'
  async function sign(claims, headerOverrides = {}) {
    const header = { alg: 'RS256', kid, typ: 'JWT', ...headerOverrides }
    const signingInput = `${toBase64Url(JSON.stringify(header))}.${toBase64Url(JSON.stringify(claims))}`
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(signingInput))
    return `${signingInput}.${toBase64Url(sig)}`
  }
  return { jwk, sign }
}

test('worker telemetry routes validate input, enforce Cloudflare Access on read/stream routes, and push live WebSocket updates', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const issuer = 'https://access.test.invalid'
  const aud = 'test-aud-tag-01'
  const signer = await createAccessSigner()
  clearJwksCache()
  t.after(() => clearJwksCache())

  const origResponse = globalThis.Response
  const origPair = globalThis.WebSocketPair
  const origFetch = globalThis.fetch
  const sockets = []

  globalThis.fetch = async (url, init) => {
    if (String(url) === `${issuer}/cdn-cgi/access/certs`) {
      return new origResponse(JSON.stringify({ keys: [signer.jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    }
    return origFetch(url, init)
  }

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
    globalThis.fetch = origFetch
  })

  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  const envNoSecrets = {
    PILOTS: {
      idFromName: name => name,
      get(key) {
        assert.equal(key, 'telemetry/' + origin)
        return telemetryDO
      }
    }
  }

  // Public read/monitor endpoints are retired (404) — read/stream live exclusively inside the internal GM portal via DO RPC.
  assert.equal((await worker.fetch(new Request(origin + '/monitor'), envNoSecrets)).status, 404)
  assert.equal((await worker.fetch(new Request(origin + '/telemetry/summary'), envNoSecrets)).status, 404)
  assert.equal((await worker.fetch(new Request(origin + '/telemetry/stream', {
    headers: { Origin: origin, Upgrade: 'websocket' }
  }), envNoSecrets)).status, 404)

  // Public POST /telemetry/report stays write-only (202) even with no Access token
  const preReport = await worker.fetch(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.5' },
    body: JSON.stringify(samplePayload({ freezes120: 1, maxMs: 132, cause: 'shader-compile' }))
  }), envNoSecrets)
  assert.equal(preReport.status, 202)

  // Even with a valid Access JWT, public worker returns 404 on retired routes.
  const env = { ...envNoSecrets, MONITOR_ACCESS_AUD: aud, MONITOR_ACCESS_ISSUER: issuer }
  const nowSec = Math.floor(Date.now() / 1000)
  const validJwt = await signer.sign({
    aud: [aud],
    iss: issuer,
    sub: 'pilot-admin',
    iat: nowSec - 10,
    exp: nowSec + 300
  })
  assert.equal((await worker.fetch(new Request(origin + '/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': validJwt }
  }), env)).status, 404)
  assert.equal((await worker.fetch(new Request(origin + '/telemetry/summary', {
    headers: { 'Cf-Access-Jwt-Assertion': validJwt }
  }), env)).status, 404)
  assert.equal((await worker.fetch(new Request(origin + '/telemetry/stream', {
    headers: { Origin: origin, Upgrade: 'websocket', 'Cf-Access-Jwt-Assertion': validJwt }
  }), env)).status, 404)

  // Internal PilotAccounts DO stream & summary remain operational for the dedicated GM Worker
  const wsRes = telemetryDO.fetch(new Request(origin + '/telemetry/stream?window=1h', {
    headers: { Upgrade: 'websocket' }
  }))
  assert.equal(wsRes.status, 101)
  const sock = sockets.at(-1)
  assert.equal(sock.sent.length, 1)
  assert.equal(sock.sent[0].type, 'init')
  assert.equal(sock.sent[0].summary.window, '1h')

  // Reject cross-origin and bad telemetry uploads, accept unauthenticated valid upload & push over DO WS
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
  assert.equal(sock.sent[1].summary.samples, 2)
  assert.equal(sock.sent[1].event.cause, 'planar-mirror')

  const sumJson = telemetryDO.queryTelemetry('24h')
  assert.equal(sumJson.samples, 2)
})

test('verifyMonitorAccess validates alg, issuer, nbf, key rotation, and localhost vs prod failure modes', async () => {
  clearJwksCache()
  const issuer = 'https://access.rotate.invalid'
  const aud = 'rotate-aud'
  const keyA = await createAccessSigner({ kid: 'kid-a' })
  const keyB = await createAccessSigner({ kid: 'kid-b' })
  const rogue = await createAccessSigner({ kid: 'kid-a' })

  let activeKeys = [keyA.jwk]
  const fetchFn = async () => new Response(JSON.stringify({ keys: activeKeys }), { status: 200 })
  const env = { MONITOR_ACCESS_AUD: aud, MONITOR_ACCESS_ISSUER: issuer }
  const nowMs = 1_750_000_000_000
  const nowSec = Math.floor(nowMs / 1000)

  // Local dev without secrets passes
  assert.equal((await verifyMonitorAccess(new Request('http://localhost/monitor'), {}, true)).ok, true)
  // Localhost with secrets enforces JWT
  assert.equal((await verifyMonitorAccess(new Request('http://localhost/monitor'), env, true, { fetchFn, nowMs })).status, 401)

  // Reject alg=none, wrong issuer, future nbf, and rogue key signature
  const algNone = `${toBase64Url(JSON.stringify({ alg: 'none', kid: 'kid-a' }))}.${toBase64Url(JSON.stringify({ iss: issuer, aud, exp: nowSec + 100 }))}.abc`
  assert.equal((await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': algNone }
  }), env, false, { fetchFn, nowMs })).status, 403)

  const wrongIss = await keyA.sign({ iss: 'https://wrong.invalid', aud, exp: nowSec + 100 })
  assert.equal((await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': wrongIss }
  }), env, false, { fetchFn, nowMs })).status, 403)

  const futureNbf = await keyA.sign({ iss: issuer, aud, nbf: nowSec + 120, exp: nowSec + 300 })
  assert.equal((await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': futureNbf }
  }), env, false, { fetchFn, nowMs })).status, 403)

  const rogueSig = await rogue.sign({ iss: issuer, aud, exp: nowSec + 300 })
  assert.equal((await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': rogueSig }
  }), env, false, { fetchFn, nowMs })).status, 403)

  // Populate cache with kid-a, then rotate to kid-b past cooldown
  const okA = await keyA.sign({ iss: issuer, aud, sub: 'admin-a', exp: nowSec + 300 })
  const resA = await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': okA }
  }), env, false, { fetchFn, nowMs })
  assert.equal(resA.ok, true)
  assert.equal(resA.sub, 'admin-a')

  activeKeys = [keyB.jwk]
  const okB = await keyB.sign({ iss: issuer, aud, sub: 'admin-b', exp: nowSec + 300 })
  const resB = await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': okB }
  }), env, false, { fetchFn, nowMs: nowMs + 6_000 })
  assert.equal(resB.ok, true)
  assert.equal(resB.sub, 'admin-b')

  // Fails closed when JWKS upstream fails
  clearJwksCache()
  const badFetch = async () => new Response('down', { status: 500 })
  const resFail = await verifyMonitorAccess(new Request('https://sd-gundam-studio.tomtang3.ai/monitor', {
    headers: { 'Cf-Access-Jwt-Assertion': okB }
  }), env, false, { fetchFn: badFetch, nowMs })
  assert.equal(resFail.ok, false)
  assert.equal(resFail.status, 503)
  clearJwksCache()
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
  assert.equal(posts[0].body.frames, 900)
  assert.equal(posts[0].body.revision, 'rev1234')
  assert.equal(posts[0].init.credentials, 'omit')
  assert.equal(posts[0].init.keepalive, true)

  // Immediate freeze alert when freezes250 increments (emits strictly delta counts)
  freezes250 = 1
  freezes120 = 1
  hitches50 = 2
  frames = 1000
  client.tick(0.016, true)
  await new Promise(r => setImmediate(r))
  assert.equal(posts.length, 2)
  assert.equal(posts[1].body.kind, 'freeze-alert')
  assert.equal(posts[1].body.frames, 100)
  assert.equal(posts[1].body.hitches50, 2)
  assert.equal(posts[1].body.freezes120, 1)
  assert.equal(posts[1].body.freezes250, 1)

  // Subsequent smooth interval does NOT leak prior spike counts or verdict
  frames = 1300
  assert.equal(await client.flush('heartbeat'), true)
  assert.equal(posts.length, 3)
  assert.equal(posts[2].body.frames, 300)
  assert.equal(posts[2].body.hitches50, 0)
  assert.equal(posts[2].body.freezes120, 0)
  assert.equal(posts[2].body.freezes250, 0)
  assert.equal(posts[2].body.verdict, 'smooth')
  assert.equal(posts[2].body.cause, 'smooth')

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
  assert.equal(posts.length, 4)
  assert.equal(posts[3].body.kind, 'crash-recovery')
  assert.equal(posts[3].body.cause, 'contextlost')
  assert.equal(posts[3].body.device, 'mobile')
})

test('POST /telemetry/report recovers transparently from transient DO disconnect on fresh stub retry', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  let retryAttempt = 0
  const envRetryOnce = {
    PILOTS: {
      idFromName: name => name,
      get() {
        retryAttempt++
        if (retryAttempt === 1) return { ingestTelemetry: async () => { throw new Error('Network connection lost.') } }
        return telemetryDO
      }
    }
  }
  const res = await worker.fetch(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.9' },
    body: JSON.stringify(samplePayload())
  }), envRetryOnce)
  assert.equal(res.status, 202)
  assert.equal(retryAttempt, 2)
})

test('createTelemetryClient emits cause smooth and empty tag for p95 25ms smooth intervals even with sub-50ms worst entry', async () => {
  const posts = []
  const fetchFn = async (url, init) => {
    posts.push({ url, init, body: JSON.parse(init.body) })
    return { ok: true }
  }
  const sub50Worst = [{ totalMs: 39, cause: 'gpu-driver-stall', event: 'district-detail', eventArg: 4 }]

  // intervalStats path
  const ivClient = createTelemetryClient({
    previousCrash: null,
    freezes250: 0,
    intervalStats: () => ({
      mode: 'flight', quality: 2, frames: 240, fpsAvg: 59,
      total: { p50: 16.9, p95: 25, p99: 39, max: 39 }, maxMs: 39,
      hitches33: 1, hitches50: 0, freezes120: 0, freezes250: 0,
      verdict: 'smooth', gpu: { programs: 40, textures: 50 }, heapMb: 180,
      worst: sub50Worst
    }),
    commitInterval: () => {}
  }, {
    fetchFn,
    host: { innerWidth: 1280, innerHeight: 800 },
    doc: { querySelector: () => ({ content: 'rev1234' }) },
    minFlushFrames: 120
  })

  assert.equal(await ivClient.flush('heartbeat'), true)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].body.p95, 25)
  assert.equal(posts[0].body.verdict, 'smooth')
  assert.equal(posts[0].body.cause, 'smooth')
  assert.equal(posts[0].body.tag, '')

  // report() fallback path with p95 === 25
  const repClient = createTelemetryClient({
    previousCrash: null,
    freezes250: 0,
    report: () => ({
      mode: 'flight', quality: 2, frames: 240, fpsAvg: 59,
      total: { p50: 16.9, p95: 25, p99: 39, max: 39 }, maxMs: 39,
      hitches33: 1, hitches50: 0, freezes120: 0, freezes250: 0,
      verdict: 'gpu-driver-stall', gpu: { programs: 40, textures: 50 }, heapMb: 180,
      worst: sub50Worst
    })
  }, {
    fetchFn,
    host: { innerWidth: 1280, innerHeight: 800 },
    doc: { querySelector: () => ({ content: 'rev1234' }) },
    minFlushFrames: 120
  })

  assert.equal(await repClient.flush('heartbeat'), true)
  assert.equal(posts.length, 2)
  assert.equal(posts[1].body.p95, 25)
  assert.equal(posts[1].body.verdict, 'smooth')
  assert.equal(posts[1].body.cause, 'smooth')
  assert.equal(posts[1].body.tag, '')
})

test('telemetryRequest retries transient DO errors three times with backoff and logs exhausted 503', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  const delaysSeen = []
  let attempts = 0
  const envFailThrice = {
    PILOTS: {
      idFromName: name => name,
      get() {
        attempts++
        if (attempts <= 3) return { ingestTelemetry: async () => { throw new Error('Durable Object reset') } }
        return telemetryDO
      }
    }
  }
  const req = () => new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.10' },
    body: JSON.stringify(samplePayload())
  })
  const okRes = await telemetryRequest(req(), envFailThrice, { sleep: async ms => { delaysSeen.push(ms) } })
  assert.equal(okRes.status, 202)
  assert.equal(attempts, 4)
  assert.deepEqual(delaysSeen, [200, 600, 1200])

  const logged = []
  const origErr = console.error
  console.error = (...args) => logged.push(args[0])
  t.after(() => { console.error = origErr })
  let failAttempts = 0
  const envAlwaysFail = {
    PILOTS: {
      idFromName: name => name,
      get() {
        failAttempts++
        return { ingestTelemetry: async () => { throw new Error('Durable Object overloaded') } }
      }
    }
  }
  const errRes = await telemetryRequest(req(), envAlwaysFail, { sleep: async () => {} })
  assert.equal(errRes.status, 503)
  assert.equal(failAttempts, 4)
  assert.ok(logged.some(entry => entry?.event === 'telemetry_report_failed' && /overloaded/.test(entry.message)))
})

test('telemetryRequest uses ctx.waitUntil for non-blocking edge ingest while still failing closed on invalid input and logging DO outages', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  const pending = []
  const ctx = { waitUntil: p => pending.push(p) }

  // Invalid payload fails closed synchronously without scheduling background work
  const badRes = await telemetryRequest(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.12' },
    body: JSON.stringify({ kind: 'invalid' })
  }), { PILOTS: { idFromName: () => assert.fail('must not touch DO'), get: () => assert.fail('must not touch DO') } }, ctx)
  assert.equal(badRes.status, 400)
  assert.equal(pending.length, 0)

  // Valid payload returns 202 queued immediately and retries in background
  let attempts = 0
  const delaysSeen = []
  const envFlaky = {
    PILOTS: {
      idFromName: name => name,
      get() {
        attempts++
        if (attempts <= 2) return { ingestTelemetry: async () => { throw new Error('Network connection lost.') } }
        return telemetryDO
      }
    }
  }
  const okRes = await telemetryRequest(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.13' },
    body: JSON.stringify(samplePayload())
  }), envFlaky, ctx, { sleep: async ms => { delaysSeen.push(ms) } })
  assert.equal(okRes.status, 202)
  assert.deepEqual(await okRes.json(), { ok: true, queued: true })
  assert.equal(pending.length, 1)
  await Promise.all(pending)
  assert.equal(attempts, 3)
  assert.deepEqual(delaysSeen, [200, 600])
  assert.equal(telemetryDO.queryTelemetry('24h').samples, 1)

  // Exhausted background retries still emit structured console.error loudly
  const logged = []
  const origErr = console.error
  console.error = (...args) => logged.push(args[0])
  t.after(() => { console.error = origErr })
  pending.length = 0
  let failAttempts = 0
  const envDown = {
    PILOTS: {
      idFromName: name => name,
      get() {
        failAttempts++
        return { ingestTelemetry: async () => { throw new Error('Network connection lost.') } }
      }
    }
  }
  const queuedRes = await telemetryRequest(new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.14' },
    body: JSON.stringify(samplePayload())
  }), envDown, ctx, { sleep: async () => {} })
  assert.equal(queuedRes.status, 202)
  await Promise.all(pending)
  assert.equal(failAttempts, 4)
  assert.ok(logged.some(entry => entry?.event === 'telemetry_report_failed' && /Network connection lost/.test(entry.message)))
})

test('telemetryRequest retries hung DO calls that exceed attemptTimeoutMs', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  let attempts = 0
  const envHungOnce = {
    PILOTS: {
      idFromName: name => name,
      get() {
        attempts++
        if (attempts === 1) return { ingestTelemetry: () => new Promise(() => {}) }
        return telemetryDO
      }
    }
  }
  const req = new Request(origin + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.11' },
    body: JSON.stringify(samplePayload())
  })
  const res = await telemetryRequest(req, envHungOnce, { attemptTimeoutMs: 25, sleep: async () => {} })
  assert.equal(res.status, 202)
  assert.equal(attempts, 2)
})

test('PilotAccounts throttles burst WS telemetry summaries and caches queryTelemetry/queryPlayStats', t => {
  const origWsPair = globalThis.WebSocketPair
  const sockets = []
  globalThis.WebSocketPair = class {
    constructor() {
      const sent = []
      const server = {
        sent,
        accept() {},
        addEventListener() {},
        send(data) { sent.push(JSON.parse(data)) },
        close() {}
      }
      sockets.push(server)
      return [server, server]
    }
  }
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
    }
  }
  t.after(() => {
    globalThis.WebSocketPair = origWsPair
    globalThis.Response = origResponse
  })

  const telemetryDO = new PilotAccounts({ storage: sqliteBacking(t) }, {})
  telemetryDO.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/telemetry/stream?window=24h', {
    headers: { Upgrade: 'websocket' }
  }))
  const sock = sockets[0]
  assert.equal(sock.sent.length, 1)

  const sample = { ...samplePayload(), colo: 'HKG' }
  assert.equal(telemetryDO.ingestTelemetry(sample, 'hash-1').accepted, true)
  assert.equal(sock.sent.length, 2)
  assert.equal(sock.sent[1].summary.samples, 1)

  // Immediate second ingest within 1500ms reuses cached summary instead of rescanning SQLite
  assert.equal(telemetryDO.ingestTelemetry(sample, 'hash-2').accepted, true)
  assert.equal(sock.sent.length, 3)
  assert.equal(sock.sent[2].summary.samples, 1)

  // Direct queryTelemetry invalidates on telemetryVersion bump and serves fresh samples=2
  const q1 = telemetryDO.queryTelemetry('24h')
  assert.equal(q1.samples, 2)
  assert.equal(telemetryDO.queryTelemetry('24h'), q1)

  assert.equal(telemetryDO.recordPlayStats('actorhash1234', 'guest', [{ event: 'room_joined', properties: { mode: 'pvp', device: 'mobile' } }]).accepted, true)
  const p1 = telemetryDO.queryPlayStats('24h')
  assert.equal(p1.roomJoins, 1)
  assert.equal(telemetryDO.queryPlayStats('24h'), p1)
})

test('createTelemetryClient suppresses /telemetry/report and crash uploads in QA mode', async () => {
  const sent = []
  const profiler = {
    previousCrash: { mode: 'clash', frames: 200, maxMs: 500, freezes120: 1 },
    freezes250: 0,
    intervalStats: () => ({
      mode: 'clash', quality: 2, frames: 300, fpsAvg: 60,
      total: { p50: 16.5, p95: 18.0, p99: 21.0 },
      maxMs: 22.0, hitches33: 0, hitches50: 0, freezes120: 0, freezes250: 0,
      verdict: 'smooth', worst: [], gpu: { programs: 10, textures: 10 }, heapMb: 120
    }),
    commitInterval() {}
  }
  const qaClient = createTelemetryClient(profiler, {
    fetchFn: async (_url, init) => { sent.push(init.body); return new Response(null, { status: 202 }) },
    isQa: () => true
  })
  qaClient.scheduleCrashUpload(0)
  const ok = await qaClient.flush('heartbeat')
  assert.equal(ok, false)
  assert.equal(sent.length, 0)
})

test('telemetryRequest drops QA cookie, HeadlessChrome UA, and hashed QA IP without touching DO', async () => {
  const { hash } = await import('./auth-digest.mjs')
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const ipHash = await hash('qa-ip:203.0.113.88')
  const env = {
    ANALYTICS_QA_IP_HASHES: ipHash,
    PILOTS: {
      idFromName: () => assert.fail('QA telemetry must never touch DO'),
      get: () => assert.fail('QA telemetry must never touch DO')
    }
  }
  const cases = [
    { Cookie: '__Host-Pilot-QA=1', 'CF-Connecting-IP': '198.51.100.10' },
    { 'User-Agent': 'Mozilla/5.0 HeadlessChrome/132.0.0.0', 'CF-Connecting-IP': '198.51.100.11' },
    { 'CF-Connecting-IP': '203.0.113.88' }
  ]
  for (const extraHeaders of cases) {
    const res = await telemetryRequest(new Request(origin + '/telemetry/report', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(samplePayload())
    }), env)
    assert.equal(res.status, 202)
    assert.deepEqual(await res.json(), { ok: true, ignored: 'qa' })
  }
})

test('validateTelemetryReport accepts every classifyCause verdict/cause including browser-loaf and resource-evict', async () => {
  const { classifyCause } = await import('./frame-profiler.mjs')
  const probes = [
    { programsDelta: 1, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 0, simMs: 0, renderMs: 0, hudMs: 0, gapMs: 0, jsMs: 25 },
    { programsDelta: 0, texturesDelta: 1, eventCode: 3, mirrorMs: 0, worldMs: 0, simMs: 0, renderMs: 0, hudMs: 0, gapMs: 0, jsMs: 10 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 12, mirrorMs: 0, worldMs: 0, simMs: 0, renderMs: 0, hudMs: 0, gapMs: 0, jsMs: 10 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 18, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 0, gapMs: 0, jsMs: 15 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 22, simMs: 2, renderMs: 4, hudMs: 0, gapMs: 0, jsMs: 25 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 22, hudMs: 0, gapMs: 0, jsMs: 25 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 15, gapMs: 0, jsMs: 20 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 11, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 2, gapMs: 40, jsMs: 10 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 2, gapMs: 40, jsMs: 10 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 7, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 2, gapMs: 5, jsMs: 10 },
    { programsDelta: 0, texturesDelta: 0, eventCode: 0, mirrorMs: 0, worldMs: 2, simMs: 1, renderMs: 4, hudMs: 2, gapMs: 5, jsMs: 10 }
  ]
  const seen = new Set()
  for (const probe of probes) {
    const cause = classifyCause(probe)
    seen.add(cause)
    const validated = validateTelemetryReport(samplePayload({ verdict: cause, cause, hitches50: 1, maxMs: 65 }), 'TPE')
    assert.ok(validated, `validateTelemetryReport must accept classifyCause() value "${cause}"`)
    assert.equal(validated.cause, cause)
    assert.equal(validated.verdict, cause)
  }
  assert.ok(seen.has('browser-loaf'))
  assert.ok(seen.has('resource-evict'))
})

test('createTelemetryClient clamps wake-from-sleep timings, oversized crash frames, and unknown causes to server schema', async () => {
  const sent = []
  const profiler = {
    previousCrash: {
      mode: 'clash',
      quality: 9,
      frames: 350_000,
      maxMs: 92_500.4,
      hitches33: 5,
      hitches50: 2,
      freezes120: 1,
      freezes250: 1,
      reason: 'reload',
      gpu: { programs: 10, textures: 20 },
      heapMb: 90_000,
      lastEvent: ['loaf', 120],
      worst: [{ cause: 'legacy-unknown-cause' }]
    },
    freezes250: 0,
    intervalStats: () => ({
      mode: 'flight',
      quality: 2,
      frames: 180,
      fpsAvg: 60,
      total: { p50: 16.5, p95: 42.1, p99: 75_000 },
      maxMs: 88_000,
      hitches33: 1,
      hitches50: 1,
      freezes120: 1,
      freezes250: 1,
      verdict: 'browser-loaf',
      worst: [{ cause: 'browser-loaf', event: 'loaf', eventArg: 120 }],
      gpu: { programs: 40, textures: 50 },
      heapMb: 256
    }),
    commitInterval() {}
  }
  const client = createTelemetryClient(profiler, {
    fetchFn: async (_url, init) => {
      sent.push(JSON.parse(init.body))
      return new Response(null, { status: 202 })
    },
    isQa: () => false
  })
  await client.flush('heartbeat')
  client.scheduleCrashUpload(0)
  await new Promise(r => setTimeout(r, 20))
  assert.equal(sent.length, 2)
  for (const payload of sent) {
    const validated = validateTelemetryReport(payload, 'HKG')
    assert.ok(validated, `client payload must pass validateTelemetryReport: ${JSON.stringify(payload)}`)
  }
  assert.equal(sent[0].verdict, 'browser-loaf')
  assert.equal(sent[0].maxMs, 60_000)
  assert.equal(sent[0].p99, 60_000)
  assert.equal(sent[1].frames, 200_000)
  assert.equal(sent[1].cause, 'crash-reload')
  assert.equal(sent[1].quality, 2)
})
