import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIC_FALLBACK_TIMEOUT_MS, connectHybridTransport } from './transport-quic.mjs'

class FakeWebSocket {
  static instances = []
  constructor(url) {
    this.url = url
    this.binaryType = 'blob'
    this.readyState = 1
    this.sent = []
    this.listeners = {}
    FakeWebSocket.instances.push(this)
    queueMicrotask(() => this._emit('open', {}))
  }
  addEventListener(name, fn) {
    ;(this.listeners[name] ??= []).push(fn)
  }
  _emit(name, ev) {
    for (const fn of this.listeners[name] ?? []) fn(ev)
  }
  send(data) {
    this.sent.push(new Uint8Array(data))
  }
  close() {
    this.readyState = 3
    this._emit('close', {})
  }
}

class FakeWebTransport {
  constructor(url, opts, behavior = {}) {
    this.url = url
    this.opts = opts
    this.sentDatagrams = []
    this.sentControl = []
    this.closed = false
    this.ready = behavior.hang
      ? new Promise(() => {})
      : behavior.reject
        ? Promise.reject(new Error('UDP unreachable'))
        : Promise.resolve()
    this.datagrams = {
      writable: {
        getWriter: () => ({
          write: async b => { this.sentDatagrams.push(new Uint8Array(b)) },
          releaseLock: () => {}
        })
      },
      readable: {
        getReader: () => {
          let sent = false
          let cancelResolve = null
          return {
            read: async () => {
              if (!sent) {
                sent = true
                return { done: false, value: new Uint8Array([0x53, 0x47, 0x46, 0x34]) }
              }
              await new Promise(res => { cancelResolve = res })
              return { done: true, value: undefined }
            },
            cancel: async () => { cancelResolve?.() }
          }
        }
      }
    }
  }
  async createBidirectionalStream() {
    return {
      writable: {
        getWriter: () => ({
          write: async b => { this.sentControl.push(new Uint8Array(b)) },
          releaseLock: () => {}
        })
      }
    }
  }
  close() {
    this.closed = true
  }
}

test('connectHybridTransport prefers WebTransport datagrams and sends ticket on reliable bi-stream', async () => {
  let lastWt = null
  const recv = []
  const ticket = new Uint8Array(48).fill(7)
  const conn = await connectHybridTransport({
    quicUrl: 'https://edge.example/wt',
    wsUrl: 'wss://edge.example/ws',
    ticket,
    WebTransportImpl: class extends FakeWebTransport {
      constructor(u, o) { super(u, o); lastWt = this }
    },
    WebSocketImpl: FakeWebSocket,
    onBinary: b => recv.push(b)
  })
  assert.equal(conn.mode, 'quic')
  assert.equal(conn.fallbackReason, null)
  assert.equal(lastWt.sentControl.length, 1)
  assert.equal(lastWt.sentControl[0].byteLength, 48)
  const cmd = new Uint8Array(16)
  cmd[0] = 0xb3
  assert.equal(conn.sendBinary(cmd), true)
  await new Promise(r => setTimeout(r, 10))
  assert.equal(lastWt.sentDatagrams.length, 1)
  assert.equal(recv.length, 1)
  assert.deepEqual([...recv[0]], [0x53, 0x47, 0x46, 0x34])
  conn.close()
  assert.equal(lastWt.closed, true)
})

test('connectHybridTransport falls back to binary WebSocket when UDP is blackholed (timeout)', async () => {
  assert.equal(QUIC_FALLBACK_TIMEOUT_MS, 1500)
  let hangingWt = null
  let fallbackReason = null
  const t0 = performance.now()
  const conn = await connectHybridTransport({
    quicUrl: 'https://blocked.example/wt',
    wsUrl: 'wss://blocked.example/ws',
    timeoutMs: 80,
    WebTransportImpl: class extends FakeWebTransport {
      constructor(u, o) { super(u, o, { hang: true }); hangingWt = this }
    },
    WebSocketImpl: FakeWebSocket,
    onFallback: r => { fallbackReason = r }
  })
  const elapsed = performance.now() - t0
  assert.equal(conn.mode, 'ws')
  assert.equal(fallbackReason, 'QUIC UDP timeout')
  assert.equal(hangingWt.closed, true)
  assert.ok(elapsed >= 70 && elapsed < 500, `expected prompt fallback, got ${elapsed.toFixed(1)}ms`)
  conn.close()
})

test('connectHybridTransport skips straight to WebSocket when WebTransport is unsupported', async () => {
  let fallbackReason = null
  const t0 = performance.now()
  const conn = await connectHybridTransport({
    quicUrl: 'https://iab.example/wt',
    wsUrl: 'wss://iab.example/ws',
    WebTransportImpl: undefined,
    WebSocketImpl: FakeWebSocket,
    onFallback: r => { fallbackReason = r }
  })
  const elapsed = performance.now() - t0
  assert.equal(conn.mode, 'ws')
  assert.equal(fallbackReason, 'webtransport-unsupported')
  assert.ok(elapsed < 50, `unsupported browser fallback must be immediate, got ${elapsed.toFixed(1)}ms`)
  conn.close()
})

test('connectHybridTransport supports WebKit/Safari datagrams.createWritable() when datagrams.writable is undefined', async () => {
  let lastWt = null
  let createWritableCalls = 0
  const recv = []
  const conn = await connectHybridTransport({
    quicUrl: 'https://edge.example/wt',
    wsUrl: 'wss://edge.example/ws',
    WebTransportImpl: class extends FakeWebTransport {
      constructor(u, o) {
        super(u, o)
        const origWritable = this.datagrams.writable
        this.datagrams = {
          readable: this.datagrams.readable,
          createWritable: () => {
            createWritableCalls++
            return origWritable
          }
        }
        lastWt = this
      }
    },
    WebSocketImpl: FakeWebSocket,
    onBinary: b => recv.push(b)
  })
  assert.equal(conn.mode, 'quic')
  assert.equal(conn.fallbackReason, null)
  assert.equal(createWritableCalls, 1)
  assert.equal(conn.sendAckedInput({ weapon: 2, buttons: 1 }, 64, 1), true)
  await new Promise(r => setTimeout(r, 10))
  assert.equal(lastWt.sentDatagrams.length, 1)
  assert.equal(lastWt.sentDatagrams[0].byteLength, 20)
  assert.equal(recv.length, 1)
  conn.close()
  assert.equal(lastWt.closed, true)
})
