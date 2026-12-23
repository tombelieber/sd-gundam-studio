import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage,
  Group, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute,
  Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, RedFormat, Scene,
  UnsignedByteType, Vector3, Float32BufferAttribute, Uint16BufferAttribute
} from 'three'
import { readOptions } from './options.mjs'
import {
  BASE_OPTIC_FOV, MOBILE_RIVAL_MID_DIST,
  SCOPED_OPTIC_FOV_MAX, buildSilhouetteGeometry, opticDistanceScale, selectSuitLod
} from './formation.mjs'
import { createMatch, join } from './sim.mjs'
import {
  applyMobileSceneLod, releaseBufferCpuOnUpload, releaseDataTextureOnUpload,
  releaseStaticSceneCpuMemory
} from './texture-memory.mjs'
import { translate } from './locale-translate.mjs'

test('readOptions persists fpsCap preference with safe defaults and validation', () => {
  assert.equal(readOptions({}, 'Pilot').fpsCap, 'auto')
  assert.equal(readOptions({ fpsCap: '60' }, 'Pilot').fpsCap, '60')
  assert.equal(readOptions({ fpsCap: 60 }, 'Pilot').fpsCap, '60')
  assert.equal(readOptions({ fpsCap: '120' }, 'Pilot').fpsCap, '120')
  assert.equal(readOptions({ fpsCap: 120 }, 'Pilot').fpsCap, '120')
  assert.equal(readOptions({ fpsCap: '999' }, 'Pilot').fpsCap, 'auto')
  assert.equal(readOptions({ fpsCap: null }, 'Pilot').fpsCap, 'auto')

  // Verify 7-locale Max FPS labels exist and contain zero HK slang in zh-TW.
  for (const loc of ['en', 'zh-HK', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th']) {
    const label = translate('Max frame rate', '最高影格率', loc)
    const autoLabel = translate('Auto (Max Hz)', '自動（最高更新率）', loc)
    assert.ok(label && autoLabel)
    if (loc !== 'en') {
      assert.notEqual(label, 'Max frame rate', `missing ${loc} translation for Max frame rate`)
      assert.notEqual(autoLabel, 'Auto (Max Hz)', `missing ${loc} translation for Auto (Max Hz)`)
    }
    if (loc === 'zh-TW') {
      assert.equal(/[唔嘅喺啲呢個撳畀冇]/.test(label + autoLabel), false)
    }
  }
})

test('mobile LOD thresholds keep hero at lod[1], rivals <=22m compact, >22m lod[2], >26m lod[3] (never diamond proxy)', () => {
  assert.equal(MOBILE_RIVAL_MID_DIST, 22)

  // Desktop stays at lod[0] for menu/hero when quality >= 1
  assert.equal(selectSuitLod({ menu: true, hero: true, quality: 2, distance: 5, coarseMobile: false }), 0)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 2, distance: 5, coarseMobile: false }), 0)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 1, distance: 5, coarseMobile: false }), 0)

  // Coarse mobile hero & menu stay at lod[1] (63.5K tris vs 254K)
  assert.equal(selectSuitLod({ menu: true, hero: true, quality: 1, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 2, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 1, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 0, distance: 5, coarseMobile: true }), 1)

  // Mobile rivals: <=22m lod[1] (q>=1) or lod[2] (q=0); 22..26m lod[2]; >26m lod[3]
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 15, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 22, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ hero: false, quality: 0, distance: 15, coarseMobile: true }), 2)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 23, coarseMobile: true }), 2)
  assert.equal(selectSuitLod({ hero: false, quality: 2, distance: 26, coarseMobile: true }), 2)
  assert.equal(selectSuitLod({ hero: false, quality: 2, distance: 27, coarseMobile: true }), 3)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 50, coarseMobile: true }), 3)
})

test('releaseStaticSceneCpuMemory releases static VBOs/IBOs/DataTextures on upload while protecting dynamic and special meshes', () => {
  const scene = new Scene()

  // Static interleaved mesh (like skyline-mesh)
  const staticGeo = new BufferGeometry()
  const rawLarge = new Float32Array(256)
  const ib = new InterleavedBuffer(rawLarge.subarray(0, 32), 4)
  staticGeo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0))
  const staticIdx = new BufferAttribute(new Uint16Array([0, 1, 2]), 1)
  staticGeo.setIndex(staticIdx)
  const staticTex = new DataTexture(new Uint8Array(64), 4, 4, RedFormat, UnsignedByteType)
  const breachTex = new DataTexture(new Uint8Array(64), 4, 4, RedFormat, UnsignedByteType)
  breachTex.name = 'breachIndex'
  const staticMat = new MeshBasicMaterial({ map: staticTex })
  staticMat.uniforms = { breach: { value: breachTex } }
  const staticMesh = new Mesh(staticGeo, staticMat)
  staticMesh.name = 'Victoria Harbour buildings'
  scene.add(staticMesh)

  // Dynamic mesh sharing nothing -> must stay untouched
  const dynGeo = new BufferGeometry()
  const dynAttr = new BufferAttribute(new Float32Array(12), 3).setUsage(DynamicDrawUsage)
  dynGeo.setAttribute('position', dynAttr)
  const dynMesh = new Mesh(dynGeo, new MeshBasicMaterial())
  dynMesh.name = 'Close architecture'
  scene.add(dynMesh)

  // Harbour landmarks -> vertex buffer releases, index stays intact for onReady(id)
  const lmGeo = new BufferGeometry()
  const lmPos = new BufferAttribute(new Float32Array(12), 3)
  const lmIdx = new BufferAttribute(new Uint16Array([0, 1, 2]), 1)
  lmGeo.setAttribute('position', lmPos)
  lmGeo.setIndex(lmIdx)
  const lmMesh = new Mesh(lmGeo, new MeshBasicMaterial())
  lmMesh.name = 'Harbour landmarks'
  scene.add(lmMesh)

  // Survey district -> skipped completely for survey-fall CPU fracture reads
  const dGeo = new BufferGeometry()
  const dPos = new BufferAttribute(new Float32Array(12), 3)
  dGeo.setAttribute('position', dPos)
  const dMesh = new Mesh(dGeo, new MeshBasicMaterial())
  dMesh.name = 'District 5 · base'
  scene.add(dMesh)

  // Shared attribute between static & dynamic mesh -> must NOT be released
  const sharedAttr = new BufferAttribute(new Float32Array(9), 3)
  const s1Geo = new BufferGeometry()
  s1Geo.setAttribute('uv', sharedAttr)
  const s1 = new Mesh(s1Geo, new MeshBasicMaterial())
  s1.name = 'Static'
  const s2Geo = new BufferGeometry()
  s2Geo.setAttribute('uv', sharedAttr)
  const s2 = new Mesh(s2Geo, new MeshBasicMaterial())
  s2.name = 'District 1 · base'
  scene.add(s1, s2)

  const scheduled = releaseStaticSceneCpuMemory(scene)
  assert.ok(scheduled.buffersScheduled >= 3)
  assert.equal(scheduled.texturesScheduled, 1)

  // Trigger simulated WebGL uploads
  const origIbCount = ib.count
  const origIdxCount = staticIdx.count
  ib.onUploadCallback()
  staticIdx.onUploadCallback()
  lmPos.onUploadCallback()
  staticTex.onUpdate(staticTex)

  assert.equal(ib.array.length, 0)
  assert.equal(ib.count, origIbCount)
  assert.equal(staticIdx.array.length, 0)
  assert.equal(staticIdx.count, origIdxCount)
  assert.equal(lmPos.array.length, 0)
  assert.equal(lmIdx.array.length, 3)
  assert.equal(dPos.array.length, 12)
  assert.equal(dynAttr.array.length, 12)
  assert.equal(sharedAttr.array.length, 9)
  assert.equal(staticTex.source.data, null)
  assert.ok(breachTex.source.data !== null)

  // Direct helper edge guards
  assert.equal(releaseBufferCpuOnUpload(dynAttr), false)
  assert.equal(releaseDataTextureOnUpload(breachTex), false)
})

test('applyMobileSceneLod trims distant sub-pixel density on coarseMobile q<=1 while keeping Kowloon ridges grounded', () => {
  const scene = new Scene()
  const estates = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 7173)
  estates.name = 'Hillside housing estates'
  const ridges = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  ridges.name = 'Kowloon and outlying ridges'
  const roads = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  roads.name = 'Outlying arterial roads'
  const buildingsGroup = new Group()
  buildingsGroup.name = 'Victoria Harbour buildings'
  const tower = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  tower.userData.surveyDistrict = 2
  const roofPlant = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  roofPlant.userData.surveyDistrict = 2
  roofPlant.userData.noReflection = true
  buildingsGroup.add(tower, roofPlant)
  scene.add(estates, ridges, roads, buildingsGroup)

  applyMobileSceneLod(scene, true, 1)
  assert.equal(estates.count, 800)
  assert.equal(ridges.visible, true, 'Kowloon ridges must remain visible so hillside estates never float in mid-air')
  assert.equal(roads.visible, false)
  assert.equal(tower.visible, true)
  assert.equal(roofPlant.visible, false)

  applyMobileSceneLod(scene, false, 2)
  assert.equal(estates.count, 7173)
  assert.equal(ridges.visible, true)
  assert.equal(roads.visible, true)
  assert.equal(tower.visible, true)
  assert.equal(roofPlant.visible, true)
})

function makeRigAsset() {
  const mkGeo = (triCount) => {
    const vCount = 4
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(vCount * 3), 3))
    geo.setAttribute('normal', new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
    geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(vCount * 3).fill(0.5), 3))
    geo.setAttribute('finish', new Float32BufferAttribute(new Float32Array(vCount * 3).fill(0.4), 3))
    geo.setAttribute('cavity', new Float32BufferAttribute(new Float32Array(vCount).fill(1), 1))
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(vCount * 4), 4))
    geo.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
    const idx = new Uint16Array(triCount * 3)
    for (let i = 0; i < triCount; i++) {
      idx[i * 3] = 0
      idx[i * 3 + 1] = 1
      idx[i * 3 + 2] = 2
    }
    geo.setIndex(new BufferAttribute(idx, 1))
    return geo
  }
  const restPose = [0, 1, 2].map(() => ({ p: new Vector3(0, 0, 0), q: new Quaternion(), s: new Vector3(1, 1, 1) }))
  return {
    links: [['root', -1], ['Set.R', 0], ['Set.L', 0]],
    poses: { bind: restPose, rest: restPose, aim: restPose, fly: restPose },
    motion: {},
    lod: [mkGeo(12), mkGeo(8), mkGeo(4), mkGeo(2)],
    top: 3.22,
    bottom: 0,
    hasFinish: false,
  }
}

async function loadBundledFormation() {
  const entry = import.meta.resolve('./formation.mjs')
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        format: 'esm',
        write: false,
        external: ['three'],
        target: 'es2022',
      })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    },
  })
  return import(entry).finally(() => hook.deregister())
}

test('opticDistanceScale and selectSuitLod upgrade distant rivals under sniper optics', () => {
  assert.equal(BASE_OPTIC_FOV, 54)
  assert.equal(SCOPED_OPTIC_FOV_MAX, 30)
  assert.equal(opticDistanceScale(54), 1)
  assert.equal(opticDistanceScale(70), 1)
  assert.equal(opticDistanceScale(0), 1)
  assert.equal(opticDistanceScale(NaN), 1)
  assert.ok(opticDistanceScale(26) < 0.5 && opticDistanceScale(26) > 0.4)
  assert.ok(opticDistanceScale(13) < opticDistanceScale(26))
  assert.ok(opticDistanceScale(6.5) < opticDistanceScale(13))
  assert.ok(opticDistanceScale(3.2) < 0.06 && opticDistanceScale(3.2) > 0.04)
  assert.equal(opticDistanceScale(0.1), 0.04)

  // 383u (~1,914m): lod[3] at 54° -> lod[1] at 3.2° (16×) on mobile, lod[2] on desktop q=2
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 383, fov: 54, coarseMobile: true }), 3)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 383, fov: 3.2, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ hero: false, quality: 2, distance: 383, fov: 54, coarseMobile: false }), 3)
  assert.equal(selectSuitLod({ hero: false, quality: 2, distance: 383, fov: 3.2, coarseMobile: false }), 2)
})

test('formation renders real 3D Gundam rigs at all distances on mobile and bakes lod[3] silhouette for >10 crowds', async () => {
  const { formation } = await loadBundledFormation()
  const scene = new Scene()
  const assets = [makeRigAsset(), makeRigAsset(), makeRigAsset()]
  const fleet = formation(scene, assets, { coarseMobile: true })
  fleet.setQuality(1)
  fleet.prepare()

  const state = createMatch('pvp', 0.25, 32)
  const me = join(state, 0, 0, 'Hero')
  Object.assign(me, { x: 0, y: 20, z: 0, yaw: 0, pitch: 0, hp: 450, invuln: 0 })
  const foe = join(state, 1, 1, 'DistantFoe')
  Object.assign(foe, { x: 0, y: 20, z: -383, yaw: Math.PI, pitch: 0, hp: 450, invuln: 0 })

  const camera = new PerspectiveCamera(54, 844 / 390, 0.14, 3500)
  camera.position.set(0, 22, 6)
  camera.lookAt(0, 22, -383)
  camera.updateMatrixWorld()

  let proxyMesh = null
  scene.traverse(obj => { if (obj.name === 'Distant pilots') proxyMesh = obj })
  assert.ok(proxyMesh)

  // Verify silhouette geometry is baked from lod[3] (compact indexed BufferGeometry, never an octahedron).
  const baked = buildSilhouetteGeometry(assets[0])
  assert.equal(baked.index.count, assets[0].lod[3].index.count)
  assert.equal(proxyMesh.geometry.index.count, assets[0].lod[3].index.count)
  assert.ok(baked.getAttribute('position') && baked.getAttribute('normal') && baked.getAttribute('color'))
  assert.ok(baked.boundingSphere && Number.isFinite(baked.boundingSphere.radius))
  baked.dispose()

  // Unscoped 54°: distant rival at 383u (~1,914m) MUST still render as a real 3D skeletal Gundam (lod[3]).
  fleet.update(state, [], me, 1 / 60, 0.1, camera, false, false, { night: 0, cloud: 0 }, false)
  assert.equal(proxyMesh.count, 0, 'unscoped rival within pool budget must never downgrade to proxy')
  const unscopedRig = fleet.pilot(1)
  assert.ok(unscopedRig && unscopedRig.root.visible, 'unscoped distant rival rig must stay active and visible')
  assert.equal(unscopedRig.mesh.geometry, assets[foe.role].lod[3], 'unscoped distant rival uses compact lod[3]')

  // Across all 2× / 4× / 8× / 16× sniper FOVs, distant rival stays a real 3D Gundam and sharpens to lod[1] at 16×.
  for (const fov of [26, 13, 6.5, 3.2]) {
    camera.fov = fov
    camera.updateProjectionMatrix()
    fleet.update(state, [], me, 1 / 60, 0.2, camera, false, false, { night: 0, cloud: 0 }, false)
    assert.equal(proxyMesh.count, 0, `fov=${fov}: scoped enemy must stay a real 3D Gundam`)
    const rig = fleet.pilot(1)
    assert.ok(rig && rig.root.visible, `fov=${fov}: scoped enemy rig must be active and visible`)
    if (fov === 3.2) {
      assert.equal(rig.mesh.geometry, assets[foe.role].lod[1], '16× scoped mobile enemy should upgrade to lod[1]')
    }
  }

  // With 30 visible pilots in 16× scope, mobile rig pool stays <= 10 and overflow batches baked Gundam silhouettes.
  for (let i = 2; i < 30; i++) {
    const p = join(state, i, 2, `Pilot ${i}`)
    const lateral = (i === 25) ? 0.2 : (i % 2 === 0 ? 1 : -1) * (1.2 + i * 0.25)
    Object.assign(p, { x: lateral, y: 20, z: -383, yaw: Math.PI, pitch: 0, hp: 450, invuln: 0 })
  }
  state.players[1].x = 0.05
  camera.fov = 3.2
  camera.updateProjectionMatrix()
  fleet.update(state, [], me, 1 / 60, 0.3, camera, false, false, { night: 0, cloud: 0 }, false)
  let skinnedCount = 0
  scene.traverse(obj => { if (obj.isSkinnedMesh) skinnedCount++ })
  assert.ok(skinnedCount <= 10, `mobile pool grew to ${skinnedCount} > 10`)
  assert.ok(fleet.pilot(1)?.root.visible, 'pilot nearest crosshair must keep a real 3D rig')
  assert.ok(fleet.pilot(25)?.root.visible, 'second-nearest pilot to crosshair must keep a real 3D rig')
  assert.equal(proxyMesh.count, 20, '20 overflow pilots beyond 10 rig pool batch into baked Gundam silhouettes')

  fleet.clear()
})

test('fleet.prepare() pre-allocates 10 5v5 Practice rigs so entry adds zero scene objects', async () => {
  const { formation } = await loadBundledFormation()
  const scene = new Scene()
  // Matches production play.html (`rigs: [rig0, null, null]`).
  const assets = [makeRigAsset(), null, null]
  const fleet = formation(scene, assets, { coarseMobile: false })
  fleet.setQuality(2)
  fleet.prepare()

  let sceneAdds = 0
  const origAdd = scene.add.bind(scene)
  scene.add = (...objs) => { sceneAdds += objs.length; return origAdd(...objs) }

  // Matches main.mjs Practice mode (`createMatch(undefined)` spawns 5v5 = 10 pilots).
  const state = createMatch(undefined)
  join(state, 0, 0, 'Hero')
  const camera = new PerspectiveCamera(54, 16 / 9, 0.14, 3500)
  camera.position.set(0, 35, 110)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()

  fleet.update(state, [], state.players[0], 1 / 60, 0.1, camera, false, false, { night: 0, cloud: 0 }, false)
  assert.equal(sceneAdds, 0, '5v5 Practice mode entry must reuse pre-allocated rigs with zero mid-combat scene.add')
  for (let i = 0; i < 10; i++) {
    assert.ok(fleet.pilot(i)?.root.visible, `Practice pilot ${i} must bind a prewarmed rig`)
  }

  fleet.clear()
})
