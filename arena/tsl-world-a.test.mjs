import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'

import { atmosphere } from './atmosphere.mjs'
import { movingSky } from './moving-sky.mjs'
import { water } from './water.mjs'
import { surf } from './water-surf.mjs'
import { boats } from './boats.mjs'
import { wash } from './boats-wash.mjs'
import { lanes } from './boats-routes.mjs'
import { wakeBrush } from './wakes-brush.mjs'
import { rain } from './rain.mjs'
import { scud } from './rain-scud.mjs'
import { lightning } from './rain-strike.mjs'
import { dustClouds } from './demolition-effects-dust.mjs'
import { rubbleMesh } from './demolition-effects-mesh.mjs'
import { rubbleMoundsMesh } from './rubble-mounds.mjs'
import { ruinMaterial } from './ruins-light.mjs'
import { createBreachField } from './breach-field.mjs'
import { deck } from './deck.mjs'
import { hullParts } from './deck-hull.mjs'
import { deckSurface } from './deck-surface.mjs'
import { relayBeacon } from './relay-beacon.mjs'
import { rings } from './tour-rings.mjs'
import { gates } from './tour-route.mjs'

function makeMockWebGPURenderer() {
  let rt = null, face = 0, mip = 0
  return {
    autoClear: true,
    xr: { enabled: false },
    debug: { checkShaderErrors: false, diagnostics: { keywords: false } }, shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false, type: T.PCFShadowMap },
    backend: {
      isWebGPUBackend: true,
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      device: { limits: { maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728 } },
      utils: {
        hasReversedDepthBuffer: () => false,
        getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }),
      },
      capabilities: {
        getUniformBufferLimit: () => 65536,
        getMaxAnisotropy: () => 4,
      },
      getUniformBufferLimit: () => 65536,
      getMaxAnisotropy: () => 4,
      hasFeature: () => true,
    },
    library: { fromMaterial: m => m },
    lighting: { enabled: true },
    contextNode: TSL.context({}),
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.ACESFilmicToneMapping,
    outputColorSpace: WebGPU.SRGBColorSpace,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getDrawingBufferSize: v => v.set(1280, 720),
    getPixelRatio: () => 1,
    hasFeature: () => true,
    getContext: () => ({}),
    nodes: { hasFog: () => false },
    getRenderTarget: () => rt,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    getMRT: () => null,
    setRenderTarget(t, f = 0, m = 0) { rt = t; face = f; mip = m },
    render() {},
    initRenderTarget() {},
  }
}

function compileToWGSL(label, meshOrGeo, material, scene = new T.Scene()) {
  assert.ok(material, `${label}: material must exist`)
  assert.equal(material.isNodeMaterial, true, `${label}: must be a NodeMaterial`)
  assert.ok(!material.isShaderMaterial, `${label}: must NOT be ShaderMaterial`)
  assert.ok(!material.isRawShaderMaterial, `${label}: must NOT be RawShaderMaterial`)
  assert.equal(
    material.onBeforeCompile,
    T.Material.prototype.onBeforeCompile,
    `${label}: must NOT attach custom onBeforeCompile in WebGPU mode`,
  )
  const mesh = meshOrGeo.isObject3D ? meshOrGeo : new T.Mesh(meshOrGeo, material)
  const renderer = makeMockWebGPURenderer()
  const builder = new WebGPU.WGSLNodeBuilder(mesh, renderer)
  builder.scene = scene
  builder.camera = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  builder.build()
  const vs = builder.vertexShader || ''
  const fs = builder.fragmentShader || ''
  assert.ok(vs.includes('@vertex') && vs.includes('fn main'), `${label}: invalid WGSL vertex shader`)
  assert.ok(fs.includes('@fragment') && fs.includes('fn main'), `${label}: invalid WGSL fragment shader`)
  for (const forbidden of ['#include', 'gl_FragColor', 'gl_Position', 'texture2D', 'EXT_color_buffer_float']) {
    assert.ok(!vs.includes(forbidden), `${label}: forbidden GLSL token '${forbidden}' in WGSL vertex shader`)
    assert.ok(!fs.includes(forbidden), `${label}: forbidden GLSL token '${forbidden}' in WGSL fragment shader`)
  }
  // Ensure no non-host-shareable bool fields exist in WGSL uniform structs
  const structMatches = [...(vs + fs).matchAll(/struct \w+Struct \{[^}]*\}/g)].map(m => m[0])
  for (const s of structMatches) {
    assert.ok(!/\bbool\b/.test(s), `${label}: forbidden bool in WGSL uniform struct: ${s}`)
  }
  return { vs, fs }
}

const FAILURES = []
function tryCompile(label, meshOrGeo, material, scene) {
  try {
    return compileToWGSL(label, meshOrGeo, material, scene)
  } catch (err) {
    FAILURES.push(`${label}: ${err.message}\n  ${String(err.stack || '').split('\n').slice(1, 5).join('\n  ')}`)
    return null
  }
}

function collectMeshes(root) {
  const list = []
  root.traverse(obj => {
    if (obj.isMesh || obj.isPoints) list.push(obj)
  })
  return list
}

function withWebGPU(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = { TSL, WebGPU }
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

function withWebGL2(fn) {
  const prev = globalThis.__ARENA_WEBGPU_RUNTIME__
  globalThis.__ARENA_WEBGPU_RUNTIME__ = null
  try {
    return fn()
  } finally {
    globalThis.__ARENA_WEBGPU_RUNTIME__ = prev
  }
}

function makeDummyTex() {
  const tex = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  tex.needsUpdate = true
  return tex
}

test('all 20 world-a modules emit pure TSL NodeMaterials and compile to valid WGSL in WebGPU mode', () => {
  FAILURES.length = 0
  const compiled = []
  const runCase = (name, fn) => {
    try { fn() } catch (err) {
      FAILURES.push(`${name}: ${err.message}\n  ${String(err.stack || '').split('\n').slice(1, 5).join('\n  ')}`)
    }
  }
  withWebGPU(() => {
    const renderer = makeMockWebGPURenderer()

    // 1. moving-sky.mjs & 2. atmosphere.mjs
    runCase('atmosphere+moving-sky', () => {
      const scene = new T.Scene()
      const tex = makeDummyTex()
      const volume = new ArrayBuffer(48 ** 3 * 2)
      const atm = atmosphere(scene, tex, renderer, volume)
      const cam = new T.PerspectiveCamera(60, 16 / 9, 0.1, 3500)
      atm.setQuality(2)
      atm.update(1, 0.016, cam, 'free', null, false, false)
      const meshes = collectMeshes(scene)
      assert.ok(meshes.length >= 1, 'atmosphere must add dome mesh')
      for (const m of meshes) {
        tryCompile('atmosphere:' + (m.name || 'dome'), m, m.material, scene)
        compiled.push('atmosphere')
      }
      const origRender = renderer.render
      let bankMesh = null
      renderer.render = (obj) => { bankMesh = obj }
      const dome = {}
      const sky = movingSky(renderer, volume, dome)
      sky.setQuality(2)
      sky.update(new T.Vector3(0, 10, 0), 0, { cloud: 0.4, sun: new T.Vector3(0, 1, 0), night: 0 })
      renderer.render = origRender
      assert.ok(bankMesh, 'movingSky must render bank quad on WebGPU without EXT_color_buffer_float')
      tryCompile('moving-sky:bank', bankMesh, bankMesh.material)
      compiled.push('moving-sky')
      tex.dispose()
    })

    // 3. water.mjs & 4. water-surf.mjs
    runCase('water+water-surf', () => {
      const scene = new T.Scene()
      const cam = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
      cam.position.set(160, 4, 2)
      const w = water(scene, renderer)
      w.update(1, 0.016, cam, { sun: new T.Vector3(0, 1, 0), rain: 0.5, windX: 5, windZ: 2, lightning: 0.2, night: 0.1, cloud: 0.2 })
      const seaMesh = scene.children.find(o => o.name === 'Victoria Harbour • wave field')
      const surfMesh = scene.children.find(o => o.name === 'Victoria Harbour • breaking surf')
      assert.ok(seaMesh, 'water must add wave field mesh')
      assert.ok(surfMesh && surfMesh.isMesh && !surfMesh.isPoints, 'water-surf must use instanced quad Mesh in WebGPU (not 1px Points)')
      tryCompile('water:sea', seaMesh, seaMesh.material, scene)
      tryCompile('water-surf:spray', surfMesh, surfMesh.material, scene)
      compiled.push('water', 'water-surf')
      w.dispose()
    })

    // 5. boats.mjs & 6. boats-wash.mjs
    runCase('boats+boats-wash', () => {
      const scene = new T.Scene()
      const b = boats(scene)
      const cam = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
      b.update(1, 0.016, cam, { night: 0.3, cloud: 0.2, windX: 3, windZ: 1 }, { time: 1 })
      const hullMeshes = scene.children.filter(o => o.name?.startsWith('Harbour • '))
      assert.ok(hullMeshes.length > 0, 'boats must add hull meshes')
      tryCompile('boats:hull', hullMeshes[0], hullMeshes[0].material, scene)
      const wObj = wash(lanes)
      tryCompile('boats-wash:ribbon', wObj.mesh, wObj.mesh.material, scene)
      compiled.push('boats', 'boats-wash')
      b.dispose()
      wObj.mesh.geometry.dispose()
      wObj.mesh.material.dispose()
    })

    // 7. wakes-brush.mjs
    runCase('wakes-brush', () => {
      const scene = new T.Scene()
      const wb = wakeBrush(scene)
      const foam = scene.children.find(o => o.name === 'Entrained foam')
      const mist = scene.children.find(o => o.name === 'Thruster spray')
      assert.ok(foam && mist)
      tryCompile('wakes-brush:foam', foam, foam.material, scene)
      tryCompile('wakes-brush:mist', mist, mist.material, scene)
      compiled.push('wakes-brush')
      wb.dispose()
    })

    // 8. rain.mjs, 9. rain-scud.mjs, 10. rain-strike.mjs
    runCase('rain+scud+strike', () => {
      const scene = new T.Scene()
      const r = rain(scene)
      const cam = new T.PerspectiveCamera(57, 16 / 9, 0.14, 3500)
      r.update(1, 0.016, cam, { rain: 0.8, cloud: 0.9, night: 0.2, lightning: 0.5, windX: 6, windZ: -2, sun: new T.Vector3(0, 1, 0), strike: new T.Vector3() }, {}, null)
      for (const name of ['Rain curtains', 'Deck splashes', 'Airstreams', 'Salt mist', 'Harbour scud', 'Storm leader']) {
        const m = scene.children.find(o => o.name === name)
        assert.ok(m, `rain must add '${name}'`)
        tryCompile('rain:' + name, m, m.material, scene)
      }
      compiled.push('rain', 'rain-scud', 'rain-strike')
      r.dispose()
    })

    // 11. demolition-effects-dust.mjs
    runCase('demolition-effects-dust', () => {
      const scene = new T.Scene()
      const shared = { sun: { value: new T.Vector3(0, 1, 0) }, climate: { value: new T.Vector4(1, 1, 0, 0) } }
      const d = dustClouds(scene, shared)
      const m = scene.children.find(o => o.name === 'Masonry dust')
      assert.ok(m)
      tryCompile('demolition-effects-dust', m, m.material, scene)
      compiled.push('demolition-effects-dust')
      d.dispose()
    })

    // 12. demolition-effects-mesh.mjs
    runCase('demolition-effects-mesh', () => {
      const scene = new T.Scene()
      const rm = rubbleMesh(scene, { wall: 4, tower: 2, glass: 2 })
      for (const g of rm.groups) {
        tryCompile('demolition-effects-mesh:' + g.mesh.name, g.mesh, g.mesh.material, scene)
      }
      compiled.push('demolition-effects-mesh')
      rm.dispose()
    })

    // 13. rubble-mounds.mjs
    runCase('rubble-mounds', () => {
      const scene = new T.Scene()
      const tex = makeDummyTex()
      const mounds = rubbleMoundsMesh(scene, { patina: { value: tex } })
      tryCompile('rubble-mounds', mounds.mesh, mounds.mesh.material, scene)
      compiled.push('rubble-mounds')
      mounds.dispose()
      tex.dispose()
    })

    // 14. ruins-light.mjs
    runCase('ruins-light', () => {
      const tex = makeDummyTex()
      const mat = ruinMaterial({ patina: { value: tex }, rooms: { value: tex } })
      const geo = new T.BoxGeometry()
      geo.setAttribute('surface', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4))
      tryCompile('ruins-light', geo, mat)
      compiled.push('ruins-light')
      geo.dispose()
      mat.dispose()
      tex.dispose()
    })

    // 15. breach-field.mjs
    runCase('breach-field', () => {
      const scene = new T.Scene()
      const bf = createBreachField(scene)
      const worldMesh = new T.Mesh(new T.BoxGeometry(), new WebGPU.MeshStandardNodeMaterial({ color: 0x888888 }))
      bf.mesh(worldMesh, undefined, true, false)
      tryCompile('breach-field:world', worldMesh, worldMesh.material, scene)
      tryCompile('breach-field:depth', worldMesh, worldMesh.customDepthMaterial, scene)

      const instGeo = new T.BoxGeometry()
      const inst = new T.InstancedMesh(instGeo, new WebGPU.MeshStandardNodeMaterial({ color: 0x888888 }), 4)
      inst.castShadow = true
      bf.instances(inst)
      tryCompile('breach-field:instance', inst, inst.material, scene)
      tryCompile('breach-field:instance-depth', inst, inst.customDepthMaterial, scene)

      const surveyGeo = new T.BoxGeometry()
      surveyGeo.setAttribute('surfaceClass', new T.Float32BufferAttribute(new Float32Array(surveyGeo.attributes.position.count), 1))
      const surveyMesh = new T.Mesh(surveyGeo, new WebGPU.MeshStandardNodeMaterial({ color: 0x888888 }))
      bf.mesh(surveyMesh, undefined, true, 'survey')
      tryCompile('breach-field:survey', surveyMesh, surveyMesh.material, scene)

      compiled.push('breach-field')
      bf.dispose()
      worldMesh.geometry.dispose()
      worldMesh.material.dispose()
      worldMesh.customDepthMaterial.dispose()
      instGeo.dispose()
      inst.material.dispose()
      inst.customDepthMaterial.dispose()
      inst.dispose()
      surveyGeo.dispose()
      surveyMesh.material.dispose()
      surveyMesh.customDepthMaterial.dispose()
    })

    // 16. deck.mjs, 17. deck-hull.mjs, 18. deck-surface.mjs
    runCase('deck+hull+surface', () => {
      const scene = new T.Scene()
      const tex = makeDummyTex()
      const stencils = makeDummyTex()
      const d = deck(scene, renderer, tex, () => stencils)
      const [group] = scene.children
      const meshes = collectMeshes(group)
      assert.equal(meshes.length, 4, 'deck must produce 4 meshes (floor, boundary, hull, lights)')
      for (const m of meshes) {
        tryCompile('deck:' + (m.name || m.geometry.type), m, m.material, scene)
      }
      const g2 = new T.Group()
      hullParts(g2, tex, 48, 64)
      for (const m of collectMeshes(g2)) {
        tryCompile('deck-hull:' + m.geometry.type, m, m.material, scene)
      }
      const surfObj = deckSurface(tex, d.mirror, makeDummyTex())
      tryCompile('deck-surface', new T.PlaneGeometry(10, 10), surfObj.material, scene)
      surfObj.dispose()
      compiled.push('deck', 'deck-hull', 'deck-surface')
      d.dispose()
      tex.dispose()
    })

    // 19. relay-beacon.mjs
    runCase('relay-beacon', () => {
      const scene = new T.Scene()
      const rb = relayBeacon(scene)
      const marker = scene.children.find(o => o.name === 'Sky Relay')
      assert.ok(marker)
      tryCompile('relay-beacon', marker, marker.material, scene)
      compiled.push('relay-beacon')
      rb.dispose()
    })

    // 20. tour-rings.mjs
    runCase('tour-rings', () => {
      const scene = new T.Scene()
      const tr = rings(scene)
      tr.update(1, { index: 0, flash: 0.3 })
      const ringMeshes = collectMeshes(scene)
      assert.ok(ringMeshes.length >= 2)
      for (const m of ringMeshes) {
        tryCompile('tour-rings:' + m.geometry.type, m, m.material, scene)
      }
      compiled.push('tour-rings')
      tr.dispose()
    })
  })

  if (FAILURES.length) {
    assert.fail(`WGSL compile failures (${FAILURES.length}):\n` + FAILURES.join('\n\n'))
  }
  assert.equal(new Set(compiled).size, 20, `expected all 20 modules compiled, got ${compiled.length}`)
})

test('WebGL2 fallback stays 100% unchanged when __ARENA_WEBGPU_RUNTIME__ is null', () => {
  withWebGL2(() => {
    const tex = makeDummyTex()
    const scene = new T.Scene()
    const rb = relayBeacon(scene)
    const marker = scene.children.find(o => o.name === 'Sky Relay')
    assert.equal(marker.material.isShaderMaterial, true)
    rb.dispose()

    const tr = rings(scene)
    const ringMats = collectMeshes(scene).map(m => m.material)
    assert.ok(ringMats.some(m => m.isShaderMaterial))
    tr.dispose()

    const rm = ruinMaterial({ patina: { value: tex } })
    assert.equal(rm.isShaderMaterial, true)
    rm.dispose()

    const wObj = wash(lanes)
    assert.equal(wObj.mesh.material.isShaderMaterial, true)
    wObj.mesh.geometry.dispose()
    wObj.mesh.material.dispose()

    const r = rain(scene)
    const dropsMesh = scene.children.find(o => o.name === 'Rain curtains')
    assert.equal(dropsMesh.material.isShaderMaterial, true)
    r.dispose()

    const m = rubbleMoundsMesh(scene, { patina: { value: tex } })
    assert.equal(m.mesh.material.isShaderMaterial, true)
    m.dispose()

    const s = surf(scene, { getDrawingBufferSize: v => v.set(1280, 720) }, {
      uBubbles: { value: tex }, uTime: { value: 0 }, uWind: { value: new T.Vector2() },
      uRain: { value: 0 }, uCloud: { value: 0 }, uNight: { value: 0 }, uFlash: { value: 0 },
    })
    const pts = scene.children.find(o => o.isPoints)
    assert.ok(pts && pts.material.isShaderMaterial)
    s.dispose()

    tex.dispose()
  })
})
