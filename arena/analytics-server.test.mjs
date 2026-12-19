import test from 'node:test'
import assert from 'node:assert/strict'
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

  // Signed-in pilot cookie -> player identity
  assert.equal((await handleAnalyticsRequest(makeReq({Cookie: '__Host-Pilot=' + 'a'.repeat(64)}), env, undefined, fetchFn)).status, 204)
  assert.equal(captured.length, 2)
  const playerEvt = captured[1].body.batch[0]
  assert.equal(playerEvt.properties.identity_type, 'player')
  assert.equal(playerEvt.properties.$process_person_profile, true)
  assert.match(playerEvt.distinct_id, /^sd_gundam:player:[0-9a-f]{64}$/)
})
