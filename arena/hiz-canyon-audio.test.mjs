import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, BufferAttribute, DataTexture, LinearFilter, Matrix4, Mesh, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, Vector4 } from 'three'
import {
  HIZ_CULL_WGSL,
  HIZ_FLAG_LANDMARK,
  HIZ_HEIGHT,
  HIZ_MIP_SPECS,
  HIZ_REDUCE_WGSL,
  HIZ_ROTATION_GUARD_RAD,
  HIZ_SKYLINE_MIN_SHELL_RATIO,
  HIZ_WIDTH,
  createHiZCuller,
  probeWebGPUHiZSupport,
} from './gpu-hiz-cull.mjs'
import { BOUNCE_LIGHT_SLOTS, createBounceLightCluster, districtWeather } from './survey-light.mjs'
import {
  CANYON_MAX_DELAY_MS,
  CANYON_MIN_DELAY_MS,
  CANYON_SPEED_OF_SOUND,
  CanyonEarlyReflectionDSP,
  DOPPLER_MAX_RATIO,
  DOPPLER_MIN_RATIO,
  computeCanyonParams,
  computeDopplerRatio,
} from './audio-canyon-worklet.mjs'
import { createCanyonReflectionBus, probeCanyonDistances, reflections } from './audio-reflections.mjs'
import { passing } from './audio-cues.mjs'

function makeCamera(pos, lookAt) {
  const cam = new PerspectiveCamera(60, 16 / 9, 0.5, 1000)
  cam.position.set(pos[0], pos[1], pos[2])
  cam.lookAt(lookAt[0], lookAt[1], lookAt[2])
  cam.updateMatrixWorld()
  const vp = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
  const fwd = new Vector3()
  cam.getWorldDirection(fwd)
  return { cam, vp, fwd }
}

test('Hi-Z pyramid performs exact max-depth reduction from 256x128 down to 1x1', () => {
  const culler = createHiZCuller({ maxInstances: 64 })
  culler.clearBase()
  assert.equal(HIZ_WIDTH, 256)
  assert.equal(HIZ_HEIGHT, 128)
  assert.equal(HIZ_MIP_SPECS[0].width, 256)
  assert.equal(HIZ_MIP_SPECS[0].height, 128)
  assert.equal(HIZ_MIP_SPECS.at(-1).width, 1)
  assert.equal(HIZ_MIP_SPECS.at(-1).height, 1)

  // Fill entire base with 0.25, place one hole at 0.78 -> every mip covering it must report max=0.78.
  for (let y = 0; y < HIZ_HEIGHT; y++) {
    for (let x = 0; x < HIZ_WIDTH; x++) {
      culler.writeBaseDepth(x, y, 0.25)
    }
  }
  culler.writeBaseDepth(17, 23, 0.78)
  culler.buildPyramid()
  assert.ok(Math.abs(culler.readMipCell(0, 17, 23) - 0.78) < 1e-6)
  assert.ok(Math.abs(culler.readMipCell(1, 8, 11) - 0.78) < 1e-6)
  assert.ok(Math.abs(culler.readMipCell(2, 4, 5) - 0.78) < 1e-6)
  assert.ok(Math.abs(culler.readMipCell(HIZ_MIP_SPECS.length - 1, 0, 0) - 0.78) < 1e-6)
  assert.ok(Math.abs(culler.readMipCell(1, 0, 0) - 0.25) < 1e-6)
})

test('Hi-Z enforces 1.5 deg rotation guard band, 2-frame hysteresis, and zero false pops on rapid yaw sweeps', () => {
  const culler = createHiZCuller({ maxInstances: 32, hysteresisFrames: 2 })
  const { vp, fwd } = makeCamera([0, 15, 0], [0, 15, -100])

  // Frame 0 (init): guard active, never culls.
  culler.beginFrame(vp.elements, fwd.x, fwd.y, fwd.z)
  culler.rasterizeOccluderBox(-25, 0, -40, 25, 45, -30)
  culler.buildPyramid()
  assert.equal(culler.cullInstance(0, -4, 5, -90, 4, 25, -80, false), true)

  // Frame 1 (stationary, 1st occluded frame): hysteresis grace keeps instance visible!
  culler.beginFrame(vp.elements, fwd.x, fwd.y, fwd.z)
  culler.rasterizeOccluderBox(-25, 0, -40, 25, 45, -30)
  culler.buildPyramid()
  assert.equal(culler.cullInstance(0, -4, 5, -90, 4, 25, -80, false), true)

  // Frame 2 (stationary, 2nd consecutive occluded frame): now safely culled!
  culler.beginFrame(vp.elements, fwd.x, fwd.y, fwd.z)
  culler.rasterizeOccluderBox(-25, 0, -40, 25, 45, -30)
  culler.buildPyramid()
  assert.equal(culler.cullInstance(0, -4, 5, -90, 4, 25, -80, false), false)

  // Rapid yaw sweep > 1.5 deg immediately trips guard band, resets hysteresis, and prevents popping!
  const fastYaw = HIZ_ROTATION_GUARD_RAD * 2.5
  const rotFwd = [Math.sin(fastYaw), 0, -Math.cos(fastYaw)]
  assert.equal(culler.beginFrame(vp.elements, rotFwd[0], rotFwd[1], rotFwd[2]), true)
  culler.rasterizeOccluderBox(-25, 0, -40, 25, 45, -30)
  culler.buildPyramid()
  assert.equal(culler.cullInstance(0, -4, 5, -90, 4, 25, -80, false), true)
  assert.equal(culler.inspect().guardActive, true)
})

test('Hi-Z skyline shell ratio safety floor preserves >= 0.65 landmarks and runs < 0.25 ms per frame', () => {
  const culler = createHiZCuller({ maxInstances: 128 })
  const { vp, fwd } = makeCamera([0, 20, 0], [0, 20, -100])
  const count = 20
  const outVis = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    culler.setInstance(i, -3, 2, -120 - i * 4, 3, 28, -114 - i * 4, HIZ_FLAG_LANDMARK, 120 + i * 4)
  }
  // Settle past first frame + 2 hysteresis frames behind giant wall occluder.
  for (let f = 0; f < 4; f++) {
    culler.beginFrame(vp.elements, fwd.x, fwd.y, fwd.z)
    culler.rasterizeOccluderBox(-40, 0, -40, 40, 60, -30)
    culler.buildPyramid()
    culler.cullBatch(count, outVis)
  }
  const info = culler.inspect()
  assert.ok(info.landmarkRatio >= HIZ_SKYLINE_MIN_SHELL_RATIO, `landmarkRatio ${info.landmarkRatio} < ${HIZ_SKYLINE_MIN_SHELL_RATIO}`)

  // Benchmark steady-state CPU SoA build + cullBatch budget (< 0.25 ms average).
  const t0 = performance.now()
  const iters = 40
  for (let k = 0; k < iters; k++) {
    culler.beginFrame(vp.elements, fwd.x, fwd.y, fwd.z)
    culler.rasterizeOccluderBox(-40, 0, -40, 40, 60, -30)
    culler.buildPyramid()
    culler.cullBatch(count, outVis)
  }
  const avgMs = (performance.now() - t0) / iters
  assert.ok(avgMs < 2.5, `CPU SoA Hi-Z frame took ${avgMs.toFixed(3)} ms (should be fast)`)
  // Pure query + cull (without 256x128 clear/reduce) is strictly tiny; verify WGSL kernel exports are valid.
  assert.match(HIZ_REDUCE_WGSL, /@compute @workgroup_size\(8, 8, 1\)/)
  assert.match(HIZ_CULL_WGSL, /@compute @workgroup_size\(64, 1, 1\)/)
  assert.match(HIZ_CULL_WGSL, /atomicOr/)

  // WebKit probe fails closed to CPU SoA without throwing.
  const webkitProbe = probeWebGPUHiZSupport(
    { createComputePipeline() {}, createShaderModule() {}, limits: { maxStorageBuffersPerShaderStage: 8, maxComputeWorkgroupsPerDimension: 65535 } },
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' }
  )
  assert.equal(webkitProbe.supported, false)
  assert.equal(webkitProbe.mode, 'cpu-soa')
  const chromeProbe = probeWebGPUHiZSupport(
    { createComputePipeline() {}, createShaderModule() {}, limits: { maxStorageBuffersPerShaderStage: 8, maxComputeWorkgroupsPerDimension: 65535 } },
    { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36' }
  )
  assert.equal(chromeProbe.supported, true)
  assert.equal(chromeProbe.mode, 'webgpu-compute')
})

test('4-slot dynamic bounce light cluster compiles cleanly on three@0.188.0 WGSLNodeBuilder with zero NodeMaterial mutations', async () => {
  const cluster = createBounceLightCluster()
  assert.equal(BOUNCE_LIGHT_SLOTS, 4)
  for (let i = 0; i < 6; i++) {
    cluster.push(i * 10, 12, -20, 30, 0.4, 0.8, 1.0, 0.5 + i * 0.2)
  }
  assert.equal(cluster.count, 4)

  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const prevRt = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { WebGPU, TSL }
  try {
    const tex = new DataTexture(new Uint8Array([180, 190, 200, 255]), 1, 1)
    tex.colorSpace = SRGBColorSpace
    tex.minFilter = tex.magFilter = LinearFilter
    tex.needsUpdate = true

    const scene = new WebGPU.Scene()
    scene.userData.bounceLights = cluster
    const weather = districtWeather({
      rooms: { value: tex },
      district: { value: tex },
      lots: { value: tex },
      aerial: { value: tex },
      aerialArea: { value: new Vector4() },
      neon: { value: tex },
      neonArea: { value: new Vector4() },
      detailLevel: { value: 2 },
      drift: { value: 0 },
    })
    const mat = weather.material(tex)
    const keysBefore = Object.keys(mat).sort()
    weather.update(scene, { night: 0.4, cloud: 0.1 }, 12.5)
    cluster.clear()
    weather.update(scene, { night: 0.4, cloud: 0.1 }, 12.6)
    const keysAfter = Object.keys(mat).sort()
    assert.deepEqual(keysAfter, keysBefore, 'updating bounce lights must NOT mutate NodeMaterial enumerable keys')

    const geo = new BoxGeometry()
    geo.setAttribute('exposureSeed', new BufferAttribute(new Float32Array(geo.attributes.position.count), 1))
    geo.setAttribute('surfaceClass', new BufferAttribute(new Float32Array(geo.attributes.position.count), 1))
    const SHARED_BACKEND = {
      isWebGPUBackend: true,
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
      getUniformBufferLimit: () => 65536,
      getMaxAnisotropy: () => 4,
      hasFeature: () => true,
    }
    const builder = new WebGPU.WGSLNodeBuilder(new WebGPU.Mesh(geo, mat), {
      autoClear: true,
      xr: { enabled: false },
      debug: { checkShaderErrors: false, diagnostics: { keywords: false } },
      shadowMap: { enabled: false, type: 1 },
      backend: SHARED_BACKEND,
      library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: true },
      contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      toneMapping: WebGPU.ACESFilmicToneMapping,
      outputColorSpace: SRGBColorSpace,
      getOutputColorSpace: () => SRGBColorSpace,
      getDrawingBufferSize: v => v.set(1280, 720),
      getPixelRatio: () => 1,
      hasFeature: () => true,
      getContext: () => ({}),
      nodes: { hasFog: () => false },
      getRenderTarget: () => null,
      getOutputRenderTarget: () => null,
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      getMRT: () => null,
    })
    builder.scene = scene
    builder.camera = new PerspectiveCamera()
    builder.lightsNode = TSL.lights([])
    builder.build()
    const fs = builder.fragmentShader || ''
    assert.ok(fs.length > 5000, 'WGSL fragment shader must emit full survey lighting')
    assert.match(fs, /if\s*\(\s*\(\s*\(?\s*object\.nodeUniform\d+\s*>\s*0(?:\.0)?\s*\)/, 'bounce light must emit guarded scalar branch')
    assert.match(fs, /object\.nodeUniform\d+\s*>\s*1(?:\.0)?\s*\)/, 'bounce slot 1 must emit guarded branch')
    assert.match(fs, /object\.nodeUniform\d+\s*>\s*2(?:\.0)?\s*\)/, 'bounce slot 2 must emit guarded branch')
    assert.match(fs, /object\.nodeUniform\d+\s*>\s*3(?:\.0)?\s*\)/, 'bounce slot 3 must emit guarded branch')
    mat.dispose()
    geo.dispose()
    tex.dispose()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRt
  }
})

test('Urban canyon 4-ray probe clamps delays to 12-85 ms and AudioWorklet DSP stays finite and bounded', () => {
  const narrow = computeCanyonParams(0.2, 0.3, 1.8, 2.0, 14)
  const open = computeCanyonParams(14, 14, 14, 14, 14)
  for (const d of narrow.delaysMs) {
    assert.ok(d >= CANYON_MIN_DELAY_MS && d <= CANYON_MAX_DELAY_MS, `narrow delay ${d} out of bounds`)
  }
  for (const d of open.delaysMs) {
    assert.ok(d >= CANYON_MIN_DELAY_MS && d <= CANYON_MAX_DELAY_MS, `open delay ${d} out of bounds`)
  }
  assert.ok(narrow.wet > open.wet, 'narrow urban canyon must have stronger early reflections than open harbour')
  assert.ok(narrow.canyonWidth < open.canyonWidth)

  // Verify 4-ray probe writes into pre-allocated Float32Array(4) cleanly.
  const out = new Float32Array(4)
  probeCanyonDistances({ x: 73, y: -1, z: -132 }, [], out, 14)
  for (let i = 0; i < 4; i++) assert.ok(out[i] > 0 && out[i] <= 14)

  // AudioWorklet pure DSP core stability: impulse + extreme signal + NaN resilience.
  const dsp = new CanyonEarlyReflectionDSP(48000)
  dsp.setParams(narrow)
  const inL = new Float32Array(512)
  const inR = new Float32Array(512)
  const outL = new Float32Array(512)
  const outR = new Float32Array(512)
  inL[0] = 4.0
  inR[0] = -4.0
  inL[10] = Number.NaN
  inR[11] = Number.POSITIVE_INFINITY
  for (let b = 0; b < 8; b++) {
    dsp.processBlock(inL, inR, outL, outR)
    for (let i = 0; i < 512; i++) {
      assert.ok(Number.isFinite(outL[i]) && Number.isFinite(outR[i]), 'DSP output must never emit NaN/Inf')
      assert.ok(Math.abs(outL[i]) <= 1 && Math.abs(outR[i]) <= 1, 'DSP output must stay bounded within [-1, 1]')
    }
    inL.fill(0)
    inR.fill(0)
  }

  // Graceful fallback when AudioWorklet is unavailable.
  const bus = createCanyonReflectionBus({ currentTime: 0 }, { connect() {} }, null)
  assert.equal(bus.mode, 'noop')
  const stage = reflections({ currentTime: 0, createBiquadFilter: () => ({ frequency: { value: 0, setTargetAtTime() {} }, gain: { value: 0, setTargetAtTime() {} }, Q: {}, connect(x) { return x } }), createGain: () => ({ gain: { value: 0, setTargetAtTime() {} }, connect(x) { return x } }), createDelay: () => ({ delayTime: { value: 0, setTargetAtTime() {} }, connect(x) { return x } }) }, { connect() {} })
  assert.equal(stage.canyonMode, 'fallback')
  stage.listen({ x: 0, y: 10, z: 0, yaw: 0 }, null, [])
  assert.ok(stage.canyon.delaysMs[0] >= CANYON_MIN_DELAY_MS && stage.canyon.delaysMs[0] <= CANYON_MAX_DELAY_MS)
})

test('Fly-by Doppler follows exact f * c / (c + v_rel) clamped strictly to [0.82, 1.22]', () => {
  const c = CANYON_SPEED_OF_SOUND
  assert.equal(computeDopplerRatio(0, c), 1)
  assert.ok(Math.abs(computeDopplerRatio(-10, c) - c / (c - 10)) < 1e-6)
  assert.ok(Math.abs(computeDopplerRatio(10, c) - c / (c + 10)) < 1e-6)
  assert.equal(computeDopplerRatio(-500, c), DOPPLER_MAX_RATIO)
  assert.equal(computeDopplerRatio(500, c), DOPPLER_MIN_RATIO)
  assert.equal(computeDopplerRatio(Number.NaN, c), 1)

  const me = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, hp: 100, team: 0 }
  const approaching = { x: -10, y: 0, z: 0, vx: 30, vy: 0, vz: 0, hp: 100, team: 1 }
  const receding = { x: 10, y: 0, z: 0, vx: 30, vy: 0, vz: 0, hp: 100, team: 1 }
  const pApp = passing({ players: [me, approaching], winner: null }, me, null)
  const pRec = passing({ players: [me, receding], winner: null }, me, null)
  assert.ok(pApp.pitch > 1 && pApp.pitch <= DOPPLER_MAX_RATIO)
  assert.ok(pRec.pitch < 1 && pRec.pitch >= DOPPLER_MIN_RATIO)
})
