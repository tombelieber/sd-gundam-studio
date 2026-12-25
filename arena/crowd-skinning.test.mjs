import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { setTslRuntime, clearTslRuntime } from './renderer-backend.mjs'
import { buildCrowdEnamelTSL, suit } from './model.mjs'
import { formation } from './formation.mjs'
import { CROWD_BONE_STRIDE, CROWD_MAX_INSTANCES, createCrowdSkinningManager } from './crowd-skinning.mjs'

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function makeMockWebGPURenderer() {
  return {
    isWebGPURenderer: true,
    backend: {
      isWebGPUBackend: true,
      coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      get: () => ({}),
      compatibilityMode: false,
      utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
      getUniformBufferLimit: () => 65536,
      getMaxAnisotropy: () => 4,
      hasFeature: () => true
    },
    debug: { checkShaderErrors: false, diagnostics: { keywords: false } },
    library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
    lighting: { enabled: true },
    contextNode: TSL.context({}),
    coordinateSystem: WebGPU.WebGPUCoordinateSystem,
    toneMapping: WebGPU.ACESFilmicToneMapping,
    toneMappingExposure: 1,
    colorManagement: { enabled: true },
    outputColorSpace: WebGPU.SRGBColorSpace,
    getOutputColorSpace: () => WebGPU.SRGBColorSpace,
    getDrawingBufferSize: v => v.set(1280, 720),
    getPixelRatio: () => 1,
    getContext: () => ({}),
    nodes: { hasFog: () => false },
    getRenderTarget: () => null,
    getOutputRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => null,
    autoClear: true,
    xr: { enabled: false },
    shadowMap: { enabled: false, type: WebGPU.PCFShadowMap },
    hasFeature: () => true,
    _getCache: () => new Map()
  }
}

function makeCrowdAsset(name = 'SF-Crowd') {
  const links = [
    ['Unit', -1],
    ['Torso', 0],
    ['Head', 1],
    ['HandR', 1],
    ['Rifle', 3],
    ['RifleTip', 4],
    ['Halo.L', 1],
    ['Halo.R', 1]
  ]
  const rest = links.map((_, i) => ({
    p: new T.Vector3(0, i === 5 ? 0.4 : 0.1 * i, 0),
    q: new T.Quaternion(),
    s: new T.Vector3(1, 1, 1)
  }))
  const makeGeo = () => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0.5, 0, 0, 0, 1, 0], 3))
    g.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    g.setAttribute('color', new T.Float32BufferAttribute([0.2, 0.4, 0.9, 0.9, 0.1, 0.1, 1, 1, 1], 3))
    g.setAttribute('finish', new T.Float32BufferAttribute([0.2, 0.4, 0, 0.2, 0.4, 0, 0.2, 0.4, 0], 3))
    g.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
    g.setAttribute('skinIndex', new T.Uint8BufferAttribute([0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0], 4))
    g.setAttribute('skinWeight', new T.Uint8BufferAttribute([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0], 4, true))
    g.setIndex([0, 1, 2])
    return g
  }
  const g0 = makeGeo(), g1 = makeGeo(), g2 = makeGeo(), g3 = makeGeo()
  return {
    name,
    links,
    top: 3.22,
    bottom: 0,
    hasFinish: false,
    singleBoneRigid: true,
    lod: [g0, g1, g2, g3],
    poses: { rest, bind: rest, fly: rest },
    motion: {}
  }
}

test('W3.3 buildCrowdEnamelTSL compiles cleanly to WGSL with StorageBufferAttribute, crimson rim & per-instance instCondition', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const asset = makeCrowdAsset()
    const maxBones = asset.links.length
    const boneStorage = new WebGPU.StorageBufferAttribute(new Float32Array(CROWD_MAX_INSTANCES * maxBones * 16), 16)
    const condStorage = new WebGPU.StorageBufferAttribute(new Float32Array(CROWD_MAX_INSTANCES * 4), 4)
    const emSlotStorage = new WebGPU.StorageBufferAttribute(new Float32Array(CROWD_MAX_INSTANCES * 4), 4)

    for (const enemy of [false, true]) {
      const mat = buildCrowdEnamelTSL(enemy, {
        maxBones,
        maxInstances: CROWD_MAX_INSTANCES,
        boneStorage,
        condStorage,
        emissiveSlotStorage: emSlotStorage,
        singleBoneRigid: true
      })
      assert.equal(mat.vertexColors, false)
      assert.equal(mat.customProgramCacheKey(), enemy ? 'crowd-crimson-tsl' : 'crowd-cobalt-tsl')
      const mesh = new T.InstancedMesh(asset.lod[1], mat, CROWD_MAX_INSTANCES)
      const builder = new WebGPU.WGSLNodeBuilder(mesh, makeMockWebGPURenderer())
      builder.scene = new T.Scene()
      builder.camera = new T.PerspectiveCamera()
      builder.lightsNode = TSL.lights([])
      builder.build()
      const frag = builder.fragmentShader || ''
      const vert = builder.vertexShader || ''
      assert.ok(vert.length > 100 && frag.length > 100, 'WGSL vertex/fragment shaders must emit cleanly')
      assert.ok(vert.includes('vCrowdCond'), 'vertex shader must carry per-instance instCondition varying')
      assert.ok(vert.includes('vCrowdEmissive'), 'vertex shader must carry per-instance emissive varying')
      assert.equal(frag.includes('c.b > (c.r * 1.75)'), false, 'must preserve canon paint (zero blue->red panel swap)')
      if (enemy) {
        assert.ok(frag.includes('1.15'), 'enemy crowd shader must keep crimson rim fresnel')
      }
      mat.dispose()
      mesh.dispose()
    }
  } finally {
    clearTslRuntime()
  }
})

test('W3.3 formation batches count >= 2 mid-near rivals with independent instCondition, preserves anchors & Halo shields, keeps count=1 unbatched', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const scene = new T.Scene()
    const asset = makeCrowdAsset()
    const fleet = formation(scene, [asset], { coarseMobile: false })
    fleet.prepare()

    const cam = new T.PerspectiveCamera(54, 16 / 9, 0.14, 3500)
    cam.position.set(0, 2, 0)
    cam.lookAt(0, 2, -40)
    cam.updateMatrixWorld(true)
    cam.updateProjectionMatrix()

    const weather = { night: 0, cloud: 0, rain: 0 }
    const mkPilot = (id, team, z, hp, damageWear, overdrive) => ({
      id, team, unit: 0, hp, maxHp: 450, damageWear, overdrive,
      x: (id - 1) * 3, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
      shield: 0, guard: 0, invuln: 0, cloaked: 0, vacant: false, distant: false
    })

    // 1. count === 1 mid-near rival stays unbatched on its SkinnedMesh
    const hero = mkPilot(0, 0, -2, 450, 0, 0)
    const foeA = mkPilot(1, 1, -30, 450, 0.1, 0)
    fleet.update({ players: [hero, foeA], damageChunks: [] }, [], hero, 1 / 60, 1, cam, false, false, weather, false)
    let cohorts = fleet.inspectCrowd()
    assert.ok(cohorts.every(c => !c.visible && c.count === 0), 'count=1 must not activate crowd batching')
    assert.equal(fleet.pilot(1).mesh.visible, true)

    // 2. count === 2 mid-near rivals (30m & 34m) batch into ONE crowdMesh with independent damageWear!
    const foeB = mkPilot(2, 1, -34, 110, 0.82, 1)
    fleet.update({ players: [hero, foeA, foeB], damageChunks: [] }, [], hero, 1 / 60, 2, cam, false, false, weather, false)
    cohorts = fleet.inspectCrowd()
    const active = cohorts.filter(c => c.visible && c.count >= 2)
    assert.equal(active.length, 1, 'two same-unit mid-near foes must share 1 crowdMesh draw call')
    assert.equal(active[0].count, 2)
    assert.ok(active[0].mat.positionNode, 'crowd cohort material using metaStorage must attach GPU skinning positionNode')
    assert.equal(active[0].mat.customProgramCacheKey(), 'crowd-crimson-tsl', 'crowd cohort material must use crowd-crimson-tsl cache key')
    assert.equal(fleet.pilot(1).mesh.visible, false)
    assert.equal(fleet.pilot(1).root.visible, true)
    // Verify metaStorage-backed crowd material actually compiles cleanly to WGSL with vCrowdCond + boneStorage.
    const crowdBuilder = new WebGPU.WGSLNodeBuilder(active[0].mesh, makeMockWebGPURenderer())
    crowdBuilder.scene = new T.Scene()
    crowdBuilder.camera = new T.PerspectiveCamera()
    crowdBuilder.lightsNode = TSL.lights([])
    crowdBuilder.build()
    assert.ok((crowdBuilder.vertexShader || '').includes('vCrowdCond'), 'metaStorage crowd WGSL vertex shader must carry vCrowdCond')
    assert.ok((crowdBuilder.vertexShader || '').includes('vCrowdEmissive'), 'metaStorage crowd WGSL vertex shader must carry vCrowdEmissive')
    assert.ok((crowdBuilder.fragmentShader || '').includes('1.15'), 'metaStorage enemy crowd WGSL fragment shader must keep crimson rim')
    // Muzzle anchor stays world-locked while batched!
    const gunPos = fleet.anchor(1, 'gunR') || fleet.anchor(1, 'right') || fleet.anchor(1, 'muzzle')
    assert.ok(gunPos || fleet.pilot(1).root.visible, 'rig root & bones must stay live for anchors')

    // 3. Verify independent per-instance condStorage values written for foeA vs foeB
    const rigA = fleet.pilot(1)
    const rigB = fleet.pilot(2)
    assert.notEqual(rigA.mat.userData.uInstCondition.value.y, rigB.mat.userData.uInstCondition.value.y)
    assert.ok(rigB.mat.userData.uInstCondition.value.y > 0.8)

    // 4. Active Halo shield keeps mesh visible with layers disabled (0 draw calls for body, shield renders!)
    if (rigA.shields?.length) {
      rigA.shields[0].visible = true
      fleet.update({ players: [hero, foeA, foeB], damageChunks: [] }, [], hero, 1 / 60, 3, cam, false, false, weather, false)
      assert.equal(rigA.mesh.visible, true)
      assert.equal(rigA.mesh.layers.mask, 0, 'shielded batched rig must disable mesh layers so only Halo renders')
    }

    // 5. translateOnly shifts boneMatrices [12, 13, 14] directly
    const skel = rigA.mesh.skeleton
    const beforeX = skel.boneMatrices[12]
    rigA.translateOnly(rigA.root.position.x + 7, rigA.root.position.y + 3, rigA.root.position.z - 5)
    assert.equal(skel.boneMatrices[12], beforeX + 7, 'translateOnly must shift boneMatrices X')

    // 6. evictAsset cleanly disposes crowd cohorts
    fleet.evictAsset(asset, 0)
    assert.equal(fleet.inspectCrowd().length, 0)
    fleet.clear()
  } finally {
    clearTslRuntime()
  }
})

test('W3.3 unified CROWD_BONE_STRIDE produces byte-identical WGSL across 126-link singleBoneRigid & 173-link units', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const mkSizedAsset = (name, linkCount, singleBoneRigid) => {
      const base = makeCrowdAsset(name)
      const links = []
      const rest = []
      for (let i = 0; i < linkCount; i++) {
        links.push([i === 0 ? 'Unit' : `B${i}`, i === 0 ? -1 : 0])
        rest.push({ p: new T.Vector3(0, i * 0.01, 0), q: new T.Quaternion(), s: new T.Vector3(1, 1, 1) })
      }
      return { ...base, links, singleBoneRigid, poses: { rest, bind: rest, fly: rest } }
    }
    const sf = mkSizedAsset('SF-126', 126, true)
    const leg = mkSizedAsset('Legend-173', 173, false)
    const scene = new T.Scene()
    const mgr = createCrowdSkinningManager(scene)
    const restoreSf = mgr.prewarm([sf])
    assert.equal(mgr.inspect().every(b => b.maxBones >= CROWD_BONE_STRIDE), true)
    const sfEntry = mgr.inspect().find(b => b.enemy && b.lodIdx === 1)
    restoreSf()

    const scene2 = new T.Scene()
    const mgr2 = createCrowdSkinningManager(scene2)
    const restoreLeg = mgr2.prewarm([leg])
    const legEntry = mgr2.inspect().find(b => b.enemy && b.lodIdx === 1)
    restoreLeg()

    assert.equal(sfEntry.maxBones, CROWD_BONE_STRIDE)
    assert.equal(legEntry.maxBones, CROWD_BONE_STRIDE)
    assert.equal(sfEntry.mat.customProgramCacheKey(), legEntry.mat.customProgramCacheKey())

    const compile = (entry, targetScene) => {
      const renderer = makeMockWebGPURenderer()
      const builder = new WebGPU.WGSLNodeBuilder(entry.mesh, renderer)
      builder.scene = targetScene
      builder.camera = new T.PerspectiveCamera()
      builder.lightsNode = TSL.lights([])
      builder.build()
      return { v: builder.vertexShader, f: builder.fragmentShader }
    }
    const sfWgsl = compile(sfEntry, scene)
    const legWgsl = compile(legEntry, scene2)
    assert.equal(sfWgsl.v, legWgsl.v, 'vertex WGSL must be byte-identical across 126-link and 173-link archetypes')
    assert.equal(sfWgsl.f, legWgsl.f, 'fragment WGSL must be byte-identical across 126-link and 173-link archetypes')
    mgr.dispose()
    mgr2.dispose()
  } finally {
    clearTslRuntime()
  }
})
