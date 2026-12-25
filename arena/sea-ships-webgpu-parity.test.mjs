import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry,
  DataTexture,
  Float32BufferAttribute,
  InstancedMesh,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
  Vector4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { boats } from './boats.mjs'
import { createBreachField } from './breach-field.mjs'
import { seaLevel } from './water-height.mjs'
import { planarMirror } from './water-mirror.mjs'
import { water } from './water.mjs'
import { surf } from './water-surf.mjs'
import { syncInstStorage } from './zero-copy.mjs'

function makeMockWebGPURenderer(coordinateSystem = WebGPUCoordinateSystem) {
  return {
    isWebGPURenderer: true, debug: { checkShaderErrors: false, diagnostics: { keywords: false } },
    coordinateSystem,
    contextNode: TSL.context({}),
    lighting: { enabled: true },
    backend: {
      isWebGPUBackend: true,
      compatibilityMode: false,
      get: () => ({}),
      has: () => true,
      utils: { getTextureSampleData: () => ({ primarySamples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536 },
    },
    hasCompatibility: () => false,
    hasFeature: () => false,
    getMRT: () => null,
    toneMapping: 0,
    outputColorSpace: 'srgb',
    capabilities: { maxTextures: 16 },
    getMaxAnisotropy: () => 1,
    extensions: { has: () => true },
    getDrawingBufferSize: v => v.set(1280, 720),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getCurrentRenderObject: () => null,
    getCurrentEncoding: () => 'srgb-linear',
    isOpaqueObjectsSortRequired: () => true,
    shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false },
    library: new WebGPU.StandardNodeLibrary(),
    nodes: { getNodeCache: () => new Map(), nodeFrame: { frameId: 0, renderId: 0 } },
    autoClear: true,
    xr: { enabled: false },
    state: { buffers: { depth: { setMask() {} } } },
    render() {},
  }
}

function buildWGSL(obj, mat, renderer, scene = new Scene()) {
  const builder = new WebGPU.WGSLNodeBuilder(obj, renderer)
  builder.material = mat
  builder.scene = scene
  builder.camera = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  builder.lightsNode = new WebGPU.LightsNode()
  builder.build()
  return { vert: builder.vertexShader, frag: builder.fragmentShader, builder }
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

function countUnreachableAfterJump(wgsl) {
  const lines = wgsl.split('\n')
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    const stmt = lines[i].trim()
    if (/^(continue|break|discard);$/.test(stmt)) {
      const next = lines.slice(i + 1).map(l => l.trim()).find(Boolean) || ''
      if (next && !next.startsWith('}') && !next.startsWith('else')) count++
    }
  }
  return count
}

test('WebGPU Lengyel oblique projection clips water plane near z_ndc=0 and keeps y=+30 towers inside (0,1)', () => {
  // WebGPU path: z_ndc in [0, 1], y_ndc=+1 maps to RenderTarget v=0.
  const gpuRenderer = makeMockWebGPURenderer(WebGPUCoordinateSystem)
  const gpuScene = new Scene()
  const gpuCam = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  gpuCam.coordinateSystem = WebGPUCoordinateSystem
  gpuCam.position.set(160, 4, 2)
  gpuCam.lookAt(160, 0, -100)
  gpuCam.updateMatrixWorld(true)

  const gpuMirror = planarMirror(gpuScene, gpuRenderer, seaLevel, true)
  gpuMirror.update(0, gpuCam, 2)
  assert.equal(gpuMirror.active, true)
  assert.ok(gpuMirror.stats.passes > 0)
  assert.equal(gpuMirror.target.isWebGLRenderTarget, undefined)

  // Confirm raw oblique projection matrix directly maps plane & tower.
  let capturedCamera = null
  gpuRenderer.render = (_, cam) => { capturedCamera = cam }
  gpuMirror.update(1, gpuCam, 2)
  assert.ok(capturedCamera)
  assert.equal(capturedCamera.coordinateSystem, WebGPUCoordinateSystem)

  const waterClip = new Vector4(160, seaLevel + 0.03, -40, 1)
    .applyMatrix4(capturedCamera.matrixWorldInverse)
    .applyMatrix4(capturedCamera.projectionMatrix)
  const waterZ = waterClip.z / waterClip.w
  assert.ok(Math.abs(waterZ) < 0.02, `Expected WebGPU water clip z_ndc ≈ 0, got ${waterZ}`)

  const towerClip = new Vector4(160, 30, -88, 1)
    .applyMatrix4(capturedCamera.matrixWorldInverse)
    .applyMatrix4(capturedCamera.projectionMatrix)
  const towerZ = towerClip.z / towerClip.w
  assert.ok(towerZ > 0 && towerZ < 1, `Expected WebGPU y=+30 tower z_ndc in (0, 1), got ${towerZ}`)

  // Reflected UV matrix keeps y=+30 inside (0,1) with WebGPU top-down V flip.
  const towerUV = new Vector4(160, 30, -88, 1).applyMatrix4(gpuMirror.matrix)
  towerUV.multiplyScalar(1 / towerUV.w)
  assert.ok(towerUV.z > 0 && towerUV.z < 1)
  const topClip = new Vector4(160, 30, -88, 1).applyMatrix4(capturedCamera.matrixWorldInverse).applyMatrix4(capturedCamera.projectionMatrix)
  const expectedV = 0.5 - 0.5 * (topClip.y / topClip.w)
  assert.ok(Math.abs(towerUV.y - expectedV) < 1e-5, `Expected WebGPU V=${expectedV}, got ${towerUV.y}`)
  gpuMirror.dispose()

  // WebGL path: stays on OpenGL z_ndc in [-1, 1] with water plane near -1.
  const glRenderer = {
    extensions: { has: () => true },
    shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false },
    xr: { enabled: false },
    autoClear: true,
    state: { buffers: { depth: { setMask() {} } } },
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getDrawingBufferSize: v => v.set(1280, 720),
    render(_, cam) { capturedCamera = cam },
  }
  capturedCamera = null
  const glCam = new PerspectiveCamera(57, 16 / 9, 0.14, 3500)
  glCam.coordinateSystem = WebGLCoordinateSystem
  glCam.position.set(160, 4, 2)
  glCam.lookAt(160, 0, -100)
  glCam.updateMatrixWorld(true)
  const glMirror = planarMirror(new Scene(), glRenderer, seaLevel, true)
  glMirror.update(0, glCam, 2)
  const glWaterClip = new Vector4(160, seaLevel + 0.03, -40, 1)
    .applyMatrix4(capturedCamera.matrixWorldInverse)
    .applyMatrix4(capturedCamera.projectionMatrix)
  const glWaterZ = glWaterClip.z / glWaterClip.w
  assert.ok(Math.abs(glWaterZ + 1) < 0.05, `Expected WebGL water clip z_ndc ≈ -1, got ${glWaterZ}`)
  glMirror.dispose()
})

test('boats shipPaint TSL preserves instanceMatrix in positionLocal and avoids double vertexColor', () => {
  withWebGPU(() => {
    const renderer = makeMockWebGPURenderer()
    const scene = new Scene()
    const field = createBreachField(scene)
    const fleet = boats(scene)
    const ferry = scene.getObjectByName('Harbour • ferry')
    const junk = scene.getObjectByName('Harbour • junk')
    assert.ok(ferry?.material?.isNodeMaterial)

    const fw = buildWGSL(ferry, ferry.material, renderer, scene)
    const jw = buildWGSL(junk, junk.material, renderer, scene)
    // Built-in instancing writes positionLocal before positionNode mutates it,
    // and positionNode must not overwrite positionLocal with raw `position`.
    const instAssign = fw.vert.search(/positionLocal = \( (?:NodeBuffer_|nodeUniform)/)
    assert.ok(instAssign > 0 && instAssign < fw.vert.indexOf('positionLocal = nodeVar'))
    assert.doesNotMatch(fw.vert.slice(instAssign), /positionLocal\s*=\s*position\s*;/)
    // DiffuseColor multiplies vInstanceColor * (tint * vertexColor), never vertexColor^2.
    const diffuseLine = fw.frag.split('\n').find(l => l.includes('DiffuseColor ='))
    assert.ok(diffuseLine?.includes('vInstanceColor'), 'Expected vInstanceColor on instanced ship DiffuseColor')
    assert.ok(!/DiffuseColor\s*=\s*\(\s*vec4<f32>\(\s*vInstanceColor.*nodeVarying\d+.*nodeVarying\d+/s.test(diffuseLine))
    // Shared paint material keeps distinct _wgInstStorage per InstancedMesh.
    assert.ok(ferry.userData._wgInstStorage)
    assert.ok(junk.userData._wgInstStorage)
    assert.notEqual(ferry.userData._wgInstStorage, junk.userData._wgInstStorage)
    // Plain breakwater mesh sharing paint does not read cutSlot attribute.
    const plainGeo = new BoxGeometry()
    const vc = plainGeo.attributes.position.count
    plainGeo.setAttribute('color', new Float32BufferAttribute(new Float32Array(vc * 3).fill(1), 3))
    plainGeo.setAttribute('lamp', new Float32BufferAttribute(new Float32Array(vc), 1))
    const pw = buildWGSL(new Mesh(plainGeo, ferry.material), ferry.material, renderer, scene)
    assert.doesNotMatch(pw.vert, /\bcutSlot\b/)
    assert.match(pw.vert, /vBreachCutSlot\s*=\s*0\.0/)
    assert.equal(countUnreachableAfterJump(fw.frag), 0)
    assert.equal(countUnreachableAfterJump(jw.frag), 0)

    plainGeo.dispose()
    fleet.dispose()
    field.dispose()
  })
})

test('breachField TSL preserves instanceMatrix, checks builder.object, routes molten glow to emissiveNode, and binds live textures', () => {
  withWebGPU(() => {
    const renderer = makeMockWebGPURenderer()
    const scene = new Scene()
    const field = createBreachField(scene)

    // 1. Non-instanced standard PBR container material with map + vertexColors.
    const tex = new DataTexture(new Uint8Array([200, 100, 50, 255]), 1, 1)
    const covMat = new WebGPU.MeshStandardNodeMaterial({ vertexColors: true, map: tex })
    const covGeo = new BoxGeometry()
    covGeo.setAttribute('color', new Float32BufferAttribute(new Float32Array(covGeo.attributes.position.count * 3).fill(1), 3))
    const covMesh = new Mesh(covGeo, covMat)
    field.mesh(covMesh)
    const cw = buildWGSL(covMesh, covMat, renderer, scene)
    assert.match(cw.frag, /var<private>\s+vBreachMoltenGlow\s*:\s*vec3<f32>/)
    assert.match(cw.frag, /2\.65,\s*0\.32,\s*0\.035/)
    assert.match(cw.frag, /EmissiveColor\s*=.*vBreachMoltenGlow/)
    const breachLoads = cw.frag.split('\n').filter(l => l.includes('textureLoad(') && l.includes('vec2<i32>('))
    assert.ok(breachLoads.length > 0)
    for (const line of breachLoads) {
      assert.doesNotMatch(line, /nodeUniform\d+\s*\*\s*vec3/)
    }
    assert.equal(countUnreachableAfterJump(cw.frag), 0)

    // 2. Depth shadow material compiles with zero unreachable statements.
    const dw = buildWGSL(covMesh, covMesh.customDepthMaterial, renderer, scene)
    assert.equal(countUnreachableAfterJump(dw.frag), 0)

    // 3. Interior material compiles with zero unreachable statements.
    const intMat = new WebGPU.MeshStandardNodeMaterial()
    intMat.defines = { BREACH_INTERIOR: 1 }
    field.patch(intMat)
    const iw = buildWGSL(new Mesh(new BoxGeometry(), intMat), intMat, renderer, scene)
    assert.equal(countUnreachableAfterJump(iw.frag), 0)

    // 4. InstancedMesh preserves positionLocal and inspects builder.object per mesh.
    const instMat = new WebGPU.MeshStandardNodeMaterial()
    const instA = new InstancedMesh(new BoxGeometry(), instMat, 3)
    const instB = new InstancedMesh(new BoxGeometry(), instMat, 5)
    field.instances(instA)
    field.instances(instB)
    const aw = buildWGSL(instA, instMat, renderer, scene)
    const bw = buildWGSL(instB, instMat, renderer, scene)
    assert.ok(aw.vert.indexOf('NodeBuffer_') < aw.vert.indexOf('positionLocal = nodeVar'))
    assert.notEqual(instA.userData._wgInstStorage, instB.userData._wgInstStorage)
    assert.equal(countUnreachableAfterJump(aw.frag), 0)
    assert.equal(countUnreachableAfterJump(bw.frag), 0)

    // 5. Dynamic breachDataTex getter exposes newly allocated DataTexture on the bound uniform node after update().
    assert.ok(covMat.userData.tslUniforms?.breachData)
    const texNodes = cw.builder.uniforms.fragment
      .map(u => u.node)
      .filter(n => n?.isTextureNode && n.value?.isDataTexture)
    const breachTexNode = texNodes.find(n => n.value !== tex)
    assert.ok(breachTexNode, 'Expected bound breachData TextureNode on fragment uniforms')
    const beforeTex = breachTexNode.value
    // First hit reuses pre-allocated 64-chunk atlas (zero mid-fight bind-group stall).
    field.update({ time: 1, damageChunks: [[1, 999]] })
    assert.equal(breachTexNode.value, beforeTex)
    // Exceeding initial 64-chunk capacity grows atlas and live getter exposes the new DataTexture.
    const bulk = Array.from({ length: 70 }, (_, k) => [k + 1, 999])
    field.update({ time: 2, damageChunks: bulk })
    const afterTex = breachTexNode.value
    assert.notEqual(afterTex, beforeTex)
    assert.equal(afterTex, covMat.userData.tslUniforms.breachData.value)

    covMesh.customDepthMaterial?.dispose()
    covGeo.dispose()
    covMat.dispose()
    intMat.dispose()
    instA.dispose()
    instB.dispose()
    instMat.dispose()
    tex.dispose()
    field.dispose()
  })
})

test('water and water-surf build NodeMaterials with sampler-backed sky/bubbles under WebGPU', () => {
  withWebGPU(() => {
    const renderer = makeMockWebGPURenderer()
    const scene = new Scene()
    const sea = water(scene, renderer)
    const seaMesh = scene.getObjectByName('Victoria Harbour • wave field')
    const surfMesh = scene.getObjectByName('Victoria Harbour • breaking surf')
    assert.ok(seaMesh?.material?.isNodeMaterial)
    assert.ok(surfMesh?.material?.isNodeMaterial)

    const ww = buildWGSL(seaMesh, seaMesh.material, renderer, scene)
    assert.match(ww.frag, /textureSampleLevel\(\s*nodeUniform\d+,\s*nodeUniform\d+_sampler/)
    assert.doesNotMatch(ww.frag, /textureLoad\([^)]*nodeUniform\d+\s*\*\s*vec3/)

    const sw = buildWGSL(surfMesh, surfMesh.material, renderer, scene)
    assert.match(sw.frag, /textureSample\(\s*nodeUniform\d+,\s*nodeUniform\d+_sampler/)
    assert.doesNotMatch(sw.frag, /textureSample\([^)]*nodeUniform\d+\s*\*\s*vec3/)

    // Standalone surf() also returns a NodeMaterial under WebGPU.
    const soloScene = new Scene()
    const solo = surf(soloScene, renderer, {
      uBubbles: { value: null },
      uTime: { value: 0 },
      uWind: { value: { x: 1, y: 0 } },
      uRain: { value: 0 },
      uCloud: { value: 0 },
      uNight: { value: 0 },
      uFlash: { value: 0 },
    })
    const soloMesh = soloScene.getObjectByName('Victoria Harbour • breaking surf')
    assert.ok(soloMesh?.isMesh && soloMesh.material.isNodeMaterial)
    solo.dispose()
    sea.dispose()
  })
})

test('syncInstStorage mirrors instanceMatrix updates and handles missing storage safely', () => {
  const mesh = new InstancedMesh(new BoxGeometry(), new WebGPU.MeshBasicNodeMaterial(), 4)
  assert.equal(syncInstStorage(mesh, 16), false)
  assert.equal(syncInstStorage(null, 16), false)

  const st = new WebGPU.StorageBufferAttribute(mesh.instanceMatrix.array, 16)
  mesh.userData._wgInstStorage = st
  const v0 = st.version
  assert.equal(syncInstStorage(mesh, 32), true)
  assert.equal(st.version, v0 + 1)
  assert.deepEqual(st.updateRanges, [{ start: 0, count: 32 }])

  // Full sync when count is omitted.
  assert.equal(syncInstStorage(mesh), true)
  assert.equal(st.version, v0 + 2)
  assert.equal(st.updateRanges.length, 0)

  // Re-links array if instanceMatrix.array is replaced.
  const replacement = new Float32Array(mesh.instanceMatrix.array.length)
  mesh.instanceMatrix.array = replacement
  assert.equal(syncInstStorage(mesh, 16), true)
  assert.equal(st.array, replacement)

  mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose()
})
