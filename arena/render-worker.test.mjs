import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MSG,
  FRAME_HEADER_FLOATS,
  PLAYER_STRIDE,
  TELEMETRY_FLOATS,
  packFrameSnapshot,
  unpackFrameSnapshot,
  packTelemetry,
  unpackTelemetry,
  packLookDelta,
  unpackLookDelta,
  encodeWeather,
  decodeWeather,
} from './render-worker-protocol.mjs'
import {
  accumulateWorkerDt,
  canSynthesizeWorkerSubFrame,
  createTelemetryVramCache,
  createWorkerFrameStats,
  createWorkerProfilerProxy,
  ensureCanvasShims,
  installWorkerShims,
  resolveWorkerRawMs,
  shouldDispatchOnMissedRaf,
  shouldEnableWorkerFreeAirspace,
} from './render-worker-entry.mjs'
import {
  canUseRenderWorker,
  createRenderWorkerGame,
  replaceTransferredCanvas,
} from './render-worker-client.mjs'
import { nearBuildings, nearBuildingsSimd, nearBuildingsBatch } from './skyline-collision.mjs'
import { smoother } from './network-smoothing.mjs'
import { initWasmAccel, resetWasmAccel } from './wasm-accel.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WASM_CALLS_KEY = Symbol.for('sdg.arena.wasmCalls')
const wasmBytes = fs.readFileSync(path.join(__dirname, 'wasm', 'arena_simd.wasm'))

test('protocol: frame snapshot pack/unpack roundtrips cleanly and reuses target object', () => {
  const state = {
    time: 42.5,
    flight: true,
    shared: true,
    pvp: true,
    relay: false,
    clash: false,
    winner: null,
    players: [
      {
        id: 0, team: 0, role: 1,
        x: 12.5, y: 34.25, z: -56.75,
        vx: 1.5, vy: -0.5, vz: 3.25,
        yaw: 1.2, pitch: -0.3,
        hp: 380, maxHp: 450, shield: 120, sp: 75,
        vacant: false, distant: false, dashing: true, bot: false,
        invuln: 0, overdrive: 4.5, weapon: 5, passiveShield: 2, guard: 1, stow: true,
        mobilityMode: 1, dragoonMode: 1, bank: 1,
        boost: 72, shieldHp: 180, maxShieldHp: 220, ammo: 9, target: 3, skill: 55, respawn: 0,
        shieldBroken: true, boostOverheated: true, weaponOverheated: false, ace: true,
        emote: 'wave',
      },
      {
        id: 1, team: 1, role: 0,
        x: -20, y: 15, z: 40,
        vx: 0, vy: 0, vz: 0,
        yaw: -0.5, pitch: 0.1,
        hp: 450, maxHp: 450, shield: 0, sp: 100,
        vacant: false, distant: false, dashing: false, bot: true,
        invuln: 1, overdrive: 0, weapon: 2, passiveShield: 1, guard: 0, stow: false,
        emote: null,
      },
    ],
  }
  const input = {
    yaw: 1.25, pitch: -0.25, move: 1, strafe: -0.5, weapon: 5,
    boost: true, rise: false, dive: true, fire: true, lock: false,
    burst: true, special: false, guard: 2, bank: 1, scope: true,
    dragoonMode: 1, mobilityMode: 1, stow: true,
    showcase: { active: true, orbitYaw: 0.4, orbitPitch: -0.2 },
  }
  const buf = packFrameSnapshot({
    seq: 99,
    dt: 0.016,
    rawFrameMs: 16.2,
    state,
    me: state.players[0],
    input,
    menu: false,
    settings: { reduced: true, weather: 'night' },
    passiveShield: 2,
    cameraOverride: { freeCam: true, position: { x: 1, y: 2, z: 3 }, yaw: 0.5, pitch: -0.1, fov: 62 },
    angles: { yaw: 0.75, zoom: 1.15 },
    hidden: false,
    touch: true,
  })
  assert.ok(buf instanceof Float32Array)
  assert.equal(buf.length, FRAME_HEADER_FLOATS + 2 * PLAYER_STRIDE)

  const emotes = { 0: { e: 'wave', el: 0.4, u: 1000, x: null } }
  const first = unpackFrameSnapshot(buf, null, emotes)
  assert.equal(first.seq, 99)
  assert.equal(first.state.flight, true)
  assert.equal(first.state.shared, true)
  assert.equal(first.state.pvp, true)
  assert.equal(first.state.winner, null)
  assert.equal(first.settings.reduced, true)
  assert.equal(first.settings.weather, 'night')
  assert.equal(first.touch, true)
  assert.equal(first.freeCam, true)
  assert.equal(first.cameraOverride.fov, 62)
  assert.equal(first.input.boost, true)
  assert.equal(first.input.fire, true)
  assert.equal(first.input.guard, 2)
  assert.equal(first.input.scope, true)
  assert.equal(first.input.showcase.active, true)
  assert.ok(Math.abs(first.input.showcase.orbitYaw - 0.4) < 1e-4)
  assert.equal(first.state.players.length, 2)
  assert.equal(first.state.players[0].weapon, 5)
  assert.equal(first.state.players[0].passiveShield, 2)
  assert.equal(first.state.players[0].guard, 1)
  assert.equal(first.state.players[0].stow, true)
  assert.equal(first.state.players[0].dashing, true)
  assert.equal(first.state.players[0].overdrive, 4.5)
  assert.equal(first.state.players[0].mobilityMode, 1)
  assert.equal(first.state.players[0].dragoonMode, 1)
  assert.equal(first.state.players[0].bank, 1)
  assert.equal(first.state.players[0].boost, 72)
  assert.equal(first.state.players[0].shieldHp, 180)
  assert.equal(first.state.players[0].maxShieldHp, 220)
  assert.equal(first.state.players[0].ammo, 9)
  assert.equal(first.state.players[0].target, 3)
  assert.equal(first.state.players[0].skill, 55)
  assert.equal(first.state.players[0].shieldBroken, true)
  assert.equal(first.state.players[0].boostOverheated, true)
  assert.equal(first.state.players[0].weaponOverheated, false)
  assert.equal(first.state.players[0].ace, true)
  assert.equal(first.state.players[0].emote, 'wave')
  assert.equal(first.state.players[1].bot, true)
  assert.equal(first.state.players[1].invuln, 1)

  // Reusing target object avoids per-frame container allocations.
  const second = unpackFrameSnapshot(buf, first, null)
  assert.equal(second, first)
  assert.equal(second.state.players[0].emote, null)

  assert.equal(decodeWeather(encodeWeather('storm')), 'storm')
  assert.equal(decodeWeather(encodeWeather('unknown')), 'auto')
})

test('protocol: telemetry and look-delta roundtrips are exact', () => {
  const mInv = new Float32Array(16).map((_, i) => i + 0.5)
  const proj = new Float32Array(16).map((_, i) => i * 0.25)
  const telBuf = packTelemetry({
    camera: {
      matrixWorldInverse: { elements: mInv },
      projectionMatrix: { elements: proj },
      position: { x: 10, y: 20, z: 30 },
      near: 0.14,
      far: 3500,
      fov: 54,
    },
    clock: 12.25,
    q: 1,
    pendingUploads: 3,
    cockpit: true,
    console: true,
    showcasing: false,
    scope: { open: 0.9, zoomIndex: 2, sensitivityScale: 0.35 },
    drsScale: 0.85,
    drsTargetHz: 120,
    drsMaxTargetHz: 240,
    trackActive: true,
    trackIndex: 4,
    trackFinish: false,
    renderMs: 6.5,
    calls: 120,
    triangles: 90000,
    programs: 42,
    textures: 18,
    geometries: 55,
    wasmCalls: 77,
    ktx2Count: 4,
    vramMb: 64.5,
    weather: { sun: { x: 0.2, y: 0.8, z: -0.5 }, night: 0.4, cloud: 0.2, rain: 0.1, lightning: 0, windX: 1, windZ: -2 },
    seq: 321,
  })
  assert.equal(telBuf.length, TELEMETRY_FLOATS)
  const out = {
    matrixWorldInverse: new Float32Array(16),
    projectionMatrix: new Float32Array(16),
  }
  unpackTelemetry(telBuf, out)
  assert.equal(out.matrixWorldInverse[5], 5.5)
  assert.equal(out.projectionMatrix[8], 2)
  assert.equal(out.camX, 10)
  assert.equal(out.cockpit, true)
  assert.equal(out.console, true)
  assert.equal(out.scopeZoomIndex, 2)
  assert.equal(out.wasmCalls, 77)
  assert.equal(out.ktx2Count, 4)
  assert.equal(out.trackActive, true)
  assert.equal(out.trackIndex, 4)
  assert.equal(out.seq, 321)
  assert.ok(Math.abs(out.sunZ - (-0.5)) < 1e-5)

  const lookBuf = packLookDelta(0.125, -0.25, 1234.5)
  const lookOut = unpackLookDelta(lookBuf)
  assert.ok(Math.abs(lookOut.dx - 0.125) < 1e-6)
  assert.ok(Math.abs(lookOut.dy - (-0.25)) < 1e-6)
  assert.equal(lookOut.t, 1234.5)
})

test('zero-COEP guarantee: no SharedArrayBuffer or Atomics in new worker files', () => {
  for (const file of ['render-worker-protocol.mjs', 'render-worker-entry.mjs', 'render-worker-client.mjs']) {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8')
    const stripped = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.equal(/\bSharedArrayBuffer\b/.test(stripped), false, `${file} must not use SharedArrayBuffer`)
    assert.equal(/\bAtomics\b/.test(stripped), false, `${file} must not use Atomics`)
  }
})

test('canUseRenderWorker enforces WebGPU/worker/query/lowGpu/canvas eligibility strictly', async () => {
  const goodCanvas = { transferControlToOffscreen: () => ({}) }
  const goodGpu = { requestAdapter: async () => ({ info: { vendor: 'Apple' } }) }
  const FakeWorker = class {}
  const base = {
    paths: { renderWorker: '/sortie/abc.js' },
    Worker: FakeWorker,
    gpu: goodGpu,
    search: '',
    lowGpu: false,
  }

  assert.equal(await canUseRenderWorker(goodCanvas, base), true)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, search: '?worker=0' }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, search: '?engine=webgl2' }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, search: '?engine=webgl' }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, lowGpu: true }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, paths: {} }), false)
  assert.equal(await canUseRenderWorker({}, base), false)
  assert.equal(await canUseRenderWorker(null, base), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, Worker: null }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, gpu: { requestAdapter: async () => null } }), false)
  assert.equal(await canUseRenderWorker(goodCanvas, { ...base, gpu: { requestAdapter: async () => { throw new Error('denied') } } }), false)

  // Verify requestAdapter is never skipped / transferControlToOffscreen is never called by gate.
  let transferred = false
  const spyCanvas = { transferControlToOffscreen: () => { transferred = true; return {} } }
  assert.equal(await canUseRenderWorker(spyCanvas, { ...base, gpu: { requestAdapter: async () => null } }), false)
  assert.equal(transferred, false)

  // Verify worker client forwards skipAdapterProbe/adapterInfo and exposes fallbackReason/fallbackError.
  const clientSrc = fs.readFileSync(path.join(__dirname, 'render-worker-client.mjs'), 'utf8')
  const entrySrc = fs.readFileSync(path.join(__dirname, 'render-worker-entry.mjs'), 'utf8')
  assert.match(clientSrc, /skipAdapterProbe:\s*Boolean\(options\.skipAdapterProbe\)/)
  assert.match(clientSrc, /adapterInfo:\s*options\.adapterInfo\s*\|\|\s*null/)
  assert.match(clientSrc, /get fallbackReason\(\)/)
  assert.match(entrySrc, /skipAdapterProbe:\s*Boolean\(msg\.skipAdapterProbe\)/)
  assert.match(entrySrc, /fallbackReason:\s*eng\?\.fallbackReason\s*\|\|\s*''/)
})

test('Worker DOM shims provide style, clientWidth, clientHeight, matchMedia, and canvas creation', () => {
  const scope = {}
  const shims = installWorkerShims(scope, {
    width: 1440,
    height: 900,
    dpr: 2,
    coarseMobile: true,
    pilotTouch: true,
    hidden: false,
    search: '?engine=webgpu',
  })

  assert.equal(scope.innerWidth, 1440)
  assert.equal(scope.innerHeight, 900)
  assert.equal(scope.devicePixelRatio, 2)
  assert.equal(scope.matchMedia('(pointer: coarse)').matches, true)
  assert.equal(scope.matchMedia('(pointer: fine)').matches, false)
  assert.equal(scope.document.hidden, false)
  assert.equal(scope.document.visibilityState, 'visible')
  assert.equal(scope.document.documentElement.classList.contains('pilot-touch'), true)
  assert.equal(scope.document.querySelector('.pilot-weapons'), null)

  const scratch = scope.document.createElement('canvas')
  assert.ok(scratch.style && typeof scratch.style === 'object')
  assert.equal(typeof scratch.addEventListener, 'function')

  shims.updateSize(844, 390, 3)
  shims.setHidden(true)
  shims.setPilotTouch(false)
  assert.equal(scope.innerWidth, 844)
  assert.equal(scope.innerHeight, 390)
  assert.equal(scope.devicePixelRatio, 3)
  assert.equal(scope.document.hidden, true)
  assert.equal(scope.document.visibilityState, 'hidden')
  assert.equal(scope.document.documentElement.classList.contains('pilot-touch'), false)

  const transferred = {}
  ensureCanvasShims(transferred, () => ({ w: scope.innerWidth, h: scope.innerHeight }))
  assert.ok(transferred.style && typeof transferred.style === 'object')
  assert.equal(transferred.clientWidth, 844)
  assert.equal(transferred.clientHeight, 390)
  const rect = transferred.getBoundingClientRect()
  assert.equal(rect.width, 844)
  assert.equal(rect.height, 390)
  assert.equal(typeof transferred.addEventListener, 'function')
  assert.equal(typeof transferred.removeEventListener, 'function')
})

test('render-worker-client: boots, connects MessagePort, mirrors telemetry, and falls back cleanly on error', async () => {
  const sent = []
  let activeWorker = null
  class MockWorker {
    constructor(url, opts) {
      this.url = url
      this.opts = opts
      this.onmessage = null
      this.onerror = null
      activeWorker = this
    }
    postMessage(msg, transfer) {
      sent.push({ msg, transfer })
      if (msg.type === MSG.INIT) {
        queueMicrotask(() => {
          this.onmessage?.({
            data: {
              type: MSG.READY,
              meta: { backend: 'webgpu', isWebGPU: true, wasmSimd: true, computeActive: true, computeCapacity: 4096 },
              q: 2,
            },
          })
        })
      }
    }
    terminate() {}
  }

  const fakeCanvas = {
    transferControlToOffscreen: () => ({ __offscreen: true }),
    parentNode: { replaceChild(next, prev) { this.replaced = { next, prev } } },
    cloneNode: () => ({ __cloned: true }),
  }

  const game = await createRenderWorkerGame(
    fakeCanvas,
    { renderWorker: '/sortie/worker.js' },
    null,
    null,
    null,
    { Worker: MockWorker, search: '' },
  )
  assert.equal(sent[0].msg.type, MSG.INIT)
  assert.equal(sent[0].transfer.length, 1)
  assert.equal(game.engineInfo.offscreenWorker, true)
  assert.equal(game.engineInfo.isWebGPU, true)
  assert.equal(game.engineInfo.wasmSimd, true)

  // connectLookPort transfers port via MSG.LOOK_PORT
  const fakePort = { __port: true }
  assert.equal(game.connectLookPort(fakePort), true)
  const portMsg = sent.find(s => s.msg.type === MSG.LOOK_PORT)
  assert.ok(portMsg)
  assert.equal(portMsg.transfer[0], fakePort)
  assert.equal(game.engineInfo.lookPortConnected, true)

  // Telemetry updates camera mirror & wasmCalls sum
  globalThis[WASM_CALLS_KEY] = 5
  const tel = packTelemetry({
    camera: {
      matrixWorldInverse: { elements: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -5, -10, -20, 1]) },
      projectionMatrix: { elements: new Float32Array(16) },
      position: { x: 5, y: 10, z: 20 },
      near: 0.2,
      far: 3000,
      fov: 50,
    },
    clock: 3.5,
    q: 1,
    wasmCalls: 40,
    seq: 7,
  })
  activeWorker.onmessage({ data: { type: MSG.TELEMETRY, buf: tel } })
  assert.equal(game.camera.position.x, 5)
  assert.equal(game.camera.position.z, 20)
  assert.equal(game.q, 1)
  assert.equal(game.clock, 3.5)
  assert.equal(game.engineInfo.wasmCalls, 45)
  game.dispose()

  // Post-transfer boot failure replaces canvas and returns fallbackCanvas.
  class FailWorker {
    postMessage(msg) {
      if (msg.type === MSG.INIT) {
        queueMicrotask(() => {
          this.onmessage?.({ data: { type: MSG.ERROR, code: 'SHADER_COMPILE_FAILED', message: 'boom' } })
        })
      }
    }
    terminate() {}
  }
  const failParent = {
    replaced: null,
    replaceChild(next, prev) { this.replaced = { next, prev } },
  }
  const cloned = { id: 'space', __fresh: true }
  const failCanvas = {
    id: 'space',
    parentNode: failParent,
    transferControlToOffscreen: () => ({}),
    cloneNode: () => cloned,
  }
  let caught = null
  try {
    await createRenderWorkerGame(failCanvas, { renderWorker: '/sortie/worker.js' }, null, null, null, { Worker: FailWorker })
  } catch (err) {
    caught = err
  }
  assert.ok(caught)
  assert.equal(caught.code, 'WORKER_BOOT_FAILED')
  assert.equal(caught.fallbackCanvas, cloned)
  assert.equal(failParent.replaced.next, cloned)
  assert.equal(failParent.replaced.prev, failCanvas)

  // Standalone helper test.
  const standalone = replaceTransferredCanvas(failCanvas)
  assert.equal(standalone, cloned)
})

test('WASM SIMD hot paths match pure-JS fallback 1:1 and increment wasmCalls', async () => {
  globalThis[WASM_CALLS_KEY] = 0
  resetWasmAccel('test-js-fallback')

  // Skyline collision parity (JS fallback vs WASM SIMD).
  const queries = [
    { x: 0, z: 0, radius: 12 },
    { x: 80, z: -40, radius: 20 },
    { x: -120, z: 60, radius: 15 },
  ]
  const refSingle = nearBuildings(0, 0, 12)
  const jsSingle = nearBuildingsSimd(0, 0, 12)
  assert.deepEqual(jsSingle, refSingle)
  const refBatch = nearBuildingsBatch(queries)
  assert.equal(refBatch.length, queries.length)
  assert.equal(globalThis[WASM_CALLS_KEY], 0)

  // Network smoothing parity (>= 4 remote pilots).
  const makeState = (t, dx = 0) => ({
    time: t,
    shared: true,
    pvp: true,
    hz: 60,
    events: [],
    damageChunks: [],
    airspace: null,
    winner: null,
    players: Array.from({ length: 6 }, (_, i) => ({
      id: i, team: i % 2, role: 0, bot: i !== 0, name: 'P' + i, deaths: 0,
      x: i * 15 + dx, y: 10, z: -i * 8 + dx * 0.5,
      vx: 6, vy: 0, vz: 3,
      yaw: 0.2 * i + dx * 0.05, pitch: 0.05,
      hp: 450, maxHp: 450, vacant: false, distant: false,
    })),
  })
  const jsSmooth = smoother()
  jsSmooth.push(makeState(0, 0), 1000)
  jsSmooth.push(makeState(1 / 60, 1), 1016.67)
  const jsSample = jsSmooth.sample(1 / 60, null, 0)

  const info = await initWasmAccel(wasmBytes)
  assert.equal(info.active, true)

  const simdSingle = nearBuildingsSimd(0, 0, 12)
  assert.equal(simdSingle.length, refSingle.length)
  const simdSet = new Set(simdSingle)
  for (const box of refSingle) assert.equal(simdSet.has(box), true)

  const simdBatch = nearBuildingsBatch(queries)
  for (let i = 0; i < queries.length; i++) {
    assert.equal(simdBatch[i].length, refBatch[i].length)
    const s = new Set(simdBatch[i])
    for (const box of refBatch[i]) assert.equal(s.has(box), true)
  }

  const simdSmooth = smoother()
  simdSmooth.push(makeState(0, 0), 1000)
  simdSmooth.push(makeState(1 / 60, 1), 1016.67)
  const simdSample = simdSmooth.sample(1 / 60, null, 0)

  for (let i = 1; i < 6; i++) {
    assert.ok(Math.abs(simdSample.players[i].x - jsSample.players[i].x) < 1e-3, `pilot ${i} x mismatch`)
    assert.ok(Math.abs(simdSample.players[i].z - jsSample.players[i].z) < 1e-3, `pilot ${i} z mismatch`)
    assert.ok(Math.abs(simdSample.players[i].yaw - jsSample.players[i].yaw) < 1e-3, `pilot ${i} yaw mismatch`)
  }
  assert.ok(globalThis[WASM_CALLS_KEY] >= 5, `expected wasmCalls >= 5, got ${globalThis[WASM_CALLS_KEY]}`)
  resetWasmAccel('test-cleanup')
})

test('render-worker-client: Frame-Ack coalescing stops 120Hz flooding, accumulates dt & events, and flushes on ack', async () => {
  const frameCmds = []
  const actions = []
  let activeWorker = null
  let fakeNow = 1000
  class CoalesceMockWorker {
    constructor() { activeWorker = this }
    postMessage(msg, transfer) {
      if (msg.type === MSG.INIT) {
        queueMicrotask(() => {
          this.onmessage?.({ data: { type: MSG.READY, meta: { backend: 'webgpu', isWebGPU: true }, q: 2 } })
        })
      } else if (msg.type === MSG.FRAME_CMD) {
        frameCmds.push({ msg, transfer })
      } else if (msg.type === MSG.ACTION) {
        actions.push(msg)
      }
    }
    terminate() {}
  }

  const fakeCanvas = { transferControlToOffscreen: () => ({}), cloneNode: () => ({}) }
  const receivedWorkerFrames = []
  const game = await createRenderWorkerGame(
    fakeCanvas,
    { renderWorker: '/sortie/worker.js' },
    null,
    null,
    null,
    {
      Worker: CoalesceMockWorker,
      now: () => fakeNow,
      ackTimeoutMs: 120,
      onWorkerFrame: wf => receivedWorkerFrames.push(wf),
    }
  )

  const me = { id: 0, hp: 450, x: 0, y: 10, z: 0, yaw: 0, pitch: 0 }
  const state = { time: 1, players: [me], damageChunks: [] }
  const input = { yaw: 0, pitch: 0, weapon: 2 }
  const settings = { reduced: false, weather: 'auto' }

  // Frame 1 dispatches immediately (seq=1, dt=1/120).
  game.draw(state, me, [{ type: 'shot', id: 0 }], input, 1 / 120, false, settings, null, 0, 8.33)
  assert.equal(frameCmds.length, 1)
  const cmd1 = unpackFrameSnapshot(frameCmds[0].msg.buf)
  assert.equal(cmd1.seq, 1)
  assert.ok(Math.abs(cmd1.dt - 1 / 120) < 1e-5)

  // Next 3 Main-Thread 120Hz rAF calls while seq=1 is still in flight MUST coalesce (0 extra postMessages!).
  fakeNow += 8.33
  game.draw(state, me, [{ type: 'hit', id: 0 }], input, 1 / 120, false, settings, { state, me, events: [{ type: 'hit', id: 0 }], fx: [{ type: 'fx-hit', id: 0 }] }, 0, 8.33)
  fakeNow += 8.33
  game.draw(state, me, [{ type: 'dash', id: 0 }], input, 1 / 120, false, settings, null, 0, 8.33)
  fakeNow += 8.33
  state.time = 1.033
  game.draw(state, me, [{ type: 'kill', id: 0 }], input, 1 / 120, false, settings, null, 0, 8.33)
  assert.equal(frameCmds.length, 1, 'must NOT flood FRAME_CMD while previous frame is unacked')
  assert.equal(game.coalescedFrames, 3)

  // Worker finishes seq=1 and sends TELEMETRY ack + truthful workerFrame stats -> flushes ONE coalesced FRAME_CMD!
  const telBuf = packTelemetry({
    camera: { matrixWorldInverse: { elements: new Float32Array(16) }, projectionMatrix: { elements: new Float32Array(16) }, position: { x: 0, y: 10, z: 0 } },
    seq: 1,
    workerFps: 48,
    workerFrameMs: 20.8,
    workerP95Ms: 24.5,
  })
  activeWorker.onmessage({
    data: {
      type: MSG.TELEMETRY,
      buf: telBuf,
      workerFrame: {
        seq: 1, intervalMs: 20.8, renderMs: 6.2, hudMs: 0.4, menu: false,
        fps: 48, p95Ms: 24.5, maxMs: 68.4, frames: 12, gpuDriverStalls50: 1,
      },
    },
  })

  assert.equal(frameCmds.length, 2, 'ack must immediately flush coalesced frame')
  const cmd2 = unpackFrameSnapshot(frameCmds[1].msg.buf)
  assert.equal(cmd2.seq, 2)
  assert.ok(Math.abs(cmd2.dt - 3 / 120) < 1e-4, `expected accumulated dt=0.025, got ${cmd2.dt}`)
  assert.deepEqual(frameCmds[1].msg.events.map(e => e.type), ['hit', 'dash', 'kill'])
  assert.deepEqual(frameCmds[1].msg.fxEvents.map(e => e.type), ['fx-hit', 'dash', 'kill'])

  // Truthful worker metrics mirrored onto engineInfo and game proxy, and cleared by resetMetrics()
  assert.equal(game.workerFps, 48)
  assert.equal(game.workerP95Ms, 24.5)
  assert.equal(game.workerMaxMs, 68.4)
  assert.equal(game.gpuDriverStalls50, 1)
  assert.equal(game.engineInfo.workerMaxMs, 68.4)
  assert.equal(game.engineInfo.gpuDriverStalls50, 1)
  assert.equal(receivedWorkerFrames.length, 1)
  assert.equal(receivedWorkerFrames[0].intervalMs, 20.8)

  game.resetMetrics()
  assert.equal(game.workerMaxMs, 0)
  assert.equal(game.gpuDriverStalls50, 0)
  assert.ok(actions.some(a => a.action === 'resetMetrics'))
  game.dispose()
})

test('render-worker-entry: Worker dt accumulation, true workerRawMs DRS resolution, and truthful >=250ms freeze/stall stats', () => {
  assert.ok(Math.abs(accumulateWorkerDt(0.00833, 0.00833) - 0.01666) < 1e-5)
  assert.equal(accumulateWorkerDt(0.08, 0.05), 0.1, 'accumulated dt clamps cleanly at 0.1s')

  // True Worker interval beats idle 8.33ms Main-Thread cmdRawFrameMs for DRS/qualityBudget!
  assert.equal(resolveWorkerRawMs(28.5, 16.6, 8.33), 28.5)
  assert.equal(resolveWorkerRawMs(0, 22.4, 8.33), 22.4)
  assert.equal(resolveWorkerRawMs(0, 0, 16.67), 16.67)

  const stats = createWorkerFrameStats(64)
  for (let i = 0; i < 10; i++) stats.record(16.6, 4.0)
  assert.ok(Math.abs(stats.fps - 60.24) < 0.5)
  assert.equal(stats.gpuDriverStalls50, 0)
  assert.equal(stats.freezes120, 0)

  // 78ms GPU driver stall (renderMs=6ms -> gapMs=72ms > 25 && > 6*1.4) + 310ms real freeze MUST both be recorded!
  stats.record(78.0, 6.0)
  stats.record(310.0, 8.0)
  assert.equal(stats.frames, 12)
  assert.equal(stats.maxMs, 310)
  assert.equal(stats.hitches50, 2)
  assert.equal(stats.freezes120, 1)
  assert.equal(stats.freezes250, 1)
  assert.equal(stats.gpuDriverStalls50, 2)
  assert.ok(stats.p95Ms >= 78)

  stats.reset()
  assert.equal(stats.frames, 0)
  assert.equal(stats.maxMs, 0)
  assert.equal(stats.gpuDriverStalls50, 0)
  assert.equal(stats.fps, 0)
})

test('render-worker-entry: telemetry VRAM cache skips unchanged combat traversals & warms Hangar GPU HUD + spatial indices', () => {
  let vramGetterCalls = 0
  let vramMbGetterCalls = 0
  let totalMb = 142.5
  const eng = {
    get vram() {
      vramGetterCalls++
      return { totalMb, texturesMb: 40, geometryMb: 102.5 }
    },
    get vramMb() {
      vramMbGetterCalls++
      return totalMb
    },
  }

  const cache = createTelemetryVramCache(1500, 2500)
  // Initial read queries eng.vram ONCE and reuses totalMb without calling eng.vramMb.
  const first = cache.read(eng, false, 1000, 18, 55, false)
  assert.equal(first.vramMb, 142.5)
  assert.equal(vramGetterCalls, 1)
  assert.equal(vramMbGetterCalls, 0)

  // During active combat, unchanged (texCount, geoCount) skips scene.traverse() even well past 1.5s/2.5s!
  for (let i = 1; i <= 300; i++) {
    const snap = cache.read(eng, false, 1000 + i * 16.67, 18, 55, true)
    assert.equal(snap.vramMb, 142.5)
  }
  assert.equal(vramGetterCalls, 1)
  assert.equal(vramMbGetterCalls, 0)

  // Even when counts change during combat, recomputation is throttled to >= 2500ms unless forceMeta=true.
  totalMb = 148.0
  assert.equal(cache.read(eng, false, 2800, 19, 56, true).vramMb, 142.5, 'must throttle < 2500ms during combat')
  assert.equal(vramGetterCalls, 1)
  assert.equal(cache.read(eng, false, 3600, 19, 56, true).vramMb, 148.0, 'recomputes once >= 2500ms with changed counts')
  assert.equal(vramGetterCalls, 2)

  // Explicit forceMeta always refreshes immediately.
  totalMb = 151.2
  assert.equal(cache.read(eng, true, 3700, 19, 56, true).vramMb, 151.2)
  assert.equal(vramGetterCalls, 3)

  cache.reset()
  assert.equal(cache.vram, null)
  assert.equal(cache.vramMb, 0)

  // Verify worker entry passes O(1) memory counters into vramCache & warms gpuHud + HK spatial caches in Hangar
  const workerSrc = fs.readFileSync(path.join(__dirname, 'render-worker-entry.mjs'), 'utf8')
  assert.match(workerSrc, /vramCache\.read\(eng,\s*forceVram,\s*nowTel,\s*texCount,\s*geoCount,\s*!isMenuFrame\)/)
  assert.match(workerSrc, /onWarmExtra:\s*warmHangarExtras/)
  assert.match(workerSrc, /r\.initTexture\?\.\(gpuHud\.surfaceTexture\)/)
  assert.doesNotMatch(workerSrc, /initTexture\?\.\(gpuHud\.atlas/)
  assert.match(workerSrc, /prewarmShoreStems/)
  assert.match(workerSrc, /prewarmRoadCraters/)
  assert.match(workerSrc, /prewarmStaticProps/)
  assert.match(workerSrc, /prewarmDynamicDestructibles/)
  assert.match(workerSrc, /floorAt\(128,\s*-68\)/)
})

test('render-worker-entry: shouldDispatchOnMissedRaf eliminates 33.4ms VSync-edge beat hitches while preserving <=1 draw/VSync', () => {
  // 60Hz VSync (rafIntervalMs=16.67): Worker rAF missed at t=1016.67, FRAME_CMD arrives 2.5ms later (t=1019.17).
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1016.67,
    now: 1019.17,
    lastDrawAt: 1000,
    rafIntervalMs: 16.67,
    hidden: false,
    menu: false,
    hasGame: true,
  }), true)

  // First combat draw after missed rAF (lastDrawAt=0) dispatches immediately.
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1016.67,
    now: 1020.0,
    lastDrawAt: 0,
    rafIntervalMs: 16.67,
  }), true)

  // Guard: never double-draw inside the same VSync (now - lastDrawAt < 0.55 * rafIntervalMs).
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1016.67,
    now: 1020.0,
    lastDrawAt: 1014.0,
    rafIntervalMs: 16.67,
  }), false)

  // Guard: too late (> 0.72 * 16.67 = 12.0ms) -> wait cleanly for next hardware VSync.
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1016.67,
    now: 1029.5,
    lastDrawAt: 1000,
    rafIntervalMs: 16.67,
  }), false)

  // 120Hz VSync (rafIntervalMs=8.33): 3ms late with 11.33ms since lastDrawAt -> dispatch; 7ms late -> wait.
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1008.33,
    now: 1011.33,
    lastDrawAt: 1000,
    rafIntervalMs: 8.33,
  }), true)
  assert.equal(shouldDispatchOnMissedRaf({
    missedRafAt: 1008.33,
    now: 1015.5,
    lastDrawAt: 1000,
    rafIntervalMs: 8.33,
  }), false)

  // Guard: disabled when hidden, menu, no game, or no missed rAF.
  assert.equal(shouldDispatchOnMissedRaf({ missedRafAt: 0, now: 1019, lastDrawAt: 1000 }), false)
  assert.equal(shouldDispatchOnMissedRaf({ missedRafAt: 1016, now: 1019, lastDrawAt: 1000, hidden: true }), false)
  assert.equal(shouldDispatchOnMissedRaf({ missedRafAt: 1016, now: 1019, lastDrawAt: 1000, menu: true }), false)
  assert.equal(shouldDispatchOnMissedRaf({ missedRafAt: 1016, now: 1019, lastDrawAt: 1000, hasGame: false }), false)

  const workerSrc = fs.readFileSync(path.join(__dirname, 'render-worker-entry.mjs'), 'utf8')
  assert.match(workerSrc, /if \(!f\.menu && !shims\?\.state\.hidden\) missedRafAt = now/)
  assert.match(workerSrc, /drawFrame\(lastCmdAt,\s*false\)/)
})

test('render-worker-entry: disables frozen-mouse Desktop canSubFrame, enables Solo Explore freeAirspace, and forwards pacer noteEvent', () => {
  const baseSub = {
    pendingFrame: false,
    menu: false,
    hasInput: true,
    maxTargetHz: 120,
    lastDrawAt: 1000,
    sinceLastDraw: 8.33,
    sinceLastCmd: 7.0,
    extrapolatedElapsed: 0,
  }
  // Desktop mouse-look (pilotTouch=false) MUST NEVER synthesize frozen-mouse subframes!
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: false, pendingLookCount: 0, hasTouchLookInput: false }), false)
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: false, pendingLookCount: 2, hasTouchLookInput: true }), false)
  // Touch mode without active lookPort input also declines subframes
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: true, pendingLookCount: 0, hasTouchLookInput: false }), false)
  // Touch mode with active 120Hz lookPort streaming allows bounded extrapolation
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: true, pendingLookCount: 1, hasTouchLookInput: false }), true)
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: true, pendingLookCount: 0, hasTouchLookInput: true }), true)
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: true, pendingLookCount: 1, menu: true }), false)
  assert.equal(canSynthesizeWorkerSubFrame({ ...baseSub, pilotTouch: true, pendingLookCount: 1, pendingFrame: true }), false)

  // Offline Solo Explore (flight=true, shared=false, clash=false) AND Online Free Flight both attach freeAirspace
  assert.equal(shouldEnableWorkerFreeAirspace({ shared: true, flight: true, clash: false }), true)
  assert.equal(shouldEnableWorkerFreeAirspace({ shared: false, flight: true, clash: false }), true)
  assert.equal(shouldEnableWorkerFreeAirspace({ shared: false, flight: false, clash: true }), false)
  assert.equal(shouldEnableWorkerFreeAirspace({ shared: false, flight: true, clash: true }), false)
  assert.equal(shouldEnableWorkerFreeAirspace(null), false)

  // Worker profiler proxy queues pacer.noteEvent(code, arg) cleanly with zero allocation when empty
  const proxy = createWorkerProfilerProxy(4)
  assert.equal(proxy.drain(), null)
  proxy.noteEvent(0, 1)
  assert.equal(proxy.drain(), null)
  proxy.noteEvent(11, 10)
  proxy.noteEvent(10, 3)
  assert.deepEqual(proxy.drain(), [11, 10, 10, 3])
  assert.equal(proxy.drain(), null)
  // Bounded ring drops oldest pair when over maxEvents=4
  for (let i = 1; i <= 6; i++) proxy.noteEvent(i, i * 10)
  assert.deepEqual(proxy.drain(), [3, 30, 4, 40, 5, 50, 6, 60])
  proxy.noteEvent(9, 1)
  proxy.clear()
  assert.equal(proxy.drain(), null)

  // Wiring checks: worker passes workerProfiler into airspace(), main.mjs forwards pacerEvents to profiler.noteEvent()
  const workerSrc = fs.readFileSync(path.join(__dirname, 'render-worker-entry.mjs'), 'utf8')
  assert.match(workerSrc, /shouldEnableWorkerFreeAirspace\(f\.state\)/)
  assert.match(workerSrc, /canSynthesizeWorkerSubFrame\(/)
  assert.match(workerSrc, /workerProfiler,/)
  const mainSrc = fs.readFileSync(path.join(__dirname, 'main.mjs'), 'utf8')
  assert.match(mainSrc, /profiler\.noteEvent\(wf\.pacerEvents\[i\],wf\.pacerEvents\[i\+1\]\)/)
  assert.match(mainSrc, /shouldApplyTier1Downgrade\(\{freezes120,p95Ms\}\)/)
  assert.match(mainSrc, /if\(contextLost\|\|session\|\|game\?\.offscreenWorker\|\|!game\|\|!instruments\)return/)
  assert.match(mainSrc, /setWeather\(mode\)/)
  assert.match(mainSrc, /getQuality\(\)/)
  assert.match(mainSrc, /setQuality\(mode\)/)
  assert.match(mainSrc, /getCameraYaw\(\)/)
})
