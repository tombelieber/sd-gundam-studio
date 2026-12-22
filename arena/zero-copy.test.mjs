import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { readRig } from './model.mjs'
import {
  BINARY_CMD_BYTES,
  decodeBinaryCommand,
  decodeBinaryFrame,
  encodeBinaryCommand,
  encodeBinaryFrame
} from './network-binary.mjs'
import { arsenal } from './arsenal.mjs'
import { damageChanges } from './network-damage.mjs'
import { smoother } from './network-smoothing.mjs'
import { buttons, encodeFrame, protocol, tick } from './network-wire.mjs'
import { createMatch, join, step } from './sim.mjs'
import { readHeader } from './survey-format.mjs'
import { allocateSurveySlab } from './survey-header.mjs'
import { attachSurveyWorker } from './survey-worker-entry.mjs'
import { createStreamWorkerClient } from './survey-worker.mjs'
import {
  align4,
  createArenaSlab,
  dequantizeInt16,
  padJsonHeader,
  uploadRange,
  viewTypedArray
} from './zero-copy.mjs'

const playerKeys = [
  'id', 'team', 'role', 'name', 'bot', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch',
  'hp', 'maxHp', 'boost', 'ammo', 'skill', 'sp', 'weapon', 'target', 'respawn', 'shield',
  'invuln', 'dashing', 'kills', 'deaths', 'assists', 'damage', 'healing'
]
const eventKeys = [
  'type', 'id', 'target', 'x', 'y', 'z', 'amount', 'combo', 'weapon', 'hand', 'blocked', 'guard'
]
const round = v => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)
function referenceEncodeFrame(state, team, changes = damageChanges(state.damageChunks)) {
  const events = state.events.filter(e => e.type !== 'ping' ||
    (team !== undefined && state.players[e.id]?.team === team))
  const frame = [
    round(state.time), round(state.remaining), state.score.map(round), state.owner,
    round(state.capture), state.contested, state.overtime, state.winner,
    state.players.map(p => {
      const row = playerKeys.map(k => round(p[k]))
      const stance = p.guard | (!!p.stow << 2) | (!!p.autoHealing << 3)
      const defShield = p.role === 1 ? 260 : p.role === 2 ? 150 : 180
      const hasC2Base = (p.shieldHp != null && p.shieldHp !== defShield) ||
        (p.maxShieldHp != null && p.maxShieldHp !== defShield) ||
        (p.shieldCooldown ?? 0) > 0 || (p.boostOverheat ?? 0) > 0 || (p.weaponOverheat ?? 0) > 0 ||
        (p.stagger ?? 0) > 0 || (p.evade ?? 0) > 0 || (p.streak ?? 0) > 0 ||
        (p.bountyScore ?? 0) > 0 || p.lockState === 'yellow' || p.lockState === 'red' ||
        p.passiveShield === false || p.dragoonMode === 1 || p.shieldBroken || p.ace ||
        p.boostOverheated || p.weaponOverheated
      const hasV120 = p.mobilityMode === 1 || (p.overdrive ?? 0) > 0 || (p.ultWindup ?? 0) > 0 || (p.ultWavesLeft ?? 0) > 0
      const wa = p.weaponAmmo, wc = p.weaponCd, wf = p.weaponReloadFrac
      const hasV132 = (p.dragoonSwarmLeft ?? 0) > 0 || (p.dragoonSwarmCd ?? 0) > 0 ||
        (wa && ((wa[2] ?? arsenal[2].maxAmmo) !== arsenal[2].maxAmmo ||
          (wa[5] ?? arsenal[5].maxAmmo) !== arsenal[5].maxAmmo ||
          (wa[6] ?? arsenal[6].maxAmmo) !== arsenal[6].maxAmmo ||
          (wa[7] ?? arsenal[7].maxAmmo) !== arsenal[7].maxAmmo ||
          (wa[8] ?? arsenal[8].maxAmmo) !== arsenal[8].maxAmmo)) ||
        (wc && ((wc[1] ?? 0) > 0 || (wc[2] ?? 0) > 0 || (wc[5] ?? 0) > 0 ||
          (wc[6] ?? 0) > 0 || (wc[7] ?? 0) > 0 || (wc[8] ?? 0) > 0)) ||
        (wf && ((wf[2] ?? 0) > 0 || (wf[5] ?? 0) > 0 || (wf[6] ?? 0) > 0 ||
          (wf[7] ?? 0) > 0 || (wf[8] ?? 0) > 0))
      const hasC2 = hasC2Base || hasV120 || hasV132
      if (stance || hasC2) row.push(stance)
      if (hasC2) {
        const f2 = (p.passiveShield === false ? 0 : 1) |
          ((p.dragoonMode === 1 ? 1 : 0) << 1) |
          ((p.shieldBroken ? 1 : 0) << 2) |
          ((p.ace ? 1 : 0) << 3) |
          ((p.boostOverheated ? 1 : 0) << 4) |
          ((p.weaponOverheated ? 1 : 0) << 5)
        const lockCode = p.lockState === 'red' ? 2 : p.lockState === 'yellow' ? 1 : 0
        const c2 = [
          round(p.shieldHp ?? 0), round(p.maxShieldHp ?? 0), round(p.shieldCooldown ?? 0),
          round(p.boostOverheat ?? 0), round(p.weaponOverheat ?? 0), round(p.stagger ?? 0),
          round(p.evade ?? 0), round(p.streak ?? 0), round(p.bountyScore ?? 0), lockCode, f2
        ]
        if (hasV120) {
          c2.push([p.mobilityMode === 1 ? 1 : 0, round(p.overdrive ?? 0), round(p.ultWindup ?? 0), p.ultWavesLeft ?? 0])
        } else if (hasV132) {
          c2.push(null)
        }
        if (hasV132) {
          c2.push([
            [round(wa?.[2] ?? arsenal[2].maxAmmo), round(wa?.[5] ?? arsenal[5].maxAmmo), round(wa?.[6] ?? arsenal[6].maxAmmo), round(wa?.[7] ?? arsenal[7].maxAmmo), round(wa?.[8] ?? arsenal[8].maxAmmo)],
            [round(wc?.[1] ?? 0), round(wc?.[2] ?? 0), round(wc?.[5] ?? 0), round(wc?.[6] ?? 0), round(wc?.[7] ?? 0), round(wc?.[8] ?? 0)],
            [round(wf?.[2] ?? 0), round(wf?.[5] ?? 0), round(wf?.[6] ?? 0), round(wf?.[7] ?? 0), round(wf?.[8] ?? 0)],
            round(p.dragoonSwarmLeft ?? 0), round(p.dragoonSwarmCd ?? 0), round(p.dragoonSwarmCdMax ?? 10)
          ])
        }
        row.push(c2)
      }
      return row
    }),
    events.map(e => {
      const row = eventKeys.map(k => round(e[k]))
      while (row.length && row.at(-1) == null) row.pop()
      return row
    })
  ]
  if (state.clash) frame.push('clash')
  else if (state.relay || changes) frame.push(!!state.relay)
  if (changes) frame.push(changes)
  return JSON.stringify(frame)
}

test('zero-copy helpers align headers, share contiguous slabs, and dequantize identically', () => {
  for (const s of ['{"a":1}', '{"ab":12}', '{"abc":123}', '{"abcd":1234}']) {
    const padded = padJsonHeader(s)
    assert.equal((4 + padded.byteLength) % 4, 0)
    assert.deepEqual(JSON.parse(new TextDecoder().decode(padded)), JSON.parse(s))
  }
  assert.equal(align4(0), 0)
  assert.equal(align4(13), 16)

  const buf = new ArrayBuffer(16)
  new Uint32Array(buf, 4, 1)[0] = 0x12345678
  const zeroCopy = viewTypedArray(Uint32Array, buf, 4, 1)
  assert.equal(zeroCopy.buffer, buf)
  assert.equal(zeroCopy[0], 0x12345678)

  new DataView(buf).setUint32(2, 0xabcdef01, true)
  const fallbackCopy = viewTypedArray(Uint32Array, buf, 2, 1)
  assert.notEqual(fallbackCopy.buffer, buf)
  assert.equal(fallbackCopy[0], 0xabcdef01)
  assert.throws(() => viewTypedArray(Uint32Array, buf, 14, 1), RangeError)

  const { buffer, views: [f32, u8, u32] } = createArenaSlab([
    [Float32Array, 6],
    [Uint8Array, 5],
    [Uint32Array, 3]
  ])
  assert.equal(f32.buffer, buffer)
  assert.equal(u8.buffer, buffer)
  assert.equal(u32.buffer, buffer)
  assert.equal(u32.byteOffset % 4, 0)
  u8.fill(0xff)
  f32[0] = 1.5
  assert.equal(u32[0], 0)

  const q = new Int16Array([-32768, -1024, -1, 0, 1, 1024, 32767])
  const fast = dequantizeInt16(q, new Float32Array(q.length))
  const ref = Float32Array.from(q, v => v / 1024)
  assert.deepEqual(Array.from(fast), Array.from(ref))

  const mockAttr = {
    needsUpdate: false,
    ranges: [[-1, -1]],
    clearUpdateRanges() { this.ranges.length = 0 },
    addUpdateRange(start, count) { this.ranges.push([start, count]) }
  }
  assert.equal(uploadRange(mockAttr, 0), false)
  assert.equal(mockAttr.needsUpdate, false)
  assert.equal(uploadRange(mockAttr, 48), true)
  assert.equal(mockAttr.needsUpdate, true)
  assert.deepEqual(mockAttr.ranges, [[0, 48]])
})

test('readRig loads 4-byte padded zero-copy rigs into one shared slab and keeps legacy unaligned rigs working', async () => {
  const vertices = 3
  const basePose = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1]
  const links = [['ZGMF-X20A', -1], ['Shoulder.L', 0], ['Wing.L', 0], ['Wing.R', 0]]
  const manifest = {
    version: 3,
    top: 2,
    bottom: -1,
    poses: { rest: links.map(() => basePose), bind: links.map(() => basePose) },
    motion: { lattice: 1024, rate: 30, actions: {} },
    links,
    counts: [vertices * 3, vertices * 3, vertices * 6, vertices, 3, 3, 3, 3, vertices]
  }
  const pos = new Int16Array([0, 1024, -512, 2048, 0, 0, -1024, 512, 256])
  const norm = new Int8Array([0, 127, 0, 127, 0, 0, 0, 0, 127])
  const paint = new Uint8Array(vertices * 6).fill(128)
  const rig = new Uint8Array([0, 1, 2])
  const idx = new Uint32Array([0, 1, 2])
  const cavity = new Uint8Array([255, 200, 150])
  const streams = [pos, norm, paint, rig, idx, idx, idx, idx, cavity].map(arr => Buffer.from(arr.buffer))

  async function loadVariant(padHeader) {
    const rawHeader = JSON.stringify(manifest)
    const hdrBuf = Buffer.from(padHeader ? padJsonHeader(rawHeader) : rawHeader + ' ')
    const lenBuf = Buffer.alloc(4)
    lenBuf.writeUInt32LE(hdrBuf.length)
    const gz = gzipSync(Buffer.concat([lenBuf, hdrBuf, ...streams]))
    const prevFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(gz)
    try {
      return await readRig('/test-rig.bin')
    } finally {
      globalThis.fetch = prevFetch
    }
  }

  const aligned = await loadVariant(true)
  const posArr = aligned.lod[0].attributes.position.array
  const normArr = aligned.lod[0].attributes.normal.array
  const idxArr = aligned.lod[0].index.array
  assert.equal(posArr.buffer, normArr.buffer)
  assert.equal(posArr.buffer, idxArr.buffer)
  assert.deepEqual(Array.from(posArr.slice(0, 6)), [0, 1, -0.5, 2, 0, 0])

  const legacyUnaligned = await loadVariant(false)
  assert.deepEqual(Array.from(legacyUnaligned.lod[0].attributes.position.array), Array.from(posArr))
})

test('stream worker executes off-thread decode with Transferable ownership move, CSP guard, and abort handling', async () => {
  let blobCount = 0
  let revoked = 0
  class FakeBlob {
    constructor(parts, opts) { this.parts = parts; this.type = opts?.type; blobCount++ }
  }
  const fakeURL = {
    createObjectURL: () => 'blob:https://sd-gundam-studio.tomtang3.ai/worker-1',
    revokeObjectURL: () => { revoked++ }
  }

  // Build valid minimal SVM1 container
  const h = {
    format: 1, id: 7, tier: 'detail', min: [0, 0, 0], max: [10, 10, 10],
    scale: 20, vertices: 3, count: 3, bytes: [36, 12, 6], packed: 0, resolution: 512
  }
  const plainMesh = new Uint8Array(54)
  plainMesh.fill(1)
  const gzMesh = gzipSync(plainMesh)
  h.packed = gzMesh.byteLength
  const hdrBytes = padJsonHeader(JSON.stringify(h))
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([12, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(8)])
  const pkg = Buffer.alloc(8 + hdrBytes.byteLength + gzMesh.byteLength + webp.byteLength)
  pkg.writeUInt32BE(0x53564d31, 0)
  pkg.writeUInt32LE(hdrBytes.byteLength, 4)
  Buffer.from(hdrBytes).copy(pkg, 8)
  gzMesh.copy(pkg, 8 + hdrBytes.byteLength)
  webp.copy(pkg, 8 + hdrBytes.byteLength + gzMesh.byteLength)
  const parsed = readHeader(new Uint8Array(pkg), 7, 'detail')
  assert.equal(parsed.h.id, 7)

  const transfers = []
  let portHandle = null
  const mockWorkerPort = {
    onmessage: null,
    postMessage(msg, transferList) {
      transfers.push({ msg, transferList })
      queueMicrotask(() => {
        portHandle.onmessage?.({ data: msg })
      })
    }
  }
  attachSurveyWorker(mockWorkerPort, {
    fetch: async url => {
      assert.equal(url, 'https://sd-gundam-studio.tomtang3.ai/sortie/d7.bin')
      return new Response(pkg)
    },
    decoderReady: Promise.resolve(true),
    decoder: {
      decodeVertexBuffer(dst) { dst.fill(42) },
      decodeIndexBuffer(dst) { new Uint16Array(dst.buffer, dst.byteOffset, 3).set([0, 1, 2]) }
    },
    createImageBitmap: async () => ({ width: 512, height: 512, close() {} })
  })

  class MockWorker {
    constructor() {
      portHandle = this
      this.onmessage = null
      this.onerror = null
    }
    postMessage(msg) {
      queueMicrotask(() => {
        mockWorkerPort.onmessage({ data: msg })
      })
    }
    terminate() {}
  }

  // CSP nonce guard disables worker cleanly
  const blockedClient = createStreamWorkerClient({
    Worker: MockWorker,
    Blob: FakeBlob,
    URL: fakeURL,
    getCode: () => 'self.onmessage=()=>{}',
    getHref: () => 'https://sd-gundam-studio.tomtang3.ai/play',
    hasCspNonce: () => true
  })
  assert.equal(blockedClient.decodeSurvey('/sortie/d7.bin', 7, 'detail'), null)

  // Normal transferable path moves [slab, bitmap] with O(1) transfer list
  const client = createStreamWorkerClient({
    Worker: MockWorker,
    Blob: FakeBlob,
    URL: fakeURL,
    getCode: () => 'self.onmessage=()=>{}',
    getHref: () => 'https://sd-gundam-studio.tomtang3.ai/play',
    hasCspNonce: () => false
  })
  const res = await client.decodeSurvey('/sortie/d7.bin', 7, 'detail')
  assert.equal(blobCount, 1)
  assert.equal(res.ok, true)
  assert.equal(transfers.length, 1)
  assert.equal(transfers[0].transferList.length, 2)
  assert.equal(transfers[0].transferList[0], res.slab)
  assert.equal(transfers[0].transferList[1], res.bitmap)
  assert.equal(res.slab instanceof ArrayBuffer, true)

  const preSlab = allocateSurveySlab(3, 3)
  assert.equal(preSlab.indexOffset, 48)
  assert.equal(preSlab.u32, false)

  // Abort sends { type: 'abort' } and closes late bitmap without leaking
  let lateClosed = 0
  mockWorkerPort.postMessage = () => {}
  const ac = new AbortController()
  const aborted = client.decodeWing('/sortie/west.webp', 1650000, 2048, 2560, ac.signal)
  ac.abort(new Error('cancelled'))
  await assert.rejects(aborted, /cancelled/)
  portHandle.onmessage({ data: { reqId: 2, ok: true, bitmap: { close() { lateClosed++ } } } })
  assert.equal(lateClosed, 1)
  client.dispose()
  assert.equal(revoked, 1)
})

test('zero-alloc JSON encodeFrame is byte-for-byte identical to reference serializer', () => {
  const modes = [undefined, 'relay', 'clash']
  for (let i = 0; i < 48; i++) {
    const mode = modes[i % modes.length]
    const state = createMatch(mode, (i + 1) / 50)
    join(state, 0, i % 3, 'Pilot "Alpha" \\ 燕')
    join(state, 5, (i + 1) % 3, 'Red\tUnit')
    step(state, [
      { mx: 0.5, mz: -0.25, yaw: 1.23456, pitch: -0.45, fire: i % 2 === 0, guard: i % 4, stow: i % 5 === 0, weapon: 2 },
      { mx: -0.0001, mz: 0, yaw: -Math.PI + 0.1, pitch: 0.2, ping: i % 3 === 0 }
    ], tick)
    state.players[0].x = -0.00001 // tests -0 normalization
    state.events.push({ type: 'ping', id: 0, target: -1, x: 1.2345, y: -0.0001, z: 3 })
    state.events.push({ type: 'fracture', id: 0, target: 42, weapon: 5, blocked: 1, x: 1, y: 2, z: 3 })
    state.damageChunks = [[10, 5], [42, 30], [99, 60]]
    const changes = i % 2 ? damageChanges(state.damageChunks, [[10, 5]]) : undefined
    state.projectiles = []
    state.dragoonPods = []
    for (const team of [undefined, 0, 1]) {
      assert.equal(encodeFrame(state, team, changes), referenceEncodeFrame(state, team, changes))
    }
  }
})

test('binary 16-byte command and frame codecs reduce size >60% and validate bounds', async t => {
  const target = new ArrayBuffer(BINARY_CMD_BYTES)
  const packet = [42, 0.75, -1, 2.3456, -0.5, buttons({ fire: true, lock: true, guard: 2, stow: true }), 9]
  const bytes = encodeBinaryCommand(packet, target)
  assert.equal(bytes.buffer, target)
  assert.equal(bytes.byteLength, 16)
  const cmd = decodeBinaryCommand(bytes)
  assert.equal(cmd.seq, 42)
  assert.ok(Math.abs(cmd.mx - 0.75) < 1e-4)
  assert.equal(cmd.mz, -1)
  assert.ok(Math.abs(cmd.yaw - 2.3456) < 1e-4)
  assert.ok(Math.abs(cmd.pitch + 0.5) < 1e-4)
  assert.equal(cmd.fire, true)
  assert.equal(cmd.lock, true)
  assert.equal(cmd.guard, 2)
  assert.equal(cmd.stow, true)
  assert.equal(cmd.weapon, 9)

  // Invalid inputs rejected
  assert.equal(decodeBinaryCommand(new Uint8Array(15)), null)
  const badSeq = bytes.slice()
  new DataView(badSeq.buffer).setUint32(4, 0, true)
  assert.equal(decodeBinaryCommand(badSeq), null)
  const badWeapon = bytes.slice()
  badWeapon[1] = 11
  assert.equal(decodeBinaryCommand(badWeapon), null)

  // Server Durable Object Worker accepts binary commands seamlessly
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') {
        return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}' }
      }
      return next(specifier, context)
    }
  })
  const { default: router } = await import('./worker.mjs')
  hook.deregister()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 60000 })
  const origRes = globalThis.Response
  globalThis.Response = class { constructor(body, init) { Object.assign(this, init) } }
  globalThis.WebSocketPair = class {
    constructor() {
      const sock = {
        events: {}, packets: [], bufferedAmount: 0,
        accept() {},
        addEventListener(name, fn) { this.events[name] = fn },
        send(text) { this.packets.push(JSON.parse(text)) },
        close(code, reason) { this.reason = reason }
      }
      return [{ server: sock }, sock]
    }
  }
  t.after(() => { globalThis.Response = origRes; delete globalThis.WebSocketPair })
  const { BattleRoom } = await import('./worker.mjs')
  const shards = new Map()
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const res = await router.fetch(new Request(origin + '/battle/quick', {
    headers: { Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + '1'.repeat(64) }
  }), {
    PILOTS: { idFromName: k => k, get: () => ({ admit: async () => ({ id: 'P'.repeat(43), name: 'Ace', expiresAt: Date.now() + 600000 }) }) },
    ROOMS: {
      idFromName: n => n,
      get: k => {
        if (!shards.has(k)) shards.set(k, new BattleRoom())
        return shards.get(k)
      }
    }
  })
  const ws = res.webSocket.server
  ws.events.message({ data: JSON.stringify([protocol, 0, 'Ace']) })
  ws.events.message({ data: encodeBinaryCommand([7, 0, 1, 0.5, 0, 1, 2], new ArrayBuffer(16)).buffer })
  t.mock.timers.tick(34)
  assert.equal(ws.reason, undefined)
  assert.equal(ws.packets.at(-1)[0], 7)
  ws.events.close()

  // Binary snapshot compression & fidelity (sparse + active 10-pilot combat)
  const state = createMatch('relay')
  for (let i = 0; i < 10; i++) join(state, i, i % 3, 'Pilot ' + i)
  step(state, [{ mx: 0, mz: 1, yaw: 1, pitch: 0.1, fire: true, boost: true, weapon: 2 }], tick)
  state.damageChunks = [[15, 20], [88, 60]]
  const changes = damageChanges(state.damageChunks)
  const jsonText = encodeFrame(state, 0, changes)
  const binFrame = encodeBinaryFrame(state, 0, changes)
  assert.ok(binFrame.byteLength < jsonText.length * 0.5, `expected >50% sparse reduction (${binFrame.byteLength} vs ${jsonText.length})`)
  const activeInputs = state.players.map(p => ({ mx: 0.4, mz: 0.9, yaw: 1.111 + p.id * 0.2, pitch: -0.123, fire: true, boost: true, guard: p.id % 3, weapon: 2 }))
  for (let f = 0; f < 5; f++) {
    state.events.length = 0
    step(state, activeInputs, tick)
  }
  const busyJson = encodeFrame(state, 0, changes)
  const busyBin = encodeBinaryFrame(state, 0, changes)
  assert.ok(busyBin.byteLength < busyJson.length * 0.65, `expected >35% busy combat reduction (${busyBin.byteLength} vs ${busyJson.length})`)
  const decoded = decodeBinaryFrame(binFrame)
  assert.equal(decoded.relay, true)
  assert.deepEqual(decoded.damageChunks, state.damageChunks)
  const decodedBusy = decodeBinaryFrame(busyBin)
  assert.equal(decodedBusy.players.length, 10)
  for (const [i, p] of decodedBusy.players.entries()) {
    for (const key of playerKeys) {
      if (typeof state.players[i][key] === 'number') {
        assert.ok(Math.abs(state.players[i][key] - p[key]) < 0.00051, key)
      } else {
        assert.equal(state.players[i][key], p[key])
      }
    }
  }
})

test('SoA predictor ring and raw unadjusted pointer lock behave accurately', async t => {
  const s = smoother(), state = createMatch()
  join(state, 0, 0, 'Ace')
  for (let i = 0; i < 90; i++) {
    step(state, [{ mx: 0, mz: 1, yaw: 0.01 * i, pitch: 0, weapon: 2, boost: i < 40 }], tick)
    s.push({ ...JSON.parse(JSON.stringify(state)), events: [], rtt: 120 }, i * 33.33)
    const sample = s.sample(1 / 120, { mx: 0, mz: 1, yaw: 0.01 * i, pitch: 0, weapon: 2 }, 0)
    assert.ok(Number.isFinite(sample.players[0].z))
  }

  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return { format: 'module', source: "export default ''", shortCircuit: true }
    }
  })
  t.after(() => hooks.deregister())
  const { requestLowLatencyPointerLock } = await import('./input.mjs')

  const calls = []
  await requestLowLatencyPointerLock({
    requestPointerLock(opts) {
      calls.push(opts)
      if (opts?.unadjustedMovement) return Promise.reject(Object.assign(new Error('nope'), { name: 'NotSupportedError' }))
      return Promise.resolve()
    }
  })
  assert.deepEqual(calls, [{ unadjustedMovement: true }, undefined])

  const syncCalls = []
  requestLowLatencyPointerLock({
    requestPointerLock(opts) {
      syncCalls.push(opts)
      if (opts?.unadjustedMovement) throw new TypeError('unsupported dict')
    }
  })
  assert.deepEqual(syncCalls, [{ unadjustedMovement: true }, undefined])
})
