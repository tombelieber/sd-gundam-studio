import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createReconnectController, isRecoverableDisconnect} from './network-reconnect.mjs'
import {connect} from './net.mjs'
import {parseJoin} from './network-fast.mjs'

test('isRecoverableDisconnect separates transient network/DO drops from fatal errors', () => {
  for (const r of [
    'Connection lost',
    'Connection timed out',
    'Unable to reach the arena',
    'Network too slow',
    'Input limit exceeded',
    'Server busy. Try again.',
    'Server temporarily unavailable. Try again.'
  ]) {
    assert.equal(isRecoverableDisconnect(r), true, r)
  }
  for (const r of [
    '',
    'Sign in again',
    'Room full',
    'All matches are busy',
    'World invite expired',
    'Match nearly over. Try again.',
    'Invalid pilot or outdated client',
    'Incompatible arena version',
    'Removed by GM',
    'Server maintenance'
  ]) {
    assert.equal(isRecoverableDisconnect(r), false, r)
  }
  assert.equal(isRecoverableDisconnect('Already playing'), false)
  assert.equal(isRecoverableDisconnect('Already playing', {reconnecting: true}), true)
})

test('createReconnectController recovers on DO restart, drops pinned slot after Room full, and waits for online', async () => {
  const states = []
  const attempts = []
  let online = false
  let waitCalls = 0
  const ctrl = createReconnectController({
    delaysMs: [5, 5, 5],
    jitterMs: 0,
    isOnline: () => online,
    waitOnline: async () => {
      waitCalls++
      online = true
      return true
    },
    onState: s => states.push(s),
    attemptConnect: async ({attempt, dropSlot}) => {
      attempts.push({attempt, dropSlot})
      if (attempt === 1) throw Error('Room full')
      if (attempt === 2) throw Error('Already playing')
      return true
    }
  })

  const ok = await ctrl.start('Connection lost')
  assert.equal(ok, true)
  assert.equal(waitCalls, 1)
  assert.deepEqual(attempts, [
    {attempt: 1, dropSlot: false},
    {attempt: 2, dropSlot: true},
    {attempt: 3, dropSlot: true}
  ])
  assert.equal(states.some(s => s.waitingOnline), true)
  assert.equal(states.at(-1).active, false)
  assert.equal(ctrl.active, false)
})

test('createReconnectController stops immediately on fatal errors and exhausts cleanly', async () => {
  const givenUp = []
  const fatal = createReconnectController({
    delaysMs: [1, 1, 1],
    jitterMs: 0,
    isOnline: () => true,
    onGiveUp: r => givenUp.push(r),
    attemptConnect: async () => { throw Error('Sign in again') }
  })
  assert.equal(await fatal.start('Connection lost'), false)
  assert.deepEqual(givenUp, ['Sign in again'])

  givenUp.length = 0
  let tries = 0
  const exhausted = createReconnectController({
    delaysMs: [1, 1],
    jitterMs: 0,
    isOnline: () => true,
    onGiveUp: r => givenUp.push(r),
    attemptConnect: async () => {
      tries++
      throw Error('Unable to reach the arena')
    }
  })
  assert.equal(await exhausted.start('Connection lost'), false)
  assert.equal(tries, 2)
  assert.deepEqual(givenUp, ['Unable to reach the arena'])
})

test('createReconnectController honors AbortSignal and cancel without calling onGiveUp', async () => {
  const abort = new AbortController()
  let gaveUp = false
  const ctrl = createReconnectController({
    delaysMs: [5000],
    jitterMs: 0,
    signal: abort.signal,
    onGiveUp: () => { gaveUp = true },
    attemptConnect: async () => true
  })
  const running = ctrl.start('Connection lost')
  assert.equal(ctrl.active, true)
  abort.abort()
  assert.equal(await running, false)
  assert.equal(gaveUp, false)
  assert.equal(ctrl.active, false)
})

test('net.mjs visibility resume after >6s background pause grants grace window instead of self-killing', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval'], now: 1000})
  let now = 1000
  let socket
  const sent = []
  const closedReasons = []
  const listeners = new Map()
  const originals = {
    WebSocket: globalThis.WebSocket,
    location: globalThis.location,
    document: globalThis.document
  }
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://sd-gundam-studio.tomtang3.ai')
  globalThis.document = {
    hidden: false,
    addEventListener(name, fn) { listeners.set(name, fn) },
    removeEventListener(name) { listeners.delete(name) }
  }
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) { sent.push(typeof data === 'string' ? JSON.parse(data) : data) }
    close() { this.readyState = 3 }
    receive(value) { this.onmessage({data: JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = 'd'.repeat(32)
  const pending = connect({
    room: 'pvp',
    binding,
    onFrame: () => {},
    onClose: r => closedReasons.push(r)
  })
  socket.onopen()
  socket.receive(['ready', 0, 'HKG', binding, {social: true, country: 'HK', hard: 100, soft: 64, roster: [[0, 'HK', 20, 0]]}])
  const api = await pending
  t.after(api.close)

  // Background for 9 seconds (longer than legacy 6s foreground watchdog!)
  globalThis.document.hidden = true
  now += 9000
  sent.length = 0

  // Return to foreground: must NOT immediately self-kill before queued frames arrive
  globalThis.document.hidden = false
  listeners.get('visibilitychange')?.()
  assert.deepEqual(closedReasons, [])
  assert.equal(socket.readyState, 1)
  // Sends a ping right away to probe liveness
  assert.equal(sent.some(m => Array.isArray(m) && m[0] === 'ping'), true)

  // Server replies with pong 1s later -> connection stays completely healthy
  now += 1000
  socket.receive(['pong', 10000])
  t.mock.timers.tick(5500)
  assert.deepEqual(closedReasons, [])
  assert.equal(socket.readyState, 1)
})

test('net.mjs skips ping/shield/chat/emote when connected to a legacy DO without social capability', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval'], now: 2000})
  let socket
  const sent = []
  const originals = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  globalThis.location = new URL('https://sd-gundam-studio.tomtang3.ai')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) { sent.push(typeof data === 'string' ? JSON.parse(data) : data) }
    close() { this.readyState = 3 }
    receive(value) { this.onmessage({data: JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = 'e'.repeat(32)
  const pending = connect({
    room: 'pvp',
    binding,
    onFrame: () => {}
  })
  socket.onopen()
  sent.length = 0
  // Legacy DO readyMeta has hard/soft/follow only (no social, country, or roster)
  socket.receive(['ready', 0, 'HKG', binding, {hard: 100, soft: 64, follow: null}])
  const api = await pending
  t.after(api.close)

  t.mock.timers.tick(2500)
  assert.equal(api.sendShield(3), false)
  assert.equal(api.sendChat('hi'), false)
  assert.equal(api.sendEmote('hello'), false)
  assert.deepEqual(sent, [])
})

test('parseJoin accepts exact reconnect=1 suffix and rejects malformed variants', () => {
  assert.deepEqual(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/clash?v=3&role=1&reconnect=1'), false),
    {role: 1, openWorld: false, region: '', slot: null, reconnect: true}
  )
  assert.deepEqual(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/pvp?v=3&role=0&ow=1&r=apac&s=2&reconnect=1'), true),
    {role: 0, openWorld: true, region: 'apac', slot: 2, reconnect: true}
  )
  assert.deepEqual(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/pvp?v=3&role=2&ow=1'), true),
    {role: 2, openWorld: true, region: '', slot: null, reconnect: false}
  )
  assert.equal(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/clash?v=3&role=0&reconnect=0'), false),
    false
  )
  assert.equal(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/pvp?v=3&role=0&ow=1&reconnect=1&r=apac'), true),
    false
  )
  assert.equal(
    parseJoin(new URL('https://sd-gundam-studio.tomtang3.ai/battle/clash?v=3&role=0&foo=1'), false),
    false
  )
})
