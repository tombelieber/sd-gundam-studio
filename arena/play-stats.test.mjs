import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createPlayStatsStore } from './play-stats-store.mjs'
import { handleAnalyticsRequest } from './analytics-server.mjs'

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

function makeStorage(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const executed = []
  const plans = new Map()
  return {
    db,
    executed,
    plans,
    storage: {
      kv: { get: () => undefined, put: () => {} },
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

test('play-stats store tracks signed-in, guest, and anonymous solo players with zero full-table scans', t => {
  const backing = makeStorage(t)
  const store = createPlayStatsStore(backing.storage)
  const t0 = 1_760_000_000_000

  // 1. Anonymous solo player (never signed up, never joined online)
  const r1 = store.recordBatch('actor-anon-0001', 'anonymous', [
    { event: 'session_started', properties: { device: 'mobile' } },
    { event: 'solo_started', properties: { source: 'hangar_solo', device: 'mobile' } },
    { event: 'session_summary', properties: { mode: 'flight', device: 'mobile', play_sec: 180, actions: 42, guest: false } }
  ], t0)
  assert.equal(r1.accepted, true)
  assert.equal(r1.tier, 'anonymous')

  // 2. Same visitor starts anonymous then joins online as guest -> deduped to 1 guest player
  store.recordBatch('actor-guest-0002', 'anonymous', [
    { event: 'session_started', properties: { device: 'desktop' } }
  ], t0 + 10_000)
  store.recordBatch('actor-guest-0002', 'guest', [
    { event: 'room_joined', properties: { mode: 'pvp', device: 'desktop', guest: true } },
    { event: 'session_summary', properties: { mode: 'pvp', device: 'desktop', play_sec: 300, actions: 95, guest: true } }
  ], t0 + 20_000)

  // 3. Signed-in player
  store.recordBatch('actor-signed-0003', 'signed_in', [
    { event: 'session_started', properties: { device: 'desktop' } },
    { event: 'room_joined', properties: { mode: 'pvp', device: 'desktop', guest: false } },
    { event: 'session_summary', properties: { mode: 'pvp', device: 'desktop', play_sec: 420, actions: 120, guest: false } }
  ], t0 + 30_000)

  const sum = store.summary('24h', t0 + 60_000)
  assert.equal(sum.totalPlayers, 3)
  assert.equal(sum.signedInPlayers, 1)
  assert.equal(sum.guestPlayers, 1)
  assert.equal(sum.anonymousPlayers, 1)
  assert.equal(sum.nonSignedUpPlayers, 2)
  assert.equal(sum.nonSignedUpPct, 66.7)
  assert.equal(sum.sessionsStarted, 3)
  assert.equal(sum.soloStarts, 1)
  assert.equal(sum.roomJoins, 2)
  assert.equal(sum.completedSessions, 3)
  assert.equal(sum.totalPlaySec, 900)
  assert.equal(sum.avgSessionSec, 300)
  assert.equal(sum.totalActions, 257)
  assert.equal(sum.allTime.nonSignedUpSessions, 2)
  assert.equal(sum.allTime.signedInSessions, 1)

  const pvpMode = sum.byMode.find(m => m.mode === 'pvp')
  assert.ok(pvpMode)
  assert.equal(pvpMode.players, 2)
  assert.equal(pvpMode.nonSignedUpPlayers, 1)
  assert.equal(pvpMode.playSec, 720)

  const mobileDev = sum.byDevice.find(d => d.device === 'mobile')
  assert.ok(mobileDev)
  assert.equal(mobileDev.players, 1)
  assert.equal(mobileDev.nonSignedUpPlayers, 1)

  // Verify ZERO full-table scans on all hotpaths
  for (const [sql, details] of backing.plans) {
    for (const line of details) {
      if (/\bSCAN\b/.test(line) && !/\bCONSTANT ROW\b/.test(line)) {
        assert.fail(`Full table/index SCAN detected:\nSQL: ${sql}\nPLAN: ${JSON.stringify(details)}`)
      }
    }
  }
})

test('handleAnalyticsRequest records all-user play stats into telemetry DO even without PostHog token', async t => {
  const backing = makeStorage(t)
  const doInstance = new PilotAccounts({ storage: backing.storage }, {})
  const env = {
    PILOTS: {
      idFromName: name => name,
      get: () => doInstance
    }
  }
  const now = Date.now()
  const req = new Request('https://sd-gundam-studio.tomtang3.ai/api/analytics', {
    method: 'POST',
    headers: {
      Origin: 'https://sd-gundam-studio.tomtang3.ai',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      visitId: '11111111-1111-4111-8111-111111111111',
      qa: false,
      events: [
        { id: '22222222-2222-4222-8222-222222222222', event: 'session_started', ts: now, properties: { device: 'mobile' } },
        { id: '33333333-3333-4333-8333-333333333333', event: 'solo_started', ts: now, properties: { source: 'hangar_solo', device: 'mobile' } }
      ]
    })
  })

  const res = await handleAnalyticsRequest(req, env, null)
  assert.equal(res.status, 204)

  const summary = doInstance.queryPlayStats('24h')
  assert.equal(summary.totalPlayers, 1)
  assert.equal(summary.anonymousPlayers, 1)
  assert.equal(summary.nonSignedUpPlayers, 1)
  assert.equal(summary.soloStarts, 1)

  // Verify telemetry DO did NOT initialize auth tables
  const tables = backing.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
  assert.ok(!tables.includes('credentials'))
})

test('play_actors evicts oldest rows when exceeding maxActorRows cap', t => {
  const backing = makeStorage(t)
  const store = createPlayStatsStore(backing.storage, { maxActorRows: 4 })
  const base = 1_700_000_000_000
  for (let i = 0; i < 8; i++) {
    const res = store.recordBatch(
      String(i).padStart(16, '0'),
      'anonymous',
      [{ event: 'session_started', properties: { device: 'desktop' } }],
      base + i * 1000
    )
    assert.equal(res.accepted, true)
  }
  const count = backing.db.prepare('SELECT COUNT(*) AS n FROM play_actors').get().n
  assert.ok(count <= 4, `expected <= 4 play_actors rows after eviction, got ${count}`)
  const remaining = backing.db.prepare('SELECT actor_hash FROM play_actors ORDER BY last_seen ASC').all().map(r => r.actor_hash)
  assert.ok(remaining.includes(String(7).padStart(16, '0')))
})

test('play-stats ignores replay summaries and avoids session double-counting in byDevice/series', t => {
  const backing = makeStorage(t)
  const store = createPlayStatsStore(backing.storage)
  const t0 = 1_760_000_000_000
  store.recordBatch('actor-no-double-01', 'anonymous', [
    { event: 'session_started', properties: { device: 'mobile' } },
    { event: 'solo_started', properties: { source: 'hangar_solo', device: 'mobile' } },
    { event: 'session_summary', properties: { mode: 'flight', device: 'mobile', play_sec: 120, actions: 10 } },
    { event: 'session_summary', properties: { mode: 'replay', device: 'mobile', play_sec: 0, actions: 0 } }
  ], t0)
  const sum = store.summary('24h', t0 + 5_000)
  assert.equal(sum.sessionsStarted, 1)
  assert.equal(sum.completedSessions, 1)
  assert.equal(sum.avgSessionSec, 120)
  assert.equal(sum.byDevice[0].sessions, 1)
  assert.equal(sum.series[0].sessions, 1)
  assert.equal(sum.byMode.find(m => m.mode === 'flight').sessions, 1)
})
