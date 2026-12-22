import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  extractFunctionBody,
  findDuplicateObjectKeys,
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
    'arena/model.mjs': 'mesh.userData.reflectionGeometry = asset.lod[2]; mesh.onBeforeShadow = () => {}; mesh.onAfterShadow = () => {}\n',
    'arena/airspace.mjs': "renderer.debug.checkShaderErrors = false; resolveRendererOptions({ coarseMobile, lowGpu }); createDrsController({ coarseMobile, maxTargetHz }); optics.setRenderScale(1); const W=['Combat fragments','Masonry dust','Rubble mounds']; obj.name?.startsWith('Falling ')\n",
    'arena/gpu-pacer.mjs': 'export const HZ = [60, 90, 120, 144, 165, 240]; export function createDrsController({ coarseMobile = false, minPixelRatio = coarseMobile ? 1.0 : 0.85 } = {}) { let vsync30Streak = 0; return { setMaxTargetHz() {}, vsync30Streak, minPixelRatio } }\n',
    'arena/quality-policy.mjs': 'export function pixelBudget(q, coarse) { return coarse ? { limit: 0.85e6, ratio: 1.1 } : { limit: 0.85e6, ratio: 1 } } export function stepQualityBudget(s) { s.vsync30 = 0; return s.q }\n',
    'arena/texture-memory.mjs': 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"])\n',
    'arena/webgl-context.mjs': 'export function resolveRendererOptions() { return { desynchronized: true } }\n',
    'arena/whats-new.mjs': "export async function open() { return import('./release-notes.mjs') }\n",
    'arena/release-notes-meta.mjs': "export const LATEST_RELEASE_ID = 'v1'\n",
    'arena/locale-translate.mjs': "import { getLoadedDict } from './locale-loader.mjs'; export function translate() { return getLoadedDict() }\n",
    'arena/locale-loader.mjs': "export function loadLocale(c) { return c === 'ja' ? import('./locale-dict-ja.mjs') : null }\n",
    'arena/city-data-codec.mjs': 'export function decodeCity() { return viewTypedArray() }\n',
    'arena/pack.mjs': "import { packCityData } from './city-data-pack.mjs'; export const cfg = { splitting: true, packCityData }\n",
    'arena/net.mjs': 'export function connect({ binary }) { const useBinary = binary !== false; const serverHz = 60; return { useBinary, serverHz } }\n',
    'arena/lens.mjs': 'export function setRenderScale(next) { return next }\n',
    'arena/network-binary-ow.mjs': 'export function encodeOpenWorldFrame({ slices }) { return slices.length }\n',
    'arena/world-interest.mjs': 'export function broadcast(players) { return prepareC2State(players) }\n',
    'arena/water-mirror.mjs': 'function walkVisible(child) { if (!child.isBone) return }\n',
    'arena/sim-projectiles.mjs': `Object.defineProperty(pod, 'targetObj', { value: t, enumerable: false })
Object.defineProperty(pod, 'cycleTracker', { value: c, enumerable: false })
surfaceContact(state, _prev, _end, now, obs)\n`,
    'arena/locale-dict-zh.mjs': "export const ZH = { 'Play': '開始', 'Exit': '離開' }\n",
    'arena/fx-flight.mjs': 'const SHIELD_CAP = 24, MAX_REMOTE_JETS = 12, MAX_SEATS = 100; mesh.setColorAt(0, color)\n',
    'arena/roads-fleet.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/roads-coat.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/shore-crown.mjs': 'near.setColorAt(0, new Color())\n',
    'arena/mooring.mjs': 'm.setColorAt(0, new Color())\n',
    'arena/boats.mjs': 'mesh.setColorAt(i, WHITE)\n',
    'arena/contact.mjs': 'patches.instanceColor = new InstancedBufferAttribute(arr, 3)\n',
    'arena/formation.mjs': 'export function buildSilhouetteGeometry() {} const RIG_BUDGET = [12, 18, 24], PROXY_CAP = 100; mesh.instanceColor = new InstancedBufferAttribute(arr, 3)\n',
    'arena/weapon-blend.mjs': 'let bodyWorldReady = false; const ensureBodyWorld = () => { bodyWorldReady = true }\n',
  }
  for (const [rel, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, rel), content)
  }
  return dir
}

test('live repository passes all static performance & historical invariants', () => {
  const res = runPerfInvariantChecks(REPO_ROOT)
  assert.equal(res.ok, true, JSON.stringify(res.failures, null, 2))
  assert.ok(res.checks.length >= 19)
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
    fs.writeFileSync(path.join(dir, 'arena/formation.mjs'), 'export function buildSilhouetteGeometry() {} const RIG_BUDGET = [12, 18, 24], PROXY_CAP = 100; mesh.instanceColor = new InstancedBufferAttribute(arr, 3)\n')

    // 1c. Sub-CSS Minecraft resolution crush or floating Kowloon estates reintroduced
    fs.writeFileSync(path.join(dir, 'arena/lens.mjs'), 'export function setRenderScale(next) { const tw = q === 0 ? w * .75 : w; return tw + next }\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'aaa-crisp-mobile-resolution-and-grounded-hills'))
    fs.writeFileSync(path.join(dir, 'arena/lens.mjs'), 'export function setRenderScale(next) { return next }\n')
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Kowloon and outlying ridges"])\n')
    res = runPerfInvariantChecks(dir)
    assert.ok(res.failures.some(f => f.id === 'aaa-crisp-mobile-resolution-and-grounded-hills'))
    fs.writeFileSync(path.join(dir, 'arena/texture-memory.mjs'), 'export const MOBILE_HIDDEN_NAMES = new Set(["Outlying arterial roads"])\n')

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
