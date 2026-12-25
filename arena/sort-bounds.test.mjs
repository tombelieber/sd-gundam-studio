import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { installSkinnedMeshBoundsGuard, setSortBounds } from './sort-bounds.mjs'

const points = [1,-4,-1, 5,-4,-1, 5,2,-1, 1,2,-1, 1,-4,11, 5,-4,11, 5,2,11, 1,2,11, 3,-1,5]
const indices = [[0,1,2, 0,2,3, 4,6,5, 4,7,6], [0,1,5, 2,6,7], [0,1,8, 2,3,8]]

function fixture(){
  const position=new THREE.Float32BufferAttribute(points,3)
  const count=position.count*4
  const skin=new THREE.Uint16BufferAttribute(new Uint16Array(count),4)
  const weights=new THREE.Float32BufferAttribute(Float32Array.from({length:count},(_,i)=>+(i%4===0)),4)
  const lod=indices.map(index=>new THREE.BufferGeometry()
    .setAttribute('position',position)
    .setAttribute('skinIndex',skin)
    .setAttribute('skinWeight',weights)
    .setIndex(index))
  function create(geometry){
    const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}))
    const bone=new THREE.Bone()
    mesh.add(bone)
    mesh.position.set(5,-9,2)
    mesh.updateMatrixWorld(true)
    mesh.bind(new THREE.Skeleton([bone]))
    mesh.computeBoundingSphere=()=>assert.fail('Unexpected CPU skinning for sort bounds')
    return mesh
  }
  return {position,lod,create}
}

test('different index buffers share one scan of rest positions but own their sort spheres',()=>{
  const {position,lod,create}=fixture()
  const first=create(lod[0])
  setSortBounds(first)
  const expected=first.boundingSphere.clone()
  const v=new THREE.Vector3()
  for(let i=0;i<position.count;i++){
    assert.ok(expected.distanceToPoint(v.fromBufferAttribute(position,i))<=1e-6)
  }
  first.boundingSphere.center.x=999
  position.getX=()=>assert.fail('Repeated scan of shared vertices')
  for(const geometry of lod){
    const mesh=create(geometry)
    setSortBounds(mesh)
    assert.ok(mesh.boundingSphere.equals(expected))
    assert.equal(mesh.geometry,geometry)
    assert.ok(geometry.boundingSphere?.equals(expected),'geometry.boundingSphere is populated from cached rest scan')
    assert.equal(geometry.boundingSphere,lod[0].boundingSphere,'sibling LODs share one cached geometry.boundingSphere')
    assert.ok(geometry.boundingBox && !geometry.boundingBox.isEmpty(),'geometry.boundingBox is populated from cached rest scan')
    assert.equal(geometry.boundingBox,lod[0].boundingBox,'sibling LODs share one cached geometry.boundingBox')
  }
})

test('a rest-pose ray can still hit the translated mesh',()=>{
  const {lod,create}=fixture()
  const mesh=create(lod[0])
  setSortBounds(mesh)
  const ray=new THREE.Raycaster(new THREE.Vector3(8,-10,24),new THREE.Vector3(0,0,-1))
  assert.ok(ray.intersectObject(mesh,false).length>0)
})

test('installSkinnedMeshBoundsGuard prevents undefined skeleton.bones[r].matrixWorld crashes while preserving valid skinning',()=>{
  installSkinnedMeshBoundsGuard(THREE.SkinnedMesh)
  // Valid skinning transform still applies bone translation cleanly
  const pos=new THREE.Float32BufferAttribute([1,2,3, 4,5,6],3)
  const skinIndex=new THREE.Uint8BufferAttribute([0,0,0,0, 0,0,0,0],4)
  const skinWeight=new THREE.Uint8BufferAttribute([255,0,0,0, 255,0,0,0],4,true)
  const geo=new THREE.BufferGeometry()
    .setAttribute('position',pos)
    .setAttribute('skinIndex',skinIndex)
    .setAttribute('skinWeight',skinWeight)
  const bone=new THREE.Bone()
  const mesh=new THREE.SkinnedMesh(geo,new THREE.MeshBasicMaterial())
  mesh.add(bone)
  mesh.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton([bone]))
  bone.position.set(10,0,0)
  mesh.updateMatrixWorld(true)
  const out=new THREE.Vector3(1,2,3)
  mesh.applyBoneTransform(0,out)
  assert.ok(Math.abs(out.x-11)<1e-5&&Math.abs(out.y-2)<1e-5&&Math.abs(out.z-3)<1e-5)

  // Out-of-range boneIndex & sparse/undefined skeleton.bones entry must never throw
  skinIndex.array[0]=99
  assert.doesNotThrow(()=>mesh.computeBoundingSphere())
  assert.ok(mesh.boundingSphere&&Number.isFinite(mesh.boundingSphere.radius))
  mesh.skeleton.bones[0]=undefined
  skinIndex.array[0]=0
  assert.doesNotThrow(()=>mesh.computeBoundingSphere())

  // Released/0-length skinWeight CPU array (NaN !== 0 in unguarded Three.js) must never throw
  const zeroWeightGeo=geo.clone()
  zeroWeightGeo.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(new Uint8Array(0),4,true))
  const releasedMesh=new THREE.SkinnedMesh(zeroWeightGeo,new THREE.MeshBasicMaterial())
  releasedMesh.bind(new THREE.Skeleton([new THREE.Bone()]))
  assert.doesNotThrow(()=>releasedMesh.computeBoundingSphere())
  assert.doesNotThrow(()=>releasedMesh.computeBoundingBox())

  // setSortBounds assigns a non-null fallback sphere even when position array is released
  const emptyGeo=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(0),3))
  const emptySkinned=new THREE.SkinnedMesh(emptyGeo,new THREE.MeshBasicMaterial())
  assert.equal(emptySkinned.boundingSphere,null)
  setSortBounds(emptySkinned)
  assert.ok(emptySkinned.boundingSphere instanceof THREE.Sphere)
})
