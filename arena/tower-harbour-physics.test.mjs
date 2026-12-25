import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import {
  createWasmAuthoritativeRoom,
  MAX_WAVE_RINGS,
  TOWER_STRIDE_I32,
  HARBOUR_WAVE_STRIDE_I32
} from './sim-wasm-host.mjs'
import { syncWasmTowers, writeTopplePose } from './survey-fall.mjs'
import {
  HARBOUR_WAVE_MAX_AGE,
  HARBOUR_WAVE_SPEED,
  sampleImpulseWaves,
  seaLevel,
  waveHeight
} from './water-height.mjs'
import { vertexShader } from './water-shader.mjs'
import { water } from './water.mjs'
import { rippleField } from './water-ripples.mjs'
import { boats } from './boats.mjs'
import { isTowerCascadeIsolated, TOWER_COLUMN_COUNT } from './wan-chai-support.mjs'
import {
  sanitizeTowerSnapshot,
  TOWER_FLAG_ACTIVE,
  TOWER_FLAG_FALLEN,
  TOWER_FLAG_TILTING
} from './world-damage.mjs'

const calm = {
  sun: new Vector3(100, 53, -130).normalize(),
  cloud: 0.1, night: 0, lightning: 0, rain: 0, windX: 2, windZ: 1
}

function makeMockRenderer() {
  return {
    extensions: { has: () => true },
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    xr: { enabled: false },
    autoClear: true,
    state: { buffers: { depth: { setMask() {} } } },
    target: null,
    getRenderTarget() { return this.target },
    setRenderTarget(t) { this.target = t },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getDrawingBufferSize: v => v.set(1280, 720),
    render() {}
  }
}

test('WASM ABI v5 zero-copy tower collapse, cascade, harbour wave rings, and survey-fall pose sync', () => {
  const room = createWasmAuthoritativeRoom({ seed: 20261225 })
  assert.equal(room.abiVersion, 5)
  assert.ok(room.roomStructBytes() < 220 * 1024, `RoomState struct ${room.roomStructBytes()} >= 220 KB`)
  assert.ok(room.roomBytes() < 220 * 1024, `RoomState approx ${room.roomBytes()} >= 220 KB`)
  assert.ok(room.rollbackRingBytes() < 14 * 1024 * 1024, `64-slot ring ${room.rollbackRingBytes()} >= 14 MB`)

  // Register East tower (101) and neighbor (102) over Victoria Harbour water.
  assert.equal(room.registerTower(101, 0, 100, 0, 0, 4, 4, 30), 0)
  assert.equal(room.registerTower(102, 1, 118, 0, 0, 4, 4, 30), 1)
  assert.equal(room.towersCount(), 2)

  // Asymmetric East-side column hits trigger topple toward +X.
  const h1 = room.damageTowerColumn(101, 104, 5, 0, 100)
  const h2 = room.damageTowerColumn(101, 104, 5, 4, 100)
  const h3 = room.damageTowerColumn(101, 104, 5, -4, 100)
  assert.ok(h1 && h2 && h3)
  assert.equal(h3.tiltingNow, true)

  const tView = room.towersView()
  assert.equal(tView.length, 2 * TOWER_STRIDE_I32)
  const t0 = room.readTower(0)
  assert.equal(t0.towerId, 101)
  assert.ok((t0.flags & TOWER_FLAG_TILTING) !== 0)
  assert.ok(Math.sin(t0.toppleYaw) > 0.85, 'east damage must topple toward +X')

  // Step forward until tower falls, strikes neighbor, and impacts Victoria Harbour.
  for (let i = 0; i < 240; i++) room.stepOnly(1 / 60)

  const t0After = room.readTower(0)
  const t1After = room.readTower(1)
  assert.ok((t0After.flags & TOWER_FLAG_FALLEN) !== 0)
  assert.equal(t0After.waterEmitted, 1)
  assert.ok(t1After.colHp.reduce((a, b) => a + b, 0) < 1200, 'neighbor tower must take secondary damage')

  // Zero-copy harbour wave rings read back cleanly and match JS sampler.
  const wView = room.harbourWavesView()
  assert.equal(wView.length, MAX_WAVE_RINGS * HARBOUR_WAVE_STRIDE_I32)
  const waves = room.readHarbourWaves()
  const activeWave = waves.find(w => w.active)
  assert.ok(activeWave, 'falling tower must spawn at least one active HarbourWaveRing')

  const curTime = room.tick() / 60
  const sampleR = (curTime - activeWave.birthTick / 60) * HARBOUR_WAVE_SPEED
  const sx = activeWave.x + sampleR
  const sz = activeWave.z
  const rustY = room.sampleHarbourWaveY(sx, sz)
  const jsSample = sampleImpulseWaves({ lift: 0, sx: 0, sz: 0, crest: 0 }, sx, sz, curTime, waves)
  assert.ok(Math.abs(rustY - jsSample.lift) < 0.08, `Rust (${rustY}) and JS (${jsSample.lift}) wave height must closely match`)
  assert.ok(waveHeight(sx, sz, curTime, calm, waves) > waveHeight(sx, sz, curTime, calm), 'impulse wave lifts total height')

  // survey-fall zero-alloc syncWasmTowers converts active towers without allocating.
  const outData = new Float32Array(16 * 16)
  const written = syncWasmTowers(room.towersView(), room.towersCount(), outData, 16)
  assert.ok(written >= 1)
  assert.ok(Number.isFinite(outData[0]) && Number.isFinite(outData[1]) && Number.isFinite(outData[2]))
  assert.ok(Math.abs(Math.hypot(outData[4], outData[5], outData[6], outData[7]) - 1) < 1e-5, 'quaternion must be unit length')

  // Single writeTopplePose upright -> horizontal check
  const pOut = new Float32Array(16)
  writeTopplePose(pOut, 0, { cx: 10, cy: 0, cz: 20, hw: 4, hd: 4, h: 30, toppleYaw: Math.PI / 2, toppleAngle: Math.PI / 2, flags: TOWER_FLAG_FALLEN })
  assert.ok(Math.abs(pOut[0] - 25) < 1e-4 && Math.abs(pOut[1]) < 1e-4 && Math.abs(pOut[2] - 20) < 1e-4)

  // Wan Chai isolation & world-damage sanitizer contracts
  assert.equal(TOWER_COLUMN_COUNT, 12)
  assert.equal(isTowerCascadeIsolated(30340), true)
  assert.equal(isTowerCascadeIsolated(101), false)
  const clean = sanitizeTowerSnapshot({
    towerId: 101, toppleYaw: 1.5, toppleAngle: 0.7, toppleOmega: 0.3,
    flags: TOWER_FLAG_ACTIVE | TOWER_FLAG_TILTING,
    colHp: [0, 0, 100, 100, 100, 100, 100, 0, 100, 100, 100, 100]
  })
  assert.equal(clean.colHp.length, 12)
  assert.equal(sanitizeTowerSnapshot({ towerId: 101, colHp: [100] }), null)
})

test('WebGL2 water-shader & water.mjs keep fixed 8-ring uniforms and boats ride impulse waves', () => {
  assert.match(vertexShader, /uWaveRingPos\[8\]/)
  assert.match(vertexShader, /uWaveRingCfg\[8\]/)
  assert.match(vertexShader, /harbourImpulse\(p\.xz\)/)

  const scene = new Scene()
  const cam = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  cam.position.set(100, 4, 40)
  const sea = water(scene, makeMockRenderer())
  const mesh = scene.children.find(o => o.name === 'Victoria Harbour • wave field')
  assert.ok(mesh)
  const posArrRef = mesh.material.uniforms.uWaveRingPos.value
  const cfgArrRef = mesh.material.uniforms.uWaveRingCfg.value
  assert.equal(posArrRef.length, MAX_WAVE_RINGS)
  assert.equal(cfgArrRef.length, MAX_WAVE_RINGS)

  const rings = [{ x: 100, z: 0, ageSec: 1.0, amplitude: 1.2, wavelength: 10, flags: 3, active: true }]
  sea.setWaveRings(rings, 1.0)
  assert.equal(mesh.material.uniforms.uWaveRingPos.value, posArrRef, 'must reuse fixed uniform array')
  assert.equal(mesh.material.uniforms.uWaveRingCfg.value, cfgArrRef, 'must reuse fixed uniform array')
  assert.equal(cfgArrRef[0].y, 1)
  assert.equal(posArrRef[0].w, 1.2)
  assert.ok(HARBOUR_WAVE_MAX_AGE >= 8)

  // Ripple field accepts towerImpact event cleanly
  const rf = rippleField()
  rf.waveImpulse(100, 0, 'towerImpact')
  rf.impacts([{ type: 'towerImpact', x: 100, y: seaLevel, z: 0 }])
  rf.dispose()

  // Boats accept state.harbourWaves without throwing
  const bScene = new Scene()
  const fleet = boats(bScene)
  fleet.update(1.0, 1 / 60, cam, calm, { time: 1.0, harbourWaves: rings })
  fleet.dispose()

  sea.dispose()
})

test('WebGPU three@0.188 TSL water material compiles with 8-slot harbour wave storage buffer and invariant cache key', async () => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { clearTslRuntime, setTslRuntime } = await import('./renderer-backend.mjs')

  setTslRuntime({ WebGPU, TSL })
  try {
    const renderer = makeMockRenderer()
    renderer.isWebGPURenderer = true
    renderer.backend = { isWebGPUBackend: true }
    const scene = new Scene()
    const cam = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
    cam.position.set(100, 4, 40)

    const sea = water(scene, renderer)
    const mesh = scene.children.find(o => o.name === 'Victoria Harbour • wave field')
    assert.ok(mesh && mesh.material.isNodeMaterial, 'water must build WebGPU NodeMaterial')

    const enumKeys = mat => Object.keys(mat).sort().join('|')
    const keysBefore = enumKeys(mesh.material)

    // Verify WGSLNodeBuilder compiles vertex + fragment cleanly under three@0.188.0.
    let rt = null
    const wgRenderer = {
      isWebGPURenderer: true,
      shadowMap: { enabled: false },
      xr: { enabled: false },
      autoClear: true,
      backend: {
        isWebGPUBackend: true,
        utils: {
          hasReversedDepthBuffer: () => false,
          getTextureSampleData: () => ({ primarySamples: 1, samples: 1 })
        },
        capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
        getUniformBufferLimit: () => 65536,
        getMaxAnisotropy: () => 4,
        hasFeature: () => true
      },
      library: { fromMaterial: m => m },
      lighting: { enabled: true },
      contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      toneMapping: WebGPU.ACESFilmicToneMapping,
      outputColorSpace: WebGPU.SRGBColorSpace,
      getOutputColorSpace: () => WebGPU.SRGBColorSpace,
      getDrawingBufferSize: v => v.set(1280, 720),
      getPixelRatio: () => 1,
      hasFeature: () => true,
      getContext: () => ({}),
      nodes: { hasFog: () => false },
      getRenderTarget: () => rt,
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      getMRT: () => null,
      setRenderTarget(t) { rt = t },
      render() {},
      initRenderTarget() {}
    }
    const nb = new WebGPU.WGSLNodeBuilder(mesh, wgRenderer)
    nb.scene = scene
    nb.camera = cam
    nb.build()
    assert.ok(nb.vertexShader && nb.vertexShader.includes('@vertex'), 'WGSL vertex shader must emit @vertex')
    assert.ok(nb.vertexShader.includes('57600.0'), 'WGSL vertex shader must include 8-slot harbour wave loop')
    assert.ok(nb.fragmentShader && nb.fragmentShader.includes('@fragment'), 'WGSL fragment shader must emit @fragment')

    // Updating wave rings must NOT mutate enumerable NodeMaterial properties or re-allocate uniforms.
    const uRef = mesh.material.userData.tslUniforms.uWaveRingPos.value
    sea.setWaveRings([{ x: 110, z: 5, ageSec: 0.5, amplitude: 1.4, wavelength: 11, flags: 3, active: true }], 0.5)
    sea.update(0.6, 1 / 60, cam, calm, {
      time: 0.6,
      harbourWaves: [{ x: 115, z: -4, ageSec: 0.8, amplitude: 1.1, wavelength: 9, flags: 5, active: true }]
    })
    assert.equal(mesh.material.userData.tslUniforms.uWaveRingPos.value, uRef, 'no uniform array churn')
    assert.equal(enumKeys(mesh.material), keysBefore, 'enumerable NodeMaterial keys must remain 100% invariant')
    sea.dispose()
  } finally {
    clearTslRuntime()
  }
})
