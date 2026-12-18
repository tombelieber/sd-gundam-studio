import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {roomEntry} from './auth.mjs'
import {roomShard} from './network-regions.mjs'

const hook = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}' }
    }
    return next(specifier, ctx)
  }
})
let worker
try { worker = await import('./worker.mjs') } finally { hook.deregister() }
const { default: router, BattleRoom } = worker
const ORIGIN = 'http://localhost:2444'
const COOKIE = 'Pilot-local=' + 'a'.repeat(64)
const HEX32 = '0123456789abcdef0123456789abcdef'
const ROOMS = ['clash', ...[0, 1, 2, 3].map(i => `city-r${i}-${HEX32}`)]
const OK_Q = '?v=3&role=0'
const makeReq = (room, query = OK_Q, { method = 'GET', upgrade = 'websocket', origin = ORIGIN, ...rest } = {}) => {
  const headers = { ...rest }
  if (origin !== null) headers.Origin = origin
  if (upgrade !== null) headers.Upgrade = upgrade
  return new Request(`${ORIGIN}/battle/${room}${query}`, { method, headers })
}
const makeEnv = ({ approved = true, roomStatus = 204 } = {}) => {
  const state = { approved, roomStatus, admits: 0, roomReqs: [] }
  const env = {
    PILOTS: { idFromName: k => k, get: () => ({ admit: async () => {
      state.admits++
      return state.approved ? { id: 'A'.repeat(43), name: 'Pilot', expiresAt: Date.now() + 60000 } : null
    } }) },
    ROOMS: { idFromName: k => k, get: () => ({ fetch: async request => {
      state.roomReqs.push(request)
      if (state.roomStatus === 409) state.approved = false
      return new Response(null, { status: state.roomStatus })
    } }) }
  }
  return { env, state }
}

test('rejects invalid method and missing Upgrade before contacting a room', async () => {
  const { env, state } = makeEnv()
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { method: 'POST', Cookie: COOKIE }), env)).status, 426)
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { upgrade: null, Cookie: COOKIE }), env)).status, 426)
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { upgrade: 'h2c', Cookie: COOKIE }), env)).status, 426)
  assert.equal(state.roomReqs.length, 0)
})

test('rejects cross-origin and missing Origin with 403', async () => {
  const { env, state } = makeEnv()
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { origin: 'https://evil.example', Cookie: COOKIE }), env)).status, 403)
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { origin: null, Cookie: COOKIE }), env)).status, 403)
  assert.deepEqual([state.admits, state.roomReqs.length], [0, 0])
})

test('rejects unauth, spoofed X-Pilot-Entry, revoked, duplicate cookie and unauth bad query with 401', async () => {
  const spoof = JSON.stringify({ id: 'A'.repeat(43), name: 'Pilot', expiresAt: Date.now() + 60000 })
  const { env, state } = makeEnv({ approved: true })
  for (const room of ROOMS) {
    assert.equal((await router.fetch(makeReq(room, OK_Q, { 'X-Pilot-Entry': spoof }), env)).status, 401)
    assert.equal((await router.fetch(makeReq(room, OK_Q, { Cookie: COOKIE+'; '+COOKIE }), env)).status, 401)
    for (const q of [OK_Q, '', '?', '?v=2&role=0', '?role=0&v=3']) {
      assert.equal((await router.fetch(makeReq(room, q), env)).status, 401)
    }
  }
  assert.equal(state.admits, 0)
  state.approved = false
  for (const room of ROOMS) for (const q of [OK_Q, '?bad=1']) {
    assert.equal((await router.fetch(makeReq(room, q, { Cookie: COOKIE }), env)).status, 401)
  }
  assert.equal(state.roomReqs.length, 0)
})

test('rejects malformed queries when authorized with 400 and zero room calls', async () => {
  const { env, state } = makeEnv({ approved: true })
  const bad = ['', '?', '?v=2&role=0', '?v=4&role=0', '?v=3&role=3', '?v=3&role=-1', '?role=0&v=3',
    '?v=%33&role=0', '?v=3&v=3&role=0', '?v=3&role=0&role=1', '?v=3&role=0&extra=1']
  for (const room of ROOMS) for (const q of bad) {
    assert.equal((await router.fetch(makeReq(room, q, { Cookie: COOKIE }), env)).status, 400)
  }
  assert.equal(state.roomReqs.length, 0)
})

test('forwards every authenticated V3 role without passing the browser cookie', async () => {
  const { env, state } = makeEnv({ approved: true })
  for (const room of ROOMS) {
    for (const role of [0, 1, 2]) {
      const res = await router.fetch(makeReq(room, `?v=3&role=${role}`, { Cookie: COOKIE }), env)
      assert.equal(res.status, 204)
      assert.equal(state.roomReqs.at(-1).headers.get('cookie'), null)
    }
  }
  assert.equal(state.roomReqs.length, ROOMS.length * 3)
})

test('room independently checks authorization and V3 role before reserving a match', async () => {
  const { env } = makeEnv({ approved: true })
  const room = new BattleRoom({}, env)
  for (const id of ROOMS) {
    assert.equal((await room.fetch(makeReq(id, OK_Q, { Cookie: COOKIE }))).status, 401)
    const key = id === 'clash' ? 'v2/relay/0' : await roomShard(id)
    for (const q of ['', '?v=2&role=0']) {
      const approved = await roomEntry(makeReq(id, q, {Cookie: COOKIE}), env, key)
      assert.equal((await room.fetch(approved)).status, 400)
    }
  }
  assert.equal(room.matches.size, 0)
})

test('re-admits fresh on every 409 retry and stops on revoke', async () => {
  const { env, state } = makeEnv({ approved: true, roomStatus: 409 })
  assert.equal((await router.fetch(makeReq('clash', OK_Q, { Cookie: COOKIE }), env)).status, 401)
  assert.deepEqual([state.admits, state.roomReqs.length], [2, 1])
})
