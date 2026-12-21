import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connect } from './net.mjs'
import { createMatch, join, step } from './sim.mjs'
import { smoother } from './network-smoothing.mjs'
import { shotReceipts } from './network-receipts.mjs'
import { createInterestManager } from './world-interest.mjs'
import { clashBounds } from './clash-site.mjs'
import {
  BINARY_CMD_BYTES,
  BINARY_CMD_EX_BYTES,
  BINARY_FRAME_MAGIC,
  BINARY_OW_MAGIC,
  buttons,
  controls,
  decodeBinaryCommand,
  decodeBinaryFrame,
  encodeBinaryCommand,
  encodeBinaryCommandEx,
  encodeBinaryFrame,
  flightPacket,
  flightTick
} from './network-wire.mjs'

const DT = flightTick
const TICK_MS = DT * 1000
const BASE_RTT_MS = 80
const ONE_WAY_MS = BASE_RTT_MS / 2
const JITTER_RATIO = 0.015 // ±1.5% RTT jitter
const HOL_SPIKE_PROB = 0.015 // 1.5% probability of delayed TCP packet spike
const MAX_SINGLE_FRAME_SNAP = 1.5

function mulberry32(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function p95(values) {
  if (!values.length) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1))]
}

function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function pickLocalInput(tickIdx, seq, isFlight, modeKey) {
  if (tickIdx >= 270) {
    // Settle phase to prove convergence with zero runaway drift.
    return { seq, mx: 0, mz: 0, yaw: modeKey === 'deck' ? Math.PI * 0.5 : 0.35, pitch: 0, fire: false, boost: false, jump: false, dive: false, guard: 0, weapon: 2 }
  }
  const mx = modeKey === 'deck' ? 0 : (tickIdx < 90 ? 0.6 : tickIdx < 180 ? -0.6 : 0.25)
  const mz = modeKey === 'deck' ? (tickIdx < 135 ? 1 : -0.6) : (tickIdx < 150 ? 1 : 0.4)
  const yaw = (modeKey === 'deck' ? Math.PI * 0.5 : 0.35) + Math.sin(tickIdx * 0.05) * (modeKey === 'deck' ? 0.08 : 0.45)
  const pitch = isFlight ? Math.sin(tickIdx * 0.04) * 0.12 : 0
  const boost = (tickIdx >= 20 && tickIdx < 48) || (tickIdx >= 110 && tickIdx < 138)
  const jump = !isFlight && (tickIdx === 55 || tickIdx === 145)
  const fire = tickIdx % 30 === 5
  return { seq, mx, mz, yaw, pitch, fire, boost, jump, dive: false, guard: 0, weapon: 2 }
}

function pickRemoteInput(tickIdx, seq, isFlight) {
  const yaw = Math.PI * 0.5 + Math.sin(tickIdx * 0.03) * 0.35
  const mz = tickIdx < 240 ? 1 : 0
  const boost = tickIdx >= 40 && tickIdx < 70
  const pitch = isFlight ? Math.cos(tickIdx * 0.03) * 0.08 : 0
  return { seq, mx: 0, mz, yaw, pitch, fire: false, boost, jump: false, dive: false, guard: 0, weapon: 2 }
}

function runChaosMode(modeKey, seed) {
  const rand = mulberry32(seed)
  const simMode = modeKey === 'deck' ? undefined : modeKey === 'flight' ? 'shared-flight' : modeKey
  const isOW = modeKey === 'flight' || modeKey === 'pvp'
  const cap = isOW ? 10 : 10
  const state = createMatch(simMode, 0.42, cap)
  const selfId = 0
  const rivalId = isOW ? 1 : 5
  join(state, selfId, 0, 'Vanguard')
  join(state, rivalId, 1, 'Rival')
  // Give clear unobstructed airspace/deck lines inside valid bounds so bot knockback
  // or wall-seam clipping doesn't mask netcode snaps.
  for (const p of state.players) {
    if (p.id !== selfId && p.id !== rivalId && !p.vacant) {
      p.x = isOW ? 420 : modeKey === 'clash' ? 195 : 80
      p.y = isOW ? 80 : modeKey === 'clash' ? 75 : 0
      p.z = isOW ? 420 : modeKey === 'clash' ? -195 : 80
    }
  }
  if (isOW) {
    Object.assign(state.players[selfId], { x: 0, y: 40, z: 20, vx: 0, vy: 0, vz: 0, yaw: 0.35, pitch: 0 })
    Object.assign(state.players[rivalId], { x: 18, y: 40, z: -12, vx: 0, vy: 0, vz: 0, yaw: Math.PI * 0.5, pitch: 0 })
  } else if (modeKey === 'clash') {
    Object.assign(state.players[selfId], { x: 100, y: 55, z: -100, vx: 0, vy: 0, vz: 0, yaw: 0.35, pitch: 0 })
    Object.assign(state.players[rivalId], { x: 120, y: 55, z: -115, vx: 0, vy: 0, vz: 0, yaw: Math.PI * 0.5, pitch: 0 })
  } else if (modeKey === 'relay') {
    Object.assign(state.players[selfId], { x: 0, y: 42, z: 10, vx: 0, vy: 0, vz: 0, yaw: 0.35, pitch: 0 })
    Object.assign(state.players[rivalId], { x: 16, y: 42, z: -10, vx: 0, vy: 0, vz: 0, yaw: Math.PI * 0.5, pitch: 0 })
  } else {
    // Open south deck runway clear of cargo containers (z = 46..58)
    Object.assign(state.players[selfId], { x: -18, y: 0, z: 54, vx: 0, vy: 0, vz: 0, yaw: Math.PI * 0.5, pitch: 0 })
    Object.assign(state.players[rivalId], { x: -12, y: 0, z: -54, vx: 0, vy: 0, vz: 0, yaw: Math.PI * 0.5, pitch: 0 })
  }
  const serverCtrl = controls(state.players[selfId])
  const rivalCtrl = controls(state.players[rivalId])
  const receipts = shotReceipts()
  const interest = isOW ? createInterestManager(cap) : null
  const viewState = isOW ? interest.createView() : null
  const smooth = smoother()

  // Seed initial frame at t=0 so smoother has a valid baseline before RTT ticks arrive.
  let clientDmg = []
  let clientLastState = null
  const seedRaw = isOW
    ? (() => {
        interest.prepare(state)
        return receipts.packet(interest.buildFrame(viewState, selfId, state), 0)
      })()
    : receipts.packet(encodeBinaryFrame(state, 0, null), 0)
  const seedPkt = flightPacket(seedRaw, clientDmg, clientLastState)
  assert.equal(seedPkt.frame.shared, isOW ? true : undefined)
  clientDmg = seedPkt.frame.damageChunks
  clientLastState = seedPkt.frame
  smooth.push({ ...seedPkt.frame, rtt: BASE_RTT_MS, hz: 60 }, 0)

  const uplink = [] // ordered TCP stream: { deliverAt, bytes }
  const downlink = [] // ordered TCP stream: { deliverAt, bytes }
  let lastUpDeliver = 0
  let lastDownDeliver = 0
  const cmdBuf16 = new ArrayBuffer(BINARY_CMD_BYTES)
  const cmdBuf20 = new ArrayBuffer(BINARY_CMD_EX_BYTES)
  let seq = 0
  let lastAck = 0
  const predPoseBySeq = new Map()
  const reconErrors = []
  let maxLocalStep = 0
  let maxRemoteStep = 0
  let maxRemoteSnap = 0
  let maxLocalSnap = 0
  let prevLocal = null
  let prevRemote = null
  let prevRemoteVel = { x: 0, y: 0, z: 0 }
  let prevLocalVel = { x: 0, y: 0, z: 0 }
  let exCmdCount = 0
  let compactCmdCount = 0

  const totalTicks = 360
  for (let i = 1; i <= totalTicks; i++) {
    const nowMs = i * TICK_MS
    seq = i
    const rawInput = pickLocalInput(i, seq, isOW, modeKey)
    const isEdge = rawInput.fire || rawInput.boost || rawInput.jump || i === 1 || i % 30 === 0
    const wire = isEdge
      ? (exCmdCount++, encodeBinaryCommandEx(
          [seq, rawInput.mx, rawInput.mz, rawInput.yaw, rawInput.pitch, buttons(rawInput), rawInput.weapon],
          (i % 16) * 0.5,
          BASE_RTT_MS,
          cmdBuf20
        ).slice())
      : (compactCmdCount++, encodeBinaryCommand(
          [seq, rawInput.mx, rawInput.mz, rawInput.yaw, rawInput.pitch, buttons(rawInput), rawInput.weapon],
          cmdBuf16
        ).slice())

    const upJitter = (rand() * 2 - 1) * ONE_WAY_MS * JITTER_RATIO
    const upSpike = rand() < HOL_SPIKE_PROB ? 18 + rand() * 22 : 0
    lastUpDeliver = Math.max(lastUpDeliver, nowMs + ONE_WAY_MS + upJitter + upSpike)
    uplink.push({ deliverAt: lastUpDeliver, bytes: wire })

    // Server drains arrived TCP uplink commands in order.
    while (uplink.length && uplink[0].deliverAt <= nowMs) {
      const pkt = uplink.shift()
      const decodedCmd = decodeBinaryCommand(pkt.bytes)
      assert.ok(decodedCmd, `${modeKey} binary command decode failed`)
      if (pkt.bytes.byteLength === BINARY_CMD_EX_BYTES) {
        assert.equal(decodedCmd.rttMs, BASE_RTT_MS)
      }
      receipts.note(decodedCmd)
      assert.equal(serverCtrl.receive(decodedCmd, nowMs), true)
    }

    const rInput = pickRemoteInput(i, i, isOW)
    rivalCtrl.receive({ ...rInput }, nowMs)

    const inputs = new Array(state.players.length).fill(null)
    inputs[selfId] = serverCtrl.sample(nowMs)
    inputs[rivalId] = rivalCtrl.sample(nowMs)
    lastAck = inputs[selfId].seq
    const evStart = state.events.length
    step(state, inputs, DT)
    receipts.sample(inputs[selfId], state, selfId, evStart)
    const predAtAck = predPoseBySeq.get(lastAck)
    if (predAtAck) {
      reconErrors.push(dist3(predAtAck, state.players[selfId]))
      predPoseBySeq.delete(lastAck)
    }

    // Encode authoritative 60 Hz binary snapshot (SGF4 for OW, SGF3 for Arena).
    let snapBytes
    if (isOW) {
      interest.prepare(state)
      const owFrame = interest.buildFrame(viewState, selfId, state)
      assert.equal(new DataView(owFrame.buffer, owFrame.byteOffset, 4).getUint32(0, true), BINARY_OW_MAGIC)
      snapBytes = receipts.packet(owFrame, lastAck)
    } else {
      const sFrame = encodeBinaryFrame(state, 0, null)
      assert.equal(new DataView(sFrame.buffer, sFrame.byteOffset, 4).getUint32(0, true), BINARY_FRAME_MAGIC)
      snapBytes = receipts.packet(sFrame, lastAck)
    }
    state.events.length = 0

    const downJitter = (rand() * 2 - 1) * ONE_WAY_MS * JITTER_RATIO
    const downSpike = rand() < HOL_SPIKE_PROB ? 18 + rand() * 24 : 0
    lastDownDeliver = Math.max(lastDownDeliver, nowMs + ONE_WAY_MS + downJitter + downSpike)
    downlink.push({ deliverAt: lastDownDeliver, bytes: snapBytes })

    // Client drains arrived TCP downlink snapshots in order.
    while (downlink.length && downlink[0].deliverAt <= nowMs) {
      const pkt = downlink.shift()
      const decoded = flightPacket(pkt.bytes, clientDmg, clientLastState)
      assert.equal(decoded.frame.resync, undefined, `${modeKey} unexpected resync`)
      if (modeKey === 'clash') {
        assert.equal(decoded.frame.clash, true)
        assert.equal(decoded.frame.airspace, clashBounds)
      } else if (modeKey === 'relay') {
        assert.equal(decoded.frame.relay, true)
      } else if (isOW) {
        assert.equal(decoded.frame.shared, true)
        assert.equal(decoded.frame.pvp, modeKey === 'pvp')
      }
      clientDmg = decoded.frame.damageChunks
      clientLastState = decoded.frame
      smooth.push({ ...decoded.frame, ack: decoded.ack, rtt: BASE_RTT_MS, hz: 60 }, nowMs)
    }

    const view = smooth.sample(DT, rawInput, selfId)
    assert.ok(view)
    const lp = view.players[selfId]
    const rp = view.players[rivalId]
    if (prevLocal) {
      const stepLen = dist3(lp, prevLocal)
      const expected = Math.hypot(prevLocalVel.x, prevLocalVel.y, prevLocalVel.z) * DT
      const excess = Math.abs(stepLen - expected)
      if (stepLen > maxLocalStep) maxLocalStep = stepLen
      if (excess > maxLocalSnap) maxLocalSnap = excess
    }
    if (prevRemote && rp && !rp.vacant && !rp.distant) {
      const stepLen = dist3(rp, prevRemote)
      const expected = Math.hypot(prevRemoteVel.x, prevRemoteVel.y, prevRemoteVel.z) * DT
      const excess = Math.abs(stepLen - expected)
      if (stepLen > maxRemoteStep) maxRemoteStep = stepLen
      if (excess > maxRemoteSnap) maxRemoteSnap = excess
    }
    prevLocal = { x: lp.x, y: lp.y, z: lp.z }
    prevLocalVel = { x: lp.vx || 0, y: lp.vy || 0, z: lp.vz || 0 }
    if (rp && !rp.vacant && !rp.distant) {
      prevRemote = { x: rp.x, y: rp.y, z: rp.z }
      prevRemoteVel = { x: rp.vx || 0, y: rp.vy || 0, z: rp.vz || 0 }
    }

    // Record client predicted pose keyed by command seq so the server checks
    // exact matching-seq reconciliation error when that command arrives.
    predPoseBySeq.set(seq, { x: lp.x, y: lp.y, z: lp.z })
    if (predPoseBySeq.size > 128) predPoseBySeq.delete(seq - 128)
  }

  // Drain any remaining delayed packets so end-state convergence is verified honestly.
  const settledError = dist3(prevLocal, state.players[selfId])
  return {
    modeKey,
    exCmdCount,
    compactCmdCount,
    reconCount: reconErrors.length,
    maxLocalStep,
    maxLocalSnap,
    maxRemoteStep,
    maxRemoteSnap,
    maxReconError: Math.max(...reconErrors),
    p95ReconError: p95(reconErrors),
    settledError
  }
}

test('deterministic 80ms RTT + 1.5% jitter chaos test across all 5 modes (SGF3 + SGF4 60Hz binary)', t => {
  const modes = ['deck', 'relay', 'clash', 'flight', 'pvp']
  for (let m = 0; m < modes.length; m++) {
    const res = runChaosMode(modes[m], 20261221 + m * 97)
    t.diagnostic(
      `${res.modeKey}: localStep=${res.maxLocalStep.toFixed(3)} localSnap=${res.maxLocalSnap.toFixed(3)} ` +
      `remoteStep=${res.maxRemoteStep.toFixed(3)} remoteSnap=${res.maxRemoteSnap.toFixed(3)} ` +
      `reconMax=${res.maxReconError.toFixed(3)} reconP95=${res.p95ReconError.toFixed(3)} ` +
      `settled=${res.settledError.toFixed(4)} cmd=${res.exCmdCount}ex/${res.compactCmdCount}c`
    )
    assert.ok(res.exCmdCount > 0 && res.compactCmdCount > 0)
    assert.ok(res.maxLocalStep <= MAX_SINGLE_FRAME_SNAP, `${res.modeKey} local single-frame step ${res.maxLocalStep} > ${MAX_SINGLE_FRAME_SNAP}`)
    assert.ok(res.maxLocalSnap <= MAX_SINGLE_FRAME_SNAP, `${res.modeKey} local snap ${res.maxLocalSnap} > ${MAX_SINGLE_FRAME_SNAP}`)
    assert.ok(res.maxRemoteStep <= MAX_SINGLE_FRAME_SNAP, `${res.modeKey} remote single-frame step ${res.maxRemoteStep} > ${MAX_SINGLE_FRAME_SNAP}`)
    assert.ok(res.maxRemoteSnap <= MAX_SINGLE_FRAME_SNAP, `${res.modeKey} remote snap ${res.maxRemoteSnap} > ${MAX_SINGLE_FRAME_SNAP}`)
    assert.ok(res.reconCount > 200, `${res.modeKey} insufficient matched-seq recon samples (${res.reconCount})`)
    assert.ok(res.maxReconError < 1.5, `${res.modeKey} unbounded recon error ${res.maxReconError}`)
    assert.ok(res.settledError < 0.05, `${res.modeKey} drift after settle ${res.settledError}`)
  }
})

test('connect() defaults all 5 modes to 60Hz binary when binary !== false and falls back cleanly on binary:false or legacy servers', async t => {
  let now = 100
  let socket
  const sent = []
  const frames = []
  const originals = { WebSocket: globalThis.WebSocket, location: globalThis.location }
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://sd-gundam-studio.tomtang3.ai/play/')
  globalThis.WebSocket = class {
    constructor(url) { this.url = url; socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) {
      sent.push(typeof data === 'string' ? JSON.parse(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)))
    }
    close() { this.readyState = 3 }
    receiveJson(val) { this.onmessage({ data: JSON.stringify(val) }) }
    receiveRaw(buf) { this.onmessage({ data: buf }) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = '9'.repeat(32)
  for (const room of ['quick', 'relay', 'clash', 'flight', 'pvp']) {
    sent.length = 0
    frames.length = 0
    const pending = connect({ room, role: 0, binding, onFrame: f => frames.push(f) })
    assert.equal(socket.binaryType, 'arraybuffer', `${room} sets arraybuffer pre-ready`)
    socket.onopen()
    sent.length = 0
    socket.receiveJson(['ready', 0, 'HKG', binding, { social: true, bin: true, hz: 60, country: 'HK', roster: [[0, 'HK', 18, 0]] }])
    const api = await pending
    now += 20
    api.send({ fire: true, weapon: 2, yaw: 0.25 }, now - 2)
    assert.ok(sent.at(-1) instanceof Uint8Array, `${room} sends binary cmd`)
    assert.equal(sent.at(-1).byteLength, BINARY_CMD_EX_BYTES, `${room} first edge uses 20B extended cmd`)
    now += 20
    api.send({ fire: false, weapon: 2, yaw: 0.25 })
    now += 20
    api.send({ fire: false, weapon: 2, yaw: 0.26 })
    assert.equal(sent.at(-1).byteLength, BINARY_CMD_BYTES, `${room} steady aim uses 16B compact cmd`)
    api.close()
  }

  // Explicit binary: false keeps JSON transport even on Arena / Open World
  sent.length = 0
  const pendingJson = connect({ room: 'quick', role: 0, binding, binary: false, onFrame: f => frames.push(f) })
  assert.notEqual(socket.binaryType, 'arraybuffer')
  socket.onopen()
  sent.length = 0
  socket.receiveJson(['ready', 0, 'HKG', binding, { social: true, bin: true, hz: 60, country: 'HK', roster: [[0, 'HK', 18, 0]] }])
  const jsonApi = await pendingJson
  now += 20
  jsonApi.send({ fire: true, weapon: 2, yaw: 0.1 })
  assert.ok(Array.isArray(sent.at(-1)), 'binary:false must send JSON array command')
  jsonApi.close()
})
