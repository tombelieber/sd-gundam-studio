// Mid-near (15-60m) WebGPU TSL Instanced Crowd Skinning cohort manager.
// Batches count >= 2 same-(unitId, faction, lodIdx) mobile suits into ONE InstancedMesh
// draw call using shared StorageBufferAttribute bone palettes + per-instance D8 condition
// vec4(hitFlash, damageWear, overdriveGlow, cloakOrPhaseShift) while preserving CPU bones,
// muzzle anchors, Halo beam shields, Canon Paint, Crimson Rim Fresnel & far lod[3] silhouettes.
import * as T from 'three'
import { buildCrowdEnamelTSL } from './model.mjs'
import { uploadRange } from './zero-copy.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'

export const CROWD_MIN_DIST = 15
export const CROWD_MAX_DIST = 60
export const CROWD_MAX_INSTANCES = 24
export const CROWD_MIN_BATCH = 2
export const CROWD_BONE_STRIDE = 192

const IDENTITY_16 = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1
])

function fillIdentityInstances(instMesh, count) {
  const arr = instMesh.instanceMatrix?.array
  if (!arr) return
  for (let i = 0; i < count; i++) {
    arr.set(IDENTITY_16, i * 16)
  }
}

function attachShadowDrawRange(mesh, asset, lodIdx) {
  if (lodIdx !== 1) return
  const g = asset?.lod?.[lodIdx]
  if (!g?.userData?.shadowDrawRange) return
  mesh.onBeforeShadow = () => {
    const sr = mesh.geometry?.userData?.shadowDrawRange
    if (sr) mesh.geometry.setDrawRange(sr[0], sr[1])
  }
  mesh.onAfterShadow = () => {
    const mc = mesh.geometry?.userData?.mainDrawCount
    if (mc !== undefined) mesh.geometry.setDrawRange(0, mc)
  }
}

export function createCrowdSkinningManager(scene) {
  // Single parent group so WebGPURenderer._projectObject skips all crowd meshes in O(1)
  // whenever zero mid-near crowd batches are active.
  const crowdGroup = new T.Group()
  crowdGroup.name = 'Crowd rigs'
  crowdGroup.visible = false
  crowdGroup.userData.noReflection = true
  scene.add(crowdGroup)

  // Keyed by `${unitId}:${enemy ? 1 : 0}` -> { asset, enemy, maxBones, boneStorage, boneSlotsUsed, lods: Map<lodIdx, LodBucket> }
  const cohorts = new Map()
  // Lightweight per-key staging lists so push() never allocates a cohort for count < CROWD_MIN_BATCH.
  const staging = new Map()
  const activeStaging = []

  function ensureCohort(unitId, asset, enemy) {
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (!rt?.WebGPU?.StorageBufferAttribute || !asset?.lod) return null
    const key = `${unitId}:${enemy ? 1 : 0}`
    let cohort = cohorts.get(key)
    if (cohort && cohort.asset === asset) return cohort
    if (cohort) disposeCohort(key)

    const { WebGPU } = rt
    const rawBones = Math.max(1, Array.isArray(asset.links) ? asset.links.length : 1)
    // Shared bone stride + singleBoneRigid:false guarantees byte-identical WGSL across all 4
    // archetypes and both lod[1]/lod[2], eliminating mid-combat Dawn/Metal PSO recompiles.
    const maxBones = Math.max(CROWD_BONE_STRIDE, rawBones)
    const boneStorage = new WebGPU.StorageBufferAttribute(
      new Float32Array(CROWD_MAX_INSTANCES * maxBones * 16),
      16
    )
    boneStorage.setUsage?.(T.DynamicDrawUsage)
    // Seed slot 0 with identity matrices so prewarm / fallback renders are always finite.
    for (let b = 0; b < maxBones; b++) {
      boneStorage.array.set(IDENTITY_16, b * 16)
    }

    const lods = new Map()
    for (const lodIdx of [1, 2]) {
      const geo = asset.lod[lodIdx]
      if (!geo) continue
      upgradeGeometryForWebGPU(geo)
      const metaStorage = new WebGPU.StorageBufferAttribute(
        new Float32Array(CROWD_MAX_INSTANCES * 8),
        4
      )
      metaStorage.setUsage?.(T.DynamicDrawUsage)

      const mat = buildCrowdEnamelTSL(enemy, {
        maxBones,
        maxInstances: CROWD_MAX_INSTANCES,
        boneStorage,
        metaStorage,
        singleBoneRigid: false
      })
      const mesh = new T.InstancedMesh(geo, mat, CROWD_MAX_INSTANCES)
      mesh.name = `Crowd rig · ${unitId} · ${enemy ? 'foe' : 'ally'} · lod${lodIdx}`
      mesh.frustumCulled = false
      mesh.count = 0
      mesh.visible = false
      mesh.castShadow = false
      mesh.receiveShadow = true
      mesh.userData.noReflection = true
      mesh.userData.isCrowdSkinning = true
      // Set identity matrices ONCE; bone palettes move every vertex directly into world space.
      fillIdentityInstances(mesh, CROWD_MAX_INSTANCES)
      attachShadowDrawRange(mesh, asset, lodIdx)
      crowdGroup.add(mesh)
      lods.set(lodIdx, {
        lodIdx,
        mesh,
        mat,
        metaStorage,
        count: 0
      })
    }

    cohort = {
      key,
      unitId,
      asset,
      enemy,
      maxBones,
      boneStorage,
      boneSlotsUsed: 0,
      lods
    }
    cohorts.set(key, cohort)
    return cohort
  }

  function disposeCohort(key) {
    const cohort = cohorts.get(key)
    if (!cohort) return 0
    for (const bucket of cohort.lods.values()) {
      bucket.mesh.removeFromParent()
      bucket.mesh.dispose?.()
      bucket.mat.dispose?.()
      bucket.count = 0
    }
    cohort.lods.clear()
    cohorts.delete(key)
    return 1
  }

  function begin() {
    for (let i = 0; i < activeStaging.length; i++) {
      const entry = activeStaging[i]
      entry.lod1.length = 0
      entry.lod2.length = 0
      entry.active = false
    }
    activeStaging.length = 0
  }

  function push(rig, unitId, enemy, lodIdx) {
    if (!rig || (lodIdx !== 1 && lodIdx !== 2)) return false
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (!rt) return false
    const key = `${unitId}:${enemy ? 1 : 0}`
    let entry = staging.get(key)
    if (!entry) {
      entry = { key, unitId, asset: rig.asset, enemy, lod1: [], lod2: [], active: false }
      staging.set(key, entry)
    } else if (entry.asset !== rig.asset) {
      entry.asset = rig.asset
    }
    const list = lodIdx === 1 ? entry.lod1 : entry.lod2
    if (list.length >= CROWD_MAX_INSTANCES) return false
    // Optional conservative Hi-Z occlusion skip for distant mid-near crowd cohorts
    // (fail-open whenever no culler is attached or camera guard band is active).
    const hiz = scene?.userData?.hizCuller
    if (hiz && rig.root?.position && hiz.maxInstances >= 128 && !hiz.guardActive) {
      const rp = rig.root.position
      const slotIdx = 64 + (rig.seat >= 0 ? (rig.seat & 63) : 0)
      if (!hiz.cullInstance(slotIdx, rp.x - 2, rp.y, rp.z - 2, rp.x + 2, rp.y + 4, rp.z + 2, false)) {
        return false
      }
    }
    if (!entry.active) {
      entry.active = true
      activeStaging.push(entry)
    }
    list.push(rig)
    return true
  }

  function hideAllBuckets() {
    for (const cohort of cohorts.values()) {
      for (const bucket of cohort.lods.values()) {
        if (bucket.mesh.visible || bucket.count !== 0) {
          bucket.count = 0
          bucket.mesh.count = 0
          bucket.mesh.visible = false
          bucket.mesh.castShadow = false
        }
      }
    }
  }

  function end() {
    hideAllBuckets()
    let anyBucketVisible = false

    for (let s = 0; s < activeStaging.length; s++) {
      const entry = activeStaging[s]
      const hasLod1 = entry.lod1.length >= CROWD_MIN_BATCH
      const hasLod2 = entry.lod2.length >= CROWD_MIN_BATCH
      if (!hasLod1 && !hasLod2) continue

      const cohort = ensureCohort(entry.unitId, entry.asset, entry.enemy)
      if (!cohort) continue

      const maxBones = cohort.maxBones
      const boneArr = cohort.boneStorage.array
      const strideFloats = maxBones * 16
      let slotCursor = 0

      for (const lodIdx of [1, 2]) {
        const members = lodIdx === 1 ? entry.lod1 : entry.lod2
        if (members.length < CROWD_MIN_BATCH) continue
        const bucket = cohort.lods.get(lodIdx)
        if (!bucket) continue

        const metaArr = bucket.metaStorage.array
        let anyShadow = false
        let written = 0
        let edgeR = 0, edgeG = 0, edgeB = 0

        for (let i = 0; i < members.length && slotCursor < CROWD_MAX_INSTANCES; i++) {
          const rig = members[i]
          const skel = rig.mesh?.skeleton
          const bm = skel?.boneMatrices
          if (!bm) continue

          if (!rig.poseFrozen) {
            skel.update()
          }
          const copyLen = Math.min(bm.length, strideFloats)
          boneArr.set(copyLen === bm.length ? bm : bm.subarray(0, copyLen), slotCursor * strideFloats)

          const mat = rig.mat
          const cond = mat?.userData?.uInstCondition?.value
          const m8 = written * 8
          if (cond) {
            metaArr[m8] = cond.x
            metaArr[m8 + 1] = cond.y
            metaArr[m8 + 2] = cond.z
            metaArr[m8 + 3] = cond.w
          } else {
            metaArr[m8] = 0; metaArr[m8 + 1] = 0; metaArr[m8 + 2] = 0; metaArr[m8 + 3] = 0
          }
          const em = mat?.emissive
          const se = mat?.userData?.uStateEmissive?.value
          const ste = mat?.userData?.uStatusEmissive?.value
          const zGain = cond ? (0.35 + cond.z * 0.65) : 0.35
          metaArr[m8 + 4] = (em?.r || 0) + (se?.x || 0) + (ste?.x || 0) * zGain
          metaArr[m8 + 5] = (em?.g || 0) + (se?.y || 0) + (ste?.y || 0) * zGain
          metaArr[m8 + 6] = (em?.b || 0) + (se?.z || 0) + (ste?.z || 0) * zGain
          metaArr[m8 + 7] = slotCursor

          if (i === 0 && mat?.userData?.edgeLight?.value) {
            const el = mat.userData.edgeLight.value
            edgeR = el.x; edgeG = el.y; edgeB = el.z
          }
          if (bucket.lodIdx === 1 && rig.mesh.castShadow) anyShadow = true

          // Hide ONLY the rig mesh (or disable its render layers when Halo beam shield
          // children are visible) so rig.root, CPU bones, muzzle anchors & shields stay live.
          let hasActiveShield = false
          const shields = rig.shields
          if (shields?.length) {
            for (let si = 0; si < shields.length; si++) {
              if (shields[si]?.visible) { hasActiveShield = true; break }
            }
          }
          if (hasActiveShield) {
            rig.mesh.visible = true
            rig.mesh.layers.disableAll()
          } else {
            rig.mesh.visible = false
          }

          written++
          slotCursor++
        }

        if (written < CROWD_MIN_BATCH) {
          // Restore any tentatively skipped meshes if fewer than CROWD_MIN_BATCH had boneMatrices.
          for (let i = 0; i < members.length; i++) {
            const rig = members[i]
            if (rig?.mesh) {
              rig.mesh.visible = true
              rig.mesh.layers.enable(0)
            }
          }
          bucket.count = 0
          bucket.mesh.count = 0
          bucket.mesh.visible = false
          bucket.mesh.castShadow = false
          continue
        }

        bucket.count = written
        bucket.mesh.count = written
        bucket.mesh.visible = true
        bucket.mesh.castShadow = anyShadow
        if (anyShadow) bucket.mesh.layers.enable(1)
        else bucket.mesh.layers.disable(1)
        if (bucket.mat.userData?.edgeLight?.value) {
          bucket.mat.userData.edgeLight.value.set(edgeR, edgeG, edgeB)
        }
        uploadRange(bucket.metaStorage, written * 8)
        anyBucketVisible = true
      }

      if (slotCursor > 0) {
        cohort.boneSlotsUsed = slotCursor
        uploadRange(cohort.boneStorage, slotCursor * strideFloats)
      }
    }

    crowdGroup.visible = anyBucketVisible
  }

  function prewarm(assets) {
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (!rt || !Array.isArray(assets)) return () => {}
    const firstIdx = assets.findIndex(a => a?.lod)
    if (firstIdx < 0) return () => {}
    const asset = assets[firstIdx]
    const prevGroupVis = crowdGroup.visible
    const saved = []
    // All 4 units and both lod[1]/lod[2] share byte-identical WGSL (maxBones >= 192,
    // singleBoneRigid = false), so warming ally + enemy lod[1]/lod[2] pins 100% of Main + Shadow PSOs.
    crowdGroup.visible = true
    for (const enemy of [false, true]) {
      const cohort = ensureCohort(firstIdx, asset, enemy)
      if (!cohort) continue
      for (const lodIdx of [1, 2]) {
        const bucket = cohort.lods.get(lodIdx)
        if (!bucket) continue
        saved.push([bucket.mesh, bucket.mesh.count, bucket.mesh.visible, bucket.mesh.castShadow, bucket.mesh.layers.mask])
        bucket.mesh.count = 1
        bucket.mesh.visible = true
        if (lodIdx === 1) {
          bucket.mesh.castShadow = true
          bucket.mesh.layers.enable(1)
        } else {
          bucket.mesh.castShadow = false
          bucket.mesh.layers.disable(1)
        }
      }
    }
    return () => {
      for (let i = saved.length - 1; i >= 0; i--) {
        const [mesh, count, visible, castShadow, layerMask] = saved[i]
        mesh.count = count
        mesh.visible = visible
        mesh.castShadow = castShadow
        mesh.layers.mask = layerMask
      }
      crowdGroup.visible = prevGroupVis
    }
  }

  function evictAsset(asset, unitId = -1) {
    let removed = 0
    for (const [key, cohort] of cohorts) {
      if (cohort.asset === asset || (unitId >= 0 && cohort.unitId === unitId)) {
        removed += disposeCohort(key)
      }
    }
    if (unitId >= 0) {
      for (const [key, entry] of staging) {
        if (entry.asset === asset || entry.unitId === unitId) {
          staging.delete(key)
        }
      }
    }
    return removed
  }

  function clear() {
    begin()
    hideAllBuckets()
    crowdGroup.visible = false
  }

  function dispose() {
    for (const key of [...cohorts.keys()]) disposeCohort(key)
    staging.clear()
    activeStaging.length = 0
    crowdGroup.visible = false
    crowdGroup.removeFromParent()
  }

  function inspect() {
    const out = []
    for (const cohort of cohorts.values()) {
      for (const bucket of cohort.lods.values()) {
        out.push({
          unitId: cohort.unitId,
          enemy: cohort.enemy,
          lodIdx: bucket.lodIdx,
          maxBones: cohort.maxBones,
          count: bucket.count,
          visible: crowdGroup.visible && bucket.mesh.visible,
          castShadow: bucket.mesh.castShadow,
          mesh: bucket.mesh,
          mat: bucket.mat
        })
      }
    }
    return out
  }

  return { begin, push, end, prewarm, evictAsset, clear, dispose, inspect }
}
