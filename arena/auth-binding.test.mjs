import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hash} from './auth-digest.mjs'
import {sessionTag,validTag,sameLogin} from './auth-binding.mjs'
import {connect} from './net.mjs'

const CRED_A = 'pilot-alpha:synthetic-token-001'
const CRED_B = 'pilot-beta:synthetic-token-002'

function mockBrowser(t) {
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const prevWS = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  const sockets = []
  t.after(() => {
    prevLoc ? Object.defineProperty(globalThis, 'location', prevLoc) : delete globalThis.location
    prevWS ? Object.defineProperty(globalThis, 'WebSocket', prevWS) : delete globalThis.WebSocket
  })
  globalThis.location = { href: 'https://example.org/' }
  globalThis.WebSocket = class {
    static OPEN = 1
    static CLOSED = 3
    constructor(url) {
      this.url = String(url)
      this.sent = []
      this.closed = 0
      this.readyState = 1
      sockets.push(this)
    }
    send(data) { this.sent.push(String(data)); }
    close(...args) {
      const first = this.closed === 0
      this.closed++
      this.readyState = 3
      if (first) this.onclose?.({ code: args[0] ?? 1000 })
    }
  }
  return sockets
}

test('sessionTag is stable, distinct per login, domain-separated from digest, and rejects malformed', async () => {
  const [digestA, digestB] = await Promise.all([hash(CRED_A), hash(CRED_B)])
  const [tagA1, tagA2, tagB] = await Promise.all([
    sessionTag(digestA),
    sessionTag(digestA),
    sessionTag(digestB),
  ])

  assert.match(tagA1, /^[0-9a-f]{32}$/)
  assert.equal(tagA1, tagA2)
  assert.notEqual(tagA1, tagB)
  assert.notEqual(tagA1, digestA)
  assert.ok(!digestA.includes(tagA1))

  assert.equal(validTag(tagA1), true)
  assert.equal(sameLogin(tagA1, tagA2), true)
  assert.equal(sameLogin(tagA1, tagB), false)

  for (const bad of ['', null, undefined, 123, 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32), 'g'.repeat(32), digestA]) {
    assert.equal(validTag(bad), false)
    assert.equal(sameLogin(tagA1, bad), false)
    assert.equal(sameLogin(bad, tagA1), bad === undefined)
  }
})

test('connect rejects missing, invalid, and changed binding tags without render, leak, or reconnect', async (t) => {
  const [tag, otherTag] = await Promise.all([
    hash(CRED_A).then(sessionTag),
    hash(CRED_B).then(sessionTag),
  ])

  const cases = [
    ['missing', ['ready', 2, 'LAX']],
    ['invalid', ['ready', 2, 'LAX', 'NOT-VALID-HEX']],
    ['changed', ['ready', 2, 'LAX', otherTag]],
  ]

  for (const [label, readyMsg] of cases) {
    await t.test(label, async (st) => {
      const sockets = mockBrowser(st)
      const wait = connect({ room: 'quick', role: 1, binding: tag, onFrame: () => assert.fail() })
      assert.equal(sockets.length, 1)
      const [socket] = sockets

      socket.onopen()
      socket.onmessage({ data: JSON.stringify(readyMsg) })

      await assert.rejects(wait, /Sign in again/)
      await Promise.resolve()

      assert.ok(socket.closed > 0)
      assert.equal(sockets.length, 1)
      assert.ok(!socket.url.includes(tag))
      assert.ok(socket.sent.every((pkt) => !pkt.includes(tag)))
    })
  }
})

test('connect resolves {id, close} on valid tag before any frame, leaks no tag, then closes cleanly', async (t) => {
  const tag = await sessionTag(await hash(CRED_A))
  const sockets = mockBrowser(t)

  const wait = connect({ room: 'quick', role: 1, binding: tag, onFrame: () => assert.fail() })
  assert.equal(sockets.length, 1)
  const [socket] = sockets

  socket.onopen()
  socket.onmessage({ data: JSON.stringify(['ready', 2, 'LAX', tag]) })

  const conn = await wait
  assert.equal(conn.id, 2)
  assert.equal(typeof conn.close, 'function')
  assert.ok(!socket.url.includes(tag))
  assert.ok(socket.sent.every((pkt) => !pkt.includes(tag)))

  conn.close()
  assert.ok(socket.closed > 0)
  assert.equal(sockets.length, 1)
})

test('older client without expected tag accepts a legacy ready message', async (t) => {
  const sockets = mockBrowser(t)

  const wait = connect({ room: 'quick', role: 1, onFrame: () => assert.fail() })
  assert.equal(sockets.length, 1)
  const [socket] = sockets

  socket.onopen()
  socket.onmessage({ data: JSON.stringify(['ready', 2]) })

  const conn = await wait
  assert.equal(conn.id, 2)
  conn.close()
  assert.ok(socket.closed > 0)
  assert.equal(sockets.length, 1)
})
