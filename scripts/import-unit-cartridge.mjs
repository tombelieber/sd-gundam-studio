#!/usr/bin/env node
// Zero-code Unit Cartridge compiler CLI (D2 + D4):
//   npm run unit:import -- <slug> [--glb <path>] [--spec <path>] [--out <dir>] [--source-root <dir>]
//
// Validates unit.spec.json v2 (7 locales, Blender sockets, 60Hz actionTimeline,
// damageModel, reactions, statusProfiles), injects missing Blender-authored sockets,
// samples any non-GLB 60fps procedural clips into 65536-lattice RDP curves, bakes
// 4 Meshopt LODs + cavity into <slug>.cartridge.bin, and updates cartridges manifest.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { bakeRig } from '../arena/bake-rig.mjs'
import { validateCartridgeSpecV2 } from '../arena/cartridge-format.mjs'

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

function parseArgs(argv) {
  let slug = ''
  let glb = ''
  let spec = ''
  let extraActionsGlb = ''
  let outDir = path.join(REPO_ROOT, 'output', 'cartridges')
  let sourceRoot = process.env.STUDIO_OUTPUT_ROOT || process.env.TRIO_ROOT || ''
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--glb' && argv[i + 1]) glb = argv[++i]
    else if (a.startsWith('--glb=')) glb = a.slice(6)
    else if (a === '--extra-actions-glb' && argv[i + 1]) extraActionsGlb = argv[++i]
    else if (a.startsWith('--extra-actions-glb=')) extraActionsGlb = a.slice(20)
    else if (a === '--spec' && argv[i + 1]) spec = argv[++i]
    else if (a.startsWith('--spec=')) spec = a.slice(7)
    else if (a === '--out' && argv[i + 1]) outDir = argv[++i]
    else if (a.startsWith('--out=')) outDir = a.slice(6)
    else if (a === '--source-root' && argv[i + 1]) sourceRoot = argv[++i]
    else if (a.startsWith('--source-root=')) sourceRoot = a.slice(14)
    else if (!a.startsWith('-') && !slug) slug = a
  }
  return { slug, glb, spec, extraActionsGlb, outDir, sourceRoot }
}

function resolveDefaultGlb(slug, spec, sourceRoot) {
  if (sourceRoot) {
    const root = path.resolve(sourceRoot)
    const candidates = spec?.capabilities?.hasLegacyBodyFrame
      ? [path.join(root, 'Freedom.glb'), path.join(root, slug, 'model.glb')]
      : [path.join(root, 'trio', slug, 'model.glb'), path.join(root, slug, 'model.glb')]
    for (const c of candidates) {
      if (fs.existsSync(c)) return c
    }
  }
  return ''
}

function createSamplerForTrio(slug, links, rest) {
  const nodes = {}
  const dummyPool = new Map()
  const restVecs = rest.map(v => ({
    p: new T.Vector3(v[0], v[1], v[2]),
    q: new T.Quaternion(v[3], v[4], v[5], v[6]).normalize(),
    s: new T.Vector3(v[7], v[8], v[9]),
  }))
  const objs = links.map((l, idx) => {
    const o = new T.Object3D()
    o.name = l.name
    o.position.copy(restVecs[idx].p)
    o.quaternion.copy(restVecs[idx].q)
    o.scale.copy(restVecs[idx].s)
    nodes[l.name] = o
    return o
  })
  for (let i = 0; i < links.length; i++) {
    const pid = links[i].parent?.id ?? -1
    if (pid >= 0 && objs[pid]) objs[pid].add(objs[i])
  }
  const safeNodes = new Proxy(nodes, {
    get(target, prop) {
      if (typeof prop !== 'string') return Reflect.get(target, prop)
      if (target[prop]) return target[prop]
      let d = dummyPool.get(prop)
      if (!d) { d = new T.Object3D(); d.name = prop; dummyPool.set(prop, d) }
      return d
    },
  })
  const euler = new T.Euler()
  const qTmp = new T.Quaternion()
  const pTmp = new T.Vector3()
  const invQ = new T.Quaternion()
  const zAxis = new T.Vector3(0, 0, 1)
  const parentFrame = o => {
    if (!o?.parent) return invQ.identity()
    o.parent.updateWorldMatrix(true, false)
    return invQ.setFromRotationMatrix(o.parent.matrixWorld).invert()
  }
  const reset = () => {
    for (let i = 0; i < objs.length; i++) {
      objs[i].position.copy(restVecs[i].p)
      objs[i].quaternion.copy(restVecs[i].q)
      objs[i].scale.copy(restVecs[i].s)
    }
    for (const d of dummyPool.values()) {
      d.position.set(0, 0, 0); d.quaternion.identity(); d.scale.set(1, 1, 1)
    }
  }
  const makeNozzles = side => {
    const toes = nodes.Sole0L ? ['0', '1', '2', '3', '4']
      : nodes.SoleRearInnerL ? ['', 'Inner', 'Outer', 'Rear', 'RearInner']
        : nodes.SoleInnerL ? ['Inner', 'Outer', 'Rear'] : ['']
    return toes.map(id => 'Sole' + id + side).filter(k => nodes[k])
  }
  const adapter = {
    n: safeNodes,
    fire: 0,
    soles: { L: makeNozzles('L'), R: makeNozzles('R') },
    drives: nodes.JetUpperL
      ? { L: ['JetUpperL', 'JetLowerL'], R: ['JetUpperR', 'JetLowerR'] }
      : { L: ['JetL'].filter(k => nodes[k]), R: ['JetR'].filter(k => nodes[k]) },
    destinyLight: { clear() {}, draw() {}, set() {} },
    justiceTrail: { clear() {}, draw() {}, push() {} },
    reset,
    rot(key, x = 0, y = 0, z = 0) {
      const o = nodes[key]; if (!o) return
      o.quaternion.multiply(qTmp.setFromEuler(euler.set(x || 0, y || 0, z || 0)))
    },
    move(key, x = 0, y = 0, z = 0) {
      const o = nodes[key]; if (!o) return
      o.position.add(pTmp.set(x || 0, y || 0, z || 0))
    },
    world(key, x = 0, y = 0, z = 0) {
      const o = nodes[key]; if (!o) return new T.Vector3(x || 0, y || 0, z || 0)
      return o.localToWorld(new T.Vector3(x || 0, y || 0, z || 0))
    },
    place(key, target, x, y, z, rx, ry, rz, k = 1) {
      if (k <= 0) return
      const o = nodes[key], anchor = nodes[target]
      if (!o || !anchor || !o.parent) return
      anchor.localToWorld(pTmp.set(x || 0, y || 0, z || 0))
      o.position.lerp(o.parent.worldToLocal(pTmp), k)
      qTmp.setFromEuler(euler.set(rx || 0, ry || 0, rz || 0))
      anchor.getWorldQuaternion(invQ)
      qTmp.premultiply(invQ).premultiply(parentFrame(o))
      o.quaternion.slerp(qTmp, k)
    },
    aim(key, target, k = 1) {
      const o = nodes[key]; if (!o || !target) return
      o.getWorldPosition(pTmp); pTmp.subVectors(target, pTmp)
      if (pTmp.lengthSq() < 1e-10) return
      pTmp.normalize().applyQuaternion(parentFrame(o))
      qTmp.setFromUnitVectors(zAxis, pTmp)
      o.quaternion.slerp(qTmp, k)
    },
    jet() {}, trimJet() {}, glow() {}, line() {}, beam() {}, cable() {}, shield() {}, spark() {}, sound() {},
  }
  const read = () => objs.map(o => [
    +o.position.x.toFixed(6), +o.position.y.toFixed(6), +o.position.z.toFixed(6),
    +o.quaternion.x.toFixed(6), +o.quaternion.y.toFixed(6), +o.quaternion.z.toFixed(6), +o.quaternion.w.toFixed(6),
    +o.scale.x.toFixed(6), +o.scale.y.toFixed(6), +o.scale.z.toFixed(6),
  ])
  return { adapter, reset, read }
}

const COMMON_CLIPS = new Set(['idle', 'flight', 'dash', 'arrival', 'flip', 'guard', 'rifle', 'vulcan'])
const CLIP_DURATIONS = {
  idle: 4.0, flight: 5.0, dash: 4.0, arrival: 6.0, flip: 4.0, guard: 4.0, rifle: 4.2, vulcan: 3.5,
  cannon: 4.2, arondight: 4.2, arondightEX: 4.0, palma: 3.6, flash: 4.2, flashSaber: 4.0, blast: 4.2,
  light: 3.53, folded: 1.5, spread: 2.93, solidus: 2.6, shieldLong: 1.7,
  edge: 4.2, grapple: 4.0, lacerta: 3.6, staff: 4.0, griffon: 3.8, hyper: 3.8, fatum: 4.0, justiceEX: 4.0,
  ride: 3.23, wingedge: 1.7, stowed: 1.1,
  mounted: 3.8, dragoon: 4.0, crossFire: 4.0, spikes: 3.8, legendEx: 4.0, formation: 3.0, disc: 2.6, raised: 2.0, aegis: 2.6,
}

async function sampleProceduralClips(slug, spec, links, rest, existingActions = null) {
  const evaluatorPath = path.join(REPO_ROOT, 'trio', `${slug}.js`)
  if (!fs.existsSync(evaluatorPath)) return {}
  let animateUnit = null
  let restMotion = null
  try {
    const commonMod = await import(pathToFileURL(path.join(REPO_ROOT, 'trio', 'common.js')).href)
    restMotion = commonMod.restMotion
    try {
      const unitMod = await import(pathToFileURL(evaluatorPath).href)
      animateUnit = unitMod.animate
    } catch {
      const { build } = await import('esbuild')
      const bundled = await build({
        entryPoints: [evaluatorPath],
        bundle: true,
        format: 'esm',
        platform: 'neutral',
        external: ['three'],
        write: false,
      })
      const tmpEval = path.join(REPO_ROOT, 'output', `.tmp-eval-${slug}-${process.pid}.mjs`)
      fs.mkdirSync(path.dirname(tmpEval), { recursive: true })
      fs.writeFileSync(tmpEval, bundled.outputFiles[0].text)
      try {
        const unitMod = await import(pathToFileURL(tmpEval).href)
        animateUnit = unitMod.animate
      } finally {
        try { fs.unlinkSync(tmpEval) } catch {}
      }
    }
  } catch {
    return {}
  }
  if (typeof animateUnit !== 'function') return {}
  const { adapter, reset, read } = createSamplerForTrio(slug, links, rest)
  const samples = {}
  const names = (Array.isArray(spec.clipNames) ? spec.clipNames : []).filter(n => !existingActions?.[n])
  const sampleRate = 60
  // Keep baked Cartridge clips compact & fast (sample at 60Hz over full duration capped cleanly at 3.5s)
  for (const name of names) {
    const dur = Math.min(3.5, CLIP_DURATIONS[name] || 2.8)
    const count = Math.max(2, Math.round(dur * sampleRate))
    const frames = []
    for (let f = 0; f <= count; f++) {
      const t = f / sampleRate
      reset()
      try {
        if (COMMON_CLIPS.has(name) && restMotion) restMotion(adapter, slug, name, t, dur)
        animateUnit(adapter, name, t, dur)
      } catch {}
      frames.push(read())
    }
    samples[name] = frames
  }
  return samples
}

export async function importUnitCartridge({ slug, glb = '', spec: specPath = '', extraActionsGlb = '', outDir = path.join(REPO_ROOT, 'output', 'cartridges'), sourceRoot = '', quiet = false } = {}) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    throw new Error(`Invalid unit slug "${slug}"`)
  }
  const resolvedSpecPath = specPath ? path.resolve(specPath) : path.join(REPO_ROOT, 'units', slug, 'unit.spec.json')
  if (!fs.existsSync(resolvedSpecPath)) {
    throw new Error(`Missing unit spec: ${resolvedSpecPath}`)
  }
  const spec = JSON.parse(fs.readFileSync(resolvedSpecPath, 'utf8'))
  const validation = validateCartridgeSpecV2(spec)
  if (!validation.ok) {
    throw new Error(`Cartridge spec validation failed for "${slug}": ${validation.errors.join('; ')}`)
  }
  const resolvedGlb = glb ? path.resolve(glb) : resolveDefaultGlb(slug, spec, sourceRoot)
  if (!resolvedGlb || !fs.existsSync(resolvedGlb)) {
    throw new Error(`Missing source GLB for "${slug}" (pass --glb <path> or set STUDIO_OUTPUT_ROOT)`)
  }
  const autoExtra = (!extraActionsGlb && spec?.capabilities?.hasLegacyBodyFrame)
    ? path.join(path.dirname(resolvedGlb), 'sf-ggen-actions.glb')
    : ''
  const resolvedExtra = extraActionsGlb
    ? path.resolve(extraActionsGlb)
    : (autoExtra && fs.existsSync(autoExtra) ? autoExtra : '')

  const packed = await bakeRig(resolvedGlb, {
    spec,
    extraActionsGlb: resolvedExtra || undefined,
    quiet: true,
    sampleExtraClips: async ({ scene, links, rest, existingActions }) => {
      if (scene.getObjectByName('ZGMF-X20A')) return {}
      return sampleProceduralClips(slug, spec, links, rest, existingActions)
    },
  })

  const raw = gunzipSync(packed)
  const hLen = raw.readUInt32LE(0)
  const head = JSON.parse(raw.subarray(4, 4 + hLen).toString('utf8'))
  const sha = createHash('sha256').update(packed).digest('hex').slice(0, 16)

  fs.mkdirSync(path.resolve(outDir), { recursive: true })
  const dest = path.resolve(outDir, `${slug}.cartridge.bin`)
  const tmp = `${dest}.${process.pid}`
  fs.writeFileSync(tmp, packed)
  fs.renameSync(tmp, dest)

  const manifestPath = path.resolve(outDir, 'manifest.json')
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { schemaVersion: 2, cartridges: [] }
  const entry = {
    unitId: spec.unitId,
    slug,
    code: spec.code,
    shortTag: spec.shortTag,
    file: `${slug}.cartridge.bin`,
    sha256: sha,
    bytes: packed.byteLength,
    version: head.version,
    links: head.links.length,
    injectedSockets: head.injectedSockets || [],
    clips: Object.keys(head.motion?.actions || {}),
    lods: head.counts.slice(4, 8).map(n => n / 3),
    locales: Object.keys(spec.locales || {}),
  }
  const restEntries = (manifest.cartridges || []).filter(c => c.slug !== slug)
  restEntries.push(entry)
  restEntries.sort((a, b) => a.unitId - b.unitId)
  manifest.cartridges = restEntries
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

  if (!quiet) {
    console.log(`[unit:import] ${slug} -> ${path.relative(REPO_ROOT, dest)} (${(packed.byteLength / (1024 * 1024)).toFixed(2)} MB, ${entry.links} links, ${entry.clips.length} clips, ${entry.locales.length} locales, injected: ${entry.injectedSockets.length})`)
  }
  return entry
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  const args = parseArgs(process.argv.slice(2))
  if (!args.slug) {
    console.error('Usage: npm run unit:import -- <slug> [--glb <path>] [--source-root <dir>] [--out <dir>]')
    process.exit(1)
  }
  await importUnitCartridge(args)
}
