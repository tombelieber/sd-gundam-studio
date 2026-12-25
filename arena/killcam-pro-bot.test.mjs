import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import {
  KILLCAM_MAX_SHARE_CHARS,
  KILLCAM_RAW_MAGIC,
  KILLCAM_SUBTYPE,
  KILLCAM_TICKS,
  buildIsoBmffMp4,
  createKillCamRing,
  decodeKillCamPayload,
  encodeKillCamUrl,
  scoreKillCamEvent
} from './killcam-highlight.mjs'
import {
  PRO_BOT_FLAGS,
  PRO_BOT_IN_DIM,
  PRO_BOT_OUT_DIM,
  ensureSimWasmSync,
  evalProBot,
  isProBotLoaded
} from './sim-wasm-host.mjs'
import { createReplayPlayer } from './replay-player.mjs'
import { createBounceLightCluster } from './survey-light.mjs'
import { demolitionEffects } from './demolition-effects.mjs'
import { PRO_BOT_WEIGHTS_BYTES } from './wasm/sim-core-embedded.mjs'

test('480-tick SGF4 Kill-Cam ring stays strictly < 16 KB raw and auto-scores best plays', () => {
  const ring = createKillCamRing()
  assert.equal(ring.maxTicks, KILLCAM_TICKS)
  assert.ok(ring.rawByteBudget <= 16 * 1024, `rawByteBudget ${ring.rawByteBudget} exceeds 16 KB`)

  const players = [
    { id: 0, team: 0, unit: 0, x: 10, y: 12, z: -20, yaw: 0.4, pitch: -0.1, hp: 420, guard: 1, weapon: 2, dashing: true }
  ]

  for (let tick = 0; tick < 600; tick++) {
    players[0].x = 10 + Math.sin(tick * 0.05) * 8
    players[0].z = -20 + Math.cos(tick * 0.05) * 8
    let evs = null
    if (tick === 200) evs = [{ type: 'shield', justGuard: true }]
    else if (tick === 260) evs = [{ type: 'hit', partBroken: true }]
    else if (tick === 340) evs = [{ type: 'kill', cause: 'collapse', towerCrush: true }]
    ring.recordTick(tick, players, evs, 0)
  }

  const raw = ring.exportBytes()
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  assert.equal(dv.getUint32(0, true), KILLCAM_RAW_MAGIC)
  assert.equal(dv.getUint16(4, true), KILLCAM_SUBTYPE)
  assert.ok(raw.byteLength < 16 * 1024, `Exported ring ${raw.byteLength} B exceeds 16 KB`)
  assert.ok(ring.bestHighlight.score >= scoreKillCamEvent({ type: 'kill', cause: 'collapse' }))
  assert.equal(ring.bestHighlight.label, 'tower_crush')
  assert.ok(scoreKillCamEvent({ type: 'kill', towerCrush: true }) > scoreKillCamEvent({ type: 'just_guard' }))
  assert.ok(scoreKillCamEvent({ type: 'kill' }, 2) > scoreKillCamEvent({ type: 'kill' }, 0))
})

test('<= 12 KB ?kc= deflate-base64url round-trips into ReplayPlayer seamlessly', async () => {
  const ring = createKillCamRing()
  const players = [
    { id: 2, team: 1, unit: 1, x: 42.5, y: 18.25, z: -31.75, yaw: 1.1, pitch: -0.25, hp: 310, guard: 0, weapon: 5, dashing: false }
  ]
  for (let tick = 0; tick < 480; tick++) {
    players[0].x += 0.05
    players[0].y = 18.25 + Math.sin(tick * 0.08) * 1.5
    const evs = tick === 240 ? [{ type: 'kill' }] : null
    ring.recordTick(tick, players, evs, 0)
  }
  const raw = ring.exportBytes()
  const encoded = await encodeKillCamUrl(raw, 'https://sd-gundam-studio.tomtang3.ai')
  assert.ok(encoded.url.startsWith('https://sd-gundam-studio.tomtang3.ai/play?kc='))
  assert.equal(encoded.needsFallback, false)
  assert.ok(encoded.chars <= KILLCAM_MAX_SHARE_CHARS, `Share payload ${encoded.chars} exceeds 12 KB`)

  const decoded = await decodeKillCamPayload(encoded.payload)
  assert.equal(decoded.meta.code, 'KILLCAM')
  assert.ok(decoded.frames.length >= 200)
  assert.ok(decoded.meta.highlights.length >= 1)

  const player = createReplayPlayer(decoded, { startAt: 0 })
  const snap = player.sample(0)
  assert.ok(snap.me)
  assert.equal(snap.me.id, 2)
  assert.equal(snap.me.unit, 1)
  assert.ok(Math.abs(snap.me.z - (-31.75)) < 0.1)
})

test('pure-JS ISO-BMFF H.264 MP4 muxer emits valid ftyp/moov/mdat boxes', () => {
  const samples = [
    { data: new Uint8Array([0, 0, 0, 4, 0x65, 1, 2, 3]), key: true },
    { data: new Uint8Array([0, 0, 0, 3, 0x41, 4, 5]), key: false },
    { data: new Uint8Array([0, 0, 0, 3, 0x41, 6, 7]), key: false }
  ]
  const mux = buildIsoBmffMp4({ width: 1280, height: 720, timescale: 60, samples })
  assert.equal(mux.sampleCount, 3)
  assert.equal(mux.mdatPayloadLen, 22)

  const b = mux.bytes
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const boxes = []
  let off = 0
  while (off + 8 <= b.byteLength) {
    const size = dv.getUint32(off, false)
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7])
    assert.ok(size >= 8 && off + size <= b.byteLength, `Invalid box ${type} size ${size}`)
    boxes.push(type)
    off += size
  }
  assert.equal(off, b.byteLength)
  assert.deepEqual(boxes, ['ftyp', 'moov', 'mdat'])
})

test('externalized Pro Bot WASM kernel stays < 96 KB, runs < 0.02 ms/call, and triggers all tactical behaviors', () => {
  const wasmPath = path.resolve('arena/wasm/sim_core.wasm')
  const weightsPath = path.resolve('arena/wasm/pro_bot_weights.bin')
  const wasmBytes = fs.readFileSync(wasmPath)
  assert.ok(wasmBytes.length < 96 * 1024, `sim_core.wasm ${wasmBytes.length} B exceeds 96 KB budget`)
  assert.ok(wasmBytes.includes(0xfd), 'sim_core.wasm missing 0xfd SIMD128 opcode')

  const weightsBytes = fs.readFileSync(weightsPath)
  assert.equal(weightsBytes.length, 16488)
  assert.equal(PRO_BOT_WEIGHTS_BYTES, 16488)
  assert.equal(String.fromCharCode(...weightsBytes.subarray(0, 4)), 'PBW1')

  ensureSimWasmSync()
  assert.equal(isProBotLoaded(), true)

  const obs = new Float32Array(PRO_BOT_IN_DIM)
  const out = new Float32Array(PRO_BOT_OUT_DIM)

  // 1) Collapse evasion + dash-cancel
  obs.fill(0)
  obs[0] = 0.3; obs[4] = 0.8; obs[6] = 0.9; obs[16] = 0.85
  let mask = evalProBot(obs, out)
  assert.ok((mask & PRO_BOT_FLAGS.EVADE_COLLAPSE) !== 0, 'expected EVADE_COLLAPSE')
  assert.ok((mask & PRO_BOT_FLAGS.DASH_CANCEL) !== 0, 'expected DASH_CANCEL')

  // 2) 0.22s Just-Guard threat response
  obs.fill(0)
  obs[0] = 0.25; obs[4] = 0.7; obs[5] = 0.9; obs[11] = 0.9
  mask = evalProBot(obs, out)
  assert.ok((mask & PRO_BOT_FLAGS.JUST_GUARD) !== 0, 'expected JUST_GUARD')

  // 3) Focus damaged RightWeaponArm OBB to disarm rival
  obs.fill(0)
  obs[0] = 0.4; obs[12] = 0.2; obs[13] = 0.95; obs[19] = 1.0
  mask = evalProBot(obs, out)
  assert.ok((mask & PRO_BOT_FLAGS.FOCUS_ARM) !== 0, 'expected FOCUS_ARM')

  // 4) Slice weakened tower load-column under rooftop camper
  obs.fill(0)
  obs[0] = 0.5; obs[14] = 1.0; obs[15] = 0.3; obs[19] = 1.0
  mask = evalProBot(obs, out)
  assert.ok((mask & PRO_BOT_FLAGS.SLICE_COL) !== 0, 'expected SLICE_COL')

  // Warmup + median-of-batches latency check (< 0.02 ms per bot; immune to single OS preemption under parallel tests)
  for (let i = 0; i < 400; i++) evalProBot(obs, out)
  const samples = []
  const batch = 100
  for (let b = 0; b < 25; b++) {
    const t0 = performance.now()
    for (let i = 0; i < batch; i++) evalProBot(obs, out)
    samples.push((performance.now() - t0) / batch)
  }
  samples.sort((a, b) => a - b)
  const medianMs = samples[Math.floor(samples.length / 2)]
  assert.ok(medianMs < 0.02, `Pro Bot WASM inference median ${medianMs.toFixed(5)} ms exceeded 0.02 ms budget`)
})

test('demolitionEffects registers pre-allocated collapseFlashes array for bounce-light merging', () => {
  const cluster = createBounceLightCluster()
  const fakeScene = { userData: { bounceLights: cluster }, add() {}, remove() {} }
  const fx = demolitionEffects(fakeScene, null)
  assert.ok(Array.isArray(fakeScene.userData.collapseFlashes))
  assert.equal(fakeScene.userData.collapseFlashes.length, 4)
  fx.dispose()
})
