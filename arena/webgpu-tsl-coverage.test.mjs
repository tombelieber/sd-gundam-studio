import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const ARENA_DIR = path.resolve('arena')

const IGNORED_FILES = new Set([
  'renderer-backend.mjs',
  'tsl-helpers.mjs',
  'lens-tsl.mjs',
  'compute-fx.mjs',
  'webgpu-core.test.mjs',
  'webgpu-tsl-coverage.test.mjs',
  'tsl-world-a.test.mjs',
  'tsl-world-b.test.mjs',
])

test('100% of arena GLSL ShaderMaterial/RawShaderMaterial/onBeforeCompile files have dual-mode TSL guards', () => {
  const files = fs.readdirSync(ARENA_DIR)
    .filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && !IGNORED_FILES.has(f))
    .sort()

  const legacyOnly = []
  let dualModeCount = 0

  for (const file of files) {
    const src = fs.readFileSync(path.join(ARENA_DIR, file), 'utf8')
    const usesLegacy = /\b(?:new\s+(?:T\.)?(?:Raw)?ShaderMaterial\b|\.onBeforeCompile\s*=)/.test(src)
    if (!usesLegacy) continue
    const hasTslGuard = /(?:__ARENA_WEBGPU_RUNTIME__|isActiveWebGPU|isWebGPURenderer|getTslRuntime|requireTslRuntime|createNodeMaterial|lensTsl|tslRt\s*\()/.test(src)
    if (hasTslGuard) dualModeCount++
    else legacyOnly.push(file)
  }

  assert.ok(dualModeCount >= 65, `Expected >= 65 dual-mode TSL shader files, found ${dualModeCount}`)
  assert.deepEqual(legacyOnly, [], `Found unported legacy-only GLSL files: ${legacyOnly.join(', ')}`)
})

test('airspace.mjs wires WebGPU backend, KTX2, Compute FX, WASM SIMD, and __arenaEngine diagnostics', () => {
  const src = fs.readFileSync(path.join(ARENA_DIR, 'airspace.mjs'), 'utf8')
  for (const token of [
    'createArenaRenderer',
    'loadTextureWithKtx2Fallback',
    'createComputeFx',
    'initWasmAccel',
    'totalTextureVramMb',
    '__arenaEngine',
  ]) {
    assert.ok(src.includes(token), `airspace.mjs must wire ${token}`)
  }
})
