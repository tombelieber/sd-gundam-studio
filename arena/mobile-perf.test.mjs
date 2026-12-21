import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage,
  Group, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute,
  Mesh, MeshBasicMaterial, RedFormat, Scene, UnsignedByteType
} from 'three'
import { readOptions } from './options.mjs'
import { MOBILE_RIVAL_MID_DIST, MOBILE_RIVAL_PROXY_DIST, selectSuitLod } from './formation.mjs'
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

test('mobile LOD thresholds keep hero at lod[1], rivals <=22m compact, >22m lod[2], >75m proxy', () => {
  assert.equal(MOBILE_RIVAL_MID_DIST, 22)
  assert.equal(MOBILE_RIVAL_PROXY_DIST, 75)

  // Desktop stays at lod[0] for menu/hero when quality >= 1
  assert.equal(selectSuitLod({ menu: true, hero: true, quality: 2, distance: 5, coarseMobile: false }), 0)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 2, distance: 5, coarseMobile: false }), 0)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 1, distance: 5, coarseMobile: false }), 0)

  // Coarse mobile hero & menu stay at lod[1] (63.5K tris vs 254K)
  assert.equal(selectSuitLod({ menu: true, hero: true, quality: 1, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 2, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 1, distance: 5, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ menu: false, hero: true, quality: 0, distance: 5, coarseMobile: true }), 1)

  // Mobile rivals: <=22m lod[1] (q>=1) or lod[2] (q=0); 22..42m lod[2]; 42..75m lod[3]
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 15, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 22, coarseMobile: true }), 1)
  assert.equal(selectSuitLod({ hero: false, quality: 0, distance: 15, coarseMobile: true }), 2)
  assert.equal(selectSuitLod({ hero: false, quality: 1, distance: 23, coarseMobile: true }), 2)
  assert.equal(selectSuitLod({ hero: false, quality: 2, distance: 35, coarseMobile: true }), 2)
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

test('applyMobileSceneLod trims distant sub-pixel density on coarseMobile q<=1 and restores cleanly', () => {
  const scene = new Scene()
  const estates = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 7173)
  estates.name = 'Hillside housing estates'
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
  scene.add(estates, roads, buildingsGroup)

  applyMobileSceneLod(scene, true, 1)
  assert.equal(estates.count, 800)
  assert.equal(roads.visible, false)
  assert.equal(tower.visible, true)
  assert.equal(roofPlant.visible, false)

  applyMobileSceneLod(scene, false, 2)
  assert.equal(estates.count, 7173)
  assert.equal(roads.visible, true)
  assert.equal(tower.visible, true)
  assert.equal(roofPlant.visible, true)
})
