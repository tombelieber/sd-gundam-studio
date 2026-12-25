import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  extractFunctionBody,
  findDuplicateObjectKeys,
  isInsideIfGuard,
  runPerfInvariantChecks,
  stripJsComments,
} from './check-perf-invariants.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function makeFixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-inv-'))
  fs.mkdirSync(path.join(dir, 'arena'), { recursive: true })
  const files = {
    'arena/hud.mjs': '// zero shadowBlur\nexport function draw() {}\n',
    'arena/hud-tactical.mjs': 'export function drawTactical() {}\n',
    'arena/instruments.mjs': 'export function drawInstruments() {}\n',
    'arena/weapon-readout.mjs': '// (zero shadowBlur for 120 Hz)\nexport function drawReadout() {}\n',
    'arena/impact-feedback.mjs': 'export function drawImpact() {}\n',
    'arena/armament-optics.mjs': 'export function optics() { return {} }\n',
    'arena/armament-optics-trim.mjs': 'export function edgeOptics() { return batchedPalette(g, eye, 36, 44) }\n',
    'arena/armament-optics-rig.mjs': 'export function vanes() { return radiatorBatch(wings, cam) }\n',
    'arena/main.mjs': 'export function boot() { prewarmStaticProps(); prewarmDynamicDestructibles(); prewarmRoadCraters(); prewarmAudioPatches(); prewarmCombatAudioPatches(); return true }\n',
    'arena/audio-mix.mjs': 'export function sample(name) { return synthCached(name) }\n',
    'arena/perf-budget.mjs': `export function createPerfBudget() {
  function pumpFrame() {
    // Never run synchronous renderer.compile()
    if (typeof renderer?.compileAsync === 'function') warmup.tick(2)
    return 0
  }
  return { pumpFrame }
}\n`,
    'arena/atmosphere.mjs': 'renderer.shadowMap.autoUpdate = false\n',
    'arena/moving-sky.mjs': 'export function updateSky(u, v) { u.value = v }\n',
    'arena/skyline.mjs': 'export function updateSkyline(u, v) { u.value = v }\n',
    'arena/water.mjs': 'export function updateWater(u, v) { u.value = v }\n',
    'arena/lens-tsl.mjs': `export function lensTSL() {
  function desiredSceneSamples(q) { return q >= 2 ? 4 : 0 }
  function ensurePipeline(scene, camera, forceRebuild = false) {
    const sampleMismatch = Boolean(scenePass?.renderTarget && scenePass.renderTarget.samples !== desiredSceneSamples(2))
    if ((forceRebuild || sampleMismatch) && pipeline) { pipeline.dispose?.(); pipeline = null }
    scenePass?.dispose?.()
    return { nearHMat: {}, nearVMat: {}, farHMat: {}, farVMat: {} }
  }
  return { ensurePipeline, nearHMat: {}, nearVMat: {}, farHMat: {}, farVMat: {} }
}\n`,
    'arena/model.mjs': 'mesh.userData.reflectionGeometry = asset.lod[2]; mesh.onBeforeShadow = () => {}; mesh.onAfterShadow = () => {}\n',
    'arena/airspace.mjs': `export async function airspace(canvas, paths) {
  const rig0Promise = paths.rigs?.[0] ? readRig(paths.rigs[0]) : null
  const backend = await createArenaRenderer(canvas, resolveRendererOptions({ coarseMobile, lowGpu }))
  for (const mdl of optionalModels) upgradeRigModel(mdl)
  renderer.debug.checkShaderErrors = false
  createDrsController({ coarseMobile, maxTargetHz })
  optics.setRenderScale(1)
  let flightSubtreesWarmed = !isWebGPU
  traffic.prewarmSceneMeshes?.()
  streets.prewarmSceneMeshes?.()
  relief.prewarmSceneMeshes?.()
  releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic: q <= 1, renderer })
  for (let tIdx = 1; tIdx < warmTargets.length; tIdx++) districts.preparePass?.(warmTargets[tIdx])
  const W = ['Combat fragments', 'Masonry dust', 'Rubble mounds']
  obj.name?.startsWith('Falling ')
  return { rig0Promise, backend, W }
}\n`,
    'arena/gpu-pacer.mjs': 'export const HZ = [60, 90, 120, 144, 165, 240]; export function createDrsController({ coarseMobile = false, minPixelRatio = coarseMobile ? 1.0 : 0.85 } = {}) { let vsync30Streak = 0; return { setMaxTargetHz() {}, vsync30Streak, minPixelRatio } }\n',
    'arena/quality-policy.mjs': 'export function pixelBudget(q, coarse) { return coarse ? { limit: 0.85e6, ratio: 1.1 } : { limit: 0.85e6, ratio: 1 } } export function stepQualityBudget(s) { s.vsync30 = 0; return s.q }\n',
    'arena/texture-memory.mjs': 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"]); export const MOBILE_SKYLINE_SHELL_RATIO = 0.68\n',
    'arena/tsl-helpers.mjs': 'const NORMALIZED_FAMILY_META = new Map(); function packNormalizedGroup(rt, g) { return new rt.WebGPU.BufferAttribute(new Uint8Array(4), 4, true) } export function upgradeGeometryForWebGPU(geometry) { const meta = NORMALIZED_FAMILY_META.get(Uint8Array); packNormalizedGroup(rt, geometry, meta); return geometry }\n',
    'arena/survey-header.mjs': 'export function promoteSurveyWebGPUSlab(h, posArray, faceArray, indexArray) { return { posUvArray: new Uint16Array(6), normArray: new Int8Array(4), bytesPerVertex: 24 } }\n',
    'arena/survey-worker-entry.mjs': 'export function run(wg) { port.postMessage({ ok: true, webgpuCompact: true, slab: wg.slab }) }\n',
    'arena/survey-districts.mjs': `export function surveyDistricts() {
  const baseLoadOpts = isWebGPU ? { noMipmaps: true } : null
  let sharedShadowNodes = null
  let shadowCache = null
  function makeSurveyDummyMap() {
    const map = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    map.colorSpace = SRGBColorSpace
    map.minFilter = LinearFilter
    map.magFilter = LinearFilter
    map.generateMipmaps = false
    return map
  }
  function cloneSurveyMat(proto) {
    const mat = proto.clone()
    mat.colorNode = proto.colorNode
    mat.emissiveNode = proto.emissiveNode
    mat.alphaTest = proto.alphaTest
    return mat
  }
  function seedShadowNodes(mat) { shadowCache?.set(mat, { version: mat.version, ...sharedShadowNodes }) }
  function ensureWebGpuProtos() {
    protoDummyMap = makeSurveyDummyMap()
    const shadowAlpha = TSL.reference('material.map', 'texture').a
    sharedShadowNodes = { colorNode: TSL.vec4(0, 0, 0, shadowAlpha), depthNode: null, positionNode: null }
  }
  function shell(geometry, map) {
    const mat = cloneSurveyMat(protoMat)
    mat.map = map
    seedShadowNodes(mat)
    return new Mesh(geometry, mat)
  }
  function prepare(renderer) {
    shadowCache = renderer?._cacheShadowNodes || null
    const dummyMap = makeSurveyDummyMap()
    const sample = { receiveShadow: false }
    sample.receiveShadow = true
    return dummyMap
  }
  async function preparePass() {}
  async function install(item, tier) {
    const detailMaxRes = isWebGPU ? 2048 : 4096
    const loadOpts = tier === 'detail' ? (isWebGPU ? { maxResolution: detailMaxRes, noMipmaps: true } : null) : baseLoadOpts
    return loadOpts
  }
  return { ensureWebGpuProtos, cloneSurveyMat, shell, prepare, preparePass, install }
}\n`,
    'arena/compute-fx.mjs': `export function createComputeFx() {
  function update(renderer, dt) {
    if (!hasPending && simTime >= liveUntilTime) {
      mesh.visible = false
      return
    }
    mesh.visible = true
    if (renderer && typeof renderer.compute === 'function') renderer.compute(computeNode)
  }
  return { update }
}\n`,
    'arena/webgl-context.mjs': 'export function resolveRendererOptions() { return { desynchronized: true } }\n',
    'arena/whats-new.mjs': "export async function open() { return import('./release-notes.mjs') }\n",
    'arena/release-notes-meta.mjs': "export const LATEST_RELEASE_ID = 'v1'\n",
    'arena/locale-translate.mjs': "import { getLoadedDict } from './locale-loader.mjs'; export function translate() { return getLoadedDict() }\n",
    'arena/locale-loader.mjs': "export function loadLocale(c) { return c === 'ja' ? import('./locale-dict-ja.mjs') : null }\n",
    'arena/city-data-codec.mjs': 'export function decodeCity() { return viewTypedArray() }\n',
    'arena/pack.mjs': `import { packCityData } from './city-data-pack.mjs'
export const cfg = { splitting: true, packCityData }
const critical = ['arena/airspace.mjs', 'three.webgpu.js', 'three.tsl.js']
const tag = href => '<link rel="modulepreload" href="' + href + '">'
export { critical, tag }\n`,
    'arena/net.mjs': 'export function connect({ binary }) { const useBinary = binary !== false; const serverHz = 60; return { useBinary, serverHz } }\n',
    'arena/lens.mjs': 'export function setRenderScale(next) { return next }\n',
    'arena/network-binary-ow.mjs': 'export function encodeOpenWorldFrame({ slices }) { return slices.length }\n',
    'arena/world-interest.mjs': 'export function broadcast(players) { return prepareC2State(players) }\n',
    'arena/water-mirror.mjs': 'function walkVisible(child) { if (!child.isBone) return }\n',
    'arena/sim-wasm-host.mjs': `const buf = wasm.memory.buffer
Object.defineProperty(pod, 'targetObj', { value: t, enumerable: false })
Object.defineProperty(pod, 'cycleTracker', { value: c, enumerable: false })
surfaceContact(state, _prev, _end, now, obs)\n`,
    'arena/locale-dict-zh.mjs': "export const ZH = { 'Play': '開始', 'Exit': '離開' }\n",
    'arena/fx-flight.mjs': `const SHIELD_CAP = 24, MAX_REMOTE_JETS = 12, MAX_SEATS = 100
mesh.setColorAt(0, color)
if (mesh.userData?._wgInstStorage) uploadRange(mesh.userData._wgInstStorage, count * 16)
else uploadRange(mesh.instanceMatrix, count * 16)
if (mesh.userData?._wgInstColorStorage) uploadRange(mesh.userData._wgInstColorStorage, count * 3)
else uploadRange(mesh.instanceColor, count * 3)\n`,
    'arena/fx-afterburn.mjs': 'if (mesh.userData?._wgInstStorage) uploadRange(mesh.userData._wgInstStorage, count * 16); else uploadRange(mesh.instanceMatrix, count * 16)\n',
    'arena/tram-cars.mjs': 'if (mesh.userData?._wgInstStorage) uploadRange(mesh.userData._wgInstStorage, count * 16); else uploadRange(mesh.instanceMatrix, count * 16)\n',
    'arena/roads-vehicles.mjs': 'if (batch.userData?._wgInstStorage) syncAttr(batch.userData._wgInstStorage, batch.count); else syncAttr(batch.instanceMatrix, batch.count)\n',
    'arena/roads-fleet.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/roads-coat.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/shore-crown.mjs': 'near.setColorAt(0, new Color()); if (near.userData?._wgInstStorage) uploadRange(near.userData._wgInstStorage, near.count * 16); else uploadRange(near.instanceMatrix, near.count * 16)\n',
    'arena/mooring.mjs': 'm.setColorAt(0, new Color())\n',
    'arena/boats.mjs': 'mesh.setColorAt(i, WHITE)\n',
    'arena/contact.mjs': 'patches.instanceColor = new InstancedBufferAttribute(arr, 3); if (patches.userData?._wgInstStorage) uploadRange(patches.userData._wgInstStorage, i * 16); else uploadRange(patches.instanceMatrix, i * 16)\n',
    'arena/formation.mjs': 'export function buildSilhouetteGeometry() {} const RIG_BUDGET = [12, 18, 24], PROXY_CAP = 100; const extra = assets.slice(1); mesh.instanceColor = new InstancedBufferAttribute(arr, 3); uploadRange(mesh.instanceMatrix, count * 16); if (mesh.userData?._wgInstColorStorage) uploadRange(mesh.userData._wgInstColorStorage, count * 3); else uploadRange(mesh.instanceColor, count * 3)\n',
    'photons.js': 'if (sheetMesh.userData?._wgInstStorage) uploadRange(sheetMesh.userData._wgInstStorage, active * 16); else uploadRange(sheetMesh.instanceMatrix, active * 16)\n',
    'arena/weapon-blend.mjs': 'let bodyWorldReady = false; const ensureBodyWorld = () => { bodyWorldReady = true }\n',
    'units/demo/unit.spec.json': JSON.stringify({
      schemaVersion: 2,
      unitId: 0,
      slug: 'demo',
      locales: {
        en: { name: 'Demo', shortTag: 'DM' },
        'zh-HK': { name: '示範', shortTag: 'DM' },
        'zh-TW': { name: '示範', shortTag: 'DM' },
        'zh-CN': { name: '示范', shortTag: 'DM' },
        ja: { name: 'デモ', shortTag: 'DM' },
        ko: { name: '데모', shortTag: 'DM' },
        th: { name: 'เดโม', shortTag: 'DM' },
      },
      sockets: { eye1P: 'Eye1P', gripR: 'GripR', gripL: 'GripL', forearmMountL: 'ForearmMountL', damageVents: ['DamageVent0'] },
      hideIn1P: ['Head'],
      attachmentStates: { 'standard:slot1': { Rifle: 'GripR' } },
      damageModel: { tiers: [{ hpBelow: 1.01 }, { hpBelow: 0.35, sparks: true, smoke: true }] },
      reactions: { flinchDeg: 6.5, flinchSec: 0.11 },
      statusProfiles: { OVERDRIVE: { intensity: 0.8 } },
      actionTimeline: {
        rifle: { clip: 'rifle', windupFrames: 0, activeHitWindow: [0, 4], cancelWindow: [4, 12], lungeImpulse: 0, downValue: 18, hitStopMs: 0, vfxCueFrame: 0, audioCueFrame: 0 },
      },
    }),
  }
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), content)
  }
  return dir
}

test('live repository passes all static performance & historical invariants in <200ms', () => {
  const started = performance.now()
  const res = runPerfInvariantChecks(REPO_ROOT)
  const elapsedMs = performance.now() - started
  assert.ok(elapsedMs < 200, `perf:static exceeded 200ms budget (${elapsedMs.toFixed(1)}ms)`)
  assert.equal(res.ok, true, JSON.stringify(res.failures, null, 2))
  assert.ok(res.checks.length >= 45)
})

test('stripJsComments preserves strings while removing line and block comments', () => {
  const out = stripJsComments(`const a = "keep // comment"; // drop shadowBlur\n/* drop\nshadowBlur */ const b = 'ok /* no */'`)
  assert.ok(out.includes('"keep // comment"'))
  assert.ok(out.includes("'ok /* no */'"))
  assert.equal(/\bshadowBlur\b/.test(out), false)
})

test('extractFunctionBody isolates exact function block', () => {
  const body = extractFunctionBody(`function a() { new Set() }\nexport function encodeOpenWorldFrame({ x = { a: 1 } }) { return x }`, 'encodeOpenWorldFrame')
  assert.equal(body, '{ return x }')
})

test('findDuplicateObjectKeys detects duplicate locale keys and ignores unique dicts', () => {
  const dupes = findDuplicateObjectKeys(`export const D = {\n  'Fire': '開火',\n  'Guard': '防禦',\n  'Fire': '射擊'\n}`)
  assert.deepEqual(dupes, [{ exportName: 'D', key: 'Fire' }])
  assert.deepEqual(findDuplicateObjectKeys(`export const A = { 'x': 1 }\nexport const B = { 'x': 2 }`), [])
})

test('synthetic regressions fail closed for each critical invariant category', () => {
  const dir = makeFixtureRepo()
  try {
    assert.equal(runPerfInvariantChecks(dir).ok, true)

    // 0. v1.32 Peak freeze chain: empty draw range past the index buffer, NaN normalize, unsealed release
    // Also verify Phase 2 Cartridge guards fail closed
    fs.writeFileSync(path.join(dir, 'arena/bad-unit.mjs'), 'export const f = p => p.unit === 2\n')
    assert.ok(runPerfInvariantChecks(dir).failures.some(f => f.id === 'no-hardcoded-unit-branches'))
    fs.rmSync(path.join(dir, 'arena/bad-unit.mjs'))
    fs.writeFileSync(path.join(dir, 'arena/bad-trio-imp.mjs'), "import { x } from '../trio/destiny.js'\nexport { x }\n")
    assert.ok(runPerfInvariantChecks(dir).failures.some(f => f.id === 'no-arena-trio-js-imports'))
    fs.rmSync(path.join(dir, 'arena/bad-trio-imp.mjs'))
    fs.mkdirSync(path.join(dir, 'units/bad'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'units/bad/unit.spec.json'), JSON.stringify({ schemaVersion: 1 }))
    assert.ok(runPerfInvariantChecks(dir).failures.some(f => f.id === 'cartridge-socket-and-timeline-contract'))
    fs.rmSync(path.join(dir, 'units/bad'), { recursive: true, force: true })

    fs.writeFileSync(path.join(dir, 'arena/survey-range.mjs'), 'export function limitDistrictDraw(mesh) { const from=Math.max(start,a/6*pageSize); g.setDrawRange(from,0) }\n')
    let peakRes = runPerfInvariantChecks(dir)
    assert.ok(peakRes.failures.some(f => f.id === 'webgpu-peak-freeze-guards'))
    fs.writeFileSync(path.join(dir, 'arena/survey-range.mjs'), 'export function limitDistrictDraw(mesh) { if(a>b) { g.setDrawRange(start,0); return } }\n')
    assert.equal(runPerfInvariantChecks(dir).ok, true)
    fs.writeFileSync(path.join(dir, 'arena/survey-light.mjs'), 'const t = TSL.normalize(TSL.vec2(n.z, n.x.negate()))\n')
    peakRes = runPerfInvariantChecks(dir)
    assert.ok(peakRes.failures.some(f => f.id === 'webgpu-peak-freeze-guards'))
    fs.rmSync(path.join(dir, 'arena/survey-light.mjs'))
    fs.rmSync(path.join(dir, 'arena/survey-range.mjs'))
    fs.writeFileSync(path.join(dir, 'arena/lm-materials.mjs'), 'const axis = TSL.select(horiz, TSL.vec3(1,0,0), TSL.normalize(TSL.vec3(outward.z, 0, outward.x.negate())))\n')
    peakRes = runPerfInvariantChecks(dir)
    assert.ok(peakRes.failures.some(f => f.id === 'webgpu-peak-freeze-guards'))
    fs.rmSync(path.join(dir, 'arena/lm-materials.mjs'))
    fs.writeFileSync(path.join(dir, 'arena/renderer-backend.mjs'), 'export async function createArenaRenderer() { return {} }\n')
    peakRes = runPerfInvariantChecks(dir)
    assert.ok(peakRes.failures.some(f => f.id === 'webgpu-peak-freeze-guards'))
    fs.rmSync(path.join(dir, 'arena/renderer-backend.mjs'))
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'scripts/perf-gate.mjs'), 'async function runWebKitSpecDrill() { const mobilePeakRoute = 1, zeroSizeBuffers = 0; return mobilePeakRoute + zeroSizeBuffers }\n')
    peakRes = runPerfInvariantChecks(dir)
    assert.ok(peakRes.failures.some(f => f.id === 'webgpu-peak-freeze-guards'))
    fs.rmSync(path.join(dir, 'scripts/perf-gate.mjs'))

    // 1. shadowBlur reintroduced in HUD
    fs.writeFileSync(path.join(dir, 'arena/hud.mjs'), 'export function draw(ctx) { ctx.shadowBlur = 12 }\n')
    let res = runPerfInvariantChecks(dir)
    assert.equal(res.ok, false)
    assert.ok(res.failures.some(f => f.id === 'hud-no-shadow-blur'))
    fs.writeFileSync(path.join(dir, 'arena/hud.mjs'), '// shadowBlur comment is fine\nexport function draw() {}\n')

    // 1b. Geometric pilot proxy reintroduced in arena/formation.mjs
    fs.writeFileSync(path.join(dir, 'arena/formation.mjs'), 'export function buildSilhouetteGeometry() {} const geo = new OctahedronGeometry(1.15, 0); const RIG_BUDGET = [12, 18, 24], PROXY_CAP = 100; mesh.instanceColor = new InstancedBufferAttribute(arr, 3)\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'aaa-no-geometric-pilot-proxies'))
    fs.writeFileSync(path.join(dir, 'arena/formation.mjs'), 'export function buildSilhouetteGeometry() {} const RIG_BUDGET = [12, 18, 24], PROXY_CAP = 100; const extra = assets.slice(1); mesh.instanceColor = new InstancedBufferAttribute(arr, 3)\n')

    // 1c. Sub-CSS Minecraft resolution crush or floating Kowloon estates reintroduced
    fs.writeFileSync(path.join(dir, 'arena/lens.mjs'), 'export function setRenderScale(next) { const tw = q === 0 ? w * .75 : w; return tw + next }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'aaa-crisp-mobile-resolution-and-grounded-hills'))
    fs.writeFileSync(path.join(dir, 'arena/lens.mjs'), 'export function setRenderScale(next) { return next }\n')
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Kowloon and outlying ridges"]); export const MOBILE_SKYLINE_SHELL_RATIO = 0.68\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'aaa-crisp-mobile-resolution-and-grounded-hills'))
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"]); export const MOBILE_SKYLINE_SHELL_RATIO = 0.68\n')

    // 1d. Layer 1 (2027 WebGPU): all 7 new anti-regression checks fail closed
    // 1d-1: MOBILE_SKYLINE_SHELL_RATIO < 0.65
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"]); export const MOBILE_SKYLINE_SHELL_RATIO = 0.28\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-mobile-skyline-shell-ratio'))
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"]); export const MOBILE_SKYLINE_SHELL_RATIO = 0.68\n')

    // 1d-2: Full Float32 vertex expansion in tsl-helpers / survey-header / survey-worker-entry
    fs.writeFileSync(path.join(dir, 'arena/tsl-helpers.mjs'), 'export function upgradeGeometryForWebGPU(g) { const toInterleave = []; const readIntoFloat = () => new Float32Array(12); return toInterleave && readIntoFloat() && g }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-compact-vertex-formats'))
    fs.writeFileSync(path.join(dir, 'arena/tsl-helpers.mjs'), 'const NORMALIZED_FAMILY_META = new Map(); function packNormalizedGroup(rt, g) { return new rt.WebGPU.BufferAttribute(new Uint8Array(4), 4, true) } export function upgradeGeometryForWebGPU(geometry) { const meta = NORMALIZED_FAMILY_META.get(Uint8Array); packNormalizedGroup(rt, geometry, meta); return geometry }\n')

    fs.writeFileSync(path.join(dir, 'arena/survey-header.mjs'), 'export function promoteSurveyWebGPUSlab(h) { const vertFloats = vertices * 10; const invU16 = 1 / 65535; return { vertFloats, invU16 } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-compact-vertex-formats'))
    fs.writeFileSync(path.join(dir, 'arena/survey-header.mjs'), 'export function promoteSurveyWebGPUSlab() { return { posUvArray: new Uint16Array(6), normArray: new Int8Array(4) } }\n')

    fs.writeFileSync(path.join(dir, 'arena/survey-worker-entry.mjs'), 'export function run(wg) { port.postMessage({ ok: true, webgpuPromoted: true, slab: wg.slab }) }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-compact-vertex-formats'))
    fs.writeFileSync(path.join(dir, 'arena/survey-worker-entry.mjs'), 'export function run(wg) { port.postMessage({ ok: true, webgpuCompact: true, slab: wg.slab }) }\n')

    // 1d-3: WebGPU skipping releaseStaticSceneCpuMemory in airspace.mjs
    const origAir = fs.readFileSync(path.join(dir, 'arena/airspace.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/airspace.mjs'), origAir.replace(
      'releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic: q <= 1, renderer })',
      'if (!isWebGPU) { releaseStaticSceneCpuMemory(scene, { releaseHiddenStatic: q <= 1 }) }',
    ))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-release-static-cpu-memory'))
    assert.equal(isInsideIfGuard('if (!isWebGPU) { if (coarse) { call() } }', 32, /!\s*isWebGPU\b/), true)
    assert.equal(isInsideIfGuard('if (!isWebGPU) { a() } else { call() }', 31, /!\s*isWebGPU\b/), false)
    fs.writeFileSync(path.join(dir, 'arena/airspace.mjs'), origAir)

    // 1d-4: Missing 0-particle short-circuit in compute-fx.mjs
    const origFx = fs.readFileSync(path.join(dir, 'arena/compute-fx.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/compute-fx.mjs'), 'export function createComputeFx() { function update(renderer) { renderer.compute(computeNode) } return { update } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-compute-fx-zero-shortcircuit'))
    fs.writeFileSync(path.join(dir, 'arena/compute-fx.mjs'), origFx)

    // 1d-5: Un-ranged _wgInstStorage.needsUpdate = true & duplicate WebGPU instanced upload
    const origTram = fs.readFileSync(path.join(dir, 'arena/tram-cars.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/tram-cars.mjs'), 'mesh.instanceMatrix.needsUpdate = true\nif (mesh.userData?._wgInstStorage) mesh.userData._wgInstStorage.needsUpdate = true\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-instanced-upload-dedup-and-range'))
    fs.writeFileSync(path.join(dir, 'arena/tram-cars.mjs'), origTram)

    const origFlight = fs.readFileSync(path.join(dir, 'arena/fx-flight.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/fx-flight.mjs'), 'const SHIELD_CAP = 24, MAX_REMOTE_JETS = 12, MAX_SEATS = 100; mesh.setColorAt(0, color); uploadRange(mesh.instanceMatrix, count * 16)\nif (mesh.userData?._wgInstStorage) uploadRange(mesh.userData._wgInstStorage, count * 16)\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-instanced-upload-dedup-and-range'))
    fs.writeFileSync(path.join(dir, 'arena/fx-flight.mjs'), origFlight)

    // 1d-6: Missing WebGPU modulepreload in pack.mjs & serialized rig0 fetch after createArenaRenderer()
    const origPack = fs.readFileSync(path.join(dir, 'arena/pack.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/pack.mjs'), "import { packCityData } from './city-data-pack.mjs'; export const cfg = { splitting: true, packCityData }\n")
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-parallel-cold-boot-preload'))
    fs.writeFileSync(path.join(dir, 'arena/pack.mjs'), origPack)

    fs.writeFileSync(path.join(dir, 'arena/airspace.mjs'), origAir.replace(
      'const rig0Promise = paths.rigs?.[0] ? readRig(paths.rigs[0]) : null\n  const backend = await createArenaRenderer(canvas, resolveRendererOptions({ coarseMobile, lowGpu }))',
      'const backend = await createArenaRenderer(canvas, resolveRendererOptions({ coarseMobile, lowGpu }))\n  const rig0Promise = paths.rigs?.[0] ? readRig(paths.rigs[0]) : null',
    ))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-parallel-cold-boot-preload'))
    fs.writeFileSync(path.join(dir, 'arena/airspace.mjs'), origAir)

    // 1d-7: TSL onUpdate/onRenderUpdate polling closures & bloom _blurTex BindGroup churn
    fs.writeFileSync(path.join(dir, 'arena/water.mjs'), 'node.onRenderUpdate(() => holder.value)\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-no-tsl-polling-closures'))
    fs.writeFileSync(path.join(dir, 'arena/water.mjs'), 'export function updateWater(u, v) { u.value = v }\n')

    fs.writeFileSync(path.join(dir, 'arena/lens-tsl.mjs'), 'export function lensTSL() { this._blurTex.value = pass.texture }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-no-tsl-polling-closures'))
    fs.writeFileSync(path.join(dir, 'arena/lens-tsl.mjs'), 'export function lensTSL() { return { nearHMat: {}, nearVMat: {}, farHMat: {}, farVMat: {} } }\n')

    // 1d-8: Round 2 survey cloneSurveyMat missing emissiveNode/alphaTest & dummy atlas LinearFilter+SRGBColorSpace
    const origDist = fs.readFileSync(path.join(dir, 'arena/survey-districts.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('mat.emissiveNode = proto.emissiveNode', '// dropped'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-clone-and-dummy-parity'))

    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('mat.alphaTest = proto.alphaTest', '// dropped'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-clone-and-dummy-parity'))

    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('map.colorSpace = SRGBColorSpace', '// missing srgb'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-clone-and-dummy-parity'))

    // 1d-9: Round 2 WebGPU survey 4096 detail atlas or webgpuMobile-only base noMipmaps
    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('const baseLoadOpts = isWebGPU ? { noMipmaps: true } : null', 'const baseLoadOpts = webgpuMobile ? { noMipmaps: true } : null'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-2048-nomip-budget'))

    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('const detailMaxRes = isWebGPU ? 2048 : 4096', 'const detailMaxRes = (coarseMobile || quality <= 1 || inClash) ? 2048 : 4096'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-2048-nomip-budget'))

    // 1d-10: Oracle 4 repo-wide NodeMaterial .clone() safety, alphaTest _cacheShadowNodes, 1x1 DataTexture LinearFilter, and lens-tsl MSAA rebuild
    fs.writeFileSync(path.join(dir, 'arena/bad-clone.mjs'), 'export function mk(protoMat) { const m = new MeshLambertNodeMaterial(); return protoMat.clone() }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-nodematerial-clone-safety'))
    fs.rmSync(path.join(dir, 'arena/bad-clone.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist.replace('_cacheShadowNodes', '_unusedCache'))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-alphatest-nodematerial-shadow-cache'))
    fs.writeFileSync(path.join(dir, 'arena/survey-districts.mjs'), origDist)

    fs.writeFileSync(path.join(dir, 'arena/bad-dummy.mjs'), 'export function mk(WebGPU, TSL) { const d = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); d.needsUpdate = true; return TSL.texture(d) }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-dummy-datatexture-filter-parity'))
    fs.rmSync(path.join(dir, 'arena/bad-dummy.mjs'))

    const origLensTsl = fs.readFileSync(path.join(dir, 'arena/lens-tsl.mjs'), 'utf8')
    fs.writeFileSync(path.join(dir, 'arena/lens-tsl.mjs'), 'export function lensTSL() { function desiredSceneSamples(q) { return q >= 2 ? 4 : 0 } function ensurePipeline() { return {} } return { desiredSceneSamples, ensurePipeline } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-lens-msaa-pipeline-rebuild'))
    fs.writeFileSync(path.join(dir, 'arena/lens-tsl.mjs'), origLensTsl)

    // 1d-11: Oracle 4 repo-wide vertexColor() * vertexColor() double-multiply black-mesh check
    fs.writeFileSync(path.join(dir, 'arena/bad-decorator.mjs'), 'export function paint(material, TSL) { material.colorNode = TSL.vertexColor().rgb; return material }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-no-vertexcolor-double-multiply'))
    fs.writeFileSync(path.join(dir, 'arena/bad-decorator.mjs'), 'export function paint(material, TSL) { material.vertexColors = false; material.colorNode = TSL.vertexColor().rgb; return material }\n')
    res = runPerfInvariantChecks(dir)
    assert.equal(res.failures.some(f => f.id === 'webgpu-no-vertexcolor-double-multiply'), false)
    fs.rmSync(path.join(dir, 'arena/bad-decorator.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/bad-vc-ctor.mjs'), 'export function mk(WebGPU, TSL) { const m = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true }); m.colorNode = TSL.vertexColor().rgb; return m }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-no-vertexcolor-double-multiply'))
    fs.rmSync(path.join(dir, 'arena/bad-vc-ctor.mjs'))

    // 2. Banned procedural primitive in armament-optics.mjs
    fs.writeFileSync(path.join(dir, 'arena/armament-optics.mjs'), 'export function x() { return new ConeGeometry(1, 2) }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'studio-assets-batched-optics'))
    fs.writeFileSync(path.join(dir, 'arena/armament-optics.mjs'), 'export function x() {}\n')

    // 3. prewarmScene in main.mjs & sync renderer.compile in pumpFrame
    fs.writeFileSync(path.join(dir, 'arena/main.mjs'), 'perfBudget.prewarmScene(scene, cam); prewarmStaticProps(); prewarmDynamicDestructibles(); prewarmRoadCraters(); prewarmAudioPatches(); prewarmCombatAudioPatches()\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'no-sync-shader-compile'))
    fs.writeFileSync(path.join(dir, 'arena/main.mjs'), 'export function boot() {}\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'prewarm-sim-destructibles'))
    fs.writeFileSync(path.join(dir, 'arena/main.mjs'), 'export function boot() { prewarmStaticProps(); prewarmDynamicDestructibles(); prewarmRoadCraters(); prewarmAudioPatches(); prewarmCombatAudioPatches() }\n')

    fs.writeFileSync(path.join(dir, 'arena/perf-budget.mjs'), 'function pumpFrame() { renderer.compile(s, c) }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'no-sync-shader-compile'))
    fs.writeFileSync(path.join(dir, 'arena/perf-budget.mjs'), 'function pumpFrame() { if (renderer.compileAsync) warmup.tick() }\n')

    // 4. new Set() inside encodeOpenWorldFrame
    fs.writeFileSync(path.join(dir, 'arena/network-binary-ow.mjs'), 'export function encodeOpenWorldFrame() { const s = new Set(); return s.size }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'zero-alloc-network-hotpath'))
    fs.writeFileSync(path.join(dir, 'arena/network-binary-ow.mjs'), 'export function encodeOpenWorldFrame() { return 0 }\n')

    // 5. Duplicate locale key
    fs.writeFileSync(path.join(dir, 'arena/locale-dict-zh.mjs'), "export const ZH = { 'A': '1', 'A': '2' }\n")
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'locale-no-duplicate-keys'))
    fs.writeFileSync(path.join(dir, 'arena/locale-dict-zh.mjs'), "export const ZH = { 'A': '1' }\n")

    // 6. Phase 1-4 static invariants fail closed
    fs.writeFileSync(path.join(dir, 'arena/whats-new.mjs'), "import { RELEASE_NOTES } from './release-notes.mjs'\n")
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'lazy-release-notes-import'))
    fs.writeFileSync(path.join(dir, 'arena/whats-new.mjs'), "export async function open() { return import('./release-notes.mjs') }\n")

    fs.writeFileSync(path.join(dir, 'arena/net.mjs'), 'export function connect() { const useBinary = false; const serverHz = 30; return { useBinary, serverHz } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'arena-60hz-binary-default'))
    fs.writeFileSync(path.join(dir, 'arena/net.mjs'), 'export function connect({ binary }) { const useBinary = binary !== false; const serverHz = 60; return { useBinary, serverHz } }\n')

    // 6b. 120Hz writeBuffer / Safari scheduler.yield / profiler sortScratch / collapse PSO / replay NaN guards fail closed
    fs.writeFileSync(path.join(dir, 'arena/renderer-backend.mjs'), 'export function createArenaRenderer() { const a = renderer._attributes; if (data.version >= bufferAttribute.version) return; a.__sdgVersionGated = true }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-120hz-writebuffer-shadow-replay-guards' && f.detail.includes('ensureFastSchedulerYield')))
    fs.rmSync(path.join(dir, 'arena/renderer-backend.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/frame-profiler.mjs'), 'export function createFrameProfiler() { function insertWorst() { copyHitch(scratchHitch, a) } return { insertWorst } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-120hz-writebuffer-shadow-replay-guards'))
    fs.rmSync(path.join(dir, 'arena/frame-profiler.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/survey-fall.mjs'), 'export function fallingSurvey() { paint.dropBase = 0; paint.dropCount = 0; function prepare(s) { s.add(new Mesh()) } return { prepare } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-120hz-writebuffer-shadow-replay-guards'))
    fs.rmSync(path.join(dir, 'arena/survey-fall.mjs'))

    // 6c. InstancedMesh vertexNode using _wgInstStorage + positionLocal fails closed
    fs.writeFileSync(
      path.join(dir, 'arena/bad-inst-vn.mjs'),
      'export function mk(TSL, WebGPU, m) { m.vertexNode = TSL.Fn((b) => { const st = b.object.userData._wgInstStorage || (b.object.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(b.object.instanceMatrix.array, 16)); return TSL.storage(st, "mat4", 2).element(TSL.instanceIndex).mul(TSL.vec4(TSL.positionLocal, 1)) })(); }\n',
    )
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-instanced-vertexnode-position-geometry'))
    fs.writeFileSync(
      path.join(dir, 'arena/bad-inst-vn.mjs'),
      'export function mk(TSL, WebGPU, m) { m.vertexNode = TSL.Fn((b) => { const st = b.object.userData._wgInstStorage || (b.object.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(b.object.instanceMatrix.array, 16)); return TSL.storage(st, "mat4", 2).element(TSL.instanceIndex).mul(TSL.vec4(TSL.positionGeometry, 1)) })(); }\n',
    )
    res = runPerfInvariantChecks(dir)
    assert.equal(res.failures.some(f => f.id === 'webgpu-instanced-vertexnode-position-geometry'), false)
    fs.rmSync(path.join(dir, 'arena/bad-inst-vn.mjs'))

    // 6d. All-spec perf bench baseline lint fails closed if laptop, mobile-ios-safari, mobile-chrome, or webkit is omitted
    fs.writeFileSync(path.join(dir, 'perf-budgets.json'), JSON.stringify({
      version: 2,
      requiredSpecClasses: ['desktop', 'mobile-chrome'],
      requiredBrowserEngines: ['chromium'],
      target120Hz: { specs: ['desktop1440p'] },
      scenarios: {
        desktopDrill: { specClass: 'desktop', browserEngine: 'chromium', maxFreezes120: 0, maxHitches50: 0, maxGpuDriverStalls50: 0 },
      },
    }))
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'all-spec-perf-bench-baseline-lint' && f.detail.includes('laptop') && f.detail.includes('mobile-ios-safari') && f.detail.includes('webkit')))
    fs.rmSync(path.join(dir, 'perf-budgets.json'))

    // 6e. Duplicate materialReference('map', 'texture') in survey-light.mjs fails closed
    fs.writeFileSync(
      path.join(dir, 'arena/survey-light.mjs'),
      "export function districtWeather(TSL) { const a = TSL.materialReference('map', 'texture'); const b = TSL.materialReference('map', 'texture'); return [a, b] }\n",
    )
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'webgpu-survey-single-map-reference'))
    fs.rmSync(path.join(dir, 'arena/survey-light.mjs'))

    // 6f. v1.36 repeat perf lesson guards fail closed (TempNode, r188 .update.bind, LRU softMb, Cartridge alloc)
    fs.writeFileSync(path.join(dir, 'arena/bad-r188.mjs'), 'export class Foo extends WebGPU.TempNode {}\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'v136-repeat-perf-lesson-guards' && f.detail.includes('TempNode')))
    fs.writeFileSync(path.join(dir, 'arena/bad-r188.mjs'), 'export function mk(n) { const prev = n.update.bind(n); return prev }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'v136-repeat-perf-lesson-guards' && f.detail.includes('Abstract function')))
    fs.rmSync(path.join(dir, 'arena/bad-r188.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/client-autofit.mjs'), 'export function selectClientProfile() { return { rigSoftGpuMb: isIos ? 215 : 340 } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'v136-repeat-perf-lesson-guards' && f.detail.includes('rigSoftGpuMb')))
    fs.rmSync(path.join(dir, 'arena/client-autofit.mjs'))

    fs.writeFileSync(path.join(dir, 'arena/cartridge-player.mjs'), 'export function createCartridgePlayer() { function animate() { rig.mesh.userData.gear = { id: 1 }; pickClip(["idle"]) } return { animate } }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'v136-repeat-perf-lesson-guards' && f.detail.includes('userData.gear') && f.detail.includes('pickClip')))
    fs.rmSync(path.join(dir, 'arena/cartridge-player.mjs'))

    // 7. Staged public-repo hygiene catches node_modules & private user paths
    const leakPath = '/' + 'Users/dev/secret'
    fs.writeFileSync(path.join(dir, 'arena/leak.mjs'), `export const p = '${leakPath}'\n`)
    res = runPerfInvariantChecks(dir, { checkStaged: true, stagedFiles: ['node_modules/foo/bar.js', 'arena/leak.mjs'] })
    assert.equal(res.ok, false)
    assert.ok(res.failures.some(f => f.id === 'public-repo-hygiene' && f.detail.includes('node_modules') && f.detail.includes('private user path')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
