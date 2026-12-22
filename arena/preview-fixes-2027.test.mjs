import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'

import { setTslRuntime } from './renderer-backend.mjs'
import { safeUniform } from './tsl-helpers.mjs'
import { createBreachField } from './breach-field.mjs'
import { breachIndex } from './breach-index.mjs'
import { sections } from './impact-profiles.mjs'
import { gridOf, chunkById } from './chunk-layout.mjs'
import { buildings } from './skyline-collision.mjs'
import { applyDamage, chunkDamage } from './destruction.mjs'
import { envelope, cutSurfaces } from './ruins-cut.mjs'
import { crossSection } from './ruins-section.mjs'
import { createGpuPacer } from './gpu-pacer.mjs'

const SHARED_BACKEND = {
  isWebGPUBackend: true,
  coordinateSystem: WebGPU.WebGPUCoordinateSystem,
  device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
  utils: {
    hasReversedDepthBuffer: () => false,
    getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }),
  },
  capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
  getUniformBufferLimit: () => 65536,
  getMaxAnisotropy: () => 4,
  hasFeature: () => true,
}

function makeMockRenderer() {
  let rt = null
  return {
    autoClear: true,
    xr: { enabled: false },
    shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false, type: T.PCFSoftShadowMap },
    backend: SHARED_BACKEND,
    library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
    lighting: { enabled: false },
    contextNode: TSL.context({}),
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.NoToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getDrawingBufferSize: v => v.set(1280, 720),
    getPixelRatio: () => 1,
    hasFeature: () => true,
    getContext: () => ({}),
    nodes: { hasFog: () => false },
    getRenderTarget: () => rt,
    getOutputRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => null,
    setRenderTarget(t) { rt = t },
    render() {},
    initRenderTarget() {},
  }
}

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  setTslRuntime({ WebGPU, TSL })
  try { return fn() } finally { setTslRuntime(prev) }
}

test('WebGPU breach-field uses signed ivec3->uvec3 cast for negative world coordinates (ICC/IFC/Kowloon)', () => {
  withWebGPU(() => {
    const scene = new T.Scene()
    const bf = createBreachField(scene)
    const mat = new WebGPU.MeshBasicNodeMaterial()
    bf.patch(mat, 'vPoint', false, 'survey')
    const geo = new T.BoxGeometry()
    geo.setAttribute('surfaceClass', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count), 1))
    const mesh = new T.Mesh(geo, mat)
    const b = new WebGPU.WGSLNodeBuilder(mesh, makeMockRenderer())
    b.scene = scene
    b.camera = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
    b.build()
    assert.match(b.fragmentShader, /vec3<u32>\(\s*vec3<i32>\(\s*floor/, 'WGSL spatial hash must cast via vec3<i32> before vec3<u32>')
    bf.dispose()
    mat.dispose()
  })
})

test('HKCEC convention profile is strictly convex and caps interior ruins strictly below curved seagull canopy (<=5.5m)', () => {
  const bands = sections.convention
  assert.ok(Array.isArray(bands) && bands.length >= 6)
  assert.equal(Math.max(...bands.map(b => b.high)), 12.34)
  for (const band of bands) {
    if (!band.outline.length) continue
    const pts = band.outline
    let area2 = 0
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length]
      area2 += a[0] * b[1] - b[0] * a[1]
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      assert.ok(cross >= -1e-6, `convention band ${band.high} concave at ${i}`)
    }
    assert.ok(area2 > 0)
  }
  const cg = gridOf(buildings.find(b => b.landmark?.key === 'convention'))
  for (let id = cg.base; id < cg.end; id++) {
    const c = chunkById(id)
    if (!c) continue
    const surf = cutSurfaces(c, 63, crossSection(c, envelope(c)))
    for (const w of surf.walls) assert.ok(w.high <= 5.5001, `HKCEC ruin wall protrudes above canopy: ${w.high}`)
    for (const d of surf.decks) assert.ok(d.y <= 5.5001, `HKCEC ruin deck protrudes above canopy: ${d.y}`)
  }
})

test('Central Plaza upper spire collapses when real solid columns under L8/L9 fail (no floating spire chunks)', () => {
  const pg = gridOf(buildings.find(b => b.landmark?.key === 'plaza'))
  const state = { damageChunks: [] }
  applyDamage(state, pg.base + 7 * pg.stride + 3, pg.hp)
  applyDamage(state, pg.base + 7 * pg.stride + 5, pg.hp)
  assert.equal(chunkDamage(state.damageChunks, pg.base + 8 * pg.stride + 5), pg.hp)
  assert.equal(chunkDamage(state.damageChunks, pg.base + 9 * pg.stride + 5), pg.hp)
})

test('breachIndex pre-allocates capacity >= 64 at init and gpu-pacer deduplicates queued textures by (eventCode, eventArg)', () => {
  const idx = breachIndex(chunkById)
  assert.ok(idx.uniforms.breachData.value?.isTexture, 'breachData should be pre-allocated before boot compileAsync')
  assert.equal(idx.uniforms.breachMask.value, -1)
  idx.dispose()

  let disposedA = 0
  const texA = { isTexture: true, image: {}, dispose() { disposedA++ } }
  const texB = { isTexture: true, image: {}, dispose() {} }
  const uploaded = []
  const pacer = createGpuPacer({ initTexture(t) { uploaded.push(t) } })
  pacer.enqueueTexture(texA, 4, 1)
  pacer.enqueueTexture(texB, 4, 1)
  assert.equal(disposedA, 1, 'superseded queued wing texture must be disposed immediately')
  assert.equal(pacer.pendingCount(), 1)
})

test('safeUniform(null, texture) returns a valid shared fallback TextureNode with zero console warning', () => {
  withWebGPU(() => {
    const warnings = []
    const origWarn = console.warn
    console.warn = (...a) => warnings.push(a.join(' '))
    try {
      const node = safeUniform(null, 'texture')
      assert.ok(node?.isNode)
      assert.ok(node.value?.isTexture)
      assert.equal(warnings.length, 0, `unexpected console.warn: ${warnings.join('; ')}`)
    } finally {
      console.warn = origWarn
    }
  })
})

test('bottom-right HUD ammo readout clears off-bank indicator and saber-sweep feathers tipCap to 0', () => {
  const readoutSrc = fs.readFileSync(new URL('./weapon-readout.mjs', import.meta.url), 'utf8')
  const sweepSrc = fs.readFileSync(new URL('./saber-sweep.mjs', import.meta.url), 'utf8')
  assert.ok(readoutSrc.includes('const x0 = -234'), 'active ammo bar must start at -234 (8px clear of -312..-242 off-bank indicator)')
  assert.ok(sweepSrc.includes('smoothstep(0.68, 1.0, v)'), 'saber-sweep must smoothly feather tipCap all the way to 0')
  assert.ok(sweepSrc.includes('ang > 1.75'), 'saber-sweep must reset ribbon on sharp combo/angle jumps')
})
