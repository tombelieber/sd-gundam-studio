import {createHash} from 'node:crypto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRoom} from './net.mjs'
import {roomStub} from './network-route.mjs'
import {getInvitation} from './options.mjs'
import {isRegional, isRelay, validRoom} from './network-admission.mjs'
import {
  coloToCountry, hintForKey, normalizeCountry, preferredRegion, publicShards,
  resolveCountry, roomShard, validShard
} from './network-regions.mjs'

const areas = ['apac', 'wnam', 'enam', 'weur']
const key = 'a'.repeat(32)

test('queue origin uses trusted ingress before coarse fallback and never accepts arbitrary regions', () => {
  for (const [colo, region] of [['LAX','wnam'],['SEA','wnam'],['HKG','apac'],['IAD','enam'],['CDG','weur']]) {
    assert.equal(preferredRegion({colo, continent:'SA'}), region)
  }
  assert.equal(preferredRegion(), 'apac')
  assert.equal(preferredRegion({region:'enam'}), 'apac')
  assert.equal(preferredRegion({continent:'NA',longitude:'-123.7'}), 'wnam')
  assert.equal(preferredRegion({continent:'EU'}), 'weur')
  assert.throws(() => publicShards('quick','unchecked'))
  assert.throws(() => publicShards('not-public','apac'))
})

test('quick queue tries local shards before spillover and preserves bounded unique populations', () => {
  for (const area of areas) for (const mode of ['quick','relay']) {
    const shards = publicShards(mode,area)
    assert.equal(shards.length, mode === 'quick' ? 8 : 4)
    assert.equal(new Set(shards).size, shards.length)
    assert.equal(hintForKey(shards[0]), area)
    assert(shards.every(validShard))
    assert(shards.every(s => s.startsWith(mode === 'quick' ? 'v2/public/' : 'v2/relay/')))
    const home = shards.filter(s => hintForKey(s) === area)
    assert.deepEqual(shards.slice(0,home.length), home)
  }
})

test('shared links route identically for guests anywhere, even when a guest opens first', async () => {
  for (const [i,area] of areas.entries()) for (const sky of [false,true]) {
    const room = createRoom(sky,area)
    assert.match(room, new RegExp('^'+(sky?'air-':'')+'r'+i+'-[0-9a-f]{32}$'))
    const link = new URL('https://example.test/play/#room='+room)
    assert.equal(link.search,'')
    assert.equal(getInvitation(link.href), room)
    assert.equal(isRelay(room), sky)
    assert(isRegional(room))
    const shard = await roomShard(room)
    assert.match(shard, /^v2\/invite\/[0-7]$/)
    assert.equal(hintForKey(shard), area)
    for (const other of areas) assert.equal(await roomShard(room,other), shard)
  }
})

test('unmarked links preserve original SHA256 over exact bytes and legacy APAC routing', async () => {
  for (const room of [createRoom(),createRoom(true),createRoom(false,'bad'),'A12C34EF56GH','r0'+key]) {
    assert(!isRegional(room))
    const shard=await roomShard(room)
    assert.equal(shard,'invite/'+(createHash('sha256').update(room).digest()[0]%8))
    assert.equal(hintForKey(shard),'apac')
  }
  for (const value of ['air-r4-'+key,'r0-'+key.slice(1),'r9-'+key,'r0-'+key.toUpperCase(),'r0-'+key+'/',null]) {
    assert(!validRoom(value))
    await assert.rejects(() => roomShard(value))
  }
  for (const value of ['v2/relay/4','v2/public/8','v2/invite/../0','invite/8','public/10','v3/relay/0',null]) {
    assert(!validShard(value))
    assert.throws(() => hintForKey(value))
  }
})

test('roomStub omits locationHint only for trusted HKG ingress on v2/ apac keys', () => {
  const env = {
    ROOMS: {
      idFromName: (name) => `id:${name}`,
      get: (...args) => args,
    },
  }
  assert.equal(hintForKey('v2/invite/0'), 'apac')
  assert.equal(hintForKey('invite/0'), 'apac')
  assert.equal(hintForKey('v2/invite/4'), 'wnam')
  assert.deepEqual(roomStub({ cf: { colo: 'HKG' } }, env, 'v2/invite/0'), ['id:v2/invite/0'])
  assert.deepEqual(roomStub({ cf: { colo: 'HKG' } }, env, 'invite/0'), ['id:invite/0', { locationHint: 'apac' }])
  assert.deepEqual(roomStub({ cf: { colo: 'HKG' } }, env, 'v2/invite/4'), ['id:v2/invite/4', { locationHint: 'wnam' }])
  assert.deepEqual(roomStub({ cf: { colo: 'SIN' } }, env, 'v2/invite/0'), ['id:v2/invite/0', { locationHint: 'apac' }])
  const spoofHeaders = new Headers({ 'cf-colo': 'HKG', 'x-colo': 'HKG', 'cf-ray': '1-HKG', 'x-room-key': 'v2/invite/0' })
  assert.deepEqual(roomStub({ cf: { colo: 'SJC' }, headers: spoofHeaders }, env, 'v2/invite/0'), ['id:v2/invite/0', { locationHint: 'apac' }])
  assert.deepEqual(roomStub({ headers: spoofHeaders }, env, 'v2/invite/0'), ['id:v2/invite/0', { locationHint: 'apac' }])
  assert.deepEqual(roomStub({ cf: { colo: 'HKG' }, headers: spoofHeaders }, env, 'invite/0'), ['id:invite/0', { locationHint: 'apac' }])
  for (const badReq of [null, undefined, {}, { cf: null }, { cf: {} }, { cf: { colo: 'hkg' } }, { cf: { colo: 42 } }]) {
    assert.deepEqual(roomStub(badReq, env, 'v2/invite/0'), ['id:v2/invite/0', { locationHint: 'apac' }])
  }
})

test('country resolution prefers cf.country, falls back to colo mapping, and defaults to HK locally', () => {
  assert.equal(normalizeCountry('jp'), 'JP')
  assert.equal(normalizeCountry(' us '), 'US')
  assert.equal(normalizeCountry('XX'), '')
  assert.equal(normalizeCountry('T1'), '')
  assert.equal(normalizeCountry('USA'), '')
  assert.equal(normalizeCountry(null), '')

  assert.equal(coloToCountry('HKG'), 'HK')
  assert.equal(coloToCountry('nrt'), 'JP')
  assert.equal(coloToCountry('TPE'), 'TW')
  assert.equal(coloToCountry('SIN'), 'SG')
  assert.equal(coloToCountry('LAX'), 'US')
  assert.equal(coloToCountry('LHR'), 'GB')
  assert.equal(coloToCountry('ZZZ'), '')

  assert.equal(resolveCountry({ country: 'tw', colo: 'HKG' }, 'NRT'), 'TW')
  assert.equal(resolveCountry({ country: 'XX', colo: 'NRT' }, 'HKG'), 'JP')
  assert.equal(resolveCountry({ colo: 'SJC' }), 'US')
  assert.equal(resolveCountry(null, 'TPE'), 'TW')
  assert.equal(resolveCountry(null, null), 'HK')
})
