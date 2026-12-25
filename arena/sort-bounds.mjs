import { Box3, Matrix4, Sphere, Vector3, Vector4 } from 'three'

// The full body, all index-only LODs and the cockpit parts share the
// same immutable rest positions. Keep one scan per loaded asset.
const restBoxes = new WeakMap()
const restSpheres = new WeakMap()

const GUARDED_SKINNED_MESH = Symbol.for('sdg.arena.safeApplyBoneTransform')
const _baseVec = new Vector4()
const _skinIdx = new Vector4()
const _skinW = new Vector4()
const _boneMat = new Matrix4()
const _tmpVec = new Vector4()

/**
 * Guard Three.js SkinnedMesh.prototype.applyBoneTransform against missing/sparse
 * skeleton.bones[boneIndex], out-of-range skinIndex values, or released/0-length
 * skinWeight/skinIndex CPU arrays (where NaN !== 0 would otherwise enter the loop
 * and throw `TypeError: undefined is not an object (evaluating 'o.bones[r].matrixWorld')`).
 */
export function installSkinnedMeshBoundsGuard(SkinnedMeshCtor) {
  const proto = SkinnedMeshCtor?.prototype
  if (!proto || typeof proto.applyBoneTransform !== 'function' || proto[GUARDED_SKINNED_MESH]) return false
  proto.applyBoneTransform = function safeApplyBoneTransform(index, target) {
    const skeleton = this.skeleton
    const geometry = this.geometry
    const skinIndexAttr = geometry?.attributes?.skinIndex
    const skinWeightAttr = geometry?.attributes?.skinWeight
    const bones = skeleton?.bones
    const boneInverses = skeleton?.boneInverses
    if (!bones?.length || !boneInverses?.length || !skinIndexAttr?.array?.length || !skinWeightAttr?.array?.length) {
      return target
    }
    const baseOffset = index * skinIndexAttr.itemSize
    if (baseOffset < 0 || baseOffset >= skinIndexAttr.array.length || index * skinWeightAttr.itemSize >= skinWeightAttr.array.length) {
      return target
    }
    _skinIdx.fromBufferAttribute(skinIndexAttr, index)
    _skinW.fromBufferAttribute(skinWeightAttr, index)
    if (target.isVector4) {
      _baseVec.copy(target)
      target.set(0, 0, 0, 0)
    } else {
      _baseVec.set(target.x, target.y, target.z, 1)
      target.set(0, 0, 0)
    }
    _baseVec.applyMatrix4(this.bindMatrix)
    let applied = 0
    for (let i = 0; i < 4; i++) {
      const weight = _skinW.getComponent(i)
      if (!Number.isFinite(weight) || weight === 0) continue
      const boneIndex = _skinIdx.getComponent(i)
      if (!Number.isInteger(boneIndex) || boneIndex < 0 || boneIndex >= bones.length) continue
      const bone = bones[boneIndex]
      const inv = boneInverses[boneIndex]
      if (!bone?.matrixWorld || !inv) continue
      _boneMat.multiplyMatrices(bone.matrixWorld, inv)
      target.addScaledVector(_tmpVec.copy(_baseVec).applyMatrix4(_boneMat), weight)
      applied += Math.abs(weight)
    }
    if (applied === 0) {
      if (target.isVector4) target.copy(_baseVec)
      else target.set(_baseVec.x, _baseVec.y, _baseVec.z)
    }
    if (target.isVector4) target.w = _baseVec.w
    return target.applyMatrix4(this.bindMatrixInverse)
  }
  proto[GUARDED_SKINNED_MESH] = true
  return true
}

// Compute and cache one rest-pose boundingBox + boundingSphere per shared
// position buffer so neither sorting nor WebGPU render-object bounds ever
// re-scan 1.4M vertices via geometry.computeBoundingSphere() on Frame 1.
export function getRestBounds(pos) {
  if (!pos?.count || typeof pos.getX !== 'function' || (pos.array && pos.array.length === 0)) return null
  let box = restBoxes.get(pos)
  if (!box) {
    box = new Box3().setFromBufferAttribute(pos)
    restBoxes.set(pos, box)
  }
  let sphere = restSpheres.get(pos)
  if (!sphere) {
    sphere = box.getBoundingSphere(new Sphere())
    restSpheres.set(pos, sphere)
  }
  return { box, sphere }
}

// Three reads the sphere centre for sorting even when frustumCulled
// is false. Visibility and hit tests use the game's own world bounds.
// Give each mesh a separate sphere while populating geometry.boundingSphere
// and geometry.boundingBox once so Three.js never falls back to a full vertex scan.
export function setSortBounds(mesh, fallbackSphere = null) {
  if (!mesh) return
  const geo = mesh.geometry
  const pos = geo?.attributes?.position
  const bounds = getRestBounds(pos)
  if (bounds) {
    const { box, sphere } = bounds
    if (!sphere.isEmpty() && Number.isFinite(sphere.radius)) {
      mesh.boundingSphere = sphere.clone()
      if (!geo.boundingSphere) geo.boundingSphere = sphere
    }
    if (!box.isEmpty() && !geo.boundingBox) geo.boundingBox = box
    if (mesh.boundingSphere) return
  }
  if (geo?.boundingSphere && !geo.boundingSphere.isEmpty() && Number.isFinite(geo.boundingSphere.radius)) {
    mesh.boundingSphere = geo.boundingSphere.clone()
    return
  }
  if (fallbackSphere && !fallbackSphere.isEmpty() && Number.isFinite(fallbackSphere.radius)) {
    mesh.boundingSphere = fallbackSphere.clone()
    return
  }
  if (mesh.isSkinnedMesh && mesh.boundingSphere === null) {
    mesh.boundingSphere = new Sphere(new Vector3(0, 1.6, 0), 4)
  }
}
