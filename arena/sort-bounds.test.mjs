import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { setSortBounds } from './sort-bounds.mjs'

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
