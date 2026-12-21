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
    'arena/airspace.mjs': "renderer.debug.checkShaderErrors = false; createDrsController({ maxTargetHz: 120 }); optics.setRenderScale(1); const W=['Combat fragments','Masonry dust','Rubble mounds']; obj.name?.startsWith('Falling ')\n",
    'arena/lens.mjs': 'export function setRenderScale(next) { return next }\n',
    'arena/network-binary-ow.mjs': 'export function encodeOpenWorldFrame({ slices }) { return slices.length }\n',
    'arena/world-interest.mjs': 'export function broadcast(players) { return prepareC2State(players) }\n',
    'arena/water-mirror.mjs': 'function walkVisible(child) { if (!child.isBone) return }\n',
    'arena/sim-projectiles.mjs': `Object.defineProperty(pod, 'targetObj', { value: t, enumerable: false })
Object.defineProperty(pod, 'cycleTracker', { value: c, enumerable: false })
surfaceContact(state, _prev, _end, now, obs)\n`,
    'arena/locale-dict-zh.mjs': "export const ZH = { 'Play': '開始', 'Exit': '離開' }\n",
    'arena/fx-flight.mjs': 'mesh.setColorAt(0, color)\n',
    'arena/roads-fleet.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/roads-coat.mjs': 'batch.setColorAt(0, new Color())\n',
    'arena/shore-crown.mjs': 'near.setColorAt(0, new Color())\n',
    'arena/mooring.mjs': 'm.setColorAt(0, new Color())\n',
    'arena/boats.mjs': 'mesh.setColorAt(i, WHITE)\n',
    'arena/contact.mjs': 'patches.instanceColor = new InstancedBufferAttribute(arr, 3)\n',
    'arena/formation.mjs': 'mesh.instanceColor = new InstancedBufferAttribute(arr, 3)\n',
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
  assert.ok(res.checks.length >= 11)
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

    // 6. Staged public-repo hygiene catches node_modules & private user paths
    const leakPath = '/' + 'Users/dev/secret'
    fs.writeFileSync(path.join(dir, 'arena/leak.mjs'), `export const p = '${leakPath}'\n`)
    res = runPerfInvariantChecks(dir, { checkStaged: true, stagedFiles: ['node_modules/foo/bar.js', 'arena/leak.mjs'] })
    assert.equal(res.ok, false)
    assert.ok(res.failures.some(f => f.id === 'public-repo-hygiene' && f.detail.includes('node_modules') && f.detail.includes('private user path')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
