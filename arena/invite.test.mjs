import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INVITE_UTM_SOURCE,
  buildInviteUrl,
  parseInviteLanding,
  resolveShareTarget,
  shareOrCopyInvite,
  trackInviteLandedOnce
} from './invite.mjs'
import {handleAnalyticsRequest, validateAnalyticsBatch} from './analytics-server.mjs'

const origin = 'https://sd-gundam-studio.tomtang3.ai'
const followCode = 'fw-f-0123456789abcdef0123456789abcdef'
const pvpFollowCode = 'fw-p-abcdef0123456789abcdef0123456789'
const friendFlight = 'fly-r0-0123456789abcdef0123456789abcdef'
const friendPvp = 'ffa-r1-abcdef0123456789abcdef0123456789'
const friendRelay = 'air-r2-0123456789abcdef0123456789abcdef'

test('buildInviteUrl generates zero-PII room invite links carrying utm_source=room_invite and fragment room IDs', () => {
  const followUrl = buildInviteUrl({room: 'flight', followCode, origin})
  assert.equal(followUrl, `${origin}/play?utm_source=room_invite#room=${followCode}`)

  const friendUrl = buildInviteUrl({room: friendPvp, origin})
  assert.equal(friendUrl, `${origin}/play?utm_source=room_invite#room=${friendPvp}`)

  const relayFriendUrl = buildInviteUrl({room: friendRelay, origin})
  assert.equal(relayFriendUrl, `${origin}/play?utm_source=room_invite#room=${friendRelay}`)

  const public5v5Url = buildInviteUrl({room: 'relay', origin})
  assert.equal(public5v5Url, `${origin}/play?utm_source=room_invite&mode=relay`)

  assert.deepEqual(resolveShareTarget({room: 'flight', followCode}), {
    target: followCode, kind: 'follow', mode: 'flight', privateRoom: false
  })
  assert.deepEqual(resolveShareTarget({room: friendFlight}), {
    target: friendFlight, kind: 'friend', mode: 'flight', privateRoom: true
  })
})

test('parseInviteLanding parses fragment, legacy query, and utm_source=room_invite mode links cleanly', () => {
  const follow = parseInviteLanding(`${origin}/play?utm_source=room_invite#room=${pvpFollowCode}`)
  assert.equal(follow.isInvite, true)
  assert.equal(follow.room, pvpFollowCode)
  assert.equal(follow.kind, 'follow')
  assert.equal(follow.mode, 'pvp')
  assert.equal(follow.hasUtm, true)
  assert.equal(follow.privateRoom, false)

  const friend = parseInviteLanding(`${origin}/play?utm_source=room_invite&room=${friendFlight}`)
  assert.equal(friend.isInvite, true)
  assert.equal(friend.room, friendFlight)
  assert.equal(friend.kind, 'friend')
  assert.equal(friend.mode, 'flight')
  assert.equal(friend.privateRoom, true)

  const legacy = parseInviteLanding(`${origin}/play#room=${friendRelay}`)
  assert.equal(legacy.isInvite, true)
  assert.equal(legacy.room, friendRelay)
  assert.equal(legacy.kind, 'friend')
  assert.equal(legacy.mode, 'relay')
  assert.equal(legacy.hasUtm, false)

  const publicMode = parseInviteLanding(`${origin}/play?utm_source=room_invite&mode=clash`)
  assert.equal(publicMode.isInvite, true)
  assert.equal(publicMode.room, null)
  assert.equal(publicMode.kind, 'public_mode')
  assert.equal(publicMode.mode, 'clash')
  assert.equal(publicMode.modeParam, 'clash')

  const normal = parseInviteLanding(`${origin}/play`)
  assert.equal(normal.isInvite, false)
  assert.equal(normal.room, null)
})

test('trackInviteLandedOnce deduplicates per session and passes analytics-server allowlist', async () => {
  const mem = new Map()
  const storage = {getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v)}
  const tracked = []
  const analytics = {track: (event, properties) => tracked.push({event, properties})}

  const landing = parseInviteLanding(`${origin}/play?utm_source=room_invite#room=${followCode}`)
  assert.equal(trackInviteLandedOnce(landing, analytics, 'flight', storage), true)
  assert.equal(trackInviteLandedOnce(landing, analytics, 'flight', storage), false)
  assert.equal(tracked.length, 1)
  assert.deepEqual(tracked[0], {
    event: 'invite_landed',
    properties: {
      mode: 'flight',
      invite_kind: 'follow',
      source: 'room_invite',
      private_room: false,
      utm_source: INVITE_UTM_SOURCE
    }
  })

  // Confirm end-to-end delivery to PostHog preserves exact schema & zero PII
  const now = Date.now()
  const batch = validateAnalyticsBatch({
    visitId: '11111111-1111-4111-8111-111111111111',
    qa: false,
    events: [{id: '22222222-2222-4222-8222-222222222222', event: tracked[0].event, ts: now, properties: tracked[0].properties}]
  }, now)
  assert.deepEqual(batch.events[0].properties, tracked[0].properties)
})

test('shareOrCopyInvite emits sd_gundam_invite_copied on copy and Web Share, handles abort honestly, and passes PostHog delivery', async () => {
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const copiedTexts = []
  const sharedPayloads = []
  let shareBehavior = 'ok'
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {writeText: async text => copiedTexts.push(text)},
      share: async payload => {
        if (shareBehavior === 'abort') throw new DOMException('Cancelled', 'AbortError')
        if (shareBehavior === 'fail') throw new Error('Share unsupported')
        sharedPayloads.push(payload)
      }
    }
  })

  const tracked = []
  const toasts = []
  const analytics = {track: (event, properties) => tracked.push({event, properties})}
  const en = a => a

  try {
    // 1-click Copy from HUD
    const copyRes = await shareOrCopyInvite({
      room: 'flight',
      followCode,
      source: 'hud',
      onToast: m => toasts.push(m),
      t: en,
      analytics,
      origin
    })
    assert.equal(copyRes.ok, true)
    assert.equal(copyRes.method, 'copy')
    assert.equal(copiedTexts[0], `${origin}/play?utm_source=room_invite#room=${followCode}`)
    assert.match(toasts[0], /Invite link copied/i)
    assert.deepEqual(tracked[0], {
      event: 'invite_copied',
      properties: {
        mode: 'flight',
        invite_kind: 'follow',
        source: 'hud',
        action: 'copy',
        private_room: false,
        utm_source: INVITE_UTM_SOURCE
      }
    })

    // Mobile Web Share success
    const shareRes = await shareOrCopyInvite({
      room: friendFlight,
      source: 'pause',
      useNativeShare: true,
      onToast: m => toasts.push(m),
      t: en,
      analytics,
      origin
    })
    assert.equal(shareRes.ok, true)
    assert.equal(shareRes.method, 'share')
    assert.equal(sharedPayloads[0].url, `${origin}/play?utm_source=room_invite#room=${friendFlight}`)
    assert.equal(tracked[1].properties.action, 'share')
    assert.equal(tracked[1].properties.private_room, true)

    // Web Share cancel does NOT emit fake invite_copied
    shareBehavior = 'abort'
    const cancelRes = await shareOrCopyInvite({
      room: friendFlight,
      source: 'hud',
      useNativeShare: true,
      onToast: m => toasts.push(m),
      t: en,
      analytics,
      origin
    })
    assert.equal(cancelRes.ok, false)
    assert.equal(cancelRes.aborted, true)
    assert.equal(tracked.length, 2)

    // Non-abort Web Share error falls back cleanly to clipboard copy
    shareBehavior = 'fail'
    const fallbackRes = await shareOrCopyInvite({
      room: friendFlight,
      source: 'roster',
      useNativeShare: true,
      onToast: m => toasts.push(m),
      t: en,
      analytics,
      origin
    })
    assert.equal(fallbackRes.ok, true)
    assert.equal(fallbackRes.method, 'copy')
    assert.equal(tracked[2].properties.action, 'copy')
    assert.equal(tracked[2].properties.source, 'roster')

    // Verify end-to-end PostHog worker serialization for both invite_copied & invite_landed
    const delivered = []
    const env = {
      POSTHOG_PROJECT_TOKEN: 'phc_testtoken12345',
      POSTHOG_HOST: 'https://us.i.posthog.com',
      ANALYTICS_ID_KEY: 'k'.repeat(40),
      ANALYTICS_ENVIRONMENT: 'production'
    }
    const req = new Request(origin + '/api/analytics', {
      method: 'POST',
      headers: {Origin: origin, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        visitId: '11111111-1111-4111-8111-111111111111',
        qa: false,
        events: [
          {id: '22222222-2222-4222-8222-222222222222', event: 'invite_copied', ts: Date.now(), properties: tracked[0].properties},
          {id: '33333333-3333-4333-8333-333333333333', event: 'invite_landed', ts: Date.now(), properties: {mode: 'flight', invite_kind: 'follow', source: 'room_invite', private_room: false, utm_source: 'room_invite'}}
        ]
      })
    })
    const res = await handleAnalyticsRequest(req, env, undefined, async (_u, init) => {
      delivered.push(JSON.parse(init.body))
      return new Response(null, {status: 200})
    })
    assert.equal(res.status, 204)
    assert.equal(delivered.length, 1)
    assert.deepEqual(delivered[0].batch.map(e => e.event), ['sd_gundam_invite_copied', 'sd_gundam_invite_landed'])
    assert.equal(delivered[0].batch[0].properties.utm_source, 'room_invite')
    assert.equal(delivered[0].batch[1].properties.utm_source, 'room_invite')
  } finally {
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav)
    else delete globalThis.navigator
  }
})
