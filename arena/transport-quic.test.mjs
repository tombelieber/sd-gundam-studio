import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { connect } from './net.mjs'
import {
  CMD_FLAG_JS_CANONICAL,
  CMD_MAGIC_QUIC_ACKED,
  QUIC_DELTA_FLAG_KEYFRAME,
  QUIC_DELTA_MAGIC,
  QUIC_FALLBACK_TIMEOUT_MS,
  connectHybridTransport,
  createQuicDeltaDecoder,
  encodeQuicAckedPacket,
  parseCertSha256Hex
} from './transport-quic.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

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
    if (typeof data === 'string') this.sent.push(data)
    else this.sent.push(new Uint8Array(data))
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

function buildTestQdl1Packet({
  tick,
  baseTick = 0,
  time = 1.5,
  keyframe = false,
  pilots = [],
  events = []
}) {
  const seatMask = new Uint8Array(16)
  const chunks = []
  for (const p of pilots) {
    seatMask[p.seat >> 3] |= 1 << (p.seat & 7)
    const rec = new ArrayBuffer(32)
    const dv = new DataView(rec)
    let fmask = 0
    let off = 2
    if (p.x_mm !== undefined) { fmask |= 1 << 0; dv.setInt32(off, p.x_mm, true); off += 4 }
    if (p.y_mm !== undefined) { fmask |= 1 << 1; dv.setInt32(off, p.y_mm, true); off += 4 }
    if (p.z_mm !== undefined) { fmask |= 1 << 2; dv.setInt32(off, p.z_mm, true); off += 4 }
    if (p.yaw_q !== undefined) { fmask |= 1 << 6; dv.setInt16(off, p.yaw_q, true); off += 2 }
    if (p.hp_q !== undefined) { fmask |= 1 << 8; dv.setUint16(off, p.hp_q, true); off += 2 }
    if (p.shield_q !== undefined) { fmask |= 1 << 9; dv.setUint16(off, p.shield_q, true); off += 2 }
    if (p.boost_q !== undefined) { fmask |= 1 << 10; dv.setUint8(off, p.boost_q); off += 1 }
    if (p.ammo_q !== undefined) { fmask |= 1 << 11; dv.setUint8(off, p.ammo_q); off += 1 }
    if (p.state_bits !== undefined) { fmask |= 1 << 12; dv.setUint16(off, p.state_bits, true); off += 2 }
    dv.setUint16(0, fmask, true)
    chunks.push(new Uint8Array(rec, 0, off))
  }
  for (const ev of events) {
    const hasAmt = ev.amount !== undefined
    const buf = new ArrayBuffer(hasAmt ? 22 : 18)
    const dv = new DataView(buf)
    dv.setUint8(0, ev.kind)
    dv.setUint8(1, (hasAmt ? 1 : 0) | (ev.scoped ? 2 : 0) | (ev.crit ? 4 : 0))
    dv.setUint8(2, ev.id)
    dv.setInt8(3, ev.target ?? -1)
    dv.setUint8(4, ev.weapon ?? 0)
    dv.setUint8(5, ev.scoped ? 3 : (ev.combo ?? 0))
    dv.setFloat32(6, ev.x ?? 0, true)
    dv.setFloat32(10, ev.y ?? 0, true)
    dv.setFloat32(14, ev.z ?? 0, true)
    if (hasAmt) dv.setInt32(18, ev.amount, true)
    chunks.push(new Uint8Array(buf))
  }
  const bodyLen = chunks.reduce((s, c) => s + c.byteLength, 0)
  const out = new Uint8Array(36 + bodyLen)
  const hdr = new DataView(out.buffer)
  hdr.setUint32(0, QUIC_DELTA_MAGIC, true)
  hdr.setUint32(4, tick, true)
  hdr.setUint32(8, keyframe ? 0 : baseTick, true)
  hdr.setFloat32(12, time, true)
  out[16] = keyframe ? QUIC_DELTA_FLAG_KEYFRAME : 0
  out[17] = 128
  out[18] = pilots.length
  out[19] = events.length
  out.set(seatMask, 20)
  let pos = 36
  for (const c of chunks) {
    out.set(c, pos)
    pos += c.byteLength
  }
  return out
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

test('QDL1 decoder + net.mjs connect() QUIC mode decodes keyframes, XOR deltas, events, unanchored drops, and sends 0xb5 canonical packets', async () => {
  const certHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  const hashes = parseCertSha256Hex(certHex)
  assert.equal(hashes.length, 1)
  assert.equal(hashes[0].algorithm, 'sha-256')
  assert.equal(hashes[0].value.byteLength, 32)

  // Verify encodeQuicAckedPacket sets CMD_FLAG_JS_CANONICAL (0x80) and preserves jump/dive/form/twinSalvo.
  const pkt = encodeQuicAckedPacket([99, 0.5, -0.5, 0.25, -0.1, (1 << 0) | (1 << 1) | (1 << 2) | (1 << 13) | 65536, 5], 180, 777)
  assert.equal(pkt[0], CMD_MAGIC_QUIC_ACKED)
  assert.equal(pkt[1], 5)
  assert.equal(pkt[2], 180)
  assert.equal(pkt[3] & CMD_FLAG_JS_CANONICAL, CMD_FLAG_JS_CANONICAL)
  assert.equal(pkt[3] & 1, 1) // jump
  assert.equal(pkt[3] & 8, 8) // twinSalvo
  assert.equal((pkt[3] >>> 4) & 1, 1) // mobilityForm

  // Verify standalone QDL1 decoder handles keyframe -> XOR delta -> unanchored drop -> ghost eviction.
  const dec = createQuicDeltaDecoder({ maxSeats: 10, pvp: true })
  const occupiedWeapon5Scoped = 5 | (1 << 7) | (1 << 9)
  const kf = buildTestQdl1Packet({
    tick: 10,
    keyframe: true,
    time: 2.0,
    pilots: [
      { seat: 0, x_mm: 10000, y_mm: 25000, z_mm: 350000, hp_q: 450, shield_q: 150, boost_q: 100, ammo_q: 6, state_bits: occupiedWeapon5Scoped },
      { seat: 1, x_mm: 0, y_mm: 25000, z_mm: -350000, hp_q: 450, shield_q: 150, boost_q: 100, ammo_q: 12, state_bits: 2 | (1 << 9) }
    ],
    events: [
      { kind: 0, id: 0, target: 1, weapon: 5, scoped: true, x: 10, y: 26.6, z: 350 },
      { kind: 1, id: 0, target: 1, weapon: 5, crit: true, amount: 210, x: 0, y: 26.6, z: -350 }
    ]
  })
  const f1 = dec.decode(kf)
  assert.equal(f1.tick, 10)
  assert.equal(f1.players[0].x, 10)
  assert.equal(f1.players[0].weapon, 5)
  assert.equal(f1.players[0].scoping, true)
  assert.equal(f1.players[1].z, -350)
  assert.equal(f1.events.length, 2)
  assert.equal(f1.events[0].type, 'shot')
  assert.equal(f1.events[0].scoped, true)
  assert.equal(f1.events[0].hand, 3)
  assert.equal(f1.events[1].type, 'hit')
  assert.equal(f1.events[1].crit, true)
  assert.equal(f1.events[1].amount, 210)

  // Unanchored delta (baseTick = 11 not in ring) returns { unanchored: true } without corrupting ring!
  const unanchored = dec.decode(buildTestQdl1Packet({
    tick: 12,
    baseTick: 11,
    pilots: [{ seat: 0, x_mm: 999999 }]
  }))
  assert.equal(unanchored.unanchored, true)
  assert.equal(dec.getLatestTick(), 10)

  // Valid XOR delta anchored at tick 10 moves seat 0 to x=12m and evicts seat 1 to distant (zero XOR self).
  const delta13 = buildTestQdl1Packet({
    tick: 13,
    baseTick: 10,
    time: 2.05,
    pilots: [
      { seat: 0, x_mm: 10000 ^ 12000 },
      { seat: 1, y_mm: 25000, z_mm: -350000, hp_q: 450, shield_q: 150, boost_q: 100, ammo_q: 12, state_bits: 2 | (1 << 9) }
    ]
  })
  const f13 = dec.decode(delta13)
  assert.equal(f13.tick, 13)
  assert.equal(f13.players[0].x, 12)
  assert.equal(f13.players[1].distant, true, 'evicted previously-seen seat transitions cleanly to distant')

  // Full net.mjs connect() over simulated WebTransport QUIC bi-stream + QDL1 datagrams!
  let pushCtrlText = null
  let pushDatagram = null
  const sentDatagrams = []
  const sentCtrlLines = []
  const textEncoder = new TextEncoder()
  const textDecoder = new TextDecoder()

  class LoopbackQuicTransport {
    constructor(url, opts) {
      this.url = url
      this.opts = opts
      this.ready = Promise.resolve()
      this.datagrams = {
        createWritable: () => ({
          getWriter: () => ({
            write: async b => { sentDatagrams.push(new Uint8Array(b)) },
            releaseLock: () => {}
          })
        }),
        readable: {
          getReader: () => {
            const q = []
            let waiter = null
            pushDatagram = bytes => {
              if (waiter) { const w = waiter; waiter = null; w({ done: false, value: bytes }) }
              else q.push(bytes)
            }
            return {
              read: () => q.length ? Promise.resolve({ done: false, value: q.shift() }) : new Promise(r => { waiter = r }),
              cancel: async () => { if (waiter) waiter({ done: true, value: undefined }) }
            }
          }
        }
      }
    }
    async createBidirectionalStream() {
      const cq = []
      let cwaiter = null
      pushCtrlText = line => {
        const bytes = textEncoder.encode(line.endsWith('\n') ? line : line + '\n')
        if (cwaiter) { const w = cwaiter; cwaiter = null; w({ done: false, value: bytes }) }
        else cq.push(bytes)
      }
      return {
        readable: {
          getReader: () => ({
            read: () => cq.length ? Promise.resolve({ done: false, value: cq.shift() }) : new Promise(r => { cwaiter = r }),
            cancel: async () => { if (cwaiter) cwaiter({ done: true, value: undefined }) }
          })
        },
        writable: {
          getWriter: () => ({
            write: async b => {
              const txt = textDecoder.decode(b).trim()
              sentCtrlLines.push(txt)
              const parsed = JSON.parse(txt)
              if (parsed[0] === 3) {
                pushCtrlText(JSON.stringify(['ready', 0, 'GCP', null, {
                  hz: 60, bin: true, cmdEx: true, social: true, hard: 100, soft: 64,
                  roster: [[0, 'HK', null, 0, null, 0, null, 1, 2, 0, 'Pilot']]
                }]))
              } else if (parsed[0] === 'ping') {
                pushCtrlText(JSON.stringify(['pong', parsed[1]]))
              }
            },
            releaseLock: () => {}
          })
        }
      }
    }
    close() {}
  }

  const frames = []
  const api = await connect({
    room: 'pvp',
    role: 1,
    unit: 2,
    quicUrl: 'https://127.0.0.1:4433',
    quicCertSha256: certHex,
    WebTransportImpl: LoopbackQuicTransport,
    WebSocketImpl: FakeWebSocket,
    onFrame: f => frames.push(f)
  })
  assert.equal(api.transport(), 'quic')
  assert.equal(api.id, 0)

  pushDatagram(kf)
  await new Promise(r => setTimeout(r, 15))
  assert.equal(frames.length, 1)
  assert.equal(frames[0].players[0].unit, 2, 'roster unit hydrated into QDL1 player frame')
  assert.equal(frames[0].players[0].maxHp, 550, 'role=1 maxHp hydrated into QDL1 player frame')

  // Send input -> must emit 20-byte 0xb5 datagram acknowledging tick 10!
  api.send({ mx: 1, mz: 0, yaw: 0.5, pitch: 0, fire: true, lock: true, weapon: 5 }, performance.now())
  await new Promise(r => setTimeout(r, 10))
  assert.ok(sentDatagrams.length >= 1)
  const lastDg = sentDatagrams[sentDatagrams.length - 1]
  assert.equal(lastDg[0], CMD_MAGIC_QUIC_ACKED)
  assert.equal(new DataView(lastDg.buffer, lastDg.byteOffset, 20).getUint32(14, true), 10, 'must piggyback lastAckedTick=10')
  api.close()
})

function findDedicatedServerBin() {
  const candidates = [
    path.join(repoRoot, 'target', 'debug', 'dedicated-server'),
    path.join(repoRoot, 'target', 'release', 'dedicated-server')
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

test('live Rust dedicated-server E2E: two net.mjs clients handshake, exchange chat, send 0xb3/0xb4 weapon-5 scoped inputs, and receive SGF4 frames', async t => {
  const binPath = findDedicatedServerBin()
  if (!binPath || typeof globalThis.WebSocket !== 'function') {
    t.skip('dedicated-server binary or global WebSocket not available')
    return
  }

  const proc = spawn(binPath, ['--bind', '127.0.0.1', '--quic-port', '0', '--ws-port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  t.after(() => {
    try { proc.kill('SIGTERM') } catch {}
  })

  const readyInfo = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dedicated-server ready timeout')), 5000)
    const rl = readline.createInterface({ input: proc.stdout })
    rl.on('line', line => {
      try {
        const obj = JSON.parse(line)
        if (obj.event === 'ready') {
          clearTimeout(timer)
          rl.close()
          resolve(obj)
        }
      } catch {}
    })
    proc.once('exit', code => {
      clearTimeout(timer)
      reject(new Error(`dedicated-server exited early (${code})`))
    })
  })

  assert.equal(readyInfo.units, 4, 'embedded Wave-0 unit_table.bin (4 units) must load out-of-the-box')
  const wsBase = `ws://127.0.0.1:${readyInfo.wsPort}`

  const frames0 = []
  const frames1 = []
  const chats1 = []

  // Client 0 connects via automatic QUIC->WS fallback (WebTransportImpl: undefined), Client 1 connects directly via wsUrl.
  const api0 = await connect({
    room: 'pvp',
    role: 0,
    unit: 0,
    quicUrl: `https://127.0.0.1:${readyInfo.quicPort}`,
    wsUrl: wsBase,
    WebTransportImpl: undefined,
    onFrame: f => frames0.push(f)
  })
  const api1 = await connect({
    room: 'pvp',
    role: 1,
    unit: 1,
    wsUrl: wsBase,
    onFrame: f => frames1.push(f),
    onChat: m => chats1.push(m)
  })
  t.after(() => {
    api0.close()
    api1.close()
  })

  assert.equal(api0.id, 0)
  assert.equal(api1.id, 1)
  assert.equal(api0.transport(), 'websocket')
  assert.equal(api0.fallbackReason(), 'webtransport-unsupported')

  // 1. In Heavy form (mobilityMode=0), Client 0 selects Weapon 5 (Linked Long-Range Beam Rifle), scopes (lock), climbs (jump), and fires!
  api0.send({
    mx: 0.4,
    mz: -0.8,
    yaw: 0.0,
    pitch: 0.0,
    fire: true,
    lock: true,
    jump: true,
    mobilityMode: 0,
    weapon: 5
  }, performance.now())
  api0.sendChat('GCP ready check')

  const deadline = Date.now() + 2000
  while (Date.now() < deadline && (frames0.length < 4 || frames1.length < 4 || chats1.length < 1)) {
    await new Promise(r => setTimeout(r, 25))
  }

  assert.ok(frames0.length >= 4, `expected >= 4 SGF4 frames on client 0, got ${frames0.length}`)
  assert.ok(frames1.length >= 4, `expected >= 4 SGF4 frames on client 1, got ${frames1.length}`)
  assert.equal(chats1.length, 1)
  assert.equal(chats1[0].text, 'GCP ready check')

  const heavyFrame = frames0[frames0.length - 1]
  assert.equal(heavyFrame.pvp, true)
  assert.equal(heavyFrame.shared, true)
  assert.equal(heavyFrame.players[0].vacant, false)
  assert.equal(heavyFrame.players[0].weapon, 5, 'canonical 0xb4 weapon=5 translated to Strike Freedom Heavy Linked Rifle')
  assert.equal(heavyFrame.players[1].vacant, false)
  assert.equal(heavyFrame.players[1].unit, 1, 'Client 1 Destiny unitId=1 round-tripped through dedicated-server SGF4')

  // 2. Shift to Wings of Light (mobilityMode=1) + Weapon 1 (Super Lacerta Sabers) and verify form stays stable without 60Hz toggle flicker!
  const beforeShiftCount = frames0.length
  api0.send({
    mx: 0.0,
    mz: -1.0,
    yaw: 0.0,
    pitch: 0.0,
    fire: false,
    lock: false,
    jump: false,
    mobilityMode: 1,
    weapon: 1
  }, performance.now())
  const shiftDeadline = Date.now() + 1000
  while (Date.now() < shiftDeadline && frames0.length < beforeShiftCount + 5) {
    await new Promise(r => setTimeout(r, 25))
  }
  const wolFrames = frames0.slice(-3)
  assert.equal(wolFrames.length, 3)
  for (const wf of wolFrames) {
    assert.equal(wf.players[0].weapon, 1, 'Wings of Light form must stay stably in weapon=1 across consecutive idle ticks')
  }
})
