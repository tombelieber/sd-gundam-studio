import test from 'node:test'
import assert from 'node:assert/strict'
import { smoother } from './network-smoothing.mjs'
import { createReplayRecorder } from './replay-recorder.mjs'
import { connectHybridTransport } from './transport-quic.mjs'

function makeFrame(time, x, y, z, vx = 0, ack = 1, extra = {}) {
  return {
    time,
    flight: true,
    shared: true,
    hz: 60,
    rtt: 60,
    ack,
    winner: null,
    damageChunks: [],
    events: [],
    players: [
      {
        id: 0,
        bot: false,
        name: 'Pilot',
        role: 0,
        team: 0,
        deaths: 0,
        hp: 450,
        boost: 100,
        guard: 0,
        x, y, z,
        vx, vy: 0, vz: 0,
        yaw: 0, pitch: 0,
        dashing: false
      }
    ],
    ...extra
  }
}

test('network-smoothing absorbs >4u HoL divergence smoothly without hard 1-frame rubber-band teleport', () => {
  const sm = smoother()
  const input = { mx: 0, mz: 1, yaw: 0, pitch: 0, jump: false, boost: true, dive: false, seq: 1 }

  sm.push(makeFrame(0.0, 0, 20, 0, 0, 1), 0)
  sm.sample(1 / 60, input, 0)
  sm.push(makeFrame(1 / 60, 0, 20, 0.4, 24, 2), 16)
  const before = sm.sample(1 / 60, { ...input, seq: 2 }, 0).players[0]

  // Simulate a 400ms Wi-Fi/cellular TCP HoL burst leaving server 9.5 units behind/offset (>4u old hard-snap threshold!).
  const delayedServer = makeFrame(0.42, 0, 20, before.z - 9.5, 24, 3)
  sm.push(delayedServer, 420)
  const after = sm.sample(1 / 60, { ...input, seq: 3 }, 0).players[0]

  const singleFrameSnap = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z)
  assert.ok(singleFrameSnap < 2.2, `expected smooth correction without hard >4u snapback, got ${singleFrameSnap.toFixed(3)}u`)
})

test('network-smoothing preserves hard reset on explicit frame.reset (respawn / fast travel)', () => {
  const sm = smoother()
  const input = { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, boost: false, dive: false, seq: 1 }
  sm.push(makeFrame(0.0, 0, 20, 0, 0, 1), 0)
  sm.sample(1 / 60, input, 0)
  sm.push(makeFrame(0.1, 800, 40, -400, 0, 2, { reset: true }), 100)
  const after = sm.sample(1 / 60, { ...input, seq: 2 }, 0).players[0]
  assert.ok(Math.hypot(after.x - 800, after.z + 400) < 1.0, `expected instant teleport to (800, -400), got (${after.x}, ${after.z})`)
})

test('replay-recorder segment flush yields off the synchronous BattleRoom tick', () => {
  const rec = createReplayRecorder({ room: 'fly-test', mode: 'flight', openWorld: true, tickHz: 60 })
  const state = { time: 0, winner: null, score: [0, 0], damageChunks: [], events: [], players: [{ id: 0, hp: 450, x: 0, y: 10, z: 0, bot: false }] }
  rec.captureTick(state, [], 1000)
  state.time = 1
  rec.captureTick(state, [], 2000)
  const t0 = performance.now()
  const res = rec.flush('segment', {
    env: { REPLAYS: { put: async () => {} }, PILOTS: { idFromName: () => 'id', get: () => ({ recordReplay: async () => {} }) } },
    origin: 'https://sd-gundam-studio.tomtang3.ai',
    ctx: { waitUntil: () => {} },
    state,
    force: true
  })
  const syncMs = performance.now() - t0
  assert.ok(res && typeof res.uploadPromise?.then === 'function')
  assert.ok(syncMs < 20, `segment flush must return immediately off the tick loop, took ${syncMs.toFixed(2)}ms`)
})

test('connectHybridTransport falls back automatically to Binary WebSocket when QUIC times out', async () => {
  let wsOpened = false
  class FailingWT {
    constructor() {
      this.ready = new Promise(() => {}) // hangs until timeout
    }
    close() {}
  }
  class FakeWS {
    constructor() {
      wsOpened = true
      this.readyState = 1
      queueMicrotask(() => this.onopen?.())
    }
    send() {}
    close() {}
  }
  const link = await connectHybridTransport({
    quicUrl: 'https://127.0.0.1:4433/wt',
    wsUrl: 'wss://127.0.0.1:4433/ws',
    timeoutMs: 40,
    WebTransportImpl: FailingWT,
    WebSocketImpl: FakeWS
  })
  assert.equal(wsOpened, true)
  assert.equal(link.mode, 'ws')
})
