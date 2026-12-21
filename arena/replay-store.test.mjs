import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createReplayStore} from './replay-store.mjs'

function makeStorage() {
  const db = new DatabaseSync(':memory:')
  return {
    sql: {
      exec(sql, ...params) {
        const hasParams = params.length > 0
        if (!hasParams) {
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

test('replay store separates public listings from private rooms and masks roomRaw', () => {
  const now = 1_700_000_000_000
  const store = createReplayStore(makeStorage())
  store.put({
    code: 'PVPPUB',
    r2Key: 'replays/PVPPUB.sgrep.gz',
    mode: 'pvp',
    roomLabel: 'Victoria Harbour PvP',
    roomRaw: 'pvp',
    isPublic: true,
    region: 'apac',
    createdAt: now - 180_000,
    endedAt: now - 5_000,
    durationSec: 175,
    frameCount: 3500,
    byteSize: 800_000,
    peakHumans: 14,
    totalKills: 22,
    damageChunks: 18,
    pilots: [{name: 'KiraHK', kills: 7, deaths: 1, damage: 1800, role: 0}],
    highlights: [{t: 42.5, type: 'kill', pilot: 'KiraHK', target: 'Shin'}]
  }, now)
  store.put({
    code: 'PRV222',
    r2Key: 'replays/PRV222.sgrep.gz',
    mode: 'pvp',
    roomLabel: 'Private Room',
    roomRaw: 'ffa-r0-deadbeef0123456789abcdef01234567',
    isPublic: false,
    region: 'apac',
    createdAt: now - 120_000,
    endedAt: now - 1_000,
    durationSec: 119,
    frameCount: 2380,
    byteSize: 400_000,
    peakHumans: 4,
    totalKills: 6,
    damageChunks: 5
  }, now)

  const pub = store.listPublic({now})
  assert.equal(pub.length, 1)
  assert.equal(pub[0].code, 'PVPPUB')
  assert.equal(pub[0].roomRaw, undefined)
  assert.equal(pub[0].r2Key, undefined)

  // Private room is blocked on public lookups; only GM sees it
  const direct = store.get('PRV222', {now})
  assert.equal(direct, null)
  const gmDirect = store.get('PRV222', {includeGm: true, now})
  assert.ok(gmDirect)
  assert.equal(gmDirect.roomLabel, 'Private Room')

  // GM sees both plus roomRaw & r2Key
  const gm = store.listGm({now})
  assert.equal(gm.length, 2)
  assert.ok(gm.some(r => r.code === 'PRV222' && r.roomRaw.includes('deadbeef')))
})

test('pinned replays survive expiration pruning and unpinned expired replays are removed', () => {
  const now = 1_700_000_000_000
  const store = createReplayStore(makeStorage())
  store.put({code: 'EXP222', r2Key: 'replays/EXP222.sgrep.gz', mode: 'clash', roomLabel: '5v5 City Clash', isPublic: true, endedAt: now, expiresAt: now - 10}, now)
  store.put({code: 'PNN222', r2Key: 'replays/PNN222.sgrep.gz', mode: 'pvp', roomLabel: 'Victoria Harbour PvP', isPublic: true, endedAt: now, expiresAt: now - 10}, now)
  const pinned = store.setPinned('PNN222', true, 'pinned/PNN222.sgrep.gz', now)
  assert.equal(pinned.ok, true)
  assert.equal(pinned.replay.pinned, true)
  assert.equal(pinned.replay.r2Key, 'pinned/PNN222.sgrep.gz')

  const pruned = store.pruneExpired(now)
  assert.deepEqual(pruned.deletedKeys, ['replays/EXP222.sgrep.gz'])
  assert.equal(store.get('EXP222', {includeGm: true, now}), null)
  assert.ok(store.get('PNN222', {now}))
})
