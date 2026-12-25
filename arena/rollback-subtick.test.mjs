import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PLAYER_STRIDE,
  VISUAL_ERROR_HALF_LIFE_MS,
  computeSubtickFrac,
  createVisualErrorDamper,
  createWasmAuthoritativeRoom
} from './sim-wasm-host.mjs'
import {
  CMD_MAGIC_QUIC_ACKED,
  QUIC_DELTA_MAGIC,
  encodeQuicAckedInput,
  readQuicDeltaTick
} from './transport-quic.mjs'

const DT = 1 / 60

function detRand(seed) {
  let s = (seed >>> 0) || 0x13579bdf
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('WASM ABI v4 room budgets, 0-bit rollback replay, and 2mm epsilon reconcile', () => {
  const room = createWasmAuthoritativeRoom({ seed: 2026 })
  assert.ok(room.abiVersion >= 4, `expected ABI >= 4, got ${room.abiVersion}`)
  assert.ok(room.roomStructBytes() < 220 * 1024, `RoomState struct=${room.roomStructBytes()}`)
  assert.ok(room.roomBytes() < 220 * 1024, `RoomState approx=${room.roomBytes()}`)
  assert.ok(room.rollbackRingBytes() < 14 * 1024 * 1024, `ring64=${room.rollbackRingBytes()}`)
  assert.equal(VISUAL_ERROR_HALF_LIFE_MS, 45)

  for (let s = 0; s < 10; s++) room.join(s, s, s % 3, s % 4)
  room.saveSnapshot(0)

  for (let t = 1; t <= 30; t++) {
    for (let s = 0; s < 10; s++) {
      room.setInputSubtick(
        s,
        Math.sin(t * 0.15 + s),
        Math.cos(t * 0.11 + s),
        t * 0.04 + s * 0.3,
        0.02 * Math.sin(t),
        t % 8 === 0 ? 2 : 0,
        1,
        (t * 23 + s * 19) & 0xff
      )
    }
    room.stepOnly(DT)
  }

  const slabBefore = new Float32Array(room.playerSlabView())
  const replayed = room.rollbackAndResim(18, 30)
  assert.equal(replayed, 12)

  const slabAfter = room.playerSlabView()
  for (let s = 0; s < 10; s++) {
    const base = s * PLAYER_STRIDE
    assert.equal(slabAfter[base], slabBefore[base], `seat ${s} x mismatch`)
    assert.equal(slabAfter[base + 1], slabBefore[base + 1], `seat ${s} y mismatch`)
    assert.equal(slabAfter[base + 2], slabBefore[base + 2], `seat ${s} z mismatch`)
    assert.equal(slabAfter[base + 8], slabBefore[base + 8], `seat ${s} hp mismatch`)
  }

  // Benchmark 12-tick WASM rollback+resim
  const t0 = performance.now()
  const iters = 25
  for (let i = 0; i < iters; i++) assert.equal(room.rollbackAndResim(18, 30), 12)
  const avgMs = (performance.now() - t0) / iters
  assert.ok(avgMs < 2.0, `WASM 12-tick rollback took ${avgMs.toFixed(3)}ms`)

  // Sub-2mm authoritative delta skips rollback cleanly.
  room.restoreSnapshot(18)
  const authBase = room.playerSlabView()
  const authNoop = {
    x: authBase[0] + 0.0005,
    y: authBase[1],
    z: authBase[2],
    vx: authBase[3],
    vy: authBase[4],
    vz: authBase[5],
    yaw: authBase[6],
    pitch: authBase[7],
    hp: authBase[8],
    shieldHp: authBase[13],
    boost: authBase[10],
    ammo: authBase[11],
    guard: 0,
    statusBits: 0
  }
  room.restoreSnapshot(30)
  const noopRes = room.reconcileAuthoritativePilot({
    authoritativeTick: 18,
    latestPredictedTick: 30,
    seat: 0,
    authState: authNoop
  })
  assert.equal(noopRes.rolledBack, false)
  assert.equal(noopRes.replayedTicks, 0)

  // Real divergence (>2mm) rolls back, replays, and seeds exponential visual error damper.
  const bigRes = room.reconcileAuthoritativePilot({
    authoritativeTick: 18,
    latestPredictedTick: 30,
    seat: 0,
    authState: { ...authNoop, x: authNoop.x + 0.45 }
  })
  assert.equal(bigRes.rolledBack, true)
  assert.equal(bigRes.replayedTicks, 12)
  assert.ok(bigRes.errorMeters > 0.25)

  const errOut = { x: 0, y: 0, z: 0 }
  room.stepVisualErrorDecay(0, errOut)
  const mag0 = Math.hypot(errOut.x, errOut.y, errOut.z)
  room.stepVisualErrorDecay(0.045, errOut)
  const magHalf = Math.hypot(errOut.x, errOut.y, errOut.z)
  assert.ok(Math.abs(magHalf / mag0 - 0.5) < 0.02, `expected 45ms half-life ratio ~0.5, got ${(magHalf / mag0).toFixed(3)}`)
})

test('computeSubtickFrac and 0xb5 QUIC acked input / QDL1 tick reader', () => {
  assert.equal(computeSubtickFrac(100, 100), 0)
  assert.equal(computeSubtickFrac(108.333, 100), 127)
  assert.equal(computeSubtickFrac(120, 100), 255)
  assert.equal(computeSubtickFrac(95, 100), 0)

  const buf = encodeQuicAckedInput(
    { weapon: 3, buttons: 5, mx: 0.5, mz: -0.5, yaw: 1.2, pitch: -0.3 },
    190,
    123456,
    42
  )
  assert.equal(buf.byteLength, 20)
  assert.equal(buf[0], CMD_MAGIC_QUIC_ACKED)
  assert.equal(buf[1], 3)
  assert.equal(buf[2], 190)
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  assert.equal(dv.getUint16(4, true), 5)
  assert.equal(dv.getUint32(14, true), 123456)
  assert.equal(dv.getUint16(18, true), 42)

  const qdl = new Uint8Array(36)
  new DataView(qdl.buffer).setUint32(0, QUIC_DELTA_MAGIC, true)
  new DataView(qdl.buffer).setUint32(4, 9876, true)
  assert.equal(readQuicDeltaTick(qdl), 9876)
  assert.equal(readQuicDeltaTick(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), 0)
})

test('weak-net 120ms RTT + 3% packet loss + 18ms jitter yields 0 visual snaps > 5cm with 45ms damper', () => {
  const room = createWasmAuthoritativeRoom({ seed: 777 })
  room.join(0, 0, 0, 0)
  room.join(1, 1, 0, 1)
  room.saveSnapshot(0)
  const damper = createVisualErrorDamper(45)
  const rand = detRand(0x5a17c0de)
  const errOut = { x: 0, y: 0, z: 0 }

  let lastRenderedX = room.playerSlabView()[0]
  let maxVisualStep = 0
  let snapsOver5cm = 0
  const pendingAuth = []
  const TOTAL_TICKS = 180

  for (let tick = 1; tick <= TOTAL_TICKS; tick++) {
    const mx = Math.sin(tick * 0.08)
    const mz = Math.cos(tick * 0.06)
    room.setInputSubtick(0, mx, mz, 0.2 * Math.sin(tick * 0.04), 0, 0, 1, (tick * 29) & 0xff)
    room.stepOnly(DT)

    const slab = room.playerSlabView()
    const predX = slab[0]
    const predY = slab[1]
    const predZ = slab[2]

    // Model 120ms RTT (~7.2 ticks) + 18ms jitter (~1.1 ticks) + 3% packet loss.
    if (rand() >= 0.03) {
      const delayTicks = Math.max(1, Math.round((120 + (rand() - 0.5) * 36) / (1000 / 60)))
      const serverErr = rand() < 0.15 ? (rand() - 0.5) * 0.18 : 0 // occasional 9cm authoritative correction
      pendingAuth.push({
        arriveTick: tick + delayTicks,
        authTick: tick,
        authState: {
          x: predX + serverErr,
          y: predY,
          z: predZ,
          vx: slab[3],
          vy: slab[4],
          vz: slab[5],
          yaw: slab[6],
          pitch: slab[7],
          hp: slab[8],
          shieldHp: slab[13],
          boost: slab[10],
          ammo: slab[11],
          guard: 0,
          statusBits: 0
        }
      })
    }

    // Deliver arrived authoritative snapshots and reconcile via WASM rollback.
    for (let i = pendingAuth.length - 1; i >= 0; i--) {
      const pkt = pendingAuth[i]
      if (pkt.arriveTick > tick) continue
      pendingAuth.splice(i, 1)
      if (tick - pkt.authTick >= 60) continue
      const oldX = room.playerSlabView()[0]
      const oldY = room.playerSlabView()[1]
      const oldZ = room.playerSlabView()[2]
      const res = room.reconcileAuthoritativePilot({
        authoritativeTick: pkt.authTick,
        latestPredictedTick: tick,
        seat: 0,
        authState: pkt.authState
      })
      if (res.rolledBack) {
        const ns = room.playerSlabView()
        damper.add(oldX - ns[0], oldY - ns[1], oldZ - ns[2])
      }
    }

    damper.step(DT, errOut)
    const renderedX = room.playerSlabView()[0] + errOut.x
    if (tick > 2) {
      // Visual residual delta relative to smooth motion (speed * dt <= ~0.37m/tick; check unexpected jump from error step).
      const prevErr = errOut.x
      const stepDelta = Math.abs(renderedX - lastRenderedX - room.playerSlabView()[3] * DT)
      if (stepDelta > maxVisualStep) maxVisualStep = stepDelta
      if (stepDelta > 0.05 && Math.abs(prevErr) > 0.001) snapsOver5cm++
    }
    lastRenderedX = renderedX
  }

  assert.equal(snapsOver5cm, 0, `expected 0 visual snaps > 5cm, got ${snapsOver5cm} (maxDelta=${(maxVisualStep * 100).toFixed(2)}cm)`)
})
