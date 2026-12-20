import test from 'node:test'
import assert from 'node:assert/strict'
import {createAnalyticsClient, getVisitId} from './analytics-client.mjs'
import {handleAnalyticsRequest, validateAnalyticsBatch} from './analytics-server.mjs'

const origin = 'https://sd-gundam-studio.tomtang3.ai'
const visitId = '11111111-1111-4111-8111-111111111111'
const eventId = '22222222-2222-4222-8222-222222222222'

test('validateAnalyticsBatch enforces allowlist and strips unknown/PII properties', () => {
  const now = Date.now()
  const ok = validateAnalyticsBatch({
    visitId,
    qa: true,
    events: [{
      id: eventId,
      event: 'room_joined',
      ts: now,
      properties: {mode: 'flight', region: 'apac', private_room: false, pilotName: 'Tom', roomCode: 'secret-123', rawUrl: 'https://x.y/?room=1'}
    }]
  }, now)
  assert.equal(ok.qa, true)
  assert.deepEqual(ok.events[0].properties, {mode: 'flight', region: 'apac', private_room: false})

  assert.equal(validateAnalyticsBatch({visitId, events: [{id: eventId, event: 'evil_event', ts: now}]}, now), null)
  assert.equal(validateAnalyticsBatch({visitId: 'bad', events: [{id: eventId, event: 'hangar_viewed', ts: now}]}, now), null)
  assert.equal(validateAnalyticsBatch({
    visitId,
    events: Array.from({length: 11}, () => ({id: eventId, event: 'hangar_viewed', ts: now}))
  }, now), null)
})

test('handleAnalyticsRequest respects DNT/Sec-GPC, keeps guest events personless, and signs player events', async () => {
  const captured = []
  const fetchFn = async (url, init) => {
    captured.push({url, body: JSON.parse(init.body)})
    return new Response(null, {status: 200})
  }
  const env = {
    POSTHOG_PROJECT_TOKEN: 'phc_testtoken12345',
    POSTHOG_HOST: 'https://us.i.posthog.com',
    ANALYTICS_ID_KEY: 'k'.repeat(40),
    ANALYTICS_ENVIRONMENT: 'production'
  }
  const payload = JSON.stringify({
    visitId,
    qa: false,
    events: [{id: eventId, event: 'solo_started', ts: Date.now(), properties: {source: 'hangar_solo', locale: 'zh-HK'}}]
  })
  const makeReq = (headers = {}) => new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', ...headers},
    body: payload
  })

  // DNT & GPC opt-out -> 204 with zero external send
  assert.equal((await handleAnalyticsRequest(makeReq({'Sec-GPC': '1'}), env, undefined, fetchFn)).status, 204)
  assert.equal((await handleAnalyticsRequest(makeReq({DNT: '1'}), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 0)

  // Anonymous guest -> personless
  assert.equal((await handleAnalyticsRequest(makeReq(), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 1)
  const guestEvt = captured[0].body.batch[0]
  assert.equal(guestEvt.event, 'sd_gundam_solo_started')
  assert.equal(guestEvt.properties.identity_type, 'visit')
  assert.equal(guestEvt.properties.$process_person_profile, false)
  assert.match(guestEvt.distinct_id, /^sd_gundam:visit:[0-9a-f]{64}$/)

  // Guest cookie ONLY -> MUST remain personless 'visit' identity
  assert.equal((await handleAnalyticsRequest(makeReq({Cookie: '__Host-Pilot-Guest=' + 'b'.repeat(64)}), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 2)
  const guestCookieEvt = captured[1].body.batch[0]
  assert.equal(guestCookieEvt.properties.identity_type, 'visit')
  assert.equal(guestCookieEvt.properties.$process_person_profile, false)
  assert.match(guestCookieEvt.distinct_id, /^sd_gundam:visit:[0-9a-f]{64}$/)

  // Signed-in pilot cookie -> player identity
  assert.equal((await handleAnalyticsRequest(makeReq({Cookie: '__Host-Pilot=' + 'a'.repeat(64)}), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 3)
  const playerEvt = captured[2].body.batch[0]
  assert.equal(playerEvt.properties.identity_type, 'player')
  assert.equal(playerEvt.properties.$process_person_profile, true)
  assert.match(playerEvt.distinct_id, /^sd_gundam:player:[0-9a-f]{64}$/)
})

test('validateAnalyticsBatch supports North Star terminal events and bounded integers', () => {
  const now = Date.now()
  const ok = validateAnalyticsBatch({
    visitId,
    qa: false,
    events: [
      {
        id: eventId,
        event: 'play_milestone',
        ts: now,
        properties: {milestone: 'engaged_60s', mode: 'pvp', multiplayer: true, room_players: 8, smooth: true}
      },
      {
        id: eventId,
        event: 'session_summary',
        ts: now,
        properties: {mode: 'solo_flight', multiplayer: false, play_sec: 142, room_peak_players: 1, actions: 55, had_freeze: false, leave_reason: 'leave'}
      },
      {
        id: eventId,
        event: 'room_join_failed',
        ts: now,
        properties: {mode: 'flight', private_room: false, guest: true, reason: 'Room_full'}
      },
      {
        id: eventId,
        event: 'invite_landed',
        ts: now,
        properties: {mode: 'flight', invite_kind: 'follow'}
      }
    ]
  }, now)
  assert.ok(ok)
  assert.equal(ok.events.length, 4)
  assert.deepEqual(ok.events[0].properties, {milestone: 'engaged_60s', mode: 'pvp', multiplayer: true, room_players: 8, smooth: true})
  assert.deepEqual(ok.events[1].properties, {mode: 'solo_flight', multiplayer: false, play_sec: 142, room_peak_players: 1, actions: 55, had_freeze: false, leave_reason: 'leave'})
  assert.deepEqual(ok.events[2].properties, {mode: 'flight', private_room: false, guest: true, reason: 'Room_full'})

  const dropped = validateAnalyticsBatch({
    visitId,
    events: [{
      id: eventId,
      event: 'session_summary',
      ts: now,
      properties: {play_sec: -1, room_peak_players: 99999, actions: 12.5, leave_reason: 'bad value with spaces'}
    }]
  }, now)
  assert.deepEqual(dropped.events[0].properties, {})

  const authFallback = validateAnalyticsBatch({
    visitId,
    events: [
      {id: eventId, event: 'auth_failed', ts: now, properties: {provider: 'passkey', reason: null}},
      {id: eventId, event: 'auth_failed', ts: now, properties: {provider: 'passkey', reason: 'bad reason!'}},
      {id: eventId, event: 'auth_failed', ts: now, properties: {provider: 'passkey', reason: 'NotAllowedError'}},
      {id: eventId, event: 'boot_error', ts: now, properties: {reason: 'asset_fetch_timeout', boot_stage: 'assets', error_detail: 'rig0:asset_fetch_timeout'}},
      {id: eventId, event: 'boot_error', ts: now, properties: {reason: null, boot_stage: 'bad stage!', error_detail: 'contains spaces!'}}
    ]
  }, now)
  assert.deepEqual(authFallback.events.slice(0, 3).map(e => e.properties.reason), ['unknown', 'unknown', 'NotAllowedError'])
  assert.deepEqual(authFallback.events[3].properties, {reason: 'asset_fetch_timeout', boot_stage: 'assets', error_detail: 'rig0:asset_fetch_timeout'})
  assert.deepEqual(authFallback.events[4].properties, {reason: 'init_failed'})
})

function makeMemoryStorage() {
  const map = new Map()
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: k => { map.delete(k) }
  }
}

function withBrowserGlobals({localStorage, sessionStorage, search = '', navigator = {}, window = {}, document = null}, fn) {
  const keys = ['localStorage', 'sessionStorage', 'location', 'navigator', 'window', 'document']
  const saved = new Map(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  const values = {
    localStorage,
    sessionStorage,
    location: {hostname: 'sd-gundam-studio.tomtang3.ai', search},
    navigator,
    window,
    document: document ?? {documentElement: {lang: 'en'}, referrer: '', hidden: false, addEventListener: () => {}}
  }
  for (const [k, v] of Object.entries(values)) {
    Object.defineProperty(globalThis, k, {configurable: true, writable: true, value: v})
  }
  try {
    return fn()
  } finally {
    for (const k of keys) {
      const desc = saved.get(k)
      if (desc) Object.defineProperty(globalThis, k, desc)
      else delete globalThis[k]
    }
  }
}

test('analytics client persists pilotVisitId in localStorage, migrates legacy sessionStorage, degrades safely, and keeps QA in sessionStorage', () => {
  // 1. Two separate sessions (fresh sessionStorage, shared localStorage) reuse the same pilotVisitId
  const sharedLocal = makeMemoryStorage()
  const bodies = []
  const fetchFn = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(null, {status: 204})
  }
  withBrowserGlobals({localStorage: sharedLocal, sessionStorage: makeMemoryStorage()}, () => {
    const c1 = createAnalyticsClient({fetchFn, enabled: () => true})
    c1.track('hangar_viewed')
    c1.flush()
  })
  withBrowserGlobals({localStorage: sharedLocal, sessionStorage: makeMemoryStorage()}, () => {
    const c2 = createAnalyticsClient({fetchFn, enabled: () => true})
    c2.track('hangar_viewed')
    c2.flush()
  })
  assert.equal(bodies.length, 2)
  assert.match(bodies[0].visitId, /^[a-f0-9-]{36}$/i)
  assert.equal(bodies[0].visitId, bodies[1].visitId)
  assert.equal(sharedLocal.getItem('pilotVisitId'), bodies[0].visitId)

  // 2. Legacy sessionStorage pilotVisitId migrates seamlessly into localStorage
  const legacyId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
  const migrateLocal = makeMemoryStorage()
  const migrateSession = makeMemoryStorage()
  migrateSession.setItem('pilotVisitId', legacyId)
  const migratedBodies = []
  withBrowserGlobals({localStorage: migrateLocal, sessionStorage: migrateSession}, () => {
    const client = createAnalyticsClient({
      fetchFn: async (_url, init) => { migratedBodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) },
      enabled: () => true
    })
    client.track('hangar_viewed')
    client.flush()
  })
  assert.equal(migrateLocal.getItem('pilotVisitId'), legacyId)
  assert.equal(migratedBodies[0].visitId, legacyId)

  // 3. Throwing localStorage degrades gracefully to sessionStorage without crashing
  const fallbackSession = makeMemoryStorage()
  const throwingLocal = {
    getItem() { throw new Error('SecurityError') },
    setItem() { throw new Error('QuotaExceededError') }
  }
  withBrowserGlobals({localStorage: throwingLocal, sessionStorage: fallbackSession}, () => {
    const first = getVisitId()
    const second = getVisitId()
    assert.match(first, /^[a-f0-9-]{36}$/i)
    assert.equal(first, second)
    assert.equal(fallbackSession.getItem('pilotVisitId'), first)
  })

  // 4. pilotAnalyticsQa stays strictly in sessionStorage, never localStorage
  const qaLocal = makeMemoryStorage()
  const qaSession = makeMemoryStorage()
  withBrowserGlobals({localStorage: qaLocal, sessionStorage: qaSession, search: '?analytics_qa=1'}, () => {
    const qaBodies = []
    const client = createAnalyticsClient({
      fetchFn: async (_url, init) => { qaBodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) },
      enabled: () => true
    })
    client.track('hangar_viewed')
    client.flush()
    assert.equal(qaBodies[0].qa, true)
  })
  assert.equal(qaSession.getItem('pilotAnalyticsQa'), '1')
  assert.equal(qaLocal.getItem('pilotAnalyticsQa'), null)

  // 5. DNT / Sec-GPC prevents persisting pilotVisitId into storage
  const dntLocal = makeMemoryStorage()
  const dntSession = makeMemoryStorage()
  withBrowserGlobals({localStorage: dntLocal, sessionStorage: dntSession, navigator: {doNotTrack: '1'}}, () => {
    assert.match(getVisitId(), /^[a-f0-9-]{36}$/i)
  })
  withBrowserGlobals({localStorage: dntLocal, sessionStorage: dntSession, navigator: {globalPrivacyControl: true}}, () => {
    assert.match(getVisitId(), /^[a-f0-9-]{36}$/i)
  })
  assert.equal(dntLocal.getItem('pilotVisitId'), null)
  assert.equal(dntSession.getItem('pilotVisitId'), null)
})
