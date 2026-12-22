import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isAllowedSiteOrigin, isPreviewSiteOrigin, previewOrigin } from './auth-scope.mjs'
import { createAnalyticsClient } from './analytics-client.mjs'
import { handleAnalyticsRequest } from './analytics-server.mjs'
import { createTelemetryClient } from './telemetry-client.mjs'
import { telemetryRequest, validateTelemetryReport } from './telemetry.mjs'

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
const { default: worker, PilotAccounts } = await import('./worker.mjs')
const { readEntry } = await import('./auth.mjs')
hook.deregister()

const PROD = 'https://sd-gundam-studio.tomtang3.ai'
const PREVIEW = 'https://sd-gundam-studio-preview.vickyai-tech.workers.dev'
const OTHER_WORKERS = 'https://evil-preview.other-account.workers.dev'
const TOKEN = 'prev-tele-secret-token-0123456789abcdef'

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

function makeEnv(t, extras = {}) {
  const objects = new Map()
  const env = {
    PILOTS: {
      idFromName: name => name,
      get: name => {
        if (!objects.has(name)) {
          objects.set(name, new PilotAccounts({ storage: sqliteBacking(t) }, env))
        }
        return objects.get(name)
      }
    },
    ...extras
  }
  return { env, objects }
}

function fullExtendedPayload(overrides = {}) {
  return {
    kind: 'heartbeat',
    revision: 'sota27-01',
    mode: 'online',
    quality: 2,
    device: 'mobile',
    frames: 360,
    fps: 120,
    p50: 8.3,
    p95: 9.8,
    p99: 11.2,
    maxMs: 14.4,
    hitches33: 0,
    hitches50: 0,
    freezes120: 0,
    freezes250: 0,
    verdict: 'smooth',
    cause: 'smooth',
    tag: '',
    programs: 94,
    textures: 68,
    heapMb: 256,
    variant: 'preview',
    backend: 'webgpu',
    worker: 1,
    gpuHud: 1,
    wasmSimd: 1,
    ktx2: 24,
    ios120: 1,
    screenHz: 120,
    targetHz: 120,
    bootMs: 2450,
    vramMb: 312.5,
    jsP95: 2.1,
    hudMax: 0.9,
    dpr: 2.5,
    vw: 844,
    vh: 390,
    os: 'ios',
    browser: 'safari',
    profile: 'sota27_webgpu_120',
    fallback: '',
    errCount: 0,
    lastErr: '',
    ...overrides
  }
}

function validAnalyticsBody() {
  return JSON.stringify({
    visitId: '11111111-2222-4333-8444-555555555555',
    qa: false,
    events: [{
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      event: 'session_started',
      ts: Date.now(),
      properties: { locale: 'en', device: 'mobile', mode: 'online' }
    }]
  })
}

test('isAllowedSiteOrigin strictly gates preview origin behind https PREVIEW_ORIGIN env', () => {
  assert.equal(isAllowedSiteOrigin(new URL(PROD)), true)
  assert.equal(isAllowedSiteOrigin(new URL('http://localhost:8787/play')), true)
  assert.equal(isAllowedSiteOrigin(new URL('http://127.0.0.1:8787/play')), true)
  assert.equal(isAllowedSiteOrigin(new URL(PREVIEW)), false)
  assert.equal(isAllowedSiteOrigin(new URL(PREVIEW), {}), false)
  assert.equal(isAllowedSiteOrigin(new URL(PREVIEW), { PREVIEW_ORIGIN: 'http://sd-gundam-studio-preview.vickyai-tech.workers.dev' }), false)
  assert.equal(isAllowedSiteOrigin(new URL(PREVIEW), { PREVIEW_ORIGIN: PREVIEW + '/subpath' }), false)
  assert.equal(isAllowedSiteOrigin(new URL(PREVIEW), { PREVIEW_ORIGIN: PREVIEW + '/' }), true)
  assert.equal(isAllowedSiteOrigin(new URL(OTHER_WORKERS), { PREVIEW_ORIGIN: PREVIEW }), false)
  assert.equal(previewOrigin({ PREVIEW_ORIGIN: PREVIEW + '//' }), PREVIEW)
  assert.equal(isPreviewSiteOrigin(new URL(PREVIEW), { PREVIEW_ORIGIN: PREVIEW }), true)
  assert.equal(isPreviewSiteOrigin(new URL(PROD), { PREVIEW_ORIGIN: PREVIEW }), false)
})

test('prod (PREVIEW_ORIGIN unset) fails closed with 403/404 on preview origin across all endpoints', async t => {
  const { env } = makeEnv(t)

  const reportRes = await worker.fetch(new Request(PREVIEW + '/telemetry/report', {
    method: 'POST',
    headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' },
    body: JSON.stringify(fullExtendedPayload())
  }), env)
  assert.equal(reportRes.status, 403)

  const roomsRes = await worker.fetch(new Request(PREVIEW + '/battle/rooms', {
    headers: { 'Sec-Fetch-Site': 'same-origin' }
  }), env)
  assert.equal(roomsRes.status, 403)

  const analyticsRes = await worker.fetch(new Request(PREVIEW + '/api/analytics', {
    method: 'POST',
    headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.2' },
    body: validAnalyticsBody()
  }), env)
  assert.equal(analyticsRes.status, 403)

  const authRes = await worker.fetch(new Request(PREVIEW + '/auth/session', {
    headers: { 'Sec-Fetch-Site': 'same-origin' }
  }), env)
  assert.equal(authRes.status, 403)

  const feedbackRes = await worker.fetch(new Request(PREVIEW + '/api/feedback', {
    method: 'POST',
    headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify({ category: 'bug', message: 'Preview feedback attempt' })
  }), env)
  assert.equal(feedbackRes.status, 403)

  const summaryProd = await worker.fetch(new Request(PROD + '/telemetry/preview-summary', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(summaryProd.status, 404)

  const summaryPreviewUnset = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(summaryPreviewUnset.status, 404)

  const forgedEntry = encodeURIComponent(JSON.stringify({
    session: 'a'.repeat(64),
    expiresAt: Date.now() + 60_000,
    issued: Date.now(),
    id: 'A'.repeat(43),
    name: 'Pilot',
    origin: PREVIEW
  }))
  assert.equal(readEntry(new Request(PREVIEW + '/battle/pvp', { headers: { 'X-Pilot-Entry': forgedEntry } }), env), null)
  assert.equal(readEntry(new Request(PREVIEW + '/battle/pvp', { headers: { 'X-Pilot-Entry': forgedEntry } }), { PREVIEW_ORIGIN: PREVIEW })?.origin, PREVIEW)
})

test('validateTelemetryReport accepts all extended A/B fields, sanitizes lastErr, and rejects bad values', () => {
  const ok = validateTelemetryReport(fullExtendedPayload({
    kind: 'boot-ready',
    lastErr: 'Err\u0007 email user@example.com https://host.test/path?token=secret123 日本語'
  }), 'HKG')
  assert.equal(ok.kind, 'boot-ready')
  assert.equal(ok.backend, 'webgpu')
  assert.equal(ok.worker, 1)
  assert.equal(ok.gpuHud, 1)
  assert.equal(ok.wasmSimd, 1)
  assert.equal(ok.ktx2, 24)
  assert.equal(ok.ios120, 1)
  assert.equal(ok.screenHz, 120)
  assert.equal(ok.targetHz, 120)
  assert.equal(ok.bootMs, 2450)
  assert.equal(ok.vramMb, 312.5)
  assert.equal(ok.jsP95, 2.1)
  assert.equal(ok.hudMax, 0.9)
  assert.equal(ok.dpr, 2.5)
  assert.equal(ok.vw, 844)
  assert.equal(ok.vh, 390)
  assert.equal(ok.os, 'ios')
  assert.equal(ok.browser, 'safari')
  assert.equal(ok.profile, 'sota27_webgpu_120')
  assert.equal(ok.lastErr.includes('\u0007'), false)
  assert.equal(ok.lastErr.includes('user@example.com'), false)
  assert.equal(ok.lastErr.includes('secret123'), false)
  assert.equal(ok.lastErr.includes('日本語'), false)
  assert.ok(ok.lastErr.length <= 120)

  assert.equal(validateTelemetryReport(fullExtendedPayload({ backend: 'vulkan' })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ worker: 2 })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ variant: 'staging' })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ os: 'symbian' })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ browser: 'netscape' })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ profile: 'BAD UPPER!' })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ dpr: 9 })), null)
  assert.equal(validateTelemetryReport(fullExtendedPayload({ extraUnknown: 1 })), null)
})

test('preview accepts extended telemetry, logs structured preview_telemetry, persists DO meta, gates summary bearer auth, and aggregates cleanly', async t => {
  const { env } = makeEnv(t, {
    PREVIEW_ORIGIN: PREVIEW,
    PREVIEW_TELEMETRY_TOKEN: TOKEN
  })

  const logs = []
  const origLog = console.log
  console.log = (...args) => logs.push(args[0])
  t.after(() => { console.log = origLog })

  const samples = [
    fullExtendedPayload({
      kind: 'boot-ready',
      frames: 0,
      fps: 0,
      p95: 0,
      bootMs: 1900,
      profile: 'webgpu_a',
      os: 'ios',
      backend: 'webgpu',
      errCount: 0
    }),
    fullExtendedPayload({
      kind: 'heartbeat',
      frames: 300,
      fps: 120,
      p95: 9.2,
      freezes120: 0,
      profile: 'webgpu_a',
      os: 'ios',
      backend: 'webgpu',
      errCount: 1,
      lastErr: 'shader warn'
    }),
    fullExtendedPayload({
      kind: 'heartbeat',
      frames: 300,
      fps: 100,
      p95: 13.4,
      freezes120: 1,
      profile: 'webgpu_a',
      os: 'ios',
      backend: 'webgpu',
      fallback: 'hud_2d',
      errCount: 0
    }),
    fullExtendedPayload({
      kind: 'heartbeat',
      frames: 240,
      fps: 60,
      p95: 22.8,
      freezes120: 2,
      profile: 'webgl2_b',
      os: 'android',
      backend: 'webgl2',
      fallback: 'no_webgpu',
      errCount: 3,
      lastErr: 'webgpu unavailable'
    })
  ]

  for (let i = 0; i < samples.length; i++) {
    const res = await worker.fetch(new Request(PREVIEW + '/telemetry/report', {
      method: 'POST',
      headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${10 + i}` },
      body: JSON.stringify(samples[i])
    }), env)
    assert.equal(res.status, 202)
  }

  // Every sample emitted structured JSON preview_telemetry log
  const parsedLogs = logs
    .map(l => { try { return JSON.parse(l) } catch { return null } })
    .filter(x => x && x.event === 'preview_telemetry')
  assert.equal(parsedLogs.length, 4)
  assert.equal(parsedLogs[0].kind, 'boot-ready')
  assert.equal(parsedLogs[3].backend, 'webgl2')
  assert.equal(parsedLogs[3].fallback, 'no_webgpu')

  // Summary rejects missing / wrong / short-configured token with 401 + no-store
  const noAuth = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary'), env)
  assert.equal(noAuth.status, 401)
  assert.match(noAuth.headers.get('Cache-Control') || '', /no-store/)

  const badAuth = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary', {
    headers: { Authorization: 'Bearer wrong-token-0123456789abcdef' }
  }), env)
  assert.equal(badAuth.status, 401)

  const shortTokenRes = await telemetryRequest(new Request(PREVIEW + '/telemetry/preview-summary', {
    headers: { Authorization: 'Bearer short-token' }
  }), { ...env, PREVIEW_TELEMETRY_TOKEN: 'short-token' })
  assert.equal(shortTokenRes.status, 401)

  // Summary rejects wrong host even when PREVIEW_ORIGIN is configured
  const prodSummary = await worker.fetch(new Request(PROD + '/telemetry/preview-summary', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(prodSummary.status, 404)

  // Summary rejects invalid limit / unknown query keys
  const badLimit = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary?limit=999', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(badLimit.status, 400)

  const badMethod = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(badMethod.status, 405)

  // Valid bearer token returns accurate aggregates and extended recent rows
  const okRes = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary?limit=10', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(okRes.status, 200)
  assert.match(okRes.headers.get('Cache-Control') || '', /no-store/)
  const data = await okRes.json()
  assert.equal(data.ok, true)
  assert.equal(data.origin, PREVIEW)
  assert.equal(data.count, 4)

  assert.equal(data.summary.overall.count, 4)
  assert.equal(data.summary.overall.medianFps, 100)
  assert.equal(data.summary.overall.freezes120, 3)
  assert.equal(data.summary.overall.errCount, 4)
  assert.deepEqual(data.summary.overall.fallbacks, { no_webgpu: 1, hud_2d: 1 })

  assert.equal(data.summary.byProfile.webgpu_a.count, 3)
  assert.equal(data.summary.byProfile.webgpu_a.medianFps, 110)
  assert.equal(data.summary.byProfile.webgpu_a.p95FrameMs, 13.4)
  assert.equal(data.summary.byProfile.webgpu_a.freezes120, 1)
  assert.equal(data.summary.byProfile.webgpu_a.errCount, 1)
  assert.deepEqual(data.summary.byProfile.webgpu_a.fallbacks, { hud_2d: 1 })

  assert.equal(data.summary.byOs.android.medianFps, 60)
  assert.equal(data.summary.byOs.android.p95FrameMs, 22.8)
  assert.equal(data.summary.byBackend.webgpu.count, 3)
  assert.equal(data.summary.byBackend.webgl2.errCount, 3)
  assert.equal(data.recent.length, 4)
  assert.equal(data.recent.some(r => r.kind === 'boot-ready' && r.bootMs === 1900), true)

  // Preview-allowed lobby & auth GET endpoints succeed when PREVIEW_ORIGIN matches
  const lobbyRes = await worker.fetch(new Request(PREVIEW + '/battle/rooms', {
    headers: { 'Sec-Fetch-Site': 'same-origin' }
  }), env)
  assert.equal(lobbyRes.status, 200)
  const sessRes = await worker.fetch(new Request(PREVIEW + '/auth/session', {
    headers: { 'Sec-Fetch-Site': 'same-origin' }
  }), env)
  assert.equal(sessRes.status, 200)
})

test('createTelemetryClient merges sanitized getExtra, fires reportBootReady once, and uses fast preview defaults', async () => {
  const posts = []
  let frames = 0
  let freezes250 = 0
  const timers = []
  const crash = {
    mode: 'practice',
    quality: 2,
    frames: 150,
    maxMs: 400,
    hitches33: 1,
    hitches50: 1,
    freezes120: 1,
    freezes250: 1,
    reason: 'contextlost',
    lastEvent: ['test', 1],
    gpu: { programs: 10, textures: 20 },
    heapMb: 120,
    worst: []
  }
  const profiler = {
    previousCrash: crash,
    get freezes250() { return freezes250 },
    report: () => ({
      mode: 'online',
      quality: 2,
      frames,
      fpsAvg: 118,
      total: { p50: 8.4, p95: 10.1, p99: 12.2, max: 14.0 },
      maxMs: 14.0,
      hitches33: 0,
      hitches50: 0,
      freezes120: 0,
      freezes250,
      verdict: 'smooth',
      gpu: { programs: 80, textures: 60 },
      heapMb: 210,
      worst: []
    })
  }
  const client = createTelemetryClient(profiler, {
    fetchFn: async (url, init) => {
      posts.push({ url, body: JSON.parse(init.body) })
      return { ok: true }
    },
    host: {
      location: { hostname: 'sd-gundam-studio-preview.vickyai-tech.workers.dev' },
      innerWidth: 844,
      innerHeight: 390,
      matchMedia: () => ({ matches: true }),
      setTimeout: fn => { timers.push(fn); return timers.length },
      clearTimeout: () => {}
    },
    doc: { querySelector: () => ({ content: 'prev-1' }) },
    getExtra: () => ({
      variant: 'preview',
      backend: 'webgpu',
      worker: true,
      gpuHud: false,
      wasmSimd: 1,
      ktx2: 18,
      ios120: 1,
      screenHz: 120,
      targetHz: 120,
      bootMs: 1800,
      vramMb: 222.25,
      jsP95: 1.8,
      hudMax: 0.7,
      dpr: 2.5,
      vw: 844,
      vh: 390,
      os: 'ios',
      browser: 'safari',
      profile: 'sota27_default',
      fallback: '',
      errCount: 1,
      lastErr: 'test\nerr mail@example.com',
      bogusKey: 'must-drop'
    })
  })

  // reportBootReady fires exactly once
  assert.equal(await client.reportBootReady(), true)
  assert.equal(await client.reportBootReady(), false)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].body.kind, 'boot-ready')
  assert.equal(posts[0].body.worker, 1)
  assert.equal(posts[0].body.gpuHud, 0)
  assert.equal(posts[0].body.bogusKey, undefined)
  assert.equal(posts[0].body.lastErr.includes('mail@example.com'), false)
  assert.notEqual(validateTelemetryReport(posts[0].body, 'HKG'), null)

  // Preview defaults: firstHeartbeatSec = 5, minFlushFrames = 30
  frames = 35
  for (let i = 0; i < 21; i++) client.tick(0.25, true)
  await new Promise(r => setImmediate(r))
  assert.equal(posts.length, 2)
  assert.equal(posts[1].body.kind, 'heartbeat')
  assert.equal(posts[1].body.frames, 35)
  assert.equal(posts[1].body.backend, 'webgpu')

  // Crash upload also includes extended A/B fields
  client.scheduleCrashUpload(10)
  assert.equal(timers.length, 1)
  await timers[0]()
  assert.equal(posts.length, 3)
  assert.equal(posts[2].body.kind, 'crash-recovery')
  assert.equal(posts[2].body.os, 'ios')
})

test('analytics-server tags preview events with environment preview and analytics-client enables *.workers.dev', async t => {
  const { env } = makeEnv(t, {
    PREVIEW_ORIGIN: PREVIEW,
    POSTHOG_PROJECT_TOKEN: 'phc_testtoken1234567890',
    ANALYTICS_ID_KEY: 'k'.repeat(32)
  })
  const captured = []
  const fakeFetch = async (url, init) => {
    captured.push({ url, payload: JSON.parse(init.body) })
    return new Response('{}', { status: 200 })
  }

  const previewRes = await handleAnalyticsRequest(new Request(PREVIEW + '/api/analytics', {
    method: 'POST',
    headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.55' },
    body: validAnalyticsBody()
  }), env, null, fakeFetch)
  assert.equal(previewRes.status, 204)
  assert.equal(captured.length, 1)
  assert.equal(captured[0].payload.batch[0].properties.environment, 'preview')

  const prodRes = await handleAnalyticsRequest(new Request(PROD + '/api/analytics', {
    method: 'POST',
    headers: { Origin: PROD, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.56' },
    body: validAnalyticsBody()
  }), env, null, fakeFetch)
  assert.equal(prodRes.status, 204)
  assert.equal(captured.length, 2)
  assert.equal(captured[1].payload.batch[0].properties.environment, 'production')

  // analytics-client allows *.workers.dev and denies suffix spoof
  const origLocation = globalThis.location
  t.after(() => { globalThis.location = origLocation })
  const sent = []
  globalThis.location = { hostname: 'sd-gundam-studio-preview.vickyai-tech.workers.dev', search: '' }
  const previewClient = createAnalyticsClient({ fetchFn: async (_u, init) => { sent.push(JSON.parse(init.body)); return { ok: true } } })
  previewClient.track('hangar_viewed')
  previewClient.flush()
  assert.equal(sent.length, 1)

  globalThis.location = { hostname: 'evil.workers.dev.attacker.example', search: '' }
  const spoofClient = createAnalyticsClient({ fetchFn: async (_u, init) => { sent.push(JSON.parse(init.body)); return { ok: true } } })
  spoofClient.track('hangar_viewed')
  spoofClient.flush()
  assert.equal(sent.length, 1)
})

test('boot-start, boot-stall, and boot-error validate, persist, and aggregate cleanly without skewing medianFps', async t => {
  const { env } = makeEnv(t, {
    PREVIEW_ORIGIN: PREVIEW,
    PREVIEW_TELEMETRY_TOKEN: TOKEN
  })
  const posts = []
  const client = createTelemetryClient({ report: () => ({ mode: 'hangar', quality: 1, frames: 0, fpsAvg: 0, total: { p50: 0, p95: 0, p99: 0 }, maxMs: 0, hitches33: 0, hitches50: 0, freezes120: 0, freezes250: 0, gpu: { programs: 0, textures: 0 }, heapMb: -1 }) }, {
    host: { location: { hostname: 'sd-gundam-studio-preview.vickyai-tech.workers.dev' }, innerWidth: 393, innerHeight: 852, matchMedia: () => ({ matches: true }) },
    doc: { querySelector: () => ({ content: 'rev-boot-1' }) },
    fetchFn: async (_url, init) => {
      const body = JSON.parse(init.body)
      posts.push(body)
      const res = await worker.fetch(new Request(PREVIEW + '/telemetry/report', {
        method: 'POST',
        headers: { Origin: PREVIEW, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.88' },
        body: init.body
      }), env)
      assert.equal(res.status, 202)
      return { ok: true }
    },
    getExtra: () => ({
      variant: 'preview',
      backend: 'webgpu',
      worker: 1,
      os: 'ios',
      browser: 'safari',
      profile: 'ios-safari-webgpu-adaptive',
      fallback: 'worker-boot-timeout',
      errCount: 1,
      lastErr: 'Render worker boot timed out'
    })
  })

  await client.reportBootEvent('boot-start', { stage: 'renderer', bootMs: 42 })
  await client.reportBootEvent('boot-start', { stage: 'renderer', bootMs: 99 }) // deduped
  await client.reportBootEvent('boot-stall', { stage: 'assets', bootMs: 12010 })
  await client.reportBootEvent('boot-error', { stage: 'first_frame', bootMs: 15500 })
  assert.deepEqual(posts.map(p => p.kind), ['boot-start', 'boot-stall', 'boot-error'])
  assert.equal(posts[2].tag, 'first-frame')

  const sumRes = await worker.fetch(new Request(PREVIEW + '/telemetry/preview-summary?limit=10', {
    headers: { Authorization: `Bearer ${TOKEN}` }
  }), env)
  assert.equal(sumRes.status, 200)
  const data = await sumRes.json()
  assert.equal(data.summary.overall.bootStarts, 1)
  assert.equal(data.summary.overall.bootStalls, 1)
  assert.equal(data.summary.overall.bootErrors, 1)
  assert.equal(data.summary.overall.medianFps, null, 'boot-* events with 0 fps must not skew medianFps')
  assert.equal(data.summary.byOs.ios.bootStalls, 1)
})
