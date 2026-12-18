import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRoom} from './net.mjs'
import {getInvitation} from './options.mjs'
import {isPublicRoom, isRegional, isRelay, isClash, validRoom, canJoin} from './network-admission.mjs'
import {roomShard, publicShards, inviteRegion, hintForKey, validShard} from './network-regions.mjs'
const REGIONS = ['apac', 'wnam', 'enam', 'weur']
const GROUPS = [[0, 1, 2, 3], [4, 5], [6], [7]]
const hex = n => n.toString(16).padStart(32, '0')
const city = (i, n = 1) => `city-r${i}-${hex(n)}`
const flags = r => [isPublicRoom(r), isRegional(r), isRelay(r), isClash(r), validRoom(r)]

test('createRoom clash regions, randomness, and fallback', () => {
  for (const [i, reg] of REGIONS.entries()) {
    const [a, b] = [createRoom('clash', reg), createRoom('clash', reg)]
    const re = new RegExp(`^city-r${i}-[0-9a-f]{32}$`)
    assert.match(a, re)
    assert.match(b, re)
    assert.notEqual(a, b)
    assert.equal(inviteRegion(a), reg)
    assert.equal(getInvitation('https://example.test/play#room='+a),a)
  }
  for (const bad of [undefined, null, '', 'eu', 'APAC', 1, {}]) assert.match(createRoom('clash', bad), /^city-r0-[0-9a-f]{32}$/)
})

test('admission booleans, malformed inputs, and no coercion', async () => {
  assert.deepEqual(flags('clash'), [true, false, false, true, true])
  assert.deepEqual(flags('relay'), [true, false, true, false, true])
  assert.equal(getInvitation('https://example.test/play#room=clash'),null)
  for (const [i, reg] of REGIONS.entries()) {
    const r = city(i, i + 1)
    assert.deepEqual(flags(r), [false, true, false, true, true])
    assert.equal(inviteRegion(r), reg)
  }
  const bad = [
    'Clash', 'CLASH', ' clash', 'clash ', city(4), city(-1), 'city-'+hex(1), 'CITY-r0-'+hex(1),
    'city-R0-'+hex(1), 'city-r0-'+'A'.repeat(32), 'city-r0-'+'a'.repeat(31), 'city-r0-'+'a'.repeat(33),
    'city-r0-'+'g'.repeat(32), city(0)+'-extra', 'x-'+city(0), city(0)+'/', null, undefined, 0, true,
    ['clash'], {toString: () => 'clash'}, {toString: () => city(0)}
  ]
  for (const x of bad) {
    assert.deepEqual(flags(x), [false, false, false, false, false])
    assert.equal(inviteRegion(x), '')
    await assert.rejects(roomShard(x))
  }
})

test('shards, hints, determinism, and cross-mode rejection', async () => {
  for (const [i, reg] of REGIONS.entries()) {
    const shards = publicShards('clash', reg)
    assert.deepEqual(shards, publicShards('relay', reg))
    assert.deepEqual([shards.length, shards[0], hintForKey(shards[0]), shards.every(validShard)], [4, `v2/relay/${i}`, reg, true])
    for (const n of Array(8).keys()) {
      const r = city(i, n)
      const s = await roomShard(r)
      const byte = createHash('sha256').update(r).digest()[0]
      assert.equal(s, 'v2/invite/' + GROUPS[i][byte % GROUPS[i].length])
      assert.deepEqual([hintForKey(s), validShard(s)], [reg, true])
    }
    assert.throws(() => publicShards(city(i), reg))
  }
  await assert.rejects(roomShard('clash'))
  assert.equal(inviteRegion('clash'), '')
  const badKeys = [
    'v2/clash/0', 'v2/city/0', 'v2/relay/4', 'v1/relay/0', 'V2/relay/0', 'v2/RELAY/0',
    'v2/relay/0/1', 'v2/invite/8', 'v2/invite/00', null, {toString: () => 'v2/relay/0'}
  ]
  for (const k of badKeys) {
    assert(!validShard(k))
    assert.throws(() => hintForKey(k))
  }
})

test('canJoin timing, high score, and occupancy limits', () => {
  const high = {remaining: 31, score: [99, 101]}
  const late = {remaining: 30, score: [0, 0]}
  assert.equal(canJoin('clash', high, 9), true)
  assert.equal(canJoin('clash', late, 1), false)
  assert.equal(canJoin('relay', high, 1), false)
  assert.equal(canJoin(city(3), {...late,remaining:0}, 9), true)
  for (const r of ['clash', city(0), city(3)]) {
    assert.deepEqual([canJoin(r, high, 10), canJoin(r, high, 12)], [false, false])
  }
  assert.equal(canJoin('bad', high, 0), false)
})
