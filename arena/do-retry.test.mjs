import assert from 'node:assert/strict'
import test from 'node:test'
import {followEntry, roomEntry} from './auth.mjs'
import {fetchActivePublicRooms} from './lobby-api.mjs'
import {replayRequest} from './replay-api.mjs'

const ORIGIN = 'https://sd-gundam-studio.tomtang3.ai'
const TOKEN = 'a'.repeat(64)
const GUEST_TOKEN = 'b'.repeat(64)
const PILOT = {id: 'P'.repeat(43), name: 'AcePilot', expiresAt: Date.now() + 60_000}

test('roomEntry retries transient DO Network connection lost errors for signed-in and guest pilots', async t => {
  const delays = []
  let attempts = 0
  const env = {
    PILOTS: {
      idFromName: k => k,
      get() {
        attempts++
        if (attempts <= 3) {
          return {
            admit: async () => { throw new Error('Network connection lost.') },
            admitGuest: async () => { throw new Error('Network connection lost.') }
          }
        }
        return {
          admit: async () => ({...PILOT, expiresAt: Date.now() + 60_000}),
          admitGuest: async () => ({...PILOT, name: 'Guest 1001', expiresAt: Date.now() + 60_000})
        }
      }
    }
  }

  const signedReq = new Request(ORIGIN + '/battle/pvp', {
    headers: {Origin: ORIGIN, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + TOKEN}
  })
  const entry = await roomEntry(signedReq, env, 'v3/pvp/0/0', {
    followRoom: 'pvp',
    allowGuest: true,
    sleep: async ms => { delays.push(ms) }
  })
  assert.ok(entry instanceof Request, 'expected admitted Request after transient DO retries')
  assert.equal(attempts, 4)
  assert.deepEqual(delays, [200, 600, 1200])

  // Guest retry recovery
  attempts = 0
  delays.length = 0
  const guestReq = new Request(ORIGIN + '/battle/pvp', {
    headers: {Origin: ORIGIN, Upgrade: 'websocket', Cookie: '__Host-Pilot-Guest=' + GUEST_TOKEN}
  })
  const guestEntry = await roomEntry(guestReq, env, 'v3/pvp/0/0', {
    followRoom: 'pvp',
    allowGuest: true,
    sleep: async ms => { delays.push(ms) }
  })
  assert.ok(guestEntry instanceof Request, 'expected guest Request after transient DO retries')
  assert.equal(attempts, 4)
  assert.deepEqual(delays, [200, 600, 1200])

  // Exhausted retries log room_entry_failed and return 503
  const logged = []
  const origErr = console.error
  console.error = (...args) => logged.push(args[0])
  t.after(() => { console.error = origErr })
  let failAttempts = 0
  const downEnv = {
    PILOTS: {
      idFromName: k => k,
      get() {
        failAttempts++
        return {admit: async () => { throw new Error('Network connection lost.') }}
      }
    }
  }
  const failRes = await roomEntry(signedReq, downEnv, 'v3/pvp/0/0', {
    followRoom: 'pvp',
    sleep: async () => {}
  })
  assert.equal(failRes.status, 503)
  assert.equal(failAttempts, 4)
  assert.ok(logged.some(e => e?.event === 'room_entry_failed' && /Network connection lost/.test(e.message)))
})

test('followEntry retries transient DO errors with backoff before admitting', async () => {
  const delays = []
  let attempts = 0
  const env = {
    PILOTS: {
      idFromName: k => k,
      get() {
        attempts++
        if (attempts <= 2) return {admitFollow: async () => { throw new Error('Network connection lost.') }}
        return {
          admitFollow: async () => ({
            ...PILOT,
            room: 'pvp',
            shard: 'v3/pvp/0/0',
            expiresAt: Date.now() + 60_000
          })
        }
      }
    }
  }
  const code = 'fw-p-' + 'c'.repeat(32)
  const req = new Request(ORIGIN + '/battle/' + code, {
    headers: {Origin: ORIGIN, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + TOKEN}
  })
  const resolved = await followEntry(req, env, code, {sleep: async ms => { delays.push(ms) }})
  assert.equal(resolved.room, 'pvp')
  assert.equal(resolved.shard, 'v3/pvp/0/0')
  assert.ok(resolved.entry instanceof Request)
  assert.equal(attempts, 3)
  assert.deepEqual(delays, [200, 600])
})

test('replayRequest and fetchActivePublicRooms recover from transient DO resets and fail closed cleanly', async t => {
  const delays = []
  let replayAttempts = 0
  const flakyEnv = {
    PILOTS: {
      idFromName: k => k,
      get() {
        replayAttempts++
        if (replayAttempts <= 2) {
          return {
            getReplay: async () => { throw new Error('Durable Object reset') },
            listPublicRooms: async () => { throw new Error('Network connection lost.') }
          }
        }
        return {
          getReplay: async () => ({code: 'HK7F2Q', isPublic: true, mode: 'pvp'}),
          listPublicRooms: async () => ({rooms: [], maintenance: {enabled: false, message: ''}})
        }
      }
    }
  }
  const okRes = await replayRequest(new Request(ORIGIN + '/api/replays/HK7F2Q', {
    headers: {'CF-Connecting-IP': '198.51.100.201'}
  }), flakyEnv, {sleep: async ms => { delays.push(ms) }})
  assert.equal(okRes.status, 200)
  assert.equal(replayAttempts, 3)
  assert.deepEqual(delays, [200, 600])

  // Lobby retries twice with [150, 400]
  replayAttempts = 0
  delays.length = 0
  const lobby = await fetchActivePublicRooms(flakyEnv, ORIGIN, {sleep: async ms => { delays.push(ms) }})
  assert.deepEqual(lobby.rooms, [])
  assert.equal(replayAttempts, 3)
  assert.deepEqual(delays, [150, 400])

  // Exhausted replay DO errors return structured 503 instead of throwing uncaught exception
  const logged = []
  const origErr = console.error
  console.error = (...args) => logged.push(args[0])
  t.after(() => { console.error = origErr })
  const downEnv = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({getReplay: async () => { throw new Error('Network connection lost.') }})
    }
  }
  const errRes = await replayRequest(new Request(ORIGIN + '/api/replays/HK7F2Q', {
    headers: {'CF-Connecting-IP': '198.51.100.202'}
  }), downEnv, {sleep: async () => {}})
  assert.equal(errRes.status, 503)
  assert.ok(logged.some(e => e?.event === 'replay_request_failed' && /Network connection lost/.test(e.message)))
})
