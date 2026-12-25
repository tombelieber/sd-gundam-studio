import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { austinGrade } from './austin-grade.mjs'
import { findlayRows, treadAt } from './findlay-grade.mjs'
import { freeAirspace } from './free-airspace.mjs'
import { floorAt, groundAt, obstruction } from './map.mjs'
import { peakGrade } from './peak-grade.mjs'
import { peakWays } from './peak-ways.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { onOverpass, overpassAt } from './tram-decks.mjs'
import { tramLine } from './tram-line.mjs'
import { railPose } from './tram-motion.mjs'
import { roadPasses } from './tram-overpass.mjs'
import { trackSurface } from './tram-recess.mjs'
import { nearCableRail } from './tram-verge.mjs'

const pt = (x, y, z) => ({ x, y, z })
const nearEq = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps

test('tramLine builds valid attributes, railwayStone shader, and quality-gated tramHardware', () => {
  const mesh = tramLine()
  assert.equal(mesh.name, 'Peak Tram • track and haulage bed')
  const pos = mesh.geometry.getAttribute('position')
  const masonry = mesh.geometry.getAttribute('masonry')
  const color = mesh.geometry.getAttribute('color')
  const normal = mesh.geometry.getAttribute('normal')
  const index = mesh.geometry.index
  assert.ok(pos && pos.count > 1000)
  assert.equal(masonry?.count, pos.count)
  assert.equal(color?.count, pos.count)
  assert.equal(normal?.count, pos.count)
  assert.ok(index && index.count > 0 && index.count % 3 === 0)

  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
  }
  assert.equal(mesh.material.customProgramCacheKey(), 'railwayStone_v1')
  mesh.material.onBeforeCompile(shader)
  assert.ok(shader.uniforms.uTrackFinish)
  assert.ok(shader.vertexShader.includes('vRwsMasonry'))
  assert.ok(shader.fragmentShader.includes('uTrackFinish'))

  assert.equal(mesh.children.length, 0)
  mesh.userData.setQuality(0)
  assert.equal(shader.uniforms.uTrackFinish.value, 0)
  assert.equal(mesh.children.length, 0)

  mesh.userData.setQuality(1)
  assert.equal(shader.uniforms.uTrackFinish.value, 0.25)
  assert.equal(mesh.children.length, 0)

  mesh.userData.setQuality(2)
  assert.equal(shader.uniforms.uTrackFinish.value, 1)
  assert.equal(mesh.children.length, 1)
  const hw = mesh.getObjectByName('Cable rollers and steel safety rails')
  assert.ok(hw && hw.visible === true)

  mesh.userData.setQuality(1)
  assert.equal(hw.visible, false)
  mesh.userData.setQuality(2)
  assert.equal(hw.visible, true)
})

test('peakWays chains pavedStone + finishFindlay shaders and forwards setQuality to tramLine', () => {
  const mesh = peakWays()
  assert.equal(mesh.name, 'Peak Tram and summit approaches')
  const pos = mesh.geometry.getAttribute('position')
  const findlay = mesh.geometry.getAttribute('findlay')
  assert.ok(pos && pos.count > 0)
  assert.ok(findlay && findlay.count === pos.count)

  const rail = mesh.getObjectByName('Peak Tram • track and haulage bed')
  assert.ok(rail && mesh.children.includes(rail))

  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
  }
  assert.equal(mesh.material.customProgramCacheKey(), 'pavedStone|fdp2')
  mesh.material.onBeforeCompile(shader)
  assert.ok(shader.uniforms.uFindlayFinish)
  assert.ok(shader.vertexShader.includes('plazaPosition'))
  assert.ok(shader.vertexShader.includes('fdpAttr'))
  assert.ok(shader.fragmentShader.includes('uFindlayFinish'))

  mesh.userData.setQuality(0)
  assert.equal(shader.uniforms.uFindlayFinish.value, 0)
  assert.equal(rail.children.length, 0)

  mesh.userData.setQuality(1)
  assert.equal(shader.uniforms.uFindlayFinish.value, 0.25)
  assert.equal(rail.children.length, 0)

  mesh.userData.setQuality(2)
  assert.equal(shader.uniforms.uFindlayFinish.value, 1)
  assert.ok(rail.getObjectByName('Cable rollers and steel safety rails')?.visible === true)
})

test('map integrates Peak overpasses, Findlay Path tread, and Mount Austin grade together', () => {
  const base = freeAirspace()
  const peakAir = { ...base, peak: true }
  const bothAir = { ...base, peak: true, peakHomes: true }

  const bridges = [
    { x: -200.15, z: 362.1, expectedY: 23.87 },
    { x: -188, z: 343.2, expectedY: 17.34 },
  ]
  for (const { x, z, expectedY } of bridges) {
    assert.ok(nearEq(overpassAt(x, z), expectedY, 1e-3))
    assert.equal(onOverpass(pt(x, expectedY, z)), true)
    assert.equal(onOverpass(pt(x, expectedY + 6, z)), false)

    const inactiveFloor = floorAt(x, z, 0, [], Infinity, 3.2, base)
    const activeFloor = floorAt(x, z, 0, [], Infinity, 3.2, peakAir)
    assert.ok(nearEq(activeFloor, expectedY, 1e-3))
    assert.ok(activeFloor > inactiveFloor + 1)

    const a = pt(x, expectedY + 4, z), b = pt(x, expectedY - 1, z)
    const frac = obstruction(a, b, 0, [], peakAir)
    assert.ok(frac > 0 && frac < 1)
    // terrainHit uses 7 binary-search halvings on a single vertical interval (5 / 128 = 0.0391u).
    assert.ok(nearEq(a.y + (b.y - a.y) * frac, expectedY, 0.04))
  }

  const rows = findlayRows()
  const mid = rows[Math.floor(rows.length / 2)]
  const treadY = treadAt(mid.x, mid.z)
  assert.ok(nearEq(treadY, mid.y, 1e-3))
  assert.equal(groundAt(mid.x, mid.z, 0, base), terrainHeight(mid.x, mid.z))
  assert.ok(nearEq(groundAt(mid.x, mid.z, 0, peakAir), Math.max(peakGrade(mid.x, mid.z), treadY), 1e-3))

  const rayTop = pt(mid.x, treadY + 2, mid.z), rayBot = pt(mid.x, treadY - 2, mid.z)
  const fTread = obstruction(rayTop, rayBot, 0, [], peakAir)
  assert.ok(fTread > 0 && fTread < 1)
  assert.ok(nearEq(rayTop.y + (rayBot.y - rayTop.y) * fTread, treadY, 0.02))

  assert.ok(nearEq(groundAt(-410, 419, 0, bothAir), Math.max(austinGrade(-410, 419), terrainHeight(-410, 419)), 1e-3))
  assert.ok(nearEq(groundAt(mid.x, mid.z, 0, bothAir), Math.max(peakGrade(mid.x, mid.z), treadY), 1e-3))
})

test('roadPasses lifts and restores Magazine Gap Road overpass vertices and toggles mesh visibility', () => {
  const network = [
    {
      width: 1.44,
      elevated: false,
      path: [
        { x: -202.2, y: 21.448, z: 361.6, dx: 0.2, dz: 0.7 },
        { x: -200.15, y: 21.826, z: 362.1, dx: 0.2, dz: 0.7 },
        { x: -198.1, y: 21.648, z: 362.6, dx: 0.2, dz: 0.7 },
      ],
    },
  ]

  const asphaltGeo = new T.BufferGeometry()
  asphaltGeo.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [
        -200.15 + 0.2, 21.826, 362.1 + 0.7,
        -200.15 - 0.2, 21.826, 362.1 - 0.7,
      ],
      3,
    ),
  )
  const asphalt = new T.Mesh(asphaltGeo, new T.MeshBasicMaterial())
  const crossings = roadPasses(network, asphalt, null, null)

  assert.equal(crossings.mesh.visible, false)
  assert.ok(crossings.mesh.geometry.getAttribute('position').count > 0)

  const arr = asphaltGeo.getAttribute('position').array
  assert.ok(nearEq(arr[1], 21.826) && nearEq(arr[4], 21.826))

  crossings.switchTo(true)
  assert.equal(crossings.mesh.visible, true)
  assert.ok(nearEq(arr[1], 23.87) && nearEq(arr[4], 23.87))

  crossings.switchTo(false)
  assert.equal(crossings.mesh.visible, false)
  assert.ok(nearEq(arr[1], 21.826) && nearEq(arr[4], 21.826))
})

test('tram-recess trackSurface and tram-verge nearCableRail agree on corridor vs distant points', () => {
  const cutY = trackSurface(-340.106, 439.97874, 80)
  assert.ok(nearEq(cutY, 77.26, 1e-4))
  assert.equal(trackSurface(-340.106, 439.97874, 76), 76)
  assert.equal(trackSurface(-300, 440, 80), 80)

  const p = railPose(0, 100, {})
  assert.equal(nearCableRail(p.x, p.z, 0.4), true)
  assert.equal(nearCableRail(0, 0, 1), false)
  assert.equal(nearCableRail(-300, 440, 0.4), false)
})

test('WebGPU peakWays and tramLine use MeshLambertNodeMaterial with vertexColors=false, noReflection=true, and zero vertexColor double-multiply in WGSL', async t => {
  const WebGPU = await import('three/webgpu')
  const TSL = await import('three/tsl')
  const { pavedStone } = await import('./peak-plaza.mjs')
  const { finishFindlay } = await import('./findlay-finish.mjs')
  const { railwayStone } = await import('./tram-stone.mjs')
  const prevRt = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { WebGPU, TSL }
  t.after(() => { globalThis.__ARENA_WEBGPU_RUNTIME__ = prevRt })

  // 1. Decorators must force vertexColors = false even when passed a material with vertexColors = true
  const rawPlaza = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true })
  pavedStone(rawPlaza)
  assert.equal(rawPlaza.vertexColors, false, 'pavedStone must clear vertexColors to avoid double-multiply')
  const rawFindlay = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true })
  finishFindlay(rawFindlay)
  assert.equal(rawFindlay.vertexColors, false, 'finishFindlay must clear vertexColors to avoid double-multiply')
  const rawStone = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true })
  railwayStone(rawStone)
  assert.equal(rawStone.vertexColors, false, 'railwayStone must clear vertexColors to avoid double-multiply')
  rawPlaza.dispose()
  rawFindlay.dispose()
  rawStone.dispose()

  // 2. peakWays() and tramLine() instantiate MeshLambertNodeMaterial with vertexColors=false and noReflection=true
  const ways = peakWays()
  const rail = ways.getObjectByName('Peak Tram • track and haulage bed')
  assert.ok(rail, 'tramLine child attached to peakWays')
  assert.equal(ways.material.isMeshLambertNodeMaterial, true, 'peakWays uses MeshLambertNodeMaterial on WebGPU')
  assert.equal(ways.material.vertexColors, false, 'peakWays disables vertexColors so colorNode is not squared')
  assert.equal(ways.userData.noReflection, true, 'peakWays skips harbour ocean mirror to avoid 110ms mirror compile')
  assert.equal(rail.material.isMeshLambertNodeMaterial, true, 'tramLine uses MeshLambertNodeMaterial on WebGPU')
  assert.equal(rail.material.vertexColors, false, 'tramLine disables vertexColors so colorNode is not squared')
  assert.equal(rail.userData.noReflection, true, 'tramLine skips harbour ocean mirror')

  // 3. Compile both via real WGSLNodeBuilder and prove DiffuseColor does NOT multiply by v_vertexColor a second time
  const SHARED_BACKEND = {
    isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
    capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
    getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true
  }
  const WGSL_TYPE_BYTES = { f32: 4, i32: 4, u32: 4, bool: 4, vec2f: 8, vec3f: 12, vec4f: 16, mat2x2f: 16, mat3x3f: 48, mat4x4f: 64 }
  const scene = new WebGPU.Scene()
  const buildFS = (mesh) => {
    const b = new WebGPU.WGSLNodeBuilder(mesh, {
      autoClear: true, xr: { enabled: false }, debug: { checkShaderErrors: false, diagnostics: { keywords: false } }, shadowMap: { enabled: false, type: 1 },
      backend: SHARED_BACKEND,
      library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: true }, contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem, toneMapping: WebGPU.ACESFilmicToneMapping, outputColorSpace: T.SRGBColorSpace,
      getOutputColorSpace: () => T.SRGBColorSpace, getDrawingBufferSize: v => v.set(1280, 720), getPixelRatio: () => 1,
      hasFeature: () => true, getContext: () => ({}), nodes: { hasFog: () => false },
      getRenderTarget: () => null, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getMRT: () => null,
    })
    b.scene = scene; b.camera = new T.PerspectiveCamera(); b.lightsNode = TSL.lights([]); b.build()
    const fs = b.fragmentShader || ''
    let privBytes = 0
    for (const m of fs.matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
      const ty = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
      privBytes += WGSL_TYPE_BYTES[ty] || 16
    }
    return { fs, main: fs.slice(fs.indexOf('fn main(')), privBytes }
  }

  for (const [label, m] of [['peakWays', ways], ['tramLine', rail]]) {
    const { main, privBytes } = buildFS(m)
    const diffuseLine = main.split('\n').find(l => /^\s*DiffuseColor\s*=/.test(l)) || ''
    assert.ok(diffuseLine, `${label} WGSL must assign DiffuseColor`)
    assert.equal(
      /\)\s*\*\s*(?:v_vertexColor|nodeVarying\d+)/.test(diffuseLine),
      false,
      `${label} WGSL must NOT double-multiply DiffuseColor by vertexColor (got: ${diffuseLine.trim()})`
    )
    assert.match(diffuseLine, /^\s*DiffuseColor\s*=\s*vec4<f32>\(/, `${label} DiffuseColor must assign colorNode directly`)
    assert.ok(privBytes <= 2048, `${label} FS var<private> = ${privBytes}B > 2048B`)
  }
  ways.geometry.dispose()
  ways.material.dispose()
  rail.geometry.dispose()
  rail.material.dispose()
})
