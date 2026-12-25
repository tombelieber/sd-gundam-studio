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

  const combatSummary = validateAnalyticsBatch({
    visitId,
    events: [{
      id: eventId,
      event: 'session_summary',
      ts: now,
      properties: {mode: 'pvp', play_sec: 114, actions: 4200, shots_fired: 68, hits: 41, kills: 3, had_freeze: false}
    }]
  }, now)
  assert.deepEqual(combatSummary.events[0].properties, {
    mode: 'pvp', play_sec: 114, actions: 4200, shots_fired: 68, hits: 41, kills: 3, had_freeze: false
  })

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

  // Forged pilot cookie (no verified PilotAccounts session) -> MUST stay personless 'visit'
  assert.equal((await handleAnalyticsRequest(makeReq({Cookie: '__Host-Pilot=' + 'f'.repeat(64)}), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 3)
  const forgedEvt = captured[2].body.batch[0]
  assert.equal(forgedEvt.properties.identity_type, 'visit')
  assert.equal(forgedEvt.properties.$process_person_profile, false)
  assert.match(forgedEvt.distinct_id, /^sd_gundam:visit:[0-9a-f]{64}$/)

  // Verified signed-in pilot cookie -> player identity
  const validCookie = 'a'.repeat(64)
  const verifiedEnv = {
    ...env,
    PILOTS: {
      idFromName: name => name,
      get: name => ({
        session: async () => (name.startsWith('accounts/') ? {pilot: {name: 'VerifiedAce'}} : {pilot: null}),
        recordPlayStats: async () => ({accepted: true})
      })
    }
  }
  assert.equal((await handleAnalyticsRequest(makeReq({Cookie: '__Host-Pilot=' + validCookie}), verifiedEnv, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 4)
  const playerEvt = captured[3].body.batch[0]
  assert.equal(playerEvt.properties.identity_type, 'player')
  assert.equal(playerEvt.properties.$process_person_profile, true)
  assert.match(playerEvt.distinct_id, /^sd_gundam:player:[0-9a-f]{64}$/)

  // Per-IP sliding-window rate limit kicks in above 60 req/min
  let got429 = false
  for (let i = 0; i < 65; i++) {
    const r = await handleAnalyticsRequest(makeReq({'CF-Connecting-IP': '198.51.100.77'}), env, undefined, fetchFn)
    if (r.status === 429) { got429 = true; break }
  }
  assert.equal(got429, true)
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

  // 4b. ?analytics_qa=device persists across sessions in localStorage; ?analytics_qa=0 clears both
  const devLocal = makeMemoryStorage()
  const devSession = makeMemoryStorage()
  withBrowserGlobals({localStorage: devLocal, sessionStorage: devSession, search: '?analytics_qa=device'}, () => {
    const bodies = []
    const client = createAnalyticsClient({
      fetchFn: async (_url, init) => { bodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) },
      enabled: () => true
    })
    client.track('hangar_viewed')
    client.flush()
    assert.equal(bodies[0].qa, true)
  })
  assert.equal(devLocal.getItem('pilotAnalyticsQaDevice'), '1')
  assert.equal(devLocal.getItem('pilotAnalyticsQa'), null)
  assert.equal(devSession.getItem('pilotAnalyticsQa'), '1')

  // Fresh tab (empty sessionStorage, no query param) still stays QA via localStorage
  withBrowserGlobals({localStorage: devLocal, sessionStorage: makeMemoryStorage(), search: ''}, () => {
    const bodies = []
    const client = createAnalyticsClient({
      fetchFn: async (_url, init) => { bodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) },
      enabled: () => true
    })
    client.track('hangar_viewed')
    client.flush()
    assert.equal(bodies[0].qa, true)
  })

  // ?analytics_qa=0 clears both localStorage and sessionStorage
  withBrowserGlobals({localStorage: devLocal, sessionStorage: devSession, search: '?analytics_qa=0'}, () => {
    const bodies = []
    const client = createAnalyticsClient({
      fetchFn: async (_url, init) => { bodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) },
      enabled: () => true
    })
    client.track('hangar_viewed')
    client.flush()
    assert.equal(bodies[0].qa, false)
  })
  assert.equal(devLocal.getItem('pilotAnalyticsQaDevice'), null)
  assert.equal(devSession.getItem('pilotAnalyticsQa'), null)

  // 4c. navigator.webdriver tags prod reports as qa: true without turning on localhost reporting
  withBrowserGlobals({localStorage: makeMemoryStorage(), sessionStorage: makeMemoryStorage(), search: '', navigator: {webdriver: true}}, () => {
    const prodBodies = []
    const prodClient = createAnalyticsClient({
      fetchFn: async (_url, init) => { prodBodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) }
    })
    prodClient.track('hangar_viewed')
    prodClient.flush()
    assert.equal(prodBodies[0].qa, true)
  })
  const origLoc = globalThis.location
  const origNav = globalThis.navigator
  try {
    Object.defineProperty(globalThis, 'location', {configurable: true, value: {hostname: '127.0.0.1', search: '', pathname: '/'}})
    Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {webdriver: true}})
    const localBodies = []
    const localClient = createAnalyticsClient({
      fetchFn: async (_url, init) => { localBodies.push(JSON.parse(init.body)); return new Response(null, {status: 204}) }
    })
    localClient.track('hangar_viewed')
    localClient.flush()
    assert.equal(localBodies.length, 0)
  } finally {
    if (origLoc === undefined) delete globalThis.location
    else Object.defineProperty(globalThis, 'location', {configurable: true, value: origLoc})
    if (origNav === undefined) delete globalThis.navigator
    else Object.defineProperty(globalThis, 'navigator', {configurable: true, value: origNav})
  }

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

test('SOTA telemetry automatically captures CF edge geo, real $ip, navigator.language, UA/OS/Browser, viewport, and UTMs without PII', async () => {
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
    events: [{
      id: eventId,
      event: 'locale_changed',
      ts: Date.now(),
      properties: {
        locale: 'ja',
        from_locale: 'en',
        locale_source: 'browser',
        browser_language: 'ja-JP',
        browser_language_prefix: 'ja',
        browser_languages: 'ja-JP,en-US',
        timezone: 'Asia/Tokyo',
        viewport_w: 390,
        viewport_h: 844,
        screen_w: 390,
        screen_h: 844,
        dpr: 30,
        orientation: 'portrait',
        color_scheme: 'dark',
        pathname: '/play',
        referrer_host: 't.co',
        utm_source: 'x_jp',
        utm_campaign: 'launch',
        pilotName: 'SecretPilot',
        roomCode: 'private-999'
      }
    }]
  })
  const req = new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.42',
      'Accept-Language': 'ja-JP,ja;q=0.9,en-US;q=0.8',
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
    },
    body: payload
  })
  Object.defineProperty(req, 'cf', {
    value: {
      country: 'JP',
      continent: 'AS',
      region: 'Tokyo',
      regionCode: '13',
      city: 'Shibuya',
      timezone: 'Asia/Tokyo',
      colo: 'NRT',
      httpProtocol: 'HTTP/3',
      tlsVersion: 'TLSv1.3'
    }
  })
  const res = await handleAnalyticsRequest(req, env, undefined, fetchFn)
  assert.equal(res.status, 204)
  assert.equal(captured.length, 1)
  const props = captured[0].body.batch[0].properties
  assert.equal(captured[0].body.batch[0].event, 'sd_gundam_locale_changed')
  assert.equal(props.$ip, '203.0.113.42')
  assert.equal(props.$geoip_disable, undefined)
  assert.equal(props.cf_country, 'JP')
  assert.equal(props.cf_city, 'Shibuya')
  assert.equal(props.cf_colo, 'NRT')
  assert.equal(props.cf_timezone, 'Asia/Tokyo')
  assert.equal(props.$browser_language, 'ja-JP')
  assert.equal(props.$browser_language_prefix, 'ja')
  assert.equal(props.browser_languages, 'ja-JP,en-US')
  assert.equal(props.accept_language_primary, 'ja-JP')
  assert.equal(props.$browser, 'Mobile Safari')
  assert.equal(props.$os, 'iOS')
  assert.equal(props.$os_version, '18.2')
  assert.equal(props.$device_type, 'Mobile')
  assert.equal(props.$viewport_width, 390)
  assert.equal(props.$viewport_height, 844)
  assert.equal(props.$current_url, origin + '/play')
  assert.equal(props.$referring_domain, 't.co')
  assert.equal(props.$utm_source, 'x_jp')
  assert.equal(props.$utm_campaign, 'launch')
  assert.equal(props.schema_version, 2)
  assert.equal(props.pilotName, undefined)
  assert.equal(props.roomCode, undefined)

  // Without CF-Connecting-IP -> disables PostHog worker IP lookup and fills $geoip_country_code from cf
  const noIpReq = new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'Accept-Language': 'ko-KR,ko;q=0.9'},
    body: JSON.stringify({visitId, qa: false, events: [{id: eventId, event: 'hangar_viewed', ts: Date.now(), properties: {locale: 'ko'}}]})
  })
  Object.defineProperty(noIpReq, 'cf', {value: {country: 'KR', city: 'Seoul', timezone: 'Asia/Seoul', colo: 'ICN'}})
  assert.equal((await handleAnalyticsRequest(noIpReq, env, undefined, fetchFn)).status, 204)
  const noIpProps = captured[1].body.batch[0].properties
  assert.equal(noIpProps.$ip, undefined)
  assert.equal(noIpProps.$geoip_disable, true)
  assert.equal(noIpProps.$geoip_country_code, 'KR')
  assert.equal(noIpProps.$browser_language, 'ko-KR')
  assert.equal(noIpProps.$browser_language_prefix, 'ko')
})

test('validateAnalyticsBatch accepts room_reconnected and session_summary disconnect_reason/reconnect_count', () => {
  const now = Date.now()
  const ok = validateAnalyticsBatch({
    visitId,
    qa: false,
    events: [
      {
        id: eventId,
        event: 'room_reconnected',
        ts: now,
        properties: {mode: 'pvp', private_room: false, guest: false, reason: 'Connection_lost', attempt: 1}
      },
      {
        id: eventId,
        event: 'session_summary',
        ts: now,
        properties: {
          mode: 'pvp', multiplayer: true, play_sec: 120, room_peak_players: 8, actions: 40,
          had_freeze: false, freeze_count: 0, entry_freeze: true, smooth: true, backend: 'webgpu',
          leave_reason: 'disconnect', disconnect_reason: 'Connection_timed_out', reconnect_count: 2
        }
      },
      {
        id: eventId,
        event: 'play_milestone',
        ts: now,
        properties: {
          milestone: 'engaged_60s', mode: 'pvp', multiplayer: true, room_players: 4,
          smooth: true, had_freeze: false, freeze_count: 0, entry_freeze: true, backend: 'webgpu'
        }
      }
    ]
  }, now)
  assert.ok(ok)
  assert.equal(ok.events.length, 3)
  assert.equal(ok.events[0].event, 'room_reconnected')
  assert.equal(ok.events[0].properties.attempt, 1)
  assert.equal(ok.events[1].properties.disconnect_reason, 'Connection_timed_out')
  assert.equal(ok.events[1].properties.reconnect_count, 2)
  assert.equal(ok.events[1].properties.backend, 'webgpu')
  assert.equal(ok.events[1].properties.smooth, true)
  assert.equal(ok.events[1].properties.freeze_count, 0)
  assert.equal(ok.events[1].properties.entry_freeze, true)
  assert.equal(ok.events[2].properties.backend, 'webgpu')
  assert.equal(ok.events[2].properties.entry_freeze, true)
})

test('app_version is collected from meta[name=game-revision] and forwarded on boot_error, and recordPlayStats retries transient DO errors', async () => {
  const origDoc = globalThis.document
  globalThis.document = {
    documentElement: { lang: 'en', dataset: {} },
    referrer: '',
    querySelector: sel => (sel === 'meta[name=game-revision]' ? { content: 'abc1234567890def' } : null)
  }
  const sent = []
  try {
    const client = createAnalyticsClient({
      enabled: () => true,
      fetchFn: async (_url, init) => {
        sent.push(JSON.parse(init.body))
        return { ok: true }
      }
    })
    client.track('boot_error', { reason: 'webgl_unavailable', boot_stage: 'webgl' })
    client.flush()
  } finally {
    globalThis.document = origDoc
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0].events[0].properties.app_version, 'abc1234567890def')

  const captured = []
  let doAttempts = 0
  const env = {
    POSTHOG_PROJECT_TOKEN: 'phc_testtoken12345',
    POSTHOG_HOST: 'https://us.i.posthog.com',
    ANALYTICS_ID_KEY: 'k'.repeat(40),
    ANALYTICS_ENVIRONMENT: 'production',
    PILOTS: {
      idFromName: name => name,
      get() {
        return {
          recordPlayStats: async () => {
            doAttempts++
            if (doAttempts === 1) throw new Error('Network connection lost.')
            return { accepted: true }
          }
        }
      }
    }
  }
  const req = new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitId, qa: false, events: sent[0].events })
  })
  const res = await handleAnalyticsRequest(req, env, undefined, async (_url, init) => {
    captured.push(JSON.parse(init.body))
    return new Response(null, { status: 200 })
  }, { sleep: async () => {} })
  assert.equal(res.status, 204)
  assert.equal(doAttempts, 2)
  assert.equal(captured.length, 1)
  assert.equal(captured[0].batch[0].event, 'sd_gundam_boot_error')
  assert.equal(captured[0].batch[0].properties.app_version, 'abc1234567890def')
})

test('stable analyticsSession handle deduplicates multiple logins and normalizes iPadOS/Threads IAB', async () => {
  const captured = []
  const env = {
    POSTHOG_PROJECT_TOKEN: 'phc_testtoken12345',
    POSTHOG_HOST: 'https://us.i.posthog.com',
    ANALYTICS_ID_KEY: 'k'.repeat(40),
    ANALYTICS_ENVIRONMENT: 'production',
    PILOTS: {
      idFromName: name => name,
      get: name => ({
        analyticsSession: async () => (name.startsWith('accounts/') ? { actorId: 'stable-pilot-handle-01', hasPilot: true } : { actorId: null, hasPilot: false }),
        recordPlayStats: async () => ({ accepted: true })
      })
    }
  }
  const makeReq = (tok, ua, props = {}) => new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: '__Host-Pilot=' + tok,
      'User-Agent': ua
    },
    body: JSON.stringify({
      visitId,
      qa: false,
      events: [{ id: eventId, event: 'hangar_viewed', ts: Date.now(), properties: props }]
    })
  })
  const fetchFn = async (_url, init) => {
    captured.push(JSON.parse(init.body).batch[0])
    return new Response(null, { status: 200 })
  }
  // Two different session tokens for the same pilot handle MUST yield identical distinct_id
  await handleAnalyticsRequest(
    makeReq('1'.repeat(64), 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', { device: 'tablet', touch_points: 5 }),
    env, undefined, fetchFn
  )
  await handleAnalyticsRequest(
    makeReq('2'.repeat(64), 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', { in_app_host: 'threads', device: 'mobile' }),
    env, undefined, fetchFn
  )
  assert.equal(captured.length, 2)
  assert.equal(captured[0].distinct_id, captured[1].distinct_id)
  assert.equal(captured[0].properties.$os, 'iPadOS')
  assert.equal(captured[0].properties.$device_type, 'Tablet')
  assert.equal(captured[1].properties.$browser, 'Threads In-App')
})

test('server QA guard enforces __Host-Pilot-QA cookie, GET toggle CSRF protection, HeadlessChrome UA, and QA IP hashes', async () => {
  const { hash } = await import('./auth-digest.mjs')

  // 1. GET /api/analytics?qa=device sets HttpOnly cookie and redirects to /play?analytics_qa=device
  const getOn = await handleAnalyticsRequest(new Request(origin + '/api/analytics?qa=device', {
    method: 'GET',
    headers: { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' }
  }), {})
  assert.equal(getOn.status, 302)
  assert.equal(getOn.headers.get('Location'), '/play?analytics_qa=device')
  assert.match(getOn.headers.get('Set-Cookie') || '', /^__Host-Pilot-QA=1; Max-Age=31536000; Path=\/; HttpOnly; SameSite=Lax; Secure$/)

  // Rejects non-document CSRF subresource requests (e.g. <img>)
  const getImg = await handleAnalyticsRequest(new Request(origin + '/api/analytics?qa=device', {
    method: 'GET',
    headers: { 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image' }
  }), {})
  assert.equal(getImg.status, 403)

  // GET /api/analytics?qa=0 clears cookie
  const getOff = await handleAnalyticsRequest(new Request(origin + '/api/analytics?qa=0', {
    method: 'GET',
    headers: { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' }
  }), {})
  assert.equal(getOff.status, 302)
  assert.equal(getOff.headers.get('Location'), '/play?analytics_qa=0')
  assert.match(getOff.headers.get('Set-Cookie') || '', /^__Host-Pilot-QA=; Max-Age=0;/)

  // 2. POST with qaPersist/qaClear syncs cookie; cookie / HeadlessChrome UA / IP hash force is_qa=true and skip DO playStats
  const captured = []
  let doWrites = 0
  const ipHash = await hash('qa-ip:203.0.113.77')
  const env = {
    POSTHOG_PROJECT_TOKEN: 'phc_testtoken12345',
    POSTHOG_HOST: 'https://us.i.posthog.com',
    ANALYTICS_ID_KEY: 'k'.repeat(40),
    ANALYTICS_ENVIRONMENT: 'production',
    ANALYTICS_QA_IP_HASHES: ipHash,
    PILOTS: {
      idFromName: name => name,
      get: () => ({
        recordPlayStats: async () => { doWrites++; return { accepted: true } }
      })
    }
  }
  const fetchFn = async (_url, init) => {
    captured.push(JSON.parse(init.body).batch[0])
    return new Response(null, { status: 200 })
  }
  const postBatch = (headers, extra = {}) => handleAnalyticsRequest(new Request(origin + '/api/analytics', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      visitId,
      qa: false,
      events: [{ id: eventId, event: 'hangar_viewed', ts: Date.now(), properties: {} }],
      ...extra
    })
  }), env, undefined, fetchFn)

  const persistRes = await postBatch({ 'CF-Connecting-IP': '198.51.100.1' }, { qa: true, qaPersist: true })
  assert.equal(persistRes.status, 204)
  assert.match(persistRes.headers.get('Set-Cookie') || '', /^__Host-Pilot-QA=1;/)

  // Cookie present even when body.qa=false -> forced QA
  await postBatch({ Cookie: '__Host-Pilot-QA=1', 'CF-Connecting-IP': '198.51.100.2' })
  // HeadlessChrome UA even when body.qa=false & no cookie -> forced QA
  await postBatch({ 'User-Agent': 'Mozilla/5.0 HeadlessChrome/132.0.0.0 Safari/537.36', 'CF-Connecting-IP': '198.51.100.3' })
  // Matching ANALYTICS_QA_IP_HASHES -> forced QA
  await postBatch({ 'CF-Connecting-IP': '203.0.113.77' })

  assert.equal(doWrites, 0)
  assert.equal(captured.length, 4)
  for (const ev of captured) {
    assert.equal(ev.properties.is_qa, true)
    assert.equal(ev.properties.audience, 'internal')
  }

  // qaClear clears cookie and allows normal non-QA processing
  const clearRes = await postBatch({ Cookie: '__Host-Pilot-QA=1', 'CF-Connecting-IP': '198.51.100.4' }, { qa: false, qaClear: true })
  assert.equal(clearRes.status, 204)
  assert.match(clearRes.headers.get('Set-Cookie') || '', /^__Host-Pilot-QA=; Max-Age=0;/)
  assert.equal(doWrites, 1)
  assert.equal(captured[4].properties.is_qa, false)
})
