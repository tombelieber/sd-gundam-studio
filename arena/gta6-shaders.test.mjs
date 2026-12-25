import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  GLASS_F0,
  QUALITY_GTA6_ULTRA,
  SYMPHONY_OF_LIGHTS_TOWERS,
  WGSL_SHARED_MODULES,
  evalSymphonyLaserSweep
} from './gta6-shaders.mjs'

test('all 3 shared pure WGSL modules exist, balance braces/parens, and expose canonical entrypoints', () => {
  const expectedFns = {
    'shaders/wgsl/parallax_interior.wgsl': ['eval_parallax_interior', 'schlick_fresnel_glass', 'subtropical_weathering_ao'],
    'shaders/wgsl/volumetric_sky.wgsl': ['eval_volumetric_sky'],
    'shaders/wgsl/wet_asphalt_ssr.wgsl': ['eval_wet_asphalt_ssr', 'puddle_mask', 'rain_ripple_normal']
  }
  for (const rel of WGSL_SHARED_MODULES) {
    const src = fs.readFileSync(rel, 'utf8')
    assert.ok(src.length > 500, `${rel} looks unexpectedly short`)
    let braces = 0, parens = 0
    for (const ch of src) {
      if (ch === '{') braces++
      else if (ch === '}') braces--
      else if (ch === '(') parens++
      else if (ch === ')') parens--
      assert.ok(braces >= 0 && parens >= 0, `unbalanced delimiters in ${rel}`)
    }
    assert.equal(braces, 0, `unclosed brace in ${rel}`)
    assert.equal(parens, 0, `unclosed paren in ${rel}`)
    for (const fn of expectedFns[rel]) {
      assert.match(src, new RegExp(`fn\\s+${fn}\\s*\\(`), `missing fn ${fn} in ${rel}`)
    }
  }
})

test('IOR 1.52 Fresnel constant and Symphony of Lights laser sweep behave deterministically', () => {
  assert.equal(QUALITY_GTA6_ULTRA, 3)
  assert.ok(GLASS_F0 > 0.042 && GLASS_F0 < 0.043)
  assert.equal(SYMPHONY_OF_LIGHTS_TOWERS.length, 5)
  assert.equal(evalSymphonyLaserSweep(0, 10, 0).intensity, 0)
  assert.ok(evalSymphonyLaserSweep(0, 10, 1).intensity > 0.9)
})
