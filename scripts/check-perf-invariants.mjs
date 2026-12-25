#!/usr/bin/env node
/**
 * Fail-closed static performance & historical regression invariant gate (<1s).
 * Locks every root cause fixed across v1.9-v1.22 so regressions fail at commit,
 * push, and build time without waiting for manual inspection.
 * Zero external dependencies; Node >= 20 ESM.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const PRIVATE_USER_PATH_RE = new RegExp('/' + 'Users/')
const PRIVATE_BLEND_RE = new RegExp('\\.blend"')

const HOT_HUD_FILES = [
  'arena/hud.mjs',
  'arena/hud-tactical.mjs',
  'arena/instruments.mjs',
  'arena/weapon-readout.mjs',
  'arena/impact-feedback.mjs',
]

const BANNED_OPTICS_PRIMITIVES = [
  'createWolGeo',
  'createDragoonGeo',
  'PlaneGeometry',
  'OctahedronGeometry',
  'ConeGeometry',
  'CylinderGeometry',
]

const BANNED_PILOT_PRIMITIVES = [
  'OctahedronGeometry',
  'SphereGeometry',
  'IcosahedronGeometry',
  'DodecahedronGeometry',
  'TetrahedronGeometry',
  'BoxGeometry',
  'ConeGeometry',
  'CylinderGeometry',
  'PlaneGeometry',
]

const INSTANCED_COLOR_POOLS = [
  'arena/fx-flight.mjs',
  'arena/roads-fleet.mjs',
  'arena/roads-coat.mjs',
  'arena/shore-crown.mjs',
  'arena/mooring.mjs',
  'arena/boats.mjs',
  'arena/contact.mjs',
  'arena/formation.mjs',
]

const WEBGPU_INSTANCED_UPLOAD_FILES = [
  'arena/formation.mjs',
  'arena/fx-flight.mjs',
  'arena/fx-afterburn.mjs',
  'arena/tram-cars.mjs',
  'arena/roads-vehicles.mjs',
  'arena/shore-crown.mjs',
  'arena/contact.mjs',
  'photons.js',
]

const TSL_ZERO_POLL_FILES = [
  'arena/skyline.mjs',
  'arena/atmosphere.mjs',
  'arena/moving-sky.mjs',
  'arena/water.mjs',
  'arena/lens-tsl.mjs',
]

const HYGIENE_SELF_EXEMPT = new Set([
  'publish/build.cjs',
  'scripts/check-perf-invariants.mjs',
  'scripts/check-perf-invariants.test.mjs',
])

// Pre-existing legacy files with 1x1 Uint8Array DataTexture TSL placeholders lacking LinearFilter.
// Strictly shrinking ratchet: ZERO new files may be added; remove entries as files are upgraded.
const LEGACY_UNFILTERED_TSL_DUMMIES = new Set([
  'arena/deck-hull.mjs',
  'arena/deck-surface.mjs',
  'arena/demolition-effects-mesh.mjs',
  'arena/lm-materials.mjs',
  'arena/neon-glass.mjs',
  'arena/neon-spill.mjs',
  'arena/neon-surface.mjs',
  'arena/rain.mjs',
  'arena/roads-coat.mjs',
  'arena/roads-fleet.mjs',
  'arena/roads-furniture.mjs',
  'arena/roads-markings.mjs',
  'arena/roads-shadow.mjs',
  'arena/rubble-mounds.mjs',
  'arena/ruins-light.mjs',
  'arena/terrain-surface.mjs',
  'arena/tsl-helpers.mjs',
  'arena/wakes-brush.mjs',
])

function listArenaSourceFiles(absRoot) {
  const arenaDir = path.join(absRoot, 'arena')
  if (!fs.existsSync(arenaDir)) return []
  const out = []
  for (const name of fs.readdirSync(arenaDir)) {
    if (!name.endsWith('.mjs') || name.endsWith('.test.mjs')) continue
    out.push(`arena/${name}`)
  }
  out.sort()
  return out
}

/**
 * Strip JS line & block comments while preserving string literals, template
 * literals, and newlines (so line numbers stay roughly intact for diagnostics).
 */
let _readCache = null
let _stripCache = null

export function stripJsComments(source) {
  if (_stripCache && _stripCache.has(source)) return _stripCache.get(source)
  const stripped = _stripJsCommentsInner(source)
  if (_stripCache) _stripCache.set(source, stripped)
  return stripped
}

function _stripJsCommentsInner(source) {
  let out = ''
  let i = 0
  let segStart = 0
  const n = source.length
  let quote = 0
  let escaped = false

  while (i < n) {
    const code = source.charCodeAt(i)
    if (quote !== 0) {
      if (escaped) escaped = false
      else if (code === 92 /* \ */) escaped = true
      else if (code === quote) quote = 0
      i++
      continue
    }
    if (code === 47 /* / */ && i + 1 < n) {
      const next = source.charCodeAt(i + 1)
      if (next === 47 /* / */) {
        if (i > segStart) out += source.slice(segStart, i)
        i += 2
        while (i < n && source.charCodeAt(i) !== 10 /* \n */) i++
        segStart = i
        continue
      }
      if (next === 42 /* * */) {
        if (i > segStart) out += source.slice(segStart, i)
        i += 2
        let nl = ''
        while (i < n && !(source.charCodeAt(i) === 42 && source.charCodeAt(i + 1) === 47)) {
          if (source.charCodeAt(i) === 10 /* \n */) nl += '\n'
          i++
        }
        if (nl) out += nl
        i = Math.min(n, i + 2)
        segStart = i
        continue
      }
    }
    if (code === 39 /* ' */ || code === 34 /* " */ || code === 96 /* ` */) {
      quote = code
    }
    i++
  }
  if (segStart === 0) return source
  if (segStart < n) out += source.slice(segStart)
  return out
}

/**
 * Extract the brace-delimited body of a named JS function from comment-stripped source.
 */
export function extractFunctionBody(strippedSource, fnName) {
  const re = new RegExp(`\\bfunction\\s+${fnName}\\s*\\(`)
  const m = re.exec(strippedSource)
  if (!m) return null
  let i = m.index + m[0].length
  let parenDepth = 1
  const n = strippedSource.length
  let quote = ''
  let esc = false
  while (i < n && parenDepth > 0) {
    const ch = strippedSource[i++]
    if (quote) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '(') parenDepth++
    else if (ch === ')') parenDepth--
  }
  while (i < n && /\s/.test(strippedSource[i])) i++
  if (strippedSource[i] !== '{') return null
  const start = i
  let braceDepth = 1
  i++
  while (i < n && braceDepth > 0) {
    const ch = strippedSource[i++]
    if (quote) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '{') braceDepth++
    else if (ch === '}') braceDepth--
  }
  return strippedSource.slice(start, i)
}

/**
 * Walk enclosing `{ ... }` blocks around `targetIndex` in comment-stripped JS
 * and return true if any enclosing `if (...)` header matches `guardRe`.
 */
export function isInsideIfGuard(stripped, targetIndex, guardRe) {
  let quote = ''
  let esc = false
  const openBraces = []
  for (let i = 0; i < targetIndex && i < stripped.length; i++) {
    const ch = stripped[i]
    if (quote) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '{') openBraces.push(i)
    else if (ch === '}') openBraces.pop()
  }
  for (const bracePos of openBraces) {
    let p = bracePos - 1
    while (p >= 0 && /\s/.test(stripped[p])) p--
    if (p < 0 || stripped[p] !== ')') continue
    let pDepth = 1
    const condEnd = p
    p--
    while (p >= 0 && pDepth > 0) {
      const c = stripped[p--]
      if (c === ')') pDepth++
      else if (c === '(') pDepth--
    }
    const condStart = p + 1
    let kwEnd = p
    while (kwEnd >= 0 && /\s/.test(stripped[kwEnd])) kwEnd--
    if (kwEnd >= 1 && stripped.slice(kwEnd - 1, kwEnd + 1) === 'if' && (kwEnd - 2 < 0 || !/[\w$]/.test(stripped[kwEnd - 2]))) {
      const cond = stripped.slice(condStart, condEnd + 1)
      if (guardRe.test(cond)) return true
    }
  }
  return false
}

/**
 * Find duplicate top-level property keys inside exported object literals
 * (`export const NAME = { ... }`) in locale dictionary modules.
 */
export function findDuplicateObjectKeys(source) {
  const stripped = stripJsComments(source)
  const duplicates = []
  const exportRe = /export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*\{/g
  let match
  while ((match = exportRe.exec(stripped)) !== null) {
    const exportName = match[1]
    const seen = new Set()
    let i = match.index + match[0].length
    const n = stripped.length
    let depth = 1
    let expectKey = true

    while (i < n && depth > 0) {
      while (i < n && /\s/.test(stripped[i])) i++
      if (i >= n) break
      const ch = stripped[i]

      if (depth === 1 && expectKey) {
        if (ch === '}') { depth = 0; i++; break }
        if (ch === ',') { i++; continue }
        let key = null
        if (ch === "'" || ch === '"') {
          const q = ch
          i++
          let buf = ''
          while (i < n && stripped[i] !== q) {
            if (stripped[i] === '\\' && i + 1 < n) {
              buf += stripped[i] + stripped[i + 1]
              i += 2
            } else {
              buf += stripped[i++]
            }
          }
          i++ // closing quote
          key = buf
        } else if (/[A-Za-z_$0-9]/.test(ch)) {
          let buf = ''
          while (i < n && /[A-Za-z_$0-9]/.test(stripped[i])) buf += stripped[i++]
          key = buf
        }
        while (i < n && /\s/.test(stripped[i])) i++
        if (key !== null && stripped[i] === ':') {
          if (seen.has(key)) {
            duplicates.push({ exportName, key })
          } else {
            seen.add(key)
          }
          i++ // consume ':'
          expectKey = false
          continue
        }
      }

      if (ch === "'" || ch === '"' || ch === '`') {
        const q = ch
        i++
        while (i < n && stripped[i] !== q) {
          if (stripped[i] === '\\') i += 2
          else i++
        }
        i++
        continue
      }
      if (ch === '{' || ch === '[' || ch === '(') { depth++; i++; continue }
      if (ch === '}' || ch === ']' || ch === ')') { depth--; i++; continue }
      if (depth === 1 && ch === ',') { expectKey = true; i++; continue }
      i++
    }
  }
  return duplicates
}

function readRel(rootDir, relPath) {
  const abs = path.join(rootDir, relPath)
  if (_readCache && _readCache.has(abs)) return _readCache.get(abs)
  let out = null
  try {
    out = fs.readFileSync(abs, 'utf8')
  } catch (err) {
    if (err?.code !== 'ENOENT' && err?.code !== 'EISDIR') throw err
  }
  if (_readCache) _readCache.set(abs, out)
  return out
}

function listStagedFiles(rootDir) {
  const raw = execFileSync(
    'git',
    ['-C', rootDir, 'diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
  return raw ? raw.split('\n').map(s => s.trim()).filter(Boolean) : []
}

function readStagedContent(rootDir, relPath) {
  try {
    return execFileSync('git', ['-C', rootDir, 'show', `:${relPath}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    })
  } catch {
    return readRel(rootDir, relPath)
  }
}

export function runPerfInvariantChecks(rootDir, { checkStaged = false, stagedFiles = null } = {}) {
  const prevCache = _readCache
  const prevStrip = _stripCache
  _readCache = new Map()
  _stripCache = new Map()
  try {
    return _runPerfInvariantChecksInner(rootDir, { checkStaged, stagedFiles })
  } finally {
    _readCache = prevCache
    _stripCache = prevStrip
  }
}

function _runPerfInvariantChecksInner(rootDir, { checkStaged = false, stagedFiles = null } = {}) {
  const absRoot = path.resolve(rootDir)
  const checks = []
  const failures = []

  function record(id, ok, detail = '') {
    checks.push({ id, ok, detail })
    if (!ok) failures.push({ id, detail })
  }

  // 1. Hot 60-120 Hz HUD files must never use canvas shadowBlur
  {
    const hits = []
    for (const rel of HOT_HUD_FILES) {
      const src = readRel(absRoot, rel)
      if (src == null) { hits.push(`${rel} missing`); continue }
      const stripped = stripJsComments(src)
      if (/\bshadowBlur\b/.test(stripped)) hits.push(rel)
    }
    record(
      'hud-no-shadow-blur',
      hits.length === 0,
      hits.length ? `shadowBlur found in hot HUD file(s): ${hits.join(', ')}` : '0 shadowBlur in 5 HUD modules',
    )
  }

  // 2. Studio assets first & batched WOL/DRAGOON optics (never procedural primitives)
  {
    const errs = []
    const opticsSrc = readRel(absRoot, 'arena/armament-optics.mjs')
    if (opticsSrc == null) errs.push('arena/armament-optics.mjs missing')
    else {
      const stripped = stripJsComments(opticsSrc)
      for (const banned of BANNED_OPTICS_PRIMITIVES) {
        if (new RegExp(`\\b${banned}\\b`).test(stripped)) {
          errs.push(`banned primitive ${banned} in arena/armament-optics.mjs`)
        }
      }
    }
    const trimSrc = readRel(absRoot, 'arena/armament-optics-trim.mjs')
    if (trimSrc == null) errs.push('arena/armament-optics-trim.mjs missing')
    else {
      const stripped = stripJsComments(trimSrc)
      if (!/\bbatchedPalette\s*\(/.test(stripped)) {
        errs.push('arena/armament-optics-trim.mjs must use batchedPalette()')
      }
    }
    const rigSrc = readRel(absRoot, 'arena/armament-optics-rig.mjs')
    if (rigSrc == null) errs.push('arena/armament-optics-rig.mjs missing')
    else {
      const stripped = stripJsComments(rigSrc)
      if (!/\bradiatorBatch\s*\(/.test(stripped)) {
        errs.push('arena/armament-optics-rig.mjs must use radiatorBatch()')
      }
    }
    record(
      'studio-assets-batched-optics',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'batchedPalette + radiatorBatch intact, 0 banned primitives',
    )
  }

  // 3. Zero synchronous shader compilation inside boot/render hot paths
  {
    const errs = []
    const mainSrc = readRel(absRoot, 'arena/main.mjs')
    if (mainSrc == null) errs.push('arena/main.mjs missing')
    else if (/\bprewarmScene\s*\(/.test(stripJsComments(mainSrc))) {
      errs.push('arena/main.mjs calls prewarmScene() — causes 600ms+ first-combat sync compile stall')
    }
    const budgetSrc = readRel(absRoot, 'arena/perf-budget.mjs')
    if (budgetSrc == null) errs.push('arena/perf-budget.mjs missing')
    else {
      const stripped = stripJsComments(budgetSrc)
      const pumpBody = extractFunctionBody(stripped, 'pumpFrame')
      if (!pumpBody) {
        errs.push('pumpFrame() missing in arena/perf-budget.mjs')
      } else {
        if (/\brenderer\s*\??\.\s*compile\s*\(/.test(pumpBody)) {
          errs.push('pumpFrame() invokes synchronous renderer.compile()')
        }
        if (!/\bcompileAsync\b/.test(pumpBody)) {
          errs.push('pumpFrame() must guard warmup ticks on compileAsync availability')
        }
      }
    }
    record(
      'no-sync-shader-compile',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'no prewarmScene() in main.mjs, pumpFrame guarded on compileAsync',
    )
  }

  // 4. Throttled shadow map + LOD[2] shadow geometry swap
  {
    const errs = []
    const atmoSrc = readRel(absRoot, 'arena/atmosphere.mjs')
    if (atmoSrc == null) errs.push('arena/atmosphere.mjs missing')
    else {
      const stripped = stripJsComments(atmoSrc)
      if (/shadowMap\s*\.\s*autoUpdate\s*=\s*true\b/.test(stripped)) {
        errs.push('arena/atmosphere.mjs sets shadowMap.autoUpdate = true')
      }
      if (!/shadowMap\s*\.\s*autoUpdate\s*=\s*false\b/.test(stripped)) {
        errs.push('arena/atmosphere.mjs missing shadowMap.autoUpdate = false')
      }
    }
    const modelSrc = readRel(absRoot, 'arena/model.mjs')
    if (modelSrc == null) errs.push('arena/model.mjs missing')
    else {
      const stripped = stripJsComments(modelSrc)
      if (!/\bonBeforeShadow\b/.test(stripped) || !/\bonAfterShadow\b/.test(stripped)) {
        errs.push('arena/model.mjs missing onBeforeShadow/onAfterShadow LOD swap')
      }
      if (!/lod\s*\[\s*2\s*\]/.test(stripped)) {
        errs.push('arena/model.mjs missing lod[2] compact shadow/reflection geometry')
      }
    }
    record(
      'shadow-lod-and-throttled-map',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'shadowMap.autoUpdate=false + model.mjs lod[2] shadow swap intact',
    )
  }

  // 5. Multi-Hz DRS (60-240 Hz) + checkShaderErrors=false + lens setRenderScale
  {
    const errs = []
    const airSrc = readRel(absRoot, 'arena/airspace.mjs')
    if (airSrc == null) errs.push('arena/airspace.mjs missing')
    else {
      const stripped = stripJsComments(airSrc)
      if (!/renderer\s*\.\s*debug\s*\.\s*checkShaderErrors\s*=\s*false\b/.test(stripped)) {
        errs.push('arena/airspace.mjs missing renderer.debug.checkShaderErrors = false')
      }
      if (/maxTargetHz\s*:\s*120\b/.test(stripped)) {
        errs.push('arena/airspace.mjs still hardcodes DRS maxTargetHz: 120')
      }
      if (!/createDrsController\s*\(\s*\{[^}]*\bmaxTargetHz\b/.test(stripped)) {
        errs.push('arena/airspace.mjs missing dynamic DRS maxTargetHz wiring')
      }
      if (!/setRenderScale\b/.test(stripped)) {
        errs.push('arena/airspace.mjs missing optics.setRenderScale() wiring')
      }
    }
    const pacerSrc = readRel(absRoot, 'arena/gpu-pacer.mjs')
    if (pacerSrc == null) errs.push('arena/gpu-pacer.mjs missing')
    else {
      const stripped = stripJsComments(pacerSrc)
      for (const hz of [60, 90, 120, 144, 165, 240]) {
        if (!new RegExp(`\\b${hz}\\b`).test(stripped)) {
          errs.push(`arena/gpu-pacer.mjs missing ${hz} Hz DRS bucket`)
        }
      }
      if (!/\bsetMaxTargetHz\s*\(/.test(stripped)) {
        errs.push('arena/gpu-pacer.mjs missing setMaxTargetHz()')
      }
    }
    const lensSrc = readRel(absRoot, 'arena/lens.mjs')
    if (lensSrc == null) errs.push('arena/lens.mjs missing')
    else if (!/\bfunction\s+setRenderScale\s*\(/.test(stripJsComments(lensSrc))) {
      errs.push('arena/lens.mjs missing function setRenderScale()')
    }
    record(
      'drs-multi-hz-and-shader-error-off',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'checkShaderErrors=false + DRS 60-240 Hz + setMaxTargetHz + lens setRenderScale intact',
    )
  }

  // 6. Zero per-observer Set allocation in open-world binary encoder & hoisted C2 prep
  {
    const errs = []
    const owSrc = readRel(absRoot, 'arena/network-binary-ow.mjs')
    if (owSrc == null) errs.push('arena/network-binary-ow.mjs missing')
    else {
      const body = extractFunctionBody(stripJsComments(owSrc), 'encodeOpenWorldFrame')
      if (!body) errs.push('encodeOpenWorldFrame() missing in arena/network-binary-ow.mjs')
      else if (/\bnew\s+Set\s*\(/.test(body)) {
        errs.push('encodeOpenWorldFrame() allocates new Set() on per-observer hot path')
      }
    }
    const interestSrc = readRel(absRoot, 'arena/world-interest.mjs')
    if (interestSrc == null) errs.push('arena/world-interest.mjs missing')
    else if (!/\bprepareC2State\s*\(/.test(stripJsComments(interestSrc))) {
      errs.push('arena/world-interest.mjs missing hoisted prepareC2State()')
    }
    record(
      'zero-alloc-network-hotpath',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'encodeOpenWorldFrame 0 new Set() + prepareC2State hoisted',
    )
  }

  // 7. Planar water mirror skips Bone subtrees
  {
    const src = readRel(absRoot, 'arena/water-mirror.mjs')
    const ok = src != null && /\bisBone\b/.test(stripJsComments(src))
    record(
      'water-mirror-skip-bones',
      ok,
      ok ? 'water-mirror.mjs skips Bone subtrees' : 'arena/water-mirror.mjs missing child.isBone skip in walkVisible',
    )
  }

  // 8. Single simulation engine (legacy JS sim modules retired) + zero-copy WASM host + knownObs reuse
  {
    const errs = []
    for (const legacy of ['arena/sim-combat.mjs', 'arena/sim-projectiles.mjs', 'arena/sim-defense.mjs']) {
      if (fs.existsSync(path.join(absRoot, legacy))) {
        errs.push(`${legacy} must remain deleted (single Rust/WASM sim engine law)`)
      }
    }
    const src = readRel(absRoot, 'arena/sim-wasm-host.mjs')
    if (src == null) errs.push('arena/sim-wasm-host.mjs missing')
    else {
      const stripped = stripJsComments(src)
      if (!/wasm\.memory\.buffer/.test(stripped)) {
        errs.push('arena/sim-wasm-host.mjs missing zero-copy wasm.memory.buffer view binding')
      }
      if (/Cross-Origin-Embedder-Policy|Cross-Origin-Opener-Policy/i.test(stripped)) {
        errs.push('arena/sim-wasm-host.mjs must never inject COOP/COEP headers')
      }
      if (!/surfaceContact\s*\([^)]*,\s*obs\s*\)/.test(stripped)) {
        errs.push('arena/sim-wasm-host.mjs missing knownObs pass to surfaceContact(..., obs)')
      }
      if (!/Object\.defineProperty\s*\(\s*pod\s*,\s*['"]targetObj['"][\s\S]{0,120}enumerable\s*:\s*false/.test(stripped)) {
        errs.push('arena/sim-wasm-host.mjs must keep pod.targetObj non-enumerable')
      }
      if (!/Object\.defineProperty\s*\(\s*pod\s*,\s*['"]cycleTracker['"][\s\S]{0,120}enumerable\s*:\s*false/.test(stripped)) {
        errs.push('arena/sim-wasm-host.mjs must keep pod.cycleTracker non-enumerable')
      }
    }
    record(
      'dragoon-known-obs-and-non-enum-meta',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'legacy JS sim retired + zero-copy WASM host + knownObs reused',
    )
  }

  // 9. Locale dictionaries have zero duplicate keys
  {
    const arenaDir = path.join(absRoot, 'arena')
    const dupes = []
    const dictFiles = fs.existsSync(arenaDir)
      ? fs.readdirSync(arenaDir).filter(f => /^locale-dict-.*\.mjs$/.test(f)).sort()
      : []
    for (const file of dictFiles) {
      const src = readRel(absRoot, path.join('arena', file))
      if (src == null) continue
      for (const d of findDuplicateObjectKeys(src)) {
        dupes.push(`arena/${file}:${d.exportName}[${JSON.stringify(d.key)}]`)
      }
    }
    record(
      'locale-no-duplicate-keys',
      dupes.length === 0,
      dupes.length ? `Duplicate locale keys: ${dupes.join(', ')}` : `0 duplicate keys across ${dictFiles.length} locale dicts`,
    )
  }

  // 10. Dynamic InstancedMesh color pools pre-allocate instanceColor at creation
  {
    const missing = []
    for (const rel of INSTANCED_COLOR_POOLS) {
      const src = readRel(absRoot, rel)
      if (src == null) { missing.push(`${rel} missing`); continue }
      const stripped = stripJsComments(src)
      const hasPreInit =
        /\.setColorAt\s*\(\s*(?:0|i)\s*,/.test(stripped) ||
        /\.instanceColor\s*=\s*new\b/.test(stripped)
      if (!hasPreInit) missing.push(rel)
    }
    record(
      'instanced-color-preinit',
      missing.length === 0,
      missing.length ? `Missing instanceColor pre-init in: ${missing.join(', ')}` : `${INSTANCED_COLOR_POOLS.length} dynamic instanced color pools pre-initialized`,
    )
  }

  // 11. weaponBlend caches body.updateMatrixWorld(true) once per paint frame
  {
    const src = readRel(absRoot, 'arena/weapon-blend.mjs')
    const stripped = src != null ? stripJsComments(src) : ''
    const hasGuard = /\bensureBodyWorld\b/.test(stripped) && /\bbodyWorldReady\b/.test(stripped)
    record(
      'weapon-blend-single-matrix-update',
      hasGuard,
      hasGuard ? 'weapon-blend.mjs lazy-caches ensureBodyWorld' : 'arena/weapon-blend.mjs missing ensureBodyWorld/bodyWorldReady guard',
    )
  }

  // 12. Sim destructible spatial indices & combat audio PCM patches prewarmed before first shot
  {
    const errs = []
    const mainSrc = readRel(absRoot, 'arena/main.mjs')
    const strippedMain = mainSrc != null ? stripJsComments(mainSrc) : ''
    for (const sym of [
      'prewarmStaticProps',
      'prewarmDynamicDestructibles',
      'prewarmRoadCraters',
      'prewarmAudioPatches',
      'prewarmCombatAudioPatches',
    ]) {
      if (!new RegExp(`\\b${sym}\\b`).test(strippedMain)) errs.push(`arena/main.mjs missing ${sym}`)
    }
    const audioMixSrc = readRel(absRoot, 'arena/audio-mix.mjs')
    if (audioMixSrc == null || !/\bsynthCached\s*\(/.test(stripJsComments(audioMixSrc))) {
      errs.push('arena/audio-mix.mjs must use synthCached() instead of uncached synth()')
    }
    record(
      'prewarm-sim-destructibles',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'destructibles spatial indices + audio PCM prewarmed before combat',
    )
  }

  // 13. warmBoot covers combat fragments & building demolition shaders (0 mid-combat program compiles)
  {
    const airSrc = readRel(absRoot, 'arena/airspace.mjs')
    const stripped = airSrc != null ? stripJsComments(airSrc) : ''
    const missing = []
    for (const token of ["'Combat fragments'", "'Masonry dust'", "'Rubble mounds'", "startsWith('Falling ')"]) {
      if (!stripped.includes(token)) missing.push(token)
    }
    record(
      'warm-vfx-demolition-coverage',
      missing.length === 0,
      missing.length
        ? `arena/airspace.mjs warmBoot missing combat/demolition coverage: ${missing.join(', ')}`
        : 'warmBoot covers Combat fragments, Masonry dust, Rubble mounds, and Falling *',
    )
  }

  // 14. Lazy release-notes import (keep 411 KB out of /play startup JS)
  {
    const errs = []
    const wnSrc = readRel(absRoot, 'arena/whats-new.mjs')
    if (wnSrc == null) errs.push('arena/whats-new.mjs missing')
    else {
      const stripped = stripJsComments(wnSrc)
      if (/from\s+['"]\.\/release-notes\.mjs['"]/.test(stripped)) {
        errs.push('arena/whats-new.mjs must not statically import release-notes.mjs')
      }
      if (!/import\s*\(\s*['"]\.\/release-notes\.mjs['"]\s*\)/.test(stripped)) {
        errs.push('arena/whats-new.mjs must dynamically import release-notes.mjs')
      }
    }
    if (readRel(absRoot, 'arena/release-notes-meta.mjs') == null) {
      errs.push('arena/release-notes-meta.mjs missing')
    }
    record(
      'lazy-release-notes-import',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'whats-new.mjs lazy-loads release-notes.mjs with release-notes-meta.mjs',
    )
  }

  // 15. Lazy locale dictionary loading (avoid eager bundling of all 7 locales)
  {
    const errs = []
    const trSrc = readRel(absRoot, 'arena/locale-translate.mjs')
    const loaderSrc = readRel(absRoot, 'arena/locale-loader.mjs')
    if (trSrc == null) errs.push('arena/locale-translate.mjs missing')
    else if (/from\s+['"]\.\/locale-dict-/.test(stripJsComments(trSrc))) {
      errs.push('arena/locale-translate.mjs must not statically import locale-dict-*.mjs')
    }
    if (loaderSrc == null) errs.push('arena/locale-loader.mjs missing')
    else if (!/import\s*\(\s*['"]\.\/locale-dict-/.test(stripJsComments(loaderSrc))) {
      errs.push('arena/locale-loader.mjs must dynamically import locale-dict-*.mjs')
    }
    record(
      'lazy-locale-dict-import',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'locale-translate.mjs delegates to dynamic locale-loader.mjs',
    )
  }

  // 16. Binary city data codec with zero-copy viewTypedArray & ESM splitting
  {
    const errs = []
    const codecSrc = readRel(absRoot, 'arena/city-data-codec.mjs')
    const packSrc = readRel(absRoot, 'arena/pack.mjs')
    if (codecSrc == null) errs.push('arena/city-data-codec.mjs missing')
    else if (!/\bviewTypedArray\b/.test(stripJsComments(codecSrc))) {
      errs.push('arena/city-data-codec.mjs must use zero-copy viewTypedArray()')
    }
    if (packSrc == null) errs.push('arena/pack.mjs missing')
    else {
      const stripped = stripJsComments(packSrc)
      if (!/\bsplitting\s*:\s*true\b/.test(stripped)) {
        errs.push('arena/pack.mjs must enable esbuild splitting: true')
      }
      if (!/\bcity-data-pack\.mjs\b/.test(stripped)) {
        errs.push('arena/pack.mjs must invoke city-data-pack.mjs')
      }
    }
    record(
      'city-data-binary-codec',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'city-data-codec uses viewTypedArray + pack.mjs splits ESM & packs city .bin',
    )
  }

  // 17. Desktop desynchronized feature-gating helper
  {
    const errs = []
    const ctxSrc = readRel(absRoot, 'arena/webgl-context.mjs')
    if (ctxSrc == null) errs.push('arena/webgl-context.mjs missing')
    else {
      const stripped = stripJsComments(ctxSrc)
      if (!/\bresolveRendererOptions\b/.test(stripped) || !/\bdesynchronized\b/.test(stripped)) {
        errs.push('arena/webgl-context.mjs missing resolveRendererOptions() desynchronized gating')
      }
    }
    const airSrc = readRel(absRoot, 'arena/airspace.mjs')
    if (airSrc == null || !/\bresolveRendererOptions\b/.test(stripJsComments(airSrc))) {
      errs.push('arena/airspace.mjs must select renderer options via resolveRendererOptions()')
    }
    record(
      'webgl-desync-helper',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'webgl-context.mjs gates desktop desynchronized cleanly',
    )
  }

  // 18. Full 60 Hz binary transport parity default in Arena + Open World
  {
    const errs = []
    const netSrc = readRel(absRoot, 'arena/net.mjs')
    if (netSrc == null) errs.push('arena/net.mjs missing')
    else {
      const stripped = stripJsComments(netSrc)
      if (!/\buseBinary\s*=\s*binary\s*!==\s*false\b/.test(stripped)) {
        errs.push('arena/net.mjs must default useBinary to binary !== false across all modes')
      }
      if (!/\bserverHz\s*=\s*60\b/.test(stripped)) {
        errs.push('arena/net.mjs must default serverHz = 60 across all modes')
      }
    }
    record(
      'arena-60hz-binary-default',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'net.mjs defaults all modes to 60 Hz binary transport',
    )
  }

  // 19. 100-pilot combat stress caps (bounded rig pool, proxy instancing, VFX pre-alloc)
  {
    const errs = []
    const formSrc = readRel(absRoot, 'arena/formation.mjs')
    if (formSrc == null) errs.push('arena/formation.mjs missing')
    else {
      const stripped = stripJsComments(formSrc)
      const capMatch = stripped.match(/\bPROXY_CAP\s*=\s*(\d+)/)
      if (!capMatch || Number(capMatch[1]) < 100) {
        errs.push('arena/formation.mjs must keep PROXY_CAP >= 100')
      }
      const rigMatch = stripped.match(/\bRIG_BUDGET\s*=\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]/)
      if (!rigMatch || Math.max(Number(rigMatch[1]), Number(rigMatch[2]), Number(rigMatch[3])) > 24) {
        errs.push('arena/formation.mjs must bound RIG_BUDGET <= 24')
      }
    }
    const fxSrc = readRel(absRoot, 'arena/fx-flight.mjs')
    if (fxSrc == null) errs.push('arena/fx-flight.mjs missing')
    else {
      const stripped = stripJsComments(fxSrc)
      for (const sym of ['SHIELD_CAP', 'MAX_REMOTE_JETS', 'MAX_SEATS']) {
        if (!new RegExp(`\\b${sym}\\b`).test(stripped)) {
          errs.push(`arena/fx-flight.mjs missing bounded cap ${sym}`)
        }
      }
    }
    record(
      'stress-100-pilot-caps',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'PROXY_CAP>=100, RIG_BUDGET<=24, and fx-flight caps intact',
    )
  }

  // 20. AAA character rendering baseline: zero geometric placeholder proxies in formation.mjs
  {
    const errs = []
    const formSrc = readRel(absRoot, 'arena/formation.mjs')
    if (formSrc == null) errs.push('arena/formation.mjs missing')
    else {
      const stripped = stripJsComments(formSrc)
      for (const banned of BANNED_PILOT_PRIMITIVES) {
        if (new RegExp(`\\b${banned}\\b`).test(stripped)) {
          errs.push(`banned primitive ${banned} in arena/formation.mjs`)
        }
      }
      if (!/\bbuildSilhouetteGeometry\b/.test(stripped)) {
        errs.push('arena/formation.mjs must bake real silhouettes via buildSilhouetteGeometry()')
      }
    }
    record(
      'aaa-no-geometric-pilot-proxies',
      errs.length === 0,
      errs.length ? errs.join('; ') : '0 geometric pilot primitives, baked Gundam silhouette intact',
    )
  }

  // 21. AAA crisp mobile resolution & zero floating hillside buildings
  // Never stack triple resolution downscales (pixelBudget * lens 0.75x * DRS)
  // or mistake OS 30Hz Low Power Mode VSync caps for GPU overload, and never
  // hide Kowloon ridges while leaving Kowloon hillside estates floating in air.
  {
    const errs = []
    const lensSrc = readRel(absRoot, 'arena/lens.mjs')
    if (lensSrc != null) {
      const stripped = stripJsComments(lensSrc)
      if (/w\s*\*\s*\.?75\b|h\s*\*\s*\.?75\b/.test(stripped)) {
        errs.push('arena/lens.mjs must not double-shrink q===0 HDR target by 0.75x on top of pixelBudget/DRS')
      }
    }
    const qpSrc = readRel(absRoot, 'arena/quality-policy.mjs')
    if (qpSrc != null) {
      const stripped = stripJsComments(qpSrc)
      const mobileLowRatio = stripped.match(/return\s+coarse\s*\?\s*\{\s*limit\s*:[^,]+,\s*ratio\s*:\s*([0-9.]+)/)
      if (mobileLowRatio && Number(mobileLowRatio[1]) < 1.0) {
        errs.push(`arena/quality-policy.mjs coarse q=0 ratio ${mobileLowRatio[1]} < 1.0 (sub-CSS Minecraft pixelation)`)
      }
      if (!/\bvsync30\b/.test(stripped)) {
        errs.push('arena/quality-policy.mjs missing 30Hz OS VSync cap guard (Low Power Mode)')
      }
    }
    const pacerSrc = readRel(absRoot, 'arena/gpu-pacer.mjs')
    if (pacerSrc != null) {
      const stripped = stripJsComments(pacerSrc)
      if (!/\bvsync30Streak\b/.test(stripped)) {
        errs.push('arena/gpu-pacer.mjs missing 30Hz OS VSync cap guard in DRS')
      }
      const minPr = stripped.match(/minPixelRatio\s*=\s*coarseMobile\s*\?\s*([0-9.]+)/)
      if (minPr && Number(minPr[1]) < 1.0) {
        errs.push(`arena/gpu-pacer.mjs mobile minPixelRatio ${minPr[1]} < 1.0 (sub-CSS pixelation)`)
      }
    }
    const texMemSrc = readRel(absRoot, 'arena/texture-memory.mjs')
    if (texMemSrc != null) {
      const stripped = stripJsComments(texMemSrc)
      if (/['"]Kowloon and outlying ridges['"]/.test(stripped)) {
        errs.push('arena/texture-memory.mjs hides Kowloon and outlying ridges while hillside estates remain visible')
      }
    }
    record(
      'aaa-crisp-mobile-resolution-and-grounded-hills',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'no triple resolution crush, 30Hz LPM guard intact, Kowloon ridges grounded',
    )
  }

  // 22. Layer 1 (2027 WebGPU): Mobile skyline shell ratio must stay >= 0.65 (never bare grey ground)
  {
    const errs = []
    const texMemSrc = readRel(absRoot, 'arena/texture-memory.mjs')
    if (texMemSrc == null) errs.push('arena/texture-memory.mjs missing')
    else {
      const stripped = stripJsComments(texMemSrc)
      const m = stripped.match(/\bMOBILE_SKYLINE_SHELL_RATIO\s*=\s*([0-9.]+)/)
      if (!m) errs.push('arena/texture-memory.mjs missing MOBILE_SKYLINE_SHELL_RATIO')
      else if (Number(m[1]) < 0.65) {
        errs.push(`arena/texture-memory.mjs MOBILE_SKYLINE_SHELL_RATIO=${m[1]} < 0.65 (guts HK/West Kowloon skyline)`)
      }
    }
    record(
      'webgpu-mobile-skyline-shell-ratio',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'MOBILE_SKYLINE_SHELL_RATIO >= 0.65 intact',
    )
  }

  // 23. Layer 1 (2027 WebGPU): Compact 4-byte hardware vertex formats (no full Float32 expansion of Int8/Uint8/Int16)
  {
    const errs = []
    const tslSrc = readRel(absRoot, 'arena/tsl-helpers.mjs')
    if (tslSrc == null) errs.push('arena/tsl-helpers.mjs missing')
    else {
      const stripped = stripJsComments(tslSrc)
      const body = extractFunctionBody(stripped, 'upgradeGeometryForWebGPU')
      if (!body) errs.push('upgradeGeometryForWebGPU() missing in arena/tsl-helpers.mjs')
      else {
        const hasCompactPack = /\bpackNormalizedGroup\s*\(/.test(body) && /\bNORMALIZED_FAMILY_META\b/.test(body)
        const hasLegacyExpandAll = /\btoInterleave\b/.test(body) && !hasCompactPack
        if (!hasCompactPack || hasLegacyExpandAll) {
          errs.push('arena/tsl-helpers.mjs upgradeGeometryForWebGPU() must pack normalized Int8/Uint8/Int16/Uint16 into compact 4-byte hardware formats (packNormalizedGroup + NORMALIZED_FAMILY_META) instead of full Float32 expansion')
        }
        const packBody = extractFunctionBody(stripped, 'packNormalizedGroup')
        if (packBody && !/BufferAttribute\s*\([^;\n]*,\s*true\s*\)/.test(packBody)) {
          errs.push('arena/tsl-helpers.mjs packNormalizedGroup() must emit normalized=true hardware BufferAttributes')
        }
      }
    }
    const headerSrc = readRel(absRoot, 'arena/survey-header.mjs')
    if (headerSrc != null) {
      const stripped = stripJsComments(headerSrc)
      const body = extractFunctionBody(stripped, 'promoteSurveyWebGPUSlab')
      if (body) {
        if (/\bvertices\s*\*\s*10\b/.test(body) || /\binvU16\s*=\s*1\s*\/\s*65535\b/.test(body) || /\binvI8\s*=\s*1\s*\/\s*127\b/.test(body)) {
          errs.push('arena/survey-header.mjs promoteSurveyWebGPUSlab() still expands survey vertices into 10-float Float32 (40B/v)')
        }
        if (!/\bUint16Array\b/.test(body) || !/\bInt8Array\b/.test(body)) {
          errs.push('arena/survey-header.mjs promoteSurveyWebGPUSlab() must preserve compact Uint16Array pos/uv and Int8Array normal views')
        }
      }
    }
    const workerSrc = readRel(absRoot, 'arena/survey-worker-entry.mjs')
    if (workerSrc == null) errs.push('arena/survey-worker-entry.mjs missing')
    else {
      const stripped = stripJsComments(workerSrc)
      if (/\bwebgpuPromoted\s*:\s*true\b/.test(stripped) && !/\bwebgpuCompact\s*:\s*true\b/.test(stripped)) {
        errs.push('arena/survey-worker-entry.mjs still posts legacy Float32-expanded webgpuPromoted slab instead of webgpuCompact')
      }
      if (/\bnew\s+Float32Array\s*\(/.test(stripped)) {
        errs.push('arena/survey-worker-entry.mjs allocates Float32Array vertex expansion in survey worker')
      }
    }
    record(
      'webgpu-compact-vertex-formats',
      errs.length === 0,
      errs.length ? errs.join('; ') : '4-byte hardware normalized vertex packing intact (no Float32 Int8/Uint8/Int16 expansion)',
    )
  }

  // 24. Layer 1 (2027 WebGPU): WebGPU must NOT skip releaseStaticSceneCpuMemory in arena/airspace.mjs
  {
    const errs = []
    const airSrc = readRel(absRoot, 'arena/airspace.mjs')
    if (airSrc == null) errs.push('arena/airspace.mjs missing')
    else {
      const stripped = stripJsComments(airSrc)
      const callRe = /\breleaseStaticSceneCpuMemory\s*\(/g
      let totalCalls = 0
      let webgpuReachableCalls = 0
      let m
      while ((m = callRe.exec(stripped)) !== null) {
        totalCalls++
        const lead = stripped.slice(Math.max(0, m.index - 80), m.index)
        const inlineSkipped = /if\s*\([^)]*!\s*isWebGPU[^)]*\)\s*$|!\s*isWebGPU\s*&&\s*$/.test(lead)
        const blockSkipped = isInsideIfGuard(stripped, m.index, /!\s*isWebGPU\b/)
        if (!inlineSkipped && !blockSkipped) webgpuReachableCalls++
      }
      if (totalCalls === 0) {
        errs.push('arena/airspace.mjs missing releaseStaticSceneCpuMemory() call')
      } else if (webgpuReachableCalls === 0) {
        errs.push('arena/airspace.mjs skips releaseStaticSceneCpuMemory() on WebGPU (guarded behind !isWebGPU)')
      }
    }
    record(
      'webgpu-release-static-cpu-memory',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'releaseStaticSceneCpuMemory() enabled on WebGPU',
    )
  }

  // 25. Layer 1 (2027 WebGPU): Zero-particle compute pass short-circuit in arena/compute-fx.mjs
  {
    const errs = []
    const fxSrc = readRel(absRoot, 'arena/compute-fx.mjs')
    if (fxSrc == null) errs.push('arena/compute-fx.mjs missing')
    else {
      const stripped = stripJsComments(fxSrc)
      const updateBody = extractFunctionBody(stripped, 'update')
      if (!updateBody) {
        errs.push('update() missing in arena/compute-fx.mjs')
      } else {
        const computeIdx = updateBody.search(/\brenderer\s*\??\.\s*compute\s*\(/)
        if (computeIdx < 0) {
          errs.push('arena/compute-fx.mjs update() missing renderer.compute() dispatch')
        } else {
          const beforeCompute = updateBody.slice(0, computeIdx)
          const hidesMesh = /\bmesh\.visible\s*=\s*false\b/.test(beforeCompute)
          const returnsEarly = /\breturn\b/.test(beforeCompute)
          if (!hidesMesh || !returnsEarly) {
            errs.push('arena/compute-fx.mjs update() must short-circuit 0-particle idle state (mesh.visible = false + early return before renderer.compute)')
          }
        }
      }
    }
    record(
      'webgpu-compute-fx-zero-shortcircuit',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'compute-fx.mjs hides mesh and skips compute() when 0 particles are alive',
    )
  }

  // 26. Layer 1 (2027 WebGPU): Zero un-ranged _wgInstStorage.needsUpdate=true & zero duplicate WebGPU instanced uploads
  {
    const errs = []
    const hasDuplicateInstancedUpload = (stripped, storageKey, legacyAttr) => {
      const storageRe = new RegExp(`\\bif\\s*\\(([^)]*\\b${storageKey}\\b[^)]*)\\)\\s*(?:\\{[^}]*\\}|[^;\\n]+)`, 'g')
      const negRe = new RegExp(`!\\s*[\\w.?]*\\b${storageKey}\\b`)
      const legacyUploadRe = new RegExp(`(?:uploadRange|syncAttr)\\s*\\([^;\\n]*\\.${legacyAttr}\\b|\\.${legacyAttr}\\s*\\.\\s*needsUpdate\\s*=\\s*true\\b`)
      let m
      while ((m = storageRe.exec(stripped)) !== null) {
        if (negRe.test(m[1])) continue
        const after = stripped.slice(m.index + m[0].length)
        if (/^\s*;?\s*else\b/.test(after)) continue
        const nearby = stripped.slice(Math.max(0, m.index - 180), Math.min(stripped.length, m.index + m[0].length + 180))
        if (legacyUploadRe.test(nearby)) return true
      }
      return false
    }
    for (const rel of WEBGPU_INSTANCED_UPLOAD_FILES) {
      const src = readRel(absRoot, rel)
      if (src == null) { errs.push(`${rel} missing`); continue }
      const stripped = stripJsComments(src)
      if (/\b_wgInst(?:Color)?Storage\s*\.\s*needsUpdate\s*=\s*true\b/.test(stripped)) {
        errs.push(`${rel} performs un-ranged _wgInst(Color)Storage.needsUpdate = true (must use uploadRange)`)
      }
      if (/\b_wgInstStorage\b/.test(stripped) && hasDuplicateInstancedUpload(stripped, '_wgInstStorage', 'instanceMatrix')) {
        errs.push(`${rel} uploads both instanceMatrix and _wgInstStorage on WebGPU (duplicate writeBuffer)`)
      }
      if (/\b_wgInstColorStorage\b/.test(stripped) && hasDuplicateInstancedUpload(stripped, '_wgInstColorStorage', 'instanceColor')) {
        errs.push(`${rel} uploads both instanceColor and _wgInstColorStorage on WebGPU (duplicate writeBuffer)`)
      }
    }
    record(
      'webgpu-instanced-upload-dedup-and-range',
      errs.length === 0,
      errs.length ? errs.join('; ') : `0 un-ranged _wgInstStorage uploads & 0 duplicate WebGPU uploads across ${WEBGPU_INSTANCED_UPLOAD_FILES.length} files`,
    )
  }

  // 27. Layer 1 (2027 WebGPU): WebGPU chunk modulepreload in pack.mjs + parallel rig0 fetch with createArenaRenderer() in airspace.mjs
  {
    const errs = []
    const packSrc = readRel(absRoot, 'arena/pack.mjs')
    if (packSrc == null) errs.push('arena/pack.mjs missing')
    else {
      const stripped = stripJsComments(packSrc)
      const hasModulePreload = /rel="modulepreload"/.test(stripped)
      const preloadsWebGpu = /three\\?\.webgpu|webgpu/i.test(stripped) && /(?:three\\?\.tsl|airspace)/i.test(stripped)
      if (!hasModulePreload || !preloadsWebGpu) {
        errs.push('arena/pack.mjs missing WebGPU/TSL/airspace chunk modulepreload wiring')
      }
    }
    const airSrc = readRel(absRoot, 'arena/airspace.mjs')
    if (airSrc == null) errs.push('arena/airspace.mjs missing')
    else {
      const stripped = stripJsComments(airSrc)
      const body = extractFunctionBody(stripped, 'airspace')
      if (!body) errs.push('airspace() missing in arena/airspace.mjs')
      else {
        const rendererInitIdx = body.search(/\bcreateArenaRenderer\s*\(/)
        if (rendererInitIdx < 0) errs.push('arena/airspace.mjs missing createArenaRenderer()')
        else {
          const beforeRenderer = body.slice(0, rendererInitIdx)
          if (!/\bpaths\s*\??\.\s*rigs\b/.test(beforeRenderer) && !/\breadRig\s*\(/.test(beforeRenderer)) {
            errs.push('arena/airspace.mjs must kick off Wave-1 rig0 fetch in parallel BEFORE await createArenaRenderer()')
          }
        }
      }
    }
    record(
      'webgpu-parallel-cold-boot-preload',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'pack.mjs preloads WebGPU/TSL/airspace chunks + airspace.mjs fetches rig0 in parallel with createArenaRenderer()',
    )
  }

  // 28. Layer 1 (2027 WebGPU): Zero TSL onUpdate/onRenderUpdate polling closures & zero per-frame BindGroup churn
  {
    const errs = []
    for (const rel of TSL_ZERO_POLL_FILES) {
      const src = readRel(absRoot, rel)
      if (src == null) { errs.push(`${rel} missing`); continue }
      const stripped = stripJsComments(src)
      const matches = stripped.match(/\.\s*on(?:Render)?Update\s*\(/g)
      const count = matches ? matches.length : 0
      if (count > 0) {
        errs.push(`${rel} has ${count} TSL onUpdate/onRenderUpdate polling closure(s) (max 0)`)
      }
    }
    const lensTslSrc = readRel(absRoot, 'arena/lens-tsl.mjs')
    if (lensTslSrc != null) {
      const stripped = stripJsComments(lensTslSrc)
      if (/\bthis\._blurTex\.value\s*=/.test(stripped)) {
        errs.push('arena/lens-tsl.mjs mutates this._blurTex.value per pass (causes WebGPU BindGroup churn)')
      }
    }
    record(
      'webgpu-no-tsl-polling-closures',
      errs.length === 0,
      errs.length ? errs.join('; ') : `0 TSL onUpdate/onRenderUpdate polling closures across ${TSL_ZERO_POLL_FILES.length} modules & 0 bloom BindGroup churn`,
    )
  }

  // 29. Layer 1 (Round 2): Survey material clone preserves emissiveNode + alphaTest & dummy atlas uses LinearFilter + SRGBColorSpace
  {
    const errs = []
    const distSrc = readRel(absRoot, 'arena/survey-districts.mjs')
    if (distSrc == null) errs.push('arena/survey-districts.mjs missing')
    else {
      const stripped = stripJsComments(distSrc)
      const cloneBody = extractFunctionBody(stripped, 'cloneSurveyMat')
      if (!cloneBody) {
        errs.push('cloneSurveyMat() missing in arena/survey-districts.mjs')
      } else {
        const copiesEmissive = /\bmat\.emissiveNode\s*=\s*proto\.emissiveNode\b/.test(cloneBody) ||
          /['"]emissiveNode['"]/.test(cloneBody)
        const copiesAlphaTest = /\bmat\.alphaTest\s*=\s*proto\.alphaTest\b/.test(cloneBody) ||
          /['"]alphaTest['"]/.test(cloneBody)
        if (!copiesEmissive) {
          errs.push('arena/survey-districts.mjs cloneSurveyMat() must explicitly copy emissiveNode (NodeMaterial.copy drops it -> pitch-black survey towers)')
        }
        if (!copiesAlphaTest) {
          errs.push('arena/survey-districts.mjs cloneSurveyMat() must explicitly copy alphaTest (NodeMaterial.copy drops _alphaTest -> broken cutouts)')
        }
      }
      const helperBody = extractFunctionBody(stripped, 'makeSurveyDummyMap')
      const helperHasLinearSrgb = helperBody != null &&
        /\bLinearFilter\b/.test(helperBody) &&
        /\bSRGBColorSpace\b/.test(helperBody)
      const protoBody = extractFunctionBody(stripped, 'ensureWebGpuProtos')
      const prepBody = extractFunctionBody(stripped, 'prepare')
      const protoOk = protoBody != null && (
        (helperHasLinearSrgb && /\bmakeSurveyDummyMap\s*\(/.test(protoBody)) ||
        (/\bLinearFilter\b/.test(protoBody) && /\bSRGBColorSpace\b/.test(protoBody))
      )
      const prepOk = prepBody != null && (
        (helperHasLinearSrgb && /\bmakeSurveyDummyMap\s*\(/.test(prepBody)) ||
        (/\bLinearFilter\b/.test(prepBody) && /\bSRGBColorSpace\b/.test(prepBody))
      )
      if (!protoOk) {
        errs.push('arena/survey-districts.mjs protoDummyMap must configure LinearFilter + SRGBColorSpace (prevents textureLoad WGSL mismatch)')
      }
      if (!prepOk) {
        errs.push('arena/survey-districts.mjs prepare() dummyMap must configure LinearFilter + SRGBColorSpace (prevents textureLoad WGSL mismatch)')
      }
    }
    record(
      'webgpu-survey-clone-and-dummy-parity',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'cloneSurveyMat preserves emissiveNode+alphaTest & dummy atlases use LinearFilter+SRGBColorSpace',
    )
  }

  // 30. Layer 1 (Round 2): WebGPU survey atlases capped <= 2048 & noMipmaps: true for base + detail (0 Free Flight Metal upload stalls)
  {
    const errs = []
    const distSrc = readRel(absRoot, 'arena/survey-districts.mjs')
    if (distSrc == null) errs.push('arena/survey-districts.mjs missing')
    else {
      const stripped = stripJsComments(distSrc)
      if (/\bbaseLoadOpts\s*=\s*webgpuMobile\s*\?/.test(stripped)) {
        errs.push('arena/survey-districts.mjs baseLoadOpts gates noMipmaps only on webgpuMobile (desktop WebGPU base districts stall on 10-pass mipmap gen)')
      }
      if (!/\bbaseLoadOpts\s*=\s*isWebGPU\s*\?\s*\{\s*noMipmaps\s*:\s*true\s*\}\s*:\s*null\b/.test(stripped)) {
        errs.push('arena/survey-districts.mjs must set baseLoadOpts = isWebGPU ? { noMipmaps: true } : null')
      }
      const installBody = extractFunctionBody(stripped, 'install')
      if (!installBody) {
        errs.push('install() missing in arena/survey-districts.mjs')
      } else {
        const detailResMatch = installBody.match(/\bdetailMaxRes\s*=\s*([^;\n]+)/)
        const cappedTo2048 = detailResMatch &&
          /\bisWebGPU\s*\?\s*2048\b/.test(detailResMatch[1])
        const direct2048 = /\bmaxResolution\s*:\s*2048\b/.test(installBody) && /\bnoMipmaps\s*:\s*true\b/.test(installBody)
        const allows4096WebGpu = detailResMatch &&
          !/\bisWebGPU\s*\?\s*2048\b/.test(detailResMatch[1]) &&
          /\b4096\b/.test(detailResMatch[1])
        if (allows4096WebGpu || (!cappedTo2048 && !direct2048)) {
          errs.push('arena/survey-districts.mjs must cap WebGPU detail atlases to <= 2048 zero-mip across ALL WebGPU modes (prevents 401ms Free Flight stalls)')
        }
        if (!/\bnoMipmaps\s*:\s*true\b/.test(installBody)) {
          errs.push('arena/survey-districts.mjs install() missing noMipmaps: true for WebGPU detail atlases')
        }
      }
    }
    record(
      'webgpu-survey-2048-nomip-budget',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'WebGPU survey base + detail capped <= 2048 with noMipmaps: true',
    )
  }

  // Single-pass lazy cache for repo-wide Oracle 4 arena/*.mjs scans (keeps perf:static < 100ms).
  const arenaFiles = listArenaSourceFiles(absRoot)
  const arenaRawCache = new Map()
  const arenaStrippedCache = new Map()
  const readArenaRaw = rel => {
    if (!arenaRawCache.has(rel)) arenaRawCache.set(rel, readRel(absRoot, rel))
    return arenaRawCache.get(rel)
  }
  const readArenaStripped = rel => {
    if (!arenaStrippedCache.has(rel)) {
      const raw = readArenaRaw(rel)
      arenaStrippedCache.set(rel, raw == null ? null : stripJsComments(raw))
    }
    return arenaStrippedCache.get(rel)
  }

  // 31. Layer 1 (Oracle 4 — Repo-Wide): Any NodeMaterial .clone() across arena/*.mjs must preserve *Node + alphaTest
  {
    const errs = []
    const matCloneRe = /\b([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.clone\s*\(\s*\)/g
    const matIdentRe = /(?:^|_)mat(?:erial)?$|proto(?:mat|depth)?|shader|material/i
    for (const rel of arenaFiles) {
      const raw = readArenaRaw(rel)
      if (raw == null || !raw.includes('.clone(')) continue
      if (!/NodeMaterial|isNodeMaterial/.test(raw)) continue
      const stripped = readArenaStripped(rel)
      if (!/\b(?:Mesh(?:Standard|Physical|Lambert|Basic)|Points|Sprite)?NodeMaterial\b|\bcreateNodeMaterial\b|\bisNodeMaterial\b/.test(stripped)) continue
      matCloneRe.lastIndex = 0
      let m
      while ((m = matCloneRe.exec(stripped))) {
        const target = m[1]
        const seg = target.split('.').pop() || target
        if (!matIdentRe.test(seg)) continue
        const ctx = stripped.slice(Math.max(0, m.index - 120), Math.min(stripped.length, m.index + 900))
        const preservesNodes = /\bemissiveNode\b/.test(ctx) && /(?:\bcolorNode\b|\bpositionNode\b|\balphaTestNode\b)/.test(ctx)
        const preservesAlphaTest = /\balphaTest\b/.test(ctx)
        if (!preservesNodes || !preservesAlphaTest) {
          errs.push(`${rel}: ${target}.clone() on NodeMaterial must explicitly preserve *Node properties (emissiveNode + colorNode/positionNode) and alphaTest`)
        }
      }
    }
    record(
      'webgpu-nodematerial-clone-safety',
      errs.length === 0,
      errs.length ? errs.join('; ') : `all NodeMaterial .clone() sites across ${arenaFiles.length} arena modules preserve *Node + alphaTest`,
    )
  }

  // 32. Layer 1 (Oracle 4 — Repo-Wide): Multi-material/cloned alphaTest > 0 NodeMaterials must seed shared _cacheShadowNodes
  {
    const errs = []
    for (const rel of arenaFiles) {
      const raw = readArenaRaw(rel)
      if (raw == null || !raw.includes('alphaTest') || !/NodeMaterial|isNodeMaterial/.test(raw)) continue
      const stripped = readArenaStripped(rel)
      const hasNodeMat = /\b(?:Mesh(?:Standard|Physical|Lambert|Basic)|Points|Sprite)?NodeMaterial\b|\bisNodeMaterial\b/.test(stripped)
      const hasAlphaTest = /\balphaTest\s*[:=]\s*(?:0?\.[1-9]|[1-9]|proto\.alphaTest|mat\.alphaTest)/.test(stripped)
      if (!hasNodeMat || !hasAlphaTest) continue
      const isPerDistrictFactory =
        /\b(?:proto\w*|mat\w*|material)\s*\.clone\s*\(\s*\)/.test(stripped) ||
        /\b(?:districts|chunks)\b[\s\S]{0,600}new\s+(?:[\w.]+\.)?Mesh\w*NodeMaterial\b/.test(stripped)
      if (!isPerDistrictFactory) continue
      const seedsShadowCache = /\b_cacheShadowNodes\b/.test(stripped)
      const usesDynMapRef = /reference\s*\(\s*['"]material\.map['"]/.test(stripped) || /materialReference\s*\(\s*['"]map['"]/.test(stripped)
      if (!seedsShadowCache || !usesDynMapRef) {
        errs.push(`${rel}: per-district/cloned alphaTest > 0 NodeMaterial must seed shared renderer._cacheShadowNodes using dynamic material.map reference (prevents 980ms/district _getShadowNodes explosion)`)
      }
    }
    const distSrc = readArenaStripped('arena/survey-districts.mjs')
    if (distSrc != null) {
      if (!/\b_cacheShadowNodes\b/.test(distSrc) || !/\bsharedShadowNodes\b/.test(distSrc)) {
        errs.push('arena/survey-districts.mjs must populate renderer._cacheShadowNodes with sharedShadowNodes')
      }
      if (!/reference\s*\(\s*['"]material\.map['"]/.test(distSrc)) {
        errs.push("arena/survey-districts.mjs sharedShadowNodes must use TSL.reference('material.map', 'texture')")
      }
      const shellBody = extractFunctionBody(distSrc, 'shell')
      const prepBody = extractFunctionBody(distSrc, 'prepare')
      if (shellBody && !/\bseedShadowNodes\s*\(/.test(shellBody) && !/\bshadowCache\b/.test(shellBody)) {
        errs.push('arena/survey-districts.mjs shell() must seed sharedShadowNodes onto every cloned WebGPU district material')
      }
      if (prepBody && !/\b_cacheShadowNodes\b/.test(prepBody)) {
        errs.push('arena/survey-districts.mjs prepare() must capture renderer._cacheShadowNodes and backfill mounted districts')
      }
    }
    record(
      'webgpu-alphatest-nodematerial-shadow-cache',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'all cloned/per-district alphaTest > 0 NodeMaterials seed shared _cacheShadowNodes',
    )
  }

  // 33. Layer 1 (Oracle 4 — Repo-Wide): 1x1 Uint8Array DataTexture TSL/map placeholders must declare LinearFilter (and SRGBColorSpace for sRGB color maps)
  {
    const errs = []
    const dummyCtorRe = /(?:(?:const|let|var)\s+)?(\w+)\s*=\s*new\s+(?:[\w.]+\.)?DataTexture\s*\(\s*new\s+Uint8Array\s*\([^)]*\)\s*,\s*1\s*,\s*1\b/g
    for (const rel of arenaFiles) {
      const raw = readArenaRaw(rel)
      if (raw == null || !raw.includes('DataTexture') || !raw.includes('Uint8Array')) continue
      if (!/\b(?:NodeMaterial|TSL|tslRt)\b/.test(raw)) continue
      const stripped = readArenaStripped(rel)
      if (!/\b(?:NodeMaterial|TSL|tslRt)\b/.test(stripped)) continue
      const fileUsesSrgb = /\bSRGBColorSpace\b/.test(stripped)
      dummyCtorRe.lastIndex = 0
      let m
      while ((m = dummyCtorRe.exec(stripped))) {
        const varName = m[1]
        const setupWindow = stripped.slice(m.index, Math.min(stripped.length, m.index + 420))
        if (/\bNearestFilter\b/.test(setupWindow)) continue // intentional point-sampled data table
        const hasLinear = /\bLinear(?:MipmapLinear)?Filter\b/.test(setupWindow)
        const hasSrgb = /\bSRGBColorSpace\b/.test(setupWindow)
        const usedAsMaterialMap =
          new RegExp(`\\bmap\\s*[:=]\\s*[^,;\\n}]*\\b${varName}\\b`).test(stripped) ||
          /makeSurveyDummyMap|protoDummyMap|fallbackMap/.test(stripped.slice(Math.max(0, m.index - 120), Math.min(stripped.length, m.index + 500)))
        if (usedAsMaterialMap) {
          if (!hasLinear) {
            errs.push(`${rel}: 1x1 DataTexture '${varName}' used as material.map placeholder lacks explicit LinearFilter`)
          }
          if (fileUsesSrgb && !hasSrgb && rel !== 'arena/survey-light.mjs') {
            errs.push(`${rel}: 1x1 DataTexture '${varName}' paired with SRGBColorSpace maps lacks explicit SRGBColorSpace`)
          }
        } else if (!hasLinear && !LEGACY_UNFILTERED_TSL_DUMMIES.has(rel)) {
          errs.push(`${rel}: 1x1 DataTexture '${varName}' TSL texture() placeholder lacks explicit LinearFilter`)
        }
      }
    }
    record(
      'webgpu-dummy-datatexture-filter-parity',
      errs.length === 0,
      errs.length ? errs.join('; ') : `all guarded 1x1 DataTexture placeholders declare LinearFilter/SRGBColorSpace parity across ${arenaFiles.length} arena modules`,
    )
  }

  // 34. Layer 1 (Oracle 4 — Round 2): lens-tsl.mjs MSAA sample changes (q=2 <-> q<=1) must rebuild RenderPipeline (0 GPUValidationError)
  {
    const errs = []
    const lensTslSrc = readRel(absRoot, 'arena/lens-tsl.mjs')
    if (lensTslSrc == null) errs.push('arena/lens-tsl.mjs missing')
    else {
      const stripped = stripJsComments(lensTslSrc)
      if (/\bdesiredSceneSamples\b/.test(stripped)) {
        const ensBody = extractFunctionBody(stripped, 'ensurePipeline')
        if (!ensBody) {
          errs.push('arena/lens-tsl.mjs defines desiredSceneSamples but is missing ensurePipeline()')
        } else {
          const checksMismatch = /\bsampleMismatch\b/.test(ensBody) || /\bforceRebuild\b/.test(ensBody)
          const disposesPipeline = /\bpipeline\.dispose\s*\??\.\s*\(/.test(ensBody) && /\bscenePass\s*\??\.\s*dispose\s*\??\.\s*\(/.test(ensBody)
          if (!checksMismatch || !disposesPipeline) {
            errs.push('arena/lens-tsl.mjs ensurePipeline() must dispose and rebuild pipeline/scenePass when MSAA sample count changes (prevents depth multisampled GPUValidationError)')
          }
        }
      }
    }
    record(
      'webgpu-lens-msaa-pipeline-rebuild',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'lens-tsl.mjs cleanly rebuilds RenderPipeline on MSAA sampleCount transitions',
    )
  }

  // 35. Layer 1 (Oracle 4 — Repo-Wide): Prevent vertexColor() * vertexColor() double-multiply black meshes
  {
    const errs = []
    for (const rel of arenaFiles) {
      const raw = readArenaRaw(rel)
      if (raw == null || !raw.includes('vertexColor(') || !raw.includes('.colorNode')) continue
      const stripped = readArenaStripped(rel)
      if (!/\bvertexColor\s*\(/.test(stripped) || !/\.colorNode\s*=/.test(stripped)) continue
      if (/NodeMaterial\.setupDiffuseColor already multiplies/i.test(raw)) continue

      const createsOwnNodeMat = /new\s+(?:[\w.]+\.)?(?:Mesh(?:Standard|Physical|Lambert|Basic)|Points|Sprite)?NodeMaterial\s*\(/.test(stripped) ||
        /\bcreateNodeMaterial\s*\(/.test(stripped)
      const disablesVc = /\bvertexColors\s*[:=]\s*false\b/.test(stripped)

      if (!createsOwnNodeMat) {
        // Material decorator (e.g. pavedStone, finishFindlay, railwayStone) may receive a
        // vertexColors: true material; must explicitly clear vertexColors = false on WebGPU.
        if (!disablesVc) {
          errs.push(`${rel}: writes material.colorNode using vertexColor() without setting material.vertexColors = false (causes NodeMaterial.setupDiffuseColor vertexColor()*vertexColor() black-mesh double-multiply)`)
        }
      } else {
        // File constructs its own NodeMaterial: ensure the NodeMaterial constructor/block
        // does not set vertexColors: true while reading vertexColor() into colorNode.
        const nodeMatRe = /new\s+(?:[\w.]+\.)?(?:Mesh(?:Standard|Physical|Lambert|Basic)|Points|Sprite)?NodeMaterial\s*\(([^)]*)\)/g
        let m
        while ((m = nodeMatRe.exec(stripped))) {
          if (/\bvertexColors\s*:\s*true\b/.test(m[1]) && !disablesVc) {
            errs.push(`${rel}: constructs NodeMaterial({ vertexColors: true }) while reading vertexColor() into colorNode (causes black-mesh double-multiply)`)
          }
        }
      }
    }
    record(
      'webgpu-no-vertexcolor-double-multiply',
      errs.length === 0,
      errs.length ? errs.join('; ') : `0 accidental vertexColor()*vertexColor() double-multiplies across ${arenaFiles.length} arena modules`,
    )
  }

  // 36. Layer 1 (120Hz WebGPU Pacing, Version-Gated writeBuffer, Shadow Resize, Replay HUD & Profiler Guards)
  {
    const errs = []
    const rbSrc = readArenaStripped('arena/renderer-backend.mjs')
    if (rbSrc != null) {
      if (!rbSrc.includes('__sdgVersionGated') || !/renderer\._attributes/.test(rbSrc) || !/data\.version\s*>=\s*bufferAttribute\.version/.test(rbSrc)) {
        errs.push('arena/renderer-backend.mjs must version-gate WebGPU renderer._attributes.update (__sdgVersionGated) to stop per-pass DynamicDrawUsage writeBuffer storms')
      }
      if (!/\bfunction\s+ensureFastSchedulerYield\b/.test(rbSrc) || !/\bMessageChannel\b/.test(rbSrc)) {
        errs.push('arena/renderer-backend.mjs must provide frame-budgeted MessageChannel ensureFastSchedulerYield() so Safari/WebKit compileAsync never sleeps 10x rAF (40s) per shader batch')
      }
    }
    const atmoSrc = readArenaStripped('arena/atmosphere.mjs')
    if (atmoSrc != null && /\blight\.map\.dispose\s*\(\s*\)/.test(atmoSrc)) {
      if (!/!renderer\?\.\s*isWebGPURenderer/.test(atmoSrc)) {
        errs.push('arena/atmosphere.mjs must not dispose/null light.map on WebGPU setQuality/recover (causes permanent !light.map 120Hz shadow over-renders)')
      }
    }
    const pacerSrc = readArenaStripped('arena/gpu-pacer.mjs')
    if (pacerSrc != null && /\bfunction\s+claimMirrorSlot\b/.test(pacerSrc)) {
      const claimBody = extractFunctionBody(pacerSrc, 'claimMirrorSlot') || ''
      if (!/\bshadowUpdatedFrame\s*===\s*frameIndex\b/.test(claimBody)) {
        errs.push('arena/gpu-pacer.mjs claimMirrorSlot() must reject shadowUpdatedFrame === frameIndex to prevent 120Hz shadow+mirror VSync collisions')
      }
      if (!/\bfunction\s+enqueueDispose\b/.test(pacerSrc)) {
        errs.push('arena/gpu-pacer.mjs must provide enqueueDispose() for paced district GPU resource release')
      }
    }
    const rhSrc = readArenaStripped('arena/replay-hud.mjs')
    if (rhSrc != null && /\bfunction\s+update\b/.test(rhSrc)) {
      const updBody = extractFunctionBody(rhSrc, 'update') || ''
      if (!/\blastTimeText\b/.test(updBody) || !/\blastPlayState\b/.test(updBody)) {
        errs.push('arena/replay-hud.mjs update() must dirty-check playBtn/timeEl textContent to eliminate 120Hz Blink DOM layout thrash')
      }
    }
    const mainRaw = readArenaRaw('arena/main.mjs')
    if (mainRaw != null && mainRaw.includes('setWorkerFrameListener')) {
      const rawIdx = mainRaw.indexOf('setWorkerFrameListener')
      const mainWin = stripJsComments(mainRaw.slice(rawIdx, rawIdx + 900))
      const recordIdx = mainWin.indexOf('recordWorkerFrame')
      if (recordIdx > 0 && /session\.mode\s*===\s*['"]replay['"]\s*\|\|/.test(mainWin.slice(0, recordIdx))) {
        errs.push('arena/main.mjs setWorkerFrameListener must record unpaused replay frames in profiler.recordWorkerFrame (needed for Android Chrome Offscreen Worker route benchmarks)')
      }
    }
    const profSrc = readArenaStripped('arena/frame-profiler.mjs')
    if (profSrc != null && /\bfunction\s+insertWorst\b/.test(profSrc)) {
      const insBody = extractFunctionBody(profSrc, 'insertWorst') || ''
      if (/\bscratchHitch\b/.test(insBody) || !/\bsortScratch\b/.test(insBody)) {
        errs.push('arena/frame-profiler.mjs insertWorst() must use dedicated sortScratch (never overwrite scratchHitch before ivWorst copy)')
      }
    }
    const formSrc = readArenaStripped('arena/formation.mjs')
    if (formSrc != null) {
      if (/\bmat\.emissive\.setRGB\s*\(/.test(formSrc) && /\bp\.invuln\s*\*/.test(formSrc)) {
        errs.push('arena/formation.mjs mat.emissive.setRGB must guard (p.invuln||0) so WebGL2 replays never poison emissive.b with NaN')
      }
      if (!/\bassets\.slice\s*\(\s*1\s*\)/.test(formSrc)) {
        errs.push('arena/formation.mjs prepare() must pre-populate extraAssets (Destiny, Infinite Justice, Legend) on desktop to eliminate mid-match pilot() spawn stalls')
      }
    }
    const sfSrc = readArenaStripped('arena/survey-fall.mjs')
    if (sfSrc != null) {
      if (!/dropBase\s*:\s*\{[^}]*enumerable\s*:\s*false/.test(sfSrc) ||
          !/dropCount\s*:\s*\{[^}]*enumerable\s*:\s*false/.test(sfSrc)) {
        errs.push('arena/survey-fall.mjs must define WebGPU dropBase/dropCount with enumerable:false so RenderObject.getMaterialCacheKey() stays invariant on first building collapse')
      }
      const prepBody = extractFunctionBody(sfSrc, 'prepare') || ''
      if (!/\.receiveShadow\s*=\s*true\b/.test(prepBody)) {
        errs.push('arena/survey-fall.mjs prepare() sampleMesh must set receiveShadow = true matching mountSlot()')
      }
    }
    const sdSrc = readArenaStripped('arena/survey-districts.mjs')
    if (sdSrc != null) {
      const sampleBody = extractFunctionBody(sdSrc, 'ensurePreparedSample') || extractFunctionBody(sdSrc, 'prepare') || ''
      if (!/\bsample\.receiveShadow\s*=\s*true\b/.test(sampleBody)) {
        errs.push('arena/survey-districts.mjs prepared sample must set sample.receiveShadow = true matching install()')
      }
      if (!/\bfunction\s+preparePass\b/.test(sdSrc)) {
        errs.push('arena/survey-districts.mjs must expose preparePass() so mirror RenderTargets prewarm District + Released survey facade pipelines')
      }
    }
    const airSrc = readArenaStripped('arena/airspace.mjs')
    if (airSrc != null) {
      if (!/\bfor\s*\(\s*const\s+mdl\s+of\s+optionalModels\s*\)\s*upgradeRigModel\s*\(\s*mdl\s*\)/.test(airSrc)) {
        errs.push('arena/airspace.mjs must upgrade all optionalModels for WebGPU (not just rig0)')
      }
      if (!/traffic\.prewarmSceneMeshes\?\.\(\)/.test(airSrc) ||
          !/streets\.prewarmSceneMeshes\?\.\(\)/.test(airSrc) ||
          !/relief\.prewarmSceneMeshes\?\.\(\)/.test(airSrc)) {
        errs.push('arena/airspace.mjs must prewarm traffic/streets/relief scene meshes on desktop WebGPU before compileAsync')
      }
      if (!/flightSubtreesWarmed\s*=\s*!isWebGPU(?![^\n,;]*coarseMobile)/.test(airSrc)) {
        errs.push('arena/airspace.mjs must prewarm flightSubtreesWarmed = !isWebGPU across both desktop and mobile WebGPU so District 17 Peak & shelter subtrees never stall mobile route streaming')
      }
      if (!/districts\.preparePass\?\.\(/.test(airSrc) || !/tIdx\s*<\s*warmTargets\.length/.test(airSrc)) {
        errs.push('arena/airspace.mjs warmWebGpuMirrorPassAsync() must warm all warmTargets and call districts.preparePass()')
      }
    }
    record(
      'webgpu-120hz-writebuffer-shadow-replay-guards',
      errs.length === 0,
      errs.length ? errs.join('; ') : '120Hz version-gated writeBuffer, shadow resize, pacer exclusion, collapse/mirror PSO parity, 4-suit pool & profiler guards intact',
    )
  }

  // 37. Layer 1 (Three.js r185 InstancedMesh vertexNode): Any vertexNode using _wgInstStorage must read positionGeometry, never positionLocal
  // (Three.js r185 setupPosition() runs instancedMesh() before material.vertexNode, mutating positionLocal in-place by instanceMatrix -> 90-deg world streaks!)
  {
    const errs = []
    const extractBalancedParen = (s, openIdx) => {
      if (s[openIdx] !== '(') return ''
      let depth = 1
      let i = openIdx + 1
      let quote = ''
      let esc = false
      while (i < s.length && depth > 0) {
        const ch = s[i++]
        if (quote) {
          if (esc) esc = false
          else if (ch === '\\') esc = true
          else if (ch === quote) quote = ''
          continue
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
        if (ch === '(') depth++
        else if (ch === ')') depth--
      }
      return s.slice(openIdx, i)
    }
    const scanTargets = [...arenaFiles]
    if (fs.existsSync(path.join(absRoot, 'photons.js'))) scanTargets.push('photons.js')
    const vnRe = /\.vertexNode\s*=\s*(?:[\w$]+\.)*Fn\s*(\()/g
    for (const rel of scanTargets) {
      const raw = rel.startsWith('arena/') ? readArenaRaw(rel) : readRel(absRoot, rel)
      if (raw == null || !raw.includes('vertexNode') || !raw.includes('_wgInstStorage')) continue
      const stripped = rel.startsWith('arena/') ? readArenaStripped(rel) : stripJsComments(raw)
      if (stripped == null) continue
      vnRe.lastIndex = 0
      let m
      while ((m = vnRe.exec(stripped)) !== null) {
        const openIdx = m.index + m[0].length - 1
        const fnBody = extractBalancedParen(stripped, openIdx)
        if (/\b_wgInstStorage\b/.test(fnBody) && /\bpositionLocal\b/.test(fnBody)) {
          errs.push(`${rel}: vertexNode using _wgInstStorage reads positionLocal (double-transforms by instanceMatrix in Three.js r185; use positionGeometry)`)
        }
      }
    }
    record(
      'webgpu-instanced-vertexnode-position-geometry',
      errs.length === 0,
      errs.length ? errs.join('; ') : `0 _wgInstStorage vertexNode positionLocal double-transforms across ${scanTargets.length} modules`,
    )
  }

  // 38. Layer 1 (All-Spec Perf Bench Baseline Lint: Desktop / Laptop / Mobile iOS Safari / Mobile Chrome across Chromium + Real WebKit)
  {
    const errs = []
    const REQUIRED_SPECS = ['desktop', 'laptop', 'mobile-ios-safari', 'mobile-chrome']
    const REQUIRED_ENGINES = ['chromium', 'webkit']
    const budgetsRaw = readRel(absRoot, 'perf-budgets.json')
    if (budgetsRaw != null) {
      let doc = null
      try {
        doc = JSON.parse(budgetsRaw)
      } catch (e) {
        errs.push(`perf-budgets.json invalid JSON: ${e.message}`)
      }
      if (doc) {
        const declSpecs = Array.isArray(doc.requiredSpecClasses) ? doc.requiredSpecClasses : []
        for (const req of REQUIRED_SPECS) {
          if (!declSpecs.includes(req)) {
            errs.push(`perf-budgets.json requiredSpecClasses missing "${req}"`)
          }
        }
        const declEngs = Array.isArray(doc.requiredBrowserEngines) ? doc.requiredBrowserEngines : []
        for (const eng of REQUIRED_ENGINES) {
          if (!declEngs.includes(eng)) {
            errs.push(`perf-budgets.json requiredBrowserEngines missing "${eng}"`)
          }
        }
        const scenarios = doc.scenarios && typeof doc.scenarios === 'object' ? doc.scenarios : {}
        const coveredSpecs = new Set()
        const coveredEngs = new Set()
        let hasLaptopChrome = false
        let hasLaptopWebKit = false
        let hasIosSafariWebKit = false
        let hasMobileChromeWebKit = false
        let hasMobileChromeChromium = false
        for (const [name, lim] of Object.entries(scenarios)) {
          if (!lim || typeof lim !== 'object') continue
          if (lim.specClass) coveredSpecs.add(lim.specClass)
          if (lim.browserEngine) coveredEngs.add(lim.browserEngine)
          if (lim.maxFreezes120 !== 0 || lim.maxHitches50 !== 0 || lim.maxGpuDriverStalls50 !== 0) {
            errs.push(`perf-budgets.json scenario "${name}" must enforce maxFreezes120=0, maxHitches50=0, maxGpuDriverStalls50=0`)
          }
          if (lim.specClass === 'laptop' && lim.browserEngine === 'chromium') hasLaptopChrome = true
          if (lim.specClass === 'laptop' && lim.browserEngine === 'webkit') hasLaptopWebKit = true
          if (lim.specClass === 'mobile-ios-safari' && lim.browserEngine === 'webkit') hasIosSafariWebKit = true
          if (lim.specClass === 'mobile-chrome' && lim.browserEngine === 'webkit') hasMobileChromeWebKit = true
          if (lim.specClass === 'mobile-chrome' && lim.browserEngine === 'chromium') hasMobileChromeChromium = true
        }
        for (const req of REQUIRED_SPECS) {
          if (!coveredSpecs.has(req)) errs.push(`perf-budgets.json scenarios missing specClass="${req}"`)
        }
        for (const eng of REQUIRED_ENGINES) {
          if (!coveredEngs.has(eng)) errs.push(`perf-budgets.json scenarios missing browserEngine="${eng}"`)
        }
        if (!hasLaptopChrome || !hasLaptopWebKit) {
          errs.push('perf-budgets.json must budget BOTH Laptop Chrome (chromium) and Laptop Safari (webkit)')
        }
        if (!hasIosSafariWebKit) {
          errs.push('perf-budgets.json must budget Mobile iOS Safari on real WebKit (browserEngine="webkit")')
        }
        if (!hasMobileChromeWebKit || !hasMobileChromeChromium) {
          errs.push('perf-budgets.json must budget BOTH Mobile iOS Chrome CriOS (webkit) and Mobile Android Chrome (chromium)')
        }
        const hzSpecs = Array.isArray(doc.target120Hz?.specs) ? doc.target120Hz.specs : []
        for (const k of ['desktop1440p', 'laptopChromeRetina', 'laptopSafariRetina', 'mobileIosSafari', 'mobileIosChrome', 'mobileAndroidChrome']) {
          if (!hzSpecs.includes(k)) errs.push(`perf-budgets.json target120Hz.specs missing "${k}"`)
        }
      }
    }

    const specsSrc = readRel(absRoot, 'scripts/perf-specs.mjs')
    const gateSrc = readRel(absRoot, 'scripts/perf-gate.mjs')
    const b120Src = readRel(absRoot, 'scripts/bench-120hz-target.mjs')
    const b5v5Src = readRel(absRoot, 'scripts/bench-5v5-vs-prod.mjs')
    if (gateSrc != null || b120Src != null || b5v5Src != null) {
      if (specsSrc == null) {
        errs.push('scripts/perf-specs.mjs missing (required canonical All-Spec & Real-WebKit matrix)')
      } else {
        for (const tok of ['mobile-ios-safari', 'mobile-chrome', 'CriOS/', 'Android', 'launchWebKitBrowser', 'assertGuiHostReady']) {
          if (!specsSrc.includes(tok)) errs.push(`scripts/perf-specs.mjs missing required token "${tok}"`)
        }
      }
    }
    if (gateSrc != null) {
      for (const tok of ['laptopChromeDrill', 'laptopSafariDrill', 'mobileIosSafariDrill', 'mobileIosChromeDrill', 'mobileDrill4x', 'launchWebKitBrowser']) {
        if (!gateSrc.includes(tok)) errs.push(`scripts/perf-gate.mjs must execute "${tok}"`)
      }
    }
    if (b120Src != null) {
      for (const tok of ['desktop1440p', 'laptopChromeRetina', 'laptopSafariRetina', 'mobileIosSafari', 'mobileIosChrome', 'mobileAndroidChrome', 'launchWebKitBrowser']) {
        if (!b120Src.includes(tok)) errs.push(`scripts/bench-120hz-target.mjs must benchmark "${tok}"`)
      }
    }
    if (b5v5Src != null) {
      for (const tok of ['desktop1440p', 'desktopMac2x', 'laptopSafari2x', 'iphonePortrait3x', 'iphoneLandscape3x', 'iphoneChrome3x', 'androidChrome120', 'mobile4x', 'launchWebKitBrowser']) {
        if (!b5v5Src.includes(tok)) errs.push(`scripts/bench-5v5-vs-prod.mjs must benchmark "${tok}"`)
      }
    }
    record(
      'all-spec-perf-bench-baseline-lint',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'Desktop + Laptop (Chrome & Safari WebKit) + Mobile iOS Safari (WebKit) + Mobile Chrome (CriOS & Android) enforced across budgets, perf:gate & benchmarks',
    )
  }

  // 39. Shared GPU benchmark guard (lock + power preflight + OS cache warm) must stay wired in perf-gate.mjs
  {
    const errs = []
    const gateSrc = readRel(absRoot, 'scripts/perf-gate.mjs')
    const guardSrc = readRel(absRoot, 'scripts/gpu-bench-guard.mjs')
    if (gateSrc != null) {
      const stripped = stripJsComments(gateSrc)
      if (!guardSrc) errs.push('missing scripts/gpu-bench-guard.mjs')
      if (!/\bwithGpuBenchLock\s*\(/.test(stripped)) errs.push('scripts/perf-gate.mjs missing withGpuBenchLock()')
      if (!/\bcheckPowerPreflight\s*\(/.test(stripped)) errs.push('scripts/perf-gate.mjs missing checkPowerPreflight()')
      if (!/\bwarmStaticSiteCache\s*\(/.test(stripped)) errs.push('scripts/perf-gate.mjs missing warmStaticSiteCache()')
    }
    record(
      'gpu-bench-guard-wired',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'perf-gate enforces GPU lock, power preflight, and OS page-cache warm',
    )
  }

  // 40. Layer 1 (WebGPU Survey Single MaterialReferenceNode & Zero Redundant UV Matrix Uniforms)
  {
    const errs = []
    const slSrc = readArenaStripped('arena/survey-light.mjs')
    if (slSrc != null) {
      const mapRefs = slSrc.match(/\bmaterialReference\s*\(\s*['"]map['"]\s*,\s*['"]texture['"]\s*\)/g) || []
      if (mapRefs.length > 1) {
        errs.push(`arena/survey-light.mjs creates ${mapRefs.length} materialReference('map', 'texture') nodes (must share 1 base TextureNode to avoid N per-draw NodeUpdateType.OBJECT CPU updates & matrix uniforms)`)
      }
      if (/\.setUpdateMatrix\s*\(/.test(slSrc)) {
        errs.push('arena/survey-light.mjs must not call deprecated TextureNode.setUpdateMatrix() on three@0.188+')
      }
    }
    record(
      'webgpu-survey-single-map-reference',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'survey-light shares 1 materialReference("map","texture") without deprecated setUpdateMatrix() (0 extra per-draw CPU/uniform overhead)',
    )
  }

  // 41. Hard Lesson Guard: Chromium Metal benchmark scripts must disable macOS E-core demotion
  {
    const errs = []
    const CHROME_SCRIPTS = [
      'scripts/perf-gate.mjs',
      'scripts/bench-120hz-target.mjs',
      'scripts/bench-5v5-vs-prod.mjs',
      'scripts/verify-preview-matrix.mjs',
      'scripts/verify-oracle.mjs',
      'scripts/qualify-50p-hk-pvp.mjs',
    ]
    const specsSrc = readRel(absRoot, 'scripts/perf-specs.mjs')
    if (specsSrc != null) {
      if (!specsSrc.includes('MacAllowBackgroundingRenderProcesses') || !specsSrc.includes('UseEcoQoSForBackgroundProcess')) {
        errs.push('scripts/perf-specs.mjs must include MacAllowBackgroundingRenderProcesses,UseEcoQoSForBackgroundProcess in CHROMIUM_METAL_P_CORE_FEATURES')
      }
    }
    for (const rel of CHROME_SCRIPTS) {
      const src = readRel(absRoot, rel)
      if (src == null) continue
      const hasShared = /\bbuildChromiumMetalArgs\s*\(/.test(stripJsComments(src))
      const hasDirect = src.includes('MacAllowBackgroundingRenderProcesses') && src.includes('UseEcoQoSForBackgroundProcess')
      if (!hasShared && !hasDirect) {
        errs.push(`${rel} must use buildChromiumMetalArgs() or MacAllowBackgroundingRenderProcesses,UseEcoQoSForBackgroundProcess to prevent macOS E-core demotion`)
      }
    }
    record(
      'chromium-metal-pcore-flags',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'all 6 Chromium Metal scripts enforce P-core flags (zero macOS E-core demotion)',
    )
  }

  // 42. Hard Lesson Guard: roads.mjs must tag asphalt/raised/signs keepCpuArray=true at construction
  {
    const errs = []
    const roadsSrc = readArenaStripped('arena/roads.mjs')
    if (roadsSrc != null && /\basphalt\b/.test(roadsSrc) && /\braised\b/.test(roadsSrc) && /\bsigns\b/.test(roadsSrc)) {
      for (const name of ['asphalt', 'raised', 'signs']) {
        if (!new RegExp(`\\b${name}\\?\\.geometry\\)\\s*${name}\\.geometry\\.userData\\.keepCpuArray\\s*=\\s*true`).test(roadsSrc)) {
          errs.push(`arena/roads.mjs missing ${name}.geometry.userData.keepCpuArray = true at construction (prevents WebGPU CPU-array wipe before rebuild)`)
        }
      }
    }
    record(
      'roads-keep-cpu-array-early',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'roads.mjs protects asphalt/raised/signs geometries with keepCpuArray=true at construction',
    )
  }

  // 43. Hard Lesson Guard: hud.mjs must invalidate cached #notice rect when sibling #hudInvite toggles placement
  {
    const errs = []
    const hudSrc = readArenaStripped('arena/hud.mjs')
    if (hudSrc != null && /noticeRectScratch/.test(hudSrc)) {
      if (!/\binviteLayoutChanged\b/.test(hudSrc)) {
        errs.push('arena/hud.mjs must track inviteLayoutChanged to re-measure cached #notice rect when #hudInvite sibling placement changes')
      }
    }
    record(
      'hud-sibling-notice-invalidation',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'hud.mjs invalidates cached #notice DOM rect on sibling #hudInvite visibility/placement change',
    )
  }

  // 44. Hard Lesson Guard: water-mirror shadow anti-stacking & crowd reflection culling
  {
    const errs = []
    const mirrorSrc = readArenaStripped('arena/water-mirror.mjs')
    if (mirrorSrc != null && /\bplanarMirror\b|\bshadowBusyFrame\b/.test(mirrorSrc)) {
      if (!/\bshadowBusyFrame\b/.test(mirrorSrc)) {
        errs.push('arena/water-mirror.mjs must skip planar mirror redraw on shadowBusyFrame (prevents shadow+mirror frame stacking)')
      }
    }
    const formSrc = readArenaStripped('arena/formation.mjs')
    if (formSrc != null && /distantProxies/.test(formSrc)) {
      if (!/\.noReflection\s*=\s*true/.test(formSrc)) {
        errs.push('arena/formation.mjs must set distantProxies mesh.userData.noReflection = true')
      }
    }
    record(
      'mirror-shadow-antistack-crowd-cull',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'water-mirror guards shadowBusyFrame stacking and formation culls distantProxies/crowd rigs from reflections',
    )
  }

  // 45. Hard Lesson Guard: persistent build cache must live outside output/ (survives rm -rf output & fresh worktrees)
  {
    const errs = []
    const packSrc = readRel(absRoot, 'arena/pack.mjs')
    if (packSrc != null && /path\.resolve\s*\(\s*['"]output\/arena-cache['"]\s*\)/.test(stripJsComments(packSrc))) {
      errs.push('arena/pack.mjs must not hardcode output/arena-cache (use resolveArenaCacheDir() outside output/)')
    }
    const ktxSrc = readRel(absRoot, 'scripts/bake-ktx2.mjs')
    if (ktxSrc != null && /path\.resolve\s*\(\s*['"]output\/arena-cache\/ktx2['"]\s*\)/.test(stripJsComments(ktxSrc))) {
      errs.push('scripts/bake-ktx2.mjs must not hardcode output/arena-cache/ktx2 (use resolveArenaCacheDir())')
    }
    record(
      'persistent-arena-cache-outside-output',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'arena/pack.mjs & bake-ktx2.mjs use persistent cross-worktree cache outside output/',
    )
  }

  // 46. Staged public-repo hygiene (pre-commit only)
  if (checkStaged) {
    const errs = []
    const files = stagedFiles ?? listStagedFiles(absRoot)
    for (const rel of files) {
      const norm = rel.replaceAll('\\', '/')
      if (norm === 'node_modules' || norm.startsWith('node_modules/') || norm.includes('/node_modules/')) {
        errs.push(`node_modules staged: ${norm}`)
        continue
      }
      if (HYGIENE_SELF_EXEMPT.has(norm)) continue
      if (!/\.(?:m?js|cjs|ts|jsonc?|html|css|md|sh|txt|svg)$/i.test(norm)) continue
      const content = stagedFiles ? readRel(absRoot, norm) : readStagedContent(absRoot, norm)
      if (content == null) continue
      if (PRIVATE_USER_PATH_RE.test(content)) errs.push(`private user path in staged ${norm}`)
      if (PRIVATE_BLEND_RE.test(content)) errs.push(`private .blend reference in staged ${norm}`)
    }
    record(
      'public-repo-hygiene',
      errs.length === 0,
      errs.length ? errs.join('; ') : `staged hygiene clean (${files.length} file(s))`,
    )
  }

  // v1.32 Victoria Peak freeze: a hidden coarse-mobile mesh whose CPU arrays were released before
  // upload was re-shown (0-byte GPUBuffers -> drawIndexed validation error every frame -> frozen /
  // black 3D canvas). Lock every link of that chain plus the gate that must catch it on real WebKit.
  // Each guard binds to the construct it protects, so fixture repos without that code stay neutral.
  {
    const errs = []
    const src = rel => { const raw = readRel(absRoot, rel); return raw == null ? null : stripJsComments(raw) }
    const tm = src('arena/texture-memory.mjs')
    if (tm && /function releaseStaticSceneCpuMemory\b/.test(tm) &&
        (!/export function sealDisposedMesh\b/.test(tm) || !/isHiddenMobile\) sealDisposedMesh\(obj\)/.test(tm))) {
      errs.push('arena/texture-memory.mjs must seal hidden meshes released before upload (sealDisposedMesh)')
    }
    const air = src('arena/airspace.mjs')
    if (air && /function prepareHiddenSceneForCompile\b/.test(air) && !/if\(obj\.userData\?\.mobileDisposed\)return/.test(air)) {
      errs.push('prepareHiddenSceneForCompile must skip mobileDisposed meshes')
    }
    if (air && /surveyDistricts\(scene,paths,/.test(air) && !/landmarks\.onReady\(id, visible\)/.test(air)) {
      errs.push('district eviction must restore procedural landmarks (landmarks.onReady(id, visible))')
    }
    const range = src('arena/survey-range.mjs')
    if (range && /function limitDistrictDraw\b/.test(range) && !/if\(a>b\)\s*\{\s*g\.setDrawRange\(start,0\)/.test(range)) {
      errs.push('limitDistrictDraw must keep empty draw ranges inside the index buffer')
    }
    const sl = src('arena/survey-light.mjs')
    if (sl && (/TSL\.normalize\(TSL\.vec2\(/.test(sl) || /TSL\.normalize\(nrmV\)/.test(sl))) {
      errs.push('arena/survey-light.mjs uses NaN-prone normalize on a possibly zero-length vector')
    }
    const und = src('arena/terrain-understorey.mjs')
    if (und && /ensureLeaves\(\)/.test(und) && !/syncInstStorage\(leaves,/.test(und)) {
      errs.push('Upland branches must upload their WebGPU _wgInstStorage mirror')
    }
    const gate = src('scripts/perf-gate.mjs')
    if (gate && /function runWebKitSpecDrill\b/.test(gate)) {
      if (!/mobilePeakRoute/.test(gate) || !/zeroSizeBuffers/.test(gate)) {
        errs.push('perf-gate must replay the mobile Peak route on real WebKit and assert zero uncaptured errors / zero-size GPUBuffers')
      }
      if (!/addScriptToEvaluateOnNewDocument.*WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT/.test(gate)) {
        errs.push('perf-gate Chromium runner must inject WEBGPU_UNCAPTURED_ERROR_INIT_SCRIPT via addScriptToEvaluateOnNewDocument')
      }
      if (!/canvasFrozen/.test(gate) || !/canvasBlack/.test(gate)) {
        errs.push('perf-gate must check swapchain canvasFrozen and canvasBlack pixel liveness')
      }
    }
    const rb = src('arena/renderer-backend.mjs')
    if (rb && /function createArenaRenderer\b/.test(rb)) {
      if (!/uncapturederror/.test(rb) || !/\.lost\?\.then/.test(rb) || !/zeroSizeBufferAttempts/.test(rb)) {
        errs.push('arena/renderer-backend.mjs must hook GPUDevice uncapturederror, .lost, and zeroSizeBufferAttempts guard')
      }
    }
    const mainSrc = src('arena/main.mjs')
    if (mainSrc && /createRenderWorkerGame\(/.test(mainSrc) && (!/onGpuError:handleGpuError/.test(mainSrc) || !/telemetry\.flush\('freeze-alert'\)/.test(mainSrc))) {
      errs.push('arena/main.mjs must wire onGpuError into telemetry freeze-alert flushing')
    }
    const lm = src('arena/lm-materials.mjs')
    if (lm && /TSL\.normalize\(TSL\.vec3\(outward\.z/.test(lm)) {
      errs.push('arena/lm-materials.mjs must use zero-safe normalization instead of raw TSL.normalize(TSL.vec3(outward.z, ...))')
    }
    const b120 = src('scripts/bench-120hz-target.mjs')
    if (b120 && /function evaluate120HzTarget\b/.test(b120) && (!/webgpuUncapturedErrors/.test(b120) || !/zeroSizeBuffers/.test(b120))) {
      errs.push('scripts/bench-120hz-target.mjs must fail closed on webgpuUncapturedErrors and zeroSizeBuffers')
    }
    record(
      'webgpu-peak-freeze-guards',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'sealed released meshes, 0B-buffer runtime guard, GPU error telemetry, clamped draw ranges, NaN-safe normals, bough storage sync, Chromium+WebKit swapchain liveness gates',
    )
  }

  // Phase 2 Cartridge Guards 1 & 2 (single shared read + comment strip pass):
  //   no-hardcoded-unit-branches & no-arena-trio-js-imports
  {
    const arenaFiles = listArenaSourceFiles(absRoot)
    const banned = [
      /\bp\.unit\s*===\s*\d/,
      /\bq\.unit\s*===\s*\d/,
      /\bpilot\.unit\s*===\s*\d/,
      /\btrioSlug\s*===/,
      /\btrioMuzzles\b/,
      /\bisLegacyFreedom\b/,
    ]
    const impRe = /(?:from\s+|import\s*\(\s*)['"]\.\.\/trio\//
    const branchHits = []
    const importHits = []
    for (const rel of arenaFiles) {
      const raw = readRel(absRoot, rel)
      if (raw == null) continue
      const needsBranch = raw.includes('.unit') || raw.includes('trioSlug') || raw.includes('trioMuzzles') || raw.includes('isLegacyFreedom')
      const needsImport = raw.includes('../trio/')
      if (!needsBranch && !needsImport) continue
      const text = stripJsComments(raw)
      if (needsBranch) {
        for (const re of banned) {
          const m = re.exec(text)
          if (m) branchHits.push(`${rel}: ${m[0]}`)
        }
      }
      if (needsImport && impRe.test(text)) importHits.push(rel)
    }
    record(
      'no-hardcoded-unit-branches',
      branchHits.length === 0,
      branchHits.length ? branchHits.join('; ') : 'zero hardcoded unit ID/trioSlug/trioMuzzles/isLegacyFreedom branches in arena/*.mjs',
    )
    record(
      'no-arena-trio-js-imports',
      importHits.length === 0,
      importHits.length ? `forbidden ../trio/ import in: ${importHits.join(', ')}` : 'zero ../trio/ imports across arena/*.mjs',
    )
  }

  // Phase 2 Cartridge Guard 3: cartridge-socket-and-timeline-contract
  {
    const unitsDir = path.join(absRoot, 'units')
    const errs = []
    if (!fs.existsSync(unitsDir)) {
      errs.push('missing units/ directory')
    } else {
      const slugs = fs.readdirSync(unitsDir).filter(d => fs.existsSync(path.join(unitsDir, d, 'unit.spec.json'))).sort()
      if (slugs.length < 1) errs.push('no units/*/unit.spec.json files found')
      const reqLocales = ['en', 'zh-HK', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']
      const reqSockets = ['eye1P', 'gripR', 'gripL', 'forearmMountL']
      const reqTimeline = ['clip', 'windupFrames', 'activeHitWindow', 'cancelWindow', 'lungeImpulse', 'downValue', 'hitStopMs', 'vfxCueFrame', 'audioCueFrame']
      for (const slug of slugs) {
        const raw = fs.readFileSync(path.join(unitsDir, slug, 'unit.spec.json'), 'utf8')
        let s = null
        try { s = JSON.parse(raw) } catch (e) { errs.push(`${slug}: invalid JSON (${e.message})`); continue }
        if (s.schemaVersion !== 2) errs.push(`${slug}: schemaVersion !== 2`)
        for (const loc of reqLocales) {
          if (!s.locales?.[loc]?.name || !s.locales?.[loc]?.shortTag) errs.push(`${slug}: missing locales.${loc}`)
        }
        for (const sk of reqSockets) {
          if (typeof s.sockets?.[sk] !== 'string' || !s.sockets[sk]) errs.push(`${slug}: missing sockets.${sk}`)
        }
        if (!Array.isArray(s.sockets?.damageVents) || s.sockets.damageVents.length < 1) errs.push(`${slug}: missing sockets.damageVents`)
        if (!Array.isArray(s.hideIn1P)) errs.push(`${slug}: missing hideIn1P`)
        if (!s.attachmentStates || !Object.keys(s.attachmentStates).length) errs.push(`${slug}: missing attachmentStates`)
        if (!s.damageModel?.tiers || s.damageModel.tiers.length < 2) errs.push(`${slug}: missing damageModel.tiers`)
        if (!s.reactions || !Number.isFinite(s.reactions.flinchDeg)) errs.push(`${slug}: missing reactions`)
        if (!s.statusProfiles || !Object.keys(s.statusProfiles).length) errs.push(`${slug}: missing statusProfiles`)
        const tlEntries = Object.entries(s.actionTimeline || {})
        if (!tlEntries.length) errs.push(`${slug}: empty actionTimeline`)
        for (const [aid, row] of tlEntries) {
          for (const k of reqTimeline) {
            if (row?.[k] === undefined || row?.[k] === null) errs.push(`${slug}: actionTimeline.${aid} missing ${k}`)
          }
        }
        if (PRIVATE_USER_PATH_RE.test(raw) || PRIVATE_BLEND_RE.test(raw)) errs.push(`${slug}: private path leak`)
      }
    }
    record(
      'cartridge-socket-and-timeline-contract',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'all units/*/unit.spec.json satisfy Cartridge v2 sockets, 7 locales, 60Hz actionTimeline, and D8 contract',
    )
  }

  // v1.36 Repeat Perf Lesson Guards (single fast pass, zero fixture churn):
  //   A. r188 TSL Node.prototype.update & deprecated WebGPU.TempNode
  //   B. Multi-unit GPU LRU headroom + pre-loop onActiveUnits + Desktop Hangar 4-suit warmup
  //   C. Worker DO world sim prewarm (zero lazy mid-match 53ms stalls)
  //   D. Zero-alloc Cartridge pose & cached damage tier sorting
  {
    const errs = []
    const arenaFiles = listArenaSourceFiles(absRoot)
    // Sub-guard A: r188 Node.prototype.update & TempNode
    for (const rel of arenaFiles) {
      const raw = readRel(absRoot, rel)
      if (raw == null) continue
      const hasBind = raw.includes('.update.bind(')
      const hasTemp = raw.includes('TempNode')
      if (!hasBind && !hasTemp) continue
      const stripped = stripJsComments(raw)
      if (hasTemp && /\bWebGPU\.TempNode\b/.test(stripped)) {
        errs.push(`${rel} extends deprecated WebGPU.TempNode (extend WebGPU.Node on three@0.188+)`)
      }
      if (hasBind) {
        const lines = stripped.split('\n')
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          if (line.includes('.update.bind(') && !line.includes('skeleton.update.bind') && !line.includes('WebGPU.Node.prototype.update')) {
            errs.push(`${rel}:${i + 1} binds .update without guarding against WebGPU.Node.prototype.update (r188 Abstract function warn storm)`)
          }
        }
      }
    }
    // Sub-guard B: Multi-unit GPU LRU & Desktop Hangar 4-suit warmup
    const afRaw = readRel(absRoot, 'arena/client-autofit.mjs')
    if (afRaw != null && afRaw.includes('function selectClientProfile')) {
      const afStripped = stripJsComments(afRaw)
      const profBody = extractFunctionBody(afStripped, 'selectClientProfile') || ''
      const softRe = /rigSoftGpuMb\s*:\s*([^,\n]+)/g
      let m
      while ((m = softRe.exec(profBody)) !== null) {
        const expr = m[1].trim()
        const nums = [...expr.matchAll(/\b(\d+)\b/g)].map(x => Number(x[1]))
        for (const n of nums) {
          if (n < 300) {
            errs.push(`arena/client-autofit.mjs rigSoftGpuMb literal ${n} < 300 MB (below ~276 MB q=1 city baseline -> LRU thrash)`)
          }
        }
        const ctxBefore = profBody.slice(Math.max(0, m.index - 320), m.index)
        if (/:\s*(\d+)$/.test(expr)) {
          const deskVal = Number(expr.match(/:\s*(\d+)$/)[1])
          if (deskVal < 550) {
            errs.push(`arena/client-autofit.mjs desktop rigSoftGpuMb ${deskVal} < 550 MB (below ~458 MB q=2 city+rigs baseline -> LRU thrash)`)
          }
        } else if (/^\d+$/.test(expr) && /android-webgpu-120/.test(ctxBefore) && Number(expr) < 450) {
          errs.push(`arena/client-autofit.mjs android rigSoftGpuMb ${expr} < 450 MB`)
        }
      }
    }
    const formRaw = readRel(absRoot, 'arena/formation.mjs')
    if (formRaw != null && formRaw.includes('ensureUnit')) {
      const formStripped = stripJsComments(formRaw)
      const updBody = extractFunctionBody(formStripped, 'update')
      if (updBody) {
        const actIdx = updBody.indexOf('onActiveUnits')
        const ensIdx = updBody.indexOf('options?.ensureUnit')
        if (ensIdx >= 0 && (actIdx < 0 || actIdx > ensIdx)) {
          errs.push('arena/formation.mjs must call onActiveUnits BEFORE options?.ensureUnit in update() to protect loading rival units from LRU eviction')
        }
      }
      if (!/\bfunction\s+warmUnitAssets\s*\(/.test(formStripped)) {
        errs.push('arena/formation.mjs missing function warmUnitAssets() for Desktop Hangar 4-suit prewarm')
      }
    }
    const airRaw = readRel(absRoot, 'arena/airspace.mjs')
    if (airRaw != null && airRaw.includes('async function prepareFlightAsync') && airRaw.includes('unitLoader')) {
      const airStripped = stripJsComments(airRaw)
      const pfBody = extractFunctionBody(airStripped, 'prepareFlightAsync') || ''
      const ensIdx = pfBody.indexOf('unitLoader.ensureUnit')
      const warmIdx = pfBody.indexOf('fleet.warmUnitAssets')
      const combatIdx = pfBody.indexOf('warmWebGpuCombatPassAsync()')
      if (ensIdx < 0 || warmIdx < 0 || (combatIdx >= 0 && (ensIdx > combatIdx || warmIdx > combatIdx))) {
        errs.push('arena/airspace.mjs prepareFlightAsync() must call unitLoader.ensureUnit + fleet.warmUnitAssets before warmWebGpuCombatPassAsync()')
      }
    }
    // Sub-guard C: Worker DO world sim prewarm
    const workerRaw = readRel(absRoot, 'arena/worker.mjs')
    if (workerRaw != null && workerRaw.includes('class MatchRoom')) {
      const workerStripped = stripJsComments(workerRaw)
      const pwBody = extractFunctionBody(workerStripped, 'prewarmWorkerWorldSim')
      if (!pwBody) {
        errs.push('arena/worker.mjs missing prewarmWorkerWorldSim() to eliminate lazy mid-match DO stalls')
      } else {
        for (const fn of ['ensureSimWasmSync', 'prewarmShoreStems', 'prewarmRoadCraters', 'prewarmStaticProps', 'prewarmDynamicDestructibles']) {
          if (!pwBody.includes(fn)) errs.push(`arena/worker.mjs prewarmWorkerWorldSim() missing ${fn}()`)
        }
      }
    }
    // Sub-guard D: Zero-alloc Cartridge pose & cached damage tier sorting
    const srRaw = readRel(absRoot, 'arena/status-registry.mjs')
    if (srRaw != null && srRaw.includes('function computeDamageState')) {
      const srStripped = stripJsComments(srRaw)
      const cdsBody = extractFunctionBody(srStripped, 'computeDamageState') || ''
      if (!srStripped.includes('sortedTiersCache') || /\[\s*\.\.\.tiers\s*\]\.sort/.test(cdsBody)) {
        errs.push('arena/status-registry.mjs computeDamageState() must use WeakMap sortedTiersCache (zero per-frame array clone/sort)')
      }
    }
    const cpRaw = readRel(absRoot, 'arena/cartridge-player.mjs')
    if (cpRaw != null && cpRaw.includes('function createCartridgePlayer')) {
      const cpStripped = stripJsComments(cpRaw)
      const animBody = extractFunctionBody(cpStripped, 'animate') || ''
      if (/userData\.gear\s*=\s*\{/.test(animBody)) {
        errs.push('arena/cartridge-player.mjs animate() allocates a fresh userData.gear object literal every frame')
      }
      if (/pickClip\s*\(\s*\[/.test(animBody)) {
        errs.push('arena/cartridge-player.mjs animate() allocates a fresh array inside pickClip([...]) every frame')
      }
    }
    record(
      'v136-repeat-perf-lesson-guards',
      errs.length === 0,
      errs.length ? errs.join('; ') : 'r188 Node/TempNode clean, LRU headroom + Hangar 4-suit prewarm intact, DO sim prewarmed, Cartridge pose zero-alloc',
    )
  }

  return {
    ok: failures.length === 0,
    checks,
    failures,
  }
}

function main() {
  const args = new Set(process.argv.slice(2))
  const checkStaged = args.has('--check-staged')
  const json = args.has('--json')
  const started = performance.now()
  const res = runPerfInvariantChecks(process.cwd(), { checkStaged })
  const elapsedMs = Math.round(performance.now() - started)

  if (json) {
    console.log(JSON.stringify({ ...res, elapsedMs }, null, 2))
  } else if (res.ok) {
    console.log(`[perf-invariants] PASS (${res.checks.length}/${res.checks.length} checks in ${elapsedMs}ms)`)
  } else {
    console.error(`[perf-invariants] FAIL (${res.failures.length}/${res.checks.length} failed in ${elapsedMs}ms):`)
    for (const f of res.failures) {
      console.error(`  - [${f.id}] ${f.detail}`)
    }
  }
  process.exit(res.ok ? 0 : 1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
